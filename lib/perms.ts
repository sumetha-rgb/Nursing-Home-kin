/**
 * สิทธิ์การใช้งานรายบุคคล (หน้า "ทีมและสิทธิ์การใช้งาน" ติ๊กเลือกได้) ใช้ได้ทั้งหน้าเว็บและ server
 * staff_users.permissions = NULL → ใช้ค่าเริ่มต้นของตำแหน่ง (ROLE_PERMS) · ผู้บริหารองค์กรได้ทุกสิทธิ์เสมอ
 * ระดับ (role) ยังเป็นตัวกำหนดขอบเขตข้อมูล: ผู้บริหารเห็นทุกสาขา ระดับอื่นเห็นเฉพาะสาขาตัวเอง
 */
import type { ViewId } from "./nav";
import type { Role } from "./roles";

export type Perm = ViewId | "staff.approve" | "rooms.manage" | "rooms.move" | "contracts.delete" | "invoices.void" | "tasks.review" | "vitals.plan" | "notes.nurse" | "physio.record" | "physio.assign" | "app.staff" | "app.pharmacy" | "app.account";
type Item = { id: Perm; label: string; hint?: string };

export const PERM_GROUPS: { title: string; items: Item[] }[] = [
  { title: "เมนูงานดูแล", items: [
    { id: "careplan", label: "งานวันนี้" }, { id: "residents", label: "ผู้รับบริการ", hint: "ดู/แก้ทะเบียนและประวัติผู้รับบริการ" },
    { id: "rooms", label: "ห้องพักและเตียง", hint: "ดูห้องว่างและคนในห้อง" }, { id: "tasks", label: "มอบหมายและตรวจงาน" }, { id: "roster", label: "ตารางเวร" },
    { id: "physio", label: "ตารางทีมฟื้นฟู", hint: "ดูเคสและตารางของทีมฟื้นฟู (นักกายภาพบำบัด · นักกิจกรรมบำบัด)" }, { id: "appointments", label: "ตารางนัดหมาย" }, { id: "health_logs", label: "บันทึกสุขภาพ" }, { id: "feedbacks", label: "เสียงจากครอบครัว" },
  ] },
  { title: "เมนูขายและการเงิน", items: [
    { id: "prices", label: "ราคาสินค้าและบริการ", hint: "ดูราคาของสาขา · ผู้จัดการสาขาและแคชเชียร์แก้ราคาของสาขาตัวเอง · ผู้บริหารแก้ราคากลาง ชื่อ และรหัส" },
    { id: "quotations", label: "ใบเสนอราคา / แผนดูแล" },
    { id: "contracts", label: "สัญญาบริการ", hint: "เปิด/แก้/ต่อสัญญา D/C ยกเลิกสัญญา" }, { id: "billing", label: "ใบแจ้งหนี้และใบเสร็จ", hint: "ออกใบแจ้งหนี้ รับชำระ ใบเสร็จ" },
  ] },
  { title: "เมนูบริหาร", items: [
    { id: "dashboard", label: "ภาพรวมและรายงาน", hint: "แดชบอร์ดและส่งออก CSV" }, { id: "branches", label: "ข้อมูลสาขา" },
  ] },
  { title: "เมนูทีมงาน", items: [
    { id: "staff", label: "ทีมและสิทธิ์การใช้งาน", hint: "สร้างบัญชีและกำหนดสิทธิ์" }, { id: "kpi", label: "KPI พนักงาน" }, { id: "reviews", label: "รีวิวพนักงาน" },
  ] },
  { title: "เมนูเครื่องมือและระบบ", items: [
    { id: "tasks_table", label: "งานดูแลย้อนหลัง" }, { id: "facility_tasks", label: "งานส่วนกลางของสาขา" }, { id: "master_tasks", label: "ตั้งค่ารายการงาน" },
    { id: "official-docs", label: "เอกสารและระเบียบ" }, { id: "tutorials", label: "วิดีโอสอนใช้งาน" }, { id: "audit", label: "บันทึกการใช้งานระบบ" },
  ] },
  { title: "สิทธิ์การทำงาน", items: [
    { id: "staff.approve", label: "อนุมัติพนักงาน", hint: "อนุมัติผู้สมัครในสาขาตามตำแหน่งที่สมัคร ยกเว้นหัวหน้าพยาบาลและผู้ดูแลระบบ" },
    { id: "rooms.move", label: "จัดคนเข้าห้อง / ย้ายห้อง", hint: "ห้องเต็มย้ายเข้าไม่ได้" },
    { id: "rooms.manage", label: "สร้าง/แก้/ลบห้อง และกำหนดจำนวนผู้ป่วยต่อห้อง" },
    { id: "tasks.review", label: "ตรวจงาน ให้ดาว และตั้งงานประจำ" },
    { id: "vitals.plan", label: "ตั้งรอบวัดสัญญาณชีพรายคน", hint: "วันละ 2 ครั้ง วันละครั้ง ทุก 3 วัน … หรือไม่ต้องวัด · ทุกการเปลี่ยนมีบันทึกการใช้งาน" },
    { id: "notes.nurse", label: "เขียนบันทึกพยาบาล", hint: "Nurse Note และ Problem list · ไม่ติ๊ก = ดูได้อย่างเดียว (ผู้ช่วยพยาบาล) · บันทึกผู้ช่วยพยาบาลเขียนได้ทุกคนที่ใช้ KinApp" },
    { id: "physio.record", label: "บันทึกการฟื้นฟู (ตัดคอร์ส)", hint: "นักกายภาพบำบัด · นักกิจกรรมบำบัด · คนที่ไม่มีสิทธิ์อ่านบันทึกได้อย่างเดียว" },
    { id: "physio.assign", label: "จ่ายเคสทีมฟื้นฟู", hint: "คนจัดตาราง: ผู้จัดการสาขา หัวหน้าทีมฟื้นฟู และฝ่ายขาย · เลือกคนในทีมฟื้นฟู วัน และเวลาของแต่ละคอร์ส" },
    { id: "contracts.delete", label: "ลบสัญญา" },
    { id: "invoices.void", label: "ยกเลิกใบแจ้งหนี้ / ใบเสร็จ" },
  ] },
  { title: "แอปอื่น ๆ", items: [
    { id: "app.staff", label: "KinApp", hint: "งานวันนี้ จ่ายยา สัญญาณชีพ ส่งเวร" },
    { id: "app.pharmacy", label: "ห้องยา", hint: "จัดยา ตรวจยา คลังยา เวชภัณฑ์" },
  ] },
];

