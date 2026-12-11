/**
 * แบบประเมินทีมฟื้นฟูรายเดือน (กายภาพบำบัด PT · กิจกรรมบำบัด OT) ตามแบบฟอร์มเดิมใน Google Sheets ของทีมฟื้นฟู
 *  ครั้งแรก = Pre-test · ครั้งต่อไปเดือนละครั้ง = Post-test · เทียบกันเป็นตาราง พร้อมค่าปกติและการแปลผล
 *  ไม่ได้ประเมินข้อไหน = เว้นว่าง (N/A)
 *  ค่าปกติ การแปลผล และข้อความของแต่ละระดับ เอามาจากแบบฟอร์มของทีมเท่านั้น (Google Sheet "แบบประเมิน PT/OT" + แบบฟอร์มกระดาษ)
 *  ข้อไหนแบบฟอร์มไม่มีค่าปกติหรือการแปลผล = ไม่ใส่ ห้ามเติมเอง
 */
import type { EvalDisc as Disc } from "./roles";
import { detailKey, hasDetail, scoreTest, TESTS } from "./rehabTests";

export type Tone = "ok" | "warn" | "bad";
export type Measure = {
  k: string;
  label: string;
  /** num = ตัวเลข · stage = ตัวเลือกระดับ · text = ข้อความสั้น */
  type: "num" | "stage" | "text";
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** แสดงคะแนนเต็มต่อท้าย เช่น 20/100 */
  outOf?: boolean;
  /** ตัวเลือกของ text (เลือกจากรายการ ไม่ต้องพิมพ์) เช่น ระดับ NLI */
  choices?: string[];
  /** ตัวเลือกของ stage: [ค่า, ข้อความ] */
  options?: [number, string][];
  /** ค่าปกติตามคอลัมน์ "แปลผล Normal" ของแบบฟอร์ม · ไม่มีในแบบฟอร์ม = ไม่ใส่ */
  normal?: string;
  /** ทิศที่ดีขึ้น (ใช้แสดงลูกศรเทียบครั้งก่อน) */
  better?: "up" | "down";
  /** การเปลี่ยนแปลงขั้นต่ำที่ถือว่าเปลี่ยนจริง (MDC) */
  mdc?: number;
  interp?: (v: number) => { text: string; tone: Tone } | null;
  /** ตัวย่อของระดับ (ปุ่มเลือก ตาราง) เช่น III · A · 2.5 · ไม่ใส่ = ข้อความก่อน " · " ของตัวเลือก */
  abbr?: (v: number) => string;
};
export type Group = { title: string; items: Measure[] };

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI"];
/** Brunnstrom stage แขน / มือ (ข้อความจากตารางแปลผลใน Sheet แบบประเมิน OT) */
const BS_ARM: [number, string][] = [[1, "I · ไม่มีการเคลื่อนไหว"], [2, "II · เริ่มมีอาการเกร็งของกล้ามเนื้อ"], [3, "III · มีการเคลื่อนไหวแบบหลายส่วนพร้อมกัน และอาการเกร็งของกล้ามเนื้อเพิ่มขึ้น"],
  [4, "IV · มีการเคลื่อนไหวแบบหลายส่วนพร้อมกันลดลง"], [5, "V · มีการเคลื่อนไหวแยกส่วนอวัยวะได้ การเคลื่อนไหวแบบหลายส่วนพร้อมกันและอาการเกร็งของกล้ามเนื้อหายไป"], [6, "VI · มีการเคลื่อนไหวกล้ามเนื้อและอวัยวะได้ตามความตั้งใจ"]];
const BS_HAND: [number, string][] = [[1, "I · ไม่มีการเคลื่อนไหว"], [2, "II · เริ่มจับวัตถุชิ้นใหญ่ และเบาได้ ยังปล่อยวัตถุไม่ได้"], [3, "III · จับชิ้นใหญ่ได้ดี และวัตถุแบบห่วงได้ ยังปล่อยวัตถุไม่ได้"],
  [4, "IV · จับแบบด้านข้างของนิ้วได้ ปล่อยได้ โดยเหยียดนิ้วได้เล็กน้อย"], [5, "V · จับวัตถุทรงกลม ทรงกระบอกได้ ปล่อยวัตถุได้ดี"], [6, "VI · จับวัตถุได้ทุกรูปแบบ มีการเคลื่อนไหวนิ้วและมือได้ตามความตั้งใจ"]];
