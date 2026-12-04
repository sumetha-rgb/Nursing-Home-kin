"use client";
/** เมนู 1: ภาพรวม · งวดบัญชี/ปิดงวด · ผังบัญชี · กฎการลงบัญชีอัตโนมัติ */
import { useEffect, useState } from "react";
import { ACC_TYPE_TH, AccType, REV_CATS, RULE_LABEL, Rules, SRC_TH, fmt, lastDayOf, periodTh, thDate } from "@/lib/account";
import { Modal } from "@/components/ui";
import { DayField, AccSelect, Err, Head, Loading, SrcTag, Tools, accPost, useAcc, useData } from "./kit";
import { Pick } from "./Pick";

type Dash = { cash: { code: string; name: string; bal: number }[]; ar: number; ap: number; rev: number; exp: number; vatDue: number; whtDue: number;
  todo: { cardWait: { n: number; a: number }; reqWait: { n: number; a: number }; reqPay: { n: number; a: number }; billSoon: { n: number; a: number }; bankOpen: number; locked: boolean };
  recent: { id: string; no: string; date: string; src: string; ref: string | null; descr: string; amt: number }[]; months: { m: string; type: string; v: number }[] };

export function Dashboard() {
  const { c, p, open, showJournal } = useAcc();
  const { data: d, err } = useData<Dash>("dash", { c, p });
  if (err) return <Err msg={err} />;
  if (!d) return <Loading />;
  const cash = d.cash.reduce((n, x) => n + x.bal, 0), net = d.rev - d.exp;
  const ms = [...new Set(d.months.map((m) => m.m))].slice(-6);
  const val = (m: string, t: string) => Math.abs(d.months.find((x) => x.m === m && x.type === t)?.v ?? 0);
  const max = Math.max(1, ...ms.flatMap((m) => [val(m, "R"), val(m, "X")]));
  const todo = [
    d.todo.reqWait.n > 0 && { t: `คำขอเบิกรออนุมัติ ${d.todo.reqWait.n} รายการ`, s: `${fmt(d.todo.reqWait.a)} บาท`, go: "reqs", tone: "warn" },
    d.todo.reqPay.n > 0 && { t: `อนุมัติแล้ว รอจ่าย ${d.todo.reqPay.n} รายการ`, s: `${fmt(d.todo.reqPay.a)} บาท`, go: "reqs", tone: "warn" },
    d.todo.billSoon.n > 0 && { t: `เจ้าหนี้ครบกำหนดภายใน 7 วัน ${d.todo.billSoon.n} ใบ`, s: `จ่ายจริง ${fmt(d.todo.billSoon.a)} บาท`, go: "apaging", tone: "bad" },
    d.todo.cardWait.n > 0 && { t: `ยอดบัตรรอเงินเข้า ${fmt(d.todo.cardWait.a)} บาท`, s: `${d.todo.cardWait.n} รายการ · บันทึกเมื่อธนาคารโอนมา`, go: "card", tone: "warn" },
    d.todo.bankOpen > 0 && { t: `รายการธนาคารยังไม่จับคู่ ${d.todo.bankOpen} รายการ`, s: "กระทบยอดธนาคาร", go: "recon", tone: "warn" },
    { t: `ภาษีขายสุทธิ ${periodTh(p)} ${fmt(d.vatDue)} บาท`, s: "ภ.พ.30 ยื่นภายในวันที่ 15 (ออนไลน์ 23) เดือนถัดไป", go: "pp30", tone: "info" },
    d.whtDue > 0 && { t: `ภาษีหัก ณ ที่จ่ายค้างนำส่ง ${fmt(d.whtDue)} บาท`, s: "ภ.ง.ด.3 / 53 ยื่นภายในวันที่ 7 (ออนไลน์ 15)", go: "wht", tone: "info" },
    { t: d.todo.locked ? `งวด ${periodTh(p)} ปิดแล้ว` : `ปิดงวด ${periodTh(p)}`, s: d.todo.locked ? "ลงรายการในงวดนี้ไม่ได้แล้ว" : "ค่าเสื่อมราคา · กระทบยอด · ตรวจงบทดลอง", go: "periods", tone: d.todo.locked ? "ok" : "warn" },
  ].filter(Boolean) as { t: string; s: string; go: string; tone: string }[];
  return (
    <div className="ac-stack">
      <Head n="1.1" title="ภาพรวมและงานที่รอทำ" sub={`ข้อมูลงวด ${periodTh(p)} · ยอดเงินและหนี้ ณ สิ้นงวด`} />
      <div className="ac-kpis">
        <div className="ac-kpi"><small>เงินสดและเงินฝาก</small><b>{fmt(cash)}</b><span>ไม่รวมบัตรที่ธนาคารยังไม่โอน</span><button className="ac-link" onClick={() => open("cash")}>ดูแยกบัญชี</button></div>
        <div className="ac-kpi"><small>ลูกหนี้ค้างรับ</small><b>{fmt(d.ar)}</b><button className="ac-link" onClick={() => open("aging")}>อายุลูกหนี้</button></div>
        <div className="ac-kpi"><small>เจ้าหนี้ค้างจ่าย</small><b>{fmt(d.ap)}</b><button className="ac-link" onClick={() => open("apaging")}>เจ้าหนี้คงค้าง</button></div>
        <div className={`ac-kpi ${net >= 0 ? "is-good" : "is-bad"}`}><small>กำไร (ขาดทุน) {periodTh(p)}</small><b>{fmt(net)}</b><span>รายได้ {fmt(d.rev)} · ค่าใช้จ่าย {fmt(d.exp)}</span></div>
      </div>
      <div className="ac-cols">
        <section className="ac-card"><h3>รายได้และค่าใช้จ่ายรายเดือน</h3>
          {ms.length ? <div className="ac-bars" role="img" aria-label="กราฟรายได้และค่าใช้จ่ายรายเดือน">{ms.map((m) => <div key={m} className="ac-bar-g">
            <div className="ac-bar-pair"><i style={{ height: `${(val(m, "R") / max) * 100}%` }} title={`รายได้ ${fmt(val(m, "R"))}`} /><i className="is-x" style={{ height: `${(val(m, "X") / max) * 100}%` }} title={`ค่าใช้จ่าย ${fmt(val(m, "X"))}`} /></div>
            <span>{periodTh(m)}</span></div>)}</div> : <p className="ac-empty">ยังไม่มีรายการ</p>}
          <div className="ac-legend"><span className="is-r">รายได้</span><span className="is-x">ค่าใช้จ่าย</span></div>
        </section>
        <section className="ac-card"><h3>งานที่รอทำ</h3><div className="ac-todo">{todo.map((x) => <button key={x.t} className={`is-${x.tone}`} onClick={() => open(x.go)}><b>{x.t}</b><span>{x.s}</span></button>)}</div></section>
      </div>
      <section className="ac-card"><h3>รายการบัญชีล่าสุด</h3>
        <table className="ac-table"><thead><tr><th>วันที่</th><th>เลขที่</th><th>รายการ</th><th>ที่มา</th><th className="r">จำนวนเงิน</th></tr></thead>
          <tbody>{d.recent.map((j) => <tr key={j.id} className="is-click" onClick={() => showJournal(j.id)}><td>{thDate(j.date)}</td><td className="ac-mono">{j.no}</td><td>{j.descr}</td><td><SrcTag src={j.src} /></td><td className="r">{fmt(j.amt)}</td></tr>)}</tbody></table>
      </section>
    </div>
  );
}

