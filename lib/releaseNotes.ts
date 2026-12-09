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

const REHAB: Role[] = ["Physio", "OT"];

export const RELEASE: Release = {
  date: "9 ธ.ค. 2569",
  items: [
    { text: "สรุปรายสัปดาห์จาก AI ในประวัติผู้รับบริการ: ภาพรวม ด้านการพยาบาล ด้านทีมฟื้นฟู และสิ่งที่ควรติดตาม · เปิดดูแล้วสรุปให้เอง", for: [...CARE, ...REHAB, "Branch Admin"] },
    { text: "ทีมฟื้นฟู: เพิ่มตำแหน่งนักกิจกรรมบำบัด (OT) ใช้คอร์สร่วมกับกายภาพบำบัด · บันทึกมีป้าย PT/OT และกรองดูแยกได้", for: [...REHAB, "Head Nurse", "Branch Admin"] },
    { text: "ดูบันทึกการฟื้นฟูแยกตามคอร์สได้", for: [...REHAB, "Head Nurse", "Branch Admin"] },
    { text: "TMSE ติ๊กตามแบบประเมิน ระบบรวมคะแนนและบอกผลให้", for: [...CARE, ...REHAB, "Branch Admin"] },
    { text: "ช่องเลือกรายการยาว ๆ (คอร์ส ยา เตียง ผู้รับบริการ พนักงาน) อ่านง่ายขึ้นและค้นหาได้ บนมือถือเปิดเป็นแผ่นจากด้านล่าง" },
    { text: "แรกรับ: GCS ติ๊กเลือกได้ · โรคประจำตัวเลือก \"อื่น ๆ\" แล้วพิมพ์เองได้", for: [...NURSE, "Branch Admin"] },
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
