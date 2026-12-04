"use client";
/**
 * เมนู 8: ภาษี · ทุกแบบพิมพ์ใช้แบบของกรมสรรพากร (lib/rdForms เติมลงไฟล์ PDF ต้นฉบับ)
 *  8.1 รายงานภาษีขาย · 8.2 รายงานภาษีซื้อ · 8.3 ภ.พ.30 · 8.4 ภ.ง.ด.3 / 53 + ใบแนบ และ 50 ทวิ · 8.5 ภาษีถูกหัก (ไม่มีแบบยื่น เก็บเป็นหลักฐาน)
 *  เมนู 1.5: ข้อมูลบริษัทที่พิมพ์บนหัวแบบ
 */
import { ReactNode, useEffect, useMemo, useState } from "react";
import { fmt, periodTh, r2, thDate } from "@/lib/account";
import { EMPTY_PROFILE, PP30Data, Profile, VatRow, WhtRow, Place, branch5, makeCert, makePP30, makePnd, makeVatReport, placeProfile, pp30Calc, profileMissing, whtPersons } from "@/lib/rdForms";
import { Modal } from "@/components/ui";
import { Err, Head, Loading, SrcTag, Tools, accPost, useAcc, useData } from "./kit";
import { Pick } from "./Pick";

/** สร้างแบบแล้วแสดงตัวอย่างในหน้าต่าง · พิมพ์จากปุ่มในตัวอย่าง */
function useForm() {
  const { toast, boot, open } = useAcc();
  const [pdf, setPdf] = useState<{ url: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  const missing = profileMissing(boot.profile);
  const run = async (title: string, make: () => Promise<Blob>) => { if (busy) return; setBusy(true); try { setPdf({ title, url: URL.createObjectURL(await make()) }); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } };
  const view: ReactNode = <Modal open={!!pdf} title={pdf?.title ?? ""} onClose={() => setPdf(null)} wide footer={<>{pdf && <a className="btn-soft" href={pdf.url} download={`${pdf.title}.pdf`}>ดาวน์โหลด</a>}{pdf && <a className="btn-primary" href={pdf.url} target="_blank" rel="noreferrer">เปิดเต็มจอ / พิมพ์</a>}</>}>
    {pdf && <iframe className="ac-pdf" src={pdf.url} title={pdf.title} />}
  </Modal>;
  const warn: ReactNode = missing.length > 0 && <p className="ac-err no-print">หัวแบบยังไม่ครบ: {missing.join(" · ")} · <button className="ac-link" onClick={() => open("profile")}>กรอกที่เมนู 1.5</button></p>;
  const unsaved: ReactNode = !missing.length && !boot.profileSaved && <p className="ac-err no-print">ข้อมูลบริษัทบนหัวแบบยังไม่ได้ยืนยัน · <button className="ac-link" onClick={() => open("profile")}>ตรวจและกดบันทึกที่เมนู 1.5</button></p>;
  return { run, busy, view, warn: warn || unsaved };
}

/** เลือกสถานประกอบการ ("" = ทุกสาขา) · used = สาขาที่มีรายการในงวด (สาขาที่ยังไม่เปิดและไม่มีรายการไม่แสดง) */
function usePlaces(used: string[]) {
  const { boot } = useAcc();
  const hq = boot.places.find((x) => x.hq)?.name ?? "";
  const at = (b: string | null) => b || hq;
  const extra: Place[] = [...new Set(used)].filter((n) => n && !boot.places.some((x) => x.name === n)).map((name) => ({ name, no: "", hq: false, address: "", phone: "", open: false }));
  const list = [...boot.places, ...extra].filter((x) => x.hq || x.open || used.includes(x.name));
  return { list, at };
}
function PlaceChips({ list, value, onChange, all }: { list: Place[]; value: string; onChange: (v: string) => void; all?: boolean }) {
  return <div className="ac-chips no-print" role="group" aria-label="สถานประกอบการ">{all && <button className={value === "" ? "is-on" : ""} onClick={() => onChange("")}>ทุกสาขา</button>}
    {list.map((x) => <button key={x.name} className={value === x.name ? "is-on" : ""} onClick={() => onChange(x.name)}>{x.name} <i>{x.hq ? "สนญ." : x.no || "ไม่มีเลข"}</i></button>)}</div>;
}
const noNumber = (list: Place[]): ReactNode => { const m = list.filter((x) => !x.no); return m.length > 0 && <p className="ac-err no-print">ยังไม่มีเลขสาขา 5 หลัก: {m.map((x) => x.name).join(" · ")} · แบบจะเว้นช่องเลขสาขาไว้ · ใส่ที่ KIN Care › ใบแจ้งหนี้และใบเสร็จ › ข้อมูลผู้เสียภาษี (ตามใบ ภ.พ.20)</p>; };

type SRow = { id: string; jno: string; src: string; date: string; no: string; name: string; taxId: string; payerBranch: string; branch: string | null; base: number; vat: number; exempt: number; note?: string };
export function VatOut() {
  const { c, p, boot, showJournal } = useAcc();
  const { data, err } = useData<{ rows: SRow[] }>("vatout", { c, p });
  const F = useForm();
  const all = data?.rows ?? [], rows = all.filter((r) => r.vat || r.base);
  const [pl, setPl] = useState("");
  const P = usePlaces(all.map((r) => r.branch || boot.places.find((x) => x.hq)?.name || "")), mine = pl ? P.list.filter((x) => x.name === pl) : P.list.filter((x) => x.hq || rows.some((r) => P.at(r.branch) === x.name));
  const shown = all.filter((r) => !pl || P.at(r.branch) === pl), ex = r2(shown.reduce((n, r) => n + r.exempt, 0));
  const toVat = (r: SRow): VatRow => ({ date: r.date, no: r.no, name: r.name, taxId: r.taxId, branchNo: branch5(r.payerBranch, r.taxId), base: r.base, vat: r.vat });
  const view = rows.filter((r) => !pl || P.at(r.branch) === pl), list = view.map(toVat), odd = view.filter((r) => r.note);
  return (
    <div className="ac-stack">
      <Head n="8.1" title="รายงานภาษีขาย" sub={`เดือนภาษี ${periodTh(p)} · ค่าบริการ: ภาษีถึงกำหนดเมื่อรับเงิน · ยอดที่ไม่มี VAT ${fmt(ex)} บาท ไม่อยู่ในรายงานนี้ (ไปอยู่ช่อง 3 ของ ภ.พ.30)`}>
        <button className="ac-btn is-pri" disabled={F.busy || !data} onClick={() => F.run(`รายงานภาษีขาย ${c} ${pl || "แยกรายสาขา"} ${periodTh(p)}`, () => makeVatReport("sale", p, mine.map((x) => ({ pf: placeProfile(boot.profile, x), rows: rows.filter((r) => P.at(r.branch) === x.name).map(toVat) }))))}>{F.busy ? "กำลังสร้าง…" : "พิมพ์แบบสรรพากร"}</button>
      </Head>
      {F.warn}
      {noNumber(mine)}
      <PlaceChips all list={P.list} value={pl} onChange={setPl} />
      <Tools noPrint csv={() => [`ภาษีขาย-${c}-${p}`, ["สาขา", "วันที่", "เลขที่ใบกำกับ", "ผู้ซื้อ", "เลขผู้เสียภาษี", "สถานประกอบการ", "มูลค่า", "ภาษี"], view.map((r, i) => [P.at(r.branch), thDate(r.date), r.no, r.name, r.taxId, list[i].branchNo, String(r.base), String(r.vat)])]} />
      <Err msg={err} />
      {odd.length > 0 && <p className="ac-note">มี {odd.length} แถวที่ไม่ใช่ใบเสร็จรับเงินปกติ (ดูหมายเหตุใต้ชื่อ) · ตรวจกับรายงานภาษีขายของ KIN Care ก่อนยื่น</p>}
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันที่</th><th>เลขที่ใบกำกับภาษี</th><th>ผู้ซื้อ</th><th>เลขผู้เสียภาษี</th><th>สถานประกอบการ</th><th className="r">มูลค่าสินค้า/บริการ</th><th className="r">ภาษีมูลค่าเพิ่ม</th></tr></thead>
        <tbody>{view.map((r, i) => <tr key={r.id} className="is-click" onClick={() => showJournal(r.id)}><td>{thDate(r.date)}</td><td className="ac-mono">{r.no}</td><td>{r.name}<span className="ac-s">{[P.at(r.branch), r.note].filter(Boolean).join(" · ")}</span></td><td className="ac-mono">{r.taxId}</td><td className="ac-mono">{list[i].branchNo}</td><td className="r">{fmt(r.base)}</td><td className="r">{fmt(r.vat)}</td></tr>)}
          {!view.length && <tr><td colSpan={7} className="ac-empty">ไม่มีภาษีขายในงวดนี้</td></tr>}
          <tr className="tot"><td colSpan={5}>รวม</td><td className="r">{fmt(view.reduce((n, r) => n + r.base, 0))}</td><td className="r">{fmt(view.reduce((n, r) => n + r.vat, 0))}</td></tr></tbody></table>}
      {F.view}
    </div>
  );
}

