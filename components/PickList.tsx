"use client";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";

/** ตัวเลือก 1 แถว: title = ชื่อหลัก (ตัวหนา) · sub = รายละเอียดบรรทัดล่าง · badge = ป้ายขวา (เช่น เหลือ 14/15) · group = หัวกลุ่ม */
export type PickOpt = { value: string; title: string; sub?: string; badge?: string; group?: string; tone?: "warn" | "muted"; disabled?: boolean };

/**
 * ช่องเลือกแบบรายการ (แทน <select> ที่ข้อความยาว · 9 ธ.ค. 2569)
 *  เดิมมือถือแสดงตัวเลือกของ <select> เต็มจอ ข้อความยาวขึ้นหลายบรรทัด อ่านยาก
 *  ตอนนี้: ปุ่มเหมือนช่องกรอก · กดแล้วมือถือขึ้นแผ่นจากล่าง (สูงไม่เกิน 72% ของจอ) คอมขึ้นกล่องใต้ปุ่ม
 *  แต่ละแถว: ชื่อตัวหนา 1 บรรทัด · รายละเอียดตัวเล็กบรรทัดล่าง · ป้ายขวา · มีหัวกลุ่ม · มีช่องค้นหาเมื่อเกิน 7 ตัวเลือก
 *  คีย์บอร์ด: ↑↓ เลื่อน · Enter เลือก · Esc ปิด
 */