type PeriodRow = { period: string; n: number; dr: number; cr: number; locked: boolean; by: string | null; at: string | null; dep: boolean; needDep: boolean; bankOpen: number; bankAll: number; reqOpen: number };
export function Periods() {
  const { c, boot, toast, reloadBoot, open } = useAcc();
  const { data, err, reload } = useData<{ rows: PeriodRow[] }>("periods", { c });
  const boss = boot.me.role === "Global Admin", now = boot.today.slice(0, 7);
  const [see, setSee] = useState<PeriodRow | null>(null);
  const [ask, setAsk] = useState<{ r: PeriodRow; lock: boolean; why: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const balanced = (r: PeriodRow) => Math.abs(r.dr - r.cr) < 0.01;
  const save = async () => { if (!ask || busy) return; setBusy(true); setMsg(""); try { await accPost("period_lock", { c, period: ask.r.period, locked: ask.lock, reason: ask.why }); toast(`${ask.lock ? "ปิด" : "เปิด"}งวด ${periodTh(ask.r.period)} แล้ว`); setAsk(null); setSee(null); reload(); reloadBoot(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); } };
  const bankText = (r: PeriodRow) => (!r.bankAll ? "ยังไม่นำเข้า statement" : r.bankOpen ? `ค้าง ${r.bankOpen} จาก ${r.bankAll}` : `ครบ ${r.bankAll} รายการ ✓`);
  const checks = (r: PeriodRow): [string, string, boolean][] => [["งบทดลอง", balanced(r) ? "สมดุล" : "ไม่สมดุล", balanced(r)], ["ค่าเสื่อมราคา", !r.needDep ? "ไม่มีทรัพย์สิน" : r.dep ? "ลงแล้ว" : "ยังไม่ลง", !r.needDep || r.dep], ["กระทบยอดธนาคาร", bankText(r), r.bankAll > 0 && !r.bankOpen], ["คำขอเบิกค้าง", r.reqOpen ? `${r.reqOpen} รายการ` : "ไม่มี", !r.reqOpen]];
  const List = ({ r }: { r: PeriodRow }) => <table className="ac-table"><tbody>{checks(r).map(([k, v, ok]) => <tr key={k}><td>{k}</td><td className={ok ? "ac-ok" : "ac-bad"}>{v}</td></tr>)}</tbody></table>;
  const go = (id: string, p?: Record<string, string>) => { setSee(null); open(id, p); };
  return (
    <div className="ac-stack">
      <Head n="1.2" title="งวดบัญชี / ปิดงวด" help="ปิดงวดแล้ว ลงหรือกลับรายการวันที่ในงวดนั้นไม่ได้ แต่ดูและพิมพ์ได้ตามปกติ · เอกสารจาก KIN Care ที่ลงไม่ทันจะลงในเดือนปัจจุบันแทน · เปิดงวดคืนได้เฉพาะผู้บริหาร" />
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table">
        <thead><tr><th>งวด</th><th className="r">รายการ</th><th>งบทดลอง</th><th>ค่าเสื่อมราคา</th><th>กระทบยอดธนาคาร</th><th>ขอเบิกค้าง</th><th>สถานะ</th><th className="no-print" /></tr></thead>
        <tbody>{data.rows.map((r) => <tr key={r.period}>
          <td><button type="button" className="ac-link" onClick={() => setSee(r)}>{periodTh(r.period)}</button></td><td className="r">{r.n}</td>
          <td>{balanced(r) ? <span className="ac-ok">สมดุล ✓</span> : <span className="ac-bad">ไม่สมดุล</span>}</td>
          <td>{!r.needDep ? <span className="ac-muted">ไม่มีทรัพย์สิน</span> : r.dep ? <span className="ac-ok">ลงแล้ว ✓</span> : <button type="button" className="ac-link" onClick={() => open("deprun")}>ยังไม่ลง</button>}</td>
          <td>{r.bankAll && !r.bankOpen ? <span className="ac-ok">{bankText(r)}</span> : <button type="button" className="ac-link" onClick={() => open("recon")}>{bankText(r)}</button>}</td>
          <td>{r.reqOpen ? <button type="button" className="ac-link" onClick={() => open("reqs")}>{r.reqOpen} รายการ</button> : "–"}</td>
          <td>{r.locked ? <><span className="ac-tag is-lock">ปิดแล้ว</span><span className="ac-s">{r.by}{r.at && ` · ${thDate(r.at)} ${r.at.slice(11)} น.`}</span></> : <span className="ac-tag is-open">เปิดอยู่</span>}</td>
          <td className="r no-print"><button type="button" className="ac-btn" onClick={() => setSee(r)}>ดูรายละเอียด</button> {r.locked ? boss ? <button type="button" className="ac-btn" onClick={() => { setMsg(""); setAsk({ r, lock: false, why: "" }); }}>เปิดงวด</button> : <span className="ac-s">เปิดคืนได้เฉพาะผู้บริหาร</span> : r.period >= now ? <span className="ac-s">ปิดได้เมื่อจบเดือน</span> : <button type="button" className="ac-btn is-pri" disabled={!balanced(r)} onClick={() => { setMsg(""); setAsk({ r, lock: true, why: "" }); }}>ปิดงวด</button>}</td>
        </tr>)}</tbody></table>}

      {see && !ask && <Modal open title={`งวด ${periodTh(see.period)}`} onClose={() => setSee(null)} footer={<button type="button" className="btn-soft" onClick={() => setSee(null)}>ปิดหน้าต่าง</button>}>
        <div className="ac-stack">
          <div className="ac-sum"><div><span>สถานะ</span><b>{see.locked ? "ปิดแล้ว" : "เปิดอยู่"}</b></div>{see.locked && <div><span>ปิดโดย</span><b>{see.by}{see.at && ` · ${thDate(see.at)} ${see.at.slice(11)} น.`}</b></div>}<div><span>รายการบัญชี</span><b>{see.n} รายการ · {fmt(see.dr)}</b></div></div>
          <List r={see} />
          <div className="ac-row" style={{ flexWrap: "wrap" }}>{([["7.1 สมุดรายวัน", "journal"], ["9.1 งบทดลอง", "tb"], ["9.2 กำไรขาดทุน", "pl"]] as [string, string][]).map(([t, id]) => <button key={id} type="button" className="ac-btn" onClick={() => go(id, { from: `${see.period}-01`, to: lastDayOf(see.period) })}>{t}</button>)}<button type="button" className="ac-btn" onClick={() => go("history", { q: see.period })}>1.6 ใครปิดหรือเปิดงวดนี้</button></div>
          {see.locked && !boss && <p className="ac-note">ต้องการแก้รายการในงวดนี้ ให้ผู้บริหารเปิดงวดก่อน · ถ้ายื่นภาษีของเดือนนี้แล้ว ควรถามนักบัญชีก่อนเปิด</p>}
        </div></Modal>}

      {ask && <Modal open title={`${ask.lock ? "ปิด" : "เปิด"}งวด ${periodTh(ask.r.period)}`} onClose={() => setAsk(null)} footer={<><button type="button" className="btn-soft" onClick={() => setAsk(null)}>ยกเลิก</button><button type="button" className="btn-primary" disabled={busy || (!ask.lock && !ask.why.trim())} onClick={save}>{ask.lock ? "ยืนยันปิดงวด" : "ยืนยันเปิดงวด"}</button></>}>
        <div className="ac-stack">
          {ask.lock ? <><List r={ask.r} />{checks(ask.r).some(([, , ok]) => !ok) && <p className="ac-err">ยังมีงานไม่ครบ (ตัวแดง) ปิดได้ แต่จะกลับมาลงรายการของเดือนนี้ไม่ได้จนกว่าผู้บริหารจะเปิดงวด</p>}<p className="ac-s">ปิดแล้วลงหรือกลับรายการวันที่ในเดือนนี้ไม่ได้ · ยังดูและพิมพ์ได้ตามปกติ</p></>
            : <><p>เปิดแล้วทุกคนที่ใช้แอปบัญชีจะลงและกลับรายการของเดือนนี้ได้อีกครั้ง งบและภาษีที่พิมพ์หรือยื่นไปแล้วอาจไม่ตรงกับระบบ</p><label className="ac-field"><span>เหตุผลที่เปิดงวด (เก็บในประวัติ)</span><input value={ask.why} onChange={(e) => setAsk({ ...ask, why: e.target.value })} placeholder="เช่น ลืมลงค่าไฟเดือน พ.ย." /></label><p className="ac-s">แก้เสร็จแล้วอย่าลืมกดปิดงวดอีกครั้ง</p></>}
          {msg && <p className="ac-err" role="alert">{msg}</p>}
        </div></Modal>}
    </div>
  );
}

