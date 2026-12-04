"use client";
/** เมนู 5.3 รับเงินจากบัตร: ติ๊กรายการที่ธนาคารโอนมา ใส่ยอดที่เข้าจริง ระบบคิดค่าธรรมเนียมและลงบัญชีให้ (lib/accountCard) */
import { useEffect, useMemo, useState } from "react";
import { fmt, r2, thDate } from "@/lib/account";
import type { CardItem, CardSet } from "@/lib/accountCard";
import { DayField, Err, Head, LinesTable, Loading, MoneyPick, Tools, accPost, moneyAccounts, useAcc, useData } from "./kit";
import { Pick, Seg } from "./Pick";

const VK = "kin-acc-cardv"; // ธนาคารผู้ออกใบกำกับและบัญชีที่ใช้ล่าสุดของแต่ละช่องทาง (จำในเครื่องนี้)
const memo = (): Record<string, { v?: string; a?: string }> => { try { return JSON.parse(localStorage.getItem(VK) || "{}") ?? {}; } catch { return {}; } };

export function CardMoney() {
  const { c, boot, toast, showJournal, open } = useAcc();
  const { data, err, reload } = useData<{ wait: CardItem[]; sets: CardSet[]; vendors: { id: string; name: string; tax_id: string | null }[] }>("card", { c });
  const wait = useMemo(() => data?.wait ?? [], [data]), sets = data?.sets ?? [];
  const chans = [...new Set([...wait.map((x) => x.channel), ...sets.map((x) => x.channel)])];
  const [ch, setCh] = useState(""), cur = chans.includes(ch) ? ch : chans.find((x) => wait.some((w) => w.channel === x)) ?? chans[0] ?? "";
  const [on, setOn] = useState<string[]>([]);
  const [f, setF] = useState({ date: boot.today, account: boot.rules.bank, bank: "", fee: "", vat: "", inv: "", vendor: "", has: true });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const list = wait.filter((x) => x.channel === cur), sel = list.filter((x) => on.includes(x.key)), gross = r2(sel.reduce((n, x) => n + x.amount, 0));
  const last = sets.find((x) => x.channel === cur && x.gross > 0), rate = last ? (last.fee + last.vat) / last.gross : 0;
  useEffect(() => { const m = memo()[`${c}:${cur}`]; setOn([]); setMsg(""); setF((x) => ({ ...x, bank: "", fee: "", vat: "", inv: "", vendor: m?.v ?? "", account: m?.a ?? boot.rules.bank })); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [cur, c]);
  /** แบ่งส่วนต่างเป็นค่าธรรมเนียมและ VAT 7% · ยังไม่มีใบกำกับ = เป็นค่าธรรมเนียมทั้งหมด */
  const split = (g: number, bank: string, has: boolean) => { const d = r2(g - (Number(bank) || 0)); if (!bank || d < 0) return { fee: "", vat: "" }; const fee = has ? r2(d / 1.07) : d; return { fee: fee.toFixed(2), vat: r2(d - fee).toFixed(2) }; };
  const choose = (keys: string[]) => { setMsg(""); setOn(keys); const g = r2(list.filter((x) => keys.includes(x.key)).reduce((n, x) => n + x.amount, 0)), bank = g && rate ? r2(g * (1 - rate)).toFixed(2) : ""; setF((x) => ({ ...x, bank, ...split(g, bank, x.has) })); };
  const bank = r2(Number(f.bank) || 0), fee = r2(Number(f.fee) || 0), vat = r2(Number(f.vat) || 0), diff = r2(gross - bank), off = r2(diff - fee - vat);
  const why = !sel.length ? "ติ๊กรายการที่ธนาคารโอนมาในรอบนี้" : !f.bank ? "ใส่ยอดที่เข้าธนาคารจริง" : diff < 0 ? `ธนาคารโอนเกินยอดรูด ${fmt(-diff)} ตรวจว่าติ๊กรายการครบหรือยัง` : Math.abs(off) > 0.005 ? `ค่าธรรมเนียมกับ VAT ไม่เท่ากับส่วนต่าง ต่างกัน ${fmt(Math.abs(off))}` : !f.account || f.account === boot.rules.card ? "เลือกบัญชีธนาคารที่เงินเข้า" : vat > 0 && !f.vendor ? "เลือกธนาคารผู้ออกใบกำกับ" : vat > 0 && !f.inv.trim() ? "ใส่เลขที่ใบกำกับภาษีของธนาคาร" : "";
  const bad = !!why && !!sel.length && !!f.bank;
  const save = async () => {
    if (why || busy) return; setBusy(true); setMsg("");
    try {
      const r = await accPost<{ id: string; no: string }>("card_save", { c, items: on, date: f.date, account: f.account, bank, fee, vat, hasInv: f.has, inv: f.has ? f.inv : "", vendor_id: f.vendor });
      try { localStorage.setItem(VK, JSON.stringify({ ...memo(), [`${c}:${cur}`]: { v: f.vendor, a: f.account } })); } catch { /* ไม่มีที่เก็บ */ }
      toast(`บันทึกเงินเข้าแล้ว · ${r.no}`); setCh(cur); setOn([]); setF((x) => ({ ...x, bank: "", fee: "", vat: "", inv: "" })); reload();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const total = r2(wait.reduce((n, x) => n + x.amount, 0));
  return (
    <div className="ac-stack">
      <Head n="5.3" title="รับเงินจากบัตร" sub={`รอธนาคารโอน ${wait.length} รายการ · ${fmt(total)} บาท · ยอดรูดก่อนหักค่าธรรมเนียม`} />
      <Tools csv={() => [`ยอดบัตรรอเงินเข้า-${c}`, ["วันที่รูด", "ใบเสร็จ", "ใบแจ้งหนี้", "ผู้ชำระ", "สาขา", "ช่องทาง", "ยอดรูด"], wait.map((x) => [thDate(x.date), x.no, x.inv ?? "", x.payer ?? "", x.branch, x.channel, x.amount.toFixed(2)])]} />
      <Err msg={err} />
      {!data ? <Loading /> : !chans.length ? <p className="ac-empty">ยังไม่มียอดรับด้วยบัตร · เมื่อแคชเชียร์รับบัตรใน KIN Care รายการจะขึ้นที่นี่</p> : <>
        <div className="ac-chips no-print">{chans.map((x) => <button key={x} type="button" aria-pressed={x === cur} className={x === cur ? "is-on" : ""} onClick={() => setCh(x)}>{x} <i>{fmt(wait.filter((w) => w.channel === x).reduce((n, w) => n + w.amount, 0))}</i></button>)}</div>
        <p className="ac-span">ช่องทาง {cur}</p>
        <table className="ac-table"><thead><tr><th>{list.length > 0 && <input type="checkbox" aria-label="เลือกทั้งหมด" checked={sel.length === list.length} onChange={() => choose(sel.length === list.length ? [] : list.map((x) => x.key))} />}</th><th>วันที่รูด</th><th>ใบเสร็จ</th><th>ผู้ชำระ</th><th className="r">ยอดรูด</th></tr></thead>
          <tbody>{list.map((x) => { const is = on.includes(x.key), flip = () => choose(is ? on.filter((k) => k !== x.key) : [...on, x.key]); return <tr key={x.key} className={`is-click ${is ? "is-sel" : ""}`} onClick={flip}><td><input type="checkbox" aria-label={`เลือก ${x.no}`} checked={is} onClick={(e) => e.stopPropagation()} onChange={flip} /></td><td>{thDate(x.date)}</td><td className="ac-mono">{x.no}<span className="ac-s">ใบ {x.inv}</span></td><td>{x.payer}<span className="ac-s">{x.branch}</span></td><td className="r">{fmt(x.amount)}</td></tr>; })}
            <tr className="tot"><td colSpan={4}><span className="no-print">{list.length ? `เลือก ${sel.length} จาก ${list.length} รายการ` : "ไม่มียอดรอเงินเข้าของช่องทางนี้"}</span><span className="ac-pr">รวมรอเงินเข้า {list.length} รายการ</span></td><td className="r"><span className="no-print">{fmt(gross)}</span><span className="ac-pr">{fmt(list.reduce((n, x) => n + x.amount, 0))}</span></td></tr></tbody></table>
        {list.length > 0 && <div className="ac-card ac-stack no-print">
          <div className="ac-form is-4">
            <label className="ac-field"><span>วันที่เงินเข้า</span><DayField max={boot.today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
            <label className="ac-field"><span>เข้าบัญชี</span><MoneyPick label="บัญชีธนาคารที่เงินเข้า" value={f.account} onChange={(v) => setF({ ...f, account: v })} /></label>
            <label className="ac-field"><span>เงินเข้าธนาคารจริง</span><input type="number" min={0} step="0.01" value={f.bank} onChange={(e) => setF({ ...f, bank: e.target.value, ...split(gross, e.target.value, f.has) })} /></label>
            <label className="ac-field"><span>ส่วนต่างที่ธนาคารหัก</span><input readOnly value={f.bank ? fmt(diff) : ""} /></label>
            <div className="ac-field"><span>ใบกำกับภาษีของธนาคาร</span><Seg label="ใบกำกับภาษีของธนาคาร" value={f.has ? "y" : "n"} onChange={(v) => setF({ ...f, has: v === "y", ...split(gross, f.bank, v === "y") })} options={[["y", "มีแล้ว"], ["n", "ยังไม่มี"]]} /></div>
            <label className="ac-field"><span>ค่าธรรมเนียม</span><input type="number" min={0} step="0.01" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} /></label>
            {f.has && <><label className="ac-field"><span>VAT ค่าธรรมเนียม</span><input type="number" min={0} step="0.01" value={f.vat} onChange={(e) => setF({ ...f, vat: e.target.value })} /></label>
              <label className="ac-field"><span>เลขที่ใบกำกับ</span><input maxLength={40} value={f.inv} onChange={(e) => setF({ ...f, inv: e.target.value })} /></label>
              <label className="ac-field"><span>ธนาคารผู้ออกใบกำกับ</span><Pick label="ธนาคารผู้ออกใบกำกับ" width={300} value={f.vendor} onChange={(v) => setF({ ...f, vendor: v })} placeholder="เลือกจากผู้ขาย" empty="ยังไม่มีผู้ขาย เพิ่มธนาคารที่เมนู 3.1" options={(data.vendors ?? []).map((v) => ({ value: v.id, label: v.name, sub: v.tax_id ?? "ยังไม่มีเลขผู้เสียภาษี" }))} /></label></>}
          </div>
          <p className="ac-s">{f.has ? "VAT ไปอยู่ในรายงานภาษีซื้อ 8.2 และ ภ.พ.30 ของเดือนที่เงินเข้า" : "ยังไม่มีใบกำกับ ขอคืน VAT ไม่ได้ จึงลงเป็นค่าธรรมเนียมทั้งหมด · ได้ใบกำกับแล้วกลับรายการและบันทึกใหม่ได้"}{rate > 0 && ` · ประมาณยอดเข้าให้จากครั้งก่อน (ธนาคารหัก ${(rate * 100).toFixed(2)}%) แก้ให้ตรงกับที่เข้าจริง`}{f.has && !data.vendors.length && <> · <button type="button" className="ac-link" onClick={() => open("vendors")}>เพิ่มธนาคารที่เมนู 3.1</button></>}</p>
          {sel.length > 0 && bank > 0 && <div className="ac-je"><p>รายการบัญชีที่จะลง</p><LinesTable accs={boot.accounts} lines={[{ account: f.account, dr: bank, cr: 0 }, { account: boot.rules.cardFee, dr: fee, cr: 0 }, { account: boot.rules.vatIn, dr: vat, cr: 0 }, { account: boot.rules.card, dr: 0, cr: gross }].filter((l) => l.dr || l.cr)} /></div>}
          {msg && <p className="ac-err" role="alert">{msg}</p>}
          <div className="ac-row"><span className={bad ? "ac-bad" : why ? "ac-muted" : "ac-ok"} role="status">{why || "เดบิตเท่ากับเครดิต พร้อมบันทึก"}</span><span className="ac-grow" /><button type="button" className="ac-btn is-pri" disabled={!!why || busy} onClick={save}>บันทึกเงินเข้า</button></div>
        </div>}
        <h3 style={{ margin: 0, fontSize: 14.5 }}>เงินเข้าแล้ว</h3>
        <table className="ac-table"><thead><tr><th>วันที่เงินเข้า</th><th>ช่องทาง</th><th>เข้าบัญชี</th><th className="r">ยอดรูด</th><th className="r">ค่าธรรมเนียม</th><th className="r">VAT</th><th className="r">เข้าธนาคาร</th><th>รายการบัญชี</th></tr></thead>
          <tbody>{sets.filter((x) => x.channel === cur).map((x) => <tr key={x.id}><td>{thDate(x.date)}<span className="ac-s">{x.by}</span></td><td>{x.channel}<span className="ac-s">{x.items.length} รายการ{x.inv ? ` · ใบกำกับ ${x.inv}` : ""}</span></td><td className="ac-mono">{moneyAccounts(boot.accounts).find((a) => a.code === x.account)?.code ?? x.account}</td><td className="r">{fmt(x.gross)}</td><td className="r">{fmt(x.fee)}</td><td className="r">{x.vat ? fmt(x.vat) : ""}</td><td className="r">{fmt(x.bank)}</td><td><button type="button" className="ac-link ac-mono" onClick={() => showJournal(x.id)}>{x.no}</button></td></tr>)}
            {!sets.some((x) => x.channel === cur) && <tr><td colSpan={8} className="ac-empty">ยังไม่มีเงินเข้าของช่องทางนี้</td></tr>}</tbody></table>
        <p className="ac-note no-print">บันทึกผิด: กดเลขรายการบัญชี แล้วกด กลับรายการ ยอดรูดจะกลับมารอเงินเข้า · บันทึกแล้วไปจับคู่ยอดสุทธิกับ statement ที่เมนู 5.2</p>
      </>}
    </div>
  );
}
