"use client";
/** ขั้นตอนการทำงาน และการ์ดสิ่งที่ต้องทำวันนี้ (หน้าแรกของระบบจัดการ) · แยกจาก Core.tsx (2 ธ.ค. 2569) ให้แต่ละหน้าโหลดเฉพาะโค้ดของตัวเอง */
import Reserve from "@/components/Reserve";
import { useEffect, useState } from "react";
import Link from "next/link";
import Icon from "../Icon";
import { APPOINTMENTS, CONTRACTS, RESIDENTS } from "@/lib/mock";
import { useCrud } from "@/lib/store";
import { clinic } from "@/lib/clinic";
import { buildTodos, HomeData, runTodo, SAFETY_KEYS, TODO_ACT, TODO_AREAS, TodoItem } from "../dash/Todo";
import { apptIso, TH_MONTHS, upcomingAppts } from "@/lib/appointments";
import { useApp } from "@/lib/app";
import { ViewId } from "@/lib/nav";
import Occupancy from "../care/Occupancy";
import { useSession } from "@/lib/session";
import { seesAllBranches } from "@/lib/roles";
import { can } from "@/lib/perms";
import { MetricGrid, PageHeader, Section, Tabs } from "../ui";

/* ---------- ขั้นตอนการทำงาน ---------- */
/** link ว่าง = ขั้นที่ไม่มีเมนูให้ไป (เช่น กระดิ่งแจ้งเตือนมุมขวาบน) */
type Step = { t: string; d: string; link?: string; href?: string; go?: ViewId };

const ADMISSION: Step[] = [
  { t: "ประเมินและเสนอราคา", d: "ทำใบประเมินระดับการดูแลและใบเสนอราคา พิมพ์ให้ญาติพิจารณา", link: "ใบเสนอราคา / แผนดูแล", go: "quotations" },
  { t: "เปิดสัญญา", d: "กด \"ทำสัญญาจากใบนี้\" ที่ใบเสนอราคา ข้อมูลผู้รับบริการและราคาตามไปให้ ไม่ต้องกรอกซ้ำ", link: "สัญญาบริการ", go: "contracts" },
  { t: "เพิ่มผู้รับบริการเข้าห้อง", d: "เลือกห้องและเตียงที่ว่าง แล้วกด \"เพิ่มผู้รับบริการเข้าห้อง\"", link: "ห้องพักและเตียง", go: "rooms" },
  { t: "แรกรับและประเมิน", d: "เปิดประวัติผู้รับบริการ แท็บ \"แรกรับ/ประเมิน\" บันทึกอาการแรกรับ โรคประจำตัว และความเสี่ยง", link: "ผู้รับบริการ", go: "residents" },
  { t: "นำยาเข้าตะกร้า", d: "ยาที่ญาตินำมา ถ่ายรูปฉลากแล้วกรอกมื้อยา · ยาของศูนย์ เลือกเบิกจากคลังกลาง", link: "เปิดห้องยา", href: "/pharmacy?page=inventory" },
  { t: "ตั้งงานประจำ", d: "เพิ่มงานดูแลที่ทำซ้ำทุกวัน ระบบส่งเข้า KinApp ของพยาบาลให้เองทุกวัน", link: "มอบหมายและตรวจงาน", go: "tasks" },
];

