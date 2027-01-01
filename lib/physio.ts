/**
 * งานกายภาพ: จ่ายเคส (คอร์ส → นักบำบัด + วัน/เวลา) คิววันนี้ และตารางสัปดาห์
 *  ใช้ร่วมกันทั้งหน้า "ตารางทีมฟื้นฟู" (ระบบจัดการ) KinApp ของนักบำบัด และ /api/clinic
 */
import { discOf, isTherapist, type Disc } from "./roles";
import type { Exam } from "./physioExam";
import type { SheetPerson } from "./rehabSheet";
export type { Disc };
export type PhysioNote = { at: string; author: string | null; title: string | null; body: string | null; pain: string | null; plan: string | null; mobility: string | null; cc?: string | null; dx?: string | null; disc?: Disc | null };
/** คอร์สที่ยังใช้ได้ (ยังเหลือครั้ง) พร้อมผู้รับผิดชอบและแผนรายสัปดาห์ */
export type PhysioCase = {
  id: string; resident_id: string; resident_name: string; branch_name: string; hn?: string | null; room: string | null; bed: string | null;
  name: string; total: number; used: number; price: number; billed: boolean;
  /** ใบแจ้งหนี้ของคอร์สชำระแล้ว */
  paid?: boolean;
  therapist_id: string | null; therapist_name: string | null; plan_days: number[] | null; plan_time: string | null; plan_minutes: number | null;
  /** นัดแบบเลือกวันเอง (YYYY-MM-DD) · มีค่า = ใช้แทน plan_days */
  plan_dates?: string[] | null;
  /** นักบำบัดหลายคน: คนทำตามวันในสัปดาห์ (dow) และคนทำแทนเฉพาะวัน (date) · ไม่มี = ผู้รับผิดชอบหลักทำทุกนัด */
  plan_slots?: PlanSlots | null;
  /** วันที่ที่นัดมาจาก Google Sheet (แก้ที่ชีต) */
  sheet?: string[];
  /** นัดข้างหน้าที่บันทึกไปแล้วก่อนวันนัด (YYYY-MM-DD) */
  early?: string[];
  /** เลขที่แสดงในตารางตามชีต แยกจากยอดใช้จริงของคอร์ส */
  sheet_no?: Record<string, string>;
  sheet_slot?: Record<string, SheetSlot>;
  /** นัดวันนี้ในชีตที่มีคนกดเลือกคน/คอร์สไว้ (ชื่อในชีต) · ฟอร์มบันทึกบอกให้ตรวจ และเลือกใหม่ได้ */
  sheet_pin?: { cell: string; name: string };
  /** ใช้ไปกี่ครั้งก่อนเริ่มบันทึกในระบบ ตามเลขในชีต · sheet_unsure = เลขในชีตใช้ไม่ได้ ต้องให้คนตรวจ */
  from_sheet?: number | null;
  sheet_unsure?: string;
  /** บันทึกล่าสุด 3 ครั้ง (ใหม่ก่อน) */
  recent: PhysioNote[];
  /** วันที่ประเมินรายเดือนล่าสุดของผู้รับบริการ แยก PT/OT (YYYY-MM-DD) · null = ยังไม่เคยประเมิน */
  evals?: Partial<Record<"PT" | "OT", string>> | null;
  /** คอร์สยกมา: ใช้ไปกี่ครั้งก่อนเข้าระบบ · null = คอร์สปกติ */
  carry?: number | null;
  /** รหัสในใบราคาตอนซื้อ (PT-22-P) · ใช้หาความยาวต่อครั้งที่ซื้อ (courseMinutes) */
  price_code?: string | null;
} & CourseLife;

/**
 * อายุคอร์ส (15 ธ.ค. 2569)
 *  เฉพาะคอร์สที่ขาย (ปุ่มขายคอร์ส/ซื้อคอร์ส) · คอร์สที่ระบบสร้างจากแพ็กเกจในสัญญา/ใบรายเดือน (created_by "จากใบ…") ไม่มีวันหมดอายุ
 *  1–10 ครั้ง = 3 เดือน · 11–20 ครั้ง = 4 เดือน · 21 ครั้งขึ้นไป = 6 เดือน · นับจากวันที่ตัดครั้งแรก (ตั้ง expires_on ตอนตัดครั้งแรก)
 *  ใช้ได้ถึงวันที่ expires_on (รวมวันนั้น) · หมดแล้วตัดครั้ง/เช็คอินไม่ได้ · ผู้จัดการสาขา/ผู้บริหารต่ออายุได้พร้อมเหตุผล
 *  คอร์สที่ตัดครั้งแรกไปก่อนเริ่มใช้กติกานี้ ไม่มีวันหมดอายุ
 */
export type CourseLife = {
  /** วันสุดท้ายที่ใช้ได้ (YYYY-MM-DD) · null = ไม่มีวันหมดอายุ หรือยังไม่เริ่มนับ */
  expires_on?: string | null;
  /** ยังไม่ตัดครั้งแรก: อายุคอร์สกี่เดือนเมื่อเริ่มใช้ · null = คอร์สนี้ไม่มีวันหมดอายุ */
  life?: number | null;
};
export const courseLifeMonths = (total: number) => (total <= 10 ? 3 : total <= 20 ? 4 : 6);
/** วันนี้ตามเวลาไทย (YYYY-MM-DD) */
const bkkToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const daysLeft = (iso: string) => Math.round((Date.parse(iso) - Date.parse(bkkToday())) / 864e5);
export const courseExpired = (c: CourseLife) => !!c.expires_on && daysLeft(c.expires_on) < 0;
/** ข้อความอายุคอร์ส · tone: ok / warn (เหลือไม่เกิน 14 วัน) / bad (หมดอายุ) · null = ไม่มีวันหมดอายุ */
export function courseLifeText(c: CourseLife): { text: string; tone: "ok" | "warn" | "bad" } | null {
  if (c.expires_on) {
    const n = daysLeft(c.expires_on), d = new Date(c.expires_on + "T00:00:00Z").toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    return n < 0 ? { text: `หมดอายุแล้ว (${d})`, tone: "bad" } : { text: `ใช้ได้ถึง ${d}${n <= 14 ? ` · เหลือ ${n} วัน` : ""}`, tone: n <= 14 ? "warn" : "ok" };
  }
  return c.life ? { text: `อายุ ${c.life} เดือน นับจากวันที่ตัดครั้งแรก`, tone: "ok" } : null;
}

/**
 * ความยาวต่อครั้งตามที่ซื้อ (นาที) · null = ไม่ได้ระบุ เลือกได้อิสระ
 *  ตามใบราคา: PT-01 กายภาพพื้นฐานรายครั้ง 30 · PT-02 ทีมฟื้นฟูวิชาชีพรายครั้ง 60 · PT-11–19 แพ็กเกจเสริมความแข็งแรง 25 · PT-21–29 Package Extra 60
 *  อ้อมกอด: PT-30 นักกายภาพบำบัด 60 · PT-31 กายภาพพื้นฐาน 30 (27 พ.ย. 2569 ใช้เหมือนสาขาอื่นไปก่อน)
 *  ไม่มีรหัส (คอร์สพิมพ์ชื่อเอง) = ตัวเลขในชื่อ เช่น "กายภาพบำบัด (ครั้งละ 60 นาที)" = 60
 *  ใช้ทั้งหน้าจ่ายเคส (ล็อกปุ่ม) และ server (/api/clinic course_plan: เปลี่ยนจากที่ซื้อได้เฉพาะผู้จัดการ พร้อมเหตุผล)
 */
