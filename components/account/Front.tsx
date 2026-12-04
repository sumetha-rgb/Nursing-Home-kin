"use client";
/** แก้เอกสาร KIN Care จากแอปบัญชี: หน้าบ้านเปลี่ยนทันที แล้วลงบัญชีให้เอง (lib/accountFront · ใบลดหนี้และคืนเงินใช้ /api/billing ตัวเดียวกับ KIN Care) */
import { ReactNode, useState } from "react";
import { fmt } from "@/lib/account";
import { Modal } from "@/components/ui";
import { accPost, useAcc } from "./kit";
import { Pick, Seg } from "./Pick";

export type FrontInv = { id: string; doc_no: string | null; payer: string | null; payer_address: string | null; payer_tax_id: string | null; payer_branch: string | null; note: string | null; net: number; paid: number; status: string };
export type FrontPay = { id: string; receipt_no: string | null; doc_no: string | null; transfer: number; transfer_account: string | null; transfer_ref: string | null; edc: number; edc_account: string | null; card: number; card_account: string | null };

async function billing(body: Record<string, unknown>) {
  const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "บันทึกไม่สำเร็จ");
  return d as { no?: string };
}
const Foot = ({ onClose, children }: { onClose: () => void; children: ReactNode }) => <><button type="button" className="btn-soft" onClick={onClose}>ปิด</button>{children}</>;

