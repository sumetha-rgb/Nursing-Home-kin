"use client";
import { useEffect, useRef, useState } from "react";
import { Field, Modal } from "../ui";
import { ResidentPicker } from "../SearchSelect";
import { useSession } from "@/lib/session";
import { discOf, type SessionUser } from "@/lib/roles";
import { recordSlot, courseMinutes, dayLabel, whoOn, type PhysioBlock, type PhysioCase, type PhysioVisit, type Therapist } from "@/lib/physio";
import { isNick, sheetNo, unitDisc } from "@/lib/rehabSheet";
import PhysioRecordModal, { type RecordTarget } from "./PhysioRecord";

const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
type Who = Pick<SessionUser, "id" | "role"> | null | undefined;
/** บันทึกแทนคนในตาราง: ชื่อขึ้นบนฟอร์ม · ผู้จัดการสาขา/ผู้บริหารบันทึก = เก็บคนที่ทำจริงและสาขาวิชาตามคนในตาราง */
const forWho = (me: Who, id: string | null | undefined, name: string | null | undefined, staff: Therapist[], unit?: string): Pick<RecordTarget, "forName" | "forId" | "disc"> => {
  if (!id || id === me?.id) return {};
  const boss = me?.role === "Global Admin" || me?.role === "Branch Admin";
  // คอลัมน์ที่ยังไม่จับคู่บัญชี: บันทึกเป็นชื่อคนที่กด (ไม่รู้ว่าเป็นบัญชีไหน) · ผู้จัดการ/ผู้บริหารกด = สาขาวิชาตามหน่วยในชีต
  if (isNick(id)) return boss ? { disc: unitDisc(unit) } : {};
  return { forName: name ?? null, ...(boss ? { forId: id, disc: discOf(staff.find((t) => t.id === id)?.role) } : {}) };
};
const nickNote = (id: string | null | undefined, name: string | null | undefined) => (isNick(id) ? `ในชีตนัดนี้เป็นของ “${name}” แต่ระบบยังไม่รู้ว่า “${name}” คือพนักงานคนไหน · ถ้าบันทึกตอนนี้ ชื่อผู้ทำจะเป็นชื่อคุณ` : "");
const unsure = (used: number) => `ระบบจะนับครั้งนี้เป็นครั้งที่ ${used + 1} · ถ้าไม่ตรง แจ้งหัวหน้าทีมฟื้นฟูก่อนบันทึก`;
const appointmentNote = (date: string, today: string) => date < today
  ? `บันทึกย้อนหลังสำหรับนัด${dayLabel(date)} · ระบบเก็บเวลาที่กดบันทึกจริง`
  : date > today ? `นัด${dayLabel(date)} · บันทึกก่อนวันนัด วันที่ทำจะเป็นวันนี้ และนัดวันนั้นขึ้นว่าบันทึกแล้ว` : "";
/** นัดที่รู้คอร์สแล้ว → ฟอร์มบันทึก (date = วันนัด ไม่ส่ง = วันนี้ · v = เช็คอินค้างไว้ · b = นัดที่ nth ของวันในคอร์สเดียวกัน) */
export const caseTarget = (c: PhysioCase, today: string, me: Who, staff: Therapist[], v?: PhysioVisit, b?: PhysioBlock, date = b?.date ?? today): RecordTarget => {
  const slot = recordSlot(c, date, b?.ap);
  const w = b ? { id: b.therapist_id, name: b.therapist_name, unit: b.ap?.unit } : whoOn(c, date), notes = [appointmentNote(date, today), nickNote(w?.id, w?.name), !slot?.no && c.sheet_unsure ? `${c.sheet_unsure} · ${unsure(c.used)}` : ""].filter(Boolean);
  return {
    courseId: c.id, courseName: c.name, used: c.used, total: c.total, residentName: c.resident_name, hn: c.hn, room: c.room,
    ...(v ? { visit: v } : { direct: { minutes: b && b.s != null && b.e != null ? b.e - b.s : c.plan_slots?.dur?.[date] ?? c.plan_minutes ?? courseMinutes(c) ?? 60, ...(b ? { nth: (b.ap?.did ?? 0) + 1 } : {}) } }),
    last: { cc: c.recent[0]?.cc, dx: c.recent[0]?.dx, pain: c.recent[0]?.pain, mobility: c.recent[0]?.mobility },
    forDate: date, slot, ...(notes.length ? { notes } : {}),
    ...(b ? (b.ap?.pin && b.ap.cell ? { pin: { branch: b.branch, date: b.date, cell: b.ap.cell, name: b.ap.name } } : {}) : c.sheet_pin && date === today ? { pin: { branch: c.branch_name, date: today, ...c.sheet_pin } } : {}),
    ...forWho(me, w?.id, w?.name, staff, w?.unit),
  };
};

type Pick1 = { id: string; name: string; room: string | null };
type Course1 = { id: string; name: string; used: number; total: number; fit?: boolean };
type Check = { need: "person"; near: Pick1[]; canNew: boolean } | { need: "course"; options: Course1[]; units: string[] | null; own: Omit<Course1, "id"> | null }
  | { need: null; nocourse: string; pin?: boolean; resident: { id: string | null; name: string; room: string | null; fresh: boolean; wait: boolean }; course: { id: string | null; name: string; used: number; total: number; warn: string } | null };

