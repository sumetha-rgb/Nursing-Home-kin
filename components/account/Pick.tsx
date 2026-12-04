"use client";
/**
 * ตัวเลือกของแอปบัญชี ใช้แทน <select> และ <input type="month"> ทุกจุด
 *  Pick   = รายการเลือก พิมพ์ค้นได้ แยกหมวดได้ (มือถือเป็นแผ่นเลื่อนขึ้นจากล่าง)
 *  Seg    = ปุ่มคู่ สำหรับช่องที่มี 2 ตัวเลือก กดครั้งเดียวจบ
 *  PeriodPick = เลือกงวดเป็นเดือนไทย · CmdBox = ช่องไปที่เมนู
 * รายการลอยอยู่ที่ document.body จึงไม่โดนตารางหรือหน้าต่างตัดขอบ
 */
import { CSSProperties, KeyboardEvent, ReactNode, RefObject, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MENU, periodTh } from "@/lib/account";

export type Opt = { value: string; label: string; code?: string; sub?: string; group?: string };
const norm = (s: string) => s.toLocaleLowerCase().replace(/\s+/g, "");
const isPhone = () => typeof window !== "undefined" && window.matchMedia("(max-width:640px)").matches;

/** กล่องลอยใต้ปุ่ม (ที่ไม่พอ = เปิดขึ้นบน) · จอมือถือ = แผ่นล่างที่หลบแป้นพิมพ์ */
export function Pop({ anchor, title, width = 0, side, onClose, children }: { anchor: RefObject<HTMLElement>; title: string; width?: number; /** เปิดออกด้านขวาของปุ่ม */ side?: boolean; onClose: () => void; children: ReactNode }) {
  const [phone] = useState(isPhone);
  const [st, setSt] = useState<CSSProperties>({ opacity: 0 });
  useLayoutEffect(() => {
    const place = () => {
      if (phone) {
        const v = window.visualViewport;
        setSt(v ? { bottom: Math.max(0, window.innerHeight - v.height - v.offsetTop), maxHeight: v.height * 0.82 } : {});
        return;
      }
      const r = anchor.current?.getBoundingClientRect(); if (!r) return;
      const w = Math.min(Math.max(r.width, width), window.innerWidth - 16);
      if (side) { setSt({ left: r.right + 8, top: Math.max(8, Math.min(r.top, window.innerHeight - 330)), width: w, maxHeight: 320 }); return; }
      const below = window.innerHeight - r.bottom - 12, above = r.top - 12, up = below < 280 && above > below;
      setSt({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), width: w, maxHeight: Math.min(440, up ? above : below), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
    };
    place();
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); window.visualViewport?.removeEventListener("resize", place); };
  }, [anchor, phone, width, side]);
  return createPortal(
    // กดนอกกล่อง = ปิดเฉพาะกล่องนี้ ไม่ปิดหน้าต่างที่อยู่ข้างหลัง
    <div className={`ac-pop-back no-print ${phone ? "is-phone" : ""}`} onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div className="ac-pop" style={st} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
        {phone && <div className="ac-pop-top"><b>{title}</b><button type="button" onClick={onClose}>ปิด</button></div>}
        {children}
      </div>
    </div>, document.body);
}

const Chevron = () => <svg className="ac-pick-ch" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

