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

const REHAB: Role[] = ["Physio", "OT", "Speech", "TCM", "Sports Sci"];

export const RELEASE: Release = {
  date: "14 ธ.ค. 2569",
  items: [
    { text: "หน้างานวันนี้แบบใหม่: เห็นงานดูแลแยกสาขาและกะ คนเข้าเวร เช็คชื่อ และเรื่องที่ต้องตามในหน้าเดียว", where: "console", for: [...BOSS, "Nurse"] },
    { text: "สรุปจาก AI ของผู้รับบริการ: เลือกช่วงวันที่เองได้ (ไม่เกิน 31 วัน) และกดปฏิทินไปสัปดาห์ไหนก็ได้", for: [...CARE, ...REHAB, "Branch Admin"] },
    { text: "ราคาห้องรายสัปดาห์ตั้งเองได้ในใบราคา (ไม่ตั้ง = รายวัน × 7) · ห้องเดี่ยว Deluxe รายสัปดาห์ 24,000", for: MONEY },
    { text: "KIN Account: ปิดบัญชีสิ้นปี โอนกำไร (ขาดทุน) เข้ากำไรสะสมและล็อกงวดทั้งปี · อยู่ท้ายเมนูงวดบัญชี", where: "console", for: ["Finance"] },
    { text: "KIN Account: ตารางบนมือถือเลื่อนดูได้ครบ ไม่ล้นจอ", where: "console", for: ["Finance"] },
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