export function Chart() {
  const { c, boot, toast, reloadBoot } = useAcc();
  const [q, setQ] = useState("");
  const [f, setF] = useState<{ code: string; name: string; type: AccType; active: boolean; note: string; isNew: boolean } | null>(null);
  const list = boot.accounts.filter((a) => !q || `${a.code} ${a.name}`.includes(q));
  const save = async () => { if (!f) return; try { await accPost("account_save", { c, ...f }); toast(`บันทึกบัญชี ${f.code} แล้ว · ทุกหน้าใช้ชื่อใหม่ทันที`); setF(null); reloadBoot(); } catch (e) { toast((e as Error).message); } };
  return (
    <div className="ac-stack">
      <Head n="1.3" title="ผังบัญชี" help="เพิ่ม เปลี่ยนชื่อ หรือปิดใช้บัญชี · มีผลกับทุกฟอร์ม รายงาน และงบการเงินทันที"><button className="ac-btn is-pri" onClick={() => setF({ code: "", name: "", type: "X", active: true, note: "", isNew: true })}>+ เพิ่มบัญชี</button></Head>
      <Tools csv={() => [`ผังบัญชี-${c}`, ["รหัส", "ชื่อบัญชี", "หมวด", "สถานะ"], boot.accounts.map((a) => [a.code, a.name, ACC_TYPE_TH[a.type], a.active ? "ใช้งาน" : "ปิดใช้"])]}>
        <span className="ac-sep" /><input className="ac-search" placeholder="ค้นหารหัสหรือชื่อบัญชี" value={q} onChange={(e) => setQ(e.target.value)} aria-label="ค้นหาบัญชี" />
      </Tools>
      <table className="ac-table"><thead><tr><th>รหัส</th><th>ชื่อบัญชี</th><th>หมวด</th><th>หมายเหตุ</th><th>สถานะ</th><th></th></tr></thead>
        <tbody>{(["A", "L", "Q", "R", "X"] as AccType[]).map((t) => { const rows = list.filter((a) => a.type === t); return rows.length ? [<tr key={t} className="sub"><td colSpan={6}>{ACC_TYPE_TH[t]}</td></tr>, ...rows.map((a) => <tr key={a.code} className={a.active ? "" : "is-off"}>
          <td className="ac-mono">{a.code}</td><td>{a.name}</td><td>{ACC_TYPE_TH[a.type]}</td><td className="ac-muted">{a.note}</td><td>{a.active ? "ใช้งาน" : "ปิดใช้"}</td>
          <td className="r"><button className="ac-link no-print" onClick={() => setF({ code: a.code, name: a.name, type: a.type, active: a.active, note: a.note ?? "", isNew: false })}>แก้ไข</button></td></tr>)] : null; })}</tbody></table>
      <Modal open={!!f} title={f?.isNew ? "เพิ่มบัญชี" : `แก้ไขบัญชี ${f?.code}`} onClose={() => setF(null)} footer={<><button className="btn-soft" onClick={() => setF(null)}>ยกเลิก</button><button className="btn-primary" onClick={save}>บันทึก</button></>}>
        {f && <div className="ac-form">
          <label className="ac-field"><span>รหัสบัญชี</span><input value={f.code} disabled={!f.isNew} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "") })} placeholder="เช่น 5295" /></label>
          <label className="ac-field"><span>หมวด</span><Pick label="หมวด" value={f.type} onChange={(v) => setF({ ...f, type: v as AccType })} options={Object.entries(ACC_TYPE_TH).map(([k, v]) => ({ value: k, label: v }))} /></label>
          <label className="ac-field is-full"><span>ชื่อบัญชี</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="ac-field is-full"><span>หมายเหตุ</span><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          {!f.isNew && <label className="ac-check is-full"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> ใช้งาน (ปิดใช้ = เลือกในฟอร์มไม่ได้ ยอดเดิมยังอยู่ในรายงาน)</label>}
        </div>}
      </Modal>
    </div>
  );
}

