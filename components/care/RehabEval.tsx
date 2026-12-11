"use client";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../Icon";
import { Modal } from "../ui";
import PickList from "../PickList";
import RehabTest from "./RehabTest";
import { detailKey, scoreTest, TESTS } from "@/lib/rehabTests";
import { useApp } from "@/lib/app";
import { DISC_TH, type EvalDisc as Disc } from "@/lib/roles";
import { abbrOf, EVAL_GROUPS, EVAL_TITLE, GUIDE, measuresOf, nextDue, showVal, stageDesc, stageText, type Measure, type RehabEval, type Scores } from "@/lib/rehabEval";

type Resp = { items: RehabEval[]; canAdd: Disc[]; canBoss: boolean; today?: string; notReady?: boolean; resident: { id: string; name: string } };
type Draft = { id?: string; date: string; scores: Record<string, string>; note: string };

const thDate = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${Number(s.slice(0, 4)) + 543}`;
const thShort = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${String(Number(s.slice(0, 4)) + 543).slice(2)}`;
const num = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number(v));

/** ลูกศรเทียบครั้งก่อน: ดีขึ้น (เขียว) · แย่ลง (แดง) · เปลี่ยนน้อยกว่า MDC = เทา */
function delta(m: Measure, cur: unknown, prev: unknown) {
  const a = num(cur), b = num(prev);
  if (m.type === "text" || a === null || b === null || a === b || !m.better) return null;
  const up = a > b, good = (m.better === "up") === up, small = m.mdc !== undefined && Math.abs(a - b) < m.mdc;
  return <i className={`re-d ${small ? "is-flat" : good ? "is-good" : "is-bad"}`} title={small ? "เปลี่ยนน้อยกว่าค่า MDC" : good ? "ดีขึ้นจากครั้งก่อน" : "แย่ลงจากครั้งก่อน"}>{up ? "▲" : "▼"}</i>;
}

/**
 * แบบประเมินทีมฟื้นฟูรายเดือน (PT · OT): ตาราง Pre-test → Post-test แต่ละเดือน + ค่าปกติ + แปลผลครั้งล่าสุด + วิธีแปลผล
 *  ใช้ที่หน้าทีมฟื้นฟูของผู้รับบริการ (residentId) และ KinApp (courseId)
 */
