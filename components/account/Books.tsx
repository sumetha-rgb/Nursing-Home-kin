"use client";
/** เมนู 7 และ 9: สมุดรายวัน · รายการปรับปรุง · บัญชีแยกประเภท · งบทดลอง · กำไรขาดทุน · ฐานะการเงิน */
import { useEffect, useState } from "react";
import { ACC_TYPE_TH, Account, AccType, DRAFT_EVENT, jvDraftKey, SRC_KIN, SRC_TH, debitNormal, fmt, lastDayOf, periodTh, r2, thDate } from "@/lib/account";
import { Signs, DayField, AccSelect, Err, Head, Loading, SrcTag, Tools, accPost, useAcc, useData, useRange } from "./kit";
import { BranchPick, Pick, Seg } from "./Pick";

type JRow = { id: string; no: string; date: string; src: string; ref: string | null; descr: string; branch: string | null; reversed_by: string | null; by: string; amt: number; accs: string };
export function Journal({ params }: { params?: Record<string, string> }) {
  const { c, showJournal, open } = useAcc();
  const [range, setRange] = useRange(params);
  const [src, setSrc] = useState("");
  const [q, setQ] = useState("");
  const { data, err } = useData<{ rows: JRow[] }>("journals", { c, ...range, src, q });
  const rows = data?.rows ?? [];
  return (
    <div className="ac-stack">
      <Head n="7.1" title="สมุดรายวัน" sub={`${rows.length} รายการ · ยอดเดบิตรวม ${fmt(rows.reduce((n, r) => n + r.amt, 0))}`}><button className="ac-btn is-pri" onClick={() => open("jv")}>+ รายการปรับปรุง</button></Head>
      <Tools range={range} setRange={setRange} csv={() => [`สมุดรายวัน-${c}`, ["วันที่", "เลขที่", "ที่มา", "เอกสาร", "คำอธิบาย", "บัญชี", "จำนวนเงิน", "สถานะ"], rows.map((r) => [thDate(r.date), r.no, SRC_TH[r.src] ?? r.src, r.ref ?? "", r.descr, r.accs, String(r.amt), r.reversed_by ? "กลับรายการแล้ว" : ""])]}>
        <span className="ac-sep" />
        <Pick label="ที่มา" value={src} onChange={setSrc} width={220} options={[{ value: "", label: "ทุกที่มา" }, ...Object.entries(SRC_TH).map(([k, v]) => ({ value: k, label: v, group: SRC_KIN.includes(k) ? "จาก KIN Care" : "ในแอปบัญชี" }))]} />
        <input className="ac-search" placeholder="ค้นหาเลขที่ / คำอธิบาย / เอกสาร" value={q} onChange={(e) => setQ(e.target.value)} aria-label="ค้นหา" />
      </Tools>
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันที่</th><th>เลขที่</th><th>ที่มา</th><th>เอกสาร</th><th>คำอธิบาย</th><th className="r">เดบิต = เครดิต</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className={`is-click ${r.reversed_by ? "is-off" : ""}`} onClick={() => showJournal(r.id)}><td>{thDate(r.date)}</td><td className="ac-mono">{r.no}</td><td><SrcTag src={r.src} /></td><td className="ac-mono">{r.ref}</td><td>{r.descr}<span className="ac-s">{r.accs}{r.reversed_by ? " · กลับรายการแล้ว" : ""}</span></td><td className="r">{fmt(r.amt)}</td></tr>)}
          {!rows.length && <tr><td colSpan={6} className="ac-empty">ไม่มีรายการในช่วงนี้</td></tr>}</tbody></table>}
    </div>
  );
}

