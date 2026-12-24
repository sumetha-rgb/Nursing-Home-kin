import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { can } from "@/lib/perms";
import { pushTo } from "@/lib/push";
import { THERAPIST_ROLES, type SessionUser } from "@/lib/roles";
import { hrDualEmails, hrNicknames } from "@/lib/hrSync";
import { diffDays, nameKey, parseTab, pushText, resolve, SHEET_BRANCHES, type SheetCase, type SheetDay, type SheetTab } from "@/lib/rehabSheet";
import { keyHash, loadSheets, noTable, type SheetLog, type SheetRow } from "@/lib/rehabSheetServer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * ตารางทีมฟื้นฟูจาก Google Sheet (24 ธ.ค. 2569 · กติกาอ่าน/จับคู่ใน lib/rehabSheet)
 *  POST { key, gid, name, url, gids, values, merges, bg }   สคริปต์ในชีตส่งแท็บที่เพิ่งแก้ (ไม่มีการเข้าระบบ · ใช้รหัสของชีต)
 *  GET  ?branch=                       สถานะการเชื่อม + รายการที่ต้องจับคู่ (สิทธิ์ จ่ายเคสทีมฟื้นฟู)
 *  POST { op: "connect", branch }      สร้างรหัสใหม่ (รหัสเดิมใช้ไม่ได้ทันที) · รหัสแสดงครั้งเดียว ในระบบเก็บเฉพาะค่าแฮช
 *  POST { op: "toggle", branch, on }   หยุดใช้/ใช้ตารางจากชีต (ข้อมูลที่จับคู่ไว้ไม่หาย)
 *  POST { op: "names", branch, items: [{ kind, name, ref }] }   จับคู่ชื่อ · ref null = ไม่ต้องดึง / ไม่อยู่ในระบบ · ref "" = ล้างที่จับคู่ไว้
 */
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const NO_TABLE = "ยังไม่ได้สร้างตาราง rehab_sheets ในฐานข้อมูล";
const TODAY = "(now() AT TIME ZONE 'Asia/Bangkok')::date";
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** แจ้งเตือนเฉพาะนัดวันนี้ถึงพรุ่งนี้ (ตอนหัวหน้าลงตารางทั้งสัปดาห์จะได้ไม่เด้งทุกนาที) · วันถัดไปตารางเปลี่ยนให้เงียบ ๆ */
const PUSH_DAYS = 1;
const MAX_BODY = 3_000_000;

const casesOf = (branch: string) => sql(`SELECT c.id, c.resident_id, c.resident_name, c.name, c.total, c.used FROM physio_courses c LEFT JOIN residents r ON r.id = c.resident_id
  WHERE c.branch_name = $1 AND c.used < c.total AND coalesce(c.status, '') <> 'ปิดคอร์ส' AND coalesce(r.status, '') NOT LIKE 'ย้ายออก%' ORDER BY c.created_at`, [branch]) as unknown as Promise<SheetCase[]>;
const residentsOf = (branch: string) => sql(`SELECT id, full_name AS name, nullif(trim(room), '-') AS room FROM residents WHERE branch_name = $1 AND coalesce(status, '') NOT LIKE 'ย้ายออก%' ORDER BY room, full_name`, [branch]) as unknown as Promise<{ id: string; name: string; room: string | null }[]>;
const addLog = (branch: string, x: SheetLog) => sql(`UPDATE rehab_sheets SET log = (SELECT coalesce(jsonb_agg(q.x ORDER BY q.o), '[]') FROM (SELECT t.x, t.o FROM jsonb_array_elements($2::jsonb || log) WITH ORDINALITY t(x, o) ORDER BY t.o LIMIT 50) q) WHERE branch = $1`, [branch, JSON.stringify([x])]);
const nowTh = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 16).replace("T", " ");

