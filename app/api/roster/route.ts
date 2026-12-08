import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { loadRows, saveFile } from "@/lib/files";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import type { SessionUser } from "@/lib/roles";
import { can } from "@/lib/perms";
import { DEFAULT_SHIFT, hm, hourOf, isOfficeRole, OFFICE_HOURS, officeRange, shiftError, shiftLength, shiftRange, shiftStartHour, type ShiftCfg } from "@/lib/shifts";
import { clearShiftCache, shiftCfgOf, shiftCfgs } from "@/lib/shiftsServer";
import { hrEnabled, hrManages, hrRoster, ROSTER_ROLES, syncHr } from "@/lib/hrSync";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * ตารางเวรและการเช็คชื่อ (เห็นเฉพาะสาขาตัวเอง ยกเว้น Global Admin เลือกสาขาได้)
 *  GET  ?op=month&ym=2026-10[&branch=]  เวรทั้งเดือน + การเช็คชื่อ (พยาบาลเห็นการเช็คชื่อของตัวเองเท่านั้น) + รายชื่อทีม (ผู้จัดการ)
 *  GET  ?op=day&date=2026-10-28[&branch=] การเช็คชื่อของวันนั้นพร้อมรูป (ผู้จัดการ)
 *  GET  ?op=today                       เวรของฉันวันนี้ + การเช็คชื่อ
 *  POST { op: "assign", date, shift, staffIds, branch? }   ตั้งคนเข้าเวรของวันนั้น (แทนที่ของเดิม) · ผู้จัดการ
 *  POST { op: "assign_one", date, shift, staffId, on, branch? }  เพิ่ม (on=true) / เอาออก (on=false) ทีละคน · ผู้จัดการ
 *  POST { op: "checkin", kind: "in"|"out", photo }         เช็คชื่อด้วยรูปถ่ายสด · ทุกระดับ (ของตัวเอง)
 */
const SHIFT_KEYS = ["เช้า", "ดึก"];
/** วันที่ตามเวลาไทย YYYY-MM-DD (เลื่อนได้ทีละวัน) */
const bkkDay = (addDays = 0) => new Date(Date.now() + 7 * 3600e3 + addDays * 864e5).toISOString().slice(0, 10);
/** สาขาที่ตาม KIN HR (lib/hrSync hrManages): จัดเวรที่ KIN HR ที่เดียว · สาขาอื่นจัดใน KIN Care ได้เหมือนเดิม */
const HR_ONLY = "ตารางเวรจัดที่ KIN HR · แก้ที่ KIN HR แล้ว KIN Care จะอัปเดตตามเอง";
/** เวลาเข้าเวร "HH:MM" ตามเวลากะของสาขา (lib/shifts · ตั้งได้ที่หน้าตารางเวร) */
const shiftTime = (c: ShiftCfg, shift: string) => hm(shiftStartHour(c, shift === "ดึก"));
const LATE_GRACE = 15;
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
/** จัดเวร/ดูการเช็คชื่อของทีม = มีเมนูตารางเวร (ไม่มี = เห็นเฉพาะของตัวเองใน KinApp) */
const isAdmin = (me: SessionUser) => can(me, "roster");
const branchOf = (me: SessionUser, q?: string | null) => (me.role === "Global Admin" ? (q || null) : me.branch);
const ymOk = (s: string) => /^\d{4}-\d{2}$/.test(s);
const dateOk = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
/** วันและเวลาปัจจุบันตามเวลาไทย (คิดที่ server ไม่ใช้เวลาจากเครื่องผู้ใช้) */
async function nowTh() {
  const [r] = await sql`SELECT to_char(now() AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') d, to_char(now() AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') t,
                               to_char((now() AT TIME ZONE 'Asia/Bangkok') - interval '1 day', 'YYYY-MM-DD') y`;
  return r as { d: string; t: string; y: string };
}
/** เช็คชื่อเข้าได้ก่อนเวลาเข้าเวร 60 นาที · เช็คชื่อออกได้ถึง 3 ชั่วโมงหลังเลิกเวร (เวรละ 12 ชั่วโมง) */
const EARLY_IN_MIN = 60, LATE_OUT_MIN = 180;
type ShiftRow = { id: string; date: string; shift: string; branch_name: string | null };
/**
 * เวรที่การเช็คชื่อตอนนี้ผูกกับ (คิดเวลาไทยที่ server)
 *  kind "in"  : เวรที่ยังไม่เช็คชื่อเข้า และตอนนี้อยู่ระหว่าง 60 นาทีก่อนเข้าเวร ถึงเวลาเลิกเวร (เวรที่เริ่มล่าสุดก่อน)
 *  kind "out" : เวรที่เช็คชื่อเข้าแล้วยังไม่ออก (ถึง 3 ชม. หลังเลิกเวร) ก่อน · ไม่มี = เวรที่ยังไม่ออกในช่วงเวลาเดียวกัน
 *  ไม่ระบุ   : ใช้แสดงผล = เวรที่เข้าแล้วยังไม่ออก → เวรที่เช็คชื่อเข้าได้ตอนนี้ → เวรที่ยังอยู่ในช่วงเวลา
 *  next      : เวรที่ยังไม่ถึงช่วงเช็คชื่อของวันนี้ (แสดงว่า "วันนี้มีเวร" เท่านั้น ไม่ใช้ผูกการเช็คชื่อ)
 */