export default function RehabEval({ residentId, courseId, defaultDisc }: { residentId?: string; courseId?: string; defaultDisc?: Disc }) {
  const { toast, confirm } = useApp();
  const [d, setD] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [disc, setDisc] = useState<Disc>(defaultDisc ?? "PT");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [openT, setOpenT] = useState<string | null>(null);
  /** ปุ่ม "บันทึกแบบทดสอบ": ปิดแบบทดสอบ เลื่อนกลับไปที่หัวข้อ · ผลอยู่ในแบบประเมินนี้แล้ว (บันทึกลงระบบตอนกด บันทึก ด้านล่าง) */
  const doneTest = (k: string, label: string, val: string) => {
    setOpenT(null);
    requestAnimationFrame(() => document.getElementById(`ref-${k}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
    toast(val ? `ใส่ผล ${label} ${val} ในแบบประเมินแล้ว · ทำข้ออื่นต่อ หรือกด บันทึก` : `ปิด${label}แล้ว · คำตอบที่ทำไว้ยังอยู่`);
  };
  const scroller = useRef<HTMLDivElement>(null);
  const qs = residentId ? `resident=${encodeURIComponent(residentId)}` : `course=${encodeURIComponent(courseId ?? "")}`;

  const load = useCallback(() => {
    fetch(`/api/rehab-eval?${qs}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "โหลดไม่สำเร็จ"); setD(j); })
      .catch((e) => setErr((e as Error).message));
  }, [qs]);
  useEffect(load, [load]);

  const list = useMemo(() => (d?.items ?? []).filter((x) => x.disc === disc), [d, disc]);
  const n = { PT: d?.items.filter((x) => x.disc === "PT").length ?? 0, OT: d?.items.filter((x) => x.disc === "OT").length ?? 0 };
  // เลื่อนตารางไปครั้งล่าสุด (ขวาสุด)
  useEffect(() => {
    const el = scroller.current; if (el) el.scrollLeft = el.scrollWidth;
    document.querySelectorAll<HTMLElement>(".re-seq").forEach((x) => { x.scrollLeft = x.scrollWidth; });
  }, [list.length, disc]);

  if (err) return <p className="pk-empty">{err}</p>;
  if (!d) return <p className="pk-empty">กำลังโหลดแบบประเมิน…</p>;
  if (d.notReady) return <p className="ws-note">แบบประเมินรายเดือนพร้อมใช้หลังผู้ดูแลระบบอัปเดตฐานข้อมูล</p>;

  const today = d.today ?? new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const last = list[list.length - 1];
  const due = last ? nextDue(last.date) : null;
  const canAdd = d.canAdd.includes(disc);
  const groups = EVAL_GROUPS[disc];
  const prevOf = (i: number, k: string) => { for (let j = i - 1; j >= 0; j--) { const v = list[j].scores[k]; if (v !== undefined && v !== "") return v; } return undefined; };
  const canEdit = (x: RehabEval) => !!x.mine || d.canBoss;

  const openNew = () => { setOpenT(null); setDraft({ date: today, scores: {}, note: "" }); };
  const openEdit = (x: RehabEval) => { setOpenT(null); setDraft({ id: x.id, date: x.date, scores: Object.fromEntries(Object.entries(x.scores).map(([k, v]) => [k, String(v)])), note: x.note ?? "" }); };
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const r = await fetch("/api/rehab-eval", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "save", id: draft.id, residentId: d.resident.id, disc, date: draft.date, scores: draft.scores, note: draft.note }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "บันทึกไม่สำเร็จ");
      toast(draft.id ? "แก้แบบประเมินแล้ว" : `บันทึก${list.length && !draft.id ? " Post-test" : " Pre-test"} แล้ว`);
      setDraft(null); load();
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const del = (x: RehabEval) => confirm({ title: "ลบแบบประเมิน", danger: true, okLabel: "ลบ", message: `ลบ${EVAL_TITLE[x.disc]} วันที่ ${thDate(x.date)} ใช่หรือไม่`, onOk: async () => {
    const r = await fetch("/api/rehab-eval", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "delete", id: x.id }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.error || "ลบไม่สำเร็จ");
    setDraft(null); toast("ลบแล้ว"); load();
  } });
  const put = (k: string, v: string) => setDraft((x) => (x ? { ...x, scores: { ...x.scores, [k]: v } } : x));
  const lastShown = draft?.id ? list[list.findIndex((x) => x.id === draft.id) - 1] : last;
  const allN = measuresOf(disc).length, filledN = draft ? measuresOf(disc).filter((m) => (draft.scores[m.k] ?? "") !== "").length : 0;

  return (
    <div className="re">
      <div className="re-bar">
        <div className="segmented-tabs ps-seg !mb-0" role="group" aria-label="เลือกแบบประเมิน">
          {(["PT", "OT"] as Disc[]).map((k) => <button key={k} type="button" aria-pressed={disc === k} className={disc === k ? "is-selected" : ""} onClick={() => setDisc(k)}>{DISC_TH[k]} <b>{n[k]}</b></button>)}
        </div>
        {canAdd && <button type="button" className="btn-primary !py-2" onClick={openNew}><Icon name="plus" className="h-4 w-4" /> {list.length ? "ประเมินเดือนนี้ (Post-test)" : "ประเมินครั้งแรก (Pre-test)"}</button>}
      </div>
      <p className={`re-due ${!last ? "is-none" : due! <= today ? "is-due" : ""}`}>
        {!last ? `ยังไม่มี Pre-test ${DISC_TH[disc]} · ประเมินครั้งแรกแล้วประเมินซ้ำเดือนละครั้ง`
          : due! <= today ? <><b>ครบกำหนดประเมินประจำเดือนแล้ว</b> · ประเมินล่าสุด {thDate(last.date)}</>
            : <>ประเมินล่าสุด {thDate(last.date)} · ครั้งถัดไป {thDate(due!)}</>}
      </p>

      {/* มือถือ: การ์ดทีละแบบประเมิน ผลแต่ละเดือนเรียงต่อกัน (เลื่อนข้างได้) · ข้อที่ไม่เคยประเมินไม่แสดง */}
      {list.length > 0 && <div className="re-cards sm:hidden">
        {groups.map((g) => {
          const items = g.items.filter((m) => list.some((x) => x.scores[m.k] !== undefined && x.scores[m.k] !== ""));
          return items.length > 0 && <section key={g.title}><h6>{g.title}</h6>
            {items.map((m) => <div key={m.k} className="re-card">
              <div className="re-ch"><b>{m.label}</b>{m.normal ? <small>ปกติ {m.normal}</small> : null}</div>
              <ol className="re-seq">{list.map((x, i) => {
                const v = x.scores[m.k], it = m.interp && num(v) !== null ? m.interp(Number(v)) : null;
                return <li key={x.id} className={`${it ? `is-${it.tone}` : ""}${i === list.length - 1 ? " is-last" : ""}`}>
                  <small>{i === 0 ? "Pre" : "Post"} {thShort(x.date)}</small>
                  <b>{v === undefined || v === "" ? <span className="re-na">–</span> : <>{showVal(m, v)}{delta(m, v, prevOf(i, m.k))}</>}</b>
                </li>;
              })}</ol>
            </div>)}
          </section>;
        })}
        {list.some(canEdit) && <p className="re-edit">แก้ไข: {list.filter(canEdit).map((x) => <button key={x.id} type="button" className="row-action" onClick={() => openEdit(x)}>{thShort(x.date)}</button>)}</p>}
      </div>}

      {list.length > 0 && <div className="re-scroll hidden sm:block" ref={scroller}>
        <table className="re-table">
          <thead><tr>
            <th scope="col" className="re-name">{EVAL_TITLE[disc]}</th>
            {list.map((x, i) => <th key={x.id} scope="col">
              {canEdit(x) ? <button type="button" onClick={() => openEdit(x)} title="แก้หรือลบ">{i === 0 ? "Pre-test" : "Post-test"}<small>{thShort(x.date)}</small></button>
                : <span>{i === 0 ? "Pre-test" : "Post-test"}<small>{thShort(x.date)}</small></span>}
            </th>)}
            <th scope="col" className="re-norm">ค่าปกติ</th>
          </tr></thead>
          <tbody>{groups.map((g) => <Fragment key={g.title}>
            <tr className="re-grp"><th colSpan={list.length + 2} scope="colgroup">{g.title}</th></tr>
            {g.items.map((m) => <tr key={m.k}>
              <th scope="row" className="re-name">{m.label}</th>
              {list.map((x, i) => {
                const v = x.scores[m.k], it = m.interp && num(v) !== null ? m.interp(Number(v)) : null;
                return <td key={x.id} className={it ? `is-${it.tone}` : ""} title={it?.text ?? (m.type === "stage" && v !== undefined ? stageText(m, Number(v)) : undefined)}>
                  {v === undefined || v === "" ? <span className="re-na">–</span> : <>{showVal(m, v)}{delta(m, v, prevOf(i, m.k))}</>}
                </td>;
              })}
              <td className="re-norm">{m.normal ?? "-"}</td>
            </tr>)}
          </Fragment>)}
            <tr className="re-sign"><th scope="row" className="re-name">ผู้ประเมิน</th>{list.map((x) => <td key={x.id}>{x.author ?? "-"}</td>)}<td className="re-norm" /></tr>
          </tbody>
        </table>
      </div>}

      {last && (() => {
        const res = measuresOf(disc).flatMap((m) => { const v = last.scores[m.k]; const it = m.interp && num(v) !== null ? m.interp(Number(v)) : null; return it ? [{ m, v, it }] : []; });
        return (res.length > 0 || last.note) && <div className="re-read">
          <h5>แปลผลครั้งล่าสุด ({thDate(last.date)})</h5>
          {res.length > 0 && <ul>{res.map(({ m, v, it }) => <li key={m.k} className={`is-${it.tone}`}><b>{m.label}</b> {showVal(m, v)} · {it.text}</li>)}</ul>}
          {last.note && <p>หมายเหตุ: {last.note}</p>}
        </div>;
      })()}

      <details className="re-guide"><summary>วิธีแปลผล{DISC_TH[disc]}</summary>
        <dl>{GUIDE[disc].map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{t}</dd></div>)}</dl>
      </details>

      <Modal open={!!draft} wide title={draft ? `${DISC_TH[disc]} · ${draft.id ? "แก้ไขผลประเมิน" : list.length ? "Post-test" : "Pre-test"}` : ""} onClose={() => setDraft(null)}
        footer={<>{draft?.id && <button type="button" className="btn-soft !text-red-700 mr-auto" onClick={() => { const x = list.find((y) => y.id === draft.id); if (x) del(x); }}>ลบ</button>}
          <button className="btn-soft" onClick={() => setDraft(null)}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy || !filledN} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button></>}>
        {draft && <div className="ref">
          <div className="ref-top">
            <label className="ref-date"><span>วันที่ประเมิน</span><input type="date" value={draft.date} max={today} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></label>
            <span className={`ref-count${filledN ? " is-on" : ""}`}>กรอกแล้ว <b>{filledN}</b> จาก {allN} ข้อ</span>
          </div>
          <p className="ref-hint">กรอกเฉพาะข้อที่ประเมิน ข้อที่ไม่ได้ประเมินเว้นว่างไว้{lastShown ? <> · <span className="ref-prev">ครั้งก่อน</span> คือผลวันที่ {thDate(lastShown.date)}</> : ""}</p>
          {groups.map((g) => {
            const got = g.items.filter((m) => (draft.scores[m.k] ?? "") !== "").length;
            return <section key={g.title} className="ref-grp">
              <header><h4>{g.title}</h4><span className={got ? "is-on" : ""}>{got}/{g.items.length}</span></header>
              <div className="ref-grid">{g.items.map((m) => {
                const v = draft.scores[m.k] ?? "", prev = lastShown?.scores[m.k], has = v !== "";
                const it = m.interp && has && Number.isFinite(Number(v)) ? m.interp(Number(v)) : null;
                const prevTxt = prev === undefined || prev === "" ? "" : m.type === "stage" ? abbrOf(m, Number(prev)) : showVal(m, prev);
                const test = TESTS[m.k], isOpen = !!test && openT === m.k, tr = test ? scoreTest(test, draft.scores[detailKey(m.k)] ?? "") : null;
                return <div key={m.k} id={`ref-${m.k}`} className={`ref-item is-${m.type}${has ? " is-filled" : ""}${test ? " is-test" : ""}${isOpen ? " is-open" : ""}`}>
                  <div className="ref-head">
                    <label htmlFor={`re-${m.k}`}>{m.label}</label>
                    <small>{m.normal ? <>ปกติ {m.normal}</> : null}{prevTxt ? <>{m.normal ? " " : ""}<span className="ref-prev">ครั้งก่อน {prevTxt}</span></> : null}</small>
                  </div>
                  {/* ระดับ = Dropdown มีคำอธิบายทุกตัวเลือก (เดิมเป็นปุ่ม A B C… ไม่รู้ว่าแต่ละระดับหมายถึงอะไร · 11 ธ.ค. 2569) */}
                  {/* ข้อที่มีแบบทดสอบ: กดเปิดแบบทดสอบ ตอบทีละข้อ ระบบรวมคะแนนให้ (ไม่ต้องพิมพ์คะแนนรวม · 11 ธ.ค. 2569) */}
                  {test && tr ? <div className="ref-test">
                      <span className={`ref-test-v${has ? " is-on" : ""}`}>{has ? showVal(m, v) : tr.got ? `ทำแล้ว ${tr.got}/${tr.of}` : "ยังไม่ได้ทำ"}</span>
                      <button type="button" className={isOpen ? "btn-soft" : "btn-primary"} aria-expanded={isOpen} onClick={() => (isOpen ? doneTest(m.k, m.label, has ? showVal(m, v) : "") : setOpenT(m.k))}>{isOpen ? (has ? "บันทึกแบบทดสอบ" : "ปิดแบบทดสอบ") : has || tr.got ? "เปิดแบบทดสอบ" : "ทำแบบทดสอบ"}</button>
                    </div>
                    : m.type === "stage" ? <PickList value={v} onChange={(x) => put(m.k, x)} aria-label={m.label} title={m.label} placeholder="-- ไม่ได้ประเมิน --" search={false}
                      options={[{ value: "", title: "-- ไม่ได้ประเมิน --", tone: "muted" }, ...(m.options ?? []).map(([x]) => ({ value: String(x), title: abbrOf(m, x), sub: stageDesc(m, x) || undefined }))]} />
                    : m.choices ? <PickList value={v} onChange={(x) => put(m.k, x)} aria-label={m.label} title={m.label} placeholder="-- ไม่ได้ประเมิน --"
                      options={[{ value: "", title: "-- ไม่ได้ประเมิน --", tone: "muted" }, ...(v && !m.choices.includes(v) ? [{ value: v, title: `${v} (ค่าเดิม)` }] : []), ...m.choices.map((x) => ({ value: x, title: x }))]} />
                    : m.type === "text" ? <input id={`re-${m.k}`} className="ref-text" value={v} onChange={(e) => put(m.k, e.target.value)} placeholder="พิมพ์ผล" />
                    : <div className="ref-num"><input id={`re-${m.k}`} type="number" inputMode="decimal" min={m.min} max={m.max} step={m.step ?? 1} value={v} placeholder="–" onChange={(e) => put(m.k, e.target.value)} />
                      <span>{m.outOf ? `/ ${m.max}` : m.unit ?? ""}</span></div>}
                  {isOpen && test && <RehabTest t={test} value={draft.scores[detailKey(m.k)] ?? ""} onChange={(dt, total) => setDraft((x) => (x ? { ...x, scores: { ...x.scores, [detailKey(m.k)]: dt, [m.k]: total } } : x))} />}
                  {has && test && !draft.scores[detailKey(m.k)] && <p className="ref-out"><span className="ref-desc">คะแนนรวมที่กรอกไว้เดิม (ไม่มีรายข้อ) · ทำแบบทดสอบใหม่จะแทนค่านี้</span></p>}
                  {it && <p className="ref-out"><span className={`re-tag is-${it.tone}`}>{it.text}</span></p>}
                  {/* ท้ายแบบทดสอบ: ปุ่มบันทึกแบบทดสอบ (เดิมต้องเลื่อนกลับขึ้นไปกดปิด · ปุ่มถัดไปเป็นของข้ออื่น ทำให้งง) */}
                  {isOpen && test && tr && <div className="ref-done">
                    <span>{has ? <>ผล <b>{showVal(m, v)}</b></> : `ทำแล้ว ${tr.got}/${tr.of}${test.kind === "pick" ? " ข้อ · ยังไม่ครบ" : ""}`}</span>
                    <button type="button" className={has ? "btn-primary" : "btn-soft"} onClick={() => doneTest(m.k, m.label, has ? showVal(m, v) : "")}>{has ? "บันทึกแบบทดสอบ" : "ปิดแบบทดสอบ"}</button>
                  </div>}
                </div>;
              })}</div>
            </section>;
          })}
          <label className="ref-note"><span>หมายเหตุ / เป้าหมายเดือนถัดไป</span><textarea rows={3} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="พิมพ์หมายเหตุ (ถ้ามี)" /></label>
        </div>}
      </Modal>
    </div>
  );
}