const DAILY: Step[] = [
  { t: "เช็คเวรและการเข้างาน", d: "ดูว่าใครอยู่เวร ใครเช็คชื่อแล้ว ใครสายหรือยังไม่มา", link: "ตารางเวร", go: "roster" },
  { t: "ดูแจ้งเตือน", d: "กดกระดิ่งมุมขวาบน: สัญญาณชีพผิดปกติ และยาคลังกลางใกล้หมดหรือใกล้หมดอายุ" },
  { t: "มอบหมายงานเพิ่ม", d: "งานเฉพาะวันนี้นอกจากงานประจำ (งานประจำส่งเข้า KinApp เองแล้ว ไม่ต้องกดส่ง)", link: "มอบหมายและตรวจงาน", go: "tasks" },
  { t: "ทีมทำงานใน KinApp", d: "พยาบาลทำงานดูแล ให้ยา วัดสัญญาณชีพ ส่งเวร และส่งข่าวญาติจากมือถือ", link: "เปิด KinApp", href: "/staff" },
  { t: "ตรวจงานที่ส่งมา", d: "ดูรูปหลักฐานและรายละเอียดงานที่พยาบาลส่ง แล้วให้ดาว", link: "มอบหมายและตรวจงาน", go: "tasks" },
  { t: "ติดตามผล", d: "ความเห็นจากครอบครัวอยู่ที่เมนูเสียงจากครอบครัว · คะแนนรายคนรายเดือนอยู่ที่ KPI พนักงาน", link: "KPI พนักงาน", go: "kpi" },
];

