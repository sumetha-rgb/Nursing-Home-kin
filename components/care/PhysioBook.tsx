"use client";
import { useEffect, useMemo, useState } from "react";
import { Field, Modal, DateField } from "../ui";
import { useApp } from "@/lib/app";
import Icon from "../Icon";
import PickList from "../PickList";
import { hm, noBad, NoField, noOut, PlacePick, TimeRange, toMin } from "./PhysioFields";
import { autoNo, busyCases, courseMinutes, discTag, staffTag, blockHit, wishOn, blockText, dayLabel, hoursOn, leftOf, minOn, onDate, PhysioBlock, PhysioCase, PhysioHours, schedOf, teamOf, Therapist, timeOn, whoOn } from "@/lib/physio";

/**
 * วางนัด / ย้ายนัดทีมฟื้นฟู (ปฏิทินกายภาพ · 26 พ.ย. 2569)
 *  เพิ่ม: กดช่องว่างในตาราง → เลือกผู้รับบริการ (เฉพาะคนที่มีคอร์สทีมฟื้นฟูของสาขานั้น) · เลขครั้ง · ห้อง · เวลาเริ่ม–จบ · นักบำบัด → นัดครั้งเดียว (POST slot_add)
 *  ย้าย: กดนัดแล้ว "ย้ายวัน / แก้เวลา" (ลากในปฏิทิน = ย้ายทันที ไม่ผ่านหน้าต่างนี้) → เปลี่ยนวัน เวลา ความยาว คนทำ เฉพาะนัดนั้น (POST slot_move) · ห้อง หมายเหตุ เลขครั้ง ย้ายตาม
 *  วันอื่นของคอร์สไม่เปลี่ยน · ติดตามการส่งงาน KinApp แจ้งเตือน และสถานะ ใช้วันเวลาใหม่
 *  22 ธ.ค. 2569: เวลาตั้งเองได้ ไม่ล็อก 1 ชม. · ผู้รับบริการแสดง ห้อง + ชื่อ แบบตารางทีมใน Google Sheet
 */
export type BookTarget =
  | { mode: "add"; date: string; time: string; /** เลือกไว้แล้ว (จากตารางว่าง / คอลัมน์นักบำบัด) */ cid?: string; tid?: string }
  | { mode: "move"; c: PhysioCase; from: string; date: string; time: string };

/** ความยาวตั้งต้นของคอร์ส: ตามแผน > ตามที่ซื้อ > 60 */
const baseMin = (c: PhysioCase | null) => c?.plan_minutes || (c ? courseMinutes(c) : null) || 60;

