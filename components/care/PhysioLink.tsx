"use client";
import { useEffect, useMemo, useState } from "react";
import { Field, Modal } from "../ui";
import { ResidentPicker } from "../SearchSelect";
import { useApp } from "@/lib/app";
import { fromText } from "@/components/Toaster";
import { useResidents } from "@/lib/care";
import { type PhysioBlock, type PhysioCase } from "@/lib/physio";
import { matchesService, carryName, carryWhyNot, lookAlike, NOCOURSE_WHY, PICK_WHY, sheetNo, WAIT_WHY } from "@/lib/rehabSheet";
import { WAIT_CONTRACT_MSG, waitContract } from "@/lib/rooms";

const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
export type LinkedCourse = { id: string; resident_id: string; resident_name: string; name: string; total: number; used: number; room: string | null };

/**
 * กดนัดสีฟ้าในตาราง สำหรับคนจัดตารางที่ไม่มีสิทธิ์บันทึกการฟื้นฟู (25 ธ.ค. 2569): ผูกคนและคอร์สไว้ให้นักบำบัด · คนที่บันทึกได้ใช้ PhysioTap (เปิดแบบบันทึกเลย)
 *  ผูกครั้งเดียว ครั้งต่อไปนัดขึ้นเป็นนัดปกติ · จำนวนครั้งของคอร์สยกมาใช้ตามชีต แก้ที่นี่ไม่ได้ · ไม่แก้อะไรในชีต
 */
