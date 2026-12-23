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

const REHAB: Role[] = ["Physio", "Physio Aide", "OT", "Speech", "TCM", "Sports Sci"];

export const RELEASE: Release = {
  date: "23 ธ.ค. 2569",
  items: [
    { text: "บันทึกการฟื้นฟูแต่ละครั้งมีเลขที่ AN ของตัวเอง ดูได้ในประวัติการฟื้นฟู", for: [...REHAB, "Branch Admin"] },
    { text: "ใบแจ้งหนี้และใบเสร็จมีรหัสสาขาในเลขที่ ลาดพร้าว 71 เลือก KIN Rehab หรือ KIN Nursing Home ตอนออกบิล", where: "console", for: MONEY },
    { text: "มัดจำค่าห้องมีเลขที่เอกสารของตัวเอง และแสดงมูลค่าก่อน VAT", where: "console", for: MONEY },
    { text: "CSV คอร์สทีมฟื้นฟูแยกทีละครั้ง มีเลข AN ยอดตัดเป็นเงินรายเดือน และยอดรวม", where: "console", for: MONEY },
    { text: "รายการรับเงินแสดงรายการที่จ่ายล่าสุดก่อน", where: "console", for: MONEY },
    { text: "ปฏิทินเลือกเดือนเดียวหรือวันเดียวได้ในการแตะครั้งเดียว", where: "console", for: MONEY },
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