/**
 * แตะช่องสีฟ้าในตาราง (นัดจากชีตที่ยังไม่ผูกคอร์ส) = เปิดแบบบันทึกทันที (25 ธ.ค. 2569)
 *  ระบบถามก่อนเฉพาะที่ไม่รู้จริง: ชื่อคล้ายกับคนในทะเบียน หรือมีหลายคอร์ส · เลือกแล้วจำทันที ไม่ต้องรอกดบันทึก (เลือกผิดกดเลือกใหม่ในฟอร์ม)
 *  ชื่อ/คอร์สที่ต้องเพิ่มใหม่ เพิ่มตอนกดบันทึกเท่านั้น (ปิดฟอร์ม = ไม่เพิ่ม) · ไม่แก้อะไรในชีต
 */
type TapProps = {
  b: PhysioBlock | null; today: string; cases: PhysioCase[]; therapists: Therapist[]; testMode?: boolean; onClose: () => void; onSaved: () => void;
};
export default function PhysioTap(props: TapProps) {
  const { user } = useSession();
  const b = props.b;
  if (!user || !b?.ap) return null;
  const key = JSON.stringify([user.id, user.branch, b.branch, b.date, b.id, b.ap.cell, b.ap.rid, b.ap.name, b.ap.course, b.ap.nth]);
  return <SheetAppointment key={key} {...props} b={b} user={user} />;
}

