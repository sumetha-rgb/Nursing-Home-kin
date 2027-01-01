"use client";
import { fromText } from "@/components/Toaster";
import { useEffect, useState } from "react";
import { Modal, SaveButton, SAVED_MS } from "../ui";
import PhotoPicker from "../PhotoPicker";
import PickList from "../PickList";
import { useApp } from "@/lib/app";
import { isNoAllergy } from "@/lib/medicalLists";
import { useSession } from "@/lib/session";
import { readPhysioDraft, removePhysioDraft, writePhysioDraft, type PhysioForm as F } from "@/lib/physioDraft";
import type { SessionUser } from "@/lib/roles";
import { DISC_TH, discOf, toDisc, type Disc } from "@/lib/roles";
import { stampPhoto } from "@/lib/roster";
import PhysioExam from "./PhysioExam";
import { cleanExam, EXAM_FORMS, examFilled, examForm, examOther, examText, type Exam } from "@/lib/physioExam";
import { sheetSessionLabel, type SheetSlot, bmiOf, canEditRec, editLeft, EDIT_DAYS, MAX_PHOTOS, PhysioHistory, PhysioVisit, VITAL_FIELDS, Vitals, vitalsText, vitalWarnings } from "@/lib/physio";

/** เคสที่จะบันทึก (ใช้ได้ทั้ง KinApp และโปรไฟล์ผู้รับบริการในระบบจัดการ) */
export type RecordTarget = {
  courseId: string; courseName: string; used: number; total: number; residentName: string; hn?: string | null; room?: string | null;
  /** ค่าจากครั้งก่อน (ดึงมาเป็นค่าเริ่มต้น) */
  last?: { cc?: string | null; dx?: string | null; pain?: string | null; mobility?: string | null };
  /** เช็คอินแล้ว (KinApp) = แนบรูปงานได้ · นาทีนับจากเช็คอิน */
  visit?: PhysioVisit;
  /** นักบำบัดบันทึกได้เลยโดยไม่เช็คอิน = แนบรูปงานได้ (ไม่บังคับ) + กรอกนาทีที่ทำ (เติมตามแผนให้) · ไม่มีทั้ง visit และ direct = บันทึกจากระบบจัดการ ไม่มีส่วนรูป */
  direct?: { minutes: number; /** ครั้งที่เท่าไรของวันนี้ในคอร์สเดียวกัน (ชีตลงไว้ 2 นัด เช่น PT และ OT) */ nth?: number };
  /** บันทึกแทนนักบำบัดคนนี้ */
  forName?: string | null; /** รหัสและสาขาวิชาของคนนั้น (ผู้จัดการสาขา/ผู้บริหารบันทึกแทน) */ forId?: string; disc?: Disc;
  /** นัดจาก Google Sheet ที่ยังไม่ผูกคอร์ส: ผูกชื่อ/คอร์สตอนกดบันทึก แล้วตัดคอร์สต่อ · nocourse = ยังไม่มีคอร์ส บันทึกโดยไม่ตัดครั้ง */
  slot?: SheetSlot;
  sheet?: Omit<SheetSlot, "cell"> & { branch?: string; date: string; cell?: string; name: string; residentId?: string; newPerson?: boolean; courseId?: string }; nocourse?: boolean;
  /** วันนัดเดิมเมื่อบันทึกย้อนหลังหรือล่วงหน้า (YYYY-MM-DD) · วันที่ทำ = วันที่กดบันทึก */ forDate?: string;
  /** ข้อความที่ต้องรู้ก่อนบันทึก */ notes?: string[];
  /** นัดในชีตที่มีคนกดเลือกคน/คอร์สไว้ (name = ชื่อในชีต) · กดเลือกใหม่ได้ถ้าเลือกผิด */ pin?: { branch?: string; date: string; cell: string; name: string };
  /** แก้ไขบันทึกเดิม (ภายใน 7 วัน) · ไม่ตัดคอร์สเพิ่ม ไม่เปลี่ยนรูป */
  edit?: PhysioHistory;
  /** บันทึกครั้งใหม่ โดยเติมค่าจากบันทึกนี้ไว้ก่อน (ปุ่ม คัดลอก) · ยังไม่บันทึกจนกดบันทึกเอง */
  copy?: PhysioHistory;
};
/** แบบติ๊กของบันทึกเดิม: บันทึกก่อนมีให้เลือกแบบตรวจ = Neuro · ไม่ได้กรอก = ยังไม่เลือก */
const examOf = (e: Exam | null | undefined): Exam => (e && examFilled(e) ? { ...e, form: examForm(e).id } : {});
const pad = (n: number) => String(n).padStart(2, "0");
/** ตอนนี้ (เวลาเครื่อง) เป็น { date: YYYY-MM-DD, time: HH:MM } */
const nowParts = () => { const d = new Date(); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; };
/** วันเวลาของบันทึกเดิม: when (YYYY-MM-DD HH:MM) หรือเวลาบันทึก "DD/MM/พ.ศ. HH:MM" */
const partsOf = (h: PhysioHistory) => {
  if (h.when) return { date: h.when.slice(0, 10), time: h.when.slice(11, 16) };
  const m = h.at.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/);
  return m ? { date: `${Number(m[3]) - 543}-${m[2]}-${m[1]}`, time: m[4] } : nowParts();
};

