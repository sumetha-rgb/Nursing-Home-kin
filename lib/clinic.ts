export const HANDOVER_TYPES = ["เฝ้าระวังอาการ", "คำสั่งแพทย์", "ญาติฝากแจ้ง", "งานค้าง/ทั่วไป"];
export type Procedure = {
  id: string; name: string; at: string; author: string;
  data: { qty: number; price: number; unit: string; code: string };
};

/** งานพยาบาลและกายภาพ: แบบฟอร์มประเมินแรกรับ ชนิดบันทึก และตัวช่วยเรียก /api/clinic (ใช้ได้ทั้งหน้าเว็บและ server) */

/** aide = บันทึกผู้ช่วยพยาบาล (โน้ตรายเวร แบบเดียวกับ Nurse Note · title = เวร) */
export const NOTE_KINDS = ["nurse", "problem", "insulin", "physio", "referral", "aide"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export const NOTE_LABEL: Record<NoteKind, string> = { nurse: "Nurse Note", problem: "Problem list", insulin: "ฉีดอินซูลิน", physio: "ทีมฟื้นฟู", referral: "ใบส่งต่อ", aide: "บันทึกผู้ช่วยพยาบาล" };

export type Note = { id: string; kind: NoteKind; title: string | null; body: string | null; data: Record<string, unknown>; status: string | null; author: string | null; at: string;
  /** ตำแหน่งของผู้บันทึก (staff_users.access_level) */
  author_role?: string | null };
export type Course = { /** ใช้ก่อนบันทึกในระบบ ตามเลขใน Google Sheet */ from_sheet?: number | null; id: string; name: string; total: number; used: number; price: number; status: string; created_by: string | null; invoice_id: string | null; at: string;
  /** อายุคอร์ส (lib/physio CourseLife) */
  expires_on?: string | null; life?: number | null;
  /** คอร์สยกมา: ใช้ไปกี่ครั้งก่อนเข้าระบบ · null = คอร์สปกติ */
  carry?: number | null;
  /** ผู้รับผิดชอบ (ทีมฟื้นฟู)และแผนรายสัปดาห์ (จ่ายเคสที่เมนูตารางทีมฟื้นฟู) */
  therapist_id?: string | null; therapist_name?: string | null; plan_days?: number[] | null; plan_time?: string | null; plan_minutes?: number | null; plan_dates?: string[] | null; paid?: boolean;
  /** เลขที่ใบแจ้งหนี้ของคอร์ส · inv_cut = ยกเลิกคอร์สจากการ์ดได้แบบไหน (void ยกเลิกทั้งใบ · line เอาบรรทัดคอร์สออก ยอดใบเหลือ inv_after) · inv_why = ทำให้อัตโนมัติไม่ได้เพราะอะไร */
  inv_no?: string | null; inv_cut?: "void" | "line" | null; inv_net?: number | null; inv_after?: number | null; inv_why?: string | null;
  /** นักบำบัดหลายคน (lib/physio PlanSlots) */
  plan_slots?: import("@/lib/physio").PlanSlots | null;
  /** ตำแหน่งของคนในทีมเคส (รหัส → Physio / OT / …) ใช้ติดป้าย PT/OT */
  team_roles?: Record<string, string> | null };
export type SupplyIssue = { id: string; item_name: string; unit: string; qty: number; price: number; issued_by: string | null; invoice_id: string | null; at: string };
export type SupplyItem = { id: string; branch_name: string; name: string; unit: string; price: number; stock: number };
export type Clinic = { admission: { data: Record<string, string>; assessed_by: string | null; at: string } | null; notes: Note[]; courses: Course[]; supplies: SupplyIssue[];
  /** เช็คอิน/รูปงานของบันทึกการฟื้นฟู (ผูกด้วย note_id) */
  visits?: { id: string; note_id: string; checkin: string | null; done: string | null; minutes: number | null; work_n: number }[];
  /** แพ้ยา / แพ้อาหารที่กรอกตอนเปิดสัญญา (ใช้เติมแบบประเมินแรกรับ) */
  contractAllergy?: { drug_allergy: string | null; food_allergy: string | null; regular_meds?: string | null;
    /** โรงพยาบาลประจำและผู้ติดต่อฉุกเฉินจากสัญญา (แสดงในแรกรับพยาบาล ไม่ต้องกรอกซ้ำ) */
    hospital?: string | null; employer_name?: string | null; relationship?: string | null; employer_phone?: string | null } | null;
  /** โรคประจำตัวในทะเบียน (ใช้หารอบการวัดที่แนะนำในแบบประเมินแรกรับ) */
  chronic?: string | null;
  /** ฝ่ายขาย/แคชเชียร์: บันทึกการฟื้นฟูไม่มีเนื้อหาการรักษาและรูป (api/clinic physioMeta) */
  meta?: boolean };

/**
 * ช่องในแบบประวัติและประเมินแรกรับ (เก็บเป็น JSON ตาม key · ค่าเป็นข้อความทั้งหมด)
 *  options = เลือก 1 ข้อ · multi = ติ๊กได้หลายข้อ (เก็บ "A, B") · unit = หน่วยท้ายช่อง · small = ช่องสั้น (สัญญาณชีพ) · calc = คำนวณให้ (BMI)
 *  gcs = ตาราง Glasgow Coma Scale (เก็บ gcs_e / gcs_v / gcs_m)
 *  detail = ค่าที่ต้องระบุเพิ่ม (เช่น "มี") → ช่องระบุต่อท้าย เก็บที่ key_detail
 *  grid = ตารางรายแถว (ขวา/ซ้าย หรือคอลัมน์เดียว) เก็บที่ key_แถว_คอลัมน์ · total = รวมคะแนนเต็มเท่านี้ (Barthel)
 */
export type GridRow = [key: string, label: string, opts?: string[]];
export type AdmGrid = { rows: GridRow[]; cols?: [key: string, label: string][]; opts?: string[]; total?: number };
export type AdmField = { key: string; label: string; options?: string[]; area?: boolean; placeholder?: string; multi?: string[]; unit?: string; small?: boolean; calc?: boolean; gcs?: boolean;
  detail?: string[]; grid?: AdmGrid; showIf?: [key: string, has: string | string[]];
  /** เลือก 1 ข้อแบบปุ่มใหญ่ (กดครั้งเดียวจบ เช่น ตรวจร่างกายปกติทั้งหมด) */
  radio?: string[];
  /** ช่องแบบเดิมที่เลิกถามแล้ว: แสดงเฉพาะเมื่อมีข้อมูลเก่า (ไม่มี = ไม่ขึ้นในฟอร์ม) */
  legacy?: boolean };
/** แสดงช่องนี้ไหม: showIf = แสดงเมื่อช่อง key (เลือก/ติ๊ก) มีข้อ has · เช่น โรคประจำตัวอื่น ๆ แสดงเมื่อติ๊ก "อื่น ๆ" */
export const admShown = (f: AdmField, d: Record<string, string>) => {
  if (f.legacy && !(d[f.key] ?? "").trim()) return false;
  if (!f.showIf) return true;
  const on = (d[f.showIf[0]] ?? "").split(", "), want = f.showIf[1];
  return (Array.isArray(want) ? want : [want]).some((w) => on.includes(w));
};
/** ช่องระบุเพิ่มของ detail แสดงไหม */
export const admDetailOn = (f: AdmField, d: Record<string, string | undefined>) => !!f.detail && f.detail.includes(d[f.key] ?? "");
/** key ทั้งหมดในตาราง grid */
export const gridKeys = (f: AdmField) => !f.grid ? [] : f.grid.rows.flatMap(([r]) => f.grid!.cols ? f.grid!.cols.map(([c]) => `${f.key}_${r}_${c}`) : [`${f.key}_${r}`]);
/** คะแนนรวมของตาราง (Barthel) · ยังไม่กรอกเลย = null */
export function gridTotal(f: AdmField, d: Record<string, string | undefined>) {
  const vs = gridKeys(f).map((k) => d[k]).filter((v) => v !== undefined && v !== "");
  return vs.length ? vs.reduce((n, v) => n + (Number(v) || 0), 0) : null;
}
export const CHRONIC_OTHER = "อื่น ๆ";
/** คำอธิบายภาษาไทยใต้ตัวย่อในช่องติ๊ก (โรคประจำตัว · สภาพทั่วไป) */
export const MULTI_TH: Record<string, string> = {
  HT: "ความดันโลหิตสูง", DM: "เบาหวาน", DLP: "ไขมันในเลือดสูง", CA: "มะเร็ง", Stroke: "หลอดเลือดสมอง", Migraine: "ไมเกรน", CHD: "หัวใจขาดเลือด",
  "Chest Pain": "เจ็บหน้าอก", Asthma: "หอบหืด", "Viral Hepatitis": "ไวรัสตับอักเสบ", Gout: "เกาต์", TB: "วัณโรค", Convulsion: "ชัก", Rheumatoid: "รูมาตอยด์",
  "Renal Failure": "ไตวาย", NG: "สายให้อาหารทางจมูก", Oxygen: "ให้ออกซิเจน", "On Foley cath": "สายสวนปัสสาวะ", "อื่น ๆ": "ระบุเอง",
  "INTENSIVE REHABILITATION": "ฟื้นฟูแบบเข้มข้น", INVESTIGATION: "ตรวจหาสาเหตุเพิ่มเติม", RECONDITIONING: "ฟื้นฟูสภาพร่างกาย", "TREAT COMPLICATIONS": "รักษาภาวะแทรกซ้อน", OTHER: "อื่น ๆ",
  FALL: "หกล้ม", BURN: "แผลไหม้/ลวก", OSTEOPOROSIS: "กระดูกพรุน", CARDIOVASCULAR: "หัวใจและหลอดเลือด", None: "ไม่มี",
  "Sup Heat": "ประคบร้อน", ES: "กระตุ้นไฟฟ้า", LASER: "เลเซอร์", TENS: "ไฟฟ้าลดปวด", "L-traction": "ดึงหลัง", US: "อัลตราซาวด์", Hydrotherapy: "ธาราบำบัด", "C-traction": "ดึงคอ", SWD: "คลื่นสั้น", Other: "อื่น ๆ",
  "ROM / Stretching": "เหยียดข้อ ยืดกล้ามเนื้อ", Strengthening: "เพิ่มกำลังกล้ามเนื้อ", "Bed positioning / Mobility": "จัดท่า เคลื่อนย้ายบนเตียง", Ambulation: "ฝึกเดิน", "Coordination training": "ฝึกการประสานงาน",
  "Chest PT and Breathing exercise": "กายภาพทรวงอก ฝึกหายใจ", "Prosthetic training": "ฝึกใช้กายอุปกรณ์", "Cardiac Rehab Program": "ฟื้นฟูหัวใจ", "Aerobic exercise": "ออกกำลังแบบแอโรบิก", "Motor development program": "พัฒนาการเคลื่อนไหว", "Balance training": "ฝึกการทรงตัว",
  "ADL training": "ฝึกกิจวัตรประจำวัน", "Swallowing Training": "ฝึกกลืน", "Sensory desensitization": "ปรับการรับความรู้สึก", "Computer Training": "ฝึกใช้คอมพิวเตอร์", "Hand Function": "ฝึกการใช้มือ", Splinting: "อุปกรณ์ดาม",
  Perception: "การรับรู้", "Other cognitive training": "ฝึกความคิดความจำ", "Developmental stimulation": "กระตุ้นพัฒนาการ", "Speech evaluation and training": "ประเมินและฝึกพูด", "Group therapy": "กลุ่มบำบัด",
  "Psychological Evaluation and counseling": "ประเมินและให้คำปรึกษา", "Intellectual evaluation": "ประเมินเชาวน์ปัญญา", "Music therapy": "ดนตรีบำบัด",
  "Autonomic Dysreflexia": "ประสาทอัตโนมัติผิดปกติ", Falling: "หกล้ม", Bleeding: "เลือดออก", "Risk of Fracture": "กระดูกหัก", Others: "อื่น ๆ",
};
/** Glasgow Coma Scale: [คะแนน, คำอธิบาย] ตามแบบฟอร์มกระดาษ */
export const GCS: { key: "gcs_e" | "gcs_v" | "gcs_m"; label: string; short: string; items: [number, string][] }[] = [
  { key: "gcs_e", label: "Eye Opening (4)", short: "E", items: [[4, "ลืมตาได้เอง"], [3, "ลืมตาเมื่อเรียก"], [2, "ลืมตาเมื่อรู้สึกปวด"], [1, "ไม่ลืมตาเลย"]] },
  { key: "gcs_v", label: "Verbal (5)", short: "V", items: [[5, "พูดคุยได้ไม่สับสน"], [4, "พูดคุยได้แต่สับสน"], [3, "พูดเป็นคำ ๆ"], [2, "ส่งเสียงไม่เป็นคำพูด"], [1, "ไม่ออกเสียงเลย"]] },
  { key: "gcs_m", label: "Movement (6)", short: "M", items: [[6, "ทำตามสั่งได้"], [5, "ทราบตำแหน่งที่เจ็บ"], [4, "ชักแขนขาหนีเมื่อเจ็บ"], [3, "แขนงอผิดปกติ"], [2, "แขนเหยียดผิดปกติ"], [1, "ไม่เคลื่อนไหวเลย"]] },
];
/** คะแนน GCS รวม เช่น "E4 V3 M6 = 13 คะแนน" · ยังไม่ครบทุกข้อ = แสดงเท่าที่มี · ไม่มีเลย = "" */
export function gcsText(d: Record<string, string | undefined>) {
  const got = GCS.filter((g) => d[g.key]);
  if (!got.length) return "";
  const sum = got.reduce((n, g) => n + Number(d[g.key]), 0);
  return `${got.map((g) => `${g.short}${d[g.key]}`).join(" ")}${got.length === 3 ? ` = ${sum} คะแนน` : ""}`;
}
/** BMI จากน้ำหนัก (กก.) และส่วนสูง (ซม.) · ไม่ครบ = "" */
export function bmiText(bw?: string, ht?: string) {
  const w = Number(bw), h = Number(ht) / 100;
  return w > 0 && h > 0.5 ? (w / (h * h)).toFixed(1) : "";
}
export const CHRONIC_LIST = ["ไม่มี", "HT", "DM", "DLP", "CA", "Stroke", "Migraine", "CHD", "Chest Pain", "Asthma", "Viral Hepatitis", "Gout", "TB", "Convulsion", "Rheumatoid", "Renal Failure", "อื่น ๆ"];
/**
 * แบบประวัติและประเมินแรกรับ (17 ธ.ค. 2569): เรียงตามแบบฟอร์ม "Admission form" ของแพทย์เวชศาสตร์ฟื้นฟู
 *  ทีมผู้ดูแล → ข้อมูลทั่วไป → เป้าหมาย → ประวัติ → ตรวจร่างกาย/ระบบประสาท → Barthel → Functional assessment → ปัญหาและเป้าหมาย → โปรแกรมการรักษา → ความเสี่ยง
 *  ต่อด้วยส่วนของพยาบาลเดิม (อาหาร แบบแผนชีวิต จิตสังคม ผู้ติดต่อฉุกเฉิน) · ช่องเดิมทุกช่องยังอยู่ (key เดิม ข้อมูลเก่าแสดงต่อ)
 *  Braden ยังนับในตารางพลิกตัว (ค่าเดิม) · mobility = ติดเตียง ใช้ในตารางพลิกตัว
 */
const YN = ["ไม่มี", "มี"];
const MP = ["0", "1", "2", "3", "4", "5"];
const RL: [string, string][] = [["r", "ขวา (R)"], ["l", "ซ้าย (L)"]];
export const ADMISSION: { title: string; fields: AdmField[] }[] = [
  { title: "ทีมผู้ดูแล", fields: [
    { key: "team_doctor", label: "อาจารย์ผู้ดูแล / แพทย์" },
    { key: "team_nurse", label: "พยาบาล" },
    { key: "team_pt", label: "นักกายภาพบำบัด" },
    { key: "team_ot", label: "นักกิจกรรมบำบัด" },
    { key: "team_st", label: "นักอรรถบำบัด" },
    { key: "team_psy", label: "นักจิตวิทยา" },
    { key: "team_sw", label: "นักสังคมสงเคราะห์" },
    { key: "team_music", label: "นักดนตรีบำบัด" },
  ] },
  { title: "ข้อมูลทั่วไป", fields: [
    { key: "occupation", label: "อาชีพ" },
    { key: "education", label: "ระดับการศึกษา", placeholder: "เช่น ปริญญาตรี" },
    { key: "hometown", label: "ภูมิลำเนา", placeholder: "เช่น กรุงเทพมหานคร" },
    { key: "address_now", label: "ที่อยู่ปัจจุบัน", placeholder: "เช่น กรุงเทพมหานคร" },
    { key: "religion", label: "ศาสนา", options: ["พุทธ", "คริสต์", "อิสลาม", "อื่น ๆ"] },
    { key: "coverage", label: "สิทธิการรักษา", placeholder: "เช่น ชำระเอง · ประกันสังคม · ข้าราชการ · ประกันเอกชน" },
    { key: "admit_no", label: "รับเข้ารักษาที่ศูนย์ครั้งที่", placeholder: "เช่น 1" },
    { key: "admit_date", label: "เมื่อวันที่", placeholder: "เช่น 17/12/2569" },
    { key: "history_from", label: "ประวัติได้จาก", placeholder: "เช่น ผู้ป่วยและญาติ · ใบส่งตัว" },
    { key: "hospital", label: "โรงพยาบาลที่รักษาประจำ / แพทย์เจ้าของไข้", placeholder: "เช่น รพ.ศิริราช · นพ.สมชาย", legacy: true },
    { key: "arrive_by", label: "ผู้รับบริการมาโดย", options: ["ญาตินำส่งเอง", "รถพยาบาลไปรับจาก", "มาเอง", "อื่น ๆ"] },
    { key: "arrive_note", label: "รายละเอียดการมา", placeholder: "เช่น รถ รพ.กรุงเทพคริสเตียนมาส่ง" },
  ] },
  { title: "เป้าหมายการรักษา", fields: [
    { key: "treat_goal", label: "เป้าหมายการรักษา", multi: ["INTENSIVE REHABILITATION", "INVESTIGATION", "RECONDITIONING", "TREAT COMPLICATIONS", "OTHER"] },
    { key: "treat_goal_other", label: "เป้าหมายอื่น ๆ", showIf: ["treat_goal", "OTHER"] },
  ] },
  { title: "ประวัติการเจ็บป่วย", fields: [
    { key: "diagnosis", label: "Diagnosis (การวินิจฉัยของแพทย์)", area: true, placeholder: "เช่น Ischemic stroke" },
    { key: "chief_complaint", label: "อาการสำคัญที่มาโรงพยาบาล", area: true, placeholder: "เช่น ฟื้นฟูร่างกายหลัง Stroke" },
    { key: "present_illness", label: "ประวัติปัจจุบัน", area: true },
    { key: "premorbid", label: "PREMORBID STATUS (ก่อนเจ็บป่วย)", area: true, placeholder: "เช่น Independent BADL and independent ambulation freehand" },
    { key: "preadmission", label: "PREADMISSION STATUS (ก่อนเข้ารับ)", area: true, placeholder: "เช่น Partial dependent BADL and dependent ambulation with wheelchair" },
    { key: "allergy_drug", label: "ประวัติการแพ้ยา", placeholder: "ไม่มี · ไม่ทราบ · หรือระบุชื่อยา" },
    { key: "allergy_food", label: "แพ้อาหาร / สารอื่น ๆ", placeholder: "ไม่มี หรือระบุ" },
    { key: "allergy_sx", label: "อาการที่แพ้", placeholder: "เช่น ผื่นคัน" },
    { key: "potential_risk", label: "POTENTIAL RISK", multi: ["FALL", "BURN", "OSTEOPOROSIS", "CARDIOVASCULAR", "None"] },
    { key: "chronic_list", label: "โรคประจำตัว / ประวัติความเจ็บป่วยในอดีต", multi: CHRONIC_LIST },
    { key: "chronic_other", label: "โรคประจำตัวอื่น ๆ", showIf: ["chronic_list", "อื่น ๆ"], area: true, placeholder: "เช่น Hypothyroid, Neurogenic bladder, OSA on BiPAP ตอนนอน" },
    { key: "history", label: "รายละเอียดความเจ็บป่วยในอดีต", area: true },
    { key: "surgery", label: "ประวัติการผ่าตัด", options: YN },
    { key: "surgery_detail", label: "รายละเอียดการผ่าตัด", showIf: ["surgery", "มี"], placeholder: "เช่น HNP ผ่าตัด ก.พ. 60 รพ.กรุงเทพคริสเตียน" },
    { key: "prior_treatment", label: "การรักษาที่เคยได้รับ", area: true, placeholder: "เช่น ทำกายภาพ วันละ 2 รอบ" },
    { key: "family_hx", label: "ประวัติครอบครัว / ผู้ดูแลหลัก", area: true, placeholder: "เช่น อยู่บ้านกับพ่อแม่และพี่ชาย พี่ชายเป็นคนดูแลหลัก" },
    { key: "home_env", label: "สภาพที่อยู่อาศัย", area: true, placeholder: "เช่น บ้านเดี่ยว 2 ชั้น นอนชั้น 1 ไม่มีห้องน้ำในห้องนอน ยังไม่ได้ทำราวจับ" },
    { key: "blood_group", label: "หมู่เลือด", options: ["A", "B", "AB", "O", "ไม่ทราบ"] },
  ] },
  { title: "ประวัติส่วนตัว", fields: [
    { key: "smoke", label: "สูบบุหรี่", options: ["ไม่สูบ", "สูบ", "เคยสูบ"], detail: ["สูบ", "เคยสูบ"] },
    { key: "alcohol", label: "ดื่มสุรา", options: ["ไม่ดื่ม", "ดื่ม", "เคยดื่ม"], detail: ["ดื่ม", "เคยดื่ม"] },
    { key: "reg_meds", label: "ยาที่ใช้ประจำ", options: YN, detail: ["มี"] },
    { key: "other_systems", label: "ประวัติการเจ็บป่วยของระบบร่างกายอื่น ๆ", options: YN, detail: ["มี"] },
    { key: "followup", label: "F/U (นัดติดตามการรักษา)", area: true, placeholder: "เช่น OPD Med 28/2/69, OPD PMR 1/3/69" },
    { key: "last_lab", label: "Last lab (ผลแลปล่าสุด)", area: true, placeholder: "วันที่ · CBC · BUN/Cr · Electrolyte · HbA1c · CXR" },
  ] },
  { title: "สภาพทั่วไป (General appearance)", fields: [
    { key: "general_appearance", label: "General appearance", area: true, placeholder: "เช่น A Thai woman with good consciousness, follow 3 step command" },
    { key: "consciousness", label: "ระดับความรู้สึกตัว", options: ["รู้สึกตัวดี", "สับสน", "ซึม", "ไม่รู้สึกตัว"] },
    { key: "mobility", label: "การเคลื่อนไหวโดยรวม", options: ["เดินได้เอง", "ใช้อุปกรณ์ช่วยเดิน", "รถเข็น", "ติดเตียง"] },
    { key: "general_status", label: "สายและอุปกรณ์ที่ติดตัว", multi: ["NG", "T-tube", "Oxygen", "On Foley cath"] },
    { key: "devices", label: "อุปกรณ์ทางการแพทย์อื่น ๆ", placeholder: "เช่น Tracheostomy, PEG" },
  ] },
  { title: "สัญญาณชีพ น้ำหนัก ส่วนสูง (Vital signs)", fields: [
    { key: "vs_t", label: "T (อุณหภูมิ)", unit: "°C", small: true },
    { key: "vs_p", label: "P (ชีพจร)", unit: "/min", small: true },
    { key: "vs_r", label: "R (หายใจ)", unit: "/min", small: true },
    { key: "vs_bp", label: "BP (ความดัน)", unit: "mmHg", small: true, placeholder: "120/80" },
    { key: "vs_o2", label: "O₂ sat", unit: "%", small: true },
    { key: "vs_ht", label: "HT (ส่วนสูง)", unit: "cm", small: true },
    { key: "vs_bw", label: "BW (น้ำหนัก)", unit: "kg", small: true },
    { key: "vs_bmi", label: "BMI Index", small: true, calc: true },
  ] },
  { title: "Physical Examination (ตรวจร่างกาย)", fields: [
    { key: "pe_quick", label: "HEENT · Heart · Lung · ระบบอื่น", radio: ["ปกติทั้งหมด", "มีผิดปกติ"] },
    { key: "pe_heent", label: "HEENT", placeholder: "เช่น not pale conjunctiva, no icteric sclera" },
    { key: "pe_heart", label: "Heart", placeholder: "เช่น regular rhythm, normal S1S2, no murmur" },
    { key: "pe_lung", label: "Lung", placeholder: "เช่น clear & equal both lungs" },
    { key: "pe_ext", label: "Extremity", area: true, placeholder: "เช่น full AROM left shoulder, right shoulder 1 FB subluxation" },
    { key: "pressure_sore", label: "ผิวหนัง / แผลกดทับ", placeholder: "ไม่มี หรือระบุตำแหน่งและระดับ" },
    { key: "pe_other", label: "การตรวจร่างกายระบบอื่น ๆ", options: ["ปกติ", "ผิดปกติ"], detail: ["ผิดปกติ"] },
  ] },
  { title: "Neurological examination (ระบบประสาท)", fields: [
    { key: "gcs", label: "Glasgow coma scale (GCS) 15 คะแนน", gcs: true },
    { key: "neuro_on", label: "ระบบประสาท", radio: ["มีปัญหา", "ไม่มีปัญหา"] },
    { key: "neuro_note", label: "Pupil · EOM · Cranial nerves", area: true, placeholder: "เช่น pupil 2 mm RTLBE, full EOM, mild Rt. facial weakness (UMN type)" },
    { key: "motor", label: "Motor power (เกรด 0–5)", grid: { cols: RL, opts: MP, rows: [
      ["del", "Del · Deltoid (กางไหล่)"], ["bc", "BC · Biceps (งอศอก)"], ["tc", "TC · Triceps (เหยียดศอก)"], ["we", "WE · Wrist ext (กระดกข้อมือ)"], ["hg", "HG · Hand grip (กำมือ)"],
      ["hf", "HF · Hip flexor (งอสะโพก)"], ["ke", "KE · Knee ext (เหยียดเข่า)"], ["adf", "ADF · Ankle dorsiflex (กระดกข้อเท้าขึ้น)"], ["apf", "APF · Ankle plantarflex (ถีบข้อเท้าลง)"], ["ehl", "EHL · กระดกนิ้วโป้งเท้า"]] } },
    { key: "brunnstrom", label: "Brunnstrom stage (1–6)", grid: { cols: RL, opts: ["1", "2", "3", "4", "5", "6"], rows: [["arm", "Arm (แขน)"], ["hand", "Hand (มือ)"], ["leg", "Leg (ขา)"]] } },
    { key: "mas", label: "MAS (Modified Ashworth Scale)", placeholder: "เช่น 0 all : no spasticity observed" },
    { key: "sensory", label: "Sensory", placeholder: "เช่น increased PPS and LT at right side" },
    { key: "reflex", label: "Reflex", placeholder: "เช่น Rt 3+, Lt 2+" },
    { key: "bbk", label: "BBK · Clonus", grid: { cols: RL, opts: ["Pos", "Neg"], rows: [["bbk", "BBK (Babinski)"], ["clonus", "Clonus"]] } },
    { key: "jps", label: "JPS (Joint position sense)", grid: { cols: RL, rows: [["ue", "UE (แขน)"], ["le", "LE (ขา)"]] } },
    { key: "balance", label: "Balance", grid: { opts: ["Good", "Fair", "Poor", "NA"], rows: [["sit_s", "Sitting · static"], ["sit_d", "Sitting · dynamic"], ["std_s", "Standing · static"], ["std_d", "Standing · dynamic"]] } },
  ] },
  { title: "การกลืน การพูด ความคิดและอารมณ์", fields: [
    { key: "swallow", label: "Swallowing (Dry swallow · Water swallowing test)", area: true, placeholder: "เช่น good oromotor function, no drooling, good laryngeal elevation, no wet voice" },
    { key: "speech_lang", label: "Speech / Language", area: true, placeholder: "เช่น mild dysarthria, normal comprehension, naming, repetition and fluency" },
    { key: "neglect", label: "Neglect (Star cancellation · Line bisection · DSS)", placeholder: "เช่น no neglect, intact" },
    { key: "moca", label: "MOCA", placeholder: "เช่น 22/30 impaired attention, delayed recall" },
    { key: "cognition", label: "การรับรู้ / ความจำ", options: ["ปกติ", "หลงลืมเล็กน้อย", "สมองเสื่อม"] },
    { key: "mood_2q9q", label: "2Q / 9Q (ภาวะซึมเศร้า)", area: true, placeholder: "เช่น 2Q = 2, 9Q = 4" },
  ] },
  { title: "BARTHEL ADL INDEX", fields: [
    { key: "bi", label: "Barthel ADL Index (เต็ม 20)", grid: { total: 20, rows: [
      ["feeding", "1. Feeding (รับประทานอาหาร)", ["0", "1", "2"]], ["grooming", "2. Grooming (ล้างหน้า แปรงฟัน)", ["0", "1"]], ["transfer", "3. Transfer (ลุกนั่ง ย้ายตัว)", ["0", "1", "2", "3"]],
      ["toilet", "4. Toilet use (ใช้ห้องน้ำ)", ["0", "1", "2"]], ["mobility", "5. Mobility (เคลื่อนที่ในบ้าน)", ["0", "1", "2", "3"]], ["dressing", "6. Dressing (สวมใส่เสื้อผ้า)", ["0", "1", "2"]],
      ["stairs", "7. Stairs (ขึ้นลงบันได)", ["0", "1", "2"]], ["bathing", "8. Bathing (อาบน้ำ)", ["0", "1"]], ["bowel", "9. Bowel (กลั้นอุจจาระ)", ["0", "1", "2"]], ["bladder", "10. Bladder (กลั้นปัสสาวะ)", ["0", "1", "2"]]] } },
    { key: "adl_now", label: "ความสามารถในปัจจุบัน (บันทึกแบบเดิม)", area: true, legacy: true },
  ] },
  { title: "Functional Assessment", fields: [
    { key: "fa_dysphagia", label: "Dysphagia (กลืนลำบาก)", options: ["ไม่มี / ประเมินไม่ได้", "มี"], detail: ["มี"] },
    { key: "fa_aphasia", label: "Aphasia / Dysarthria (การพูด)", options: ["ไม่มี / ประเมินไม่ได้", "มี"], detail: ["มี"] },
    { key: "fa_listen", label: "Listening impairment (การฟัง)", options: ["ไม่มี / ประเมินไม่ได้", "มี"], detail: ["มี"] },
    { key: "fa_read", label: "Reading impairment (การอ่าน)", options: ["ไม่มี / ประเมินไม่ได้", "มี"], detail: ["มี"] },
    { key: "fa_write", label: "Writing impairment (การเขียน)", options: ["ไม่มี / ประเมินไม่ได้", "มี"], detail: ["มี"] },
    { key: "fa_void", label: "Voiding impairment (การขับถ่ายปัสสาวะ)", options: ["ไม่มี / ประเมินไม่ได้", "มี"], detail: ["มี"] },
    { key: "fa_fecal", label: "Fecal incontinence / impaction (อุจจาระ)", options: ["ไม่มี / ประเมินไม่ได้", "มี"], detail: ["มี"] },
  ] },
  { title: "ประเมินปัญหาและแผนการรักษา (Rehabilitation goal)", fields: [
    { key: "icf_impair", label: "Impairment", area: true, placeholder: "เช่น Rt. flaccid hemiparesis · Balance instability · Mild cognitive impairment" },
    { key: "goal_short", label: "Short term goal", area: true, placeholder: "เช่น Improve muscle strength · BADL training · Improve balance" },
    { key: "icf_disab", label: "Disability", area: true, placeholder: "เช่น Partial dependent BADL · Dependent ambulation with wheelchair" },
    { key: "goal_long", label: "Long term goal", area: true, placeholder: "เช่น Partial dependent BADL under supervision" },
    { key: "icf_handi", label: "Handicap", area: true, placeholder: "เช่น Cannot return to work and social" },
  ] },
  { title: "โปรแกรมการรักษา", fields: [
    { key: "pt_modal", label: "Physical Therapy · เครื่องมือ", multi: ["Sup Heat", "ES", "LASER", "TENS", "L-traction", "US", "Hydrotherapy", "C-traction", "SWD", "Other"] },
    { key: "pt_ex", label: "Physical Therapy · การออกกำลังและฝึก", multi: ["ROM / Stretching", "Strengthening", "Bed positioning / Mobility", "Ambulation", "Coordination training", "Chest PT and Breathing exercise", "Prosthetic training", "Cardiac Rehab Program", "Aerobic exercise", "Motor development program", "Balance training", "Other"] },
    { key: "pt_detail", label: "รายละเอียดโปรแกรมกายภาพบำบัด", area: true, placeholder: "เช่น PMS Rt. side · PROME Rt. side, AROME Lt. side · progressive ambulation training" },
    { key: "ot", label: "Occupational Therapy", multi: ["ADL training", "Swallowing Training", "Sensory desensitization", "Computer Training", "Hand Function", "Splinting", "Perception", "Other cognitive training", "Developmental stimulation"] },
    { key: "ot_detail", label: "รายละเอียดโปรแกรมกิจกรรมบำบัด", area: true, placeholder: "เช่น BADL training with one hand technique · mirror therapy" },
    { key: "st", label: "Speech Therapy", multi: ["Speech evaluation and training", "Group therapy", "Other"] },
    { key: "psy", label: "Psycho Therapy", multi: ["Psychological Evaluation and counseling", "Intellectual evaluation", "Group therapy"] },
    { key: "music", label: "Music therapy", multi: ["Music therapy"] },
    { key: "prog_detail", label: "รายละเอียดโปรแกรมอื่น ๆ", area: true },
  ] },
  { title: "ความเสี่ยง", fields: [
    { key: "risk", label: "Risk", multi: ["Autonomic Dysreflexia", "Falling", "Bleeding", "Risk of Fracture", "Others"] },
    { key: "risk_other", label: "ความเสี่ยงอื่น ๆ", showIf: ["risk", "Others"] },
    { key: "cardiac_risk", label: "Cardiac risk", options: ["LOW", "Moderate", "High"] },
    { key: "fall_risk", label: "ความเสี่ยงหกล้ม", options: ["ต่ำ", "ปานกลาง", "สูง"] },
  ] },
  { title: "แพทย์ผู้ตรวจ", fields: [
    { key: "doctor_name", label: "ชื่อแพทย์ผู้ตรวจ" },
    { key: "doctor_license", label: "เลขที่ใบประกอบวิชาชีพเวชกรรม" },
  ] },
  { title: "อาหาร", fields: [
    { key: "diet_type", label: "ประเภทอาหาร", options: ["อาหารธรรมดา", "อาหารอ่อน", "อาหารเหลว", "อาหารปั่นทางสาย", "อาหารเบาหวาน", "อาหารจำกัดเกลือ"] },
    { key: "feeding", label: "การรับประทาน", options: ["ทานเองได้", "ช่วยป้อน", "ทางสายให้อาหาร"] },
    { key: "diet_detail", label: "ประเภทและระดับอาหารที่ทาน (สูตร ปริมาณ มื้อ)", area: true, placeholder: "เช่น On NG feed, Glucerna 5.6 ช้อน + น้ำ 250 ml × 4 feed" },
    { key: "diet_note", label: "ข้อจำกัด / สิ่งที่ห้าม", placeholder: "เช่น งดหวาน · น้ำไม่เกิน 1,500 มล./วัน" },
  ] },
  { title: "แบบแผนการดำเนินชีวิต ก่อนเข้ารับการฟื้นฟู", fields: [
    { key: "life_sleep", label: "การพักผ่อนนอนหลับ", area: true },
    { key: "life_eat", label: "การรับประทานอาหาร", area: true },
    { key: "life_excrete", label: "การขับถ่ายอุจจาระ ปัสสาวะ", area: true },
  ] },
  { title: "ด้านจิตสังคมและจิตวิญญาณ", fields: [
    { key: "illness_perception", label: "การรับรู้ความเจ็บป่วย", area: true },
    { key: "rehab_goal", label: "ความคาดหวังของผู้รับบริการและญาติ", area: true },
  ] },
  { title: "ผู้ติดต่อฉุกเฉิน", fields: [
    { key: "emergency_name", label: "ชื่อผู้ติดต่อ", legacy: true },
    { key: "emergency_relation", label: "ความเกี่ยวข้อง", legacy: true },
    { key: "emergency_phone", label: "เบอร์โทร", placeholder: "08X-XXX-XXXX", legacy: true },
  ] },
  { title: "หมายเหตุ", fields: [{ key: "note", label: "หมายเหตุเพิ่มเติม", area: true }] },
];
/** ค่าที่แสดงของช่อง (GCS รวมคะแนน · สัญญาณชีพมีหน่วย · ระบุเพิ่มต่อท้าย · ตารางสรุปเป็นบรรทัด) · ว่าง = "" */
export function admValue(f: AdmField, d: Record<string, string | undefined>) {
  if (f.gcs) return gcsText(d);
  if (f.grid) {
    const g = f.grid;
    if (g.total) {
      const t = gridTotal(f, d);
      return t === null ? "" : `รวม ${t}/${g.total}\n${g.rows.filter(([r]) => d[`${f.key}_${r}`]).map(([r, label, o]) => `${label.split(" (")[0]} ${d[`${f.key}_${r}`]}/${o?.[o.length - 1] ?? ""}`).join(" · ")}`;
    }
    return g.rows.map(([r, label]) => {
      const vs = g.cols ? g.cols.map(([c]) => d[`${f.key}_${r}_${c}`] ? `${c.toUpperCase()} ${d[`${f.key}_${r}_${c}`]}` : "").filter(Boolean).join(" · ") : d[`${f.key}_${r}`] ?? "";
      return vs ? `${label.split(" (")[0]}: ${vs}` : "";
    }).filter(Boolean).join("\n");
  }
  const v = (f.calc && f.key === "vs_bmi" ? d.vs_bmi || bmiText(d.vs_bw, d.vs_ht) : d[f.key] ?? "").trim();
  const det = admDetailOn(f, d) ? (d[`${f.key}_detail`] ?? "").trim() : "";
  return v && f.unit ? `${v} ${f.unit}` : det ? `${v} · ${det}` : v;
}
/**
 * ผลตรวจรายบุคคล (หน้าแยกในกลุ่มข้อมูลทั่วไป · 9 ธ.ค. 2569): แต่ละครั้ง = วันที่ หัวข้อ รูป (ไม่เกิน 6 รูป) บันทึก · TMSE ติ๊กรายข้อตามแบบประเมิน รวม 0–30
 *  บันทึก: พยาบาล (สิทธิ์เขียนบันทึกพยาบาล) และนักบำบัด · ลบได้: ผู้บันทึก / ผู้จัดการสาขา
 */
export type RecordKind = "tmse" | "lab" | "xray" | "adl";
export const RECORDS: Record<RecordKind, { tab: string; title: string; titleLabel: string; titlePh: string; hint: string; score?: { max: number; cut: number; low: string } }> = {
  tmse: { tab: "ความจำ (TMSE)", title: "การรับรู้และความจำ (TMSE)", titleLabel: "หัวข้อ", titlePh: "เช่น ประเมินแรกรับ · ประเมินซ้ำ 3 เดือน",
    hint: "Thai Mental State Examination 30 คะแนน · ติ๊กตามแบบประเมิน ระบบรวมคะแนนให้", score: { max: 30, cut: 23, low: "23 คะแนนลงไป = สงสัยภาวะสมองเสื่อม ควรปรึกษาแพทย์" } },
  lab: { tab: "ผลแลป", title: "ผลแลป", titleLabel: "รายการตรวจ", titlePh: "เช่น CBC, BUN/Cr, Electrolyte, HbA1c", hint: "ถ่ายรูปใบผลแลปแนบ · บันทึกค่าที่ผิดปกติ" },
  xray: { tab: "X-ray", title: "X-ray", titleLabel: "ตำแหน่ง / ชนิด", titlePh: "เช่น Chest PA, Lt. hip", hint: "ถ่ายรูปฟิล์มหรือผลอ่าน · บันทึกผลอ่านของแพทย์" },
  // ADL ของพยาบาล (11 ธ.ค. 2569): Barthel Index + MORSE fall risk ทำแบบทดสอบรายข้อ (ชุดเดียวกับทีมฟื้นฟู) · บันทึกซ้ำได้ทุกเมื่อ แต่ละครั้งเป็นรายการใหม่ ไม่ทับของเดิม
  adl: { tab: "ADL", title: "ADL (Barthel · MORSE)", titleLabel: "หัวข้อ (ไม่บังคับ)",titlePh: "เช่น ประเมินแรกรับ · หลังหกล้ม · ประเมินซ้ำ", hint: "ทำแบบทดสอบ Barthel Index และ MORSE ระบบรวมคะแนนให้ · บันทึกได้หลายครั้ง" },
};
/** แบบทดสอบในบันทึก ADL (คีย์เดียวกับ TESTS ใน rehabTests) */
export const ADL_TESTS = ["barthel", "morse"] as const;
export type AdlKey = (typeof ADL_TESTS)[number];
/** รายข้อที่เก็บใน resident_records.data ของบันทึก ADL: คำตอบรายข้อ + คะแนนรวม (เฉพาะแบบทดสอบที่ทำ) */
export type AdlData = Partial<Record<AdlKey, { a: (number | null)[]; total: number }>>;
export const RECORD_KINDS = Object.keys(RECORDS) as RecordKind[];
/**
 * แบบประเมิน TMSE (Thai Mental State Examination · กลุ่มฟื้นฟูสมรรถภาพสมอง 2536) 6 ด้าน รวม 30 คะแนน · ข้อละ 1 คะแนน
 *  เลขข้อ (n) และหัวข้อย่อย (h) ตามแบบฟอร์ม "10. TMSE" ของทีม · ลำดับข้อในแต่ละด้านห้ามสลับ (รหัสที่เก็บ = ตำแหน่งข้อ)
 *  ติ๊กข้อที่ตอบถูก/ทำได้ → รวมคะแนนอัตโนมัติ · 23 ลงไป = สงสัยภาวะสมองเสื่อม
 *  ไม่มีคอลัมน์เก็บรายข้อ: เก็บคะแนนรวมใน score และสรุปรายด้าน + ข้อที่ทำไม่ได้ไว้ต้นบันทึก (tmseSummary)
 */
export const TMSE: { th: string; en: string; how: string; items: { n: string; q: string; s: string; h?: string }[] }[] = [
  { th: "การรับรู้สถานที่และเวลา", en: "Orientation", how: "ถามทีละข้อ ตอบถูกได้ข้อละ 1 คะแนน", items: [
    { n: "1.1", q: "วันนี้วันอะไร (จันทร์ – อาทิตย์)", s: "วัน" }, { n: "1.2", q: "วันนี้วันที่เท่าไร", s: "วันที่" }, { n: "1.3", q: "เดือนนี้เดือนอะไร", s: "เดือน" },
    { n: "1.4", q: "ขณะนี้เป็นช่วงไหนของวัน (เช้า กลางวัน บ่าย เย็น กลางคืน)", s: "ช่วงของวัน" }, { n: "1.5", q: "ที่นี่ที่ไหน", s: "สถานที่" }, { n: "1.6", q: "คนที่เห็นในภาพคือใคร", s: "คนในภาพ" } ] },
  { th: "การจดจำ", en: "Registration", how: "บอกของ 3 อย่างแล้วให้พูดตามทันที (บอกว่าจะถามซ้ำภายหลัง) ตอบถูกข้อละ 1 คะแนน", items: [
    { n: "2.1", q: "ต้นไม้", s: "จำ: ต้นไม้" }, { n: "2.2", q: "รถยนต์", s: "จำ: รถยนต์" }, { n: "2.3", q: "มือ", s: "จำ: มือ" } ] },
  { th: "ความตั้งใจ", en: "Attention", how: "ให้บอกวันย้อนหลัง (อา จ อ พ พฤ ศ ส) เริ่มจากวันเสาร์ ถูกได้วันละ 1 คะแนน", items: [
    { n: "3.1", q: "วันเสาร์", s: "ย้อน: เสาร์" }, { n: "3.2", q: "วันศุกร์", s: "ย้อน: ศุกร์" }, { n: "3.3", q: "วันพฤหัสบดี", s: "ย้อน: พฤหัสบดี" }, { n: "3.4", q: "วันพุธ", s: "ย้อน: พุธ" }, { n: "3.5", q: "วันอังคาร", s: "ย้อน: อังคาร" } ] },
  { th: "การคำนวณ", en: "Calculation", how: "100 ลบ 7 ไปเรื่อย ๆ 3 ครั้ง ถูกครั้งละ 1 คะแนน", items: [
    { n: "4.1", q: "93", s: "ลบ 7 ครั้งที่ 1" }, { n: "4.2", q: "86", s: "ลบ 7 ครั้งที่ 2" }, { n: "4.3", q: "79", s: "ลบ 7 ครั้งที่ 3" } ] },
  { th: "ภาษา", en: "Language", how: "ข้อละ 1 คะแนน", items: [
    { n: "5.1.1", h: "5.1 ถามว่าสิ่งนี้เรียกว่าอะไร", q: "นาฬิกา (ชี้ที่นาฬิกาข้อมือ)", s: "เรียกชื่อนาฬิกา" }, { n: "5.1.2", q: "เสื้อผ้า (ชี้ที่เสื้อ)", s: "เรียกชื่อเสื้อผ้า" },
    { n: "5.2", q: "ให้พูดตาม \"ยายพาหลานไปซื้อขนมที่ตลาด\"", s: "พูดตาม" },
    { n: "5.3.1", h: "5.3 ทำตามสั่ง 3 ข้อ", q: "หยิบกระดาษด้วยมือขวา", s: "คำสั่ง: หยิบด้วยมือขวา" }, { n: "5.3.2", q: "พับกระดาษครึ่งแผ่น", s: "คำสั่ง: พับครึ่ง" }, { n: "5.3.3", q: "ส่งกระดาษให้ผู้ตรวจ", s: "คำสั่ง: ส่งให้ผู้ตรวจ" },
    { n: "5.4", q: "อ่านข้อความแล้วทำตาม \"หลับตา\"", s: "อ่านแล้วหลับตา" }, { n: "5.5", q: "วาดภาพให้เหมือนตัวอย่าง", s: "วาดภาพ" },
    { n: "5.6.1", h: "5.6 บอกว่าเหมือนกันอย่างไร", q: "กล้วยกับส้มเหมือนกันคือ (เป็นผลไม้)", s: "กล้วย–ส้ม" }, { n: "5.6.2", q: "แมวกับสุนัขเหมือนกันคือ (เป็นสัตว์)", s: "แมว–สุนัข" } ] },
  { th: "การระลึก", en: "Recall", how: "ถามของ 3 อย่างที่ให้จำตามข้อ 2 ตอบถูกข้อละ 1 คะแนน", items: [
    { n: "6.1", q: "ต้นไม้", s: "ระลึก: ต้นไม้" }, { n: "6.2", q: "รถยนต์", s: "ระลึก: รถยนต์" }, { n: "6.3", q: "มือ", s: "ระลึก: มือ" } ] },
];
/** รหัสข้อ "หมวด.ข้อ" เช่น "0.3" */
export const TMSE_IDS = TMSE.flatMap((g, i) => g.items.map((_, k) => `${i}.${k}`));
/** สรุปผล TMSE ไว้ต้นบันทึก: คะแนนรายด้าน + ข้อที่ทำไม่ได้ */
export function tmseSummary(ok: string[]) {
  const has = new Set(ok);
  const per = TMSE.map((g, i) => `${g.th} ${g.items.filter((_, k) => has.has(`${i}.${k}`)).length}/${g.items.length}`).join(" · ");
  const miss = TMSE.flatMap((g, i) => g.items.filter((_, k) => !has.has(`${i}.${k}`)).map((x) => x.s));
  return `TMSE ${has.size}/30 · ${per}${miss.length ? `
ข้อที่ทำไม่ได้: ${miss.join(", ")}` : ""}`;
}
export type ResidentRecord = { id: string; kind: RecordKind; date: string | null; title: string | null; score: number | null; note: string | null; author: string | null; at: string; n: number; mine?: boolean; data?: AdlData | null };

export const ADMISSION_FIELDS = ADMISSION.flatMap((s) => s.fields);

/**
 * บันทึกแรกรับแบบ 2 แท็บ กรอกทีละหมวด (18 ธ.ค. 2569) · ใช้ช่องเดิมทุก key (ข้อมูลเก่าแสดงต่อ · ไม่ต้องแก้ฐานข้อมูล)
 *  nur = แรกรับพยาบาล (พยาบาล · ต้องบันทึกก่อนเขียน Nurse Note) · doc = Admission แพทย์ (พยาบาลและทีมฟื้นฟู)
 *  ช่องที่อยู่ทั้ง 2 แท็บ (ประวัติ แพ้ยา GCS) = ช่องเดียวกัน ใครกรอกก่อนอีกแท็บเห็นทันที
 *  core = ช่องหลัก · more = รายละเอียดเพิ่ม (พับไว้) · abn = แสดงเมื่อตรวจร่างกาย "มีผิดปกติ" · neuro = ซ่อนเมื่อระบบประสาท "ไม่มีปัญหา"
 *  fa = ปัญหาที่พบ (Functional Assessment 7 ช่องเดิม) เป็นช่องติ๊กเดียว · plan = รอบการวัด · auto = ข้อมูลจากที่อื่น (สัญญา คอร์ส สัญญาณชีพแรกรับ)
 */
export type AdmPart = "nur" | "doc";
export type AdmStep = { t: string; core: string[]; more?: string[]; abn?: string[]; neuro?: string[]; fa?: boolean; plan?: boolean; auto?: "contract" | "team" | "vitals" };
export const FA_KEYS: [key: string, short: string][] = [["fa_dysphagia", "กลืนลำบาก"], ["fa_aphasia", "พูด / ออกเสียง"], ["fa_listen", "การฟัง"], ["fa_read", "การอ่าน"], ["fa_write", "การเขียน"], ["fa_void", "ขับถ่ายปัสสาวะ"], ["fa_fecal", "ขับถ่ายอุจจาระ"]];
const HX = ["diagnosis", "chief_complaint", "chronic_list", "chronic_other", "present_illness", "allergy_drug", "allergy_food"];
const VS_KEYS = ["vs_t", "vs_p", "vs_r", "vs_bp", "vs_o2", "vs_ht", "vs_bw", "vs_bmi"];
export const ADM_PARTS: Record<AdmPart, { label: string; who: string; steps: AdmStep[] }> = {
  nur: { label: "แรกรับพยาบาล", who: "พยาบาล", steps: [
    { t: "รับเข้าและสภาพแรกรับ", auto: "contract", core: ["arrive_by", "consciousness", "mobility", "general_status"], more: ["arrive_note", "devices", "blood_group", "hospital", "emergency_name", "emergency_relation", "emergency_phone"] },
    { t: "ประวัติและอาการ", core: [...HX, "gcs"], more: ["history", "surgery", "surgery_detail", "prior_treatment"] },
    { t: "สัญญาณชีพและรอบการวัด", core: VS_KEYS, plan: true },
    { t: "คัดกรองความเสี่ยง", core: ["fall_risk", "pressure_sore", "cognition"] },
    { t: "อาหาร", core: ["diet_type", "feeding"], more: ["diet_detail", "diet_note"] },
    { t: "ชีวิตประจำวันและจิตใจ", core: ["rehab_goal"], more: ["life_sleep", "life_eat", "life_excrete", "illness_perception", "note"] },
  ] },
  doc: { label: "Admission แพทย์", who: "พยาบาลและทีมฟื้นฟู", steps: [
    { t: "ประวัติ", auto: "team", core: [...HX, "treat_goal", "treat_goal_other"],
      more: ["premorbid", "preadmission", "history", "surgery", "surgery_detail", "prior_treatment", "reg_meds", "followup", "last_lab", "potential_risk", "allergy_sx", "smoke", "alcohol", "other_systems",
        "family_hx", "home_env", "occupation", "education", "religion", "coverage", "history_from", "hometown", "address_now", "admit_no", "admit_date",
        "team_doctor", "team_nurse", "team_pt", "team_ot", "team_st", "team_psy", "team_sw", "team_music"] },
    { t: "ตรวจร่างกาย", auto: "vitals", core: ["general_appearance", "gcs", "pe_quick"], abn: ["pe_heent", "pe_heart", "pe_lung", "pe_other"], more: ["pe_ext"] },
    { t: "ระบบประสาท", core: ["neuro_on"], neuro: ["motor", "brunnstrom", "neuro_note", "mas", "sensory", "reflex", "bbk", "jps", "balance"] },
    { t: "กลืน พูด ความคิด", core: [], fa: true, more: ["swallow", "speech_lang", "neglect", "moca", "mood_2q9q"] },
    { t: "Barthel ADL", core: ["bi"], more: ["adl_now"] },
    { t: "เป้าหมาย", core: ["icf_impair", "goal_short", "goal_long"], more: ["icf_disab", "icf_handi"] },
    { t: "โปรแกรมและความเสี่ยง", core: ["pt_ex", "ot", "risk", "risk_other", "cardiac_risk", "doctor_name"], more: ["pt_modal", "pt_detail", "ot_detail", "st", "psy", "music", "prog_detail", "doctor_license"] },
  ] },
};
const ADM_BY_KEY = new Map(ADMISSION_FIELDS.map((f) => [f.key, f]));
export const admField = (k: string) => ADM_BY_KEY.get(k);
/** key ทั้งหมดของช่องที่ใช้เก็บข้อมูล (GCS 3 ช่อง · ตาราง · ช่องระบุเพิ่ม) */
function storeKeys(f: AdmField): string[] {
  if (f.gcs) return GCS.map((g) => g.key);
  if (f.grid) return gridKeys(f);
  return f.detail ? [f.key, `${f.key}_detail`] : [f.key];
}
/** key ที่แท็บนี้บันทึกได้ (ส่งเฉพาะของแท็บตัวเอง · ฐานข้อมูลรวมกับของอีกแท็บ) */
export function partKeys(part: AdmPart): string[] {
  const ks = ADM_PARTS[part].steps.flatMap((s) => [...s.core, ...(s.more ?? []), ...(s.abn ?? []), ...(s.neuro ?? []), ...(s.fa ? FA_KEYS.map(([k]) => k) : [])]);
  return [...new Set(ks.flatMap((k) => { const f = ADM_BY_KEY.get(k); return f ? storeKeys(f) : []; }))];
}
/** ผู้บันทึกและเวลาของแต่ละแท็บ (_nur_by / _nur_at · _doc_by / _doc_at) · แบบเก่าที่ไม่มีป้าย = นับเป็นแรกรับพยาบาล */
export function admPartInfo(adm: Clinic["admission"], part: AdmPart): { by: string; at: string } | null {
  if (!adm) return null;
  const d = adm.data ?? {};
  if (d[`_${part}_at`]) return { by: d[`_${part}_by`] || "-", at: d[`_${part}_at`] };
  return part === "nur" && !d._doc_at ? { by: adm.assessed_by ?? "-", at: adm.at } : null;
}
/** บันทึกแรกรับพยาบาลแล้ว (ปลดล็อก Nurse Note ของรับเข้าใหม่) */
export const nurDone = (adm: Clinic["admission"]) => !!admPartInfo(adm, "nur");
/** เงื่อนไข SQL คู่กัน (alias a = resident_admissions): มีแรกรับพยาบาลแล้ว */
export const NUR_DONE_SQL = "(a.data->>'_nur_at' IS NOT NULL OR a.data->>'_doc_at' IS NULL)";

export async function call<T>(url: string, body?: object): Promise<T> {
  const r = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "ทำรายการไม่สำเร็จ");
  return d as T;
}
export const fetchClinic = (id: string) => call<Clinic>(`/api/clinic?op=resident&id=${encodeURIComponent(id)}`);
export const clinic = (body: object) => call<{ ok: boolean; id?: string; used?: number; total?: number; stock?: number }>("/api/clinic", body);
export const fetchDocSettings = () => call<{ settings: Record<string, string> }>("/api/clinic?op=doc_settings").then((d) => d.settings);
