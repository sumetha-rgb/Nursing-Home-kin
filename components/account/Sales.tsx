"use client";
/** เมนู 2: ขาย / ลูกหนี้ (ข้อมูลจาก KIN Care · กดแก้ = แก้ที่เอกสารจริงของ KIN Care) */
import { useState } from "react";
import { daysBetween, fmt, thDate } from "@/lib/account";
import { Err, Head, Loading, Tools, accPost, useAcc, useData, useRange } from "./kit";
import { InvPays } from "./InvPays";
import { EditChannel, EditInvoice, RefundDone } from "./Front";

type InvRow = { id: string; doc_no: string | null; date: string; branch: string | null; payer: string | null; res: string | null; category: string; net: number; paid: number; times: number; status: string; ref_no: string | null; note: string | null; payer_address: string | null; payer_tax_id: string | null; payer_branch: string | null; jno: string | null; jid: string | null };
const Posted = ({ jno, jid }: { jno: string | null; jid: string | null }) => { const { showJournal } = useAcc(); return jno ? <button className="ac-link ac-mono" onClick={() => showJournal(jid!)}>{jno}</button> : <span className="ac-muted">ยังไม่ลง</span>; };
const KinNote = () => <p className="ac-note no-print"><b>ข้อมูลจาก KIN Care</b> · แคชเชียร์ออกใบและรับชำระใน KIN Care ระบบลงบัญชีให้เอง · กด แก้ ที่นี่ หน้าบ้านจะเปลี่ยนตามทันที</p>;

export function Invoices() {
  const { c } = useAcc();
  const [range, setRange] = useRange();
  const { data, err, reload } = useData<{ rows: InvRow[] }>("inv", { c, ...range });
  const [edit, setEdit] = useState<InvRow | null>(null);
  const [see, setSee] = useState<InvRow | null>(null);
  const rows = data?.rows ?? [];
  return (
    <div className="ac-stack">
      <Head n="2.1" title="ใบแจ้งหนี้" sub={`${rows.length} ใบ · รวม ${fmt(rows.filter((r) => r.status !== "ยกเลิก").reduce((n, r) => n + r.net, 0))} บาท`} />
      <KinNote />
      <Tools range={range} setRange={setRange} csv={() => [`ใบแจ้งหนี้-${c}`, ["วันที่", "เลขที่", "สาขา", "ผู้ชำระ", "ผู้รับบริการ", "ประเภท", "ยอดสุทธิ", "รับแล้ว", "สถานะ", "รายการบัญชี"], rows.map((r) => [thDate(r.date), r.doc_no ?? "", r.branch ?? "", r.payer ?? "", r.res ?? "", r.category, String(r.net), String(r.paid), r.status, r.jno ?? ""])]} />
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันที่</th><th>เลขที่</th><th>สาขา</th><th>ผู้ชำระ</th><th>ประเภท</th><th className="r">ยอดสุทธิ</th><th className="r">ค้างรับ</th><th>สถานะ</th><th>รายการบัญชี</th><th className="no-print" /></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className={r.status === "ยกเลิก" ? "is-off" : ""}><td>{thDate(r.date)}</td><td className="ac-mono">{r.doc_no}</td><td>{r.branch}</td><td>{r.payer}<span className="ac-s">{r.res}</span></td><td>{r.category}</td>
          <td className="r">{fmt(r.net)}</td><td className="r">{r.status === "ยกเลิก" ? "" : fmt(Math.max(0, r.net - r.paid))}</td><td>{r.times ? <button type="button" className="ac-link" title="ดูการชำระทุกครั้ง" onClick={() => setSee(r)}>{r.status}<span className="ac-s">ชำระ {r.times} ครั้ง</span></button> : r.status}</td><td><Posted jno={r.jno} jid={r.jid} /></td><td className="r no-print">{r.status !== "ยกเลิก" && <button type="button" className="ac-btn" onClick={() => setEdit(r)}>แก้</button>}</td></tr>)}
          {!rows.length && <tr><td colSpan={10} className="ac-empty">ไม่มีใบแจ้งหนี้ในช่วงนี้</td></tr>}</tbody></table>}
      {see && <InvPays inv={see} onClose={() => setSee(null)} />}
      {edit && <EditInvoice inv={edit} onClose={() => setEdit(null)} onDone={reload} />}
    </div>
  );
}