const roman = (v: number) => ROMAN[v] ?? String(v);
/** Hoehn and Yahr (แบบฟอร์ม "แบบประเมินระดับของผู้ป่วยโรคพากินสัน" · ระยะ 0 จากคำอธิบายหัวฟอร์ม · 1–5 จากคอลัมน์ Hoehn and Yahr scale ที่มี 1.5 / 2.5) */
const HY: [number, string][] = [[0, "0 · ไม่มีอาการแสดงของโรค"], [1, "1 · Unilateral involvement only"], [1.5, "1.5 · Unilateral and axial involvement"], [2, "2 · Bilateral involvement without impairment of balance"],
  [2.5, "2.5 · Mild bilateral disease with recovery on pull test"], [3, "3 · Mild to moderate bilateral disease; some postural instability; physically independent"],
  [4, "4 · Severe disability; still able to walk or stand unassisted"], [5, "5 · Wheelchair bound or bedridden unless aided"]];
/** ASIA Impairment Scale (แบบฟอร์ม ASIA / ISNCSCI) · เก็บเป็น 1–5 = A–E */
const AIS = ["", "A", "B", "C", "D", "E"];
const ASIA: [number, string][] = [[1, "A · Complete: No sensory or motor function is preserved in the sacral segments S4-5"],
  [2, "B · Sensory Incomplete: Sensory but not motor function is preserved below the neurological level and includes the sacral segments S4-5"],
  [3, "C · Motor Incomplete: less than half of key muscle functions below the single NLI have a muscle grade ≥ 3"],
  [4, "D · Motor Incomplete: at least half of key muscle functions below the single NLI having a muscle grade ≥ 3"],
  [5, "E · Normal: sensation and motor function graded as normal in all segments"]];

/** ระดับ NLI ตาม ISNCSCI: C1–C8 · T1–T12 · L1–L5 · S1–S3 · S4-5 */
const NLI = [...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `C${n}`), ...Array.from({ length: 12 }, (_, i) => `T${i + 1}`), ...[1, 2, 3, 4, 5].map((n) => `L${n}`), "S1", "S2", "S3", "S4-5"];

