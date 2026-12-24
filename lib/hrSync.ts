// ใช้ฝั่ง server เท่านั้น: ตารางเวรจาก KIN HR (8 ธ.ค. 2569)
//
//  KIN Care อ่านฐานข้อมูล KIN HR แบบอ่านอย่างเดียว (HR_DATABASE_URL ใน Vercel · ไม่ตั้ง = ทุกสาขาจัดเวรใน KIN Care แบบเดิม)
//  แยกตามสาขา (hrManages): สาขาที่ KIN HR เปิดอยู่และมีพนักงานตามตารางเวร = จัดเวรที่ KIN HR ที่เดียว (KIN Care ดูอย่างเดียว)
//                          สาขาอื่น = จัดเวรใน KIN Care ได้เหมือนเดิม · เมื่อ KIN HR เปิดสาขานั้นและใส่พนักงาน จะเปลี่ยนเป็นตาม KIN HR เอง
//  เฉพาะพนักงานที่ KIN HR ตั้งเป็น "ตามตารางเวร" (attendance_mode = roster) · คน "ตามกะประจำ" ไม่แสดง (ใช้เวลาทำงานปกติ lib/shifts)
//
//  1) hrRoster(): หน้าตารางเวรของ KIN Care แสดงตารางของ KIN HR ตรง ๆ (ชื่อพนักงาน รหัสเวร สี วันหยุด คำขอหยุด เหมือน KIN HR)
//     สาขา: จับคู่ชื่อสาขาของ KIN HR กับ KIN Care (เช่น "KIN ลาดพร้าว 71 (สำนักงานใหญ่)" ↔ "ลาดพร้าว 71")
//  2) syncHr(): คัดลอกเวรลง staff_shifts ให้คนที่มีบัญชี KIN Care อีเมลตรงกับ KIN HR (ใช้ตอนเช็คชื่อ KinApp งานประจำวัน รายงาน)
//     กะของ KIN HR แปลงตามเวลา: เริ่ม = เลิก (24 ชม.) → เช้า+ดึก · ข้ามเที่ยงคืน → ดึก · อื่น ๆ → เช้า · วันที่ไม่มีเวร = หยุด
//     ดึงตอนเปิดตารางเวร/KinApp และตอนเช็คชื่อ (เว้นอย่างน้อย 1 นาทีต่อช่วงวันที่) · ทุกการเปลี่ยนบันทึกในประวัติการใช้งาน
import { randomUUID } from "node:crypto";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import type { NextRequest } from "next/server";
import { audit } from "./audit";
import { sql } from "./db";
import { offDays, type HrOffKind } from "./hrOff";

export const ROSTER_ROLES = ["Nurse", "Nurse Aide", "Head Nurse"];
export const hrEnabled = () => !!process.env.HR_DATABASE_URL;
let client: NeonQueryFunction<false, false> | null = null;
function hr() {
  if (!client) client = neon(process.env.HR_DATABASE_URL!, { fetchOptions: { cache: "no-store" } });
  return client;
}

/** พนักงานตามตารางเวรของ KIN HR (เงื่อนไขเดียวกับหน้าจัดตารางเวรของ KIN HR: ยังไม่ลาออก · สาขาเปิดอยู่ · ไม่ใช่ตำแหน่งที่ไม่ต้องลงเวลา) */
const ROSTER_STAFF = `e.status <> 'resigned' AND (e.branch_id IS NULL OR b.active) AND e.attendance_mode = 'roster' AND NOT COALESCE(p.no_clock, false)`;
/** ชื่อสาขาเทียบกัน: ตัด "KIN" วงเล็บ และช่องว่าง */
const brKey = (s: string) => s.replace(/\(.*?\)/g, "").replace(/^\s*KIN\s*/i, "").replace(/\s+/g, "").toLowerCase();
/** ชื่อสาขาของ KIN HR ตรงกับสาขาของ KIN Care ไหม */
const sameBranch = (hrName: string, careName: string) => { const h = brKey(hrName), c = brKey(careName); return !!c && (h === c || h.includes(c)); };

