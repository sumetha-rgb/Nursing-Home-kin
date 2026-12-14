"use client";
/** ชิ้นส่วนที่ทุกหน้าในแอปบัญชีใช้ร่วมกัน: ข้อมูลกลาง (บริษัท งวด ผังบัญชี กฎ) · เรียก API · ตาราง · เลือกบัญชี · ดูรายการบัญชี */
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ACC_TYPE_TH, Account, CompanyCode, Rules, SRC_TH, fmt, lastDayOf, thDate } from "@/lib/account";
import { downloadCsv } from "@/lib/store";
import type { Place, Profile } from "@/lib/rdForms";
import { DateField, Modal } from "@/components/ui";
import { taxIdText } from "@/lib/taxInfo";
import { Pick } from "./Pick";

export type Boot = { accounts: Account[]; rules: Rules; branches: string[]; payAccounts: { name: string; detail: string | null; kind: string; branch_name: string; active: boolean }[]; companies: { code: CompanyCode; name: string }[]; locked: string[]; profile: Profile; profileSaved: boolean; places: Place[]; today: string; me: { name: string; role: string; canVoid: boolean } };
export type Ctx = { c: CompanyCode; p: string; boot: Boot; reloadBoot: () => Promise<void>; open: (id: string, params?: Record<string, string>) => void; toast: (m: string) => void; showJournal: (id: string) => void; branch: string; /** เพิ่มขึ้นเมื่อดึงเอกสารใหม่จาก KIN Care ได้ · ทุกหน้าโหลดยอดใหม่ */ ver: number; /** สั่งให้ทุกหน้าโหลดยอดใหม่ */ bump: () => void };
export const AccCtx = createContext<Ctx>(null as unknown as Ctx);
export const useAcc = () => useContext(AccCtx);

