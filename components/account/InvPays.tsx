"use client";
/** การชำระทุกครั้งของใบแจ้งหนี้ 1 ใบ (เปิดจากเมนู 2.1) · รวมยอดที่ลดด้วยใบลดหนี้ ไม่จำกัดช่วงวันที่ */
import { fmt, r2, thDate } from "@/lib/account";
import { Modal } from "@/components/ui";
import { Err, Loading, PrintHead, useAcc, useData } from "./kit";

type Row = { id: string; date: string; at: string; receipt_no: string | null; kind: string; cash: number; transfer: number; credit: number; edc: number; wht: number; amount: number; vat: number | null; transfer_account: string | null; transfer_ref: string | null; card_account: string | null; edc_account: string | null; cashier: string | null; note: string | null; jno: string | null; jid: string | null };

export function InvPays({ inv, onClose }: { inv: { id: string; doc_no: string | null; payer: string | null; net: number; paid: number; status: string }; onClose: () => void }) {
  const { c, showJournal } = useAcc();
  const { data, err } = useData<{ rows: Row[]; card: Record<string, string> }>("invpays", { c, id: inv.id });
  let paid = 0;
  const rows = (data?.rows ?? []).map((r, i) => { paid = r2(paid + r.amount); return { ...r, n: i + 1, left: Math.max(0, r2(inv.net - paid)) }; });
  const ways = (r: Row) => {
    if (r.kind === "credit") return [["ลดด้วยใบลดหนี้", r.amount, r.note ?? "", undefined]] as [string, number, string, string | undefined][];
    const edc = r.edc_account ? Math.min(r.credit, r.edc || r.credit) : r.edc || 0;
    return ([["เงินสด", r2(r.amount - r.transfer - r.credit - r.wht), "", undefined], ["โอน", r.transfer, [r.transfer_account ?? "ไม่ระบุบัญชี", r.transfer_ref && `อ้างอิง ${r.transfer_ref}`].filter(Boolean).join(" · "), undefined], ["EDC", edc, r.edc_account ?? "ไม่ระบุเครื่อง", data?.card[`${r.id}:edc`]], ["บัตรเครดิต", r2(r.credit - edc), r.card_account ?? "ไม่ระบุช่องทาง", data?.card[`${r.id}:card`]], ["ถูกหัก ณ ที่จ่าย", r.wht, "", undefined]] as [string, number, string, string | undefined][]).filter(([, a]) => Math.abs(a) > 0.004);
  };
  return (
    <Modal open wide title={`การชำระ ${inv.doc_no ?? ""}`} onClose={onClose} footer={<><button type="button" className="btn-soft" onClick={() => window.print()}>พิมพ์</button><button type="button" className="btn-soft" onClick={onClose}>ปิด</button></>}>
      <div className="ac-stack">
        <PrintHead title={`ประวัติการชำระ ${inv.doc_no ?? ""}`} />
        <div className="ac-sum"><div><span>{inv.payer}</span><b>{inv.status}</b></div><div><span>ยอดใบ</span><b>{fmt(inv.net)}</b></div><div><span>ชำระแล้ว</span><b>{fmt(inv.paid)}</b></div><div className="t"><span>คงค้าง</span><b>{fmt(Math.max(0, inv.net - inv.paid))}</b></div></div>
        <Err msg={err} />
        {!data ? <Loading /> : <div className="ac-scroll"><table className="ac-table"><thead><tr><th>ครั้งที่</th><th>วันที่รับ</th><th>ใบเสร็จ</th><th>ช่องทาง</th><th className="r">ยอดชำระ</th><th className="r">VAT</th><th className="r">คงค้างหลังชำระ</th><th>รายการบัญชี</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{r.n}</td><td style={{ whiteSpace: "nowrap" }}>{thDate(r.date)}<span className="ac-s">บันทึก {thDate(r.at)} {r.at.slice(11)}</span></td><td className="ac-mono">{r.receipt_no ?? "-"}<span className="ac-s">{r.cashier}</span></td>
            <td>{ways(r).map(([t, a, d, came]) => <div key={t}><b>{t}</b> {fmt(a)}{d && <span className="ac-s">{d}</span>}{came !== undefined && (came ? <span className="ac-tag is-ok">เงินเข้า {thDate(came)}</span> : <span className="ac-tag is-warn">รอเงินเข้า</span>)}</div>)}</td>
            <td className="r">{fmt(r.amount)}</td><td className="r">{r.vat ? fmt(r.vat) : ""}</td><td className="r">{fmt(r.left)}</td>
            <td>{r.jno ? <button type="button" className="ac-link ac-mono" onClick={() => showJournal(r.jid!)}>{r.jno}</button> : <span className="ac-muted">{r.kind === "credit" ? "ดูที่ใบลดหนี้ 2.3" : "ยังไม่ลง"}</span>}</td></tr>)}
            {!rows.length && <tr><td colSpan={8} className="ac-empty">ใบนี้ยังไม่มีการชำระ</td></tr>}</tbody></table></div>}
        <p className="ac-s no-print">สลิปและใบเสร็จฉบับพิมพ์ดูที่ KIN Care › ใบแจ้งหนี้และใบเสร็จ กดที่ใบนี้</p>
      </div>
    </Modal>
  );
}