type JvLine = { account: string; dr: string; cr: string; memo: string };
export function JvForm() {
  const { c, boot, toast, showJournal } = useAcc();
  const blank = () => ({ date: boot.today, descr: "", branch: "", kind: "jv", lines: [{ account: "", dr: "", cr: "", memo: "" }, { account: "", dr: "", cr: "", memo: "" }] as JvLine[] });
  // ร่างที่ยังไม่บันทึก: เก็บในเครื่องนี้ แยกบริษัทและผู้ใช้ · สลับแท็บหรือรีเฟรชแล้วกลับมายังอยู่
  const key = jvDraftKey(c, boot.me.name);
  const [saved] = useState(() => { try { const d = JSON.parse(localStorage.getItem(key) || "null"); return d && Array.isArray(d.lines) ? (d as ReturnType<typeof blank>) : null; } catch { return null; } });
  const [f, setF] = useState(() => saved ?? blank());
  const [back, setBack] = useState(!!saved);
  const [drop, setDrop] = useState(false);
  const dirty = !!f.descr.trim() || f.lines.some((l) => l.account || l.dr || l.cr || l.memo);
  useEffect(() => { try { if (dirty) localStorage.setItem(key, JSON.stringify(f)); else localStorage.removeItem(key); } catch { /* ไม่มีที่เก็บ */ } window.dispatchEvent(new Event(DRAFT_EVENT)); }, [f, dirty, key]);
  const [busy, setBusy] = useState(false);
  const d = r2(f.lines.reduce((n, l) => n + (Number(l.dr) || 0), 0)), cr = r2(f.lines.reduce((n, l) => n + (Number(l.cr) || 0), 0));
  const ok = d > 0 && Math.abs(d - cr) < 0.005 && f.descr.trim() && f.lines.every((l) => !(Number(l.dr) || Number(l.cr)) || l.account);
  const set = (i: number, k: keyof JvLine, v: string) => setF({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, [k]: v, ...(k === "dr" && v ? { cr: "" } : k === "cr" && v ? { dr: "" } : {}) } : l)) });
  const save = async () => { if (!ok || busy) return; setBusy(true); try { const r = await accPost<{ id: string; no: string }>("jv", { c, ...f }); toast(`บันทึกแล้ว · ${r.no}`); showJournal(r.id); setBack(false); setF({ ...f, descr: "", lines: f.lines.map(() => ({ account: "", dr: "", cr: "", memo: "" })) }); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="ac-stack">
      <Head n="7.2" title="บันทึกรายการปรับปรุง (JV)" help="ใช้กับรายการที่ไม่ได้มาจากเอกสาร เช่น ยอดยกมา ค่าใช้จ่ายค้างจ่าย ปรับปรุงสิ้นงวด · เดบิตต้องเท่ากับเครดิตจึงบันทึกได้" />
      <div className="ac-card ac-stack">
        {back && dirty && <p className="ac-note">ข้อมูลที่กรอกค้างไว้ยังอยู่ครบ กรอกต่อได้เลย</p>}
        <div className="ac-form is-4">
          <div className="ac-field"><span>ประเภท</span><Seg label="ประเภท" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={[["jv", "รายการปรับปรุง"], ["open", "ยอดยกมา"]]} /></div>
          <label className="ac-field"><span>วันที่</span><DayField value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="ac-field"><span>สาขา</span><BranchPick value={f.branch} onChange={(v) => setF({ ...f, branch: v })} branches={boot.branches} /></label>
          <label className="ac-field"><span>คำอธิบาย</span><input value={f.descr} onChange={(e) => setF({ ...f, descr: e.target.value })} placeholder="เช่น ค่าไฟค้างจ่าย พ.ย." /></label>
        </div>
        <table className="ac-table is-form is-lines"><thead><tr><th style={{ width: "40%" }}>บัญชี</th><th>หมายเหตุบรรทัด</th><th className="r">เดบิต</th><th className="r">เครดิต</th><th /></tr></thead>
          <tbody>{f.lines.map((l, i) => <tr key={i}><td data-l="บัญชี"><AccSelect value={l.account} onChange={(v) => set(i, "account", v)} /></td><td data-l="หมายเหตุบรรทัด"><input aria-label="หมายเหตุ" value={l.memo} onChange={(e) => set(i, "memo", e.target.value)} /></td>
            <td data-l="เดบิต"><input aria-label="เดบิต" type="number" min={0} step="0.01" className="r" value={l.dr} onChange={(e) => set(i, "dr", e.target.value)} /></td><td data-l="เครดิต"><input aria-label="เครดิต" type="number" min={0} step="0.01" className="r" value={l.cr} onChange={(e) => set(i, "cr", e.target.value)} /></td>
            <td><button className="ac-link no-print" disabled={f.lines.length < 3} onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })}>ลบ</button></td></tr>)}
            <tr className="tot"><td colSpan={2}>{Math.abs(d - cr) < 0.005 && d > 0 ? <span className="ac-ok">สมดุล ✓</span> : <span className="ac-bad">ผลต่าง {fmt(Math.abs(d - cr))}</span>}</td><td className="r" data-l="เดบิตรวม">{fmt(d)}</td><td className="r" data-l="เครดิตรวม">{fmt(cr)}</td><td /></tr></tbody></table>
        {f.kind === "jv" && f.lines.some((l) => l.account === boot.rules.ar) && <p className="ac-err">รายการนี้แตะบัญชีลูกหนี้โดยตรง ใบแจ้งหนี้ใน KIN Care จะไม่เปลี่ยน และสองระบบจะไม่ตรงกัน · ถ้าต้องการลดยอดลูกค้า ให้ใช้เมนู 2.1 กด แก้ › ลดยอด</p>}
        <div className="ac-row"><button className="ac-btn" onClick={() => setF({ ...f, lines: [...f.lines, { account: "", dr: "", cr: "", memo: "" }] })}>+ เพิ่มบรรทัด</button>{dirty && (drop ? <><span>ทิ้งร่างนี้ใช่ไหม</span><button type="button" className="ac-btn" onClick={() => { setF(blank()); setDrop(false); setBack(false); }}>ทิ้งร่าง</button><button type="button" className="ac-btn" onClick={() => setDrop(false)}>เก็บไว้</button></> : <><span className="ac-muted">ร่าง ยังไม่ลงบัญชี</span><button type="button" className="ac-link" onClick={() => setDrop(true)}>ทิ้งร่าง</button></>)}<span className="ac-grow" /><button className="ac-btn is-pri" disabled={!ok || busy} onClick={save}>บันทึกรายการ</button></div>
      </div>
    </div>
  );
}