/** ค่าปกติ (normal) = คอลัมน์ "แปลผล Normal" ใน Sheet แบบประเมิน PT · การแปลผล = ตารางแปลผลใต้ Sheet / แบบฟอร์มกระดาษ */
export const PT_GROUPS: Group[] = [
  { title: "ADL ความสามารถในการใช้ชีวิตประจำวัน", items: [
    { k: "barthel", label: "Barthel Index", type: "num", min: 0, max: 100, step: 5, outOf: true, normal: "100", better: "up",
      interp: (v) => v <= 20 ? { text: "ไม่สามารถปฏิบัติกิจวัตรประจำวันได้เลย", tone: "bad" } : v <= 45 ? { text: "สามารถปฏิบัติกิจวัตรประจำวันได้เล็กน้อย", tone: "bad" }
        : v <= 70 ? { text: "สามารถปฏิบัติกิจวัตรประจำวันได้ปานกลาง", tone: "warn" } : v < 100 ? { text: "สามารถประกอบกิจวัตรประจำวันได้มาก", tone: "warn" } : { text: "สามารถประกอบกิจวัตรประจำวันได้ด้วยตนเองทั้งหมด", tone: "ok" } },
    { k: "morse", label: "MORSE fall risk", type: "num", min: 0, max: 125, step: 5, normal: "< 24", better: "down",
      interp: (v) => v <= 24 ? { text: "ไม่มีความเสี่ยงที่จะล้ม", tone: "ok" } : v <= 50 ? { text: "มีความเสี่ยงที่จะหกล้มต่ำ", tone: "warn" } : { text: "มีความเสี่ยงที่จะหกล้มสูง", tone: "bad" } },
  ] },
  { title: "Balance ความสามารถในการทรงตัว", items: [
    { k: "berg", label: "Berg Balance Scale", type: "num", min: 0, max: 56, outOf: true, normal: "> 41", better: "up",
      interp: (v) => v <= 20 ? { text: "เสี่ยงต่อการล้มมาก", tone: "bad" } : v <= 40 ? { text: "เสี่ยงต่อการล้มปานกลาง", tone: "warn" } : { text: "เสี่ยงต่อการล้มน้อย", tone: "ok" } },
  ] },
  { title: "Mobility ความสามารถในการเคลื่อนไหว", items: [
    // เกณฑ์ 14 วินาทีจากแบบฟอร์มกระดาษ TUG (Shumway-Cook et al., 2000) · MDC 4 วินาทีจาก Sheet
    { k: "tug", label: "Timed Up and Go", type: "num", min: 0, max: 300, step: 0.1, unit: "วินาที", normal: "ไม่เกิน 14 s", better: "down", mdc: 4,
      interp: (v) => v > 14 ? { text: "มีความเสี่ยงในการหกล้มสูง (มากกว่า 14 วินาที)", tone: "bad" } : null },
    { k: "mwt10", label: "10 meters walk test", type: "num", min: 0, max: 3, step: 0.01, unit: "m/s", normal: "> 0.8 m/s", better: "up", mdc: 0.1,
      interp: (v) => v < 0.4 ? { text: "Household Ambulator", tone: "bad" } : v < 0.8 ? { text: "Limited Community Ambulator", tone: "warn" } : { text: "Community Ambulator", tone: "ok" } },
    { k: "mrmi", label: "Modified Rivermead Mobility Index", type: "num", min: 0, max: 40, outOf: true, normal: "MDC > 4.5", better: "up", mdc: 4.5 },
  ] },
  { title: "แบบประเมินเฉพาะกลุ่มโรค", items: [
    { k: "sstream", label: "S-STREAM (โรคหลอดเลือดสมอง)", type: "num", min: 0, max: 35, outOf: true, better: "up" },
    // แบบฟอร์ม: ระยะ 0 ไม่มีอาการ · ระยะ 5 มีอาการมากที่สุด
    { k: "hy", label: "Hoehn and Yahr (โรคพาร์กินสัน)", type: "stage", options: HY, better: "down" },
    { k: "asia", label: "ASIA Impairment Scale (บาดเจ็บไขสันหลัง)", type: "stage", options: ASIA, better: "up", abbr: (v) => AIS[v] ?? String(v) },
    { k: "asia_lv", label: "ASIA · Neurological level of injury (NLI)", type: "text", choices: NLI },
    { k: "tmse", label: "TMSE (ภาวะสมองเสื่อม)", type: "num", min: 0, max: 30, outOf: true, normal: "> 23", better: "up",
      interp: (v) => v < 23 ? { text: "มีภาวะสมองเสื่อม (น้อยกว่า 23 คะแนน)", tone: "bad" } : null },
  ] },
  // เลิกใช้หมวด Post COVID (6 MWT) ของกายภาพ (11 ธ.ค. 2569) · ค่าเก่าใน scores ยังอยู่แต่ไม่แสดง
];

