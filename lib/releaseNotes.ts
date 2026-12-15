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
  date: "15 ธ.ค. 2569",
  items: [
    { text: "หน้าบริษัทและสาขาแบบใหม่: เห็นสาขาแยกตามบริษัท กดรูปตาเพื่อดูสาขา และรหัสบริษัท/สาขาออกให้อัตโนมัติ (CO-01, CO-01-001)", where: "console", for: ["Branch Admin"] },
    { text: "ส่งออก CSV ที่มีหลายบริษัท ระบบถามก่อนว่าจะเอาบริษัทไหน หรือทั้งหมด", where: "console", for: [] },
    { text: "ไฟล์ค้างชำระและอายุหนี้: วันที่อยู่คอลัมน์แรก และมีสาขากับบริษัทต่อท้าย", where: "console", for: MONEY },
    { text: "คอร์สทีมฟื้นฟู: เลือกช่วงเดือนด้วยปฏิทินก่อนส่งออก ไฟล์มีเดือนที่ซื้อและจำนวนครั้งที่ใช้แยกรายเดือน", where: "console", for: ["Branch Admin", "Head Nurse", ...MONEY] },
    { text: "คอร์สที่ขายมีอายุ (1–10 ครั้ง 3 เดือน · 11–20 ครั้ง 4 เดือน · 21 ครั้งขึ้นไป 6 เดือน นับจากครั้งแรกที่ใช้) หมดอายุแล้วใช้ต่อไม่ได้ ผู้จัดการสาขาต่ออายุได้", for: ["Branch Admin", "Cashier", ...REHAB] },
    { text: "ใบที่ชำระครบแล้วยังเปิดดูและพิมพ์ใบแจ้งหนี้ที่เคยออกไว้ได้", where: "console", for: MONEY },
    { text: "สัญญาพิมพ์ช่องลงนามแบบใหม่: คู่สัญญาด้านบน พยาน 2 คนด้านล่าง พร้อมชื่อผู้ว่าจ้างและคนทำสัญญา", where: "console", for: ["Branch Admin", "Cashier"] },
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