export default function PhysioLink({ b, today, cases, onClose, onDone }: {
  b: PhysioBlock | null; today: string; cases: PhysioCase[]; onClose: () => void; onDone: (c: LinkedCourse) => void;
}) {
  const { toast } = useApp();
  const { residents, loaded } = useResidents();
  const [rid, setRid] = useState("");
  const [cid, setCid] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const a = b?.ap;
  const same = (r: { room: string | null }) => !!a && (r.room ?? "").replace(/\s/g, "") === a.room.replace(/\s/g, "");
  /** แนะนำเมื่อชื่อคล้ายกันมาก หรือห้องเดียวกันและชื่อคล้าย (คนกดยืนยันเอง) */
  const guess = useMemo(() => (a ? lookAlike(a, residents.map((r) => ({ ...r, name: r.full_name })))[0] ?? null : null), [a, residents]);
  useEffect(() => {
    setCid(""); setBusy(false); setRid(b?.ap?.rid ?? "");
    setName(b?.ap?.total ? carryName(b.ap.unit, b.ap.total, b.ap.service) : "");
  }, [b]);
  useEffect(() => { if (b && !b.ap?.rid && guess) setRid((x) => x || guess.id); }, [b, guess]);
  if (!b || !a) return null;

  const who = residents.find((r) => r.id === rid), mine = a.why === NOCOURSE_WHY ? [] : cases.filter((c) => c.resident_id === rid && c.used < c.total && matchesService(c, a)), n = sheetNo(a.no);
  const isToday = b.date === today, second = !!a.nth && !!a.course, over = !!a.course && !a.nth;
  const eq = mine.filter((c) => c.total === a.total), auto = a.why === PICK_WHY ? null : eq.length === 1 ? eq[0] : mine.length === 1 ? mine[0] : null, pick = auto ?? mine.find((c) => c.id === cid) ?? null;
  // อยู่ในทะเบียนแล้วแต่แคชเชียร์ยังไม่ได้เปิดสัญญา = ยังผูกคอร์สและตัดคอร์สไม่ได้
  const wait = a.why === WAIT_WHY || (!!who && !mine.length && waitContract(who.status));
  const need = rid && !mine.length, no = need ? carryWhyNot(a, false) : "";
  const ready = isToday && !!rid && (mine.length ? !!pick : !no && !!name.trim());
  const save = async () => {
    setBusy(true);
    const r = await fetch("/api/rehab-sheet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "link", branch: b.branch ?? who?.branch_name ?? undefined, date: b.date, cell: a.cell, name: a.name, service: a.service, no: a.no, total: a.total, residentId: rid, ...(pick ? { courseId: pick.id } : { courseName: name.trim() }) }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) return toast({ ...fromText(d?.error || "ผูกคอร์สไม่สำเร็จ ลองใหม่อีกครั้ง"), type: "warn" });
    onDone(d.course);
  };
  return (
    <Modal open title={`${a.room} ${a.name}`.trim()} onClose={onClose}
      footer={<><button type="button" className="btn-soft" disabled={busy} onClick={onClose}>ปิด</button>
        {!second && !over && !wait && isToday && <button type="button" className="btn-primary" disabled={busy || !ready} onClick={save}>{busy ? "กำลังผูกคอร์ส…" : "ผูกคอร์ส"}</button>}</>}>
      <div className="form-grid">
        <dl className="pk-kv md:col-span-2">
          <dt>เวลานัด</dt><dd>{b.s == null || b.e == null ? "-" : `${hm(b.s)}–${hm(b.e)} น.`}{b.therapist_name ? ` · ${b.therapist_name}` : ""}</dd>
          <dt>ครั้งที่ในชีต</dt><dd>{a.service} {a.no ? `${a.no}${a.total ? ` จาก ${a.total}${n && n <= a.total ? ` · ทำแล้วจะเหลือ ${a.total - n}` : ""}` : ""}` : "ไม่ได้เขียน"}</dd>
          {a.place && <><dt>ทำที่</dt><dd>{a.place}</dd></>}
        </dl>
        {second ? <p className="md:col-span-2 ws-note">{b.done ? "บันทึกแล้ว ✓" : `นัดที่ ${a.nth} ของวันในคอร์สเดียวกัน · นักบำบัดบันทึกแล้วตัดคอร์สอีก 1 ครั้ง`}</p>
          : wait ? <p className="md:col-span-2 pl-warn" role="status"><b>{who?.full_name ?? a.name}</b><br />{WAIT_CONTRACT_MSG} · นักบำบัดบันทึกงานวันนี้ได้เลย</p>
          : over ? <p className="md:col-span-2 ws-note">คอร์สในระบบเหลือครั้งไม่พอสำหรับนัดนี้ · แจ้งแคชเชียร์เพิ่มคอร์สก่อน</p>
          : !isToday ? <p className="md:col-span-2 ws-note">{b.date > today ? "ผูกคอร์สได้ในวันนัด" : "นัดนี้ผ่านไปแล้ว · ผูกได้เฉพาะนัดของวันนี้"}</p>
          : <>
            <Field label="1. ผู้รับบริการในระบบ" required className="md:col-span-2">
              {a.rid ? <p className="cy-who">{who?.full_name ?? a.name}</p> : <ResidentPicker by="id" value={rid} onChange={(v) => { setRid(v); setCid(""); }} />}
            </Field>
            {!a.rid && !!a.room && who && !same(who) && <p className="md:col-span-2 pl-warn" role="status">ห้องไม่ตรงกัน: ในชีตห้อง {a.room} · ในระบบ{who.room && who.room !== "-" ? `ห้อง ${who.room}` : "ยังไม่มีห้อง"} · ตรวจว่าเป็นคนเดียวกันก่อนกดต่อ</p>}
            {!a.rid && !rid && loaded && <p className="md:col-span-2 text-sm text-gold-600">ค้นหาแล้วไม่มีชื่อ = ยังไม่มีในทะเบียน · แจ้งหัวหน้าทีมฟื้นฟูเพิ่มชื่อที่แท็บ เชื่อม Google Sheet แล้วแจ้งแคชเชียร์เปิดสัญญา</p>}
            {rid && mine.length > 0 && <Field label="2. คอร์สที่จะใช้" required className="md:col-span-2">
              {auto ? <p className="cy-who">{auto.name} · ใช้ไป {auto.used}/{auto.total}</p> : <div className="pl-pick" role="radiogroup" aria-label="คอร์สที่จะใช้">{mine.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={cid === c.id} className={cid === c.id ? "is-on" : ""} onClick={() => setCid(c.id)}><b>{c.name}</b><small>ใช้ไป {c.used}/{c.total} · เหลือ {c.total - c.used}</small></button>))}</div>}
            </Field>}
            {need && (no ? <p className="md:col-span-2 pl-warn" role="status">ยังไม่มีคอร์สในระบบ · {no} · นักบำบัดบันทึกได้โดยยังไม่ตัดครั้ง แล้วส่งให้แคชเชียร์กำหนดราคา</p> : <>
              <Field label="2. ชื่อคอร์ส (ยังไม่มีในระบบ · เพิ่มเป็นคอร์สยกมา)" required className="md:col-span-2"><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
              <div className="md:col-span-2 cy-sum"><div><span>ใช้ไปแล้ว<b>{n! - 1}</b></span><span className="is-next">ครั้งนี้<b>{n}/{a.total}</b></span><span>เหลือหลังทำ<b>{a.total! - n!}</b></span></div></div>
            </>)}
          </>}
      </div>
    </Modal>
  );
}
