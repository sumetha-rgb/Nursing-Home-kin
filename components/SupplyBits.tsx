"use client";
/**
 * ชิ้นส่วนฟอร์มเวชภัณฑ์ที่ใช้ร่วมกัน (คลังเวชภัณฑ์สาขา · ของผู้ป่วยที่ญาตินำมา)
 *  QtyInput = ช่องจำนวนแบบ − / + กดง่ายบนมือถือ · QuickAdd = ชิปจำนวนด่วน · UnitPick = ชิปหน่วย + พิมพ์หน่วยอื่น
 *  ห่อเนื้อหาในหน้าต่างด้วย className="sp" → มือถือแสดงเป็นแผ่นเลื่อนขึ้นจากด้านล่าง (globals.css .sp)
 */
import { useId } from "react";

const num = (v: string) => (v === "" ? 0 : Number(v) || 0);
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export function QtyInput({ value, onChange, min = 0, step = 1, unit, label, decimal, autoFocus }: {
  value: string; onChange: (v: string) => void; min?: number; step?: number; unit?: string; label: string; decimal?: boolean; autoFocus?: boolean;
}) {
  const n = num(value);
  const set = (x: number) => onChange(fmt(Math.max(min, x)));
  return (
    <div className="sp-qty">
      <button type="button" aria-label={`ลด${label}`} disabled={n <= min} onClick={() => set(n - step)}>−</button>
      <input type="number" min={min} step={decimal ? "any" : 1} inputMode={decimal ? "decimal" : "numeric"} aria-label={label}
        value={value} onChange={(e) => onChange(e.target.value)} placeholder="0" autoFocus={autoFocus} />
      <button type="button" aria-label={`เพิ่ม${label}`} onClick={() => set(n + step)}>+</button>
      {unit && <span className="sp-qty-u">{unit}</span>}
    </div>
  );
}

/** ชิปจำนวนด่วน: add = บวกเพิ่มจากค่าเดิม · ไม่ใส่ = ตั้งเป็นค่านั้น */
export function QuickAdd({ value, onChange, steps, add, label }: { value: string; onChange: (v: string) => void; steps: number[]; add?: boolean; label: string }) {
  return (
    <div className="sp-chips" role="group" aria-label={label}>
      {steps.map((s) => {
        const on = !add && num(value) === s && value !== "";
        return <button type="button" key={s} className={on ? "is-on" : ""} aria-pressed={add ? undefined : on}
          onClick={() => onChange(fmt(add ? num(value) + s : s))}>{add ? `+${s}` : s}</button>;
      })}
    </div>
  );
}

export function UnitPick({ value, onChange, units, label = "หน่วย" }: { value: string; onChange: (v: string) => void; units: string[]; label?: string }) {
  const id = useId();
  const other = value !== "" && !units.includes(value);
  return (
    <div className="sp-chips" role="group" aria-label={label}>
      {units.map((u) => <button type="button" key={u} className={value === u ? "is-on" : ""} aria-pressed={value === u} onClick={() => onChange(u)}>{u}</button>)}
      <label htmlFor={id} className={`sp-unit-other ${other ? "is-on" : ""}`}>
        <span className="sr-only">หน่วยอื่น</span>
        <input id={id} value={other ? value : ""} onChange={(e) => onChange(e.target.value)} placeholder="หน่วยอื่น" />
      </label>
    </div>
  );
}
