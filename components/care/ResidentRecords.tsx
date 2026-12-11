"use client";
import { Fragment, useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Field, Modal } from "../ui";
import Icon from "../Icon";
import PhotoPicker from "../PhotoPicker";
import { useApp } from "@/lib/app";
import { ADL_TESTS, RECORDS, TMSE, type AdlData, type RecordKind, type ResidentRecord } from "@/lib/clinic";
import { hasDetail, scoreTest, TESTS } from "@/lib/rehabTests";
import { ptMeasure } from "@/lib/rehabEval";
import RehabTest from "./RehabTest";

const MAX_PHOTOS = 6;
type Draft = { date: string; title: string; score: string; note: string; photos: string[]; form: boolean; tm: string[]; tests: Record<string, string> };
const todayTh = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const thDay = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${Number(d.slice(0, 4)) + 543}` : "-");
/** "บันทึก" + ชื่อ · ชื่อขึ้นต้นด้วยอักษรอังกฤษเว้นวรรค (บันทึก ADL · บันทึก X-ray) */
const verb = (x: string) => `บันทึก${/^[A-Za-z]/.test(x) ? " " : ""}${x}`;
const photoSrc = (id: string, i: number) => `/api/clinic?op=record_photo&id=${encodeURIComponent(id)}&i=${i}`;

/**
 * ผลตรวจรายบุคคล 1 ชนิด (หน้าแยกในประวัติผู้รับบริการ · 9 ธ.ค. 2569): การรับรู้ความจำ TMSE · ผลแลป · X-ray · ADL
 *  แต่ละครั้ง = วันที่ หัวข้อ (คะแนน TMSE) รูปหลายรูป บันทึก · เรียงล่าสุดก่อน · TMSE แสดงคะแนนเทียบครั้งก่อน
 *  ADL (11 ธ.ค. 2569): ทำแบบทดสอบ Barthel / MORSE · บันทึกซ้ำได้ แต่ละครั้งเป็นรายการใหม่ · แสดงของเดือนนี้ ล่าสุดก่อน (เดือนก่อน ๆ กดดูได้)
 */
const blank = (): Draft => ({ date: todayTh(), title: "", score: "", note: "", photos: [], form: true, tm: [], tests: {} });

export default function ResidentRecords({ residentId, kind }: { residentId: string; kind: RecordKind }) {
  const cfg = RECORDS[kind];
  const { toast, confirm } = useApp();
  const [items, setItems] = useState<ResidentRecord[] | null>(null);
  const [perm, setPerm] = useState({ add: false, del: false });
  const [err, setErr] = useState("");
  const [f, setF] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [older, setOlder] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    fetch(`/api/clinic?op=records&kind=${kind}&resident=${encodeURIComponent(residentId)}`, { cache: "no-store" })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "โหลดไม่สำเร็จ"); return d; })
      .then((d) => { setItems(d.items ?? []); setPerm({ add: !!d.canAdd, del: !!d.canDelete }); setErr(d.notReady ? "หน้านี้พร้อมใช้หลังผู้ดูแลระบบอัปเดตฐานข้อมูล" : ""); })
      .catch((e) => { setItems([]); setErr((e as Error).message); });
  }, [residentId, kind]);
  // ADL: แบบทดสอบแสดงบนหน้าเลย (ไม่ต้องกดปุ่มเปิดหน้าต่าง) · บันทึกแล้วล้างฟอร์มเป็นครั้งใหม่ ไม่ทับครั้งก่อน
  useEffect(() => { setItems(null); setF(kind === "adl" ? blank() : null); setOlder(false); load(); }, [load, kind]);

  const save = async () => {
    if (!f || busy) return;
    const form = !!cfg.score && f.form;
    const adl = kind === "adl";
    if (adl) {
      const rs = ADL_TESTS.map((k) => ({ k, ...scoreTest(TESTS[k], f.tests[k]) })).filter((x) => hasDetail(x.d));
      const part = rs.find((x) => x.total === null);
      if (part) return toast(`${ptMeasure(part.k)?.label ?? part.k} ยังตอบไม่ครบ (${part.got}/${part.of} ข้อ)`);
      if (!rs.length) return toast("กรุณาทำแบบทดสอบอย่างน้อย 1 อย่าง (Barthel Index หรือ MORSE)");
    } else if (!form && !f.photos.length && !f.note.trim()) return toast("กรุณาแนบรูปหรือเขียนบันทึกอย่างน้อย 1 อย่าง");
    setBusy(true);
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "record_add", residentId, kind, date: f.date, title: f.title, note: f.note, photos: f.photos, ...(form ? { tmse: f.tm } : {}), ...(adl ? { tests: f.tests } : {}) }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) return toast(d.error || "บันทึกไม่สำเร็จ");
    toast(adl ? "บันทึก ADL แล้ว (เป็นรายการใหม่ ไม่ทับครั้งก่อน)" : `${verb(cfg.title)}แล้ว`); setF(adl ? blank() : null); setOlder(false); load();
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
  // ADL: แสดงเฉพาะของเดือนนี้ (ตามวันที่ประเมิน) ล่าสุดก่อน · เดือนก่อน ๆ ซ่อนไว้ กดดูได้
  const month = todayTh().slice(0, 7);
  const isAdl = kind === "adl";
  const thisMonth = (items ?? []).filter((x) => (x.date ?? "").slice(0, 7) === month);
  const shown = isAdl && !older ? thisMonth : items ?? [];
  const nOlder = (items ?? []).length - thisMonth.length;
  const dirty = !!f && (f.title.trim() !== "" || Object.values(f.tests).some((v) => v && v !== "{}"));
  const body = f && <div className="form-grid">
    <Field label="วันที่ตรวจ"><input type="date" value={f.date} max={todayTh()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
    {!isAdl && <Field label={cfg.titleLabel}><input value={f.title} placeholder={cfg.titlePh} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>}
    {cfg.score && <TmseForm f={f} setF={setF} cut={cfg.score.cut} low={cfg.score.low} />}
    {isAdl && <AdlForm f={f} setF={setF} />}
    {/* ADL ไม่มีรูป/บันทึกเพิ่มเติม (ผู้ใช้ขอ 11 ธ.ค. 2569) · TMSE ทำในระบบแล้วรูปไม่บังคับ */}
    {!isAdl && <>
    <Field label={kind === "tmse" ? (f.form ? `รูปประกอบ (ไม่บังคับใส่ · ไม่เกิน ${MAX_PHOTOS} รูป)` : `รูปแบบประเมิน TMSE (ไม่เกิน ${MAX_PHOTOS} รูป)`)
      : `${kind === "lab" ? "รูปใบผลแลป" : "รูปฟิล์มหรือใบผลอ่าน"} (ไม่เกิน ${MAX_PHOTOS} รูป)`} className="md:col-span-2">
      {kind === "tmse" && <p className="field-hint !mt-0 mb-2">{f.form ? "เช่น ภาพที่ผู้รับบริการวาดตามแบบ" : "ถ่ายแบบประเมินที่ทำบนกระดาษให้เห็นคะแนนครบทุกหน้า"}</p>}
      {f.photos.length > 0 && <div className="pk-thumbs mb-2">{f.photos.map((p, i) => (
        <button key={i} type="button" title="กดเพื่อเอารูปนี้ออก" onClick={() => setF({ ...f, photos: f.photos.filter((_, k) => k !== i) })}><img src={p} alt={`รูปที่ ${i + 1}`} /><span>เอาออก ✕</span></button>))}</div>}
      {f.photos.length < MAX_PHOTOS && <PhotoPicker key={f.photos.length} value="" label={f.photos.length ? "เพิ่มรูป" : "ถ่ายรูป / เลือกรูป"} onChange={(p) => p && setF((cur) => (cur ? { ...cur, photos: [...cur.photos, p].slice(0, MAX_PHOTOS) } : cur))} />}
    </Field>
    <Field label={cfg.score && f.form ? "บันทึกเพิ่มเติม (ระบบสรุปคะแนนรายด้านไว้ให้แล้ว)" : "บันทึก"} className="md:col-span-2"><textarea rows={4} value={f.note} placeholder={kind === "lab" ? "เช่น Hb 10.2 ต่ำ · Cr 1.4 สูงเล็กน้อย · แจ้งแพทย์แล้ว" : kind === "xray" ? "เช่น ผลอ่าน: no active pulmonary infiltration" : "เช่น ร่วมมือดี · ตาพร่ามัว วาดภาพลำบาก"} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
    </>}
  </div>;
  return (
    <section className="profile-box">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="!mb-0">{cfg.title} <small className="font-normal text-gold-500">{cfg.hint}</small></h4>
        {perm.add && !f && !isAdl && <button type="button" className="btn-primary !py-2 print-hide" onClick={() => setF(blank())}>
          <Icon name="plus" className="h-4 w-4" /> {verb(cfg.tab)}</button>}
      </div>
      {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{err}</p>}
      {cfg.score && scored.length > 0 && (
        <p className="mt-3 text-sm text-gold-700">คะแนนล่าสุด <b className={`text-lg ${scored[0].score! <= cfg.score.cut ? "text-red-700" : "text-emerald-700"}`}>{scored[0].score}/{cfg.score.max}</b>
          {scored[1] && <> · ครั้งก่อน {scored[1].score} ({thDay(scored[1].date)}) {scored[0].score! > scored[1].score! ? "↑ ดีขึ้น" : scored[0].score! < scored[1].score! ? "↓ ลดลง" : "เท่าเดิม"}</>}
          <span className="block text-xs text-gold-500">{cfg.score.low}</span></p>
      )}
      {isAdl && perm.add && f && <div className="adl-inline print-hide">
        {body}
        <div className="adl-inline-foot">
          {dirty && <button type="button" className="btn-soft" disabled={busy} onClick={() => setF(blank())}>ล้างแบบฟอร์ม</button>}
          <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก ADL"}</button>
        </div>
      </div>}
      {isAdl && items && items.length > 0 && <AdlLatest items={items} month={month} />}
      {items === null ? <p className="py-6 text-center text-sm text-gold-500">กำลังโหลด…</p>
        : !items.length && !err ? <p className="py-6 text-center text-sm text-gold-500">ยังไม่มี{cfg.title}{perm.add ? (isAdl ? " · ทำแบบทดสอบด้านบนแล้วกด \"บันทึก ADL\"" : ` · กด "${verb(cfg.tab)}"`) : ""}</p>
        : <>{isAdl && <p className="adl-month">{older ? "ทุกเดือน" : "เดือนนี้"} · {shown.length} ครั้ง · ล่าสุดก่อน</p>}
        {isAdl && !shown.length && <p className="py-4 text-center text-sm text-gold-500">เดือนนี้ยังไม่มีบันทึก ADL</p>}
        <ol className="mt-3 space-y-3">{shown.map((x) => (
          <li key={x.id} className="rounded-2xl border border-cream-300 bg-white p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <b className="text-gold-900">{thDay(x.date)}{x.title ? ` · ${x.title}` : ""}</b>
                <p className="text-xs text-gold-500">บันทึก {x.at}{x.author ? ` · ${x.author}` : ""}</p>
              </div>
              {x.score !== null && cfg.score && <span className={`rounded-full px-3 py-1 text-sm font-semibold ${x.score <= cfg.score.cut ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{x.score}/{cfg.score.max} คะแนน</span>}
            </div>
            {isAdl && x.data && <AdlResult data={x.data} open={open === x.id} onToggle={() => setOpen(open === x.id ? null : x.id)} />}
            {x.note && <p className="mt-2 whitespace-pre-line text-sm text-gold-900">{x.note}</p>}
            {x.n > 0 && <div className="pk-thumbs mt-2">{Array.from({ length: x.n }, (_, i) => (
              <button key={i} type="button" onClick={() => setZoom(photoSrc(x.id, i))}><img src={photoSrc(x.id, i)} alt={`${cfg.title} รูปที่ ${i + 1}`} loading="lazy" /><span>รูป {i + 1}</span></button>))}</div>}
            {(x.mine || perm.del) && <button type="button" className="row-action danger mt-2 print-hide" onClick={() => remove(x)}>ลบ</button>}
          </li>))}</ol>
        {isAdl && nOlder > 0 && <button type="button" className="btn-soft mt-3 w-full print-hide" onClick={() => setOlder(!older)}>{older ? "ดูเฉพาะเดือนนี้" : `ดูบันทึกเดือนก่อน ๆ (${nOlder} ครั้ง)`}</button>}</>}

      <Modal open={!!f && !isAdl} title={verb(cfg.title)} onClose={() => setF(null)}
        footer={<><button className="btn-soft" onClick={() => setF(null)}>ยกเลิก</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button></>}>
        {body}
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
            {/* เรียงเป็นแถวตามเลขข้อของแบบฟอร์ม 1.1 1.2 … · ข้อที่มีหัวข้อย่อย (5.1 5.3 5.6) ขึ้นหัวข้อแล้วข้อย่อยเยื้องเข้า (11 ธ.ค. 2569) */}
            <div className="tm-rows">{g.items.map((x, k) => { const id = ids[k], c = on.has(id), sub = x.n.split(".").length > 2; return (
              <Fragment key={id}>
                {x.h && <p className="tm-h">{x.h}</p>}
                <button type="button" role="checkbox" aria-checked={c} onClick={() => put([id], !c)} className={`tm-row${sub ? " is-sub" : ""}${c ? " is-on" : ""}`}>
                  <span className="tm-n">{x.n}</span>
                  <span className="tm-q">{x.q}</span>
                  <span aria-hidden className="tm-box">{c ? "✓" : ""}</span>
                </button>
              </Fragment>); })}</div>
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