type PayRow = { id: string; date: string; receipt_no: string | null; doc_no: string | null; payer: string | null; branch: string | null; cash: number; transfer: number; credit: number; edc: number; wht: number; amount: number; kind: string; transfer_account: string | null; transfer_ref: string | null; card_account: string | null; edc_account: string | null; jno: string | null; jid: string | null };
/** เงินของใบเสร็จแยกตามช่องทาง · credit = ยอดบัตรทั้งหมด, edc = ส่วนที่รูดเครื่อง (ใบเก่าที่ไม่ได้แยก = บัตรเครดิต) */
const chan = (r: PayRow) => { const edc = r.edc_account ? Math.min(r.credit, r.edc || r.credit) : 0; return { cash: r.amount - r.transfer - r.credit - r.wht, transfer: r.transfer, edc, card: r.credit - edc, wht: r.wht, amount: r.amount }; };
export function Payments() {
  const { c } = useAcc();
  const [range, setRange] = useRange();
  const [pick, setPick] = useState("");
  const { data, err, reload } = useData<{ rows: PayRow[]; card: Record<string, string> }>("pays", { c, ...range });
  // ป้ายเงินบัตร: ว่าง = รอธนาคารโอน · วันที่ = เงินเข้าแล้ว (เมนู 5.3) · ไม่มี = เข้าธนาคารโดยตรง
  const came = (k: string) => { const v = data?.card?.[k]; return v === undefined ? null : v ? <span className="ac-tag is-ok">เงินเข้า {thDate(v)}</span> : <span className="ac-tag is-warn">รอเงินเข้า</span>; };
  const [edit, setEdit] = useState<PayRow | null>(null);
  const all = (data?.rows ?? []).filter((r) => r.kind !== "credit");
  // สรุปตามบัญชี/เครื่องที่เงินเข้า ใช้เทียบกับ statement ธนาคารและใบสรุปยอดเครื่อง EDC
  const by = new Map<string, { t: string; name: string; n: number; a: number }>();
  const parts = (r: PayRow) => { const x = chan(r); return ([["เงินสด", "เงินสด", x.cash], ["โอน", r.transfer_account ?? "ไม่ระบุบัญชี", x.transfer], ["EDC", r.edc_account ?? "ไม่ระบุเครื่อง", x.edc], ["บัตรเครดิต", r.card_account ?? "ไม่ระบุช่องทาง", x.card]] as [string, string, number][]).filter(([, , a]) => Math.abs(a) > 0.004); };
  all.forEach((r) => parts(r).forEach(([t, name, a]) => { const k = `${t}|${name}`, o = by.get(k) ?? { t, name, n: 0, a: 0 }; o.n++; o.a += a; by.set(k, o); }));
  const sums = [...by].sort(([a], [b]) => ["เงินสด", "โอน", "EDC", "บัตรเครดิต"].indexOf(a.split("|")[0]) - ["เงินสด", "โอน", "EDC", "บัตรเครดิต"].indexOf(b.split("|")[0]) || a.localeCompare(b, "th"));
  const on = by.has(pick) ? pick : "", rows = on ? all.filter((r) => parts(r).some(([t, name]) => `${t}|${name}` === on)) : all;
  const sum = (k: keyof ReturnType<typeof chan>) => rows.reduce((n, r) => n + chan(r)[k], 0);
  return (
    <div className="ac-stack">
      <Head n="2.2" title="รับชำระ / ใบเสร็จรับเงิน" sub={`${rows.length} รายการ · รับจริง ${fmt(sum("amount") - sum("wht"))} บาท`} />
      <KinNote />
      <Tools range={range} setRange={setRange} csv={() => [`รับชำระ-${c}`, ["วันที่", "เลขที่ใบเสร็จ", "ใบแจ้งหนี้", "ผู้ชำระ", "สาขา", "เงินสด", "โอน", "เข้าบัญชี", "เลขอ้างอิงโอน", "EDC", "เครื่อง EDC", "บัตรเครดิต", "ช่องทางบัตร", "หัก ณ ที่จ่าย", "ตัดหนี้", "รายการบัญชี"],
        rows.map((r) => { const x = chan(r); return [thDate(r.date), r.receipt_no ?? "", r.doc_no ?? "", r.payer ?? "", r.branch ?? "", x.cash.toFixed(2), x.transfer.toFixed(2), r.transfer_account ?? "", r.transfer_ref ?? "", x.edc.toFixed(2), r.edc_account ?? "", x.card.toFixed(2), r.card_account ?? "", x.wht.toFixed(2), x.amount.toFixed(2), r.jno ?? ""]; })]} />
      <Err msg={err} />
      {sums.length > 0 && <table className="ac-table"><thead><tr><th>ช่องทาง</th><th>เงินเข้าที่</th><th className="r">รายการ</th><th className="r">ยอดรับ</th></tr></thead>
        <tbody>{sums.map(([k, x]) => <tr key={k} className={`is-click ${k === on ? "sub" : ""}`} onClick={() => setPick(k === on ? "" : k)}><td><button type="button" className="ac-link" aria-pressed={k === on}>{x.t}</button></td><td>{x.name}</td><td className="r">{x.n}</td><td className="r">{fmt(x.a)}</td></tr>)}</tbody></table>}
      {sums.length > 0 && <p className={`ac-note ${on ? "is-print" : ""}`}>{on ? <>แสดงเฉพาะ {on.replace("|", " · ")} <button type="button" className="ac-link" onClick={() => setPick("")}>ดูทั้งหมด</button></> : "กดช่องทางเพื่อดูเฉพาะรายการนั้น · ยอดบัตรเป็นยอดก่อนหักค่าธรรมเนียมธนาคาร"}</p>}
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันที่</th><th>ใบเสร็จ</th><th>ผู้ชำระ</th><th className="r">เงินสด</th><th className="r">โอน</th><th className="r">EDC</th><th className="r">บัตรเครดิต</th><th className="r">ถูกหัก ณ ที่จ่าย</th><th className="r">ตัดหนี้</th><th>รายการบัญชี</th><th className="no-print" /></tr></thead>
        <tbody>{rows.map((r) => { const x = chan(r); return <tr key={r.id}><td>{thDate(r.date)}</td><td className="ac-mono">{r.receipt_no ?? r.doc_no}<span className="ac-s">ใบ {r.doc_no}</span></td><td>{r.payer}<span className="ac-s">{r.branch}</span></td>
          <td className="r">{x.cash ? fmt(x.cash) : ""}</td><td className="r">{x.transfer ? <>{fmt(x.transfer)}<span className="ac-s">{r.transfer_account ?? "ไม่ระบุบัญชี"}</span>{r.transfer_ref && <span className="ac-s">อ้างอิง {r.transfer_ref}</span>}</> : ""}</td>
          <td className="r">{x.edc ? <>{fmt(x.edc)}<span className="ac-s">{r.edc_account}</span>{came(`${r.id}:edc`)}</> : ""}</td><td className="r">{x.card ? <>{fmt(x.card)}<span className="ac-s">{r.card_account ?? "ไม่ระบุช่องทาง"}</span>{came(`${r.id}:card`)}</> : ""}</td>
          <td className="r">{r.wht ? fmt(r.wht) : ""}</td><td className="r">{fmt(r.amount)}</td><td><Posted jno={r.jno} jid={r.jid} /></td><td className="r no-print">{(r.transfer > 0 || r.credit > 0) && <button type="button" className="ac-btn" onClick={() => setEdit(r)}>แก้ช่องทาง</button>}</td></tr>; })}
          <tr className="tot"><td colSpan={3}>รวม</td><td className="r">{fmt(sum("cash"))}</td><td className="r">{fmt(sum("transfer"))}</td><td className="r">{fmt(sum("edc"))}</td><td className="r">{fmt(sum("card"))}</td><td className="r">{fmt(sum("wht"))}</td><td className="r">{fmt(sum("amount"))}</td><td /><td className="no-print" /></tr></tbody></table>}
      {edit && <EditChannel pay={{ ...edit, edc: chan(edit).edc, card: chan(edit).card }} onClose={() => setEdit(null)} onDone={reload} />}
    </div>
  );
}

