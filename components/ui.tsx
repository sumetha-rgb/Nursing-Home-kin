"use client";
import { useBranchInfo } from "@/lib/branches";
import { Fragment, ReactNode, useEffect, useState, useId, useRef, Children, isValidElement, cloneElement, ReactElement, type ButtonHTMLAttributes } from "react";
import { useFirstLoading } from "@/lib/store";
import { createPortal } from "react-dom";
import Icon from "./Icon";
import { ResidentPicker, SearchSelect } from "./SearchSelect";
import { clearNotice, closeModal, isTopModal, openModal, useNotice } from "@/lib/notice";

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  const clean = title.replace(/\s*\([^)]*\)/g, "").trim();
  return <header className="page-header"><div><span className="kicker"><span className="small-line" /> KIN · THE ART OF CARE</span><h1>{clean}</h1>{sub && <p>{sub}</p>}</div>{actions && <div className="page-actions">{actions}</div>}</header>;
}
export function Section({ title, sub, children, actions }: { title?: string; sub?: string; children: ReactNode; actions?: ReactNode }) {
  return <section className="card section-surface">{(title || actions) && <div className="section-heading"><div>{title && <h2>{title.replace(/\s*\([^)]*\)/g, "").trim()}</h2>}{sub && <p>{sub}</p>}</div>{actions && <div className="section-actions">{actions}</div>}</div>}{children}</section>;
}
/** การ์ดตัวเลข 1 ช่อง (ใช้ซ้ำในแดชบอร์ด และส่งออก CSV หน้าภาพรวม) */
export type Tile={label:string;value:string|number;unit?:string;note?:string;icon?:string;accent?:boolean};
export function MetricGrid({items}:{items:Tile[]}) {
  return <div className="metrics-grid">{items.map(item=><div key={item.label} className={"metric "+(item.accent?"accent":"")}><div className="metric-top"><span>{item.label}</span><Icon name={item.icon||"chart"} /></div><div className="metric-value">{item.value}<small>{item.unit}</small></div>{item.note&&<p className="metric-note">{item.note}</p>}</div>)}</div>;
}
/**
 * ปุ่มกรองที่มีตัวเลขในตัว (แทนแถวกล่องตัวเลข) · กดแล้วกรองตาราง · summary = บรรทัดสรุปยอดด้านขวา
 * tone: all = ทั้งหมด · bad แดง · warn ส้ม · muted เทา · good เขียว
 */
export type StatItem = { k: string; t: string; n?: number | string; tone?: "all" | "bad" | "warn" | "muted" | "good" };
const STAT_TONE = { all: "is-all", bad: "is-late", warn: "is-review", muted: "is-todo", good: "is-done" } as const;
export function StatFilter({ items, value, onChange, label, summary }: { items: StatItem[]; value: string; onChange: (k: string) => void; label: string; summary?: ReactNode }) {
  return (
    <div className="stat-row">
      <div className="stat-filter" role="radiogroup" aria-label={label}>
        {items.map((f) => {
          const tone = f.tone ?? (f.k ? "muted" : "all");
          return <button key={f.k || "all"} type="button" role="radio" aria-checked={value === f.k} className={`${STAT_TONE[tone]} ${value === f.k ? "is-on" : ""}`} onClick={() => onChange(f.k)}>
            {tone !== "all" && <i aria-hidden />}{f.t}{f.n !== undefined && <> <b>{f.n}</b></>}
          </button>;
        })}
      </div>
      {summary && <p className="stat-sum">{summary}</p>}
    </div>
  );
}
export function StatusBadge({value}:{value:string}) {
  // เขียว = เสร็จ/ใช้งานได้ · ส้ม = รอ/ใกล้ถึงเกณฑ์ · แดง = ปัญหาที่ต้องจัดการ · เทา = จบแล้ว/ไม่ใช้งาน (สิ้นสุดสัญญา ลาออก ย้ายออก หมดอายุ)
  const success=/^(เพิ่ม|อนุมัติ|สมัครสมาชิก|เข้าสู่ระบบ$|ตรวจแล้ว|เสร็จแล้ว|เสร็จสิ้น|แก้ไขแล้ว|ใช้งานอยู่|ทำงาน|เปิด|เข้าอยู่|สำเร็จ|ตรวจผ่าน|จัดยาแล้ว|จ่ายยาแล้ว|ปกติ|ชำระแล้ว|ทำแล้ว|พร้อมใช้งาน|เผยแพร่แล้ว)/.test(value);
  const warning=/^(เฝ้าระวัง|รอ|กำลัง|แอดมิท|ค้าง|ชำระบางส่วน|มัดจำ|แก้ไข$|แทนที่|เปลี่ยนรหัส|รีเซตรหัส|ใกล้หมด|เหลือน้อย|เตรียมเปิด|พักงาน)/.test(value);
  const danger=/^(เกินกำหนด|ผิดปกติ|ลบ|ล้างข้อมูล|เข้าสู่ระบบไม่สำเร็จ|ปิด|งด|ยาหมด|ยางด|แจ้งจัดยาผิด|ยกเลิก|เลยเวลา|ไม่มีคนทำ|หมด$)/.test(value);
  // งานที่ส่งแล้วรอตรวจ = ส้ม (ถึงตาผู้ตรวจ) · งานที่ยังไม่ได้ทำแต่ยังไม่เลยเวลา = เทา (เลยเวลา = แดง จากคำว่า "เลยเวลา")
  const review=/^ส่งแล้ว รอตรวจ$/.test(value), todo=/^ยังไม่ได้ทำ$/.test(value);
  return <span className={"status-badge "+(review?"status-warning":todo?"status-neutral":success?"status-success":warning?"status-warning":danger?"status-danger":"status-neutral")}>{value.replace(/\s*\([^)]*\)/g, "")}</span>;
}

const TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const TH_DOW = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const isoToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const pad2 = (n: number) => String(n).padStart(2, "0");

