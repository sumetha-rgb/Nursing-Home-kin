"use client";
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Field, Modal } from "../ui";
import Icon from "../Icon";
import PhotoPicker from "../PhotoPicker";
import { useApp } from "@/lib/app";
import { RECORDS, TMSE, type RecordKind, type ResidentRecord } from "@/lib/clinic";

const MAX_PHOTOS = 6;
type Draft = { date: string; title: string; score: string; note: string; photos: string[]; form: boolean; tm: string[] };
const todayTh = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const thDay = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${Number(d.slice(0, 4)) + 543}` : "-");
const photoSrc = (id: string, i: number) => `/api/clinic?op=record_photo&id=${encodeURIComponent(id)}&i=${i}`;

/**
 * ผลตรวจรายบุคคล 1 ชนิด (หน้าแยกในประวัติผู้รับบริการ · 9 ธ.ค. 2569): การรับรู้ความจำ TMSE · ผลแลป · X-ray
 *  แต่ละครั้ง = วันที่ หัวข้อ (คะแนน TMSE) รูปหลายรูป บันทึก · เรียงล่าสุดก่อน · TMSE แสดงคะแนนเทียบครั้งก่อน
 */
export default function ResidentRecords({ residentId, kind }: { residentId: string; kind: RecordKind }) {
  const cfg = RECORDS[kind];
  const { toast, confirm } = useApp();
  const [items, setItems] = useState<ResidentRecord[] | null>(null);
  const [perm, setPerm] = useState({ add: false, del: false });
  const [err, setErr] = useState("");
  const [f, setF] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const load = useCallback(() => {
    fetch(`/api/clinic?op=records&kind=${kind}&resident=${encodeURIComponent(residentId)}`, { cache: "no-store" })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "โหลดไม่สำเร็จ"); return d; })
      .then((d) => { setItems(d.items ?? []); setPerm({ add: !!d.canAdd, del: !!d.canDelete }); setErr(d.notReady ? "หน้านี้พร้อมใช้หลังผู้ดูแลระบบอัปเดตฐานข้อมูล" : ""); })
      .catch((e) => { setItems([]); setErr((e as Error).message); });
  }, [residentId, kind]);
  useEffect(() => { setItems(null); setF(null); load(); }, [load]);

  const save = async () => {
    if (!f || busy) return;
    const form = !!cfg.score && f.form;
    if (!form && !f.photos.length && !f.note.trim()) return toast("กรุณาแนบรูปหรือเขียนบันทึกอย่างน้อย 1 อย่าง");
    setBusy(true);
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "record_add", residentId, kind, date: f.date, title: f.title, note: f.note, photos: f.photos, ...(form ? { tmse: f.tm } : {}) }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) return toast(d.error || "บันทึกไม่สำเร็จ");
    toast(`บันทึก${cfg.title}แล้ว`); setF(null); load();
  };
  const remove = (x: ResidentRecord) => confirm({ title: `ลบ${cfg.title}`, danger: true, okLabel: "ลบ",
    message: `ลบ${cfg.title}${x.title ? ` "${x.title}"` : ""} วันที่ ${thDay(x.date)} ใช่หรือไม่ · รูปและบันทึกของครั้งนี้จะหายไป`,
    onOk: async () => {
      const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "record_delete", id: x.id }) }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      if (!r?.ok) return toast(d.error || "ลบไม่สำเร็จ");
      toast("ลบแล้ว"); load();
    } });

  const scored = (items ?? []).filter((x) => x.score !== null);
  return (
    <section className="profile-box">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="!mb-0">{cfg.title} <small className="font-normal text-gold-500">{cfg.hint}</small></h4>
        {perm.add && !f && <button type="button" className="btn-primary !py-2 print-hide" onClick={() => setF({ date: todayTh(), title: "", score: "", note: "", photos: [], form: true, tm: [] })}>
          <Icon name="plus" className="h-4 w-4" /> บันทึก{cfg.tab}</button>}
      </div>
      {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{err}</p>}
      {cfg.score && scored.length > 0 && (
        <p className="mt-3 text-sm text-gold-700">คะแนนล่าสุด <b className={`text-lg ${scored[0].score! <= cfg.score.cut ? "text-red-700" : "text-emerald-700"}`}>{scored[0].score}/{cfg.score.max}</b>
          {scored[1] && <> · ครั้งก่อน {scored[1].score} ({thDay(scored[1].date)}) {scored[0].score! > scored[1].score! ? "↑ ดีขึ้น" : scored[0].score! < scored[1].score! ? "↓ ลดลง" : "เท่าเดิม"}</>}
          <span className="block text-xs text-gold-500">{cfg.score.low}</span></p>
      )}
      {items === null ? <p className="py-6 text-center text-sm text-gold-500">กำลังโหลด…</p>
        : !items.length && !err ? <p className="py-6 text-center text-sm text-gold-500">ยังไม่มี{cfg.title}{perm.add ? ` · กด "บันทึก${cfg.tab}"` : ""}</p>
        : <ol className="mt-3 space-y-3">{items.map((x) => (
          <li key={x.id} className="rounded-2xl border border-cream-300 bg-white p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <b className="text-gold-900">{thDay(x.date)}{x.title ? ` · ${x.title}` : ""}</b>
                <p className="text-xs text-gold-500">บันทึก {x.at}{x.author ? ` · ${x.author}` : ""}</p>
              </div>
              {x.score !== null && cfg.score && <span className={`rounded-full px-3 py-1 text-sm font-semibold ${x.score <= cfg.score.cut ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{x.score}/{cfg.score.max} คะแนน</span>}
            </div>
            {x.note && <p className="mt-2 whitespace-pre-line text-sm text-gold-900">{x.note}</p>}
            {x.n > 0 && <div className="pk-thumbs mt-2">{Array.from({ length: x.n }, (_, i) => (
              <button key={i} type="button" onClick={() => setZoom(photoSrc(x.id, i))}><img src={photoSrc(x.id, i)} alt={`${cfg.title} รูปที่ ${i + 1}`} loading="lazy" /><span>รูป {i + 1}</span></button>))}</div>}
            {(x.mine || perm.del) && <button type="button" className="row-action danger mt-2 print-hide" onClick={() => remove(x)}>ลบ</button>}
          </li>))}</ol>}

      <Modal open={!!f} title={`บันทึก${cfg.title}`} onClose={() => setF(null)}
        footer={<><button className="btn-soft" onClick={() => setF(null)}>ยกเลิก</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button></>}>
        {f && <div className="form-grid">
          <Field label="วันที่ตรวจ"><input type="date" value={f.date} max={todayTh()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label={cfg.titleLabel}><input value={f.title} placeholder={cfg.titlePh} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          {cfg.score && <TmseForm f={f} setF={setF} cut={cfg.score.cut} low={cfg.score.low} />}
          {/* บอกให้ชัดว่ารูปอะไร · TMSE ทำในระบบแล้วรูปไม่บังคับ (แนบภาพที่วาด/ข้อความที่เขียนได้) */}
          <Field label={kind === "tmse" ? (f.form ? `รูปประกอบ (ไม่บังคับใส่ · ไม่เกิน ${MAX_PHOTOS} รูป)` : `รูปแบบประเมิน TMSE (ไม่เกิน ${MAX_PHOTOS} รูป)`)
            : `${kind === "lab" ? "รูปใบผลแลป" : "รูปฟิล์มหรือใบผลอ่าน"} (ไม่เกิน ${MAX_PHOTOS} รูป)`} className="md:col-span-2">
            {kind === "tmse" && <p className="field-hint !mt-0 mb-2">{f.form ? "เช่น ภาพที่ผู้รับบริการวาดตามแบบ" : "ถ่ายแบบประเมินที่ทำบนกระดาษให้เห็นคะแนนครบทุกหน้า"}</p>}
            {f.photos.length > 0 && <div className="pk-thumbs mb-2">{f.photos.map((p, i) => (
              <button key={i} type="button" title="กดเพื่อเอารูปนี้ออก" onClick={() => setF({ ...f, photos: f.photos.filter((_, k) => k !== i) })}><img src={p} alt={`รูปที่ ${i + 1}`} /><span>เอาออก ✕</span></button>))}</div>}
            {f.photos.length < MAX_PHOTOS && <PhotoPicker key={f.photos.length} value="" label={f.photos.length ? "เพิ่มรูป" : "ถ่ายรูป / เลือกรูป"} onChange={(p) => p && setF((cur) => (cur ? { ...cur, photos: [...cur.photos, p].slice(0, MAX_PHOTOS) } : cur))} />}
          </Field>
          <Field label={cfg.score && f.form ? "บันทึกเพิ่มเติม (ระบบสรุปคะแนนรายด้านไว้ให้แล้ว)" : "บันทึก"} className="md:col-span-2"><textarea rows={4} value={f.note} placeholder={kind === "lab" ? "เช่น Hb 10.2 ต่ำ · Cr 1.4 สูงเล็กน้อย · แจ้งแพทย์แล้ว" : kind === "xray" ? "เช่น ผลอ่าน: no active pulmonary infiltration" : "เช่น ร่วมมือดี · ตาพร่ามัว วาดภาพลำบาก"} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!zoom} title={cfg.title} onClose={() => setZoom(null)} footer={<button className="btn-primary" onClick={() => setZoom(null)}>ปิด</button>}>
        {zoom && <img src={zoom} alt={cfg.title} className="pk-zoom" />}
      </Modal>
    </section>
  );
}

