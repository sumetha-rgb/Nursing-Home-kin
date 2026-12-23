/**
 * เลขที่ใบเสร็จ / ใบกำกับภาษีของงวดรับเงิน: KN<รหัสสาขา>-RC + ปีเดือนวันที่รับเงิน (พ.ศ. 2 หลัก) + ลำดับของวัน 4 หลัก
 *  ขึ้นต้น KN ทุกบริษัท (23 ธ.ค. 2569 · จะรวมบริษัทกัน จึงเลิกแยก KO ของคิน ออริจิ้นฯ) · เลขของแต่ละสาขาเรียงต่อเนื่องด้วยรหัสสาขา (lib/billCodes)
 *  มัดจำค่าห้องตอนจอง (ใบที่มีแต่ DP-02) ใช้เลขชุดของตัวเอง: ใบแจ้งหนี้ KN<รหัส>-DPIV… · ใบเสร็จ KN<รหัส>-DPRC… · ใบที่ออกไปแล้วใช้เลขเดิม
 *  งวดที่รับก่อนเริ่มใช้เลขนี้ (receiptNo ว่าง) ใช้เลขเดิม: รับครั้งเดียวครบ = เลขใบแจ้งหนี้ · หลายงวด = เลขใบ-งวด
 */
export const receiptPrefix = (booking: boolean, code = "") => `KN${code}-${booking ? "DPRC" : "RC"}`;

/** ตัวหน้าเลขใบแจ้งหนี้ (ทุกบริษัท): ทั่วไป KN<รหัส>-IV · มัดจำค่าห้องตอนจอง KN<รหัส>-DPIV · รหัสสาขาดู lib/billCodes (ไม่มีรหัส = KN-IV แบบเดิม) */
export const invoicePrefix = (booking: boolean, code = "") => `KN${code}-${booking ? "DPIV" : "IV"}`;

/** "2026-11-18" → "691118" */
export const thaiDateStamp = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split("-"); return `${String((Number(y) + 543) % 100).padStart(2, "0")}${m}${d}`; };

/** เลขที่ใบเสร็จที่แสดง: เลขใหม่ (ถ้ามี) หรือเลขเดิม */
export const receiptNoOf = (p: { receiptNo?: string | null } | undefined, invNo: string | null | undefined, n: number, single: boolean) =>
  p?.receiptNo || (single ? invNo ?? "-" : `${invNo ?? "-"}-${n}`);