export function calendarDate(iso: string) {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${Number(m[1]) + 543}` : "";
}

type CalendarProps = {
  label: string; required?: boolean; min?: string; max?: string; disabled?: boolean; className?: string;
} & (
  | { range?: false; value: string; onChange: (v: string) => void }
  | { range: true; value: [string, string]; onChange: (v: [string, string]) => void }
);

/**
 * ช่องวันที่แบบไทย (30 พ.ย. 2569): แสดง วว/ดด/ปปปป (พ.ศ.) · กดแล้วเปิดปฏิทินไทยของระบบเอง (ชื่อเดือนไทย ปี พ.ศ. สัปดาห์เริ่มวันอาทิตย์)
 *  ไม่ใช้ปฏิทินของเบราว์เซอร์ (ซึ่งขึ้นตามภาษาเครื่อง เช่น mm/dd/yyyy) · ค่าที่ส่งออกยังเป็น YYYY-MM-DD · min/max = YYYY-MM-DD
 *  ปฏิทินลอยอยู่บนสุด (portal) จึงไม่ถูกตัดในหน้าต่างที่เลื่อนได้ · กดนอกปฏิทินหรือ Esc = ปิด
 */
export function ThaiDateInput(props: CalendarProps) {
  const { label, required, min, max, disabled, className = "" } = props;
  const [value, end] = props.range ? props.value : [props.value, props.value];
  const [draft, setDraft] = useState<[string, string]>(["", ""]);
  const [from, to] = props.range ? draft : [value, value];
  const display = (a: string, b: string) => b && b !== a ? `${calendarDate(a)} – ${calendarDate(b)}` : calendarDate(a);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean }>({ left: 0, top: 0, up: false });
  const text = display(value, end);
  const [ym, setYm] = useState(() => (text ? value : isoToday()).slice(0, 7));
  const place = () => {
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const H = props.range ? 450 : 360, W = 320, up = window.innerHeight - r.bottom < H + 12 && r.top > H + 12;
    const below = props.range ? Math.max(8, Math.min(r.bottom + 6, window.innerHeight - H - 8)) : r.bottom + 6;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - W - 8)), top: up ? r.top - 6 : below, up });
  };
  const toggle = () => {
    if (disabled) return;
    if (!open) {
      if (props.range) setDraft(props.value);
      setYm((text ? value : min && min > isoToday() ? min : isoToday()).slice(0, 7));
      place();
    }
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent | TouchEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    const re = () => place();
    document.addEventListener("mousedown", out); document.addEventListener("touchstart", out); document.addEventListener("keydown", esc, true);
    window.addEventListener("resize", re); window.addEventListener("scroll", re, true);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("touchstart", out); document.removeEventListener("keydown", esc, true); window.removeEventListener("resize", re); window.removeEventListener("scroll", re, true); };
  }, [open]);
  const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
  const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay(), days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => `${ym}-${pad2(i + 1)}`)];
  const off = (d: string) => (!!min && d < min) || (!!max && d > max);
  const shift = (n: number) => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); setYm(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`); };
  const yNow = Number(isoToday().slice(0, 4));
  const years = Array.from({ length: 121 }, (_, i) => yNow + 10 - i).filter((x) => (!min || x >= Number(min.slice(0, 4))) && (!max || x <= Number(max.slice(0, 4))));
  const close = () => { setOpen(false); btn.current?.focus(); };
  const pick = (d: string) => {
    if (!props.range) { props.onChange(d); close(); return; }
    if (!from || to) setDraft([d, ""]);
    else setDraft(d < from ? [d, from] : [from, d]);
  };
  const t = isoToday();
  return (
    <span className={`th-date ${disabled ? "is-off" : ""} ${className}`}>
      <button ref={btn} type="button" className="th-date-btn" aria-label={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={toggle}>
        <span className={`th-date-text ${text ? "" : "is-empty"}`}>{text || (props.range ? "วันเดียวหรือช่วงวันที่" : "วว/ดด/ปปปป")}</span>
        <Icon name="calendar" className="h-4 w-4" />
      </button>
      {/* ให้ฟอร์มตรวจช่องบังคับได้เหมือนเดิม */}
      {required && <input tabIndex={-1} aria-hidden required value={value} onChange={() => {}} className="th-date-req" />}
      {open && typeof document !== "undefined" && createPortal(
        <div ref={pop} className={`th-cal ${props.range ? "is-range" : ""} ${pos.up ? "is-up" : ""}`} role="dialog" aria-label={`เลือก${label}`} style={{ left: pos.left, top: pos.top }}>
          <div className="th-cal-h">
            <button type="button" onClick={() => shift(-1)} aria-label="เดือนก่อน">‹</button>
            <select value={mo} onChange={(e) => setYm(`${y}-${pad2(Number(e.target.value))}`)} aria-label="เดือน">{TH_MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
            <select value={y} onChange={(e) => setYm(`${e.target.value}-${pad2(mo)}`)} aria-label="ปี พ.ศ.">{(years.includes(y) ? years : [y, ...years]).map((x) => <option key={x} value={x}>{x + 543}</option>)}</select>
            <button type="button" onClick={() => shift(1)} aria-label="เดือนถัดไป">›</button>
          </div>
          <div className="th-cal-g">
            {TH_DOW.map((d, i) => <span key={d} className={`th-cal-dow ${i === 0 ? "is-sun" : ""}`}>{d}</span>)}
            {cells.map((d, i) => d ? <button key={d} type="button" disabled={off(d)} onClick={() => pick(d)} aria-pressed={d >= from && d <= (to || from)}
              className={`${d === from || d === to ? "is-on" : d > from && d < to ? "in-range" : ""} ${d === t ? "is-today" : ""}`}>{Number(d.slice(8, 10))}</button> : <span key={`b${i}`} />)}
          </div>
          {props.range && <p className="mt-2 text-center text-sm" aria-live="polite">
            {from ? display(from, to) : "เลือกวันเดียว หรือเลือกวันเริ่มและวันสิ้นสุด"}
            {from && !to && <small className="block">กดตกลงเพื่อเลือกวันเดียว หรือเลือกวันสิ้นสุด</small>}
          </p>}
          <div className="th-cal-f">
            <button type="button" disabled={off(t)} onClick={() => pick(t)}>วันนี้</button>
            {props.range ? <>
              <button type="button" onClick={close}>ยกเลิก</button>
              <button type="button" className="is-apply" disabled={!from} onClick={() => { props.onChange([from, to || from]); close(); }}>ตกลง</button>
            </> : !required && value && <button type="button" className="is-clear" onClick={() => pick("")}>ล้าง</button>}
          </div>
        </div>, document.body)}
    </span>
  );
}

/** ช่องเลือกเดือนแบบไทย: เดือนภาษาไทย + ปี พ.ศ. (แทน <input type="month"> ที่ขึ้นตามภาษาเครื่อง) · ค่า YYYY-MM · onChange แบบ event เหมือนช่องเดิม */
export function MonthField({ value, onChange, min, max, className = "", "aria-label": aria }: {
  value: string; onChange?: (e: { target: { value: string } }) => void; min?: string; max?: string; className?: string; "aria-label"?: string;
}) {
  const v = /^\d{4}-\d{2}$/.test(value) ? value : isoToday().slice(0, 7);
  const y = Number(v.slice(0, 4)), mo = Number(v.slice(5, 7)), yNow = Number(isoToday().slice(0, 4));
  const lo = min ? Number(min.slice(0, 4)) : yNow - 10, hi = max ? Number(max.slice(0, 4)) : yNow + 5;
  const years = Array.from({ length: hi - lo + 1 }, (_, i) => hi - i);
  const ok = (ym: string) => (!min || ym >= min) && (!max || ym <= max);
  const emit = (ym: string) => { const c = !ok(ym) ? (max && ym > max ? max : min ?? ym) : ym; onChange?.({ target: { value: c } }); };
  return (
    <span className={`th-month ${className}`} role="group" aria-label={aria ?? "เดือน"}>
      <select value={mo} onChange={(e) => emit(`${y}-${pad2(Number(e.target.value))}`)} aria-label="เดือน">{TH_MONTHS.map((n, i) => <option key={n} value={i + 1} disabled={!ok(`${y}-${pad2(i + 1)}`)}>{n}</option>)}</select>
      <select value={y} onChange={(e) => emit(`${e.target.value}-${pad2(mo)}`)} aria-label="ปี พ.ศ.">{(years.includes(y) ? years : [y, ...years]).map((x) => <option key={x} value={x}>{x + 543}</option>)}</select>
    </span>
  );
}

/** ใช้แทน <input type="date"> เดิมได้ทันที: onChange ได้ event แบบ { target: { value } } เหมือนช่องของเบราว์เซอร์ */
export function DateField({ value, onChange, min, max, required, disabled, className, "aria-label": aria }: {
  value: string; onChange?: (e: { target: { value: string } }) => void; min?: string; max?: string; required?: boolean; disabled?: boolean; className?: string; "aria-label"?: string;
}) {
  return <ThaiDateInput value={value ?? ""} onChange={(v) => onChange?.({ target: { value: v } })} label={aria ?? "วันที่"} required={required} min={min} max={max} disabled={disabled} className={className} />;
}

/** optional = ต่อท้ายชื่อช่องด้วย "ไม่บังคับ" ตัวเล็กสีเทา (เช่น ค่าที่ยังไม่ถึงรอบวัด) */
/**
 * ปุ่มบันทึกที่บอกผลที่ตัวปุ่ม (Motion · 11 ธ.ค. 2569): กำลังบันทึก = วงหมุน · สำเร็จ = เขียว ✓ บันทึกแล้ว
 *  ตาไม่ต้องย้ายไปหาแจ้งเตือน ลดการกดซ้ำ · state "ok" ค้างไว้สั้น ๆ (SAVED_MS) แล้วค่อยปิดหน้าต่าง
 */
export const SAVED_MS = 650;
export function SaveButton({ state, className = "btn-primary", children, disabled, ...rest }: { state?: "busy" | "ok" | null } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={`${className} save-btn ${state === "ok" ? "is-saved" : ""}`} disabled={disabled || !!state} aria-busy={state === "busy" || undefined}>
      {state === "busy" ? <><span className="save-spin" aria-hidden />กำลังบันทึก</> : state === "ok" ? <><Icon name="check" className="save-ok h-4 w-4" />บันทึกแล้ว</> : children}
      <span className="sr-only" aria-live="polite">{state === "ok" ? "บันทึกแล้ว" : ""}</span>
    </button>
  );
}