/** ผลแต่ละแบบทดสอบของบันทึก ADL 1 ครั้ง: คะแนน + การแปลผล · กด "ดูรายข้อ" เห็นคำตอบทุกข้อ */
function adlRows(data: AdlData) {
  return ADL_TESTS.flatMap((k) => { const x = data[k]; const m = ptMeasure(k); if (!x || !m) return []; return [{ k, x, m, it: m.interp?.(x.total) ?? null }]; });
}
function AdlResult({ data, open, onToggle }: { data: AdlData; open: boolean; onToggle: () => void }) {
  const rows = adlRows(data);
  return (
    <div className="adl-res">
      <ul>{rows.map(({ k, x, m, it }) => (
        <li key={k}><b>{m.label}</b> <span className="tabular-nums">{x.total}{m.outOf ? `/${m.max}` : ""}</span>{it && <span className={`re-tag is-${it.tone}`}>{it.text}</span>}</li>))}</ul>
      <button type="button" className="row-action print-hide" aria-expanded={open} onClick={onToggle}>{open ? "ซ่อนรายข้อ" : "ดูรายข้อ"}</button>
      {open && rows.map(({ k, x, m }) => { const t = TESTS[k]; if (t.kind !== "pick") return null; return (
        <div key={k} className="adl-items"><p>{m.label}</p>
          <ol>{t.items.map((q, i) => { const v = x.a[i]; const o = q.opts.find(([y]) => y === v); return (
            <li key={q.n}><span>{q.n}. {q.title}</span><b>{o ? `${o[0]} · ${o[1]}` : "-"}</b></li>); })}</ol>
        </div>); })}
    </div>
  );
}
/** สรุปบนสุดของหน้า ADL: วันที่บันทึกล่าสุด · ผลล่าสุดของแต่ละแบบทดสอบ (วันที่ของแบบนั้น) และเทียบกับครั้งก่อนของแบบเดียวกัน */
function AdlLatest({ items, month }: { items: ResidentRecord[]; month: string }) {
  const withData = items.filter((x) => x.data);
  const last = withData[0];
  if (!last) return null;
  const inMonth = (d: string | null) => (d ?? "").slice(0, 7) === month;
  return (
    <div className={`adl-latest${inMonth(last.date) ? "" : " is-old"}`}>
      <p className="adl-latest-h">บันทึกล่าสุด <b>{thDay(last.date)}</b>{last.author ? ` · ${last.author}` : ""}{inMonth(last.date) ? "" : " (ก่อนเดือนนี้)"}</p>
      <ul>{ADL_TESTS.map((k) => {
        const [cur, prev] = withData.filter((y) => y.data?.[k]);
        const m = ptMeasure(k), x = cur?.data?.[k];
        if (!m || !x) return null;
        const it = m.interp?.(x.total), pv = prev?.data?.[k]?.total;
        const diff = pv === undefined ? "" : x.total === pv ? "เท่าเดิม" : (x.total > pv) === (m.better === "up") ? "↑ ดีขึ้น" : "↓ แย่ลง";
        return (
          <li key={k}><span>{m.label}</span><b className="tabular-nums">{x.total}{m.outOf ? `/${m.max}` : ""}</b>{it && <span className={`re-tag is-${it.tone}`}>{it.text}</span>}
            <small>{cur !== last ? `ทำเมื่อ ${thDay(cur.date)}` : ""}{cur !== last && pv !== undefined ? " · " : ""}{pv !== undefined ? `ครั้งก่อน ${pv} (${thDay(prev!.date)}) ${diff}` : ""}</small></li>); })}</ul>
    </div>
  );
}
/**
 * ฟอร์ม ADL: หน้าตาเดียวกับแบบประเมินทีมฟื้นฟู (กลุ่ม "ADL ความสามารถในการใช้ชีวิตประจำวัน" · Barthel / MORSE แยก 2 ช่อง)
 *  กด "ทำแบบทดสอบ" เปิดแบบทดสอบในช่องนั้น · ท้ายแบบทดสอบมีปุ่ม "บันทึกแบบทดสอบ" ปิดแล้วเห็นผล · ทำอย่างใดอย่างหนึ่งหรือทั้งสองอย่าง
 */