export function Ledger({ params }: { params?: Record<string, string> }) {
  const { c, boot, showJournal } = useAcc();
  const [range, setRange] = useRange(params);
  const [acc, setAcc] = useState(params?.account || boot.rules.bank);
  const { data, err } = useData<{ opening: number; rows: { id: string; no: string; date: string; src: string; ref: string | null; descr: string; dr: number; cr: number; memo: string | null }[] }>("ledger", { c, account: acc, ...range });
  const a = boot.accounts.find((x) => x.code === acc);
  const sign = a && !debitNormal(a.type) ? -1 : 1;
  let run = (data?.opening ?? 0);
  return (
    <div className="ac-stack">
      <Head n="7.3" title="บัญชีแยกประเภท" sub={a ? `${a.code} ${a.name} · ยอดแสดงตามด้านปกติของบัญชี (${debitNormal(a.type) ? "เดบิต" : "เครดิต"})` : ""} />
      <Tools range={range} setRange={setRange} csv={() => { let b = data?.opening ?? 0; return [`แยกประเภท-${acc}-${c}`, ["วันที่", "เลขที่", "คำอธิบาย", "เดบิต", "เครดิต", "คงเหลือ"], (data?.rows ?? []).map((r) => { b += r.dr - r.cr; return [thDate(r.date), r.no, r.descr, String(r.dr), String(r.cr), String(r2(b * sign))]; })]; }}>
        <span className="ac-sep" /><div className="ac-acc-pick"><AccSelect value={acc} onChange={setAcc} /></div>
      </Tools>
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันที่</th><th>เลขที่</th><th>คำอธิบาย</th><th className="r">เดบิต</th><th className="r">เครดิต</th><th className="r">คงเหลือ</th></tr></thead>
        <tbody><tr className="sub"><td colSpan={5}>ยอดยกมา ณ {thDate(range.from)}</td><td className="r">{fmt(data.opening * sign)}</td></tr>
          {data.rows.map((r, i) => { run = r2(run + r.dr - r.cr); return <tr key={r.id + i} className="is-click" onClick={() => showJournal(r.id)}><td>{thDate(r.date)}</td><td className="ac-mono">{r.no}</td><td>{r.descr}{r.memo && <span className="ac-s">{r.memo}</span>}</td><td className="r">{r.dr ? fmt(r.dr) : ""}</td><td className="r">{r.cr ? fmt(r.cr) : ""}</td><td className="r">{fmt(run * sign)}</td></tr>; })}
          <tr className="tot"><td colSpan={3}>รวมช่วงนี้ · ยอดปลายงวด</td><td className="r">{fmt(data.rows.reduce((n, r) => n + r.dr, 0))}</td><td className="r">{fmt(data.rows.reduce((n, r) => n + r.cr, 0))}</td><td className="r">{fmt(run * sign)}</td></tr></tbody></table>}
    </div>
  );
}