export function courseMinutes(c: { price_code?: string | null; name?: string | null }): number | null {
  const m = /^PT-(\d+)/.exec(String(c.price_code ?? ""));
  if (m) {
    const n = Number(m[1]);
    if (n === 1) return 30;
    if (n === 2) return 60;
    if (n >= 11 && n <= 19) return 25;
    if (n >= 21 && n <= 29) return 60;
    // อ้อมกอด (รายการเฉพาะสาขา): PT-30 กายภาพบำบัดโดยนักบำบัด = เหมือน PT-02 · PT-31 กายภาพพื้นฐาน = เหมือน PT-01
    if (n === 30) return 60;
    if (n === 31) return 30;
  }
  const t = Number(/(\d+)\s*นาที/.exec(String(c.name ?? ""))?.[1]);
  return t >= 10 && t <= 180 ? t : null;
}
/** คนทำนัด (รหัส + ชื่อ) */
export type Slot = { id: string; name: string; /** หน่วยในชีต (เฉพาะชื่อเล่นที่ยังไม่จับคู่บัญชี) */ unit?: string };
/** dow: "0"–"6" (0 = อาทิตย์) → คนทำทุกวันนั้น · date: YYYY-MM-DD → คนทำแทนเฉพาะวันนั้น */
export type PlanSlots = { dow?: Record<string, Slot>; date?: Record<string, Slot>; /** วันที่ยกเลิกนัด (แผนทุกสัปดาห์ · ข้ามเฉพาะวันนั้น) */ skip?: string[];
  /** นักบำบัดขอคนแทน (วันที่ → ผู้ขอ เหตุผล เวลาไทย) · ล้างเมื่อจัดคนแทน/ยกเลิกนัดวันนั้น */
  req?: Record<string, { by: Slot; reason: string; at: string }>;
  /** นัดเพิ่มเฉพาะวัน (แผนทุกสัปดาห์ · ย้ายนัด/เพิ่มนัดจากปฏิทิน) · เลือกวันเองใช้ plan_dates แทน */
  add?: string[];
  /** เวลานัดเฉพาะวัน (HH:MM) · ไม่มี = plan_time */
  at?: Record<string, string>;
  /** ห้องที่ทำประจำคอร์ส (บนห้อง · ห้อง OT ชั้น 2 · ห้องธาราบำบัด …) แบบตารางทีมใน Google Sheet */
  place?: string;
  /** ห้องที่ทำเฉพาะวัน (วันที่ → ห้อง) · ไม่มี = place */
  placeAt?: Record<string, string>;
  /** หมายเหตุเฉพาะนัด (วันที่ → ข้อความ) เช่น ญาติมาด้วย · ใส่ splint */
  memo?: Record<string, string>;
  /** ความยาวเฉพาะนัด (วันที่ → นาที) · ไม่มี = plan_minutes */
  dur?: Record<string, number>;
  /** เลขครั้งที่พิมพ์เองบนนัด (วันที่ → "26" หรือ "21+22") · ไม่มี = นับให้ · แสดงบนตารางเท่านั้น ไม่เปลี่ยนจำนวนครั้งที่ตัดจริง */
  no?: Record<string, string>;
  /** ทีมประจำเคส (รวมผู้รับผิดชอบหลัก) · ผู้จัดการ/ฝ่ายขายส่งใครในทีมไปแต่ละนัดก็ได้ · คนในทีมเห็นเคสและประวัติ */
  team?: Slot[] };