function SheetAppointment({ b: selected, user, today, cases, therapists, testMode, onClose, onSaved }: TapProps & { b: PhysioBlock; user: SessionUser }) {
  // ตรึงนัดที่เปิดอยู่ การดึงตารางใหม่เมื่อกลับมาที่แอปต้องไม่ล้างแบบบันทึก
  const [b] = useState(selected);
  const [sel, setSel] = useState<{ residentId?: string; newPerson?: boolean; courseId?: string }>({});
  const [x, setX] = useState<Check | null>(null);
  const [err, setErr] = useState("");
  const [form, setForm] = useState<RecordTarget | null>(null);
  const [more, setMore] = useState(false);
  /** เพิ่งเลือก/เลิกเลือก: ปิดแล้วต้องโหลดตารางใหม่ · นัดที่เลิกเลือกแล้วไม่ใช้คอร์สเดิมที่ค้างในตาราง */
  const dirty = useRef(false), redo = useRef(false);
  const close = () => { const d = dirty.current; dirty.current = false; (d ? onSaved : onClose)(); };
  const a = b.ap, can = !!a && !b.done;
  useEffect(() => {
    setX(null); setErr(""); setForm(null);
    if (!a || !can) return;
    if (a.nth && a.course && !redo.current) {
      const c = cases.find((k) => k.id === a.course);
      if (c) setForm(caseTarget(c, today, user, therapists, undefined, b)); else setErr("ยังเปิดบันทึกไม่ได้ · ปิดแล้วโหลดตารางใหม่");
      return;
    }
    let live = true;
    const at = { branch: b.branch, date: b.date, cell: a.cell, name: a.name, service: a.service, no: a.no, total: a.total, ...sel };
    fetch("/api/rehab-sheet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "link", check: true, remember: !!sel.residentId || (!!sel.courseId && sel.courseId !== "new"), ...at }) })
      .then(async (r) => { const d = await r.json().catch(() => null); if (!r.ok || !d) throw new Error(d?.error || "เปิดแบบบันทึกไม่สำเร็จ"); return d as Check; })
      .then((d) => {
        if (sel.residentId || (sel.courseId && sel.courseId !== "new")) dirty.current = true;
        if (!live) return;
        if (d.need) return setX(d);
        const c = d.course, r = d.resident, n = sheetNo(a.no);
        setForm({
          courseId: c?.id ?? "", courseName: c?.name ?? "", used: c?.used ?? 0, total: c?.total ?? 0, residentName: r.name, room: r.room, direct: { minutes: b.s != null && b.e != null ? b.e - b.s : 60 },
          sheet: { ...at, residentId: r.id ?? at.residentId }, nocourse: !c, forDate: b.date, ...(d.pin && a.cell ? { pin: { branch: b.branch, date: b.date, cell: a.cell, name: a.name } } : {}), ...forWho(user, b.therapist_id, b.therapist_name, therapists, a.unit),
          notes: [
            appointmentNote(b.date, today),
            nickNote(b.therapist_id, b.therapist_name),
            r.fresh ? "ชื่อนี้ยังไม่มีในทะเบียน · กดบันทึกแล้วระบบเพิ่มชื่อเป็น รอเปิดสัญญา ให้แคชเชียร์เปิดต่อ" : r.wait ? "ยังไม่ได้เปิดสัญญา · บันทึกได้เลย แล้วแจ้งแคชเชียร์เปิดสัญญา" : "",
            !c ? `${d.nocourse}${n && a.total ? ` (ในชีต ${n}/${a.total})` : ""} · บันทึกได้ แต่ยังไม่ตัดครั้ง ระบบส่งให้แคชเชียร์กำหนดราคา` : !c.id ? `เพิ่มคอร์ส ${c.name} ให้ตอนกดบันทึก · นับต่อจากในชีต ใช้ไปแล้ว ${c.used} ครั้ง` : !a.no && c.warn ? `${c.warn} · ${unsure(c.used)}` : "",
          ].filter(Boolean),
        });
      }).catch((e) => { if (live) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [b, sel]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!a) return null;
  if (form) return <PhysioRecordModal target={form} testMode={testMode} onClose={close} onSaved={() => { dirty.current = false; onSaved(); }} onForgot={() => { dirty.current = true; redo.current = true; setMore(false); setForm(null); setSel({}); }} />;

  const n = sheetNo(a.no);
  return (
    <Modal open title={`${a.room} ${a.name}`.trim()} onClose={close} footer={<button type="button" className="btn-soft" onClick={close}>ปิด</button>}>
      <div className="form-grid">
        <dl className="pk-kv md:col-span-2">
          <dt>เวลานัด</dt><dd>{b.s == null || b.e == null ? "-" : `${hm(b.s)}–${hm(b.e)} น.`}{b.therapist_name ? ` · ${b.therapist_id === user?.id ? "คุณ" : b.therapist_name}` : ""}</dd>
          <dt>ครั้งที่ในชีต</dt><dd>{a.service} {a.no ? `${a.no}${a.total ? ` จาก ${a.total}${n && n <= a.total ? ` · ทำแล้วจะเหลือ ${a.total - n}` : ""}` : ""}` : "ไม่ได้เขียน"}</dd>
          {a.place && <><dt>ทำที่</dt><dd>{a.place}</dd></>}
        </dl>
        {!can ? <p className="md:col-span-2 ws-note">บันทึกแล้ว ✓</p>
          : err ? <p className="md:col-span-2 pl-warn" role="alert">{err}</p>
          : !x ? <p className="md:col-span-2 pk-empty" role="status">กำลังเปิดแบบบันทึก…</p>
          : x.need === "person" ? <>
            <Field label={x.near.length ? "มีชื่อคล้ายกันในทะเบียน · คนนี้คือใคร (เลือกครั้งเดียว ครั้งต่อไประบบจำให้)" : "เลือกผู้รับบริการ (เลือกครั้งเดียว ครั้งต่อไประบบจำให้)"} className="md:col-span-2">
              <div className="pl-pick">
                {x.near.map((r) => <button key={r.id} type="button" onClick={() => setSel({ residentId: r.id })}><b>{r.name}</b><small>{r.room ? `ห้อง ${r.room}${r.room.replace(/\s/g, "") === a.room.replace(/\s/g, "") ? " · ห้องเดียวกับในชีต" : ""}` : "ยังไม่มีห้อง"}</small></button>)}
                {x.canNew && <button type="button" onClick={() => setSel({ newPerson: true })}><b>คนใหม่ ยังไม่มีในทะเบียน</b><small>เพิ่ม {a.name} เป็น รอเปิดสัญญา ตอนกดบันทึก</small></button>}
              </div>
            </Field>
            {more || !x.near.length ? <Field label={x.near.length ? "ค้นหาคนอื่น" : "ค้นหาในทะเบียน"} className="md:col-span-2"><ResidentPicker by="id" value="" onChange={(v) => { if (v) setSel({ residentId: v }); }} /></Field>
              : <button type="button" className="pk-again md:col-span-2" onClick={() => setMore(true)}>ไม่ใช่คนเหล่านี้? ค้นหาในทะเบียน</button>}
          </> : x.need === "course" ? <Field label={`${x.units ? `${x.units.join("+")} ` : ""}ใช้คอร์สไหน (เลือกครั้งเดียว ครั้งต่อไประบบจำให้)`} className="md:col-span-2">
            <div className="pl-pick">{x.options.map((c) => <button key={c.id} type="button" onClick={() => setSel({ ...sel, courseId: c.id })}><b>{c.name}</b><small>คอร์สในระบบใช้แล้ว {c.used}/{c.total}{n && a.total === c.total && c.used + 1 === n ? " · ตรงกับชีต" : ""} · ทำแล้วเหลือ {c.total - c.used - 1}{c.fit ? ` · ตรงกับหน่วย ${b.ap?.unit ?? ""}` : ""}</small></button>)}
              {x.own && <button type="button" onClick={() => setSel({ ...sel, courseId: "new" })}><b>แยกเป็นคอร์สของ {x.units?.join("+")}</b><small>ยังไม่มีคอร์สนี้ในระบบ · ครั้งนี้เป็นครั้งที่ {x.own.used + 1}/{x.own.total} ตามชีต</small></button>}</div>
            {x.units && <p className="pk-meta">ชีตนับครั้งของคนนี้แยกเป็นหลายชุด ชุดอื่นใช้คอร์สของตัวเอง</p>}
          </Field> : null}
      </div>
    </Modal>
  );
}