export function Field({label,required,optional,children,className=""}:{label:string;required?:boolean;optional?:boolean;children:ReactNode;className?:string}) {
 const labelId=useId();
 const controls=Children.map(children,child=>isValidElement(child)?cloneElement(child as ReactElement<{"aria-label"?:string}>, {"aria-label":(child.props as {"aria-label"?:string})["aria-label"]||label}):child);
 return <div className={className} role="group" aria-labelledby={labelId}><div id={labelId} className="label">{label}{required&&<span className="ml-1 text-red-500">*</span>}{optional&&<span className="ml-1.5 text-[11.5px] font-normal text-gold-400">ไม่บังคับ</span>}</div><div className="field-control">{controls}</div></div>;
}

/**
 * prefix = ชื่อช่องที่ขึ้นหน้าทุกตัวเลือก (ตัวกรองที่ไม่มีชื่อกำกับ) เช่น "หมวด: ทุกหมวด" → "หมวด: ความสะอาด NA"
 *  เลือกแล้วยังรู้ว่าช่องนี้กรองอะไร (เดิมเหลือแค่ค่าที่เลือก) · show = ข้อความที่แสดงของแต่ละค่า (ค่าที่ส่งออกเหมือนเดิม)
 */
export function Select({ options, placeholder, name, value, onChange, "aria-label": ariaLabel, prefix, show }: { "aria-label"?:string; options: string[]; placeholder?: string; name?: string; value?: string; onChange?: (v: string) => void; prefix?: string; show?: (o: string) => string }) {
  const ctl = onChange ? { value: value ?? "", onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value) } : { defaultValue: "" };
  const txt = (t: string) => (prefix ? `${prefix}: ${t}` : t);
  return (
    <select name={name} aria-label={ariaLabel ?? prefix} {...ctl}>
      {placeholder && <option value="">{txt(placeholder)}</option>}
      {options.map((o) => <option key={o} value={o}>{txt(show ? show(o) : o)}</option>)}
    </select>
  );
}

export function Upload({ text = "คลิกเพื่ออัปโหลดรูป" }: { text?: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-gold-300 bg-cream-50 px-4 py-5 text-sm text-gold-600 transition hover:bg-cream-200">
      <Icon name="upload" className="h-4 w-4" />
      {text}
      <input type="file" accept="image/*" className="hidden" />
    </label>
  );
}

/** more: ย้ายไปอยู่ในปุ่ม "เพิ่มเติม" ของแถว (ปุ่มเยอะจนล้นจอ) */
/** tone: primary = ปุ่มหลักสีทอง (ควรมีไม่เกิน 1 ปุ่มต่อแถว) · ghost = ปุ่มรอง · more = อยู่ในเมนู ⋯ (ปุ่มอันตรายอยู่ท้ายเมนู แยกด้วยเส้น) */
/** separate = ขึ้นเส้นคั่นก่อนปุ่มนี้ในเมนู ⋯ (เช่น "ลบ" แยกจาก "ยกเลิก" กันกดพลาด) */
export type RowAction = { label: string; onClick: (i: number) => void; danger?: boolean; hidden?: (i: number) => boolean; more?: boolean; tone?: "primary" | "ghost"; separate?: boolean };

