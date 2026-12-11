/**
 * Objective - ผลการตรวจประเมิน แบบติ๊กตามแบบฟอร์มตรวจร่างกายของทีมฟื้นฟู (11 ธ.ค. 2569)
 *  Red flag · ประวัติ · Physical examination · Functional assessment · Gait · Body alignment · Sensation · Pain (+ Body chart) · Risk
 *  เก็บใน clinical_notes.data.exam = { ค่าแต่ละช่อง, marks: จุดบนรูปร่างกาย } · ช่อง "รายละเอียดเพิ่มเติม" ยังเป็น data.pe เหมือนเดิม
 *  ข้อความสรุป (examText) ใส่ในข้อความรวมของบันทึก (O: …) ให้ตาราง Progress note และสรุปรายสัปดาห์อ่านได้
 */

/** one = เลือกได้ 1 · multi = เลือกได้หลายข้อ (none = ตัวเลือกที่ล้างข้ออื่น เช่น "ไม่มี") · other = มีช่องพิมพ์ "อื่น ๆ" · note = มีช่องรายละเอียดต่อท้าย */
export type ExamField =
  | { k: string; label: string; type: "one"; opts: string[]; note?: string; when?: [string, string] }
  | { k: string; label: string; type: "multi"; opts: string[]; none?: string; other?: boolean; note?: string; when?: [string, string] }
  | { k: string; label: string; type: "text"; ph?: string; short?: boolean; when?: [string, string] }
  | { k: string; label: string; type: "muscle"; when?: [string, string] }
  | { k: string; label: string; type: "body"; when?: [string, string] };
export type ExamSection = { title: string; hint?: string; fields: ExamField[] };

const ASSIST = ["Independent", "Supervision", "Min assist", "Mod assist", "Max assist", "Dependent"];
const BAL = ["zero", "poor", "fair", "good", "normal"];
const SENSE = ["Absent", "Impair", "Intact"];

