"use client";
import { useEffect, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import Login from "@/components/Login";
import Shell from "@/components/Shell";
import PasswordDialog from "@/components/PasswordDialog";
import CsvCompanyAsk from "@/components/CsvCompanyAsk";
import { AppProvider } from "@/lib/app";
import { useSession } from "@/lib/session";
import { can, canWait, hasConsole, residentsLite } from "@/lib/perms";
import CashierOnly from "@/components/CashierOnly";
import { Skeleton } from "@/components/ui";
import StaffApprovals from "@/components/StaffApprovals";
import { wantStaffFilter } from "@/lib/staffIntent";
import { EXPORT_SOURCES, NAV, ViewId } from "@/lib/nav";
import { canSalesTax, canSettings } from "@/lib/settingsAccess";

/** แต่ละหน้าโหลดตอนเปิดใช้เท่านั้น (หน้าแรกไม่ต้องรอโค้ดของทุกเมนู) */
const loaders = new Map<ComponentType, () => Promise<unknown>>();
const view = (load: () => Promise<() => JSX.Element>) => {
  const C = dynamic(load, { loading: () => <Skeleton /> });
  loaders.set(C, load);
  return C;
};
/** ตอนเครื่องว่าง ค่อย ๆ โหลดโค้ดเมนูอื่นที่ผู้ใช้เปิดได้ไว้ก่อน (ทีละเมนู) → กดเปลี่ยนเมนูแล้วขึ้นทันที · เป็นไฟล์ static จาก CDN ไม่เรียก server/ฐานข้อมูล */
function prefetchViews(ids: ViewId[]) {
  const queue = [...new Set(ids.map((id) => loaders.get(VIEWS[id])).filter(Boolean))] as (() => Promise<unknown>)[];
  let stop = false;
  const idle = (f: () => void) => ("requestIdleCallback" in window ? window.requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 800));
  const next = () => { if (stop) return; const load = queue.shift(); if (load) load().catch(() => {}).finally(() => idle(next)); };
  const t = setTimeout(() => idle(next), 2500); // ให้หน้าแรกโหลดเสร็จก่อน
  return () => { stop = true; clearTimeout(t); };
}
const Contracts = view(() => import("@/components/views/Contracts").then((m) => m.Contracts));
const Residents = view(() => import("@/components/views/Residents").then((m) => m.Residents));
const TasksTable = view(() => import("@/components/views/TasksTable").then((m) => m.TasksTable));
const Workflow = view(() => import("@/components/views/Workflow").then((m) => m.Workflow));
const DailyTasks = view(() => import("@/components/views/Daily").then((m) => m.DailyTasks));
const FacilityTasks = view(() => import("@/components/views/Tasks").then((m) => m.FacilityTasks));
const MasterTasks = view(() => import("@/components/views/Tasks").then((m) => m.MasterTasks));
const Quotations = view(() => import("@/components/views/Quotations").then((m) => m.Quotations));
const Appointments = view(() => import("@/components/views/Ops").then((m) => m.Appointments));
const Dashboard = view(() => import("@/components/views/Ops").then((m) => m.Dashboard));
const HealthLogs = view(() => import("@/components/views/Ops").then((m) => m.HealthLogs));
const OfficialDocs = view(() => import("@/components/views/Ops").then((m) => m.OfficialDocs));
const Feedbacks = view(() => import("@/components/views/Feedbacks").then((m) => m.Feedbacks));
const StaffReviews = view(() => import("@/components/views/StaffReviews").then((m) => m.StaffReviews));
const StaffKpi = view(() => import("@/components/views/StaffKpi").then((m) => m.StaffKpi));
const Branches = view(() => import("@/components/views/Admin").then((m) => m.Branches));
const Staff = view(() => import("@/components/views/Admin").then((m) => m.Staff));
const AuditLog = view(() => import("@/components/views/Audit").then((m) => m.AuditLog));
const Roster = view(() => import("@/components/views/Roster").then((m) => m.Roster));
const Tutorials = view(() => import("@/components/views/Tutorials").then((m) => m.Tutorials));
const Rooms = view(() => import("@/components/views/Rooms").then((m) => m.Rooms));
const Billing = view(() => import("@/components/views/Billing").then((m) => m.Billing));
const PriceList = view(() => import("@/components/views/PriceList").then((m) => m.PriceList));
const Exports = view(() => import("@/components/views/Exports").then((m) => m.Exports));
const Physio = view(() => import("@/components/views/Physio").then((m) => m.Physio));
const Settings = view(() => import("@/components/views/Settings").then((m) => m.Settings));
const SalesTax = view(() => import("@/components/views/SalesTax").then((m) => m.SalesTax));
const Revenue = view(() => import("@/components/views/Revenue").then((m) => m.Revenue));
const WaitContracts = view(() => import("@/components/views/WaitContracts").then((m) => m.WaitContracts));
const Deposits = view(() => import("@/components/views/Deposits").then((m) => m.Deposits));