type BRow = { no: string; date: string; branch: string | null; vendor_name: string; ref: string | null; sub: number; vat: number; tax_id: string | null; tax_branch: string | null };
export function VatIn() {
  const { c, p, boot } = useAcc();
  const { data, err } = useData<{ rows: BRow[] }>("vatin", { c, p });
  const F = useForm();
  const all = data?.rows ?? [];
  const [pl, setPl] = useState("");
  const P = usePlaces(all.map((r) => r.branch || boot.places.find((x) => x.hq)?.name || "")), mine = pl ? P.list.filter((x) => x.name === pl) : P.list.filter((x) => x.hq || all.some((r) => P.at(r.branch) === x.name));
  const toVat = (r: BRow): VatRow => ({ date: r.date, no: r.ref ?? "", name: r.vendor_name, taxId: r.tax_id ?? "", branchNo: branch5(r.tax_branch, r.tax_id), base: r.sub, vat: r.vat });
  const rows = all.filter((r) => !pl || P.at(r.branch) === pl), bad = rows.filter((r) => !r.tax_id || !r.ref), list = rows.map(toVat);
  return (
    <div className="ac-stack">
      <Head n="8.2" title="รายงานภาษีซื้อ" sub={`เดือนภาษี ${periodTh(p)} · จากใบตั้งหนี้ที่มี VAT (เมนู 3.2) · ใบที่เลือก "ส่วนกลาง" นับเป็นของสำนักงานใหญ่ · สาขาต้องตรงกับที่อยู่ผู้ซื้อในใบกำกับ`}>
        <button className="ac-btn is-pri" disabled={F.busy || !data} onClick={() => F.run(`รายงานภาษีซื้อ ${c} ${pl || "แยกรายสาขา"} ${periodTh(p)}`, () => makeVatReport("buy", p, mine.map((x) => ({ pf: placeProfile(boot.profile, x), rows: all.filter((r) => P.at(r.branch) === x.name).map(toVat) }))))}>{F.busy ? "กำลังสร้าง…" : "พิมพ์แบบสรรพากร"}</button>
      </Head>
      {F.warn}
      {noNumber(mine)}
      <PlaceChips all list={P.list} value={pl} onChange={setPl} />
      {bad.length > 0 && <p className="ac-err">{bad.length} ใบไม่มีเลขที่ใบกำกับหรือเลขผู้เสียภาษีผู้ขาย ใช้ขอคืนภาษีซื้อไม่ได้: {bad.map((r) => r.no).join(", ")}</p>}
      <Tools noPrint csv={() => [`ภาษีซื้อ-${c}-${p}`, ["สาขา", "วันที่", "เลขที่ใบกำกับของผู้ขาย", "ผู้ขาย", "เลขผู้เสียภาษี", "สถานประกอบการ", "มูลค่า", "ภาษี", "เลขที่ตั้งหนี้"], rows.map((r, i) => [P.at(r.branch), thDate(r.date), r.ref ?? "", r.vendor_name, r.tax_id ?? "", list[i].branchNo, String(r.sub), String(r.vat), r.no])]} />
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันที่</th><th>เลขที่ใบกำกับ</th><th>ผู้ขาย</th><th>เลขผู้เสียภาษี</th><th>สถานประกอบการ</th><th className="r">มูลค่า</th><th className="r">ภาษี</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.no}><td>{thDate(r.date)}</td><td className="ac-mono">{r.ref}<span className="ac-s">{r.no}</span></td><td>{r.vendor_name}<span className="ac-s">{P.at(r.branch)}</span></td><td className="ac-mono">{r.tax_id ?? <span className="ac-bad">ไม่มี</span>}</td><td className="ac-mono">{list[i].branchNo}</td><td className="r">{fmt(r.sub)}</td><td className="r">{fmt(r.vat)}</td></tr>)}
          {!rows.length && <tr><td colSpan={7} className="ac-empty">ไม่มีภาษีซื้อในงวดนี้</td></tr>}
          <tr className="tot"><td colSpan={5}>รวม</td><td className="r">{fmt(rows.reduce((n, r) => n + r.sub, 0))}</td><td className="r">{fmt(rows.reduce((n, r) => n + r.vat, 0))}</td></tr></tbody></table>}
      {F.view}
    </div>
  );
}