/** เมนู "เพิ่มเติม" ของแถว · วางแบบ fixed เพื่อไม่ถูกกรอบตารางที่เลื่อนได้ตัด */
export function RowMenu({ items, i }: { items: RowAction[]; i: number }) {
  const [at, setAt] = useState<{ x: number; y: number; up: boolean } | null>(null);
  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    // เริ่มฟังการเลื่อนหลังเปิดเมนูสักครู่: หน้าที่ยังเลื่อนค้างจากการกด (เลื่อนปุ่มเข้าจอ) ไม่ปิดเมนูทันทีที่เพิ่งเปิด
    const t = setTimeout(() => { window.addEventListener("scroll", close, true); window.addEventListener("resize", close); }, 250);
    return () => { clearTimeout(t); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [at]);
  const shownItems = items.filter((x) => !x.hidden?.(i));
  // ปุ่มอันตราย (ยกเลิก ลบ) อยู่ท้ายเมนู แยกด้วยเส้น
  const list = [...shownItems.filter((x) => !x.danger), ...shownItems.filter((x) => x.danger)];
  if (!list.length) return null;
  return <>
    <button type="button" className="row-action row-more" aria-label="เพิ่มเติม" title="เพิ่มเติม" aria-haspopup="menu" aria-expanded={!!at}
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); const up = r.bottom + 40 * list.length + 24 > window.innerHeight; setAt(at ? null : { x: Math.max(r.right, 190), y: up ? r.top : r.bottom, up }); }}>⋯</button>
    {at && <>
      <button type="button" aria-label="ปิดเมนู" className="fixed inset-0 z-40 cursor-default" onClick={() => setAt(null)} />
      <div role="menu" className="fixed z-50 min-w-44 rounded-2xl border border-cream-300 bg-white py-1 shadow-lg" style={{ left: at.x, top: at.y, transform: `translate(-100%, ${at.up ? "calc(-100% - 6px)" : "6px"})` }}>
        {list.map((x, k) => <div key={x.label}>{k > 0 && (x.separate || (x.danger && !list[k - 1]?.danger)) && <hr className="my-1 border-cream-200" />}<button type="button" role="menuitem" className={`block w-full whitespace-nowrap px-4 py-2 text-left text-sm hover:bg-cream-50 ${x.danger ? "text-red-700" : "text-gold-800"}`} onClick={() => { setAt(null); x.onClick(i); }}>{x.label}</button></div>)}
      </div>
    </>}
  </>;
}

/** ปุ่มที่กดแล้วเปิดเมนูย่อย (รวมปุ่มที่ใช้ไม่บ่อยไว้ปุ่มเดียว เช่น ส่งออก ▾) · hint = คำอธิบายสั้นต่อท้ายในเมนู */
/** primary = ปุ่มหลักสีทอง (เช่น มอบหมายงาน ▾) */
export function MenuButton({ label, icon, items, primary, iconOnly }: { /** แสดงแค่ไอคอน (label เป็นคำอ่านและคำอธิบายตอนชี้) */ iconOnly?: boolean; label: string; icon?: ReactNode; items: { label: string; hint?: string; onClick: () => void }[]; primary?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number; up?: number; right?: number } | null>(null);
  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    window.addEventListener("scroll", close, true); window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [at]);
  return <>
    <button type="button" className={primary ? "btn-primary" : "btn-soft"} aria-haspopup="menu" aria-expanded={!!at} {...(iconOnly ? { "aria-label": label, title: label } : {})}
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(at ? null : { x: Math.min(r.left, window.innerWidth - 270), y: r.bottom, up: window.innerHeight - r.bottom < 60 + items.length * 44 ? window.innerHeight - r.top : undefined, right: r.left + r.width / 2 > window.innerWidth / 2 ? Math.max(8, window.innerWidth - r.right) : undefined }); }}>{icon}{!iconOnly && <>{label} <span aria-hidden="true" className="text-[10px]">▾</span></>}</button>
    {at && <>
      <button type="button" aria-label="ปิดเมนู" className="fixed inset-0 z-40 cursor-default" onClick={() => setAt(null)} />
      <div role="menu" className="fixed z-50 min-w-60 rounded-2xl border border-cream-300 bg-white py-1 shadow-lg" style={{ ...(at.right !== undefined ? { right: at.right } : { left: Math.max(8, at.x) }), ...(at.up !== undefined ? { bottom: at.up + 6 } : { top: at.y + 6 }), maxWidth: "calc(100vw - 16px)" }}>
        {items.map((x) => <button key={x.label} type="button" role="menuitem" className="block w-full px-4 py-2 text-left text-sm text-gold-800 hover:bg-cream-50 sm:whitespace-nowrap" onClick={() => { setAt(null); x.onClick(); }}>{x.label}{x.hint && <span className="ml-2 text-xs text-gold-500">{x.hint}</span>}</button>)}
      </div>
    </>}
  </>;
}

