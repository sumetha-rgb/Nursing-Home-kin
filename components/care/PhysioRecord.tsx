"use client";
import { fromText } from "@/components/Toaster";
import { useEffect, useState } from "react";
import { Modal } from "../ui";
import PhotoPicker from "../PhotoPicker";
import { useApp } from "@/lib/app";
import { useSession } from "@/lib/session";
import { stampPhoto } from "@/lib/roster";
import { bmiOf, canEditRec, editLeft, EDIT_DAYS, MAX_PHOTOS, PhysioHistory, PhysioVisit, VITAL_FIELDS, Vitals, vitalsText, vitalWarnings } from "@/lib/physio";

/** เคสที่จะบันทึก (ใช้ได้ทั้ง KinApp และโปรไฟล์ผู้รับบริการในระบบจัดการ) */
export type RecordTarget = {
  courseId: string; courseName: string; used: number; total: number; residentName: string; hn?: string | null; room?: string | null;
  /** ค่าจากครั้งก่อน (ดึงมาเป็นค่าเริ่มต้น) */
  last?: { cc?: string | null; dx?: string | null; pain?: string | null; mobility?: string | null };
  /** เช็คอินแล้ว (KinApp) = บังคับรูปงาน · ไม่มี = บันทึกจากระบบจัดการ ไม่มีส่วนรูป */
  visit?: PhysioVisit;
  /** บันทึกแทนนักกายภาพคนนี้ */
  forName?: string | null;
  /** แก้ไขบันทึกเดิม (ภายใน 7 วัน) · ไม่ตัดคอร์สเพิ่ม ไม่เปลี่ยนรูป */
  edit?: PhysioHistory;
  /** บันทึกครั้งใหม่ โดยเติมค่าจากบันทึกนี้ไว้ก่อน (ปุ่ม คัดลอก) · ยังไม่บันทึกจนกดบันทึกเอง */
  copy?: PhysioHistory;
};
/** cc = Subjective · pe = Objective · dx = Diagnosis · ix = Intervention · goal = Goal · plan = Plan · date/time = วันเวลาที่ทำ */
type F = { photos: string[]; vit: Record<string, string>; cc: string; pe: string; dx: string; ix: string; goal: string; plan: string; showVit: boolean; showTx: boolean; minutes: string; date: string; time: string };
const pad = (n: number) => String(n).padStart(2, "0");
/** ตอนนี้ (เวลาเครื่อง) เป็น { date: YYYY-MM-DD, time: HH:MM } */
const nowParts = () => { const d = new Date(); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; };
/** วันเวลาของบันทึกเดิม: when (YYYY-MM-DD HH:MM) หรือเวลาบันทึก "DD/MM/พ.ศ. HH:MM" */
const partsOf = (h: PhysioHistory) => {
  if (h.when) return { date: h.when.slice(0, 10), time: h.when.slice(11, 16) };
  const m = h.at.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/);
  return m ? { date: `${Number(m[3]) - 543}-${m[2]}-${m[1]}`, time: m[4] } : nowParts();
};
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i)), MINS = Array.from({ length: 60 }, (_, i) => pad(i));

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

/**
 * ฟอร์มบันทึกกายภาพ (ตัดคอร์ส 1 ครั้ง · 8 ธ.ค. 2569): วันที่/เวลาที่ทำ · 1 สัญญาณชีพ BW Ht BMI BT PR RR O₂sat BP (เตือนค่าที่เป็นไปไม่ได้)
 *  · 2 บันทึกการตรวจรักษา Subjective Objective Diagnosis Intervention Goal Plan · 3 รูปงาน (เฉพาะเมื่อเช็คอิน)
 *  เลิกใช้ส่วน "ผลการทำกายภาพ" (กิจกรรม การเคลื่อนไหว ความปวด ADL) · บันทึกเก่าที่มีค่าเหล่านี้ยังแสดงในประวัติ
 *  อาการสำคัญ/วินิจฉัยดึงจากครั้งก่อน · onSaved ได้ { used, total } จาก server
 *  คัดลอกจากบันทึกเดิม (26 พ.ย. 2569): เลือกวันที่ (ครั้งก่อน หรือวันไหนก็ได้ ทุกคอร์สของผู้รับบริการคนนี้) → เติมบันทึกการตรวจรักษา
 *   สัญญาณชีพ และรูป ไม่คัดลอก (วัดใหม่ทุกครั้ง)
 */
