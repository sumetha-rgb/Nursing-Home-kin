// ใช้ฝั่ง server เท่านั้น: รวมชื่อที่ รอเปิดสัญญา เข้ากับคนเดียวกันที่เปิดสัญญาแล้ว
import { sql } from "./db";
import { samePerson } from "./rehabSheet";
import { waitContract } from "./rooms";

type P = { id: string; name: string; branch: string; status: string };
/** ข้อมูลที่ทีมฟื้นฟูบันทึกไว้ก่อนเปิดสัญญา: ย้ายไปอยู่กับคนที่มีสัญญา */
const MOVE = ["clinical_notes", "physio_courses", "physio_visits", "resident_records"];

/** รวม 1 คน: นัดในชีต บันทึก และคอร์สย้ายไปที่คนที่มีสัญญา แล้วลบเฉพาะชื่อที่รอเปิดสัญญา · ยังมีข้อมูลอื่นค้างอยู่ = ไม่ลบ · คืน true เมื่อรวมแล้ว */
export async function mergeOne(wait: P, real: P): Promise<boolean> {
  if (wait.id === real.id || wait.branch !== real.branch || !waitContract(wait.status) || waitContract(real.status)) return false;
  const tables = ((await sql(`SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables x ON x.table_schema = c.table_schema AND x.table_name = c.table_name AND x.table_type = 'BASE TABLE'
      WHERE c.table_schema = 'public' AND c.column_name = 'resident_id' AND c.table_name !~ '^acc_'`)) as { t: string }[]).map((x) => x.t).filter((t) => /^[a-z_]+$/.test(t));
  // ทุกคำสั่งตรวจสถานะซ้ำ: มีคนเปิดสัญญาให้ชื่อนี้ระหว่างนั้น = ไม่แตะ
  const ok = `EXISTS (SELECT 1 FROM residents w WHERE w.id = $1 AND w.status LIKE 'รอเปิดสัญญา%') AND EXISTS (SELECT 1 FROM residents z WHERE z.id = $2 AND coalesce(z.status, '') NOT LIKE 'รอเปิดสัญญา%')`;
  const out = (await sql.transaction([
    sql(`SELECT pg_advisory_xact_lock(hashtext('rehab_sheet_people'))`),
    ...MOVE.filter((t) => tables.includes(t)).map((t) => sql(`UPDATE ${t} SET resident_id = $2, resident_name = $3 WHERE resident_id = $1 AND ${ok}`, [wait.id, real.id, real.name])),
    sql(`UPDATE rehab_sheet_names n SET name = $2::text || substr(n.name, length($1::text) + 1) WHERE n.kind = 'course' AND left(n.name, length($1::text) + 1) = $1::text || '|'
        AND NOT EXISTS (SELECT 1 FROM rehab_sheet_names o WHERE o.branch = n.branch AND o.kind = 'course' AND o.name = $2::text || substr(n.name, length($1::text) + 1)) AND ${ok}`, [wait.id, real.id]),
    sql(`UPDATE rehab_sheet_names SET ref = $2 WHERE kind = 'resident' AND ref = $1 AND ${ok}`, [wait.id, real.id]),
    sql(`DELETE FROM residents r WHERE r.id = $1 AND ${ok} ${tables.map((t) => `AND NOT EXISTS (SELECT 1 FROM ${t} WHERE resident_id = $1)`).join(" ")} RETURNING r.id`, [wait.id, real.id]),
  ])) as unknown as { id: string }[][];
  return !!out[out.length - 1]?.length;
}

/**
 * ชื่อที่รอเปิดสัญญา (จาก Google Sheet · มักไม่มีคำนำหน้า) ตรงชื่อและนามสกุลกับคนที่เปิดสัญญาแล้วในสาขาเดียวกัน = คนเดียวกัน รวมให้เอง (28 ธ.ค. 2569)
 *  ตรงมากกว่า 1 คน คำนำหน้าขัดกัน หรือสะกดต่างกัน = ไม่รวม ให้คนเลือกที่เมนูรอเปิดสัญญา · คืนชื่อที่รวมแล้ว
 */
export async function mergeWaiting(branches: string[]): Promise<{ id: string; name: string; branch: string }[]> {
  if (!branches.length) return [];
  const rows = (await sql(`SELECT id, full_name AS name, branch_name AS branch, coalesce(status, '') AS status FROM residents WHERE branch_name = ANY($1) AND coalesce(status, '') NOT LIKE 'ย้ายออก%'
      AND EXISTS (SELECT 1 FROM residents w WHERE w.branch_name = residents.branch_name AND w.status LIKE 'รอเปิดสัญญา%')`, [branches])) as P[];
  const done: { id: string; name: string; branch: string }[] = [];
  for (const w of rows.filter((r) => waitContract(r.status))) {
    const real = realOf(w, rows);
    if (real && (await mergeOne(w, real))) done.push({ id: real.id, name: `${w.name} = ${real.name}`, branch: w.branch });
  }
  return done;
}
/** คนที่เปิดสัญญาแล้วซึ่งเป็นคนเดียวกับชื่อที่รอเปิดสัญญา · ต้องตรงคนเดียวเท่านั้น */
export const realOf = <R extends { name: string; branch: string; status: string }>(w: R, rows: R[]): R | null => {
  const hit = rows.filter((r) => r.branch === w.branch && !waitContract(r.status) && !r.status.startsWith("ย้ายออก") && samePerson(r.name, w.name));
  return hit.length === 1 ? hit[0] : null;
};