export const EXAM: ExamSection[] = [
  { title: "Red flag", fields: [
    { k: "red", label: "Red flag", type: "multi", none: "ไม่มี", other: true, opts: ["ไม่มี", "Cauda equina syndrome", "ชาบริเวณ Saddle", "กระดูกหักที่ไม่ได้รักษา", "มีไข้", "กลั้นปัสสาวะ/อุจจาระไม่ได้", "มีประวัติมะเร็ง", "มีประวัติเนื้องอก", "มีอายุมากกว่า 50 ปี", "ปวดตอนกลางคืน", "มีภาวะบาดเจ็บรุนแรง"] },
  ] },
  { title: "ประวัติ", fields: [
    { k: "hx", label: "History of illness", type: "text", ph: "ประวัติการเจ็บป่วย" },
    { k: "ud", label: "U/D", type: "text", ph: "โรคประจำตัว", short: true },
  ] },
  // เลิกใช้หมวด "การปรึกษาแพทย์" (consult/mddx/med/caution/lab) ตามที่ผู้ใช้ขอ 11 ธ.ค. 2569
  { title: "Physical examination", fields: [
    { k: "equip", label: "Medical equipment", type: "text", ph: "เช่น NG tube, Foley cath, O₂ cannula", short: true },
    { k: "loc", label: "Level of consciousness", type: "one", opts: ["Alert", "Drowsiness", "Stupor", "Coma"] },
    { k: "coop", label: "Co-operation", type: "one", opts: ["Follow commands", "Not follow commands"] },
    { k: "comm", label: "Communication", type: "multi", opts: ["Non-verbal", "Verbal, Speech", "Normal", "Dysarthria", "Aphasia", "Whisper"] },
    { k: "ms", label: "Muscle strength", type: "muscle" },
    { k: "tone", label: "Muscle tone", type: "multi", opts: ["Flaccidity", "Hypotone", "Normal tone", "Hypertone", "Rigidity"], note: "comments" },
    { k: "mlen", label: "Muscle length", type: "multi", opts: ["Normal", "Tightness", "Shortening", "Contracture"], note: "comments" },
  ] },
  { title: "Functional assessment", fields: [
    { k: "bed", label: "Bed mobility", type: "one", opts: ["Yes", "No", "N/A"] },
    { k: "roll", label: "Rolling", type: "one", opts: ASSIST },
    { k: "tosit", label: "Come to sit", type: "one", opts: ASSIST },
    { k: "tostand", label: "Come to stand", type: "one", opts: ASSIST },
    { k: "sitS", label: "Sitting balance · Static", type: "one", opts: BAL },
    { k: "sitD", label: "Sitting balance · Dynamic", type: "one", opts: BAL },
    { k: "stS", label: "Standing balance · Static", type: "one", opts: BAL },
    { k: "stD", label: "Standing balance · Dynamic", type: "one", opts: BAL },
  ] },
  { title: "Gait analysis", fields: [
    { k: "swing", label: "Swing phase", type: "text", short: true },
    { k: "stance", label: "Stance phase", type: "text", short: true },
  ] },
  { title: "Body alignment · Sensation", hint: "Sensation: ทดสอบ 4 ครั้ง (Absent = ไม่ถูกเลย · Impair = ถูก 1–3 ครั้ง · Intact = ถูกทุกครั้ง)", fields: [
    { k: "align", label: "Body alignment", type: "one", opts: ["normal", "shift to Rt", "shift to Lt"] },
    { k: "sPain", label: "Sensation · Pain", type: "one", opts: SENSE, note: "รายละเอียด" },
    { k: "sTouch", label: "Sensation · Touch", type: "one", opts: SENSE, note: "รายละเอียด" },
    { k: "sProp", label: "Sensation · Proprioceptive", type: "one", opts: SENSE, note: "รายละเอียด" },
  ] },
  { title: "Pain assessment", fields: [
    { k: "pain", label: "Does patient have pain?", type: "one", opts: ["No", "Yes"] },
    { k: "vas", label: "Pain assessment tool · VAS (0–10)", type: "text", short: true, ph: "เช่น 6", when: ["pain", "Yes"] },
    { k: "dur", label: "Duration", type: "one", opts: ["Intermittent", "Constant"], when: ["pain", "Yes"] },
    { k: "char", label: "Characteristic of pain", type: "multi", opts: ["Prick", "Sharp", "Dull", "Burning", "Colic"], other: true, when: ["pain", "Yes"] },
    { k: "freq", label: "Frequency", type: "one", opts: ["Less than daily", "Daily", "All the time"], when: ["pain", "Yes"] },
    { k: "marks", label: "ตำแหน่งที่ปวด (Body chart)", type: "body" },
  ] },
  { title: "Risk assessment", fields: [
    { k: "risk", label: "Risk assessment", type: "multi", opts: ["Burn", "Fracture", "Fall"], other: true },
  ] },
];

/** กำลังกล้ามเนื้อแบบกากบาท: แขน/ขา ขวา/ซ้าย */
export const MS_CELLS: [string, string][] = [["ru", "แขนขวา"], ["lu", "แขนซ้าย"], ["rl", "ขาขวา"], ["ll", "ขาซ้าย"]];

/** รูปร่างกาย: ด้านหน้า หลัง ขวา ซ้าย */
export type View = "f" | "b" | "r" | "l";
export const VIEWS: [View, string][] = [["f", "ด้านหน้า"], ["b", "ด้านหลัง"], ["r", "ด้านขวา"], ["l", "ด้านซ้าย"]];
/** จุดบนรูปร่างกาย · lv = ระดับปวด 0–10 (จุดวงกลม) · t = ข้อความที่วางเอง · note = รายละเอียดเมื่อกดที่จุด · x,y = พิกัดในรูป (100 × 260) */
export type BodyMark = { id: string; v: View; x: number; y: number; lv?: number; t?: string; note?: string };

export type Exam = Record<string, string | string[] | Record<string, string> | BodyMark[] | undefined> & { marks?: BodyMark[] };