/** ท้ายรายการประวัติ: ตัวหนังสือแดงบอกเวลาที่ยังแก้ได้ + ปุ่มแก้ไข (ผู้บันทึก / ผู้จัดการสาขา) */
export function EditNote({ h, onEdit, onCopy }: { h: PhysioHistory; onEdit: () => void; onCopy?: () => void }) {
  const { user } = useSession();
  const left = editLeft(h);
  const mayEdit = !!left && canEditRec(user, h);
  // คัดลอก = เปิดบันทึกครั้งใหม่ที่เติมค่าจากครั้งนี้ไว้ (ยังไม่บันทึก) · ใช้ได้แม้เกิน 7 วันที่แก้ไขไม่ได้แล้ว
  const copyBtn = onCopy && <button type="button" className="btn-soft !min-h-0 !py-1.5 !text-sm" onClick={onCopy} title="เปิดบันทึกครั้งใหม่ที่เติมค่าจากครั้งนี้ไว้ ตรวจแก้แล้วกดบันทึกเอง">คัดลอก</button>;
  return <>
    {h.edited && <p className="pk-edited">แก้ไขล่าสุด {h.edited.slice(8, 10)}/{h.edited.slice(5, 7)} {h.edited.slice(11)} น.{h.edited_by ? ` · ${h.edited_by}` : ""}</p>}
    {(mayEdit || copyBtn) && <div className="pk-editrow">
      {mayEdit ? (left!.open ? <p className="pk-editwarn">แก้ไขได้อีก {left!.days} วัน (ถึง {left!.until}) · เกิน {EDIT_DAYS} วันแก้ไม่ได้</p> : <p className="pk-editwarn is-off">เกิน {EDIT_DAYS} วันหลังบันทึก · แก้ไขไม่ได้แล้ว</p>) : <span />}
      <span className="pk-editbtns">{copyBtn}{mayEdit && left!.open && <button type="button" className="btn-soft !min-h-0 !py-1.5 !text-sm" onClick={onEdit}>แก้ไข</button>}</span>
    </div>}
  </>;
}
const nowTh = () => new Date().toLocaleString("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" });
const since = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));

/** รูปทดสอบ (บัญชีทดลองบนคอมที่ไม่มีกล้อง) */
export function testPhoto(label: string) {
  const c = document.createElement("canvas");
  c.width = 640; c.height = 480;
  const g = c.getContext("2d")!;
  g.fillStyle = "#e9dcc3"; g.fillRect(0, 0, 640, 480);
  g.strokeStyle = "#b89560"; g.lineWidth = 6; g.strokeRect(14, 14, 612, 452);
  g.fillStyle = "#6b4f1e"; g.textAlign = "center";
  g.font = '700 44px "Noto Sans Thai", Tahoma, sans-serif'; g.fillText("รูปทดสอบ", 320, 170);
  g.font = '26px "Noto Sans Thai", Tahoma, sans-serif'; g.fillText(label, 320, 220);
  return c.toDataURL("image/jpeg", 0.8);
}
/** ประทับหัวข้อ ชื่อผู้รับบริการ ห้อง ผู้ถ่าย และเวลาลงรูป */
export const stampFor = (u: string, title: string, resident: string, room: string | null | undefined, who: string) =>
  stampPhoto(u, [title, `${resident}${room ? ` · ห้อง ${room}` : ""}`, `${who} · ${nowTh()} น.`]);

const initialForm = (t: RecordTarget): F => {
  const e = t.edit, source = e ?? t.copy;
  const plain = source && !(source.cc || source.pe || source.dx || source.ix || source.goal || source.plan);
  return {
    photos: [], showVit: true, showTx: true, exam: examOf(source?.exam),
    cc: (source ? source.cc : t.last?.cc) ?? "", dx: (source ? source.dx : t.last?.dx) ?? "",
    pe: source?.pe ?? (plain ? source.body ?? "" : ""), ix: source?.ix ?? "", goal: source?.goal ?? "", plan: source?.plan ?? "",
    vit: Object.fromEntries(Object.entries(e?.vitals ?? {}).filter(([k]) => k !== "bmi").map(([k, v]) => [k, String(v)])),
    minutes: String((e ? e.minutes : t.direct?.minutes) ?? ""), ...(e ? partsOf(e) : nowParts()),
  };
};

const content = (f: F) => JSON.stringify([f.cc, f.pe, f.dx, f.ix, f.goal, f.plan, f.exam, f.vit, f.minutes, f.photos.length]);
type RecordProps = {
  target: RecordTarget | null; testMode?: boolean; onClose: () => void; /** เลิกจำที่เลือกไว้แล้ว (ไม่ส่ง = ปิดฟอร์มแล้วโหลดใหม่) */ onForgot?: () => void; onSaved: (x: { used: number; total: number }) => void;
};