/** ชื่อสาขาของ KIN HR ที่เปิดอยู่และมีพนักงานตามตารางเวร (จำไว้ 1 นาที · ดึงไม่ได้ใช้ของเดิม) */
let managed: { at: number; names: string[] } | null = null;
async function hrBranchNames(): Promise<string[]> {
  if (managed && Date.now() - managed.at < 60_000) return managed.names;
  try {
    const rows = (await hr()(
      `SELECT DISTINCT b.name FROM employees e JOIN branches b ON b.id = e.branch_id LEFT JOIN positions p ON p.id = e.position_id WHERE ${ROSTER_STAFF}`)) as { name: string }[];
    managed = { at: Date.now(), names: rows.map((r) => r.name) };
    return managed.names;
  } catch (e) {
    if (managed) return managed.names;
    throw e;
  }
}
/**
 * สาขานี้จัดเวรที่ KIN HR ไหม (true = KIN Care ดูอย่างเดียว) · null (ดูทุกสาขา) = มีสาขาใดตาม KIN HR
 * เชื่อม KIN HR ไม่ได้และยังไม่เคยดึงสำเร็จ = ถือว่าตาม KIN HR (กันจัดเวรซ้อนสองที่)
 */
export async function hrManages(branch: string | null): Promise<boolean> {
  if (!hrEnabled()) return false;
  try {
    const names = await hrBranchNames();
    return branch ? names.some((n) => sameBranch(n, branch)) : names.length > 0;
  } catch (e) {
    console.error("[hrManages]", e);
    return true;
  }
}

/** สีประจำกะ เหมือน KIN HR: 24 ชม. = เหลือง · ข้ามเที่ยงคืน = ม่วง · เริ่มก่อน 08:00 = ฟ้า · อื่น ๆ = เขียว */
const toneOf = (s: string, e: string) => (s === e ? "amber" : e < s ? "violet" : s < "08:00" ? "sky" : "emerald");
export type HrShift = { id: number; label: string; name: string; time: string; tone: "amber" | "violet" | "sky" | "emerald" };
export type HrRow = { id: number; name: string; sub: string; dept: string | null; email: string | null; cells: Record<string, number>; offs: Record<string, "must" | "prefer">;
  /** ทำงานได้ทั้ง 2 ฝ่าย: อยู่ทั้งตารางการพยาบาลและตารางกายภาพ */ dual?: boolean };

/**
 * ช่อง employees.dual_team ของ KIN HR (migration 0039) · ยังไม่ได้รัน migration = คอลัมน์ยังไม่มี → ถือว่าไม่มีใครติ๊ก
 * ลองครั้งแรกแล้วจำผลไว้ 5 นาที (กันคำค้นล้มทุกครั้ง)
 */
let dualCol: { at: number; ok: boolean } | null = null;
async function withDual<T>(run: (col: string) => Promise<T>): Promise<T> {
  if (dualCol && !dualCol.ok && Date.now() - dualCol.at < 300_000) return run("false");
  try { const r = await run("e.dual_team"); dualCol = { at: Date.now(), ok: true }; return r; }
  catch (e) {
    if (!/dual_team/.test(String((e as Error)?.message ?? e))) throw e;
    dualCol = { at: Date.now(), ok: false };
    return run("false");
  }
}
/** อีเมล (ตัวพิมพ์เล็ก) ของพนักงาน KIN HR ที่ติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย" และยังไม่ลาออก · จำไว้ 1 นาที · ดึงไม่ได้ = ใช้ของเดิม (ไม่มี = ไม่มีใคร) */
let duals: { at: number; emails: Set<string> } | null = null;
export async function hrDualEmails(): Promise<Set<string>> {
  if (!hrEnabled()) return new Set();
  if (duals && Date.now() - duals.at < 60_000) return duals.emails;
  try {
    const rows = await withDual((col) => hr()(`SELECT lower(trim(e.email)) AS email FROM employees e WHERE ${col} AND e.status <> 'resigned' AND coalesce(trim(e.email), '') <> ''`)) as { email: string }[];
    duals = { at: Date.now(), emails: new Set(rows.map((r) => r.email)) };
  } catch (e) {
    console.error("[hrDualEmails]", e);
    duals = { at: Date.now(), emails: duals?.emails ?? new Set() };
  }
  return duals.emails;
}
export type HrRoster = { shifts: HrShift[]; rows: HrRow[]; holidays: Record<string, string>; branch: string | null };

