"use client";
import { useState } from "react";
import PickList from "../PickList";
import PhysioSessions from "./PhysioSessions";
import RehabEval from "./RehabEval";
import type { PhysioHistory } from "@/lib/physio";
import { DISC_TH, DISCS, hasEval, toDisc, type Disc } from "@/lib/roles";

/** แสดงกี่ครั้งล่าสุดก่อนกดดูทั้งหมด */
const FEW = 2;

/**
 * การฟื้นฟูของเคสนี้ (28 ธ.ค. 2569): ทีมทำเคสเดียวกัน เห็นงานของทุกวิชาชีพ
 *  เลือกวิชาชีพครั้งเดียว = บันทึกที่วิชาชีพนั้นทำไปแล้ว + แบบประเมินรายเดือน · "ทุกวิชาชีพ" = ครั้งล่าสุดของแต่ละวิชาชีพ
 *  own = วิชาชีพของคนที่เข้าระบบ (เปิดมาเจอก่อน เรียงอันแรก) · วิชาชีพอื่นดูได้อย่างเดียว · null = ไม่ใช่นักบำบัด (เปิดที่ทุกวิชาชีพ)
 *  start = เปิดที่วิชาชีพนี้ · evalFirst = แบบประเมินขึ้นก่อนบันทึก (มาจากแถบแบบประเมิน) · all = แสดงบันทึกครบทุกครั้งตั้งแต่เปิด (กรองตามคอร์ส)
 */