const VIEWS: Record<ViewId, ComponentType> = {
  careplan: Workflow,
  contracts: Contracts,
  residents: Residents,
  tasks_table: TasksTable,
  tasks: DailyTasks,
  appointments: Appointments,
  health_logs: HealthLogs,
  feedbacks: Feedbacks,
  dashboard: Dashboard,
  "official-docs": OfficialDocs,
  branches: Branches,
  staff: Staff,
  facility_tasks: FacilityTasks,
  master_tasks: MasterTasks,
  quotations: Quotations,
  audit: AuditLog,
  roster: Roster,
  reviews: StaffReviews,
  kpi: StaffKpi,
  tutorials: Tutorials,
  rooms: Rooms,
  billing: Billing,
  prices: PriceList,
  exports: Exports,
  physio: Physio,
  settings: Settings,
  sales_tax: SalesTax,
  revenue: Revenue,
  deposits: Deposits,
  wait_contracts: WaitContracts,
};

const viewsOf = (user: NonNullable<ReturnType<typeof useSession>["user"]>): ViewId[] =>
  NAV.flatMap((n) => (n.kind === "view" && (n.id === "staff" ? can(user, "staff") || can(user, "staff.approve") : n.id === "exports" ? EXPORT_SOURCES.some((p) => can(user, p)) : n.id === "settings" ? canSettings(user) : n.id === "sales_tax" || n.id === "revenue" || n.id === "deposits" ? canSalesTax(user) : n.id === "wait_contracts" ? canWait(user) : n.id === "residents" ? can(user, "residents") || residentsLite(user) : can(user, n.id)) ? [n.id] : []));

function Splash() {
  return <main><Skeleton page /></main>;
}

export default function Home() {
  const { user, ready, setUser, logout } = useSession();
  /** null = ยังไม่ได้เลือกเมนู → หน้าแรกตามตำแหน่ง (homeOf) */
  const [view, setView] = useState<ViewId | null>(null);
  const [pw, setPw] = useState(false);
  // ลิงก์จากแจ้งเตือนบนมือถือ: ?view=<เมนู>&filter=pending → เปิดเมนูนั้น (ตัวกรองรออนุมัติ) แล้วล้างที่อยู่เว็บ
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), v = q.get("view");
    if (!v) return;
    if (v === "staff" && q.get("filter") === "pending") wantStaffFilter("รออนุมัติ");
    if (NAV.some((n) => n.kind === "view" && n.id === v)) setView(v as ViewId);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const views = user && hasConsole(user) ? viewsOf(user) : [];
  const viewKey = views.join();
  useEffect(() => (viewKey ? prefetchViews(viewKey.split(",") as ViewId[]) : undefined), [viewKey]);

  if (!ready) return <Splash />;
  if (!user) return <Login onLogin={setUser} />;
  // บัญชีที่ไม่มีเมนูระบบจัดการ (พยาบาล นักบำบัด) → พาไปแอปของตัวเอง
  if (!hasConsole(user)) return <CashierOnly user={user} app="console" onLogout={logout} />;
  // เห็นเฉพาะเมนูที่ติ๊กสิทธิ์ไว้ (lib/perms)
  // หน้าแรกหลังเข้าสู่ระบบ: แคชเชียร์ = สัญญาบริการ (เปิดฟอร์มสัญญาใหม่ให้เลย · 8 ธ.ค. 2569) · อื่น ๆ = งานวันนี้
  const home: ViewId = user.role === "Cashier" && views.includes("contracts") ? "contracts" : "careplan";
  const want = view ?? home;
  const shown = !views.includes(want) ? views[0] : want;
  const View = VIEWS[shown];
  const go = (v: ViewId) => { setView(v); window.scrollTo(0, 0); };

  return (
    <AppProvider go={go}>
      <Shell view={shown} views={views} onView={go} user={user} onLogout={logout} onChangePassword={() => setPw(true)}>
        {shown === "staff" && !can(user, "staff") ? <StaffApprovals user={user} standalone /> : <View />}
      </Shell>
      <PasswordDialog open={pw} onClose={() => setPw(false)} />
      <CsvCompanyAsk />
    </AppProvider>
  );
}
