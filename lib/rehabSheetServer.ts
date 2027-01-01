// ใช้ฝั่ง server เท่านั้น: ตารางทีมฟื้นฟูจาก Google Sheet ในฐานข้อมูล (กติกาอ่าน/จับคู่อยู่ใน lib/rehabSheet)
import { createHash } from "node:crypto";
import { sql } from "./db";
import { carryBy, carrySql } from "./physioPackages";
import { randomUUID } from "node:crypto";
import { WAIT_CONTRACT } from "./rooms";
import { nameKey, newNames, resolve, SHEET_BRANCHES, sheetStarts, unitSeries, type UnitRow, type OldDay, type SheetCase, type SheetDay, type SheetNames, type SheetStart } from "./rehabSheet";

export type SheetLog = { at: string; tab: string; text: string; lines?: string[] };
export type SheetRow = { branch: string; on: boolean; since: string; url: string | null; last_at: string | null; last_tab: string | null; key_hint: string | null; log: SheetLog[] };
type Person = { id: string; name: string; room: string | null; wait?: boolean };
export type SheetState = SheetRow & { days: SheetDay[]; old: OldDay[]; names: SheetNames; residents: Person[] };
export const keyHash = (k: string) => createHash("sha256").update(k).digest("hex");
const TH = (c: string) => `to_char(${c} AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI')`;
const COLS = `branch, is_on AS "on", since::text AS since, sheet_url AS url, ${TH("last_at")} AS last_at, last_tab, key_hint, log`;
/** ยังไม่ได้สร้างตาราง = ยังไม่ใช้ชีต (หน้าอื่นทำงานปกติ) */
export const noTable = (e: unknown) => /rehab_sheet/.test(String((e as Error)?.message ?? "")) && /does not exist/.test(String((e as Error)?.message ?? ""));

export const namesOf = (rows: { kind: string; name: string; ref: string | null; ref_name: string | null }[]): SheetNames => {
  const o: SheetNames = { staff: {}, resident: {}, course: {} };
  for (const r of rows) {
    if (r.kind === "staff") o.staff[r.name] = r.ref ? { id: r.ref, name: r.ref_name ?? "-" } : null;
    else if (r.kind === "resident") o.resident[r.name] = r.ref;
    else if (r.kind === "course" && r.ref) o.course[r.name] = r.ref;
  }
  return o;
};
/** ชีตนับแยกเป็นชุดของใครบ้าง (ดู unitSeries) · คนเดียวกัน = รหัสในทะเบียน ถ้ายังไม่มีใช้ชื่อ */
const splitOf = (rows: UnitRow[], names: SheetNames, residents: Person[]) => {
  const by = new Map<string, string | null>();
  for (const r of residents) { const k = nameKey(r.name); by.set(k, by.has(k) ? null : r.id); }
  return unitSeries(rows, (n) => { const k = nameKey(n); return names.resident[k] ?? by.get(k) ?? k; });
};
/** ชีตของสาขา (ไม่ระบุ = ทุกสาขาที่เชื่อม) · days ตั้งแต่ from · onlyOn = เฉพาะที่เปิดใช้อยู่ */
export async function loadSheets(branch: string | null, from: string, onlyOn = true): Promise<SheetState[]> {
  try {
    const rows = (await sql(`SELECT ${COLS},
        coalesce((SELECT json_agg(d.data ORDER BY d.day) FROM rehab_sheet_days d WHERE d.branch = s.branch AND d.day >= greatest($2::date, s.since)), '[]') AS days,
        coalesce((SELECT json_agg(json_build_object('date', d.day, 'appts', (SELECT coalesce(json_agg(json_build_object('nick', a->'nick', 'unit', a->'unit', 'service', a->'service', 'name', a->'name', 'no', a->'no', 'total', a->'total', 's', a->'s')), '[]') FROM jsonb_array_elements(d.data->'appts') a WHERE a->>'no' ~ '[0-9]')) ORDER BY d.day)
          FROM rehab_sheet_days d WHERE d.branch = s.branch AND d.day >= $2::date AND d.day < s.since), '[]') AS old,
        coalesce((WITH x AS (SELECT d.day::text AS date, a->>'name' AS name, (a->>'total')::int AS total, a->>'unit' AS unit, a->>'no' AS no FROM rehab_sheet_days d, jsonb_array_elements(d.data->'appts') a
            WHERE d.branch = s.branch AND d.day >= (now() AT TIME ZONE 'Asia/Bangkok')::date - 42 AND a->>'service' IS DISTINCT FROM 'PMS' AND a->>'no' ~ '^[0-9]' AND a->>'total' ~ '^[0-9]+$')
          SELECT json_agg(json_build_array(x.name, x.total, x.unit, x.date, x.no) ORDER BY x.date) FROM x WHERE (x.name, x.total) IN (SELECT y.name, y.total FROM x y GROUP BY 1, 2 HAVING count(DISTINCT y.unit) > 1)), '[]') AS units,
        coalesce((SELECT json_agg(json_build_object('kind', n.kind, 'name', n.name, 'ref', n.ref, 'ref_name', u.full_name)) FROM rehab_sheet_names n LEFT JOIN staff_users u ON n.kind = 'staff' AND u.id = n.ref WHERE n.branch = s.branch), '[]') AS names,
        coalesce((SELECT json_agg(json_build_object('id', r.id, 'name', r.full_name, 'room', nullif(trim(r.room), '-'), 'wait', coalesce(r.status, '') LIKE 'รอเปิดสัญญา%') ORDER BY r.room, r.full_name) FROM residents r WHERE r.branch_name = s.branch AND coalesce(r.status, '') NOT LIKE 'ย้ายออก%'), '[]') AS residents
      FROM rehab_sheets s WHERE ($1::text IS NULL OR s.branch = $1) AND (s.is_on OR NOT $3::boolean)`, [branch, from, onlyOn])) as unknown as (SheetRow & { days: SheetDay[]; old: OldDay[]; residents: Person[]; units?: UnitRow[]; names: Parameters<typeof namesOf>[0] })[];
    return rows.map(({ units, ...r }) => { const names = namesOf(r.names); return { ...r, names: { ...names, split: splitOf(units ?? [], names, r.residents) } }; });
  } catch (e) { if (!noTable(e)) console.error("[rehabSheet] อ่านไม่สำเร็จ", e); return []; }
}
/** วันไหนบ้างที่สาขานี้ใช้ตารางจากชีต (ใช้ล็อกการแก้ในระบบ) */
export async function sheetCovers(branch: string | null, dates: string[]): Promise<Set<string>> {
  if (!branch || !dates.length) return new Set();
  try {
    const r = (await sql(`SELECT d.day::text AS d FROM rehab_sheet_days d JOIN rehab_sheets s ON s.branch = d.branch WHERE s.is_on AND d.branch = $1 AND d.day >= s.since AND d.day = ANY($2::date[])`, [branch, dates])) as { d: string }[];
    return new Set(r.map((x) => x.d));
  } catch (e) { if (!noTable(e)) console.error("[rehabSheet] อ่านไม่สำเร็จ", e); return new Set(); }
}
export const casesOf = (branch: string) => sql(`SELECT c.id, c.resident_id, c.resident_name, c.name, c.total, c.used, ${carrySql("c")} AS carry FROM physio_courses c LEFT JOIN residents r ON r.id = c.resident_id
  WHERE c.branch_name = $1 AND c.used < c.total AND coalesce(c.status, '') <> 'ปิดคอร์ส' AND coalesce(r.status, '') NOT LIKE 'ย้ายออก%' ORDER BY c.created_at`, [branch]) as unknown as Promise<SheetCase[]>;
