"use client";
/** เมนู 1.6 ประวัติการแก้ไขของแอปบัญชี (ตาราง audit_logs เดียวกับ KIN Care › บันทึกการใช้งานระบบ) */
import { useState } from "react";
import { REV_CATS, RULE_LABEL, thDate } from "@/lib/account";
import { ACTION_LABEL, FIELD_LABEL } from "@/lib/auditLabels";
import { ROLE_INFO, Role } from "@/lib/roles";
import { Err, Head, Loading, Tools, useAcc, useData } from "./kit";
import { Pick } from "./Pick";

type Row = { id: string; at: string; who: string | null; role: string | null; area: string; action: string; summary: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null };
const LB: Record<string, string> = { taxId: "เลขผู้เสียภาษี", branchNo: "เลขสาขา", place: "ชื่อสถานประกอบการ", building: "อาคาร", village: "หมู่บ้าน", no: "เลขที่", moo: "หมู่ที่", soi: "ตรอก/ซอย", yaek: "แยก", road: "ถนน", tambon: "ตำบล/แขวง", amphoe: "อำเภอ/เขต", province: "จังหวัด", zip: "รหัสไปรษณีย์", signer: "ผู้ลงนาม", position: "ตำแหน่งผู้ลงนาม", vatMode: "การยื่น ภ.พ.30",
  vtype: "ประเภทผู้ขาย", tax_id: "เลขผู้เสียภาษี", tax_branch: "สาขาผู้ขาย", bank_info: "บัญชีธนาคาร", account: "บัญชี", wht_rate: "หัก ณ ที่จ่าย (%)", credit_days: "เครดิต (วัน)", active: "เปิดใช้", code: "รหัส", type: "หมวด", acquire_date: "วันที่ได้มา", cost: "ราคาทุน", salvage: "ราคาซาก", life_months: "อายุ (เดือน)", startDate: "เริ่มลงบัญชีตั้งแต่", approveLimit: "วงเงินอนุมัติเบิก" };
const label = (k: string) => RULE_LABEL.find(([x]) => x === k)?.[1] ?? (k.startsWith("rev.") ? `รายได้ ${REV_CATS.find(([x]) => x === k.slice(4))?.[1] ?? k.slice(4)}` : k.startsWith("payMap.") ? `จับคู่ ${k.slice(7)}` : LB[k] ?? FIELD_LABEL[k] ?? k);
const val = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? thDate(v) : v === true ? "ใช่" : v === false ? "ไม่ใช่" : v === null || v === undefined || v === "" ? "(ว่าง)" : String(v));
const clean = (s: string | null) => (s ?? "").replace(/^\[(KN|KO|-)\] /, "").replace(/ · แก้จากแอปบัญชี$/, "");

export function HistoryView({ params }: { params?: Record<string, string> }) {
  const { c, boot } = useAcc();
  // เปิดมาเห็น 30 วันล่าสุด (วันที่ทำรายการ ไม่ใช่งวดบัญชี)
  const [range, setRange] = useState({ from: new Date(Date.parse(boot.today) - 30 * 864e5).toISOString().slice(0, 10), to: boot.today });
  const [q, setQ] = useState(params?.q ?? "");
  const [kind, setKind] = useState("");
  const { data, err } = useData<{ rows: Row[] }>("history", { c, ...range, q });
  const rows = (data?.rows ?? []).filter((r) => !kind || (kind === "front" ? r.area === "invoices" : kind === "diff" ? Object.keys(r.after ?? {}).length > 0 : r.action === kind));
  const diff = (r: Row) => Object.keys(r.after ?? {}).map((k) => [label(k), val(r.before?.[k]), val(r.after?.[k])]);
  return (
    <div className="ac-stack">
      <Head n="1.6" title="ประวัติการแก้ไข" sub={`${rows.length} รายการ`} help="ใครแก้อะไร ค่าเดิมและค่าใหม่ · ลบหรือแก้ประวัติไม่ได้ · วันที่คือวันที่ทำรายการ" />
      <Tools range={range} setRange={setRange} csv={() => [`ประวัติบัญชี-${c}`, ["วันเวลา", "ผู้ทำ", "ตำแหน่ง", "แก้ที่", "การกระทำ", "รายการ", "ช่องที่เปลี่ยน"], rows.map((r) => [`${thDate(r.at)} ${r.at.slice(11)}`, r.who ?? "", r.role ?? "", r.area === "invoices" ? "เอกสาร KIN Care" : "บัญชี", ACTION_LABEL[r.action] ?? r.action, clean(r.summary), diff(r).map(([k, a, b]) => `${k}: ${a} → ${b}`).join(" | ")])]}>
        <span className="ac-sep" /><Pick label="แสดง" width={240} value={kind} onChange={setKind} options={[{ value: "", label: "ทุกอย่าง" }, { value: "front", label: "แก้เอกสาร KIN Care" }, { value: "diff", label: "มีค่าเดิม → ค่าใหม่" }, { value: "create", label: "เพิ่ม" }, { value: "update", label: "แก้ไข" }, { value: "delete", label: "ลบ" }, { value: "sync", label: "ดึงจาก KIN Care" }]} />
        <input className="ac-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาเลขที่เอกสาร หรือชื่อคนแก้" aria-label="ค้นหาประวัติ" />
      </Tools>
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันเวลา</th><th>ผู้ทำ</th><th>รายการ</th><th>ค่าเดิม → ค่าใหม่</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td style={{ whiteSpace: "nowrap" }}>{thDate(r.at)}<span className="ac-s">{r.at.slice(11)} น.</span></td><td>{r.who ?? "ระบบ"}<span className="ac-s">{ROLE_INFO[r.role as Role]?.th ?? r.role}</span></td>
          <td><span className={`ac-tag ${r.area === "invoices" ? "is-bill" : r.action === "delete" ? "is-bad" : ""}`}>{r.area === "invoices" ? "เอกสาร KIN Care" : ACTION_LABEL[r.action] ?? r.action}</span> {clean(r.summary)}</td>
          <td>{diff(r).filter(([, , b]) => r.action !== "create" || b !== "(ว่าง)").map(([k, a, b], i) => <div key={i}><span className="ac-muted">{k}:</span> {r.action !== "create" && <><s className="ac-muted">{a}</s> → </>}<b>{b}</b></div>)}</td></tr>)}
          {!rows.length && <tr><td colSpan={4} className="ac-empty">ไม่มีประวัติในช่วงวันที่นี้</td></tr>}</tbody></table>}
      {data?.rows.length === 500 && <p className="ac-note">แสดง 500 รายการล่าสุด · เลือกช่วงวันที่ให้แคบลงเพื่อดูที่เหลือ</p>}
    </div>
  );
}
