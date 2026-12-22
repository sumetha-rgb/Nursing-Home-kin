"use client";
import { useEffect, useMemo, useState } from "react";
import { Modal } from "../ui";
import PickList from "../PickList";
import { useApp } from "@/lib/app";
import { discTag, staffTag, nameTag, addDays, addMonth, blockHit, blockText, clashes, courseMinutes, DAY_FULL, DAY_TH, dayLabel, dowOf, hoursOn, leftOf, loadOf, monthCells, monthLabel, PhysioBlock, PhysioCase, PhysioHours, projectDates, Sched, Therapist, WEEK } from "@/lib/physio";
import { useOptions } from "../OptionSettings";
import { useSession } from "@/lib/session";

/** ปุ่มลัดเลือกวัน */
const PRESETS: { label: string; days: number[] }[] = [
  { label: "จ. พ. ศ.", days: [1, 3, 5] },
  { label: "อ. พฤ.", days: [2, 4] },
  { label: "จ.–ศ.", days: [1, 2, 3, 4, 5] },
  { label: "ทุกวัน", days: [0, 1, 2, 3, 4, 5, 6] },
];
const same = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * จ่ายเคสทีมฟื้นฟู: 1 เลือกนักบำบัด (เห็นภาระงาน) · 2 วัน (ปุ่มลัด) · 3 เวลา (ปุ่มเวลา ช่วงที่ไม่ว่างมีป้ายบอก) · 4 ครั้งละกี่นาที
 *  ด้านขวา = ปฏิทินทั้งเดือน บอกวันที่ทำครั้งที่ 1…N จนครบคอร์ส · กดวันที่ = เพิ่ม/ยกเลิกนัดทีละวัน (เปลี่ยนเป็น "เลือกวันเอง")
 *  cases = เคสทั้งหมดในสาขา (คิดภาระงานและเวลาชน) · today = วันนี้ (YYYY-MM-DD) · doneToday = บันทึกเคสนี้แล้ววันนี้
 */
