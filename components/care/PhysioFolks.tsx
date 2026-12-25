"use client";
import { useEffect, useId, useRef, useState } from "react";
import Icon from "../Icon";

export type Folk = { id: string; name: string; unit: string; n: number };
/**
 * ดูตารางของใคร (KinApp): ปุ่มเดียว กดแล้วมีรายชื่อให้ติ๊กหลายคน · ตารางเปลี่ยนทันทีที่ติ๊ก รายชื่อไม่ปิดจนแตะข้างนอก
 *  ไม่ติ๊กใคร = ทุกคน · แผ่นใสรับการแตะข้างนอกไว้ (ไม่ทะลุไปเปิดนัดในตาราง)
 */
export default function PhysioFolks({ list, value, meId, onChange }: { list: Folk[]; value: string[]; meId?: string; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null), id = useId();
  const nameOf = (p: Folk) => (p.id === meId ? "ฉัน" : p.name), on = list.filter((p) => value.includes(p.id));
  const close = () => { setOpen(false); btn.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);
  return (
    <div className={`pc-folks ${open ? "is-open" : ""}`}>
      <button ref={btn} type="button" className="pc-folks-b" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span>ดูของ</span><b>{on.length ? on.map(nameOf).join(", ") : "ทุกคน"}</b>{on.length > 1 && <small>{on.length} คน</small>}<Icon name="chevron" className={`h-4 w-4 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <>
        <div className="pc-folks-bg" onClick={close} />
        <div id={id} className="pc-folks-pop" role="group" aria-label="ดูตารางของใคร (ติ๊กได้หลายคน)">
          <label><input type="checkbox" checked={!on.length} onChange={() => onChange([])} /><b>ทุกคน</b></label>
          {list.map((p) => <label key={p.id}><input type="checkbox" checked={value.includes(p.id)} onChange={() => onChange(value.includes(p.id) ? value.filter((x) => x !== p.id) : [...value, p.id])} /><b>{nameOf(p)}</b><i>{p.unit}</i><small>{p.n ? `${p.n} นัด` : "ไม่มีนัด"}</small></label>)}
        </div>
      </>}
    </div>
  );
}
