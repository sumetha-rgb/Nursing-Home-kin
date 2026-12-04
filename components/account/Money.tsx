"use client";
/** เมนู 5–6: ยอดเงินคงเหลือ · กระทบยอดธนาคาร · ทะเบียนทรัพย์สิน · คิดค่าเสื่อมราคา */
import { useState } from "react";
import { fmt, lastDayOf, periodTh, r2, thDate } from "@/lib/account";
import { Modal } from "@/components/ui";
import { DayField, AccSelect, Err, Head, LinesTable, Loading, Tools, accName, accPost, MoneyPick, moneyAccounts, useAcc, useData } from "./kit";
import { BranchPick, Pick, Seg } from "./Pick";

type Stmt = { id: string; date: string; descr: string | null; amount: number; line_id: string | null };
type Book = { id: string; jid: string; no: string; date: string; descr: string; amount: number; matched: boolean };
export function Recon() {
  const { c, p, boot, toast, showJournal } = useAcc();
  const [acc, setAcc] = useState(boot.rules.bank);
  const from = `${p}-01`, to = lastDayOf(p);
  const { data, err, reload } = useData<{ stmt: Stmt[]; book: Book[]; book_end: number }>("recon", { c, account: acc, from, to });
  const [imp, setImp] = useState<string | null>(null);
  const [post, setPost] = useState<{ s: Stmt; contra: string } | null>(null);
  const act = async (op: string, body: Record<string, unknown>, ok: (r: Record<string, number>) => string) => { try { const r = await accPost<Record<string, number>>(op, { c, account: acc, ...body }); toast(ok(r)); reload(); return true; } catch (e) { toast((e as Error).message); return false; } };
  const stmt = data?.stmt ?? [], book = data?.book ?? [];
  const open = stmt.filter((s) => !s.line_id), transit = book.filter((b) => !b.matched);
  const stmtSum = r2(stmt.reduce((n, s) => n + s.amount, 0)), bookPeriod = r2(book.reduce((n, b) => n + b.amount, 0));
  return (
    <div className="ac-stack">
      <Head n="5.2" title="กระทบยอดธนาคาร" sub={`${accName(boot.accounts, acc)} · ${periodTh(p)}`} help="นำเข้ารายการจาก statement แล้วระบบจับคู่กับรายการในบัญชีให้ (ยอดเท่ากัน วันที่ห่างไม่เกิน 5 วัน)">
        <button className="ac-btn" onClick={() => act("bank_match", {}, (r) => `จับคู่เพิ่ม ${r.matched} รายการ`)}>จับคู่อัตโนมัติ</button><button className="ac-btn is-pri" onClick={() => setImp("")}>นำเข้า statement</button>
      </Head>
      <Tools><span className="ac-sep" /><div className="ac-acc-pick"><MoneyPick label="บัญชีธนาคาร" value={acc} onChange={setAcc} /></div></Tools>
      <Err msg={err} />
      {!data ? <Loading /> : <>
        <div className="ac-kpis">
          <div className="ac-kpi"><small>รายการใน statement งวดนี้</small><b>{stmt.length}</b><span>รวม {fmt(stmtSum)}</span></div>
          <div className="ac-kpi"><small>ความเคลื่อนไหวในบัญชีงวดนี้</small><b>{fmt(bookPeriod)}</b><span>ยอดคงเหลือในบัญชี {fmt(data.book_end)}</span></div>
          <div className={`ac-kpi ${open.length ? "is-bad" : "is-good"}`}><small>statement ที่ยังไม่ลงบัญชี</small><b>{open.length}</b><span>{fmt(open.reduce((n, s) => n + s.amount, 0))}</span></div>
          <div className="ac-kpi"><small>ลงบัญชีแล้ว ธนาคารยังไม่ขึ้น</small><b>{transit.length}</b><span>{fmt(transit.reduce((n, b) => n + b.amount, 0))}</span></div>
        </div>
        <div className="ac-cols">
          <section className="ac-card"><h3>รายการใน statement</h3>
            <table className="ac-table"><thead><tr><th>วันที่</th><th>รายการ</th><th className="r">จำนวนเงิน</th><th /></tr></thead>
              <tbody>{stmt.map((s) => { const m = book.find((b) => b.id === s.line_id); return <tr key={s.id}><td>{thDate(s.date)}</td><td>{s.descr}</td><td className={`r ${s.amount < 0 ? "ac-bad" : ""}`}>{fmt(s.amount)}</td>
                <td className="r ac-actions">{m ? <><button className="ac-link ac-mono" onClick={() => showJournal(m.jid)}>{m.no}</button><button className="ac-link" onClick={() => act("bank_unmatch", { id: s.id }, () => "ยกเลิกการจับคู่แล้ว")}>ยกเลิกคู่</button></>
                  : <><button className="ac-link no-print" onClick={() => act("bank_del", { id: s.id }, () => "ลบรายการแล้ว")}>ลบ</button><button className="ac-btn is-pri" onClick={() => setPost({ s, contra: s.amount < 0 ? "5290" : "4190" })}>ลงบัญชี</button></>}</td></tr>; })}
                {!stmt.length && <tr><td colSpan={4} className="ac-empty">ยังไม่ได้นำเข้า statement ของงวดนี้</td></tr>}</tbody></table></section>
          <section className="ac-card"><h3>รายการในบัญชีที่ยังไม่ตรงกับ statement</h3>
            <table className="ac-table"><thead><tr><th>วันที่</th><th>เลขที่</th><th>รายการ</th><th className="r">จำนวนเงิน</th><th /></tr></thead>
              <tbody>{transit.map((b) => <tr key={b.id}><td>{thDate(b.date)}</td><td className="ac-mono"><button className="ac-link" onClick={() => showJournal(b.jid)}>{b.no}</button></td><td>{b.descr}</td><td className="r">{fmt(b.amount)}</td>
                <td className="r">{open.length > 0 && <Pick label="จับคู่กับรายการ statement" value="" placeholder="จับคู่กับ…" width={300} onChange={(v) => v && act("bank_match", { id: v, line_id: b.id }, () => "จับคู่แล้ว")} options={open.map((s) => ({ value: String(s.id), label: `${thDate(s.date)} · ${fmt(s.amount)}`, sub: s.descr || undefined }))} />}</td></tr>)}
                {!transit.length && <tr><td colSpan={5} className="ac-empty">ตรงกันทั้งหมด</td></tr>}</tbody></table></section>
        </div>
      </>}
      <Modal open={imp !== null} title="นำเข้ารายการจาก statement" onClose={() => setImp(null)} wide footer={<><button className="btn-soft" onClick={() => setImp(null)}>ยกเลิก</button><button className="btn-primary" disabled={!imp?.trim()} onClick={async () => { if (await act("bank_import", { text: imp }, (r) => `นำเข้า ${r.n} รายการ · จับคู่อัตโนมัติ ${r.matched}`)) setImp(null); }}>นำเข้าและจับคู่</button></>}>
        <div className="ac-stack"><p className="ac-note">คัดลอกจากไฟล์ Excel ของธนาคารมาวาง 1 บรรทัดต่อ 1 รายการ: วันที่, รายการ, จำนวนเงิน (เงินออกใส่เครื่องหมายลบ) · วันที่แบบ 15/11/2569 หรือ 2026-11-15</p>
          <textarea className="ac-textarea" rows={10} value={imp ?? ""} onChange={(e) => setImp(e.target.value)} placeholder={"03/11/2569, รับโอน คุณวราภรณ์, 55000\n15/11/2569, ค่าธรรมเนียมโอน, -25\n30/11/2569, ดอกเบี้ยเงินฝาก, 312.40"} aria-label="รายการ statement" /></div>
      </Modal>
      <Modal open={!!post} title="ลงบัญชีรายการจาก statement" onClose={() => setPost(null)} footer={<><button className="btn-soft" onClick={() => setPost(null)}>ยกเลิก</button><button className="btn-primary" disabled={!post?.contra} onClick={async () => { if (post && await act("bank_post", { id: post.s.id, contra: post.contra }, () => "ลงบัญชีและจับคู่แล้ว")) setPost(null); }}>ลงบัญชี</button></>}>
        {post && <div className="ac-stack"><div className="ac-sum"><div><span>{post.s.descr}</span><b>{fmt(post.s.amount)}</b></div></div>
          <label className="ac-field"><span>{post.s.amount < 0 ? "เป็นค่าใช้จ่ายบัญชี" : "เป็นรายได้ / รับจากบัญชี"}</span><AccSelect value={post.contra} onChange={(v) => setPost({ ...post, contra: v })} /></label>
          <LinesTable accs={boot.accounts} lines={post.s.amount < 0 ? [{ account: post.contra, dr: -post.s.amount, cr: 0 }, { account: acc, dr: 0, cr: -post.s.amount }] : [{ account: acc, dr: post.s.amount, cr: 0 }, { account: post.contra, dr: 0, cr: post.s.amount }]} /></div>}
      </Modal>
    </div>
  );
}

