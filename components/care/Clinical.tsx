"use client";
import { courseHandoff } from "@/lib/handoff";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import { useApp } from "@/lib/app";
import { useSession } from "@/lib/session";
import { can, canAdmission, canNurseNote } from "@/lib/perms";
import { DISC_TH, discOf, DISCS, isTherapist, ROLE_INFO, Role, toDisc, type Disc } from "@/lib/roles";
import { money } from "@/lib/billing";
import { ADM_PARTS, ADMISSION, ADMISSION_FIELDS, admDetailOn, admField, admPartInfo, admShown, admValue, AdmField, type AdmPart, type AdmStep, FA_KEYS, gridTotal, CHRONIC_OTHER, MULTI_TH, bmiText, call, Clinic, clinic, fetchClinic, GCS, gcsText, Note, partKeys, SupplyItem } from "@/lib/clinic";
import { DataTable, Field, Modal, ThaiDateInput } from "../ui";
import { SearchSelect } from "../SearchSelect";
import { QtyInput, QuickAdd, UnitPick } from "../SupplyBits";
import PhysioAssign from "./PhysioAssign";
import PhysioRecordModal, { RecordTarget } from "./PhysioRecord";
import PhysioSessions from "./PhysioSessions";
import RehabTeam from "./RehabTeam";
import PhysioCloseCourse, { CloseTarget } from "./PhysioCloseCourse";
import PhysioCarry, { type CarryTarget } from "./PhysioCarry";
import { courseOpt, fillFromCourse, physioCourses } from "@/lib/priceList";
import PickList from "../PickList";
import { usePriceList } from "@/lib/usePrices";
import { closedInfo, courseExpired, courseLifeMonths, courseLifeText, courseMinutes, PhysioBoard, PhysioCase, PhysioHistory, schedText, teamText } from "@/lib/physio";
import { useShiftCfg } from "@/lib/shiftsClient";
import { shiftOfHour } from "@/lib/shifts";
import { fetchVitalDue, notifyIntake, notifyVitalDue, PresetKey, saveVitalPlan, suggestPlan, VITAL_ITEMS, VITAL_PRESETS, VitalKey, VitalPlan } from "@/lib/vitalPlan";

/**
 * งานพยาบาลและกายภาพรายบุคคล (แท็บในหน้าประวัติผู้รับบริการ · ใช้ได้ทั้งระบบจัดการและ KinApp)
 *  admission = ประวัติและประเมินแรกรับ · nursing = Nurse Note / Problem list / ฉีดอินซูลิน · aide = บันทึกผู้ช่วยพยาบาล · physio = คอร์สทีมฟื้นฟู · supplies = เวชภัณฑ์
 */
export type ClinicalTab = "admission" | "nursing" | "aide" | "physio" | "supplies";
const SHIFTS = ["เวรเช้า", "เวรดึก"];
const SITES = ["หน้าท้อง", "ต้นแขน", "ต้นขา", "สะโพก"];

/** เวรตามเวลาตอนนี้ (เวลาไทย · ตามเวลาเวรของสาขา) · ใช้เป็นค่าเริ่มของบันทึกพยาบาล/ผู้ช่วย (เดิมเป็นเวรเช้าเสมอ เขียนตอนกลางคืนแล้วถูกเก็บเป็นเวรเช้า) */
function useShiftNow() {
  const { user } = useSession();
  const cfg = useShiftCfg(user?.branch);
  const d = new Date(Date.now() + 7 * 3600e3);
  return shiftOfHour(d.getUTCHours() + d.getUTCMinutes() / 60, cfg) === "กะเช้า" ? SHIFTS[0] : SHIFTS[1];
}
/** ปุ่มสลับเวร มีชื่อ "เวร" กำกับ (แทนช่องเลือกที่ขึ้นแค่ "เวรเช้า") · auto = ยังไม่ได้เปลี่ยนเอง (เลือกให้ตามเวลา) */
function ShiftPick({ value, auto, onChange }: { value: string; auto: boolean; onChange: (v: string) => void }) {
  return (
    <div className="note-shift">
      <span className="note-lb">เวร{auto && <small> · ตามเวลาตอนนี้</small>}</span>
      <div className="segmented-tabs" role="radiogroup" aria-label="เวร">
        {SHIFTS.map((x) => <button type="button" key={x} role="radio" aria-checked={value === x} className={value === x ? "is-selected" : ""} onClick={() => onChange(x)}>{x}</button>)}
      </div>
    </div>
  );
}
const ADM_DEFAULTS = Object.fromEntries(ADMISSION.flatMap((s) => s.fields).filter((f) => f.options).map((f) => [f.key, ""]));

export function useClinic(id: string | null) {
  const [c, setC] = useState<Clinic | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { if (!id) return; fetchClinic(id).then((d) => { setC(d); setErr(""); }).catch((e) => setErr((e as Error).message)); }, [id]);
  useEffect(() => { setC(null); load(); }, [load]);
  return { c, err, reload: load };
}

/** autoEdit = เปิดฟอร์มบันทึกแรกรับทันที (จากป้ายรอแรกรับ / การ์ดรับเข้าใหม่) · onAutoDone = เปิดแล้ว */
/** needIntake = รับเข้าใหม่ที่ยังไม่บันทึกแรกรับ: บันทึกพยาบาล / Problem list / บันทึกผู้ช่วยพยาบาล เขียนไม่ได้จนพยาบาลบันทึกแรกรับ · onIntake = ไปบันทึกแรกรับ */
export default function ClinicalPanel({ id, tab, c, reload, name = "", autoEdit, onAutoDone, onAide, needIntake = false, onIntake }: { id: string; tab: ClinicalTab; c: Clinic | null; reload: () => void; name?: string; autoEdit?: boolean; onAutoDone?: () => void; onAide?: () => void; needIntake?: boolean; onIntake?: () => void }) {
  if (!c) return <p className="py-8 text-center text-sm text-gold-500">กำลังโหลด…</p>;
  if (tab === "admission") return <Admission id={id} c={c} reload={reload} autoEdit={autoEdit} onAutoDone={onAutoDone} />;
  if (tab === "nursing") return <Nursing id={id} c={c} reload={reload} onAide={onAide} needIntake={needIntake} onIntake={onIntake} />;
  if (tab === "aide") return <Aide id={id} c={c} reload={reload} needIntake={needIntake} onIntake={onIntake} />;
  if (tab === "physio") return <Physio id={id} c={c} reload={reload} name={name} />;
  return <Supplies id={id} c={c} reload={reload} />;
}

type P = { id: string; c: Clinic; reload: () => void };
/** รับเข้าใหม่ยังไม่บันทึกแรกรับ: แจ้งให้พยาบาลบันทึกแรกรับก่อน (ผู้ช่วยพยาบาล/ตำแหน่งอื่นเห็นว่ารอพยาบาล) */
function IntakeFirst({ onIntake, what }: { onIntake?: () => void; what: string }) {
  const { user } = useSession();
  const nurse = canNurseNote(user);
  return <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
    ต้องบันทึกแรกรับก่อน · {what}เขียนได้หลังพยาบาลบันทึกประวัติและประเมินแรกรับแล้ว
    {nurse && onIntake ? <> · <button type="button" className="font-semibold text-gold-800 underline underline-offset-2" onClick={onIntake}>บันทึกแรกรับตอนนี้ ›</button></> : <> · แจ้งพยาบาลประจำเวร</>}
  </p>;
}
/** ชื่อผู้บันทึก + ตำแหน่ง เช่น "นภา (ผู้ช่วยพยาบาล)" */
const byWho = (n: Note) => !n.author ? "-" : n.author_role && ROLE_INFO[n.author_role as Role] ? `${n.author} (${ROLE_INFO[n.author_role as Role].th})` : n.author;
const run = async (toast: (m: string) => void, body: object, ok: string, after: () => void) => {
  try { await clinic(body); toast(ok); after(); } catch (e) { toast((e as Error).message); }
};

/* ---------- ประวัติและประเมินแรกรับ ---------- */
/** ข้อ "ไม่มี" ในช่องติ๊ก: ติ๊กแล้วล้างข้ออื่น */
const NONE = ["ไม่มี", "None"];
/** ช่องกรอก 1 ช่องของแบบแรกรับ: เลือก 1 ข้อ · ติ๊กหลายข้อ · สัญญาณชีพมีหน่วย · BMI คำนวณให้ · ตาราง GCS */
function AdmInput({ f, d, set }: { f: AdmField; d: Record<string, string>; set: (p: Record<string, string>) => void }) {
  const v = d[f.key] ?? "";
  if (f.gcs) return (
    <div className="md:col-span-2 space-y-3">
      <p className="text-sm font-medium text-gold-800">{f.label}</p>
      {/* ช่องติ๊กคะแนน: แต่ละหมวดติ๊กได้ 1 ข้อ (ติ๊กข้อใหม่ = เปลี่ยน · ติ๊กซ้ำ = เอาออก) · คะแนนที่เลือกขึ้นที่หัวกล่อง */}
      <div className="grid gap-3 md:grid-cols-3">{GCS.map((g) => (
        <div key={g.key} className={`rounded-xl border bg-white p-3 ${d[g.key] ? "border-gold-500" : "border-cream-300"}`} role="radiogroup" aria-label={g.label}>
          <p className="mb-1.5 flex items-center justify-between text-sm font-semibold text-gold-900"><span>{g.label}</span>
            <span className={`rounded-md px-2 py-0.5 tabular-nums ${d[g.key] ? "bg-gold-700 text-white" : "bg-cream-100 text-gold-400"}`}>{d[g.key] || "–"}</span></p>
          {g.items.map(([n, t]) => { const on = d[g.key] === String(n); return (
            <button key={n} type="button" role="radio" aria-checked={on} onClick={() => set({ [g.key]: on ? "" : String(n) })}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition ${on ? "bg-cream-100 font-medium text-gold-900" : "text-gold-800 hover:bg-cream-50"}`}>
              <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-[13px] leading-none ${on ? "border-gold-700 bg-gold-700 text-white" : "border-gold-300 bg-white"}`}>{on ? "✓" : ""}</span>
              <span className="flex-1">{t}</span><b className="tabular-nums">{n}</b></button>); })}
        </div>))}</div>
      <p className="text-sm text-gold-700">คะแนนรวม: <b className="text-gold-900">{gcsText(d) || "ยังไม่ได้ประเมิน"}</b></p>
    </div>);
  if (f.grid) { const g = f.grid, cols = g.cols ?? [["", "ผล"]], t = g.total ? gridTotal(f, d) : null; return (
    <div className="md:col-span-2">
      {/* ตารางรายแถว: ขวา/ซ้าย (Motor power · Brunnstrom · BBK · JPS) หรือคอลัมน์เดียว (Balance · Barthel รวมคะแนนให้) */}
      <p className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-sm font-medium text-gold-800"><span>{f.label}</span>
        {g.total ? <span className="text-gold-700">คะแนนรวม <b className="text-gold-900 tabular-nums">{t ?? "–"}/{g.total}</b></span> : null}</p>
      <div className="overflow-x-auto rounded-xl border border-cream-300 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-cream-50 text-xs text-gold-600"><tr><th className="px-3 py-2 text-left font-medium">รายการ</th>{cols.map(([c, l]) => <th key={c} className="w-28 px-2 py-2 text-left font-medium md:w-36">{l}</th>)}</tr></thead>
          <tbody className="divide-y divide-cream-200">{g.rows.map(([r, label, ro]) => (
            <tr key={r}><td className="px-3 py-1.5 text-gold-900">{label}</td>{cols.map(([c, cl]) => {
              const k = c ? `${f.key}_${r}_${c}` : `${f.key}_${r}`, opts = ro ?? g.opts, x = d[k] ?? "";
              return <td key={c} className="px-2 py-1.5">{opts
                ? <div className="flex items-center gap-1.5"><select aria-label={`${label} ${cl}`} value={x} onChange={(e) => set({ [k]: e.target.value })} className="!min-h-[40px] !py-1.5 !pl-3">
                    <option value="">–</option>{opts.map((o) => <option key={o}>{o}</option>)}</select>{ro && <span className="shrink-0 text-xs text-gold-500">/{ro[ro.length - 1]}</span>}</div>
                : <input aria-label={`${label} ${cl}`} value={x} onChange={(e) => set({ [k]: e.target.value })} className="!min-h-[40px] !px-3 !py-1.5" placeholder="เช่น intact" />}</td>;
            })}</tr>))}</tbody>
        </table>
      </div>
    </div>); }
  if (f.radio) return (
    <Field label={f.label} className="md:col-span-2">
      {/* ปุ่มใหญ่เลือก 1 ข้อ (กดซ้ำ = เอาออก) */}
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={f.label}>{f.radio.map((o) => { const x = v === o; return (
        <button key={o} type="button" role="radio" aria-checked={x} onClick={() => set({ [f.key]: x ? "" : o })}
          className={`flex min-h-[46px] items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition ${x ? "border-gold-700 bg-cream-100" : "border-cream-300 bg-white hover:border-gold-300"}`}>
          <span aria-hidden className={`h-5 w-5 shrink-0 rounded-full border-2 ${x ? "border-gold-700 bg-gold-700 shadow-[inset_0_0_0_3px_#fff]" : "border-gold-300 bg-white"}`} />
          <span className={`text-sm ${x ? "font-semibold text-gold-900" : "text-gold-800"}`}>{o}</span></button>); })}</div>
    </Field>);
  if (f.detail && f.options) { const on = admDetailOn(f, d); return (
    <Field label={f.label} className={on ? "md:col-span-2" : ""}>
      {/* เลือก "มี" (หรือค่าที่ต้องระบุ) → ช่องระบุต่อท้ายในแถวเดียวกัน เก็บที่ key_detail */}
      <div className={on ? "grid gap-2 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]" : ""}>
        <select value={v} onChange={(e) => set({ [f.key]: e.target.value })}><option value="">-- เลือก --</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
        {on && <input value={d[`${f.key}_detail`] ?? ""} placeholder="ระบุ" aria-label={`${f.label} ระบุ`} onChange={(e) => set({ [`${f.key}_detail`]: e.target.value })} />}
      </div>
    </Field>); }
  if (f.multi) { const on = v ? v.split(", ") : []; return (
    <Field label={f.label} className="md:col-span-2">
      {/* ช่องติ๊กเรียงเป็นตาราง (มือถือ 2 คอลัมน์ · คอม 4) ความกว้างเท่ากัน · ตัวย่อมีคำไทยกำกับ · "ไม่มี" ติ๊กแล้วล้างข้ออื่น */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">{f.multi.map((o) => { const x = on.includes(o); return (
        <button key={o} type="button" role="checkbox" aria-checked={x} onClick={() => set({ [f.key]: (x ? on.filter((y) => y !== o) : NONE.includes(o) ? [o] : [...on.filter((y) => !NONE.includes(y)), o]).filter((y) => f.multi!.includes(y)).sort((a, b) => f.multi!.indexOf(a) - f.multi!.indexOf(b)).join(", ") })}
          className={`flex min-h-[46px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition ${x ? "border-gold-700 bg-cream-100" : "border-cream-300 bg-white hover:border-gold-300"}`}>
          <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-[13px] leading-none ${x ? "border-gold-700 bg-gold-700 text-white" : "border-gold-300 bg-white"}`}>{x ? "✓" : ""}</span>
          <span className="min-w-0 leading-tight"><span className={`block text-sm ${x ? "font-semibold text-gold-900" : "text-gold-800"}`}>{o}</span>{MULTI_TH[o] && <span className="block text-[11.5px] text-gold-500">{MULTI_TH[o]}</span>}</span></button>); })}</div>
    </Field>); }
  if (f.calc) return <Field label={f.label}><input value={bmiText(d.vs_bw, d.vs_ht)} readOnly placeholder="คำนวณจากน้ำหนักและส่วนสูง" className="bg-cream-50" /></Field>;
  return (
    <Field label={f.unit ? `${f.label} (${f.unit})` : f.label} className={f.area ? "md:col-span-2" : ""}>
      {f.options ? <select value={v} onChange={(e) => set({ [f.key]: e.target.value })}><option value="">-- เลือก --</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
        : f.area ? <textarea rows={3} value={v} placeholder={f.placeholder} onChange={(e) => set({ [f.key]: e.target.value })} />
        : <input value={v} placeholder={f.placeholder} inputMode={f.small && f.key !== "vs_bp" ? "decimal" : undefined} onChange={(e) => set({ [f.key]: e.target.value })} />}
    </Field>);
}

/** ปัญหาที่พบ (Functional Assessment 7 ช่องเดิม) เป็นช่องติ๊กเดียว: ติ๊ก = "มี" · ไม่ติ๊ก = ว่าง · ติ๊กแล้วมีช่องระบุ (key_detail) */
function FaPick({ d, set }: { d: Record<string, string>; set: (p: Record<string, string>) => void }) {
  const on = FA_KEYS.filter(([k]) => d[k] === "มี");
  return (
    <Field label="ปัญหาที่พบ (ติ๊กเฉพาะที่มี)" className="md:col-span-2">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">{FA_KEYS.map(([k, t]) => { const x = d[k] === "มี"; return (
        <button key={k} type="button" role="checkbox" aria-checked={x} onClick={() => set({ [k]: x ? "" : "มี" })}
          className={`flex min-h-[46px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition ${x ? "border-gold-700 bg-cream-100" : "border-cream-300 bg-white hover:border-gold-300"}`}>
          <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-[13px] leading-none ${x ? "border-gold-700 bg-gold-700 text-white" : "border-gold-300 bg-white"}`}>{x ? "✓" : ""}</span>
          <span className={`text-sm ${x ? "font-semibold text-gold-900" : "text-gold-800"}`}>{t}</span></button>); })}</div>
      {on.length > 0 && <div className="mt-2 grid gap-2 sm:grid-cols-2">{on.map(([k, t]) => (
        <input key={k} value={d[`${k}_detail`] ?? ""} placeholder={`${t} · ระบุ (ถ้ามี)`} aria-label={`${t} ระบุ`} onChange={(e) => set({ [`${k}_detail`]: e.target.value })} />))}</div>}
    </Field>
  );
}