/**
 * แบบประเมิน TMSE แบบติ๊กข้อ (9 ธ.ค. 2569): 6 ด้าน 30 ข้อ ติ๊กข้อที่ตอบถูก/ทำได้ · รวมคะแนนสดที่แถบล่าง (ค้างไว้ขณะเลื่อน)
 *  แต่ละด้านมีปุ่ม "ได้ครบ" / "ล้าง" · เลือก "แนบรูปอย่างเดียว" ได้ถ้าประเมินบนกระดาษแล้วไม่ต้องการใส่คะแนน
 */
function TmseForm({ f, setF, cut, low }: { f: Draft; setF: Dispatch<SetStateAction<Draft | null>>; cut: number; low: string }) {
  const on = new Set(f.tm);
  const total = on.size, max = TMSE.reduce((n, g) => n + g.items.length, 0);
  const put = (ids: string[], v: boolean) => setF((cur) => { if (!cur) return cur; const s = new Set(cur.tm); ids.forEach((x) => (v ? s.add(x) : s.delete(x))); return { ...cur, tm: Array.from(s) }; });
  const none = total === 0;
  return (
    <div className="md:col-span-2">
      <div className="segmented-tabs mb-3 max-w-full" role="radiogroup" aria-label="วิธีบันทึก TMSE">
        {([[true, "ทำแบบประเมินในระบบ"], [false, "แนบรูปแบบประเมินอย่างเดียว"]] as const).map(([v, t]) => (
          <button key={t} type="button" role="radio" aria-checked={f.form === v} className={f.form === v ? "is-selected" : ""} onClick={() => setF((cur) => (cur ? { ...cur, form: v } : cur))}>{t}</button>))}
      </div>
      {f.form && <>
        <ol className="space-y-3">{TMSE.map((g, i) => { const ids = g.items.map((_, k) => `${i}.${k}`); const got = ids.filter((x) => on.has(x)).length; return (
          <li key={g.en} className="rounded-2xl border border-cream-300 bg-cream-50/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-gold-900">{i + 1}. {g.th} <small className="font-normal text-gold-500">{g.en}</small></b>
              <span className="flex items-center gap-1.5">
                <span className="rounded-full bg-white px-2.5 py-0.5 text-sm font-semibold text-gold-800 tabular-nums">{got}/{ids.length}</span>
                <button type="button" className="row-action" onClick={() => put(ids, got < ids.length)}>{got < ids.length ? "ได้ครบ" : "ล้าง"}</button>
              </span>
            </div>
            <p className="mb-2 mt-0.5 text-xs text-gold-500">{g.how}</p>
            <div className="grid gap-1.5 sm:grid-cols-2">{g.items.map((x, k) => { const id = ids[k], c = on.has(id); return (
              <button key={id} type="button" role="checkbox" aria-checked={c} onClick={() => put([id], !c)}
                className={`flex min-h-[46px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition ${c ? "border-gold-700 bg-cream-100" : "border-cream-300 bg-white hover:border-gold-300"}`}>
                <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-[13px] leading-none ${c ? "border-gold-700 bg-gold-700 text-white" : "border-gold-300 bg-white"}`}>{c ? "✓" : ""}</span>
                <span className={`min-w-0 text-sm leading-snug ${c ? "font-semibold text-gold-900" : "text-gold-800"}`}>{x.q}</span></button>); })}</div>
          </li>); })}</ol>
        <div className={`sticky bottom-0 z-10 mt-2 flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-sm shadow-sm ${none ? "border-cream-300 bg-white text-gold-700" : total <= cut ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`} aria-live="polite">
          <span className="whitespace-nowrap">คะแนนรวม <b className="text-base tabular-nums">{total}</b>/{max}</span>
          {none ? <span className="text-xs text-gold-500">ติ๊กข้อที่ตอบถูก</span>
            : <b className="whitespace-nowrap text-[13px]" title={total <= cut ? low : undefined}>{total <= cut ? "สงสัยภาวะสมองเสื่อม" : "ปกติ"}</b>}
        </div>
      </>}
    </div>
  );
}