function Steps({title,steps}:{title:string;steps:Step[]}) {
  const {go}=useApp();
  const {user}=useSession();
  // ซ่อนปุ่มไปเมนูที่ผู้ใช้ไม่มีสิทธิ์ (เช่น หัวหน้าพยาบาลไม่มีเมนูสัญญา)
  return <Section title={title} sub="แนวทางสำหรับทีม เพื่อให้การดูแลครบถ้วนในทุกขั้นตอน"><ol className="workflow-list">{steps.map((s,i)=><li key={s.t} className="workflow-step"><span className="step-number">{String(i+1).padStart(2,"0")}</span><div><h3>{s.t}</h3><p>{s.d}</p>{s.link&&(!s.go||(user&&can(user,s.go)))&&<button className="step-link" onClick={()=>s.go?go(s.go):s.href&&window.location.assign(s.href)}>{s.link}<Icon name="arrow" className="h-3.5 w-3.5" /></button>}</div></li>)}</ol></Section>;
}
export function Workflow() {
  const {go}=useApp();
  const [routine,setRoutine]=useState("งานประจำวัน");
  const {user}=useSession();
  // รับผู้รับบริการใหม่ เริ่มที่ใบเสนอราคา (ไม่มีสิทธิ์ = ไปเปิดสัญญาตรง · ไม่มีทั้งคู่ = ซ่อนปุ่ม)
  const admitTo=can(user,"quotations")?"quotations":can(user,"contracts")?"contracts":null;
  const {rows:residents}=useCrud("residents",RESIDENTS);
  const {rows:contracts}=useCrud("contracts",CONTRACTS);
  const {rows:apptRows}=useCrud("appointments",APPOINTMENTS);
  const upcoming=upcomingAppts(apptRows);
  const active=residents.filter(r=>r[5].startsWith("เข้าอยู่")).length;
  const today=new Date().toLocaleDateString("th-TH",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  return <>
    <PageHeader title={`สวัสดี ${user?.name??""}`.trim()} sub={<>{today}{user?.branch&&!seesAllBranches(user.role)?` · สาขา${user.branch}`:""}</>}
      actions={<><button className="btn-soft" onClick={()=>go("appointments")}><Icon name="calendar" className="h-4 w-4" /> ดูตารางนัดหมาย</button>{admitTo&&<button className="btn-primary" onClick={()=>go(admitTo)}><Icon name="plus" className="h-4 w-4" /> รับผู้รับบริการใหม่</button>}</>} />
    <TodayCards />
    <div className="overview-columns mt-8"><div className="space-y-4"><h2 className="text-[17px] font-medium text-gold-800">ภาพรวมศูนย์</h2><Occupancy /><MetricGrid items={[{label:"ผู้รับบริการทั้งหมด",value:residents.length,unit:"คน",note:"ข้อมูลผู้รับบริการในระบบ",icon:"user",accent:true},{label:"กำลังรับการดูแล",value:active,unit:"คน",note:"สถานะเข้าอยู่ในศูนย์",icon:"heart"},{label:"สัญญาที่ใช้งาน",value:contracts.filter(r=>r[5]==="ใช้งานอยู่").length,unit:"สัญญา",note:"ทะเบียนสัญญาบริการ",icon:"doc"},{label:"นัดหมายที่กำลังจะมาถึง",value:upcoming.length,unit:"นัด",note:"จากตารางนัดหมาย",icon:"calendar"}]} /></div>
      <aside className="overview-sidebar"><section className="card side-section"><h2 className="section-mini-title">นัดหมายที่กำลังมาถึง<Icon name="calendar" className="h-4 w-4 text-gold-400" /></h2>{upcoming.length?upcoming.slice(0,3).map(({r:a},i)=>{const d=apptIso(a[0]);return <div key={i} className="appointment-mini"><div className="appointment-date">{Number(d.slice(8,10))}<small>{TH_MONTHS[Number(d.slice(5,7))-1]}</small></div><div><strong>{a[2]}</strong><p>{(a[1]??"").slice(0,5)} น. · {a[3]}</p></div></div>;}):<p className="py-3 text-sm text-gold-500">ยังไม่มีนัดหมายที่กำลังจะมาถึง</p>}<button className="side-link" onClick={()=>go("appointments")}>ดูนัดหมายทั้งหมด<Icon name="arrow" className="h-4 w-4" /></button></section>{can(user,"app.staff")&&<Link href="/staff" className="card side-section mt-4 flex items-center gap-4"><span className="grid h-10 w-10 place-items-center rounded-xl bg-cream-100 text-gold-500"><Icon name="phone" /></span><span><strong className="block text-sm font-medium text-gold-700">พื้นที่ของทีมดูแล</strong><span className="text-xs text-gold-500">เปิด KinApp →</span></span></Link>}</aside></div>
    <details className="card mt-8 p-5 [&_summary::-webkit-details-marker]:hidden"><summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3"><span><strong className="block text-[17px] font-medium text-gold-800">เส้นทางการดูแล (คู่มือขั้นตอน)</strong><span className="text-sm text-gold-600">ขั้นตอนงานประจำวัน และการรับผู้รับบริการใหม่ · กดเพื่อเปิดดู</span></span><span className="btn-soft !py-2">เปิด / ปิดขั้นตอน</span></summary>
      <div className="mt-5"><div className="mb-4"><Tabs tabs={["งานประจำวัน","รับผู้รับบริการใหม่"]} value={routine} onChange={setRoutine} /></div><Steps title={routine==="งานประจำวัน"?"เริ่มวันอย่างเป็นระบบ":"ต้อนรับสมาชิกใหม่อย่างพร้อมดูแล"} steps={routine==="งานประจำวัน"?DAILY:ADMISSION} /></div></details>
  </>;
}

/* ---------- สิ่งที่ต้องทำวันนี้ (หน้าแรก) ---------- */
/** การ์ดเรื่องที่ต้องจัดการวันนี้ · ชุดเดียวกับแถบ "ต้องจัดการ" ในภาพรวมและรายงาน (components/dash/Todo.tsx) · ดึงใหม่ทุก 1 นาทีและตอนกลับมาที่หน้าต่าง
 *  หัว = เหลือกี่เรื่อง · ด่วนกี่เรื่อง · แถบเคลียร์แล้ว · ทำก่อน แบ่ง 2 ระดับ (ความปลอดภัยผู้รับบริการ → ต้องทำวันนี้)
 *  กล่องด้านอื่นกว้างตามจำนวนเรื่อง (ไม่มีช่องว่างเปล่า) · เรื่องที่เรียบร้อยย่อเป็นบรรทัดเดียว กดดูรายการ */
type Tier = "now" | "today" | "plan";
const TIER: Record<Tier, { name: string; hint: string }> = {
  now: { name: "ด่วน · ทำตอนนี้", hint: "ความปลอดภัยผู้รับบริการ และเรื่องที่เลยกำหนด" },
  today: { name: "วันนี้", hint: "ควรเสร็จภายในวันนี้" },
  plan: { name: "ติดตาม / วางแผน", hint: "ทำล่วงหน้าได้" },
};
/** เรื่องที่ทำล่วงหน้าได้ (ไม่ด่วน ไม่ค้างนาน) = ระดับติดตาม */
const PLAN_KEYS = ["gap", "room", "stock", "physioLow", "quoteCall", "signup", "debt60"];
/** ชื่อสั้นของด้านบนชิปกรอง (ลำดับเดียวกับ TODO_AREAS) */
const AREA_SHORT = ["ดูแลและทีม", "การเงิน", "ห้อง · ยา"];
const AREA_KEY = "kin-todo-area";

function TodayCards() {
  const { go } = useApp();
  const { user } = useSession();
  const [d, setD] = useState<HomeData | null>(null);
  useEffect(() => {
    const load = () => fetch("/api/clinic?op=home", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).then(setD).catch(() => {});
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60_000);
    window.addEventListener("focus", load);
    return () => { clearInterval(t); window.removeEventListener("focus", load); };
  }, []);
  const cards = d ? buildTodos(d, user) : [];
  const [more, setMore] = useState<string | null>(null);
  const roleArea = (r?: string) => (r === "Head Nurse" || r === "Nurse" || r === "Nurse Aide" ? 0 : r === "Cashier" || r === "Finance" ? 1 : null);
  const [area, setArea] = useState<number | null>(null);
  useEffect(() => {
    let v: string | null = null;
    try { v = localStorage.getItem(AREA_KEY); } catch { /* โหมดส่วนตัว */ }
    setArea(v === null ? roleArea(user?.role) : v === "all" ? null : Number(v));
  }, [user?.role]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickArea = (i: number | null) => { setArea(i); try { localStorage.setItem(AREA_KEY, i === null ? "all" : String(i)); } catch { /* ไม่จำก็ได้ */ } };
  // ระหว่างโหลด: จองพื้นที่เท่าครั้งก่อน (ภาพรวมศูนย์ด้านล่างไม่กระโดด)
  if (!d) return <Reserve id="today" loading fallback={560} label="กำลังโหลดสิ่งที่ต้องทำวันนี้…">{null}</Reserve>;
  if (!cards.length) return null;
  const open = cards.filter((c) => c.n > 0);
  /**
   * 3 ระดับตามเวลา (2 ธ.ค. 2569 · แทนกล่องแยกตามด้าน): ด่วน = ทำตอนนี้ · วันนี้ = ควรเสร็จในวันนี้ · ติดตาม = วางแผน/ล่วงหน้า (พับไว้)
   *  ด่วน = เรื่องที่ระบบตั้งว่าด่วน หรือความปลอดภัยผู้รับบริการ · ติดตาม = งานล่วงหน้า (จัดเวร ห้อง คลัง ใบเสนอราคา คอร์สใกล้หมด สมัครใหม่ หนี้เก่า)
   */
  const tierOf = (c: TodoItem): Tier => (c.urgent || SAFETY_KEYS.includes(c.key) ? "now" : PLAN_KEYS.includes(c.key) && !c.hot ? "plan" : "today");
  const areaOf = (c: TodoItem) => TODO_AREAS.findIndex((a) => a.keys.includes(c.key));
  const shownAreas = TODO_AREAS.map((a, i) => ({ i, name: AREA_SHORT[i] ?? a.name, n: open.filter((c) => areaOf(c) === i).length, any: cards.some((c) => areaOf(c) === i) })).filter((a) => a.any);
  const inArea = (c: TodoItem) => area === null || areaOf(c) === area;
  const list = open.filter(inArea);
  const byTier = (t: Tier) => list.filter((c) => tierOf(c) === t);
  const now = byTier("now"), today = byTier("today"), plan = byTier("plan");
  const done = cards.filter((c) => !c.n);
  const total = cards.length, cleared = done.length, pct = Math.round((cleared / total) * 100);
  const urgentAll = open.filter((c) => tierOf(c) === "now").length;
  const row = (c: TodoItem, t: Tier) => {
    const on = more === c.key, go2 = !!(c.view || c.href);
    return (
      <li key={c.key} className={`td2-row is-${t} ${on ? "is-open" : ""}`}>
        <div className="td-row">
          <button type="button" className="td-main" aria-expanded={on} onClick={() => setMore(on ? null : c.key)}>
            <span className="td2-n">{c.n}<small>{c.unit}</small></span>
            <span className="td-t">{c.title}{c.brief && <small className={c.hot ? "is-hot" : ""}>{c.brief}</small>}</span>
          </button>
          {go2 && <button type="button" className="td-go" onClick={() => runTodo(c, go)}><span>{c.key === "deposit" && c.cta === "ออกใบแจ้งหนี้" ? "ออกใบ" : TODO_ACT[c.key] ?? c.cta}</span><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>}
        </div>
        {on && <p className="td-more">{c.detail}</p>}
      </li>
    );
  };
  const tier = (t: Tier, items: TodoItem[]) => items.length > 0 && (
    <section className={`td2-tier is-${t}`} aria-label={TIER[t].name}>
      <h3><i aria-hidden />{TIER[t].name}<span>{items.length}</span><small>{TIER[t].hint}</small></h3>
      <ul className="td2-list">{items.map((c) => row(c, t))}</ul>
    </section>
  );
  return (
    <Reserve id="today" loading={false} fallback={560} label=""><section aria-labelledby="todo-h" className="td td2">
      <div className="td-head">
        <h2 id="todo-h">สิ่งที่ต้องทำวันนี้</h2>
        <p className="td-sum">{open.length ? <>เหลือ <b>{open.length}</b> เรื่อง</> : <b className="is-ok">เคลียร์ครบทุกเรื่องแล้ว</b>}
          {urgentAll > 0 && <em>ด่วน {urgentAll}</em>}</p>
        <div className="td-bar" role="img" aria-label={`เคลียร์แล้ว ${cleared} จาก ${total} เรื่อง`}>
          <span className="td-track"><i style={{ width: `${pct}%` }} /></span>
          <small>เคลียร์แล้ว {cleared} จาก {total} เรื่อง</small>
        </div>
      </div>
      {shownAreas.length > 1 && <div className="td2-chips" role="group" aria-label="กรองตามด้าน">
        <button type="button" aria-pressed={area === null} onClick={() => pickArea(null)}>ทั้งหมด <b>{open.length}</b></button>
        {shownAreas.map((a) => <button key={a.i} type="button" aria-pressed={area === a.i} onClick={() => pickArea(a.i)}>{a.name} <b>{a.n}</b></button>)}
      </div>}
      {tier("now", now)}
      {tier("today", today)}
      {plan.length > 0 && <details className="td2-plan" open={!now.length && !today.length}>
        <summary><i aria-hidden />ติดตาม / วางแผน <span>{plan.length}</span><small>ทำล่วงหน้าได้ · กดเพื่อดู</small></summary>
        <ul className="td2-list">{plan.map((c) => row(c, "plan"))}</ul>
      </details>}
      {list.length === 0 && <p className="td2-clear">✓ {area === null ? "ไม่มีเรื่องค้าง" : `ด้าน${shownAreas.find((a) => a.i === area)?.name ?? ""}ไม่มีเรื่องค้าง`}</p>}
      {done.length > 0 && <details className="td-done">
        <summary><b>✓ เรียบร้อย {done.length} เรื่อง</b><span>กดดูรายการ</span></summary>
        <ul>{done.map((c) => <li key={c.key}><b>{c.short}</b> {c.detail}</li>)}</ul>
      </details>}
    </section></Reserve>
  );
}