type PP = { base: number; exempt: number; out: number; inp: number; buyBase: number };
type P30 = PP & { byPlace: (PP & { name: string })[]; ledgerOut: number; ledgerIn: number; due: string[] };
export function PP30() {
  const { c, p, boot, open } = useAcc();
  const { data: total, err } = useData<P30>("pp30", { c, p });
  // แยกยื่น = เลือกทีละสถานประกอบการ · ยื่นรวม / แห่งเดียว = ยอดทั้งบริษัท
  const sep = boot.profile.vatMode === "separate";
  const P = usePlaces((total?.byPlace ?? []).filter((x) => x.base || x.exempt || x.out || x.inp).map((x) => x.name));
  const [pl, setPl] = useState(boot.places.find((x) => x.hq)?.name ?? "");
  const place = sep ? P.list.find((x) => x.name === pl) ?? P.list[0] : undefined;
  const data: PP | undefined = useMemo(() => (total ? (place ? total.byPlace.find((x) => x.name === place.name) ?? { base: 0, exempt: 0, out: 0, inp: 0, buyBase: 0 } : total) : undefined), [total, place?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  const pf = place ? placeProfile(boot.profile, place) : boot.profile;
  const F = useForm();
  // ช่องที่คนกรอก: ยกเว้น (แก้ได้) · อัตรา 0 · เครดิตยกมา · เงินเพิ่ม · เบี้ยปรับ
  const [x, setX] = useState<Record<"exempt" | "zero" | "carry" | "surcharge" | "penalty", string>>({ exempt: "", zero: "", carry: "", surcharge: "", penalty: "" });
  useEffect(() => { if (data) setX({ exempt: String(data.exempt || ""), zero: "", carry: "", surcharge: "", penalty: "" }); }, [data]);
  if (err) return <Err msg={err} />;
  if (!data || !total) return <Loading />;
  const n = (k: keyof typeof x) => r2(Math.max(0, Number(x[k]) || 0));
  const d: PP30Data = { period: p, salesTotal: r2(data.base + n("exempt") + n("zero")), zero: n("zero"), exempt: n("exempt"), vatOut: data.out, buyBase: data.buyBase, vatIn: data.inp, carry: n("carry"), surcharge: n("surcharge"), penalty: n("penalty") };
  const k = pp30Calc(d), off = Math.abs(total.ledgerOut - total.out) > 0.01 || Math.abs(total.ledgerIn - total.inp) > 0.01;
  const inp = (key: keyof typeof x, label: string) => <input type="number" min={0} step="0.01" className="r" aria-label={label} placeholder="0.00" value={x[key]} onChange={(e) => setX({ ...x, [key]: e.target.value })} />;
  const row = (no: string, t: ReactNode, v: ReactNode, cls = "") => <tr className={cls}><td className="c">{no}</td><td>{t}</td><td className="r">{v}</td></tr>;
  return (
    <div className="ac-stack">
      <Head n="8.3" title="ภ.พ.30" sub={`${boot.profile.name}${place ? ` · ${place.hq ? "สำนักงานใหญ่ " : "สาขา"}${place.name}` : ""} · เดือนภาษี ${periodTh(p)} · ยื่นภายใน ${thDate(total.due[0])} (ออนไลน์ ${thDate(total.due[1])})`}>
        <button className="ac-btn is-pri" disabled={F.busy} onClick={() => F.run(`ภ.พ.30 ${c} ${place?.name ?? ""} ${periodTh(p)}`, () => makePP30(pf, d))}>{F.busy ? "กำลังสร้าง…" : "พิมพ์แบบ ภ.พ.30"}</button>
      </Head>
      {F.warn}
      {place && noNumber(P.list)}
      {place && !place.hq && profileMissing(pf).length > 0 && <p className="ac-err no-print">ที่อยู่ของสาขา{place.name}ยังไม่ครบ: {profileMissing(pf).join(" · ")} · แก้ที่หน้าข้อมูลสาขาของ KIN Care</p>}
      {sep && <section className="ac-card"><h3>แยกยื่นรายสถานประกอบการ · ต้องยื่นแห่งละ 1 ใบ</h3><table className="ac-table"><thead><tr><th>สถานประกอบการ</th><th>เลขสาขา</th><th className="r">ภาษีขาย</th><th className="r">ภาษีซื้อ</th><th className="r">สุทธิเดือนนี้</th><th /></tr></thead>
        <tbody>{P.list.map((x) => { const v = total.byPlace.find((y) => y.name === x.name), n2 = r2((v?.out ?? 0) - (v?.inp ?? 0)); return <tr key={x.name} className="is-click" onClick={() => setPl(x.name)}><td>{x.name === place?.name ? <b>{x.name}</b> : x.name}{x.hq && <span className="ac-s">สำนักงานใหญ่</span>}</td><td className="ac-mono">{x.no || <span className="ac-bad">ไม่มี</span>}</td><td className="r">{fmt(v?.out ?? 0)}</td><td className="r">{fmt(v?.inp ?? 0)}</td><td className="r">{n2 < 0 ? `ชำระเกิน ${fmt(-n2)}` : fmt(n2)}</td><td className="r">{x.name === place?.name ? <span className="ac-tag is-ok">กำลังดู</span> : <button className="ac-link no-print">เปิดแบบ</button>}</td></tr>; })}</tbody></table></section>}
      {off && <p className="ac-err">ยอดในรายงานไม่ตรงกับบัญชี: ภาษีขาย {fmt(total.out)} / บัญชี {fmt(total.ledgerOut)} · ภาษีซื้อ {fmt(total.inp)} / บัญชี {fmt(total.ledgerIn)} · ตรวจรายการปรับปรุงก่อนยื่น</p>}
      <table className="ac-table is-pp30 is-form"><tbody>
        <tr className="sub"><td colSpan={3}>ภาษีขาย</td></tr>
        {row("1", "ยอดขายในเดือนนี้", fmt(d.salesTotal))}
        {row("2", "ลบ ยอดขายที่เสียภาษีในอัตราร้อยละ 0", inp("zero", "ยอดขายอัตราร้อยละ 0"))}
        {row("3", <>ลบ ยอดขายที่ได้รับยกเว้น<span className="ac-s">ระบบเติมค่าบริการที่ไม่มี VAT ที่รับเงินเดือนนี้ ({fmt(data.exempt)}) ไม่รวมเงินประกัน/มัดจำ · ให้นักบัญชียืนยันว่าเข้าเงื่อนไขยกเว้น</span></>, inp("exempt", "ยอดขายที่ได้รับยกเว้น"))}
        {row("4", "ยอดขายที่ต้องเสียภาษี (1 − 2 − 3)", fmt(k.l4))}
        {row("5", "ภาษีขายเดือนนี้", <b>{fmt(d.vatOut)}</b>)}
        <tr className="sub"><td colSpan={3}>ภาษีซื้อ</td></tr>
        {row("6", "ยอดซื้อที่มีสิทธินำภาษีซื้อมาหัก", fmt(d.buyBase))}
        {row("7", "ภาษีซื้อเดือนนี้", <b>{fmt(d.vatIn)}</b>)}
        <tr className="sub"><td colSpan={3}>ภาษีมูลค่าเพิ่ม</td></tr>
        {row("8", "ภาษีที่ต้องชำระเดือนนี้ (5 มากกว่า 7)", fmt(k.l8))}
        {row("9", "ภาษีที่ชำระเกินเดือนนี้ (5 น้อยกว่า 7)", fmt(k.l9))}
        {row("10", "ภาษีที่ชำระเกินยกมา (จาก ภ.พ.30 เดือนก่อน)", inp("carry", "ภาษีที่ชำระเกินยกมา"))}
        {row(k.l12 > 0 ? "12" : "11", k.l12 > 0 ? "ภาษีสุทธิ ชำระเกิน" : "ภาษีสุทธิ ต้องชำระ", fmt(k.l12 > 0 ? k.l12 : k.l11), "tot")}
        <tr className="sub"><td colSpan={3}>กรณียื่นเกินกำหนดเวลา</td></tr>
        {row("13", "เงินเพิ่ม", inp("surcharge", "เงินเพิ่ม"))}
        {row("14", "เบี้ยปรับ", inp("penalty", "เบี้ยปรับ"))}
        {row(k.l16 > 0 ? "16" : "15", k.l16 > 0 ? "รวมภาษีที่ชำระเกิน" : "รวมภาษี เงินเพิ่ม และเบี้ยปรับที่ต้องชำระ", fmt(k.l16 > 0 ? k.l16 : k.l15), "tot is-grand")}
      </tbody></table>
      <p className="ac-note">แบบที่พิมพ์เป็น<b>การยื่นปกติ</b> · {sep ? "แยกยื่นเป็นรายสถานประกอบการ" : boot.profile.vatMode === "joint" ? "ยื่นรวมกันที่สำนักงานใหญ่ ต้องมีใบแนบ ภ.พ.30 รายสาขาด้วย ซึ่งระบบยังพิมพ์ไม่ได้" : "ยอดรวมทั้งบริษัท"} · เปลี่ยนวิธียื่นที่ <button className="ac-link" onClick={() => open("profile")}>1.5</button> · ตรวจกับ <button className="ac-link" onClick={() => open("vatout")}>8.1</button> และ <button className="ac-link" onClick={() => open("vatin")}>8.2</button> ก่อนลงชื่อ</p>
      {F.view}
    </div>
  );
}

type W = { id: string; no: string; pv_no: string; date: string; vendor_name: string; vtype: string; sub: number; wht: number; wht_rate: number; lines: { desc: string }[]; tax_id: string | null; tax_branch: string | null; address: string | null };
export function Wht() {
  const { c, p, boot } = useAcc();
  const { data, err } = useData<{ rows: W[]; due: string[] }>("wht", { c, p });
  const F = useForm();
  const rows = data?.rows ?? [];
  const toRow = (r: W): WhtRow => ({ id: r.id, date: r.date, vendor: r.vendor_name, taxId: r.tax_id ?? "", branchNo: branch5(r.tax_branch, r.tax_id), address: r.address ?? "", desc: r.lines[0]?.desc ?? "", rate: r.wht_rate, base: r.sub, tax: r.wht, pv: r.pv_no });
  const g = { "3": rows.filter((r) => r.vtype === "บุคคลธรรมดา").map(toRow), "53": rows.filter((r) => r.vtype !== "บุคคลธรรมดา").map(toRow) };
  const sum = (xs: WhtRow[]) => r2(xs.reduce((n, r) => n + r.tax, 0));
  const kind = (r: W) => (r.vtype === "บุคคลธรรมดา" ? "3" : "53") as "3" | "53";
  const seq = (r: W) => whtPersons(g[kind(r)]).find((x) => x.pays.some((y) => y.id === r.id))?.seq ?? 1;
  const bad = rows.filter((r) => !r.tax_id || !r.address);
  const btn = (k: "3" | "53") => <button className="ac-btn is-pri" disabled={F.busy || !g[k].length} title={g[k].length ? "" : "ไม่มีรายการในงวดนี้"} onClick={() => F.run(`ภ.ง.ด.${k} ${c} ${periodTh(p)}`, () => makePnd(k, boot.profile, p, g[k]))}>พิมพ์ ภ.ง.ด.{k} + ใบแนบ</button>;
  return (
    <div className="ac-stack">
      <Head n="8.4" title="ภ.ง.ด.3 / 53 · หนังสือรับรอง 50 ทวิ" sub={`เดือนที่จ่าย ${periodTh(p)} · ภาษีที่เราหักผู้ขายตอนจ่ายเงิน${data ? ` · ยื่นภายใน ${thDate(data.due[0])} (ออนไลน์ ${thDate(data.due[1])})` : ""}`}>{btn("3")}{btn("53")}</Head>
      {F.warn}
      {bad.length > 0 && <p className="ac-err">ผู้ขายยังไม่มีเลขผู้เสียภาษีหรือที่อยู่ แบบจะเว้นว่าง: {[...new Set(bad.map((r) => r.vendor_name))].join(" · ")} (แก้ที่เมนู 3.1)</p>}
      <Tools noPrint csv={() => [`หัก-ณ-ที่จ่าย-${c}-${p}`, ["แบบ", "วันที่จ่าย", "ผู้ถูกหัก", "เลขผู้เสียภาษี", "ประเภทเงินได้", "อัตรา", "เงินได้", "ภาษี"], rows.map((r) => [`ภ.ง.ด.${kind(r)}`, thDate(r.date), r.vendor_name, r.tax_id ?? "", r.lines[0]?.desc ?? "", `${r.wht_rate}%`, String(r.sub), String(r.wht)])]} />
      <Err msg={err} />
      {!data ? <Loading /> : <>
        <div className="ac-kpis"><div className="ac-kpi"><small>ภ.ง.ด.3 (บุคคลธรรมดา)</small><b>{fmt(sum(g["3"]))}</b><span>{g["3"].length} รายการ</span></div><div className="ac-kpi"><small>ภ.ง.ด.53 (นิติบุคคล)</small><b>{fmt(sum(g["53"]))}</b><span>{g["53"].length} รายการ</span></div></div>
        <table className="ac-table"><thead><tr><th>แบบ</th><th>ลำดับ</th><th>วันที่จ่าย</th><th>ผู้ถูกหัก</th><th>ประเภทเงินได้</th><th className="r">เงินได้</th><th className="r">ภาษี</th><th /></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td><span className="ac-tag">ภ.ง.ด.{kind(r)}</span></td><td>{seq(r)}</td><td>{thDate(r.date)}</td><td>{r.vendor_name}<span className="ac-s ac-mono">{r.tax_id}</span></td><td>{r.lines[0]?.desc} ({r.wht_rate}%)</td><td className="r">{fmt(r.sub)}</td><td className="r">{fmt(r.wht)}</td>
            <td className="r"><button className="ac-btn" disabled={F.busy} onClick={() => F.run(`50 ทวิ ${r.pv_no}`, () => makeCert(boot.profile, toRow(r), seq(r), kind(r)))}>50 ทวิ</button></td></tr>)}
            {!rows.length && <tr><td colSpan={8} className="ac-empty">ไม่มีการหัก ณ ที่จ่ายในงวดนี้</td></tr>}</tbody></table>
      </>}
      <p className="ac-note">แบบที่พิมพ์เป็นการยื่นปกติ นำส่งตามมาตรา 3 เตรส · เงินเดือน (ภ.ง.ด.1) ยังไม่มีในระบบนี้</p>
      {F.view}
    </div>
  );
}