export default function PickList({ value, onChange, options, placeholder = "— เลือก —", "aria-label": label, title, search, disabled, className = "", emptyText = "ไม่พบรายการ", onCreate, action }: {
  value: string; onChange: (v: string) => void; options: PickOpt[]; placeholder?: string; "aria-label"?: string;
  /** หัวแผ่นบนมือถือ (ไม่ใส่ = ใช้ aria-label) */ title?: string; search?: boolean; disabled?: boolean; className?: string; emptyText?: string;
  /** พิมพ์ชื่อที่ยังไม่มีในช่องค้นหา → มีแถว "เพิ่ม …" ให้กด (หรือ Enter เมื่อไม่พบรายการ) */ onCreate?: (text: string) => void;
  /** ปุ่มติดท้ายรายการ เห็นตลอดไม่ต้องเลื่อนหา */ action?: { label: string; icon?: string; onClick: () => void };
}) {
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null), qRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [act, setAct] = useState(-1);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean; sheet: boolean; maxH: number }>({ left: 0, top: 0, width: 320, up: false, sheet: false, maxH: 380 });
  const cur = options.find((o) => o.value === value);
  const canSearch = search ?? (!!onCreate || options.length > 7);
  const fresh = q.replace(/\s+/g, " ").trim(), canCreate = !!onCreate && !!fresh && !options.some((o) => o.title.toLowerCase() === fresh.toLowerCase());
  const create = () => { onCreate?.(fresh); close(); };
  const shown = useMemo(() => { const k = q.trim().toLowerCase(); return k ? options.filter((o) => `${o.title} ${o.sub ?? ""} ${o.badge ?? ""} ${o.group ?? ""}`.toLowerCase().includes(k)) : options; }, [options, q]);
  const place = () => {
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const sheet = window.innerWidth < 640, H = 380, width = Math.min(Math.max(r.width, 340), window.innerWidth - 16);
    const below = window.innerHeight - r.bottom - 14, above = r.top - 14;
    // รายการสั้นใช้ที่น้อยกว่า H: เปิดลงล่างถ้าพอจริง ไม่ต้องพลิกขึ้นไปทับหัวหน้าต่าง
    const need = Math.min(H, 24 + options.length * 56 + new Set(options.map((o) => o.group).filter(Boolean)).size * 32 + (canSearch ? 60 : 0) + (action ? 50 : 0));
    const up = below < need && above > below;
    // สูงไม่เกินพื้นที่ที่เหลือบนจอ (จอเตี้ย / ซูม 125% รายการท้าย ๆ ไม่ทะลุขอบจอ) ที่เหลือเลื่อนในกล่อง
    const maxH = Math.max(150, Math.min(H, up ? above : below));
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: up ? r.top - 6 : r.bottom + 6, width, up, sheet, maxH });
  };
  /** ปุ่มยังมองเห็นอยู่ไหม (ไม่ถูกกล่องเลื่อน/หน้าต่างตัดหาย) · ใช้ปิดรายการเมื่อเลื่อนช่องพ้นขอบ */
  const inView = () => {
    const el = btn.current; if (!el) return false;
    const r = el.getBoundingClientRect(), mid = r.top + r.height / 2;
    let top = 0, bottom = window.innerHeight;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowY)) { const pr = p.getBoundingClientRect(); top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom); }
    }
    return mid > top && mid < bottom;
  };
  const close = (focus = true) => { setOpen(false); setQ(""); if (focus) btn.current?.focus(); };
  const pick = (o: PickOpt) => { if (o.disabled) return; onChange(o.value); close(); };
  const toggle = () => { if (disabled) return; if (open) return close(); place(); setAct(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  useEffect(() => {
    if (!open) return;
    // คอม: โฟกัสช่องค้นหาทันที · มือถือไม่โฟกัส (ไม่ให้แป้นพิมพ์เด้งบังรายการ)
    if (canSearch && !pos.sheet) qRef.current?.focus(); else pop.current?.focus();
    // แตะนอกรายการ: แผ่นมือถือปิดด้วยการแตะพื้นหลังของรายการเอง (onClick ของ .pick-bg) ไม่ปิดตั้งแต่นิ้วแตะลง
    //  เดิมปิดตอน touchstart พื้นหลังหายก่อนยกนิ้ว การแตะเลยทะลุไปโดนพื้นหลังของหน้าต่างข้างใต้ หน้าต่างปิด ข้อมูลที่กรอกหาย
    const out = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Element;
      if (t?.classList?.contains("pick-bg") || pop.current?.contains(t) || btn.current?.contains(t)) return;
      close(false);
    };
    const re = (e?: Event) => {
      if (window.innerWidth < 640) return;
      if (e && pop.current?.contains(e.target as Node)) return; // เลื่อนในรายการเอง
      if (!inView()) return close(false); // ช่องเลื่อนพ้นขอบที่มองเห็น = ปิด (ไม่ลอยทับหัว/ท้ายหน้าต่าง)
      place();
    };
    document.addEventListener("mousedown", out); document.addEventListener("touchstart", out, { passive: true });
    window.addEventListener("resize", re); window.addEventListener("scroll", re, true);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("touchstart", out); window.removeEventListener("resize", re); window.removeEventListener("scroll", re, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => { pop.current?.querySelector(`[data-i="${act}"]`)?.scrollIntoView({ block: "nearest" }); }, [act]);
  const key = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const d = e.key === "ArrowDown" ? 1 : -1; let i = act; for (let n = 0; n < shown.length; n++) { i = (i + d + shown.length) % shown.length; if (!shown[i].disabled) break; } setAct(i); }
    if (e.key === "Enter" && (e.target as Element).closest?.(".pick-new, .pick-foot")) return; // ปุ่มเพิ่ม/ปุ่มท้ายรายการ กดด้วยคีย์บอร์ดได้ตามปกติ
    if (e.key === "Enter" && shown[act]) { e.preventDefault(); pick(shown[act]); }
    else if (e.key === "Enter" && canCreate) { e.preventDefault(); create(); }
  };
  let lastGroup: string | undefined;
  const panel = open && typeof document !== "undefined" && createPortal(<>
    {pos.sheet && <div className="pick-bg" aria-hidden onClick={() => close()} />}
    <div ref={pop} tabIndex={-1} onKeyDown={key} className={`pick-pop ${pos.sheet ? "is-sheet" : pos.up ? "is-up" : ""}`}
      style={pos.sheet ? undefined : { left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxH }}>
      {pos.sheet && <div className="pick-head"><b>{title || label || "เลือก"}</b><button type="button" className="icon-button" aria-label="ปิด" onClick={() => close()}><Icon name="close" className="h-4 w-4" /></button></div>}
      {canSearch && <div className="pick-q"><Icon name="search" className="h-4 w-4" /><input ref={qRef} value={q} placeholder={onCreate ? "พิมพ์ค้นหา หรือเพิ่มใหม่…" : "พิมพ์ค้นหา…"} aria-label={onCreate ? "ค้นหาหรือเพิ่มใหม่" : "ค้นหา"} aria-controls={listId} onChange={(e) => { setQ(e.target.value); setAct(0); }} /></div>}
      {canCreate && <button type="button" className="pick-new" onClick={create}><Icon name="plus" className="h-4 w-4" /><span>เพิ่ม “{fresh}”</span></button>}
      <ul id={listId} role="listbox" aria-label={label} className="pick-list" hidden={!shown.length && canCreate}>
        {!shown.length && !canCreate && <li className="pick-empty">{emptyText}</li>}
        {shown.map((o, i) => { const head = o.group && o.group !== lastGroup ? o.group : null; lastGroup = o.group; return (
          <li key={o.value} role="presentation">
            {head && <div className="pick-group">{head}</div>}
            <button type="button" role="option" data-i={i} aria-selected={o.value === value} aria-disabled={o.disabled || undefined} disabled={o.disabled}
              className={`pick-opt ${i === act ? "is-act" : ""} ${o.value === value ? "is-on" : ""} ${o.tone ? `is-${o.tone}` : ""}`} onMouseEnter={() => setAct(i)} onClick={() => pick(o)}>
              <span className="pick-txt"><span className="pick-t">{o.title}</span>{o.sub && <span className="pick-s">{o.sub}</span>}</span>
              {o.badge && <span className="pick-b">{o.badge}</span>}
              {o.value === value && <Icon name="check" className="pick-ok h-4 w-4" />}
            </button>
          </li>); })}
      </ul>
      {action && <button type="button" className="pick-foot" onClick={() => { close(false); action.onClick(); }}><Icon name={action.icon ?? "wrench"} className="h-4 w-4" />{action.label}</button>}
    </div>
  </>, document.body);
  return (
    <span className={`pick ${disabled ? "is-off" : ""} ${className}`}>
      <button ref={btn} type="button" className="pick-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={label} disabled={disabled} onClick={toggle}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); toggle(); } }}>
        {cur ? <span className="pick-txt"><span className="pick-t">{cur.title}</span>{cur.sub && <span className="pick-s">{cur.sub}</span>}</span>
          : <span className="pick-ph">{placeholder}</span>}
        {cur?.badge && <span className="pick-b">{cur.badge}</span>}
        <Icon name="chevron" className="h-4 w-4 shrink-0" />
      </button>
      {panel}
    </span>
  );
}
