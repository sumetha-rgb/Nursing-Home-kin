/**
 * "มีอะไรใหม่" ของเวอร์ชันที่ deploy อยู่ · แก้ไฟล์นี้ทุกครั้งก่อน push
 *  /api/version ส่งไปพร้อมรหัสเวอร์ชัน → แถบอัปเดตบนหน้าที่เปิดค้าง (เวอร์ชันเก่า) แสดงรายการนี้
 *  กติกา (26 พ.ย. 2569):
 *   - เฉพาะรอบนี้: push ใหม่ = ลบรายการของรอบก่อนออก ใส่เฉพาะของใหม่
 *   - เรื่องละบรรทัด: บอกว่าทำอะไรได้ใหม่ ไม่อธิบายวิธีทำ ไม่ใช้รหัสภายใน
 *   - for = ตำแหน่งที่เห็น (ไม่ใส่ = ทุกตำแหน่ง · ผู้บริหารเห็นทุกเรื่อง) · ไม่มีเรื่องของตำแหน่งนี้ = ไม่ขึ้นแถบ
 *   - where: app = KinApp (/staff) · console = ระบบจัดการ · ไม่ใส่ = ทุกแอป
 *   - แถบแสดงไม่เกิน 5 เรื่อง ที่เหลือกด "ดูอีก N เรื่อง"
 */
import type { Role } from "./roles";

export type ReleaseItem = { text: string; where?: "app" | "console"; for?: Role[] };
export type Release = { date: string; items: ReleaseItem[] };

const CARE: Role[] = ["Nurse", "Nurse Aide", "Head Nurse"];
const NURSE: Role[] = ["Nurse", "Head Nurse"];
const BOSS: Role[] = ["Branch Admin", "Head Nurse"];
const MONEY: Role[] = ["Branch Admin", "Cashier", "Finance"];

export const RELEASE: Release = {
  date: "1 ธ.ค. 2569",
  items: [
    { text: "มอบหมายงาน หน้าต่างใหม่ ดูง่ายในหน้าเดียว: เลือกห้อง เลือกหมวดงาน เลือกเวลา และเลือกได้ว่าให้ใครในเวรเป็นคนทำ", for: [...BOSS, "Cashier"], where: "console" },
    { text: "มอบหมายงานจาก KinApp ได้แล้ว: ปุ่มในหน้างานวันนี้ (หลายคนหรือทั้งห้อง) และในหน้ารายคน", for: ["Head Nurse"], where: "app" },
    { text: "หน้ารายคนมีแท็บ งานวันนี้ เป็นแท็บแรก (เรียงตามเวลา กดส่งงานได้เลย) และแยกแท็บ งานดูแล กับ นัดหมาย", for: CARE },
    { text: "เวชภัณฑ์ที่ญาตินำมา: รับเข้า เบิกใช้ และตรวจนับ แยกจากคลังของสาขา (ไม่คิดเงิน)", for: [...CARE, "Branch Admin"] },
    { text: "วันที่เป็นแบบไทย วว/ดด/พ.ศ. พร้อมปฏิทินไทย และเวลาแบบ 24 ชั่วโมงทั้งระบบ" },
    { text: "กายภาพ: ค่าเริ่มต้นครั้งละ 60 นาที (เลือก 30 หรือ 60) · ตารางมีมุมมองรายวัน แยกคอลัมน์ตามนักกายภาพ · นัดที่ซ้อนกันรวมเป็นกล่องเดียว", for: ["Physio", "Head Nurse", "Branch Admin", "Cashier"] },
    { text: "นักกายภาพใน KinApp เห็นเฉพาะงานกายภาพของตัวเอง ไม่ขึ้นงานพยาบาล", for: ["Physio"], where: "app" },
    { text: "สัญญาบริการ: ตารางค่าบริการแสดงค่าห้องเต็มจำนวน ของที่รวมในค่าห้อง ค่าบริการเพิ่มแยกรายการ แล้วหักมัดจำห้อง เป็นยอดชำระครั้งที่ 1", for: MONEY, where: "console" },
    { text: "คลิปสอนใช้งานใหม่ แยกตามตำแหน่ง มีเสียงพากย์และคำบรรยาย" },
  ],
};

/** แสดงในแถบไม่เกินกี่เรื่อง (ที่เหลือกด ดูอีก N เรื่อง) */
export const NOTES_SHOWN = 5;

/** รายการที่เกี่ยวกับแอปที่เปิดอยู่ (ดูจาก path ของหน้า) และตำแหน่งของผู้ใช้ · ยังไม่เข้าสู่ระบบ = เฉพาะเรื่องของทุกตำแหน่ง */
export function notesFor(r: Release | null | undefined, path: string, role?: string | null) {
  if (!r) return [];
  const app = path.startsWith("/staff") ? "app" : path.startsWith("/pharmacy") ? null : "console";
  const mine = (x: ReleaseItem) => !x.for || role === "Global Admin" || (!!role && (x.for as string[]).includes(role));
  return r.items.filter((x) => (!x.where || x.where === app) && mine(x)).map((x) => x.text);
}
