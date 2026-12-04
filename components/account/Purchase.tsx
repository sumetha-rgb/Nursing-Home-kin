"use client";
/** เมนู 3–4: ผู้ขาย · ใบตั้งหนี้ (ซื้อ/ค่าใช้จ่าย) และจ่ายชำระ · เจ้าหนี้คงค้าง · คำขอเบิก */
import { useMemo, useState } from "react";
import { WHT_RATES, daysBetween, fmt, r2, thDate } from "@/lib/account";
import { Modal } from "@/components/ui";
import { DayField, AccSelect, Err, Head, LinesTable, Loading, Tools, accName, accPost, MoneyPick, moneyAccounts, useAcc, useData, useRange } from "./kit";
import { BranchPick, Pick, Seg } from "./Pick";

type Vendor = { id: string; name: string; vtype: string; tax_id: string | null; tax_branch: string | null; address: string | null; phone: string | null; bank_info: string | null; account: string | null; wht_rate: number; credit_days: number; active: boolean };
const blankVendor = (): Vendor => ({ id: "", name: "", vtype: "นิติบุคคล", tax_id: "", tax_branch: "00000", address: "", phone: "", bank_info: "", account: "", wht_rate: 0, credit_days: 30, active: true });

export function Vendors() {
  const { c, boot, toast } = useAcc();
  const { data, err, reload } = useData<{ rows: Vendor[] }>("vendors", { c });
  const [f, setF] = useState<Vendor | null>(null);
  const save = async () => { if (!f) return; try { await accPost("vendor_save", { c, ...f }); toast(`บันทึกผู้ขาย ${f.name} แล้ว`); setF(null); reload(); } catch (e) { toast((e as Error).message); } };
  const rows = data?.rows ?? [];
  return (
    <div className="ac-stack">
      <Head n="3.1" title="ผู้ขาย / เจ้าหนี้" help="ตั้งค่าบัญชีค่าใช้จ่ายและอัตราหัก ณ ที่จ่ายที่ใช้บ่อย ฟอร์มตั้งหนี้จะเติมให้เอง"><button className="ac-btn is-pri" onClick={() => setF(blankVendor())}>+ เพิ่มผู้ขาย</button></Head>
      <Tools csv={() => [`ผู้ขาย-${c}`, ["ชื่อ", "ประเภท", "เลขผู้เสียภาษี", "สาขา", "โทร", "บัญชีที่ใช้บ่อย", "หัก ณ ที่จ่าย", "เครดิต (วัน)"], rows.map((v) => [v.name, v.vtype, v.tax_id ?? "", v.tax_branch ?? "", v.phone ?? "", v.account ?? "", String(v.wht_rate), String(v.credit_days)])]} />
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>ชื่อผู้ขาย</th><th>ประเภท</th><th>เลขผู้เสียภาษี</th><th>บัญชีที่ใช้บ่อย</th><th className="r">หัก ณ ที่จ่าย</th><th className="r">เครดิต</th><th></th></tr></thead>
        <tbody>{rows.map((v) => <tr key={v.id} className={v.active ? "" : "is-off"}><td>{v.name}<span className="ac-s">{v.phone}</span></td><td>{v.vtype}</td><td className="ac-mono">{v.tax_id}</td><td>{v.account ? accName(boot.accounts, v.account) : "–"}</td><td className="r">{Number(v.wht_rate) ? `${Number(v.wht_rate)}%` : "–"}</td><td className="r">{v.credit_days} วัน</td>
          <td className="r"><button className="ac-link no-print" onClick={() => setF({ ...v, wht_rate: Number(v.wht_rate) })}>แก้ไข</button></td></tr>)}
          {!rows.length && <tr><td colSpan={7} className="ac-empty">ยังไม่มีผู้ขาย · กด เพิ่มผู้ขาย</td></tr>}</tbody></table>}
      <Modal open={!!f} title={f?.id ? `แก้ไขผู้ขาย` : "เพิ่มผู้ขาย"} onClose={() => setF(null)} wide footer={<><button className="btn-soft" onClick={() => setF(null)}>ยกเลิก</button><button className="btn-primary" onClick={save}>บันทึก</button></>}>
        {f && <div className="ac-form">
          <label className="ac-field is-full"><span>ชื่อผู้ขาย</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="ชื่อบริษัท หรือชื่อบุคคล" /></label>
          <div className="ac-field"><span>ประเภท</span><Seg label="ประเภทผู้ขาย" value={f.vtype} onChange={(v) => setF({ ...f, vtype: v })} options={[["นิติบุคคล", "นิติบุคคล"], ["บุคคลธรรมดา", "บุคคลธรรมดา"]]} /></div>
          <label className="ac-field"><span>เลขผู้เสียภาษี 13 หลัก</span><input value={f.tax_id ?? ""} inputMode="numeric" onChange={(e) => setF({ ...f, tax_id: e.target.value })} /></label>
          <label className="ac-field"><span>สาขา (00000 = สำนักงานใหญ่)</span><input value={f.tax_branch ?? ""} onChange={(e) => setF({ ...f, tax_branch: e.target.value })} /></label>
          <label className="ac-field"><span>โทรศัพท์</span><input value={f.phone ?? ""} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label className="ac-field is-full"><span>ที่อยู่ (พิมพ์ใน 50 ทวิ)</span><input value={f.address ?? ""} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
          <label className="ac-field"><span>บัญชีค่าใช้จ่ายที่ใช้บ่อย</span><AccSelect types={["X", "A"]} value={f.account ?? ""} onChange={(v) => setF({ ...f, account: v })} /></label>
          <label className="ac-field"><span>หัก ณ ที่จ่าย</span><Pick label="หัก ณ ที่จ่าย" value={String(f.wht_rate)} onChange={(v) => setF({ ...f, wht_rate: Number(v) })} options={WHT_RATES.map(([v, t]) => ({ value: String(v), label: t }))} /></label>
          <label className="ac-field"><span>เครดิต (วัน)</span><input type="number" min={0} value={f.credit_days} onChange={(e) => setF({ ...f, credit_days: Number(e.target.value) || 0 })} /></label>
          <label className="ac-field"><span>บัญชีธนาคารผู้ขาย</span><input value={f.bank_info ?? ""} onChange={(e) => setF({ ...f, bank_info: e.target.value })} placeholder="ธนาคาร เลขที่บัญชี" /></label>
          {f.id && <label className="ac-check is-full"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> ใช้งาน</label>}
        </div>}
      </Modal>
    </div>
  );
}

