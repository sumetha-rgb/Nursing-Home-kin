"use client";
/** หน้างานวันนี้ (หน้าแรกของระบบจัดการ) และคู่มือขั้นตอน · แยกจาก Core.tsx (2 ธ.ค. 2569) ให้แต่ละหน้าโหลดเฉพาะโค้ดของตัวเอง
 *  แบบใหม่ 14 ธ.ค. 2569 (แบบที่ 1): แถบครีมทองบอกว่าวันนี้เหลือกี่เรื่อง ด่วนกี่เรื่อง + ตัวเลขหลัก · รายการเรียงตามความด่วน · แถบข้าง เวร งานของทีม นัดหมาย */
import Reserve from "@/components/Reserve";
import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import Icon from "../Icon";
import { APPOINTMENTS, RESIDENTS } from "@/lib/mock";
import { useCrud } from "@/lib/store";
import { buildTodos, HomeData, runTodo, SAFETY_KEYS, TODO_ACT, TODO_AREAS, TodoItem } from "../dash/Todo";
import { apptIso, apptKey, TH_MONTHS, upcomingAppts } from "@/lib/appointments";
import { useApp } from "@/lib/app";
import { ViewId } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { ROLE_INFO, seesAllBranches } from "@/lib/roles";
import { can } from "@/lib/perms";
import { branchBeds, roomInfos } from "@/lib/rooms";
import { bkkToday } from "@/lib/servicePeriod";
import { Section, Tabs } from "../ui";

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
  const [routine,setRoutine]=useState("งานประจำวัน");
  return <>
    <TodayBoard />
    <details className="card mt-8 p-5 [&_summary::-webkit-details-marker]:hidden"><summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3"><span><strong className="block text-[17px] font-medium text-gold-800">เส้นทางการดูแล (คู่มือขั้นตอน)</strong><span className="text-sm text-gold-600">ขั้นตอนงานประจำวัน และการรับผู้รับบริการใหม่ · กดเพื่อเปิดดู</span></span><span className="btn-soft !py-2">เปิด / ปิดขั้นตอน</span></summary>
      <div className="mt-5"><div className="mb-4"><Tabs tabs={["งานประจำวัน","รับผู้รับบริการใหม่"]} value={routine} onChange={setRoutine} /></div><Steps title={routine==="งานประจำวัน"?"เริ่มวันอย่างเป็นระบบ":"ต้อนรับสมาชิกใหม่อย่างพร้อมดูแล"} steps={routine==="งานประจำวัน"?DAILY:ADMISSION} /></div></details>
  </>;
}

/* ---------- งานวันนี้ (หน้าแรก) ---------- */
/** 3 ระดับตามเวลา: ด่วน = ทำตอนนี้ (การ์ดแดง) · วันนี้ = ควรเสร็จในวันนี้ (แถวในกล่อง) · ติดตาม = ทำล่วงหน้าได้ (ปุ่มเม็ดยา) */
type Tier = "now" | "today" | "plan";
/** เรื่องที่ทำล่วงหน้าได้ (ไม่ด่วน ไม่ค้างนาน) = ระดับติดตาม */
const PLAN_KEYS = ["gap", "room", "stock", "physioLow", "quoteCall", "signup", "debt60"];
/** ชื่อสั้นของด้านบนชิปกรองและป้ายด้านในแถว (ลำดับเดียวกับ TODO_AREAS) */
const AREA_SHORT = ["ดูแลและทีม", "การเงิน", "ห้อง · ยา"];
const AREA_KEY = "kin-todo-area";
const tierOf = (c: TodoItem): Tier => (c.urgent || SAFETY_KEYS.includes(c.key) ? "now" : PLAN_KEYS.includes(c.key) && !c.hot ? "plan" : "today");
const areaOf = (c: TodoItem) => TODO_AREAS.findIndex((a) => a.keys.includes(c.key));
const actOf = (c: TodoItem) => (c.key === "deposit" && c.cta === "ออกใบแจ้งหนี้" ? "ออกใบ" : TODO_ACT[c.key] ?? c.cta);
const baht = (v: number) => Math.round(v).toLocaleString("en-US");
const ago = (min: number) => (min >= 1440 ? `${Math.floor(min / 1440)} วัน` : min >= 60 ? `${Math.floor(min / 60)} ชม. ${min % 60 ? `${min % 60} นาที` : ""}`.trim() : `${min} นาที`);
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((n, x) => n + f(x), 0);
/** ชื่อเวรในตารางเวร ("เช้า" / "ดึก") → เรียงเช้าก่อน */
const SHIFT_ORDER = (s: string) => (s === "เช้า" ? 0 : s === "ดึก" ? 1 : 2);