export async function accGet<T = Record<string, unknown>>(op: string, params: Record<string, string | undefined>): Promise<T> {
  const q = new URLSearchParams(Object.entries({ op, ...params }).filter(([, v]) => v !== undefined && v !== "") as [string, string][]);
  const r = await fetch(`/api/account?${q}`, { cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "โหลดข้อมูลไม่สำเร็จ");
  return d as T;
}
export async function accPost<T = Record<string, unknown>>(op: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op, ...body }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "บันทึกไม่สำเร็จ");
  return d as T;
}
/** โหลดข้อมูลของหน้า (โหลดใหม่เมื่อบริษัท/พารามิเตอร์เปลี่ยน) */
export function useData<T>(op: string, params: Record<string, string | undefined>) {
  const ver = useContext(AccCtx)?.ver ?? 0;
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState("");
  const key = JSON.stringify([op, params]);
  const load = useCallback(() => { accGet<T>(op, params).then((d) => { setData(d); setErr(""); }).catch((e) => setErr((e as Error).message)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [key]);
  useEffect(load, [load]);
  // เอกสารใหม่เข้ามาเบื้องหลัง: เปลี่ยนเฉพาะเมื่อข้อมูลต่างจริง ช่องที่กรอกค้างไว้จึงไม่ถูกล้าง
  const seen = useRef(ver);
  useEffect(() => { if (seen.current === ver) return; seen.current = ver; accGet<T>(op, params).then((d) => setData((o) => (JSON.stringify(o) === JSON.stringify(d) ? o : d))).catch(() => { /* รอบหน้าลองใหม่ */ }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ver]);
  return { data, err, reload: load };
}

export const accName = (accs: Account[], code: string) => { const a = accs.find((x) => x.code === code); return a ? `${a.code} ${a.name}` : code; };
export const Money = ({ v, zero = "" }: { v: number | null | undefined; zero?: string }) => <>{v ? fmt(v) : zero}</>;

/** ช่องวันที่ไทย (วว/ดด/พ.ศ. ปฏิทินไทย) ใช้แทนช่องวันที่ของเบราว์เซอร์ทุกจุด · ค่ายังเป็น YYYY-MM-DD */
export const DayField = (p: { value: string; onChange: (e: { target: { value: string } }) => void; min?: string; max?: string; "aria-label"?: string }) => <DateField {...p} required className="ac-date" />;

/** หัวกระดาษ (เห็นเฉพาะตอนพิมพ์): บริษัท เลขผู้เสียภาษี และเวลาที่สั่งพิมพ์ */
export function PrintHead({ title }: { title?: string }) {
  const { c, boot } = useAcc();
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const f = () => { if (at.current) { const t = new Date(Date.now() + 7 * 3600e3).toISOString(); at.current.textContent = `พิมพ์ ${thDate(t.slice(0, 10))} ${t.slice(11, 16)} น. โดย ${boot.me.name}`; } };
    f(); window.addEventListener("beforeprint", f);
    return () => window.removeEventListener("beforeprint", f);
  }, [boot.me.name]);
  return <div className="ac-ph"><div><b>{boot.companies.find((x) => x.code === c)?.name ?? c}</b>{boot.profile.taxId && <span>เลขประจำตัวผู้เสียภาษี {taxIdText(boot.profile.taxId)}</span>}</div><span ref={at} />{title && <h2>{title}</h2>}</div>;
}
/** ช่องลงชื่อท้ายรายงาน (เห็นเฉพาะตอนพิมพ์) */
export const Signs = () => <div className="ac-signs">{["ผู้จัดทำ", "ผู้ตรวจสอบ", "ผู้อนุมัติ"].map((x) => <div key={x}><i />{x}<span>วันที่ ....../....../......</span></div>)}</div>;

/** หัวหน้าจอ: เลขเมนู + ชื่อ + ปุ่มด้านขวา · sub = พิมพ์ด้วย · help = คำแนะนำบนจอ ไม่พิมพ์ */
export function Head({ n, title, sub, help, children }: { n: string; title: string; sub?: ReactNode; help?: ReactNode; children?: ReactNode }) {
  return <><PrintHead /><div className="ac-head"><div><h2><span>{n}</span>{title}</h2>{sub && <p>{sub}</p>}{help && <p className="no-print">{help}</p>}</div><div className="ac-head-r">{children}</div></div></>;
}
/** แถบเครื่องมือ: ช่วงวันที่ · พิมพ์ · ส่งออก Excel (CSV) */
export function Tools({ range, setRange, csv, noPrint, children }: { noPrint?: boolean; range?: { from: string; to: string }; setRange?: (r: { from: string; to: string }) => void; csv?: () => [string, string[], string[][]]; children?: ReactNode }) {
  return (<>
    {range && <p className="ac-span">ตั้งแต่วันที่ {thDate(range.from)} ถึงวันที่ {thDate(range.to)}</p>}
    <div className="ac-tools no-print">
      {!noPrint && <button type="button" className="ac-btn" onClick={() => window.print()}>พิมพ์</button>}
      {csv && <button type="button" className="ac-btn" onClick={() => { const [n, c, r] = csv(); downloadCsv(n, c, r); }}>ส่งออก Excel</button>}
      {range && setRange && <>
        <span className="ac-sep" />
        <label>ตั้งแต่ <DayField value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>ถึง <DayField value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
      </>}
      {children}
    </div>
  </>);
}
/** ช่วงวันที่ของหน้า: เริ่มที่งวดบัญชี (หรือช่วงที่ส่งมา) · เปลี่ยนงวดที่แถบบน = เปลี่ยนตาม */
export const useRange = (init?: { from?: string; to?: string }) => { const { p } = useAcc(); const was = useRef(p); const [r, setR] = useState({ from: init?.from || `${p}-01`, to: init?.to || lastDayOf(p) }); useEffect(() => { if (was.current === p) return; was.current = p; setR({ from: `${p}-01`, to: lastDayOf(p) }); }, [p]); return [r, setR] as const; };

export function Err({ msg }: { msg: string }) { return msg ? <p className="ac-err" role="alert">{msg}</p> : null; }
export function Loading() { return <p className="ac-empty">กำลังโหลด…</p>; }

/** เลือกบัญชีจากผังบัญชี (เฉพาะที่เปิดใช้ · กรองหมวดได้) */
export function AccSelect({ value, onChange, types, id, label }: { value: string; onChange: (v: string) => void; types?: string[]; id?: string; label?: string }) {
  const { boot } = useAcc();
  const list = boot.accounts.filter((a) => (a.active || a.code === value) && (!types || types.includes(a.type)));
  if (types) list.sort((a, b) => types.indexOf(a.type) - types.indexOf(b.type)); // หมวดที่ใช้บ่อยของช่องนั้นขึ้นก่อน
  return <Pick id={id} label={label ?? "บัญชี"} value={value} onChange={onChange} placeholder="เลือกบัญชี" clear="ล้างบัญชีที่เลือก" width={380} recent="kin-acc-recent" options={list.map((a) => ({ value: a.code, code: a.code, label: a.name, group: ACC_TYPE_TH[a.type], sub: a.active ? undefined : "ปิดใช้แล้ว" }))} />;
}
/** บัญชีเงิน (เงินสด/ธนาคาร/บัตร) สำหรับจ่ายหรือรับเงิน */
export const moneyAccounts = (accs: Account[]) => accs.filter((a) => a.active && a.type === "A" && /^11[12]/.test(a.code));

export function MoneyPick({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const { boot } = useAcc();
  return <Pick label={label} value={value} onChange={onChange} placeholder="เลือกบัญชีเงิน" width={340} options={moneyAccounts(boot.accounts).map((a) => ({ value: a.code, code: a.code, label: a.name }))} />;
}

export const SrcTag = ({ src }: { src: string }) => <span className={`ac-tag is-${src}`}>{SRC_TH[src] ?? src}</span>;

/** ตารางรายการบัญชี (เดบิต/เครดิต) */
export function LinesTable({ lines, accs }: { lines: { account: string; name?: string; dr: number; cr: number; memo?: string | null }[]; accs: Account[] }) {
  const d = lines.reduce((n, l) => n + (l.dr || 0), 0), c = lines.reduce((n, l) => n + (l.cr || 0), 0);
  return (
    <table className="ac-table">
      <thead><tr><th>บัญชี</th><th className="r">เดบิต</th><th className="r">เครดิต</th></tr></thead>
      <tbody>
        {lines.filter((l) => l.dr || l.cr).map((l, i) => <tr key={i}><td className={l.cr ? "pl-6" : ""}>{l.name ? `${l.account} ${l.name}` : accName(accs, l.account)}{l.memo && <span className="ac-s">{l.memo}</span>}</td><td className="r">{l.dr ? fmt(l.dr) : ""}</td><td className="r">{l.cr ? fmt(l.cr) : ""}</td></tr>)}
        <tr className="tot"><td>รวม {Math.abs(d - c) < 0.005 ? "· สมดุล ✓" : <b className="ac-bad">· ไม่สมดุล {fmt(Math.abs(d - c))}</b>}</td><td className="r">{fmt(d)}</td><td className="r">{fmt(c)}</td></tr>
      </tbody>
    </table>
  );
}

type JData = { j: Record<string, string | null>; lines: { account: string; name: string; dr: number; cr: number; memo: string | null }[]; orig: { id: string; no: string } | null };
/** หน้าต่างดูรายการบัญชี 1 รายการ (เปิดได้จากทุกหน้า) · กลับรายการได้เฉพาะที่บันทึกเอง */
export function JournalModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { c, boot, toast, showJournal, bump } = useAcc();
  const [d, setD] = useState<JData | null>(null);
  const [rev, setRev] = useState<string | null>(null);
  useEffect(() => { setD(null); setRev(null); if (id) accGet<JData>("journal", { c, id }).then(setD).catch((e) => toast((e as Error).message)); }, [id, c, toast]);
  const j = d?.j;
  const canRev = j && !j.reversed_by && ["jv", "open", "dep", "bank", "card"].includes(String(j.src));
  const doRev = async () => { if (!rev?.trim() || !id) return; try { const r = await accPost<{ no?: string }>("reverse", { c, id, reason: rev }); toast(`กลับรายการแล้ว · ${r.no ?? ""}`); bump(); onClose(); } catch (e) { toast((e as Error).message); } };
  return (
    <Modal open={!!id} title={j ? `รายการบัญชี ${j.no}` : "รายการบัญชี"} onClose={onClose} wide
      footer={<>{canRev && rev === null && <button className="btn-soft" onClick={() => setRev("")}>กลับรายการ</button>}{rev !== null && <button className="btn-primary" disabled={!rev.trim()} onClick={doRev}>ยืนยันกลับรายการ</button>}{d && rev === null && <button type="button" className="btn-soft" onClick={() => window.print()}>พิมพ์</button>}<button className="btn-soft" onClick={onClose}>ปิด</button></>}>
      {!d ? <Loading /> : <div className="ac-stack">
        <PrintHead title={`ใบสำคัญรายวัน เลขที่ ${j!.no}`} />
        <dl className="ac-kv">
          <dt>วันที่</dt><dd>{thDate(j!.date)}</dd><dt>ที่มา</dt><dd><SrcTag src={String(j!.src)} /> {j!.ref && <span className="ac-mono">{j!.ref}</span>}</dd>
          <dt>คำอธิบาย</dt><dd>{j!.descr}</dd>{j!.branch_name && <><dt>สาขา</dt><dd>{j!.branch_name}</dd></>}
          <dt>บันทึกโดย</dt><dd>{j!.created_by} · {thDate(j!.at)} {String(j!.at ?? "").slice(11)}</dd>
          {j!.reversed_by && <><dt>สถานะ</dt><dd><b className="ac-bad">ถูกกลับรายการแล้ว</b> <button className="ac-link" onClick={() => showJournal(String(j!.reversed_by))}>{j!.rev_no}</button></dd></>}
          {d.orig && <><dt>กลับรายการของ</dt><dd><button className="ac-link" onClick={() => showJournal(d.orig!.id)}>{d.orig.no}</button></dd></>}
        </dl>
        <LinesTable lines={d.lines} accs={boot.accounts} />
        <Signs />
        {rev !== null && <label className="ac-field"><span>เหตุผลที่กลับรายการ</span><input value={rev} onChange={(e) => setRev(e.target.value)} placeholder="เช่น ลงบัญชีผิด" autoFocus /></label>}
        {!canRev && !j!.reversed_by && j!.src !== "rev" && <p className="ac-note">{j!.src === "close" ? "รายการปิดบัญชีสิ้นปี ผู้บริหารยกเลิกได้ที่เมนู 1.2 งวดบัญชี (ท้ายหน้า)" : "รายการนี้มาจากเอกสาร แก้หรือยกเลิกที่เอกสารต้นทาง ระบบจะกลับรายการให้เอง"}</p>}
      </div>}
    </Modal>
  );
}