/** จำนวนครั้งตามชีต (branch ว่าง = ทุกสาขาที่เชื่อม) · ใช้ค่าเดียวกันทั้งตอนแสดงและตอนตัดคอร์ส */
export const startsOf = async (branch: string | null, today: string): Promise<Map<string, SheetStart>> => (await startsAt(branch, today))();
/** แบบลองเลือกคอร์สก่อนบันทึก: pick = คอร์สที่กำลังจะเลือก { "ผู้รับบริการ|จำนวนครั้ง": คอร์ส } */
export async function startsAt(branch: string | null, today: string): Promise<(pick?: Record<string, string>) => Map<string, SheetStart>> {
  if (branch && !SHEET_BRANCHES.includes(branch)) return () => new Map();
  const from = new Date(Date.parse(today) - 42 * 864e5).toISOString().slice(0, 10), all = await loadSheets(branch, from);
  const got = await Promise.all(all.map(async (s) => ({ s, cases: await casesOf(s.branch) })));
  return (pick) => new Map(got.flatMap(({ s, cases }) => [...sheetStarts([...s.old, ...s.days], pick ? { ...s.names, course: { ...s.names.course, ...pick } } : s.names, cases, s.residents, today)]));
}
/** วันนี้ชีตลงนัดของคอร์สนี้ไว้กี่นัด (ตัดคอร์สได้วันละเท่านั้นครั้ง เช่น PT และ OT วันเดียวกัน) · ไม่ได้ใช้ชีต = 0 */
export async function sheetSlots(branch: string, courseId: string, today: string): Promise<number> {
  const [s] = await loadSheets(branch, today);
  const days = s?.days.filter((d) => d.date === today) ?? [];
  return days.length ? resolve(days, s.names, await casesOf(branch), s.residents, true).placed.filter((p) => p.course === courseId).length : 0;
}
/** ชื่อในชีต (7 วันก่อนเป็นต้นไป) ที่ยังไม่มีในทะเบียนของสาขา */
export async function sheetNewNames(s: SheetState) {
  const days = (await sql(`SELECT day::text AS day, data FROM rehab_sheet_days WHERE branch = $1`, [s.branch])) as { day: string; data: SheetDay }[];
  return newNames(days.map((d) => ({ ...d.data, date: d.day })), s.names, s.residents);
}
/**
 * เพิ่มชื่อจากชีตเป็นผู้รับบริการสถานะ รอเปิดสัญญา (ยังไม่ออก HN ยังไม่นับเตียง) พร้อมจับคู่ชื่อในชีตไว้กับคนนี้ แคชเชียร์แก้ชื่อตอนเปิดสัญญาแล้วนัดยังตามไป
 *  ชื่อเดียวกันมีในสาขาแล้ว = ไม่เพิ่ม (กันกดซ้ำหรือสองคนกดพร้อมกัน)
 */