export function EditInvoice({ inv, onClose, onDone }: { inv: FrontInv; onClose: () => void; onDone: () => void }) {
  const { c, boot, toast } = useAcc();
  const open = ["ค้างชำระ", "รอตรวจสอบยอด"].includes(inv.status), canVoid = boot.me.canVoid;
  const [tab, setTab] = useState("payer");
  const [f, setF] = useState({ payer_name: inv.payer ?? "", payer_address: inv.payer_address ?? "", payer_tax_id: inv.payer_tax_id ?? "", hq: !(inv.payer_branch ?? "").startsWith("สาขาที่"), no: (inv.payer_branch ?? "").replace(/\D/g, ""), note: inv.note ?? "" });
  const [amt, setAmt] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<string>) => { if (busy) return; setBusy(true); setErr(""); try { toast(await fn()); onDone(); onClose(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const savePayer = () => run(async () => { await accPost("front_payer", { c, id: inv.id, payer_name: f.payer_name, payer_address: f.payer_address, payer_tax_id: f.payer_tax_id, payer_branch: f.hq ? "สำนักงานใหญ่" : `สาขาที่ ${f.no.padStart(5, "0")}`, note: f.note }); return `แก้ ${inv.doc_no ?? ""} แล้ว · KIN Care เปลี่ยนตาม`; });
  const cn = () => run(async () => { const r = await billing({ op: "credit_note", id: inv.id, amount: Number(amt), reason: why }); await accPost("sync", { c }); return `ออกใบลดหนี้ ${r.no ?? ""} แล้ว · ลงบัญชีให้แล้ว`; });
  const drop = () => run(async () => { await accPost("front_void", { c, id: inv.id, reason: why }); return `ยกเลิก ${inv.doc_no ?? ""} แล้ว · KIN Care และบัญชีเปลี่ยนตาม`; });
  const noPerm = !canVoid && <p className="ac-err">บัญชีผู้ใช้นี้ยังไม่มีสิทธิ์ &ldquo;ยกเลิกใบแจ้งหนี้ / ใบเสร็จ&rdquo; · ให้ผู้บริหารติ๊กที่ KIN Care › ทีมและสิทธิ์การใช้งาน</p>;
  return (
    <Modal open title={`แก้ ${inv.doc_no ?? "ใบแจ้งหนี้"}`} onClose={onClose} footer={<Foot onClose={onClose}>
      {tab === "payer" && <button type="button" className="btn-primary" disabled={busy} onClick={savePayer}>บันทึก</button>}
      {tab === "cn" && <button type="button" className="btn-primary" disabled={busy || !canVoid || !(Number(amt) > 0) || !why.trim()} onClick={cn}>ออกใบลดหนี้</button>}
      {tab === "void" && <button type="button" className="btn-primary" disabled={busy || !canVoid || !why.trim()} onClick={drop}>ยืนยันยกเลิกใบ</button>}</Foot>}>
      <div className="ac-stack">
        <Seg label="สิ่งที่ต้องการแก้" value={tab} onChange={(v) => { setTab(v); setErr(""); setWhy(""); }} options={[["payer", "ข้อมูลผู้ชำระ"], ["cn", "ลดยอด"], ...(open ? [["void", "ยกเลิกใบ"] as [string, string]] : [])]} />
        <p className="ac-note">แก้ที่เอกสารจริงของ KIN Care · หน้าบ้านเห็นทันที และเก็บในประวัติ (เมนู 1.6)</p>
        {tab === "payer" && <div className="ac-form">
          <label className="ac-field is-full"><span>ชื่อผู้ชำระ</span><input value={f.payer_name} disabled={!open} onChange={(e) => setF({ ...f, payer_name: e.target.value })} /></label>
          <label className="ac-field is-full"><span>ที่อยู่ผู้ชำระ</span><input value={f.payer_address} disabled={!open} onChange={(e) => setF({ ...f, payer_address: e.target.value })} /></label>
          {!open && <p className="ac-s is-full" style={{ gridColumn: "1/-1" }}>ใบนี้รับเงินแล้ว (ออกใบกำกับภาษีแล้ว) แก้ชื่อและที่อยู่ไม่ได้ · แก้ได้เฉพาะช่องด้านล่าง</p>}
          <label className="ac-field"><span>เลขผู้เสียภาษีผู้ชำระ (เฉพาะบริษัท)</span><input inputMode="numeric" maxLength={17} value={f.payer_tax_id} onChange={(e) => setF({ ...f, payer_tax_id: e.target.value })} /></label>
          <div className="ac-field"><span>สำนักงานของผู้ชำระ</span><Seg label="สำนักงานของผู้ชำระ" value={f.hq ? "hq" : "br"} onChange={(v) => setF({ ...f, hq: v === "hq" })} options={[["hq", "สำนักงานใหญ่"], ["br", "สาขา"]]} /></div>
          {!f.hq && <label className="ac-field"><span>เลขสาขา 5 หลัก</span><input inputMode="numeric" maxLength={5} value={f.no} onChange={(e) => setF({ ...f, no: e.target.value.replace(/\D/g, "") })} /></label>}
          <label className="ac-field is-full"><span>หมายเหตุ</span><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label></div>}
        {tab === "cn" && <>{noPerm}<div className="ac-sum"><div><span>ยอดใบ</span><b>{fmt(inv.net)}</b></div><div><span>รับแล้ว / ลดแล้ว</span><b>{fmt(inv.paid)}</b></div><div className="t"><span>ค้างรับ</span><b>{fmt(Math.max(0, inv.net - inv.paid))}</b></div></div>
          <div className="ac-form"><label className="ac-field"><span>ลดลง (บาท รวม VAT)</span><input type="number" min={0} step="0.01" value={amt} onChange={(e) => setAmt(e.target.value)} /></label><label className="ac-field"><span>เหตุผล</span><input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="เช่น คิดค่าบริการเกิน" /></label></div>
          <p className="ac-s">ใบที่ออกแล้วแก้ตัวเลขไม่ได้ ระบบจะออกใบลดหนี้อ้างอิงใบนี้ · ลดเกินยอดค้าง = ส่วนเกินต้องคืนเงินลูกค้า (เมนู 2.3)</p></>}
        {tab === "void" && <>{noPerm}<label className="ac-field"><span>เหตุผลที่ยกเลิก</span><input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="เช่น ออกผิดคน" /></label><p className="ac-s">ยกเลิกแล้วย้อนกลับไม่ได้ · เอกสารยังเก็บไว้สถานะยกเลิก และระบบกลับรายการบัญชีให้</p></>}
        {err && <p className="ac-err" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}

export function EditChannel({ pay, onClose, onDone }: { pay: FrontPay; onClose: () => void; onDone: () => void }) {
  const { c, boot, toast } = useAcc();
  const [f, setF] = useState({ transfer_account: pay.transfer_account ?? "", transfer_ref: pay.transfer_ref ?? "", edc_account: pay.edc_account ?? "", card_account: pay.card_account ?? "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const opts = (kind: string, cur: string | null) => { const l = [...new Set([...(cur ? [cur] : []), ...boot.payAccounts.filter((a) => a.kind === kind && a.active).map((a) => [a.name.trim(), (a.detail ?? "").trim()].filter(Boolean).join(" "))])]; return l.map((x) => ({ value: x, label: x })); };
  const save = async () => { if (busy) return; setBusy(true); setErr(""); try { const r = await accPost<{ note: string }>("front_channel", { c, id: pay.id, ...f }); toast(`แก้ช่องทางรับเงินแล้ว · KIN Care เปลี่ยนตาม${r.note ? ` · ย้ายบัญชี ${r.note}` : ""}`); onDone(); onClose(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <Modal open title={`แก้ช่องทางรับเงิน ${pay.receipt_no ?? pay.doc_no ?? ""}`} onClose={onClose} footer={<Foot onClose={onClose}><button type="button" className="btn-primary" disabled={busy} onClick={save}>บันทึก</button></Foot>}>
      <div className="ac-stack">
        <p className="ac-note">แก้เมื่อแคชเชียร์เลือกธนาคารหรือเครื่องผิด · ยอดเงินและภาษีไม่เปลี่ยน · หน้าบ้านเห็นทันที และย้ายเงินในบัญชีให้ตรง</p>
        <div className="ac-form">
          {pay.transfer > 0 && <><label className="ac-field"><span>โอน {fmt(pay.transfer)} เข้าบัญชี</span><Pick label="บัญชีรับโอน" value={f.transfer_account} onChange={(v) => setF({ ...f, transfer_account: v })} options={opts("transfer", pay.transfer_account)} /></label>
            <label className="ac-field"><span>เลขอ้างอิงการโอน</span><input maxLength={40} value={f.transfer_ref} onChange={(e) => setF({ ...f, transfer_ref: e.target.value })} /></label></>}
          {pay.edc > 0 && <label className="ac-field"><span>รูดบัตร {fmt(pay.edc)} ที่เครื่อง</span><Pick label="เครื่อง EDC" value={f.edc_account} onChange={(v) => setF({ ...f, edc_account: v })} options={opts("edc", pay.edc_account)} /></label>}
          {pay.card > 0 && <label className="ac-field"><span>บัตรเครดิต {fmt(pay.card)} ช่องทาง</span><Pick label="ช่องทางบัตรเครดิต" value={f.card_account} onChange={(v) => setF({ ...f, card_account: v })} options={opts("card", pay.card_account)} /></label>}
        </div>
        {err && <p className="ac-err" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}

/** บันทึกว่าคืนเงินตามใบลดหนี้แล้ว */
export function RefundDone({ id, no, onClose, onDone }: { id: string; no: string | null; onClose: () => void; onDone: () => void }) {
  const { c, boot, toast } = useAcc();
  const [m, setM] = useState("โอนเงิน");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => { if (busy) return; setBusy(true); setErr(""); try { await billing({ op: "refund_done", id, method: m }); await accPost("sync", { c }); toast(`บันทึกคืนเงิน ${no ?? ""} แล้ว · ลงบัญชีให้แล้ว`); onDone(); onClose(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <Modal open title={`บันทึกคืนเงิน ${no ?? ""}`} onClose={onClose} footer={<Foot onClose={onClose}><button type="button" className="btn-primary" disabled={busy || !boot.me.canVoid} onClick={save}>ยืนยันว่าคืนเงินแล้ว</button></Foot>}>
      <div className="ac-stack"><div className="ac-field"><span>คืนเงินโดย</span><Seg label="คืนเงินโดย" value={m} onChange={setM} options={[["โอนเงิน", "โอนเงิน"], ["เงินสด", "เงินสด"]]} /></div>
        {!boot.me.canVoid && <p className="ac-err">ต้องมีสิทธิ์ &ldquo;ยกเลิกใบแจ้งหนี้ / ใบเสร็จ&rdquo;</p>}{err && <p className="ac-err" role="alert">{err}</p>}</div>
    </Modal>
  );
}