const s = (v: unknown, n = 400) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** ทำความสะอาดค่าที่ส่งมา (เก็บเฉพาะช่องที่รู้จัก · ตัวเลือกต้องอยู่ในรายการ) */
export function cleanExam(raw: unknown): Exam | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>, out: Exam = {};
  for (const f of EXAM.flatMap((x) => x.fields)) {
    const v = r[f.k];
    if (f.type === "text") { const t = s(v, 1000); if (t) out[f.k] = t; }
    else if (f.type === "one") { const t = s(v); if (f.opts.includes(t)) out[f.k] = t; }
    else if (f.type === "multi") { const a = Array.isArray(v) ? Array.from(new Set(v.map((x) => s(x)).filter((x) => f.opts.includes(x)))) : []; if (a.length) out[f.k] = a; if (f.other) { const o = s(r[`${f.k}_o`]); if (o) out[`${f.k}_o`] = o; } }
    else if (f.type === "muscle") { const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {}; const m = Object.fromEntries([...MS_CELLS.map(([k]) => k), "note"].map((k) => [k, s(o[k], k === "note" ? 1000 : 12)]).filter(([, x]) => x)); if (Object.keys(m).length) out[f.k] = m; }
    else if (f.type === "body") {
      const a = (Array.isArray(v) ? v : []).slice(0, 60).flatMap((m): BodyMark[] => {
        if (!m || typeof m !== "object") return [];
        const o = m as Record<string, unknown>, vw = String(o.v) as View, x = Number(o.x), y = Number(o.y), lv = Number(o.lv);
        if (!VIEWS.some(([k]) => k === vw) || !(x >= 0 && x <= 100 && y >= 0 && y <= 260)) return [];
        const t = s(o.t, 40), note = s(o.note, 300), hasLv = o.lv !== undefined && o.lv !== null && o.lv !== "" && Number.isInteger(lv) && lv >= 0 && lv <= 10;
        if (!hasLv && !t) return [];
        return [{ id: s(o.id, 40) || Math.random().toString(36).slice(2, 10), v: vw, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, ...(hasLv ? { lv } : {}), ...(t ? { t } : {}), ...(note ? { note } : {}) }];
      });
      if (a.length) out.marks = a;
    }
    if ("note" in f && f.note) { const n = s(r[`${f.k}_n`], 1000); if (n) out[`${f.k}_n`] = n; }
  }
  return Object.keys(out).length ? out : null;
}

export const examFilled = (e: Exam | null | undefined) => !!e && Object.keys(e).length > 0;
const viewTh = (v: View) => VIEWS.find(([k]) => k === v)?.[1] ?? "";

/** ข้อความสรุป Objective จากแบบติ๊ก (บรรทัดละหัวข้อ) */
export function examText(e: Exam | null | undefined): string {
  if (!e) return "";
  const out: string[] = [];
  for (const f of EXAM.flatMap((x) => x.fields)) {
    const v = e[f.k];
    let line = "";
    if (f.type === "text" || f.type === "one") line = typeof v === "string" ? v : "";
    else if (f.type === "multi") line = [...(Array.isArray(v) ? (v as string[]) : []), ...(f.other && typeof e[`${f.k}_o`] === "string" ? [`อื่น ๆ: ${e[`${f.k}_o`]}`] : [])].join(", ");
    else if (f.type === "muscle" && v && typeof v === "object" && !Array.isArray(v)) { const m = v as Record<string, string>; line = [...MS_CELLS.filter(([k]) => m[k]).map(([k, t]) => `${t} ${m[k]}`), m.note].filter(Boolean).join(" · "); }
    else if (f.type === "body") line = (e.marks ?? []).map((m) => `${viewTh(m.v)}${m.t ? ` "${m.t}"` : ""}${m.lv !== undefined ? ` ปวด ${m.lv}/10` : ""}${m.note ? ` (${m.note})` : ""}`).join(" · ");
    const n = "note" in f && f.note && typeof e[`${f.k}_n`] === "string" ? e[`${f.k}_n`] as string : "";
    if (line || n) out.push(`${f.label}: ${[line, n].filter(Boolean).join(" · ")}`);
  }
  return out.join("\n");
}

/** สีของจุดปวดตามระดับ 0–10 (เขียว → เหลือง → แดง) */
export const painColor = (lv: number) => (lv <= 3 ? "#3E8A52" : lv <= 6 ? "#D08A1E" : "#B83227");
