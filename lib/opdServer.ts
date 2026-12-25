// ใช้ฝั่ง server เท่านั้น: อ่านข้อมูล OPD และข้อมูลสำคัญสำหรับการดูแล (สัญญา หรือ OPD)
import { sql } from "./db";
import type { OpdInfo } from "./opd";
import { isOpd } from "./rooms";

export async function opdOf(residentId: string): Promise<OpdInfo | null> {
  const [x] = (await sql(`SELECT data FROM resident_records WHERE resident_id = $1 AND kind = 'opd' ORDER BY created_at DESC LIMIT 1`, [residentId])) as { data: OpdInfo | null }[];
  return x?.data ?? null;
}

/** เลือกแหล่งข้อมูล: ตอนนี้เป็น OPD = ข้อมูล OPD ก่อน · คนอื่น = สัญญาก่อน · src = opd ให้หน้าจอบอกที่มาถูก */
export function pickCare(status: unknown, contract: Record<string, unknown> | null | undefined, opd: OpdInfo | null): Record<string, unknown> | null {
  const o = opd && { drug_allergy: opd.drug_allergy, food_allergy: opd.food_allergy, employer_name: opd.contact_name, relationship: opd.contact_rel, employer_phone: opd.contact_phone, phone: opd.phone, src: "opd" };
  return (isOpd(String(status ?? "")) ? o || contract : contract || o) || null;
}