type TileT = { k: string; label: string; v: ReactNode; of?: string; note?: string; bad?: boolean; to?: ViewId };

function TodayBoard() {
  const { go } = useApp();
  const { user } = useSession();
  const exec = seesAllBranches(user?.role);
  // รับผู้รับบริการใหม่ เริ่มที่ใบเสนอราคา (ไม่มีสิทธิ์ = ไปเปิดสัญญาตรง · ไม่มีทั้งคู่ = ซ่อนปุ่ม)
  const admitTo = can(user, "quotations") ? "quotations" : can(user, "contracts") ? "contracts" : null;
  const [d, setD] = useState<HomeData | null>(null);
  const [at, setAt] = useState("");
  useEffect(() => {
    const load = () => fetch("/api/clinic?op=home", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).then((x) => { setD(x); setAt(new Date().toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })); }).catch(() => {});
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60_000);
    window.addEventListener("focus", load);
    return () => { clearInterval(t); window.removeEventListener("focus", load); };
  }, []);
  const rooms = useCrud("rooms", []);
  const residents = useCrud("residents", RESIDENTS);
  const { rows: apptRows } = useCrud("appointments", APPOINTMENTS);
  const beds = branchBeds(roomInfos(rooms.rows, residents.rows));
  const [more, setMore] = useState<string | null>(null);
  const roleArea = (r?: string) => (r === "Head Nurse" || r === "Nurse" || r === "Nurse Aide" ? 0 : r === "Cashier" || r === "Finance" ? 1 : null);
  const [area, setArea] = useState<number | null>(null);
  useEffect(() => {
    let v: string | null = null;
    try { v = localStorage.getItem(AREA_KEY); } catch { /* โหมดส่วนตัว */ }
    setArea(v === null ? roleArea(user?.role) : v === "all" ? null : Number(v));
  }, [user?.role]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickArea = (i: number | null) => { setArea(i); try { localStorage.setItem(AREA_KEY, i === null ? "all" : String(i)); } catch { /* ไม่จำก็ได้ */ } };

  const cards = d ? buildTodos(d, user) : [];
  const open = cards.filter((c) => c.n > 0);
  const inArea = (c: TodoItem) => area === null || areaOf(c) === area;
  const list = open.filter(inArea);
  const byTier = (t: Tier) => list.filter((c) => tierOf(c) === t);
  const now = byTier("now"), today = byTier("today"), plan = byTier("plan");
  const done = cards.filter((c) => !c.n);
  const total = cards.length, cleared = done.length, pct = total ? Math.round((cleared / total) * 100) : 100;
  const urgentAll = open.filter((c) => tierOf(c) === "now").length;
  const shownAreas = TODO_AREAS.map((a, i) => ({ i, name: AREA_SHORT[i] ?? a.name, n: open.filter((c) => areaOf(c) === i).length, any: cards.some((c) => areaOf(c) === i) })).filter((a) => a.any);

  /* ตัวเลขหลักในแถบบน */
  const bedSum = { cap: sum(beds, (b) => b.capacity), people: sum(beds, (b) => b.people), free: sum(beds, (b) => b.free) };
  const shift = d?.onShift ?? [];
  const started = shift.filter((s) => s.started);
  const missing = d?.checkin ?? [];
  const tasks = d?.taskDay ?? [];
  const tTotal = sum(tasks, (t) => t.total), tDone = sum(tasks, (t) => t.done);
  const todayIso = bkkToday();
  const apptToday = apptRows.filter((r) => apptIso(r[0]) === todayIso).sort((a, b) => apptKey(a).localeCompare(apptKey(b)));
  const nextAppt = upcomingAppts(apptRows)[0]?.r;
  const nextToday = nextAppt && apptIso(nextAppt[0]) === todayIso ? nextAppt : undefined;
  const tiles: TileT[] = [];
  if (beds.length) tiles.push({ k: "bed", label: exec ? "ผู้พักรวมทุกสาขา" : "ผู้พักอยู่", v: bedSum.people, of: `/${bedSum.cap} เตียง`, note: `เข้าพัก ${bedSum.cap ? Math.round((bedSum.people / bedSum.cap) * 100) : 0}% · ว่าง ${bedSum.free} เตียง`, to: "rooms" });
  if (d?.onShift) tiles.push({ k: "shift", label: "เข้าเวรแล้ว", v: started.filter((s) => s.in).length, of: `/${started.length} คน`, note: !shift.length ? "วันนี้ยังไม่ได้จัดเวร" : missing.length ? `ยังไม่มา ${missing.length} คน` : started.length ? "มาครบแล้ว" : "ยังไม่ถึงเวลาเข้าเวร", bad: missing.length > 0, to: "roster" });
  if (d?.taskDay) tiles.push({ k: "task", label: "งานดูแลส่งแล้ว", v: tDone, of: `/${tTotal} งาน`, note: d.late?.length ? `เลยเวลา ${d.late.length} งาน` : tTotal ? "ไม่มีงานเลยเวลา" : "วันนี้ยังไม่มีงาน", bad: !!d.late?.length, to: "tasks" });
  if (d?.alerts) tiles.push({ k: "alert", label: "ค่าผิดปกติรอรับทราบ", v: d.alerts.n, of: "รายการ", note: d.alerts.n ? `ค้างนานสุด ${ago(d.alerts.oldest)}` : "รับทราบครบแล้ว", bad: d.alerts.n > 0, to: "health_logs" });
  if (exec && d?.bills) tiles.push({ k: "bill", label: "ค้างชำระ", v: baht(d.bills.sum), of: "บาท", note: d.bills.n ? `${d.bills.n} ใบ${d.debt60?.n ? ` · เกิน 60 วัน ${baht(d.debt60.sum)}` : ""}` : "ไม่มีใบค้างชำระ", bad: !!d.debt60?.n, to: "billing" });
  else tiles.push({ k: "appt", label: "นัดหมายวันนี้", v: apptToday.length, of: "นัด", note: nextToday ? `ถัดไป ${(nextToday[1] ?? "").slice(0, 5)} น.` : apptToday.length ? "ผ่านไปครบแล้ว" : "ไม่มีนัดวันนี้", to: "appointments" });

  /* ผู้บริหาร: สรุปรายสาขา */
  const of = (b: string) => (x: { branch?: string }) => x.branch === b;
  const branchNames = [...new Set([...beds.map((b) => b.branch), ...shift.map((s) => s.branch), ...tasks.map((t) => t.branch), ...(d?.alertsBy ?? []).map((a) => a.branch)].filter(Boolean))];
  const branches = exec && d ? branchNames.map((b) => {
    const alerts = d.alertsBy?.find(of(b))?.n ?? 0, late = (d.late ?? []).filter(of(b)).length, miss = missing.filter(of(b)).length, inc = (d.incidents ?? []).filter(of(b)).length;
    const bed = beds.find((x) => x.branch === b), tk = tasks.filter(of(b)), st = shift.filter((s) => s.branch === b && s.started), bill = d.billsBy?.find(of(b));
    const why = [alerts && `ค่าผิดปกติ ${alerts}`, late && `งานเลยเวลา ${late}`, miss && `ยังไม่เช็คชื่อ ${miss}`, inc && `เหตุการณ์ ${inc}`].filter(Boolean) as string[];
    return { b, urgent: alerts + late + miss + inc, why, bed, tDone: sum(tk, (t) => t.done), tTotal: sum(tk, (t) => t.total), inN: st.filter((s) => s.in).length, stN: st.length, bill };
  }).sort((x, y) => y.urgent - x.urgent || x.b.localeCompare(y.b, "th")) : [];
  const hotBranches = branches.filter((b) => b.urgent > 0);

  const dateText = new Date().toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
  const who = user ? `${ROLE_INFO[user.role]?.th ?? ""}${exec ? " · ทุกสาขา" : user.branch ? ` สาขา${user.branch}` : ""}` : "";
  const headline = !d ? <>กำลังโหลดงานวันนี้…</>
    : exec && branches.length > 1 ? (hotBranches.length
      ? <>วันนี้ต้องดู {hotBranches.length} สาขา <span className="tw-hot">{hotBranches.length === 1 ? `${hotBranches[0].b} มีรายการด่วนค้าง ${hotBranches[0].urgent} รายการ` : `มีรายการด่วนค้างรวม ${sum(hotBranches, (b) => b.urgent)} รายการ`}</span></>
      : <>ทุกสาขาไม่มีเรื่องด่วน <span>เหลือ {open.length} เรื่องที่ต้องตาม</span></>)
    : !open.length ? <>วันนี้เคลียร์ครบทุกเรื่องแล้ว</>
    : <>วันนี้เหลือ {open.length} เรื่อง {urgentAll ? <span className="tw-hot">ด่วน {urgentAll} เรื่องต้องทำตอนนี้</span> : <span>ไม่มีเรื่องด่วน</span>}</>;

  const row = (c: TodoItem) => {
    const on = more === c.key, go2 = !!(c.view || c.href);
    return (
      <li key={c.key} className={on ? "is-open" : ""}>
        <div className="tw-row">
          <button type="button" className="tw-row-main" aria-expanded={on} onClick={() => setMore(on ? null : c.key)}>
            <span className="tw-n">{c.n}<small>{c.unit}</small></span>
            <span className="tw-t">{c.title}{c.brief && <small className={c.hot ? "is-hot" : ""}>{c.brief}</small>}</span>
            {area === null && areaOf(c) >= 0 && <span className="tw-area">{AREA_SHORT[areaOf(c)]}</span>}
          </button>
          {go2 && <button type="button" className="tw-go" onClick={() => runTodo(c, go)}>{actOf(c)}</button>}
        </div>
        {on && <p className="tw-more">{c.detail}</p>}
      </li>
    );
  };

  return (
    <div className="tw">
      <section className="tw-band" aria-labelledby="tw-h">
        <p className="tw-hello">สวัสดี{user?.name ? `คุณ${user.name.replace(/^คุณ/, "")}` : ""}{who && ` · ${who}`} · {dateText}{at && ` · อัปเดต ${at}`}</p>
        <div className="tw-top">
          <h1 id="tw-h">{headline}</h1>
          <div className="tw-acts">
            <button type="button" className="tw-btn-soft" onClick={() => go("appointments")}><Icon name="calendar" className="h-4 w-4" /> ตารางนัดหมาย</button>
            {admitTo && <button type="button" className="tw-btn" onClick={() => go(admitTo)}><Icon name="plus" className="h-4 w-4" /> รับผู้รับบริการใหม่</button>}
          </div>
        </div>
        {d && total > 0 && <div className="tw-prog" role="img" aria-label={`เคลียร์แล้ว ${cleared} จาก ${total} เรื่อง`}><span><i style={{ width: `${pct}%` }} /></span><small>เคลียร์แล้ว {cleared} จาก {total} เรื่อง</small></div>}
        {d && tiles.length > 0 && <div className="tw-tiles">{tiles.map((t) => {
          const body = <><span className="tw-tl">{t.label}</span><span className="tw-tv"><b>{t.v}</b>{t.of && <small>{t.of}</small>}</span>{t.note && <span className={`tw-tn ${t.bad ? "is-bad" : ""}`}>{t.note}</span>}</>;
          return t.to && can(user, t.to) ? <button key={t.k} type="button" className="tw-tile" onClick={() => go(t.to!)}>{body}</button> : <div key={t.k} className="tw-tile">{body}</div>;
        })}</div>}
      </section>

      {!d ? <Reserve id="today" loading fallback={560} label="กำลังโหลดสิ่งที่ต้องทำวันนี้…">{null}</Reserve> : <>
        {branches.length > 1 && <section className="tw-branches" aria-label="สรุปรายสาขา">{branches.map((x) => (
          <article key={x.b} className={`tw-branch ${x.urgent ? "is-hot" : ""}`}>
            <header><h3>{x.b}</h3><span className="tw-pill-st">{x.urgent ? `ด่วน ${x.urgent}` : "ปกติ"}</span></header>
            <p className={`tw-why ${x.why.length ? "" : "is-ok"}`}>{x.why.length ? x.why.join(" · ") : "ไม่มีเรื่องด่วน"}</p>
            <dl>
              {x.bed && <div><dt>ผู้พัก</dt><dd>{x.bed.people}/{x.bed.capacity}<small> · {x.bed.pct}%</small></dd></div>}
              {tTotal > 0 && <div><dt>งานส่งแล้ว</dt><dd>{x.tTotal ? `${x.tDone}/${x.tTotal}` : "–"}</dd></div>}
              {shift.length > 0 && <div><dt>เข้าเวรแล้ว</dt><dd>{x.stN ? `${x.inN}/${x.stN}` : "–"}</dd></div>}
              {d.billsBy && <div><dt>ค้างชำระ</dt><dd>{x.bill ? baht(x.bill.sum) : 0}<small> บาท</small></dd></div>}
            </dl>
          </article>))}
        </section>}

        <div className="tw-cols">
          <div className="tw-main">
            {shownAreas.length > 1 && <div className="tw-chips" role="group" aria-label="กรองตามด้าน">
              <button type="button" aria-pressed={area === null} onClick={() => pickArea(null)}>ทั้งหมด <b>{open.length}</b></button>
              {shownAreas.map((a) => <button key={a.i} type="button" aria-pressed={area === a.i} onClick={() => pickArea(a.i)}>{a.name} <b>{a.n}</b></button>)}
            </div>}

            {now.length > 0 && <section aria-labelledby="tw-now">
              <h2 id="tw-now" className="tw-h is-now">ทำตอนนี้ <b>{now.length}</b> เรื่อง<small>ความปลอดภัยผู้รับบริการ และเรื่องที่เลยกำหนด</small></h2>
              <div className="tw-now">{now.map((c) => (
                <article key={c.key} className="tw-urgent">
                  <p className="tw-tag"><span>ด่วน</span>{c.meta}</p>
                  <h3><b>{c.n}</b> {c.unit} · {c.title}</h3>
                  <p className="tw-ud">{c.detail}</p>
                  {(c.view || c.href) && <button type="button" className="tw-btn-red" onClick={() => runTodo(c, go)}>{actOf(c)}</button>}
                </article>))}
              </div>
            </section>}

            {today.length > 0 && <section className="tw-card" aria-labelledby="tw-today">
              <h2 id="tw-today" className="tw-h">ภายในวันนี้ <b>{today.length}</b> เรื่อง<small>ควรเสร็จภายในวันนี้ · กดที่เรื่องเพื่อดูรายละเอียด</small></h2>
              <ul className="tw-rows">{today.map(row)}</ul>
            </section>}

            {plan.length > 0 && <section aria-labelledby="tw-plan">
              <h2 id="tw-plan" className="tw-h is-plan">ติดตาม / วางแผน <b>{plan.length}</b> เรื่อง<small>ทำล่วงหน้าได้</small></h2>
              <div className="tw-pills">{plan.map((c) => <button key={c.key} type="button" className="tw-pill" title={c.detail} onClick={() => runTodo(c, go)}>{c.short} <b>{c.n} {c.unit}</b>{c.brief && <small>· {c.brief}</small>}</button>)}</div>
            </section>}

            {list.length === 0 && cards.length > 0 && <p className="tw-clear">✓ {area === null ? "ไม่มีเรื่องค้าง" : `ด้าน${shownAreas.find((a) => a.i === area)?.name ?? ""}ไม่มีเรื่องค้าง`}</p>}

            {done.length > 0 && <section aria-labelledby="tw-done">
              <h2 id="tw-done" className="tw-h is-done">✓ เรียบร้อยแล้ว <b>{done.length}</b> เรื่อง</h2>
              <div className="tw-pills">{done.map((c) => <span key={c.key} className="tw-pill is-done" title={c.detail}>✓ {c.short}</span>)}</div>
            </section>}
          </div>

          <aside className="tw-side">
            {d.onShift && <section className="tw-panel">
              <h2>ใครอยู่เวรวันนี้</h2>
              {!shift.length ? <p className="tw-muted">วันนี้ยังไม่มีใครอยู่ในตารางเวร</p>
                : exec && branchNames.length > 1 ? <ul className="tw-lines">{branchNames.filter((b) => shift.some((s) => s.branch === b)).map((b) => {
                  const st = shift.filter((s) => s.branch === b && s.started), m = missing.filter(of(b)).length;
                  return <li key={b}><span>{b}</span><b>{st.filter((s) => s.in).length}/{st.length}</b>{m > 0 && <em>ยังไม่มา {m}</em>}</li>;
                })}</ul>
                : [...new Set(shift.map((s) => s.shift))].sort((a, b) => SHIFT_ORDER(a) - SHIFT_ORDER(b)).map((sh) => {
                  const ps = shift.filter((s) => s.shift === sh), go1 = ps.some((s) => s.started);
                  return <div key={sh} className="tw-shift">
                    <p><b>เวร{sh}</b><span>{go1 ? `เช็คชื่อแล้ว ${ps.filter((s) => s.in).length}/${ps.length}` : `จัดไว้ ${ps.length} คน · ยังไม่ถึงเวลา`}</span></p>
                    <ul className="tw-people">{ps.map((s) => {
                      const miss = missing.some((m) => m.name === s.name && m.shift === s.shift);
                      return <li key={s.name} className={s.in ? "is-in" : miss ? "is-miss" : ""}>{s.in ? "✓ " : ""}{s.name}{s.in ? (s.late ? <small> · สาย {s.late} นาที</small> : null) : miss ?<small> · ยังไม่มา</small> : s.started ? <small> · รอเช็คชื่อ</small> : null}</li>;
                    })}</ul>
                  </div>;
                })}
              {can(user, "roster") && <button type="button" className="tw-link" onClick={() => go("roster")}>ดูตารางเวร<Icon name="arrow" className="h-4 w-4" /></button>}
            </section>}

            {d.taskDay && tTotal > 0 && <section className="tw-panel">
              <h2>งานของทีม เทียบกับเวลาตอนนี้</h2>
              <ul className="tw-bars">{(exec && branchNames.length > 1
                ? branchNames.map((b) => ({ k: b, due: sum(tasks.filter(of(b)), (t) => t.due), ok: sum(tasks.filter(of(b)), (t) => t.dueDone) }))
                : [...new Set(tasks.map((t) => t.shift))].sort().map((s) => ({ k: s || "ไม่ระบุกะ", due: sum(tasks.filter((t) => t.shift === s), (t) => t.due), ok: sum(tasks.filter((t) => t.shift === s), (t) => t.dueDone) }))
              ).filter((x) => x.due > 0).map((x) => {
                const p = Math.round((x.ok / x.due) * 100);
                return <li key={x.k}><p><span>{x.k}</span><b>{x.ok}/{x.due}</b></p><span className="tw-track"><i className={p < 70 ? "is-low" : ""} style={{ width: `${p}%` }} /></span></li>;
              })}</ul>
              <p className="tw-muted">นับเฉพาะงานที่ถึงเวลาแล้ว · ทั้งวัน {tTotal} งาน ส่งแล้ว {tDone}</p>
              {can(user, "tasks") && <button type="button" className="tw-link" onClick={() => go("tasks")}>ไปที่มอบหมายและตรวจงาน<Icon name="arrow" className="h-4 w-4" /></button>}
            </section>}

            <section className="tw-panel">
              <h2>นัดหมายวันนี้</h2>
              {apptToday.length ? <ul className="tw-appts">{apptToday.slice(0, 5).map((a, i) => <li key={i}><b>{(a[1] ?? "").slice(0, 5) || "--:--"}</b><span>{a[2]}<small>{a[3]}{a[4] ? ` · ${a[4]}` : ""}</small></span></li>)}</ul>
                : <p className="tw-muted">ไม่มีนัดวันนี้{nextAppt && (() => { const iso = apptIso(nextAppt[0]); return ` · นัดถัดไป ${Number(iso.slice(8, 10))} ${TH_MONTHS[Number(iso.slice(5, 7)) - 1]} ${(nextAppt[1] ?? "").slice(0, 5)} น. ${nextAppt[2]}`; })()}</p>}
              {apptToday.length > 5 && <p className="tw-muted">และอีก {apptToday.length - 5} นัด</p>}
              <button type="button" className="tw-link" onClick={() => go("appointments")}>ดูนัดหมายทั้งหมด<Icon name="arrow" className="h-4 w-4" /></button>
            </section>

            {can(user, "app.staff") && <Link href="/staff" className="tw-panel tw-kin"><span><Icon name="phone" /></span><span><strong>พื้นที่ของทีมดูแล</strong><small>เปิด KinApp →</small></span></Link>}
          </aside>
        </div>
      </>}
    </div>
  );
}