type VRow = { id: string; date: string; src: string; ref: string | null; descr: string; meta: { payer?: string } | null; amt: number };
export function WhtIn() {
  const { c, p, showJournal } = useAcc();
  const { data, err } = useData<{ rows: VRow[] }>("whtin", { c, p });
  const rows = (data?.rows ?? []).map((r) => ({ ...r, amt: -r.amt }));
  return (
    <div className="ac-stack">
      <Head n="8.5" title="ภาษีถูกหัก ณ ที่จ่าย" sub={`${periodTh(p)} · ลูกค้าบริษัทหักไว้ตอนจ่ายเรา · รายงานนี้ไม่มีแบบยื่น ใช้ตรวจกับหนังสือ 50 ทวิ ที่ลูกค้าออกให้ แล้วนำไปเครดิตภาษีตอนยื่น ภ.ง.ด.50`} />
      <Tools csv={() => [`ภาษีถูกหัก-${c}-${p}`, ["วันที่", "ใบเสร็จ", "ลูกค้า", "ภาษี"], rows.map((r) => [thDate(r.date), r.ref ?? "", r.meta?.payer ?? r.descr, String(r.amt)])]} />
      <Err msg={err} />
      {!data ? <Loading /> : <table className="ac-table"><thead><tr><th>วันที่</th><th>ใบเสร็จ</th><th>ลูกค้า</th><th>ที่มา</th><th className="r">ภาษีที่ถูกหัก</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="is-click" onClick={() => showJournal(r.id)}><td>{thDate(r.date)}</td><td className="ac-mono">{r.ref}</td><td>{r.meta?.payer ?? r.descr}</td><td><SrcTag src={r.src} /></td><td className="r">{fmt(r.amt)}</td></tr>)}
          {!rows.length && <tr><td colSpan={5} className="ac-empty">ไม่มีรายการในงวดนี้</td></tr>}
          <tr className="tot"><td colSpan={4}>รวม</td><td className="r">{fmt(rows.reduce((n, r) => n + r.amt, 0))}</td></tr></tbody></table>}
    </div>
  );
}