/** ข้อมูลที่ระบบเติมให้ (สัญญา คอร์สทีมฟื้นฟู สัญญาณชีพแรกรับ) · ไม่ต้องกรอกซ้ำ */
function AutoBox({ rows }: { rows: [label: string, value: string, from: string][] }) {
  if (!rows.length) return null;
  return (
    <div className="rounded-xl bg-emerald-50 px-4 py-3">
      <p className="text-xs font-semibold text-emerald-800">ระบบเติมให้ · ไม่ต้องกรอก</p>
      <dl className="mt-1 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{rows.map(([l, v, f]) => (
        <div key={l}><dt className="text-xs text-emerald-900/70">{l} · จาก{f}</dt><dd className="text-gold-900">{v}</dd></div>))}</dl>
    </div>
  );
}

/** รอบการวัดตอนเปิดฟอร์ม: can = ตั้งรอบได้ (lib/perms canVitalPlan) · custom = มีคนตั้งไว้แล้ว */
type PlanNow = { can: boolean; custom: boolean; by: string | null; plan: VitalPlan };
/**
 * บันทึกแรกรับ 2 แท็บ (18 ธ.ค. 2569 · lib/clinic ADM_PARTS): แรกรับพยาบาล (พยาบาล) · Admission แพทย์ (พยาบาลและทีมฟื้นฟู)
 *  หน้าดู = กล่องตามหมวด เฉพาะช่องที่กรอกแล้ว · กดบันทึก/แก้ไข = หน้าต่างกรอกทีละหมวด (ถัดไป/ก่อนหน้า · กดชื่อหมวดข้ามได้ · บันทึกได้ทุกหมวด)
 *  แต่ละแท็บส่งเฉพาะช่องของตัวเอง ฐานข้อมูลรวมกับของอีกแท็บ · ช่องที่อยู่ทั้ง 2 แท็บเป็นช่องเดียวกัน
 */