export function CreditNotes() {
  const { c } = useAcc();
  const { data, err, reload } = useData<{ rows: InvRow[] }>("cns", { c });
  const [pay, setPay] = useState<InvRow | null>(null);
  const rows = data?.rows ?? [];
  return (
    <div className="ac-stack">
      <Head n="2.3" title="ใบลดหนี้ / คืนเงิน" help="ออกใบลดหนี้ที่เมนู 2.1 กด แก้ › ลดยอด หรือที่ KIN Care · ใบที่ต้องคืนเงินกด คืนเงินแล้ว เมื่อจ่ายจริง" />
      <KinNote />
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันที่</th><th>เลขที่</th><th>อ้างอิงใบเดิม</th><th>ผู้ชำระ</th><th className="r">ยอดลดหนี้</th><th>สถานะ</th><th>เหตุผล</th><th>รายการบัญชี</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td>{thDate(r.date)}</td><td className="ac-mono">{r.doc_no}</td><td className="ac-mono">{r.ref_no}</td><td>{r.payer}</td><td className="r">{fmt(r.net)}</td><td>{r.status}{r.status === "รอคืนเงิน" && <button type="button" className="ac-btn no-print" onClick={() => setPay(r)}>คืนเงินแล้ว</button>}</td><td className="ac-muted">{r.note}</td><td><Posted jno={r.jno} jid={r.jid} /></td></tr>)}
          {!rows.length && <tr><td colSpan={8} className="ac-empty">ยังไม่มีใบลดหนี้</td></tr>}</tbody></table>}
      {pay && <RefundDone id={pay.id} no={pay.doc_no} onClose={() => setPay(null)} onDone={reload} />}
    </div>
  );
}