/** ข้อความระดับจากตารางแปลผลใน Sheet แบบประเมิน OT */
const FOIS: [number, string][] = [
  [1, "1 · ไม่ได้ทานหรือฝึกการกลืนอาหารหรือของเหลวทางปาก"], [2, "2 · ทานหรือฝึกการกลืนทางปากปริมาณ น้อยกว่า 50% ของมื้ออาหารหรือสารอาหารที่ต้องได้รับ"],
  [3, "3 · ทานหรือฝึกการกลืนทางปากปริมาณ มากกว่า 50% ของมื้ออาหารหรือสารอาหารที่ต้องได้รับ โดยสารอาหารที่ทานได้ยังไม่เพียงพอต่อร่างกาย"],
  [4, "4 · ทานอาหารทางปากได้เอง เป็นอาหารเนื้อเดียวกัน"], [5, "5 · ทานอาหารทางปากได้เอง เป็นอาหารมีหลายเนื้อสัมผัส โดยต้องเตรียมพิเศษหรือมีเทคนิคช่วย"],
  [6, "6 · ทานอาหารทางปากได้เอง เป็นอาหารเนื้อสัมผัสหลากหลาย โดยมีข้อควรระวังสำหรับอาหารบางอย่าง เช่น หลีกเลี่ยงอาหารทอด ถั่ว"], [7, "7 · ทานอาหารทางปากได้ทุกอย่าง ไม่มีข้อจำกัด"],
];
const IDDSI: [number, string][] = [[0, "0 · Thin : เหลวไม่หนืด"], [1, "1 · Slightly thick : หนืดเล็กน้อย (น้ำ : ผงข้นหนืด = 100 : 1)"], [2, "2 · Mildly thick : หนืดน้อย (น้ำ : ผงข้นหนืด = 100 : 2)"], [3, "3 · Moderately thick : หนืดปานกลาง (น้ำ : ผงข้นหนืด = 100 : 3)"]];
const DIET: [number, string][] = [[1, "1 · อาหารข้นหนืด : มันบด กล้วยบด ฟักทองบด"], [2, "2 · อาหารข้นเหลว : โจ๊กปั่นข้น ไข่ตุ๋น ไข่ลวก ซุปเห็ดข้น ซุปฟักทองข้น"],
  [3, "3 · อาหารอ่อนนิ่มสับละเอียด : ข้าวต้มข้น ปลานึ่งสับ เนื้อหมู/ไก่/ผักนิ่มสับละเอียดคลุกซอส"], [4, "4 · อาหารอ่อนนิ่ม : ข้าวต้มข้น ผัดบวบ แกงจืดเต้าหู้หมูสับ"], [5, "5 · อาหารปกติ : ข้าวผัด ข้าวไข่เจียว"]];

/** ค่าปกติ (normal) = คอลัมน์ "แปลผล" ใน Sheet แบบประเมิน OT */
export const OT_GROUPS: Group[] = [
  { title: "Voluntary control (UE)", items: [
    { k: "fma", label: "Fugl-Meyer assessment", type: "num", min: 0, max: 66, outOf: true, normal: "66", better: "up" },
    { k: "bs_arm", label: "Brunnstrom stage · แขน (Arm)", type: "stage", options: BS_ARM, normal: "6", better: "up", abbr: roman },
    { k: "bs_hand", label: "Brunnstrom stage · มือ (Hand)", type: "stage", options: BS_HAND, normal: "6", better: "up", abbr: roman },
    { k: "sensory", label: "Sensory evaluation", type: "text" },
  ] },
  { title: "Dysphagia assessment", items: [
    { k: "fois", label: "FOIS (Functional Oral Intake Scale)", type: "stage", options: FOIS, normal: "7", better: "up",
      interp: (v) => v <= 3 ? { text: "ต้องได้รับสารอาหารทางอื่นนอกเหนือจากการทานทางปาก เช่น การใส่สายอาหาร", tone: "bad" } : { text: "สามารถทานอาหารทางปากได้เอง", tone: "ok" } },
    { k: "water", label: "Water test (ml.)", type: "text" },
    { k: "iddsi", label: "IDDSI : Water level", type: "stage", options: IDDSI, normal: "3" },
    { k: "diet", label: "Diet level (ระดับอาหาร)", type: "stage", options: DIET, normal: "5", better: "up" },
  ] },
  { title: "Cognition", items: [
    { k: "perception", label: "Perception screening assessment", type: "num", min: 0, max: 44, outOf: true, better: "up" },
    { k: "mset10", label: "MSET-10", type: "num", min: 0, max: 29, outOf: true, normal: "> 23", better: "up",
      interp: (v) => v < 23 ? { text: "สงสัยภาวะสมองเสื่อม (Cognitive impairment) · จุดตัด 23", tone: "bad" } : null },
    // Sheet เขียนว่า "น้อยกว่า 24 = Dementia" ซึ่งทับกับ 18–24 จึงใช้ ต่ำกว่า 18 = Dementia
    { k: "moca", label: "MoCA", type: "num", min: 0, max: 30, outOf: true, normal: "> 25", better: "up",
      interp: (v) => v >= 25 ? { text: "Normal", tone: "ok" } : v >= 18 ? { text: "Mild cognitive impairment", tone: "warn" } : { text: "Dementia", tone: "bad" } },
  ] },
  // เลิกใช้หมวด Post COVID 19 (SPST-20) ของกิจกรรมบำบัด (11 ธ.ค. 2569) · ค่าเก่าใน scores ยังอยู่แต่ไม่แสดง
];

