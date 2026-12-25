/**
 * ข้อมูลที่ต้องรู้ของผู้รับบริการ OPD (25 ธ.ค. 2569) · OPD ไม่มีสัญญา จึงกรอกในหน้าต่างลงทะเบียน OPD แทน
 *  เก็บใน resident_records ชนิด opd คนละ 1 แถว (data) · โรคประจำตัวเก็บในทะเบียนผู้รับบริการ (residents.chronic_diseases) เหมือนเดิม
 */
export type OpdInfo = { phone: string; contact_name: string; contact_rel: string; contact_phone: string; drug_allergy: string; food_allergy: string };
export const OPD_EMPTY: OpdInfo = { phone: "", contact_name: "", contact_rel: "", contact_phone: "", drug_allergy: "", food_allergy: "" };

/** เบอร์โทร: ไทยขึ้นต้น 0 รวม 9–10 หลัก หรือต่างประเทศขึ้นต้น + */
export const phoneOk = (v: string) => { const s = v.trim().replace(/[\s().-]/g, ""); return /^0\d{8,9}$/.test(s) || /^\+\d{8,15}$/.test(s); };

/** ข้อความช่องแรกที่ยังกรอกไม่ถูก · "" = บันทึกได้ (หน้าเว็บและ server ใช้กติกาเดียวกัน) */
export const opdProblem = (x: OpdInfo) => (!x.phone.trim() ? "กรุณากรอกเบอร์โทร" : !phoneOk(x.phone) ? "เบอร์โทรไม่ถูกต้อง" : x.contact_phone.trim() && !phoneOk(x.contact_phone) ? "เบอร์ผู้ติดต่อฉุกเฉินไม่ถูกต้อง"
  : !x.drug_allergy.trim() ? "กรุณากรอกประวัติแพ้ยา หรือกด ไม่มีประวัติแพ้" : "");
