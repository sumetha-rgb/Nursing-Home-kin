"use client";
import { useEffect, useSyncExternalStore } from "react";

/**
 * บริษัท (นิติบุคคล) ที่สาขาสังกัด · หน้า "บริษัทและสาขา" (components/views/Admin Branches) · 15 ธ.ค. 2569
 *  เก็บใน doc_settings คีย์ companies = Company[] (ไม่ต้องสร้างตารางใหม่) · แก้ได้เฉพาะผู้บริหาร (server บังคับ)
 *  สาขาผูกกับบริษัทด้วยชื่อเต็มของบริษัท = ช่อง "นิติบุคคล" ของสาขา (legal_entity) ตามเดิม
 *  เพราะใบแจ้งหนี้ ใบเสร็จ เลขใบเสร็จ (KN/KO) และ KIN Account อ่านบริษัทจากช่องนี้อยู่แล้ว
 *  รหัส: บริษัท CO-01, CO-02 … ระบบรันให้ · สาขา = รหัสบริษัท + ลำดับ 3 หลัก เช่น CO-01-001
 */
export type Company = { id: string; name: string; short: string; taxId: string; phone: string; address: string; note: string };

let list: Company[] = [];
let saved = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
let snap = { list, saved };
const emit = () => { snap = { list, saved }; listeners.forEach((f) => f()); };

function load() {
  if (!loading) {
    loading = fetch("/api/clinic?op=doc_settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        try { const v = JSON.parse(d?.settings?.companies || "null"); list = Array.isArray(v) ? v : []; saved = Array.isArray(v); } catch { list = []; saved = false; }
        emit();
      })
      .catch(() => { loading = null; });
  }
  return loading;
}

/** บริษัทที่บันทึกไว้ · saved = เคยบันทึกแล้ว (ยังไม่เคย = หน้าเว็บสร้างรายการจากชื่อนิติบุคคลของสาขาให้ก่อน) */
export function useCompanies() {
  const s = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => snap, () => snap);
  useEffect(() => { load(); }, []);
  return s;
}

export async function saveCompanies(next: Company[]) {
  const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "doc_settings", key: "companies", value: JSON.stringify(next) }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "บันทึกบริษัทไม่สำเร็จ");
  list = next; saved = true; emit();
}

const num = (id: string) => Number(id.match(/^CO-(\d+)$/)?.[1] ?? 0);
export const nextCompanyId = (cs: Company[]) => `CO-${String(Math.max(0, ...cs.map((c) => num(c.id))) + 1).padStart(2, "0")}`;
export const blankCompany = (id: string): Company => ({ id, name: "", short: "", taxId: "", phone: "", address: "", note: "" });
/** ชื่อสั้นสำหรับแสดง: ตัด "บริษัท" และ "จำกัด" ออก */
export const coShort = (c: string) => c.replace(/^บริษัท\s*/, "").replace(/\s*จำกัด(\s*\(มหาชน\))?$/, "");
export const coLabel = (c: Company) => c.short.trim() || coShort(c.name);

/**
 * รายชื่อบริษัทที่ใช้แสดง = ที่บันทึกไว้ + ชื่อนิติบุคคลของสาขาที่ยังไม่มีในรายการ (ออกรหัสต่อท้ายให้ · ยังไม่บันทึกจนกว่าผู้บริหารกดบันทึก)
 *  ชื่อว่างหรือ "-" ไม่นับเป็นบริษัท
 */
export function mergeCompanies(stored: Company[], legals: string[]) {
  const out = [...stored];
  const names = [...new Set(legals.map((x) => x.trim()).filter((x) => x && x !== "-"))].sort((a, b) => a.localeCompare(b, "th"));
  for (const n of names) if (!out.some((c) => c.name.trim() === n)) out.push({ ...blankCompany(nextCompanyId(out)), name: n });
  return out;
}

/** รหัสสาขาที่ถูกรูปแบบของบริษัทนี้ (CO-01-001) */
export const isCodeOf = (coId: string, code: string) => new RegExp(`^${coId}-\\d{3}$`).test(code.trim());
/** รหัสสาขาถัดไปของบริษัท (นับจากรหัสที่ใช้อยู่แล้ว ไม่ใช้เลขซ้ำ) */
export function nextBranchCode(coId: string, codes: string[]) {
  const used = codes.filter((c) => isCodeOf(coId, c)).map((c) => Number(c.trim().slice(-3)));
  return `${coId}-${String(Math.max(0, ...used) + 1).padStart(3, "0")}`;
}