type Bill = { id: string; no: string; date: string; due: string; paid_date: string | null; vendor_name: string; vtype: string; ref: string | null; lines: { desc: string; account: string; amount: number }[]; sub: number; vat: number; total: number; wht: number; wht_rate: number; vat_rate: number; status: string; pv_no: string | null; pay_account: string | null; branch_name: string | null; jid: string | null; pjid: string | null; note: string | null };
type BillForm = { vendor_id: string; date: string; due: string; ref: string; branch: string; vat_rate: number; wht_rate: number; note: string; lines: { desc: string; account: string; amount: string }[] };

function DueTag({ due, today, paid }: { due: string; today: string; paid?: boolean }) {
  if (paid) return <span className="ac-tag is-ok">จ่ายแล้ว</span>;
  const d = daysBetween(due, today);
  return d < 0 ? <span className="ac-tag is-bad">เกิน {-d} วัน</span> : d <= 7 ? <span className="ac-tag is-warn">{d === 0 ? "วันนี้" : `อีก ${d} วัน`}</span> : <span className="ac-tag">{thDate(due)}</span>;
}

export function Bills({ apOnly = false }: { apOnly?: boolean }) {
  const { c, boot, toast, showJournal } = useAcc();
  const [range, setRange] = useRange();
  const { data, err, reload } = useData<{ rows: Bill[]; today: string }>(apOnly ? "apaging" : "bills", apOnly ? { c } : { c, ...range });
  const vendors = useData<{ rows: Vendor[] }>("vendors", { c });
  const [f, setF] = useState<BillForm | null>(null);
  const [pay, setPay] = useState<{ b: Bill; date: string; account: string } | null>(null);
  const [voidB, setVoidB] = useState<{ b: Bill; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = data?.rows ?? [];
  const vlist = (vendors.data?.rows ?? []).filter((v) => v.active);
  const calc = useMemo(() => { if (!f) return null; const sub = r2(f.lines.reduce((n, l) => n + (Number(l.amount) || 0), 0)), vat = r2((sub * f.vat_rate) / 100); return { sub, vat, total: r2(sub + vat), wht: r2((sub * f.wht_rate) / 100) }; }, [f]);
  const newBill = () => setF({ vendor_id: "", date: boot.today, due: boot.today, ref: "", branch: "", vat_rate: 7, wht_rate: 0, note: "", lines: [{ desc: "", account: "", amount: "" }] });
  const pickVendor = (id: string) => { const v = vlist.find((x) => x.id === id); if (!f) return; const d = new Date(f.date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + (v?.credit_days ?? 30));
    setF({ ...f, vendor_id: id, wht_rate: Number(v?.wht_rate ?? 0), due: d.toISOString().slice(0, 10), lines: f.lines.map((l) => ({ ...l, account: l.account || v?.account || "" })) }); };
  const save = async () => { if (!f || busy) return; setBusy(true); try { const r = await accPost<{ no: string; jno: string }>("bill_save", { c, ...f }); toast(`ตั้งหนี้ ${r.no} แล้ว · ลงบัญชี ${r.jno}`); setF(null); reload(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } };
  const doPay = async () => { if (!pay || busy) return; setBusy(true); try { const r = await accPost<{ jno: string }>("bill_pay", { c, id: pay.b.id, date: pay.date, account: pay.account }); toast(`จ่าย ${pay.b.no} แล้ว · ลงบัญชี ${r.jno}`); setPay(null); reload(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } };
  const doVoid = async () => { if (!voidB) return; try { await accPost("bill_void", { c, id: voidB.b.id, reason: voidB.reason }); toast(`ยกเลิก ${voidB.b.no} แล้ว · กลับรายการบัญชีให้แล้ว`); setVoidB(null); reload(); } catch (e) { toast((e as Error).message); } };
  const R = boot.rules;
  const previewLines = f && calc ? [...f.lines.filter((l) => Number(l.amount) > 0).map((l) => ({ account: l.account || "?", dr: Number(l.amount), cr: 0, memo: l.desc })), { account: R.vatIn, dr: calc.vat, cr: 0 }, { account: R.ap, dr: 0, cr: calc.total }] : [];
  const sumOpen = rows.filter((b) => b.status === "ค้างจ่าย").reduce((n, b) => n + b.total, 0);
  return (
    <div className="ac-stack">
      <Head n={apOnly ? "3.3" : "3.2"} title={apOnly ? "เจ้าหนี้คงค้าง" : "ใบตั้งหนี้ (ซื้อ / ค่าใช้จ่าย)"} sub={apOnly ? `ค้างจ่ายทั้งหมด ${fmt(sumOpen)} บาท · เรียงตามกำหนดจ่าย` : "บันทึกบิลจากผู้ขาย ระบบลงบัญชีค่าใช้จ่าย ภาษีซื้อ และเจ้าหนี้ให้ · จ่ายแล้วหัก ณ ที่จ่ายให้เอง"}>
        {!apOnly && <button className="ac-btn is-pri" onClick={newBill}>+ บันทึกตั้งหนี้</button>}
      </Head>
      <Tools range={apOnly ? undefined : range} setRange={apOnly ? undefined : setRange} csv={() => [`${apOnly ? "เจ้าหนี้คงค้าง" : "ใบตั้งหนี้"}-${c}`, ["เลขที่", "วันที่", "ผู้ขาย", "เลขที่ใบกำกับ", "ก่อนภาษี", "VAT", "รวม", "หัก ณ ที่จ่าย", "กำหนดจ่าย", "สถานะ"], rows.map((b) => [b.no, thDate(b.date), b.vendor_name, b.ref ?? "", String(b.sub), String(b.vat), String(b.total), String(b.wht), thDate(b.due), b.status])]} />
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>เลขที่</th><th>วันที่</th><th>ผู้ขาย</th><th>รายการ</th><th className="r">รวม</th><th className="r">หัก ณ ที่จ่าย</th><th>กำหนดจ่าย</th><th></th></tr></thead>
        <tbody>{[...rows].sort((a, b) => apOnly ? a.due.localeCompare(b.due) : 0).map((b) => <tr key={b.id} className={b.status === "ยกเลิก" ? "is-off" : ""}>
          <td className="ac-mono">{b.no}</td><td>{thDate(b.date)}</td><td>{b.vendor_name}<span className="ac-s">{b.vtype}{b.ref ? ` · ${b.ref}` : ""}</span></td>
          <td>{b.lines[0]?.desc}{b.lines.length > 1 && ` +${b.lines.length - 1}`}<span className="ac-s">{b.lines.map((l) => l.account).join(" · ")}</span></td>
          <td className="r">{fmt(b.total)}{b.vat > 0 && <span className="ac-s">VAT {fmt(b.vat)}</span>}</td><td className="r">{b.wht ? fmt(b.wht) : ""}{b.wht > 0 && <span className="ac-s">{b.wht_rate}%</span>}</td>
          <td>{b.status === "ยกเลิก" ? <span className="ac-tag">ยกเลิก</span> : <DueTag due={b.due} today={data.today} paid={b.status === "จ่ายแล้ว"} />}</td>
          <td className="r ac-actions">{b.jid && <button className="ac-link" onClick={() => showJournal(b.jid!)}>ตั้งหนี้</button>}{b.pjid && <button className="ac-link" onClick={() => showJournal(b.pjid!)}>จ่าย {b.pv_no}</button>}
            {b.status === "ค้างจ่าย" && <><button className="ac-link no-print" onClick={() => setVoidB({ b, reason: "" })}>ยกเลิก</button><button className="ac-btn is-pri" onClick={() => setPay({ b, date: boot.today, account: R.bank })}>จ่าย</button></>}</td></tr>)}
          {!rows.length && <tr><td colSpan={8} className="ac-empty">{apOnly ? "ไม่มีเจ้าหนี้คงค้าง" : "ยังไม่มีใบตั้งหนี้ในช่วงนี้"}</td></tr>}</tbody></table>}

      <Modal open={!!f} title="บันทึกตั้งหนี้ผู้ขาย" onClose={() => setF(null)} wide footer={<><button className="btn-soft" onClick={() => setF(null)}>ยกเลิก</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกและลงบัญชี"}</button></>}>
        {f && calc && <div className="ac-stack">
          <div className="ac-form">
            <label className="ac-field is-full"><span>ผู้ขาย</span><Pick label="ผู้ขาย" value={f.vendor_id} onChange={pickVendor} placeholder="เลือกผู้ขาย" clear="ล้างผู้ขายที่เลือก" empty="ยังไม่มีผู้ขาย เพิ่มที่เมนู 3.1" options={vlist.map((v) => ({ value: v.id, label: v.name, sub: [v.vtype, v.tax_id].filter(Boolean).join(" · ") }))} />{!vlist.length && <span className="ac-s">ยังไม่มีผู้ขาย เพิ่มที่เมนู 3.1</span>}</label>
            <label className="ac-field"><span>เลขที่ใบกำกับ / บิลของผู้ขาย</span><input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></label>
            <label className="ac-field"><span>สาขาที่ใช้</span><BranchPick value={f.branch} onChange={(v) => setF({ ...f, branch: v })} branches={boot.branches} /></label>
            <label className="ac-field"><span>วันที่เอกสาร</span><DayField value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
            <label className="ac-field"><span>กำหนดจ่าย</span><DayField value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
          </div>
          <table className="ac-table is-form is-lines"><thead><tr><th>รายการ</th><th>บัญชี</th><th className="r">จำนวนเงิน (ก่อน VAT)</th><th /></tr></thead>
            <tbody>{f.lines.map((l, i) => <tr key={i}><td data-l="รายการ"><input aria-label="รายการ" value={l.desc} onChange={(e) => setF({ ...f, lines: f.lines.map((x, k) => k === i ? { ...x, desc: e.target.value } : x) })} /></td>
              <td data-l="บัญชี"><AccSelect types={["X", "A"]} value={l.account} onChange={(v) => setF({ ...f, lines: f.lines.map((x, k) => k === i ? { ...x, account: v } : x) })} /></td>
              <td data-l="จำนวนเงิน (ก่อน VAT)"><input aria-label="จำนวนเงิน" type="number" min={0} step="0.01" className="r" value={l.amount} onChange={(e) => setF({ ...f, lines: f.lines.map((x, k) => k === i ? { ...x, amount: e.target.value } : x) })} /></td>
              <td><button className="ac-link no-print" disabled={f.lines.length < 2} onClick={() => setF({ ...f, lines: f.lines.filter((_, k) => k !== i) })}>ลบ</button></td></tr>)}</tbody></table>
          <button className="ac-btn" style={{ justifySelf: "start" }} onClick={() => setF({ ...f, lines: [...f.lines, { desc: "", account: f.lines[0]?.account ?? "", amount: "" }] })}>+ เพิ่มรายการ</button>
          <div className="ac-form">
            <div className="ac-field"><span>ภาษีมูลค่าเพิ่ม (7% ขอคืนภาษีซื้อได้)</span><Seg label="ภาษีมูลค่าเพิ่ม" value={String(f.vat_rate)} onChange={(v) => setF({ ...f, vat_rate: Number(v) })} options={[["7", "VAT 7%"], ["0", "ไม่มี VAT"]]} /></div>
            <label className="ac-field"><span>หัก ณ ที่จ่าย (ตอนจ่าย)</span><Pick label="หัก ณ ที่จ่าย" value={String(f.wht_rate)} onChange={(v) => setF({ ...f, wht_rate: Number(v) })} options={WHT_RATES.map(([v, t]) => ({ value: String(v), label: t }))} /></label>
          </div>
          <div className="ac-sum"><div><span>ก่อนภาษี</span><b>{fmt(calc.sub)}</b></div><div><span>VAT</span><b>{fmt(calc.vat)}</b></div><div className="t"><span>ยอดตั้งหนี้</span><b>{fmt(calc.total)}</b></div>{calc.wht > 0 && <div><span>ตอนจ่ายหัก ณ ที่จ่าย {f.wht_rate}% · จ่ายจริง</span><b>{fmt(calc.total - calc.wht)}</b></div>}</div>
          <div className="ac-je"><p>รายการบัญชีที่จะลง</p><LinesTable lines={previewLines} accs={boot.accounts} /></div>
        </div>}
      </Modal>
      <Modal open={!!pay} title={`จ่ายชำระ ${pay?.b.no ?? ""}`} onClose={() => setPay(null)} footer={<><button className="btn-soft" onClick={() => setPay(null)}>ยกเลิก</button><button className="btn-primary" disabled={busy} onClick={doPay}>ยืนยันจ่ายและลงบัญชี</button></>}>
        {pay && <div className="ac-stack">
          <div className="ac-sum"><div><span>ผู้ขาย</span><b>{pay.b.vendor_name}</b></div><div><span>ยอดตั้งหนี้</span><b>{fmt(pay.b.total)}</b></div>{pay.b.wht > 0 && <div><span>หัก ณ ที่จ่าย {pay.b.wht_rate}% ({pay.b.vtype === "บุคคลธรรมดา" ? "ภ.ง.ด.3" : "ภ.ง.ด.53"})</span><b>{fmt(pay.b.wht)}</b></div>}<div className="t"><span>จ่ายจริง</span><b>{fmt(pay.b.total - pay.b.wht)}</b></div></div>
          <div className="ac-form"><label className="ac-field"><span>วันที่จ่าย</span><DayField value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></label>
            <label className="ac-field"><span>จ่ายจาก</span><MoneyPick label="จ่ายจาก" value={pay.account} onChange={(v) => setPay({ ...pay, account: v })} /></label></div>
          <div className="ac-je"><p>รายการบัญชีที่จะลง</p><LinesTable accs={boot.accounts} lines={[{ account: R.ap, dr: pay.b.total, cr: 0 }, { account: pay.account, dr: 0, cr: r2(pay.b.total - pay.b.wht) }, { account: R.whtPay, dr: 0, cr: pay.b.wht }]} /></div>
        </div>}
      </Modal>
      <Modal open={!!voidB} title={`ยกเลิก ${voidB?.b.no ?? ""}`} onClose={() => setVoidB(null)} footer={<><button className="btn-soft" onClick={() => setVoidB(null)}>ไม่ยกเลิก</button><button className="btn-primary" disabled={!voidB?.reason.trim()} onClick={doVoid}>ยืนยันยกเลิก</button></>}>
        {voidB && <label className="ac-field"><span>เหตุผล (ระบบกลับรายการบัญชีให้)</span><input value={voidB.reason} onChange={(e) => setVoidB({ ...voidB, reason: e.target.value })} autoFocus /></label>}
      </Modal>
    </div>
  );
}

type Req = { id: string; no: string; date: string; branch_name: string | null; by_name: string; descr: string; account: string; amount: number; status: string; approver: string | null; reason: string | null; paid_date: string | null; pay_account: string | null; jid: string | null };
export function Requests() {
  const { c, boot, toast, showJournal } = useAcc();
  const { data, err, reload } = useData<{ rows: Req[]; limit: number }>("reqs", { c });
  const [tab, setTab] = useState("รออนุมัติ");
  const [f, setF] = useState<{ date: string; by_name: string; branch: string; descr: string; account: string; amount: string } | null>(null);
  const [no, setNo] = useState<{ r: Req; reason: string } | null>(null);
  const [pay, setPay] = useState<{ r: Req; date: string; account: string } | null>(null);
  const rows = data?.rows ?? [];
  const act = async (op: string, body: Record<string, unknown>, ok: string) => { try { await accPost(op, { c, ...body }); toast(ok); reload(); return true; } catch (e) { toast((e as Error).message); return false; } };
  const ST = ["รออนุมัติ", "อนุมัติแล้ว", "จ่ายแล้ว", "ไม่อนุมัติ"];
  return (
    <div className="ac-stack">
      <Head n="4.1" title="คำขอเบิกเงิน" help={`ขั้นตอน: ขอเบิก → อนุมัติ → จ่ายเงิน → ลงบัญชีอัตโนมัติ · เกิน ${fmt(data?.limit ?? boot.rules.approveLimit)} บาท ต้องผู้บริหารอนุมัติ`}>
        <button className="ac-btn is-pri" onClick={() => setF({ date: boot.today, by_name: boot.me.name, branch: "", descr: "", account: "", amount: "" })}>+ บันทึกคำขอเบิก</button>
      </Head>
      <div className="ac-chips no-print">{ST.map((s) => <button key={s} className={tab === s ? "is-on" : ""} onClick={() => setTab(s)}>{s} <i>{rows.filter((r) => r.status === s).length}</i></button>)}</div>
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>เลขที่</th><th>วันที่</th><th>ผู้ขอ</th><th>รายการ</th><th>บัญชี</th><th className="r">จำนวนเงิน</th><th>ผล</th><th></th></tr></thead>
        <tbody>{rows.filter((r) => r.status === tab).map((r) => <tr key={r.id}><td className="ac-mono">{r.no}</td><td>{thDate(r.date)}</td><td>{r.by_name}<span className="ac-s">{r.branch_name ?? "ส่วนกลาง"}</span></td><td>{r.descr}</td><td>{accName(boot.accounts, r.account)}</td><td className="r">{fmt(r.amount)}</td>
          <td className="ac-muted">{r.approver ? `${r.status === "ไม่อนุมัติ" ? "ไม่อนุมัติ" : "อนุมัติ"}โดย ${r.approver}` : ""}{r.reason ? ` · ${r.reason}` : ""}{r.paid_date ? ` · จ่าย ${thDate(r.paid_date)}` : ""}</td>
          <td className="r ac-actions">{r.status === "รออนุมัติ" && <><button className="ac-link no-print" onClick={() => setNo({ r, reason: "" })}>ไม่อนุมัติ</button><button className="ac-btn is-good" onClick={() => act("req_decide", { id: r.id, ok: true }, `อนุมัติ ${r.no} แล้ว`)}>อนุมัติ</button></>}
            {r.status === "อนุมัติแล้ว" && <button className="ac-btn is-pri" onClick={() => setPay({ r, date: boot.today, account: "1111" })}>จ่ายเงิน</button>}
            {r.jid && <button className="ac-link" onClick={() => showJournal(r.jid!)}>รายการบัญชี</button>}</td></tr>)}
          {!rows.some((r) => r.status === tab) && <tr><td colSpan={8} className="ac-empty">ไม่มีคำขอสถานะ "{tab}"</td></tr>}</tbody></table>}
      <p className="ac-note">ขั้นต่อไป: ให้พนักงานส่งคำขอเบิกพร้อมรูปใบเสร็จจาก KinApp และผู้จัดการสาขาอนุมัติในมือถือ</p>
      <Modal open={!!f} title="บันทึกคำขอเบิก" onClose={() => setF(null)} footer={<><button className="btn-soft" onClick={() => setF(null)}>ยกเลิก</button><button className="btn-primary" onClick={async () => { if (f && await act("req_save", { ...f, amount: Number(f.amount) }, "บันทึกคำขอเบิกแล้ว")) setF(null); }}>บันทึก</button></>}>
        {f && <div className="ac-form">
          <label className="ac-field"><span>วันที่</span><DayField value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="ac-field"><span>ผู้ขอ</span><input value={f.by_name} onChange={(e) => setF({ ...f, by_name: e.target.value })} /></label>
          <label className="ac-field is-full"><span>รายการ</span><input value={f.descr} onChange={(e) => setF({ ...f, descr: e.target.value })} placeholder="เช่น ซื้อน้ำยาทำความสะอาด" /></label>
          <label className="ac-field"><span>บัญชีค่าใช้จ่าย</span><AccSelect types={["X", "A"]} value={f.account} onChange={(v) => setF({ ...f, account: v })} /></label>
          <label className="ac-field"><span>จำนวนเงิน</span><input type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          <label className="ac-field is-full"><span>สาขา</span><BranchPick value={f.branch} onChange={(v) => setF({ ...f, branch: v })} branches={boot.branches} /></label>
        </div>}
      </Modal>
      <Modal open={!!no} title={`ไม่อนุมัติ ${no?.r.no ?? ""}`} onClose={() => setNo(null)} footer={<><button className="btn-soft" onClick={() => setNo(null)}>ยกเลิก</button><button className="btn-primary" disabled={!no?.reason.trim()} onClick={async () => { if (no && await act("req_decide", { id: no.r.id, ok: false, reason: no.reason }, `ไม่อนุมัติ ${no.r.no}`)) setNo(null); }}>ยืนยัน</button></>}>
        {no && <label className="ac-field"><span>เหตุผล</span><input value={no.reason} onChange={(e) => setNo({ ...no, reason: e.target.value })} autoFocus /></label>}
      </Modal>
      <Modal open={!!pay} title={`จ่ายคำขอ ${pay?.r.no ?? ""}`} onClose={() => setPay(null)} footer={<><button className="btn-soft" onClick={() => setPay(null)}>ยกเลิก</button><button className="btn-primary" onClick={async () => { if (pay && await act("req_pay", { id: pay.r.id, date: pay.date, account: pay.account }, `จ่าย ${pay.r.no} แล้ว`)) setPay(null); }}>ยืนยันจ่ายและลงบัญชี</button></>}>
        {pay && <div className="ac-stack"><div className="ac-form"><label className="ac-field"><span>วันที่จ่าย</span><DayField value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></label>
          <label className="ac-field"><span>จ่ายจาก</span><MoneyPick label="จ่ายจาก" value={pay.account} onChange={(v) => setPay({ ...pay, account: v })} /></label></div>
          <div className="ac-je"><p>รายการบัญชีที่จะลง</p><LinesTable accs={boot.accounts} lines={[{ account: pay.r.account, dr: pay.r.amount, cr: 0 }, { account: pay.account, dr: 0, cr: pay.r.amount }]} /></div></div>}
      </Modal>
    </div>
  );
}
