"use client";
/** โครงหน้าแอปบัญชี: แถบแท็บ (รายการแท็บที่เปิด ปิดทีละหลายแท็บ) และแถบเมนูซ้ายแบบย่อ */
import { useEffect, useRef, useState } from "react";
import { MENU } from "@/lib/account";
import { Pop } from "./Pick";

export type TabInfo = { key: string; n: string; t: string; /** มีร่างที่ยังไม่บันทึก */ draft?: boolean };
const Dot = ({ on }: { on?: boolean }) => (on ? <span className="ac-dot" role="img" aria-label="มีร่างที่ยังไม่บันทึก" title="มีร่างที่ยังไม่บันทึก" /> : null);

export function TabBar({ tabs, cur, onPick, onClose, onKeep }: { tabs: TabInfo[]; cur: string; onPick: (key: string) => void; onClose: (key: string) => void; /** เหลือเฉพาะแท็บนี้ · ไม่ระบุ = ปิดทั้งหมด */ onKeep: (key?: string) => void }) {
  const row = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // แท็บที่เปิดอยู่เลื่อนเข้ามาให้เห็นเสมอ (เลื่อนเฉพาะแถบนี้ ไม่เลื่อนทั้งหน้า)
  useEffect(() => {
    const box = row.current, el = box?.querySelector<HTMLElement>(".is-on"); if (!box || !el) return;
    const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (a.left < b.left) box.scrollLeft -= b.left - a.left + 24; else if (a.right > b.right) box.scrollLeft += a.right - b.right + 24;
  }, [cur, tabs.length]);
  // ล้อเมาส์บนแถบแท็บ = เลื่อนซ้ายขวา
  useEffect(() => {
    const box = row.current; if (!box) return;
    const f = (e: WheelEvent) => { if (e.deltaY && box.scrollWidth > box.clientWidth) { e.preventDefault(); box.scrollLeft += e.deltaY; } };
    box.addEventListener("wheel", f, { passive: false });
    return () => box.removeEventListener("wheel", f);
  }, []);
  useEffect(() => { if (open) list.current?.querySelector<HTMLElement>(".is-on button")?.focus(); }, [open]);
  const hide = () => { setOpen(false); btn.current?.focus(); };
  return (
    <div className="ac-tabs no-print">
      <div ref={row} className="ac-tabs-row">
        {tabs.map((t) => <div key={t.key} className={`ac-tab ${t.key === cur ? "is-on" : ""}`}>
          <button type="button" aria-current={t.key === cur ? "page" : undefined} onClick={() => onPick(t.key)} onAuxClick={(e) => { if (e.button === 1) onClose(t.key); }}><i>{t.n}</i>{t.t}<Dot on={t.draft} /></button>
          <button type="button" className="ac-tab-x" aria-label={`ปิดแท็บ ${t.t}`} onClick={() => onClose(t.key)}>×</button></div>)}
      </div>
      {tabs.length > 1 && <button ref={btn} type="button" className={`ac-tabs-all ${open ? "is-open" : ""}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>แท็บ <b>{tabs.length}</b> ▾</button>}
      {open && <Pop anchor={btn} title="แท็บที่เปิดอยู่" width={320} onClose={hide}>
        <div ref={list} className="ac-tablist" role="dialog" aria-label="แท็บที่เปิดอยู่">
          {tabs.map((t) => <div key={t.key} className={t.key === cur ? "is-on" : ""}>
            <button type="button" onClick={() => { hide(); onPick(t.key); }}><i>{t.n}</i>{t.t}<Dot on={t.draft} /></button>
            <button type="button" className="ac-tab-x" aria-label={`ปิดแท็บ ${t.t}`} onClick={() => { if (tabs.length <= 2) hide(); onClose(t.key); }}>×</button></div>)}
        </div>
        <div className="ac-tablist-f"><button type="button" className="ac-btn" onClick={() => { hide(); onKeep(cur); }}>ปิดแท็บอื่น</button><button type="button" className="ac-btn" onClick={() => { hide(); onKeep(); }}>ปิดทั้งหมด</button></div>
      </Pop>}
    </div>
  );
}

/** เมนูซ้ายแบบย่อ: เหลือเลขหมวด 1–9 กดแล้วเมนูย่อยลอยออกด้านข้าง */
export function Rail({ cur, onOpen }: { cur: string; onOpen: (id: string) => void }) {
  const at = useRef<HTMLElement | null>(null), list = useRef<HTMLDivElement>(null);
  const [g, setG] = useState("");
  const grp = MENU.find((x) => x.n === g);
  const hide = () => { setG(""); at.current?.focus(); };
  useEffect(() => { if (g) list.current?.querySelector("button")?.focus(); }, [g]);
  return (
    <>
      {MENU.map((x) => <button key={x.n} type="button" className={`ac-rail ${x.items.some((m) => m.id === cur) ? "is-on" : ""}`} aria-haspopup="dialog" aria-expanded={g === x.n} aria-label={`${x.n} ${x.t}`} title={x.t} onClick={(e) => { at.current = e.currentTarget; setG(x.n); }}>{x.n}</button>)}
      {grp && <Pop anchor={at} title={`${grp.n} ${grp.t}`} width={270} side onClose={hide}>
        <div ref={list} className="ac-tablist" role="dialog" aria-label={grp.t}><p className="ac-pop-g">{grp.n} {grp.t}</p>
          {grp.items.map((m) => <div key={m.id} className={m.id === cur ? "is-on" : ""}><button type="button" onClick={() => { hide(); onOpen(m.id); }}><i>{m.n}</i>{m.t}</button></div>)}</div>
      </Pop>}
    </>
  );
}
