"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { tutorialsFor } from "@/lib/tutorials";
import Link from "next/link";
import Login from "@/components/Login";
import AppSwitcher from "@/components/AppSwitcher";
import PasswordDialog from "@/components/PasswordDialog";
import { useSession, SessionUser } from "@/lib/session";
import { isTherapist, rehabOnly, ROLE_INFO, type Role } from "@/lib/roles";
import { apptIso, upcomingAppts } from "@/lib/appointments";
import CashierOnly from "@/components/CashierOnly";
import { can, canNurseNote } from "@/lib/perms";
import Icon from "@/components/Icon";
import { Avatar, AvatarEdit } from "@/components/Avatar";
import { Field, Modal, Select, Skeleton } from "@/components/ui";
import { ResidentPicker } from "@/components/SearchSelect";
import { AppProvider, useApp } from "@/lib/app";
import { downloadCsv, SYNC_ERROR_EVENT, useCrud, useRecords } from "@/lib/store";
import { useResidents } from "@/lib/care";
import { isOpd, waitContract } from "@/lib/rooms";
import { useAutoRefresh, usePoll } from "@/lib/autoRefresh";
import { HEALTH } from "@/lib/mock";
import { daysLeft, Drug, DRUGS0, drugsFor, iso, MEALS, nowTh, Pack } from "@/lib/pharmacy";
import AlertsBell from "@/components/care/AlertsBell";
import BranchNotice, { BranchMenu } from "@/components/BranchNotice";
import type { AssignPlan, AssignResult, RoutineItem } from "@/components/views/AssignDialog";
import { effectiveTasks } from "@/lib/taskPlan";
import { MASTER_TASKS } from "@/lib/mock";
import GiveMeds, { bkkToday as medDay, DaySlot, fetchDaySlots, mealByClock, MEDS_EVENT, slotOf } from "@/components/pharmacy/GiveMeds";
import { DueBadge } from "@/components/care/VitalPlanCard";
import { fetchIntake, fetchVitalDue, Intake, INTAKE_EVENT, intakeAgo, needOf, VITAL_DUE_EVENT, VitalDueRow } from "@/lib/vitalPlan";
import PhotoPicker from "@/components/PhotoPicker";
import { OfflineBar, usePwa } from "@/components/Pwa";
import { usePush } from "@/lib/usePush";
import { CheckInCard, StaffRoster } from "@/components/roster/StaffRoster";
import { fetchMonth, fetchToday, shortName, stampPhoto, type Month } from "@/lib/roster";
import { hm, isOfficeRole, nightAfterMidnight, officeRange, shiftRange, workDayOf } from "@/lib/shifts";
import { useShiftCfg } from "@/lib/shiftsClient";
import type { StaffReview } from "@/lib/reviews";
import { KPI_PARTS, KpiResp, pointsOf } from "@/lib/kpi";
import { NO_ALLERGY } from "@/lib/medicalLists";
import { evaluateVitals, parseVitals } from "@/lib/vitals";
import { APPS, appsFor, rememberApp } from "@/lib/apps";

/**
 * ส่วนที่เปิดเมื่อกดเท่านั้น: โหลดโค้ดตอนกดเปิดครั้งแรก (ไม่รวมในไฟล์ตอนเปิดแอป · มือถือเปิด KinApp เร็วขึ้น)
 *  หน้าประวัติ หน้าต่างมอบหมายงาน บันทึกสัญญาณชีพ รายงานเหตุการณ์ ลิงก์ครอบครัว วิดีโอสอน และหน้ากายภาพ (เฉพาะนักบำบัด)
 */
const ResidentProfile = dynamic(() => import("@/components/care/ResidentProfile"));
const AssignDialog = dynamic(() => import("@/components/views/AssignDialog"));
const IncidentReport = dynamic(() => import("@/components/care/Incidents").then((m) => m.IncidentReport));
const VitalsDialog = dynamic(() => import("@/components/care/VitalsDialog"));
const FamilyLinkDialog = dynamic(() => import("@/components/care/FamilyLinkDialog"));
const TutorialVideos = dynamic(() => import("@/components/TutorialVideos"));
const PhysioKin = dynamic(() => import("@/components/care/PhysioKin"));
const PhysioWatch = dynamic(() => import("@/components/care/PhysioWatch"));

/* ---------- ข้อมูลจำลอง ---------- */
/** งานวันนี้ใน KinApp (มาจากหน้างานประจำวันของผู้จัดการ) */
/** end = เวลาสิ้นสุดของช่วงเวลาทำ ("" = ไม่กำหนด) */
type Task = { id: string; rid?: string; who: string; title: string; time: string; end?: string; ins: string; done?: string; note?: string; shift?: string; status?: string; by?: string; owner?: string };

const HANDOVER0 = [
  { id: 1, type: "เฝ้าระวังอาการ", who: "คุณมาลี ศรีสุข", text: "แขนขวาอ่อนแรงมากขึ้นเล็กน้อย ให้ตรวจซ้ำทุก 4 ชม.", by: "พยาบาล วิภา", at: "เมื่อวาน 19:10" },
  { id: 2, type: "ญาติฝากแจ้ง", who: "คุณสุดา วงศ์สวัสดิ์", text: "ลูกสาวจะมาเยี่ยมบ่ายนี้ ฝากเตรียมเสื้อผ้าชุดใหม่", by: "พนักงาน ลัดดา", at: "วันนี้ 06:40" },
];
const TYPES = ["เฝ้าระวังอาการ", "คำสั่งแพทย์", "ญาติฝากแจ้ง", "งานค้าง/ทั่วไป"];

type Tab = "tasks" | "meds" | "residents" | "roster" | "perf" | "ptoday" | "pweek" | "pcases";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "tasks", label: "งานวันนี้", icon: "check" },
  { id: "meds", label: "ให้ยา", icon: "pill" },
  { id: "residents", label: "ผู้รับบริการ", icon: "user" },
  { id: "roster", label: "ตารางเวร", icon: "calendar" },
  { id: "perf", label: "ฉัน", icon: "me" },
];
/** นักบำบัด: ทีมฟื้นฟูวันนี้ (รวมงานอื่นที่ได้รับมอบหมาย เช็คชื่อ รายงานเหตุการณ์ · ไม่มีแท็บงานอื่นแล้ว 22 ธ.ค. 2569) · ตารางสัปดาห์ · ผู้รับบริการ · ฉัน */
const PHYSIO_TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "ptoday", label: "วันนี้", icon: "pulse" },
  { id: "pweek", label: "ตาราง", icon: "calendar" },
  { id: "pcases", label: "ผู้รับบริการ", icon: "user" },
  { id: "perf", label: "ฉัน", icon: "me" },
];
const PHYSIO_VIEWS: Tab[] = ["ptoday", "pweek", "pcases"];
/** เหตุผลที่ทำแทน (ต่อท้ายในบันทึกงาน "ทำแทน <ชื่อ> · <เหตุผล>") */
const PROXY_REASONS = ["ไม่อยู่ในเวร", "ติดงานอื่น", "งานด่วน", "อื่น ๆ"];
const LATE_MIN = 30;
/** ชื่อย่อรายการวัดบนป้ายสถานะ */
const VITAL_SHORT: Record<string, string> = { vs: "VS", o2: "O2", dtx: "DTX", wt: "น้ำหนัก", ht: "ส่วนสูง" };
/** ตัวย่อในวงกลม: ตัดคำนำหน้า และข้ามสระนำ (เ แ โ ใ ไ) เช่น นางเชียงราย ไทรงาม → ชท */


/**
 * วันทำงานของ KinApp (YYYY-MM-DD) ตามเวลาไทย UTC+7 เสมอ ไม่ขึ้นกับเขตเวลาของเครื่อง
 * ตัดวันตอนเริ่มกะเช้าของสาขา (lib/shifts · ค่าเริ่มต้น 07:00 น.) ตรงกับตารางเวรและหน้ามอบหมายงาน: 00:00–06:59 ยังเป็นวันของเวรดึกเมื่อวาน
 */
// วันทำงาน = workDayOf(เวลา, ชั่วโมงเริ่มกะเช้าของสาขา) · เดิมเขียนตายตัวเป็นวันที่ UTC (ไทย +7 ลบตัดวัน 7 ชม.)