async function myShift(me: SessionUser, kind?: "in" | "out") {
  const n = await nowTh();
  const rows = (await sql`SELECT id, shift_date::text AS date, shift, branch_name FROM staff_shifts WHERE staff_id = ${me.id} AND shift_date IN (${n.d}::date, ${n.y}::date) ORDER BY shift_date`) as ShiftRow[];
  const att = (await sql`SELECT work_date::text AS date, shift, kind FROM attendance WHERE staff_id = ${me.id} AND work_date IN (${n.d}::date, ${n.y}::date) AND shift IS NOT NULL`) as { date: string; shift: string; kind: string }[];
  // เวลาเทียบกันเป็นนาที (นาฬิกาไทย)
  const now = Date.parse(`${n.d}T${n.t}:00Z`) / 60e3;
  const cfgs = await shiftCfgs();
  const cfgOf = (r: ShiftRow) => cfgs.get(r.branch_name ?? me.branch) ?? DEFAULT_SHIFT;
  const startOf = (r: ShiftRow) => Date.parse(`${r.date}T${shiftTime(cfgOf(r), r.shift)}:00Z`) / 60e3;
  // เวรจบเมื่อเวรถัดไปเริ่ม (สองกะยาวไม่เท่ากันได้)
  const endOf = (r: ShiftRow) => startOf(r) + Math.round(shiftLength(cfgOf(r), r.shift === "ดึก") * 60);
  const has = (r: ShiftRow, k: string) => att.some((a) => a.date === r.date && a.shift === r.shift && a.kind === k);
  const latest = (list: ShiftRow[]) => [...list].sort((a, b) => startOf(b) - startOf(a))[0];
  const inWin = rows.filter((r) => now >= startOf(r) - EARLY_IN_MIN && now < endOf(r));
  const anyWin = rows.filter((r) => now >= startOf(r) - EARLY_IN_MIN && now <= endOf(r) + LATE_OUT_MIN);
  const open = latest(anyWin.filter((r) => has(r, "in") && !has(r, "out")));
  const forIn = latest(inWin.filter((r) => !has(r, "in"))) ?? latest(inWin);
  const forOut = open ?? latest(anyWin.filter((r) => !has(r, "out"))) ?? latest(anyWin);
  const cur = kind === "in" ? forIn : kind === "out" ? forOut : (open ?? latest(inWin.filter((r) => !has(r, "in"))) ?? latest(anyWin));
  const next = rows.filter((r) => r.date === n.d && startOf(r) - EARLY_IN_MIN > now).sort((a, b) => startOf(a) - startOf(b))[0];
  return { now: n, shift: cur ?? null, next: next ?? null, today: rows.filter((r) => r.date === n.d) };
}

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const q = req.nextUrl.searchParams;
  try {
    switch (q.get("op")) {
      case "month": {
        const ym = q.get("ym") ?? "";
        if (!ymOk(ym)) return bad("รูปแบบเดือนไม่ถูกต้อง");
        const br = branchOf(me, q.get("branch"));
        const from = `${ym}-01`;
        const [yy, mm] = ym.split("-").map(Number);
        const hrSync = await syncHr(req, from, `${ym}-${String(new Date(yy, mm, 0).getDate()).padStart(2, "0")}`);
        const shifts = await sql(
          `SELECT id, branch_name, staff_id, staff_name, shift_date::text AS date, shift FROM staff_shifts
           WHERE shift_date >= $1::date AND shift_date < ($1::date + interval '1 month') ${br ? "AND branch_name = $2" : ""}
           ORDER BY shift_date, shift, staff_name`, br ? [from, br] : [from]);
        const att = await sql(
          `SELECT id, staff_id, staff_name, work_date::text AS date, shift, kind, to_char(at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS time, late_min
           FROM attendance WHERE work_date >= $1::date AND work_date < ($1::date + interval '1 month')
           ${isAdmin(me) ? (br ? "AND branch_name = $2" : "") : "AND staff_id = $2"} ORDER BY at`,
          isAdmin(me) ? (br ? [from, br] : [from]) : [from, me.id]);
        const team = isAdmin(me) && br
          ? await sql`SELECT id, full_name AS name, access_level AS role FROM staff_users WHERE branch_name = ${br} AND status = 'ทำงาน' ORDER BY access_level DESC, full_name`
          : [];
        const hr = { on: await hrManages(br), error: hrSync?.error ?? null };
        return NextResponse.json({ shifts, attendance: att, team, branch: br, me: { id: me.id, name: me.name, role: me.role }, hr });
      }
      case "day": {
        if (!isAdmin(me)) return forbidden();
        const d = q.get("date") ?? "";
        if (!dateOk(d)) return bad("รูปแบบวันที่ไม่ถูกต้อง");
        const br = branchOf(me, q.get("branch"));
        const rows = await sql(
          `SELECT a.id, a.staff_name, a.shift, a.kind, to_char(a.at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS time, a.late_min, a.photo, u.access_level AS role
           FROM attendance a LEFT JOIN staff_users u ON u.id = a.staff_id
           WHERE a.work_date = $1::date ${br ? "AND a.branch_name = $2" : ""} ORDER BY a.at`, br ? [d, br] : [d]);
        return NextResponse.json({ attendance: await loadRows(rows as Record<string, unknown>[], ["photo"]) });
      }
      case "today": {
        await syncHr(req, bkkDay(-1), bkkDay(1));
        const m = await myShift(me);
        const att = m.shift ? await sql`SELECT kind, to_char(at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS time, late_min FROM attendance WHERE staff_id = ${me.id} AND work_date = ${m.shift.date}::date AND shift = ${m.shift.shift} ORDER BY at`
          : await sql`SELECT kind, to_char(at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS time, late_min FROM attendance WHERE staff_id = ${me.id} AND work_date = ${m.now.d}::date AND shift IS NULL ORDER BY at`;
        return NextResponse.json({ now: m.now, shift: m.shift, next: m.next, attendance: att });
      }
      case "hr_roster": {
        // ตารางเวรของ KIN HR (หน้าตารางเวร) · from/to = ช่วงวันที่ (รอบ 26–25) · ดึงลง staff_shifts ไปด้วย
        if (!isAdmin(me)) return forbidden();
        if (!hrEnabled()) return bad("ยังไม่ได้เชื่อม KIN HR", 404);
        const from = q.get("from") ?? "", to = q.get("to") ?? "";
        if (!dateOk(from) || !dateOk(to) || to < from) return bad("ช่วงวันที่ไม่ถูกต้อง");
        const br = branchOf(me, q.get("branch"));
        const synced = await syncHr(req, from, to);
        try { return NextResponse.json({ ...(await hrRoster(br, from, to)), syncError: synced?.error ?? null }); }
        catch (e) { console.error("[api/roster hr_roster]", e); return bad("เชื่อมต่อ KIN HR ไม่สำเร็จ ลองใหม่อีกครั้ง", 502); }
      }
      case "shift_starts": {
        // เวลาเริ่มกะเช้าของทุกสาขา (ทุกคนอ่านได้ · หน้าเว็บใช้คิดกะ/วันทำงาน · ไม่มี = 07:00)
        return NextResponse.json({ shifts: Object.fromEntries(await shiftCfgs()), default: DEFAULT_SHIFT });
      }
      default:
        return bad("unknown op");
    }
  } catch (e) {
    console.error("[api/roster]", e);
    return bad("database error", 500);
  }
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const b = await req.json().catch(() => ({}));
  try {
    if (b.op === "assign") {
      if (!isAdmin(me)) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดเวร");
      const br = branchOf(me, b.branch);
      if (!br) return bad("กรุณาเลือกสาขา");
      if (await hrManages(br)) return bad(HR_ONLY, 409);
      if (!dateOk(String(b.date)) || !SHIFT_KEYS.includes(b.shift)) return bad("ข้อมูลเวรไม่ถูกต้อง");
      const ids = (Array.isArray(b.staffIds) ? b.staffIds : []).map(String);
      const team = (await sql`SELECT id, full_name FROM staff_users WHERE branch_name = ${br} AND id = ANY(${ids}) AND access_level IN ('Nurse', 'Nurse Aide', 'Head Nurse')`) as { id: string; full_name: string }[];
      const before = (await sql`SELECT staff_name FROM staff_shifts WHERE branch_name = ${br} AND shift_date = ${b.date}::date AND shift = ${b.shift}`) as { staff_name: string }[];
      await sql.transaction([
        sql`DELETE FROM staff_shifts WHERE branch_name = ${br} AND shift_date = ${b.date}::date AND shift = ${b.shift}`,
        ...team.map((t) => sql`INSERT INTO staff_shifts (id, branch_name, staff_id, staff_name, shift_date, shift, created_by) VALUES (${randomUUID()}, ${br}, ${t.id}, ${t.full_name}, ${b.date}::date, ${b.shift}, ${me.name}) ON CONFLICT DO NOTHING`),
      ]);
      await audit(req, me, [{ area: "roster", action: "update", recordId: `${b.date}:${b.shift}`, summary: `เวร${b.shift} ${b.date}`, branch: br,
        before: { staff: before.map((x) => x.staff_name).join(", ") || "-" }, after: { staff: team.map((x) => x.full_name).join(", ") || "-" } }]);
      return NextResponse.json({ ok: true, count: team.length });
    }
    if (b.op === "assign_one") {
      // เพิ่ม/เอาออกทีละคน (ไม่ลบแล้วใส่ใหม่ทั้งเวร) · กดหลายช่องติดกันเร็ว ๆ คนที่ตั้งไว้ก่อนไม่หาย
      if (!isAdmin(me)) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดเวร");
      const br = branchOf(me, b.branch);
      if (!br) return bad("กรุณาเลือกสาขา");
      if (await hrManages(br)) return bad(HR_ONLY, 409);
      if (!dateOk(String(b.date)) || !SHIFT_KEYS.includes(b.shift)) return bad("ข้อมูลเวรไม่ถูกต้อง");
      const staffId = String(b.staffId ?? "");
      const on = b.on !== false;
      const [t] = (on
        ? await sql`SELECT id, full_name FROM staff_users WHERE branch_name = ${br} AND id = ${staffId} AND access_level IN ('Nurse', 'Nurse Aide', 'Head Nurse')`
        : await sql`SELECT id, full_name FROM staff_users WHERE branch_name = ${br} AND id = ${staffId}`) as { id: string; full_name: string }[];
      if (!t) return bad(on ? "ไม่พบพยาบาลคนนี้ในสาขา" : "ไม่พบพนักงานคนนี้ในสาขา", 404);
      const changed = on
        ? await sql`INSERT INTO staff_shifts (id, branch_name, staff_id, staff_name, shift_date, shift, created_by) VALUES (${randomUUID()}, ${br}, ${t.id}, ${t.full_name}, ${b.date}::date, ${b.shift}, ${me.name}) ON CONFLICT DO NOTHING RETURNING id`
        : await sql`DELETE FROM staff_shifts WHERE branch_name = ${br} AND shift_date = ${b.date}::date AND shift = ${b.shift} AND staff_id = ${t.id} RETURNING id`;
      if (changed.length) await audit(req, me, [{ area: "roster", action: "update", recordId: `${b.date}:${b.shift}`, summary: `เวร${b.shift} ${b.date} · ${on ? "เพิ่ม" : "เอาออก"} ${t.full_name}`, branch: br,
        ...(on ? { after: { staff: t.full_name } } : { before: { staff: t.full_name } }) }]);
      const [c] = (await sql`SELECT count(*)::int AS n FROM staff_shifts WHERE branch_name = ${br} AND shift_date = ${b.date}::date AND shift = ${b.shift}`) as { n: number }[];
      return NextResponse.json({ ok: true, changed: changed.length > 0, count: c?.n ?? 0 });
    }
    if (b.op === "assign_bulk") {
      // บันทึกหลายช่องพร้อมกันจากตารางจัดเวรทั้งรอบ (แบบ KIN HR) · items = [{ staffId, date, shifts: ["เช้า"|"ดึก"] }] · [] = หยุด
      // แก้เฉพาะช่องที่ส่งมา (เทียบกับฐานข้อมูลตอนบันทึก) · ช่องอื่นไม่ถูกแตะ
      if (!isAdmin(me)) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดเวร");
      const br = branchOf(me, b.branch);
      if (!br) return bad("กรุณาเลือกสาขา");
      if (await hrManages(br)) return bad(HR_ONLY, 409);
      const raw = Array.isArray(b.items) ? b.items : [];
      if (!raw.length) return bad("ไม่มีช่องที่แก้");
      if (raw.length > 3000) return bad("แก้ได้ครั้งละไม่เกิน 3,000 ช่อง");
      const items = raw.map((x: { staffId?: unknown; date?: unknown; shifts?: unknown }) => ({
        staffId: String(x?.staffId ?? ""), date: String(x?.date ?? ""),
        shifts: Array.isArray(x?.shifts) ? [...new Set((x.shifts as unknown[]).map(String))] : null,
      }));
      if (items.some((x: { date: string; shifts: string[] | null }) => !dateOk(x.date) || !x.shifts || x.shifts.some((s) => !SHIFT_KEYS.includes(s)))) return bad("ข้อมูลเวรไม่ถูกต้อง");
      const ids = [...new Set(items.map((x: { staffId: string }) => x.staffId))] as string[];
      const dates = [...new Set(items.map((x: { date: string }) => x.date))] as string[];
      const staff = new Map(((await sql`SELECT id, full_name, access_level FROM staff_users WHERE branch_name = ${br} AND id = ANY(${ids})`) as { id: string; full_name: string; access_level: string }[]).map((s) => [s.id, s]));
      const cur = (await sql`SELECT staff_id, shift_date::text AS date, shift FROM staff_shifts WHERE branch_name = ${br} AND staff_id = ANY(${ids}) AND shift_date = ANY(${dates}::date[])`) as { staff_id: string; date: string; shift: string }[];
      const word = (l: string[]) => (l.length === 2 ? "เช้า+ดึก" : l[0] ?? "หยุด");
      const queries = [];
      const logs = [];
      for (const it of items as { staffId: string; date: string; shifts: string[] }[]) {
        const s = staff.get(it.staffId);
        if (!s) return bad("ไม่พบพนักงานบางคนในสาขานี้ กรุณาโหลดหน้าใหม่", 404);
        const have = SHIFT_KEYS.filter((k) => cur.some((c) => c.staff_id === s.id && c.date === it.date && c.shift === k));
        const want = SHIFT_KEYS.filter((k) => it.shifts.includes(k));
        const add = want.filter((k) => !have.includes(k)), del = have.filter((k) => !want.includes(k));
        if (add.length && !ROSTER_ROLES.includes(s.access_level)) return bad(`จัดเวรได้เฉพาะพยาบาล · ${s.full_name}`);
        for (const k of add) queries.push(sql`INSERT INTO staff_shifts (id, branch_name, staff_id, staff_name, shift_date, shift, created_by) VALUES (${randomUUID()}, ${br}, ${s.id}, ${s.full_name}, ${it.date}::date, ${k}, ${me.name}) ON CONFLICT DO NOTHING`);
        for (const k of del) queries.push(sql`DELETE FROM staff_shifts WHERE branch_name = ${br} AND shift_date = ${it.date}::date AND shift = ${k} AND staff_id = ${s.id}`);
        if (add.length || del.length) logs.push({ area: "roster", action: "update", recordId: `${it.date}:${s.id}`, branch: br,
          summary: `เวร ${it.date} · ${s.full_name}: ${word(have)} → ${word(want)}`, before: { shift: word(have) }, after: { shift: word(want) } });
      }
      if (queries.length) await sql.transaction(queries);
      if (logs.length) await audit(req, me, logs);
      return NextResponse.json({ ok: true, changed: logs.length });
    }
    if (b.op === "shift_start") {
      // ตั้งเวลาเริ่มกะเช้าของสาขา: ผู้จัดการสาขา (สาขาตัวเอง) · ผู้บริหาร (ทุกสาขา) · กะดึก = +12 ชม.
      if (me.role !== "Branch Admin" && me.role !== "Global Admin") return forbidden("ตั้งเวลากะได้เฉพาะผู้จัดการสาขาและผู้บริหาร");
      const br = me.role === "Global Admin" ? String(b.branch ?? "").trim() : me.branch;
      if (!br) return bad("กรุณาเลือกสาขา");
      // { day: "07:30", night: "17:00" } = เวลาเริ่มกะเช้า / กะดึก (ตั้งได้อิสระ · lib/shifts shiftError)
      const next: ShiftCfg = { d: hourOf(String(b.day ?? "")), n: hourOf(String(b.night ?? "")) };
      const err = shiftError(next);
      if (err) return bad(err);
      const before = await shiftCfgOf(br);
      await sql`INSERT INTO branch_shifts (branch_name, day_min, night_min, updated_by) VALUES (${br}, ${Math.round(next.d * 60)}, ${Math.round(next.n * 60)}, ${me.name})
                ON CONFLICT (branch_name) DO UPDATE SET day_min = EXCLUDED.day_min, night_min = EXCLUDED.night_min, updated_by = EXCLUDED.updated_by, updated_at = now()`;
      clearShiftCache();
      await audit(req, me, [{ area: "roster", action: "update", recordId: br, branch: br, summary: `ตั้งเวลากะ ${br}: เช้า ${shiftRange(before, false)} · ดึก ${shiftRange(before, true)} → เช้า ${shiftRange(next, false)} · ดึก ${shiftRange(next, true)}`, before: { day: hm(before.d), night: hm(before.n) }, after: { day: hm(next.d), night: hm(next.n) } }]);
      return NextResponse.json({ ok: true, shift: next });
    }
    if (b.op === "checkin") {
      const kind = b.kind === "out" ? "out" : "in";
      const photo = typeof b.photo === "string" ? b.photo : "";
      if (!photo.startsWith("data:image/")) return bad("กรุณาถ่ายรูปก่อนเช็คชื่อ");
      if (photo.length > 600_000) return bad("รูปมีขนาดใหญ่เกินไป กรุณาถ่ายใหม่");
      await syncHr(req, bkkDay(-1), bkkDay(1));
      const m = await myShift(me, kind);
      const date = m.shift?.date ?? m.now.d;
      const shift = m.shift?.shift ?? null;
      const done = (await sql`SELECT to_char(at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') t FROM attendance WHERE staff_id = ${me.id} AND work_date = ${date}::date AND kind = ${kind} AND shift IS NOT DISTINCT FROM ${shift}`) as { t: string }[];
      if (done.length) return bad(`เช็คชื่อ${kind === "in" ? "เข้างาน" : "ออกงาน"}ไปแล้วเมื่อ ${done[0].t} น.`, 409);
      let late: number | null = null;
      // ไม่มีเวรในตาราง + ไม่ใช่พยาบาล/กายภาพ = เวลาทำงานปกติ 09:00–18:00 (lib/shifts OFFICE_HOURS)
      const office = !m.shift && isOfficeRole(me.role);
      const startAt = m.shift ? shiftTime(await shiftCfgOf(m.shift.branch_name ?? me.branch), m.shift.shift) : office ? hm(OFFICE_HOURS.s) : null;
      if (kind === "in" && startAt) {
        const [r] = await sql`SELECT GREATEST(0, floor(extract(epoch FROM ((now() AT TIME ZONE 'Asia/Bangkok') - (${date}::date + ${startAt}::time))) / 60))::int AS m`;
        late = (r.m as number) > LATE_GRACE ? (r.m as number) : 0;
      }
      const id = randomUUID();
      const [row] = await sql`INSERT INTO attendance (id, staff_id, staff_name, branch_name, work_date, shift, kind, late_min, photo)
        VALUES (${id}, ${me.id}, ${me.name}, ${me.branch}, ${date}::date, ${shift}, ${kind}, ${late}, ${await saveFile(photo, "attendance")})
        RETURNING to_char(at AT TIME ZONE 'Asia/Bangkok', 'DD/MM/YYYY HH24:MI:SS') AS at`;
      await audit(req, me, [{ area: "attendance", action: kind === "in" ? "checkin" : "checkout", recordId: id, summary: `${me.name} · ${shift ? `เวร${shift}` : office ? `เวลาปกติ ${officeRange()}` : "ไม่มีเวรในตาราง"}${late ? ` · สาย ${late} นาที` : ""}` }]);
      return NextResponse.json({ ok: true, at: row.at, shift, late });
    }
    return bad("unknown op");
  } catch (e) {
    console.error("[api/roster]", e);
    return bad("database error", 500);
  }
}
