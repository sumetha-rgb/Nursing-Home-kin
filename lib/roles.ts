/** ระดับสิทธิ์และบัญชีทดลอง ใช้ได้ทั้งฝั่งหน้าเว็บและ server · สิทธิ์รายเมนู/รายการทำงานดู lib/perms */
export const ROLES = ["Nurse", "Nurse Aide", "Physio", "OT", "Cashier", "Head Nurse", "Finance", "Branch Admin", "Global Admin"] as const;
export type Role = (typeof ROLES)[number];

/** branchCheck: ผลตรวจสาขาของบัญชีกับหน้า "ข้อมูลสาขา" ตอนเข้าสู่ระบบ (Global Admin = all) */
export type BranchCheck = "all" | "ok" | "upcoming" | "closed" | "missing";
/** perms: สิทธิ์จริงของบัญชี (ค่าเริ่มต้นของตำแหน่ง หรือที่ติ๊กกำหนดรายคน) */
/** viewAs = ตำแหน่งจริงเมื่อผู้บริหารเลือก "ดูในฐานะสาขา" (role ถูกตั้งเป็นผู้จัดการสาขาของสาขาที่เลือกชั่วคราว · lib/auth currentUser) */
export type SessionUser = { id: string; name: string; email: string; role: Role; branch: string; branchCheck?: BranchCheck; perms?: string[]; viewAs?: Role };

export const ROLE_INFO: Record<Role, { th: string; sees: string; app: string }> = {
  Nurse: { th: "พยาบาล", sees: "KinApp และห้องยาเท่านั้น เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  "Nurse Aide": { th: "ผู้ช่วยพยาบาล", sees: "KinApp และห้องยาเหมือนพยาบาล · บันทึกพยาบาลดูได้อย่างเดียว เขียนบันทึกผู้ช่วยพยาบาล เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  Physio: { th: "นักกายภาพบำบัด", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (PT) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  OT: { th: "นักกิจกรรมบำบัด", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (OT) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  Cashier: { th: "แคชเชียร์", sees: "เปิดสัญญาใหม่ เลือกห้องให้ผู้รับบริการ ออกใบแจ้งหนี้/ใบเสร็จ และดูห้องว่างของสาขาตัวเอง", app: "/" },
  "Head Nurse": { th: "หัวหน้าพยาบาล", sees: "เมนูงานดูแล สร้างห้องและกำหนดจำนวนเตียง ย้ายห้อง ตรวจงาน และใช้ KinApp/แอปจัดยา เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/" },
  Finance: { th: "การเงิน / บัญชี", sees: "ดูและส่งออกข้อมูลการเงินทุกสาขา: ใบแจ้งหนี้ ใบเสร็จ การรับเงิน รายงานภาษีขาย ภาพรวมการเงิน และส่งออกข้อมูล · ดูอย่างเดียว แก้ไขหรือรับชำระไม่ได้", app: "/" },
  "Branch Admin": { th: "ผู้จัดการสาขา", sees: "ระบบจัดการ แต่เห็นเฉพาะข้อมูลสาขาตัวเอง สร้างบัญชีและกำหนดสิทธิ์พนักงานในสาขาได้", app: "/" },
  "Global Admin": { th: "ผู้บริหารองค์กร", sees: "ทุกเมนู ทุกสาขา จัดการสิทธิ์ของทุกคนได้", app: "/" },
};

/** บัญชีทดลอง สร้างโดย npm run db:setup (ลบออกก่อนใช้งานจริง ดู db/README.md) */
export const DEMO_PASSWORD = "demo1234";
/** label = ปุ่มแยกในหน้าเข้าสู่ระบบ (บัญชีเพิ่มของตำแหน่งเดิม เช่น ผู้จัดการอีกสาขา) · ไม่มี = ปุ่มตามตำแหน่ง */
export const DEMO_ACCOUNTS: { email: string; name: string; role: Role; branch: string; label?: string }[] = [
  { email: "global@kin.test", name: "ผู้บริหาร (ทดลอง)", role: "Global Admin", branch: "ทุกสาขา" },
  { email: "branch@kin.test", name: "ผู้จัดการสาขา (ทดลอง)", role: "Branch Admin", branch: "สุขุมวิท 107" },
  { email: "nurse@kin.test", name: "หัวหน้าพยาบาล (ทดลอง)", role: "Head Nurse", branch: "สุขุมวิท 107" },
  { email: "cashier@kin.test", name: "แคชเชียร์ (ทดลอง)", role: "Cashier", branch: "สุขุมวิท 107" },
  { email: "finance@kin.test", name: "การเงิน (ทดลอง)", role: "Finance", branch: "ทุกสาขา" },
  { email: "staff@kin.test", name: "พนักงานดูแล (ทดลอง)", role: "Nurse", branch: "สุขุมวิท 107" },
  { email: "aide@kin.test", name: "ผู้ช่วยพยาบาล (ทดลอง)", role: "Nurse Aide", branch: "สุขุมวิท 107" },
  { email: "physio@kin.test", name: "นักกายภาพ (ทดลอง)", role: "Physio", branch: "สุขุมวิท 107" },
  { email: "physio2@kin.test", name: "ปวีณา สุขเจริญ", role: "Physio", branch: "สุขุมวิท 107" },
  { email: "ot@kin.test", name: "นักกิจกรรมบำบัด (ทดลอง)", role: "OT", branch: "สุขุมวิท 107" },
  { email: "omkod@kin.test", name: "ผู้จัดการสาขาอ้อมกอด (ทดลอง)", role: "Branch Admin", branch: "อ้อมกอด พระราม 3", label: "ผู้จัดการอ้อมกอด" },
];
export const SHOW_DEMO = process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS !== "false";

/** เห็นข้อมูลทุกสาขา: ผู้บริหาร และการเงิน (การเงินดูได้อย่างเดียว · ดู readOnlyRole) */
export const seesAllBranches = (r?: string | null) => r === "Global Admin" || r === "Finance";
/** ตำแหน่งที่ดู/ส่งออกได้อย่างเดียว: ระบบไม่ให้บันทึก แก้ไข หรือรับชำระ (กันทั้ง server และซ่อนปุ่ม) */
export const readOnlyRole = (r?: string | null) => r === "Finance";

/** ผู้จัดการสาขาและผู้บริหาร (ใช้กับงานที่ยังผูกกับตำแหน่ง เช่น จัดการบัญชีในสาขา) */
export const isAdmin = (r?: Role) => r === "Branch Admin" || r === "Global Admin";
/** ระดับที่ผู้จัดการสาขาสร้าง/แก้บัญชีให้คนในสาขาได้ */
export const BRANCH_ROLES: Role[] = ["Nurse", "Nurse Aide", "Physio", "OT", "Cashier", "Head Nurse"];

/** ทีมฟื้นฟู = นักกายภาพบำบัด (PT) + นักกิจกรรมบำบัด (OT) · ใช้ KinApp หน้าเดียวกัน บันทึกและตัดคอร์สเหมือนกัน */
export const isTherapist = (r?: string | null) => r === "Physio" || r === "OT";
/** สาขาวิชาของบันทึกการฟื้นฟู: ตามตำแหน่งคนบันทึก (นักกิจกรรมบำบัด = OT · คนอื่น = PT) */
export type Disc = "PT" | "OT";
export const discOf = (r?: string | null): Disc => (r === "OT" ? "OT" : "PT");
export const DISC_TH: Record<Disc, string> = { PT: "กายภาพบำบัด", OT: "กิจกรรมบำบัด" };
