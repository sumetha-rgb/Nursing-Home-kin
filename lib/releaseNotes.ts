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
  date: "11 ธ.ค. 2569",
  items: [
    { text: "ทีมฟื้นฟู: เพิ่มตำแหน่งนักแก้ไขการพูด แพทย์แผนจีน และนักวิทยาศาสตร์การกีฬา · ใช้คอร์สร่วมกัน บันทึกมีป้ายวิชาชีพ", for: [...REHAB, "Head Nurse", "Branch Admin"] },
    { text: "บันทึกการฟื้นฟู: Objective ติ๊กตามแบบฟอร์มตรวจร่างกาย พร้อมภาพร่างกาย (Body chart) ระบุตำแหน่งได้", for: [...REHAB, "Branch Admin"] },
    { text: "แบบประเมินทีมฟื้นฟูรายเดือน (Pre-test / Post-test) ติ๊กรายข้อ ระบบรวมคะแนนให้ · มี S-STREAM แล้ว", for: [...REHAB, "Head Nurse", "Branch Admin"] },
    { text: "ADL: ทำ Barthel และ MORSE ในหน้าได้เลย ติ๊กรายข้อ ระบบรวมคะแนนให้", for: [...CARE, ...REHAB, "Branch Admin"] },
    { text: "ให้ยา: ติ๊กและเหตุผลที่เลือกไว้ไม่สลับไปยาตัวอื่น แม้มีคนเพิ่มหรือพักยาระหว่างกรอก", for: [...CARE, "Branch Admin"] },
    { text: "แผลกดทับ: ระดับแผลมีคำอธิบายว่าแผลแบบไหนเป็นระดับไหน", for: [...CARE, "Branch Admin"] },
    { text: "ยกเลิกคอร์สที่ออกใบแจ้งหนี้แล้วแต่ยังไม่ใช้ได้จากการ์ดคอร์ส", for: [...MONEY, "Head Nurse"] },
    { text: "แบบประเมินความพึงพอใจและรีวิว: ญาติต้องเลือกความเกี่ยวข้องเอง (ไม่ตั้งเป็นบุตร/ธิดาไว้ให้)", for: ["Branch Admin"] },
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
