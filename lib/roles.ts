/** ระดับสิทธิ์และบัญชีทดลอง ใช้ได้ทั้งฝั่งหน้าเว็บและ server · สิทธิ์รายเมนู/รายการทำงานดู lib/perms */
export const ROLES = ["Nurse", "Nurse Aide", "Physio", "Physio Aide", "OT", "Speech", "TCM", "Sports Sci", "Psych", "Music", "Cashier", "Head Nurse", "Finance", "Branch Admin", "Global Admin"] as const;
export type Role = (typeof ROLES)[number];

/** branchCheck: ผลตรวจสาขาของบัญชีกับหน้า "ข้อมูลสาขา" ตอนเข้าสู่ระบบ (Global Admin = all) */
export type BranchCheck = "all" | "ok" | "upcoming" | "closed" | "missing";
/** perms: สิทธิ์จริงของบัญชี (ค่าเริ่มต้นของตำแหน่ง หรือที่ติ๊กกำหนดรายคน) */
/** viewAs = ตำแหน่งจริงเมื่อผู้บริหารเลือก "ดูในฐานะสาขา" (role ถูกตั้งเป็นผู้จัดการสาขาของสาขาที่เลือกชั่วคราว · lib/auth currentUser) */
export type SessionUser = { id: string; name: string; email: string; role: Role; branch: string; branchCheck?: BranchCheck; perms?: string[]; viewAs?: Role;
  /** ทำงานได้ทั้ง 2 ฝ่าย (การพยาบาล + ทีมฟื้นฟู) · ติ๊กที่หน้าพนักงานใน KIN HR (employees.dual_team · จับคู่ด้วยอีเมล) */ dual?: boolean };

