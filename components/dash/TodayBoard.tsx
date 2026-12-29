"use client";
import { useState, type CSSProperties } from "react";
import { useApp } from "@/lib/app";
import { usePoll } from "@/lib/autoRefresh";
import { useSession } from "@/lib/session";
import { can, canWait } from "@/lib/perms";
import { wantStaffFilter } from "@/lib/staffIntent";
import { seesAllBranches, type SessionUser } from "@/lib/roles";
import { branchBeds, roomInfos, type BranchBeds } from "@/lib/rooms";
import { apptIso, apptKey, upcomingAppts } from "@/lib/appointments";
import { bkkToday } from "@/lib/servicePeriod";
import { useCrud } from "@/lib/store";
import { APPOINTMENTS, RESIDENTS } from "@/lib/mock";
import { thDate, useAlerts, OPEN_CARE_ALERTS } from "@/lib/care";
import Icon from "../Icon";
import Reserve from "../Reserve";
import { Modal } from "../ui";
import { buildTodos, runTodo, SAFETY_KEYS, TODO_ACT, TODO_AREAS, type HomeData, type TodoItem } from "./Todo";

type Fact = [string, string];
type Detail = { title: string; sub?: string; facts: Fact[]; action?: string; run?: () => void };
type SideRow = { name: string; note: string; status: string; urgent?: boolean; run: () => void };
const icon = (name: string) => <Icon className="kt-ico" name={name} />;
const alertList = () => window.dispatchEvent(new Event(OPEN_CARE_ALERTS));
const amount = (n: number) => n.toLocaleString("th-TH", { maximumFractionDigits: 2 }) + " บาท";
const sum = <T,>(rows: T[], f: (row: T) => number) => rows.reduce((n, row) => n + f(row), 0);
const areas = ["งานดูแล", "ทีม", "การเงิน", "ห้องและยา"];
function group(t: TodoItem) {
  if (["checkin", "gap", "signup", "physioReq", "physioMissed"].includes(t.key)) return 1;
  if (TODO_AREAS[1].keys.includes(t.key)) return 2;
  return TODO_AREAS[2].keys.includes(t.key) ? 3 : 0;
}
const titles: Record<string, string> = {
  alerts: "ติดตามค่าสัญญาณชีพผิดปกติ", checkin: "ตรวจสอบทีมที่ยังไม่ได้เช็กชื่อ",
  late: "ติดตามงานดูแลที่เลยเวลา", gap: "จัดเวรให้ครบ", signup: "อนุมัติพนักงาน",
  monthDue: "ตรวจสัญญาที่ถึงรอบออกบิล", review: "ตรวจงานที่ทีมส่งแล้ว",
};
const taskIcons: Record<string, string> = { gap: "calendar", vitalDue: "pulse", incidents: "alert", stock: "pill", intake: "doc" };
const actionText = (t: TodoItem) => t.key === "deposit" && t.cta === "ออกใบแจ้งหนี้" ? "ออกใบ" : TODO_ACT[t.key] ?? t.cta;

function branchStatus(d: HomeData, beds: BranchBeds[]) {
  const names = new Set([beds, d.onShift, d.taskDay, d.late, d.incidents, d.checkin, d.alertsBy, d.billsBy]
    .flatMap(rows => (rows ?? []).map(row => row.branch)).filter((s): s is string => !!s));
  return [...names].map(name => {
    const same = (x: { branch?: string }) => x.branch === name;
    const alerts = d.alertsBy?.find(same)?.n ?? 0;
    const incidents = d.incidents?.filter(same).length ?? 0;
    const late = d.late?.filter(same).length ?? 0;
    const missing = d.checkin?.filter(same).length ?? 0;
    const shift = d.onShift?.filter(s => same(s) && s.started);
    const tasks = d.taskDay?.filter(same);
    const bed = beds.find(same);
    const facts: Fact[] = [];
    if (alerts) facts.push(["ค่าสัญญาณชีพรอรับทราบ", alerts + " รายการ"]);
    if (incidents) facts.push(["อุบัติการณ์รอรับทราบ", incidents + " เรื่อง"]);
    if (missing) facts.push(["ยังไม่เช็กชื่อ", missing + " คน"]);
    if (late) facts.push(["งานเลยเวลา", late + " งาน"]);
    if (tasks?.length) facts.push(["งานที่ส่งแล้ว", sum(tasks, t => t.done) + " จาก " + sum(tasks, t => t.total) + " งาน"]);
    if (shift?.length) facts.push(["เช็กชื่อแล้ว", shift.filter(s => s.in).length + " จาก " + shift.length + " คน"]);
    if (bed) facts.push(["ผู้พัก", bed.people + " คน"], ["เตียงว่าง", bed.free + " เตียง"]);
    if (d.billsBy) facts.push(["ค้างชำระ", amount(d.billsBy.find(same)?.sum ?? 0)]);
    const urgent = alerts + incidents > 0;
    return { name, facts, urgent, late, missing, alerts, incidents,
      note: alerts ? "สัญญาณชีพผิดปกติ" : incidents ? "อุบัติการณ์" : missing ? "ยังไม่เช็กชื่อเข้าเวร" : late ? "ติดตามหัวหน้าเวร" : "ไม่มีเรื่องด่วน",
      status: urgent ? "รอรับทราบ" : missing ? missing + " คน" : late ? "เกินเวลา " + late + " งาน" : "เรียบร้อย" };
  }).sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.missing - a.missing || b.late - a.late || a.name.localeCompare(b.name, "th"));
}