function Admission({ id, c, reload, autoEdit, onAutoDone }: P & { autoEdit?: boolean; onAutoDone?: () => void }) {
  const { toast } = useApp();
  const { user } = useSession();
  const canPart = (p: AdmPart) => (p === "nur" ? canNurseNote(user) : canAdmission(user));
  const [part, setPart] = useState<AdmPart>(() => (canNurseNote(user) || !can(user, "physio.record") ? "nur" : "doc"));
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [step, setStep] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  // รอบการวัด (หมวดสัญญาณชีพของแรกรับพยาบาล): ค่าที่กดเลือกเอง > รอบที่ตั้งไว้แล้ว > รอบแนะนำจากข้อมูลในฟอร์ม (lib/vitalPlan suggestPlan)
  const [vp, setVp] = useState<PlanNow | null>(null);
  const [picked, setPicked] = useState<Partial<VitalPlan>>({});
  const [saving, setSaving] = useState(false);
  const data = c.admission?.data ?? {};
  const PT = ADM_PARTS[part], S = PT.steps, info = admPartInfo(c.admission, part);
  // ช่องแพ้ยา/แพ้อาหารที่ยังว่าง เติมจากสัญญาให้ก่อน (แก้ได้)
  const ca = c.contractAllergy, ok = (v?: string | null) => !!v && v.trim() !== "" && v.trim() !== "-";
  const fromContract: Record<string, string> = { ...(ok(ca?.drug_allergy) ? { allergy_drug: ca!.drug_allergy! } : {}), ...(ok(ca?.food_allergy) ? { allergy_food: ca!.food_allergy! } : {}),
    ...(ok(ca?.regular_meds) ? { reg_meds: "มี", reg_meds_detail: ca!.regular_meds! } : {}) };
  // โรคประจำตัวในทะเบียน + ยาประจำที่แจ้งตอนเปิดสัญญา ใช้หารอบแนะนำ (เช่น ยาเบาหวาน → DTX)
  const extra = [c.chronic, ca?.regular_meds].filter((x) => ok(x)).join(" ");
  // ข้อมูลจากที่อื่น: สัญญา (โรงพยาบาลประจำ ผู้ติดต่อฉุกเฉิน) · คอร์สทีมฟื้นฟูที่ยังใช้อยู่ · สัญญาณชีพแรกรับ
  const contact = ok(ca?.employer_name) ? `${ca!.employer_name}${ok(ca?.relationship) ? ` (${ca!.relationship})` : ""}${ok(ca?.employer_phone) ? ` · ${ca!.employer_phone}` : ""}` : "";
  const team = [...new Set(c.courses.filter((x) => x.status !== "ปิดคอร์ส" && x.therapist_name).map((x) => x.therapist_name!))].join(" · ");
  const autoRows = (s: AdmStep, d: Record<string, string>): [string, string, string][] => {
    if (s.auto === "contract") return [...(ok(ca?.hospital) ? [["โรงพยาบาลประจำ", ca!.hospital!, "สัญญา"] as [string, string, string]] : []), ...(contact ? [["ผู้ติดต่อฉุกเฉิน", contact, "สัญญา"] as [string, string, string]] : [])];
    if (s.auto === "team") return team ? [["ทีมฟื้นฟูที่ดูแล", team, "คอร์สทีมฟื้นฟู"]] : [];
    if (s.auto === "vitals") {
      const v = [d.vs_bp && `BP ${d.vs_bp}`, d.vs_p && `P ${d.vs_p}`, d.vs_r && `R ${d.vs_r}`, d.vs_t && `T ${d.vs_t}`, d.vs_o2 && `O₂ ${d.vs_o2}%`, (d.vs_bmi || bmiText(d.vs_bw, d.vs_ht)) && `BMI ${d.vs_bmi || bmiText(d.vs_bw, d.vs_ht)}`].filter(Boolean).join(" · ");
      return v ? [["สัญญาณชีพแรกรับ", v, "แรกรับพยาบาล"]] : [];
    }
    return [];
  };
  const open = (p: AdmPart) => {
    // โรคประจำตัวในทะเบียน (ยังไม่เคยกรอกในแบบประเมิน) → เติมช่องโรคประจำตัวอื่น ๆ ให้ก่อน
    const chronic: Record<string, string> = !data.chronic_list && !data.chronic_other && ok(c.chronic) ? { chronic_list: CHRONIC_OTHER, chronic_other: c.chronic! } : {};
    const d0: Record<string, string> = { ...ADM_DEFAULTS, ...fromContract, ...chronic, ...data };
    // แบบเก่ามีโรคประจำตัวอื่น ๆ แต่ยังไม่ได้ติ๊ก "อื่น ๆ" → ติ๊กให้ ช่องกรอกจะได้แสดง
    if ((d0.chronic_other ?? "").trim() && !(d0.chronic_list ?? "").split(", ").includes(CHRONIC_OTHER)) d0.chronic_list = [...(d0.chronic_list ? d0.chronic_list.split(", ").filter((x) => x !== "ไม่มี") : []), CHRONIC_OTHER].join(", ");
    setPart(p); setStep(0); setEdit(d0); setPicked({}); setVp(null);
    if (p === "nur") fetchVitalDue({ id }).then((d) => { const r = d.items[0]; setVp(r ? { can: d.canEdit, custom: !!r.custom, by: r.by ?? null, plan: r.plan } : null); }).catch(() => setVp(null));
  };
  useEffect(() => { if (autoEdit) { open("nur"); onAutoDone?.(); } }, [autoEdit]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { top.current?.closest(".modal-body")?.scrollTo(0, 0); }, [step]);
  const sug = edit ? suggestPlan(edit, extra) : null;
  const planOfK = (k: VitalKey): PresetKey => picked[k] ?? (vp?.custom ? vp.plan[k] : sug?.plan[k] ?? vp?.plan[k] ?? "off");
  const save = async () => {
    if (!edit || saving) return;
    setSaving(true);
    try {
      // ช่องที่ซ่อนอยู่ (เงื่อนไขแสดงไม่ตรง · ไม่ได้เลือกค่าที่ต้องระบุ) = ล้างค่า · ส่งเฉพาะช่องของแท็บนี้
      const full: Record<string, string> = { ...edit, vs_bmi: bmiText(edit.vs_bw, edit.vs_ht) || edit.vs_bmi || "",
        ...Object.fromEntries(ADMISSION_FIELDS.filter((f) => !admShown(f, edit)).map((f) => [f.key, ""])),
        ...Object.fromEntries(ADMISSION_FIELDS.filter((f) => f.detail && !admDetailOn(f, edit)).map((f) => [`${f.key}_detail`, ""])) };
      await clinic({ op: "admission", residentId: id, part, data: Object.fromEntries(partKeys(part).map((k) => [k, full[k] ?? ""])) });
      let plan = "";
      if (part === "nur" && vp?.can) {
        const next = Object.fromEntries(VITAL_ITEMS.map(({ k }) => [k, planOfK(k)])) as VitalPlan;
        // ยังไม่เคยตั้ง = บันทึกเสมอ (ถือว่ายืนยันแล้ว) · ตั้งไว้แล้ว = บันทึกเฉพาะเมื่อเปลี่ยน
        if (!vp.custom || VITAL_ITEMS.some(({ k }) => next[k] !== vp.plan[k])) {
          try { await saveVitalPlan(id, next); plan = " และรอบการวัด"; notifyVitalDue(); }
          catch (e) { toast(`บันทึก${PT.label}แล้ว แต่ตั้งรอบการวัดไม่สำเร็จ · ${(e as Error).message} · ตั้งใหม่ได้ที่แท็บสัญญาณชีพ`); setEdit(null); reload(); notifyIntake(); return; }
        }
      }
      toast(`บันทึก${PT.label}${plan}แล้ว`);
      setEdit(null); reload(); if (part === "nur") notifyIntake();
    } catch (e) { toast((e as Error).message); }
    finally { setSaving(false); }
  };
  const planBox = vp && (vp.can ? (
    <fieldset className="space-y-2 rounded-2xl border border-cream-300 bg-cream-50 p-4">
      <legend className="px-1 text-sm font-semibold text-gold-800">รอบการวัด</legend>
      <p className="text-xs text-gold-500">{vp.custom ? `ใช้รอบที่ตั้งไว้แล้ว (ตั้งโดย ${vp.by ?? "-"}) · กดเปลี่ยนได้` : "ระบบเลือกรอบแนะนำจากข้อมูลแรกรับไว้ให้ · ตรวจแล้วกดเปลี่ยนได้ · นับรอบจากครั้งล่าสุดที่บันทึกจริง"}</p>
      <ul className="divide-y divide-cream-200">{VITAL_ITEMS.map((it) => {
        const cur = planOfK(it.k), why = !vp.custom && !picked[it.k] ? sug?.why[it.k] : undefined;
        return <li key={it.k} className="grid gap-2 py-2.5 md:grid-cols-[150px_minmax(0,1fr)] md:items-start">
          <span><b className="block text-sm text-gold-900">{it.label}</b><small className="text-xs text-gold-500">{it.sub}</small></span>
          <div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={`รอบการวัด ${it.label}`}>{VITAL_PRESETS.map((p) => (
              <button key={p.k} type="button" aria-pressed={cur === p.k} onClick={() => setPicked({ ...picked, [it.k]: p.k })}
                className={`rounded-full border px-2.5 py-1 text-xs transition ${cur === p.k ? "border-gold-700 bg-gold-700 font-medium text-white" : "border-cream-300 bg-white text-gold-700 hover:border-gold-300"}`}>{p.label}</button>
            ))}</div>
            {why && <p className="mt-1 text-xs font-medium text-sky-700">แนะนำ · {why}</p>}
          </div>
        </li>;
      })}</ul>
    </fieldset>
  ) : <p className="rounded-xl bg-cream-50 px-4 py-2.5 text-sm text-gold-600">รอบการวัด: บัญชีนี้ดูได้อย่างเดียว · พยาบาลที่มีสิทธิ์ตั้งรอบหรือหัวหน้าพยาบาลตั้งได้ที่แท็บสัญญาณชีพ</p>);
  /** ช่องที่แสดงในหน้าต่างกรอก (ช่องสัญญาณชีพเรียง 4 คอลัมน์) */
  const inputs = (ks: string[], d: Record<string, string>) => {
    const fs = ks.map(admField).filter((f): f is AdmField => !!f && admShown(f, d));
    const sm = fs.filter((f) => f.small), rest = fs.filter((f) => !f.small), set = (p: Record<string, string>) => setEdit({ ...d, ...p });
    return <>{sm.length > 0 && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{sm.map((f) => <AdmInput key={f.key} f={f} d={d} set={set} />)}</div>}
      {rest.length > 0 && <div className="form-grid">{rest.map((f) => <AdmInput key={f.key} f={f} d={d} set={set} />)}</div>}</>;
  };
  const filledOf = (ks: string[], d: Record<string, string>) => ks.some((k) => { const f = admField(k); return !!f && !!admValue(f, d); });
  /** ตรวจร่างกาย: กด "มีผิดปกติ" (หรือแบบเก่าที่กรอกไว้แล้ว) จึงแสดง HEENT Heart Lung · ระบบประสาท: "ไม่มีปัญหา" = ซ่อนตาราง */
  const showAbn = (s: AdmStep, d: Record<string, string>) => !!s.abn && (d.pe_quick === "มีผิดปกติ" || (!d.pe_quick && filledOf(s.abn, d)));
  const showNeuro = (s: AdmStep, d: Record<string, string>) => !!s.neuro && d.neuro_on !== "ไม่มีปัญหา";
  const stepBody = (s: AdmStep, d: Record<string, string>) => {
    const moreN = (s.more ?? []).map(admField).filter((f) => !!f && admShown(f, d) && !f.showIf).length;
    return <div className="space-y-5">
      <AutoBox rows={autoRows(s, d)} />
      {inputs(s.core, d)}
      {s.fa && <div className="form-grid"><FaPick d={d} set={(p) => setEdit({ ...d, ...p })} /></div>}
      {showAbn(s, d) && inputs(s.abn!, d)}
      {s.neuro && (showNeuro(s, d) ? inputs(s.neuro, d) : <p className="text-sm text-gold-500">ไม่มีปัญหาระบบประสาท · กด “ถัดไป” ได้เลย</p>)}
      {s.plan && planBox}
      {moreN > 0 && <details key={`${part}${step}`} ref={(el) => { if (el && !el.dataset.init) { el.dataset.init = "1"; el.open = filledOf(s.more!, d); } }} className="rounded-xl border border-dashed border-cream-300">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-gold-700">รายละเอียดเพิ่ม (ไม่บังคับ) · {moreN} ช่อง</summary>
        <div className="space-y-5 px-4 pb-4">{inputs(s.more!, d)}</div>
      </details>}
    </div>;
  };
  // หน้าดู: กล่องตามหมวดของแท็บ เฉพาะช่องที่กรอกแล้ว
  const boxes = S.map((s) => {
    const ks = [...s.core, ...(s.fa ? FA_KEYS.map(([k]) => k) : []), ...(s.abn ?? []), ...(s.neuro ?? []), ...(s.more ?? [])].filter((k) => k !== "neuro_on" || data.neuro_on === "ไม่มีปัญหา");
    const items = ks.map(admField).filter((f): f is AdmField => !!f && !!admValue(f, data));
    const auto = info ? autoRows(s, data) : [];
    const small = items.length > 0 && items.every((f) => f.small);
    return items.length || auto.length ? <section key={s.t} className="profile-box"><h4>{s.t}</h4>
      <dl className={`grid gap-x-6 gap-y-1.5 text-sm ${small ? "grid-cols-2 sm:grid-cols-4" : "sm:grid-cols-2"}`}>
        {auto.map(([l, v, f]) => <div key={l}><dt className="text-xs text-gold-500">{l} <span className="rounded bg-emerald-50 px-1.5 text-[11px] text-emerald-800">จาก{f}</span></dt><dd className="text-gold-900">{v}</dd></div>)}
        {items.map((f) => <div key={f.key} className={f.area || f.multi || f.gcs || f.grid ? "sm:col-span-2" : ""}><dt className="text-xs text-gold-500">{f.label}</dt><dd className="whitespace-pre-line text-gold-900">{admValue(f, data)}</dd></div>)}
      </dl></section> : null;
  });
  const last = step === S.length - 1, cur = S[step];
  return (
    <div className="space-y-4">
      <div className="segmented-tabs" role="tablist" aria-label="บันทึกแรกรับ">{(["nur", "doc"] as AdmPart[]).map((p) => { const done = !!admPartInfo(c.admission, p); return (
        <button key={p} type="button" role="tab" aria-selected={part === p} className={`flex-1 ${part === p ? "is-selected" : ""}`} onClick={() => setPart(p)}>
          <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-full ${done ? "bg-emerald-500" : "bg-amber-400"}`} />{ADM_PARTS[p].label}<span className="sr-only">{done ? " · บันทึกแล้ว" : " · ยังไม่บันทึก"}</span></button>); })}</div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gold-600">{info ? `บันทึกล่าสุดโดย ${info.by} · ${info.at}` : `ยังไม่ได้บันทึก${PT.label}`}</p>
        {canPart(part) ? <button className="btn-primary !py-2" onClick={() => open(part)}><Icon name={info ? "doc" : "plus"} className="h-4 w-4" /> {info ? "แก้ไข" : "บันทึก"}{PT.label}</button>
          : <span className="rounded-full bg-cream-100 px-3 py-1 text-xs font-semibold text-gold-700">บันทึกและแก้ไขได้เฉพาะ{PT.who}</span>}
      </div>
      {boxes}
      <Modal open={!!edit} wide title={`${PT.label} · หมวด ${step + 1}/${S.length} ${cur?.t ?? ""}`} onClose={() => setEdit(null)}
        footer={<>
          <button className="btn-soft mr-auto" onClick={() => setEdit(null)}>ยกเลิก</button>
          {step > 0 && <button className="btn-soft" onClick={() => setStep(step - 1)}>‹ ก่อนหน้า</button>}
          {!last && <button className="btn-soft" disabled={saving} onClick={save}>{saving ? "กำลังบันทึก…" : "บันทึก"}</button>}
          {last ? <button className="btn-primary" disabled={saving} onClick={save}>{saving ? "กำลังบันทึก…" : part === "nur" && vp?.can ? "บันทึกและตั้งรอบการวัด" : "บันทึก"}</button>
            : <button className="btn-primary" onClick={() => setStep(step + 1)}>ถัดไป ›</button>}
        </>}>
        {edit && <div ref={top} className="space-y-5">
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="หมวด">{S.map((s, j) => (
            <button key={s.t} type="button" role="tab" aria-selected={j === step} onClick={() => setStep(j)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-sm transition ${j === step ? "border-gold-700 bg-cream-100 font-semibold text-gold-900" : "border-cream-300 bg-white text-gold-600 hover:border-gold-300"}`}>
              <span className={`grid h-6 w-6 place-items-center rounded-full text-xs ${j === step ? "bg-gold-700 text-white" : j < step ? "bg-emerald-600 text-white" : "bg-cream-100 text-gold-600"}`}>{j < step ? "✓" : j + 1}</span>{s.t}</button>))}</div>
          {cur && stepBody(cur, edit)}
        </div>}
      </Modal>
    </div>
  );
}

/* ---------- บันทึกผู้ช่วยพยาบาล (โน้ตรายเวร แบบเดียวกับ Nurse Note) ---------- */
function Aide({ id, c, reload, needIntake, onIntake }: P & { needIntake?: boolean; onIntake?: () => void }) {
  const { toast, confirm } = useApp();
  const { user } = useSession();
  const [an, setAn] = useState({ shift: "", body: "" });
  const autoShift = useShiftNow(), anShift = an.shift || autoShift;
  const aide = c.notes.filter((n) => n.kind === "aide");
  const mine = (n: Note) => n.author === user?.name || can(user, "residents");
  const del = (n: Note) => confirm({ title: "ลบบันทึกผู้ช่วยพยาบาล", message: `ต้องการลบบันทึกผู้ช่วยพยาบาลที่บันทึกเมื่อ ${n.at} ใช่หรือไม่`, danger: true, okLabel: "ลบ",
    onOk: () => run(toast, { op: "note_delete", id: n.id }, `ลบบันทึกผู้ช่วยพยาบาลแล้ว · ${n.at}`, reload) });
  return (
    <section className="space-y-3">
      <h4 className="profile-sub">บันทึกผู้ช่วยพยาบาล</h4>
      {needIntake ? <IntakeFirst onIntake={onIntake} what="บันทึกผู้ช่วยพยาบาล" /> : <div className="grid gap-2 sm:grid-cols-[210px_1fr_auto] sm:items-end">
        <ShiftPick value={anShift} auto={!an.shift} onChange={(shift) => setAn({ ...an, shift })} />
        <textarea rows={2} value={an.body} onChange={(e) => setAn({ ...an, body: e.target.value })} placeholder="สิ่งที่ทำและสังเกตเห็น เช่น อาบน้ำ เปลี่ยนผ้าอ้อม พลิกตัว ทานอาหารได้หมด ปัสสาวะ/อุจจาระ" aria-label="บันทึกผู้ช่วยพยาบาล" />
        <button className="btn-primary !py-2" onClick={() => an.body.trim() ? run(toast, { op: "note", residentId: id, kind: "aide", title: anShift, body: an.body }, `บันทึกผู้ช่วยพยาบาลแล้ว · ${anShift}`, () => { setAn({ shift: "", body: "" }); reload(); }) : toast("กรุณาพิมพ์บันทึก")}>บันทึก</button>
      </div>}
      <DataTable search={false} columns={["วันเวลา", "เวร", "บันทึก", "ผู้บันทึก"]} empty="ยังไม่มีบันทึกผู้ช่วยพยาบาล"
        rows={aide.map((n) => [n.at, n.title ?? "-", n.body ?? "-", byWho(n)])}
        actions={[{ label: "ลบ", danger: true, hidden: (i) => !mine(aide[i]), onClick: (i) => del(aide[i]) }]} />
    </section>
  );
}