export default function PhysioAssign({ c, cases, therapists, today, doneToday, blocks = [], hours = [], onClose, onSaved }: {
  c: PhysioCase | null; cases: PhysioCase[]; therapists: Therapist[]; today: string; doneToday?: boolean;
  /** วันลา / ไม่ว่าง และเวลางาน (เตือนเมื่อนัดชน) */ blocks?: PhysioBlock[]; hours?: PhysioHours[];
  onClose: () => void; onSaved: () => void;
}) {
  // ช่วงเวลานัดและความยาวต่อครั้ง แก้ได้ที่ ตั้งค่าตัวเลือก (เลือกเวลาอื่นเองได้เหมือนเดิม)
  const TIME_SLOTS = useOptions("physio_slots").values, MINUTES = useOptions("physio_minutes").values.map(Number).filter((n) => n > 0);
  const { toast } = useApp();
  const { user } = useSession();
  /** ผู้จัดการสาขา/ผู้บริหาร: เปลี่ยนความยาวต่อครั้งจากที่ซื้อได้ (ต้องใส่เหตุผล) · คนอื่นล็อกตามที่ซื้อ */
  const boss = user?.role === "Branch Admin" || user?.role === "Global Admin" || user?.role === "Cashier";
  const [why, setWhy] = useState("");
  const [tid, setTid] = useState("");
  const [days, setDays] = useState<number[]>([]);
  /** เลือกวันเอง (YYYY-MM-DD) · มีค่า = ใช้แทนวันในสัปดาห์ */
  const [dates, setDates] = useState<string[]>([]);
  const [time, setTime] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [ym, setYm] = useState(today.slice(0, 7));
  const [busy, setBusy] = useState(false);
  /** คนทำประจำวัน: "0"–"6" → รหัสนักบำบัด (ไม่มี = ผู้รับผิดชอบหลัก) */
  const [dowT, setDowT] = useState<Record<string, string>>({});
  /** ทีมประจำเคส (ไม่รวมผู้รับผิดชอบหลัก · หลักอยู่ในทีมเสมอ) */
  const [crew, setCrew] = useState<string[]>([]);
  useEffect(() => {
    if (!c) return;
    const team = therapists.filter((t) => t.branch === c.branch_name); // ค่าเริ่มต้น: สาขานี้มีคนเดียว = เลือกให้
    // เคสใหม่ที่สาขามีนักบำบัดคนเดียว = เลือกให้เลย
    setTid(c.therapist_id ?? (team.length === 1 ? team[0].id : "")); setDays(c.plan_days ?? []); setDates(c.plan_dates ?? []); setTime(c.plan_time ?? "");
    setMinutes(c.plan_minutes ?? courseMinutes(c) ?? 60); setWhy(""); setYm(today.slice(0, 7));
    setDowT(Object.fromEntries(Object.entries(c.plan_slots?.dow ?? {}).map(([k, v]) => [k, v.id])));
    setCrew((c.plan_slots?.team ?? []).map((x) => x.id).filter((x) => x !== c.therapist_id));
  }, [c]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(() => (c ? projectDates({ used: c.used, total: c.total, plan_days: dates.length ? null : days, plan_dates: dates, plan_slots: dates.length ? null : c.plan_slots }, today, !!doneToday) : []), [c, days, dates, today, doneToday]);
  if (!c) return null;
  // สาขานี้ก่อน แล้วสาขาอื่น (รับงานข้ามสาขาได้ เฉพาะเคสที่ถูกจ่ายให้)
  const local = therapists.filter((t) => t.branch === c.branch_name), away = therapists.filter((t) => t.branch !== c.branch_name);
  const team = [...local, ...away];
  const others = cases.filter((x) => x.id !== c.id);
  const sched: Sched = dates.length ? { dates } : { days };
  /** วันในสัปดาห์ที่มีนัด (เรียงจันทร์ก่อน) · คนทำของแต่ละวัน (ไม่ได้แบ่ง = ผู้รับผิดชอบหลัก) */
  const planDow = WEEK.filter((x) => (dates.length ? dates.some((d) => dowOf(d) === x) : days.includes(x)));
  const doerOf = (x: number) => (dowT[String(x)] && dowT[String(x)] !== tid ? dowT[String(x)] : tid);
  /** ส่วนของแผนที่คน id ทำ (หาเวลาชนเฉพาะวันของคนนั้น) */
  const part = (id: string): Sched => (dates.length ? { dates: dates.filter((d) => doerOf(dowOf(d)) === id) } : { days: days.filter((x) => doerOf(x) === id) });
  const busyAt = (t: string) => clashes(others, tid, part(tid), t, minutes);
  const split = planDow.filter((x) => doerOf(x) !== tid);
  /** ทีมประจำเคส: หลัก + ที่ติ๊ก + คนที่ได้วันประจำ (ไม่ซ้ำ) */
  const crewIds = [...new Set([tid, ...crew, ...split.map(doerOf)])].filter((x) => x && team.some((t) => t.id === x));
  const inCrew = (id: string) => crewIds.includes(id);
  /** แบ่งวันให้สลับกันตามลำดับทีม (หลักได้วันแรก) */
  const rotate = () => setDowT(Object.fromEntries(planDow.map((x, i) => [String(x), crewIds[i % crewIds.length]])));
  const clash = busyAt(time);
  // วันในสัปดาห์ / ปุ่มลัด = กลับเป็นแผนทุกสัปดาห์
  const toggle = (d: number) => { setDates([]); setDays(days.includes(d) && !dates.length ? days.filter((x) => x !== d) : dates.length ? [d] : [...days, d]); };
  const preset = (p: number[]) => { setDates([]); setDays(p); };
  /** กดวันในปฏิทิน: เพิ่ม/ยกเลิกนัดวันนั้น · ถ้าเป็นแผนทุกสัปดาห์อยู่ เอาวันนัดที่วางไว้มาเป็นชุดเริ่มต้นก่อน */
  const pickDate = (d: string) => {
    if (d < today || !tid) return;
    const cur = dates.length ? dates : plan.map((p) => p.date);
    if (cur.includes(d)) { setDates(cur.filter((x) => x !== d)); setDays([]); return; }
    if (cur.length >= leftOf(c)) return toast(`นัดครบ ${leftOf(c)} ครั้งที่เหลือแล้ว · กดวันที่มีนัดเพื่อยกเลิกก่อน`);
    setDates([...cur, d].sort()); setDays([]);
  };
  /** ความยาวต่อครั้งตามที่ซื้อ (null = ไม่ได้ระบุ เลือกอิสระ) · ไม่ตรงที่ซื้อ = ผู้จัดการต้องใส่เหตุผล (ค่าที่ผู้จัดการตั้งไว้เดิม บันทึกซ้ำได้) */
  const bought = courseMinutes(c);
  const offPlan = !!tid && bought != null && minutes !== bought;
  const needWhy = offPlan && minutes !== c.plan_minutes && !why.trim();
  const lockedMin = bought != null && !boss;
  const minuteOpts = [...new Set([...(bought != null ? [bought] : []), ...(c.plan_minutes ? [c.plan_minutes] : []), ...MINUTES])].sort((a, b) => a - b);
  const need = tid ? [!days.length && !dates.length && "วัน", !time && "เวลา", needWhy && "เหตุผลที่เปลี่ยนความยาวต่อครั้ง"].filter(Boolean) as string[] : [];
  /** ชนกับเคสอื่น (ยังทำไม่จบ) = บันทึกไม่ได้ */
  const blocked = !!tid && !!time && clash.length > 0;
  const onDay = new Map(plan.map((p) => [p.date, p.n]));
  /** นัดที่ชนวันลา / ไม่ว่าง / ไม่เข้างาน / นอกเวลางาน ของคนทำวันนั้น (วันที่ → ข้อความ) */
  const t0 = time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : NaN;
  const nameOf = (id: string) => team.find((t) => t.id === id)?.name ?? "-";
  /** คนทำวันนั้นไม่ว่างเพราะอะไร (ไม่มี = ว่าง) */
  const leaveInfo = (d: string): { who: string; why: string } | null => {
    const id = doerOf(dowOf(d)); if (!id) return null;
    const k = blockHit(blocks, id, d, Number.isNaN(t0) ? undefined : t0, Number.isNaN(t0) ? undefined : t0 + minutes);
    if (k.length) return { who: nameOf(id), why: k.map((b) => blockText(b).replace(" · ", " ")).join(", ") };
    // เวลางาน: เช็กเฉพาะคนที่ตั้งไว้ (เหมือนฝั่งเซิร์ฟเวอร์)
    if (!hours.some((x) => x.therapist_id === id)) return null;
    const h = hoursOn(hours, id, d);
    if (!h) return { who: nameOf(id), why: "ไม่เข้างานวันนี้" };
    if (!Number.isNaN(t0) && (t0 < h.s || t0 + minutes > h.e)) return { who: nameOf(id), why: "นอกเวลางาน" };
    return null;
  };
  const leaveOf = (d: string) => { const x = leaveInfo(d); return x ? `${x.who}: ${x.why}` : ""; };
  /** วางแผนใหม่โดยข้ามวันที่คนทำไม่ว่าง (วันหยุด ลา) จนครบครั้งที่เหลือ · เป็นแบบเลือกวันเอง */
  const skipBusy = () => {
    if (dates.length) return setDates(dates.filter((d) => !leaveInfo(d)));
    const out: string[] = [], skip = c.plan_slots?.skip ?? [], add = c.plan_slots?.add ?? [];
    for (let i = doneToday ? 1 : 0; i < 400 && out.length < leftOf(c); i++) { const d = addDays(today, i); if ((days.includes(dowOf(d)) || add.includes(d)) && !skip.includes(d) && !leaveInfo(d)) out.push(d); }
    if (!out.length) return toast("ไม่มีวันที่ว่างตามวันที่เลือก · เลือกวันหรือคนอื่น");
    setDates(out); setDays([]);
  };
  const leave = tid ? plan.flatMap((p) => { const x = leaveInfo(p.date); return x ? [{ d: p.date, ...x }] : []; }) : [];
  const send = async () => {
    setBusy(true);
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "course_plan", courseId: c.id, therapistId: tid, days: dates.length ? [] : days, dates, time, minutes, minutesWhy: offPlan ? why.trim() : "", slots: { dow: Object.fromEntries(planDow.filter((x) => doerOf(x) !== tid).map((x) => [String(x), doerOf(x)])), team: crewIds } }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    return { r, d };
  };
  const save = async () => {
    if (need.length) return toast(`กรุณาเลือก${need.join("และ")}`);
    if (blocked || leave.length) return toast("นักบำบัดไม่ว่างบางวัน · เลือกเวลา วัน หรือคนอื่นก่อน");
    const { r, d } = await send();
    // ชนวันลา: ถามก่อน (ยืนยันแล้วบันทึกได้ เช่น ลาเปลี่ยนใจ)
    if (!r.ok) return toast(d.error || "บันทึกไม่สำเร็จ");
    done();
  };
  const done = () => {
    if (!c) return;
    toast(tid ? `จ่ายเคส${c.resident_name}ให้ ${[tid, ...new Set(split.map(doerOf))].map((id) => team.find((t) => t.id === id)?.name ?? "").join(", ")} แล้ว` : `${c.resident_name} กลับเป็นยังไม่มีผู้รับผิดชอบ`);
    onSaved(); onClose();
  };
  return (
    <Modal open wide title={`จ่ายเคสทีมฟื้นฟู · ${c.resident_name}`} onClose={onClose}
      footer={<>
        {c.therapist_id && <button className="btn-soft pa-unassign" disabled={busy} onClick={() => { setTid(""); setDays([]); setDates([]); setTime(""); }}>ไม่ระบุผู้รับผิดชอบ</button>}
        {need.length > 0 ? <span className="pa-need">ยังไม่ได้เลือก{need.join(" · ")}</span> : (blocked || leave.length > 0) && <span className="pa-need is-stop">⛔ ยังบันทึกไม่ได้ · ดูกล่องสีแดง</span>}
        <button className="btn-soft" onClick={onClose}>ยกเลิก</button>
        <button className="btn-primary" disabled={busy || need.length > 0 || blocked || leave.length > 0} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
      </>}>
      <div className="pa2">
        <div className="pa2-form">
          <p className="pa-case">{c.name} · ใช้ไป {c.used}/{c.total} · <b>เหลือ {leftOf(c)} ครั้ง</b>{c.room ? ` · ห้อง ${c.room}${c.bed ? ` เตียง ${c.bed}` : ""}` : ""}</p>

          <section className="pa2-step">
            <h4><i>1</i>ผู้รับผิดชอบ (ทีมฟื้นฟู)</h4>
            {team.length === 0 ? <p className="pa-empty">ยังไม่มีบัญชีนักบำบัด · สร้างบัญชีตำแหน่ง "นักกายภาพบำบัด" ที่เมนูทีมและสิทธิ์การใช้งาน</p> : <>
              {[{ title: `สาขา${c.branch_name}`, list: local }, { title: "สาขาอื่น · รับงานข้ามสาขา (เห็นเฉพาะเคสนี้)", list: away }].filter((g) => g.list.length).map((g) => (
                <div key={g.title} className="pa-group">
                  <p className="pa-group-h">{g.title}</p>
                  <div className="pa-team">{g.list.map((t) => {
                    const l = loadOf(others, t.id), all = t.cases_all ?? l.cases, mineHere = t.id === c.therapist_id ? 1 : 0;
                    return (
                      <label key={t.id} className={tid === t.id ? "is-on" : ""}>
                        <input type="radio" name="pa-t" checked={tid === t.id} onChange={() => setTid(t.id)} />
                        <b>{t.name}{discTag(t.role) && <i className={`ps-disc is-${discTag(t.role).toLowerCase()}`}>{staffTag(t.role)}</i>}</b>
                        <small>{t.branch !== c.branch_name ? `📍 ${t.branch} · ` : ""}{all - mineHere > 0 ? `มีเคส ${all - mineHere} เคส${l.hours ? ` · ที่นี่ ${l.hours} ชม./สัปดาห์` : ""}` : "ยังไม่มีเคส"}</small>
                      </label>
                    );
                  })}</div>
                </div>
              ))}
              {c.therapist_id && tid && tid !== c.therapist_id && <p className="pa-movenote">เปลี่ยนผู้รับผิดชอบ: ย้ายเฉพาะ {c.total - c.used} ครั้งที่ยังไม่ได้ทำ{c.used ? ` · ${c.used} ครั้งที่ทำแล้วไม่ย้าย ยังเป็นผลงานของคนที่ทำ` : ""} · ประวัติการบันทึกยังอยู่กับเคส คนใหม่เปิดดูได้</p>}
            </>}
          </section>

          {tid && <>
            <section className={`pa2-step ${!days.length && !dates.length ? "is-need" : ""}`}>
              <h4><i>2</i>ทำวันไหน<small>ทุกสัปดาห์ หรือกดเลือกทีละวันในปฏิทิน</small></h4>
              {dates.length > 0 && <p className="pa-mode">เลือกวันเอง <b>{dates.length} วัน</b> จากปฏิทิน<button type="button" onClick={() => setDates([])}>กลับเป็นทุกสัปดาห์</button></p>}
              <div className="pa-days pa-presets">{PRESETS.map((p) => { const on = !dates.length && same(days, p.days); return <button key={p.label} type="button" aria-pressed={on} className={on ? "is-on" : ""} onClick={() => preset(p.days)}>{p.label}</button>; })}</div>
              <div className="pa-days">{WEEK.map((d) => { const on = !dates.length && days.includes(d); return (
                <button key={d} type="button" aria-pressed={on} aria-label={DAY_FULL[d]} className={on ? "is-on" : ""} onClick={() => toggle(d)}>{DAY_TH[d]}</button>
              ); })}</div>
            </section>

            <section className={`pa2-step ${!time ? "is-need" : ""}`}>
              <h4><i>3</i>เวลาเริ่ม</h4>
              <div className="pa-slots">{TIME_SLOTS.map((t) => {
                const b = days.length || dates.length ? busyAt(t) : [];
                return (
                  <button key={t} type="button" aria-pressed={time === t} className={`${time === t ? "is-on" : ""} ${b.length ? "is-busy" : ""}`} title={b.length ? `ไม่ว่าง: ${b.map((x) => `${x.resident_name} ${x.plan_time}`).join(", ")}` : undefined} onClick={() => setTime(t)}>
                    {t}{b.length > 0 && <small>มีเคส</small>}
                  </button>
                );
              })}
                <label className={`pa-other ${time && !TIME_SLOTS.includes(time) ? "is-on" : ""}`}>เวลาอื่น<select value={TIME_SLOTS.includes(time) ? "" : time} onChange={(e) => e.target.value && setTime(e.target.value)} aria-label="เวลาอื่น (24 ชม.)"><option value="">เลือก</option>{Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`).filter((t) => !TIME_SLOTS.includes(t)).map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
              </div>
              {clash.length > 0 && <div role="alert" className="pa-stop">
                <b>⛔ เวลา {time} ไม่ว่าง</b>
                <ul>{clash.map((x) => <li key={x.id}>มีนัด <strong>{x.resident_name}</strong> {x.plan_time} ยังทำไม่จบ</li>)}</ul>
                <p>เลือกเวลาอื่น หรือเลือกนักบำบัดคนอื่น</p>
              </div>}
            </section>

            <section className="pa2-step">
              <h4><i>4</i>ครั้งละ{bought != null && <small>{lockedMin ? `ล็อกตามที่ซื้อ ${bought} นาที · เปลี่ยนได้เฉพาะผู้จัดการสาขา` : `ตามที่ซื้อ ${bought} นาที`}</small>}</h4>
              <div className="pa-days">{minuteOpts.map((m) => <button key={m} type="button" aria-pressed={minutes === m} className={minutes === m ? "is-on" : ""} disabled={lockedMin && m !== minutes} onClick={() => setMinutes(m)}>{m} นาที{m === bought ? " · ที่ซื้อ" : ""}</button>)}</div>
              {offPlan && (boss ? (minutes !== c.plan_minutes
                ? <label className="pa-warn mt-2 block">ไม่ตรงกับที่ซื้อ ({bought} นาที) · ใส่เหตุผล (บันทึกในประวัติการใช้งาน)<input className="mt-1.5 w-full" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="เช่น ผู้ป่วยเหนื่อยง่าย แพทย์ให้ลดเวลา" maxLength={200} /></label>
                : <p className="pa-warn mt-2">ตั้งไว้ {minutes} นาที ไม่ตรงกับที่ซื้อ ({bought} นาที)</p>)
                : <p className="pa-warn mt-2">ผู้จัดการตั้งไว้ {minutes} นาที (ซื้อ {bought} นาที)</p>)}
            </section>

            {team.length > 1 && <section className="pa2-step">
              <h4><i>5</i>ทีมประจำเคส<small>ไม่บังคับ · 1 เคสมีได้หลายคน · ผู้จัดการ/ฝ่ายขายส่งใครในทีมไปแต่ละนัดก็ได้</small></h4>
              <div className="pa-crew">{team.map((t) => {
                const main = t.id === tid, on = main || inCrew(t.id);
                return (
                  <label key={t.id} className={on ? "is-on" : ""}>
                    <input type="checkbox" checked={on} disabled={main || split.some((x) => doerOf(x) === t.id)}
                      onChange={(e) => setCrew(e.target.checked ? [...crew, t.id] : crew.filter((x) => x !== t.id))} />
                    <span>{t.name}{discTag(t.role) && <i className={`ps-disc is-${discTag(t.role).toLowerCase()}`}>{staffTag(t.role)}</i>}{main && <em>หลัก</em>}{t.branch !== c.branch_name && <small>📍 {t.branch}</small>}</span>
                  </label>
                );
              })}</div>
              {planDow.length > 0 && <>
                <div className="pa-crew-act">
                  <p className="pa-hint">คนทำประจำแต่ละวัน · ไม่เลือก = {team.find((t) => t.id === tid)?.name ?? "-"} (หลัก) · คนลาเฉพาะวัน กดนัดในตารางสัปดาห์</p>
                  {crewIds.length > 1 && planDow.length > 1 && <button type="button" className="btn-soft !min-h-0 !py-1.5 !text-sm" onClick={rotate}>⇄ แบ่งวันให้สลับกัน ({crewIds.length} คน)</button>}
                </div>
              <div className="pa-dowteam">{planDow.map((x) => {
                const id = doerOf(x), b = time && id ? clashes(others, id, dates.length ? { dates: dates.filter((d) => dowOf(d) === x) } : { days: [x] }, time, minutes) : [];
                return (
                  <label key={x} className={id !== tid ? "is-split" : ""}>
                    <span>ทุกวัน{DAY_FULL[x]}</span>
                    <PickList className="pa-day-pick" aria-label={`คนทำวัน${DAY_FULL[x]}`} title={`คนทำทุกวัน${DAY_FULL[x]}`} value={id === tid ? "" : id} onChange={(v) => setDowT({ ...dowT, [String(x)]: v })}
                      options={[{ value: "", title: team.find((t) => t.id === tid)?.name ?? "-", badge: "ผู้รับผิดชอบหลัก" },
                        ...team.filter((t) => t.id !== tid && inCrew(t.id) && crewIds.length > 1).map((t) => ({ value: t.id, title: nameTag(t), group: "ทีมประจำเคส" })),
                        ...team.filter((t) => t.id !== tid && !inCrew(t.id)).map((t) => ({ value: t.id, title: nameTag(t), sub: t.branch !== c.branch_name ? t.branch : undefined, group: crewIds.length > 1 ? "คนอื่น" : "นักบำบัด" }))]} />
                    {b.length > 0 && <small className="pa-busy">ไม่ว่าง: {b.map((k) => `${k.resident_name} ${k.plan_time}`).join(", ")}</small>}
                  </label>
                );
              })}</div>
              </>}
            </section>}
          </>}
        </div>

        <aside className="pa2-cal" aria-label="วันนัดทีมฟื้นฟู">
          <div className="pa2-cal-h">
            <button type="button" aria-label="เดือนก่อน" onClick={() => setYm(addMonth(ym, -1))}>‹</button>
            <b>{monthLabel(ym)}</b>
            <button type="button" aria-label="เดือนถัดไป" onClick={() => setYm(addMonth(ym, 1))}>›</button>
          </div>
          <div className="pa2-grid">
            {WEEK.map((d) => <span key={d} className="pa2-dow">{DAY_TH[d]}</span>)}
            {monthCells(ym).map((d, k) => d === null ? <span key={k} /> : (
              <button key={d} type="button" disabled={d < today || !tid} aria-pressed={onDay.has(d)} aria-label={`${dayLabel(d)}${onDay.has(d) ? ` นัดครั้งที่ ${onDay.get(d)} · กดเพื่อยกเลิก` : " · กดเพื่อเพิ่มนัด"}`}
                className={`pa2-day ${onDay.has(d) ? "is-on" : ""} ${d === today ? "is-today" : ""} ${d < today ? "is-past" : ""} ${tid && d >= today && leaveOf(d) ? "is-leave" : ""}`} onClick={() => pickDate(d)}
                title={tid && d >= today && leaveOf(d) ? leaveOf(d) : undefined}>
                {Number(d.slice(8, 10))}{onDay.has(d) ? <small>{leaveOf(d) ? "ไม่ว่าง" : `ครั้ง ${onDay.get(d)}`}</small> : tid && d >= today && leaveOf(d) ? <small>ไม่ว่าง</small> : null}
              </button>
            ))}
          </div>
          {tid && <div className="pa2-legend"><span><i className="is-on" />วันนัด</span><span><i className="is-leave" />ลา / ไม่ว่าง</span><em>กดวันที่เพื่อเพิ่มหรือเอาออก</em></div>}
          {leave.length > 0 && <div role="alert" className="pa-stop pa-leave">
            <b>⛔ บันทึกไม่ได้ · นักบำบัดไม่ว่าง {leave.length} วัน</b>
            <ul>{leave.slice(0, 4).map((x) => <li key={x.d}><strong>{dayLabel(x.d)}</strong> {x.why}<small>{x.who}</small></li>)}{leave.length > 4 && <li>และอีก {leave.length - 4} วัน</li>}</ul>
            <button type="button" className="btn-soft pa-skip" onClick={skipBusy}>ข้ามวันที่ไม่ว่างให้ทั้งหมด</button>
            <p>หรือแก้เอง 3 ทาง</p>
            <ol><li>กดวันที่สีแดงเพื่อเอาออก</li><li>เลือกเวลาอื่น</li><li>เลือกนักบำบัดคนอื่น</li></ol>
          </div>}
          <p className="pa2-sum">{!tid ? "เลือกนักบำบัด วัน และเวลา เพื่อดูวันนัด"
            : !plan.length ? "เลือกวันในสัปดาห์ หรือกดวันที่ในปฏิทิน"
            : <>นัด <b>{plan.length} ครั้ง</b>{time ? ` เวลา ${time}` : ""} · เริ่ม <b>{dayLabel(plan[0].date)}</b> · {plan.length >= leftOf(c) ? <>ครบครั้งที่ {c.total} ประมาณ <b>{dayLabel(plan[plan.length - 1].date)}</b></> : <>นัดไว้ถึง <b>{dayLabel(plan[plan.length - 1].date)}</b> · ยังเหลืออีก {leftOf(c) - plan.length} ครั้งที่ยังไม่ได้นัด</>}</>}</p>
          {plan.length > 0 && plan[plan.length - 1].date.slice(0, 7) !== ym && <button type="button" className="pa2-jump" onClick={() => setYm(plan[plan.length - 1].date.slice(0, 7))}>ดูเดือนที่ครบคอร์ส ›</button>}
        </aside>
      </div>
    </Modal>
  );
}
