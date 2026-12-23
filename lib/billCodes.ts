/**
 * รหัสสาขาในเลขบิล (23 ธ.ค. 2569): ใบแจ้งหนี้ KN001-IV… / KN001-DPIV… · ใบเสร็จ KN001-RC… / KN001-DPRC…
 *  รหัสเรียงเป็นชุดเดียวทุกบริษัท 001–005 ตามผังของศูนย์ ที่เหลือรันต่อ · ลำดับของวันแยกกันแต่ละรหัสและแต่ละชนิดเอกสาร
 *  ลาดพร้าว 71 มี 2 หน่วย (001 / 002) แคชเชียร์ติ๊กเองตอนเปิดสัญญาหรือออกใบ · สาขาอื่นระบบใส่รหัสจากสาขาของใบเอง
 *  สาขาที่เปิดใหม่และไม่อยู่ในรายการนี้ server ออกรหัสถัดไปให้ (doc_settings คีย์ bill_codes) · รหัสที่ใช้แล้วห้ามเปลี่ยนหรือใช้ซ้ำ
 */
export type BillUnit = "001" | "002";
export const LP71_UNITS: { code: BillUnit; name: string }[] = [
  { code: "001", name: "KIN Rehab" },
  { code: "002", name: "KIN Nursing Home" },
];
const FIXED: [RegExp, string][] = [
  [/บางบัวทอง/, "003"],
  [/พระราม\s*3(?!\d)/, "004"],
  [/รามคำแหง\s*24(?!\d)/, "005"],
  [/สุขุมวิท\s*107(?!\d)/, "006"],
  [/ราชพฤกษ์/, "007"],
  [/พัทยา/, "008"],
  [/ศาลายา/, "009"],
  [/สาขาตัวอย่าง/, "999"],
];
/** รหัสสูงสุดที่กำหนดไว้แล้ว (ไม่นับ 999 ของสาขาตัวอย่าง) · สาขาใหม่เริ่มต่อจากนี้ */
export const LAST_FIXED_CODE = 9;

/** สาขาที่ต้องติ๊กหน่วยเอง */
export const needsUnit = (branch?: string | null) => /ลาดพร้าว\s*71(?!\d)/.test(branch ?? "");
export const isBillUnit = (v: unknown): v is BillUnit => v === "001" || v === "002";
export const unitName = (code?: string | null) => LP71_UNITS.find((u) => u.code === code)?.name ?? "";
/** รหัสของสาขาที่กำหนดไว้ · "" = สาขาใหม่ (server ออกรหัสให้) หรือลาดพร้าว 71 (ต้องติ๊ก) */
export const fixedBranchCode = (branch?: string | null) => FIXED.find(([re]) => re.test(branch ?? ""))?.[1] ?? "";

/** รหัสสาขาในเลขเอกสาร: "KN001-IV6912230001" → "001" · เลขแบบเดิม = "" */
export const codeOfDocNo = (no?: string | null) => no?.match(/^K[NO](\d{3})-/)?.[1] ?? "";

/**
 * หน่วยล่าสุดที่ใช้กับสัญญานี้ (ลาดพร้าว 71): จากบิลใบล่าสุดของสัญญา → ที่ติ๊กไว้ตอนเปิดสัญญา
 *  ใช้ติ๊กให้ล่วงหน้าในใบถัดไป · ยังไม่เคยระบุ = ""
 */
export function lastUnit(bills: { no?: string; unit?: string; contract: string; date: string; status: string }[], contractNo: string | undefined, metaUnit?: string): BillUnit | "" {
  let best: { date: string; no: string; code: BillUnit } | null = null;
  if (contractNo) for (const b of bills) {
    if (b.contract !== contractNo || b.status === "ยกเลิก") continue;
    const code = codeOfDocNo(b.no) || b.unit;
    if (!isBillUnit(code)) continue;
    const no = b.no ? b.no.slice(-10) : "~"; // ใบที่เพิ่งสร้างยังไม่มีเลข = ใหม่สุด
    if (!best || b.date > best.date || (b.date === best.date && no > best.no)) best = { date: b.date, no, code };
  }
  return best?.code ?? (isBillUnit(metaUnit) ? metaUnit : "");
}