export const EVAL_GROUPS: Record<Disc, Group[]> = { PT: PT_GROUPS, OT: OT_GROUPS };
export const EVAL_TITLE: Record<Disc, string> = { PT: "แบบประเมินทางกายภาพบำบัด", OT: "แบบประเมินทางกิจกรรมบำบัด" };
export const measuresOf = (d: Disc) => EVAL_GROUPS[d].flatMap((g) => g.items);
/** ข้อของแบบประเมิน PT ตามคีย์ (ใช้ชื่อ คะแนนเต็ม และการแปลผลร่วมกับบันทึก ADL ของพยาบาล) */
export const ptMeasure = (k: string) => PT_GROUPS.flatMap((g) => g.items).find((m) => m.k === k);

export type Scores = Record<string, number | string>;
export type RehabEval = { id: string; disc: Disc; date: string; scores: Scores; note: string | null; author: string | null; at: string; mine?: boolean };

/** ค่าที่แสดงในตาราง เช่น 20/100 · ระยะ III · 1.2 m/s */
export function showVal(m: Measure, v: number | string | undefined | null) {
  if (v === undefined || v === null || v === "") return "";
  if (m.type === "text") return String(v);
  const n = Number(v);
  if (m.type === "stage") return abbrOf(m, n);
  return `${n}${m.outOf ? `/${m.max}` : m.unit ? ` ${m.unit === "วินาที" ? "s" : m.unit === "เมตร" ? "m" : m.unit}` : ""}`;
}
/** ตัวย่อของระดับ: abbr ของข้อ หรือข้อความก่อน " · " ของตัวเลือก */
export const abbrOf = (m: Measure, v: number) => m.abbr?.(v) ?? m.options?.find(([x]) => x === v)?.[1].split(" · ")[0] ?? String(v);
/** คำอธิบายของระดับ (ข้อความหลัง " · ") */
export const stageDesc = (m: Measure, v: number) => m.options?.find(([x]) => x === v)?.[1].split(" · ").slice(1).join(" · ") ?? "";
export const stageText = (m: Measure, v: number) => m.options?.find(([x]) => x === v)?.[1] ?? String(v);

/** ตรวจและทำความสะอาดค่าที่ส่งมา (ฝั่ง server) · ค่าว่าง = ไม่ได้ประเมิน · ผิดช่วง = ข้อความผิดพลาด */
export function cleanScores(d: Disc, raw: unknown): { scores: Scores } | { error: string } {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Scores = {};
  for (const m of measuresOf(d)) {
    const v = src[m.k];
    if (v === undefined || v === null || String(v).trim() === "") continue;
    if (m.type === "text") { out[m.k] = String(v).trim().slice(0, 200); continue; }
    const n = Number(v);
    if (!Number.isFinite(n)) return { error: `${m.label}: ต้องเป็นตัวเลข` };
    if (m.type === "stage") { if (!m.options?.some(([x]) => x === n)) return { error: `${m.label}: ระดับไม่ถูกต้อง` }; out[m.k] = n; continue; }
    if ((m.min !== undefined && n < m.min) || (m.max !== undefined && n > m.max)) return { error: `${m.label}: ต้องอยู่ระหว่าง ${m.min}–${m.max}` };
    out[m.k] = Math.round(n * 100) / 100;
  }
  // แบบทดสอบรายข้อ: เก็บรายข้อ และคะแนนรวมคำนวณจากรายข้อเสมอ (ทับค่าที่ส่งมา) · ยังทำไม่ครบ = ไม่มีคะแนนรวม
  for (const m of measuresOf(d)) {
    const t = TESTS[m.k], raw = src[detailKey(m.k)];
    if (!t || raw === undefined || raw === null || raw === "") continue;
    const r = scoreTest(t, raw);
    if (!hasDetail(r.d)) continue;
    out[detailKey(m.k)] = JSON.stringify(r.d);
    if (r.total === null) { delete out[m.k]; continue; }
    if ((m.min !== undefined && r.total < m.min) || (m.max !== undefined && r.total > m.max)) return { error: `${m.label}: ผลที่คำนวณได้ ${r.total} อยู่นอกช่วง ${m.min}–${m.max} · ตรวจเวลาที่กรอกอีกครั้ง` };
    out[m.k] = r.total;
  }
  return { scores: out };
}

