import { ROLE_INFO, Role } from "./roles";
/** ชื่อภาษาไทยที่ใช้แสดงประวัติการใช้งาน (ใช้ได้ทั้งหน้าเว็บและ server) */

export const ACTION_LABEL: Record<string, string> = {
  create: "เพิ่ม", update: "แก้ไข", delete: "ลบ", clear: "ล้างข้อมูล", replace: "แทนที่ทั้งหมด",
  login: "เข้าสู่ระบบ", login_failed: "เข้าสู่ระบบไม่สำเร็จ", change_password: "เปลี่ยนรหัสผ่าน",
  sync: "ดึงรายการเข้าบัญชี", register: "สมัครสมาชิก", approve: "อนุมัติบัญชี", reject: "ไม่อนุมัติบัญชี", role_perms: "ตั้งสิทธิ์ตามตำแหน่ง", permissions: "กำหนดสิทธิ์", export: "ส่งออกไฟล์", view_idcard: "เปิดดูรูปบัตรประชาชน", reset_password: "รีเซตรหัสผ่าน", acknowledge: "รับทราบแจ้งเตือน", checkin: "เช็คชื่อเข้างาน", checkout: "เช็คชื่อออกงาน",
};

/** กลุ่มตัวกรอง → action ที่อยู่ในกลุ่ม */
export const ACTION_GROUPS: Record<string, string[]> = {
  "ต้องตรวจ": ["login_failed", "delete", "clear", "reject"],
  "เพิ่ม": ["create", "register"],
  "แก้ไข": ["update", "approve", "replace", "acknowledge", "permissions", "role_perms"],
  "ลบ": ["delete", "clear", "reject"],
  "เปิดดูข้อมูลส่วนบุคคล": ["view_idcard", "export"],
  "บัญชีและการเข้าสู่ระบบ": ["login", "login_failed", "change_password", "reset_password", "checkin", "checkout"],
};

export const AREA_LABEL: Record<string, string> = {
  residents: "ผู้รับบริการ", contracts: "สัญญาบริการ", assessments: "ใบเสนอราคา / แผนดูแล", tasks_table: "งานดูแลย้อนหลัง",
  facility: "งานส่วนกลางของสาขา", master: "ตั้งค่ารายการงาน", appointments: "ตารางนัดหมาย", health: "บันทึกสุขภาพ",
  complaints: "เสียงจากครอบครัว", docs: "เอกสารและระเบียบ", branches: "ข้อมูลสาขา", users: "ทีมและสิทธิ์การใช้งาน",
  auth: "การเข้าสู่ระบบ", "pharmacy-master": "ห้องยา · ฐานข้อมูลยา", "pharmacy-drugs": "ห้องยา · คลังยา",
  "pharmacy-packs": "ห้องยา · ซองยา", "staff-tasks": "KinApp · งานวันนี้", "staff-meds": "KinApp · คิวจ่ายยา",
  "staff-handover": "KinApp · สมุดส่งเวร", alerts: "แจ้งเตือนสัญญาณชีพ", routines: "งานประจำ (ทำซ้ำทุกวัน)", roster: "ตารางเวร", attendance: "เช็คชื่อเข้า-ออกงาน",
  admissions: "ประเมินแรกรับ", clinical: "บันทึกทางคลินิก", physio: "ทีมฟื้นฟู / คอร์สทีมฟื้นฟู", supplies: "เวชภัณฑ์", stock: "คลังยากลาง", bonus: "ผลงานพิเศษ", cheers: "ส่งกำลังใจ", doc_settings: "ข้อความในเอกสาร", family_updates: "อัปเดตถึงครอบครัว",
  review_links: "ลิงก์ครอบครัว (สมุดภาพ/รีวิว)", family_photos: "สมุดภาพครอบครัว", kpi: "น้ำหนัก KPI พนักงาน", rooms: "ห้องพักและเตียง", invoices: "ใบแจ้งหนี้และใบเสร็จ", prices: "ราคาสินค้าและบริการ", branch_targets: "เป้ายอดขายสาขา",
  account: "แอปบัญชี", incidents: "เหตุการณ์ไม่พึงประสงค์", wounds: "บันทึกแผล", waitlist: "คนรอเข้าพัก",
};
export function areaLabel(area: string) {
  const d = area.match(/^daily-(\d{4})-(\d{2})-(\d{2})$/);
  if (d) return `งานประจำวัน ${d[3]}/${d[2]}/${Number(d[1]) + 543}`;
  return AREA_LABEL[area] ?? area;
}