/* ---------- Nurse Note · Problem list · ฉีดอินซูลิน ---------- */
/** onAide = ไปหน้าบันทึกผู้ช่วยพยาบาล (คนที่ไม่มีสิทธิ์เขียนบันทึกพยาบาล) */
function Nursing({ id, c, reload, onAide, needIntake, onIntake }: P & { onAide?: () => void; needIntake?: boolean; onIntake?: () => void }) {
  const { toast, confirm } = useApp();
  const { user } = useSession();
  // ผู้ช่วยพยาบาล (ไม่มีสิทธิ์ เขียนบันทึกพยาบาล): Nurse Note และ Problem list ดูได้อย่างเดียว · ฉีดอินซูลินบันทึกได้ (เป็นการให้ยา)
  // รับเข้าใหม่ยังไม่บันทึกแรกรับ = เขียน Nurse Note / Problem list ไม่ได้ (บันทึกแรกรับก่อน)
  const write = canNurseNote(user) && !needIntake;
  const [nn, setNn] = useState({ shift: "", body: "" });
  const autoShift = useShiftNow(), nnShift = nn.shift || autoShift;
  const [pb, setPb] = useState({ title: "", body: "" });
  // ตำแหน่งฉีด: ไม่เลือกไว้ให้ (เดิมเริ่มที่หน้าท้อง ไม่แตะ = บันทึกเป็นหน้าท้อง) ต้องเลือกเอง · บอกตำแหน่งครั้งก่อนให้หมุนเวียน
  const [ins, setIns] = useState({ drug: "", dose: "", site: "", dtx: "", body: "" });
  const notes = c.notes.filter((n) => n.kind === "nurse");
  const problems = c.notes.filter((n) => n.kind === "problem");
  const insulin = c.notes.filter((n) => n.kind === "insulin");
  const lastIns = insulin[0]; // เรียงใหม่ → เก่า
  const del = (n: Note, label: string) => confirm({ title: `ลบ${label}`, message: `ต้องการลบ${label}ที่บันทึกเมื่อ ${n.at} ใช่หรือไม่`, danger: true, okLabel: "ลบ",
    onOk: () => run(toast, { op: "note_delete", id: n.id }, `ลบ${label}แล้ว · ${n.at}`, reload) });
  const mine = (n: Note) => n.author === user?.name || can(user, "residents");
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h4 className="profile-sub">Nurse Note</h4>
        {needIntake && <IntakeFirst onIntake={onIntake} what="Nurse Note และ Problem list " />}
        {!write && !needIntake && <p className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-900">
          ดูได้อย่างเดียว · บันทึกพยาบาลเขียนได้เฉพาะพยาบาล{onAide && <> · <button type="button" className="font-semibold text-gold-800 underline underline-offset-2" onClick={onAide}>เขียนบันทึกผู้ช่วยพยาบาล ›</button></>}</p>}
        {write && <div className="grid gap-2 sm:grid-cols-[210px_1fr_auto] sm:items-end">
          <ShiftPick value={nnShift} auto={!nn.shift} onChange={(shift) => setNn({ ...nn, shift })} />
          <textarea rows={2} value={nn.body} onChange={(e) => setNn({ ...nn, body: e.target.value })} placeholder="อาการ การดูแลที่ให้ และการตอบสนอง เช่น หลับได้ดี ไม่มีไข้ ทานอาหารได้ครึ่งจาน" aria-label="บันทึกพยาบาล" />
          <button className="btn-primary !py-2" onClick={() => nn.body.trim() ? run(toast, { op: "note", residentId: id, kind: "nurse", title: nn.shift, body: nn.body }, `บันทึก Nurse Note แล้ว · ${nn.shift}`, () => { setNn({ ...nn, body: "" }); reload(); }) : toast("กรุณาพิมพ์บันทึก")}>บันทึก</button>
        </div>}
        <DataTable search={false} columns={["วันเวลา", "เวร", "บันทึก", "ผู้บันทึก"]} empty="ยังไม่มี Nurse Note"
          rows={notes.map((n) => [n.at, n.title ?? "-", n.body ?? "-", byWho(n)])}
          actions={[{ label: "ลบ", danger: true, hidden: (i) => !mine(notes[i]), onClick: (i) => del(notes[i], "Nurse Note") }]} />
      </section>

      <section className="space-y-3">
        <h4 className="profile-sub">Problem list</h4>
        {write && <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input value={pb.title} onChange={(e) => setPb({ ...pb, title: e.target.value })} placeholder="ปัญหา เช่น เสี่ยงต่อการเกิดแผลกดทับ" aria-label="ปัญหา" />
          <input value={pb.body} onChange={(e) => setPb({ ...pb, body: e.target.value })} placeholder="เป้าหมาย / การดูแล เช่น พลิกตัวทุก 2 ชม." aria-label="การดูแล" />
          <button className="btn-primary !py-2" onClick={() => pb.title.trim() ? run(toast, { op: "note", residentId: id, kind: "problem", title: pb.title, body: pb.body, status: "Active" }, `เพิ่มปัญหาแล้ว · ${pb.title}`, () => { setPb({ title: "", body: "" }); reload(); }) : toast("กรุณาระบุปัญหา")}>เพิ่ม</button>
        </div>}
        <DataTable search={false} badgeCols={[3]} columns={["เริ่มเมื่อ", "ปัญหา", "เป้าหมาย / การดูแล", "สถานะ"]} empty="ยังไม่มีปัญหาที่บันทึก"
          rows={problems.map((n) => [n.at, n.title ?? "-", n.body ?? "-", n.status === "Resolved" ? "แก้ไขแล้ว" : "กำลังดูแล"])}
          actions={[
            { label: "ปิดปัญหา", hidden: (i) => !write || problems[i].status === "Resolved", onClick: (i) => run(toast, { op: "note_status", id: problems[i].id, status: "Resolved" }, `ปิดปัญหาแล้ว · ${problems[i].title}`, reload) },
            { label: "เปิดอีกครั้ง", hidden: (i) => !write || problems[i].status !== "Resolved", onClick: (i) => run(toast, { op: "note_status", id: problems[i].id, status: "Active" }, `เปิดปัญหาอีกครั้ง · ${problems[i].title}`, reload) },
            { label: "ลบ", danger: true, hidden: (i) => !mine(problems[i]), onClick: (i) => del(problems[i], "ปัญหา") },
          ]} />
      </section>

      <section className="space-y-3">
        <h4 className="profile-sub">บันทึกฉีดอินซูลิน</h4>
        {/* ทุกช่องมีชื่อกำกับ (มือถือเรียงเป็นแถวเดียว พิมพ์แล้วยังรู้ว่าช่องไหนคืออะไร) · คอม: แถวบน ชนิด/ยูนิต/DTX/หมายเหตุ · แถวล่าง ตำแหน่งฉีด + ปุ่มบันทึก */}
        <div className="grid gap-2 sm:grid-cols-[1.2fr_100px_100px_1fr]">
          <label className="sm:order-1"><span className="note-lb">ชนิดอินซูลิน</span><input value={ins.drug} onChange={(e) => setIns({ ...ins, drug: e.target.value })} placeholder="เช่น RI, NPH" /></label>
          <label className="sm:order-2"><span className="note-lb">ขนาด (ยูนิต)</span><input inputMode="decimal" value={ins.dose} onChange={(e) => setIns({ ...ins, dose: e.target.value })} placeholder="ยูนิต" /></label>
          <div className="ins-site sm:order-5 sm:col-span-3">
            <span className="note-lb">ตำแหน่งฉีด <i className="not-italic text-red-500">*</i>{lastIns?.data.site ? <small> · ครั้งก่อน: {String(lastIns.data.site)} ({lastIns.at})</small> : null}</span>
            <div className="ins-chips" role="radiogroup" aria-label="ตำแหน่งฉีด">{SITES.map((x) => <button type="button" key={x} role="radio" aria-checked={ins.site === x} className={ins.site === x ? "is-on" : ""} onClick={() => setIns({ ...ins, site: x })}>{ins.site === x && <Icon name="check" className="h-3.5 w-3.5" />}{x}</button>)}</div>
          </div>
          <label className="sm:order-3"><span className="note-lb">DTX ก่อนฉีด</span><input inputMode="numeric" value={ins.dtx} onChange={(e) => setIns({ ...ins, dtx: e.target.value })} placeholder="mg/dL" /></label>
          <label className="sm:order-4"><span className="note-lb">หมายเหตุ</span><input value={ins.body} onChange={(e) => setIns({ ...ins, body: e.target.value })} placeholder="ถ้ามี" /></label>
          <button className="btn-primary !py-2 sm:order-6 sm:self-end" onClick={() => !ins.drug.trim() || !(Number(ins.dose) > 0) ? toast("กรุณาระบุชนิดอินซูลินและจำนวนยูนิต") : !ins.site ? toast("กรุณาเลือกตำแหน่งฉีด")
            : run(toast, { op: "note", residentId: id, kind: "insulin", title: `${ins.drug} ${ins.dose} ยูนิต`, body: ins.body, data: { drug: ins.drug, dose: ins.dose, site: ins.site, dtx: ins.dtx } }, `บันทึกฉีดอินซูลินแล้ว · ${ins.drug} ${ins.dose} ยูนิต · ${ins.site}`, () => { setIns({ ...ins, dose: "", site: "", dtx: "", body: "" }); reload(); })}>บันทึก</button>
        </div>
        <DataTable search={false} columns={["วันเวลา", "อินซูลิน", "ตำแหน่ง", "DTX ก่อนฉีด", "หมายเหตุ", "ผู้ฉีด"]} empty="ยังไม่มีบันทึกฉีดอินซูลิน"
          rows={insulin.map((n) => [n.at, n.title ?? "-", String(n.data.site ?? "-"), String(n.data.dtx || "-"), n.body ?? "-", byWho(n)])}
          actions={[{ label: "ลบ", danger: true, hidden: (i) => !mine(insulin[i]), onClick: (i) => del(insulin[i], "บันทึกอินซูลิน") }]} />
      </section>
    </div>
  );
}

