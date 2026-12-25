/**
 * เปิดหน้า "ทีมและสิทธิ์การใช้งาน" ที่ตัวกรองที่ต้องการ (เช่น "รออนุมัติ") จากที่อื่น
 *  ตั้งก่อน go("staff") · หน้าทีมอ่านครั้งเดียวตอนเปิดแล้วลบ
 */
const KEY = "kin-staff-filter";
export function wantStaffFilter(status: string) {
  try { sessionStorage.setItem(KEY, status); } catch { /* โหมดส่วนตัว */ }
}
export function takeStaffFilter(): string | null {
  try { const v = sessionStorage.getItem(KEY); if (v) sessionStorage.removeItem(KEY); return v; } catch { return null; }
}
/**
 * แคชเชียร์เข้าระบบจัดการ → หน้าสัญญาเปิดฟอร์มสัญญาใหม่ให้เลย จนกว่าจะปิด/บันทึกฟอร์มนั้นครั้งแรก (ต่อแท็บ)
 *  หลังจากนั้นในแท็บเดียวกันแสดงทะเบียนสัญญาตามปกติ · หน้าอาจโหลดซ้ำตอนเลือกสาขา จึงนับ "เสร็จ" ตอนปิดฟอร์ม ไม่ใช่ตอนเปิด
 */
const LANDED = "kin-cashier-landed";
export function cashierLanding(): boolean {
  try { return !sessionStorage.getItem(LANDED); } catch { return false; }
}
export function cashierLanded() {
  try { sessionStorage.setItem(LANDED, "1"); } catch { /* โหมดส่วนตัว */ }
}
/** แจ้งส่วนอื่นของหน้า (ตัวเลขที่เมนู) ว่าจำนวนรออนุมัติเปลี่ยน */
export const PENDING_EVENT = "kin-staff-pending";
/** จำนวนคนรอเปิดสัญญาเปลี่ยน · detail = จำนวนล่าสุด (ไม่มี = ให้เมนูถามใหม่) */
export const WAIT_EVENT = "kin-wait-contract";
