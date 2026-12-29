"use client";
import { addDatedTasks } from "@/lib/store";
import CaseExtras from "./CaseExtras";
import { assignTemplates, type TemplateJob } from "@/lib/assignTemplates";
import { useEffect, useMemo, useState } from "react";
import { Modal, calendarDate } from "../ui";
import PickList from "../PickList";
import { hourOf, shiftOfHour, type ShiftCfg } from "@/lib/shifts";
import { DAYS_TH, isoDow, parseRepeat, parseWindows, repeatText, type Repeat } from "@/lib/taskPlan";

/**
 * มอบหมายงาน (30 พ.ย. 2569 · ออกแบบใหม่ให้ง่าย) · ทำทีละขั้น กดเลือกเป็นหลัก แทบไม่ต้องพิมพ์
 *  จอคอม: 3 คอลัมน์ในหน้าเดียว (ดูแลใคร | งานอะไร + คำสั่งงาน | ทำวันไหน + เวลา) · ใครเป็นคนทำ (ไม่บังคับ) อยู่ใต้ "ดูแลใคร" · แถบขั้นตอน 1–4 ล่างหน้าต่างบอกว่าทำขั้นไหนแล้ว กดแล้วเลื่อนไปที่ขั้นนั้น · รายการยาวเลื่อนในกล่องของตัวเอง · มือถือ: เรียงลงล่าง
 *  1 ให้ใคร: ยังไม่แสดงรายชื่อทุกคน · แตะห้องเพื่อดูคนในห้องนั้น (มีปุ่มเลือกทั้งห้อง) หรือพิมพ์ชื่อ/เลขห้องแล้วค่อยขึ้นรายชื่อ · คนที่เลือกขึ้นเป็นป้ายด้านบน (แตะ ✕ เอาออก)
 *  2 งานอะไร: แตะหมวดก่อน (ใช้บ่อย = งานที่สาขามอบหมายบ่อย) แล้วเลือกงานจาก dropdown ของหมวดนั้น · หรือพิมพ์ชื่องานเอง
 *    ครั้งละ 1 งาน · งานจากรายการงานเติมเวลา วันทำซ้ำ และคำสั่งงานให้
 *  4 เวลา: แตะชั่วโมง (เลือกได้หลายเวลา) · เวลาอื่นทีละ 30 นาที · ใช้เวลานานเท่าไร
 *  3 ทำวันไหน: เฉพาะวันนี้ / ทุกวัน / เลือกวัน
 *  รายละเอียดเพิ่ม (ไม่บังคับ): คำสั่งงาน · ผู้รับผิดชอบ (ใช้กับงานของวันนี้)
 */
export type AssignPlan = { who: string; name: string; ins: string; s: string; e: string; sh: string; owner?: string };
export type RoutineItem = TemplateJob & { resident: string };
export type AssignResult = { made: number; skipped: number; routines: number; routineFail: boolean };

const DUR = [0, 30, 60, 120] as const;
/** ป้ายงานที่แสดงต่อครั้ง (ไม่ต้องเลื่อน) */
const MAX_SHOWN = 12;
const durText = (m: number) => (!m ? "ไม่กำหนด" : m < 60 ? `${m} นาที` : m % 60 ? `${Math.floor(m / 60)} ชม. ${m % 60} นาที` : `${m / 60} ชม.`);
/** กำหนดเอง: ทุก 15 นาที ถึง 8 ชม. */
const DUR_ALL = Array.from({ length: 32 }, (_, i) => (i + 1) * 15);

const medicationTasks = [
  ["ตรวจสอบรายการยา", "ตรวจสอบรายการยาปัจจุบันกับใบสั่งยาและบันทึกข้อแตกต่าง"],
  ["จัดเตรียมยา", "จัดเตรียมยาตามใบสั่งยาของผู้รับบริการและบันทึกผู้จัดยา"],
  ["ให้ยาตามแผนการรักษา", "บันทึกการให้ยาตามคำสั่งแพทย์ พร้อมเวลาที่ให้จริง"],
  ["ติดตามการรับประทานยา", "บันทึกการรับประทานยาและเหตุผลกรณีไม่ได้รับยา"],
  ["ติดตามอาการหลังได้รับยา", "บันทึกอาการหลังได้รับยาและแจ้งพยาบาลหากพบความผิดปกติ"],
  ["ตรวจนับยาคงเหลือ", "ตรวจนับยาคงเหลือ ตรวจวันหมดอายุ และแจ้งรายการที่ต้องเบิกเพิ่ม"],
].map(([title, instruction]) => ["", title, instruction, "การใช้ยา", "", "", "", "", "ครั้งเดียว"]);