/* ---------- ทีมฟื้นฟู (กายภาพบำบัด PT + กิจกรรมบำบัด OT · คอร์สเดียวใช้ร่วมกัน) ---------- */
function Physio({ id, c, reload, name }: P & { name: string }) {
  const { toast } = useApp();
  const { user } = useSession();
  // ขายคอร์ส = ผู้จัดการสาขา ผู้บริหาร ฝ่ายขาย (สิทธิ์ใบแจ้งหนี้และใบเสร็จ) · หัวหน้าพยาบาลดูได้ แต่ไม่ขาย
  const canSell = can(user, "billing");
  const { go } = useApp();
  /** ซื้อคอร์ส · bill = เปิดฟอร์มใบแจ้งหนี้ต่อทันที (ระบบจัดการเท่านั้น ไม่ใช่ KinApp) */
  const buyCourse = async (bill: boolean) => {
    if (!buy) return;
    if (buy.free ? !buy.why.trim() : !(Number(buy.price) > 0)) return toast(buy.free ? "กรุณาระบุเหตุผลที่ให้ฟรี" : "กรุณากรอกราคาคอร์ส");
    const total = Number(buy.total), price = buy.free ? 0 : Number(buy.price) || 0;
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "course", residentId: id, name: buy.name, total, price, freeReason: buy.free ? buy.why : "", priceCode: buy.code || undefined }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) return toast(d.error || "บันทึกคอร์สไม่สำเร็จ");
    setBuy(null); reload();
    if (bill && d.id) { courseHandoff.set({ residentId: id, courseId: d.id, name: buy.name.trim(), total, price }); go("billing"); return; }
    toast(`ซื้อคอร์สแล้ว · ${buy.name} ${buy.total} ครั้ง${buy.free ? " · ฟรี ใช้ได้ทันที" : " · ออกใบแจ้งหนี้ภายหลังได้ที่เมนูใบแจ้งหนี้และใบเสร็จ"}`);
  };
  const inConsole = typeof window !== "undefined" && !window.location.pathname.startsWith("/staff");
  // บันทึกการฟื้นฟูได้เฉพาะสิทธิ์ "บันทึกการฟื้นฟู" (นักบำบัด) · จ่ายเคสได้เฉพาะสิทธิ์ "จ่ายเคสทีมฟื้นฟู"
  const canRecord = can(user, "physio.record"), canAssign = can(user, "physio.assign");
  const [board, setBoard] = useState<PhysioBoard | null>(null);
  const [assign, setAssign] = useState<PhysioCase | null>(null);
  const openAssign = async (courseId: string) => {
    const b: PhysioBoard | null = board ?? await fetch("/api/clinic?op=physio_board", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!b) return toast("โหลดรายชื่อทีมฟื้นฟูไม่สำเร็จ");
    setBoard(b);
    const x = b.cases.find((k) => k.id === courseId);
    x ? setAssign(x) : toast("คอร์สนี้ใช้ครบแล้วหรือยังไม่พร้อมจ่ายเคส");
  };
  const [buy, setBuy] = useState<{ name: string; total: string; price: string; free: boolean; why: string; code?: string } | null>(null);
  usePriceList();
  const ptCourses = physioCourses();
  // คอร์สฟรี: ผู้จัดการสาขา ผู้บริหาร และแคชเชียร์ (ฝ่ายขายกายภาพ)
  const boss = user?.role === "Branch Admin" || user?.role === "Global Admin" || user?.role === "Cashier";
  const { confirm } = useApp();
  /** ใช้คอร์สได้: คอร์สฟรี หรือออกใบแจ้งหนี้แล้ว */
  /** สถานะเงินของคอร์ส (บันทึกการฟื้นฟูได้ทันทีหลังซื้อ ไม่ต้องรอใบแจ้งหนี้) */
  const payText = (k: { price: number; invoice_id: string | null; paid?: boolean }) => (!k.price ? "" : !k.invoice_id ? "แคชเชียร์ยังไม่ได้ออกใบแจ้งหนี้" : k.paid ? "ชำระแล้ว" : "ออกใบแจ้งหนี้แล้ว · รอชำระ");
  /** ฟอร์มบันทึกเดียวกับ KinApp (สัญญาณชีพ · บันทึกการตรวจรักษา · ผลการทำ) · บันทึกจากระบบจัดการไม่บังคับรูป */
  const [recT, setRecT] = useState<RecordTarget | null>(null);
  /** นักบำบัด: บันทึกได้เลย ไม่ต้องเช็คอิน (แนบรูปงานได้ ไม่บังคับ + นาทีที่ทำ) · ผู้จัดการ = ฟอร์มแบบเดิม ไม่มีรูป */
  const directOf = (id: string) => { const k = c.courses.find((x) => x.id === id); return isTherapist(user?.role) ? { direct: { minutes: k?.plan_minutes ?? courseMinutes(k ?? {}) ?? 60 } } : {}; };
  /** คัดลอกบันทึกเดิมเป็นครั้งใหม่ (ยังไม่บันทึก): คอร์สเดิมถ้ายังเหลือครั้ง · หมดแล้ว = คอร์สอื่นที่ยังเหลือ */
  const copyRec = (h: PhysioHistory) => {
    const n = c.notes.find((x) => x.id === h.id);
    const left = (k: { used: number; total: number }) => k.total - k.used > 0;
    const k = c.courses.find((x) => x.id === n?.data.course_id && left(x)) ?? c.courses.find((x) => left(x));
    if (!k) return toast("ไม่มีคอร์สทีมฟื้นฟูที่ยังเหลือครั้ง · ซื้อคอร์สก่อนจึงบันทึกครั้งใหม่ได้");
    setRecT({ courseId: k.id, courseName: k.name, used: k.used, total: k.total, residentName: name, copy: h, ...directOf(k.id) });
  };
  const openRec = (k: { id: string; name: string; used: number; total: number }) => {
    const last = c.notes.find((n) => n.kind === "physio" && n.data.course_id === k.id)?.data ?? {};
    const s = (v: unknown) => (typeof v === "string" ? v : null);
    setRecT({ courseId: k.id, courseName: k.name, used: k.used, total: k.total, residentName: name, last: { cc: s(last.cc), dx: s(last.dx), pain: s(last.pain), mobility: s(last.mobility) }, ...directOf(k.id) });
  };
  /** ต่ออายุคอร์ส (ผู้จัดการสาขา/ผู้บริหาร) · เลือกวันที่ใช้ได้ถึงใหม่ + เหตุผล */
  const canExtend = user?.role === "Branch Admin" || user?.role === "Global Admin";
  const [extT, setExtT] = useState<{ id: string; name: string; from: string; until: string; why: string; busy?: boolean } | null>(null);
  const plusMonths = (iso: string, m: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };
  const todayIso = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const extend = async () => {
    if (!extT || extT.busy) return;
    if (!extT.why.trim()) return toast("กรุณาใส่เหตุผลที่ต่ออายุ");
    if (!extT.until || extT.until < todayIso) return toast("วันที่ใช้ได้ถึงต้องไม่ก่อนวันนี้");
    setExtT({ ...extT, busy: true });
    try { await clinic({ op: "course_extend", courseId: extT.id, until: extT.until, reason: extT.why.trim() }); toast(`ต่ออายุคอร์สแล้ว · ${extT.name}`); setExtT(null); setBoard(null); reload(); }
    catch (e) { toast((e as Error).message); setExtT((x) => (x ? { ...x, busy: false } : x)); }
  };
  /** ปิดคอร์สที่ใช้ไปแล้วแต่ไม่ทำต่อ (ผู้จัดการสาขา/ผู้บริหาร) */
  /** คอร์สยกมา: ผู้จัดการสาขา ผู้บริหาร แคชเชียร์ และผู้จัดตารางทีมฟื้นฟู · แก้/ลบได้จนกว่าจะบันทึกครั้งแรก */
  const canCarry = boss || canAssign;
  const [carryT, setCarryT] = useState<CarryTarget | null>(null);
  const [closeT, setCloseT] = useState<CloseTarget | null>(null);
  /** ยกเลิกคอร์สที่ออกใบแล้วแต่ยังไม่ใช้ พร้อมยกเลิกใบ (ไม่คิดเงิน) · ผู้มีสิทธิ์ยกเลิกใบแจ้งหนี้ */
  const canVoid = can(user, "invoices.void");
  const [cancelT, setCancelT] = useState<{ id: string; name: string; total: number; at: string; doc: string; mode: "void" | "line"; net: number; after: number; why: string; busy?: boolean } | null>(null);
  const cancelWithBill = async () => {
    if (!cancelT || cancelT.busy) return;
    if (!cancelT.why.trim()) return toast("กรุณาใส่เหตุผลที่ยกเลิก");
    setCancelT({ ...cancelT, busy: true });
    try { await clinic({ op: "course_cancel_bill", courseId: cancelT.id, reason: cancelT.why.trim() }); toast(cancelT.mode === "void" ? `ยกเลิกคอร์สและใบแจ้งหนี้ ${cancelT.doc} แล้ว · ไม่มีค่าใช้จ่าย` : `ยกเลิกคอร์สแล้ว · ใบ ${cancelT.doc} เหลือ ${money(cancelT.after)} บาท`); setCancelT(null); setBoard(null); reload(); }
    catch (e) { toast((e as Error).message); setCancelT((x) => (x ? { ...x, busy: false } : x)); }
  };
  const sessions = c.notes.filter((n) => n.kind === "physio");
  /** ดูบันทึกเฉพาะคอร์ส ("" = ทุกคอร์ส) · ชื่อคอร์สซ้ำกันได้ (ซื้อคอร์สเดิมอีกรอบ) จึงบอกวันที่ซื้อกำกับ */
  const [courseF, setCourseF] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const [dateF, setDateF] = useState<[string, string]>(["", ""]);
  const [fromDate, toDate] = dateF;
  const nOf = (courseId: string, rows = sessions) => rows.filter((n) => n.data.course_id === courseId).length;
  const noCourse = (n: Note) => !n.data.course_id || !c.courses.some((k) => k.id === n.data.course_id);
  const hasNoCourse = sessions.some(noCourse);
  // บันทึกเก่าที่ไม่มีวันที่ทำ ให้เทียบวันที่บันทึก พ.ศ.
  const dated = fromDate ? sessions.filter(({ data, at }) => {
    const [day, month, year] = at.slice(0, 10).split("/");
    const date = typeof data.when === "string" && data.when
      ? data.when.slice(0, 10)
      : [Number(year) - 543, month, day].join("-");
    return date >= fromDate && date <= toDate;
  }) : sessions;
  const noCourseN = dated.filter(noCourse).length;
  const courseName = (k: { name: string; status?: string | null }) => (k.status === "ปิดคอร์ส" ? closedInfo(k.name)?.base ?? k.name : k.name);
  const shownSessions = !courseF ? dated : courseF === "-" ? dated.filter(noCourse) : dated.filter((n) => n.data.course_id === courseF);
  const viewCourse = (courseId: string) => { setDateF(["", ""]); setCourseF(courseId); requestAnimationFrame(() => listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  /** บันทึก (clinical_notes) + การเช็คอิน → รูปแบบเดียวกับประวัติ (การ์ด) · แก้ได้ถึง = เวลาบันทึก + 7 วัน */
  const toHist = (n: (typeof sessions)[number]): PhysioHistory => {
    const v = c.visits?.find((x) => x.note_id === n.id), d = n.data, s2 = (x: unknown) => (typeof x === "string" && x ? x : null);
    const t = n.at.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/);
    const until = t ? new Date(Date.parse(`${Number(t[3]) - 543}-${t[2]}-${t[1]}T${t[4]}:${t[5]}:00+07:00`) + 7 * 864e5).toISOString() : null;
    return { id: n.id, title: n.title, body: n.body, author: n.author, at: n.at, pain: s2(d.pain), mobility: s2(d.mobility), plan: s2(d.plan),
      activities: Array.isArray(d.activities) ? (d.activities as string[]) : null, visit_id: v?.id ?? null, checkin: v?.checkin ?? null, done: v?.done ?? null,
      minutes: typeof d.minutes_fixed === "number" ? d.minutes_fixed : v?.minutes ?? (typeof d.minutes === "number" ? d.minutes : null), work_n: v?.work_n ?? null,
      disc: toDisc(d.disc), vitals: (d.vitals as PhysioHistory["vitals"]) ?? null, cc: s2(d.cc), pe: s2(d.pe), exam: d.exam && typeof d.exam === "object" ? (d.exam as PhysioHistory["exam"]) : null, dx: s2(d.dx), ix: s2(d.ix), goal: s2(d.goal), when: s2(d.when), an: s2(d.an), edited: s2(d.edited_at), edited_by: s2(d.edited_by), edit_until: until,
      sign: d.sign && typeof d.sign === "object" ? (d.sign as PhysioHistory["sign"]) : null };
  };
  // ทำกายภาพโดยยังไม่มีคอร์ส (หลังซื้อคอร์สล่าสุด) · เตือนให้แจ้งญาติเปิดคอร์ส
  const key = (at: string) => at.replace(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}).*$/, "$3$2$1$4$5"); // "DD/MM/YYYY HH:MM" → เรียงตามเวลาได้
  const lastBuy = c.courses.map((k) => key(k.at)).sort().pop() ?? "";
  const free = sessions.filter((n) => n.data.nocourse && key(n.at) >= lastBuy).length;
  const active = c.courses.some((k) => k.total - k.used > 0);
  const waiting = c.courses.some((k) => k.total - k.used > 0 && k.price > 0 && !k.invoice_id);
  /** ครั้งที่ใช้ของคอร์สแยกตามวิชาชีพ (บันทึกเก่าไม่มีป้าย = PT) · วิชาชีพอื่นนับตามบันทึก ที่เหลือของครั้งที่ใช้ = PT */
  const discN = (courseId: string, used: number) => {
    const xs = sessions.filter((n) => n.data.course_id === courseId);
    const o = Object.fromEntries(DISCS.map((x) => [x, 0])) as Record<Disc, number>;
    let rest = used;
    for (const x of DISCS) if (x !== "PT") { o[x] = Math.min(xs.filter((n) => toDisc(n.data.disc) === x).length, rest); rest -= o[x]; }
    o.PT = rest;
    return DISCS.filter((x) => o[x] > 0).map((x) => [x, o[x]] as const);
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gold-600">ใช้คอร์สทีละครั้งพร้อมบันทึก Progress note · เหลือ 2 ครั้งระบบเตือนให้แจ้งญาติต่อคอร์ส</p>
        <div className="flex flex-wrap gap-2">
          {canCarry && <button type="button" className="btn-soft !py-2" title="คอร์สที่ซื้อและทำไปบ้างแล้วก่อนใช้ระบบ" onClick={() => setCarryT({ residentId: id, residentName: name })}><Icon name="plus" className="h-4 w-4" /> คอร์สยกมา</button>}
          {canSell && <button className="btn-primary !py-2" onClick={() => setBuy({ name: "กายภาพบำบัด (ครั้งละ 60 นาที)", total: "10", price: "", free: false, why: "" })}><Icon name="plus" className="h-4 w-4" /> ซื้อคอร์ส</button>}
        </div>
      </div>
      {free > 0 && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">ทีมฟื้นฟูทำไปแล้ว {free} ครั้งโดยยังไม่มีคอร์ส · แจ้งญาติเปิดคอร์ส · แคชเชียร์กำหนดราคาครั้งที่ทำไปแล้วตอนออกใบแจ้งหนี้</p>}
      {!active && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{waiting ? "คอร์สทีมฟื้นฟูยังไม่ได้ออกใบแจ้งหนี้ · แจ้งแคชเชียร์ออกใบที่เมนูใบแจ้งหนี้และใบเสร็จก่อนจึงจะบันทึกการฟื้นฟูได้" : <>{c.courses.length ? "คอร์สทีมฟื้นฟูใช้ครบแล้ว" : "ยังไม่มีคอร์สทีมฟื้นฟู"} · ต้องมีคอร์สก่อนจึงจะบันทึกการฟื้นฟูได้{canSell ? " · กดปุ่ม ซื้อคอร์ส ด้านบน" : " · แจ้งผู้จัดการสาขาหรือฝ่ายขายให้เปิดคอร์สให้ก่อน"}</>}</p>}
      <div className="grid gap-3 md:grid-cols-2">{c.courses.map((k) => {
        const cl = k.status === "ปิดคอร์ส" ? closedInfo(k.name) : null;
        const left = k.total - k.used, all = cl ? cl.total : k.total || 1, old = (k.carry ?? 0) + (k.from_sheet ?? 0), dn = discN(k.id, k.used - old);
        const life = left > 0 && !cl ? courseLifeText(k) : null, expired = left > 0 && courseExpired(k);
        // แถบสองสี: PT + OT ตามบันทึกจริง · ครั้งที่ใช้ที่ไม่มีบันทึกในหน้านี้ (เกิน 300 รายการ) นับเป็น PT
        return (
          <section key={k.id} className="profile-box">
            <div className="flex items-start justify-between gap-3"><h4 className="!mb-0">{cl ? cl.base : k.name}</h4><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${k.status === "ปิดคอร์ส" ? "bg-red-50 text-red-800" : left <= 0 ? "bg-cream-200 text-gold-600" : expired ? "bg-red-50 text-red-800" : left <= 2 ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}`}>{k.status === "ปิดคอร์ส" ? "ปิดคอร์สแล้ว" : left <= 0 ? "ครบแล้ว" : expired ? "หมดอายุ" : `เหลือ ${left} ครั้ง`}</span></div>
            <p className="mt-1 text-xs text-gold-500">{k.carry != null ? <><b>คอร์สยกมา</b> · ใช้ไปก่อนเข้าระบบ {k.carry} ครั้ง · เพิ่มเมื่อ {k.at} · โดย {(k.created_by ?? "").replace(/^ยกมา \d+ · /, "") || "-"}</> : <>ซื้อเมื่อ {k.at} · โดย {k.created_by ?? "-"}</>}{k.price ? ` · ${money(k.price)} บาท · ${payText(k)}` : ""}</p>
            {life && <p className={`pc-life is-${life.tone}`}><Icon name="clock" className="h-3.5 w-3.5" />{life.text}
              {canExtend && k.expires_on && <button type="button" className="row-action" onClick={() => setExtT({ id: k.id, name: k.name, from: k.expires_on!, until: plusMonths(k.expires_on! < todayIso ? todayIso : k.expires_on!, 1), why: "" })}>ต่ออายุ</button>}</p>}
            <div className="pc-use" role="img" aria-label={`ใช้ไป ${k.used} จาก ${all} ครั้ง${dn.map(([x, n]) => ` · ${DISC_TH[x]} ${n}`).join("")}`}>{!!old && <i className="is-carry" style={{ width: `${Math.round((old / all) * 100)}%` }} />}{dn.map(([x, n]) => <i key={x} className={`is-${x.toLowerCase()}`} style={{ width: `${Math.round((n / all) * 100)}%` }} />)}</div>
            <p className="mt-1 text-xs text-gold-600">ใช้ไป {k.used}/{all} ครั้ง{old ? ` · ก่อนเข้าระบบ ${old}${k.carry == null ? " (ตามชีต)" : ""}` : ""}{dn.length ? <> · {dn.map(([x, n]) => <span key={x} className={`pc-key is-${x.toLowerCase()}`} title={DISC_TH[x]}>{x} {n}</span>)}</> : null}{cl ? ` · ยกเลิก ${cl.total - cl.used} ครั้งที่เหลือ` : ""}</p>
            {cl && <div className="pc-closed">
              <p><b>ปิดคอร์สแล้ว</b>{cl.by ? <> · โดย <b>{cl.by}</b></> : null}</p>
              {cl.when && <p>{cl.when}</p>}
              <p>เหตุผล: {cl.why}</p>
            </div>}
            {left > 0 && <div className="pa-own">
              <span>{k.therapist_name ? <><b>{teamText({ therapist_id: k.therapist_id ?? null, therapist_name: k.therapist_name ?? null, plan_slots: k.plan_slots, plan_days: k.plan_days ?? null, plan_dates: k.plan_dates }, k.team_roles)}</b> · {schedText({ plan_days: k.plan_days ?? null, plan_dates: k.plan_dates })} {k.plan_time}{k.plan_minutes ? ` (${k.plan_minutes} นาที)` : ""}</> : <em>งานของทีมฟื้นฟู</em>}</span>
              {canAssign && <button type="button" className="row-action" onClick={() => openAssign(k.id)}>{k.therapist_name ? "เปลี่ยน" : "จ่ายเคส"}</button>}
            </div>}
            {nOf(k.id) > 0 && <button type="button" className="row-action mt-2 inline-flex items-center gap-1" onClick={() => viewCourse(k.id)}><Icon name="doc" className="h-3.5 w-3.5" /> ดูบันทึกของคอร์สนี้ ({nOf(k.id)} ครั้ง)</button>}
            {left > 0 && k.price > 0 && <p className={`pk-pay mt-2 is-${!k.invoice_id ? "none" : k.paid ? "paid" : "open"}`}>{k.paid ? "✓ " : ""}{payText(k)}</p>}
            {left > 0 && (expired ? <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">คอร์สหมดอายุแล้ว บันทึกการฟื้นฟูไม่ได้{canExtend ? " · กด ต่ออายุ ด้านบน" : " · แจ้งผู้จัดการสาขาให้ต่ออายุคอร์ส"}</p>
              : canRecord ? <button className="btn-soft mt-3 w-full !py-2" onClick={() => openRec(k)}>บันทึกการฟื้นฟู (ใช้ 1 ครั้ง)</button>
                : <p className="mt-3 rounded-lg bg-cream-50 px-3 py-2 text-xs text-gold-600">บันทึกได้เฉพาะทีมฟื้นฟู (นักกายภาพบำบัด · นักกิจกรรมบำบัด){k.therapist_name ? ` · ผู้รับผิดชอบ ${k.therapist_name}` : ""}</p>)}
            {canCarry && k.carry != null && nOf(k.id) === 0 && !cl && <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="row-action" onClick={() => setCarryT({ id: k.id, residentId: id, residentName: name, name: k.name, total: k.total, next: k.used + 1 })}>แก้คอร์สยกมา</button>
              <button type="button" className="row-action danger" onClick={() => confirm({ title: "ลบคอร์สยกมา", danger: true, okLabel: "ลบคอร์ส", message: `ลบคอร์สยกมา ${k.name} (${k.used}/${k.total}) ของ ${name} ใช่หรือไม่ · ลบได้เฉพาะคอร์สที่ยังไม่มีบันทึกในระบบ`, onOk: () => run(toast, { op: "course_carry", courseId: k.id, remove: true }, `ลบคอร์สยกมาแล้ว · ${k.name}`, reload) })}>ลบ</button>
            </div>}
            {canSell && k.used > old && left > 0 && <button type="button" className="row-action danger mt-2" onClick={() => setCloseT({ id: k.id, name: k.name, used: k.used, total: k.total, resident: name, billed: !!k.invoice_id,
              team: k.therapist_name ? teamText({ therapist_id: k.therapist_id ?? null, therapist_name: k.therapist_name ?? null, plan_slots: k.plan_slots, plan_days: k.plan_days ?? null, plan_dates: k.plan_dates }) : undefined })}>ปิดคอร์ส (ไม่ทำต่อ)</button>}
            {canSell && k.carry == null && k.used === old && !k.invoice_id && <button className="row-action danger mt-2" onClick={() => confirm({ title: "ยกเลิกคอร์ส", danger: true, okLabel: "ยกเลิกคอร์ส", message: `ยกเลิกคอร์ส ${k.name} ${k.total} ครั้ง (ซื้อเมื่อ ${k.at}) ใช่หรือไม่ · ใช้กับคอร์สที่กดซ้ำหรือบันทึกผิด`, onOk: () => run(toast, { op: "course_cancel", courseId: k.id }, `ยกเลิกคอร์สแล้ว · ${k.name}`, reload) })}>ยกเลิกคอร์ส</button>}
            {/* คอร์สที่ยังไม่ใช้แต่ออกใบแจ้งหนี้แล้ว: ปุ่มยกเลิกคอร์สขึ้นหลังแคชเชียร์ยกเลิกใบแจ้งหนี้ (ใบยกเลิกแล้ว คอร์สหลุดจากใบเอง) */}
            {/* ออกใบแล้ว ยังไม่ใช้ ยังไม่รับเงิน และใบมีแค่คอร์สนี้: ยกเลิกคอร์สพร้อมใบได้ที่นี่ (ไม่คิดเงิน) · ใบมีรายการอื่น: แก้ใบเอาบรรทัดออก */}
            {canSell && k.used === (k.carry == null ? old : 0) && !!k.invoice_id && !k.paid && (k.inv_cut && canVoid
              ? <button type="button" className="row-action danger mt-2" onClick={() => setCancelT({ id: k.id, name: k.name, total: k.total, at: k.at, doc: k.inv_no ?? "", mode: k.inv_cut!, net: k.inv_net ?? 0, after: k.inv_after ?? 0, why: "" })}>{k.inv_cut === "void" ? "ยกเลิกคอร์ส (ยกเลิกใบแจ้งหนี้ด้วย ไม่คิดเงิน)" : "ยกเลิกคอร์ส (เอาออกจากใบแจ้งหนี้ ไม่คิดเงิน)"}</button>
              : <p className="mt-2 text-xs text-gold-500">{k.inv_cut
                  ? <>ต้องการยกเลิกคอร์สนี้: ให้ผู้จัดการสาขาหรือผู้มีสิทธิ์ยกเลิกใบแจ้งหนี้กดยกเลิกที่การ์ดนี้ ({k.inv_cut === "void" ? `ยกเลิกใบ ${k.inv_no ?? ""} ให้ด้วย` : `เอาคอร์สออกจากใบ ${k.inv_no ?? ""} ให้`} ไม่คิดเงิน)</>
                  : <>ต้องการยกเลิกคอร์สนี้: เอาคอร์สออกจากใบ {k.inv_no ?? ""} ให้อัตโนมัติไม่ได้{k.inv_why ? ` (${k.inv_why})` : ""} · ยกเลิกใบที่เมนูใบแจ้งหนี้และใบเสร็จ แล้วออกใบใหม่ (คอร์สที่มาจากใบจะหายเอง)</>}</p>)}
          </section>
        );
      })}</div>
      <div ref={listRef} className="scroll-mt-4"><h4 className="profile-sub">{c.meta ? "วันที่ทำ (ทีมฟื้นฟู)" : "การฟื้นฟูของเคสนี้"}</h4>
        {sessions.length > 0 && <div className="mb-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
          {(c.courses.length > 1 || (c.courses.length > 0 && hasNoCourse)) && <div className="ps-course">
              <span>คอร์ส</span>
              <PickList value={courseF} onChange={setCourseF} aria-label="เลือกดูบันทึกตามคอร์ส" title="เลือกคอร์ส" options={[
                { value: "", title: "ทุกคอร์ส", badge: String(dated.length) },
                ...c.courses.map((k) => ({ value: k.id, title: courseName(k), sub: `${k.carry != null ? "ยกมาเมื่อ" : "ซื้อเมื่อ"} ${k.at.slice(0, 10)} · ใช้ไป ${k.used}/${k.status === "ปิดคอร์ส" ? closedInfo(k.name)?.total ?? k.total : k.total} ครั้ง${k.status === "ปิดคอร์ส" ? " · ปิดคอร์สแล้ว" : k.total - k.used <= 0 ? " · ครบแล้ว" : ""}`, badge: String(nOf(k.id, dated)), tone: nOf(k.id, dated) ? undefined : ("muted" as const) })),
                ...(hasNoCourse ? [{ value: "-", title: "ทำโดยไม่มีคอร์ส", badge: String(noCourseN), tone: "warn" as const }] : []),
              ]} />
              {courseF && <button type="button" className="row-action" onClick={() => setCourseF("")}>ดูทุกคอร์ส</button>}
          </div>}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-gold-500">วันที่ทำ</span>
            <ThaiDateInput range className="min-w-[200px] max-w-full" label="วันที่ทำการฟื้นฟู" value={dateF} onChange={setDateF} />
            {fromDate && <button type="button" className="row-action" onClick={() => setDateF(["", ""])}>ดูทุกวัน</button>}
          </div>
        </div>}
        {c.meta && <p className="mb-2 text-xs text-gold-500">แสดงครั้งที่ วันเวลา และผู้ทำ · เนื้อหาการรักษาดูได้เฉพาะทีมดูแลและทีมฟื้นฟู</p>}
        <RehabTeam key={courseF || "all"} items={shownSessions.map(toHist)} own={isTherapist(user?.role) ? discOf(user?.role) : null} start={courseF ? "" : undefined} all={!!courseF} evalOf={c.meta ? undefined : { residentId: id }} empty={fromDate ? "ไม่พบบันทึกในวันที่เลือก" : courseF ? "คอร์สนี้ยังไม่มีบันทึก" : undefined} onCopy={canRecord ? (h) => copyRec(h) : undefined} onEdit={c.meta ? undefined : (h) => { const n = sessions.find((x) => x.id === h.id); const k = c.courses.find((x) => x.id === n?.data.course_id);
          setRecT({ courseId: k?.id ?? "", courseName: k?.name ?? h.title ?? "", used: k?.used ?? 0, total: k?.total ?? 0, residentName: name, edit: h }); }} /></div>
      <PhysioAssign c={assign} cases={board?.cases ?? []} therapists={board?.therapists ?? []} blocks={board?.blocks} hours={board?.hours} today={board?.date ?? new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10)}
        doneToday={!!assign && !!board?.today.some((t) => t.course_id === assign.id)} onClose={() => setAssign(null)} onSaved={() => { setBoard(null); reload(); }} />

      <Modal open={!!buy} title="ซื้อคอร์สทีมฟื้นฟู" onClose={() => setBuy(null)}
        footer={<><button className="btn-soft" onClick={() => setBuy(null)}>ยกเลิก</button>
          {buy && !buy.free && inConsole ? <>
            <button className="btn-soft" onClick={() => buyCourse(false)}>บันทึกคอร์สอย่างเดียว</button>
            <button className="btn-primary" onClick={() => buyCourse(true)}>บันทึกคอร์สและออกใบแจ้งหนี้</button>
          </> : <button className="btn-primary" onClick={() => buyCourse(false)}>บันทึกคอร์ส</button>}</>}>
        {buy && <div className="form-grid">
          {ptCourses.length > 0 && <Field label="เลือกคอร์สจากใบราคา" className="md:col-span-2"><PickList value={buy.code ?? ""} aria-label="เลือกคอร์สจากใบราคา" onChange={(v) => {
            const p = ptCourses.find((x) => x.code === v);
            setBuy(p ? { ...buy, code: p.code, ...fillFromCourse(p, buy.total) } : { ...buy, code: "" });
          }} options={[{ value: "", title: "คอร์สอื่น", sub: "พิมพ์ชื่อและราคาเอง", tone: "muted" }, ...ptCourses.map(courseOpt)]} />
            <p className="field-hint">เลือกแล้วระบบเติมชื่อ จำนวนครั้ง และราคาให้ · แก้ได้ถ้าตกลงราคาพิเศษ · ไม่มีในใบราคา เลือก "คอร์สอื่น" แล้วพิมพ์เองด้านล่าง</p></Field>}
          <Field label={buy.code ? "ชื่อคอร์ส (เติมจากใบราคา · แก้ได้)" : "ชื่อคอร์ส · พิมพ์เอง"} className="md:col-span-2"><input value={buy.name} onChange={(e) => setBuy({ ...buy, name: e.target.value })} /></Field>
          <Field label="จำนวนครั้ง"><input type="number" min={1} value={buy.total} onChange={(e) => setBuy({ ...buy, total: e.target.value })} /></Field>
          <Field label="ราคาคอร์ส (บาท)" required={!buy.free}><input type="number" min={0} value={buy.free ? "" : buy.price} disabled={buy.free} onChange={(e) => setBuy({ ...buy, price: e.target.value })} placeholder="เช่น 8000" />
            <p className="field-hint">บันทึกแล้วทีมฟื้นฟูเริ่มทำได้เลย · ถ้าจะเก็บเงินตอนนี้ กด &quot;บันทึกคอร์สและออกใบแจ้งหนี้&quot;</p></Field>
          {Number(buy.total) > 0 && <p className="md:col-span-2 pc-life is-ok"><Icon name="clock" className="h-3.5 w-3.5" />คอร์ส {buy.total} ครั้ง มีอายุ {courseLifeMonths(Number(buy.total))} เดือน นับจากวันที่ตัดครั้งแรก · หมดอายุแล้วบันทึกต่อไม่ได้ จนกว่าผู้จัดการสาขาจะต่ออายุ</p>}
          {boss && <label className="md:col-span-2 flex items-center gap-2 text-sm text-gold-700"><input type="checkbox" className="!h-4 !w-4 !min-h-0" checked={buy.free} onChange={(e) => setBuy({ ...buy, free: e.target.checked })} /> ให้คอร์สนี้ฟรี (ระบุเหตุผล)</label>}
          {buy.free && <Field label="เหตุผลที่ให้ฟรี" required className="md:col-span-2"><input value={buy.why} onChange={(e) => setBuy({ ...buy, why: e.target.value })} placeholder="เช่น โปรโมชันเปิดสาขา, ทดลองครั้งแรก" /></Field>}
        </div>}
      </Modal>
      <Modal open={!!extT} title="ต่ออายุคอร์ส" onClose={() => setExtT(null)}
        footer={<><button type="button" className="btn-soft" disabled={extT?.busy} onClick={() => setExtT(null)}>ยกเลิก</button><button type="button" className="btn-primary" disabled={extT?.busy || !extT?.why.trim() || !extT?.until} onClick={extend}>{extT?.busy ? "กำลังบันทึก…" : "ต่ออายุ"}</button></>}>
        {extT && <div className="space-y-4">
          <p className="rounded-xl bg-cream-50 px-4 py-3 text-sm text-gold-700">{extT.name} · เดิมใช้ได้ถึง <b>{courseLifeText({ expires_on: extT.from })?.text.replace(/^ใช้ได้ถึง |^หมดอายุแล้ว \(|\)$/g, "")}</b></p>
          <Field label="ใช้ได้ถึงวันที่" required>
            <input type="date" min={todayIso} value={extT.until} onChange={(e) => setExtT({ ...extT, until: e.target.value })} />
            <div className="mt-2 flex flex-wrap gap-2">{[1, 2, 3].map((m) => <button key={m} type="button" className="row-action" onClick={() => setExtT({ ...extT, until: plusMonths(extT.from < todayIso ? todayIso : extT.from, m) })}>+{m} เดือน</button>)}</div>
          </Field>
          <Field label="เหตุผลที่ต่ออายุ" required><input value={extT.why} onChange={(e) => setExtT({ ...extT, why: e.target.value })} placeholder="เช่น ผู้รับบริการเข้าโรงพยาบาล 1 เดือน" maxLength={200} /></Field>
        </div>}
      </Modal>
      <PhysioRecordModal target={recT} onClose={() => setRecT(null)} onSaved={() => { setRecT(null); reload(); }} />
      <PhysioCarry target={carryT} onClose={() => setCarryT(null)} onSaved={() => { setBoard(null); reload(); }} />
      <PhysioCloseCourse target={closeT} onClose={() => setCloseT(null)} onDone={() => { setBoard(null); reload(); }} />
      <Modal open={!!cancelT} title={cancelT?.mode === "line" ? "ยกเลิกคอร์ส (เอาออกจากใบแจ้งหนี้)" : "ยกเลิกคอร์สและใบแจ้งหนี้"} onClose={() => setCancelT(null)}
        footer={<><button type="button" className="btn-soft" disabled={cancelT?.busy} onClick={() => setCancelT(null)}>ไม่ยกเลิก</button><button type="button" className="btn-cancelred" disabled={cancelT?.busy || !cancelT?.why.trim()} onClick={cancelWithBill}>{cancelT?.busy ? "กำลังยกเลิก…" : cancelT?.mode === "line" ? "ยกเลิกคอร์ส" : "ยกเลิกคอร์สและใบแจ้งหนี้"}</button></>}>
        {cancelT && <div className="space-y-3 text-sm">
          <p>ยกเลิกคอร์ส <b>{cancelT.name}</b> {cancelT.total} ครั้ง (ซื้อเมื่อ {cancelT.at})</p>
          <ul className="list-disc space-y-1 pl-5 text-gold-600">
            {cancelT.mode === "void"
              ? <li>ใบแจ้งหนี้ <b>{cancelT.doc || "ของคอร์สนี้"}</b> จะเปลี่ยนเป็น &ldquo;ยกเลิก&rdquo; ไม่เรียกเก็บเงิน (ใบยังอยู่ในระบบพร้อมเหตุผล)</li>
              : <li>เอาบรรทัดคอร์สนี้ออกจากใบ <b>{cancelT.doc}</b> · ยอดที่ต้องชำระ <b>{money(cancelT.net)}</b> → <b>{money(cancelT.after)} บาท</b> · รายการอื่นในใบคงเดิม</li>}
            <li>คอร์สจะหายจากหน้านี้และจากตารางทีมฟื้นฟู</li>
          </ul>
          <label className="block">
            <span className="pc-h">เหตุผลที่ยกเลิก <b className="text-[#a3202d]">*</b></span>
            <div className="pk-chips mb-2">{["ญาติขอยกเลิก", "ออกคอร์สผิด / ซ้ำ", "ย้ายออก / จำหน่าย"].map((x) => <button key={x} type="button" aria-pressed={cancelT.why === x} className={cancelT.why === x ? "is-on" : ""} onClick={() => setCancelT({ ...cancelT, why: x })}>{x}</button>)}</div>
            <input value={cancelT.why} maxLength={200} placeholder="หรือพิมพ์เหตุผลเอง" aria-label="เหตุผลที่ยกเลิก" onChange={(e) => setCancelT({ ...cancelT, why: e.target.value })} />
          </label>
        </div>}
      </Modal>
    </div>
  );
}

/* ---------- เวชภัณฑ์ ---------- */
type OwnItem = { id: string; name: string; unit: string; stock: number; note: string | null; at: string };
type OwnMove = { id: string; supply_id: string; name: string; unit: string; kind: "รับเข้า" | "เบิกใช้" | "ตรวจนับ"; qty: number; stock_after: number | null; note: string | null; by_name: string | null; at: string };
const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));
/**
 * เวชภัณฑ์ของผู้ป่วย (ญาตินำมา · 30 พ.ย. 2569): แยกจากคลังสาขา ไม่คิดเงิน
 *  รับของจากญาติ (รายการเดิม = เพิ่มจำนวน) · เบิกใช้ (ตัดคงเหลือ) · ตรวจนับ (ใส่จำนวนที่นับได้จริง ต่างจากระบบต้องใส่หมายเหตุ) · ประวัติทุกครั้ง
 */
function OwnSupplies({ id, branchItems }: { id: string; branchItems: string[] }) {
  const { toast } = useApp();
  const [items, setItems] = useState<OwnItem[]>([]);
  const [moves, setMoves] = useState<OwnMove[]>([]);
  const [recv, setRecv] = useState<{ name: string; unit: string; qty: string; note: string; pick?: boolean } | null>(null);
  const [act, setAct] = useState<{ it: OwnItem; mode: "use" | "count"; v: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const load = useCallback(() => { call<{ items: OwnItem[]; moves: OwnMove[] }>(`/api/clinic?op=own_supplies&resident=${encodeURIComponent(id)}`).then((d) => { setItems(d.items); setMoves(d.moves); }).catch(() => {}); }, [id]);
  useEffect(load, [load]);
  const names = [...new Set([...items.map((x) => x.name), ...branchItems])];
  const post = async (body: object, ok: string) => {
    setBusy(true);
    try { await call("/api/clinic", body); toast(ok); load(); return true; } catch (e) { toast((e as Error).message); return false; } finally { setBusy(false); }
  };
  const saveRecv = async () => {
    if (!recv) return;
    const qty = Number(recv.qty);
    if (!recv.name.trim()) return toast("กรุณากรอกชื่อเวชภัณฑ์");
    if (!(qty > 0)) return toast("กรุณาระบุจำนวนที่รับ");
    if (await post({ op: "own_supply_in", residentId: id, name: recv.name.trim(), unit: recv.unit.trim() || "ชิ้น", qty, note: recv.note }, `รับของจากญาติแล้ว · ${recv.name.trim()} ${qty} ${recv.unit || "ชิ้น"}`)) setRecv(null);
  };
  const saveAct = async () => {
    if (!act) return;
    const n = Number(act.v);
    if (act.mode === "use") {
      if (!(n > 0)) return toast("กรุณาระบุจำนวนที่เบิก");
      if (n > act.it.stock) return toast(`ของไม่พอ · คงเหลือ ${qtyText(act.it.stock)} ${act.it.unit}`);
      if (await post({ op: "own_supply_use", supplyId: act.it.id, qty: n, note: act.note }, `เบิกใช้แล้ว · ${act.it.name} ${qtyText(n)} ${act.it.unit}`)) setAct(null);
    } else {
      if (act.v === "" || !(n >= 0)) return toast("กรุณาใส่จำนวนที่นับได้จริง");
      if (n !== act.it.stock && !act.note.trim()) return toast("จำนวนไม่ตรงกับในระบบ · กรุณาใส่หมายเหตุ");
      if (await post({ op: "own_supply_count", supplyId: act.it.id, counted: n, note: act.note }, n === act.it.stock ? `ตรวจนับแล้ว · ${act.it.name} ตรงกับในระบบ` : `ตรวจนับแล้ว · ${act.it.name} ปรับเป็น ${qtyText(n)} ${act.it.unit}`)) setAct(null);
    }
  };
  const shown = showAll ? moves : moves.slice(0, 8);
  return (
    <section className="own-sup">
      <div className="own-sup-h">
        <div><h4 className="profile-sub !mb-0">ของผู้ป่วย (ญาตินำมา)</h4><p className="text-xs text-gold-500">แยกจากคลังสาขา · ไม่คิดเงิน · รับเข้า เบิกใช้ และตรวจนับได้ มีประวัติทุกครั้ง</p></div>
        <button type="button" className="btn-primary !py-2" onClick={() => setRecv({ name: "", unit: "ชิ้น", qty: "", note: "" })}><Icon name="plus" className="h-4 w-4" /> รับของจากญาติ</button>
      </div>
      {items.length === 0 ? <p className="own-sup-empty">ยังไม่มีของที่ญาตินำมา · กด "รับของจากญาติ" เมื่อญาตินำผ้าอ้อม แผ่นรองซับ หรือเวชภัณฑ์อื่นมาให้</p> : (
        <ul className="own-sup-list">{items.map((it) => (
          <li key={it.id} className={it.stock <= 0 ? "is-out" : it.stock <= 5 ? "is-low" : ""}>
            <span className="own-sup-name"><b>{it.name}</b><small>อัปเดต {it.at}</small></span>
            <span className="own-sup-qty"><b>{qtyText(it.stock)}</b> {it.unit}{it.stock <= 0 ? <em>หมด</em> : it.stock <= 5 ? <em>เหลือน้อย</em> : null}</span>
            <span className="own-sup-act">
              <button type="button" className="btn-primary !px-3 !py-1.5 text-sm" disabled={it.stock <= 0} onClick={() => setAct({ it, mode: "use", v: "1", note: "" })}>เบิกใช้</button>
              <button type="button" className="btn-soft !px-3 !py-1.5 text-sm" onClick={() => setAct({ it, mode: "count", v: qtyText(it.stock), note: "" })}>ตรวจนับ</button>
              <button type="button" className="btn-soft !px-3 !py-1.5 text-sm" onClick={() => setRecv({ name: it.name, unit: it.unit, qty: "", note: "", pick: true })}>+ รับเพิ่ม</button>
            </span>
          </li>))}</ul>)}
      {moves.length > 0 && <div>
        <p className="mb-1.5 text-xs font-semibold text-gold-600">ประวัติ (ใหม่สุดอยู่บน)</p>
        <ul className="own-sup-moves">{shown.map((m) => (
          <li key={m.id}><span className={`own-k is-${m.kind === "รับเข้า" ? "in" : m.kind === "เบิกใช้" ? "out" : "count"}`}>{m.kind}</span>
            <span className="own-mv"><b>{m.name}</b> {m.kind === "ตรวจนับ" ? (m.qty === 0 ? "ตรงกับในระบบ" : `ปรับ ${m.qty > 0 ? "+" : ""}${qtyText(m.qty)}`) : `${m.kind === "รับเข้า" ? "+" : "−"}${qtyText(m.qty)}`} {m.unit}{m.stock_after != null ? ` · คงเหลือ ${qtyText(m.stock_after)}` : ""}{m.note ? <small> · {m.note}</small> : null}</span>
            <small className="own-by">{m.by_name ?? "-"} · {m.at}</small></li>))}</ul>
        {moves.length > 8 && <button type="button" className="mt-1 text-xs font-semibold text-gold-700 underline" onClick={() => setShowAll(!showAll)}>{showAll ? "ย่อ" : `ดูทั้งหมด (${moves.length})`}</button>}
      </div>}

      <Modal open={!!recv} title="รับเวชภัณฑ์จากญาติ" onClose={() => setRecv(null)}
        footer={<><button className="btn-soft" onClick={() => setRecv(null)}>ยกเลิก</button><button className="btn-primary" disabled={busy} onClick={saveRecv}>{busy ? "กำลังบันทึก…" : recv && Number(recv.qty) > 0 ? `บันทึกรับของ · ${qtyText(Number(recv.qty))} ${recv.unit || "ชิ้น"}` : "บันทึกรับของ"}</button></>}>
        {recv && (() => {
          const same = items.find((x) => x.name.trim() === recv.name.trim() && x.unit.trim() === (recv.unit.trim() || "ชิ้น"));
          const q = Number(recv.qty) || 0;
          return <div className="sp is-2col">
            <div className="sp sp-col">
            {items.length > 0 && <div className="sp-plain">
              <p className="sp-sec-h">ของที่มีอยู่แล้ว · กดเลือกเพื่อรับเพิ่ม</p>
              <div className="sp-pick">{items.map((it) => {
                const on = same?.id === it.id;
                return <button type="button" key={it.id} className={on ? "is-on" : ""} aria-pressed={on} onClick={() => setRecv(on && recv.pick ? { ...recv, name: "", unit: "ชิ้น", pick: false } : { ...recv, name: it.name, unit: it.unit, pick: true })}>
                  <b>{it.name}</b><small>มี {qtyText(it.stock)} {it.unit}</small></button>;
              })}</div>
            </div>}
            {recv.pick && same ? <button type="button" className="sp-newlink" onClick={() => setRecv({ ...recv, name: "", unit: "ชิ้น", pick: false })}>+ เป็นของรายการใหม่</button> : <div className={items.length > 0 ? "sp-sec" : "sp-plain"}>
              {items.length > 0 && <p className="sp-sec-h">หรือรายการใหม่</p>}
              <Field label="ชื่อเวชภัณฑ์" required>
                <input list="own-sup-names" value={recv.name} onChange={(e) => setRecv({ ...recv, name: e.target.value, pick: false })} placeholder="เช่น ผ้าอ้อมผู้ใหญ่ ไซซ์ L" autoFocus={!recv.name} />
                <datalist id="own-sup-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
              </Field>
              <Field label="หน่วย"><UnitPick units={["ชิ้น", "แพ็ก", "ห่อ", "กล่อง", "ขวด", "คู่"]} value={recv.unit} onChange={(v) => setRecv({ ...recv, unit: v, pick: false })} /></Field>
            </div>}
            </div>
            <div className="sp-sec sp-col-r">
              <Field label="จำนวนที่รับ" required><QtyInput label="จำนวนที่รับ" decimal value={recv.qty} onChange={(v) => setRecv({ ...recv, qty: v })} unit={recv.unit || "ชิ้น"} autoFocus={!!recv.name} /></Field>
              <QuickAdd label="จำนวนด่วน" value={recv.qty} onChange={(v) => setRecv({ ...recv, qty: v })} steps={[1, 5, 10, 20, 30, 50]} />
              <Field label="หมายเหตุ" optional><input value={recv.note} onChange={(e) => setRecv({ ...recv, note: e.target.value })} placeholder="เช่น ลูกสาวนำมา" /></Field>
            {recv.name.trim() && <p className={`sp-sum ${q > 0 ? "" : "is-wait"}`}>
              {same ? <>รับเพิ่มเข้ารายการเดิม · <b>{same.name}</b> {qtyText(same.stock)} → <b>{qtyText(same.stock + q)}</b> {same.unit}</>
                : <>รายการใหม่ · <b>{recv.name.trim()}</b>{q > 0 ? <> {qtyText(q)} {recv.unit || "ชิ้น"}</> : " · ใส่จำนวนที่รับ"}</>}
            </p>}
            </div>
          </div>;
        })()}
      </Modal>
      <Modal open={!!act} title={act?.mode === "use" ? `เบิกใช้ · ${act?.it.name ?? ""}` : `ตรวจนับ · ${act?.it.name ?? ""}`} onClose={() => setAct(null)}
        footer={<><button className="btn-soft" onClick={() => setAct(null)}>ยกเลิก</button><button className="btn-primary" disabled={busy} onClick={saveAct}>{busy ? "กำลังบันทึก…" : act?.mode === "use" ? "บันทึกเบิกใช้" : "บันทึกตรวจนับ"}</button></>}>
        {act && <div className="sp">
          <div className={`sp-now ${act.it.stock <= 0 ? "is-out" : act.it.stock <= 5 ? "is-low" : ""}`}>
            <div className="sp-now-v"><small>คงเหลือในระบบ</small><b>{qtyText(act.it.stock)}</b><span>{act.it.unit}</span></div>
            {act.v !== "" && (act.mode === "use" ? Number(act.v) > 0 : Number(act.v) !== act.it.stock) && <><span className="sp-now-arrow" aria-hidden>→</span><div className="sp-now-v is-after"><small>หลังบันทึก</small><b>{qtyText(act.mode === "use" ? Math.max(0, act.it.stock - Number(act.v)) : Number(act.v))}</b><span>{act.it.unit}</span></div></>}
          </div>
          <Field label={act.mode === "use" ? "จำนวนที่ใช้" : "จำนวนที่นับได้จริง"} required>
            <QtyInput label={act.mode === "use" ? "จำนวนที่ใช้" : "จำนวนที่นับได้จริง"} decimal value={act.v} onChange={(v) => setAct({ ...act, v })} unit={act.it.unit} autoFocus /></Field>
          {act.mode === "count" && act.v !== "" && Number(act.v) !== act.it.stock && <p className="pa-warn">ต่างจากในระบบ {Number(act.v) - act.it.stock > 0 ? "+" : ""}{qtyText(Number(act.v) - act.it.stock)} {act.it.unit} · ใส่หมายเหตุว่าเพราะอะไร</p>}
          <Field label={act.mode === "count" && act.v !== "" && Number(act.v) !== act.it.stock ? "หมายเหตุ" : "หมายเหตุ (ไม่บังคับ)"} required={act.mode === "count" && act.v !== "" && Number(act.v) !== act.it.stock}>
            <input value={act.note} onChange={(e) => setAct({ ...act, note: e.target.value })} placeholder={act.mode === "use" ? "เช่น เปลี่ยนผ้าอ้อมเวรเช้า" : "เช่น ญาตินำกลับ 5 ชิ้น"} /></Field>
        </div>}
      </Modal>
    </section>
  );
}

function Supplies({ id, c, reload }: P) {
  const { toast } = useApp();
  const { user } = useSession();
  const manage = can(user, "residents");
  const [items, setItems] = useState<SupplyItem[]>([]);
  const [pick, setPick] = useState({ item: "", qty: "1" });
  const loadItems = useCallback(() => { call<{ items: SupplyItem[] }>("/api/clinic?op=supplies").then((d) => setItems(d.items)).catch(() => {}); }, []);
  useEffect(() => {
    loadItems();
    window.addEventListener("focus", loadItems);
    return () => window.removeEventListener("focus", loadItems);
  }, [loadItems]);
  const it = items.find((x) => x.id === pick.item);
  const unbilled = c.supplies.filter((s) => !s.invoice_id);
  return (
    <div className="space-y-5">
      <OwnSupplies id={id} branchItems={items.map((x) => x.name)} />
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="profile-sub">เบิกจากคลังของสาขา (คิดเงิน)</h4>
          {manage && can(user, "app.pharmacy") && <a className="btn-soft print-hide" href="/pharmacy?page=supplies&open=add" target="_blank" rel="noopener noreferrer" title="เปิดฟอร์มเพิ่มเวชภัณฑ์ในแท็บใหม่">
            <Icon name="plus" className="h-4 w-4" />เพิ่มสินค้าในคลัง
          </a>}
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_100px_auto]">
          <SearchSelect value={pick.item} onChange={(v) => setPick({ ...pick, item: v })} ariaLabel="เวชภัณฑ์" placeholder="พิมพ์ค้นหา เช่น ผ้าอ้อม"
            items={items.map((x) => ({ value: x.id, label: x.name, sub: `${money(x.price)} บาท / ${x.unit}`, disabled: x.stock < 1,
              badge: x.stock < 1 ? "หมด · เลือกไม่ได้" : x.stock <= 5 ? `เหลือน้อย ${x.stock} ${x.unit}` : `เหลือ ${x.stock} ${x.unit}`, tone: x.stock < 1 ? "muted" as const : x.stock <= 5 ? "warn" as const : "ok" as const }))} />
          <input type="number" min={1} value={pick.qty} onChange={(e) => setPick({ ...pick, qty: e.target.value })} aria-label="จำนวน" />
          <button className="btn-primary !py-2" onClick={() => !it ? toast("กรุณาเลือกเวชภัณฑ์") : run(toast, { op: "supply_issue", residentId: id, itemId: it.id, qty: Number(pick.qty) }, `เบิกเวชภัณฑ์แล้ว · ${it.name} ${pick.qty} ${it.unit}`, () => { setPick({ item: "", qty: "1" }); reload(); loadItems(); })}>เบิก</button>
        </div>
        {!items.length && <p className="text-sm text-gold-600">ยังไม่มีเวชภัณฑ์ในคลังของสาขา{manage ? "" : " · แจ้งหัวหน้าพยาบาลหรือผู้จัดการให้เพิ่มรายการ"}</p>}
      </section>
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h4 className="profile-sub !mb-0">ประวัติการเบิก</h4>{unbilled.length > 0 && <span className="text-xs text-amber-800">ยังไม่เรียกเก็บ {unbilled.length} รายการ · {money(unbilled.reduce((n, s) => n + s.qty * s.price, 0))} บาท (ดึงเข้าใบแจ้งหนี้ได้ที่เมนูใบแจ้งหนี้และใบเสร็จ)</span>}</div>
        <DataTable search={false} columns={["วันเวลา", "รายการ", "จำนวน", "ราคารวม", "ผู้เบิก", "เรียกเก็บ"]} empty="ยังไม่มีการเบิก"
          rows={c.supplies.map((s) => [s.at, s.item_name, `${s.qty} ${s.unit}`, money(s.qty * s.price), s.issued_by ?? "-", s.invoice_id ? "ออกใบแจ้งหนี้แล้ว" : "ยังไม่เรียกเก็บ"])} />
      </div>
      {manage && <p className="text-sm text-gold-600">เพิ่มรายการ ตั้งราคา หรือเติมสต็อก ได้ที่ <a className="font-medium text-gold-800 underline" href="/pharmacy?page=supplies">ห้องยา › คลังเวชภัณฑ์</a></p>}
    </div>
  );
}