export default function RehabTeam({ items, own, start, evalFirst, all = false, evalOf, onEval, onEdit, onCopy, empty = "ยังไม่มีบันทึกการฟื้นฟู" }: {
  items: PhysioHistory[] | null; own: Disc | null; start?: Disc | ""; evalFirst?: boolean; all?: boolean;
  /** แบบประเมินของใคร (ไม่ใส่ = ไม่มีสิทธิ์ดู ไม่แสดง) */ evalOf?: { residentId?: string; courseId?: string }; onEval?: () => void;
  onEdit?: (h: PhysioHistory) => void; onCopy?: (h: PhysioHistory) => void; empty?: string;
}) {
  // ยังไม่ได้เลือกเอง = ตามค่าเริ่มต้น (ชื่อผู้เข้าระบบอาจโหลดเสร็จหลังเปิดหน้า จึงไม่จำค่าไว้ตั้งแต่แรก)
  const [pick, setPick] = useState<Disc | "" | null>(null);
  const cur = pick ?? start ?? own ?? "";
  const [full, setFull] = useState(all);
  const go = (k: Disc | "") => { setPick(k); setFull(all); };
  const by = (k: Disc) => (items ?? []).filter((h) => toDisc(h.disc) === k);
  const n = (k: Disc | "") => (k ? by(k).length : items?.length ?? 0);
  const order: (Disc | "")[] = own ? [own, "", ...DISCS.filter((x) => x !== own)] : ["", ...DISCS];
  const name = (k: Disc | "") => (k ? DISC_TH[k] : "ทุกวิชาชีพ");
  const list = cur ? by(cur) : items ?? [], none = DISCS.filter((x) => !n(x));

  const notes = !items ? <p className="pk-empty">กำลังโหลด…</p> : <section>
    <h5 className="rt-h">{!cur && !full ? "ครั้งล่าสุดของแต่ละวิชาชีพ" : "บันทึกการฟื้นฟู"}{cur && list.length > FEW && !full ? <small>{FEW} ครั้งล่าสุด จาก {list.length} ครั้ง</small> : null}</h5>
    {!list.length ? <p className="rt-nil">{cur ? "ยังไม่มีบันทึกของวิชาชีพนี้" : empty}</p>
      : !cur && !full ? <>
        <div className="rt-grid">{DISCS.filter((x) => n(x)).map((x) => <Latest key={x} disc={x} h={by(x)[0]} n={n(x)} onAll={() => go(x)} />)}</div>
        {none.length > 0 && <p className="rt-nil mt-2.5">ยังไม่มีบันทึก: {none.map((x) => DISC_TH[x]).join(" · ")}</p>}
      </> : <PhysioSessions items={full ? list : list.slice(0, FEW)} tabs={false} onEdit={onEdit} onCopy={onCopy} />}
    {list.length > 0 && !full && (!cur || list.length > FEW) && <button type="button" className="btn-soft rt-more" onClick={() => setFull(true)}>{cur ? `ดูทั้งหมด ${list.length} ครั้ง` : `ดูบันทึกทุกครั้ง เรียงตามวันที่ (${list.length})`}</button>}
  </section>;

  const evals = evalOf && cur ? <section>
    <h5 className="rt-h">แบบประเมินรายเดือน</h5>
    {hasEval(cur) ? <RehabEval {...evalOf} disc={cur} onChanged={onEval} /> : <p className="rt-nil">ยังไม่มีแบบประเมินของวิชาชีพนี้</p>}
  </section> : null;

  return (
    <div className="rt">
      {/* คอม: แท็บครบทุกวิชาชีพ (จอแคบขึ้นบรรทัดใหม่) · มือถือ: ช่องเลือก */}
      <div className="rt-tabs" role="group" aria-label="เลือกวิชาชีพ">
        {order.map((k) => <button key={k || "all"} type="button" aria-pressed={cur === k} className={`${cur === k ? "is-selected" : ""}${items && !n(k) ? " is-none" : ""}`} onClick={() => go(k)}>
          {name(k)}{n(k) ? <b>{n(k)}</b> : null}{own && k === own ? <em>ของคุณ</em> : null}</button>)}
      </div>
      <div className="rt-pick"><PickList value={cur} onChange={(v) => go(v as Disc | "")} aria-label="เลือกวิชาชีพ" title="เลือกวิชาชีพ" search={false}
        options={order.map((k) => ({ value: k, title: name(k), sub: own && k === own ? "วิชาชีพของคุณ" : undefined, badge: !items ? undefined : n(k) ? `บันทึก ${n(k)} ครั้ง` : "ยังไม่มีบันทึก", tone: items && !n(k) ? ("muted" as const) : undefined }))} /></div>
      {own && <p className="rt-st">{cur === own ? <span className="rt-hint"><em>วิชาชีพของคุณ</em> แตะช่องด้านบนเพื่อดูวิชาชีพอื่น</span>
        : <>{cur && <em className="is-view">ดูอย่างเดียว</em>}<button type="button" onClick={() => go(own)}>กลับไปวิชาชีพของคุณ</button></>}</p>}
      {evalFirst ? <>{evals}{notes}</> : <>{notes}{evals}</>}
    </div>
  );
}

/** ครั้งล่าสุดของวิชาชีพหนึ่ง แบบย่อ: อาการ · สิ่งที่ทำ · แผนครั้งหน้า (บันทึกเก่าที่มีแต่ข้อความรวม = แสดงข้อความนั้น) */
function Latest({ disc, h, n, onAll }: { disc: Disc; h: PhysioHistory; n: number; onAll: () => void }) {
  const when = h.when ? `${h.when.slice(8, 10)}/${h.when.slice(5, 7)}/${Number(h.when.slice(0, 4)) + 543} ${h.when.slice(11)}` : h.at;
  const rows = ([["อาการ", h.cc], ["สิ่งที่ทำ", h.ix || (h.activities ?? []).join(" · ")], ["แผนครั้งหน้า", h.plan]] as [string, string | null | undefined][]).filter(([, v]) => v);
  return (
    <article className="rt-card">
      <header><b>{DISC_TH[disc]} <i className={`ps-disc is-${disc.toLowerCase()}`}>{disc}</i></b><small>{when}{h.pain ? ` · ปวด ${h.pain}/10` : ""}{h.author ? ` · ${h.author}` : ""}</small></header>
      {rows.length ? <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : h.body ? <p>{h.body}</p> : null}
      <button type="button" onClick={onAll}>ดูของ{DISC_TH[disc]} ({n} ครั้ง)</button>
    </article>
  );
}
