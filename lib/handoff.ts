/**
 * ส่งข้อมูลข้ามหน้าในระบบจัดการ (หน้าเดียวกัน ไม่ต้องรีโหลด) เช่น ใบเสนอราคา → เปิดสัญญา
 * ค่าหายเมื่อรีเฟรชหน้า ซึ่งตั้งใจไว้ (ไม่เก็บข้อมูลส่วนบุคคลค้างในเครื่อง)
 */
/** residentId = เปิดสัญญาให้คนที่อยู่ในทะเบียนแล้ว (รอเปิดสัญญา): แก้ชื่อในฟอร์มได้ ระบบแก้ชื่อคนเดิม ไม่เพิ่มคนใหม่ */
export type QuoteHandoff = { prefill: string[]; quoteId: string; quoteNo: string; residentId?: string };
let pending: QuoteHandoff | null = null;
export const handoff = {
  set: (h: QuoteHandoff) => { pending = h; },
  take: () => { const h = pending; pending = null; return h; },
};

/**
 * สัญญา → การเงิน: เปิดฟอร์มใบแจ้งหนี้ (เก็บ id ของสัญญา)
 *  dc = ใบสรุปค่าใช้จ่ายก่อนกลับบ้าน: ไม่ใส่ค่าบริการรายเดือน ดึงรายการที่ยังไม่เรียกเก็บทั้งหมดเข้าใบให้
 */
/** หน้าแรก → มอบหมายและตรวจงาน: เปิดตัวกรองสถานะไว้ให้ (เช่น "late" = งานเลยเวลา) */
let taskFilter: string | null = null;
export const taskHandoff = {
  set: (f: string) => { taskFilter = f; },
  take: () => { const h = taskFilter; taskFilter = null; return h; },
};

/** แถบต้องจัดการ → ผู้รับบริการ: เปิดตัวกรองไว้ให้ ("intake" = รอแรกรับ · "physio:<id>" = เปิดประวัติคนนี้ที่แท็บทีมฟื้นฟู) */
let residentsFilter: string | null = null;
export const residentsHandoff = {
  set: (f: string) => { residentsFilter = f; },
  take: () => { const h = residentsFilter; residentsFilter = null; return h; },
};

/** date = วันที่ D/C (YYYY-MM-DD) ใช้คิดค่าบริการเดือนสุดท้าย */
let bill: { id: string; dc?: boolean; date?: string } | null = null;
export const billHandoff = {
  set: (contractId: string, dc = false, date?: string) => { bill = { id: contractId, dc, date }; },
  take: () => { const h = bill; bill = null; return h; },
};

/** หน้าห้องพัก → สัญญาบริการ: เปิดฟอร์มเปิดสัญญา (กรอกให้ครบ) ของสัญญาที่จองห้องไว้ (เก็บ id ของสัญญา) */
let completeId: string | null = null;
export const contractHandoff = {
  set: (contractId: string) => { completeId = contractId; },
  take: () => { const h = completeId; completeId = null; return h; },
};

/** หน้าอื่น → การเงิน: เปิดดู/พิมพ์เอกสารใบนี้ทันที (เช่น ใบเสร็จที่เพิ่งรับชำระตอนเปิดสัญญา) */
let viewInv: string | null = null;
export const invoiceHandoff = {
  set: (invoiceId: string) => { viewInv = invoiceId; },
  take: () => { const h = viewInv; viewInv = null; return h; },
};

/** โปรไฟล์ผู้รับบริการ (ซื้อคอร์สทีมฟื้นฟู) → การเงิน: เปิดฟอร์มใบแจ้งหนี้ที่ใส่คอร์สไว้ให้ (ผู้ชำระ/ที่อยู่จากสัญญา · แก้ส่วนลด เลขผู้เสียภาษี และเพิ่มรายการอื่นได้) */
export type CourseBill = { residentId: string; courseId: string; name: string; total: number; price: number };
let courseBill: CourseBill | null = null;
export const courseHandoff = {
  set: (h: CourseBill) => { courseBill = h; },
  take: () => { const h = courseBill; courseBill = null; return h; },
};