type SlotCase = { therapist_id: string | null; therapist_name: string | null; plan_slots?: PlanSlots | null };
/** เวลานัดของวันที่ date (ย้ายเวลาเฉพาะวัน > เวลาตามแผน) */
export const timeOn = (c: { plan_time: string | null; plan_slots?: PlanSlots | null }, date: string) => c.plan_slots?.at?.[date] ?? c.plan_time ?? "";
/** ห้องที่ทำนัดวันที่ date (เฉพาะวัน > ประจำคอร์ส) */
export const placeOn = (c: { plan_slots?: PlanSlots | null } | null | undefined, date: string) => c?.plan_slots?.placeAt?.[date] ?? c?.plan_slots?.place ?? "";
/** ห้องที่ใช้บ่อย (ค่าตั้งต้นตามตารางทีมใน Google Sheet · แต่ละสาขาแก้รายการของตัวเองได้ · พิมพ์เองได้) */
export const PLACES = ["(1)", "(2)", "ห้อง Play room", "ห้องจิตวิทยาชั้น 1", "บนห้อง", "ห้อง OT ชั้น 2", "ห้อง TMS ชั้น 2", "ห้องธาราบำบัด"];
/** ความยาวนัดวันที่ date (นาที): ตั้งเฉพาะนัด > ตามแผนของคอร์ส > 60 */
export const minOn = (c: { plan_minutes: number | null; plan_slots?: PlanSlots | null }, date: string) => c.plan_slots?.dur?.[date] || c.plan_minutes || 60;
/** เลขครั้งที่พิมพ์เอง: ตัวเลข หรือหลายครั้งในนัดเดียว เช่น 21+22 */
export const NO_RE = /^\d{1,3}([+,-]\d{1,3}){0,3}$/;
/** plan_slots ที่เอาช่องว่างออก (เก็บทุกช่องที่มี · ใช้ตอนแก้ทีละส่วน) */
export function packSlots(s: PlanSlots): PlanSlots | null {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) if (v && (Array.isArray(v) ? v.length : typeof v === "object" ? Object.keys(v).length : true)) o[k] = v;
  return Object.keys(o).length ? (o as PlanSlots) : null;
}
/** คนทำนัดวันที่ date: ทำแทนเฉพาะวัน > คนประจำวันนั้นของสัปดาห์ > ผู้รับผิดชอบหลัก */
export function whoOn(c: SlotCase, date: string): Slot | null {
  const s = c.plan_slots;
  return s?.date?.[date] ?? s?.dow?.[String(dowOf(date))] ?? (c.therapist_id ? { id: c.therapist_id, name: c.therapist_name ?? "-" } : null);
}
/** ทีมของคอร์ส: ผู้รับผิดชอบหลัก + คนประจำวัน + คนทำแทน (ไม่ซ้ำ · หลักก่อน) */
export function teamOf(c: SlotCase): Slot[] {
  const all = [...(c.therapist_id ? [{ id: c.therapist_id, name: c.therapist_name ?? "-" }] : []), ...(c.plan_slots?.team ?? []), ...Object.values(c.plan_slots?.dow ?? {}), ...Object.values(c.plan_slots?.date ?? {})];
  return all.filter((x, k) => all.findIndex((y) => y.id === x.id) === k);
}
/** นักบำบัดคนนี้อยู่ในทีมของคอร์สไหม */
export const inCase = (c: SlotCase, tid: string) => teamOf(c).some((t) => t.id === tid);
/** ทีมเป็นข้อความ เช่น "ก. (หลัก) · ข. ศ." */
/** ป้ายสาขาวิชาของคนในทีมฟื้นฟู จากตำแหน่ง (Physio = PT · OT = OT · คนอื่นที่ติ๊กสิทธิ์บันทึก = ไม่มีป้าย) */
export const discTag = (role?: string | null): Disc | "" => (isTherapist(role) ? discOf(role) : "");
/** ป้ายหลังชื่อคน: ผู้ช่วยนักกายภาพบำบัด = PTA (ไม่ปนกับนักกายภาพ) · คนอื่น = สาขาวิชา · ตัวกรองและบันทึกยังนับเป็น PT (discTag) */
export const staffTag = (role?: string | null): string => (role === "Physio Aide" ? "PTA" : discTag(role));
/** ชื่อพร้อมป้ายสาขาวิชา สำหรับตัวเลือกแบบข้อความ (option) เช่น "สมชาย · OT" */
export const nameTag = (t: { name: string; role?: string | null }) => (staffTag(t.role) ? `${t.name} · ${staffTag(t.role)}` : t.name);
/** roles = รหัส → ตำแหน่ง (team_roles ของคอร์ส / therapists ของตาราง) · มี = ต่อท้ายชื่อด้วย (PT)/(OT) */
export function teamText(c: SlotCase & { plan_days: number[] | null; plan_dates?: string[] | null }, roles?: Record<string, string> | null) {
  const tag = (id: string | null | undefined) => { const t = roles && id ? staffTag(roles[id]) : ""; return t ? ` (${t})` : ""; };
  const dow = c.plan_slots?.dow ?? {};
  // ทีม = หลัก + คนประจำวัน + ทีมประจำเคส (ไม่นับคนทำแทนรายวัน) · คนที่ไม่มีวันประจำแสดงแค่ชื่อ
  const others = teamOf({ ...c, plan_slots: { dow, team: c.plan_slots?.team } }).filter((t) => t.id !== c.therapist_id);
  if (!others.length) return c.therapist_name ? c.therapist_name + tag(c.therapist_id) : "";
  return [(c.therapist_name ?? "-") + tag(c.therapist_id), ...others.map((t) => `${t.name} ${WEEK.filter((x) => dow[String(x)]?.id === t.id).map((x) => DAY_TH[x]).join(" ")}`.trim() + tag(t.id))].join(" · ");
}
/** cases_all = เคสที่ยังเหลือครั้งทุกสาขา (ภาระงานรวม) */
export type Therapist = { id: string; name: string; branch: string; role: string; cases_all?: number };
/** บันทึกการฟื้นฟูของวันนี้ (ทำแล้ว) */
export type PhysioDone = { course_id: string | null; resident_name: string; author: string | null; at: string; pain: string | null; disc?: Disc | null; an?: string | null };
/** เช็คอินวันนี้ที่ยังไม่ได้บันทึก (กำลังทำ) · iso = เวลาเช็คอิน UTC */
export type PhysioVisit = { id: string; course_id: string; therapist_id: string | null; therapist_name: string | null; at: string; iso: string };
/** บันทึกของฉันย้อนหลัง 90 วัน (ปฏิทิน KinApp) */
export type PhysioLog = { course_id: string | null; date: string; at: string; title: string | null; resident_name: string };
/** บันทึกการฟื้นฟู 42 วันล่าสุด (ติดตามการส่งงาน) */
export type PhysioRecord = { id: string; course_id: string | null; resident_name: string; author: string | null; date: string; at: string; title: string | null; by_id?: string | null; disc?: Disc | null; resident_id?: string | null; service?: string | null; sheet_no?: string | null; sheet_total?: number | null; cell?: string | null; slot?: string | null };
/** นักบำบัดที่ทำบันทึกนั้นจริง (รหัสจากเช็คอิน · ไม่มี = เทียบชื่อผู้บันทึก) · ไม่ผูกกับผู้รับผิดชอบเคสปัจจุบัน */
export const recBy = (d: Pick<PhysioBoard, "therapists">, r: Pick<PhysioRecord, "by_id" | "author">) => r.by_id ?? d.therapists.find((t) => t.name === r.author)?.id ?? null;
/** นัดจากชีตที่ยังลงคอร์สไม่ได้ · cell = ช่องในชีต · rid = ผู้รับบริการที่รู้แล้ว · course = คอร์สที่รู้แล้ว (นัดที่ nth ของวันในคอร์สเดียวกัน · did = วันนั้นบันทึกคอร์สนี้ไปแล้วกี่ครั้ง) */
export type SheetSlot = { cell: string; service?: string; no: string; total: number | null };
/** นัดที่สองใช้ช่องที่กดเสมอ ไม่ดึงครั้งที่ของนัดแรกในวันเดียวกัน */
export function recordSlot(c: Pick<PhysioCase, "sheet_slot">, date: string, ap?: SheetAp): SheetSlot | undefined {
  if (!ap) return c.sheet_slot?.[date];
  return ap.cell ? { cell: ap.cell, service: ap.service, no: ap.no, total: ap.total } : undefined;
}
export const sheetSessionLabel = (slot?: Pick<SheetSlot, "service" | "no" | "total">) =>
  slot?.no && slot.total ? [slot.service, `${slot.no}/${slot.total}`].filter(Boolean).join(" ") : "";
export type SheetAp = { service?: string; room: string; name: string; no: string; total: number | null; place: string; why: string; cell?: string; unit?: string; rid?: string; course?: string; nth?: number; did?: number; pin?: true };
/** นักบำบัดไม่ว่าง (ลา ป่วย ประชุม) · s/e = นาทีของวัน · ว่าง = ทั้งวัน */
export type PhysioBlock = { id: string; therapist_id: string; therapist_name: string | null; date: string; s: number | null; e: number | null; reason: string | null; by?: string | null;
  /** งานทั่วไปที่มอบให้คนนี้ (ตาราง daily_tasks · แก้หรือยกเลิกที่หน้า มอบหมายและตรวจงาน) */ task?: boolean; /** ส่งงานแล้ว */ done?: boolean;
  /** วันหยุดจากตารางเวร KIN HR (แก้ที่ KIN HR · lib/hrOff) */ off?: boolean; /** เหตุผลถูกซ่อน (hideReasons) */ hid?: boolean; /** มาจาก Google Sheet (lib/rehabSheet) · แก้ที่ชีต */ sheet?: boolean; /** สาขาของชีต */ branch?: string; /** เป็นนัดผู้รับบริการจากชีตที่ยังลงคอร์สไม่ได้ (ไม่มีคอร์ส · นัดที่ 2 ของวัน) */ pt?: boolean; /** รายละเอียดของนัดนั้นแยกช่อง (ใช้ใน CSV) */ ap?: SheetAp; /** ขอหยุดใน KIN HR ยังรออนุมัติ = เตือนเท่านั้น ยังวางนัดได้ */ wish?: boolean };