/**
 * ฟอร์มบันทึกการฟื้นฟู (ตัดคอร์ส 1 ครั้ง · 8 ธ.ค. 2569): วันที่/เวลาที่ทำ · 1 สัญญาณชีพ BP PR O₂sat BT RR (เตือนค่าที่เป็นไปไม่ได้)
 *  · 2 บันทึกการตรวจรักษา Subjective Objective Diagnosis Intervention Goal Plan · 3 รูปงาน (นักบำบัด)
 *  เลิกใช้ส่วน "ผลการฟื้นฟู" (กิจกรรม การเคลื่อนไหว ความปวด ADL) · บันทึกเก่าที่มีค่าเหล่านี้ยังแสดงในประวัติ
 *  เปิดมาเป็นแบบสั้น (23 ธ.ค. 2569): เลือกแบบตรวจร่างกาย (Ortho / Neuro) · คัดลอกจากวันอื่น · Objective - รายละเอียดเพิ่มเติม แล้วตัดคอร์สได้เลย
 *   เลือกแบบตรวจ หรือคัดลอก = ขยายเป็นแบบเต็ม (สัญญาณชีพ Subjective … Plan) · แบบสั้นบันทึกเฉพาะช่องที่เห็น
 *  อาการสำคัญ/วินิจฉัยดึงจากครั้งก่อน · onSaved ได้ { used, total } จาก server
 *  คัดลอกจากบันทึกเดิม (26 พ.ย. 2569): เลือกวันที่ (ครั้งก่อน หรือวันไหนก็ได้ ทุกคอร์สของผู้รับบริการคนนี้) → เติมบันทึกการตรวจรักษา
 *   สัญญาณชีพ และรูป ไม่คัดลอก (วัดใหม่ทุกครั้ง)
 */
export default function PhysioRecordModal(props: RecordProps) {
  const { user } = useSession();
  const t = props.target;
  if (!t || !user) return null;
  // ระบุนัดด้วยคอร์สและวัน หรือช่องในชีตสำหรับนัดที่ยังไม่ผูกคอร์ส
  const sheet = t.courseId ? undefined : t.sheet;
  const id = JSON.stringify([user.id, user.branch, user.role, t.courseId, t.edit?.id, t.copy?.id, t.visit?.id,
    t.forDate, t.direct?.nth, t.forId, t.disc, sheet?.branch, sheet?.date, sheet?.cell, sheet?.service, sheet?.residentId ?? sheet?.name]);
  return <RecordForm key={id} {...props} target={t} user={user} id={id} />;
}

