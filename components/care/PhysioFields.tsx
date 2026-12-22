"use client";
import { useState } from "react";
import PickList from "../PickList";
import { TimeInput } from "../ui";
import { OptionDialog, useOptionAdd, useOptions } from "../OptionSettings";
import { useApp } from "@/lib/app";
import { NO_RE } from "@/lib/physio";

/**
 * ช่องกรอกของนัดทีมฟื้นฟู ใช้ร่วมกันในหน้าต่างวางนัด (PhysioBook) และหน้าต่างนัด (PhysioSlot) · 22 ธ.ค. 2569
 *  TimeRange = เวลาเริ่ม–จบ ตั้งเองได้ · NoField = เลขครั้ง พิมพ์แก้/ลบได้ · PlacePick = ห้องที่ทำตามรายการของสาขา
 */
export const toMin = (t: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(t ?? ""); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
export const hm = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const LENS = [30, 45, 60, 90, 120];

/** เวลาเริ่ม–จบ: เปลี่ยนเวลาเริ่ม = เลื่อนทั้งนัด (ความยาวเท่าเดิม) · เปลี่ยนเวลาจบหรือกดปุ่มนาที = เปลี่ยนความยาว */
export function TimeRange({ time, minutes, onTime, onMinutes }: { time: string; /** NaN = ยังไม่เลือกเวลาจบ */ minutes: number; onTime: (t: string) => void; onMinutes: (n: number) => void }) {
  const a = toMin(time), e = a + minutes;
  const end = Number.isNaN(e) || e < 0 || e >= 1440 ? "" : hm(e);
  return (
    <div className="pb-time">
      <div className="pb-row">
        <div><p className="label">เริ่ม <b className="text-red-500">*</b></p><TimeInput value={time} onChange={onTime} /></div>
        <div><p className="label">ถึง <b className="text-red-500">*</b></p><TimeInput value={end} onChange={(t) => onMinutes(t && !Number.isNaN(a) ? toMin(t) - a : NaN)} /></div>
      </div>
      <div className="pb-lens" role="group" aria-label="ความยาวนัด">
        {LENS.map((n) => <button key={n} type="button" aria-pressed={minutes === n} onClick={() => onMinutes(n)}>{n} นาที</button>)}
        {minutes > 0 && !LENS.includes(minutes) && <button type="button" aria-pressed="true">{minutes} นาที</button>}
      </div>
    </div>
  );
}

/** เลขครั้ง: value null = ตามระบบ (auto) · พิมพ์ทับหรือลบได้ · ลบจนว่างแล้วออกจากช่อง = กลับเป็นตามระบบ */
export function NoField({ value, auto, total, onChange }: { value: string | null; auto: number; total: number; onChange: (v: string | null) => void }) {
  if (!total) return <div className="pb-no"><span className="pb-no-in"><input disabled value="" placeholder="เลือกผู้รับบริการก่อน" aria-label="ครั้งที่" /></span></div>;
  const own = value !== null && value.trim() !== "" && value.trim() !== String(auto);
  return (
    <div className="pb-no">
      <span className="pb-no-in">
        <input value={value ?? String(auto)} maxLength={16} inputMode="text" autoComplete="off" aria-label="ครั้งที่" onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(e.target.value.replace(/[^\d+,-]/g, ""))} onBlur={() => { if (!value?.trim()) onChange(null); }} />
        <i>/ {total}</i>
      </span>
      {own && <button type="button" className="row-action" onClick={() => onChange(null)}>ใช้ตามระบบ ({auto})</button>}
    </div>
  );
}
/** ค่าที่ส่งไปบันทึก: ตรงกับที่ระบบนับ หรือว่าง = "" (ให้ระบบนับต่อ) */
export const noOut = (value: string | null, auto: number) => { const v = (value ?? "").trim(); return !v || v === String(auto) ? "" : v; };
export const noBad = (value: string | null) => !!value?.trim() && !NO_RE.test(value.trim());

const TYPE = "__type", NONE = "__none";
/** ห้องที่ทำ: เลือกจากรายการของสาขา · ผู้มีสิทธิ์จัดตารางพิมพ์ชื่อใหม่แล้วเพิ่มเข้ารายการได้เลย หรือกดปุ่มท้ายรายการเพื่อแก้ชื่อ/ลบห้อง · พิมพ์เอง = ใช้เฉพาะนัดนี้ ไม่เข้ารายการ */
export function PlacePick({ value, onChange, branch }: { value: string; onChange: (v: string) => void; branch: string }) {
  const { values } = useOptions("physio_places", branch);
  const { canEdit, add } = useOptionAdd("physio_places", branch);
  const { toast } = useApp();
  const [typing, setTyping] = useState(false), [manage, setManage] = useState(false);
  const create = (t: string) => { const r = add(t); if ("err" in r) return toast({ type: "warn", title: "เพิ่มห้องไม่ได้", detail: r.err }); onChange(r.ok); toast(`เพิ่ม ${r.ok} ในรายการห้องแล้ว`); };
  const opts = [{ value: NONE, title: "ไม่ระบุห้อง" }, ...values.map((v) => ({ value: v, title: v })), ...(value && !values.includes(value) ? [{ value, title: value }] : []), { value: TYPE, title: "พิมพ์เอง (ใช้เฉพาะนัดนี้)" }];
  return (
    <div className="pb-place">
      {typing
        ? <input autoFocus value={value} maxLength={60} placeholder="พิมพ์ชื่อห้อง" aria-label="ห้องที่ทำ" onChange={(e) => onChange(e.target.value)} onBlur={() => setTyping(false)} />
        : <PickList value={value} aria-label="ห้องที่ทำ" title="ห้องที่ทำ" placeholder="— เลือกห้อง —" options={opts}
            onCreate={canEdit ? create : undefined} action={canEdit ? { label: "แก้ชื่อหรือลบห้อง", onClick: () => setManage(true) } : undefined}
            onChange={(v) => { if (v === TYPE) { onChange(""); setTyping(true); } else onChange(v === NONE ? "" : v); }} />}
      {manage && <OptionDialog group="physio" lists={["physio_places"]} branch={branch} onClose={() => setManage(false)} />}
    </div>
  );
}
