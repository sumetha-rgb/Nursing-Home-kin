"use client";
/** เมนู 5.1 เงินเข้าออกแต่ละบัญชี: ยอดยกมา → เข้า (ลูกค้า / บัตร / อื่นๆ) → ออก → คงเหลือ ตามช่วงวันที่ และตารางรายวัน */
import { useState } from "react";
import { SRC_TH, fmt, r2, thDate } from "@/lib/account";
import { Err, Head, Loading, Tools, moneyAccounts, useAcc, useData, useRange } from "./kit";
import { Seg } from "./Pick";

type Row = { date: string; account: string; src: string; inn: number; out: number };
type Data = { opening: Record<string, number>; rows: Row[]; ext: { inn: number; out: number } };
const kindOf = (s: string) => (s === "pay" ? "cust" : s === "card" ? "card" : "other") as "cust" | "card" | "other";

export function CashView() {
  const { c, p, boot, open } = useAcc();
  const [range, setRange] = useRange();
  const [both, setBoth] = useState("");
  const { data, err } = useData<Data>("cashflow", { c, from: range.from, to: range.to, all: both });
  const add = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), t = boot.today;
  const quick: [string, string, string][] = [["วันนี้", t, t], ["เมื่อวาน", add(t, -1), add(t, -1)], ["7 วันล่าสุด", add(t, -6), t], ["เดือนนี้", `${t.slice(0, 7)}-01`, t]];
  const rows = data?.rows ?? [], wait = boot.rules.card;
  // บัญชีที่มียอดหรือมีความเคลื่อนไหว · บัญชีที่ใช้อยู่ตามกฎแสดงเสมอ
  const known = moneyAccounts(boot.accounts), codes = [...new Set([...known.map((a) => a.code), ...rows.map((r) => r.account), ...Object.keys(data?.opening ?? {})])].sort();
  const view = codes.map((code) => {
    const rs = rows.filter((r) => r.account === code), s = (k: string) => r2(rs.filter((r) => kindOf(r.src) === k).reduce((n, r) => n + r.inn, 0)), o = r2(data?.opening[code] ?? 0), out = r2(rs.reduce((n, r) => n + r.out, 0));
    const x = { code, name: boot.accounts.find((a) => a.code === code)?.name ?? code, o, cust: s("cust"), card: s("card"), other: s("other"), out, n: rs.length };
    return { ...x, inn: r2(x.cust + x.card + x.other), end: r2(o + x.cust + x.card + x.other - out) };
  }).filter((x) => x.n || Math.abs(x.o) > 0.004 || [boot.rules.cash, boot.rules.bank, wait].includes(x.code));
  const bank = view.filter((x) => x.code !== wait), hold = view.find((x) => x.code === wait), sum = (k: "o" | "cust" | "card" | "other" | "inn" | "out" | "end") => r2(bank.reduce((n, x) => n + x[k], 0));
  const inner = r2(sum("inn") - (data?.ext.inn ?? 0));
  const days = [...new Set(rows.filter((r) => r.account !== wait).map((r) => r.date))].sort(), cols = bank.filter((x) => x.n);
  let run = sum("o");
  const daily = days.map((d) => { const cells = cols.map((x) => { const rs = rows.filter((r) => r.date === d && r.account === x.code); return { inn: r2(rs.reduce((n, r) => n + r.inn, 0)), out: r2(rs.reduce((n, r) => n + r.out, 0)) }; }); run = r2(run + cells.reduce((n, v) => n + v.inn - v.out, 0)); return { d, cells, end: run }; }).reverse();
  const line = (x: (typeof view)[number]) => <tr key={x.code} className={both ? "" : "is-click"} onClick={() => !both && open("ledger", { account: x.code, from: range.from, to: range.to })}><td><span className="ac-mono">{x.code}</span> {x.name}</td><td className="r">{fmt(x.o)}</td><td className="r">{x.cust ? fmt(x.cust) : ""}</td><td className="r">{x.card ? fmt(x.card) : ""}</td><td className="r">{x.other ? fmt(x.other) : ""}</td><td className="r"><b>{fmt(x.inn)}</b></td><td className="r">{x.out ? fmt(x.out) : ""}</td><td className="r"><b>{fmt(x.end)}</b></td></tr>;
  return (
    <div className="ac-stack">
      <Head n="5.1" title="เงินเข้าออกแต่ละบัญชี" sub={both ? "รวมบริษัท KN และ KO" : undefined} help="กดชื่อบัญชีเพื่อดูทีละรายการ · เงินจากลูกค้าแยกธนาคารและเครื่อง EDC ดูที่เมนู 2.2" />
      <Tools range={range} setRange={setRange} csv={() => [`เงินเข้าออก-${both ? "KN+KO" : c}`, ["วันที่", "รหัสบัญชี", "ชื่อบัญชี", "ที่มา", "เงินเข้า", "เงินออก"], rows.map((r) => [thDate(r.date), r.account, boot.accounts.find((a) => a.code === r.account)?.name ?? "", SRC_TH[r.src] ?? r.src, r.inn.toFixed(2), r.out.toFixed(2)])]}>
        <span className="ac-sep" /><Seg label="บริษัท" value={both} onChange={setBoth} options={[["", `เฉพาะ ${c}`], ["1", "รวม KN + KO"]]} />
      </Tools>
      <div className="ac-chips no-print">{quick.map(([l, a, b]) => <button key={l} type="button" aria-pressed={range.from === a && range.to === b} className={range.from === a && range.to === b ? "is-on" : ""} onClick={() => setRange({ from: a, to: b })}>{l}</button>)}<button type="button" onClick={() => setRange({ from: `${p}-01`, to: add(`${Number(p.slice(5)) === 12 ? `${Number(p.slice(0, 4)) + 1}-01` : `${p.slice(0, 4)}-${String(Number(p.slice(5)) + 1).padStart(2, "0")}`}-01`, -1) })}>ทั้งงวด</button></div>
      <Err msg={err} />
      {!data ? <Loading /> : <>
        <table className="ac-table"><thead><tr><th>บัญชี</th><th className="r">ยอดยกมา</th><th className="r">เข้า: ลูกค้า</th><th className="r">เข้า: บัตร</th><th className="r">เข้า: อื่นๆ</th><th className="r">รวมเข้า</th><th className="r">เงินออก</th><th className="r">คงเหลือ</th></tr></thead>
          <tbody>{bank.map(line)}
            <tr className="tot"><td>รวมเงินสดและธนาคาร</td><td className="r">{fmt(sum("o"))}</td><td className="r">{fmt(sum("cust"))}</td><td className="r">{fmt(sum("card"))}</td><td className="r">{fmt(sum("other"))}</td><td className="r">{fmt(sum("inn"))}</td><td className="r">{fmt(sum("out"))}</td><td className="r">{fmt(sum("end"))}</td></tr>
            {hold && line(hold)}</tbody></table>
        {inner > 0.004 && <p className="ac-note is-print">ยอดเข้าและออกมีการย้ายเงินระหว่างบัญชีกันเอง {fmt(inner)} บาท · เงินเข้าจริง {fmt(data.ext.inn)} · เงินออกจริง {fmt(data.ext.out)}</p>}
        <p className="ac-note">บัญชี {wait} คือยอดที่ลูกค้ารูดแล้วแต่ธนาคารยังไม่โอน จึงไม่นับเป็นเงินในมือ · บันทึกเมื่อเงินเข้าที่เมนู 5.3{both && " · รวมสองบริษัทใช้เทียบกับ statement ของบัญชีธนาคารที่ใช้ร่วมกัน"}</p>
        <h3 style={{ margin: 0, fontSize: 14.5 }}>รายวัน (เฉพาะวันที่มีเงินเข้าหรือออก)</h3>
        <div className="ac-scroll"><table className="ac-table"><thead><tr><th>วันที่</th>{cols.map((x) => <th key={x.code} className="r">{x.code} {x.name}</th>)}<th className="r">คงเหลือรวมสิ้นวัน</th></tr></thead>
          <tbody>{daily.map((x) => <tr key={x.d}><td>{thDate(x.d)}</td>{x.cells.map((v, i) => <td key={i} className="r">{v.inn ? <div className="ac-ok">+{fmt(v.inn)}</div> : null}{v.out ? <div className="ac-bad">-{fmt(v.out)}</div> : null}</td>)}<td className="r">{fmt(x.end)}</td></tr>)}
            {!daily.length && <tr><td colSpan={cols.length + 2} className="ac-empty">ไม่มีเงินเข้าหรือออกในช่วงนี้</td></tr>}</tbody></table></div>
      </>}
    </div>
  );
}