/** วันครบกำหนดประเมินครั้งถัดไป (เดือนละครั้ง · วันเดียวกันของเดือนถัดไป) */
export function nextDue(last: string) {
  const [y, mo, d] = last.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo, 1));
  const dim = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d, dim));
  return dt.toISOString().slice(0, 10);
}

/** วิธีแปลผล (ข้อความจากตารางแปลผลใน Sheet และแบบฟอร์มกระดาษ) แสดงในส่วน "วิธีแปลผล" */
export const GUIDE: Record<Disc, [string, string][]> = {
  PT: [
    ["Barthel Index", "คะแนนเต็ม 100 · 0–20 ไม่สามารถปฏิบัติกิจวัตรประจำวันได้เลย · 25–45 สามารถปฏิบัติกิจวัตรประจำวันได้เล็กน้อย · 50–70 ได้ปานกลาง · 75–95 สามารถประกอบกิจวัตรประจำวันได้มาก · 100 สามารถประกอบกิจวัตรประจำวันได้ด้วยตนเองทั้งหมด"],
    ["MORSE", "0–24 ไม่มีความเสี่ยงที่จะล้ม · 25–50 มีความเสี่ยงที่จะหกล้มต่ำ · มากกว่า 50 มีความเสี่ยงที่จะหกล้มสูง"],
    ["Berg Balance Scale", "0–20 เสี่ยงต่อการล้มมาก · 21–40 เสี่ยงต่อการล้มปานกลาง · 41–56 เสี่ยงต่อการล้มน้อย"],
    ["Timed Up and Go", "แบบฟอร์ม TUG: ผู้สูงอายุที่ใช้เวลาในการทดสอบมากกว่า 14 วินาที มีความเสี่ยงในการหกล้มสูง (Shumway-Cook et al., 2000) · ใน Sheet: ผู้สูงอายุที่อาศัยอยู่ในชุมชน > 13.5 · พักรักษาในโรงพยาบาล > 15 · ข้อสะโพกเสื่อม (> 6 เดือน) > 10 · โรคหลอดเลือดสมอง > 14 · ใช้เวลามากกว่า 30 วินาที มีความเสี่ยงล้ม (MDC = 4 วินาที)"],
    ["10 meters walk test", "ความเร็วเฉลี่ยตามอายุ 20–29 = 1.36–1.34 · 30–39 = 1.43–1.34 · 40–49 = 1.43–1.39 · 50–59 = 1.43–1.31 · 60–69 = 1.34–1.24 · 70–79 = 1.26–1.13 · 80–99 = 0.97–0.94 m/s · Household Ambulator < 0.40 · Limited Community Ambulator 0.40 ถึง < 0.80 · Community Ambulator ≥ 0.80 m/s (เปลี่ยนแปลงอย่างน้อย 0.1 m/s ถือว่ามีการเปลี่ยนแปลง)"],
    ["Modified Rivermead Mobility Index", "MDC = 4.5 คะแนน"],
    ["Hoehn and Yahr", "บ่งบอกระดับของโรคพาร์กินสัน แบ่งเป็นระดับตั้งแต่ 0–5 โดยระยะ 0 เป็นระยะที่ไม่มีอาการแสดงของโรค และระยะ 5 เป็นระยะที่มีอาการของโรคมากที่สุด"],
    ["ASIA Impairment Scale", "A = Complete · B = Sensory Incomplete · C = Motor Incomplete (less than half of key muscle functions below the single NLI have a muscle grade ≥ 3) · D = Motor Incomplete (at least half … grade ≥ 3) · E = Normal"],
    ["TMSE", "แบบฟอร์ม TMSE: มีภาวะสมองเสื่อม < 23 คะแนน · ใน Sheet: จุดตัด 23 จากเต็ม 30 · ไม่ได้เรียนหนังสือ ≤ 14 จาก 23 (ไม่ต้องทำข้อ 4, 9, 10) · เรียนระดับประถมศึกษา ≤ 17 จาก 30 · สูงกว่าประถมศึกษา ≤ 22 จาก 30"],
  ],
  OT: [
    ["Brunnstrom stage", "ระดับการฟื้นตัวด้านการเคลื่อนไหวของแขนและมือของผู้ป่วยโรคหลอดเลือดสมอง · แขน: 1 ไม่มีการเคลื่อนไหว · 2 เริ่มมีอาการเกร็งของกล้ามเนื้อ · 3 เคลื่อนไหวแบบหลายส่วนพร้อมกัน อาการเกร็งเพิ่มขึ้น · 4 เคลื่อนไหวแบบหลายส่วนพร้อมกันลดลง · 5 เคลื่อนไหวแยกส่วนอวัยวะได้ อาการเกร็งหายไป · 6 เคลื่อนไหวกล้ามเนื้อและอวัยวะได้ตามความตั้งใจ · มือ: 1 ไม่มีการเคลื่อนไหว · 2 เริ่มจับวัตถุชิ้นใหญ่และเบาได้ ยังปล่อยไม่ได้ · 3 จับชิ้นใหญ่ได้ดีและวัตถุแบบห่วงได้ ยังปล่อยไม่ได้ · 4 จับแบบด้านข้างของนิ้วได้ ปล่อยได้ · 5 จับวัตถุทรงกลม ทรงกระบอกได้ ปล่อยได้ดี · 6 จับวัตถุได้ทุกรูปแบบ"],
    ["FOIS", "ระดับ 1–3 ต้องได้รับสารอาหารทางอื่นนอกเหนือจากการทานทางปาก เช่น การใส่สายอาหาร · ระดับ 4–7 คนไข้สามารถทานอาหารทางปากได้เอง"],
    ["IDDSI : Water level", "0 Thin เหลวไม่หนืด · 1 Slightly thick หนืดเล็กน้อย (น้ำ : ผงข้นหนืด = 100 : 1) · 2 Mildly thick หนืดน้อย (100 : 2) · 3 Moderately thick หนืดปานกลาง (100 : 3)"],
    ["Diet level", "1 อาหารข้นหนืด (มันบด กล้วยบด ฟักทองบด) · 2 อาหารข้นเหลว (โจ๊กปั่นข้น ไข่ตุ๋น ไข่ลวก) · 3 อาหารอ่อนนิ่มสับละเอียด · 4 อาหารอ่อนนิ่ม · 5 อาหารปกติ"],
    ["MoCA", "มากกว่าหรือเท่ากับ 25 Normal · 18–24 Mild cognitive impairment · ต่ำกว่านั้น Dementia"],
    ["MSET-10", "จุดตัด 23 จากเต็ม 29 สำหรับคะแนนที่สงสัยภาวะสมองเสื่อม · ไม่ได้เรียนหนังสือ ≤ 14 จาก 22 (ไม่ต้องทำข้อ 4, 9, 10) · เรียนระดับประถมศึกษา ≤ 17 จาก 29 · สูงกว่าประถมศึกษา ≤ 22 จาก 29"],
  ],
};