function SideList({ title, sub, rows }: { title: string; sub: string; rows: SideRow[] }) {
  const [all, setAll] = useState(false);
  return <section className="kt-paper kt-pad">
    <h2>{title}</h2><p className="kt-desc">{sub}</p>
    {(all ? rows : rows.slice(0, 4)).map((r, i) => <button type="button" key={r.name + i} className="kt-branch" onClick={r.run}>
      <span><b>{r.name}</b><small>{r.note}</small></span>
      <strong className={r.urgent ? "kt-urgent" : ""}>{r.status}</strong>{icon("chevron")}
    </button>)}
    {rows.length > 4 && <button className="kt-link kt-expand" onClick={() => setAll(!all)}>{all ? "ย่อรายการ" : "ดูอีก " + (rows.length - 4) + " รายการ"}</button>}
  </section>;
}

function FollowPatients({ d }: { d: HomeData }) {
  const { alerts } = useAlerts();
  const { go } = useApp();
  const rows: SideRow[] = alerts.map(a => ({ name: a.resident_name || "ไม่ระบุชื่อผู้รับบริการ", note: a.summary, status: "รอรับทราบ", urgent: true, run: alertList }));
  if (!rows.length && d.alerts?.n) rows.push({ name: "สัญญาณชีพผิดปกติ", note: "ตรวจสอบแจ้งเตือนล่าสุด", status: "ดูรายการ", run: alertList });
  if (d.vitalDue?.n) rows.push({ name: "ถึงรอบวัดสัญญาณชีพ", note: d.vitalDue.names.slice(0, 2).join(", "), status: d.vitalDue.n + " คน", run: () => go("health_logs") });
  return <SideList title="ผู้รับบริการที่ต้องติดตาม" sub={rows.length ? "แจ้งเตือนและรอบวัดสัญญาณชีพ" : "ไม่มีรายการรอติดตาม"} rows={rows} />;
}

export default function TodayBoard() {
  const { user } = useSession();
  return user ? <Board key={user.id + user.branch + user.role} user={user} /> : null;
}

