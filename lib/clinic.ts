/** งานพยาบาลและกายภาพ: แบบฟอร์มประเมินแรกรับ ชนิดบันทึก และตัวช่วยเรียก /api/clinic (ใช้ได้ทั้งหน้าเว็บและ server) */

/** aide = บันทึกผู้ช่วยพยาบาล (โน้ตรายเวร แบบเดียวกับ Nurse Note · title = เวร) */
export const NOTE_KINDS = ["nurse", "problem", "insulin", "physio", "referral", "aide"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export const NOTE_LABEL: Record<NoteKind, string> = { nurse: "Nurse Note", problem: "Problem list", insulin: "ฉีดอินซูลิน", physio: "ทีมฟื้นฟู", referral: "ใบส่งต่อ", aide: "บันทึกผู้ช่วยพยาบาล" };

export type Note = { id: string; kind: NoteKind; title: string | null; body: string | null; data: Record<string, unknown>; status: string | null; author: string | null; at: string;
  /** ตำแหน่งของผู้บันทึก (staff_users.access_level) */
  author_role?: string | null };
export type Course = { id: string; name: string; total: number; used: number; price: number; status: string; created_by: string | null; invoice_id: string | null; at: string;
  /** อายุคอร์ส (lib/physio CourseLife) */
  expires_on?: string | null; life?: number | null;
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
  contractAllergy?: { drug_allergy: string | null; food_allergy: string | null; regular_meds?: string | null } | null;
  /** โรคประจำตัวในทะเบียน (ใช้หารอบการวัดที่แนะนำในแบบประเมินแรกรับ) */
  chronic?: string | null;
  /** ฝ่ายขาย/แคชเชียร์: บันทึกการฟื้นฟูไม่มีเนื้อหาการรักษาและรูป (api/clinic physioMeta) */
  meta?: boolean };

/**
 * ช่องในแบบประวัติและประเมินแรกรับ (เก็บเป็น JSON ตาม key · ค่าเป็นข้อความทั้งหมด)
 *  options = เลือก 1 ข้อ · multi = ติ๊กได้หลายข้อ (เก็บ "A, B") · unit = หน่วยท้ายช่อง · small = ช่องสั้น (สัญญาณชีพ) · calc = คำนวณให้ (BMI)
 *  gcs = ตาราง Glasgow Coma Scale (เก็บ gcs_e / gcs_v / gcs_m)
 */
export type AdmField = { key: string; label: string; options?: string[]; area?: boolean; placeholder?: string; multi?: string[]; unit?: string; small?: boolean; calc?: boolean; gcs?: boolean; showIf?: [key: string, has: string] };
/** แสดงช่องนี้ไหม: showIf = แสดงเมื่อช่อง key (ติ๊กหลายข้อ) มีข้อ has · เช่น โรคประจำตัวอื่น ๆ แสดงเมื่อติ๊ก "อื่น ๆ" */
export const admShown = (f: AdmField, d: Record<string, string>) => !f.showIf || (d[f.showIf[0]] ?? "").split(", ").includes(f.showIf[1]);
export const CHRONIC_OTHER = "อื่น ๆ";
/** คำอธิบายภาษาไทยใต้ตัวย่อในช่องติ๊ก (โรคประจำตัว · สภาพทั่วไป) */
export const MULTI_TH: Record<string, string> = {
  HT: "ความดันโลหิตสูง", DM: "เบาหวาน", DLP: "ไขมันในเลือดสูง", CA: "มะเร็ง", Stroke: "หลอดเลือดสมอง", Migraine: "ไมเกรน", CHD: "หัวใจขาดเลือด",
  "Chest Pain": "เจ็บหน้าอก", Asthma: "หอบหืด", "Viral Hepatitis": "ไวรัสตับอักเสบ", Gout: "เกาต์", TB: "วัณโรค", Convulsion: "ชัก", Rheumatoid: "รูมาตอยด์",
  "Renal Failure": "ไตวาย", NG: "สายให้อาหารทางจมูก", Oxygen: "ให้ออกซิเจน", "On Foley cath": "สายสวนปัสสาวะ", "อื่น ๆ": "ระบุเอง",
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
 * แบบประวัติและประเมินแรกรับ (9 ธ.ค. 2569): เรียงตามแบบฟอร์มกระดาษข้อ 3–7 · ช่องเดิมทุกช่องยังอยู่ (key เดิม ข้อมูลเก่าแสดงต่อ)
 *  เลิกถาม ADL (Barthel) · Braden · ระดับความปวด (ค่าเดิมยังอยู่ในข้อมูล · Braden < 13 ยังนับในตารางพลิกตัว)
 */
export const ADMISSION: { title: string; fields: AdmField[] }[] = [
  { title: "การตรวจสัญญาณชีพแรกรับ", fields: [
    { key: "vs_t", label: "T (อุณหภูมิ)", unit: "°C", small: true },
    { key: "vs_p", label: "P (ชีพจร)", unit: "/min", small: true },
    { key: "vs_r", label: "R (หายใจ)", unit: "/min", small: true },
    { key: "vs_bp", label: "BP (ความดัน)", unit: "mmHg", small: true, placeholder: "120/80" },
    { key: "vs_o2", label: "O₂ sat", unit: "%", small: true },
    { key: "vs_ht", label: "HT (ส่วนสูง)", unit: "cm", small: true },
    { key: "vs_bw", label: "BW (น้ำหนัก)", unit: "kg", small: true },
    { key: "vs_bmi", label: "BMI Index", small: true, calc: true },
  ] },
  { title: "ประวัติของผู้ป่วย", fields: [
    { key: "general_status", label: "สภาพทั่วไป", multi: ["NG", "T-tube", "Oxygen", "On Foley cath"] },
    { key: "devices", label: "อุปกรณ์ทางการแพทย์อื่น ๆ", placeholder: "เช่น Tracheostomy, PEG" },
    { key: "hospital", label: "โรงพยาบาลที่รักษาประจำ / แพทย์เจ้าของไข้", placeholder: "เช่น รพ.ศิริราช · นพ.สมชาย" },
    { key: "arrive_by", label: "ผู้รับบริการมาโดย", options: ["ญาตินำส่งเอง", "รถพยาบาลไปรับจาก", "มาเอง", "อื่น ๆ"] },
    { key: "arrive_note", label: "รายละเอียดการมา", placeholder: "เช่น รถ รพ.กรุงเทพคริสเตียนมาส่ง" },
    { key: "chief_complaint", label: "อาการสำคัญ / ความต้องการสำคัญ", area: true, placeholder: "เช่น ฟื้นฟูร่างกายหลัง Stroke" },
    { key: "chronic_list", label: "โรคประจำตัว", multi: CHRONIC_LIST },
    { key: "chronic_other", label: "โรคประจำตัวอื่น ๆ", showIf: ["chronic_list", "อื่น ๆ"], area: true, placeholder: "เช่น Hypothyroid, Neurogenic bladder, OSA on BiPAP ตอนนอน" },
    { key: "allergy_drug", label: "ประวัติการแพ้ยา", placeholder: "ปฏิเสธ หรือระบุชื่อยาและอาการ" },
    { key: "allergy_food", label: "ประวัติการแพ้อาหาร", placeholder: "ปฏิเสธ หรือระบุ" },
    { key: "present_illness", label: "ประวัติการเจ็บป่วยปัจจุบัน", area: true },
    { key: "history", label: "ประวัติการเจ็บป่วยในอดีต", area: true },
    { key: "diagnosis", label: "การวินิจฉัยของแพทย์", placeholder: "เช่น Ischemic stroke" },
    { key: "prior_treatment", label: "การรักษาที่เคยได้รับ", area: true, placeholder: "เช่น ทำกายภาพ วันละ 2 รอบ" },
    { key: "surgery", label: "เคยได้รับการผ่าตัด", options: ["ไม่มี", "มี"] },
    { key: "surgery_detail", label: "รายละเอียดการผ่าตัด", placeholder: "เช่น HNP ผ่าตัด ก.พ. 60 รพ.กรุงเทพคริสเตียน" },
    { key: "blood_group", label: "หมู่เลือด", options: ["A", "B", "AB", "O", "ไม่ทราบ"] },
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
    { key: "rehab_goal", label: "ความคาดหวัง หรือเป้าหมายการฟื้นฟู", area: true },
  ] },
  { title: "ความสามารถในการปฏิบัติกิจวัตรประจำวันในปัจจุบัน", fields: [
    { key: "adl_now", label: "ความสามารถในปัจจุบัน", area: true, placeholder: "เช่น รู้ตัวดี แขนซ้ายเกรด 2 ยกในแนวราบจะปวด" },
  ] },
  { title: "ประเมินระดับการเปลี่ยนแปลงของความรู้สึกตัว", fields: [{ key: "gcs", label: "Glasgow coma scale (GCS) 15 คะแนน", gcs: true }] },
  { title: "ประเมินแรกรับ", fields: [
    { key: "consciousness", label: "ระดับความรู้สึกตัว", options: ["รู้สึกตัวดี", "สับสน", "ซึม", "ไม่รู้สึกตัว"] },
    { key: "mobility", label: "การเคลื่อนไหว", options: ["เดินได้เอง", "ใช้อุปกรณ์ช่วยเดิน", "รถเข็น", "ติดเตียง"] },
    { key: "fall_risk", label: "ความเสี่ยงหกล้ม", options: ["ต่ำ", "ปานกลาง", "สูง"] },
    { key: "pressure_sore", label: "แผลกดทับ", placeholder: "ไม่มี หรือระบุตำแหน่งและระดับ" },
    { key: "cognition", label: "การรับรู้ / ความจำ", options: ["ปกติ", "หลงลืมเล็กน้อย", "สมองเสื่อม"] },
  ] },
  { title: "ผู้ติดต่อฉุกเฉิน", fields: [
    { key: "emergency_name", label: "ชื่อผู้ติดต่อ" },
    { key: "emergency_relation", label: "ความเกี่ยวข้อง" },
    { key: "emergency_phone", label: "เบอร์โทร", placeholder: "08X-XXX-XXXX" },
  ] },
  { title: "หมายเหตุ", fields: [{ key: "note", label: "หมายเหตุเพิ่มเติม", area: true }] },
];
/** ค่าที่แสดงของช่อง (GCS รวมคะแนน · สัญญาณชีพมีหน่วย) · ว่าง = "" */
export function admValue(f: AdmField, d: Record<string, string | undefined>) {
  if (f.gcs) return gcsText(d);
  const v = (f.calc && f.key === "vs_bmi" ? d.vs_bmi || bmiText(d.vs_bw, d.vs_ht) : d[f.key] ?? "").trim();
  return v && f.unit ? `${v} ${f.unit}` : v;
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

export async function call<T>(url: string, body?: object): Promise<T> {
  const r = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "ทำรายการไม่สำเร็จ");
  return d as T;
}
export const fetchClinic = (id: string) => call<Clinic>(`/api/clinic?op=resident&id=${encodeURIComponent(id)}`);
export const clinic = (body: object) => call<{ ok: boolean; id?: string; used?: number; total?: number; stock?: number }>("/api/clinic", body);
export const fetchDocSettings = () => call<{ settings: Record<string, string> }>("/api/clinic?op=doc_settings").then((d) => d.settings);