export const ROLE_INFO: Record<Role, { th: string; sees: string; app: string }> = {
  Nurse: { th: "พยาบาล", sees: "KinApp และห้องยาเท่านั้น เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  "Nurse Aide": { th: "ผู้ช่วยพยาบาล", sees: "KinApp ให้ยาและตั้งรอบวัดสัญญาณชีพ · บันทึกพยาบาลดูได้อย่างเดียว เขียนบันทึกผู้ช่วยพยาบาล เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  Physio: { th: "นักกายภาพบำบัด", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (PT) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  "Physio Aide": { th: "ผู้ช่วยนักกายภาพบำบัด", sees: "เหมือนนักกายภาพบำบัดทุกอย่าง · KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (PT) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  OT: { th: "นักกิจกรรมบำบัด", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (OT) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  Speech: { th: "นักแก้ไขการพูด", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (ST) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  TCM: { th: "แพทย์แผนจีน", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (TCM) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  "Sports Sci": { th: "นักวิทยาศาสตร์การกีฬา", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (SS) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  Psych: { th: "นักจิตวิทยา", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (PSY) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  Music: { th: "นักดนตรีบำบัด", sees: "KinApp: คิวทีมฟื้นฟูวันนี้ ตารางสัปดาห์ เคสที่รับผิดชอบ และบันทึกการฟื้นฟู (MUS) เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/staff" },
  Cashier: { th: "แคชเชียร์", sees: "เปิดสัญญาใหม่ เลือกห้องให้ผู้รับบริการ ออกใบแจ้งหนี้/ใบเสร็จ และดูห้องว่างของสาขาตัวเอง", app: "/" },
  "Head Nurse": { th: "หัวหน้าพยาบาล", sees: "เมนูงานดูแล อนุมัติพนักงานในสาขา สร้างห้องและกำหนดจำนวนเตียง ย้ายห้อง ตรวจงาน และใช้ KinApp/แอปจัดยา เห็นเฉพาะข้อมูลสาขาตัวเอง", app: "/" },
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
/** ทีมพยาบาลที่อาจควบงานฟื้นฟู */
export const NURSE_TEAM_ROLES: Role[] = ["Nurse", "Nurse Aide"];
export const BRANCH_ROLES: Role[] = ["Nurse", "Nurse Aide", "Physio", "Physio Aide", "OT", "Speech", "TCM", "Sports Sci", "Psych", "Music", "Cashier", "Head Nurse"];
export const STAFF_SIGNUP_ROLES = BRANCH_ROLES.filter(r => r !== "Head Nurse");

/**
 * ทีมฟื้นฟู = นักกายภาพบำบัด (PT) · ผู้ช่วยนักกายภาพบำบัด (PT เหมือนนักกายภาพทุกอย่าง · 21 ธ.ค. 2569) · นักกิจกรรมบำบัด (OT) · นักแก้ไขการพูด (ST) · แพทย์แผนจีน (TCM) · นักวิทยาศาสตร์การกีฬา (SS) · นักจิตวิทยา (PSY) · นักดนตรีบำบัด (MUS)
 *  ใช้ KinApp หน้าเดียวกัน ใช้คอร์สร่วมกัน บันทึกและตัดคอร์สเหมือนกัน · บันทึกติดป้ายวิชาชีพตามตำแหน่งคนบันทึก (ST TCM SS เพิ่ม 11 ธ.ค. 2569 · PSY MUS เพิ่ม 28 ธ.ค. 2569)
 */
export const THERAPIST_ROLES = ["Physio", "Physio Aide", "OT", "Speech", "TCM", "Sports Sci", "Psych", "Music"] as const;
export const isTherapist = (r?: string | null): r is (typeof THERAPIST_ROLES)[number] => (THERAPIST_ROLES as readonly string[]).includes(r ?? "");
/** ทีมฟื้นฟูอย่างเดียว (ไม่ได้ติ๊ก 2 ฝ่ายใน KIN HR) · ใช้กันงานพยาบาล (แจ้งเตือนสัญญาณชีพ งานดูแลผู้รับบริการ) */
export const rehabOnly = (u?: { role?: string | null; dual?: boolean } | null) => isTherapist(u?.role) && !u?.dual;
/** สาขาวิชาของบันทึกการฟื้นฟู: ตามตำแหน่งคนบันทึก · บันทึกเก่าไม่มีป้าย / ตำแหน่งอื่น = PT */
export type Disc = "PT" | "OT" | "ST" | "TCM" | "SS" | "PSY" | "MUS";
export const DISCS: Disc[] = ["PT", "OT", "ST", "TCM", "SS", "PSY", "MUS"];
const ROLE_DISC: Record<string, Disc> = { OT: "OT", Speech: "ST", TCM: "TCM", "Sports Sci": "SS", Psych: "PSY", Music: "MUS" };
export const discOf = (r?: string | null): Disc => ROLE_DISC[r ?? ""] ?? "PT";
/** ป้ายที่เก็บในบันทึก → Disc (ค่าแปลก/ไม่มี = PT) */
export const toDisc = (x: unknown): Disc => (DISCS as string[]).includes(String(x)) ? (x as Disc) : "PT";
export const DISC_TH: Record<Disc, string> = { PT: "กายภาพบำบัด", OT: "กิจกรรมบำบัด", ST: "แก้ไขการพูด", TCM: "แพทย์แผนจีน", SS: "วิทยาศาสตร์การกีฬา", PSY: "จิตวิทยา", MUS: "ดนตรีบำบัด" };
/** ชื่อผู้ทำของแต่ละวิชาชีพ (ลงชื่อท้ายสรุปผล) */
export const DISC_WHO: Record<Disc, string> = { PT: "นักกายภาพบำบัด", OT: "นักกิจกรรมบำบัด", ST: "นักแก้ไขการพูด", TCM: "แพทย์แผนจีน", SS: "นักวิทยาศาสตร์การกีฬา", PSY: "นักจิตวิทยา", MUS: "นักดนตรีบำบัด" };
/** แบบประเมินรายเดือน (Pre/Post-test) มีเฉพาะ PT และ OT (วิชาชีพอื่นยังไม่มีแบบฟอร์ม) */
export type EvalDisc = "PT" | "OT";
export const hasEval = (d: Disc | ""): d is EvalDisc => d === "PT" || d === "OT";
/** แบบประเมินของตำแหน่งนี้ · นักบำบัดที่สาขายังไม่มีแบบฟอร์ม = null (ไม่นับกำหนดประเมิน) · ตำแหน่งอื่น = PT */
export const evalDiscOf = (r?: string | null): EvalDisc | null => { const d = discOf(r); return hasEval(d) ? d : null; };