/* ---------- ตัวช่วย UI ---------- */
/** ตัวเลขนับขึ้นจากค่าเดิมไปค่าใหม่ (~0.7 วินาที) · ผู้ใช้ที่ตั้งลดการเคลื่อนไหว = เปลี่ยนทันที */
function CountUp({ value }: { value: number }) {
  const [v, setV] = useState(0), from = useRef(0);
  useEffect(() => {
    const a = from.current, b = value; from.current = b;
    if (a === b || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(b); return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 700), e = 1 - (1 - k) ** 3; setV(Math.round(a + (b - a) * e)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{v}</>;
}

/** รหัสที่เพิ่งโผล่มาในรายการ (หลังโหลดครั้งแรก) ค้างไว้ ~3 วินาที · ใช้ทำการ์ดงานใหม่/ถูกตามให้เลื่อนลงมาพร้อมขอบทอง */
function useFresh(ids: string[]) {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const key = ids.join(",");
  useEffect(() => {
    if (!seen.current) { if (ids.length) seen.current = new Set(ids); return; }
    const add = ids.filter((x) => !seen.current!.has(x));
    ids.forEach((x) => seen.current!.add(x));
    if (!add.length) return;
    setFresh((f) => new Set([...f, ...add]));
    const t = setTimeout(() => setFresh((f) => { const n = new Set(f); add.forEach((x) => n.delete(x)); return n; }), 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return fresh;
}

const Empty = ({ t }: { t: string }) => <p className="rounded-2xl bg-cream-50 py-6 text-center text-sm text-gold-500">{t}</p>;

function PhotoInput({ label, file, onFile }: { label: string; file: string; onFile: (u: string) => void }) {
  return <PhotoPicker value={file} onChange={onFile} label={label} hint="ถ่ายสดจากกล้อง หรือเลือกรูปจากเครื่อง" />;
}

/* ---------- แอป ---------- */
function App({ user, onLogout }: { user: SessionUser; onLogout: () => void }) {
  const { toast } = useApp();
  const pwa = usePwa();
  // แจ้งเตือนบนโทรศัพท์: การ์ดชวนเปิดบนหน้างาน (ซ่อนได้) + เมนูโปรไฟล์
  const push = usePush();
  // ติดตั้งแอปก่อน (หัวแจ้งเตือนเป็นชื่อและโลโก้ KinApp แทน Chrome) แล้วค่อยเปิดแจ้งเตือน · "ไว้ทีหลัง" จำไว้ในเครื่อง
  // ค่าที่จำในเครื่อง: การ์ดที่กด "ไว้ทีหลัง" · ป้ายแนะนำ "ฉัน" (ครั้งเดียว) · ตัวอักษรใหญ่
  const [hidden, setHidden] = useState<string[]>([]);
  const [prefs, setPrefs] = useState(false);
  const [big, setBig] = useState(false);
  useEffect(() => {
    try {
      setHidden(["kin-push-hide", "kin-install-hide", "kin-coach-me"].filter((k) => localStorage.getItem(k) === "1"));
      setBig(localStorage.getItem("kin-big") === "1");
    } catch { /* ไม่เป็นไร */ }
    setPrefs(true);
  }, []);
  const hideCard = (k: string) => { setHidden((h) => [...h, k]); try { localStorage.setItem(k, "1"); } catch { /* ไม่เป็นไร */ } };
  const toggleBig = () => { const v = !big; setBig(v); try { localStorage.setItem("kin-big", v ? "1" : "0"); } catch { /* ไม่เป็นไร */ } toast(v ? "เปิดตัวอักษรใหญ่แล้ว" : "กลับเป็นตัวอักษรปกติแล้ว"); };
  const goMe = () => { setTab("perf"); setPerfView("me"); window.scrollTo(0, 0); hideCard("kin-coach-me"); };
  const installApp = async () => {
    if (pwa.canInstall) { if (await pwa.install()) toast("ติดตั้ง KinApp แล้ว · เปิดได้จากหน้าจอโทรศัพท์"); }
    else toast(pwa.iosHint ? "กดปุ่มแชร์ของ Safari แล้วเลือก \"เพิ่มไปยังหน้าจอโฮม\"" : "เปิดเมนูของเบราว์เซอร์ (⋮) แล้วเลือก \"ติดตั้งแอป\" หรือ \"เพิ่มลงในหน้าจอหลัก\"");
  };
  const togglePush = async () => {
    if (push.state === "on") toast(await push.disable());
    else if (push.state === "off") toast(await push.enable());
    else toast(push.state === "ios" ? "iPhone: กดปุ่มแชร์ของ Safari → \"เพิ่มไปยังหน้าจอโฮม\" แล้วเปิด KinApp จากไอคอน จึงเปิดแจ้งเตือนได้" : "เคยกดไม่อนุญาตไว้ · เปิดได้ที่ตั้งค่าของเครื่อง → การแจ้งเตือน → KinApp");
  };
  const needInstall = !pwa.installed && (pwa.canInstall || pwa.iosHint);
  const pushCard: "install" | "enable" | "denied" | null =
    push.state === "loading" || (push.state === "none" && !pwa.iosHint) ? null
    : needInstall && !hidden.includes("kin-install-hide") ? "install"
    : hidden.includes("kin-push-hide") ? null
    : push.state === "off" ? "enable" : push.state === "denied" ? "denied" : null;
  // นักบำบัดเปิดแอปมาเจอคิวทีมฟื้นฟูวันนี้ · ตำแหน่งอื่นเจองานวันนี้
  // ทำงานได้ทั้ง 2 ฝ่าย (ติ๊กใน KIN HR): สลับ งานพยาบาล / ทีมฟื้นฟู ที่แถบบนสุด · จำค่าที่เลือกไว้ในเครื่อง
  const dual = !!user.dual;
  const [side, setSide] = useState<"nurse" | "rehab">(isTherapist(user.role) ? "rehab" : "nurse");
  const physio = dual ? side === "rehab" : isTherapist(user.role);
  // ผู้บริหาร: สลับไปดูมุมมองของทีมฟื้นฟูได้ (เลือกดูทีละคน · ดูอย่างเดียว · components/care/PhysioWatch)
  const boss = !dual && (user.viewAs ?? user.role) === "Global Admin", watching = boss && side === "rehab";
  // ผู้บริหารกดชื่อสาขาบนหัวแอปเพื่อเลือกดูทีละสาขา (ตัวเดียวกับเว็บ · /api/auth/view) · โหลดใหม่แล้วกลับมาแท็บเดิม
  const [brOpen, setBrOpen] = useState(false);
  const closeBr = useCallback(() => setBrOpen(false), []);
  const allBr = boss && !user.viewAs, brName = allBr ? "ทุกสาขา" : user.branch || "-";
  const tabs = physio || watching ? PHYSIO_TABS : TABS;
  const [tab, setTab] = useState<Tab>(physio ? "ptoday" : "tasks");
  const sideKey = `kin.app.side.${user.id}`;
  const rehabTab: Tab = boss ? "pweek" : "ptoday";
  const pickSide = (v: "nurse" | "rehab") => { setSide(v); setTab(v === "rehab" ? rehabTab : "tasks"); try { localStorage.setItem(sideKey, v); } catch {} };
  useEffect(() => {
    if (!dual && !boss) return;
    try { const v = localStorage.getItem(sideKey); if ((v === "nurse" || v === "rehab") && v !== side) { setSide(v); setTab(v === "rehab" ? rehabTab : "tasks"); }
      const back = sessionStorage.getItem("kin.app.back"); if (back) { sessionStorage.removeItem("kin.app.back"); if ((v === "rehab" ? PHYSIO_TABS : TABS).some((x) => x.id === back)) setTab(back as Tab); } } catch {}
  }, [dual, boss]); // eslint-disable-line react-hooks/exhaustive-deps
  // เปลี่ยนแท็บ: เนื้อหาค่อย ๆ ขึ้น (ไม่โผล่ทั้งก้อน)
  const mainRef = useRef<HTMLElement>(null), firstTab = useRef(true);
  useEffect(() => {
    if (firstTab.current) { firstTab.current = false; return; }
    const m = mainRef.current; if (!m) return;
    m.classList.remove("ka-tab-in"); void m.offsetWidth; m.classList.add("ka-tab-in");
  }, [tab]);
  const [pkCount, setPkCount] = useState(0);
  // พยาบาล: ใครทำกายภาพแล้ววันนี้ (ดูอย่างเดียว · บันทึกการฟื้นฟูได้เฉพาะนักบำบัด)
  const [ptDone, setPtDone] = useState<Record<string, string>>({});
  useEffect(() => {
    if (physio || tab !== "residents") return;
    fetch("/api/clinic?op=physio_today", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((x: { today?: { resident_name: string; at: string; author: string | null }[] } | null) => x?.today && setPtDone(Object.fromEntries(x.today.map((t) => [t.resident_name, `${t.at}${t.author ? ` · ${t.author}` : ""}`]))))
      .catch(() => {});
  }, [physio, tab]);
  useEffect(() => { if (prefs && tab === "perf" && !hidden.includes("kin-coach-me")) hideCard("kin-coach-me"); }, [prefs, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // เวลาปัจจุบัน (อัปเดตทุกนาที) ใช้ตัดสินวันทำงานและงานเลยเวลา
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(h); }, []);
  // งานวันนี้ = งานที่ผู้จัดการมอบหมายในหน้า "ตรวจงานประจำวัน" ของวันทำงานนี้ · ส่งงานแล้วสถานะกลับไปให้ผู้จัดการตรวจ
  // วันทำงานตามเวลาไทย: ก่อน 07:00 ยังเป็นวันของเวรดึกเมื่อคืน (เปลี่ยนวันตอนเปลี่ยนเวร 07:00 ไม่ใช่เที่ยงคืน)
  /** ชั่วโมงเริ่มกะเช้าของสาขา (ตั้งที่หน้าตารางเวร · ไม่ได้ตั้ง = 7) */
  const shStart = useShiftCfg(user.branch);
  const workDay = workDayOf(now, shStart);
  const { rows: drows, ids: dids, update: updDaily, add: addDaily } = useCrud(`daily-${workDay}`, []);
  /** มอบหมายงานจากหน้ารายคน (หัวหน้าพยาบาล / มีสิทธิ์มอบหมายและตรวจงาน) · ใช้หน้าต่างเดียวกับระบบจัดการ ใส่ชื่อคนไข้ให้แล้ว */
  const canAssign = can(user, "tasks");
  /** คนสมัครใหม่รออนุมัติ (หัวหน้าพยาบาล / ผู้มีสิทธิ์เมนูทีม) · อนุมัติตามตำแหน่งที่เลือกตอนสมัคร · หัวหน้าพยาบาลอนุมัติได้เฉพาะทีมพยาบาล (canApprove จาก server) */
  const canApproveNurse = user.role === "Head Nurse" || can(user, "staff");
  const [signups, setSignups] = useState<{ id: string; name: string; email: string | null; role: string; canApprove: boolean; days: number }[]>([]);
  const [askApprove, setAskApprove] = useState<string | null>(null);
  const [signupAll, setSignupAll] = useState(false);
  /** พับการ์ดคนสมัคร (จำในเครื่องเป็นรายชื่อที่เห็นแล้ว · มีคนสมัครใหม่เพิ่ม = เปิดเองอีกครั้ง) */
  const SU_HIDE = "kin-su-hidden";
  const [suHidden, setSuHidden] = useState<string[]>([]);
  useEffect(() => { try { setSuHidden(JSON.parse(localStorage.getItem(SU_HIDE) || "[]")); } catch { /* ไม่จำก็ได้ */ } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const suFolded = signups.length > 0 && signups.every((p) => suHidden.includes(p.id));
  const foldSignups = (fold: boolean) => { const v = fold ? signups.map((p) => p.id) : []; setSuHidden(v); try { localStorage.setItem(SU_HIDE, JSON.stringify(v)); } catch { /* ไม่จำก็ได้ */ } };
  const [approving, setApproving] = useState(false);
  const loadSignups = () => { if (canApproveNurse) fetch("/api/users?op=signups", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setSignups(d.items ?? [])).catch(() => {}); };
  const roleTh = (r: string) => ROLE_INFO[r as Role]?.th ?? r;
  const approveNurse = async (p: { id: string; name: string; role: string }) => {
    setApproving(true);
    try {
      const r = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "approve_nurse", id: p.id }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || "อนุมัติไม่สำเร็จ"); setAskApprove(null); loadSignups(); return; }
      toast(`อนุมัติ ${p.name} เป็น${roleTh(p.role)}แล้ว · เข้าสู่ระบบได้ทันที`);
      setAskApprove(null); loadSignups();
    } finally { setApproving(false); }
  };
  const { rows: masterRows } = useCrud("master", MASTER_TASKS);
  const [assignFor, setAssignFor] = useState<{ name: string; room: string } | null>(null);
  /** มอบหมายงานจากหน้างานวันนี้: เลือกห้อง/หลายคนพร้อมกัน (ไม่ล็อกคนไข้) */
  const [assignAll, setAssignAll] = useState(false);
  const assignOpen = !!assignFor || assignAll;
  const closeAssign = () => { setAssignFor(null); setAssignAll(false); };
  // รายชื่อทีมพยาบาลของสาขา (ตารางเวรเดือนนี้) · คนที่เข้าเวรวันนี้ขึ้นก่อน พร้อมบอกเวร · โหลดเมื่อเปิดหน้าต่างมอบหมาย
  const [rosterM, setRosterM] = useState<Month | null>(null);
  useEffect(() => { if (assignOpen && !rosterM) fetchMonth(workDay.slice(0, 7)).then(setRosterM).catch(() => {}); }, [assignOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const careTeam = (rosterM?.team ?? []).filter((t) => ["Nurse", "Nurse Aide", "Head Nurse"].includes(t.role));
  const dutyOf = (n: string) => (rosterM?.shifts ?? []).filter((x) => x.date === workDay && x.staff_name === n).map((x) => `เวร${x.shift}`).join(" · ");
  const staffSub = Object.fromEntries(careTeam.map((t) => [t.name, [dutyOf(t.name) || "ไม่มีเวรวันนี้", ROLE_INFO[t.role as keyof typeof ROLE_INFO]?.th ?? t.role].join(" · ")]));
  const staffList = careTeam.map((t) => t.name).sort((a, b) => Number(!dutyOf(a)) - Number(!dutyOf(b)) || a.localeCompare(b, "th"));
  // รหัสงาน = รหัสแถวในฐานข้อมูล (ไม่ใช้ลำดับในรายการ เพราะลำดับเปลี่ยนได้เมื่อดึงข้อมูลใหม่)
  const tasks: Task[] = drows
    .map((r, k) => ({ id: dids[k], rid: dids[k], who: r[0], title: r[1], time: String(r[3] ?? "").slice(0, 5), end: /^\d{2}:\d{2}/.test(String(r[12] ?? "")) ? String(r[12]).slice(0, 5) : "", ins: r[6] && r[6] !== "-" ? r[6] : "ไม่มีคำสั่งงานเพิ่มเติม", done: r[5] && r[5] !== "รอทำ" ? (r[8] && r[8] !== "-" ? String(r[8]).slice(0, 5) : "ส่งแล้ว") : undefined, note: r[9] && r[9] !== "-" ? r[9] : "", shift: r[4], status: r[5], by: r[10] && r[10] !== "-" ? r[10] : undefined, owner: r[2] && r[2] !== "-" ? r[2] : undefined }))
    .sort((a, b) => a.time.localeCompare(b.time));
  // คิวจ่ายยา = ซองยาที่ห้องยาจัด (แอปจัดยา) ของวันนี้ · ตรวจ QA ผ่านแล้วจึงจ่ายได้
  const [packs, setPacks] = useRecords<Pack>("pharmacy-packs", []);
  const [drugs] = useRecords<Drug>("pharmacy-drugs", DRUGS0);
  const { rows: healthRows, add: addHealth } = useCrud("health", HEALTH);
  const { residents: live } = useResidents();
  // รายชื่อจริงจากทะเบียนผู้รับบริการ (สำเนาในเครื่องใช้ตอนออฟไลน์) · ไม่ใช้ชื่อตัวอย่าง
  // พยาบาลไม่เห็น OPD (มาเฉพาะฟื้นฟู ไม่ได้พัก) · ทีมฟื้นฟูเห็นทุกคน
  const RESIDENTS = live.filter((r) => physio || !isOpd(r.status)).map((r) => ({ id: r.id, name: r.full_name, room: r.room ?? "-", age: r.age ?? "-", wait: waitContract(r.status) }));
  // นัดหมายและงานส่วนกลาง: ชุดข้อมูลเดียวกับที่ผู้จัดการ/หัวหน้าพยาบาลบันทึกในระบบจัดการ
  const { rows: apptRows } = useCrud("appointments", []);
  // งานส่วนกลาง: ทำแล้วถ่ายรูปส่ง (รอบละครั้ง ทุกวัน / ทุกสัปดาห์ / ทุกเดือน) · นับเป็นผลงานใน KPI
  type Fac = { id: string; name: string; category: string | null; schedule: string; instruction?: string | null; manual: boolean; assignee: string | null; done: boolean; late: boolean; last: { id: string; by: string; at: string; note: string | null } | null };
  const [fac, setFac] = useState<Fac[]>([]);
  // นักบำบัด: เห็นเฉพาะงานส่วนกลางที่ระบุชื่อตัวเอง (งานส่วนกลางทั่วไปเป็นของทีมดูแล)
  const loadFac = () => { fetch("/api/care?op=facility&mine=1", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setFac(rehabOnly(user) ? (d.items as Fac[]).filter((x) => x.assignee === user.name) : d.items)).catch(() => {}); };
  usePoll(loadFac, 60_000);
  const [facPick, setFacPick] = useState<Fac | null>(null);
  const [facBusy, setFacBusy] = useState(false);
  const tomorrowIso = new Date(Date.now() + 7 * 3600e3 + 864e5).toISOString().slice(0, 10);
  const appts = upcomingAppts(apptRows).filter(({ r }) => apptIso(r[0]) <= tomorrowIso).map(({ r }) => ({ who: r[2], what: r[3], when: `${apptIso(r[0]) === iso() ? "วันนี้" : "พรุ่งนี้"} ${(r[1] ?? "").slice(0, 5)}`, by: r[4], where: [r[7], r[6]].filter((x) => x && x !== "-").join(" · ") }));
  const [profile, setProfile] = useState<string | null>(null);
  /** เปิดประวัติพร้อมฟอร์มบันทึกแรกรับ (จากการ์ดรอแรกรับ) */
  const [admitP, setAdmitP] = useState(false);
  /** เปิดประวัติที่แท็บนี้ (เช่น บันทึกพยาบาล จากหน้ารายคน) */
  const [profTab, setProfTab] = useState<string | null>(null);
  const [vitalsFor, setVitalsFor] = useState<string | null>(null);
  const todayIso = iso();
  const queue = packs.filter((p) => p.date === todayIso).sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || a.who.localeCompare(b.who, "th"));
  const ready = queue.filter((p) => p.qa === "ตรวจผ่าน" && !p.given);
  const lowFor = (who: string) => drugs.filter((x) => x.who === who && !x.hold && (daysLeft(x) ?? 99) <= 2);
  const [handover, setHandover] = useRecords("staff-handover", HANDOVER0);
  // ผลงานพิเศษ คำชม และกำลังใจของสาขา (บันทึกจริง เห็นทุกเครื่อง)
  /** nudges = งานที่หัวหน้ากด "ตามงาน" และยังไม่ส่ง (ถึงฉัน หรือถึงทุกคนในสาขา) */
  type Nudge = { id: string; taskId: string; task: string; resident: string | null; message: string | null; sentBy: string; at: string; time: string | null };
  type Feed = { kudos: { task_title: string; resident_name: string | null; given_by: string; at: string }[]; cheers: { message: string; sent_by: string; at: string }[]; bonusToday: number; nudges?: Nudge[] };
  const [feed, setFeed] = useState<Feed>({ kudos: [], cheers: [], bonusToday: 0 });
  const loadFeed = () => { fetch("/api/ops?op=feed", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setFeed(d)).catch(() => {}); };
  useEffect(loadFeed, []);
  useAutoRefresh(() => { loadFeed(); loadShift(); }); // ผลงานพิเศษ คำชม กำลังใจของทีม ตามงาน และเวรของฉัน
  // server ปฏิเสธการบันทึก (เช่น งานนี้มีคนส่งแล้ว ซองยานี้ให้ยาแล้ว) แสดงเหตุผล · ข้อมูลในเครื่องโหลดใหม่จาก server ให้เอง
  useEffect(() => {
    const onErr = (e: Event) => { const d = (e as CustomEvent<{ key: string; message: string }>).detail; if (d?.message && /^(daily-|pharmacy-packs$|staff-)/.test(d.key)) toast(d.message); };
    window.addEventListener(SYNC_ERROR_EVENT, onErr);
    return () => window.removeEventListener(SYNC_ERROR_EVENT, onErr);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const bonus = feed.bonusToday;
  const [fab, setFab] = useState(false);
  // หน้างานวันนี้แบบกระชับ: แถว "ต้องรู้ก่อนเริ่มงาน" พับไว้ก่อน · วิธีติดตั้งบน iPhone เปิดเป็นหน้าต่างเล็ก
  const [know, setKnow] = useState(false);
  const [iosHelp, setIosHelp] = useState(false);
  const [modal, setModal] = useState<null | "facility" | "task" | "sop" | "proxy" | "bonus" | "dispense" | "metrics" | "handover" | "write" | "pwd" | "manual" | "viewtask">(null);
  /** งานที่เปิดอยู่ = รหัสแถวงาน (string) · ซองยาที่เปิดอยู่ = รหัสซอง (number) */
  const [cur, setCur] = useState<string | number | null>(null);
  const [photo, setPhoto] = useState("");
  const [note, setNote] = useState("");
  const [shareFam, setShareFam] = useState(true);
  const [bonusWho, setBonusWho] = useState("");
  const [bonusText, setBonusText] = useState("");
  const [hoText, setHoText] = useState("");
  const [hoWho, setHoWho] = useState("");
  const [hoType, setHoType] = useState(TYPES[0]);
  // อัปเดตถึงครอบครัว (ข้อความ/รูป) และลิงก์ให้ญาติ
  const [fu, setFu] = useState<{ id: string; name: string; text: string; photo: string; busy: boolean } | null>(null);
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const sendFamilyUpdate = async () => {
    if (!fu) return;
    if (!fu.text.trim() && !fu.photo) return toast("พิมพ์ข้อความหรือแนบรูปอย่างน้อยหนึ่งอย่าง");
    setFu({ ...fu, busy: true });
    try {
      const r = await fetch("/api/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "family_update", residentId: fu.id, text: fu.text, photo: fu.photo || undefined }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "ส่งไม่สำเร็จ");
      toast(`ส่งข่าวถึงญาติแล้ว · ${fu.name} · ขึ้นในสมุดภาพประจำวัน`);
      setFu(null);
    } catch (e) { toast((e as Error).message); setFu((x) => (x ? { ...x, busy: false } : x)); }
  };

  const close = () => { setModal(null); setPhoto(""); setNote(""); setShareFam(true); setCur(null); setProxyFor(null); setProxyReason(PROXY_REASONS[0]); };
  const open = (m: NonNullable<typeof modal>, i: string | number | null = null) => { setCur(i); setPhoto(""); setNote(""); setModal(m); };
  // งานของฉัน = งานที่ระบุชื่อฉัน หรืองานที่ไม่ระบุคนในกะที่ฉันเข้าเวร (จากตารางเวร)
  // ดึงเวรใหม่เป็นระยะ (พร้อม feed) และเมื่อกลับมาที่แอป · เปลี่ยนเวร 07:00/19:00 ระหว่างเปิดแอปค้างไว้ก็ถูกต้อง
  type ShiftRef = { date: string; shift: string } | null;
  const [shiftInfo, setShiftInfo] = useState<{ cur: ShiftRef; next: ShiftRef } | undefined>(undefined);
  const loadShift = () => { fetchToday().then((d) => setShiftInfo({ cur: d.shift ?? null, next: d.next ?? null })).catch(() => setShiftInfo((x) => x ?? { cur: null, next: null })); };
  /** เวรที่แสดงบนหัวแอป: เวรตอนนี้ หรือเวรถัดไปของวันนี้ */
  const shownShift = shiftInfo === undefined ? undefined : (shiftInfo.cur ?? shiftInfo.next)?.shift ?? null;
  // เวรของวันทำงานที่แสดงอยู่ (วันที่ของเวร = workDay) · ก่อน 07:00 เวรเช้าของวันนี้เป็นของวันทำงานถัดไป
  //  ไม่นับงานกะเช้าของเมื่อวาน (ยังอยู่ในวันทำงานนี้) เป็นงานของฉัน
  const myShift = shiftInfo === undefined ? undefined : [shiftInfo.cur, shiftInfo.next].find((x) => x?.date === workDay)?.shift ?? null;
  useEffect(() => {
    loadShift();
    // กลับมาเปิดแอปจากพื้นหลัง (PWA บางเครื่องไม่ยิง focus) · focus และทุก 1 นาทีอยู่ใน useAutoRefresh ด้านบน
    const onShow = () => { if (document.visibilityState === "visible") loadShift(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // นักบำบัด: งานของฉัน = งานที่ระบุชื่อตัวเองเท่านั้น (ไม่รับงานกลางของเวร)
  const isMine = (k: Task) => k.owner === user.name || (!physio && !k.owner && !!myShift && k.shift === `กะ${myShift}`);
  const [taskView, setTaskView] = useState<"mine" | "all">("mine");
  // ส่งงานได้: งานที่ระบุชื่อฉัน · งานกลางของเวรที่ฉันเข้า · หัวหน้าพยาบาล/ผู้ตรวจงาน ส่งงานกลางได้ทุกเวร
  // งานของคนอื่น (หรืองานกลางของเวรอื่น) ต้องกด "ทำแทน" และยืนยัน ระบบบันทึกว่าใครทำแทนใคร
  const canSubmit = (k: Task) => k.owner === user.name || (!k.owner && (isMine(k) || can(user, "tasks.review")));
  const ownerOf = (k: Task) => k.owner || `ทีม${k.shift ?? "เวร"}`;
  const [proxyFor, setProxyFor] = useState<string | null>(null);
  const [proxyReason, setProxyReason] = useState(PROXY_REASONS[0]);
  const doFor = (k: Task) => { setCur(k.id); setProxyReason(PROXY_REASONS[0]); setModal("proxy"); };
  /** ป้ายทำแทนจากบันทึกงาน "ทำแทน <ชื่อ> · <เหตุผล> · <โน้ต>" */
  const proxyText = (n?: string) => { if (!n?.startsWith("ทำแทน")) return ""; const p = n.split(" · "); return PROXY_REASONS.includes(p[1]) ? `${p[0]} · ${p[1]}` : p[0]; };
  // รีวิวจากครอบครัวของฉัน (คะแนนเฉลี่ยย้อนหลัง 90 วัน)
  const [myRev, setMyRev] = useState<{ reviews: number; avg: number | null; recent: StaffReview[] } | null>(null);
  useEffect(() => { fetch("/api/reviews?op=mine", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then(setMyRev).catch(() => {}); }, []);
  const myStars = myRev?.avg ? myRev.avg.toFixed(1) : "-";
  // ผลตรวจงานของฉันจากหัวหน้า ย้อนหลัง 7 วัน (ดาว 1–2 ดวง = ต้องแก้ไข ขึ้นก่อน)
  type MyReview = { id: string; date: string; task: string; name: string; stars: number; note: string | null; by: string | null; at: string | null };
  const [myReviews, setMyReviews] = useState<MyReview[]>([]);
  usePoll(() => { fetch("/api/care?op=my_reviews", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setMyReviews(d.items ?? [])).catch(() => {}); }, 120_000);
  const reviewOf = (rid?: string) => (rid ? myReviews.find((x) => x.id === rid) : undefined);
  const starText = (n: number) => `${"★".repeat(n)}${"☆".repeat(Math.max(0, 5 - n))}`;
  // KPI เดือนนี้: อันดับในสาขา (รายละเอียดแยกส่วนเห็นเฉพาะของตัวเอง)
  const [kpi, setKpi] = useState<KpiResp | null>(null);
  const [perfView, setPerfView] = useState<"me" | "team" | "rank">("me");
  useEffect(() => {
    if (tab !== "perf") return;
    const d = new Date();
    fetch(`/api/kpi?month=${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then(setKpi).catch(() => {});
  }, [tab]);
  const doneTasks = tasks.filter((t) => t.done);
  // รูปหลักฐานของงานที่ส่งแล้ว (โหลดเฉพาะตอนเปิดแท็บผลงานทีม)
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const doneIds = doneTasks.map((t) => t.rid).filter(Boolean).join(",");
  useEffect(() => {
    if (tab !== "perf" || perfView !== "team" || !doneIds) return;
    fetch(`/api/care?op=task_photos&ids=${encodeURIComponent(doneIds)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : { photos: {} })).then((d) => setPhotos(d.photos ?? {})).catch(() => {});
  }, [tab, perfView, doneIds]);
  // งานที่ฉันส่งแล้ววันนี้ (ล่าสุดก่อน)
  const mySent = doneTasks.filter((k) => k.by === user.name).sort((a, b) => String(b.done).localeCompare(String(a.done)));
  // งานที่เพิ่งส่ง: ค้างในรายการสั้น ๆ (ติ๊กเขียว ขีดฆ่า แล้วเลื่อนออก) ให้เห็นว่างานไหนเพิ่งส่ง · ตัวนับ "ทำไปแล้ว" นับทันที
  const [leaving, setLeaving] = useState<Record<string, Task>>({});
  const pendingAll = tasks.map((k) => leaving[k.id] ?? k).filter((t) => !t.done);
  const myPending = pendingAll.filter(isMine);
  const freshTask = useFresh(pendingAll.map((k) => k.id));
  const waiting = taskView === "mine" ? myPending : pendingAll;
  const t = cur !== null ? tasks.find((x) => x.id === cur) : undefined;
  // กำหนดเวลาของงาน (เวลาไทย) · งานกะดึกก่อน 07:00 เป็นของวันถัดจากวันทำงาน (เหมือนหน้ามอบหมายงาน)
  const atOf = (k: Task, hm: string) => {
    const m = hm.match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const t = Date.parse(`${workDay}T${m[1].padStart(2, "0")}:${m[2]}:00+07:00`);
    return k.shift === "กะดึก" && nightAfterMidnight(hm, shStart) ? t + 864e5 : t;
  };
  const dueAt = (k: Task) => atOf(k, k.time);
  /** เลยเวลาเมื่อ: มีช่วงเวลาทำ = เลยเวลาสิ้นสุด · ไม่มี = เลยเวลาเริ่ม LATE_MIN นาที */
  const deadlineOf = (k: Task) => (k.end ? atOf(k, k.end) : (() => { const d = dueAt(k); return d === null ? null : d + LATE_MIN * 60e3; })());
  const isLate = (k: Task) => !k.done && (deadlineOf(k) ?? Infinity) < now;
  const dueIn = (k: Task) => {
    const d = dueAt(k); if (d === null) return null;
    // อยู่ในช่วงเวลาทำ (เริ่มแล้ว ยังไม่ถึงเวลาสิ้นสุด) = "ทำได้ถึง HH:MM"
    const e = k.end ? deadlineOf(k) : null;
    if (e !== null && d <= now && now <= e) { const left = Math.round((e - now) / 60e3); return <small>{left < 60 ? `เหลือ ${left} นาที` : `ทำได้ถึง ${k.end}`}</small>; }
    const ref = e !== null && now > e ? e : d;
    const min = Math.round((ref - now) / 60e3);
    return <small className={min < 0 ? "is-late" : ""}>{min < 0 ? (-min >= 60 ? `เลย ${Math.floor(-min / 60)} ชม.` : `เลย ${-min} นาที`) : min < 60 ? `อีก ${min} นาที` : `อีก ${Math.floor(min / 60)} ชม.`}</small>;
  };
  const [taskTab, setTaskTab] = useState<"todo" | "sent" | "fac">("todo");
  const myLate = myPending.filter(isLate);
  const myGroups = Object.entries(myPending.filter((k) => !isLate(k)).reduce<Record<string, Task[]>>((g, k) => ({ ...g, [k.time]: [...(g[k.time] ?? []), k] }), {})).sort(([a], [b]) => a.localeCompare(b));
  const others = pendingAll.filter((k) => !isMine(k));
  const doneForMe = doneTasks.filter((k) => k.owner === user.name && k.by && k.by !== user.name);
  const fixCount = myReviews.filter((r) => r.stars <= 2).length;
  const myShiftText = shownShift === undefined ? "กำลังตรวจตารางเวร…" : shownShift ? `เวร${shownShift} ${shiftRange(shStart, shownShift === "ดึก")}` : isOfficeRole(user.role) ? `เวลาทำงานปกติ ${officeRange()}` : "วันนี้ไม่มีเวรในตาราง";
  const roomOf = (name: string) => { const r = RESIDENTS.find((x) => x.name === name)?.room; return r && r !== "-" ? r : ""; };
  const ownerTag = (k: Task) => (k.owner === user.name ? <em className="ka-me">งานของคุณ</em> : !isMine(k) ? <em className="ka-own">{k.owner ? `ของ${k.owner}` : `ทีม${k.shift ?? "เวร"}`}</em> : null);
  // ตามงาน: แถบแดงบนสุด + ป้าย "ถูกตาม" ที่งาน · ตอบว่าทำไม่ได้ = ส่งเหตุผลถึงหัวหน้า
  const nudges = feed.nudges ?? [];
  const freshNudge = useFresh(nudges.map((n) => n.id));
  const nudged = new Set(nudges.map((n) => n.taskId));
  const [why, setWhy] = useState<string | null>(null);
  const NUDGE_WHY = ["ผู้ป่วยหลับอยู่", "ผู้ป่วยไม่พร้อม", "ติดงานด่วน", "ผู้ป่วยไม่อยู่ในห้อง"];
  const replyNudge = async (n: Nudge, reason: string) => {
    const r = await fetch("/api/ops", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "nudge_reply", id: n.id, reason }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast(d.error || "ส่งไม่สำเร็จ"); return; }
    toast(`แจ้งหัวหน้าแล้ว · ${n.task} · ${reason}`); setWhy(null); loadFeed();
  };
  /** แถวงานแบบเส้นเวลา: เวลา + อีกกี่นาที · ชื่องาน · ผู้รับบริการและห้อง · ปุ่มส่งงาน (ถ่ายรูป) หรือทำแทน */
  const taskRow = (k: Task) => (
    <li key={k.id} className={`kn-tl-row ${isLate(k) ? "is-late" : ""} ${canSubmit(k) ? "" : "is-other"} ${leaving[k.id] ? "is-sent" : ""} ${freshTask.has(k.id) ? "is-new" : ""}`}>
      <button type="button" className="kn-tl-main" onClick={() => open("sop", k.id)}>
        <span className="kn-tm"><b>{k.time || "-"}{k.end ? <i className="not-italic font-medium">–{k.end}</i> : null}</b>{dueIn(k)}</span>
        <span className="ka-t"><b>{k.title}{k.rid && nudged.has(k.rid) && <em className="ka-nudged">ถูกตาม</em>}</b><small>{k.who}{roomOf(k.who) ? ` · ห้อง ${roomOf(k.who)}` : ""}{ownerTag(k) && <> · {ownerTag(k)}</>}</small></span>
      </button>
      {leaving[k.id] ? <span className="kn-cam is-sent" role="status"><Icon name="check" className="h-4 w-4" />ส่งแล้ว</span>
        : canSubmit(k)
        ? <button type="button" className="kn-cam" onClick={() => { open("task", k.id); setProxyFor(null); }}><Icon name="camera" className="h-4 w-4" />ส่ง</button>
        : <button type="button" className="kn-cam is-ghost" onClick={() => doFor(k)}>ทำแทน</button>}
    </li>
  );
  // ผู้รับบริการ: วัดสัญญาณชีพวันนี้แล้วหรือยัง (จากบันทึกสุขภาพ) · ประวัติแพ้ยา (จากสัญญา)
  const thToday = (() => { const d = new Date(now); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear() + 543}`; })();
  const measured: Record<string, string> = {};
  for (const r of healthRows) if (String(r[0]).startsWith(thToday)) { const tm = String(r[0]).slice(11, 16); if (!measured[r[1]] || tm > measured[r[1]]) measured[r[1]] = tm; }
  const [allergy, setAllergy] = useState<Record<string, string>>({});
  useEffect(() => {
    fetch("/api/care?op=allergies", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).then((d: { items: { name: string; drug: string | null }[] }) => {
      const m: Record<string, string> = {};
      for (const x of d.items ?? []) { const v = String(x.drug ?? "").trim(); if (v && v !== "-" && v !== NO_ALLERGY && v !== "ปฏิเสธ") m[x.name] = v.length > 26 ? `${v.slice(0, 26)}…` : v; }
      setAllergy(m);
    }).catch(() => {});
  }, []);
  const [resQ, setResQ] = useState("");
  /** กรองผู้รับบริการ: all ทั้งหมด · due ต้องวัด (รอบการวัดรายบุคคล) · todo ยังไม่วัดวันนี้ · meds ยามื้อนี้ค้าง · intake รอแรกรับ */
  const [resTodo, setResTodo] = useState<"all" | "todo" | "due" | "meds" | "intake">("all");
  /** กรองตามห้อง (ปุ่มห้องในแถวตัวกรอง) · "" = ทุกห้อง · "-" = ยังไม่มีห้อง */
  const [resRoom, setResRoom] = useState("");
  /** หน้าต่างเลือกห้อง (การ์ดห้อง) */
  const [roomOpen, setRoomOpen] = useState(false);
  const [resPick, setResPick] = useState<(typeof RESIDENTS)[number] | null>(null);
  // รายงานเหตุการณ์ไม่พึงประสงค์ (หกล้ม ยาผิด แผลใหม่) · แจ้งหัวหน้าพยาบาลทันที
  const [incOpen, setIncOpen] = useState(false);
  // รอบการวัดรายบุคคล: ใครถึงรอบวัดอะไร (นับจากครั้งล่าสุดที่บันทึกจริง) · ดึงใหม่หลังบันทึกสัญญาณชีพ
  const [vdue, setVdue] = useState<VitalDueRow[]>([]);
  const loadVdue = () => { if (physio) return; fetchVitalDue().then((d) => setVdue(d.items)).catch(() => {}); };
  useEffect(() => { loadVdue(); window.addEventListener(VITAL_DUE_EVENT, loadVdue); return () => window.removeEventListener(VITAL_DUE_EVENT, loadVdue); }, []);
  useAutoRefresh(loadVdue);
  // รอแรกรับและตั้งรอบการวัด: คนรับเข้าใหม่ที่ยังไม่มีแบบประเมินแรกรับ · กดชื่อแล้วเปิดประวัติพร้อมฟอร์มแรกรับ
  const [intake, setIntake] = useState<Intake[]>([]);
  const loadIntake = () => { if (physio) return; fetchIntake().then(setIntake).catch(() => {}); };
  useEffect(() => { loadIntake(); window.addEventListener(INTAKE_EVENT, loadIntake); return () => window.removeEventListener(INTAKE_EVENT, loadIntake); }, []);
  useAutoRefresh(loadIntake);
  useAutoRefresh(loadSignups, 60_000);
  useEffect(() => { const f = () => loadSignups(); window.addEventListener("focus", f); return () => window.removeEventListener("focus", f); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadSignups(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // นักบำบัด: ไม่เห็นงานของพยาบาล (ถึงรอบวัด · ยาค้าง · รอแรกรับ) · เห็นเฉพาะงานกายภาพและงานส่วนกลางที่มอบหมายให้
  const needBy: Record<string, ReturnType<typeof needOf>> = physio ? {} : Object.fromEntries(vdue.map((r) => [r.name, needOf(r)]).filter(([, n]) => (n as unknown[]).length));
  const dueCount = Object.keys(needBy).length, overCount = Object.values(needBy).filter((n) => n.some((x) => x.due.cls === "over")).length;
  const goDue = () => { setTab("residents"); setResTodo("due"); setResQ(""); window.scrollTo(0, 0); };
  const goMeds = () => { setTab("meds"); window.scrollTo(0, 0); };
  // ยามื้อนี้ที่ยังไม่ได้ให้ (ข้อมูลชุดเดียวกับแท็บให้ยา · components/pharmacy/GiveMeds) · ดึงใหม่หลังบันทึกการให้ยา
  const [slots, setSlots] = useState<DaySlot[]>([]);
  const loadSlots = () => { fetchDaySlots(medDay()).then(setSlots).catch(() => {}); };
  useEffect(() => { loadSlots(); window.addEventListener(MEDS_EVENT, loadSlots); return () => window.removeEventListener(MEDS_EVENT, loadSlots); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useAutoRefresh(loadSlots);
  const nowMeal = mealByClock();
  const medsLeftOf = (name: string) => drugsFor(drugs, name, nowMeal, medDay()).filter((d) => !slotOf(slots, d.id, nowMeal).length).length;
  const medsLeft = physio ? [] : RESIDENTS.map((r) => ({ name: r.name, n: medsLeftOf(r.name) })).filter((x) => x.n > 0);
  const intakeOf = (name: string) => intake.find((x) => x.name === name);
  /** ป้ายสถานะสั้นของคนนี้ (แท็บผู้รับบริการ): เลยกำหนดวัด · ถึงรอบ · ยามื้อนี้ค้าง · รอแรกรับ · ไม่มีเรื่องค้าง = วัดแล้ว/ยังไม่วัด */
  const statusOf = (name: string): [string, string][] => {
    const out: [string, string][] = [], n = needBy[name] ?? [];
    const over = n.filter((x) => x.due.cls === "over"), due = n.filter((x) => x.due.cls === "due");
    if (over.length) out.push(["bad", `${VITAL_SHORT[over[0].k]} ${over[0].due.text}`]);
    if (due.length) out.push(["warn", `ถึงรอบ ${due.map((x) => VITAL_SHORT[x.k]).join(" ")}`]);
    const m = medsLeftOf(name);
    if (m) out.push(["warn", `ยามื้อ${nowMeal}ค้าง ${m}`]);
    if (intakeOf(name)) out.push(["info", "รอแรกรับ"]);
    if (!out.length) out.push(measured[name] ? ["ok", `วัดแล้ว ${measured[name]} น.`] : ["", "ยังไม่วัดวันนี้"]);
    if (ptDone[name]) out.push(["ok", "ทีมฟื้นฟูแล้ว"]);
    return out;
  };
  // ความคืบหน้าของเวร: งานของฉัน (ระบุชื่อฉัน หรืองานกลางของเวรที่ฉันเข้า) ที่ส่งแล้ว / ทั้งหมด
  const myDoneN = doneTasks.filter(isMine).length, myTotalN = myDoneN + myPending.length;
  // จ่ายยา: เปิดที่มื้อตามเวลาตอนนี้ · กรองตามสถานะซอง
  const [meal, setMeal] = useState(() => { const h = new Date().getHours() + new Date().getMinutes() / 60; return h < 10.5 ? MEALS[0] : h < 15 ? MEALS[1] : h < 19.5 ? MEALS[2] : MEALS[3]; });
  const [medF, setMedF] = useState<"" | "ready" | "wait" | "done">("");
  const packState = (p: Pack) => (p.given ? "done" : p.qa === "ตรวจผ่าน" ? "ready" : "wait");
  const mealQ = queue.filter((p) => p.meal === meal);
  const [review, setReview] = useState<{ stars: number | null; note: string | null; by: string | null } | null>(null);
  useEffect(() => {
    setReview(null);
    if (modal !== "viewtask" || !t?.rid) return;
    fetch(`/api/care?op=task_photo&id=${encodeURIComponent(t.rid)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return;
      if (d.photo) setPhotos((p) => ({ ...p, [t.rid!]: d.photo }));
      setReview({ stars: d.stars ?? null, note: d.note ?? null, by: d.by ?? null });
    }).catch(() => {});
  }, [modal, t?.rid]); // eslint-disable-line react-hooks/exhaustive-deps
  const md = cur !== null ? packs.find((x) => x.id === cur) : undefined;
  const unread = handover.length;
  const facMine = fac.filter((x) => x.last?.by === user.name && x.last.at.startsWith(todayIso)).length;
  const mine = doneTasks.length + bonus + facMine;
  const facLeft = fac.filter((x) => !x.done);
  /** งานส่วนกลางที่ระบุชื่อฉัน (ฝั่งทีมฟื้นฟู · คนที่ทำได้ 2 ฝ่ายไม่เห็นงานส่วนกลางของทีมดูแลปนมา) */
  const myFac = fac.filter((x) => x.assignee === user.name), myFacLeft = myFac.filter((x) => !x.done);
  const saveFac = async () => {
    if (!facPick || facBusy) return;
    if (!photo) return toast("กรุณาถ่ายรูปหลักฐาน");
    setFacBusy(true);
    try {
      const r = await fetch("/api/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "facility_done", taskId: facPick.id, photo, note }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "ส่งงานไม่สำเร็จ กรุณาลองใหม่");
      toast(`ส่งงานส่วนกลางแล้ว · ${facPick.name} · นับเป็นผลงานของคุณ`);
      close(); setFacPick(null); loadFac();
    } catch (e) { toast((e as Error).message); loadFac(); }
    finally { setFacBusy(false); }
  };

  const openNudges = nudges.filter((n) => !tasks.find((k) => k.rid === n.taskId)?.done);
  /** หัวหน้าตามงาน: ส่งงาน หรือบอกว่าทำไม่ได้ */
  const nudgeRows = () => openNudges.map((n) => {
    const t = tasks.find((k) => k.rid === n.taskId);
    return (
      <div key={n.id} className={`kn-todo is-red ${freshNudge.has(n.id) ? "is-new" : ""}`} role="alert">
        <div className="kn-todo-t">
          <span className="kn-k">หัวหน้าตามงาน · {n.at}</span>
          <b>{n.task}{n.resident ? ` · ${n.resident}` : ""}</b>
          <small>{n.time ? `กำหนด ${n.time} น. · ` : ""}{n.sentBy}{n.message ? `: "${n.message}"` : ""}</small>
          {why === n.id && <div className="kn-why"><small>ทำไม่ได้เพราะ</small>{NUDGE_WHY.map((w) => <button key={w} type="button" onClick={() => replyNudge(n, w)}>{w}</button>)}<button type="button" className="is-x" onClick={() => setWhy(null)}>ยกเลิก</button></div>}
        </div>
        {why !== n.id && <div className="kn-todo-a">
          {t && canSubmit(t) && <button type="button" className="kn-go" onClick={() => { open("task", t.id); setProxyFor(null); }}>ส่งงาน</button>}
          {t && !canSubmit(t) && <button type="button" className="kn-go" onClick={() => open("sop", t.id)}>ดูงาน</button>}
          <button type="button" className="kn-go is-text" onClick={() => setWhy(n.id)}>ทำไม่ได้</button>
        </div>}
      </div>
    );
  });
  /** งานที่ฉันส่งแล้ววันนี้ + ผลตรวจ · งานของฉันที่มีคนทำแทน */
  const sentBody = () => <>
    {mySent.length === 0 && doneForMe.length === 0 && <Empty t="ยังไม่มีงานที่คุณส่งวันนี้" />}
    {mySent.length > 0 && <ul className="ka-list">{mySent.map((k) => {
      const rv = reviewOf(k.rid);
      const proxy = proxyText(k.note);
      return (
        <li key={k.id}><button type="button" className="ka-row" onClick={() => open("viewtask", k.id)}>
          <span className="ka-time"><b>{k.done}</b></span>
          <span className="ka-t"><b>{k.title}</b><small>{k.who}</small>
            <span className="ka-tags">
              {proxy && <em className="ka-flag info">{proxy}</em>}
              {!rv ? <em className={`ka-flag ${k.status === "ตรวจแล้ว" ? "ok" : "warn"}`}>{k.status === "ตรวจแล้ว" ? "ตรวจแล้ว" : "รอหัวหน้าตรวจ"}</em>
                : <em className={`ka-flag ${rv.stars <= 2 ? "warn" : "ok"}`}>{rv.stars <= 2 ? "ต้องแก้ไข" : "ตรวจแล้ว"} <span className="review-stars">{starText(rv.stars)}</span></em>}
            </span>
            {rv?.note && <small className="ka-quote">&ldquo;{rv.note}&rdquo;</small>}
          </span>
          <Icon name="chevron" className="ka-chev" />
        </button></li>
      );
    })}</ul>}
    {doneForMe.length > 0 && <><p className="ka-h">มีคนทำแทนให้คุณ</p><ul className="ka-list">{doneForMe.map((k) => (
      <li key={k.id} className="ka-row"><span className="ka-dot is-ok" /><span className="ka-t"><b>{k.title}</b><small>{k.who} · {k.by} ทำแทนให้แล้ว {k.done} น.</small></span></li>
    ))}</ul></>}
  </>;
  /** งานส่วนกลาง 1 แถว */
  const facRow = (f: Fac) => (
    <li key={f.id} className={`ka-row ${f.late && !f.done ? "is-late" : ""}`}>
      <span className="ka-t"><b>{f.name}{f.manual && <em className="ka-flag me">มอบหมายให้คุณ</em>}</b>
        <small>{[f.category, f.schedule].filter((x) => x && x !== "-").join(" · ")}</small>
        {f.instruction && !f.done && <small className="text-gold-700">{f.instruction}</small>}
        {f.done && f.last && <small className="text-emerald-800">ทำแล้ว {f.last.at.slice(11)} น. โดย {f.last.by}</small>}
        {!f.done && f.late && <small className="font-semibold text-red-700">เลยเวลาแล้ว ยังไม่มีคนทำ</small>}</span>
      {!f.done && <button type="button" className="ka-send" onClick={() => { setFacPick(f); setPhoto(""); setNote(""); setModal("facility"); }}><Icon name="camera" className="h-5 w-5" /><span>ทำแล้ว</span></button>}
    </li>
  );
  /** ต้องรู้ก่อนเริ่มงาน: แถวเดียว กดเพื่อกาง/พับ (เริ่มต้นพับไว้) · ไม่มีส่งเวรค้าง = ลิงก์เขียนส่งเวรอยู่ในแถวเดียวกัน */
  const knowSec = () => (
    <section className="ka-know" aria-label="ต้องรู้ก่อนเริ่มงาน">
      <div className="ka-know-bar">
        {(handover.length > 0 || appts.length > 0) && (
          <button type="button" className="ka-know-t" aria-expanded={know} aria-controls="ka-know-body" onClick={() => setKnow(!know)}>
            <span className={`ka-dot ${handover.length > 0 ? "is-warn" : ""}`} />
            <span className="ka-know-x">{[handover.length > 0 ? `สมุดส่งเวร ${handover.length} เรื่อง` : "", appts.length > 0 ? `นัด ${appts.length} รายการ` : ""].filter(Boolean).join(" · ")}</span>
            <Icon name="chevron" className={`ka-know-c ${know ? "is-open" : ""}`} />
          </button>
        )}
        {handover.length === 0 && <button type="button" className="ka-link" onClick={() => open("handover")}><Icon name="book" className="h-4 w-4" />สมุดส่งเวร · เขียนส่งเวร</button>}
      </div>
      {know && (handover.length > 0 || appts.length > 0) && (
        <ul id="ka-know-body" className="ka-list">
          {handover.length > 0 && (
            <li><button type="button" className="ka-row" onClick={() => open("handover")}>
              <span className="ka-dot is-warn" /><span className="ka-t"><b>สมุดส่งเวร {handover.length} เรื่อง</b><small>{handover[0].who ? `${handover[0].who} · ` : ""}{handover[0].text}</small></span><Icon name="chevron" className="ka-chev" />
            </button></li>
          )}
          {appts.map((a, k) => (
            <li key={k} className="ka-row"><span className="ka-dot" /><span className="ka-t"><b>นัด{a.when} น.</b><small>{a.who} · {a.what}{a.where ? ` · ${a.where}` : ""}</small></span></li>
          ))}
        </ul>
      )}
    </section>
  );
  /** แถบเดียวท้ายหน้า: ติดตั้งแอปก่อน แล้วจึงเปิดแจ้งเตือน (หัวหน้าตามงานเด้งที่โทรศัพท์) · × = ไว้ทีหลัง (จำในเครื่อง) */
  const pushBar = () => pushCard && (
    <div className="ka-pbar" role="note" aria-label={pushCard === "install" ? "ติดตั้ง KinApp" : "เปิดการแจ้งเตือน"}>
      <Icon name={pushCard === "install" ? "download" : "bell"} className="h-4 w-4 shrink-0" />
      <p>{pushCard === "install" ? (push.state === "on" ? "ติดตั้งให้แจ้งเตือนเป็น KinApp" : "ติดตั้ง KinApp ก่อนรับแจ้งเตือน")
        : pushCard === "enable" ? "รับแจ้งเตือนเมื่อหัวหน้าตามงาน" : "เปิดแจ้งเตือนได้ที่ตั้งค่าเครื่อง"}</p>
      {pushCard === "install" && pwa.canInstall && <button type="button" className="ka-pbar-go" onClick={async () => { if (await pwa.install()) toast(push.state === "on" ? "ติดตั้ง KinApp แล้ว · แจ้งเตือนครั้งต่อไปจะขึ้นเป็น KinApp" : "ติดตั้ง KinApp แล้ว · เปิดจากไอคอนบนหน้าจอโทรศัพท์ แล้วกดเปิดการแจ้งเตือน"); }}>ติดตั้ง</button>}
      {pushCard === "install" && !pwa.canInstall && pwa.iosHint && <button type="button" className="ka-pbar-go" onClick={() => setIosHelp(true)}>วิธีติดตั้ง</button>}
      {pushCard === "enable" && <button type="button" className="ka-pbar-go" disabled={push.busy} aria-label="เปิดการแจ้งเตือน" onClick={async () => toast(await push.enable())}>{push.busy ? "กำลังเปิด…" : "เปิด"}</button>}
      <button type="button" className="ka-pbar-x" aria-label="ซ่อนไว้ก่อน" title="ซ่อนไว้ก่อน" onClick={() => hideCard(pushCard === "install" ? "kin-install-hide" : "kin-push-hide")}><Icon name="close" className="h-4 w-4" /></button>
    </div>
  );
  /** นักบำบัด: งานทั่วไปในรายการวันนี้ (rid = รหัสงาน) · ไม่พบ = งานวันอื่น ส่งไม่ได้ */
  const physioTask = (rid: string) => {
    const k = tasks.find((x) => x.rid === rid);
    return k ? { done: !!k.done, late: isLate(k), open: () => open(k.done ? "viewtask" : "sop", k.id), send: canSubmit(k) ? () => { open("task", k.id); setProxyFor(null); } : undefined } : null;
  };
  /** นักบำบัด ใต้นัดวันนี้: งานที่ไม่ได้อยู่ในรายการตามเวลา (inline) + งานส่วนกลางที่ระบุชื่อ + งานที่ส่งแล้ว · ปุ่มรายงานเหตุการณ์ และสมุดส่งเวร */
  const physioOther = (inline: Set<string>) => {
    const rest = myPending.filter((k) => !(k.rid && inline.has(k.rid))), facDone = myFac.filter((f) => f.done);
    const n = rest.length + myFacLeft.length, sentN = mySent.length + doneForMe.length + facDone.length, sentOn = taskTab === "sent" && sentN > 0;
    return <>
      {n + sentN > 0 && <div className="pk-extra" role="group" aria-label="งานอื่นวันนี้">
        <div className="kn-h">
          <span>{sentOn ? "งานอื่นที่ส่งแล้ววันนี้" : n ? `งานอื่นวันนี้ · ${n}` : myPending.length ? "งานอื่นวันนี้ · อยู่ในรายการด้านบน" : "งานอื่นวันนี้ · ส่งครบแล้ว"}</span>
          {sentN > 0 && <button type="button" className="kn-link" onClick={() => setTaskTab(sentOn ? "todo" : "sent")}>{sentOn ? "‹ งานที่ต้องทำ" : `ส่งแล้ว ${sentN} ›`}</button>}
        </div>
        {sentOn ? <>{(mySent.length > 0 || doneForMe.length > 0) && sentBody()}{facDone.length > 0 && <ul className="ka-list">{facDone.map(facRow)}</ul>}</>
          : <>{rest.length > 0 && <ul className="kn-tl">{rest.map(taskRow)}</ul>}{myFacLeft.length > 0 && <ul className="ka-list">{myFacLeft.map(facRow)}</ul>}</>}
      </div>}
      <div className="kn-quick is-two is-slim">
        <button type="button" className="is-alert" onClick={() => setIncOpen(true)}><Icon name="alert" />รายงานเหตุการณ์</button>
        <button type="button" onClick={() => { setBonusWho(""); setBonusText("ภาพประทับใจส่งญาติ"); open("bonus"); }}><Icon name="camera" />ผลงานพิเศษ</button>
      </div>
      {knowSec()}
    </>;
  };
  return (
    <div className="staff-app mx-auto min-h-dvh w-full max-w-lg pb-28 sm:border-x sm:border-cream-300/60">
      {/* header */}
      {/* แถบบนแบบบาง: รูปของฉัน (กด = หน้าฉัน) · สาขาและเวร · วันเวลา · กระดิ่งแจ้งเตือน (ปุ่มสลับแอปย้ายไปหน้า ฉัน) */}
      <header className="kn-top sticky top-0 z-30 flex items-center gap-2.5 border-b border-cream-300/60 bg-white/95 px-4 py-2.5 backdrop-blur">
        <button type="button" className="shrink-0 rounded-full" onClick={goMe} aria-label="หน้าฉัน: รูปโปรไฟล์ ผลงาน และตั้งค่า">
          <Avatar kind="staff" id={user.id} name={user.name} size={36} />
        </button>
        <div className="min-w-0 flex-1 leading-tight">
          {boss ? <button type="button" className={`ka-br ${allBr ? "" : "is-view"}`} aria-haspopup="menu" aria-expanded={brOpen} aria-label={`กำลังดู${allBr ? "ทุกสาขา" : `สาขา${brName}`} กดเพื่อเปลี่ยนสาขา`} onClick={() => setBrOpen(true)}><Icon name="building" className="h-4 w-4 shrink-0" /><b>{brName}</b><Icon name="chevron" className="h-4 w-4 shrink-0" /></button>
            : <p className="truncate text-[14px] font-semibold text-gold-900" title={`สาขา${user.branch || "-"}`}>{user.branch || "-"}{shownShift ? ` · เวร${shownShift}` : ""}</p>}
          <p className="truncate text-xs text-gold-600">{shownShift ? `${shiftRange(shStart, shownShift === "ดึก")} · ` : ""}{new Date(now).toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short" })} · {new Date(now).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}</p>
        </div>
        <AlertsBell compact />
        {/* ปุ่มสลับแอป (ระบบจัดการ · ห้องยา) · ขึ้นเฉพาะบัญชีที่ใช้ได้มากกว่า 1 แอป */}
        <AppSwitcher user={user} current="kinapp" compact />
        {prefs && !hidden.includes("kin-coach-me") && tab !== "perf" && (
          <div className="ka-coach" role="note">
            <p>รูปโปรไฟล์ แจ้งเตือน และตั้งค่า อยู่ที่รูปของคุณมุมซ้ายบน หรือแท็บ <b>ฉัน</b> ด้านล่าง</p>
            <button type="button" onClick={() => hideCard("kin-coach-me")}>เข้าใจแล้ว</button>
          </div>
        )}
        <div className="absolute inset-x-0 top-full"><OfflineBar /></div>
      </header>
      {/* นอก header: พื้นเบลอของ header ทำให้ฉากหลังที่กดปิดครอบไม่เต็มจอ */}
      {boss && brOpen && <div className="ka-brmenu"><BranchMenu user={user} align="left" onClose={closeBr} onPicked={() => { try { sessionStorage.setItem("kin.app.back", tab); } catch { /* ไม่จำก็ได้ */ } }} /></div>}
      {(dual || boss) && (
        <div className="ka-side" role="radiogroup" aria-label="เลือกงาน">
          {([["nurse", "check", "งานพยาบาล"], ["rehab", "pulse", "ทีมฟื้นฟู"]] as const).map(([v, ic, t]) => (
            <button key={v} type="button" role="radio" aria-checked={side === v} className={side === v ? "is-on" : ""} onClick={() => pickSide(v)}><Icon name={ic} className="h-4 w-4" />{t}</button>
          ))}
        </div>
      )}

      <main ref={mainRef} className="space-y-4 px-4 py-5" style={big ? { zoom: 1.12 } : undefined}>
        <BranchNotice user={user} />
        {/* งานวันนี้ (แบบใหม่): ทักทาย + ความคืบหน้าของเวร · เช็คชื่อ · ปุ่มลัด 4 ปุ่ม · ต้องทำตอนนี้ (เรียงด่วนก่อน กดทำได้ทันที) · งานต่อไปในเวร · ส่งเวร */}
        {tab === "tasks" && (() => {
          const lateRows = myLate.filter((k) => !(k.rid && nudged.has(k.rid)));
          const facLate = fac.filter((f) => !f.done && f.late);
          const medsN = medsLeft.reduce((s, x) => s + x.n, 0);
          const urgentN = openNudges.length + lateRows.length + (medsLeft.length ? 1 : 0) + (dueCount ? 1 : 0) + intake.length + (facLate.length ? 1 : 0);
          const upcoming = (taskView === "mine" ? myPending : pendingAll).filter((k) => !(isMine(k) && isLate(k)));
          const pct = myTotalN ? Math.round((myDoneN / myTotalN) * 100) : 0;
          return <>
            <div className="kn-hello">
              <div className="min-w-0 flex-1">
                <h1>สวัสดี {shortName(user.name)}</h1>
                <p>{myShiftText}</p>
                {myTotalN > 0 && <>
                  <p className="kn-prog-t">เวรนี้ทำไปแล้ว <b key={myDoneN} className="kn-bump">{myDoneN}</b> จาก {myTotalN} งาน</p>
                  <div className="kn-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="ความคืบหน้าของเวร"><i style={{ width: `${pct}%` }} /></div>
                </>}
              </div>
              {/* งานที่หัวหน้าให้ดาวต่ำ (ต้องแก้) · กดไปดูที่แท็บ "ฉัน" */}
              {fixCount > 0 && <button type="button" className="ka-fix" onClick={() => { setTab("perf"); setPerfView("me"); window.scrollTo(0, 0); }} aria-label={`งานต้องแก้ ${fixCount} งาน · ดูที่แท็บฉัน`}><Icon name="alert" className="h-3.5 w-3.5" />ต้องแก้ {fixCount}</button>}
            </div>

            <CheckInCard user={user} compact />

            <div className="kn-quick">
              <button type="button" onClick={goDue}><Icon name="pulse" />วัดสัญญาณชีพ</button>
              <button type="button" onClick={goMeds}><Icon name="pill" />ให้ยา</button>
              <button type="button" onClick={() => { setBonusWho(""); setBonusText("ภาพประทับใจส่งญาติ"); open("bonus"); }}><Icon name="camera" />ส่งรูปให้ญาติ</button>
              <button type="button" className="is-alert" onClick={() => setIncOpen(true)}><Icon name="alert" />รายงานเหตุการณ์</button>
            </div>

            {/* หัวหน้าพยาบาล / มีสิทธิ์มอบหมายงาน: สั่งงานให้หลายคนพร้อมกัน (เลือกห้อง · ทั้งห้อง) · รายคนสั่งได้ในหน้ารายคน */}
            {canAssign && <button type="button" className="kn-assign" onClick={() => setAssignAll(true)}>
              <Icon name="plus" /><span><b>มอบหมายงาน</b><small>สั่งงานให้คนไข้หลายคน หรือทั้งห้อง พร้อมกัน</small></span><Icon name="chevron" className="-rotate-90" />
            </button>}

            {/* สมัครใหม่รออนุมัติ: อนุมัติตามตำแหน่งที่สมัครได้ทันที (หัวหน้าพยาบาล = ทีมพยาบาล · ตำแหน่งอื่น / ไม่อนุมัติ = ผู้จัดการสาขาในระบบจัดการ) */}
            {canApproveNurse && signups.length > 0 && <section className="kn-su" aria-label="คนสมัครเข้าทีม รออนุมัติ">
              <button type="button" className="kn-su-h" aria-expanded={!suFolded} onClick={() => foldSignups(!suFolded)}>
                <span className="kn-su-ic" aria-hidden><Icon name="id" className="h-[18px] w-[18px]" /></span>
                <span className="kn-su-ht"><b>คนสมัครเข้าทีม <span className="kn-su-n">{signups.length}</span></b><small>{suFolded ? "พับไว้ · กดเพื่อดูและอนุมัติ" : "รออนุมัติ · ตามตำแหน่งที่เลือกตอนสมัคร"}</small></span>
                <span className="kn-su-fold">{suFolded ? "แสดง" : "ซ่อน"}<Icon name="chevron" className={`h-4 w-4 ${suFolded ? "" : "rotate-180"}`} /></span>
              </button>
              {!suFolded && <>
              {(signupAll ? signups : signups.slice(0, 3)).map((p) => { const ask = askApprove === p.id; const ini = p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join(""); return (
                <div key={p.id} className={`kn-su-row ${ask ? "is-ask" : ""}`}>
                  <div className="kn-su-p">
                    <span className="kn-su-av" aria-hidden>{ini}</span>
                    <span className="kn-su-who"><b>{p.name}</b><small>{p.days ? `สมัครเมื่อ ${p.days} วันก่อน` : "สมัครวันนี้"}{p.days >= 2 && <em> · รอนาน</em>}</small><small className="kn-su-mail">{roleTh(p.role)} · {p.email ?? "-"}</small></span>
                    {!ask && (p.canApprove ? <button type="button" className="kn-su-ok" onClick={() => setAskApprove(p.id)}>อนุมัติ</button> : <small className="flex-none text-xs font-semibold text-amber-800">รอผู้จัดการสาขา</small>)}
                  </div>
                  {ask && <div className="kn-su-ask">
                    <p>เข้าทีมเป็น <span className="kn-su-role"><Icon name="check" className="h-3.5 w-3.5" />{roleTh(p.role)}</span> {user.branch.startsWith("สาขา") ? user.branch : `สาขา${user.branch}`}</p>
                    <div className="kn-su-btns">
                      <button type="button" className="kn-su-no" disabled={approving} onClick={() => setAskApprove(null)}>ยกเลิก</button>
                      <button type="button" className="kn-su-yes" disabled={approving} onClick={() => approveNurse(p)}>{approving ? "กำลังอนุมัติ…" : "ยืนยันอนุมัติ"}</button>
                    </div>
                  </div>}
                </div>); })}
              {signups.length > 3 && <button type="button" className="kn-su-more" onClick={() => setSignupAll(!signupAll)}>{signupAll ? "ย่อ" : `ดูอีก ${signups.length - 3} คน`}</button>}
              <p className="kn-su-note">ไม่อนุมัติ เปลี่ยนตำแหน่ง หรือตำแหน่งนอกทีมพยาบาล · ผู้จัดการสาขาทำในระบบจัดการ</p>
              </>}
            </section>}

            <p className="kn-h"><span>ต้องทำตอนนี้{urgentN ? ` · ${urgentN} เรื่อง` : ""}</span></p>
            {urgentN === 0 && <p className="kn-clear"><Icon name="check" className="h-4 w-4" />ไม่มีเรื่องด่วนตอนนี้</p>}

            {nudgeRows()}

            {lateRows.map((k) => (
              <div key={k.id} className="kn-todo is-red">
                <button type="button" className="kn-todo-t" onClick={() => open("sop", k.id)}>
                  <span className="kn-k">เลยเวลา · กำหนด {k.time || "-"}{k.end ? `–${k.end}` : ""} น.</span><b>{k.title}</b><small>{k.who}{roomOf(k.who) ? ` · ห้อง ${roomOf(k.who)}` : ""}</small>
                </button>
                <button type="button" className="kn-go" onClick={() => { open("task", k.id); setProxyFor(null); }}>ส่งงาน</button>
              </div>
            ))}

            {medsLeft.length > 0 && (
              <div className="kn-todo is-amb">
                <button type="button" className="kn-todo-t" onClick={goMeds}>
                  <span className="kn-k">ยามื้อ{nowMeal}ยังไม่ได้ให้</span><b>{medsLeft.length} คน · {medsN} รายการ</b>
                  <small>{medsLeft.slice(0, 3).map((x) => shortName(x.name)).join(" · ")}{medsLeft.length > 3 ? ` และอีก ${medsLeft.length - 3} คน` : ""}</small>
                </button>
                <button type="button" className="kn-go" onClick={goMeds}>ให้ยา</button>
              </div>
            )}

            {dueCount > 0 && (
              <div className={`kn-todo ${overCount ? "is-red" : "is-amb"}`}>
                <button type="button" className="kn-todo-t" onClick={goDue}>
                  <span className="kn-k">ถึงรอบวัด{overCount ? ` · เลยกำหนด ${overCount} คน` : ""}</span><b>{dueCount} คน</b>
                  <small>{Object.entries(needBy).slice(0, 3).map(([n, x]) => `${shortName(n)} (${x.map((y) => VITAL_SHORT[y.k]).join(" ")})`).join(" · ")}{dueCount > 3 ? ` และอีก ${dueCount - 3} คน` : ""}</small>
                </button>
                <button type="button" className="kn-go" onClick={goDue}>ไปวัด</button>
              </div>
            )}

            {intake.slice(0, 3).map((x) => (
              <div key={x.id} className="kn-todo is-blue">
                <button type="button" className="kn-todo-t" onClick={() => { setAdmitP(true); setProfile(x.id); }}>
                  <span className="kn-k">รับเข้าใหม่ · {intakeAgo(x.days) === "วันนี้" ? "วันนี้" : `${intakeAgo(x.days)}แล้ว`}</span><b>บันทึกแรกรับ {x.name}</b>
                  <small>{x.room ? `ห้อง ${x.room}${x.bed ? ` · เตียง ${x.bed}` : ""}` : "ยังไม่มีห้อง"} · ตั้งรอบวัดในฟอร์มเดียวกัน</small>
                </button>
                <button type="button" className="kn-go is-ghost" onClick={() => { setAdmitP(true); setProfile(x.id); }}>แรกรับ</button>
              </div>
            ))}
            {intake.length > 3 && <p className="ka-note">รอแรกรับอีก {intake.length - 3} คน · ดูได้ที่แท็บผู้รับบริการ ตัวกรอง รอแรกรับ</p>}

            {facLate.length > 0 && (
              <div className="kn-todo is-amb">
                <button type="button" className="kn-todo-t" onClick={() => setTaskTab("fac")}>
                  <span className="kn-k">งานส่วนกลางเลยเวลา</span><b>{facLate.length} งาน</b><small>{facLate.slice(0, 2).map((f) => f.name).join(" · ")}</small>
                </button>
                <button type="button" className="kn-go" onClick={() => setTaskTab("fac")}>ดูงาน</button>
              </div>
            )}

            <div className="kn-h">
              <span>{taskTab === "sent" ? "งานที่ฉันส่งแล้ววันนี้" : "ต่อไปในเวรนี้"}</span>
              <button type="button" className="kn-link" onClick={() => setTaskTab(taskTab === "sent" ? "todo" : "sent")}>{taskTab === "sent" ? "‹ งานที่ต้องทำ" : `ส่งแล้ว ${mySent.length} ›`}</button>
            </div>
            {taskTab !== "sent" && (
              <div className="kn-seg" role="tablist" aria-label="รายการงาน">
                <button type="button" role="tab" aria-selected={taskTab === "todo" && taskView === "mine"} onClick={() => { setTaskTab("todo"); setTaskView("mine"); }}>ของฉัน {myPending.length}</button>
                <button type="button" role="tab" aria-selected={taskTab === "todo" && taskView === "all"} onClick={() => { setTaskTab("todo"); setTaskView("all"); }}>ทั้งทีม {pendingAll.length}</button>
                <button type="button" role="tab" aria-selected={taskTab === "fac"} onClick={() => setTaskTab("fac")}>ส่วนกลาง {facLeft.length}</button>
              </div>
            )}

            {taskTab === "todo" && <>
              {myShift === null && taskView === "mine" && <p className="ka-note">{shownShift ? `เวร${shownShift}ของคุณเป็นของวันทำงานอื่น (เปลี่ยนวัน ${hm(shStart.d)} น.)` : "วันนี้ไม่มีเวรของคุณในตาราง"} · แสดงเฉพาะงานที่ระบุชื่อคุณ</p>}
              {upcoming.length === 0
                ? <Empty t={taskView === "mine" && pendingAll.length ? "ไม่มีงานของคุณที่ต้องทำต่อ · กด \"ทั้งทีม\" เพื่อดูงานของทีม" : tasks.length ? "ไม่มีงานค้างแล้ว เยี่ยมมาก" : "ยังไม่มีงานที่ผู้จัดการมอบหมายสำหรับวันนี้"} />
                : <ul className="kn-tl">{upcoming.map(taskRow)}</ul>}
            </>}
            {taskTab === "sent" && <>
              {sentBody()}
            </>}

            {taskTab === "fac" && <>
              {fac.length === 0 ? <Empty t="ยังไม่มีงานส่วนกลางของสาขา" /> : <ul className="ka-list">{[...fac].sort((a, b) => Number(a.done) - Number(b.done) || Number(b.late) - Number(a.late)).map(facRow)}</ul>}
              {fac.length > 0 && <p className="ka-note">ส่งได้รอบละ 1 ครั้ง · ใครทำก่อนกดส่ง · งานที่มอบหมายให้คุณ คุณเป็นคนส่ง</p>}
            </>}

            {knowSec()}

            {pushBar()}
          </>;
        })()}

        {tab === "roster" && <StaffRoster user={user} />}

        {/* ให้ยา: ไม่มีจัดซอง/QA แล้ว · ยาตามมื้อของทุกคน กดให้ยาทีละคน (แบบผสม) · บันทึกเป็นการเบิกชุดเดียวกับ KINmed */}
        {tab === "meds" && <GiveMeds drugs={drugs} people={RESIDENTS.map((r) => ({ name: r.name, room: String(r.room ?? "") }))} stockLink={can(user, "app.pharmacy")} />}

        {watching && PHYSIO_VIEWS.includes(tab) && <PhysioWatch view={tab as "ptoday" | "pweek" | "pcases"} user={user} onResident={(id, t) => { setProfTab(t ?? null); setProfile(id); }} />}
        {!watching && tab === "ptoday" && <><CheckInCard user={user} compact />{nudgeRows()}</>}
        {!watching && PHYSIO_VIEWS.includes(tab) && <PhysioKin view={tab as "ptoday" | "pweek" | "pcases"} user={user} onCount={setPkCount} onResident={(id, t) => { setProfTab(t ?? null); setProfile(id); }} taskOf={physioTask} otherTasks={physioOther} otherN={myPending.length + myFacLeft.length} />}
        {!watching && tab === "ptoday" && pushBar()}

        {/* ผู้รับบริการ (แบบใหม่): แถวละคน จัดกลุ่มตามห้อง · ป้ายสถานะสั้น 1–3 อัน · กดแถว = หน้ารายคน */}
        {tab === "residents" && (() => {
          const q = resQ.trim().toLowerCase();
          const hit = (r: (typeof RESIDENTS)[number]) => resTodo === "all" ? true : resTodo === "todo" ? !measured[r.name] : resTodo === "due" ? !!needBy[r.name] : resTodo === "meds" ? medsLeftOf(r.name) > 0 : !!intakeOf(r.name);
          const roomKey = (r: (typeof RESIDENTS)[number]) => (r.room && r.room !== "-" ? r.room : "");
          const rooms = [...new Set(RESIDENTS.map(roomKey))].sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b, "th", { numeric: true }));
          const inRoom = (r: (typeof RESIDENTS)[number]) => !resRoom || (resRoom === "-" ? !roomKey(r) : roomKey(r) === resRoom);
          const list = RESIDENTS.filter((r) => (!q || `${r.name} ${r.room}`.toLowerCase().includes(q)) && hit(r) && inRoom(r))
            .sort((a, b) => Number(!roomKey(a)) - Number(!roomKey(b)) || roomKey(a).localeCompare(roomKey(b), "th", { numeric: true }) || a.name.localeCompare(b.name, "th"));
          // ตัวกรองเป็นการ์ด (ขึ้นบรรทัดใหม่เองเมื่อไม่พอ · ข้อความเห็นครบบนโทรศัพท์) · ซ่อนการ์ดที่เป็น 0 ยกเว้นทั้งหมดและที่เลือกอยู่
          // ตัวเลขในการ์ดนับเฉพาะห้องที่เลือก (ไม่เลือก = ทุกคน)
          const base = RESIDENTS.filter(inRoom);
          const dueN = base.filter((r) => needBy[r.name]).length, overN = base.filter((r) => needBy[r.name]?.some((x) => x.due.cls === "over")).length;
          const tiles: { k: typeof resTodo; l: string; n: number; sub?: string; tone?: "bad" | "warn" }[] = [
            { k: "all", l: resRoom ? "ทั้งห้อง" : "ทั้งหมด", n: base.length },
            { k: "due", l: "ถึงรอบวัด", n: dueN, sub: overN ? `เลยกำหนด ${overN}` : undefined, tone: overN ? "bad" : "warn" },
            { k: "todo", l: "ยังไม่วัดวันนี้", n: base.filter((r) => !measured[r.name]).length },
            { k: "meds", l: `ยามื้อ${nowMeal}ค้าง`, n: physio ? 0 : base.filter((r) => medsLeftOf(r.name) > 0).length, tone: "warn" },
            { k: "intake", l: "รอแรกรับ", n: base.filter((r) => intakeOf(r.name)).length, tone: "warn" },
          ];
          const roomName = (rm: string) => (rm === "-" || !rm ? "ยังไม่มีห้อง" : `ห้อง ${rm}`);
          return <>
            <div className="ka-head"><div><h1>ผู้รับบริการ</h1><p>{RESIDENTS.length} คน · {allBr ? "ทุกสาขา" : `สาขา${user.branch || "-"}`}</p></div></div>
            <div className="kn-find">
              <label className="ka-search"><Icon name="search" className="h-4 w-4" /><input value={resQ} onChange={(e) => setResQ(e.target.value)} placeholder="ค้นหาชื่อหรือเลขห้อง" aria-label="ค้นหาผู้รับบริการ" /></label>
              {rooms.length > 1 && <button type="button" className={`kn-roombtn ${resRoom ? "is-on" : ""}`} onClick={() => setRoomOpen(true)} aria-label={`เลือกห้อง · ตอนนี้ ${resRoom ? roomName(resRoom) : "ทุกห้อง"}`}>
                <Icon name="bed" className="h-4 w-4" /><span>{resRoom ? (resRoom === "-" ? "ไม่มีห้อง" : resRoom) : "ห้อง"}</span><i aria-hidden="true">▾</i>
              </button>}
            </div>
            <div className="kn-ftiles" role="radiogroup" aria-label="กรองผู้รับบริการ">
              {tiles.filter((t) => t.k === "all" || t.k === resTodo || t.n > 0).map((t) => (
                <button key={t.k} type="button" role="radio" aria-checked={resTodo === t.k} className={`kn-ftile ${t.tone ? `is-${t.tone}` : ""}`} onClick={() => setResTodo(t.k)}>
                  <b>{t.n}</b><span>{t.l}</span>{t.sub && <small>{t.sub}</small>}
                </button>
              ))}
            </div>
            {resRoom && <p className="kn-roomnote"><span>ดูเฉพาะ <b>{roomName(resRoom)}</b> · {list.length} คน</span><button type="button" onClick={() => setResRoom("")}>ดูทุกห้อง</button></p>}
            <Modal open={roomOpen} title="เลือกห้อง" onClose={() => setRoomOpen(false)}>
              <div className="kn-roomgrid">
                <button type="button" aria-pressed={!resRoom} onClick={() => { setResRoom(""); setRoomOpen(false); }}><b>ทุกห้อง</b><small>{RESIDENTS.length} คน</small></button>
                {rooms.map((rm) => {
                  const ppl = RESIDENTS.filter((r) => roomKey(r) === rm), need = ppl.filter((r) => needBy[r.name]).length, meds = ppl.filter((r) => medsLeftOf(r.name) > 0).length;
                  const v = rm || "-";
                  return (
                    <button key={v} type="button" aria-pressed={resRoom === v} onClick={() => { setResRoom(v); setRoomOpen(false); }}>
                      <b>{rm || "ยังไม่มีห้อง"}</b><small>{ppl.length} คน</small>
                      {(need > 0 || meds > 0) && <span>{need > 0 && <em className="is-warn">ถึงรอบวัด {need}</em>}{meds > 0 && <em className="is-warn">ยาค้าง {meds}</em>}</span>}
                    </button>
                  );
                })}
              </div>
            </Modal>
            {resTodo === "due" && <p className="text-xs text-gold-600">ตามรอบการวัดที่ตั้งไว้ของแต่ละคน · นับจากครั้งล่าสุดที่บันทึก · บันทึกแล้วรายการหายไปเอง</p>}
            {list.length === 0 ? <Empty t={q ? `ไม่พบ "${resQ}"` : resTodo === "due" ? "ไม่มีใครถึงรอบวัดตอนนี้" : resTodo === "todo" ? "วัดสัญญาณชีพครบทุกคนแล้ว" : resTodo === "meds" ? `ให้ยามื้อ${nowMeal}ครบแล้ว` : resTodo === "intake" ? "ไม่มีคนรอแรกรับ" : "ยังไม่มีผู้รับบริการ"} /> : (
              <div className="kn-res-list">{list.map((r, i) => {
                const room = roomKey(r), head = i === 0 || roomKey(list[i - 1]) !== room;
                return (
                  <Fragment key={r.id ?? r.name}>
                    {head && <p className="kn-room">{room ? `ห้อง ${room}` : "ยังไม่มีห้อง"}</p>}
                    <button type="button" className="kn-res" onClick={() => setResPick(r)} aria-label={`เปิดหน้า ${r.name}`}>
                      <Avatar kind="resident" id={r.id} name={r.name} size={40} />
                      <span className="ka-t"><b>{r.name}{allergy[r.name] && <em className="ka-flag bad">แพ้ยา</em>}</b>
                        <small>{r.wait ? "ยังไม่ได้เปิดสัญญา · แจ้งแคชเชียร์" : `${r.age} ปี`}</small>
                        <span className="ka-tags">{statusOf(r.name).map(([c, t]) => <em key={t} className={`ka-flag ${c}`}>{t}</em>)}</span></span>
                      <Icon name="chevron" className="ka-chev" />
                    </button>
                  </Fragment>
                );
              })}</div>
            )}
          </>;
        })()}

        {tab === "perf" && (() => {
          const ranked = (kpi?.rows ?? []).filter((r) => r.total != null);
          const me = kpi?.rows.find((r) => r.id === user.id);
          const sc = me ? { family: me.family?.score ?? null, manager: me.manager?.score ?? null, tasks: me.tasks?.score ?? null, punctual: me.punctual?.score ?? null } : null;
          return (
            <>
              {/* งานที่หัวหน้าให้ดาวต่ำ: ขึ้นบนสุดของหน้า ฉัน */}
              {fixCount > 0 && <div className="kn-todo is-amb">
                <div className="kn-todo-t"><span className="kn-k">งานที่หัวหน้าให้แก้ · {fixCount} งาน</span>
                  <b>{myReviews.filter((r) => r.stars <= 2)[0]?.task} · {myReviews.filter((r) => r.stars <= 2)[0]?.name}</b>
                  {myReviews.filter((r) => r.stars <= 2)[0]?.note && <small>&ldquo;{myReviews.filter((r) => r.stars <= 2)[0]?.note}&rdquo;</small>}</div>
              </div>}
              <p className="ka-h">ผลงาน · {new Date().toLocaleDateString("th-TH", { month: "long", year: "numeric" })}</p>
              <section className="ka-kpi">
                <div className="ka-ring" style={{ ["--ring" as string]: me?.total ?? 0 }}><b>{me?.total != null ? <CountUp value={me.total} /> : "-"}</b><small>คะแนน</small></div>
                <div className="ka-t">
                  <b>{me?.rank ? `อันดับ ${me.rank} จาก ${ranked.length} คน` : kpi ? "ยังไม่มีคะแนนเดือนนี้" : "กำลังโหลด…"}</b>
                  <small>KPI เดือนนี้ · งานวันนี้ {mine} งาน · ดาวครอบครัว {myStars}</small>
                  {sc && kpi && <ul className="ka-bars">{KPI_PARTS.map((p) => (
                    <li key={p.key}><span>{p.label}</span><i style={{ ["--w" as string]: `${sc[p.key] ?? 0}%` }} /><b>{pointsOf(p.key, sc, kpi.weights) ?? "-"}</b></li>
                  ))}</ul>}
                </div>
              </section>
              <div className="ka-seg" role="tablist" aria-label="ผลงาน">
                {([["me", "ของฉัน"], ["team", "ทีม"], ["rank", "อันดับ"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={perfView === k} onClick={() => setPerfView(k)}>{l}</button>)}
              </div>

              {perfView === "me" && <>
                <p className="ka-h">ผลตรวจงานล่าสุด · 7 วัน</p>
                {!myReviews.length ? <p className="ka-empty">ยังไม่มีงานที่หัวหน้าตรวจในสัปดาห์นี้</p> : (
                  <ul className="ka-list">{myReviews.slice(0, 8).map((r) => (
                    <li key={r.id} className="ka-row"><span className={`ka-dot ${r.stars <= 2 ? "is-warn" : "is-ok"}`} />
                      <span className="ka-t"><b>{r.task} · <span className="review-stars">{starText(r.stars)}</span></b>
                        <small>{r.name} · {r.date.split("-").reverse().slice(0, 2).join("/")}{r.by ? ` · ตรวจโดย ${r.by}` : ""}</small>
                        {r.stars <= 2 && <small className="font-semibold text-amber-900">ต้องแก้ไข · ทำตามความเห็นของหัวหน้าในงานครั้งถัดไป</small>}
                        {r.note && <small className="ka-quote">&ldquo;{r.note}&rdquo;</small>}</span></li>
                  ))}</ul>
                )}
                <p className="ka-h">รีวิวจากครอบครัว</p>
                {!myRev?.recent.length ? <p className="ka-empty">ยังไม่มีรีวิวจากครอบครัว</p> : (
                  <ul className="ka-list">{myRev.recent.slice(0, 5).map((r) => (
                    <li key={r.id} className="ka-row"><span className="ka-t"><b><span className="review-stars">{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span></b>
                      {r.comment && <small className="ka-quote">&ldquo;{r.comment}&rdquo;</small>}
                      <small>{[r.rater_name || "ญาติ", r.relation].filter(Boolean).join(" · ")} ของ{r.resident_name} · {r.at}</small></span></li>
                  ))}</ul>
                )}
                {(feed.cheers.length > 0 || feed.kudos.length > 0) && <>
                  <p className="ka-h">คำชมและกำลังใจ</p>
                  <ul className="ka-list">
                    {feed.cheers.map((c, k) => <li key={`c${k}`} className="ka-row"><span className="ka-t"><b>{c.message}</b><small>กำลังใจถึงสาขา · {c.sent_by} · {c.at}</small></span></li>)}
                    {feed.kudos.map((c, k) => <li key={`k${k}`} className="ka-row"><span className="ka-t"><b>{c.given_by} ชื่นชมคุณ</b><small>{c.task_title}{c.resident_name ? ` · ${c.resident_name}` : ""} · {c.at}</small></span></li>)}
                  </ul>
                </>}
              </>}

              {perfView === "team" && <>
                <p className="ka-h">งานที่ทีมทำเสร็จวันนี้ · {doneTasks.length}</p>
                {doneTasks.length === 0 ? <p className="ka-empty">ยังไม่มีงานที่ทำเสร็จวันนี้</p> : (
                  <ul className="space-y-2">{doneTasks.map((k) => (
                    <li key={k.id}><button onClick={() => open("viewtask", k.id)} className="team-done">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {k.rid && photos[k.rid] ? <img src={photos[k.rid]} alt={`รูปงาน ${k.title}`} /> : <span className="team-done-nophoto"><Icon name="camera" className="h-5 w-5" /></span>}
                      <span className="min-w-0 flex-1"><b>{k.title}</b><small>{k.who}</small><small>โดย {k.by ?? "-"}</small></span>
                      <span className="shrink-0 text-xs text-gold-600">{k.done}</span>
                    </button></li>
                  ))}</ul>
                )}
              </>}

              {perfView === "rank" && <>
                {ranked[0] && (
                  <section className="rounded-3xl bg-gradient-to-br from-gold-700 to-gold-400 p-5 text-white shadow-soft">
                    <p className="text-xs tracking-wider text-white/80">พนักงานดีเด่นประจำเดือน · สาขา{user.branch}</p>
                    <p className="mt-1 text-xl font-semibold">{ranked[0].name}</p>
                    <p className="text-sm text-white/80">KPI {ranked[0].total} คะแนน</p>
                  </section>
                )}
                {!ranked.length ? <p className="ka-empty">ยังไม่มีคะแนน KPI ของเดือนนี้</p> : (
                  <ol className="ka-list">{ranked.map((r) => (
                    <li key={r.id} className={`ka-row ${r.id === user.id ? "is-me" : ""}`}>
                      <span className="ka-rank">{r.rank}</span>
                      <span className="ka-t"><b>{r.name}{r.id === user.id ? " (ฉัน)" : ""}</b><span className="ka-rank-bar"><i style={{ width: `${r.total ?? 0}%` }} /></span></span>
                      <b className="ka-score">{r.total}</b>
                    </li>
                  ))}</ol>
                )}
              </>}

              <p className="ka-h">บัญชีและตั้งค่า</p>
              <section className="ka-me-card">
                <AvatarEdit kind="staff" id={user.id} name={user.name} size={76} onDone={(m) => toast(m)}
                  title={<span className="ka-me-name"><b>{user.name}</b><small>{ROLE_INFO[user.viewAs ?? user.role].th} · {allBr ? "ทุกสาขา" : `${user.viewAs ? "กำลังดู" : ""}สาขา${user.branch || "-"}`}</small></span>} />
              </section>
              <ul className="ka-set" aria-label="ตั้งค่าและบัญชี">
                {push.state !== "loading" && push.state !== "none" && <li><button type="button" disabled={push.busy} onClick={togglePush}>
                  <Icon name="bell" className="h-5 w-5" /><span><b>แจ้งเตือนบนโทรศัพท์</b><small>{push.state === "on" ? "เด้งเมื่อหัวหน้าตามงาน" : push.state === "ios" ? "ติดตั้งแอปที่หน้าจอโฮมก่อน" : push.state === "denied" ? "เปิดได้ที่ตั้งค่าของเครื่อง" : "ยังไม่ได้เปิด"}</small></span>
                  <em className={push.state === "on" ? "is-on" : ""}>{push.state === "on" ? "เปิด" : "ปิด"}</em></button></li>}
                {!pwa.installed && <li><button type="button" onClick={installApp}><Icon name="download" className="h-5 w-5" /><span><b>ติดตั้ง KinApp บนเครื่อง</b><small>เปิดจากไอคอนบนหน้าจอได้เลย</small></span><Icon name="chevron" className="ka-set-go h-4 w-4 -rotate-90" /></button></li>}
                {appsFor(user).filter((x) => x !== "kinapp").map((x) => <li key={x}><button type="button" onClick={() => { rememberApp(x); window.location.href = APPS[x].href; }}><Icon name={APPS[x].icon} className="h-5 w-5" /><span><b>ไปที่{APPS[x].name}</b><small>{APPS[x].desc}</small></span><Icon name="chevron" className="ka-set-go h-4 w-4 -rotate-90" /></button></li>)}
                <li><button type="button" onClick={toggleBig}><span className="ka-set-aa" aria-hidden>Aa</span><span><b>ตัวอักษรใหญ่</b><small>ขยายทุกหน้าในแอปนี้</small></span><em className={big ? "is-on" : ""}>{big ? "เปิด" : "ปิด"}</em></button></li>
                <li><button type="button" onClick={() => open("manual")}><Icon name="book" className="h-5 w-5" /><span><b>คู่มือผู้ใช้งาน</b></span><Icon name="chevron" className="ka-set-go h-4 w-4 -rotate-90" /></button></li>
                <li><button type="button" onClick={() => open("pwd")}><Icon name="lock" className="h-5 w-5" /><span><b>เปลี่ยนรหัสผ่าน</b></span><Icon name="chevron" className="ka-set-go h-4 w-4 -rotate-90" /></button></li>
                <li><button type="button" className="is-out" onClick={onLogout}><Icon name="logout" className="h-5 w-5" /><span><b>ออกจากระบบ</b></span></button></li>
              </ul>
            </>
          );
        })()}
      </main>

      {/* เมนูล่าง: แถบลอยสีสว่าง · ปุ่มที่เลือกเป็นแคปซูลสีแชมเปญ · ตัวเลข = งานรอทำ (แดงเมื่อมีงานเลยเวลา) / ซองยาพร้อมจ่าย */}
      <nav aria-label="เมนูล่าง" className="ka-nav" style={{ ["--n" as string]: tabs.length }}>
        {/* แคปซูลของแท็บที่เลือก เลื่อนไปหาแท็บใหม่ (แทนการกระโดด) */}
        {tabs.some((x) => x.id === tab) && <span className="ka-nav-pill" aria-hidden style={{ ["--i" as string]: tabs.findIndex((x) => x.id === tab) }} />}
        {tabs.map((x) => {
          const n = x.id === "tasks" ? myPending.length : x.id === "meds" ? ready.length : x.id === "ptoday" && !watching ? pkCount + myPending.length + myFacLeft.length : 0;
          return (
            <button key={x.id} type="button" aria-current={tab === x.id ? "page" : undefined} className={tab === x.id ? "is-on" : ""} onClick={() => { setTab(x.id); setFab(false); window.scrollTo(0, 0); }}>
              <span className="ka-nav-ic"><Icon name={x.icon} className="h-[22px] w-[22px]" />{n > 0 && <i className={`ka-bdg ${(x.id === "tasks" || x.id === "ptoday") && myLate.length ? "is-bad" : ""}`}>{n > 99 ? "99+" : n}</i>}</span>{x.label}
            </button>
          );
        })}
      </nav>

      {/* ส่งอัปเดตให้ครอบครัว */}
      <Modal open={!!fu} title={fu ? `ส่งข่าวถึงครอบครัวของ${fu.name}` : ""} onClose={() => setFu(null)}
        footer={<button className="btn-primary w-full" disabled={fu?.busy} onClick={sendFamilyUpdate}>{fu?.busy ? "กำลังส่ง…" : "ส่งให้ครอบครัว"}</button>}>
        {fu && <div className="space-y-4">
          <p className="rounded-2xl bg-cream-50 p-3 text-xs text-gold-600">ข้อความและรูปนี้จะขึ้นในสมุดภาพประจำวันที่ญาติเปิดผ่านลิงก์ (กดปุ่ม "ลิงก์ญาติ" เพื่อคัดลอกส่งทาง LINE) · ไม่ต้องใส่ข้อมูลสุขภาพที่ละเอียดอ่อน</p>
          <Field label="ข้อความ"><textarea rows={4} maxLength={1000} value={fu.text} onChange={(e) => setFu({ ...fu, text: e.target.value })} placeholder="ตัวอย่าง: วันนี้คุณยายทานข้าวหมดจาน อารมณ์ดี ทำกายภาพบำบัดได้ 20 นาที" /></Field>
          <PhotoInput label="แตะเพื่อถ่ายรูป หรือเลือกรูป (ไม่บังคับ)" file={fu.photo} onFile={(p) => setFu((x) => (x ? { ...x, photo: p } : x))} />
        </div>}
      </Modal>
      {!!linkFor && <FamilyLinkDialog open residentId={linkFor} onClose={() => setLinkFor(null)} />}

      {/* ส่งงาน */}
      <Modal open={modal === "task"} title="ส่งงาน (Proof of Work)" onClose={close}
        footer={<button className="btn-primary w-full" onClick={() => {
          if (!photo) return toast("กรุณาถ่ายภาพก่อนส่งงาน");
          // หางานจากรหัสแถวตอนกดยืนยัน (ลำดับในรายการอาจเปลี่ยนหลังดึงข้อมูลใหม่)
          const id = String(cur ?? "");
          const k = dids.indexOf(id);
          if (k < 0) { close(); return toast("ไม่พบงานนี้แล้ว (อาจถูกลบหรือย้ายวัน) · กรุณาเปิดรายการงานใหม่"); }
          if (drows[k][5] && drows[k][5] !== "รอทำ") { close(); return toast(`งานนี้ส่งไปแล้ว${drows[k][10] && drows[k][10] !== "-" ? `โดย ${drows[k][10]}` : ""} · ไม่ต้องส่งซ้ำ`); }
          const row = [...drows[k]]; while (row.length < 11) row.push("-");
          const now = new Date();
          row[5] = "เสร็จแล้ว"; row[8] = new Date(now.getTime() + 7 * 3600e3).toISOString().slice(11, 16); row[9] = [proxyFor ? `ทำแทน ${proxyFor}` : "", proxyFor ? proxyReason : "", note.trim()].filter(Boolean).join(" · ") || "-"; row[10] = user.name;
          const shot = photo, share = shareFam;
          const was = tasks.find((x) => x.id === id);
          if (was) { setLeaving((l) => ({ ...l, [id]: was })); setTimeout(() => setLeaving((l) => { const n = { ...l }; delete n[id]; return n; }), 900); }
          // รูปหลักฐาน: ส่งหลัง server รับการส่งงานแล้วเท่านั้น (มีคนส่งก่อน = ไม่ส่งรูปทับของเขา) · ออฟไลน์ = รอส่งพร้อมงาน
          // ประทับวันเวลา ผู้รับบริการ และชื่องาน แล้วเก็บแยกให้ผู้จัดการเปิดดูตอนตรวจงาน
          updDaily(k, row).then((res) => {
            if (!res.ok) return; // เหตุผลขึ้นจาก event ของที่เก็บข้อมูล
            return stampPhoto(shot, [`ส่งงาน ${now.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })} น. · ${now.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })}`, `${row[0]} · ${row[1]}`, `${user.name} · สาขา${user.branch ?? "-"}`])
              .then((p) => fetch("/api/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "task_photo", id, photo: p, share }) }))
              .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error); })
              .catch((e) => toast((e as Error).message || "ส่งงานแล้ว แต่อัปโหลดรูปไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ต"));
          });
          close(); toast(`${proxyFor ? `ส่งงานแทน ${proxyFor} แล้ว` : "ส่งงานแล้ว"} · ${row[1]} · ${row[0]}${shareFam ? " · แชร์รูปให้ญาติแล้ว" : ""}`); setProxyFor(null);
        }}>ยืนยันการส่งงาน</button>}>
        {t && <div className="space-y-4">
          <div className="rounded-2xl bg-cream-50 p-4 text-sm"><p className="font-semibold text-gold-900">{t.title}</p><p className="text-gold-600">{t.who} · เวลา: {t.time}</p></div>
          {proxyFor && <p className="ka-proxy-banner"><Icon name="info" className="h-4 w-4" />กำลังส่งแทน {proxyFor} · {proxyReason}</p>}
          <PhotoInput label="แตะเพื่อเปิดกล้องถ่ายรูป" file={photo} onFile={setPhoto} />
          <label className="share-toggle"><input type="checkbox" checked={shareFam} onChange={(e) => setShareFam(e.target.checked)} />
            <span><b>แชร์รูปนี้ให้ครอบครัวเห็น</b><small>ขึ้นในสมุดภาพประจำวันของ{t.who} · เอาติ๊กออกถ้ารูปติดผู้รับบริการคนอื่น หรือเห็นร่างกายส่วนที่ไม่ควรเปิดเผย</small></span></label>
          <Field label="บันทึกย่อ (Note) - ไม่บังคับ"><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ตัวอย่าง: ทานอาหารหมดจาน, หลับสนิทดี, ร่วมกิจกรรมยิ้มแย้ม..." /><p className="mt-1 text-xs text-gold-500">ญาติเห็นบันทึกนี้ในสมุดภาพประจำวัน · เรื่องอาการที่ต้องแจ้งทีม ให้เขียนในสมุดส่งเวร</p></Field>
        </div>}
      </Modal>

      <Modal open={modal === "sop"} title="รายละเอียดงาน" onClose={close}
        footer={t && (canSubmit(t)
          ? <button className="btn-primary w-full" onClick={() => { open("task", t.id); setProxyFor(null); }}><Icon name="camera" className="h-4 w-4" /> ถ่ายรูปและส่งงาน</button>
          : <button className="btn-soft w-full" onClick={() => doFor(t)}>ทำแทน</button>)}>
        {t && <div className="space-y-3 text-sm">
          <div><p className="text-base font-semibold text-gold-900">{t.title} · {t.time || "-"}</p><p className="text-gold-600">{t.who}{roomOf(t.who) ? ` · ห้อง ${roomOf(t.who)}` : ""} · {t.owner === user.name ? "งานของคุณ" : t.owner ? `มอบหมายให้ ${t.owner}` : `ทีม${t.shift ?? "เวร"}`}</p></div>
          {isLate(t) && <p className="ka-wait is-bad">เลยเวลาแล้ว · ส่งได้ทันที</p>}
          {allergy[t.who] && <p className="ka-wait is-bad">แพ้ {allergy[t.who]}</p>}
          <div className="rounded-2xl bg-cream-50 p-4"><p className="mb-1 flex items-center gap-2 font-semibold text-gold-800"><Icon name="book" className="h-4 w-4" />คู่มือปฏิบัติงาน</p><p className="leading-7">{t.ins}</p></div>
        </div>}
      </Modal>

      <Modal open={modal === "proxy"} title={t ? `ทำแทน ${ownerOf(t)}` : "ทำแทน"} onClose={close}
        footer={<button className="btn-primary w-full" onClick={() => { if (!t) return; const who = ownerOf(t); open("task", t.id); setProxyFor(who); }}><Icon name="camera" className="h-4 w-4" /> ถ่ายรูปและส่งแทน</button>}>
        {t && <div className="space-y-4 text-sm">
          <p className="rounded-2xl bg-cream-50 p-3"><b className="text-gold-900">{t.title}</b><br /><span className="text-gold-600">{t.who} · {t.time || "-"} · {t.owner ? `มอบหมายให้ ${t.owner}` : `งานของทีม${t.shift ?? "เวร"}`}</span></p>
          <div><p className="label">เหตุผล (เลือก 1 ข้อ)</p>
            <div className="ka-chips" role="radiogroup" aria-label="เหตุผลที่ทำแทน">{PROXY_REASONS.map((x) => <button key={x} type="button" role="radio" aria-checked={proxyReason === x} onClick={() => setProxyReason(x)}>{x}</button>)}</div></div>
          <p className="ka-note">ผลงานนับให้คุณ · {ownerOf(t)} และหัวหน้าจะเห็นว่าคุณทำแทน</p>
        </div>}
      </Modal>

      <Modal open={!!resPick} title={resPick?.name ?? ""} onClose={() => setResPick(null)}>
        {/* หน้ารายคน: แพ้ยา · ค่าที่วัดล่าสุด (ค่าผิดปกติตัวแดง) · รอบที่ถึง · ปุ่มใหญ่ทำงานของคนนี้ · ส่งเวรล่าสุด */}
        {resPick && (() => {
          const name = resPick.name, id = resPick.id;
          const key = (s: string) => `${s.slice(6, 10)}${s.slice(3, 5)}${s.slice(0, 2)}${s.slice(11, 16)}`;
          const last = healthRows.filter((r) => r[1] === name).sort((a, b) => key(String(b[0])).localeCompare(key(String(a[0]))))[0];
          const v = last ? parseVitals(last[2], last[3], last[4]) : {};
          const bad = new Set(evaluateVitals(v).map((f) => f.key));
          const show = (x?: number, unit = "") => (x === undefined ? "–" : `${x}${unit}`);
          const cells: [string, string, boolean][] = [
            ["ความดัน", v.sys !== undefined ? `${v.sys}/${v.dia ?? "-"}` : "–", bad.has("sys") || bad.has("dia")], ["ชีพจร", show(v.pr), bad.has("pr")], ["อุณหภูมิ", show(v.bt), bad.has("bt")],
            ["ออกซิเจน", show(v.o2, "%"), bad.has("o2")], ["หายใจ", show(v.rr), bad.has("rr")], ["DTX", show(v.dtx), bad.has("dtx")],
          ];
          const n = needBy[name] ?? [], m = medsLeftOf(name), ik = intakeOf(name), ho = handover.find((h) => h.who === name);
          const go = (f: () => void) => () => { setResPick(null); f(); };
          return <div className="space-y-3">
            {id && <AvatarEdit kind="resident" id={id} name={name} size={64} onDone={(msg) => toast(msg)}
              title={<span className="ka-me-name"><b>{name}</b><small>{resPick.room && resPick.room !== "-" ? `ห้อง ${resPick.room}` : "ยังไม่มีห้อง"} · {resPick.age} ปี</small></span>} />}
            {allergy[name] && <p className="ka-wait is-bad">แพ้ยา {allergy[name]}</p>}
            <div className="kn-vit-box">
              <p className="kn-vit-h">{last ? `วัดล่าสุด ${String(last[0])}${last[8] && last[8] !== "-" ? ` · ${last[8]}` : ""}` : "ยังไม่เคยบันทึกสัญญาณชีพ"}</p>
              {last && <div className="kn-vit">{cells.map(([l, x, b]) => <div key={l} className={b ? "is-bad" : ""}><small>{l}</small><b>{x}</b></div>)}</div>}
              <div className="ka-tags">{n.length ? n.map((x) => <em key={x.k} className={`ka-flag ${x.due.cls === "over" ? "bad" : "warn"}`}>{x.label} · {x.due.text}</em>) : <em className="ka-flag ok">วัดครบตามรอบ</em>}</div>
            </div>
            <div className="kn-acts">
              <button type="button" className="is-main" onClick={go(() => setVitalsFor(name))}><Icon name="pulse" /><span>วัดสัญญาณชีพ<small>{n.length ? `ถึงรอบ ${n.map((x) => VITAL_SHORT[x.k]).join(" ")} · กรอกเฉพาะที่วัด` : measured[name] ? `วัดแล้ว ${measured[name]} น. · วัดอีกครั้งได้` : "กรอกเฉพาะค่าที่วัด"}</small></span></button>
              {ik && id && <button type="button" className="is-main is-blue" onClick={go(() => { setAdmitP(true); setProfile(id); })}><Icon name="doc" /><span>บันทึกแรกรับ<small>รับเข้า{intakeAgo(ik.days) === "วันนี้" ? "วันนี้" : ` ${intakeAgo(ik.days)}แล้ว`} · ตั้งรอบวัดในฟอร์มเดียวกัน</small></span></button>}
              <button type="button" onClick={go(goMeds)}><Icon name="pill" /><span>ให้ยา<small>{m ? `มื้อ${nowMeal}ค้าง ${m} รายการ` : `มื้อ${nowMeal}ไม่มีค้าง`}</small></span></button>
              {canNurseNote(user) ? <button type="button" disabled={!id} onClick={go(() => { setProfTab("บันทึกพยาบาล"); setProfile(id!); })}><Icon name="book" /><span>บันทึกพยาบาล<small>Nurse Note</small></span></button>
                : <button type="button" disabled={!id} onClick={go(() => { setProfTab("บันทึกผู้ช่วยพยาบาล"); setProfile(id!); })}><Icon name="book" /><span>บันทึกผู้ช่วยพยาบาล<small>สิ่งที่ทำและสังเกตเห็นในเวร</small></span></button>}
              <button type="button" disabled={!id} onClick={go(() => setFu({ id: id!, name, text: "", photo: "", busy: false }))}><Icon name="camera" /><span>ส่งข่าวญาติ<small>รูปและข้อความ</small></span></button>
              <button type="button" disabled={!id} onClick={go(() => setLinkFor(id!))}><Icon name="chat" /><span>ลิงก์ญาติ<small>ส่งทาง LINE</small></span></button>
              <button type="button" disabled={!id} onClick={go(() => setProfile(id!))}><Icon name="doc" /><span>ประวัติทั้งหมด<small>แรกรับ แผล ยา ทีมฟื้นฟู</small></span></button>
              {canAssign && <button type="button" className="is-assign" onClick={go(() => setAssignFor({ name, room: resPick.room }))}><Icon name="plus" /><span>มอบหมายงาน<small>สั่งงานให้คนนี้</small></span></button>}
            </div>
            {(() => {
              // งานวันนี้ของคนนี้ · เรียงตามเวลาของวันทำงาน (เริ่มที่ต้นกะเช้า งานหลังเที่ยงคืนอยู่ท้าย) · ไม่ระบุเวลาอยู่ท้ายสุด
              const ord = (t: string) => (/^\d{2}:\d{2}/.test(t) ? (+t.slice(0, 2) * 60 + +t.slice(3, 5) - Math.round(shStart.d * 60) + 1440) % 1440 : 9999);
              const mine = tasks.filter((k) => k.who === name).sort((a, b) => ord(a.time) - ord(b.time));
              const left = mine.filter((k) => !k.done).length;
              const ap = apptRows.filter((r) => r[2] === name && apptIso(r[0]) === todayIso).sort((a, b) => String(a[1] ?? "").localeCompare(String(b[1] ?? "")));
              return <>
                <p className="kn-h"><span>งานวันนี้{mine.length ? ` · ค้าง ${left} จาก ${mine.length} งาน` : ""}</span></p>
                {mine.length === 0 && <p className="kn-clear"><Icon name="check" className="h-4 w-4" />วันนี้ไม่มีงานของคนนี้</p>}
                {mine.map((k) => {
                  const late = isLate(k);
                  return (
                    <div key={k.id} className={`kn-todo ${k.done ? "is-done" : late ? "is-red" : ""}`}>
                      <button type="button" className="kn-todo-t" onClick={go(() => open(k.done ? "viewtask" : "sop", k.id))}>
                        <span className="kn-k">{k.time ? `${k.time}${k.end ? `–${k.end}` : ""} น.` : "ไม่ระบุเวลา"}{k.done ? ` · ส่งแล้ว ${k.done}` : late ? " · เลยเวลา" : ""}</span>
                        <b>{k.title}</b>
                        <small>{k.done && k.by ? `โดย ${k.by}` : k.owner ? `มอบหมาย ${k.owner}` : `งานของทีม${k.shift ?? "เวร"}`}</small>
                      </button>
                      {k.done ? <span className="kn-done-ic" aria-label="ส่งแล้ว"><Icon name="check" className="h-4 w-4" /></span>
                        : canSubmit(k) ? <button type="button" className="kn-go" onClick={go(() => { open("task", k.id); setProxyFor(null); })}>ส่งงาน</button>
                        : <button type="button" className="kn-go is-text" onClick={go(() => open("sop", k.id))}>ดูงาน</button>}
                    </div>
                  );
                })}
                {ap.length > 0 && <>
                  <p className="kn-h"><span>นัดหมายวันนี้</span></p>
                  {ap.map((r, i) => (
                    <div key={i} className="kn-todo is-blue">
                      <div className="kn-todo-t"><span className="kn-k">{String(r[1] ?? "").slice(0, 5) || "ไม่ระบุเวลา"} น.</span><b>{r[3]}</b><small>{[r[7], r[6], r[4]].filter((x) => x && x !== "-").join(" · ")}</small></div>
                    </div>
                  ))}
                </>}
              </>;
            })()}
            {ho && <p className="kn-ho"><b>ส่งเวรล่าสุด · {ho.type}</b>{ho.text}<small>{ho.by} · {ho.at}</small></p>}
          </div>;
        })()}
      </Modal>

      <Modal open={modal === "viewtask"} title="ผลการปฏิบัติงาน" onClose={close} footer={<button className="btn-soft w-full" onClick={close}>ปิดหน้าต่าง</button>}>
        {t?.rid && photos[t.rid] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photos[t.rid]} alt={`รูปหลักฐาน ${t.title}`} className="mb-4 w-full rounded-2xl" />
        )}
        {t && <dl className="space-y-3 text-sm">{[["ผู้รับบริการ", t.who], ["ชื่องาน", t.title], ["คำสั่งงาน", t.ins], ["ผู้ปฏิบัติงาน", t.by ?? user.name], ["เวลาที่ส่งจริง", t.done ?? "-"], ["บันทึกย่อ", t.note || "-"], ["สถานะ", t.status === "ตรวจแล้ว" ? `ตรวจแล้ว${review?.by ? ` โดย ${review.by}` : ""}` : "รอผู้จัดการหรือหัวหน้าพยาบาลตรวจ"], ...(review?.stars ? [["ดาวจากผู้ตรวจ", `${"★".repeat(review.stars)}${"☆".repeat(Math.max(0, 5 - review.stars))} (${review.stars}/5)`]] : []), ...(review?.note ? [["ความเห็นผู้ตรวจ", review.note]] : [])].map(([k, v]) => <div key={k}><dt className="text-xs text-gold-500">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>}
      </Modal>

      {/* ผลงานพิเศษ */}
      <Modal open={modal === "facility"} title={facPick ? `ส่งงานส่วนกลาง · ${facPick.name}` : "ส่งงานส่วนกลาง"} onClose={() => { close(); setFacPick(null); }}
        footer={<button className="btn-primary w-full" disabled={facBusy} onClick={saveFac}>{facBusy ? "กำลังส่ง…" : "ยืนยันส่งงาน"}</button>}>
        {facPick && <div className="space-y-4">
          {facPick.instruction && <p className="rounded-xl border border-cream-300 bg-white px-4 py-3 text-sm text-gold-800"><b className="font-semibold">คำแนะนำ:</b> {facPick.instruction}</p>}
          <p className="rounded-xl bg-cream-50 px-4 py-3 text-sm text-gold-700">{[facPick.category, facPick.schedule].filter(Boolean).join(" · ")} · <b>{facPick.schedule.includes("ทุกเดือน") ? "ส่งได้เดือนละ 1 ครั้งต่อสาขา" : facPick.schedule.includes("ทุกสัปดาห์") ? "ส่งได้สัปดาห์ละ 1 ครั้งต่อสาขา (จันทร์–อาทิตย์)" : "ส่งได้วันละ 1 ครั้งต่อสาขา"} {facPick.manual ? "งานนี้มอบหมายให้คุณรับผิดชอบ" : "ใครทำก่อนเป็นคนส่ง"}</b> · นับเป็นผลงานของคุณใน KPI</p>
          <div><p className="label">ถ่ายภาพหลักฐาน (บังคับ)</p><PhotoInput label="กดเพื่อถ่ายภาพ" file={photo} onFile={setPhoto} /></div>
          <Field label="หมายเหตุ (ถ้ามี)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ถังดับเพลิงหมดอายุ 1 ถัง แจ้งผู้จัดการแล้ว" /></Field>
        </div>}
      </Modal>

      <Modal open={modal === "bonus"} title="เพิ่มผลงานพิเศษ" onClose={close}
        footer={<button className="btn-primary w-full" onClick={() => {
          if (!bonusWho) return toast("กรุณาเลือกผู้รับบริการ");
          if (!bonusText.trim()) return toast("กรุณากรอกรายละเอียดงาน");
          if (!photo) return toast("กรุณาถ่ายภาพผลงาน");
          const body = JSON.stringify({ op: "bonus", title: `${bonusText.trim()} · ${bonusWho}`, photo });
          close();
          fetch("/api/ops", { method: "POST", headers: { "Content-Type": "application/json" }, body }).then(async (r) => {
            const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error);
            toast(`ส่งงานพิเศษแล้ว · ${bonusText.trim()} · ${bonusWho}`); loadFeed();
          }).catch((e) => toast((e as Error).message || "ส่งงานพิเศษไม่สำเร็จ กรุณาลองใหม่"));
        }}>ยืนยันส่งงานพิเศษ</button>}>
        <div className="space-y-4">
          <Field label="ผู้รับบริการ (Resident)"><ResidentPicker names={RESIDENTS.map((r) => r.name)} value={bonusWho} onChange={setBonusWho} /></Field>
          <Field label="รายละเอียดงาน"><input value={bonusText} onChange={(e) => setBonusText(e.target.value)} placeholder="เช่น เช็ดน้ำหก, ถ่ายภาพรอยยิ้ม" /></Field>
          <div><p className="label">ถ่ายภาพผลงาน (บังคับ)</p><PhotoInput label="กดเพื่อถ่ายภาพ" file={photo} onFile={setPhoto} /></div>
          <p className="rounded-2xl bg-cream-50 p-3 text-xs leading-6 text-gold-600">แชร์ส่งให้ญาติทาง LINE พร้อมแนบลิงก์แอป Family (ส่งเสร็จจะมีปุ่มให้กดแชร์)</p>
        </div>
      </Modal>

      {/* จ่ายยา */}
      <Modal open={modal === "dispense"} title="ยืนยันการจ่ายยา" onClose={close}
        footer={<><button className="btn-soft" onClick={close}>ยกเลิก</button><button className="btn-primary" onClick={() => {
          if (!photo) return toast("กรุณาถ่ายรูปยืนยันการให้ยาก่อน (แตะช่องกล้องด้านบน)");
          // ตรวจกับข้อมูลล่าสุดในเครื่องก่อน · server ตรวจซ้ำอีกชั้น (ซองที่ให้แล้ว / QA ยังไม่ผ่าน = ปฏิเสธ แจ้งเหตุผลผ่าน event)
          if (!md) { close(); return toast("ไม่พบซองยานี้แล้ว · กรุณาเปิดรายการใหม่"); }
          if (md.given) { close(); return toast(`ซองนี้ให้ยาไปแล้วโดย ${md.gby ?? "-"}${md.gat ? ` เมื่อ ${md.gat}` : ""}`); }
          if (md.qa !== "ตรวจผ่าน") { close(); return toast("ซองนี้ยังไม่ผ่านการตรวจ QA ของห้องยา · ยังให้ยาไม่ได้"); }
          // ส่งเฉพาะซองนี้ (useRecords บันทึกเฉพาะรายการที่เปลี่ยน) · server ใช้ข้อมูลซองบน server ใส่แค่ผู้ให้ยาและเวลา
          setPacks(packs.map((m) => (m.id === md.id ? { ...m, given: true, gby: user.name, gat: nowTh() } : m))); close(); toast(`ให้ยาแล้ว · ${md.who} มื้อ${md.meal} · ห้องยาเห็นสถานะนี้ทันที`);
        }}>ยืนยันว่าจ่ายแล้ว</button></>}>
        {md && <div className="space-y-4">
          <div className="rounded-2xl bg-cream-50 p-4"><p className="font-semibold text-gold-900">{md.who}</p><p className="text-sm text-gold-600">มื้อ{md.meal} · จัดโดย {md.by}{md.qby ? ` · ตรวจ QA โดย ${md.qby}` : ""}</p></div>
          {lowFor(md.who).length > 0 && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">ระวังยาใกล้หมด: {lowFor(md.who).map((x) => `${x.name} เหลือ ${x.stock} ${x.unit}`).join(", ")}</p>}
          <div><p className="label">รายการยาในซอง (ตรวจให้ตรงก่อนให้ยา):</p><ul className="space-y-1.5">{md.items.map((x) => <li key={x} className="rounded-xl border border-cream-300 px-3 py-2 text-sm">{x}</li>)}</ul></div>
          <div><p className="label">ถ่ายรูปยืนยันการให้ยา (จำเป็นต้องถ่ายสด):</p><PhotoInput label="แตะเพื่อเปิดกล้อง" file={photo} onFile={setPhoto} /></div>
        </div>}
      </Modal>

      {/* บันทึกสัญญาณชีพ (ลงบันทึกสุขภาพ · ค่าเกินเกณฑ์แจ้งเตือนพยาบาลอัตโนมัติ) */}
      {vitalsFor !== null && <VitalsDialog open residents={RESIDENTS.map((r) => r.name)} resident={vitalsFor ?? undefined} recorder={user.name}
        onClose={() => setVitalsFor(null)} onSave={(row) => addHealth(row)} />}
      {canAssign && assignOpen && <AssignDialog open={assignOpen} onClose={closeAssign} fixed={assignFor ?? undefined} staff={staffList} staffSub={staffSub}
        date={workDay} dateText="วันนี้" people={assignFor ? [assignFor] : RESIDENTS.map((r) => ({ name: r.name, room: String(r.room ?? "-") }))} cfg={shStart}
        popular={[...drows.reduce((m, r) => m.set(r[1], (m.get(r[1]) ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)}
        master={effectiveTasks(masterRows.map((r) => ({ r })), user.branch).map((x) => x.r)}
        onCreate={(p: AssignPlan) => {
          // งานเดียวกัน กะเดียวกัน เวลาเดียวกัน มีอยู่แล้ว = ข้าม
          if (drows.some((r) => r[0] === p.who && r[1] === p.name && r[4] === p.sh && String(r[3] ?? "").slice(0, 5) === p.s)) return false;
          addDaily([p.who, p.name, p.owner || "-", p.s, p.sh, "รอทำ", p.ins || "-", "-", "-", "-", "-", "", p.e]); return true;
        }}
        onRoutines={async (items: RoutineItem[]) => {
          const r = await fetch("/api/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "routines_add", items, skipDate: workDay }) });
          const d = await r.json().catch(() => ({}));
          return r.ok ? Number(d.added ?? 0) : 0;
        }}
        onDone={(r: AssignResult) => toast([r.made ? `มอบหมายแล้ว ${r.made} งาน · ขึ้นใน "งานวันนี้" ของทีมแล้ว` : "วันนี้ไม่มีงานใหม่", r.skipped ? `ข้ามงานที่มีอยู่แล้ว ${r.skipped}` : "", r.routineFail ? "ตั้งงานทำซ้ำไม่สำเร็จ" : r.routines ? `ตั้งทำซ้ำ ${r.routines} รายการ` : ""].filter(Boolean).join(" · "))} />}

      {profile && <ResidentProfile id={profile} startAdmission={admitP} initialTab={profTab ?? undefined} onClose={() => { setProfile(null); setAdmitP(false); setProfTab(null); }}
        taskAction={(tid) => { const k = tasks.find((x) => x.id === tid); if (!k || k.done) return null; const sub = canSubmit(k);
          return { label: sub ? "ส่งงาน" : "ดูงาน", run: () => { setProfile(null); setAdmitP(false); setProfTab(null); if (sub) { open("task", k.id); setProxyFor(null); } else open("sop", k.id); } }; }} />}
      {incOpen && <IncidentReport open compact residents={RESIDENTS} onClose={() => setIncOpen(false)} />}

      {/* วิธีติดตั้ง KinApp บน iPhone (เปิดจากแถบติดตั้งบนหน้างานวันนี้) */}
      <Modal open={iosHelp} title="ติดตั้ง KinApp บน iPhone" onClose={() => setIosHelp(false)} footer={<button type="button" className="btn-primary w-full" onClick={() => setIosHelp(false)}>เข้าใจแล้ว</button>}>
        <ol className="ka-ios-steps"><li>กดปุ่มแชร์ของ Safari (สี่เหลี่ยมมีลูกศรขึ้น)</li><li>เลือก "เพิ่มไปยังหน้าจอโฮม"</li><li>เปิด KinApp จากไอคอนบนหน้าจอโฮม แล้วกดเปิดการแจ้งเตือน</li></ol>
      </Modal>

      {/* สมุดส่งเวร */}
      <Modal open={modal === "handover"} title="สมุดส่งเวร" onClose={close} footer={<button className="btn-primary w-full" onClick={() => { setHoWho(""); setHoText(""); setModal("write"); }}><Icon name="plus" className="h-4 w-4" /> เขียนส่งเวรใหม่</button>}>
        <p className="mb-3 text-sm font-medium text-gold-700">เรื่องที่ต้องตามต่อ</p>
        {handover.length === 0 ? <Empty t="ไม่มีเรื่องค้าง" /> : (
          <ul className="space-y-3">{handover.map((h, i) => (
            <li key={i} className="rounded-2xl border border-cream-300/70 p-4 text-sm">
              <div className="flex items-center justify-between gap-2"><span className="rounded-full bg-gold-100 px-2.5 py-0.5 text-xs font-medium text-gold-700">{h.type}</span><span className="text-xs text-gold-500">{h.at}</span></div>
              <p className="mt-2 font-medium">{h.who}</p><p className="mt-0.5 text-gold-700">{h.text}</p>
              <div className="mt-3 flex items-center justify-between"><span className="text-xs text-gold-500">โดย {h.by}</span><button className="btn-soft !px-3 !py-1.5 text-xs" onClick={() => { setHandover(handover.filter((_, j) => j !== i)); toast(`รับทราบส่งเวรแล้ว · ${h.who || h.type}`); }}>รับทราบ</button></div>
            </li>
          ))}</ul>
        )}
      </Modal>

      <Modal open={modal === "write"} title="บันทึกส่งเวร" onClose={() => setModal("handover")}
        footer={<button className="btn-primary w-full" onClick={() => {
          if (!hoWho || !hoText.trim()) return toast("กรุณาเลือกผู้ป่วยและกรอกรายละเอียด");
          setHandover([{ id: Date.now(), type: hoType, who: hoWho, text: hoText, by: user.name, at: nowTh() }, ...handover]); setModal("handover"); toast(`บันทึกส่งเวรแล้ว · ${hoType}${hoWho ? ` · ${hoWho}` : ""}`);
        }}>บันทึกส่งเวร</button>}>
        <div className="space-y-4">
          <Field label="1. ระบุผู้ป่วย"><ResidentPicker names={RESIDENTS.map((r) => r.name)} value={hoWho} onChange={setHoWho} /></Field>
          <div><p className="label">2. ประเภทเรื่องที่ส่ง</p><div className="grid grid-cols-2 gap-2">{TYPES.map((x) => <button key={x} type="button" onClick={() => setHoType(x)} className={`rounded-xl border px-3 py-2.5 text-sm ${hoType === x ? "border-gold-600 bg-gold-100 text-gold-800" : "border-cream-300 text-gold-600"}`}>{x}</button>)}</div></div>
          <Field label="3. รายละเอียด (พิมพ์ หรือ ใช้เสียงพูด)"><textarea rows={4} value={hoText} onChange={(e) => setHoText(e.target.value)} placeholder="ระบุรายละเอียดที่ต้องการส่งเวร..." /></Field>
        </div>
      </Modal>

      <Modal open={modal === "manual"} title="วิดีโอสอนใช้งาน" onClose={close} footer={<button className="btn-soft w-full" onClick={close}>ปิดหน้าต่าง</button>}><TutorialVideos only={tutorialsFor(user.role)} compact /></Modal>

      <PasswordDialog open={modal === "pwd"} onClose={close} />
    </div>
  );
}

/* ---------- หน้าเข้าสู่ระบบแอปพนักงาน ---------- */
export default function StaffApp() {
 const { user, ready, setUser, logout } = useSession();
 return <AppProvider go={()=>{}}>{!ready?<main><Skeleton page /></main>:user&&!can(user,"app.staff")?<CashierOnly user={user} app="kinapp" onLogout={logout} />:user?<App user={user} onLogout={logout} />:<Login staff onLogin={setUser} />}</AppProvider>;
}