type Asset = { id: string; code: string; name: string; branch_name: string | null; date: string; cost: number; salvage: number; life_months: number; account: string; status: string; accum: number; monthly: number };
export function Assets() {
  const { c, boot, toast } = useAcc();
  const { data, err, reload } = useData<{ rows: Asset[] }>("assets", { c });
  const [f, setF] = useState<{ id: string; code: string; name: string; branch: string; date: string; cost: string; salvage: string; life_months: string; account: string; status: string } | null>(null);
  const rows = data?.rows ?? [];
  const save = async () => { if (!f) return; try { await accPost("asset_save", { c, ...f }); toast(`บันทึกทรัพย์สิน ${f.code} แล้ว`); setF(null); reload(); } catch (e) { toast((e as Error).message); } };
  return (
    <div className="ac-stack">
      <Head n="6.1" title="ทะเบียนทรัพย์สิน" help="คิดค่าเสื่อมราคาแบบเส้นตรงรายเดือน · ซื้อทรัพย์สินให้ตั้งหนี้ที่เมนู 3.2 ด้วยบัญชีทรัพย์สิน แล้วเพิ่มในทะเบียนนี้">
        <button className="ac-btn is-pri" onClick={() => setF({ id: "", code: `FA-${String(rows.length + 1).padStart(3, "0")}`, name: "", branch: "", date: boot.today, cost: "", salvage: "1", life_months: "60", account: "1210", status: "ใช้งาน" })}>+ เพิ่มทรัพย์สิน</button>
      </Head>
      <Tools csv={() => [`ทรัพย์สิน-${c}`, ["รหัส", "ชื่อ", "สาขา", "วันที่ได้มา", "ราคาทุน", "อายุ (เดือน)", "ค่าเสื่อมต่อเดือน", "ค่าเสื่อมสะสม", "มูลค่าสุทธิ", "สถานะ"], rows.map((a) => [a.code, a.name, a.branch_name ?? "", thDate(a.date), String(a.cost), String(a.life_months), String(a.monthly), String(a.accum), String(r2(a.cost - a.accum)), a.status])]} />
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>รหัส</th><th>ชื่อทรัพย์สิน</th><th>วันที่ได้มา</th><th className="r">ราคาทุน</th><th className="r">อายุ</th><th className="r">ต่อเดือน</th><th className="r">ค่าเสื่อมสะสม</th><th className="r">มูลค่าสุทธิ</th><th /></tr></thead>
        <tbody>{rows.map((a) => <tr key={a.id} className={a.status === "ใช้งาน" ? "" : "is-off"}><td className="ac-mono">{a.code}</td><td>{a.name}<span className="ac-s">{accName(boot.accounts, a.account)}{a.branch_name ? ` · ${a.branch_name}` : ""}</span></td><td>{thDate(a.date)}</td><td className="r">{fmt(a.cost)}</td><td className="r">{a.life_months} ด.</td><td className="r">{fmt(a.monthly)}</td><td className="r">{fmt(a.accum)}</td><td className="r">{fmt(a.cost - a.accum)}</td>
          <td className="r"><button className="ac-link no-print" onClick={() => setF({ id: a.id, code: a.code, name: a.name, branch: a.branch_name ?? "", date: a.date, cost: String(a.cost), salvage: String(a.salvage), life_months: String(a.life_months), account: a.account, status: a.status })}>แก้ไข</button></td></tr>)}
          {!rows.length && <tr><td colSpan={9} className="ac-empty">ยังไม่มีทรัพย์สิน</td></tr>}
          <tr className="tot"><td colSpan={3}>รวม</td><td className="r">{fmt(rows.reduce((n, a) => n + a.cost, 0))}</td><td /><td className="r">{fmt(rows.filter((a) => a.status === "ใช้งาน").reduce((n, a) => n + a.monthly, 0))}</td><td className="r">{fmt(rows.reduce((n, a) => n + a.accum, 0))}</td><td className="r">{fmt(rows.reduce((n, a) => n + a.cost - a.accum, 0))}</td><td /></tr></tbody></table>}
      <Modal open={!!f} title={f?.id ? `แก้ไข ${f.code}` : "เพิ่มทรัพย์สิน"} onClose={() => setF(null)} footer={<><button className="btn-soft" onClick={() => setF(null)}>ยกเลิก</button><button className="btn-primary" onClick={save}>บันทึก</button></>}>
        {f && <div className="ac-form">
          <label className="ac-field"><span>รหัส</span><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></label>
          <label className="ac-field"><span>บัญชีทรัพย์สิน</span><AccSelect types={["A"]} value={f.account} onChange={(v) => setF({ ...f, account: v })} /></label>
          <label className="ac-field is-full"><span>ชื่อทรัพย์สิน</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="เช่น เตียงผู้ป่วยไฟฟ้า 3 ไกร์" /></label>
          <label className="ac-field"><span>วันที่ได้มา</span><DayField value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="ac-field"><span>ราคาทุน (บาท)</span><input type="number" min={0} value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></label>
          <label className="ac-field"><span>อายุการใช้งาน (เดือน)</span><input type="number" min={1} value={f.life_months} onChange={(e) => setF({ ...f, life_months: e.target.value })} /></label>
          <label className="ac-field"><span>มูลค่าซาก (บาท)</span><input type="number" min={0} value={f.salvage} onChange={(e) => setF({ ...f, salvage: e.target.value })} /></label>
          <label className="ac-field"><span>สาขา</span><BranchPick value={f.branch} onChange={(v) => setF({ ...f, branch: v })} branches={boot.branches} /></label>
          <div className="ac-field"><span>สถานะ</span><Seg label="สถานะ" value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[["ใช้งาน", "ใช้งาน"], ["ตัดจำหน่าย", "ตัดจำหน่าย"]]} /></div>
        </div>}
      </Modal>
    </div>
  );
}