type Bal = Record<string, { dr: number; cr: number; bal: number }>;
export function Trial({ params }: { params?: Record<string, string> }) {
  const { c, p, boot, open } = useAcc();
  const [to, setTo] = useState(params?.to || lastDayOf(p));
  const { data, err } = useData<{ accounts: Account[]; bal: Bal }>("tb", { c, to });
  if (err) return <Err msg={err} />;
  if (!data) return <Loading />;
  const rows = data.accounts.filter((a) => data.bal[a.code] && Math.abs(data.bal[a.code].bal) > 0.004);
  const dr = rows.reduce((n, a) => n + Math.max(0, data.bal[a.code].bal), 0), cr = rows.reduce((n, a) => n + Math.max(0, -data.bal[a.code].bal), 0);
  return (
    <div className="ac-stack">
      <Head n="9.1" title="งบทดลอง" sub={`ณ วันที่ ${thDate(to)}`} />
      <Tools csv={() => [`งบทดลอง-${c}-${to}`, ["รหัส", "ชื่อบัญชี", "เดบิต", "เครดิต"], rows.map((a) => [a.code, a.name, String(Math.max(0, data.bal[a.code].bal)), String(Math.max(0, -data.bal[a.code].bal))])]}>
        <span className="ac-sep" /><label>ณ วันที่ <DayField value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </Tools>
      <table className="ac-table"><thead><tr><th>รหัส</th><th>ชื่อบัญชี</th><th>หมวด</th><th className="r">เดบิต</th><th className="r">เครดิต</th></tr></thead>
        <tbody>{rows.map((a) => { const b = data.bal[a.code].bal; return <tr key={a.code} className="is-click" onClick={() => open("ledger", { account: a.code })}><td className="ac-mono">{a.code}</td><td>{a.name}</td><td className="ac-muted">{ACC_TYPE_TH[a.type]}</td><td className="r">{b > 0 ? fmt(b) : ""}</td><td className="r">{b < 0 ? fmt(-b) : ""}</td></tr>; })}
          <tr className="tot"><td colSpan={3}>รวม {Math.abs(dr - cr) < 0.01 ? <span className="ac-ok">· สมดุล ✓</span> : <span className="ac-bad">· ไม่สมดุล</span>}</td><td className="r">{fmt(dr)}</td><td className="r">{fmt(cr)}</td></tr></tbody></table>
      <Signs />
    </div>
  );
}

export function ProfitLoss({ params }: { params?: Record<string, string> }) {
  const { c, boot } = useAcc();
  const [range, setRange] = useRange(params);
  const [branch, setBranch] = useState("");
  const { data, err } = useData<{ accounts: Account[]; bal: Bal }>("pl", { c, ...range, branch });
  if (err) return <Err msg={err} />;
  if (!data) return <Loading />;
  const sec = (t: AccType) => data.accounts.filter((a) => a.type === t && data.bal[a.code]).map((a) => ({ a, v: t === "R" ? -data.bal[a.code].bal : data.bal[a.code].bal })).filter((x) => Math.abs(x.v) > 0.004);
  const rev = sec("R"), exp = sec("X"), tr = rev.reduce((n, x) => n + x.v, 0), te = exp.reduce((n, x) => n + x.v, 0);
  return (
    <div className="ac-stack">
      <Head n="9.2" title="งบกำไรขาดทุน" sub={branch ? `สาขา${branch}` : "ทุกสาขา"} />
      <Tools range={range} setRange={setRange} csv={() => [`กำไรขาดทุน-${c}`, ["รหัส", "รายการ", "บาท"], [...rev.map((x) => [x.a.code, x.a.name, String(x.v)]), ["", "รวมรายได้", String(tr)], ...exp.map((x) => [x.a.code, x.a.name, String(x.v)]), ["", "รวมค่าใช้จ่าย", String(te)], ["", "กำไร (ขาดทุน) สุทธิ", String(tr - te)]]]}>
        <span className="ac-sep" /><BranchPick none="ทุกสาขา" value={branch} onChange={setBranch} branches={boot.branches} />
      </Tools>
      <table className="ac-table is-statement"><tbody>
        <tr className="sub"><td colSpan={3}>รายได้</td></tr>{rev.map((x) => <tr key={x.a.code}><td className="ac-mono">{x.a.code}</td><td>{x.a.name}</td><td className="r">{fmt(x.v)}</td></tr>)}<tr className="tot"><td colSpan={2}>รวมรายได้</td><td className="r">{fmt(tr)}</td></tr>
        <tr className="sub"><td colSpan={3}>ค่าใช้จ่าย</td></tr>{exp.map((x) => <tr key={x.a.code}><td className="ac-mono">{x.a.code}</td><td>{x.a.name}</td><td className="r">{fmt(x.v)}</td></tr>)}<tr className="tot"><td colSpan={2}>รวมค่าใช้จ่าย</td><td className="r">{fmt(te)}</td></tr>
        <tr className="tot is-grand"><td colSpan={2}>กำไร (ขาดทุน) สุทธิ</td><td className={`r ${tr - te < 0 ? "ac-bad" : "ac-ok"}`}>{fmt(tr - te)}</td></tr></tbody></table>
      <Signs />
    </div>
  );
}

