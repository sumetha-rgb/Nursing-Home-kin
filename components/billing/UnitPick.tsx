"use client";
import Icon from "../Icon";
import { BillUnit, LP71_UNITS } from "@/lib/billCodes";

/** ติ๊กว่าบิลของลาดพร้าว 71 เป็นของหน่วยไหน (001 / 002) · ติ๊กได้ช่องเดียว · small = แบบสั้นในตาราง */
export function UnitPick({ value, onChange, small = false, label = "บิลนี้เป็นของ" }: { value: string; onChange: (v: BillUnit | "") => void; small?: boolean; label?: string }) {
  return (
    <div role="group" aria-label={label} className={small ? "unit-pick is-small" : "unit-pick"}>
      {LP71_UNITS.map((u) => {
        const on = value === u.code;
        return (
          <label key={u.code} className={`unit-opt ${on ? "is-on" : ""}`}>
            <input type="checkbox" className="sr-only" checked={on} onChange={() => onChange(on ? "" : u.code)} />
            <span className="amt-check" aria-hidden="true">{on && <Icon name="check" className="h-4 w-4" />}</span>
            <span><b>{u.code}</b> {u.name}</span>
          </label>
        );
      })}
    </div>
  );
}