/** Table on desktop, stacked label/value cards on mobile. · render(แถว, คอลัมน์, ค่า) คืน element แทนข้อความ (undefined = แสดงแบบปกติ) */
/** onRow = กดที่แถว (เช่น เปิดรายละเอียด) · rowLabel = คำอ่านของแถวสำหรับโปรแกรมอ่านหน้าจอ */
/** minor = คอลัมน์รองที่ซ่อนเองเมื่อพื้นที่ตารางแคบ (โน้ตบุ๊กจอเล็ก) แทนการต้องเลื่อนแนวนอน · มือถือยังเห็นครบในการ์ด */
/** mobileCard = การ์ดมือถือแบบย่อ: หัว = title + value (เช่น ชื่อ · ยอดคงเหลือ) · บรรทัดรอง = sub ต่อกันด้วย · + สถานะ · ช่องอื่นอยู่ใน "รายละเอียด" */
export type MobileCard = { title: number; value: number; sub: number[] };
/** loading = ยังโหลดไม่เสร็จ: แสดงโครงแถวรอไว้ (ไม่ใช่หน้าว่างแล้วข้อมูลโผล่ทั้งก้อน) · แถวที่โหลดมาแล้วค่อย ๆ ขึ้นทีละแถว */
export function DataTable({ columns, rows = [], empty = "ไม่พบข้อมูล", actions, badgeCols = [], search = true, render, onRow, rowLabel, minor = [], mobileCard, loading }: { loading?: boolean; columns: string[]; rows?: string[][]; empty?: string; actions?: RowAction[]; badgeCols?: number[]; search?: boolean; render?: (row: number, col: number, value: string) => ReactNode | undefined; onRow?: (i: number) => void; rowLabel?: string; minor?: number[]; mobileCard?: MobileCard }) {
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(0);
  const PAGE_SIZE=8;
  const filtered=rows.map((r,i)=>({r,i})).filter(({r})=>!query||r.some(v=>v.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));
  const current=Math.min(page,pages-1);
  const shown=filtered.slice(current*PAGE_SIZE,(current+1)*PAGE_SIZE);
  const searchId=useId();
  const buttons=(i:number)=><>{actions!.filter(x=>!x.more).map(x=>button(x,i))}{actions!.some(x=>x.more)&&<RowMenu items={actions!.filter(x=>x.more)} i={i} />}</>;
  const button=(x:RowAction,i:number)=>x.hidden?.(i)?null:<button type="button" key={x.label} onClick={()=>x.onClick(i)} className={"row-action "+(x.danger?"danger ":"")+(x.tone==="primary"?"is-primary":x.tone==="ghost"?"is-ghost":"")}>{x.label}</button>;
  // กดแถว = onRow (ไม่นับการกดปุ่มในแถว)
  const rowProps=(i:number)=>onRow?{className:"is-clickable",tabIndex:0,"aria-label":rowLabel,onClick:(e:React.MouseEvent)=>{if(!(e.target as HTMLElement).closest("button,a,input,select"))onRow(i);},onKeyDown:(e:React.KeyboardEvent)=>{if(e.key==="Enter"&&e.target===e.currentTarget)onRow(i);}}:{};
  // รหัส วันที่ เลขเอกสาร HN ยอดเงิน (อักษรละติน/ตัวเลข ไม่มีเว้นวรรค) ไม่ตัดบรรทัด · ข้อความไทยขึ้นบรรทัดใหม่ระหว่างคำได้
  const whole=(v:string)=>v.length<=24&&/^[\x21-\x7e]+$/.test(v)?<span className="whitespace-nowrap">{v}</span>:v;
  const cell=(value:string,col:number,row=-1)=>{const x=render&&row>=0?render(row,col,value):undefined;return x!==undefined?x:value!=="-"&&(columns[col]?.includes("สถานะ")||badgeCols.includes(col))?<StatusBadge value={value} />:whole(String(value??""));};
  // ยังโหลดครั้งแรกไม่เสร็จ (ส่งมาเอง หรือชุดข้อมูลของหน้ายังไม่มา) = โครงแถวสีเทา แทน "ไม่พบข้อมูล"
  const firstLoad=useFirstLoading();
  const skel=(loading??firstLoad)&&!rows.length;
  const skelRows=[0,1,2,3,4];
  const rowIn=(k:number)=>({style:{["--k" as string]:Math.min(k,10)}});
  const blank=<div className="empty-state"><Icon name="search" /><p>{query?"ไม่พบรายการที่ตรงกับคำค้นหา":empty}</p>{query&&<button className="mt-3 text-sm text-plum-700" onClick={()=>{setQuery("");setPage(0);}}>ล้างคำค้นหา</button>}</div>;
  return <div className="data-table-container"><div className="table-toolbar">{search?<div className="table-search"><Icon name="search" /><input id={searchId} aria-label="ค้นหาในรายการ" placeholder="ค้นหาในรายการ…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} /></div>:<span />}<span className="table-count" aria-live="polite">{skel?"กำลังโหลด…":`${filtered.length} รายการ`}</span></div><div className="table-scroll hidden md:block"><table className="data-table"><thead><tr>{columns.map((c,i)=><th scope="col" key={i} className={minor.includes(i)?"is-minor":undefined}>{c.replace(/\s*\([^)]*\)/g,"")}</th>)}{actions&&<th scope="col" className="cell-actions">จัดการ</th>}</tr></thead><tbody>{skel?skelRows.map(k=><tr key={"sk"+k} className="row-skel" aria-hidden>{columns.map((_,j)=><td key={j}><i style={{width:`${45+((k*7+j*13)%45)}%`}} /></td>)}{actions&&<td />}</tr>):shown.length?shown.map(({r,i},k)=><tr key={i} {...rowProps(i)} {...rowIn(k)}>{r.map((c,j)=><td key={j} className={minor.includes(j)?"is-minor":undefined}>{cell(c,j,i)}</td>)}{actions&&<td className="cell-actions"><div className="row-actions">{buttons(i)}</div></td>}</tr>):<tr><td colSpan={columns.length+(actions?1:0)}>{blank}</td></tr>}</tbody></table></div><div className="space-y-3 md:hidden">{skel?skelRows.slice(0,3).map(k=><div key={"sk"+k} className="mobile-data-row row-skel" aria-hidden><i style={{width:"55%"}} /><i style={{width:"80%"}} /><i style={{width:"40%"}} /></div>):shown.length?shown.map(({r,i})=>{
    // มือถือ: ช่องแรกเป็นหัวการ์ด · สถานะมุมขวาบน · ช่องอื่น 2 คอลัมน์ (ซ่อนช่องที่ว่าง "-")
    const st=columns.findIndex((c,j)=>j>0&&(c.includes("สถานะ")||badgeCols.includes(j)));
    const label=(j:number)=>columns[j]?.replace(/\s*\([^)]*\)/g,"");
    if(mobileCard){const mc=mobileCard,used=[mc.title,mc.value,...mc.sub,st],rest=r.map((c,j)=>j).filter(j=>!used.includes(j)&&String(r[j]??"").trim()&&r[j]!=="-");
      return <div key={i} {...rowProps(i)} className={"mobile-data-row mdr mdr-compact"+(onRow?" is-clickable":"")}>
        <div className="mdr-c-head"><b>{cell(r[mc.title],mc.title,i)}</b><b className="mdr-c-val">{cell(r[mc.value],mc.value,i)}</b></div>
        <div className="mdr-c-sub"><span>{mc.sub.map(j=>r[j]).filter(v=>v&&v!=="-").map((v,k)=><Fragment key={k}>{k>0?" · ":""}<span className="whitespace-nowrap">{v}</span></Fragment>)}</span>{st>0&&cell(r[st],st,i)}</div>
        <div className="mdr-c-foot">{rest.length>0?<details className="mdr-c-more" onClick={(e)=>e.stopPropagation()}><summary>รายละเอียด</summary><dl className="mdr-grid">{rest.map(j=><div key={j}><dt>{label(j)}</dt><dd>{cell(r[j],j,i)}</dd></div>)}</dl></details>:<span />}
        {actions&&<div className="row-actions mdr-c-acts">{buttons(i)}</div>}</div>
      </div>;}
    // ช่องชื่อคน และข้อความยาว (ไทย > 16 ตัว) กว้างเต็มการ์ด ไม่ถูกบีบครึ่งจนตัดกลางคำ
    const wide=(j:number,c:string)=>{const n=String(c??"").length;return n>16||(n>9&&/ชื่อ|ผู้รับบริการ|ผู้ป่วย|ผู้สูงอายุ|รายการ|หมายเหตุ|โรค/.test(label(j)??""));};
    // ไม่มีปุ่มหลักในแถวนี้ = ปุ่ม ⋯ ย้ายไปมุมขวาบน (ไม่ต้องมีแถวปุ่มที่มีแต่ ⋯ เต็มแถว)
    const mainBtns=actions?.filter(x=>!x.more&&!x.hidden?.(i))??[];
    const moreOnly=!!actions&&!mainBtns.length&&actions.some(x=>x.more&&!x.hidden?.(i));
    return <dl key={i} {...rowProps(i)} className={"mobile-data-row mdr"+(onRow?" is-clickable":"")}>
      <div className="mdr-head"><dt className="sr-only">{label(0)}</dt><dd className="mdr-title">{cell(r[0],0,i)}</dd>{st>0&&<dd className="mdr-status">{cell(r[st],st,i)}</dd>}{moreOnly&&<dd className="mdr-more"><RowMenu items={actions!.filter(x=>x.more)} i={i} /></dd>}</div>
      <div className="mdr-grid">{r.map((c,j)=>j===0||j===st||!String(c??"").trim()||c==="-"?null:<div key={j} className={wide(j,c)?"mdr-wide":undefined}><dt>{label(j)}</dt><dd>{cell(c,j,i)}</dd></div>)}</div>
      {actions&&!moreOnly&&<div className="row-actions mdr-acts">{buttons(i)}</div>}
    </dl>;
  }):blank}</div><div className="table-pagination"><span>{filtered.length?(current*PAGE_SIZE+1)+"–"+Math.min((current+1)*PAGE_SIZE,filtered.length)+" จาก "+filtered.length+" รายการ":"0 รายการ"}</span>{pages>1&&<div className="table-pagination-controls"><button type="button" disabled={current===0} aria-label="หน้าก่อนหน้า" onClick={()=>setPage(current-1)}><Icon name="chevron" className="h-3.5 w-3.5 rotate-90" /></button><span>หน้า {current+1} / {pages}</span><button type="button" disabled={current>=pages-1} aria-label="หน้าถัดไป" onClick={()=>setPage(current+1)}><Icon name="chevron" className="h-3.5 w-3.5 -rotate-90" /></button></div>}</div></div>;
}