/** สิทธิ์การทำงานที่อยู่ใต้เมนู (ปิดเมนู = ปิดสิทธิ์ย่อยด้วย) */
export const PERM_SUB: Partial<Record<Perm, Perm[]>> = { rooms: ["rooms.move", "rooms.manage"], tasks: ["tasks.review"], contracts: ["contracts.delete"], billing: ["invoices.void"] };

export const ALL_PERMS: Perm[] = PERM_GROUPS.flatMap((g) => g.items.map((i) => i.id));
export const PERM_LABEL = Object.fromEntries(PERM_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label]))) as Record<Perm, string>;

const CARE: Perm[] = ["careplan", "residents", "rooms", "tasks", "roster", "appointments", "health_logs", "quotations"];
const TOOLS: Perm[] = ["tasks_table", "facility_tasks", "master_tasks", "official-docs", "tutorials"];

/** ค่าเริ่มต้นของแต่ละตำแหน่ง (ติ๊กเพิ่ม/เอาออกรายคนได้) */
export const ROLE_PERMS: Record<Role, Perm[]> = {
  "Global Admin": ALL_PERMS,
  // ผู้จัดการสาขา: ทุกเมนูของสาขา ยกเว้นแอปบัญชี (บัญชีเป็นระดับบริษัท · ติ๊กให้รายคนได้)
  "Branch Admin": ALL_PERMS.filter((p) => p !== "app.account"),
  // หัวหน้าพยาบาล: งานดูแล + เสียงจากครอบครัว · KPI/รีวิวพนักงาน · ภาพรวมและรายงาน (เห็นเฉพาะตัวชี้วัดงานดูแล ไม่เห็นตัวเลขเงิน เพราะไม่มีสิทธิ์ billing)
  "Head Nurse": [...CARE, "staff.approve", "physio", "feedbacks", "kpi", "reviews", "dashboard", "rooms.move", "rooms.manage", "tasks.review", "vitals.plan", "notes.nurse", ...TOOLS, "app.staff", "app.pharmacy"],
  // แคชเชียร์ = ฝ่ายขาย: ขายคอร์สกายภาพและจ่ายเคสให้นักกายภาพ (ร่วมกับผู้จัดการสาขา)
  Cashier: ["contracts", "billing", "rooms", "contracts.delete", "prices", "physio", "physio.assign"],
  // การเงิน/บัญชี: เห็นทุกสาขา ดูและส่งออกอย่างเดียว (lib/roles readOnlyRole)
  Finance: ["billing", "dashboard", "prices", "app.account"],
  // พยาบาล: KinApp ห้องยา ตั้งรอบวัดสัญญาณชีพรายคน และเขียนบันทึกพยาบาล (เอาออกรายคนได้)
  Nurse: ["app.staff", "app.pharmacy", "vitals.plan", "notes.nurse"],
  // ผู้ช่วยพยาบาล: ให้ยาใน KinApp ได้ ไม่มีสิทธิ์เข้าห้องยาโดยเริ่มต้น
  "Nurse Aide": ["app.staff", "vitals.plan"],
  Physio: ["app.staff", "physio.record"],
  // ผู้ช่วยนักกายภาพบำบัด: เหมือนนักกายภาพทุกอย่าง (บันทึกติดป้าย PT · 21 ธ.ค. 2569)
  "Physio Aide": ["app.staff", "physio.record"],
  // นักกิจกรรมบำบัด: เหมือนนักกายภาพทุกอย่าง (บันทึกติดป้าย OT)
  OT: ["app.staff", "physio.record"],
  // นักแก้ไขการพูด · แพทย์แผนจีน · นักวิทยาศาสตร์การกีฬา · นักจิตวิทยา · นักดนตรีบำบัด: เหมือนนักกายภาพทุกอย่าง (บันทึกติดป้าย ST / TCM / SS / PSY / MUS)
  Speech: ["app.staff", "physio.record"],
  TCM: ["app.staff", "physio.record"],
  "Sports Sci": ["app.staff", "physio.record"],
  Psych: ["app.staff", "physio.record"],
  Music: ["app.staff", "physio.record"],
};