function RecordForm({ target, user, id, testMode = false, onClose, onSaved, onForgot }: RecordProps & {
  target: RecordTarget; user: SessionUser; id: string;
}) {
  const { toast, confirm } = useApp();
  const [draftId] = useState(() => id + (target.forDate || target.edit || target.visit ? "" : new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10)));
  const [initial] = useState(() => initialForm(target));
  const [restored] = useState(() => readPhysioDraft(draftId));
  const [f, setF] = useState<F>(() => restored ? { ...initial, ...restored.fields, photos: [], date: initial.date, time: initial.time } : initial);
  const [closing, setClosing] = useState(false);
  const [backupFailed, setBackupFailed] = useState(false);
  const [busy, setBusy] = useState<"busy" | "ok" | null>(null);
  /** แบบเต็ม: เลือกแบบตรวจแล้ว คัดลอกมา หรือแก้ไขบันทึกเดิม · false = แบบสั้น */
  const [full, setFull] = useState(restored?.full ?? !!(target.edit || target.copy));
  const dirty = content(f) !== content(initial) || full !== !!(target.edit || target.copy);
  useEffect(() => {
    if (busy) return;
    if (dirty) setBackupFailed(!writePhysioDraft(draftId, f, full));
    else { removePhysioDraft(draftId); setBackupFailed(false); }
  }, [draftId, dirty, f, full, busy]);
  useEffect(() => {
    if (busy === "ok" || (!backupFailed && !f.photos.length)) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [backupFailed, f.photos.length, busy]);

  const requestClose = () => {
    if (busy) return;
    if (!dirty) return onClose();
    setClosing((open) => !open);
  };
  /** บันทึกเดิมของผู้รับบริการคนนี้ (ล่าสุดก่อน) · เลือกวันที่จะคัดลอก */
  const [past, setPast] = useState<PhysioHistory[]>([]);
  const [pick, setPick] = useState("");
  /** แพ้ยา แพ้อาหาร โรคประจำตัว ที่ต้องรู้ก่อนเริ่มทำ */
  const [care, setCare] = useState<{ drug: string | null; food: string | null; chronic: string | null } | null>(null);
  useEffect(() => {
    setPast([]); setPick(""); setCare(null);
    if (!target?.courseId || target.edit || target.copy) return;
    let live = true;
    fetch(`/api/clinic?op=physio_history&course=${encodeURIComponent(target.courseId)}&resident=1`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] })).then((d) => { if (live) { setCare(d.care ?? null); const l = ((d.items ?? []) as PhysioHistory[]).filter((h) => h.cc || h.pe || examFilled(h.exam) || h.dx || h.ix || h.goal || h.plan); setPast(l); setPick(l[0]?.id ?? ""); } }).catch(() => {});
    return () => { live = false; };
  }, [target.courseId, target.edit, target.copy]);
  const slot = target.slot ?? target.sheet, sheetLabel = sheetSessionLabel(slot);
  const t = target, ed = t.edit, direct = !ed && !t.visit && !!t.direct, photoStep = (!!t.visit || direct) && !ed, left = ed ? editLeft(ed) : null;
  const set = (p: Partial<F>) => setF((prev) => ({ ...prev, ...p }));
  // สาขาวิชาของบันทึก: แก้ไข = ตามบันทึกเดิม · ใหม่ = ตามตำแหน่งคนที่เข้าระบบ (นักกิจกรรมบำบัด = OT · คนอื่น = PT)
  const disc = ed ? toDisc(ed.disc) : t.disc ?? discOf(user?.role);
  const stamp = (u: string) => stampFor(u, DISC_TH[disc], t.residentName, t.room, user?.name ?? "");
  const vitals = (): Vitals => {
    const o: Vitals = {};
    for (const x of VITAL_FIELDS) { const n = Number(f.vit[x.k]); if (x.k !== "bmi" && f.vit[x.k]?.trim() && Number.isFinite(n) && n > 0) o[x.k] = n; }
    const b = bmiOf(o.bw, o.ht); if (b) o.bmi = b;
    return o;
  };
  const warn = vitalWarnings(vitals());
  // ที่จะบันทึกจริง: เฉพาะช่องของแบบตรวจที่เลือกอยู่ · ยังไม่เลือกแบบ = ไม่มีผลแบบติ๊ก
  const exam = f.exam.form ? cleanExam(f.exam) : null, other = examOther(f.exam);
  // แบบสั้นบันทึกเฉพาะช่องที่เห็น (ไม่พาค่าที่ดึงจากครั้งก่อนไปบันทึกโดยไม่มีใครเห็น)
  const tv = full ? f : { ...f, cc: "", dx: "", ix: "", goal: "", plan: "" };
  const txDone = [tv.cc, tv.pe, tv.dx, tv.ix, tv.goal, tv.plan].some((x) => x.trim()) || !!exam;
  const when = `${f.date} ${f.time}`;
  const miss = [!txDone && (full ? "บันทึกการตรวจรักษา" : "Objective"), direct && !(Number(f.minutes) >= 1 && Number(f.minutes) <= 300) && "ระยะเวลาที่ทำ (1–300 นาที)"].filter(Boolean) as string[];

  const send = async () => {
    const v = vitals();
    // ข้อความรวม (แสดงในตาราง Progress note ของโปรไฟล์ผู้รับบริการ)
    const obj = [examText(exam), tv.pe.trim()].filter(Boolean).join("\n");
    const body = [tv.cc && `S: ${tv.cc}`, obj && `O: ${obj}`, tv.dx && `Dx: ${tv.dx}`, tv.ix && `Intervention: ${tv.ix}`, tv.goal && `Goal: ${tv.goal}`, tv.plan && `Plan: ${tv.plan}`, vitalsText(v) && `สัญญาณชีพ: ${vitalsText(v)}`].filter(Boolean).join("\n");
    // วันเวลาที่ทำ: บันทึกใหม่ = ตอนกดบันทึก · แก้ไข = วันเวลาเดิมของบันทึกนั้น
    const at = nowParts();
    const tx = { vitals: v, cc: tv.cc, pe: tv.pe, exam, dx: tv.dx, ix: tv.ix, goal: tv.goal, plan: tv.plan, when: ed ? when : `${at.date} ${at.time}` };
    setBusy("busy");
    if (ed) {
      const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        op: "physio_edit", id: ed.id, body, data: { ...tx, minutes: f.minutes.trim() ? Number(f.minutes) : null },
      }) });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) { setBusy(null); return toast({ ...fromText(x.error || "แก้ไขไม่สำเร็จ"), type: "warn" }); }
      toast(`แก้ไข${ed.title ?? "บันทึกการฟื้นฟู"}แล้ว · เก็บประวัติการแก้ไขไว้`);
      removePhysioDraft(draftId); setBusy("ok");
      return void setTimeout(() => { onSaved({ used: t.used, total: t.total }); }, SAVED_MS);
    }
    // นัดจากชีต: ผูกชื่อและคอร์สก่อน (ผูกแล้วกดซ้ำได้ ไม่เพิ่มซ้ำ) · สิ่งที่ผูกได้ไม่ตรงกับที่แสดงบนฟอร์ม = ไม่บันทึก
    let courseId = t.courseId, residentId = "";
    if (t.sheet) {
      const lr = await fetch("/api/rehab-sheet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "link", record: true, ...t.sheet }) }).catch(() => null), l = await lr?.json().catch(() => null);
      const why = !lr?.ok ? l?.error || "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง" : !l.course !== !!t.nocourse || (courseId && l.course?.id !== courseId) ? "ข้อมูลคอร์สเพิ่งเปลี่ยน · ปิดแล้วกดนัดนี้ใหม่" : "";
      if (why) { setBusy(null); return toast({ ...fromText(why), type: "warn" }); }
      courseId = l.course?.id ?? ""; residentId = l.resident.id;
    }
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(t.nocourse ? { op: "physio_free", forDate: t.forDate, residentId, cell: t.sheet?.cell, service: t.sheet?.service, no: t.sheet?.no, total: t.sheet?.total, name: t.sheet?.name, forId: t.forId, photos: f.photos, body, data: { ...tx, minutes: Number(f.minutes) } } : {
      op: "course_use", courseId, slot: slot ? { cell: slot.cell, service: slot.service, no: slot.no, total: slot.total } : undefined, forDate: t.forDate, forId: t.forId, disc: t.disc, ...(t.visit ? { visitId: t.visit.id, photos: f.photos } : direct ? { direct: true, ...(t.direct?.nth ? { nth: t.direct.nth } : {}), photos: f.photos } : {}), body,
      data: { ...tx, minutes: t.visit ? since(t.visit.iso) || null : direct ? Number(f.minutes) : null },
    }) });
    const x = await r.json().catch(() => ({}));
    if (!r.ok) { setBusy(null); return toast({ ...fromText(x.error || "บันทึกไม่สำเร็จ"), type: "warn" }); }
    // ปุ่มเขียว "บันทึกแล้ว" สั้น ๆ แล้วปิด · แจ้งเตือนยังบอกจำนวนครั้งที่เหลือของคอร์ส
    removePhysioDraft(draftId); setBusy("ok");
    toast(t.nocourse ? `บันทึก${t.residentName}แล้ว${x.an ? ` · เลขที่ ${x.an}` : ""} · ยังไม่มีคอร์ส ส่งให้แคชเชียร์แล้ว` : `บันทึก${t.residentName} ${sheetLabel ? `${sheetLabel} ตามชีต · ยอดใช้ในระบบ ${x.used}/${x.total}` : `ครั้งที่ ${x.used}/${x.total}`} แล้ว${x.an ? ` · เลขที่ ${x.an}` : ""}${x.total - x.used <= 2 ? ` · เหลือ ${x.total - x.used} ครั้ง แจ้งญาติ/ฝ่ายขาย` : ""}`);
    setTimeout(() => { onSaved({ used: x.used ?? 0, total: x.total ?? 0 }); }, SAVED_MS);
  };
  /** เลือกคน/คอร์สผิด: เลิกจำ แล้วให้เลือกใหม่ */
  const forget = () => {
    const run = async () => {
      setBusy("busy");
      const r = await fetch("/api/rehab-sheet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "link", forget: true, ...t.pin }) }).catch(() => null), x = await r?.json().catch(() => null);
      setBusy(null);
      if (!r?.ok) return toast({ ...fromText(x?.error || "เลือกใหม่ไม่สำเร็จ ลองอีกครั้ง"), type: "warn" });
      removePhysioDraft(draftId);
      if (onForgot) return onForgot();
      toast("ยกเลิกที่เลือกไว้แล้ว · กดนัดนี้อีกครั้งเพื่อเลือกใหม่");
      onSaved({ used: t.used, total: t.total });
    };
    if (dirty) return confirm({ title: "เลือกใหม่", message: "ข้อความและรูปที่กรอกไว้ในฟอร์มนี้จะหายไป · เลือกใหม่ใช่หรือไม่", okLabel: "เลือกใหม่", onOk: run });
    run();
  };
  const submit = () => send().catch(() => {
    setBusy(null);
    toast({ type: "warn", title: "ยังยืนยันการบันทึกไม่ได้", detail: "ข้อมูลยังอยู่ในฟอร์ม กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง" });
  });
  const save = () => {
    if (miss.length) return toast(`กรุณากรอก${miss.join("และ")}`);
    // ค่าสัญญาณชีพที่เป็นไปไม่ได้ → ถามยืนยันก่อน (กันพิมพ์ผิด)
    if (warn.length) return confirm({ title: "ตรวจสอบค่าสัญญาณชีพ", message: `ค่าเหล่านี้ผิดปกติมาก อาจพิมพ์ผิด: ${warn.join(" · ")} · ยืนยันบันทึกตามนี้?`, okLabel: "ยืนยันบันทึก", onOk: submit });
    submit();
  };

  const num = (k: string, label: string, step = "1") => (
    <label className="pk-num"><span>{label}</span><span className="pk-num-in"><input type="number" inputMode="decimal" step={step} min={0} value={f.vit[k] ?? ""} onChange={(e) => set({ vit: { ...f.vit, [k]: e.target.value } })} aria-label={label} /></span></label>
  );
  const area = (k: "cc" | "pe" | "dx" | "ix" | "goal" | "plan", label: string, ph: string) => (
    <label className="pk-full">{label}<textarea rows={3} value={f[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<F>)} placeholder={ph} /></label>
  );
  const filled = VITAL_FIELDS.filter((x) => !["bw", "ht", "bmi"].includes(x.k) && f.vit[x.k]?.trim()).length;
  /** คัดลอกจากบันทึกที่เลือก (ทับช่องบันทึกการตรวจรักษา) */
  const copyFrom = () => {
    const h = past.find((x) => x.id === pick);
    if (!h) return;
    const plain = !(h.cc || h.pe || h.dx || h.ix || h.goal || h.plan);
    // บันทึกเดิมไม่มีผลแบบติ๊ก = คงแบบตรวจที่เลือกไว้
    const has = examFilled(h.exam), swap = has && examForm(h.exam).id !== f.exam.form ? ` · เปลี่ยนเป็น${examForm(h.exam).name}ตามบันทึกเดิม` : "";
    // คัดลอกเฉพาะช่องที่มีค่า และถามก่อนทับข้อความที่กรอกเองทุกช่อง
    const fields = ["cc", "pe", "dx", "ix", "goal", "plan"] as const;
    const patch: Partial<F> = {};
    let overwrite = false;
    for (const k of fields) {
      const value = k === "pe" && plain ? h.body : h[k];
      if (!value?.trim()) continue;
      if (f[k].trim() && f[k] !== value && (full || k === "pe")) overwrite = true;
      patch[k] = value;
    }
    if (has) {
      if (Object.keys(f.exam).some((k) => k !== "form")) overwrite = true;
      patch.exam = examOf(h.exam);
    }
    const run = () => { set(patch); toast(`คัดลอกจากบันทึก ${h.at.slice(0, 16)} แล้ว${swap} · ตรวจแก้ก่อนบันทึก`); setFull(true); };
    if (overwrite) return confirm({ title: "คัดลอกทับที่กรอกไว้", message: "คัดลอกทับช่องที่มีข้อมูลทั้งสองครั้งหรือไม่ ช่องว่างจากบันทึกเดิมจะไม่ลบข้อมูลที่กรอกไว้", okLabel: "คัดลอกทับ", onOk: run });
    run();
  };
  const setForm = (v: string) => {
    const exam = { ...f.exam };
    if (v) exam.form = v;
    else delete exam.form;
    set({ exam });
  };
  const formOpts = EXAM_FORMS.map((x) => ({ value: x.id as string, title: x.name, sub: x.sub }));
  const alerts = care ? [isNoAllergy(care.drug) ? "" : `แพ้ยา: ${care.drug}`, isNoAllergy(care.food) ? "" : `แพ้อาหาร: ${care.food}`].filter(Boolean) : [];
  const step = (n: number, done: boolean) => <i className={done ? "is-done" : ""}>{done ? "✓" : n}</i>;
  return (
    <Modal open wide={full} title={`${ed ? "แก้ไขบันทึกการฟื้นฟู" : "บันทึกการฟื้นฟู"} · ${t.residentName || t.courseName}`} closeOnBackdrop={false} onClose={requestClose}
      footer={closing ? <>
        <p className="w-full text-sm">ยังไม่ได้บันทึกการฟื้นฟู{backupFailed ? " · เก็บร่างไม่ได้ กรุณากรอกต่อ" : " · เปิดนัดเดิมในแท็บนี้เพื่อกรอกต่อได้ภายใน 2 ชั่วโมง"}{f.photos.length > 0 && " · หากปิดต้องแนบรูปใหม่"}</p>
        <button type="button" className="btn-danger" onClick={() => { removePhysioDraft(draftId); onClose(); }}>ทิ้งร่าง</button>
        <button type="button" className="btn-soft" onClick={() => setClosing(false)}>กรอกต่อ</button>
        {!backupFailed && <button type="button" className="btn-primary" onClick={onClose}>เก็บร่างแล้วปิด</button>}
      </> : <>{miss.length > 0 && <span className="pk-miss">ยังขาด: {miss.join(" · ")}</span>}
        <button type="button" className="btn-soft" disabled={!!busy} onClick={requestClose}>ปิด</button>
        <SaveButton state={busy} disabled={miss.length > 0 || (!!ed && !left?.open)} onClick={save}>{ed ? "บันทึกการแก้ไข" : t.nocourse ? "บันทึก · ยังไม่ตัดคอร์ส" : "บันทึก · ตัดคอร์ส 1 ครั้ง"}</SaveButton></>}>
      <div className="pk-form pk-rec">
        {restored && dirty && <p className="pk-copied" role="status">กู้ร่างของนัดนี้แล้ว · ตรวจสอบข้อมูลก่อนบันทึก{restored.photoCount > 0 && !f.photos.length ? " · กรุณาแนบรูปใหม่" : ""}</p>}
        {backupFailed && <p role="alert" className="pk-vwarn">เก็บร่างในแท็บนี้ไม่ได้ กรุณาอย่าปิดหรือโหลดหน้าใหม่จนกว่าจะบันทึกสำเร็จ</p>}
        {ed ? <>
          <p className="pk-who-line"><b>{ed.title ?? t.courseName}</b> <i className={`ps-disc is-${disc.toLowerCase()}`}>{DISC_TH[disc]}</i> · บันทึกเมื่อ {ed.at}{ed.author ? ` โดย ${ed.author}` : ""}</p>
          <p className="pk-editwarn is-box">{left?.open ? `แก้ไขได้อีก ${left.days} วัน (ถึง ${left.until}) · ` : ""}แก้ไขได้ภายใน {EDIT_DAYS} วันหลังบันทึกเท่านั้น · ทุกการแก้ไขเก็บค่าก่อน-หลังไว้ในบันทึกการใช้งาน · จำนวนครั้งและรูปไม่เปลี่ยน</p>
        </> : <p className="pk-who-line"><b>{t.residentName || t.courseName}</b> <i className={`ps-disc is-${disc.toLowerCase()}`} title="ขึ้นตามตำแหน่งของคนที่เข้าระบบ">{DISC_TH[disc]}</i>{t.hn ? ` · ${t.hn}` : ""} · {sheetLabel ? <b>{sheetLabel} ตามชีต</b> : t.nocourse ? "ยังไม่มีคอร์ส" : `ครั้งที่ ${t.used + 1}/${t.total}`}{t.visit ? ` · เช็คอิน ${t.visit.at} น.` : ""}{t.forName ? ` · บันทึกแทน ${t.forName}` : ""}</p>}
        {!ed && sheetLabel && !t.nocourse && (Number(slot?.no) !== t.used + 1 || slot?.total !== t.total) && (
          <p className="pk-unsure" role="status">คอร์สในระบบ {t.courseName} ใช้แล้ว {t.used}/{t.total} · บันทึกครั้งนี้ตัดเพิ่ม 1 ครั้ง โปรดตรวจคอร์สก่อนบันทึก</p>
        )}
        {!ed && alerts.length > 0 && <p className="pk-allergy" role="alert">{alerts.join(" · ")}</p>}
        {!ed && care?.chronic && care.chronic.trim() !== "-" && <p className="pk-chronic">โรคประจำตัว: {care.chronic}</p>}
        {!ed && t.pin && <p className="pk-pin">ในชีตเขียนว่า <b>{t.pin.name}</b> <button type="button" disabled={!!busy} onClick={forget}>ไม่ถูกต้อง? เลือกใหม่</button></p>}
        {!ed && t.notes?.map((x) => <p key={x} className="pk-unsure" role="status">{x}</p>)}
        {t.copy && !ed && <p className="pk-copied"><b>คัดลอกจากบันทึก {t.copy.at.slice(0, 16)}{t.copy.author ? ` · ${t.copy.author}` : ""}</b> ยังไม่บันทึก · ตรวจแก้ให้ตรงกับวันนี้ แล้วกด บันทึก เอง · สัญญาณชีพวัดใหม่</p>}

        {/* 2 ช่องเลือกอยู่บนสุดเสมอ: แบบตรวจร่างกาย · คัดลอกจากวันอื่น */}
        <div className="ex-pick2">
          <div className="ex-pick-f"><span className="ex-title">แบบตรวจร่างกาย</span>
            <PickList className="ex-pick" value={typeof f.exam.form === "string" ? f.exam.form : ""} placeholder="เลือกแบบตรวจร่างกาย" aria-label="เลือกแบบตรวจร่างกาย"
              options={[...formOpts, ...(f.exam.form ? [{ value: "", title: "ไม่ใช้แบบตรวจ", tone: "muted" as const }] : [])]} onChange={(v) => { setForm(v); if (v) setFull(true); }} /></div>
          {/* คัดลอกจากปุ่มข้างนอกมาแล้ว = ไม่แสดงช่องนี้ (กันสับสน) */}
          {!ed && !t.copy && past.length > 0 && <div className="ex-pick-f"><span className="ex-title">คัดลอกจากวันอื่น</span>
            <div className="ex-copy">
              <PickList className="pk-copy-pick" value={pick} onChange={setPick} aria-label="เลือกวันที่บันทึกที่จะคัดลอก" title="คัดลอกจากบันทึกครั้งไหน"
                options={past.map((h, i) => ({ value: h.id, title: h.at.slice(0, 16), sub: h.author ?? undefined, badge: i === 0 ? "ครั้งก่อน" : undefined }))} />
              <button type="button" className="btn-soft" onClick={copyFrom}>คัดลอก</button>
            </div></div>}
        </div>
        {!full && area("pe", "Objective - รายละเอียดเพิ่มเติม", "เช่น ROM เข่าขวา 0–110°")}

        {/* วันเวลาที่ทำ = เวลาตอนกดบันทึก (ไม่มีช่องให้เลือก · 9 ธ.ค. 2569) · แก้ไขบันทึกเดิม = คงวันเวลาเดิม แก้ได้แค่นาทีที่ทำ · ไม่ได้เช็คอิน = กรอกนาทีที่ทำ */}
        {(ed || direct) && <div className="pk-dt">
          <label className="pk-num"><span>ระยะเวลาที่ทำ (นาที)</span><span className="pk-num-in"><input type="number" inputMode="numeric" min={1} max={300} value={f.minutes} onChange={(e) => set({ minutes: e.target.value })} aria-label="ระยะเวลาที่ทำ (นาที)" /></span></label>
        </div>}

        {full && <><section className="pk-step is-opt">
          <button type="button" className="pk-step-h" aria-expanded={f.showVit} onClick={() => set({ showVit: !f.showVit })}>
            <h4>{step(1, filled > 0)}สัญญาณชีพ<small>{filled ? `กรอกแล้ว ${filled} ค่า · ` : ""}วัดได้ช่องไหนกรอกช่องนั้น</small></h4>
            <span aria-hidden>{f.showVit ? "−" : "+"}</span>
          </button>
          {f.showVit && <div className="pk-vit3">
            {/* เลิกเก็บ BW/Ht/BMI ในฟอร์ม (11 ธ.ค. 2569) · บันทึกเก่าที่มีค่าเดิมยังเก็บไว้ตอนแก้ไข */}
            {num("sys", "BP Systolic (mmHg)")}{num("dia", "BP Diastolic (mmHg)")}{num("pr", "PR (t/m)")}
            {num("o2", "O₂sat (%)")}{num("bt", "BT (°C)", "0.1")}{num("rr", "RR (t/m)")}
          </div>}
          {warn.length > 0 && <p role="alert" className="pk-vwarn">ตรวจสอบค่าอีกครั้ง · {warn.join(" · ")}</p>}
        </section>

        <section className="pk-step is-opt">
          <button type="button" className="pk-step-h" aria-expanded={f.showTx} onClick={() => set({ showTx: !f.showTx })}>
            <h4>{step(2, txDone)}บันทึกการตรวจรักษา<small>กรอกอย่างน้อย 1 ช่อง</small></h4>
            <span aria-hidden>{f.showTx ? "−" : "+"}</span>
          </button>
          {f.showTx && <>
            {(t.last?.cc || t.last?.dx) && <p className="pk-carry">Subjective และ Diagnosis ดึงจากครั้งก่อนให้แล้ว · แก้ได้</p>}
            {area("cc", "Subjective - อาการและข้อมูลจากผู้รับบริการ", "เช่น ปวดเข่าขวาเวลาเดิน")}
            {/* Objective แบบติ๊กตามแบบฟอร์มตรวจร่างกาย + Body chart (11 ธ.ค. 2569) · ช่องพิมพ์เดิมเป็นรายละเอียดเพิ่มเติม
                แสดงหัวข้อตามแบบตรวจที่เลือกด้านบน · ไม่ใช้แบบตรวจ = เห็นแค่ช่องรายละเอียดเพิ่มเติม */}
            {(f.exam.form || other > 0) && <div className="pk-full ex-wrap"><span className="ex-title">Objective - {f.exam.form ? examForm(f.exam).name : "ผลการตรวจประเมิน"}{f.exam.form ? <small>ติ๊กเฉพาะที่ตรวจ · ใส่รายละเอียดต่อท้ายได้</small> : null}</span>
              {other > 0 && <p className="ex-lost">กรอกไว้ในแบบตรวจอื่น {other} ช่อง · จะไม่ถูกบันทึก · เลือกแบบเดิมกลับเพื่อใช้ค่านั้น</p>}
              {f.exam.form ? <PhysioExam key={String(f.exam.form)} value={f.exam} onChange={(exam) => set({ exam })} /> : null}</div>}
            {area("pe", "Objective - รายละเอียดเพิ่มเติม", "เช่น ROM เข่าขวา 0–110°")}
            {area("dx", "Diagnosis - การวินิจฉัย", "เช่น Knee OA (R)")}
            {area("ix", "Intervention - การบำบัดและฟื้นฟูที่ให้บริการ", "เช่น ฝึกเดิน 30 เมตร · ประคบร้อน 15 นาที")}
            {area("goal", "Goal - เป้าหมาย", "เช่น เดินได้เองด้วย walker 50 เมตร ใน 4 สัปดาห์")}
            {area("plan", "Plan - แผนการบำบัดและฟื้นฟู", "เช่น เพิ่มกำลังกล้ามเนื้อต้นขา 3 ครั้ง/สัปดาห์")}
          </>}
        </section></>}

        {photoStep && <section className="pk-step">
          <h4>{step(full ? 3 : 1, f.photos.length > 0)}แนบรูปภาพ<small>{f.photos.length}/{MAX_PHOTOS} · ไม่มีรูปก็บันทึกได้</small></h4>
          {f.photos.length > 0 && <div className="pk-photos">{f.photos.map((ph, i) => (
            <span key={i}><img src={ph} alt={`รูปงาน ${i + 1}`} /><button type="button" aria-label={`ลบรูปที่ ${i + 1}`} onClick={() => set({ photos: f.photos.filter((_, k) => k !== i) })}>×</button></span>
          ))}</div>}
          {f.photos.length < MAX_PHOTOS && <>
            {testMode && <button type="button" className="pk-test" onClick={async () => set({ photos: [...f.photos, await stamp(testPhoto(`รูปงาน ${f.photos.length + 1}`))] })}>เพิ่มรูปทดสอบ · บัญชีทดลองเท่านั้น</button>}
            <PhotoPicker key={f.photos.length} value="" allowFile={false} label={f.photos.length ? "เพิ่มรูป" : `ถ่ายรูประหว่างทำ${DISC_TH[disc]}`} hint="ระบบประทับชื่อและเวลาลงรูป"
              onChange={async (u) => { if (u) { const ph = await stamp(u); setF((x) => ({ ...x, photos: [...x.photos, ph].slice(0, MAX_PHOTOS) })); } }} />
          </>}
        </section>}

        {/* เอาส่วนลายเซ็นผู้รับบริการ/ญาติออกจากฟอร์ม (11 ธ.ค. 2569) · บันทึกเก่าที่มีลายเซ็นยังแสดงในประวัติ */}
      </div>
    </Modal>
  );
}