/** ตารางทั้งทีมที่นักบำบัดเห็น (24 ธ.ค. 2569): ช่วงไม่ว่างของเพื่อนร่วมทีมบอกแค่วันหยุด / ไม่ว่าง ไม่บอกเหตุผล (ลาป่วย ชื่องาน) และไม่ส่งคำขอหยุดที่รออนุมัติ · ของตัวเองเห็นครบ · นัดผู้รับบริการจากชีต (pt) เห็นเหมือนนัดอื่น */
export const hideReasons = (blocks: PhysioBlock[], me: string): PhysioBlock[] => blocks.filter((b) => b.therapist_id === me || !b.wish)
  .map((b) => (b.therapist_id === me || b.off || b.pt ? b : { id: b.id, therapist_id: b.therapist_id, therapist_name: b.therapist_name, date: b.date, s: b.s, e: b.e, reason: "ไม่ว่าง", hid: true }));
/** ป้ายของนัดที่ทับช่วงไม่ว่าง: มีลา/ไม่ว่าง = ชนวันลา · มีแต่งานทั่วไป = ชนงานอื่น · ไม่เปิดเผยเหตุผล = ไม่ว่าง */
export const clashWord = (l: PhysioBlock[]) => (l.some((b) => b.hid) ? "ไม่ว่าง" : l.some((b) => !b.task && !b.off && !b.sheet) ? "ชนวันลา" : l.some((b) => b.off) ? "ตรงวันหยุด" : "ชนงานอื่น");
/** ช่วงไม่ว่างของนักบำบัดที่ทับเวลา a–e (นาที) ของวันนั้น · ทั้งวัน = ทับเสมอ */
export const blockHit = (blocks: PhysioBlock[] | undefined, tid: string, date: string, a?: number, e?: number) =>
  (blocks ?? []).filter((b) => !b.wish && b.therapist_id === tid && b.date === date && (b.s == null || b.e == null || a == null || e == null || (b.s < e && a < b.e)));
/** ขอหยุดใน KIN HR วันนั้น (รออนุมัติ) = เตือน ไม่ห้าม */
export const wishOn = (blocks: PhysioBlock[] | undefined, tid: string, date: string) => !!blocks?.some((b) => b.wish && b.therapist_id === tid && b.date === date);
/** ข้อความช่วงไม่ว่าง เช่น "ลา · ทั้งวัน" "ประชุม · 13:00–15:00" */
export const blockText = (b: PhysioBlock) => `${b.reason || "ไม่ว่าง"} · ${b.s == null || b.e == null ? "ทั้งวัน" : `${String(Math.floor(b.s / 60)).padStart(2, "0")}:${String(b.s % 60).padStart(2, "0")}–${String(Math.floor(b.e / 60)).padStart(2, "0")}:${String(b.e % 60).padStart(2, "0")}`}`;
/** เวลางานนักบำบัด (นาทีของวัน) · days = วันที่เข้างาน (0 = อา. … 6 = ส.) · ไม่มี = ทุกวัน */
export type PhysioHours = { therapist_id: string; s: number; e: number; days: number[] | null };
/** เวลางานเริ่มต้น (ยังไม่ได้ตั้ง) */
export const DEFAULT_HOURS = { s: 8 * 60, e: 19 * 60 };
/** เวลางานของนักบำบัดวันนั้น · null = ไม่เข้างานวันนั้น */
export const hoursOn = (hours: PhysioHours[] | undefined, tid: string, date: string) => {
  const h = hours?.find((x) => x.therapist_id === tid);
  if (!h) return DEFAULT_HOURS;
  return h.days?.length && !h.days.includes(dowOf(date)) ? null : { s: h.s, e: h.e };
};
export type PhysioBoard = { /** วันที่ใช้ตารางจาก Google Sheet ต่อสาขา (lib/rehabSheet) · วันเหล่านี้แก้ที่ชีตเท่านั้น */ sheets?: { branch: string; dates: string[]; url: string | null; /** ชื่อเล่นในชีตที่ยังไม่จับคู่กับบัญชี */ nicks?: { id: string; name: string; unit: string }[] }[]; hours?: PhysioHours[]; blocks?: PhysioBlock[]; /** คนที่วันหยุดมาจากตารางเวร KIN HR */ hrIds?: string[]; /** ดึงวันหยุดจาก KIN HR ไม่สำเร็จ */ hrFailed?: boolean; cases: PhysioCase[]; therapists: Therapist[]; today: PhysioDone[]; month: { author: string; n: number; hours?: number; cases?: number; sub?: number }[]; visits?: PhysioVisit[]; mylog?: PhysioLog[];
  log?: PhysioRecord[];
  /** เช็คอินวันก่อน ๆ ที่ไม่ได้บันทึก */
  stale?: { course_id: string; resident_name: string; therapist_name: string | null; date: string; at: string }[];
  /** วันที่จ่ายเคส/แก้แผนล่าสุดของแต่ละคอร์ส (นับ "ไม่ได้ทำ" ตั้งแต่วันนี้เป็นต้นไป) */
  assigned?: { course_id: string; date: string }[];
  /** อยู่ในทะเบียนแล้วแต่ยังไม่ได้เปิดสัญญา และยังไม่มีคอร์ส (จากตารางใน Google Sheet) */
  waiting?: (SheetPerson & { branch: string })[];
  date: string };

/**
 * ผู้บริหารดูมุมมองของนักบำบัด 1 คน: คัดจากข้อมูลทั้งหมดให้เหลือแบบที่คนนั้นเห็น (เคสของสาขาตัวเอง + เคสข้ามสาขาที่มีชื่ออยู่)
 *  บันทึกของฉัน (mylog) = บันทึกที่คนนั้นเขียน · ย้อนได้ 42 วันตาม log
 */
export function boardFor(d: PhysioBoard, t: { id: string; name: string; branch: string }): PhysioBoard {
  const cases = d.cases.filter((c) => c.branch_name === t.branch || inCase(c, t.id)), ids = new Set(cases.map((c) => c.id));
  const mates = new Set(d.therapists.filter((x) => x.branch === t.branch).map((x) => x.name));
  const log = (d.log ?? []).filter((l) => l.author === t.name || ids.has(l.course_id ?? "") || mates.has(l.author ?? ""));
  return { ...d, cases, waiting: d.waiting?.filter((w) => w.branch === t.branch), log, mylog: log.filter((l) => l.author === t.name) as PhysioBoard["mylog"], stale: d.stale?.filter((s) => ids.has(s.course_id)) };
}