export function DepRun() {
  const { c, p, boot, toast, showJournal } = useAcc();
  const { data, err, reload } = useData<{ rows: Asset[]; run: { no: string; id: string } | null }>("deprun", { c, p });
  const [busy, setBusy] = useState(false);
  const end = lastDayOf(p);
  const rows = (data?.rows ?? []).filter((a) => a.status === "ใช้งาน" && a.date <= end).map((a) => ({ ...a, now: r2(Math.min(a.monthly, Math.max(0, a.cost - a.salvage - a.accum))) })).filter((a) => a.now > 0 || data?.run);
  const total = rows.reduce((n, a) => n + a.now, 0);
  const run = async () => { setBusy(true); try { const r = await accPost<{ jno: string; total: number }>("dep_run", { c, period: p }); toast(`ลงค่าเสื่อมราคา ${fmt(r.total)} บาท · ${r.jno}`); reload(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="ac-stack">
      <Head n="6.2" title="คิดค่าเสื่อมราคา" sub={`งวด ${periodTh(p)} · ลงวันที่ ${thDate(end)}`} help="เปลี่ยนงวดที่แถบด้านบน">
        {data?.run ? <button className="ac-btn" onClick={() => showJournal(data.run!.id)}>ลงแล้ว · {data.run.no}</button> : <button className="ac-btn is-pri" disabled={busy || !total} onClick={run}>ลงค่าเสื่อมราคา {fmt(total)} บาท</button>}
      </Head>
      <Err msg={err} />
      {!data ? <Loading /> : <>
        <table className="ac-table"><thead><tr><th>รหัส</th><th>ทรัพย์สิน</th><th className="r">ราคาทุน</th><th className="r">สะสมก่อนงวดนี้</th><th className="r">ค่าเสื่อมงวดนี้</th></tr></thead>
          <tbody>{rows.map((a) => <tr key={a.id}><td className="ac-mono">{a.code}</td><td>{a.name}</td><td className="r">{fmt(a.cost)}</td><td className="r">{fmt(data.run ? a.accum - a.now : a.accum)}</td><td className="r">{fmt(a.now)}</td></tr>)}
            {!rows.length && <tr><td colSpan={5} className="ac-empty">ไม่มีทรัพย์สินที่ต้องคิดค่าเสื่อมในงวดนี้ · เพิ่มที่เมนู 6.1</td></tr>}</tbody></table>
        {!data.run && total > 0 && <div className="ac-je"><p>รายการบัญชีที่จะลง</p><LinesTable accs={boot.accounts} lines={[{ account: boot.rules.depExp, dr: total, cr: 0 }, { account: boot.rules.accDep, dr: 0, cr: total }]} /></div>}
      </>}
    </div>
  );
}