/** รับ 1 แท็บจากชีต */
async function sync(req: NextRequest, b: Record<string, unknown>) {
  const key = str(b.key, 100);
  if (key.length < 20) return bad("รหัสไม่ถูกต้อง", 401);
  const [hit] = (await sql(`SELECT branch, is_on, ${TODAY}::text AS today, since::text AS since FROM rehab_sheets WHERE key_hash = $1`, [keyHash(key)])) as { branch: string; is_on: boolean; today: string; since: string }[];
  if (!hit) return bad("รหัสไม่ถูกต้อง หรือมีการสร้างรหัสใหม่แล้ว", 401);
  const { branch, today } = hit, tab: SheetTab = { gid: str(b.gid, 30), name: str(b.name, 100), values: b.values as string[][], merges: b.merges as number[][], bg: b.bg as number[][] };
  const url = str(b.url, 300), okUrl = /^https:\/\/docs\.google\.com\/spreadsheets\//.test(url) ? url : null;
  const seen = (tabName: string | null) => sql(`UPDATE rehab_sheets SET last_at = now(), last_tab = coalesce($2, last_tab), sheet_url = coalesce($3, sheet_url) WHERE branch = $1`, [branch, tabName, okUrl]);
  // แท็บที่คัดลอกไว้ (ชื่อขึ้นต้น สำเนา) และแท็บที่ไม่ใช่ตาราง = ไม่อ่าน
  const p = !tab.gid || /^(สำเนา|copy of)/i.test(tab.name) ? null : parseTab(tab);
  if (!p) { await seen(null); return NextResponse.json({ ok: true, skipped: true }); }
  const from = plus(today, -7), gids = (Array.isArray(b.gids) ? b.gids : []).map(String).slice(0, 500);
  const [had, cases, residents] = await Promise.all([loadSheets(branch, from, false), casesOf(branch), residentsOf(branch)]);
  const was = had[0], own = (await sql(`SELECT day::text AS day, gid FROM rehab_sheet_days WHERE branch = $1 AND day >= $2::date`, [branch, from])) as { day: string; gid: string }[];
  const gone = (g: string) => gids.length > 0 && !gids.includes(g);
  // วันเดียวกันอยู่ใน 2 แท็บ = ใช้แท็บเดิม
  const take = p.days.filter((d) => d.date >= from && !own.some((o) => o.day === d.date && o.gid !== tab.gid && !gone(o.gid)));
  const clash = p.days.filter((d) => d.date >= from && !take.includes(d));
  // วันที่หายไปจากแท็บนี้ (เปลี่ยนวันที่) หรือแท็บถูกลบ = เอาออก · หัววันที่ผิดอยู่ = ยังไม่ลบอะไร กันนัดหายตอนกำลังแก้
  const drop = own.filter((o) => o.day >= today && !take.some((d) => d.date === o.day) && (gone(o.gid) || (o.gid === tab.gid && !p.bad.length))).map((o) => o.day);
  const put = take.map((d) => sql(`INSERT INTO rehab_sheet_days (branch, day, gid, data) VALUES ($1, $2::date, $3, $4::jsonb)
      ON CONFLICT (branch, day) DO UPDATE SET gid = EXCLUDED.gid, data = EXCLUDED.data, updated_at = now() WHERE rehab_sheet_days.data IS DISTINCT FROM EXCLUDED.data OR rehab_sheet_days.gid <> EXCLUDED.gid`, [branch, d.date, tab.gid, JSON.stringify(d)]));
  await sql.transaction([...put, ...(drop.length ? [sql(`DELETE FROM rehab_sheet_days WHERE branch = $1 AND day = ANY($2::date[])`, [branch, drop])] : []), seen(tab.name)]);

  // เทียบเฉพาะวันที่เคยรับแล้ว (รับครั้งแรก/สัปดาห์ใหม่ = ไม่แจ้ง)
  const old = (was?.days ?? []).filter((d) => d.date >= today), both = new Set(old.map((d) => d.date));
  const names = was?.names ?? { staff: {}, resident: {}, course: {} };
  const now: SheetDay[] = [...take.filter((d) => both.has(d.date)), ...old.filter((d) => !take.some((x) => x.date === d.date) && !drop.includes(d.date))];
  const a = resolve(old, names, cases, residents).placed, z = resolve(now, names, cases, residents).placed;
  const all = diffDays(a, z, today), until = plus(today, PUSH_DAYS), soon = hit.is_on ? diffDays(a.filter((x) => x.date <= until), z.filter((x) => x.date <= until), today) : [];
  const n = all.reduce((s, x) => s + x.lines.length, 0), fresh = take.filter((d) => d.date >= today && !both.has(d.date)).length;
  await Promise.all(soon.map((x) => pushTo([x.tid], { title: "ตารางทีมฟื้นฟูเปลี่ยน", body: pushText(x.lines), url: "/staff", tag: `physio-sheet-${x.tid}` })));
  const notes = [...(fresh ? [`รับตารางใหม่ ${fresh} วัน`] : []), ...(n ? [`เปลี่ยน ${n} นัด${soon.length ? ` · แจ้งเตือน ${soon.length} คน` : ""}`] : []), ...(drop.length ? [`เอาออก ${drop.length} วัน`] : []), ...(p.bad.length ? [`หัววันที่ต้องแก้ ${p.bad.length} ช่อง`] : []), ...(clash.length ? [`${clash.length} วันซ้ำกับแท็บอื่น ใช้แท็บเดิม`] : [])];
  if (notes.length) {
    await addLog(branch, { at: nowTh(), tab: tab.name, text: notes.join(" · "), lines: [...all.flatMap((x) => x.lines.map((l) => `${x.tname}: ${l}`)), ...p.bad.map((x) => `ช่อง ${x.cell}: ${x.why}`)].slice(0, 20) });
    if (n || drop.length) await audit(req, null, [{ area: "physio", action: "update", recordId: `sheet:${branch}`, branch, summary: `Google Sheet ตารางทีมฟื้นฟู (${tab.name}): ${notes.join(" · ")}` }], "Google Sheet");
  }
  return NextResponse.json({ ok: true, days: take.length, changed: n });
}