export default function PhysioRecordModal({ target, testMode = false, onClose, onSaved }: {
  target: RecordTarget | null; testMode?: boolean; onClose: () => void; onSaved: (x: { used: number; total: number }) => void;
}) {
  const { toast, confirm } = useApp();
  const { user } = useSession();
  const [f, setF] = useState<F | null>(null);
  const [busy, setBusy] = useState(false);
  /** บันทึกเดิมของผู้รับบริการคนนี้ (ล่าสุดก่อน) · เลือกวันที่จะคัดลอก */
  const [past, setPast] = useState<PhysioHistory[]>([]);
  const [pick, setPick] = useState("");
  useEffect(() => {
    setPast([]); setPick("");
    if (!target || target.edit || target.copy) return;
    let live = true;
    fetch(`/api/clinic?op=physio_history&course=${encodeURIComponent(target.courseId)}&resident=1`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] })).then((d) => { if (live) { const l = ((d.items ?? []) as PhysioHistory[]).filter((h) => h.cc || h.pe || h.dx || h.ix || h.goal || h.plan); setPast(l); setPick(l[0]?.id ?? ""); } }).catch(() => {});
    return () => { live = false; };
  }, [target]);
  useEffect(() => {
    if (!target) { setF(null); return; }
    const e = target.edit;
    if (e) {
      // แก้ไข: ค่าเดิมทั้งหมด · บันทึกแบบเก่าที่มีแต่ข้อความรวม = ใส่ไว้ช่องตรวจร่างกาย
      const plain = !(e.cc || e.pe || e.dx || e.plan);
      setF({ photos: [], cc: e.cc ?? "", pe: e.pe ?? (plain ? e.body ?? "" : ""), dx: e.dx ?? "", ix: e.ix ?? "", goal: e.goal ?? "", plan: e.plan ?? "",
        vit: Object.fromEntries(Object.entries(e.vitals ?? {}).filter(([k]) => k !== "bmi").map(([k, v]) => [k, String(v)])), showVit: true, showTx: true, minutes: e.minutes != null ? String(e.minutes) : "", ...partsOf(e) });
      return;
    }
    const c = target.copy;
    if (c) {
      // คัดลอก: บันทึกการตรวจรักษา · สัญญาณชีพวัดใหม่ · วันเวลา = ตอนนี้
      const plain = !(c.cc || c.pe || c.dx || c.plan);
      setF({ photos: [], vit: {}, cc: c.cc ?? "", pe: c.pe ?? (plain ? c.body ?? "" : ""), dx: c.dx ?? "", ix: c.ix ?? "", goal: c.goal ?? "", plan: c.plan ?? "", showVit: true, showTx: true, minutes: "", ...nowParts() });
      return;
    }
    setF({ photos: [], vit: {}, cc: target.last?.cc ?? "", pe: "", dx: target.last?.dx ?? "", ix: "", goal: "", plan: "", showVit: true, showTx: true, minutes: "", ...nowParts() });
  }, [target]);
  if (!target || !f) return null;
  const t = target, ed = t.edit, needPhoto = !!t.visit && !ed, left = ed ? editLeft(ed) : null;
  const set = (p: Partial<F>) => setF({ ...f, ...p });
  const stamp = (u: string) => stampFor(u, "กายภาพ", t.residentName, t.room, user?.name ?? "");
  const vitals = (): Vitals => {
    const o: Vitals = {};
    for (const x of VITAL_FIELDS) { const n = Number(f.vit[x.k]); if (x.k !== "bmi" && f.vit[x.k]?.trim() && Number.isFinite(n) && n > 0) o[x.k] = n; }
    const b = bmiOf(o.bw, o.ht); if (b) o.bmi = b;
    return o;
  };
  const warn = vitalWarnings(vitals());
  const txDone = [f.cc, f.pe, f.dx, f.ix, f.goal, f.plan].some((x) => x.trim());
  const now = nowParts(), when = `${f.date} ${f.time}`, future = when > `${now.date} ${now.time}`;
  const miss = [!f.date && "วันที่", future && "วันเวลาที่ไม่เกินตอนนี้", needPhoto && !f.photos.length && "รูปงาน", !txDone && "บันทึกการตรวจรักษา"].filter(Boolean) as string[];

  const send = async () => {
    const v = vitals();
    // ข้อความรวม (แสดงในตาราง Progress note ของโปรไฟล์ผู้รับบริการ)
    const body = [f.cc && `S: ${f.cc}`, f.pe && `O: ${f.pe}`, f.dx && `Dx: ${f.dx}`, f.ix && `Intervention: ${f.ix}`, f.goal && `Goal: ${f.goal}`, f.plan && `Plan: ${f.plan}`, vitalsText(v) && `สัญญาณชีพ: ${vitalsText(v)}`].filter(Boolean).join("\n");
    const tx = { vitals: v, cc: f.cc, pe: f.pe, dx: f.dx, ix: f.ix, goal: f.goal, plan: f.plan, when };
    setBusy(true);
    if (ed) {
      const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        op: "physio_edit", id: ed.id, body, data: { ...tx, minutes: f.minutes.trim() ? Number(f.minutes) : null },
      }) });
      const x = await r.json().catch(() => ({}));
      setBusy(false);
      if (!r.ok) return toast({ ...fromText(x.error || "แก้ไขไม่สำเร็จ"), type: "warn" });
      toast(`แก้ไข${ed.title ?? "บันทึกกายภาพ"}แล้ว · เก็บประวัติการแก้ไขไว้`);
      return onSaved({ used: t.used, total: t.total });
    }
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      op: "course_use", courseId: t.courseId, ...(t.visit ? { visitId: t.visit.id, photos: f.photos } : {}), body,
      data: { ...tx, minutes: t.visit ? since(t.visit.iso) || null : null },
    }) });
    const x = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return toast({ ...fromText(x.error || "บันทึกไม่สำเร็จ"), type: "warn" });
    toast(`บันทึก${t.residentName} ครั้งที่ ${x.used}/${x.total} แล้ว${x.total - x.used <= 2 ? ` · เหลือ ${x.total - x.used} ครั้ง แจ้งญาติ/ฝ่ายขาย` : ""}`);
    onSaved(x);
  };
  const save = () => {
    if (miss.length) return toast(`กรุณากรอก${miss.join("และ")}`);
    // ค่าสัญญาณชีพที่เป็นไปไม่ได้ → ถามยืนยันก่อน (กันพิมพ์ผิด)
    if (warn.length) return confirm({ title: "ตรวจสอบค่าสัญญาณชีพ", message: `ค่าเหล่านี้ผิดปกติมาก อาจพิมพ์ผิด: ${warn.join(" · ")} · ยืนยันบันทึกตามนี้?`, okLabel: "ยืนยันบันทึก", onOk: send });
    send();
  };

  const num = (k: string, label: string, step = "1") => (
    <label className="pk-num"><span>{label}</span><span className="pk-num-in"><input type="number" inputMode="decimal" step={step} min={0} value={f.vit[k] ?? ""} onChange={(e) => set({ vit: { ...f.vit, [k]: e.target.value } })} aria-label={label} /></span></label>
  );
  const area = (k: "cc" | "pe" | "dx" | "ix" | "goal" | "plan", label: string, ph: string) => (
    <label className="pk-full">{label}<textarea rows={3} value={f[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<F>)} placeholder={ph} /></label>
  );
  const filled = VITAL_FIELDS.filter((x) => x.k !== "bmi" && f.vit[x.k]?.trim()).length;
  const bmi = bmiOf(Number(f.vit.bw) || undefined, Number(f.vit.ht) || undefined);
  /** คัดลอกจากบันทึกที่เลือก (ทับช่องบันทึกการตรวจรักษา) */
  const copyFrom = () => {
    const h = past.find((x) => x.id === pick);
    if (!h) return;
    const plain = !(h.cc || h.pe || h.dx || h.plan);
    const run = () => { set({ cc: h.cc ?? "", pe: h.pe ?? (plain ? h.body ?? "" : ""), dx: h.dx ?? "", ix: h.ix ?? "", goal: h.goal ?? "", plan: h.plan ?? "" }); toast(`คัดลอกจากบันทึก ${h.at.slice(0, 16)} แล้ว · ตรวจแก้ให้ตรงกับวันนี้ก่อนบันทึก`); };
    if ((["pe", "ix", "goal", "plan"] as const).some((k) => f[k].trim() && f[k] !== (h[k] ?? ""))) return confirm({ title: "คัดลอกทับที่กรอกไว้", message: "บันทึกการตรวจรักษามีข้อความแล้ว · คัดลอกทับใช่หรือไม่", okLabel: "คัดลอกทับ", onOk: run });
    run();
  };
  const step = (n: number, done: boolean) => <i className={done ? "is-done" : ""}>{done ? "✓" : n}</i>;
  return (
    <Modal open title={`${ed ? "แก้ไขบันทึกกายภาพ" : "บันทึกกายภาพ"} · ${t.residentName || t.courseName}`} onClose={onClose}
      footer={<>{miss.length > 0 && <span className="pk-miss">ยังขาด: {miss.join(" · ")}</span>}
        <button className="btn-soft" onClick={onClose}>ยกเลิก</button>
        <button className="btn-primary" disabled={busy || miss.length > 0 || (!!ed && !left?.open)} onClick={save}>{busy ? "กำลังบันทึก…" : ed ? "บันทึกการแก้ไข" : "บันทึก · ตัดคอร์ส 1 ครั้ง"}</button></>}>
      <div className="pk-form pk-rec">
        {ed ? <>
          <p className="pk-who-line"><b>{ed.title ?? t.courseName}</b> · บันทึกเมื่อ {ed.at}{ed.author ? ` โดย ${ed.author}` : ""}</p>
          <p className="pk-editwarn is-box">{left?.open ? `แก้ไขได้อีก ${left.days} วัน (ถึง ${left.until}) · ` : ""}แก้ไขได้ภายใน {EDIT_DAYS} วันหลังบันทึกเท่านั้น · ทุกการแก้ไขเก็บค่าก่อน-หลังไว้ในบันทึกการใช้งาน · จำนวนครั้งและรูปไม่เปลี่ยน</p>
        </> : <p className="pk-who-line"><b>{t.residentName || t.courseName}</b>{t.hn ? ` · ${t.hn}` : ""} · ครั้งที่ {t.used + 1}/{t.total}{t.visit ? ` · เช็คอิน ${t.visit.at} น.` : ""}{t.forName ? ` · บันทึกแทน ${t.forName}` : ""}</p>}
        {t.copy && !ed && <p className="pk-copied"><b>คัดลอกจากบันทึก {t.copy.at.slice(0, 16)}{t.copy.author ? ` · ${t.copy.author}` : ""}</b> ยังไม่บันทึก · ตรวจแก้ให้ตรงกับวันนี้ แล้วกด บันทึก เอง · สัญญาณชีพวัดใหม่</p>}

        <div className="pk-dt">
          <label className="pk-num"><span>วันที่</span><input type="date" value={f.date} max={now.date} onChange={(e) => set({ date: e.target.value })} aria-label="วันที่ทำ" /></label>
          <label className="pk-num"><span>เวลาบันทึก</span><span className="pk-time">
            <select value={f.time.slice(0, 2)} onChange={(e) => set({ time: `${e.target.value}:${f.time.slice(3, 5)}` })} aria-label="ชั่วโมง">{HOURS.map((h) => <option key={h}>{h}</option>)}</select>
            <b>:</b>
            <select value={f.time.slice(3, 5)} onChange={(e) => set({ time: `${f.time.slice(0, 2)}:${e.target.value}` })} aria-label="นาที">{MINS.map((m) => <option key={m}>{m}</option>)}</select>
          </span></label>
          {ed && <label className="pk-num"><span>ระยะเวลาที่ทำ (นาที)</span><span className="pk-num-in"><input type="number" inputMode="numeric" min={1} max={300} value={f.minutes} onChange={(e) => set({ minutes: e.target.value })} aria-label="ระยะเวลาที่ทำ (นาที)" /></span></label>}
          {future && <p role="alert" className="pk-vwarn">วันเวลาเลยเวลาปัจจุบัน · เลือกใหม่</p>}
        </div>

        <section className="pk-step is-opt">
          <button type="button" className="pk-step-h" aria-expanded={f.showVit} onClick={() => set({ showVit: !f.showVit })}>
            <h4>{step(1, filled > 0)}สัญญาณชีพ / ข้อมูลร่างกาย<small>{filled ? `กรอกแล้ว ${filled} ค่า · ` : ""}วัดได้ช่องไหนกรอกช่องนั้น · BMI คำนวณให้เองจากน้ำหนักและส่วนสูง</small></h4>
            <span aria-hidden>{f.showVit ? "−" : "+"}</span>
          </button>
          {f.showVit && <div className="pk-vit3">
            {num("bw", "BW (kg.)", "0.1")}{num("ht", "Ht (cm.)", "0.1")}
            <label className="pk-num"><span>BMI</span><span className="pk-num-in is-auto"><input value={bmi ?? ""} readOnly tabIndex={-1} placeholder="อัตโนมัติ" aria-label="BMI คำนวณอัตโนมัติ" /></span></label>
            {num("bt", "BT (°C)", "0.1")}{num("pr", "PR (t/m)")}{num("rr", "RR (t/m)")}
            {num("o2", "O₂sat (%)")}{num("sys", "BP Systolic (mmHg)")}{num("dia", "BP Diastolic (mmHg)")}
          </div>}
          {warn.length > 0 && <p role="alert" className="pk-vwarn">ตรวจสอบค่าอีกครั้ง · {warn.join(" · ")}</p>}
        </section>

        <section className="pk-step is-opt">
          <button type="button" className="pk-step-h" aria-expanded={f.showTx} onClick={() => set({ showTx: !f.showTx })}>
            <h4>{step(2, txDone)}บันทึกการตรวจรักษา<small>กรอกอย่างน้อย 1 ช่อง</small></h4>
            <span aria-hidden>{f.showTx ? "−" : "+"}</span>
          </button>
          {f.showTx && <>
            {/* คัดลอกจากปุ่มข้างนอกมาแล้ว = ไม่แสดงแถบนี้ (กันสับสน) */}
            {!ed && !t.copy && past.length > 0 && <div className="pk-copy">
              <span>คัดลอกจาก</span>
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="เลือกวันที่บันทึกที่จะคัดลอก">
                {past.map((h, i) => <option key={h.id} value={h.id}>{i === 0 ? "ครั้งก่อน · " : ""}{h.at.slice(0, 16)}{h.author ? ` · ${h.author}` : ""}</option>)}
              </select>
              <button type="button" className="btn-soft" onClick={copyFrom}>คัดลอก</button>
              <small>เติมบันทึกการตรวจรักษา · สัญญาณชีพวัดใหม่</small>
            </div>}
            {(t.last?.cc || t.last?.dx) && <p className="pk-carry">Subjective และ Diagnosis ดึงจากครั้งก่อนให้แล้ว · แก้ได้</p>}
            {area("cc", "Subjective - อาการและข้อมูลจากผู้รับบริการ", "เช่น ปวดเข่าขวาเวลาเดิน")}
            {area("pe", "Objective - ผลการตรวจประเมิน", "เช่น ROM เข่าขวา 0–110° · กำลังกล้ามเนื้อ 4/5")}
            {area("dx", "Diagnosis - การวินิจฉัย", "เช่น Knee OA (R)")}
            {area("ix", "Intervention - การบำบัดและฟื้นฟูที่ให้บริการ", "เช่น ฝึกเดิน 30 เมตร · ประคบร้อน 15 นาที")}
            {area("goal", "Goal - เป้าหมาย", "เช่น เดินได้เองด้วย walker 50 เมตร ใน 4 สัปดาห์")}
            {area("plan", "Plan - แผนการบำบัดและฟื้นฟู", "เช่น เพิ่มกำลังกล้ามเนื้อต้นขา 3 ครั้ง/สัปดาห์")}
          </>}
        </section>

        {needPhoto && <section className="pk-step">
          <h4>{step(3, f.photos.length > 0)}แนบรูปภาพ<small>{f.photos.length}/{MAX_PHOTOS} · อย่างน้อย 1 รูป</small></h4>
          {f.photos.length > 0 && <div className="pk-photos">{f.photos.map((ph, i) => (
            <span key={i}><img src={ph} alt={`รูปงาน ${i + 1}`} /><button type="button" aria-label={`ลบรูปที่ ${i + 1}`} onClick={() => set({ photos: f.photos.filter((_, k) => k !== i) })}>×</button></span>
          ))}</div>}
          {f.photos.length < MAX_PHOTOS && <>
            {testMode && <button type="button" className="pk-test" onClick={async () => set({ photos: [...f.photos, await stamp(testPhoto(`รูปงาน ${f.photos.length + 1}`))] })}>เพิ่มรูปทดสอบ · บัญชีทดลองเท่านั้น</button>}
            <PhotoPicker key={f.photos.length} value="" allowFile={false} label={f.photos.length ? "เพิ่มรูป" : "ถ่ายรูประหว่างทำกายภาพ"} hint="ระบบประทับชื่อและเวลาลงรูป"
              onChange={async (u) => { if (u) { const ph = await stamp(u); setF((x) => (x ? { ...x, photos: [...x.photos, ph].slice(0, MAX_PHOTOS) } : x)); } }} />
          </>}
        </section>}
      </div>
    </Modal>
  );
}