/** สถานะนัดทีมฟื้นฟู (ติดตามการส่งงาน) */
export type TrackStatus = "done" | "missed" | "noRecord" | "live" | "todo" | "planned";
/** ยอดคงเหลือบนตารางใช้เลขเดียวกับที่แสดง ไม่เปลี่ยนยอดตัดจริง */
export const scheduleLeft = (x: TrackRow, total?: number) => {
  const n = x.no ? Number(x.no) : x.n;
  return total && n && n > 0 && n <= total ? total - n : undefined;
};
export const TRACK_TEXT: Record<TrackStatus, string> = { done: "ทำแล้ว", missed: "ไม่ได้ทำ", noRecord: "เช็คอินแล้ว ไม่บันทึก", live: "กำลังทำ (เช็คอินแล้ว)", todo: "รอทำวันนี้", planned: "นัดไว้" };
export type TrackRow = { recordedOnly?: boolean; service?: string; sheetTotal?: number; date: string; time: string; resident: string; therapist: string; therapistId: string | null; status: TrackStatus; at?: string; author?: string; caseId: string | null;
  /** นัดนี้มีคนทำแทน (เฉพาะวัน) */ cover?: boolean;
  /** นักบำบัดขอคนแทนนัดนี้ (เหตุผล) */ req?: string;
  /** ครั้งที่ของคอร์ส (นัดข้างหน้า = ตามลำดับนัด · ทำแล้ว = นับจากบันทึก) · ไม่ทราบ = ไม่มี */ n?: number;
  /** เลขครั้งที่พิมพ์เองบนนัดนี้ (แสดงแทน n) */ no?: string };
/**
 * นัดทุกนัดในช่วง from–to พร้อมสถานะ · วันที่ผ่านมา: ตามแผนตั้งแต่วันจ่ายเคส (เทียบบันทึกจริง) · วันนี้/ข้างหน้า: ตามแผนจนครบคอร์ส
 *  บันทึกทุกครั้งนับเป็น "ทำแล้ว" (รวมที่ไม่ตรงวันนัด) · ประวัติทุกบันทึกจึงอยู่ในรายการนี้
 *  ครั้งที่ทำแล้ว = ของคนที่ทำจริง (ย้ายเคสไปให้คนอื่น ผลงานเดิมไม่ย้ายตาม) · นัดที่ยังไม่ทำ = ของคนทำนัดวันนั้น (whoOn)
 */