export function RulesView() {
  const { c, boot, toast, reloadBoot } = useAcc();
  const [r, setR] = useState<Rules>(boot.rules);
  useEffect(() => setR(boot.rules), [boot.rules]);
  const dirty = JSON.stringify(r) !== JSON.stringify(boot.rules);
  const save = async () => { try { await accPost("rules_save", { c, rules: r }); toast("บันทึกกฎแล้ว · เอกสารที่ลงบัญชีหลังจากนี้ใช้กฎใหม่"); reloadBoot(); } catch (e) { toast((e as Error).message); } };
  const acc = (k: keyof Rules) => <AccSelect value={String(r[k])} onChange={(v) => setR({ ...r, [k]: v })} label={String(k)} />;
  return (
    <div className="ac-stack">
      <Head n="1.4" title="กฎการลงบัญชีอัตโนมัติ" help="กำหนดครั้งเดียว ระบบลงบัญชีให้ทุกเอกสาร · เปลี่ยนแล้วมีผลกับเอกสารใหม่ รายการที่ลงไปแล้วไม่เปลี่ยน">
        <button className="ac-btn" disabled={!dirty} onClick={() => setR(boot.rules)}>คืนค่า</button><button className="ac-btn is-pri" disabled={!dirty} onClick={save}>บันทึกกฎ</button>
      </Head>
      <div className="ac-cols">
        <section className="ac-card"><h3>บัญชีหลัก</h3>
          <table className="ac-table is-form"><tbody>{RULE_LABEL.map(([k, l, h]) => <tr key={k}><td><b>{l}</b><span className="ac-s">{h}</span></td><td>{acc(k)}</td></tr>)}</tbody></table></section>
        <div className="ac-stack">
          <section className="ac-card"><h3>บัญชีรายได้ตามหมวดในใบแจ้งหนี้</h3><p className="ac-note">หมวดมาจากรหัสในใบราคาของ KIN Care</p>
            <table className="ac-table is-form"><tbody>{REV_CATS.map(([k, l]) => <tr key={k}><td><b>{l}</b><span className="ac-s ac-mono">{k}</span></td><td><AccSelect types={["R", "L"]} value={r.rev[k] ?? ""} onChange={(v) => setR({ ...r, rev: { ...r.rev, [k]: v } })} label={l} /></td></tr>)}</tbody></table></section>
          <section className="ac-card"><h3>บัญชีรับเงินใน KIN Care → บัญชีเงิน</h3><p className="ac-note">แคชเชียร์เลือกบัญชีรับโอน / เครื่องรูดบัตรตอนรับชำระ · ไม่จับคู่ = ใช้บัญชีค่าเริ่มต้นด้านซ้าย</p>
            <table className="ac-table is-form"><tbody>{boot.payAccounts.map((pa) => { const key = [pa.name, pa.detail].filter(Boolean).join(" "); return <tr key={key + pa.kind + pa.branch_name}><td><b>{key}</b><span className="ac-s">{pa.kind === "edc" ? "เครื่องรูดบัตร EDC" : pa.kind === "card" ? "บัตรเครดิต" : "บัญชีรับโอน"} · {pa.branch_name}{pa.active ? "" : " · ปิดใช้"}</span></td>
              <td><AccSelect types={["A"]} value={r.payMap[key] ?? r.payMap[pa.name] ?? ""} onChange={(v) => setR({ ...r, payMap: { ...r.payMap, [key]: v } })} label={key} /></td></tr>; })}</tbody></table></section>
          <section className="ac-card"><h3>ค่าอื่น ๆ</h3><div className="ac-form">
            <label className="ac-field"><span>เริ่มลงบัญชีจาก KIN Care ตั้งแต่</span><DayField value={r.startDate} onChange={(e) => setR({ ...r, startDate: e.target.value })} /></label>
            <label className="ac-field"><span>คำขอเบิกเกิน (บาท) ต้องผู้บริหารอนุมัติ</span><input type="number" min={0} value={r.approveLimit} onChange={(e) => setR({ ...r, approveLimit: Number(e.target.value) || 0 })} /></label>
          </div></section>
        </div>
      </div>
      <p className="ac-note">ที่มาของรายการ: {Object.values(SRC_TH).join(" · ")}</p>
    </div>
  );
}