export default function PhysioBook({ target, cases, therapists, today, branch: pageBranch, blocks = [], hours = [], doneIds, onClose, onSaved }: {
  target: BookTarget | null; cases: PhysioCase[]; therapists: Therapist[]; today: string; /** สาขาที่กำลังดู (ว่าง = ทุกสาขา ให้เลือกในหน้าต่าง) */ branch?: string; /** ช่วงไม่ว่าง (ลา ป่วย ประชุม) */ blocks?: PhysioBlock[]; /** เวลางานรายคน */ hours?: PhysioHours[];
  /** คอร์สที่บันทึกแล้ววันนี้ (นับครั้งที่) */ doneIds?: Set<string>; onClose: () => void; onSaved: () => void;
}) {
  const { toast } = useApp();
  const [br, setBr] = useState("");
  const [cid, setCid] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  /** ความยาวที่ตั้งเอง · null = ตามคอร์ส */
  const [len, setLen] = useState<number | null>(null);
  const [tid, setTid] = useState("");
  const [no, setNo] = useState<string | null>(null);
  const [place, setPlace] = useState("");
  const [memo, setMemo] = useState("");
  /** แสดงนักบำบัดสาขาอื่นด้วย (รับงานข้ามสาขา) */
  const [away, setAway] = useState(false);
  /** ค้นหานักบำบัด (ชื่อ · PT/PTA/OT · สาขา) */
  const [tq, setTq] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!target) return;
    setDate(target.date); setTime(target.time); setLen(null); setNo(null); setMemo(""); setAway(false); setTq("");
    if (target.mode === "move") { setBr(target.c.branch_name); setCid(target.c.id); setTid(whoOn(target.c, target.from)?.id ?? ""); setPlace(""); }
    else {
      const k = cases.find((x) => x.id === target.cid);
      setCid(target.cid ?? ""); setTid(target.tid ?? ""); setPlace(k?.plan_slots?.place ?? "");
      setBr(pageBranch || k?.branch_name || therapists.find((t) => t.id === target.tid)?.branch || "");
    }
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = useMemo(() => (target?.mode === "move" ? target.c : cases.find((x) => x.id === cid) ?? null), [target, cases, cid]);
  if (!target) return null;
  const isMove = target.mode === "move";
  const from = isMove ? target.from : undefined;
  const oldLen = isMove ? minOn({ ...target.c, plan_minutes: baseMin(target.c) }, target.from) : baseMin(c);
  const minutes = len ?? oldLen, a0 = toMin(time), okLen = minutes >= 5 && minutes <= 300 && a0 + minutes <= 1440;
  const bought = c ? courseMinutes(c) : null;
  // นักบำบัด: ทีมของเคสก่อน · สาขาเดียวกัน · ที่ว่างก่อนไม่ว่าง
  const crew = c ? teamOf(c).map((t) => t.id) : [];
  /** นอกเวลางาน / ไม่เข้างานวันนั้น (ข้อความ) */
  const outOf = (id: string) => { if (!date) return ""; const h = hoursOn(hours, id, date); if (!h) return "ไม่เข้างานวันนี้"; if (Number.isNaN(a0) || !okLen) return ""; return a0 < h.s || a0 + minutes > h.e ? `นอกเวลางาน (${hm(h.s)}–${hm(h.e)})` : ""; };
  const list = therapists.map((t) => ({ t, b: okLen ? busyCases(cases, t.id, date, a0, a0 + minutes, c?.id) : [], o: outOf(t.id), k: date ? blockHit(blocks, t.id, date, Number.isNaN(a0) ? undefined : a0, Number.isNaN(a0) || !okLen ? undefined : a0 + minutes) : [] }))
    .sort((x, y) => Number(!crew.includes(x.t.id)) - Number(!crew.includes(y.t.id)) || Number(x.t.branch !== br) - Number(y.t.branch !== br) || (x.b.length + x.k.length + Number(!!x.o)) - (y.b.length + y.k.length + Number(!!y.o)) || x.t.name.localeCompare(y.t.name, "th"));
  // สาขาอื่นซ่อนไว้ก่อน (ยกเว้นคนในทีมของเคส และคนที่เลือกอยู่)
  const near = list.filter(({ t }) => !br || t.branch === br || crew.includes(t.id) || t.id === tid);
  // พิมพ์ค้นหา = หาจากทุกสาขา
  const tk = tq.trim().toLowerCase().replace(/\s+/g, "");
  const shown = tk ? list.filter(({ t }) => `${t.name}${staffTag(t.role)}${t.branch}`.toLowerCase().replace(/\s+/g, "").includes(tk)) : away ? list : near;
  const picked = therapists.find((t) => t.id === tid);
  // ผู้รับบริการ: เฉพาะคนที่มีคอร์สทีมฟื้นฟูเหลือครั้งของสาขานี้ · เรียงตามห้อง แล้วชื่อ
  const live = cases.filter((x) => leftOf(x) > 0);
  const open = live.filter((x) => x.branch_name === br).sort((p, q) => Number(!p.room) - Number(!q.room) || (p.room ?? "").localeCompare(q.room ?? "", "th", { numeric: true }) || p.resident_name.localeCompare(q.resident_name, "th"));
  const branches = [...new Set(live.map((x) => x.branch_name))].sort((a, b) => a.localeCompare(b, "th"));
  const has = (x: PhysioCase) => !!date && onDate(schedOf(x), date);
  const auto = c && date ? autoNo(c, date, today, !!doneIds?.has(c.id), from) : 1;
  const pickBr = (v: string) => { setBr(v); if (c && c.branch_name !== v) setCid(""); if (therapists.find((t) => t.id === tid)?.branch !== v) setTid(""); setPlace(""); setNo(null); };
  const pickCase = (id: string) => { setCid(id); setNo(null); setPlace(cases.find((x) => x.id === id)?.plan_slots?.place ?? ""); };
  const problem = !date || date < today ? "เลือกวันนี้หรือวันข้างหน้า" : !isMove && !br ? "เลือกสาขา" : !c ? "เลือกผู้รับบริการ" : date !== from && has(c) ? "คนนี้มีนัดของคอร์สนี้วันนั้นแล้ว" : auto > c.total ? `คอร์สนี้มีนัดครบ ${leftOf(c)} ครั้งที่เหลือแล้ว`
    : !time ? "เลือกเวลาเริ่ม" : Number.isNaN(minutes) ? "เลือกเวลาจบ" : minutes <= 0 ? "เวลาจบต้องหลังเวลาเริ่ม" : !okLen ? "นัดยาวได้ 5–300 นาที และไม่เกินเที่ยงคืน" : noBad(no) ? "เลขครั้งต้องเป็นตัวเลข เช่น 26 หรือ 21+22" : !tid ? "แตะเลือกนักบำบัด" : "";
  const same = isMove && date === target.from && time === timeOn(target.c, target.from) && minutes === oldLen && tid === (whoOn(target.c, target.from)?.id ?? "");
  const save = async () => {
    if (problem || busy || !c) return;
    setBusy(true);
    const body = isMove ? { op: "slot_move", courseId: c.id, from: target.from, to: date, time, minutes, therapistId: tid }
      : { op: "slot_add", courseId: c.id, date, time, minutes, therapistId: tid, no: noOut(no, auto), place: place.trim(), memo: memo.trim() };
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    // นักบำบัดไม่ว่าง (ลา · นอกเวลางาน · มีนัดอื่นทับ) = ลงไม่ได้ ไม่มีปุ่มลงทับ
    if (!r?.ok) return toast(d.error || "บันทึกไม่สำเร็จ");
    const who = therapists.find((t) => t.id === tid)?.name ?? "";
    toast(`${isMove ? "แก้นัด" : "วางนัด"} ${c.resident_name} ${dayLabel(date)} ${time}–${hm(a0 + minutes)} น. แล้ว · แจ้ง ${who} ใน KinApp`);
    onSaved(); onClose();
  };
  const range = time && okLen ? `${time}–${hm(a0 + minutes)}` : time || "-";
  return (
    <Modal open title={isMove ? `ย้ายวัน / แก้เวลา · ${target.c.resident_name}` : "วางนัดทีมฟื้นฟู"} onClose={onClose}
      footer={<>{problem && <span className="pb-miss">{problem}</span>}<button className="btn-soft" onClick={onClose}>ยกเลิก</button>
        <button className="btn-primary" disabled={!!problem || busy || same} onClick={() => save()}>{busy ? "กำลังบันทึก…" : isMove ? "บันทึกเวลาใหม่" : "วางนัด"}</button></>}>
      <div className="pb-form">
        {isMove && <p className="pb-from">เดิม <b>{dayLabel(target.from)} {timeOn(target.c, target.from)}{Number.isNaN(toMin(timeOn(target.c, target.from))) ? "" : `–${hm(toMin(timeOn(target.c, target.from)) + oldLen)}`} น.</b> · {whoOn(target.c, target.from)?.name ?? "-"}{target.from < today ? " · ไม่ได้ทำ (ย้ายเป็นนัดชดเชย)" : ""}</p>}
        {!isMove && !pageBranch && <Field label="สาขา" required><select value={br} aria-label="สาขา" onChange={(e) => pickBr(e.target.value)}><option value="">— เลือกสาขา —</option>{[...new Set([...branches, ...(br ? [br] : [])])].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>}
        {!isMove && <Field label="ผู้รับบริการ" required>
          {/* เฉพาะคนที่มีคอร์สทีมฟื้นฟูเหลือครั้งของสาขานี้ · ห้อง + ชื่อ แบบใน Google Sheet · พิมพ์ห้องหรือชื่อค้นหาได้ */}
          <PickList value={cid} onChange={pickCase} aria-label="เลือกผู้รับบริการ" title="ผู้รับบริการที่มีคอร์สทีมฟื้นฟู" search disabled={!br} placeholder={!br ? "เลือกสาขาก่อน" : open.length ? "— เลือกห้อง / ชื่อ —" : "สาขานี้ยังไม่มีคอร์สทีมฟื้นฟูที่เหลือครั้ง"}
            options={open.map((x) => ({ value: x.id, title: `${x.room ? `${x.room} ` : ""}${x.resident_name}`, sub: `${x.name}${x.room ? "" : " · ยังไม่มีห้อง"}${has(x) ? ` · วันที่เลือกมีนัดแล้ว ${timeOn(x, date)}` : ""}`, badge: `ใช้แล้ว ${x.used}/${x.total}`, disabled: has(x) }))} />
        </Field>}
        {!isMove && <div className="pb-row">
          <Field label="ครั้งที่"><NoField value={no} auto={auto} total={c?.total ?? 0} onChange={setNo} /></Field>
          <Field label="ห้องที่ทำ"><PlacePick value={place} onChange={setPlace} branch={br} /></Field>
        </div>}
        <Field label="วันที่" required><DateField value={date} min={today} onChange={(e) => setDate(e.target.value)} aria-label="วันที่นัด" /></Field>
        <TimeRange time={time} minutes={minutes} onTime={setTime} onMinutes={setLen} />
        {bought != null && okLen && minutes !== bought && <p className="pb-hint">คอร์สนี้ซื้อครั้งละ {bought} นาที · นัดนี้ตั้งไว้ {minutes} นาที (เฉพาะนัดนี้)</p>}
        <div className="pb-sec">
          <p className="pb-h">นักบำบัด <small>แตะเลือก · บอกว่าว่างไหมช่วง {range}</small></p>
          <label className="pb-find"><Icon name="search" className="h-4 w-4" /><input value={tq} onChange={(e) => setTq(e.target.value)} placeholder="พิมพ์ชื่อนักบำบัด" aria-label="ค้นหานักบำบัด" autoComplete="off" />
            {tq && <button type="button" aria-label="ล้างคำค้น" onClick={() => setTq("")}><Icon name="close" className="h-4 w-4" /></button>}</label>
          {picked && <p className="pb-picked">เลือกแล้ว: <b>{picked.name}</b>{staffTag(picked.role) ? ` · ${staffTag(picked.role)}` : ""}</p>}
          <div className="pb-tiles" role="radiogroup" aria-label="นักบำบัด">
            {shown.map(({ t, b, k: kb, o }) => (
              <button key={t.id} type="button" role="radio" aria-checked={tid === t.id} className={`pb-tile ${b.length || kb.length || o ? "is-busy" : "is-free"}`} onClick={() => setTid(t.id)}>
                <b>{t.name}{discTag(t.role) && <i className={`ps-disc is-${discTag(t.role).toLowerCase()}`}>{staffTag(t.role)}</i>}</b>
                <small>{o && !kb.some((x) => x.off) ? `ไม่ว่าง · ${o}` : kb.length ? `ไม่ว่าง · ${kb.map(blockText).join(", ")}` : b.length ? `ไม่ว่าง · ${b.map((k) => `${k.resident_name.replace(/^(คุณ|นาย|นางสาว|นาง)\s*/, "")} ${timeOn(k, date)}`).join(", ")}` : wishOn(blocks, t.id, date) ? "ว่าง · ขอหยุดไว้ (รออนุมัติ)" : "ว่าง"}</small>
                {crew.includes(t.id) && <em>ทีมของเคส</em>}{!!br && t.branch !== br && <em>{t.branch}</em>}
              </button>
            ))}
            {!shown.length && <p className="pb-hint">{tk ? `ไม่พบ "${tq.trim()}"` : "ยังไม่มีบัญชีนักบำบัดของสาขานี้"}</p>}
          </div>
          {!tk && !!br && list.length > near.length && <button type="button" className="row-action justify-self-start" onClick={() => setAway(!away)}>{away ? "ซ่อนนักบำบัดสาขาอื่น" : `แสดงนักบำบัดสาขาอื่น (${list.length - near.length})`}</button>}
        </div>
        {!isMove && <Field label="หมายเหตุ"><input value={memo} maxLength={200} placeholder="เช่น ญาติมาด้วย · ใส่ splint · ประเมินและรักษาแรกรับ" onChange={(e) => setMemo(e.target.value)} /></Field>}
        <p className="pb-hint">{isMove ? "แก้เฉพาะนัดนี้ · ห้อง หมายเหตุ และเลขครั้งย้ายตามไปด้วย" : "นัดครั้งเดียว · นัดวันอื่นของคอร์สเหมือนเดิม · เลขครั้งที่พิมพ์เองแสดงบนตารางเท่านั้น ไม่เปลี่ยนจำนวนครั้งที่ใช้จริง"} · แจ้งนักบำบัดใน KinApp ให้เอง</p>
      </div>
    </Modal>
  );
}
