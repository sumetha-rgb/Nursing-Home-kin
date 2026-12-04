"use client";
/**
 * KIN Account (/account) · หน้าตาแบบโปรแกรมบัญชี: เลขเมนู 1–9 · ต้นไม้เมนู · เปิดหลายแท็บ · ช่องพิมพ์เลขเมนู (เช่น 3.2 แล้ว Enter)
 *  เปิดแอปแล้วดึงเอกสารจาก KIN Care มาลงบัญชีให้ก่อน (เงียบ ๆ) · ผังบัญชี/กฎโหลดจากฐานข้อมูล แก้ในเมนู 1 แล้วทุกหน้าใช้ค่าใหม่ทันที
 */
import { ComponentType, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Login from "@/components/Login";
import CashierOnly from "@/components/CashierOnly";
import AppSwitcher from "@/components/AppSwitcher";
import InstallButton from "@/components/InstallButton";
import { AppProvider } from "@/lib/app";
import { can } from "@/lib/perms";
import { useSession, SessionUser } from "@/lib/session";
import { CompanyCode, DRAFT_EVENT, MENU, jvDraftKey, menuById, periodTh, todayTh } from "@/lib/account";
import { AccCtx, Boot, JournalModal, accGet, accPost } from "@/components/account/kit";
import { CmdBox, PeriodPick, Pick } from "@/components/account/Pick";
import { Rail, TabBar } from "@/components/account/Shell";
import { Chart, Dashboard, Periods, RulesView } from "@/components/account/Setup";
import { CardMoney } from "@/components/account/Card";
import { Modal } from "@/components/ui";
import { HistoryView } from "@/components/account/History";
import { Aging, CreditNotes, Invoices, Payments, SyncView } from "@/components/account/Sales";
import { Bills, Requests, Vendors } from "@/components/account/Purchase";
import { CashView } from "@/components/account/Cash";
import { Assets, DepRun, Recon } from "@/components/account/Money";
import { Balance, Journal, JvForm, Ledger, ProfitLoss, Trial } from "@/components/account/Books";
import { PP30, ProfileView, VatIn, VatOut, Wht, WhtIn } from "@/components/account/Tax";

type P = { params?: Record<string, string> };
const APAging = () => <Bills apOnly />;
const SCREENS: Record<string, ComponentType<P>> = {
  dash: Dashboard, periods: Periods, chart: Chart, rules: RulesView, profile: ProfileView, history: HistoryView, card: CardMoney,
  inv: Invoices, pays: Payments, cns: CreditNotes, aging: Aging, sync: SyncView,
  vendors: Vendors, bills: () => <Bills />, apaging: APAging, reqs: Requests,
  cash: CashView, recon: Recon, assets: Assets, deprun: DepRun,
  journal: Journal, jv: JvForm, ledger: Ledger,
  vatout: VatOut, vatin: VatIn, pp30: PP30, wht: Wht, whtin: WhtIn,
  tb: Trial, pl: ProfitLoss, bs: Balance,
};
type Tab = { id: string; key: string; params?: Record<string, string> };
const TABS_KEY = "kin-acc-tabs", SIDE_KEY = "kin-acc-side";

function App({ user, onLogout }: { user: SessionUser; onLogout: () => void }) {
  const [c, setC] = useState<CompanyCode>(() => { try { return (localStorage.getItem("kin-acc-co") as CompanyCode) || "KN"; } catch { return "KN"; } });
  // ต้นเดือน (วันที่ 1–10) เปิดที่งวดก่อน เพราะเป็นช่วงปิดงวดของเดือนที่แล้ว
  const [p, setP] = useState(() => { const t = todayTh(); if (Number(t.slice(8, 10)) > 10) return t.slice(0, 7); const [y, m] = t.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; });
  const [boot, setBoot] = useState<Boot | null>(null);
  const [err, setErr] = useState("");
  const [tabs, setTabs] = useState<Tab[]>(() => { try { const t = JSON.parse(localStorage.getItem(TABS_KEY) || "[]") as Tab[]; return t.filter((x) => SCREENS[x.id]).length ? t.filter((x) => SCREENS[x.id]) : [{ id: "dash", key: "dash" }]; } catch { return [{ id: "dash", key: "dash" }]; } });
  const [active, setActive] = useState(tabs[0]?.key ?? "dash");
  const [group, setGroup] = useState(() => menuById(tabs[0]?.id ?? "dash")?.n.split(".")[0] ?? "1");
  const [msg, setMsg] = useState<string | null>(null);
  const [jid, setJid] = useState<string | null>(null);
  const [branch] = useState("");
  const [synced, setSynced] = useState(false);
  const timer = useRef<number>();
  const [ver, setVer] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const [mini, setMini] = useState(() => { try { return localStorage.getItem(SIDE_KEY) === "mini"; } catch { return false; } });
  const fold = (v: boolean) => { setMini(v); try { localStorage.setItem(SIDE_KEY, v ? "mini" : ""); } catch { /* ไม่มีที่เก็บ */ } };
  // ความสูงแถบบนจริง (ยืดได้เมื่อจอแคบ) ให้เมนูซ้ายเกาะใต้แถบพอดี
  useEffect(() => { const el = bar.current; if (!el) return; const o = new ResizeObserver(() => el.parentElement?.style.setProperty("--ac-bar", `${el.offsetHeight}px`)); o.observe(el); return () => o.disconnect(); }, []);

  const toast = useCallback((m: string) => { setMsg(m); clearTimeout(timer.current); timer.current = window.setTimeout(() => setMsg(null), 3800); }, []);
  const reloadBoot = useCallback(async () => { try { setBoot(await accGet<Boot>("boot", { c })); setErr(""); } catch (e) { setErr((e as Error).message); } }, [c]);
  // เปิดแอป / สลับบริษัท: ดึงเอกสารใหม่จาก KIN Care ก่อน แล้วโหลดผังบัญชีและกฎ
  useEffect(() => {
    let live = true;
    setSynced(false);
    accPost("sync", { c }).catch(() => null).finally(() => { if (!live) return; setSynced(true); reloadBoot(); });
    try { localStorage.setItem("kin-acc-co", c); } catch { /* ไม่มีที่เก็บ */ }
    return () => { live = false; };
  }, [c, reloadBoot]);
  // เปิดค้างไว้ก็ตามทัน: ดึงใหม่ทุก 1 นาทีที่เห็นหน้าจอ และทันทีที่กลับมาที่หน้าต่าง
  useEffect(() => {
    let busy = false, at = Date.now();
    const pull = async () => {
      if (busy || document.visibilityState !== "visible" || Date.now() - at < 5000) return;
      busy = true;
      try { const r = await accPost<Record<string, number>>("sync", { c }); const n = r.inv + r.pay + r.cn + r.refund + r.reversed; if (n) { setVer((v) => v + 1); toast(`มีรายการใหม่จาก KIN Care ${n} รายการ · อัปเดตยอดแล้ว`); } } catch { /* รอบหน้าลองใหม่ */ }
      busy = false; at = Date.now();
    };
    const t = setInterval(pull, 60_000);
    window.addEventListener("focus", pull); document.addEventListener("visibilitychange", pull);
    return () => { clearInterval(t); window.removeEventListener("focus", pull); document.removeEventListener("visibilitychange", pull); };
  }, [c, toast]);
  useEffect(() => { try { localStorage.setItem(TABS_KEY, JSON.stringify(tabs)); } catch { /* ไม่มีที่เก็บ */ } }, [tabs]);

  const open = useCallback((id: string, params?: Record<string, string>) => {
    if (!SCREENS[id]) return;
    const key = params ? `${id}:${JSON.stringify(params)}` : id;
    setTabs((t) => (t.some((x) => x.key === key) ? t : [...t, { id, key, params }]));
    setActive(key);
    setGroup(menuById(id)?.n.split(".")[0] ?? "1");
  }, []);
  // ร่าง 7.2 ของบริษัทที่เปิดอยู่: จุดที่แท็บ และถามก่อนปิดแท็บ
  const dk = jvDraftKey(c, user.name);
  const [draft, setDraft] = useState(false);
  const [ask, setAsk] = useState<(() => void) | null>(null);
  useEffect(() => { const f = () => { try { setDraft(!!localStorage.getItem(dk)); } catch { setDraft(false); } }; f(); window.addEventListener(DRAFT_EVENT, f); return () => window.removeEventListener(DRAFT_EVENT, f); }, [dk]);
  const guard = (closing: Tab[], fn: () => void) => (draft && closing.some((x) => x.id === "jv") ? setAsk(() => fn) : fn());
  const close = (key: string) => setTabs((t) => { const n = t.filter((x) => x.key !== key); const next = n.length ? n : [{ id: "dash", key: "dash" }]; if (key === active) setActive(next[next.length - 1].key); return next; });
  const ctx = useMemo(() => (boot ? { c, p, boot, reloadBoot, open, toast, showJournal: setJid, branch, ver, bump: () => setVer((v) => v + 1) } : null), [c, p, boot, reloadBoot, open, toast, branch, ver]);
  const cur = tabs.find((t) => t.key === active) ?? tabs[0];
  const Screen = SCREENS[cur.id];
  const keep = (key?: string) => { const n = tabs.filter((x) => x.key === key), next = n.length ? n : [{ id: "dash", key: "dash" }]; setTabs(next); setActive(next[0].key); setGroup(menuById(next[0].id)?.n.split(".")[0] ?? "1"); };

  return (
    <div className="ac-app">
      <div ref={bar} className="ac-bar">
      <header className="ac-top no-print">
        <a href="/account" className="ac-brand"><b>KIN</b><span>Account</span></a>
        <CmdBox onOpen={open} />
        <span className="ac-grow" />
        <div className="ac-co"><Pick label="บริษัท" width={320} value={c} onChange={(v) => setC(v as CompanyCode)} options={(boot?.companies ?? [{ code: "KN", name: "KN" }, { code: "KO", name: "KO" }]).map((x) => ({ value: x.code, code: x.code, label: x.name.replace(/^บริษัท\s*/, "").replace(/\s*จำกัด.*$/, "") }))} /></div>
        <PeriodPick value={p} onChange={setP} locked={boot?.locked ?? []} today={todayTh()} />
        <span className="ac-user">{user.name}</span>
        <AppSwitcher user={user} current="account" />
        <button className="ac-logout" onClick={onLogout}>ออก</button>
      </header>
      <nav className="ac-menubar no-print" aria-label="หมวดเมนู">{MENU.map((g) => <button key={g.n} className={g.n === group ? "is-on" : ""} onClick={() => { setGroup(g.n); open(g.items[0].id); }}><i>{g.n}</i>{g.t}</button>)}</nav>
      </div>
      <div className={`ac-body ${mini ? "is-mini" : ""}`}>
        <aside className="ac-tree no-print" aria-label="เมนู">
          <button type="button" className="ac-fold" aria-expanded={!mini} aria-label={mini ? "กางเมนู" : "ย่อเมนู"} title={mini ? "กางเมนู" : "ย่อเมนู"} onClick={() => fold(!mini)}><span aria-hidden="true">{mini ? "»" : "«"}</span>{!mini && "ย่อเมนู"}</button>
          {mini ? <Rail cur={cur.id} onOpen={open} /> : <>
          {MENU.map((g) => <details key={g.n} open={g.n === group}>
            <summary onClick={(e) => { e.preventDefault(); setGroup(g.n === group ? "" : g.n); }}><i>{g.n}</i>{g.t}</summary>
            {g.items.map((m) => <button key={m.id} className={cur.id === m.id ? "is-on" : ""} onClick={() => open(m.id)}><i>{m.n}</i><span>{m.t}</span>{m.kin && <em>KIN</em>}</button>)}
          </details>)}
          <p className="ac-tree-note">{synced ? "ดึงรายการจาก KIN Care แล้ว" : "กำลังดึงรายการจาก KIN Care…"}</p></>}
          <InstallButton name="KIN Account" className="side-install" />
        </aside>
        <main className="ac-main">
          <TabBar tabs={tabs.map((t) => ({ key: t.key, n: menuById(t.id)?.n ?? "", t: `${menuById(t.id)?.t ?? ""}${t.params?.account ? ` ${t.params.account}` : ""}`, draft: draft && t.id === "jv" }))} cur={cur.key} onPick={(k) => { setActive(k); setGroup(menuById(tabs.find((t) => t.key === k)?.id ?? "")?.n.split(".")[0] ?? group); }} onClose={(k) => guard(tabs.filter((x) => x.key === k), () => close(k))} onKeep={(k) => guard(tabs.filter((x) => x.key !== k), () => keep(k))} />
          <div className="ac-page">
            {err ? <p className="ac-err">{err}</p> : !ctx ? <p className="ac-empty">กำลังเตรียมข้อมูลบัญชี…</p> : <AccCtx.Provider value={ctx}><Screen key={`${c}:${cur.key}`} params={cur.params} /><JournalModal id={jid} onClose={() => setJid(null)} /></AccCtx.Provider>}
          </div>
        </main>
      </div>
      <Modal open={!!ask} title="มีร่างรายการปรับปรุงที่ยังไม่บันทึก" onClose={() => setAsk(null)} footer={<><button type="button" className="btn-soft" onClick={() => setAsk(null)}>ไม่ปิดแท็บ</button><button type="button" className="btn-soft" onClick={() => { const f = ask; setAsk(null); f?.(); window.setTimeout(() => { try { localStorage.removeItem(dk); } catch { /* ไม่มีที่เก็บ */ } window.dispatchEvent(new Event(DRAFT_EVENT)); }, 0); }}>ทิ้งร่างแล้วปิด</button><button type="button" className="btn-primary" onClick={() => { const f = ask; setAsk(null); f?.(); }}>เก็บร่างแล้วปิด</button></>}>
        <p>เก็บร่างไว้ได้ เปิดเมนู 7.2 อีกครั้งจะกรอกต่อจากเดิม</p>
      </Modal>
      {msg && <div className="ac-toast" role="status">{msg}</div>}
    </div>
  );
}

export default function AccountApp() {
  const { user, ready, setUser, logout } = useSession();
  if (!ready) return <main className="grid min-h-dvh place-items-center text-sm text-gold-500">กำลังตรวจสอบการเข้าสู่ระบบ…</main>;
  return <AppProvider go={() => {}}>{user && !can(user, "app.account") ? <CashierOnly user={user} app="account" onLogout={logout} /> : user ? <App user={user} onLogout={logout} /> : <Login onLogin={setUser} />}</AppProvider>;
}
