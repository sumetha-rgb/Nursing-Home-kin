"use client";
import { useEffect, useState } from "react";
import { Field, Modal } from "../ui";
import { ResidentPicker } from "../SearchSelect";
import { useApp } from "@/lib/app";

/** id = แก้คอร์สยกมาเดิม (ได้จนกว่าจะบันทึกครั้งแรก) · ไม่มี residentId = ให้เลือกคน · next = ครั้งแรกที่จะทำในระบบ */
export type CarryTarget = { id?: string; residentId?: string; residentName?: string; name?: string; total?: number | null; next?: number | null };

/**
 * คอร์สยกมา (25 ธ.ค. 2569): คอร์สที่ซื้อและทำไปบ้างแล้วก่อนใช้ระบบ
 *  ตั้งชื่อคอร์ส จำนวนครั้งทั้งคอร์ส และครั้งแรกที่จะทำในระบบ (เช่น คอร์ส 15 เริ่มครั้งที่ 6 = ใช้ไปแล้ว 5 เหลือ 10) · ไม่ออกใบแจ้งหนี้ ไม่นับเป็นยอดขาย
 */
export default function PhysioCarry({ target, onClose, onSaved }: { target: CarryTarget | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const [rid, setRid] = useState("");
  const [name, setName] = useState("");
  const [total, setTotal] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!target) return;
    setRid(target.residentId ?? ""); setName(target.name ?? ""); setTotal(target.total ? String(target.total) : ""); setNext(target.next ? String(target.next) : ""); setBusy(false);
  }, [target]);
  if (!target) return null;
  const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v) : NaN), t = int(total), n = int(next);
  const err = total && !(t >= 1 && t <= 500) ? "จำนวนครั้งต้องเป็น 1–500" : next && !(n >= 1) ? "ครั้งแรกต้องเป็น 1 ขึ้นไป" : t && n > t ? `คอร์สมี ${t} ครั้ง เริ่มที่ครั้งที่ ${n} ไม่ได้` : "";
  const ok = !!rid && !!name.trim() && t >= 1 && n >= 1 && !err;
  const save = async () => {
    if (!ok) return;
    setBusy(true);
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "course_carry", courseId: target.id, residentId: rid, name: name.trim(), total: t, next: n }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) return toast(d?.error || "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
    toast(`${target.id ? "แก้" : "เพิ่ม"}คอร์สยกมาแล้ว · ครั้งต่อไปคือครั้งที่ ${n}/${t}`); onSaved(); onClose();
  };
  return (
    <Modal open title={target.id ? "แก้คอร์สยกมา" : "เพิ่มคอร์สยกมา"} onClose={onClose}
      footer={<><button type="button" className="btn-soft" disabled={busy} onClick={onClose}>ยกเลิก</button><button type="button" className="btn-primary" disabled={busy || !ok} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกคอร์ส"}</button></>}>
      <div className="form-grid">
        <p className="md:col-span-2 text-sm text-gold-600">สำหรับคอร์สที่ซื้อไว้ก่อนใช้ระบบ · ไม่ออกใบแจ้งหนี้และไม่นับเป็นยอดขาย</p>
        <Field label="ผู้รับบริการ" required className="md:col-span-2">{target.residentId ? <p className="cy-who">{target.residentName}</p> : <ResidentPicker by="id" value={rid} onChange={setRid} />}</Field>
        <Field label="ชื่อคอร์ส" required className="md:col-span-2"><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="เช่น กายภาพบำบัด (ครั้งละ 60 นาที)" /></Field>
        <Field label="ทั้งคอร์สกี่ครั้ง" required><input type="number" inputMode="numeric" min={1} max={500} value={total} onChange={(e) => setTotal(e.target.value)} placeholder="เช่น 15" /></Field>
        <Field label="ครั้งแรกที่จะทำในระบบ คือครั้งที่" required><input type="number" inputMode="numeric" min={1} max={500} value={next} onChange={(e) => setNext(e.target.value)} placeholder="เช่น 6" /></Field>
        <div className="md:col-span-2 cy-sum" role="status">
          {err ? <p className="is-bad">{err}</p> : t && n ? <>
            <div><span>ใช้ไปแล้ว<b>{n - 1}</b></span><span className="is-next">ครั้งต่อไป<b>{n}/{t}</b></span><span>เหลือ<b>{t - n + 1}</b></span></div>
            <i aria-hidden="true"><u style={{ width: `${((n - 1) / t) * 100}%` }} /></i>
          </> : <p>ตัวอย่าง: คอร์ส 15 ครั้ง ใช้ไปแล้ว 5 ให้ใส่ 15 และ 6 · ระบบจะเหลือ 10 ครั้ง</p>}
        </div>
      </div>
    </Modal>
  );
}