export function trackRows(d: PhysioBoard, from: string, to: string, byAppointment = false): TrackRow[] {
  const today = d.date, rows: TrackRow[] = [];
  const recs = (d.log ?? []).filter((r) => r.date >= from && r.date <= to);
  const used = new Set<string>();
  const asg = new Map((d.assigned ?? []).map((a) => [a.course_id, a.date]));
  const live = new Set((d.visits ?? []).map((v) => v.course_id));
  for (const c of d.cases) {
    if (!c.therapist_id && !c.sheet?.length) continue;
    const s = schedOf(c), start = asg.get(c.id) ?? today;
    const dates = new Set<string>();
    for (let x = from; x <= to && x < today; x = addDays(x, 1)) if (x >= start && onDate(s, x)) dates.add(x);
    if (to >= today) {
      // บันทึกวันนี้แล้วไหม: ดูจากบันทึกทั้งหมด (ไม่ใช่เฉพาะช่วงที่ดู) · ดูสัปดาห์หน้าแล้วนัดสุดท้ายไม่หาย
      const doneToday = (d.log ?? []).some((r) => r.course_id === c.id && r.date === today);
      if (doneToday && onDate(s, today) && today >= from) dates.add(today);
      for (const x of c.early ?? []) if (x >= from && x <= to) dates.add(x);
      for (const p of projectDates(c, today, doneToday)) if (p.date >= from && p.date <= to) dates.add(p.date);
    }
    // ครั้งที่: นัดข้างหน้า = ลำดับจาก projectDates · ทำแล้ว = ครั้งที่ใช้ทั้งหมด − บันทึกที่ทำหลังจากนั้น
    const pn = new Map(to >= today ? projectDates(c, today, (d.log ?? []).some((r) => r.course_id === c.id && r.date === today)).map((p) => [p.date, p.n]) : []);
    const mine = (d.log ?? []).filter((r) => r.course_id === c.id);
    for (const date of [...dates].sort()) {
      const slot = c.sheet_slot?.[date];
      const records = recs.filter((r) => r.course_id === c.id && r.date === date && !used.has(r.id));
      const rec = slot ? records.find((r) => r.cell === slot.cell) ?? records.find((r) => !r.cell) : records[0];
      if (rec) used.add(rec.id);
      // บันทึกย้อนหลังหรือล่วงหน้า: ลำดับวันนัดไม่ตรงกับลำดับที่ทำ ใช้เลขครั้งในบันทึก
      const told = rec ? Number(/ครั้งที่ (\d+)\//.exec(rec.title ?? "")?.[1]) : 0;
      const n = rec ? told || c.used - mine.filter((r) => r.date > rec.date || (r.date === rec.date && r.at > rec.at)).length : pn.get(date);
      const stale = (d.stale ?? []).find((v) => v.course_id === c.id && v.date === date);
      const status: TrackStatus = rec ? "done" : date < today ? (stale ? "noRecord" : "missed") : date === today ? (live.has(c.id) ? "live" : "todo") : "planned";
      const w = whoOn(c, date);
      // ปฏิทินอยู่คอลัมน์เดิมตามชีต แม้บันทึกแทน ส่วนสถิติยังนับตามผู้ทำจริง
      const useAuthor = rec && !(byAppointment && slot && w);
      // เวลา = เวลานัดเสมอ (บันทึกหลังทำเสร็จ การ์ดไม่เลื่อนไปตามเวลาที่กดบันทึก) · เวลาบันทึกอยู่ที่ at
      rows.push({ date, time: timeOn(c, date) || (rec?.at ?? ""), resident: c.resident_name, therapist: useAuthor ? rec.author ?? "-" : w?.name ?? "-", therapistId: useAuthor ? recBy(d, rec) : w?.id ?? null, status, cover: !rec && !!c.plan_slots?.date?.[date] && !c.sheet?.includes(date), req: rec ? undefined : c.plan_slots?.req?.[date]?.reason, at: rec?.at ?? stale?.at, author: rec?.author ?? undefined, caseId: c.id, n: n && n > 0 ? n : undefined, service: slot?.service ?? rec?.service ?? undefined, sheetTotal: slot?.total ?? undefined, no: c.sheet_no?.[date] ?? c.plan_slots?.no?.[date] });
    }
  }
  for (const r of recs) if (!used.has(r.id)) {
    // บันทึกนอกแผนมีเพียงเวลาบันทึก ไม่ควรแสดงเป็นเวลานัดย้อนหลัง
    const session = /ครั้งที่ (\d+)\/(\d+)/.exec(r.title ?? "");
    rows.push({ recordedOnly: !r.slot, service: r.service ?? undefined, no: r.sheet_no || session?.[1], sheetTotal: r.sheet_total ?? (session ? Number(session[2]) : undefined), date: r.date, time: r.slot ?? r.at, resident: r.resident_name, therapist: r.author ?? "-", therapistId: recBy(d, r), status: "done", at: r.at, author: r.author ?? undefined, caseId: r.course_id ?? (r.cell ? `note:${r.id}` : null) });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}
/** ประวัติการฟื้นฟู 1 ครั้ง (op=physio_history) */
export type PhysioHistory = { id: string; title: string | null; body: string | null; author: string | null; at: string; pain: string | null; mobility: string | null; plan: string | null;
  /** Objective แบบติ๊ก + Body chart (lib/physioExam) */
  exam?: Exam | null;
  /** ADL (Barthel 0–20) ไม่บังคับกรอก */
  adl?: string | null;
  activities: string[] | null; visit_id: string | null; checkin: string | null; done: string | null; minutes: number | null; work_n: number | null;
  /** แก้ไขล่าสุด (เวลาไทย YYYY-MM-DD HH:MM) และผู้แก้ */
  edited?: string | null; edited_by?: string | null;
  /** ลายเซ็นผู้รับบริการ/ญาติ (รูปเปิดที่ signUrl) */
  sign?: { by?: string; name?: string | null } | null;
  /** แก้ไขได้ถึง (UTC ISO · บันทึก + 7 วัน) */
  edit_until?: string | null;
  /** บันทึกการตรวจรักษา (8 ธ.ค. 2569): cc = Subjective · pe = Objective · dx = Diagnosis · ix = Intervention · goal = Goal · plan = Plan */
  vitals: Vitals | null; cc: string | null; pe: string | null; dx: string | null; ix?: string | null; goal?: string | null;
  /** สาขาวิชา: PT = กายภาพบำบัด · OT = กิจกรรมบำบัด (บันทึกเก่า = PT) */
  disc?: Disc | null;
  /** ตำแหน่งของผู้บันทึก (แยกผู้ช่วยนักกายภาพออกจากนักกายภาพในใบสรุปผล) */
  author_role?: string | null;
  /** วันเวลาที่ทำ ตามที่กรอกในฟอร์ม (YYYY-MM-DD HH:MM) · ไม่มี = ใช้เวลาบันทึก (at) */
  when?: string | null;
  /** เลข AN ของครั้งนี้ (บันทึกก่อนเริ่มใช้เลข = ไม่มี) */
  an?: string | null };
/** รูปเช็คอิน / รูปงาน (i = ลำดับรูปงาน 0–9) */
export const signUrl = (noteId: string) => `/api/clinic?op=physio_sign&note=${encodeURIComponent(noteId)}`;
export const photoUrl = (visitId: string, kind: "checkin" | "work", i = 0) => `/api/clinic?op=physio_photo&visit=${encodeURIComponent(visitId)}&kind=${kind}${kind === "work" ? `&i=${i}` : ""}`;
export const MAX_PHOTOS = 10;

/** สัญญาณชีพ / ข้อมูลร่างกาย (วัดได้ช่องไหนกรอกช่องนั้น · BMI คำนวณจากน้ำหนักและส่วนสูง) */
export type Vitals = Partial<Record<"bw" | "ht" | "bmi" | "bt" | "pr" | "rr" | "o2" | "sys" | "dia", number>>;
export const VITAL_FIELDS: { k: keyof Vitals; label: string; step?: string }[] = [
  { k: "bw", label: "BW (kg.)", step: "0.1" }, { k: "ht", label: "Ht (cm.)", step: "0.1" }, { k: "bmi", label: "BMI" },
  { k: "bt", label: "BT (°C)", step: "0.1" }, { k: "pr", label: "PR (t/m)" }, { k: "rr", label: "RR (t/m)" },
  { k: "o2", label: "O₂sat (%)" }, { k: "sys", label: "BP Systolic (mmHg)" }, { k: "dia", label: "BP Diastolic (mmHg)" },
];
/** ช่วงค่าที่เป็นไปได้ของผู้ใหญ่ (กันพิมพ์ผิด) · นอกช่วง = เตือนให้ตรวจสอบก่อนบันทึก */
export const VITAL_RANGE: Partial<Record<keyof Vitals, [number, number, string]>> = {
  bw: [20, 250, "น้ำหนัก"], ht: [80, 230, "ส่วนสูง"], bt: [34, 42, "อุณหภูมิ"], pr: [30, 200, "ชีพจร"], rr: [6, 50, "หายใจ"],
  o2: [70, 100, "O₂sat"], sys: [60, 250, "ความดันตัวบน"], dia: [30, 150, "ความดันตัวล่าง"],
};
/** ค่าที่อยู่นอกช่วง เช่น ["O₂sat 5 (ปกติ 70–100)"] */
export const vitalWarnings = (v: Vitals) => (Object.keys(VITAL_RANGE) as (keyof Vitals)[])
  .filter((k) => v[k] != null && (v[k]! < VITAL_RANGE[k]![0] || v[k]! > VITAL_RANGE[k]![1]))
  .map((k) => `${VITAL_RANGE[k]![2]} ${v[k]} (ช่วงที่เป็นไปได้ ${VITAL_RANGE[k]![0]}–${VITAL_RANGE[k]![1]})`);
export const bmiOf = (bw?: number, ht?: number) => (bw && ht ? Math.round((bw / (ht / 100) ** 2) * 10) / 10 : undefined);
/** สรุปสัญญาณชีพเป็นบรรทัดเดียว เช่น BW 60 · BP 120/80 · O₂ 98% */
export function vitalsText(v: Vitals | null | undefined) {
  if (!v) return "";
  const p: string[] = [];
  if (v.sys || v.dia) p.push(`BP ${v.sys ?? "-"}/${v.dia ?? "-"}`);
  if (v.pr) p.push(`PR ${v.pr}`); if (v.o2) p.push(`O₂ ${v.o2}%`); if (v.bt) p.push(`BT ${v.bt}`); if (v.rr) p.push(`RR ${v.rr}`);
  if (v.bw) p.push(`BW ${v.bw} kg`); if (v.ht) p.push(`Ht ${v.ht} cm`); if (v.bmi) p.push(`BMI ${v.bmi}`);
  return p.join(" · ");
}

/** วันในสัปดาห์ (0 = อาทิตย์ ตาม getUTCDay) · เรียงจันทร์ก่อนสำหรับตาราง */
export const DAY_TH = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
export const DAY_FULL = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
export const daysText = (d: number[] | null | undefined) => (d?.length ? WEEK.filter((x) => d.includes(x)).map((x) => DAY_TH[x]).join(" ") : "");
/**
 * สถานะเงินของคอร์ส (บันทึกการฟื้นฟูได้ทุกสถานะ · แสดงให้รู้เท่านั้น)
 *  free = คอร์สฟรี · carry = คอร์สยกมา (ซื้อก่อนใช้ระบบ) · none = แคชเชียร์ยังไม่ได้ออกใบแจ้งหนี้ · open = ออกใบแล้ว รอชำระ · paid = ชำระแล้ว
 */
export type PayState = "free" | "carry" | "none" | "open" | "paid";
export const payOf = (c: { price: number; billed: boolean; paid?: boolean; carry?: number | null }): PayState => (c.carry != null ? "carry" : !c.price ? "free" : !c.billed ? "none" : c.paid ? "paid" : "open");
export const PAY_TEXT: Record<PayState, string> = { free: "คอร์สฟรี", carry: "คอร์สยกมา · ซื้อก่อนใช้ระบบ", none: "แคชเชียร์ยังไม่ได้ออกใบแจ้งหนี้", open: "ออกใบแจ้งหนี้แล้ว · รอชำระ", paid: "ชำระแล้ว" };
export const leftOf = (c: { total: number; used: number }) => c.total - c.used;
/** จำนวนครั้งที่บันทึกในระบบจริง (ไม่รวมที่ทำก่อนเข้าระบบ: คอร์สยกมา หรือเลขในชีต) */
export const recorded = (c: { used: number; carry?: number | null; from_sheet?: number | null }) => c.used - (c.carry ?? 0) - (c.from_sheet ?? 0);

/** ระดับการเคลื่อนไหว (บันทึกทุกครั้ง ดูแนวโน้มได้) */
export const MOBILITY = ["ติดเตียง", "ลุกนั่งได้", "ยืนได้ มีคนช่วย", "เดินด้วยอุปกรณ์", "เดินได้เอง"];
export const ACTIVITIES = ["ฝึกเดิน", "ฝึกยืน/ทรงตัว", "ยืดเหยียด", "เพิ่มกำลังกล้ามเนื้อ", "ฝึกลุกนั่ง/เคลื่อนย้าย", "ฝึกหายใจ", "จัดท่า/ป้องกันข้อติด", "เครื่องมือกายภาพ"];

const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
/** แผนนัดของคอร์ส: ทุกสัปดาห์ (days) หรือเลือกวันเอง (dates) */
export type Sched = { days?: number[] | null; dates?: string[] | null; skip?: string[] | null; /** นัดเพิ่มเฉพาะวัน (แผนทุกสัปดาห์) */ add?: string[] | null };
export const schedOf = (c: { plan_days: number[] | null; plan_dates?: string[] | null; plan_slots?: PlanSlots | null }): Sched => ({ days: c.plan_days, dates: c.plan_dates, skip: c.plan_slots?.skip, add: c.plan_slots?.add });
const explicit = (s: Sched) => !!s.dates?.length;
/** มีนัดวันที่ date ไหม (เลือกวันเอง = ตรงวันที่ · ทุกสัปดาห์ = ตรงวันในสัปดาห์) */
export const onDate = (s: Sched, date: string) => !s.skip?.includes(date) && (explicit(s) ? s.dates!.includes(date) : !!s.days?.includes(dowOf(date)) || !!s.add?.includes(date));
/** ตรวจวันนัดจริง ป้องกันวันที่ถูกเลื่อนไปเดือนถัดไปโดยอัตโนมัติ */
export function validAppointmentDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/** สองแผนมีวันที่อาจตรงกันไหม (ใช้หาเวลาชน) */
function sharesDay(a: Sched, b: Sched) {
  // นัดเพิ่มเฉพาะวัน: เทียบวันที่นั้นกับอีกแผน
  if ((a.add ?? []).some((d) => onDate(b, d)) || (b.add ?? []).some((d) => onDate(a, d))) return true;
  if (explicit(a) && explicit(b)) return a.dates!.some((d) => b.dates!.includes(d));
  if (explicit(a)) return a.dates!.some((d) => !!b.days?.includes(dowOf(d)));
  if (explicit(b)) return b.dates!.some((d) => !!a.days?.includes(dowOf(d)));
  return !!a.days?.some((d) => b.days?.includes(d));
}
/** ข้อความแผนนัด เช่น "จ. พ. ศ." หรือ "เลือกวันเอง 6 วัน" */
export const schedText = (c: { plan_days: number[] | null; plan_dates?: string[] | null }) => (c.plan_dates?.length ? `เลือกวันเอง ${c.plan_dates.length} วัน` : daysText(c.plan_days));
/** เคสของนักบำบัดคนเดียวกันที่เวลาทับกัน (วันเดียวกัน ช่วงเวลาซ้อน) */
export function clashes(cases: PhysioCase[], therapistId: string, sched: Sched, time: string, minutes: number, self?: string) {
  if (!therapistId || !time) return [];
  const a = mins(time), b = a + minutes;
  return cases.filter((c) => { if (c.id === self || !c.plan_time) return false; const s = schedFor(c, therapistId); return !!s && sharesDay(s, sched); })
    .filter((c) => { const x = mins(c.plan_time!), y = x + (c.plan_minutes || 60); return x < b && a < y; });
}
/** จำนวนครั้งต่อสัปดาห์ของแผน (เลือกวันเอง = เฉลี่ยตามช่วงวันที่) */
function perWeek(c: { plan_days: number[] | null; plan_dates?: string[] | null }) {
  if (!c.plan_dates?.length) return c.plan_days?.length ?? 0;
  const s = [...c.plan_dates].sort(), span = (Date.parse(s[s.length - 1]) - Date.parse(s[0])) / 864e5 + 1;
  return Math.min(7, s.length / Math.max(1, Math.ceil(span / 7)));
}
/**
 * ส่วนของแผนที่นักบำบัดคนนี้ทำ (หาเวลาชน / ภาระงาน) · null = ไม่มีนัดของคนนี้
 *  เลือกวันเอง = เฉพาะวันที่ที่คนนี้ทำ · ทุกสัปดาห์ = เฉพาะวันในสัปดาห์ที่คนนี้ทำ (คนทำแทนรายวันดูที่หน้าต่างนัดนั้น)
 */
export function schedFor(c: SlotCase & { plan_days: number[] | null; plan_dates?: string[] | null }, tid: string): Sched | null {
  if (c.plan_dates?.length) { const dates = c.plan_dates.filter((d) => whoOn(c, d)?.id === tid); return dates.length ? { dates } : null; }
  const days = (c.plan_days ?? []).filter((x) => (c.plan_slots?.dow?.[String(x)]?.id ?? c.therapist_id) === tid);
  const add = (c.plan_slots?.add ?? []).filter((d) => whoOn(c, d)?.id === tid);
  return days.length || add.length ? { days, add, skip: c.plan_slots?.skip } : null;
}
/** ภาระงานต่อสัปดาห์ของนักบำบัด: จำนวนเคส (ที่อยู่ในทีม) และชั่วโมง (เฉพาะนัดของคนนี้) */
export function loadOf(cases: PhysioCase[], therapistId: string) {
  const mine = cases.filter((c) => inCase(c, therapistId));
  const minutes = mine.reduce((n, c) => { const s = schedFor(c, therapistId); return n + (s ? perWeek({ plan_days: s.days ?? null, plan_dates: s.dates }) * (c.plan_minutes || 60) : 0); }, 0);
  return { cases: mine.length, hours: Math.round((minutes / 60) * 10) / 10 };
}
/** วันในสัปดาห์ของวันที่ YYYY-MM-DD */
export const dowOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** 2026-11-12 → พ. 12 พ.ย. */
export const dayLabel = (iso: string) => `${DAY_TH[dowOf(iso)]} ${Number(iso.slice(8, 10))} ${TH_MON[Number(iso.slice(5, 7)) - 1]}`;
/** ชื่อเดือน เช่น พฤศจิกายน 2569 */
export const monthLabel = (ym: string) => `${["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"][Number(ym.slice(5, 7)) - 1]} ${Number(ym.slice(0, 4)) + 543}`;

/**
 * วันนัดที่เหลือของคอร์ส ตามแผนรายสัปดาห์ (ครั้งที่ used+1 ถึง total) เริ่มจากวันที่ from
 *  skipFrom = วันแรกทำไปแล้ว (บันทึกวันนี้แล้ว) ให้เริ่มวันถัดไป · ไม่มีแผน = ไม่มีวันนัด
 */
export function projectDates(c: { used: number; total: number; plan_days: number[] | null; plan_dates?: string[] | null; plan_slots?: PlanSlots | null; early?: string[] }, from: string, skipFrom = false) {
  // นัดที่บันทึกไปแล้วก่อนวันนัด = ตัดครั้งแล้ว ไม่นับเป็นนัดที่ยังเหลือ
  const skip = [...(c.plan_slots?.skip ?? []), ...(c.early ?? [])];
  const out: { date: string; n: number }[] = [];
  // เลือกวันเอง: วันที่ตั้งแต่วันนี้ (บันทึกวันนี้แล้ว = ตั้งแต่พรุ่งนี้) เรียงตามวันที่ ไม่เกินจำนวนครั้งที่เหลือ
  if (c.plan_dates?.length) {
    const start = skipFrom ? addDays(from, 1) : from;
    return [...new Set(c.plan_dates)].filter((d) => d >= start && !c.early?.includes(d)).sort().slice(0, Math.max(0, c.total - c.used)).map((date, k) => ({ date, n: c.used + 1 + k }));
  }
  const add = c.plan_slots?.add ?? [];
  if (!c.plan_days?.length && !add.length) return out;
  const last = add.reduce((m, x) => (x > m ? x : m), "");
  let d = skipFrom ? addDays(from, 1) : from, n = c.used + 1;
  for (let guard = 0; n <= c.total && guard < 400 && (c.plan_days?.length || d <= last); guard++, d = addDays(d, 1)) {
    if (((c.plan_days ?? []).includes(dowOf(d)) || add.includes(d)) && !skip.includes(d)) out.push({ date: d, n: n++ });
  }
  return out;
}
/** ครั้งที่ของนัดวันที่ date ที่ระบบนับให้ (ครั้งที่ใช้แล้ว + นัดก่อนหน้า) · except = ไม่นับนัดวันนี้ (กำลังย้าย) */
export const autoNo = (c: Parameters<typeof projectDates>[0], date: string, today: string, doneToday = false, except?: string) =>
  c.used + 1 + projectDates(c, today, doneToday).filter((p) => p.date < date && p.date !== except).length;
/** เคสอื่นของนักบำบัดคนนี้ที่เวลาทับช่วง a–e (นาที) ของวันนั้น · ใช้วัน เวลา และความยาวจริงของแต่ละนัด */
export const busyCases = (cases: PhysioCase[], tid: string, date: string, a: number, e: number, skip?: string) => (!date || Number.isNaN(a) ? [] : cases.filter((k) => {
  if (k.id === skip || !onDate(schedOf(k), date) || whoOn(k, date)?.id !== tid) return false;
  const t = timeOn(k, date), s = /^\d{1,2}:\d{2}/.test(t) ? mins(t) : NaN;
  return !Number.isNaN(s) && s < e && a < s + minOn(k, date);
}));
/** วันจันทร์–อาทิตย์ของสัปดาห์ที่มีวันที่ iso */
export const weekDates = (iso: string) => { const mon = addDays(iso, -((dowOf(iso) + 6) % 7)); return Array.from({ length: 7 }, (_, k) => addDays(mon, k)); };
/** ช่องวันในปฏิทินเดือน (เริ่มวันจันทร์) · null = ช่องว่างก่อนวันที่ 1 / หลังสิ้นเดือน */
export function monthCells(ym: string) {
  const first = `${ym}-01`, last = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
  const lead = (dowOf(first) + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let i = 1; i <= last; i++) cells.push(`${ym}-${String(i).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}
export const addMonth = (ym: string, n: number) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
/** เวลาที่ให้กดเลือก (ชั่วโมงทำงานปกติ) */
export const TIME_SLOTS = ["08:00", "09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00"];

/** แก้ไขบันทึกการฟื้นฟูได้ภายใน 7 วันหลังบันทึก (ผู้บันทึก หรือผู้จัดการสาขา) · เหลือกี่วัน / ถึงวันไหน */
export const EDIT_DAYS = 7;
export function editLeft(h: { edit_until?: string | null }) {
  if (!h.edit_until) return null;
  const ms = Date.parse(h.edit_until) - Date.now();
  if (!(ms > 0)) return { open: false as const, days: 0, until: "" };
  const until = new Date(Date.parse(h.edit_until) + 7 * 36e5).toISOString();
  return { open: true as const, days: Math.ceil(ms / 864e5), until: `${Number(until.slice(8, 10))}/${Number(until.slice(5, 7))} ${until.slice(11, 16)} น.` };
}
/** บัญชีนี้แก้บันทึกนี้ได้ไหม (ผู้บันทึก หรือผู้จัดการสาขา/ผู้บริหาร) */
export const canEditRec = (u: { name: string; role: string } | null | undefined, h: { author: string | null }) => !!u && (h.author === u.name || u.role === "Branch Admin" || u.role === "Global Admin");

const TH_MON_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** เวลาไทยตอนนี้ เช่น "11 พ.ย. 2569 15:30 น." */
export function thNowText(ms = Date.now()) {
  const t = new Date(ms + 7 * 36e5);
  return `${t.getUTCDate()} ${TH_MON_SHORT[t.getUTCMonth()]} ${t.getUTCFullYear() + 543} ${t.toISOString().slice(11, 16)} น.`;
}
/**
 * คอร์สที่ปิดแล้ว: ชื่อคอร์สเก็บ "(ปิดคอร์ส: เหตุผล · ซื้อ N ครั้ง ใช้ M · ปิดโดย ชื่อ วันที่ไทย เวลา น.)" (ตั้งที่ op course_close)
 *  แยกกลับเป็นชื่อคอร์สเดิม เหตุผล จำนวน ผู้ปิด และเวลา · ไม่ใช่คอร์สที่ปิด = null
 */
export function closedInfo(name: string) {
  const m = name.match(/^(.*?) \(ปิดคอร์ส: (.*?) · ซื้อ (\d+) ครั้ง ใช้ (\d+)(?: · ปิดโดย (.+?) (\d{1,2} \S+ \d{4} \d{2}:\d{2} น\.))?\)$/);
  return m ? { base: m[1], why: m[2], total: Number(m[3]), used: Number(m[4]), by: m[5] ?? null, when: m[6] ?? null } : null;
}