"use client";
import { useCallback, useEffect, useState } from "react";
import { Field, Modal } from "../ui";
import Icon from "../Icon";
import PhotoPicker from "../PhotoPicker";
import { useApp } from "@/lib/app";
import { RECORDS, type RecordKind, type ResidentRecord } from "@/lib/clinic";

const MAX_PHOTOS = 6;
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
  const [f, setF] = useState<{ date: string; title: string; score: string; note: string; photos: string[] } | null>(null);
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
    if (cfg.score && f.score.trim() && !(Number(f.score) >= 0 && Number(f.score) <= cfg.score.max && Number.isInteger(Number(f.score)))) return toast(`คะแนนต้องเป็นเลขเต็ม 0–${cfg.score.max}`);
    if (!f.photos.length && !f.note.trim() && !f.score.trim()) return toast("กรุณาแนบรูป ใส่คะแนน หรือเขียนบันทึกอย่างน้อย 1 อย่าง");
    setBusy(true);
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "record_add", residentId, kind, date: f.date, title: f.title, score: f.score, note: f.note, photos: f.photos }) }).catch(() => null);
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
        {perm.add && !f && <button type="button" className="btn-primary !py-2 print-hide" onClick={() => setF({ date: todayTh(), title: "", score: "", note: "", photos: [] })}>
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
          {cfg.score && <Field label={`คะแนน (0–${cfg.score.max})`}><input type="number" inputMode="numeric" min={0} max={cfg.score.max} value={f.score} placeholder={`เช่น ${cfg.score.cut + 3}`} onChange={(e) => setF({ ...f, score: e.target.value })} />
            {f.score.trim() !== "" && Number(f.score) <= cfg.score.cut && <p className="field-hint !text-red-700">{cfg.score.low}</p>}</Field>}
          <Field label={cfg.titleLabel} className={cfg.score ? "md:col-span-2" : ""}><input value={f.title} placeholder={cfg.titlePh} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label={`รูป (ไม่เกิน ${MAX_PHOTOS} รูป)`} className="md:col-span-2">
            {f.photos.length > 0 && <div className="pk-thumbs mb-2">{f.photos.map((p, i) => (
              <button key={i} type="button" title="กดเพื่อเอารูปนี้ออก" onClick={() => setF({ ...f, photos: f.photos.filter((_, k) => k !== i) })}><img src={p} alt={`รูปที่ ${i + 1}`} /><span>เอาออก ✕</span></button>))}</div>}
            {f.photos.length < MAX_PHOTOS && <PhotoPicker key={f.photos.length} value="" label={f.photos.length ? "เพิ่มรูป" : "ถ่ายรูป / เลือกรูป"} onChange={(p) => p && setF((cur) => (cur ? { ...cur, photos: [...cur.photos, p].slice(0, MAX_PHOTOS) } : cur))} />}
          </Field>
          <Field label="บันทึก" className="md:col-span-2"><textarea rows={4} value={f.note} placeholder={kind === "lab" ? "เช่น Hb 10.2 ต่ำ · Cr 1.4 สูงเล็กน้อย · แจ้งแพทย์แล้ว" : kind === "xray" ? "เช่น ผลอ่าน: no active pulmonary infiltration" : "เช่น ผิดด้านการจำและการคำนวณ"} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!zoom} title={cfg.title} onClose={() => setZoom(null)} footer={<button className="btn-primary" onClick={() => setZoom(null)}>ปิด</button>}>
        {zoom && <img src={zoom} alt={cfg.title} className="pk-zoom" />}
      </Modal>
    </section>
  );
}