export const FIELD_LABEL: Record<string, string> = {
  payer_tax_id: "เลขผู้เสียภาษีผู้ชำระ", payer_branch: "สำนักงานผู้ชำระ", transfer_account: "บัญชีรับโอน", transfer_ref: "เลขอ้างอิงโอน", edc_account: "เครื่อง EDC", card_account: "ช่องทางบัตรเครดิต",
  full_name: "ชื่อ-นามสกุล", resident_name: "ผู้รับบริการ", age: "อายุ", room: "ห้อง/เตียง", branch_name: "สาขา",
  chronic_diseases: "โรคประจำตัว", status: "สถานะ", contract_no: "เลขที่สัญญา", employer_name: "ผู้ว่าจ้าง",
  monthly_fee: "ค่าห้อง/เดือน", room_vat: "VAT ค่าห้อง (%)", room_deposit: "มัดจำห้องพัก", drug_allergy: "แพ้ยา", food_allergy: "แพ้อาหาร", regular_meds: "ยาที่ใช้ประจำ", hospital: "โรงพยาบาลตามสิทธิ์", hospital_alt: "โรงพยาบาลสำรอง", work_date: "วันที่", category: "หมวด", task_name: "ชื่องาน", performed_by: "ผู้ปฏิบัติงาน",
  submitted_at: "เวลาที่ส่ง", appt_date: "วันที่นัด", appt_time: "เวลานัด", purpose: "วัตถุประสงค์", caregiver: "ผู้ดูแล",
  recorded_at: "วันเวลาที่บันทึก", vital_signs: "สัญญาณชีพ", o2_sat: "O2 Sat", dtx: "DTX", weight_height: "น้ำหนัก/ส่วนสูง",
  other_info: "ข้อมูลอื่น", note: "หมายเหตุ", recorded_by: "ผู้บันทึก", reported_at: "วันเวลาที่แจ้ง", issue: "ปัญหาที่ร้องเรียน",
  contact_phone: "เบอร์ติดต่อกลับ", title: "ชื่อ", doc_type: "ประเภทเอกสาร", doc_date: "วันที่เอกสาร", branch_code: "รหัสสาขา",
  name: "ชื่อ", legal_entity: "นิติบุคคล", phone: "โทรศัพท์", address: "ที่อยู่", bed_count: "จำนวนเตียง",
  ownership_type: "รูปแบบการถือครอง", branch_type: "ประเภทสาขา", selling_point: "จุดเด่น", email: "อีเมล", lat_long: "พิกัด",
  image_url: "รูปภาพ", license_no: "เลขที่ใบอนุญาต", bank_name: "ธนาคาร", main_account: "บัญชีหลัก", sub_account: "บัญชีย่อย",
  schedule: "รอบเวลา", dispatch_mode: "การจ่ายงาน", task_code: "รหัสงาน", instruction: "คำสั่งงาน", shift: "กะ",
  profession: "วิชาชีพ", plan_name: "ชื่อแผนการดูแล", relative_phone: "เบอร์โทรญาติ", estimated_price: "ราคาประเมิน",
  drug_name: "ชื่อยา", properties: "สรรพคุณ", indication: "ข้อบ่งใช้", directions: "วิธีใช้", storage: "การเก็บรักษา",
  dosage_form: "รูปแบบยา", is_bulk: "ยาแบ่งจ่าย", dose: "ขนาดยา", timing: "เวลาให้ยา", meals: "มื้อ", schedule_days: "วันที่ให้ยา",
  warnings: "ข้อควรระวัง", stock: "คงเหลือ", unit: "หน่วย", needs_fridge: "เก็บในตู้เย็น", on_hold: "งดยา",
  pack_date: "วันที่จัดยา", meal: "มื้อ", items: "รายการยา", qa_status: "ผลตรวจ QA", error_reason: "เหตุผลที่ผิด",
  given: "จ่ายแล้ว", packed_by: "ผู้จัดยา", scheduled_time: "เวลาที่กำหนด", done_time: "เวลาที่ทำเสร็จ",
  medications: "ยา", shortage: "ยาที่ขาด", done: "เสร็จแล้ว", topic_type: "หัวข้อ", detail: "รายละเอียด",
  written_by: "ผู้เขียน", written_at: "เวลาที่เขียน", assignee: "ผู้รับผิดชอบ", submitted_time: "เวลาที่ส่งจริง",
  contract_type: "ประเภทสัญญาจ้าง", access_level: "ระดับสิทธิ์", permissions: "สิทธิ์ที่ติ๊ก", staff: "พนักงานเข้าเวร", given_by: "ผู้ให้ยา", given_at: "เวลาที่ให้ยา", checked_by: "ผู้ตรวจ QA", ack_note: "บันทึกการรับทราบ",
  room_no: "เลขห้อง", floor: "ชั้น/โซน", bed: "เตียง", room_type: "ประเภทห้อง", capacity: "จำนวนผู้ป่วยต่อห้อง", monthly_rate: "ค่าห้อง/เดือน",
  start_date: "วันเริ่มสัญญา", employer_id_no: "เลขบัตรผู้ว่าจ้าง", employer_phone: "โทรศัพท์ผู้ว่าจ้าง", employer_address: "ที่อยู่ผู้ว่าจ้าง",
  relationship: "ความเกี่ยวข้อง", resident_id_no: "เลขบัตรผู้รับบริการ", resident_age: "อายุผู้รับบริการ", included_services: "บริการในค่าบริการพื้นฐาน",
  extra_services: "รายการที่มีค่าใช้จ่ายเพิ่ม", extra_fee: "ค่าบริการเพิ่มเติมรายเดือน", extra_package: "แพ็กเกจเสริม", prepaid: "ชำระล่วงหน้า", deposit: "เงินประกัน",
  hn: "HN", doc_no: "เลขที่เอกสาร", payer_name: "ผู้ชำระ", payer_address: "ที่อยู่ผู้ชำระ", items_json: "รายการในเอกสาร",
  total: "ยอดรวม", discount: "ส่วนลด", net: "ยอดสุทธิ", pay_cash: "เงินสด", pay_credit: "บัตรเครดิต", pay_transfer: "โอนเงิน", paid_date: "วันที่รับชำระ", cashier: "ผู้รับชำระ",
};

/** เทียบค่าแบบหลวม: วันที่/ตัวเลขจากฐานข้อมูลกับจากหน้าเว็บอาจต่างรูปแบบเล็กน้อย */
export const normValue = (v: unknown) =>
  v === null || v === undefined ? "" : Array.isArray(v) ? v.join(", ")
    : String(v).replace(/(\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?)[+-]\d{2}(?::\d{2})?$/, "$1").replace(/(\d{2}:\d{2}):00$/, "$1").replace(/^(-?\d+)\.0+$/, "$1").replace(/^(-?\d+\.\d*?)0+$/, "$1");

export function displayValue(v: unknown) {
  if (v === true) return "ใช่";
  if (v === false) return "ไม่";
  const s = normValue(v);
  // รหัสตำแหน่งในระบบ (Nurse ฯลฯ) แสดงเป็นชื่อไทย
  if (s === "Operation") return ROLE_INFO.Nurse.th; // ประวัติเก่าก่อนเปลี่ยนรหัสตำแหน่งเป็น Nurse
  if (s in ROLE_INFO) return ROLE_INFO[s as Role].th;
  return s === "" ? "-" : s;
}