function AdlForm({ f, setF }: { f: Draft; setF: Dispatch<SetStateAction<Draft | null>> }) {
  const [open, setOpen] = useState<string | null>(null);
  const got = ADL_TESTS.filter((k) => scoreTest(TESTS[k], f.tests[k]).total !== null).length;
  const close = (k: string) => { setOpen(null); requestAnimationFrame(() => document.getElementById(`adl-${k}`)?.scrollIntoView({ behavior: "smooth", block: "center" })); };
  return (
    <section className="ref-grp md:col-span-2">
      <header><h4>ADL ความสามารถในการใช้ชีวิตประจำวัน</h4><span className={got ? "is-on" : ""}>{got}/{ADL_TESTS.length}</span></header>
      <div className="ref-grid">{ADL_TESTS.map((k) => {
        const m = ptMeasure(k), t = TESTS[k], r = scoreTest(t, f.tests[k]), has = r.total !== null, isOpen = open === k;
        const it = has ? m?.interp?.(r.total!) : null, val = has ? `${r.total}${m?.outOf ? `/${m.max}` : ""}` : "";
        return <div key={k} id={`adl-${k}`} className={`ref-item is-num is-test${has ? " is-filled" : ""}${isOpen ? " is-open" : ""}`}>
          <div className="ref-head"><label>{m?.label ?? k}</label><small>{m?.normal ? <>ปกติ {m.normal}</> : null}</small></div>
          <div className="ref-test">
            <span className={`ref-test-v${has ? " is-on" : ""}`}>{has ? val : r.got ? `ทำแล้ว ${r.got}/${r.of}` : "ยังไม่ได้ทำ"}</span>
            <button type="button" className={isOpen ? "btn-soft" : "btn-primary"} aria-expanded={isOpen} onClick={() => (isOpen ? close(k) : setOpen(k))}>{isOpen ? (has ? "บันทึกแบบทดสอบ" : "ปิดแบบทดสอบ") : has || r.got ? "เปิดแบบทดสอบ" : "ทำแบบทดสอบ"}</button>
          </div>
          {isOpen && <RehabTest t={t} value={f.tests[k] ?? ""} onChange={(d) => setF((cur) => (cur ? { ...cur, tests: { ...cur.tests, [k]: d } } : cur))} />}
          {it && <p className="ref-out"><span className={`re-tag is-${it.tone}`}>{it.text}</span></p>}
          {isOpen && <div className="ref-done">
            <span>{has ? <>ผล <b>{val}</b></> : `ทำแล้ว ${r.got}/${r.of} ข้อ · ยังไม่ครบ`}</span>
            <button type="button" className={has ? "btn-primary" : "btn-soft"} onClick={() => close(k)}>{has ? "บันทึกแบบทดสอบ" : "ปิดแบบทดสอบ"}</button>
          </div>}
        </div>;
      })}</div>
    </section>
  );
}