/**
 * ค่าเริ่มต้นของตำแหน่ง: ที่ผู้บริหารตั้งในหน้า "สิทธิ์ตามตำแหน่ง" (ตาราง role_perms) · ไม่ได้ตั้ง = ตามโค้ด (ROLE_PERMS)
 *  set = รายการจาก role_perms.perms (ส่งมาจาก server) · ผู้บริหารองค์กรได้ทุกสิทธิ์เสมอ
 */
export function defaultsOf(role: Role, set?: string[] | null): Perm[] {
  if (role === "Global Admin") return ALL_PERMS;
  return set ? ALL_PERMS.filter((p) => set.includes(p)) : ROLE_PERMS[role];
}
/** ค่าเริ่มต้นของทุกตำแหน่งที่ตั้งเองไว้ (role → รายการสิทธิ์) · ตำแหน่งที่ไม่มี = ตามโค้ด */
export type RoleSets = Partial<Record<Role, string[]>>;

/** สิทธิ์จริงของบัญชี · custom = ติ๊กรายคน (staff_users.permissions) · roleSet = ค่าเริ่มต้นของตำแหน่งที่ตั้งเอง (role_perms) */
export function permsFor(role: Role, custom?: string[] | null, roleSet?: string[] | null): Perm[] {
  if (role === "Global Admin") return ALL_PERMS;
  if (!custom) return defaultsOf(role, roleSet);
  return ALL_PERMS.filter((p) => custom.includes(p));
}

/** แอปบัญชี (KIN Account /account) ปิดใช้งาน (16 ธ.ค. 2569) · ไม่มีใครได้สิทธิ์ app.account รวมผู้บริหาร · ข้อมูล acc_* ในฐานข้อมูลยังอยู่ครบ · เปิดคืน = false */
export const ACCOUNT_APP_OFF = true;

export const can = (u: { role: Role; perms?: string[] } | null | undefined, p: Perm) =>
  !!u && !(ACCOUNT_APP_OFF && p === "app.account") && (u.role === "Global Admin" || (u.perms ?? ROLE_PERMS[u.role]).includes(p));