/** สาขาที่จัดการได้: ผู้บริหาร = เลือกได้ · คนอื่น = สาขาตัวเอง */
const branchOf = (me: SessionUser, want: string) => { const b = me.role === "Global Admin" ? want : me.branch ?? ""; return SHEET_BRANCHES.includes(b) ? b : null; };

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดตารางทีมฟื้นฟู");
  const branch = branchOf(me, req.nextUrl.searchParams.get("branch") ?? "");
  if (!branch) return bad("สาขานี้ยังไม่ได้ใช้ตารางจาก Google Sheet");
  try {
    await sql`SELECT 1 FROM rehab_sheets LIMIT 1`;
  } catch (e) { if (noTable(e)) return NextResponse.json({ ready: false }); throw e; }
  const [{ d: today }] = (await sql(`SELECT ${TODAY}::text AS d`)) as { d: string }[];
  const [st] = await loadSheets(branch, today, false);
  if (!st) return NextResponse.json({ ready: true, sheet: null });
  const [cases, residents, staff] = await Promise.all([casesOf(branch), residentsOf(branch),
    sql(`SELECT id, full_name AS name, coalesce(branch_name, '') AS branch, access_level AS role FROM staff_users s WHERE coalesce(status, 'ทำงาน') = 'ทำงาน' AND (access_level = ANY($1) OR (access_level IN ('Nurse', 'Nurse Aide', 'Head Nurse') AND ('physio.record' = ANY(coalesce(permissions, '{}')) OR lower(trim(email)) = ANY($2::text[])))) ORDER BY (branch_name = $3) DESC, full_name`,
      [THERAPIST_ROLES, [...(await hrDualEmails())], branch]) as unknown as Promise<{ id: string; name: string; branch: string; role: string }[]>]);
  const r = resolve(st.days, st.names, cases, residents), nk = await hrNicknames(staff.map((s) => s.id));
  const nicks = new Map<string, { nick: string; units: string[]; n: number }>();
  for (const d of st.days) for (const x of d.nicks) { const v = nicks.get(x.nick) ?? { nick: x.nick, units: [], n: 0 }; if (x.unit && !v.units.includes(x.unit)) v.units.push(x.unit); nicks.set(x.nick, v); }
  for (const d of st.days) for (const a of d.appts) { const v = nicks.get(a.nick); if (v) v.n++; }
  /** แนะนำเมื่อมีคนเดียวเท่านั้น: ชื่อเล่นใน KIN HR ตรงกัน หรือชื่อจริงตรงกัน */
  const guess = (nick: string) => { const k = nameKey(nick), m = staff.filter((s) => nameKey(nk[s.id] ?? "") === k || nameKey(s.name.split(/\s+/)[0]) === k); return m.length === 1 ? m[0].id : null; };
  const { days: _d, names, ...sheet } = st;
  return NextResponse.json({
    ready: true, sheet: sheet as SheetRow, today, dates: r.dates, appts: st.days.reduce((s, d) => s + d.appts.length, 0),
    linked: r.placed.filter((x) => x.course).length, staff: [...nicks.values()].map((x) => ({ ...x, ref: x.nick in names.staff ? names.staff[x.nick]?.id ?? null : undefined, guess: x.nick in names.staff ? undefined : guess(x.nick) })),
    todo: { ...r.todo, resident: r.todo.resident.map((x) => { const m = residents.filter((p) => p.room && p.room.replace(/\s/g, "") === x.room); return { ...x, guess: m.length === 1 ? m[0].id : null }; }) },
    // ที่จับคู่ไว้แล้ว (แก้ได้) · ชื่อในชีตเก็บเป็นชื่อที่ตัดช่องว่าง
    matched: Object.entries(names.resident).map(([k, ref]) => ({ key: k, ref, name: st.days.flatMap((d) => d.appts).find((a) => nameKey(a.name) === k)?.name ?? k })),
    therapists: staff, residents,
  });
}