export async function addPeople(branch: string, list: { key: string; name: string; room: string }[], by: string): Promise<string[]> {
  if (!list.length) return [];
  const res = (await sql.transaction([sql(`SELECT pg_advisory_xact_lock(hashtext('rehab_sheet_people'))`), ...list.map((x) => sql(`WITH n AS (
      INSERT INTO residents (id, full_name, room, branch_name, status) SELECT $1, $2, $3, $4, $5
        WHERE NOT EXISTS (SELECT 1 FROM residents r WHERE r.branch_name = $4 AND regexp_replace(trim(r.full_name), '\\s+', ' ', 'g') = $2) RETURNING id, full_name)
    , m AS (INSERT INTO rehab_sheet_names (branch, kind, name, ref, made_by) SELECT $4, 'resident', $6, id, $7 FROM n ON CONFLICT (branch, kind, name) DO NOTHING)
    SELECT full_name FROM n`, [randomUUID(), x.name, x.room || "-", branch, WAIT_CONTRACT, x.key, by]))])) as unknown as { full_name?: string }[][];
  return res.slice(1).flat().map((x) => x.full_name!).filter(Boolean);
}
/**
 * ชีตอัปเดต = เพิ่มชื่อใหม่เป็นรอเปิดสัญญาให้เอง (25 ธ.ค. 2569) · ไม่เพิ่มเอง: หมายเหตุ ชื่อคล้ายคนในทะเบียน (newNames ตัดออกแล้ว)
 *  คนไข้ OPD ไม่มีเลขห้อง: ขึ้นในตารางและเมนูรอเปิดสัญญา แต่ไม่ลงทะเบียนให้เอง (หลายคนมาประเมินครั้งเดียว · แคชเชียร์กดเปิดเมื่อพร้อม)
 *  และชื่อเดียวกับคนที่ย้ายออกหรืออยู่สาขาอื่น (อาจเป็นคนเดิม ให้หัวหน้าดูที่แท็บ เชื่อม Google Sheet)
 */
export async function autoPeople(branch: string, days: SheetDay[], names: SheetNames, residents: Person[]): Promise<string[]> {
  const list = newNames(days.map((d) => ({ ...d, appts: d.appts.filter((a) => !a.opd) })), names, residents);
  if (!list.length) return [];
  const known = new Set(((await sql(`SELECT full_name AS name FROM residents WHERE branch_name IS DISTINCT FROM $1 OR coalesce(status, '') LIKE 'ย้ายออก%'`, [branch])) as { name: string }[]).map((r) => nameKey(r.name)));
  return addPeople(branch, list.filter((x) => !known.has(x.key)), "Google Sheet");
}
/** เพิ่มคอร์สยกมา (ราคา 0 · ไม่ออกใบ · ไม่มีวันหมดอายุ) · มีคอร์สยกมาชื่อและจำนวนเดียวกันที่ยังเหลือครั้งอยู่แล้ว = false (กันกดซ้ำหรือสองคนเพิ่มพร้อมกัน) */
export async function addCarry(id: string, r: { id: string; full_name: string; branch_name: string }, name: string, total: number, used: number, by: string): Promise<boolean> {
  const put = await sql(`INSERT INTO physio_courses (id, resident_id, resident_name, branch_name, name, total, used, price, created_by)
      SELECT $1, $2, $3, $4, $5::text, $6::int, $7::int, 0, $8 WHERE NOT EXISTS (SELECT 1 FROM physio_courses c WHERE c.resident_id = $2 AND c.name = $5::text AND c.total = $6::int AND c.used < c.total AND ${carrySql("c")} IS NOT NULL) RETURNING id`,
    [id, r.id, r.full_name, r.branch_name, name, total, used, carryBy(used, by)]);
  return put.length > 0;
}
