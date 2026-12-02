/** ค่าที่หน้าสัญญาและหน้าผู้รับบริการใช้ร่วมกัน (แยกไฟล์เล็ก ให้หน้าผู้รับบริการไม่ต้องโหลดโค้ดหน้าสัญญาทั้งหมด) */
export const CONTRACT_STATUSES = ["ใช้งานอยู่", "รอชำระเงินมัดจำ", "สิ้นสุดสัญญา", "ยกเลิกสัญญา"];
export const LIVE_CONTRACT = CONTRACT_STATUSES.slice(0, 2);
/** สัญญายังมีผล (ใช้งานอยู่ / รอชำระเงินมัดจำ) · c = แถวสัญญา */
export const isLive = (c: string[]) => LIVE_CONTRACT.includes(c[5]);
export const WAIT_DEPOSIT = "รอชำระเงินมัดจำ";
/** หน้าต่างดู/แก้สัญญาที่เปิดอยู่ */
export type Dlg = { mode: "view" | "edit"; i: number } | null;