export async function POST(req: NextRequest) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return bad("ข้อมูลใหญ่เกินไป", 413);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (!b.op) return await sync(req, b);
    const me = await currentUser(req);
    if (!me) return unauthorized();
    if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดตารางทีมฟื้นฟู");
    const branch = branchOf(me, str(b.branch, 80));
    if (!branch) return bad("สาขานี้ยังไม่ได้ใช้ตารางจาก Google Sheet");
    const log = (summary: string) => audit(req, me, [{ area: "physio", action: "update", recordId: `sheet:${branch}`, branch, summary }]);
    if (b.op === "connect") {
      const key = randomBytes(32).toString("base64url");
      await sql`INSERT INTO rehab_sheets (branch, key_hash, key_hint, created_by) VALUES (${branch}, ${keyHash(key)}, ${key.slice(-4)}, ${me.name})
        ON CONFLICT (branch) DO UPDATE SET key_hash = EXCLUDED.key_hash, key_hint = EXCLUDED.key_hint`;
      await log("สร้างรหัสเชื่อม Google Sheet ตารางทีมฟื้นฟู");
      return NextResponse.json({ ok: true, key });
    }
    if (b.op === "toggle") {
      const on = b.on === true;
      // เปิดใช้อีกครั้ง = เริ่มนับจากวันนี้ (วันที่หยุดไปใช้แผนในระบบ)
      const r = await sql(`UPDATE rehab_sheets SET is_on = $2, since = CASE WHEN $2 AND NOT is_on THEN ${TODAY} ELSE since END WHERE branch = $1 RETURNING branch`, [branch, on]);
      if (!r.length) return bad("ยังไม่ได้เชื่อมชีต", 404);
      await log(on ? "ใช้ตารางทีมฟื้นฟูจาก Google Sheet" : "หยุดใช้ตารางทีมฟื้นฟูจาก Google Sheet");
      return NextResponse.json({ ok: true });
    }
    if (b.op === "names") {
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200).map((x: Record<string, unknown>) => ({ kind: str(x?.kind, 10), name: str(x?.name, 160), ref: x?.ref === null ? null : str(x?.ref, 80) }));
      if (!items.length || items.some((x) => !["staff", "resident", "course"].includes(x.kind) || !x.name || (x.kind === "course" && x.ref === null))) return bad("ข้อมูลจับคู่ไม่ครบ");
      const refs = (k: string) => [...new Set(items.filter((x) => x.kind === k && x.ref).map((x) => x.ref as string))];
      const [s, r, c] = await Promise.all([sql`SELECT id FROM staff_users WHERE id = ANY(${refs("staff")})`, sql`SELECT id FROM residents WHERE branch_name = ${branch} AND id = ANY(${refs("resident")})`, sql`SELECT id, resident_id FROM physio_courses WHERE branch_name = ${branch} AND id = ANY(${refs("course")})`]) as { id: string; resident_id?: string }[][];
      if (s.length < refs("staff").length || r.length < refs("resident").length || c.length < refs("course").length) return bad("ไม่พบบัญชี ผู้รับบริการ หรือคอร์สที่เลือก", 404);
      if (items.some((x) => x.kind === "course" && x.ref && c.find((y) => y.id === x.ref)?.resident_id !== x.name.split("|")[0])) return bad("คอร์สที่เลือกไม่ใช่ของผู้รับบริการคนนี้");
      await sql.transaction(items.map((x) => x.ref === "" ? sql`DELETE FROM rehab_sheet_names WHERE branch = ${branch} AND kind = ${x.kind} AND name = ${x.name}`
        : sql`INSERT INTO rehab_sheet_names (branch, kind, name, ref, made_by) VALUES (${branch}, ${x.kind}, ${x.name}, ${x.ref}, ${me.name}) ON CONFLICT (branch, kind, name) DO UPDATE SET ref = EXCLUDED.ref, made_by = EXCLUDED.made_by, made_at = now()`));
      await log(`จับคู่ชื่อใน Google Sheet ตารางทีมฟื้นฟู ${items.length} รายการ`);
      return NextResponse.json({ ok: true });
    }
    return bad("ไม่รู้จักคำสั่งนี้");
  } catch (e) {
    if (noTable(e)) return bad(NO_TABLE, 503);
    console.error("[rehab-sheet]", e);
    return bad("บันทึกไม่สำเร็จ", 500);
  }
}