function Board({ user }: { user: SessionUser }) {
  const { go } = useApp();
  const [data, setData] = useState<HomeData | null>(null);
  const [updated, setUpdated] = useState("");
  const [error, setError] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [filter, setFilter] = useState(-1);
  const [expanded, setExpanded] = useState(false);
  const load = async () => {
    try {
      const res = await fetch("/api/clinic?op=home", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setData(await res.json());
      setUpdated(new Date().toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" }));
      setError(false);
    } catch { setError(true); }
  };
  usePoll(load, 60_000);
  const rooms = useCrud("rooms", []);
  const residents = useCrud("residents", RESIDENTS);
  const appointments = useCrud("appointments", APPOINTMENTS);
  const retry = <p role="alert" className="mb-3 text-amber-800">โหลดงานวันนี้ไม่สำเร็จ {updated && "กำลังแสดงข้อมูลเดิม"} <button className="btn-soft" onClick={load}>ลองใหม่</button></p>;
  if (!data) return error ? retry : <Reserve id="today" loading fallback={560} label="กำลังโหลดงานวันนี้…">{null}</Reserve>;
  const d = data;
  const exec = seesAllBranches(user.role);
  const nurse = !exec && can(user, "health_logs") && (user.role === "Head Nurse" || (user.role === "Nurse" && !can(user, "billing")));
  const beds = can(user, "rooms") && rooms.loaded && residents.loaded ? branchBeds(roomInfos(rooms.rows, residents.rows)) : [];
  const capacity = sum(beds, b => b.capacity), people = sum(beds, b => b.people), free = sum(beds, b => b.free);
  const pct = capacity ? Math.round(100 * people / capacity) : 0;
  const branches = exec ? branchStatus(d, beds) : [];
  const cards = buildTodos(d, user);
  const pending = cards.filter(t => t.n);
  const done = cards.filter(t => !t.n);
  const priority = (t: TodoItem) => {
    if (t.key === "alerts" || t.key === "incidents") return 0;
    if (!exec && !nurse && t.key === "checkin") return 1;
    if (SAFETY_KEYS.includes(t.key)) return 2;
    return t.urgent ? 3 : t.warn || t.hot ? 4 : 5;
  };
  pending.sort((a, b) => priority(a) - priority(b));
  const [first, ...others] = pending;
  const groups = areas.map((_, i) => i).filter(i => others.some(t => group(t) === i));
  const active = groups.includes(filter) ? filter : -1;
  const filtered = others.filter(t => active < 0 || group(t) === active);
  const limit = Math.max(4, filtered.filter(t => priority(t) <= 2).length);
  const branchHint = (t: TodoItem) => {
    const affected = branches.filter(b => t.key === "alerts" ? b.alerts : t.key === "late" ? b.late : t.key === "checkin" ? b.missing : t.key === "incidents" ? b.incidents : false);
    return affected.length > 1 ? affected.length + " สาขา" : affected[0]?.name;
  };
  const canOpen = (t: TodoItem) => {
    if (t.key === "alerts") return can(user, "health_logs") || can(user, "residents");
    if (t.view === "wait_contracts") return canWait(user);
    if (t.view === "staff") return can(user, "staff") || can(user, "staff.approve");
    return !!t.href || (!!t.view && can(user, t.view));
  };
  const run = (t: TodoItem) => t.key === "alerts" ? alertList() : runTodo(t, go);
  const inspect = (t: TodoItem) => {
    const facts: Fact[] = [];
    if (t.key === "late") (d.late ?? []).forEach(x => facts.push([x.task, [x.name, exec && x.branch].filter(Boolean).join(" · ")]));
    if (t.key === "checkin") (d.checkin ?? []).forEach(x => facts.push([x.name, [x.shift, exec && x.branch].filter(Boolean).join(" · ")]));
    if (t.key === "review") (d.review ?? []).forEach(x => facts.push([x.shift, x.n + " งาน"]));
    if (t.key === "bills") (d.billsBy ?? []).forEach(x => facts.push([x.branch, amount(x.sum)]));
    setDetail({ title: t.title + " · " + t.n + " " + t.unit, sub: t.detail, facts,
      action: canOpen(t) ? t.cta : undefined, run: () => run(t) });
  };
  const roster = d.onShift ?? [];
  const staffRows = roster.map(s => {
    const missed = d.checkin?.some(m => m.name === s.name && m.shift === s.shift);
    return { name: s.name, note: "เวร" + s.shift + (s.late ? " · สาย " + s.late + " นาที" : ""),
      status: s.in ? "เช็กชื่อแล้ว" : missed ? "ยังไม่เช็กชื่อ" : s.started ? "รอเช็กชื่อ" : "ยังไม่ถึงเวลา", urgent: !!missed, run: () => go("roster") };
  }).sort((a, b) => Number(b.urgent) - Number(a.urgent));
  const taskDay = d.taskDay ?? [];
  const taskSummary = () => {
    const names = [...new Set(taskDay.map(t => exec ? t.branch : t.shift))];
    setDetail({ title: "งานของทีมที่ถึงเวลาแล้ว", sub: "ทั้งวัน " + sum(taskDay, t => t.total) + " งาน · ส่งแล้ว " + sum(taskDay, t => t.done) + " งาน",
      facts: names.map(name => {
        const rows = taskDay.filter(t => (exec ? t.branch : t.shift) === name);
        return [name || "ไม่ระบุกะ", "ส่งแล้ว " + sum(rows, t => t.dueDone) + " จาก " + sum(rows, t => t.due) + " งาน"];
      }), action: "มอบหมายและตรวจงาน", run: () => go("tasks") });
  };
  const today = bkkToday();
  const appts = appointments.rows.filter(r => apptIso(r[0]) === today).sort((a, b) => apptKey(a).localeCompare(apptKey(b)));
  const next = upcomingAppts(appointments.rows)[0]?.r;
  const shortcuts: [string, string, () => void][] = [];
  if (can(user, "appointments")) shortcuts.push(["calendar", "ตารางนัดหมาย", () => setDetail({
    title: "นัดหมายวันนี้", sub: !appointments.loaded ? "กำลังโหลดนัดหมาย" : appts.length ? undefined : next ? "นัดถัดไป " + thDate(apptIso(next[0])) + " " + next[1] + " " + next[2] : "ไม่มีนัดวันนี้",
    facts: appts.map(a => [(a[1] ?? "").slice(0, 5), a.slice(2, 5).filter(Boolean).join(" · ")]), action: "เปิดตารางนัดหมาย", run: () => go("appointments") })]);
  const bills = cards.find(t => t.key === "bills");
  if (can(user, "billing") && bills) shortcuts.push(["receipt", "ยอดค้างชำระ", () => inspect(bills)]);
  if (nurse && can(user, "app.staff")) shortcuts.push(["book", "ตรวจสมุดส่งเวร", () => window.location.assign("/staff?open=handover")]);
  if (nurse && can(user, "tasks")) shortcuts.push(["list", "ตรวจงานที่ทีมส่งแล้ว", () => {
    const review = cards.find(t => t.key === "review");
    if (review?.n) run(review);
    else taskSummary();
  }]);
  if (!nurse && can(user, "rooms")) shortcuts.push(["bed", "ผู้พักและเตียงว่าง", () => setDetail({
    title: "ผู้พักและเตียงว่าง", sub: capacity ? "จำนวนเตียงทั้งหมด " + capacity + " เตียง" : "ยังไม่มีข้อมูลเตียง",
    facts: beds.map(b => [b.branch, "ผู้พัก " + b.people + " คน · ว่าง " + b.free + " เตียง"]),
    action: "ดูรายละเอียดเตียง", run: () => go("rooms") })]);
  if (exec && can(user, "roster")) shortcuts.push(["calendar", "ตารางเวร", () => go("roster")]);
  if (can(user, "staff.approve") || can(user, "staff")) shortcuts.push(["users", "อนุมัติพนักงาน", () => {
    if (can(user, "staff")) wantStaffFilter("รออนุมัติ");
    go("staff");
  }]);
  if (!exec && can(user, "roster")) shortcuts.push(["calendar", "ตารางเวร", () => go("roster")]);
  if (can(user, "quotations") || can(user, "contracts")) shortcuts.push(["plus", "รับผู้รับบริการใหม่", () => go(can(user, "quotations") ? "quotations" : "contracts")]);
  if (can(user, "app.staff")) shortcuts.push(["phone", "เปิด KinApp", () => window.location.assign("/staff")]);

  const focusBranch = first && branchHint(first);
  return <div className="kt-board">
    <div className="kt-head">
      <div><div className="kt-flex"><h1>งานวันนี้</h1><span className="kt-scope">{icon("building")}{exec ? "ทุกสาขา" : user.branch}</span></div>
        <p>{new Date().toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p></div>
      <span className="kt-stamp kt-flex">{icon("clock")}อัปเดต {updated} น.</span>
    </div>
    {error && retry}
    <div className="kt-grid">
      <div className="kt-section">
        <section className="kt-hero" aria-labelledby="today-focus">
          {first ? <>
            <div className="kt-focus-head">
              <span className={priority(first) < 4 ? "kt-flag is-urgent" : "kt-flag"}>ควรทำก่อน</span>
              {focusBranch && <span>{focusBranch}</span>}
            </div>
            <h2 id="today-focus">{titles[first.key] ?? first.title}</h2>
            <p className="kt-focus-info">
              <span>{first.key === "alerts" && "รอรับทราบ "}{first.n} {first.unit}</span>
              {first.meta && <span>{first.meta}</span>}
            </p>
            <button type="button" className="kt-action" onClick={() => canOpen(first) ? run(first) : inspect(first)}>{canOpen(first) ? actionText(first) : "ดูรายละเอียด"}</button>
          </> : <><span className="kt-flag">งานวันนี้</span><h2 id="today-focus">{cards.length ? "ไม่มีเรื่องค้าง" : "ยังไม่มีข้อมูลวันนี้"}</h2></>}
        </section>
        <section className="kt-paper kt-pad">
          <div className="kt-line"><h2>ติดตามวันนี้</h2><span className="kt-muted">{filtered.length} เรื่อง</span></div>
          {groups.length > 1 && <div className="kt-filter" role="group" aria-label="กรองงาน">{[-1, ...groups].map(i =>
            <button key={i} aria-pressed={active === i} onClick={() => { setFilter(i); setExpanded(false); }}>{areas[i] ?? "ทั้งหมด"}</button>)}</div>}
          {(expanded ? filtered : filtered.slice(0, limit)).map(t => <button key={t.key} className="kt-entry" onClick={() => inspect(t)}>
            <span className={"kt-slot " + ["", "kt-teal", "kt-plum", "kt-blue"][group(t)]}>{icon(taskIcons[t.key] ?? ["list", "users", "receipt", "bed"][group(t)])}</span>
            <span className="kt-text"><b>{titles[t.key] ?? t.title} · {t.n} {t.unit}</b><small>{branchHint(t) ?? t.brief ?? t.meta ?? t.cta}</small></span>
            <span className="kt-link">ดูรายละเอียด{icon("chevron")}</span>
          </button>)}
          {!filtered.length && <p className="kt-desc">ไม่มีเรื่องอื่นที่ต้องติดตาม</p>}
          {filtered.length > limit && <button className="kt-link kt-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "ย่อรายการ" : "ดูอีก " + (filtered.length - limit) + " เรื่อง"}</button>}
        </section>
      </div>
      <aside className="kt-aside">
        {exec ? <SideList title="สถานะสาขา" sub={branches.length ? "เรียงตามเรื่องที่ต้องติดตามก่อน" : "ยังไม่มีข้อมูลสาขา"} rows={branches.map(b => ({ ...b,
          run: () => setDetail({ title: b.name, sub: b.note, facts: b.facts }) }))} />
          : nurse ? <FollowPatients d={d} />
          : can(user, "roster") && <SideList title="ทีมเข้าเวรวันนี้" sub={roster.length ? "เรียงคนที่ยังไม่เช็กชื่อก่อน" : "ยังไม่ได้จัดเวรวันนี้"} rows={staffRows} />}
        {can(user, "rooms") && <section className="kt-paper kt-pad">
          <h2>ผู้พักและเตียงว่าง</h2>
          {capacity ? <div className="kt-ringarea">
            <div className="kt-ring" style={{ "--n": Math.min(pct, 100) + "%" } as CSSProperties}><div>{pct}%<small>เข้าพัก</small></div></div>
            <div className="kt-stats"><div className="kt-line">ผู้พัก<b>{people} คน</b></div><div className="kt-line">เตียงว่าง<b>{free} เตียง</b></div></div>
          </div> : <p className="kt-desc">{rooms.error || residents.error ? "โหลดข้อมูลเตียงไม่สำเร็จ" : rooms.loaded && residents.loaded ? "ยังไม่มีเตียงเปิดใช้งาน" : "กำลังโหลดเตียง…"}</p>}
          <button className="kt-link kt-footlink" onClick={() => go("rooms")}>ดูรายละเอียดเตียง{icon("arrow")}</button>
        </section>}
      </aside>
    </div>
    <div className="kt-shortcuts">
      {shortcuts.slice(0, 4).map(([ic, label, act]) => <button className="kt-shortcut" key={label} onClick={act}>{icon(ic)}{label}{icon("chevron")}</button>)}
    </div>
    <div className="kt-extras">
      {can(user, "tasks") && <button onClick={taskSummary}>{icon("list")}งานของทีม</button>}
      {shortcuts.slice(4).map(([ic, label, act]) => <button key={label} onClick={act}>{icon(ic)}{label}</button>)}
      {!!done.length && <button onClick={() => setDetail({ title: "เรียบร้อยแล้ว", facts: done.map(t => [t.short, t.detail]) })}>{icon("check")}เรียบร้อยแล้ว {done.length} เรื่อง</button>}
    </div>
    {detail && <Modal open title={detail.title} onClose={() => setDetail(null)} footer={<>
      <button className="btn-soft" onClick={() => setDetail(null)}>ปิด</button>
      {detail.action && <button className="btn-primary" onClick={() => { setDetail(null); detail.run?.(); }}>{detail.action}</button>}
    </>}>
      {detail.sub && <p className="mb-3 text-sm text-gold-700">{detail.sub}</p>}
      <dl className="divide-y divide-cream-200">{detail.facts.map(([label, value], i) => <div key={i} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
    </Modal>}
  </div>;
}