export function Pick({ value, onChange, options, label, id, placeholder = "เลือก…", clear, width, recent, empty = "ไม่มีรายการให้เลือก" }: {
  value: string; onChange: (v: string) => void; options: Opt[]; label: string; id?: string; placeholder?: string;
  /** ข้อความของแถวล้างค่า (แสดงเมื่อเลือกไว้แล้ว) */ clear?: string; width?: number;
  /** จำ 4 รายการที่เลือกล่าสุดในเครื่องนี้ ไว้บนสุด */ recent?: string; empty?: string;
}) {
  const btn = useRef<HTMLButtonElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [last, setLast] = useState<string[]>([]);
  const cur = options.find((o) => o.value === value);
  const search = options.length > 7 || q !== "";

  const rows = useMemo(() => {
    const t = norm(q);
    if (!t) {
      const top = last.map((v) => options.find((o) => o.value === v)).filter((o): o is Opt => !!o).map((o) => ({ ...o, group: "เลือกล่าสุด" }));
      return [...(clear && value ? [{ value: "", label: clear }] : []), ...(options.length > 7 ? top : []), ...options];
    }
    // พิมพ์ตัวเลข = รหัสที่ขึ้นต้นด้วยเลขนั้นก่อน
    const byCode = /^\d+$/.test(t) ? options.filter((o) => o.code?.startsWith(t)) : [];
    return byCode.length ? byCode : options.filter((o) => norm(`${o.code ?? ""}${o.label}${o.sub ?? ""}${o.group ?? ""}`).includes(t));
  }, [q, options, last, clear, value]);

  const show = (first = "") => {
    let l: string[] = [];
    if (recent) try { const x = JSON.parse(localStorage.getItem(recent) || "[]"); if (Array.isArray(x)) l = x; } catch { /* ไม่มีที่เก็บ */ }
    setLast(l); setQ(first); setAt(-1); setOpen(true);
  };
  const hide = () => { setOpen(false); setQ(""); btn.current?.focus(); };
  const choose = (o?: Opt) => {
    if (!o) return;
    if (recent && o.value) try { localStorage.setItem(recent, JSON.stringify([o.value, ...last.filter((v) => v !== o.value)].slice(0, 4))); } catch { /* ไม่มีที่เก็บ */ }
    hide();
    if (o.value !== value) onChange(o.value);
  };
  // เปิดมา: ชี้ที่รายการที่เลือกอยู่ · คอมพิวเตอร์พร้อมพิมพ์ค้นทันที (มือถือไม่เด้งแป้นพิมพ์มาบัง)
  useEffect(() => {
    if (!open) return;
    const i = q ? 0 : Math.max(0, rows.findIndex((o) => o.value === value));
    setAt(i);
    requestAnimationFrame(() => list.current?.querySelector(`[data-k="${i}"]`)?.scrollIntoView({ block: "center" }));
    if (search && (!isPhone() || q)) { const el = input.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); } else list.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const move = (n: number) => { setAt(n); list.current?.querySelector(`[data-k="${n}"]`)?.scrollIntoView({ block: "nearest" }); };
  const onKey = (e: KeyboardEvent) => {
    const n = rows.length;
    if (e.key === "ArrowDown" && n) { e.preventDefault(); move((at + 1) % n); }
    else if (e.key === "ArrowUp" && n) { e.preventDefault(); move((at + n - 1) % n); }
    else if (e.key === "Home" && n && e.target === list.current) { e.preventDefault(); move(0); }
    else if (e.key === "End" && n && e.target === list.current) { e.preventDefault(); move(n - 1); }
    else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); choose(rows[at]); }
    else if (e.key === " " && e.target === list.current) { e.preventDefault(); choose(rows[at]); }
    else if (e.key === "Tab") { e.preventDefault(); e.stopPropagation(); hide(); }
    else if (e.target === list.current && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setQ(e.key); setAt(0); requestAnimationFrame(() => { const el = input.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); }); }
  };
  const optId = (k: number) => `${uid}-${k}`;

  return (
    <>
      <button ref={btn} id={id} type="button" className={`ac-pick ${open ? "is-open" : ""} ${cur ? "" : "is-empty"}`} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${cur ? `${cur.code ?? ""} ${cur.label}`.trim() : "ยังไม่ได้เลือก"}`} title={cur ? `${cur.code ?? ""} ${cur.label}`.trim() : undefined}
        onClick={() => (open ? hide() : show())}
        onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); show(); } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); show(e.key); } }}>
        <span className="ac-pick-v">{cur?.code && <i>{cur.code}</i>}{cur ? cur.label : placeholder}</span><Chevron />
      </button>
      {open && <Pop anchor={btn} title={label} width={width} onClose={hide}>
        {search && <div className="ac-pop-q"><input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setAt(0); list.current?.scrollTo({ top: 0 }); }} onKeyDown={onKey} placeholder={options.some((o) => o.code) ? "พิมพ์รหัสหรือชื่อเพื่อค้นหา" : "พิมพ์เพื่อค้นหา"} role="combobox" aria-expanded="true" aria-controls={`${uid}-l`} aria-activedescendant={optId(at)} aria-label={`ค้นหา ${label}`} autoComplete="off" /></div>}
        <div ref={list} id={`${uid}-l`} className="ac-pop-list" role="listbox" aria-label={label} tabIndex={-1} aria-activedescendant={optId(at)} onKeyDown={onKey}>
          {rows.map((o, k) => {
            const sel = o.value === value && (value !== "" || !!cur), head = o.group && o.group !== rows[k - 1]?.group;
            return <div key={`${o.group ?? ""}:${o.value}`} role="presentation">
              {head && <p className="ac-pop-g">{o.group}</p>}
              <div id={optId(k)} data-k={k} role="option" aria-selected={sel} className={`ac-opt ${k === at ? "is-at" : ""} ${sel ? "is-sel" : ""} ${clear && !o.value && k === 0 && value ? "is-clear" : ""}`} onMouseMove={() => at !== k && setAt(k)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o)}>
                {o.code && <i>{o.code}</i>}<span>{o.label}{o.sub && <small>{o.sub}</small>}</span>
                {sel && <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
              </div></div>;
          })}
          {!rows.length && <p className="ac-pop-none">{q ? <>ไม่พบ &ldquo;{q}&rdquo;<br />ลองพิมพ์สั้นลง</> : empty}</p>}
        </div>
      </Pop>}
    </>
  );
}

/** เลือก 1 ใน 2 (หรือ 3 ข้อสั้น ๆ) · ใช้ใน div.ac-field ไม่ใช่ label */
export function Seg({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string }) {
  return <div className="ac-seg" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} className={v === value ? "is-on" : ""} onClick={() => onChange(v)}>{t}</button>)}</div>;
}

/** เลือกสาขา · ค่าว่าง = ส่วนกลาง หรือ ทุกสาขา ตามหน้าที่ใช้ */
export const BranchPick = ({ value, onChange, branches, none = "ส่วนกลาง" }: { value: string; onChange: (v: string) => void; branches: string[]; none?: string }) =>
  <Pick label="สาขา" value={value} onChange={onChange} width={220} options={[{ value: "", label: none }, ...branches.map((b) => ({ value: b, label: b }))]} />;

/** เลือกงวดบัญชี: เลื่อนปี แล้วแตะเดือน · เดือนที่ปิดงวดแล้วมีป้ายบอก */
export function PeriodPick({ value, onChange, locked, today }: { value: string; onChange: (v: string) => void; locked: string[]; today: string }) {
  const btn = useRef<HTMLButtonElement>(null), grid = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [y, setY] = useState(Number(value.slice(0, 4)));
  const hide = () => { setOpen(false); btn.current?.focus(); };
  const choose = (p: string) => { hide(); onChange(p); };
  useEffect(() => { if (open) (grid.current?.querySelector<HTMLElement>(".is-on") ?? grid.current?.querySelector("button"))?.focus(); }, [open]);
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
    if (step) { const b = Array.from(grid.current?.querySelectorAll("button") ?? []); const i = b.indexOf(document.activeElement as HTMLButtonElement); if (i >= 0) { e.preventDefault(); b[i + step]?.focus(); } }
  };
  const isLocked = locked.includes(value), now = today.slice(0, 7);
  return (
    <>
      <button ref={btn} type="button" className={`ac-pick ac-period ${open ? "is-open" : ""} ${isLocked ? "is-lock" : ""}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setY(Number(value.slice(0, 4))); setOpen(!open); }}>
        <span>งวด</span><b>{periodTh(value)}</b><em>{isLocked ? "ปิดแล้ว" : "เปิดอยู่"}</em><Chevron />
      </button>
      {open && <Pop anchor={btn} title="เลือกงวดบัญชี" width={300} onClose={hide}>
        <div className="ac-cal" role="dialog" aria-label="เลือกงวดบัญชี" onKeyDown={onKey}>
          <div className="ac-cal-y"><button type="button" aria-label="ปีก่อน" onClick={() => setY(y - 1)}>‹</button><b>พ.ศ. {y + 543}</b><button type="button" aria-label="ปีถัดไป" onClick={() => setY(y + 1)}>›</button></div>
          <div ref={grid} className="ac-cal-m">{Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`).map((p) => <button key={p} type="button" aria-pressed={p === value} className={`${p === value ? "is-on" : ""} ${p === now ? "is-now" : ""}`} onClick={() => choose(p)}>{periodTh(p).split(" ")[0]}<small>{locked.includes(p) ? "ปิดแล้ว" : p === now ? "เดือนนี้" : ""}</small></button>)}</div>
        </div>
      </Pop>}
    </>
  );
}

/** ช่องไปที่เมนู: พิมพ์เลขหรือชื่อ รายการขึ้นใต้ช่อง ลูกศรเลือก Enter เปิด */
export function CmdBox({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const t = norm(q), all = MENU.flatMap((g) => g.items.map((m) => ({ ...m, g: g.t })));
    if (!t) return all;
    const num = all.filter((m) => m.n.startsWith(t));
    return num.length ? num : all.filter((m) => norm(m.t + m.g).includes(t));
  }, [q]);
  const go = (id?: string) => { if (!id) return; onOpen(id); setQ(""); setOpen(false); setAt(0); };
  const move = (n: number) => { setAt(n); box.current?.querySelector(`[data-k="${n}"]`)?.scrollIntoView({ block: "nearest" }); };
  return (
    <div className="ac-cmd">
      <input value={q} aria-label="ไปที่เมนู" role="combobox" aria-expanded={open} aria-controls="ac-cmd-l" aria-activedescendant={open ? `ac-cmd-${at}` : undefined} autoComplete="off" placeholder="ไปที่เมนู: พิมพ์เลข เช่น 3.2 หรือชื่อ"
        onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); if (rows.length) move((at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length); }
          else if (e.key === "Enter") go(rows[at]?.id);
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && <div ref={box} id="ac-cmd-l" className="ac-cmd-list" role="listbox" aria-label="เมนู" onMouseDown={(e) => e.preventDefault()}>
        {rows.map((m, k) => <div key={m.id} role="presentation">{m.g !== rows[k - 1]?.g && <p className="ac-pop-g">{m.g}</p>}
          <div id={`ac-cmd-${k}`} data-k={k} role="option" aria-selected={k === at} className={`ac-opt ${k === at ? "is-at" : ""}`} onMouseMove={() => at !== k && setAt(k)} onClick={() => go(m.id)}><i>{m.n}</i><span>{m.t}</span></div></div>)}
        {!rows.length && <p className="ac-pop-none">ไม่พบเมนู &ldquo;{q}&rdquo;</p>}
      </div>}
    </div>
  );
}