/** readOnly: ระบบเป็นคนกำหนดค่า (เช่น เลขที่เอกสาร) แสดงอย่างเดียวแม้ในโหมดแก้ไข */
/** hidden: ไม่แสดงในฟอร์ม แต่ค่าเดิมยังอยู่ตอนบันทึก (เช่น รายการ JSON ที่แก้ผ่านหน้าอื่น) */
/** pick "resident": ช่องพิมพ์ค้นหาผู้รับบริการ (options = รายชื่อที่เลือกได้) · requireRoom: ต้องมีห้องก่อน */
/** pick "search": พิมพ์ค้นหาจาก options · showIf: แสดงช่องนี้เมื่อเงื่อนไขจริง (เช่น เลือกวิธีมอบหมายแล้ว) */
export type FieldDef = { showIf?: (v: string[]) => boolean; pick?: "resident" | "search"; requireRoom?: boolean; label: string; options?: string[]; type?: string; area?: boolean; required?: boolean; wide?: boolean; readOnly?: boolean; placeholder?: string; suggest?: string[]; hidden?: boolean };

/** เวลาแบบ 24 ชั่วโมง (เช่น 13:50 น.) ไม่ขึ้นกับภาษา/รูปแบบ AM-PM ของเบราว์เซอร์ · ค่าเป็น "HH:MM" */
export function TimeInput({ value, required, onChange }: { value: string; required?: boolean; onChange: (v: string) => void }) {
  const [h, m0] = /^\d{2}:\d{2}/.test(value) ? value.slice(0, 5).split(":") : ["", ""];
  // นาทีที่เลือกไว้ก่อนเลือกชั่วโมง (ยังไม่นับเป็นเวลา)
  const [draftM, setDraftM] = useState("");
  const m = h ? m0 : draftM;
  const pad = (n: number) => String(n).padStart(2, "0");
  // ชั่วโมงว่าง = ช่องเวลาว่าง (เดิมเติม 00 ให้ เลือกแค่นาทีหรือล้างชั่วโมงแล้วกลายเป็น 00:30) · นาทีว่างแต่มีชั่วโมง = ตรงชั่วโมง
  const set = (nh: string, nm: string) => { if (!nh) { setDraftM(nm); onChange(""); } else onChange(`${nh}:${nm || "00"}`); };
  return (
    <div className="flex items-center gap-2">
      <select value={h} required={required} onChange={(e) => set(e.target.value, m)} aria-label="ชั่วโมง">
        <option value="">ชม.</option>
        {Array.from({ length: 24 }, (_, i) => <option key={i} value={pad(i)}>{pad(i)}</option>)}
      </select>
      <span className="text-gold-600">:</span>
      <select value={m} required={required} onChange={(e) => set(h, e.target.value)} aria-label="นาที">
        <option value="">นาที</option>
        {[...new Set([...Array.from({ length: 12 }, (_, i) => pad(i * 5)), ...(m ? [m] : [])])].sort().map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <span className="whitespace-nowrap text-sm text-gold-600">น.</span>
    </div>
  );
}

/** ช่องพิมพ์ค้นหา + รายการให้เลือก (พิมพ์ชื่ออื่นเองได้ เช่น ญาติพาไปเอง) */
export function SuggestInput({ value, options, placeholder, onChange }: { value: string; options: string[]; placeholder?: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const q = value.trim().toLowerCase();
  const list = options.filter((o) => !q || o.toLowerCase().includes(q)).slice(0, 30);
  return (
    <div className="relative">
      <input type="text" value={value} placeholder={placeholder} autoComplete="off" onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {open && list.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-2xl border border-gold-200 bg-white py-1 shadow-lg">
          {list.map((o) => (
            <li key={o}><button type="button" className="block w-full px-4 py-2 text-left text-sm hover:bg-cream-50" onMouseDown={(e) => { e.preventDefault(); onChange(o); setOpen(false); }}>{o}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** ฟอร์มเพิ่ม / แก้ไข / ดูรายละเอียด สำหรับหนึ่งรายการ (ค่าเก็บเป็น string[] ตามลำดับ fields) */
export function FormDialog({ open, mode, title, fields, value, onClose, onSave, saveLabel = "บันทึก" }: {
  open: boolean; mode: "add" | "edit" | "view"; title: string; fields: FieldDef[]; value?: string[];
  onClose: () => void; onSave: (v: string[]) => void; saveLabel?: string;
}) {
  const blank = () => fields.map(() => "");
  const [v, setV] = useState<string[]>(blank());
  useEffect(() => { if (open) setV(value ? [...value] : blank()); /* eslint-disable-next-line */ }, [open, value]);
  const view = mode === "view";
  const set = (i: number, x: string) => setV(v.map((o, j) => (j === i ? x : o)));
  // ฟอร์มยาว: กระจายเป็นหลายคอลัมน์ ช่องเล็กลง ให้เห็นครบโดยไม่ต้องเลื่อน (จอคอม) · 7–12 ช่อง = 3 คอลัมน์ · มากกว่า 12 = 4 คอลัมน์ · มือถือ 1 คอลัมน์เหมือนเดิม
  const shown = fields.filter((f) => !f.hidden && !(f.showIf && !f.showIf(v))).length;
  const dense = shown > 12 ? "is-cols4" : shown > 6 ? "is-cols3" : "";
  return (
    <Modal
      open={open} wide={fields.length > 6} title={title} onClose={onClose}
      footer={view ? <><button className="btn-soft" onClick={() => window.print()}><Icon name="print" className="h-4 w-4" /> พิมพ์เอกสาร</button><button className="btn-primary" onClick={onClose}>ปิด</button></> : (
        <><button type="button" className="btn-soft" onClick={onClose}>ยกเลิก</button><button form="form-dialog" className="btn-primary">{saveLabel}</button></>
      )}
    >
      <div className={`form-intro ${dense ? "is-dense" : ""} ${dense === "is-cols4" ? "md:hidden" : ""}`}>{view ? "รายละเอียดข้อมูลที่บันทึกไว้ในระบบ" : "กรอกข้อมูลให้ครบถ้วน ช่องที่มีเครื่องหมาย * เป็นข้อมูลที่จำเป็น"}</div>
      <form id="form-dialog" onSubmit={(e) => { e.preventDefault(); onSave(v); }} className={`form-grid ${dense}`}>
        {fields.map((f, i) => f.hidden || (f.showIf && !f.showIf(v)) ? null : (
          <Field key={f.label} label={f.label} required={f.required && !view} className={f.wide || (f.area && dense !== "is-cols4") ? "md:col-span-2" : ""}>
            {view || f.readOnly ? (
              <p className="field-view">{v[i] || "-"}</p>
            ) : f.pick === "search" ? (
              <SearchSelect items={(f.options ?? []).map((o) => ({ value: o, label: o }))} value={v[i] ?? ""} onChange={(x) => set(i, x)} ariaLabel={f.label} placeholder={f.placeholder ?? "พิมพ์เพื่อค้นหา"} />
            ) : f.pick === "resident" ? (
              <>
                <ResidentPicker names={f.options} requireRoom={f.requireRoom} value={v[i] ?? ""} onChange={(x) => set(i, x)} ariaLabel={f.label} />
                {f.required && <input tabIndex={-1} aria-hidden="true" required value={v[i] ?? ""} onChange={() => {}} className="pointer-events-none absolute h-px w-px opacity-0" />}
              </>
            ) : f.options ? (
              <select value={v[i] ?? ""} required={f.required} onChange={(e) => set(i, e.target.value)}>
                <option value="">-- เลือก --</option>
                {f.options.map((o) => <option key={o}>{o}</option>)}
              </select>
            ) : f.type === "date" ? (
              <ThaiDateInput value={v[i] ?? ""} required={f.required} onChange={(x) => set(i, x)} label={f.label} />
            ) : f.type === "time" ? (
              <TimeInput value={v[i] ?? ""} required={f.required} onChange={(x) => set(i, x)} />
            ) : f.suggest ? (
              <SuggestInput value={v[i] ?? ""} options={f.suggest} placeholder={f.placeholder} onChange={(x) => set(i, x)} />
            ) : f.area ? (
              <textarea rows={2} value={v[i] ?? ""} onChange={(e) => set(i, e.target.value)} />
            ) : (
              <input type={f.type ?? "text"} value={v[i] ?? ""} required={f.required} placeholder={f.placeholder} onChange={(e) => set(i, e.target.value)} />
            )}
          </Field>
        ))}
      </form>
      {view && <PrintSignatures />}
    </Modal>
  );
}

/* ---------- หัวกระดาษและท้ายกระดาษ (แสดงเฉพาะตอนพิมพ์) ---------- */
export const COMPANY = {
  th: "บริษัท ทีทรี สโตรก เนอสซิ่งโฮม จำกัด",
  brand: "KIN Rehabilitation & Homecare",
  address: "6 ซอยนาคนิวาส 18 (ลาดพร้าว 71) แขวงลาดพร้าว เขตลาดพร้าว กรุงเทพมหานคร 10230",
  contact: "โทร 02-096-4996 · kinrehab.com",
};
const printedAt = () => new Date().toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" });

/**
 * บริษัทที่ออกเอกสารของสาขา: สาขาที่กรอกชื่อนิติบุคคลอื่นไว้ (หน้าข้อมูลสาขา) ใช้ชื่อ ที่อยู่ และเบอร์ของสาขานั้น
 *  เช่น สุขุมวิท 107 · ราชพฤกษ์ · พัทยา = บริษัท คิน ออริจิ้น เฮลท์แคร์ จำกัด · ไม่ได้กรอก / ผู้บริหารดูทุกสาขา = บริษัทหลัก · โลโก้ KIN เหมือนกันทุกบริษัท
 */
export function companyOf(b?: { legal: string; address: string; phone: string }) {
  if (!b?.legal || b.legal === COMPANY.th) return COMPANY;
  return { ...COMPANY, th: b.legal, address: b.address || COMPANY.address, contact: `${b.phone ? `โทร ${b.phone} · ` : ""}kinrehab.com` };
}
/** บริษัทของสาขา (ไม่ระบุ = สาขาของผู้ใช้ที่เข้าระบบ) */
export function useCompany(branch?: string | null) {
  return companyOf(useBranchInfo(branch));
}

/** หัวกระดาษบริษัท: โลโก้ ชื่อบริษัท ที่อยู่ ชื่อเอกสาร และวันที่พิมพ์ */
export function PrintLetterhead({ title, className = "", branch }: { title?: string; className?: string; branch?: string | null }) {
  const co = useCompany(branch);
  return (
    <div className={"print-only print-letterhead " + className}>
      <div className="print-letterhead-row">
        <img src="/logo-mark.png" alt="KIN" className="print-logo" />
        <div className="print-company">
          <strong>{co.brand}</strong>
          <span>{co.th}</span>
          <small>{co.address}</small>
          <small>{co.contact}</small>
        </div>
        <div className="print-meta"><span>วันที่พิมพ์</span><b>{printedAt()}</b></div>
      </div>
      {title && <h1 className="print-title">{title}</h1>}
    </div>
  );
}

/** ท้ายหน้าที่ญาติเปิด (ลิงก์ครอบครัว รีวิว แบบประเมิน): ชื่อบริษัทของสาขา */
export function CompanyFoot({ branch }: { branch?: string | null }) {
  const co = useCompany(branch ?? null);
  return <footer className="survey-foot">{co.th}<br />{co.contact}</footer>;
}

/** ท้ายกระดาษ: ข้อความกำกับเอกสาร */
export function PrintFooter() {
  return <div className="print-only print-footer"><span>{COMPANY.brand} · THE ART OF CARE</span><span>เอกสารนี้พิมพ์จากระบบ KIN Care Management · ใช้ภายในองค์กร</span></div>;
}

/** ช่องลงชื่อท้ายเอกสาร */
export function PrintSignatures({ roles = ["ผู้บันทึก", "ผู้ตรวจสอบ"] }: { roles?: string[] }) {
  return (
    <div className="print-only print-signatures">
      {roles.map((r) => <div key={r}><div className="print-sign-line" /><p>({r})</p><p>วันที่ ........./........./.........</p></div>)}
    </div>
  );
}

/** ตัวอย่างแบบฟอร์มเปล่า สำหรับพิมพ์ */
export function BlankForm({ open, title, lines, onClose }: { open: boolean; title: string; lines: string[]; onClose: () => void }) {
  return (
    <Modal open={open} wide title={title} onClose={onClose} footer={<><button className="btn-soft" onClick={onClose}>ปิด</button><button className="btn-primary" onClick={() => window.print()}>พิมพ์</button></>}>
      <div className="rounded-xl border border-cream-300 p-5">
        <p className="print-hide mb-5 text-center font-semibold text-gold-800">{title}</p>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {lines.map((l) => (
            <div key={l} className="text-sm"><span className="text-gold-700">{l}</span><div className="mt-5 border-b border-dashed border-gold-400" /></div>
          ))}
        </div>
      </div>
      <PrintSignatures roles={["ผู้ให้ข้อมูล", "เจ้าหน้าที่ผู้บันทึก"]} />
    </Modal>
  );
}

export function Modal({ open, title, onClose, children, footer, wide, closeOnBackdrop = true }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; closeOnBackdrop?: boolean }) {
  const titleId=useId();
  const panel=useRef<HTMLDivElement>(null);
  const closeRef=useRef(onClose); closeRef.current=onClose;
  const [stackId,setStackId]=useState<number|null>(null);
  const notice=useNotice(stackId);
  const noteRef=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{if(notice)noteRef.current?.scrollIntoView({block:"nearest",behavior:"smooth"});},[notice]);
  useEffect(()=>{
    if(!open)return;
    const id = openModal();
    setStackId(id);
    const previous=document.activeElement as HTMLElement|null;
    const oldOverflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    const focusable=()=>Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]')||[]).filter(el=>el.getClientRects().length>0);
    (focusable()[0]||panel.current)?.focus();
    const key=(e:KeyboardEvent)=>{if(!isTopModal(id) || e.defaultPrevented)return;if(e.key==="Escape"){e.stopPropagation();closeRef.current();}if(e.key==="Tab"){const list=focusable();if(!list.length){e.preventDefault();return;}const first=list[0],last=list[list.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
    window.addEventListener("keydown",key);
    return()=>{closeModal(id);window.removeEventListener("keydown",key);document.body.style.overflow=oldOverflow;previous?.focus();};
  },[open]);
  if(!open)return null;
  // แสดงที่ document.body เสมอ: ถ้าอยู่ใต้กล่องที่มี backdrop-filter/transform (เช่นแถบด้านบน) popup จะถูกจำกัดอยู่ในกล่องนั้น
  const node = <div className="modal-overlay" onClick={closeOnBackdrop ? onClose : undefined}><div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className={"modal-panel "+(wide?"is-wide":"")} onClick={e=>e.stopPropagation()}><div className="modal-header"><h3 id={titleId}>{title}</h3><button type="button" className="icon-button" onClick={onClose} aria-label="ปิดหน้าต่าง"><Icon name="close" className="h-4 w-4" /></button></div><div className="modal-body" onInput={clearNotice} onChange={clearNotice}><PrintLetterhead title={title} />{children}<PrintFooter /></div>{notice&&<p ref={noteRef} role="alert" className="modal-notice"><Icon name="alert" className="h-4 w-4 shrink-0" />{notice}</p>}{footer&&<div className="modal-footer">{footer}</div>}</div></div>;
  return typeof document === "undefined" ? node : createPortal(node, document.body);
}

export function Toggle({ label, hint }: { label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-cream-300 bg-cream-50 p-4">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="text-xs text-gold-600">{hint}</span>}
      </span>
      <input type="checkbox" className="peer sr-only" />
      <span className="relative h-6 w-11 shrink-0 rounded-full bg-cream-300 transition peer-checked:bg-gold-600 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
    </label>
  );
}

/** ปุ่มสลับมุมมอง: พื้นหลังของปุ่มที่เลือกเลื่อนไปหาปุ่มใหม่ (Motion · 11 ธ.ค. 2569) แทนการกระโดด */
export function Tabs({tabs,value,onChange}:{tabs:string[];value:string;onChange:(v:string)=>void}) {
  const box=useRef<HTMLDivElement>(null);
  const [ind,setInd]=useState<{x:number;y:number;w:number;h:number;on:boolean}|null>(null);
  const key=tabs.join("|");
  useEffect(()=>{
    const el=box.current; if(!el) return;
    // วัดจากตำแหน่งบนจอเทียบกับกล่อง (ไม่พึ่ง offsetParent) + ระยะที่เลื่อนในกล่อง
    const upd=()=>{const b=el.querySelector<HTMLElement>("button.is-selected");if(!b) return setInd(null);const cr=el.getBoundingClientRect(),br=b.getBoundingClientRect();setInd((p)=>({x:br.left-cr.left-el.clientLeft+el.scrollLeft,y:br.top-cr.top-el.clientTop+el.scrollTop,w:br.width,h:br.height,on:!!p}));};
    upd();
    if(typeof ResizeObserver==="undefined") return;
    const ro=new ResizeObserver(upd); ro.observe(el); return ()=>ro.disconnect();
  },[value,key]);
  return <div ref={box} className={`segmented-tabs ${ind?"has-ind":""}`} role="group" aria-label="เลือกมุมมอง">
    {ind&&<span className={`seg-ind ${ind.on?"is-on":""}`} aria-hidden style={{width:ind.w,height:ind.h,transform:`translate(${ind.x}px,${ind.y}px)`}} />}
    {tabs.map(t=><button type="button" key={t} className={value===t?"is-selected":""} aria-pressed={value===t} onClick={()=>onChange(t)}>{t}</button>)}
  </div>;
}

export const SearchBox = ({ placeholder }: { placeholder: string }) => (
  <div className="relative">
    <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gold-400" />
    <input placeholder={placeholder} className="!pl-10" />
  </div>
);

/** โครงสีเทาตอนรอ (แบบ B) · page = ทั้งหน้าตอนเปิดแอป · ไม่ใส่ = เฉพาะพื้นที่เนื้อหา */
export function Skeleton({ page }: { page?: boolean }) {
  return <div className={page ? "page-skel" : "view-skel"} role="status" aria-label="กำลังโหลด">
    {page && <i style={{ height: 56 }} />}
    <i style={{ height: 28, width: "38%" }} />
    <div className="skel-row"><i style={{ height: 84 }} /><i style={{ height: 84 }} /><i style={{ height: 84 }} /></div>
    <i style={{ height: 220 }} />
    <i style={{ height: 120 }} />
  </div>;
}