/** เห็นตัวเลขเงิน (รับชำระ ค้างชำระ ยอดขาย เป้ายอดขาย ราคาคอร์ส) = มีสิทธิ์การเงิน หรือผู้บริหาร/ผู้จัดการสาขา
 *  มีแค่ ภาพรวมและรายงาน (เช่น หัวหน้าพยาบาล) = เห็นเฉพาะตัวชี้วัดงานดูแล */
export const seesMoney = (u: { role: Role; perms?: string[] } | null | undefined) => !!u && (can(u, "billing") || u.role === "Global Admin" || u.role === "Branch Admin");
/** ตั้งรอบวัดสัญญาณชีพรายคนได้ = สิทธิ์ผู้รับบริการ (หัวหน้าพยาบาล ผู้จัดการสาขา ผู้บริหาร) หรือสิทธิ์ตั้งรอบวัด (พยาบาล) */
export const canVitalPlan = (u: { role: Role; perms?: string[] } | null | undefined) => can(u, "residents") || can(u, "vitals.plan");
/** เขียนบันทึกพยาบาล (Nurse Note / Problem list) ได้ = สิทธิ์เขียนบันทึกพยาบาล หรือสิทธิ์ผู้รับบริการ · ไม่ได้ = ดูได้อย่างเดียว */
export const canNurseNote = (u: { role: Role; perms?: string[] } | null | undefined) => can(u, "notes.nurse") || can(u, "residents");
/** บันทึก/แก้แบบประวัติและประเมินแรกรับ: พยาบาล (สิทธิ์ เขียนบันทึกพยาบาล) และทีมฟื้นฟู (สิทธิ์ บันทึกการฟื้นฟู) · 17 ธ.ค. 2569 แบบฟอร์มตามแพทย์เวชศาสตร์ฟื้นฟู */
export const canAdmission = (u: { role: Role; perms?: string[] } | null | undefined) => canNurseNote(u) || can(u, "physio.record");
/** เห็นข้อมูลการดูแล (โรคประจำตัว บันทึกพยาบาล สัญญาณชีพ ยา แผล แรกรับ เนื้อหาบันทึกกายภาพ) = ทีมดูแล ผู้จัดการ ผู้บริหาร นักกายภาพ */
export const seesCare = (u: { role: Role; perms?: string[] } | null | undefined) => (["residents", "health_logs", "app.staff", "careplan", "tasks", "app.pharmacy"] as Perm[]).some((p) => can(u, p));
/**
 * เมนูผู้รับบริการแบบจำกัด (8 ธ.ค. 2569): ฝ่ายขาย/แคชเชียร์ที่ขายคอร์สกายภาพแต่ไม่มีสิทธิ์ผู้รับบริการ
 *  เห็นชื่อ HN ห้อง สถานะ สัญญา และแท็บกายภาพ (คอร์ส ครั้งที่ใช้/เหลือ วันที่ทำ นักกายภาพ · ปุ่มซื้อคอร์ส) · ไม่เห็นเนื้อหาการรักษา
 */
export const residentsLite = (u: { role: Role; perms?: string[] } | null | undefined) =>
  !can(u, "residents") && (can(u, "physio") || can(u, "physio.assign")) && (can(u, "billing") || can(u, "contracts"));
/** เมนูรอเปิดสัญญา (25 ธ.ค. 2569): คนเปิดสัญญา (แคชเชียร์ ผู้จัดการ) และคนที่ต้องรู้ว่าใครยังไม่มีสัญญา (หัวหน้าพยาบาล คนดูตารางทีมฟื้นฟู) · ปุ่มเปิดสัญญาเฉพาะสิทธิ์ contracts */
export const canWait = (u: { role: Role; perms?: string[] } | null | undefined) => (["contracts", "residents", "physio", "physio.assign"] as Perm[]).some((p) => can(u, p));
/** โน้ตที่นับเป็นบันทึกพยาบาล (ฉีดอินซูลินไม่นับ เพราะเป็นการให้ยา) */
export const NURSE_NOTE_KINDS = ["nurse", "problem"];
/** เปิดระบบจัดการได้ = มีเมนูอย่างน้อย 1 เมนู */
export const MENU_PERMS = PERM_GROUPS.slice(0, 3).flatMap((g) => g.items.map((i) => i.id));
export const hasConsole = (u: { role: Role; perms?: string[] } | null | undefined) => can(u, "staff.approve") || MENU_PERMS.some((p) => can(u, p));