const searchText = (value: string) => value.toLowerCase().replace(/\s+/g, "");

export default function AssignDialog({ open, onClose, date, dateText, people, master, cfg, staff = [], staffSub = {}, popular = [], fixed, onCreate, onRoutines, onDone }: {
  open: boolean; onClose: () => void;
  /** วันที่ของหน้ามอบหมายงาน (YYYY-MM-DD) · ข้อความวันที่ */
  date: string; dateText: string;
  people: { name: string; room: string }[];
  /** แถวรายการงาน [รหัส, ชื่องาน, คำสั่งงาน, หมวด, กะ, สาขา, วิชาชีพ, เวลาแนะนำ, ทำเมื่อไร] */
  master: string[][];
  cfg: ShiftCfg;
  /** พนักงานที่เลือกเป็นผู้รับผิดชอบได้ (ไม่ส่ง = ไม่มีช่องผู้รับผิดชอบ) */
  staff?: string[];
  /** คำอธิบายใต้ชื่อพนักงาน เช่น "เวรเช้า · พยาบาล" (คนที่เข้าเวรวันนี้ส่งมาก่อน) */
  staffSub?: Record<string, string>;
  /** ชื่องานที่สาขามอบหมายบ่อย เรียงมาก→น้อย (หมวด "ใช้บ่อย") */
  popular?: string[];
  /** มอบหมายให้คนนี้คนเดียว (เปิดจากหน้ารายคน เช่น KinApp) · ไม่ต้องเลือก "ให้ใคร" */
  fixed?: { name: string; room: string };
  onCreate: (plans: AssignPlan[]) => number;
  /** ตั้งงานประจำ · คืนจำนวนที่ตั้งได้ */
  onRoutines: (items: RoutineItem[]) => Promise<number>;
  onDone: (r: AssignResult) => void;
}) {
  const [scheduleError, setScheduleError] = useState("");
  const [mode, setMode] = useState(-2);
  const [extraJobs, setExtraJobs] = useState<TemplateJob[]>([]);
  const [draft, setDraft] = useState<string[] | null>(null);
  const chooseMode = (next: number) => {
    setScheduleError(""); setMode(next); setExcluded([]); setExtraJobs([]); setDraft(null);
  };
  const [excluded, setExcluded] = useState<TemplateJob[]>([]);
  const template = assignTemplates[mode];
  const [allPeople, setAllPeople] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState("");
  /** ห้องที่เลือกจากช่องเลือกห้อง ("" = ทุกห้อง · "-" = ยังไม่ระบุห้อง) */
  const [room, setRoom] = useState("");
  /** ห้องที่เปิดดูรายชื่ออยู่ ("" = ยังไม่เปิด · "-" = ไม่มีห้อง) */
  const [selectedTask, setSelectedTask] = useState(false);
  const [searchField, setSearchField] = useState<"task" | "ins" | null>(null);
  const [task, setTask] = useState("");
  const [ins, setIns] = useState("");
  const [times, setTimes] = useState<string[]>([]);
  const [dur, setDur] = useState(0);
  /** เปิดตัวเลือกกำหนดเอง (ค่าที่ไม่ตรงปุ่มลัด = เปิดเอง) */
  const [durOwn, setDurOwn] = useState(false);
  const [rep, setRep] = useState<Repeat>({ rep: "once", days: [] });
  const [owner, setOwner] = useState("");
  /** หมวดงานที่กรองอยู่ ("" = ทั้งหมด) */
  const [cat, setCat] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { chooseMode(-2); setAllPeople(false); setSelectedTask(false); setSearchField(null); setPicked(fixed ? [fixed.name] : []); setQ(""); setRoom(""); setTask(""); setIns(""); setTimes([]); setDur(0); setDurOwn(false); setRep({ rep: "once", days: [] }); setOwner(""); setCat(""); setBusy(false); } }, [open]);

  const lib = useMemo(() => { const seen = new Set<string>(); return [...master, ...medicationTasks].filter((r) => r[1] && !seen.has(r[1]) && seen.add(r[1])); }, [master]);
  const d0 = Math.round(cfg.d * 60);
  const toMin = (t: string) => Math.round(hourOf(t) * 60);
  const fmt = (m: number) => { const x = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
  /** ลำดับในวันทำงาน (เริ่มต้นกะเช้า) */
  const ord = (t: string) => (toMin(t) - d0 + 1440) % 1440;
  const shOf = (t: string) => shiftOfHour(hourOf(t), cfg);
  const hours = Array.from({ length: 24 }, (_, i) => fmt(d0 + i * 60));
  const halfHours = Array.from({ length: 48 }, (_, i) => fmt(d0 + i * 30));
  const dow = isoDow(date);

  /** แตะงานจากรายการงาน: เติมเวลาแนะนำ วันทำซ้ำ และคำสั่งงาน */
  const pickTask = (r: string[]) => {
    setSearchField(null);
    setSelectedTask(true);
    setTask(r[1]);
    setIns(r[2] && r[2] !== "-" ? r[2] : "");
    const wins = parseWindows(r[7]);
    if (wins.length) {
      setTimes([...new Set(wins.map((w) => w.s))].sort((a, b) => ord(a) - ord(b)));
      const w = wins[0]; const len = w.e ? (toMin(w.e) - toMin(w.s) + 1440) % 1440 : 0;
      setDur(len > 0 && len <= 480 ? len : 0); setDurOwn(len > 0 && !DUR.includes(len as (typeof DUR)[number]));
    }
    const rp = parseRepeat(r[8]); setRep(rp.rep === "days" && !rp.days.length ? { rep: "once", days: [] } : rp);
  };
  const toggleTime = (t: string) => setTimes((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t].sort((a, b) => ord(a) - ord(b))));

  const name = task.trim();
  const todayToo = rep.rep !== "days" || rep.days.includes(dow);
  const preview = template ? [...template.jobs, ...extraJobs].sort((a,b) => ord(a.time) - ord(b.time)) : [];
  const selected = preview.filter(job => !excluded.includes(job));
  const due = selected.filter(job => job.once ? job.once === date : !job.days || job.days.includes(dow));
  const problem = mode === -2 ? "เลือกรูปแบบการมอบหมาย" : draft ? "ตั้งเวลาแล้วกดเพิ่มในเคส" : !picked.length ? "ยังไม่ได้เลือกผู้รับบริการ (ขั้น 1)" : template ? (selected.length ? "" : "เลือกอย่างน้อย 1 งาน") : !name ? "ยังไม่ได้เลือกงาน (ขั้น 2)" : rep.rep === "days" && !rep.days.length ? "ยังไม่ได้เลือกวัน (ขั้น 3)" : !times.length ? "ยังไม่ได้เลือกเวลา (ขั้น 4)" : "";
  const made = todayToo ? picked.length * times.length : 0;
  const whenText = rep.rep === "once" ? dateText : rep.rep === "daily" ? "ทุกวัน" : `ทุกวัน${rep.days.map((d) => DAYS_TH[d - 1]).join(" ")}`;

  const go = async () => {
    if (problem || busy) return;
    setBusy(true);
    const plans: AssignPlan[] = [];
    const items: RoutineItem[] = [];
    if (template) {
      for (const who of picked) {
        for (const job of selected) if (!job.once) items.push({ ...job, resident: who });
        for (const job of due) plans.push({ who, name: job.task, ins: job.ins, s: job.time, e: job.end || "", sh: job.shift, owner: owner || undefined });
      }
    } else for (const who of picked) for (const s of times) {
      const e = dur ? fmt(toMin(s) + dur) : "", sh = shOf(s);
      if (todayToo) plans.push({ who, name, ins: ins.trim() || "-", s, e, sh, owner: owner || undefined });
      if (rep.rep !== "once") items.push({ resident: who, task: name, ins: ins.trim() || "-", shift: sh, time: s, ...(e ? { end: e } : {}), ...(rep.rep === "days" ? { days: rep.days } : {}) });
    }
    let scheduled = 0, already = 0;
    setScheduleError("");
    for (const day of new Set(selected.flatMap(j => j.once && j.once !== date ? [j.once] : []))) {
      const rows = selected.filter(j => j.once === day).flatMap(j => picked.map(who =>
        [who, j.task, owner || "-", j.time, j.shift, "รอทำ", j.ins || "-", "-", "-", "-", "-", "", j.end || ""]));
      try {
        const added = await addDatedTasks(day, rows);
        scheduled += added;
        already += rows.length - added;
      } catch {
        setScheduleError("บันทึกงานวันที่ " + calendarDate(day) + " ไม่สำเร็จ กรุณาลองอีกครั้ง ระบบจะข้ามงานที่บันทึกแล้ว");
        setBusy(false);
        return;
      }
    }
    const mk = plans.length ? onCreate(plans) : 0;
    const skipped = plans.length - mk + already;
    let routines = 0;
    try { if (items.length) routines = await onRoutines(items); } catch { /* แจ้งผลด้านล่าง */ }
    setBusy(false);
    onClose();
    onDone({ made: mk + scheduled, skipped, routines, routineFail: items.length > 0 && routines === 0 });
  };

  const roomOf = (p: { room: string }) => (p.room && p.room !== "-" ? p.room : "");
  const toggleRoom = (names: string[]) => setPicked((l) => (names.every((n) => l.includes(n)) ? l.filter((x) => !names.includes(x)) : [...new Set([...l, ...names])]));
  const qq = q.trim().toLowerCase();
  const byRoomNo = (a: { name: string; room: string }, b: { name: string; room: string }) => (roomOf(a) || "￿").localeCompare(roomOf(b) || "￿", "th", { numeric: true }) || a.name.localeCompare(b.name, "th");
  /** ห้องที่มีผู้รับบริการ (ช่องเลือกห้อง) เรียงตามเลขห้อง · ยังไม่ระบุห้องอยู่ท้าย */
  const rooms = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of [...people].sort(byRoomNo)) { const r = roomOf(p) || "-"; m.set(r, [...(m.get(r) ?? []), p.name]); }
    return [...m.entries()];
  }, [people]); // eslint-disable-line react-hooks/exhaustive-deps
  const roomNames = room ? rooms.find(([r]) => r === room)?.[1] ?? [] : [];
  /** รายชื่อ: กรองตามห้องที่เลือก + คำค้นหา · เรียงตามเลขห้อง */
  const shown = people.filter((p) => (!room || (roomOf(p) || "-") === room) && (!qq || p.name.toLowerCase().includes(qq) || p.room.toLowerCase().includes(qq))).sort(byRoomNo);
  /** คนที่เลือกไว้แต่ไม่อยู่ในรายชื่อที่กรองอยู่ (บอกจำนวน + ปุ่มดูทุกห้อง) */
  const hiddenPicked = picked.filter((n) => !shown.some((p) => p.name === n));
  const cats = useMemo(() => [...new Set(lib.map((r) => (r[3] || "").trim()).filter((x) => x && x !== "-"))], [lib]);
  /** ใช้บ่อย: งานที่มอบหมายบ่อยก่อน แล้วเติมด้วยงานต้นรายการให้ครบ 12 */
  const freq = useMemo(() => { const byName = new Map(lib.map((r) => [r[1], r])); const out = popular.map((n) => byName.get(n)).filter(Boolean) as string[][]; for (const r of lib) { if (out.length >= MAX_SHOWN) break; if (!out.includes(r)) out.push(r); } return out.slice(0, MAX_SHOWN); }, [lib, popular]);
  /** งานในหมวดที่เลือก ("*" = ใช้บ่อย · "" = ยังไม่เลือกหมวด) */
  const pool = cat === "*" ? freq : cat ? lib.filter((r) => (r[3] || "").trim() === cat) : [];
  const fromLib = selectedTask && lib.find((r) => r[1] === name);
  const query = searchText(searchField === "task" ? task : searchField === "ins" ? ins : "");
  const matches = query ? lib.filter(r => [r[1], r[2], r[3]].some(v => v && v !== "-" && searchText(v).includes(query)))
    .sort((a, b) => Number(searchText(b[1]).startsWith(query)) - Number(searchText(a[1]).startsWith(query))) : [];
  const instructionsOnly = searchField === "ins" && !!name;
  const suggestions = matches.length > 0 && <div className="as2-suggestions" role="group" aria-label="รายการที่ตรงกัน">
    {matches.map(r => <button type="button" key={r[1]} onClick={() => {
      if (instructionsOnly) {
        setIns(r[2] && r[2] !== "-" ? r[2] : r[1]);
        setSearchField(null);
      } else {
        setCat(r[3]?.trim() || "");
        pickTask(r);
      }
    }}>
      <b>{r[1]}</b>
      {r[2] && r[2] !== "-" && <small>{r[2]}</small>}
    </button>)}
  </div>;
  const extraTimes = times.filter((t) => !hours.includes(t));

  return (
    <Modal open={open} wide title="มอบหมายงาน" onClose={busy ? () => {} : onClose}
      footer={mode === -2 ? null : <div className="as2-f">
        {!template && <ol className="as2-steps" aria-label="ขั้นตอน">
          {([["as2-s1", fixed ? "ดูแลใคร" : "ห้อง/ใคร", picked.length > 0], ["as2-s2", "งานอะไร", !!name], ["as2-s3", "ทำวันไหน", rep.rep !== "days" || rep.days.length > 0], ["as2-s4", "เวลา", times.length > 0]] as const).map(([id, l, ok], i) => (
            <li key={id}><button type="button" className={ok ? "is-ok" : ""} onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "nearest" })}><i>{ok ? "✓" : i + 1}</i>{l}</button></li>))}
        </ol>}
        <p className="as2-sum">{scheduleError ? <em>{scheduleError}</em> : problem ? <em>{problem}</em> : template ? <>
          <b>{template.label}</b> · {picked.length} คน · งานที่เลือก {selected.length * picked.length} รายการ
          <small>{dateText} ตรงกับตาราง {due.length * picked.length} งาน · ข้ามรายการซ้ำ</small>
        </> : <>
          <b>{name}</b> · {picked.length} คน · {times.join(", ")}{dur ? ` (${durText(dur)})` : ""} · {whenText}
          <small>{todayToo ? `${dateText}ได้ ${made} งาน` : `${dateText}ยังไม่มีงาน · เริ่มวันที่เลือก`}{rep.rep !== "once" ? " · วันต่อไปงานขึ้นให้เอง" : ""}</small>
        </>}</p>
        <div className="as2-btns">
          <button type="button" className="btn-soft" disabled={busy} onClick={onClose}>ยกเลิก</button>
          <button type="button" className="btn-primary" disabled={!!problem || busy} onClick={go}>{busy ? "กำลังมอบหมาย…" : "มอบหมาย"}</button>
        </div>
      </div>}>
      <label className="mb-3 block text-sm font-semibold">รูปแบบการมอบหมาย
        <select aria-label="รูปแบบการมอบหมาย" className="mt-1" disabled={busy} value={mode} onChange={e => chooseMode(Number(e.target.value))}>
          <option disabled value={-2}>เลือกรูปแบบการมอบหมาย</option>
          <option value={-1}>มอบหมายรายครั้ง</option>
          {assignTemplates.map((t,i) => <option key={t.label} value={i}>{t.label}</option>)}
        </select>
      </label>
      {mode !== -2 && <div className="as2">
        {/* 1 ให้ใคร (fixed = คนเดียวที่เลือกไว้แล้ว) */}
        {fixed ? (
          <section id="as2-s1" className="as2-s is-done as2-fixed">
            <h3><i>1</i>งานของ <b>{fixed.name}</b>{fixed.room && fixed.room !== "-" && <span className="as2-opt">ห้อง {fixed.room}</span>}</h3>
            {staff.length > 0 && <>
              <p className="as2-tlabel">ใครเป็นคนทำ <span className="as2-opt">ไม่บังคับ</span></p>
              <div className="as2-staff">
                <button type="button" aria-pressed={!owner} onClick={() => setOwner("")}><span>ทุกคนในเวร</span><small>ใครว่างก็รับทำ</small></button>
                {staff.map((x) => <button key={x} type="button" aria-pressed={owner === x} onClick={() => setOwner(owner === x ? "" : x)}><span>{owner === x ? "✓ " : ""}{x}</span>{staffSub[x] && <small>{staffSub[x]}</small>}</button>)}
              </div>
              <p className="as2-hint">{owner ? `งานจะขึ้นในรายการงานของ ${owner}` : "ทุกคนในเวรเห็นงานนี้ ใครว่างก็รับทำได้"}{owner && (template || rep.rep !== "once") ? " · เฉพาะวันนี้ วันต่อไปงานขึ้นให้ทุกคนในเวร" : ""}</p>
            </>}
          </section>
        ) : <>
        <section id="as2-s1" className={`as2-s ${picked.length ? "is-done" : ""}`}>
          <h3><i>1</i>{people.some((p) => roomOf(p)) ? "เลือกห้องและดูแลใคร" : "ดูแลใคร"} {picked.length > 0 && <span key={picked.length} className="as2-n is-bump" aria-live="polite">เลือกแล้ว {picked.length} คน</span>}
            <button type="button" className="as2-link" onClick={() => setPicked(picked.length === people.length ? [] : people.map((p) => p.name))}>{picked.length === people.length && people.length ? "ล้างทั้งหมด" : "เลือกทุกคน"}</button></h3>
          {people.length > 0 && <div className="as2-pfind">
            {rooms.length > 1 && <PickList className="as2-proom-pick" value={room} onChange={(v) => { setRoom(v); setAllPeople(false); }} aria-label="เลือกห้อง" title="เลือกห้อง" options={[
              { value: "", title: "ทุกห้อง", badge: String(people.length) },
              ...rooms.map(([r, ns]) => ({ value: r, title: r === "-" ? "ยังไม่ระบุห้อง" : `ห้อง ${r}`, badge: String(ns.length), tone: r === "-" ? ("muted" as const) : undefined })),
            ]} />}
            <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setAllPeople(false); }} placeholder="ค้นหาห้อง หรือชื่อ" aria-label="ค้นหาห้อง หรือชื่อผู้รับบริการ" />
          </div>}
          {room && roomNames.length > 1 && (() => { const n = roomNames.filter((x) => picked.includes(x)).length; return (
            <div className="as2-pbar"><span>{room === "-" ? "ยังไม่ระบุห้อง" : `ห้อง ${room}`} · {n ? `เลือก ${n}/${roomNames.length}` : `${roomNames.length} คน`}</span>
              <button type="button" onClick={() => toggleRoom(roomNames)}>{n === roomNames.length ? "เอาออกทั้งห้อง" : "เลือกทั้งห้อง"}</button></div>); })()}
          {hiddenPicked.length > 0 && <p className="as2-pother">{room ? "เลือกไว้จากห้องอื่นอีก" : "เลือกไว้แล้วอีก"} {hiddenPicked.length} คน{room ? "" : " (ไม่อยู่ในผลค้นหา)"}
            <button type="button" onClick={() => { setRoom(""); setQ(""); setAllPeople(false); }}>{room ? "ดูทุกห้อง" : "ล้างคำค้นหา"}</button></p>}
          {people.length ? <div className={allPeople ? "as2-plist" : "as2-plist is-short"} role="group" aria-label="รายชื่อผู้รับบริการ">
            {(allPeople ? shown : shown.slice(0, 5)).map((p) => { const on = picked.includes(p.name); return (
              <button key={p.name} type="button" aria-pressed={on} className="as2-prow" onClick={() => setPicked((l) => (on ? l.filter((x) => x !== p.name) : [...l, p.name]))}>
                <i aria-hidden>{on ? "✓" : ""}</i><span>{p.name}</span>{roomOf(p) && <small>ห้อง {p.room}</small>}
              </button>); })}
            {!shown.length && <p className="as2-hint as2-pnone">ไม่พบห้องหรือชื่อนี้</p>}
          </div> : <p className="as2-hint">ยังไม่มีผู้รับบริการในสาขา</p>}
          {shown.length > 5 && <button type="button" className="as2-more-people" aria-expanded={allPeople} onClick={() => setAllPeople(v => !v)}>
            {allPeople ? "ย่อรายชื่อ" : "+ ดูทั้งหมด (" + shown.length + " คน)"}
          </button>}
          {/* ให้ใครทำ: ต่อจาก "ให้ใคร" ในคอลัมน์เดียวกัน · ไม่บังคับ (ค่าเริ่มต้น = ทีมในเวร) */}
          {staff.length > 0 && <div className="as2-who-do">
            <label className="as2-inline">ใครเป็นคนทำ <span className="as2-opt">ไม่บังคับ</span>
              <PickList className="as2-who-pick" value={owner} onChange={setOwner} aria-label="ผู้รับผิดชอบงานของวันนี้"
                options={[{ value: "", title: "ทุกคนในเวร", sub: "ใครว่างก็รับทำ", tone: "muted" }, ...staff.map((x) => ({ value: x, title: x, sub: staffSub[x] || undefined }))]} /></label>
            {owner && <p className="as2-hint">งานขึ้นในรายการของ {owner}{rep.rep !== "once" ? " (เฉพาะวันนี้ · วันต่อไปขึ้นให้ทุกคนในเวร)" : ""}</p>}
          </div>}
        </section>

        </>}
        {template ? <>
        <section className="as2-s case-picker" key={mode}>
          <h3><i>2</i>งานอะไร</h3>
          <CaseExtras library={lib} categories={cats} frequent={freq} draft={draft} edit={setDraft} date={date} shift={shOf} jobs={preview}
            add={job => { setExtraJobs(old => [...old, job]); setDraft(null); }} />
        </section>
        <div className="as2-preview" key={"preview-" + mode} onDragOver={e => {
            if (!draft && e.dataTransfer.types.includes("application/x-kin-job")) { e.currentTarget.classList.add("is-drop"); e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
          }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.classList.remove("is-drop"); }} onDrop={e => {
            e.currentTarget.classList.remove("is-drop");
            e.preventDefault();
            const title = e.dataTransfer.getData("application/x-kin-job");
            const row = lib.find(r => r[1] === title);
            if (row && !draft) setDraft(row);
          }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">ตัวอย่าง · {template.label} ({selected.length}/{preview.length} งาน)</h3>
            <button type="button" className="as2-link" onClick={() => setExcluded(selected.length ? preview : [])}>{selected.length ? "ล้างรายการที่เลือก" : "เลือกทุกงาน"}</button>
          </div>
          <p className="my-2 text-sm text-gold-700">โปรดตรวจสอบวัน เวลา และงานให้ตรงกับแผนดูแลของแต่ละคนก่อนมอบหมาย</p>
          <div className="as2-preview-list">
            {preview.map(job => <label key={[job.task, job.time, job.shift, job.once].join("|")}>
              <input type="checkbox" checked={!excluded.includes(job)} onChange={() => setExcluded(old => old.includes(job) ? old.filter(j => j !== job) : [...old, job])} />
              <span><small>{extraJobs.includes(job) && "เพิ่มใหม่ · "}{job.time}{job.end && "–" + job.end} · {job.shift} · {job.once ? calendarDate(job.once) : job.days?.map(d => DAYS_TH[d-1]).join(", ") || "ทุกวัน"}</small>
              <b>{job.task}</b>{job.ins && job.ins !== "-" && <span>{job.ins}</span>}</span>
            </label>)}
          </div>
        </div></> : <>
        <div className="as2-col as2-col2">
        {/* 2 งานอะไร */}
        <section id="as2-s2" className={`as2-s ${name ? "is-done" : ""}`}>
          <h3><i>2</i>งานอะไร</h3>
          {cats.length > 0 && <div className="as2-cats" role="group" aria-label="หมวดงาน">
            {["*", ...cats].map((c) => <button key={c} type="button" aria-pressed={cat === c} onClick={() => { setSearchField(null); setCat(cat === c ? "" : c); }}>{c === "*" ? "ใช้บ่อย" : c.replace(/\s*\(.*\)$/, "")}</button>)}
          </div>}
          {/* ชื่องานตัวหนา · วิธีทำบรรทัดล่าง · ค้นหาได้เมื่องานในหมวดเกิน 7 รายการ */}
          {cat ? <PickList className="as2-pick" value={fromLib && pool.includes(fromLib) ? name : ""} aria-label="เลือกงาน"
              title={`เลือกงาน · ${cat === "*" ? "ใช้บ่อย" : cat.replace(/\s*\(.*\)$/, "")}`}
              placeholder={`เลือกงาน · ${cat === "*" ? "ใช้บ่อย" : cat.replace(/\s*\(.*\)$/, "")} (${pool.length} งาน)`}
              onChange={(v) => { const r = lib.find((x) => x[1] === v); if (r) pickTask(r); }}
              options={pool.map((r) => ({ value: r[1], title: r[1], sub: r[2] && r[2] !== "-" ? r[2] : undefined }))} />
            : <p className="as2-hint">เลือกหมวด หรือพิมพ์เพื่อค้นหาทุกหมวด</p>}
          <input type="text" autoComplete="off" value={fromLib ? "" : task} onChange={(e) => { setSelectedTask(false); setSearchField("task"); setTask(e.target.value); if (fromLib) setIns(""); }} placeholder="ค้นหาชื่อหรือรายละเอียด หรือพิมพ์งานใหม่" aria-label="พิมพ์ชื่องานเอง" />
          {searchField === "task" && suggestions}
          {name && <p className="as2-chosen">งานที่เลือก: <b>{name}</b>{!fromLib && <small> (พิมพ์เอง)</small>}
            <button type="button" onClick={() => { setSelectedTask(false); setSearchField(null); setTask(""); setIns(""); }} aria-label="ล้างงานที่เลือก">✕</button></p>}
        </section>


        {/* คำสั่งงาน (ไม่บังคับ) */}
        <section className="as2-s as2-extra">
          <h3><i>✎</i>คำสั่งงาน <span className="as2-opt">ไม่บังคับ</span></h3>
          <textarea rows={2} value={ins} onChange={(e) => { setSearchField("ins"); setIns(e.target.value); }} placeholder="พิมพ์เพื่อค้นหาคำสั่งงาน หรือเขียนเอง" aria-label="คำสั่งงาน" />
          {searchField === "ins" && suggestions}
        </section>
        </div>
        <div className="as2-col">
        {/* 3 ทำวันไหน */}
        <section id="as2-s3" className="as2-s is-done">
          <h3><i>3</i>ทำวันไหน</h3>
          <div className="as2-seg as2-seg-lg">
            {([["once", `เฉพาะ${dateText}`], ["daily", "ทุกวัน"], ["days", "เลือกวัน"]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={rep.rep === k} onClick={() => setRep((r) => ({ rep: k, days: k === "days" ? (r.days.length ? r.days : [dow]) : r.days }))}>{l}</button>))}
          </div>
          {rep.rep === "days" && <div className="as2-days">
            {DAYS_TH.map((d, i) => { const on = rep.days.includes(i + 1); return (
              <button key={d} type="button" aria-pressed={on} aria-label={`วัน${d}`} onClick={() => setRep((r) => ({ rep: "days", days: on ? r.days.filter((y) => y !== i + 1) : [...r.days, i + 1].sort((a, b) => a - b) }))}>{d}</button>); })}
          </div>}
          {rep.rep !== "once" && <p className="as2-hint">{rep.rep === "days" ? `${repeatText(rep, false)} · ` : ""}งานขึ้นให้เองทุกวันที่เลือก ดูหรือหยุดได้ที่ "งานประจำ"</p>}
        </section>

        {/* 4 เวลา */}
        <section id="as2-s4" className={`as2-s ${times.length ? "is-done" : ""}`}>
          <h3><i>4</i>เวลา {times.length > 0 && <span className="as2-n">{times.length} เวลา</span>}</h3>
          <p className="as2-hint">เลือกได้มากกว่า 1 เวลา</p>
          {(["กะเช้า", "กะดึก"] as const).map((g) => (
            <div key={g} className="as2-tgroup">
              <span className="as2-tlabel">{g === "กะเช้า" ? "เวรเช้า" : "เวรดึก"}</span>
              <div className="as2-grid as2-times">
                {hours.filter((t) => shOf(t) === g).map((t) => <button key={t} type="button" aria-pressed={times.includes(t)} onClick={() => toggleTime(t)}>{t}</button>)}
              </div>
            </div>))}
          <div className="as2-row">
            <label className="as2-inline">เวลาอื่น
              <select value="" onChange={(e) => { if (e.target.value && !times.includes(e.target.value)) toggleTime(e.target.value); }} aria-label="เพิ่มเวลาอื่น">
                <option value="">เลือกเวลา</option>
                {halfHours.filter((t) => !hours.includes(t)).map((t) => <option key={t} value={t}>{t}</option>)}
              </select></label>
            {extraTimes.map((t) => <button key={t} type="button" className="as2-tag" onClick={() => toggleTime(t)} aria-label={`เอา ${t} ออก`}>{t} ✕</button>)}
          </div>
          <div className="as2-row">
            <span className="as2-tlabel">ใช้เวลานานแค่ไหน</span>
            <div className="as2-seg">
              {DUR.map((m) => <button key={m} type="button" aria-pressed={!durOwn && dur === m} onClick={() => { setDur(m); setDurOwn(false); }}>{durText(m)}</button>)}
              <button type="button" aria-pressed={durOwn} onClick={() => { setDurOwn(true); if (!dur || DUR.includes(dur as (typeof DUR)[number])) setDur(45); }}>กำหนดเอง</button>
            </div>
            {durOwn && <select className="as2-dur" value={dur} onChange={(e) => setDur(Number(e.target.value))} aria-label="ระยะเวลาที่ใช้">
              {DUR_ALL.map((m) => <option key={m} value={m}>{durText(m)}</option>)}
            </select>}
          </div>
        </section>
        </div>
        </>}
      </div>}
    </Modal>
  );
}
