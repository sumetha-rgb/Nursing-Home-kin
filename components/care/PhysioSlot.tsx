"use client";
import { useEffect, useState } from "react";
import { Modal } from "../ui";
import { useApp } from "@/lib/app";
import { hm, noBad, NoField, noOut, PlacePick, toMin } from "./PhysioFields";
import { autoNo, blockHit, blockText, busyCases, PhysioBlock, discTag, staffTag, dayLabel, dowOf, DAY_FULL, DAY_TH, minOn, PhysioCase, placeOn, projectDates, sheetSessionLabel, Therapist, timeOn, whoOn } from "@/lib/physio";

const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/**
 * นัดเดียว: ให้คนอื่นทำแทนเฉพาะวันนั้น (ลา / สลับเวร) · วันอื่นของคอร์สไม่เปลี่ยน
 *  เปิดจากการกดนัดที่ยังไม่ได้ทำในตารางสัปดาห์ · แก้วัน เวลา หรือทีมทั้งคอร์ส → ปุ่ม "แก้แผนทั้งคอร์ส"
 */
export default function PhysioSlot({ target, cases, therapists, today, blocks, doneToday = false, onClose, onSaved, onEditPlan, onMove, onRecord }: {
  /** นัดของวันนี้ที่บันทึกได้เลย (มีสิทธิ์บันทึกการฟื้นฟู) */ onRecord?: () => void;
  target: { c: PhysioCase; date: string } | null; cases: PhysioCase[]; therapists: Therapist[]; today: string; /** ลา / ไม่ว่าง / วันหยุดจาก KIN HR */ blocks?: PhysioBlock[]; doneToday?: boolean;
  onClose: () => void; onSaved: () => void; onEditPlan: (c: PhysioCase) => void;
  /** ย้ายนัดนี้ไปวัน/เวลาอื่น (ปฏิทิน · PhysioBook) */ onMove?: (c: PhysioCase, date: string) => void;
}) {
  const { toast } = useApp();
  const [pick, setPick] = useState("");
  /** หน้าต่างยืนยันยกเลิกนัด */
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  /** ห้องที่ทำ + หมายเหตุของนัดนี้ (แบบตารางทีมใน Google Sheet) · all = ใช้ห้องนี้ทุกนัดของคอร์ส */
  const [place, setPlace] = useState("");
  const [memo, setMemo] = useState("");
  const [all, setAll] = useState(false);
  /** เลขครั้งของนัดนี้ (null = ตามที่ระบบนับ) */
  const [no, setNo] = useState<string | null>(null);
  useEffect(() => { if (target) { setPick(whoOn(target.c, target.date)?.id ?? ""); setAsk(false); setPlace(placeOn(target.c, target.date)); setMemo(target.c.plan_slots?.memo?.[target.date] ?? ""); setAll(false); setNo(target.c.plan_slots?.no?.[target.date] ?? null); } }, [target]);
  if (!target) return null;
  const { c, date } = target;
  const now = whoOn(c, date);
  /** คนประจำของวันนั้น (ไม่นับคนทำแทน) */
  const base = c.plan_slots?.dow?.[String(dowOf(date))] ?? (c.therapist_id ? { id: c.therapist_id, name: c.therapist_name ?? "-" } : null);
  const covered = !!c.plan_slots?.date?.[date];
  const at = timeOn(c, date), a0 = toMin(at), len = minOn(c, date), span = Number.isNaN(a0) ? at || "-" : `${at}–${hm(a0 + len)}`;
  const busyOf = (id: string) => busyCases(cases, id, date, a0, a0 + len, c.id);
  const auto = autoNo(c, date, today, doneToday), noWas = c.plan_slots?.no?.[date] ?? "";
  // ทีมประจำเคสขึ้นก่อน (ส่งใครไปก็ได้) · แล้วคนอื่นในสาขา · สาขาอื่น
  const crewIds = new Set((c.plan_slots?.team ?? []).map((x) => x.id));
  const crew = therapists.filter((t) => crewIds.has(t.id));
  const local = therapists.filter((t) => !crewIds.has(t.id) && t.branch === c.branch_name), away = therapists.filter((t) => !crewIds.has(t.id) && t.branch !== c.branch_name);
  const noteChanged = noOut(no, auto) !== noWas || place.trim() !== placeOn(c, date) || memo.trim() !== (c.plan_slots?.memo?.[date] ?? "") || (all && place.trim() !== (c.plan_slots?.place ?? ""));
  const whoChanged = !!pick && pick !== now?.id;
  /** บันทึก: ห้อง/หมายเหตุ (ถ้าแก้) แล้วคนทำ (ถ้าเปลี่ยน) */
  const saveAll = async () => {
    if (noBad(no)) return toast("เลขครั้งต้องเป็นตัวเลข เช่น 26 หรือ 21+22");
    if (noteChanged) {
      setBusy(true);
      const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "slot_note", courseId: c.id, date, place: place.trim(), memo: memo.trim(), no: noOut(no, auto), placeAll: all }) }).catch(() => null);
      setBusy(false);
      const d = r ? await r.json().catch(() => ({})) : {};
      if (!r?.ok) return toast(d.error || "บันทึกห้อง/หมายเหตุไม่สำเร็จ");
      if (!whoChanged) { toast(`บันทึกนัด ${dayLabel(date)} แล้ว`); onSaved(); onClose(); return; }
    }
    if (whoChanged) await save(pick === base?.id ? "" : pick);
  };
  const save = async (tid: string) => {
    setBusy(true);
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "slot_set", courseId: c.id, date, therapistId: tid }) }).catch(() => null);
    setBusy(false);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) return toast(d.error || "บันทึกไม่สำเร็จ");
    const who = therapists.find((t) => t.id === tid)?.name ?? base?.name ?? "";
    toast(tid && tid !== base?.id ? `${who} ทำแทนนัด ${dayLabel(date)} แล้ว · แจ้งเตือนทั้งสองคนแล้ว` : `นัด ${dayLabel(date)} กลับเป็น ${base?.name ?? ""} แล้ว`);
    onSaved(); onClose();
  };
  /** ยกเลิกนัดนี้ (เลือกวันผิด / ผู้รับบริการไม่สะดวก) · ถามยืนยันในหน้าต่างของตัวเอง */
  const doCancel = async () => {
    setBusy(true);
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "slot_cancel", courseId: c.id, date }) }).catch(() => null);
    setBusy(false);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) return toast(d.error || "ยกเลิกนัดไม่สำเร็จ");
    toast(`ยกเลิกนัด ${dayLabel(date)} แล้ว · แจ้ง${now?.name ?? "นักบำบัด"}แล้ว`); setAsk(false); onSaved(); onClose();
  };
  // ผลหลังยกเลิก: เลือกวันเอง = เหลือวันนัดกี่วัน · ทุกสัปดาห์ = ครั้งสุดท้ายเลื่อนไปวันไหน
  const explicitPlan = !!c.plan_dates?.length, left = c.total - c.used;
  const after = projectDates(explicitPlan ? { ...c, plan_dates: c.plan_dates!.filter((x) => x !== date) } : { ...c, plan_slots: { ...c.plan_slots, skip: [...(c.plan_slots?.skip ?? []), date] } }, today, doneToday);
  const unplanned = Math.max(0, left - after.length);
  // นัดจาก Google Sheet: ดูได้อย่างเดียว แก้ที่ชีต
  if (c.sheet?.includes(date)) return (
    <Modal open title={`นัดทีมฟื้นฟู · ${c.resident_name}`} onClose={onClose} footer={<><button type="button" className="btn-soft" onClick={onClose}>ปิด</button>{onRecord && <button type="button" className="btn-primary" onClick={onRecord}>บันทึกการฟื้นฟู</button>}</>}>
      <div className="space-y-3">
        <div className="pa-slothead">
          <b>{DAY_FULL[dowOf(date)]} {dayLabel(date).replace(/^\S+ /, "")} · {span} น.</b>
          <span>{c.name} · ครั้งที่ {noWas || auto} จาก {c.total}{auto <= c.total ? ` · ทำแล้วจะเหลือ ${c.total - auto}` : ""} · {len} นาที</span>
          {c.sheet_slot?.[date]?.no && <span>ตามชีต {sheetSessionLabel(c.sheet_slot[date])} · ยอดคอร์สนับจากที่บันทึกจริง</span>}
          <span>คนทำนัดนี้: <b>{now?.name ?? "-"}</b></span>
          {placeOn(c, date) && <span>ห้องที่ทำ: {placeOn(c, date)}</span>}
          {c.plan_slots?.memo?.[date] && <span>หมายเหตุ: {c.plan_slots.memo[date]}</span>}
        </div>
        {c.plan_slots?.req?.[date] && <p className="pk-vwarn"><b>{c.plan_slots.req[date].by.name} ขอคนแทน</b> · {c.plan_slots.req[date].reason} · เปลี่ยนคนทำที่ Google Sheet</p>}
        <p className="pc-sheetnote">นัดนี้มาจาก Google Sheet · เปลี่ยนเวลา คนทำ หรือยกเลิกที่ชีต แล้วระบบเปลี่ยนตามใน 1–2 นาที</p>
      </div>
    </Modal>);
  const dd = `${DAY_FULL[dowOf(date)]}ที่ ${Number(date.slice(8, 10))} ${TH_MON[Number(date.slice(5, 7)) - 1]}`;
  return (<>
    <Modal open title={`นัดทีมฟื้นฟู · ${c.resident_name}`} onClose={onClose}
      footer={<>
        <button type="button" className="btn-danger sm:mr-auto" disabled={busy} onClick={() => setAsk(true)}>ยกเลิกนัดนี้</button>
        {onRecord && <button type="button" className="btn-soft" onClick={onRecord}>เขียนบันทึกการฟื้นฟู</button>}
        <button type="button" className="btn-soft" onClick={onClose}>ปิด</button>
        <button type="button" className="btn-primary" disabled={busy || (!whoChanged && !noteChanged)} onClick={saveAll}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
      </>}>
      <div className="space-y-3">
        <div className="pa-slothead">
          <b>{DAY_FULL[dowOf(date)]} {dayLabel(date).replace(/^\S+ /, "")} · {span} น.</b>
          <span>{c.name} · นัดนี้ {len} นาที</span>
          <span>คนทำนัดนี้: <b>{now?.name ?? "-"}</b>{covered ? ` (ทำแทน ${base?.name ?? ""})` : " (คนประจำ)"}</span>
          {/* ย้าย / แก้แผน อยู่ในกล่องหัว (ปุ่มล่างเหลือ ยกเลิกนัด · ปิด · บันทึก ไม่ตกบรรทัด) */}
          <span className="ps-acts">
            {onMove && <button type="button" className="btn-soft" onClick={() => { onClose(); onMove(c, date); }}>ย้ายวัน / แก้เวลา</button>}
            <button type="button" className="btn-soft" onClick={() => { onClose(); onEditPlan(c); }}>แก้แผนทั้งคอร์ส</button>
          </span>
        </div>
        {c.plan_slots?.req?.[date] && <p className="pk-vwarn"><b>{c.plan_slots.req[date].by.name} ขอคนแทน</b> · {c.plan_slots.req[date].reason} · ส่งเมื่อ {c.plan_slots.req[date].at} · เลือกคนทำแทนด้านล่าง หรือยกเลิกนัดนี้</p>}
        <ul className="pa-rule">
          <li>เปลี่ยนคนทำ หรือ <b>ยกเลิกนัดนี้</b> (เลือกวันผิด) ได้<b>เฉพาะนัดนี้</b> · นัดวันอื่นไม่เปลี่ยน</li>
          <li>ย้ายนัดนี้ไปวันหรือเวลาอื่น → ปุ่ม <b>ย้ายวัน / แก้เวลา</b> (หรือลากนัดในตาราง ย้ายทันที) · เปลี่ยนทั้งคอร์ส → <b>แก้แผนทั้งคอร์ส</b></li>
          <li>คนทำแทนเห็นนัดนี้ในคิวทีมฟื้นฟูของ KinApp และได้แจ้งเตือนบนมือถือ</li>
          <li>ทำแล้วนับเป็นผลงานของคนทำแทน · ถ้าไม่ได้ทำ ติดตามการส่งงานจะขึ้นชื่อคนทำแทน</li>
        </ul>
        <section className="pa2-step"><h4><i>1</i>ครั้งที่ ห้องที่ทำ และหมายเหตุ</h4>
          <div className="ps-note">
            <div className="ps-f"><span>ครั้งที่</span><NoField value={no} auto={auto} total={c.total} onChange={setNo} /></div>
            <div className="ps-f"><span>ห้องที่ทำ</span><PlacePick value={place} onChange={setPlace} branch={c.branch_name} /></div>
            <label className="ps-all"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> ใช้ห้องนี้ทุกนัดของคอร์ส</label>
            <label><span>หมายเหตุนัดนี้</span>
              <input value={memo} maxLength={200} placeholder="เช่น ญาติมาด้วย · ใส่ splint · ไป รพ. ช่วงเช้า" onChange={(e) => setMemo(e.target.value)} />
            </label>
          </div>
        </section>
        <section className="pa2-step"><h4><i>2</i>ส่งใครไปทำนัดนี้</h4>
          {[{ title: "ทีมประจำเคส", list: crew }, { title: crew.length ? `คนอื่นในสาขา${c.branch_name}` : `สาขา${c.branch_name}`, list: local }, { title: "สาขาอื่น · รับงานข้ามสาขา", list: away }].filter((g) => g.list.length).map((g) => (
            <div key={g.title} className="pa-group">
              <p className="pa-group-h">{g.title}</p>
              <div className="pa-team">{g.list.map((t) => {
                const b = t.id === now?.id ? [] : busyOf(t.id), off = blockHit(blocks, t.id, date, Number.isNaN(a0) ? undefined : a0, Number.isNaN(a0) ? undefined : a0 + len);
                return (
                  <label key={t.id} className={pick === t.id ? "is-on" : ""}>
                    <input type="radio" name="ps-t" checked={pick === t.id} onChange={() => setPick(t.id)} />
                    <b>{t.name}{discTag(t.role) && <i className={`ps-disc is-${discTag(t.role).toLowerCase()}`}>{staffTag(t.role)}</i>}</b>
                    <small>{t.id === base?.id ? "คนประจำ" : ""}{t.id === now?.id && covered ? "ทำแทนอยู่" : ""}{off.length ? `${t.id === base?.id || (t.id === now?.id && covered) ? " · " : ""}ไม่ว่าง: ${off.map(blockText).join(", ")}` : b.length ? `${t.id === base?.id ? " · " : ""}ไม่ว่าง: ${b.map((x) => `${x.resident_name} ${timeOn(x, date)}`).join(", ")}` : t.id === base?.id || t.id === now?.id ? "" : "ว่าง"}</small>
                  </label>
                );
              })}</div>
            </div>
          ))}
        </section>
      </div>
    </Modal>
    <Modal open={ask} title="ยกเลิกนัดทีมฟื้นฟู" onClose={() => setAsk(false)}
      footer={<>
        <button type="button" className="btn-soft" disabled={busy} onClick={() => setAsk(false)}>เก็บนัดไว้</button>
        <button type="button" className="btn-cancelred" disabled={busy} onClick={doCancel}>{busy ? "กำลังยกเลิก…" : "ยืนยันยกเลิกนัด"}</button>
      </>}>
      <div className="pc-wrap">
        <div className="pc-ticket">
          <div className="pc-date"><small>{DAY_TH[dowOf(date)]}</small><b>{Number(date.slice(8, 10))}</b><span>{TH_MON[Number(date.slice(5, 7)) - 1]}</span></div>
          <div className="pc-info">
            <b>{c.resident_name}</b>
            <span>{span} น. · {len} นาที</span>
            <span>นักบำบัด: {now?.name ?? "-"}</span>
          </div>
          <em className="pc-tag">จะถูกยกเลิก</em>
        </div>
        <div>
          <p className="pc-h">หลังยกเลิก</p>
          <ul className="pc-after">
            <li>{explicitPlan ? <>นำ<b>{dd}</b> ออกจากตารางนัด</> : <>ข้ามเฉพาะ<b>{dd}</b> · ทุกวัน{DAY_FULL[dowOf(date)]}อื่นยังนัดตามเดิม</>}</li>
            <li>ไม่ตัดจำนวนครั้งของคอร์ส · ยังเหลือ <b>{left} ครั้ง</b> เท่าเดิม</li>
            {explicitPlan
              ? <li>เหลือวันนัด <b>{after.length} วัน</b>{unplanned > 0 ? <> · ยังไม่มีวันนัดอีก <b>{unplanned} ครั้ง</b> เพิ่มได้ที่ปุ่ม แก้แผนทั้งคอร์ส</> : null}</li>
              : after.length > 0 ? <li>นัดครั้งสุดท้ายของคอร์สเลื่อนไปเป็น <b>{dayLabel(after[after.length - 1].date)}</b></li> : null}
            <li>{now?.name ?? "นักบำบัด"} ได้แจ้งเตือนบนมือถือ</li>
          </ul>
        </div>
      </div>
    </Modal>
    </>
  );
}