/** ตารางเวรของ KIN HR ช่วง from–to ของสาขา (KIN Care) · branch null = ทุกสาขา */
export async function hrRoster(branch: string | null, from: string, to: string): Promise<HrRoster> {
  const q = hr();
  const [brs, shifts, hol] = await Promise.all([
    q`SELECT id, name FROM branches`,
    q`SELECT id, code, name, start_time, end_time FROM shifts ORDER BY start_time, code`,
    q`SELECT date::text AS date, name FROM holidays WHERE date BETWEEN ${from}::date AND ${to}::date`,
  ]) as [{ id: number; name: string }[], { id: number; code: string | null; name: string; start_time: string; end_time: string }[], { date: string; name: string }[]];
  const ids = branch ? brs.filter((b) => sameBranch(b.name, branch)).map((b) => Number(b.id)) : null;
  if (ids && !ids.length) return { shifts: [], rows: [], holidays: {}, branch };
  const emps = (await withDual((col) => q(
    `SELECT e.id, e.first_name, e.last_name, e.nickname, e.email, p.name AS position, d.name AS dept, ${col} AS dual
     FROM employees e LEFT JOIN positions p ON p.id = e.position_id LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN branches b ON b.id = e.branch_id
     WHERE ${ROSTER_STAFF} ${ids ? "AND e.branch_id = ANY($1)" : ""}
     ORDER BY e.department_id NULLS LAST, e.position_id NULLS LAST, e.code`, ids ? [ids] : []))) as { id: number; first_name: string; last_name: string; nickname: string | null; email: string | null; position: string | null; dept: string | null; dual: boolean }[];
  const empIds = emps.map((e) => Number(e.id));
  const [asg, offs] = empIds.length ? await Promise.all([
    q`SELECT employee_id, date::text AS date, shift_id FROM shift_assignments WHERE employee_id = ANY(${empIds}) AND date BETWEEN ${from}::date AND ${to}::date AND shift_id IS NOT NULL`,
    q`SELECT employee_id, date::text AS date, kind::text AS kind FROM day_off_requests WHERE employee_id = ANY(${empIds}) AND date BETWEEN ${from}::date AND ${to}::date AND status <> 'rejected'`,
  ]) as [{ employee_id: number; date: string; shift_id: number }[], { employee_id: number; date: string; kind: "must" | "prefer" }[]] : [[], []];
  return {
    branch,
    shifts: shifts.map((s) => ({ id: Number(s.id), label: s.code || `${s.start_time.slice(0, 2)}-${s.end_time.slice(0, 2)}`, name: s.name, time: `${s.start_time}–${s.end_time}`, tone: toneOf(s.start_time, s.end_time) })),
    holidays: Object.fromEntries(hol.map((h) => [h.date, h.name])),
    rows: emps.map((e) => ({
      id: Number(e.id), name: e.nickname ? `${e.first_name} (${e.nickname})` : `${e.first_name} ${e.last_name}`, sub: `${e.position ?? e.dept ?? "-"} · ตามตารางเวร${e.dual ? " · 2 ฝ่าย" : ""}`, dept: e.dept, email: e.email, dual: !!e.dual,
      cells: Object.fromEntries(asg.filter((a) => Number(a.employee_id) === Number(e.id)).map((a) => [a.date, Number(a.shift_id)])),
      offs: Object.fromEntries(offs.filter((o) => Number(o.employee_id) === Number(e.id)).map((o) => [o.date, o.kind])),
    })),
  };
}

/**
 * วันหยุดของทีมฟื้นฟูจากตารางเวร KIN HR (อ่านอย่างเดียว · ไม่คัดลอกเวรลง staff_shifts ไม่แก้อะไรใน KIN HR) · กติกาอยู่ที่ lib/hrOff
 *  ids = บัญชี KIN Care · จับคู่ด้วยอีเมลและสาขา (เหมือน syncHr) · linked = คนที่จับคู่ได้
 *  จำไว้ 1 นาที · fresh = ดึงใหม่ (ตรวจก่อนวางนัด) · ดึงไม่ได้ = ใช้ของเดิม (ไม่มี = ไม่มีวันหยุด และ failed)
 */
