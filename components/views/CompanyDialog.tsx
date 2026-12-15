"use client";
import { useEffect, useState } from "react";
import { Field, Modal } from "../ui";
import type { Company } from "@/lib/companies";

/**
 * ฟอร์มเพิ่ม/แก้บริษัท (ผู้บริหาร) · หน้าบริษัทและสาขา · รหัส CO-01 ระบบรันให้ แก้ไม่ได้
 *  ชื่อเต็มของบริษัท = ชื่อที่พิมพ์บนใบแจ้งหนี้ ใบเสร็จ สัญญา ของทุกสาขาในบริษัท (เปลี่ยนชื่อ = สาขาในบริษัทเปลี่ยนตาม)
 */
export default function CompanyDialog({ value, mode, names, branchCount, onClose, onSave }: {
  value: Company | null; mode: "add" | "edit";
  /** ชื่อบริษัทอื่นที่มีแล้ว (กันชื่อซ้ำ) */
  names: string[];
  /** จำนวนสาขาในบริษัทนี้ (บอกว่าเปลี่ยนชื่อแล้วกระทบกี่สาขา) */
  branchCount: number;
  onClose: () => void; onSave: (c: Company) => Promise<void>;
}) {
  const [v, setV] = useState<Company | null>(value);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setV(value); setErr(""); setBusy(false); }, [value]);
  if (!v) return null;
  const set = (k: keyof Company, x: string) => { setV({ ...v, [k]: x }); setErr(""); };
  const renamed = mode === "edit" && value && value.name.trim() !== v.name.trim();
  const save = async () => {
    const name = v.name.trim();
    if (!name) return setErr("กรุณากรอกชื่อบริษัท");
    if (names.some((n) => n.trim() === name)) return setErr(`มีบริษัทชื่อ "${name}" อยู่แล้ว`);
    const tax = v.taxId.replace(/\D/g, "");
    if (tax && tax.length !== 13) return setErr("เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก");
    setBusy(true);
    try { await onSave({ ...v, name, short: v.short.trim(), taxId: tax, phone: v.phone.trim(), address: v.address.trim(), note: v.note.trim() }); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Modal open title={mode === "edit" ? `แก้ไขบริษัท · ${value?.id}` : "เพิ่มบริษัท"} onClose={onClose}
      footer={<>{err && <p role="alert" className="bf-err">{err}</p>}<button type="button" className="btn-soft" onClick={onClose} disabled={busy}>ยกเลิก</button><button type="button" className="btn-primary" onClick={save} disabled={busy}>{busy ? "กำลังบันทึก…" : mode === "edit" ? "บันทึก" : "เพิ่มบริษัท"}</button></>}>
      <div className="space-y-4">
        <div className="bf-2">
          <Field label="รหัสบริษัท"><p className="field-view" title="ระบบรันให้">{v.id}</p></Field>
          <Field label="ชื่อย่อ (แสดงในระบบ)"><input value={v.short} onChange={(e) => set("short", e.target.value)} placeholder="เช่น ทีทรี" /></Field>
        </div>
        <Field label="ชื่อบริษัท (ตามหนังสือรับรอง)" required><input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="เช่น บริษัท ตัวอย่าง จำกัด" autoFocus={mode === "add"} /></Field>
        <p className="bf-hint">{renamed ? `เปลี่ยนชื่อแล้ว สาขาในบริษัทนี้ ${branchCount} แห่งเปลี่ยนตาม · เอกสารที่ออกใหม่ใช้ชื่อใหม่ เอกสารเดิมไม่เปลี่ยน` : "ชื่อนี้พิมพ์บนใบแจ้งหนี้ ใบเสร็จ และสัญญาของทุกสาขาในบริษัท"}</p>
        <div className="bf-2">
          <Field label="เลขประจำตัวผู้เสียภาษี"><input inputMode="numeric" value={v.taxId} onChange={(e) => set("taxId", e.target.value)} placeholder="13 หลัก" /></Field>
          <Field label="เบอร์โทร"><input type="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        </div>
        <Field label="ที่อยู่สำนักงานใหญ่"><textarea rows={2} value={v.address} onChange={(e) => set("address", e.target.value)} /></Field>
        <Field label="หมายเหตุ"><input value={v.note} onChange={(e) => set("note", e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