export function Aging() {
  const { c } = useAcc();
  const { data, err } = useData<{ rows: InvRow[]; today: string }>("aging", { c });
  if (err) return <Err msg={err} />;
  if (!data) return <Loading />;
  const B = ["0–30 วัน", "31–60 วัน", "61–90 วัน", "เกิน 90 วัน"];
  const byPayer = new Map<string, number[]>();
  for (const r of data.rows) {
    const bal = Math.max(0, r.net - r.paid); if (bal < 0.005) continue;
    const d = daysBetween(data.today, r.date), k = d <= 30 ? 0 : d <= 60 ? 1 : d <= 90 ? 2 : 3;
    const a = byPayer.get(r.payer ?? "-") ?? [0, 0, 0, 0]; a[k] += bal; byPayer.set(r.payer ?? "-", a);
  }
  const rows = [...byPayer].sort((a, b) => b[1].reduce((n, v) => n + v, 0) - a[1].reduce((n, v) => n + v, 0));
  const col = (k: number) => rows.reduce((n, [, a]) => n + a[k], 0);
  return (
    <div className="ac-stack">
      <Head n="2.4" title="ลูกหนี้คงค้างแยกอายุหนี้" sub={`ณ วันที่ ${thDate(data.today)} · นับจากวันที่ออกใบแจ้งหนี้`} />
      <Tools csv={() => [`อายุลูกหนี้-${c}`, ["ผู้ชำระ", ...B, "รวม"], rows.map(([p, a]) => [p, ...a.map(String), String(a.reduce((n, v) => n + v, 0))])]} />
      <table className="ac-table"><thead><tr><th>ผู้ชำระ</th>{B.map((b) => <th key={b} className="r">{b}</th>)}<th className="r">รวม</th></tr></thead>
        <tbody>{rows.map(([p, a]) => <tr key={p}><td>{p}</td>{a.map((v, i) => <td key={i} className={`r ${i >= 2 && v ? "ac-bad" : ""}`}>{v ? fmt(v) : ""}</td>)}<td className="r"><b>{fmt(a.reduce((n, v) => n + v, 0))}</b></td></tr>)}
          {!rows.length && <tr><td colSpan={6} className="ac-empty">ไม่มีลูกหนี้คงค้าง</td></tr>}
          <tr className="tot"><td>รวม</td>{[0, 1, 2, 3].map((k) => <td key={k} className="r">{fmt(col(k))}</td>)}<td className="r">{fmt([0, 1, 2, 3].reduce((n, k) => n + col(k), 0))}</td></tr></tbody></table>
    </div>
  );
}