/** ชื่อเล่นใน KIN HR ของบัญชีเหล่านี้ (จับคู่ด้วยอีเมล · อีเมลซ้ำหลายคน = ไม่ใช้) · ใช้แนะนำตอนจับคู่ชื่อใน Google Sheet */
export async function hrNicknames(ids: string[]): Promise<Record<string, string>> {
  if (!hrEnabled() || !ids.length) return {};
  try {
    const staff = (await sql`SELECT id, lower(trim(email)) AS email FROM staff_users WHERE id = ANY(${ids}) AND coalesce(trim(email), '') <> ''`) as { id: string; email: string }[];
    const emps = (await hr()`SELECT lower(trim(email)) AS email, nickname FROM employees WHERE status <> 'resigned' AND lower(trim(email)) = ANY(${staff.map((s) => s.email)})`) as { email: string; nickname: string | null }[];
    return Object.fromEntries(staff.flatMap((s) => { const m = emps.filter((e) => e.email === s.email); return m.length === 1 && m[0].nickname ? [[s.id, m[0].nickname]] : []; }));
  } catch (e) { console.error("[hrNicknames]", e); return {}; }
}
export type HrOff = { linked: string[]; days: { staff: string; date: string; kind: HrOffKind }[]; failed?: boolean };
const offCache = new Map<string, { at: number; v: HrOff }>();
export async function hrOffDays(ids: string[], from: string, to: string, fresh = false): Promise<HrOff> {
  if (!hrEnabled() || !ids.length) return { linked: [], days: [] };
  const k = `${from}|${to}|${[...ids].sort().join()}`, had = offCache.get(k);
  if (!fresh && had && Date.now() - had.at < 60_000) return had.v;
  try {
    const staff = (await sql`SELECT id, full_name, branch_name, lower(trim(email)) AS email FROM staff_users WHERE id = ANY(${ids}) AND branch_name IS NOT NULL AND coalesce(trim(email), '') <> ''`) as { id: string; full_name: string; branch_name: string; email: string }[];
    const emps = staff.length ? (await hr()(
      `SELECT e.id, lower(trim(e.email)) AS email, concat(e.first_name, ' ', e.last_name) AS name, b.name AS branch, e.branch_id, e.department_id FROM employees e LEFT JOIN positions p ON p.id = e.position_id JOIN branches b ON b.id = e.branch_id
       WHERE ${ROSTER_STAFF} AND lower(trim(e.email)) = ANY($1)`, [staff.map((s) => s.email)])) as { id: number; email: string; name: string; branch: string; branch_id: number; department_id: number | null }[] : [];
    // อีเมลเดียวกันหลายคนใน KIN HR = ใช้คนที่ชื่อตรงกับบัญชี (ไม่ตรง = ไม่จับคู่ ไม่เดา)
    const nm = (x: string) => x.replace(/\s+/g, "");
    const pairs = staff.flatMap((s) => { const m = emps.filter((x) => x.email === s.email), e = m.length > 1 ? m.filter((x) => nm(x.name) === nm(s.full_name)) : m; return e.length === 1 && sameBranch(e[0].branch, s.branch_name) ? [{ staff: s.id, hrId: Number(e[0].id), team: `${e[0].branch_id}|${e[0].department_id ?? ""}` }] : []; });
    const v: HrOff = { linked: pairs.map((p) => p.staff), days: [] };
    if (pairs.length) {
      const hrIds = pairs.map((p) => p.hrId);
      const [asg, reqs, lasts] = (await Promise.all([
        // ดูเวรก่อนและหลังช่วงด้วย (รู้ว่าช่องว่างอยู่ระหว่างช่วงที่จัดเวรแล้วไหม)
        hr()`SELECT employee_id, date::text AS date, shift_id FROM shift_assignments WHERE employee_id = ANY(${hrIds}) AND date BETWEEN ${from}::date - 60 AND ${to}::date + 60`,
        hr()`SELECT employee_id, date::text AS date, kind::text AS kind, status::text AS status FROM day_off_requests WHERE employee_id = ANY(${hrIds}) AND date BETWEEN ${from}::date AND ${to}::date AND status <> 'rejected'`,
        // วันสุดท้ายที่แผนกจัดเวรไว้ (มีเวรตั้งแต่ 2 คน · คนเดียวใส่ล่วงหน้าไม่นับ)
        hr()`SELECT x.branch_id, x.department_id, max(x.date)::text AS last FROM (
            SELECT e.branch_id, e.department_id, a.date FROM shift_assignments a JOIN employees e ON e.id = a.employee_id
            WHERE a.shift_id IS NOT NULL AND e.branch_id = ANY(${[...new Set(emps.map((e) => Number(e.branch_id)))]}) AND a.date BETWEEN ${from}::date - 60 AND ${to}::date + 60
            GROUP BY 1, 2, 3 HAVING count(*) >= 2) x GROUP BY 1, 2`,
      ])) as [{ employee_id: number; date: string; shift_id: number | null }[], { employee_id: number; date: string; kind: "must" | "prefer"; status: string }[], { branch_id: number; department_id: number | null; last: string }[]];
      const lastOf = new Map(lasts.map((l) => [`${l.branch_id}|${l.department_id ?? ""}`, l.last]));
      for (const p of pairs) {
        const a = asg.filter((x) => Number(x.employee_id) === p.hrId);
        const days = offDays({
          work: new Set(a.filter((x) => x.shift_id != null).map((x) => x.date)), none: new Set(a.filter((x) => x.shift_id == null).map((x) => x.date)),
          req: new Map(reqs.filter((x) => Number(x.employee_id) === p.hrId).map((x) => [x.date, { kind: x.kind, approved: x.status === "approved" }])), last: lastOf.get(p.team) ?? null,
        }, from, to);
        for (const d of days) v.days.push({ staff: p.staff, ...d });
      }
    }
    if (offCache.size > 200) offCache.clear();
    offCache.set(k, { at: Date.now(), v });
    return v;
  } catch (e) {
    console.error("[hrOffDays]", e);
    return had ? { ...had.v, failed: true } : { linked: [], days: [], failed: true };
  }
}

