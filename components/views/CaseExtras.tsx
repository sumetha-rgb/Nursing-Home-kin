"use client";
import { useState } from "react";
import type { TemplateJob } from "@/lib/assignTemplates";
import { DateField } from "../ui";
import { DAYS_TH } from "@/lib/taskPlan";

const digits = (n: number) => String(n).padStart(2, "0");
const hours = Array.from({ length: 24 }, (_, i) => digits(i));
const minuteOptions = Array.from({ length: 60 }, (_, i) => digits(i));

export default function CaseExtras({ library, categories, frequent, draft, edit, date, shift, jobs, add }: {
  categories: string[]; frequent: string[][]; library: string[][]; draft: string[] | null; edit: (row: string[] | null) => void;
  date: string; shift: (time: string) => string; jobs: TemplateJob[]; add: (job: TemplateJob) => void;
}) {
  const [category, setCategory] = useState("*");
  const [query, setQuery] = useState("");
  const [day, setDay] = useState(date);
  const [hour, setHour] = useState("");
  const [minute, setMinute] = useState("00");
  const time = hour ? hour + ":" + minute : "";
  const [preset, setPreset] = useState("30");
  const [minutes, setMinutes] = useState("");
  const [repeat, setRepeat] = useState("once");
  const [days, setDays] = useState<number[]>([]);
  const pool = category === "*" ? frequent : library.filter(r => r[3]?.trim() === category);
  const matches = query.trim() ? library.filter(r => [r[1], r[2], r[3]].join(" ").toLowerCase().includes(query.trim().toLowerCase())) : pool;
  const duration = Number(preset === "custom" ? minutes : preset);
  const validDuration = preset === "0" || (Number.isInteger(duration) && duration > 0 && duration < 1440);
  const valid = (repeat !== "once" || day) && time && validDuration && (repeat !== "days" || days.length);
  const duplicate = draft && time && jobs.some(j => j.task === draft[1] && j.time === time && (!j.once || repeat !== "once" || day === j.once));
  const finish = Number(hour) * 60 + Number(minute) + duration;
  const end = digits(Math.floor(finish / 60) % 24) + ":" + digits(finish % 60);
  function reset() {
    setDay(date); setHour(""); setMinute("00"); setDays([]); setRepeat("once"); setPreset("30"); setMinutes("");
  }
  function save() {
    if (!draft || !valid || duplicate) return;
    add({ task: draft[1], ins: draft[2] || "-", time, ...(duration ? { end } : {}), shift: shift(time),
      ...(repeat === "once" ? {once:day} : repeat === "days" ? {days} : {}) });
    reset();
  }
  if (draft) return <div className="case-editor">
    <b>ตั้งเวลา · {draft[1]}</b>
    <div className="grid gap-2">
      <label>วันทำงาน<select value={repeat} onChange={e => setRepeat(e.target.value)}>
        <option value="once">ครั้งเดียวตามวันที่</option><option value="daily">ทุกวัน</option><option value="days">เลือกวันในสัปดาห์</option>
      </select></label>
      {repeat === "once" && <div>วันที่ทำงาน (พ.ศ.)
        <DateField value={day} onChange={e => setDay(e.target.value)} aria-label="วันที่ทำงาน" required />
      </div>}
    </div>
    {repeat === "days" && <div className="as2-cats">{DAYS_TH.map((day,i) =>
      <button key={day} type="button" aria-pressed={days.includes(i+1)} onClick={() => setDays(old => old.includes(i+1) ? old.filter(d => d !== i+1) : [...old,i+1].sort())}>{day}</button>)}</div>}
    <fieldset className="min-w-0">
      <legend>เวลาเริ่ม (24 ชั่วโมง)</legend>
      <div className="grid grid-cols-2 gap-2">
        <label><span className="text-xs text-gold-700">ชั่วโมง</span>
          <select value={hour} onChange={e => setHour(e.target.value)} aria-label="ชั่วโมง">
            <option value="">เลือก</option>
            {hours.map(h => <option key={h} value={h}>{h}</option>)}
          </select>
        </label>
        <label><span className="text-xs text-gold-700">นาที</span>
          <select value={minute} onChange={e => setMinute(e.target.value)} aria-label="นาที">
            {minuteOptions.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
      </div>
    </fieldset>
    <label>ระยะเวลา
      <select aria-label="ระยะเวลา" value={preset} onChange={e => setPreset(e.target.value)}>
        <option value="0">ไม่กำหนด</option>
        <option value="60">1 ชั่วโมง</option>
        <option value="30">30 นาที</option>
        <option value="custom">กำหนดเอง</option>
      </select>
    </label>
    {preset === "custom" && <label>ระยะเวลา (นาที)<input type="number" inputMode="numeric" min="1" max="1439" value={minutes} onChange={e => setMinutes(e.target.value)} /></label>}
    <div aria-live="polite" className="rounded-lg bg-white px-3 py-2 font-semibold text-gold-800">
      {!time ? "เลือกชั่วโมงและนาที" : preset === "0" ? `เริ่ม ${time} น. · ไม่กำหนดเวลาจบ` : validDuration
        ? <>เริ่ม {time} น. · จบ {end} น.{finish >= 1440 && " วันถัดไป"}</> : "ระบุระยะเวลา 1–1,439 นาที"}
    </div>
    {duplicate && <p role="alert">มีงานนี้ในเวลานี้แล้ว กรุณาเลือกเวลาอื่น</p>}
    <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" onClick={save} disabled={!valid || !!duplicate}>เพิ่มในเคส</button>
      <button type="button" className="btn-soft" onClick={() => { reset(); edit(null); }}>ยกเลิกการเพิ่ม</button></div>
  </div>;
  return <>
    <div className="as2-cats" role="group" aria-label="หมวดงาน">
      {["*", ...categories].map(c => <button key={c} type="button" aria-pressed={!query.trim() && category === c}
        onClick={() => { setCategory(c); setQuery(""); }}>{c === "*" ? "ใช้บ่อย" : c.replace(/\s*\(.*\)$/, "")}</button>)}
    </div>
    <input type="search" aria-label="ค้นหางานเพิ่ม" placeholder="ค้นหาทุกหมวด หรือพิมพ์งานใหม่" value={query} onChange={e => setQuery(e.target.value)} />
    <p className="as2-hint">คลิกงาน หรือลากไปวางในตัวอย่างเคส ({matches.length} งาน)</p>
    <div className="case-library" key={category + query}>
      {matches.map(r => <button type="button" key={r[1]} draggable onDragStart={e => {
        e.dataTransfer.setData("application/x-kin-job", r[1]); e.dataTransfer.effectAllowed = "copy";
      }} onClick={() => edit(r)}>
        <b>{r[1]}</b>
        {r[2] && r[2] !== "-" && <small>{r[2]}</small>}
      </button>)}
      {query.trim() && !library.some(r => r[1] === query.trim()) && <button type="button" onClick={() => edit(["",query.trim(),"-"])}>+ {query.trim()}</button>}
    </div>
  </>;
}