/* ---------------- 1.5 ข้อมูลบริษัท ---------------- */
const PF: [keyof Profile, string, string?][] = [["name", "ชื่อผู้ประกอบการ", "is-full"], ["taxId", "เลขผู้เสียภาษี 13 หลัก"], ["branchNo", "สาขาที่ (00000 = สำนักงานใหญ่)"], ["place", "ชื่อสถานประกอบการ (ว่าง = ชื่อบริษัท)", "is-full"],
  ["building", "อาคาร"], ["room", "ห้องเลขที่"], ["floor", "ชั้นที่"], ["village", "หมู่บ้าน"], ["no", "เลขที่ *"], ["moo", "หมู่ที่"], ["soi", "ตรอก/ซอย"], ["yaek", "แยก"], ["road", "ถนน"], ["tambon", "ตำบล/แขวง *"], ["amphoe", "อำเภอ/เขต *"], ["province", "จังหวัด *"], ["zip", "รหัสไปรษณีย์ *"], ["phone", "โทรศัพท์"], ["signer", "ชื่อผู้ลงนาม (พิมพ์ในวงเล็บ)"], ["position", "ตำแหน่งผู้ลงนาม"]];
export function ProfileView() {
  const { c, boot, toast, reloadBoot } = useAcc();
  const [f, setF] = useState<Profile>({ ...EMPTY_PROFILE, ...boot.profile });
  useEffect(() => setF({ ...EMPTY_PROFILE, ...boot.profile }), [boot.profile]);
  const save = async () => { try { await accPost("profile_save", { c, profile: f }); toast("บันทึกข้อมูลบริษัทแล้ว"); reloadBoot(); } catch (e) { toast((e as Error).message); } };
  return (
    <div className="ac-stack">
      <Head n="1.5" title="ข้อมูลบริษัท (หัวแบบภาษี)" sub="พิมพ์บน ภ.พ.30 · ภ.ง.ด.3/53 · 50 ทวิ · รายงานภาษี · กรอกให้ตรงกับใบทะเบียนภาษีมูลค่าเพิ่ม (ภ.พ.20)"><button className="ac-btn is-pri" onClick={save}>บันทึก</button></Head>
      {!boot.profileSaved && <p className="ac-note">ยังไม่ได้บันทึก · ระบบเติมจากข้อมูลสาขาที่ตั้งเป็นสำนักงานใหญ่ใน KIN Care ให้แล้ว · ตรวจให้ตรงกับ ภ.พ.20 ใส่ชื่อผู้ลงนาม แล้วกดบันทึก</p>}
      <div className="ac-card"><div className="ac-form is-4">{PF.map(([k, l, cls]) => <label key={k} className={`ac-field ${cls ?? ""}`}><span>{l}</span><input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
        <label className="ac-field is-full"><span>การยื่น ภ.พ.30</span><Pick label="การยื่น ภ.พ.30" value={f.vatMode} onChange={(v) => setF({ ...f, vatMode: v as Profile["vatMode"] })} options={[{ value: "separate", label: "แยกยื่นเป็นรายสาขา", sub: "แต่ละสถานประกอบการยื่นแบบของตัวเอง" }, { value: "joint", label: "ยื่นรวมที่สำนักงานใหญ่", sub: "ต้องได้รับอนุมัติจากสรรพากรแล้ว" }, { value: "", label: "มีสถานประกอบการแห่งเดียว", sub: "ไม่ติ๊กช่องสาขาในแบบ" }]} /></label></div></div>
      <section className="ac-card"><h3>สถานประกอบการ</h3><p className="ac-note">เลขสาขาและที่อยู่มาจาก KIN Care ที่เดียวกับที่พิมพ์ในใบกำกับภาษี · แก้เลขสาขาที่ ใบแจ้งหนี้และใบเสร็จ › ข้อมูลผู้เสียภาษี · แก้ที่อยู่ที่หน้าข้อมูลสาขา</p>
        <table className="ac-table"><thead><tr><th>สาขา</th><th>เลขสาขา</th><th>ที่อยู่</th><th>สถานะ</th></tr></thead><tbody>{boot.places.map((x) => <tr key={x.name}><td>{x.name}{x.hq && <span className="ac-s">สำนักงานใหญ่</span>}</td><td className="ac-mono">{x.no || <span className="ac-bad">ยังไม่มี</span>}</td><td className="ac-muted">{x.address || "-"}</td><td>{x.open ? "เปิด" : "ยังไม่เปิด"}</td></tr>)}</tbody></table></section>
    </div>
  );
}