/** กะของ KIN HR → เวรของ KIN Care */
export const hrShiftKeys = (start: string, end: string) => (start === end ? ["เช้า", "ดึก"] : end < start ? ["ดึก"] : ["เช้า"]);

const last = new Map<string, number>();
const word = (l: string[]) => (l.length === 2 ? "เช้า+ดึก" : l[0] ?? "หยุด");
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

/**
 * คัดลอกเวรจาก KIN HR ลง staff_shifts ของพยาบาลที่อีเมลตรงกับพนักงานตามตารางเวรใน KIN HR · ช่วง from–to (รวมทั้งสองวัน)
 * คืน null = ไม่ได้ดึง (ไม่ได้ตั้งค่า / เพิ่งดึงไป) · error = ดึงไม่สำเร็จ (ข้อมูลเดิมยังอยู่)
 */
export async function syncHr(req: NextRequest, from: string, to: string, force = false): Promise<{ changed: number; error?: string } | null> {
  if (!hrEnabled()) return null;
  const k = `${from}|${to}`;
  if (!force && Date.now() - (last.get(k) ?? 0) < 60_000) return null;
  last.set(k, Date.now());
  try {
    // พยาบาล + นักบำบัดที่ติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย" ใน KIN HR (ทำงานพยาบาลด้วย จึงต้องอยู่ในเวร)
    const dual = [...(await hrDualEmails())];
    const staff = (await sql`SELECT id, full_name, branch_name, lower(trim(email)) AS email FROM staff_users
      WHERE status = 'ทำงาน' AND branch_name IS NOT NULL AND (access_level = ANY(${ROSTER_ROLES}) OR lower(trim(email)) = ANY(${dual})) AND coalesce(trim(email), '') <> ''`) as { id: string; full_name: string; branch_name: string; email: string }[];
    if (!staff.length) return { changed: 0 };
    const emps = (await hr()(
      `SELECT e.id, lower(trim(e.email)) AS email, b.name AS branch FROM employees e LEFT JOIN positions p ON p.id = e.position_id JOIN branches b ON b.id = e.branch_id
       WHERE ${ROSTER_STAFF} AND lower(trim(e.email)) = ANY($1)`, [staff.map((s) => s.email)])) as { id: number; email: string; branch: string }[];
    // จับคู่เฉพาะคนที่สาขาตรงกันทั้งสองระบบ · เวรของสาขาที่ยังจัดใน KIN Care ไม่ถูกแตะ
    const pairs = staff.flatMap((s) => { const e = emps.filter((x) => x.email === s.email); return e.length === 1 && sameBranch(e[0].branch, s.branch_name) ? [{ ...s, hrId: Number(e[0].id) }] : []; });
    if (!pairs.length) return { changed: 0 };
    const rows = (await hr()`SELECT a.employee_id, a.date::text AS date, s.start_time, s.end_time FROM shift_assignments a JOIN shifts s ON s.id = a.shift_id
      WHERE a.employee_id = ANY(${pairs.map((p) => p.hrId)}) AND a.date BETWEEN ${from}::date AND ${to}::date`) as { employee_id: number; date: string; start_time: string; end_time: string }[];
    const want = new Map<string, string[]>(); // "staffId|date" → เวร
    for (const p of pairs) for (const r of rows.filter((x) => Number(x.employee_id) === p.hrId)) {
      const key = `${p.id}|${r.date}`;
      want.set(key, [...new Set([...(want.get(key) ?? []), ...hrShiftKeys(r.start_time, r.end_time)])]);
    }
    const cur = (await sql`SELECT staff_id, shift_date::text AS date, shift FROM staff_shifts WHERE staff_id = ANY(${pairs.map((p) => p.id)}) AND shift_date BETWEEN ${from}::date AND ${to}::date`) as { staff_id: string; date: string; shift: string }[];
    const have = new Map<string, string[]>();
    for (const c of cur) { const key = `${c.staff_id}|${c.date}`; have.set(key, [...(have.get(key) ?? []), c.shift]); }
    const queries = [];
    const notes = new Map<string, string[]>(); // staffId → "12/12 หยุด→เช้า"
    for (const key of [...new Set([...want.keys(), ...have.keys()])].sort((a, b) => a.split("|")[1].localeCompare(b.split("|")[1]))) {
      const [sid, date] = key.split("|");
      const p = pairs.find((x) => x.id === sid)!;
      const w = ["เช้า", "ดึก"].filter((s) => want.get(key)?.includes(s)), h = ["เช้า", "ดึก"].filter((s) => have.get(key)?.includes(s));
      const add = w.filter((s) => !h.includes(s)), del = h.filter((s) => !w.includes(s));
      if (!add.length && !del.length) continue;
      for (const s of add) queries.push(sql`INSERT INTO staff_shifts (id, branch_name, staff_id, staff_name, shift_date, shift, created_by) VALUES (${randomUUID()}, ${p.branch_name}, ${sid}, ${p.full_name}, ${date}::date, ${s}, 'KIN HR') ON CONFLICT DO NOTHING`);
      for (const s of del) queries.push(sql`DELETE FROM staff_shifts WHERE staff_id = ${sid} AND shift_date = ${date}::date AND shift = ${s}`);
      notes.set(sid, [...(notes.get(sid) ?? []), `${dm(date)} ${word(h)}→${word(w)}`]);
    }
    if (queries.length) await sql.transaction(queries);
    await audit(req, null, [...notes].map(([sid, n]) => {
      const p = pairs.find((x) => x.id === sid)!;
      return { area: "roster", action: "update", recordId: `hr:${sid}`, branch: p.branch_name,
        summary: `ดึงเวรจาก KIN HR · ${p.full_name} ${n.length} วัน: ${n.slice(0, 12).join(", ")}${n.length > 12 ? ` และอีก ${n.length - 12} วัน` : ""}`, after: { days: n } };
    }), "KIN HR (ดึงตารางเวรอัตโนมัติ)");
    return { changed: notes.size };
  } catch (e) {
    console.error("[hrSync]", e);
    return { changed: 0, error: "ดึงตารางเวรจาก KIN HR ไม่สำเร็จ · แสดงตารางล่าสุดที่ดึงไว้" };
  }
}