type Stat = { docs: number; docs_posted: number; pays: number; pays_posted: number; journals: number; last: string | null; startDate: string; branches: string[] };
export function SyncView() {
  const { c, toast, open } = useAcc();
  const { data, err, reload } = useData<Stat>("syncstat", { c });
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Record<string, number | string[]> | null>(null);
  const run = async () => { setBusy(true); try { const r = await accPost<Record<string, number | string[]>>("sync", { c }); setRes(r); toast(`ลงบัญชีเพิ่ม ${Number(r.inv) + Number(r.pay) + Number(r.cn) + Number(r.refund)} รายการ`); reload(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="ac-stack">
      <Head n="2.5" title="ดึงรายการจาก KIN Care" help="ระบบดึงให้เองทุกครั้งที่เปิดแอป · กดดึงตอนนี้ได้ถ้าต้องการเห็นเอกสารล่าสุดทันที"><button className="ac-btn is-pri" disabled={busy} onClick={run}>{busy ? "กำลังดึง…" : "ดึงตอนนี้"}</button></Head>
      <Err msg={err} />
      {!data ? <Loading /> : <>
        <div className="ac-kpis">
          <div className="ac-kpi"><small>ใบแจ้งหนี้ / ใบลดหนี้</small><b>{data.docs_posted} / {data.docs}</b><span>ลงบัญชีแล้ว / ทั้งหมด</span></div>
          <div className="ac-kpi"><small>รับชำระ</small><b>{data.pays_posted} / {data.pays}</b><span>ลงบัญชีแล้ว / ทั้งหมด</span></div>
          <div className="ac-kpi"><small>รายการบัญชีจาก KIN Care</small><b>{data.journals}</b><span>ล่าสุด {data.last ? new Date(data.last).toLocaleString("th-TH") : "-"}</span></div>
          <div className="ac-kpi"><small>เริ่มลงบัญชีตั้งแต่</small><b>{thDate(data.startDate)}</b><button className="ac-link" onClick={() => open("rules")}>เปลี่ยนที่ 1.4</button></div>
        </div>
        <p className="ac-note">สาขาของบริษัทนี้: {data.branches.join(" · ") || "-"} (ตามชื่อนิติบุคคลในหน้าข้อมูลสาขา)</p>
        {res && Array.isArray(res.errors) && res.errors.length > 0 && <div className="ac-err">ลงไม่ได้ {res.errors.length} เอกสาร: {res.errors.join(" · ")}</div>}
      </>}
    </div>
  );
}