export function Balance() {
  const { c, p, boot } = useAcc();
  const [to, setTo] = useState(lastDayOf(p));
  const { data, err } = useData<{ accounts: Account[]; bal: Bal }>("bs", { c, to });
  if (err) return <Err msg={err} />;
  if (!data) return <Loading />;
  const grp = (t: AccType) => data.accounts.filter((a) => a.type === t && data.bal[a.code]).map((a) => ({ a, v: debitNormal(t) ? data.bal[a.code].bal : -data.bal[a.code].bal })).filter((x) => Math.abs(x.v) > 0.004);
  const profit = data.accounts.filter((a) => a.type === "R" || a.type === "X").reduce((n, a) => n - (data.bal[a.code]?.bal ?? 0), 0);
  const as = grp("A"), li = grp("L"), eq = grp("Q");
  const sa = as.reduce((n, x) => n + x.v, 0), sl = li.reduce((n, x) => n + x.v, 0), se = eq.reduce((n, x) => n + x.v, 0) + profit;
  const rows = (xs: { a: Account; v: number }[]) => xs.map((x) => <tr key={x.a.code}><td className="ac-mono">{x.a.code}</td><td>{x.a.name}</td><td className="r">{fmt(x.v)}</td></tr>);
  return (
    <div className="ac-stack">
      <Head n="9.3" title="งบแสดงฐานะการเงิน" sub={`ณ วันที่ ${thDate(to)}`} />
      <Tools><span className="ac-sep" /><label>ณ วันที่ <DayField value={to} onChange={(e) => setTo(e.target.value)} /></label></Tools>
      <table className="ac-table is-statement"><tbody>
        <tr className="sub"><td colSpan={3}>สินทรัพย์</td></tr>{rows(as)}<tr className="tot"><td colSpan={2}>รวมสินทรัพย์</td><td className="r">{fmt(sa)}</td></tr>
        <tr className="sub"><td colSpan={3}>หนี้สิน</td></tr>{rows(li)}<tr className="tot"><td colSpan={2}>รวมหนี้สิน</td><td className="r">{fmt(sl)}</td></tr>
        <tr className="sub"><td colSpan={3}>ส่วนของเจ้าของ</td></tr>{rows(eq)}<tr><td /><td>กำไร (ขาดทุน) สะสมที่ยังไม่ปิดบัญชี</td><td className="r">{fmt(profit)}</td></tr><tr className="tot"><td colSpan={2}>รวมส่วนของเจ้าของ</td><td className="r">{fmt(se)}</td></tr>
        <tr className="tot is-grand"><td colSpan={2}>รวมหนี้สินและส่วนของเจ้าของ {Math.abs(sa - sl - se) < 0.01 ? <span className="ac-ok">· เท่ากับสินทรัพย์ ✓</span> : <span className="ac-bad">· ไม่เท่ากับสินทรัพย์</span>}</td><td className="r">{fmt(sl + se)}</td></tr></tbody></table>
      <Signs />
    </div>
  );
}
