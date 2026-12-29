"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Icon from "../Icon";
import { MASTER_TASKS } from "@/lib/mock";
import { refreshData, SYNC_ERROR_EVENT, useCrud } from "@/lib/store";
import PickList from "../PickList";
import TurningBoard from "../care/TurningBoard";
import { useSession } from "@/lib/session";
import { can } from "@/lib/perms";
import { taskHandoff } from "@/lib/handoff";
import { useApp } from "@/lib/app";
import { fetchNurses, useResidents } from "@/lib/care";
import { fetchMonth, Month } from "@/lib/roster";
import { hm, hourOf, nightAfterMidnight, shiftOfHour, shiftRange, type ShiftCfg } from "@/lib/shifts";
import { useShiftCfg } from "@/lib/shiftsClient";
import { isOpd, staying } from "@/lib/rooms";
import { DataTable, Field, MenuButton, Modal, PageHeader, RowAction, RowMenu, Section, StatusBadge, Tabs, DateField } from "../ui";
import { OptionSettings, useOptions } from "../OptionSettings";
import AssignDialog, { type AssignPlan, type AssignResult, type RoutineItem } from "./AssignDialog";
import { DAYS_TH, effectiveTasks, parseRepeat, repeatText } from "@/lib/taskPlan";
import { seesAllBranches } from "@/lib/roles";

/**
 * งานประจำวัน: ผู้จัดการมอบหมายงาน → ขึ้นใน "งานวันนี้" ของ KinApp → พนักงานส่งงาน → ผู้จัดการตรวจ
 * แถวของชุดข้อมูล daily-YYYY-MM-DD:
 * [ผู้รับบริการ, ชื่องาน, ผู้รับผิดชอบ, เวลา, กะ, สถานะ, คำสั่งงาน, สัญญาณชีพ, เวลาที่ส่งจริง, บันทึกจากผู้ทำ, ผู้ส่งงาน]
 */
/** ผู้รับผิดชอบว่าง ("-") = ใครก็ได้ในเวรนั้น */
const ANYONE = "ทุกคนในเวร (ไม่ระบุคน)";
const owner = (r: string[]) => (r[10] && r[10] !== "-" ? `${r[10]} (ส่งแล้ว)` : r[2] && r[2] !== "-" ? r[2] : `ทีม${r[4] || "เวร"}`);
const SHIFTS = ["ทั้งหมด", "กะเช้า", "กะดึก"];
/** ชื่อที่แสดง: ทุกเวร · เวรเช้า · เวรดึก */
const shiftLabel = (s: string) => (s === "ทั้งหมด" ? "ทุกเวร" : s.replace(/^กะ/, "เวร"));
/**
 * สถานะที่แสดงในหน้านี้ (ข้อมูลจริงยังเป็น รอทำ / เสร็จแล้ว / ตรวจแล้ว)
 *  เลยเวลา = แดง (เลยเวลาที่กำหนดเกิน LATE_MIN นาทียังไม่ส่ง) · ยังไม่ได้ทำ = เทา · ส่งแล้ว รอตรวจ = ส้ม · ตรวจแล้ว = เขียว
 */
const LATE_MIN = 30;
type Phase = "late" | "todo" | "review" | "done";
const PHASE_TEXT: Record<Phase, string> = { late: "เลยเวลา ยังไม่ได้ทำ", todo: "ยังไม่ได้ทำ", review: "ส่งแล้ว รอตรวจ", done: "ตรวจแล้ว" };
const STAT_FILTERS: { k: Phase | ""; t: string }[] = [
  { k: "", t: "ทุกสถานะ" },
  { k: "late", t: "เลยเวลา" },
  { k: "review", t: "ยังไม่ได้ตรวจ" },
  { k: "todo", t: "ยังไม่ได้ทำ" },
  { k: "done", t: "ตรวจแล้ว" },
];
/** เวลาที่มอบหมาย (ระบบบันทึกเอง) · "dd/mm/yyyy HH:MM" → เทียบเรียงด้วย yyyy-mm-dd HH:MM */
const stamp = (r: string[]) => { const m = String(r[11] ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/); return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : "9999"; };
/** แถวงานใหม่ · [11] = เวลาสร้าง (server ใส่) · [12] = เวลาสิ้นสุดของช่วงเวลาทำ (ว่าง = ไม่กำหนด) */
const blankRow = (who: string, task: string, time: string, shift: string, ins: string, by = "-", end = "") => [who, task, by, time, shift, "รอทำ", ins || "-", "-", "-", "-", "-", "", end];
/** "07:00" หรือ "07:00–08:00" */
const timeText = (r: string[]) => { const a = String(r[3] ?? "").slice(0, 5), b = /^\d{2}:\d{2}/.test(String(r[12] ?? "")) ? String(r[12]).slice(0, 5) : ""; return a ? (b ? `${a}–${b}` : a) : "-"; };

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const todayIso = () => isoOf(new Date());
const prevIso = (iso: string) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() - 1); return isoOf(d); };
const thaiDate = (iso: string) =>
  iso ? new Date(iso + "T00:00:00").toLocaleDateString("th-TH", { year: "numeric", month: "long", day: "numeric", weekday: "long" }) : "";
/** เวลานี้อยู่กะไหน ตามเวลาเริ่มกะเช้าของสาขา (start) */
const shiftOf = (time: string, c: ShiftCfg) => shiftOfHour(hourOf(time), c);

/** หน้าต่างตรวจงาน: ระดับดาว และข้อความสำเร็จรูป (กดแล้วต่อท้ายความคิดเห็น) */
const STAR_TEXT = ["", "ไม่ผ่าน ต้องทำใหม่", "ต้องปรับปรุง", "พอใช้", "ดี", "ดีมาก"];
/* ข้อความสั้นตอนตรวจงาน: แก้ได้ที่ ตั้งค่าตัวเลือก (lib/optionLists review_notes) */
const filled = (x?: string) => (x && x.trim() && x.trim() !== "-" ? x.trim() : "");
/** ส่งจริงเทียบเวลาที่กำหนด (นาที) · ข้ามเที่ยงคืนได้ · อ่านเวลาไม่ได้ = null */
const lateBy = (sched: string, sent: string) => {
  const m = (t: string) => { const x = String(t ?? "").match(/(\d{1,2})[:.](\d{2})(?!.*\d{1,2}[:.]\d{2})/); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
  const a = m(sched), b = m(sent);
  if (a === null || b === null) return null;
  let d = b - a; if (d < -720) d += 1440; if (d > 720) d -= 1440;
  return d;
};

export function DailyTasks() {
  const QUICK_NOTES = useOptions("review_notes").values;
  const [date, setDate] = useState(todayIso);
  const [shift, setShift] = useState("ทั้งหมด");
  const [kind, setKind] = useState("ทั้งหมด"); // งานประจำ (ระบบสร้างทุกวัน) / งานรายครั้ง
  // กรองสถานะ: เลยเวลา / ยังไม่ได้ตรวจ / ยังไม่ได้ทำ / ตรวจแล้ว · มาจากการ์ดหน้าแรกเปิดตัวกรองไว้ให้
  const [stat, setStat] = useState<Phase | "">(() => (taskHandoff.take() as Phase | null) ?? "");
  // งานที่พนักงานส่งแทนคนอื่น (KinApp บันทึกไว้ต้นหมายเหตุ "ทำแทน <ชื่อ> · <เหตุผล>")
  const [proxyOnly, setProxyOnly] = useState(false);
  // เวลาปัจจุบัน (อัปเดตทุกนาที ให้งานที่เลยเวลาเปลี่ยนเป็นสีแดงเอง)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  // งานแยกตามวันที่ · วันที่ยังไม่มีงานจะว่าง (ไม่ใส่ข้อมูลตัวอย่างให้เอง) สร้างจากคลังงานหรือคัดลอกจากวันก่อน
  const { rows, ids, add, addMany, update, remove } = useCrud(`daily-${date}`, []);
  const { rows: master } = useCrud("master", MASTER_TASKS);
  const { residents } = useResidents();
  const { toast, confirm } = useApp();
  // server ปฏิเสธการบันทึกงานประจำวัน (เช่น งานนี้มีคนส่งแล้ว / ไม่มีสิทธิ์) แสดงเหตุผล · รายการโหลดใหม่จาก server ให้เอง
  useEffect(() => {
    const onErr = (e: Event) => { const d = (e as CustomEvent<{ key: string; message: string }>).detail; if (d?.message && d.key.startsWith("daily-")) toast(d.message); };
    window.addEventListener(SYNC_ERROR_EVENT, onErr);
    return () => window.removeEventListener(SYNC_ERROR_EVENT, onErr);
  }, [toast]);
  const [i, setI] = useState<number | null>(null);
  const [star, setStar] = useState("5");
  const [note, setNote] = useState("");
  const [assign, setAssign] = useState(false);
  const [routineOpen, setRoutineOpen] = useState(false);
  const { user: me } = useSession();
  /** ชั่วโมงเริ่มกะเช้าของสาขา (ตั้งที่หน้าตารางเวร · ไม่ได้ตั้ง = 7) */
  const shStart = useShiftCfg(me?.branch);
  const canRoutine = can(me, "tasks.review");
  type Routine = { id: string; resident_name: string; branch_name: string; task_name: string; shift: string; sched_time: string; end_time?: string | null; days?: string | null; created_by: string };
  const [routines, setRoutines] = useState<Routine[]>([]);
  const loadRoutines = useCallback(() => { fetch("/api/care?op=routines", { cache: "no-store" }).then((r) => r.json()).then((d) => setRoutines(d.routines ?? [])).catch(() => {}); }, []);
  useEffect(loadRoutines, [loadRoutines]);
  const stopRoutine = (r: Routine) => confirm({ title: "หยุดทำซ้ำ", message: `หยุดสร้างงาน "${r.task_name}" ของ ${r.resident_name} ทุกวัน ใช่หรือไม่ (งานที่สร้างไปแล้วไม่หาย)`, okLabel: "หยุดทำซ้ำ", danger: true,
    onOk: async () => { const res = await fetch("/api/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "routine_stop", id: r.id }) }); toast(res.ok ? "หยุดทำซ้ำแล้ว" : "หยุดไม่สำเร็จ"); loadRoutines(); } });

  // ตารางเวรของวันที่เลือก: ใช้เลือกคนรับผิดชอบงาน (คนที่เข้าเวรนั้นขึ้นก่อน)
  const [roster, setRoster] = useState<Month | null>(null);
  useEffect(() => { fetchMonth(date.slice(0, 7)).then(setRoster).catch(() => setRoster(null)); }, [date]);
  // ผู้รับผิดชอบเลือกได้เฉพาะพยาบาล (พนักงานพยาบาลและหัวหน้าพยาบาล) · ผู้จัดการ แคชเชียร์ ไม่อยู่ในรายการ
  // ผู้บริหาร (ทุกสาขา) ไม่มีรายชื่อทีมจากตารางเวร: ใช้รายชื่อพยาบาลที่ทำงานอยู่ของทุกสาขาแทน
  const [allNurses, setAllNurses] = useState<string[]>([]);
  useEffect(() => { fetchNurses().then(setAllNurses).catch(() => setAllNurses([])); }, []);
  const teamNurses = (roster?.team ?? []).filter((t) => t.role === "Nurse" || t.role === "Nurse Aide" || t.role === "Head Nurse").map((t) => t.name);
  const pool = roster?.team?.length ? teamNurses : allNurses;
  const isNurse = (n: string) => pool.includes(n);
  const onDuty = (sh: string) => (roster?.shifts ?? []).filter((x) => x.date === date && `กะ${x.shift}` === sh && isNurse(x.staff_name)).map((x) => x.staff_name);
  const people = (sh: string) => { const d = onDuty(sh); return [...new Set([...d, ...pool])]; };
  const [who, setWho] = useState<{ k: number; v: string } | null>(null);
  const names = useMemo(() => residents.filter((r) => staying(r.status ?? "") && !isOpd(r.status)).map((r) => r.full_name), [residents]);
  // งานประจำ = มีรายการทำซ้ำของผู้รับบริการ + งาน + กะ เดียวกัน
  const routine = (r: string[]) => routines.some((x) => x.resident_name === r[0] && x.task_name === r[1] && x.shift === r[4]);
  const kindOf = (r: string[]) => (routine(r) ? "งานประจำ" : "งานรายครั้ง");
  /** เวลาที่ต้องทำงาน · งานกะดึกหลังเที่ยงคืน (ก่อนเวลาเริ่มกะเช้า เช่น 07:00) เป็นของวันถัดไป */
  const dueAt = (r: string[]) => {
    const m = String(r[3] ?? "").match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const d = new Date(`${date}T00:00:00`);
    if (r[4] === "กะดึก" && nightAfterMidnight(String(r[3]), shStart)) d.setDate(d.getDate() + 1);
    d.setHours(Number(m[1]), Number(m[2]), 0, 0);
    return d.getTime();
  };
  /** เวลาที่นับว่าเลยเวลา: มีเวลาสิ้นสุด (ช่วงเวลาทำ เช่น 07:00–08:00) = เวลาสิ้นสุด · ไม่มี = เวลาเริ่ม + LATE_MIN นาที */
  const deadline = (r: string[]) => {
    const e = String(r[12] ?? "").match(/^(\d{1,2}):(\d{2})/);
    if (!e) { const d = dueAt(r); return d === null ? null : d + LATE_MIN * 60e3; }
    const d = new Date(`${date}T00:00:00`);
    if (r[4] === "กะดึก" && nightAfterMidnight(String(r[12]), shStart)) d.setDate(d.getDate() + 1);
    d.setHours(Number(e[1]), Number(e[2]), 0, 0);
    return d.getTime();
  };
  const phase = (r: string[]): Phase => (r[5] === "ตรวจแล้ว" ? "done" : r[5] === "เสร็จแล้ว" ? "review" : (deadline(r) ?? Infinity) < now ? "late" : "todo");
  const [person, setPerson] = useState("");
  const [nurse, setNurse] = useState("");
  useEffect(() => { setPerson(""); setNurse(""); }, [date]);
  const unique = (values: string[]) => [...new Set(values.filter(v => v && v !== "-"))].sort((a,b) => a.localeCompare(b,"th"));
  const patients = unique(rows.map(r => r[0]));
  const nurses = unique(rows.flatMap(r => [r[2], r[10]]));
  const filteredPeople = rows.map((r,k) => ({ r,k })).filter(({r}) =>
    (!person || r[0] === person) && (!nurse || r[2] === nurse || r[10] === nurse));
  const base = filteredPeople.filter(({ r }) => (shift === "ทั้งหมด" || r[4] === shift) && (kind === "ทั้งหมด" || kindOf(r) === kind));
  const statCount = (k: Phase | "") => base.filter(({ r }) => !k || phase(r) === k).length;
  const isProxy = (r: string[]) => String(r[9] ?? "").startsWith("ทำแทน");
  const proxyLabel = (r: string[]) => String(r[9] ?? "").split(" · ").slice(0, 2).join(" · ");
  const proxyCount = base.filter(({ r }) => isProxy(r)).length;
  const shown = base.filter(({ r }) => (!stat || phase(r) === stat) && (!proxyOnly || isProxy(r)))
    // มอบหมายล่าสุดอยู่บนสุด (งานที่ยังไม่บันทึกขึ้นระบบ = เพิ่งมอบหมาย) · มอบหมายพร้อมกันเรียงตามเวลางาน
    .sort((a, b) => stamp(b.r).localeCompare(stamp(a.r)) || String(a.r[3]).localeCompare(String(b.r[3])));
  const count = (s: string) => filteredPeople.filter(({r}) => s === "ทั้งหมด" || r[4] === s).length;
  const cur = i !== null ? rows[i] : null;
  // รูปหลักฐานโหลดแยกตอนเปิดตรวจงาน (ไม่รวมในรายการงานเพื่อให้หน้าโหลดเร็ว)
  const [shot, setShot] = useState<{ photo: string | null; at: string | null; share?: boolean; stars?: number | null; note?: string | null } | null>(null);
  const curId = i !== null ? ids[i] : null;
  const [big, setBig] = useState(false);
  useEffect(() => {
    setShot(null); setBig(false);
    if (!curId) return;
    fetch(`/api/care?op=task_photo&id=${encodeURIComponent(curId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { photo: null, at: null }))
      .then((d) => { setShot(d); if (d.stars) setStar(String(d.stars)); if (d.note) setNote(d.note); }) // ตรวจแล้ว: แสดงดาวเดิม
      .catch(() => setShot({ photo: null, at: null }));
  }, [curId]);
  /** มีงานนี้อยู่แล้ว (ผู้รับบริการ + งาน + กะ · ระบุเวลา = ต้องตรงเวลาเริ่มด้วย งานเดียวกันหลายเวลาในกะเดียวได้) */
  const exists = (who: string, task: string, sh: string, time?: string) => rows.some((r) => r[0] === who && r[1] === task && r[4] === sh && (!time || String(r[3] ?? "").slice(0, 5) === time));
  /** มอบหมายงาน (หน้าต่างแบบใหม่ AssignDialog) · คืน false = มีงานนี้เวลานี้อยู่แล้ว */
  const createTask = (plans: AssignPlan[]) => {
    const fresh = plans.filter(p => !exists(p.who, p.name, p.sh, p.s));
    if (fresh.length) addMany(fresh.map(p => blankRow(p.who, p.name, p.s, p.sh, p.ins, p.owner || "-", p.e)));
    return fresh.length;
  };
  const addRoutines = async (items: RoutineItem[]) => {
    // skipDate: วันนี้หน้าจอมอบหมายให้แล้ว · วันอื่นที่ระบบสร้างงานไปแล้ว (ถึง 14 วันข้างหน้า) server ใส่งานประจำใหม่ให้เอง
    const r = await fetch("/api/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "routines_add", items, skipDate: date }) });
    const d = await r.json().catch(() => ({}));
    loadRoutines();
    return r.ok ? Number(d.added ?? 0) : 0;
  };
  const assignDone = (r: AssignResult) => toast([
    r.made ? `มอบหมายงานแล้ว ${r.made} งาน · ขึ้นใน KinApp แล้ว` : "วันนี้ไม่มีงานใหม่",
    r.skipped ? `ข้ามงานที่มีอยู่แล้ว ${r.skipped} งาน` : "",
    r.routineFail ? "ตั้งงานทำซ้ำไม่สำเร็จ" : r.routines ? `ตั้งทำซ้ำ ${r.routines} รายการ (ระบบสร้างให้เองตามวัน)` : "",
  ].filter(Boolean).join(" · "));
  /** งานที่สาขามอบหมายบ่อย (งานของวันนี้ + งานประจำ) เรียงมาก→น้อย · หมวด "ใช้บ่อย" ในหน้าต่างมอบหมายงาน */
  const popularTasks = useMemo(() => { const c = new Map<string, number>(); for (const r of rows) if (r[1]) c.set(r[1], (c.get(r[1]) ?? 0) + 1); for (const x of routines) c.set(x.task_name, (c.get(x.task_name) ?? 0) + 3); return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k); }, [rows, routines]);
  const assignPeople = useMemo(() => residents.filter((r) => staying(r.status ?? "") && !isOpd(r.status)).map((r) => ({ name: r.full_name, room: r.room ?? "" })), [residents]);

  /** คัดลอกงานของวันก่อนหน้า (สถานะกลับเป็นรอทำ) */
  const copyPrev = async () => {
    const from = prevIso(date);
    try {
      const r = await fetch(`/api/data/daily-${from}`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      const d = (await r.json()) as { items: { data: string[] }[] };
      const src = d.items.map((x) => x.data).filter((x) => !exists(x[0], x[1], x[4]));
      if (!d.items.length) return toast(`วันที่ ${thaiDate(from)} ไม่มีงานให้คัดลอก`);
      src.forEach((x) => add(blankRow(x[0], x[1], x[3], x[4], x[6])));
      toast(src.length ? `คัดลอก ${src.length} งานจากเมื่อวานแล้ว` : "งานของเมื่อวานมีครบในวันนี้แล้ว");
    } catch { toast("โหลดงานของวันก่อนหน้าไม่สำเร็จ"); }
  };

  // ค้นหา + รายการที่แสดง (เรียงตามเวลางาน)
  const [q, setQ] = useState("");
  const qk = q.replace(/\s+/g, "").toLowerCase();
  const listed = shown.filter(({ r }) => !qk || [r[0], r[1], r[2], r[10]].join(" ").replace(/\s+/g, "").toLowerCase().includes(qk))
    .sort((a, b) => (dueAt(a.r) ?? 0) - (dueAt(b.r) ?? 0) || String(a.r[0]).localeCompare(String(b.r[0])));
  const lateText = (r: string[]) => { const d = /^\d{2}:\d{2}/.test(String(r[12] ?? "")) ? deadline(r) : dueAt(r); if (!d) return PHASE_TEXT.late; const m = Math.floor((now - d) / 60e3); return m >= 60 ? `เลยเวลา ${Math.floor(m / 60)} ชม.` : `เลยเวลา ${m} นาที`; };
  const openTask = (k: number) => { setI(k); setStar("5"); setNote(""); };

  // ตามงาน: สถานะล่าสุดต่องาน (ดึงใหม่ทุกนาทีพร้อมเวลา) · ส่ง = op nudge
  type Nudge = { taskId: string; sentBy: string; at: string; seenBy: string | null; seenAt: string | null; reply: string | null; replyBy: string | null; replyAt: string | null };
  const [nudges, setNudges] = useState<Nudge[]>([]);
  const loadNudges = useCallback(() => { fetch(`/api/ops?op=nudges&date=${date}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setNudges(d.items ?? [])).catch(() => {}); }, [date]);
  useEffect(() => { loadNudges(); }, [loadNudges, now]);
  const nudgeOf = (k: number) => nudges.find((x) => x.taskId === ids[k]);
  const [nudge, setNudge] = useState<{ k: number; msg: string } | null>(null);
  const [nudging, setNudging] = useState(false);
  const sendNudge = async () => {
    if (!nudge || nudging) return;
    const id = ids[nudge.k];
    if (!id) return toast("งานนี้ยังบันทึกไม่เสร็จ ลองอีกครั้งในไม่กี่วินาที");
    setNudging(true);
    try {
      const r = await fetch("/api/ops", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "nudge", taskId: id, message: nudge.msg.trim() }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "ตามงานไม่สำเร็จ");
      toast(`ตามงานแล้ว · ${rows[nudge.k][1]} · ${d.target ? `ถึง ${d.target}` : `ถึงพยาบาลที่อยู่${String(rows[nudge.k][4] || "เวร").replace("กะ", "เวร")}`}`);
      setNudge(null); loadNudges();
    } catch (e) { toast((e as Error).message); }
    finally { setNudging(false); }
  };


  return (
    <>
      <PageHeader
        title="มอบหมายและตรวจงาน"
        sub={`${thaiDate(date)} · เริ่มเวรเช้า ${hm(shStart.d)} น.`}
        actions={<>
          <DateField value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="เลือกวันที่" className="!w-auto font-medium" />
          {date !== todayIso() && <button className="btn-soft" onClick={() => setDate(todayIso())}>วันนี้</button>}
          <MenuButton primary label="มอบหมายงาน" icon={<Icon name="plus" className="h-4 w-4" />} items={[
            { label: "มอบหมายงาน", hint: "เลือกคน งาน เวลา · ครั้งเดียวหรือทำซ้ำ", onClick: () => setAssign(true) },
            { label: "คัดลอกงานจากวันก่อน", onClick: copyPrev },
            { label: `งานประจำ (${routines.length})`, hint: "ดู / หยุดทำซ้ำ", onClick: () => { loadRoutines(); setRoutineOpen(true); } },
          ]} />
        </>}
      />

      <TurningBoard rows={rows} phase={phase} routineTasks={routines} isToday={date === todayIso()} canSetup={canRoutine}
        onChanged={() => { loadRoutines(); refreshData(`daily-${date}`); }} />

      <Section>
        {/* ตัวกรองแถวเดียว: สถานะ (พร้อมจำนวน) · กะ · ค้นหา */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <PickList className="min-w-0 flex-1 basis-56" title="ผู้รับบริการ" aria-label="กรองผู้รับบริการ" value={person} onChange={setPerson}
            options={[{value:"", title:"ผู้รับบริการทุกคน"}, ...patients.map(v => ({value:v,title:v}))]} />
          <PickList className="min-w-0 flex-1 basis-56" title="พยาบาล / ผู้ทำงาน" aria-label="กรองพยาบาล" value={nurse} onChange={setNurse}
            options={[{value:"", title:"พยาบาล / ผู้ทำงานทุกคน"}, ...nurses.map(v => ({value:v,title:v}))]} />
          {(person || nurse) && <button type="button" className="btn-soft" onClick={() => { setPerson(""); setNurse(""); }}>ล้างตัวกรองคน</button>}
        </div>
        <div className="tl-filter">
          <div className="stat-filter" role="radiogroup" aria-label="กรองตามสถานะ">
            {STAT_FILTERS.map((f) => (
              <button key={f.t} type="button" role="radio" aria-checked={stat === f.k} className={`is-${f.k || "all"} ${stat === f.k ? "is-on" : ""}`} onClick={() => setStat(f.k)}>
                {f.k && <i aria-hidden />}{f.t} <b>{statCount(f.k)}</b>
              </button>
            ))}
            {(proxyCount > 0 || proxyOnly) && <button type="button" role="checkbox" aria-checked={proxyOnly} className={`is-proxy ${proxyOnly ? "is-on" : ""}`} onClick={() => setProxyOnly(!proxyOnly)}>ทำแทน <b>{proxyCount}</b></button>}
          </div>
          {/* ค่าในระบบยังเป็น กะเช้า/กะดึก · หน้าจอเรียก "เวร" ให้ตรงกับตารางเวร */}
          <Tabs tabs={SHIFTS.map((s) => `${shiftLabel(s)} (${count(s)})`)} value={`${shiftLabel(shift)} (${count(shift)})`} onChange={(t) => { const v = t.split(" (")[0]; setShift(SHIFTS.find((s) => shiftLabel(s) === v) ?? "ทั้งหมด"); }} />
          <div className="relative min-w-0 flex-1 basis-56">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold-400" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} className="!pl-9" placeholder="ค้นหางาน ผู้รับบริการ หรือผู้ทำ" aria-label="ค้นหางาน" />
          </div>
        </div>

        {/* เส้นเวลาแยกตามกะ · เรียงตามเวลางาน · ปุ่มขึ้นเฉพาะงานที่ต้องทำอะไร (เลยเวลา = ตามงาน · ส่งแล้ว = ตรวจ) */}
        {!listed.length ? <p className="empty-state">{stat || q ? "ไม่มีงานตามตัวกรองที่เลือก" : "ยังไม่มีงานของวันนี้ · กด \"มอบหมายงาน\" เพื่อเลือกจากแม่แบบหรือคัดลอกจากวันก่อน"}</p>
          : ["กะเช้า", "กะดึก"].map((sh) => {
            const list = listed.filter(({ r }) => r[4] === sh);
            if (!list.length) return null;
            return (
              <section key={sh} className="tl-shift" aria-label={sh}>
                <h3>{shiftLabel(sh)} <small>{shiftRange(shStart, sh !== "กะเช้า")} · {list.length} งาน</small></h3>
                <ul className="tl-list">
                  {list.map(({ r, k }) => {
                    const p = phase(r), nd = nudgeOf(k);
                    const acts: RowAction[] = [
                      { label: "ดูรายละเอียด", more: true, onClick: () => openTask(k) },
                      { label: "มอบหมายคน", more: true, onClick: () => setWho({ k, v: r[2] && r[2] !== "-" ? r[2] : ANYONE }) },
                      { label: "ตามงาน", more: true, hidden: () => p !== "todo", onClick: () => setNudge({ k, msg: "" }) },
                      { label: "ลบงาน…", danger: true, more: true, onClick: () => confirm({ title: "ลบงาน", message: `ลบงาน "${r[1]}" ของ ${r[0]} ใช่หรือไม่`, danger: true, okLabel: "ลบ", onOk: () => { remove(k); toast(`ลบงานแล้ว · ${r[1]} · ${r[0]}`); } }) },
                    ];
                    return (
                      <li key={ids[k] ?? k} className={`is-${p}`}>
                        <button type="button" className="tl-main" onClick={() => openTask(k)}>
                          <time>{timeText(r)}</time>
                          <span className="tl-t"><b>{r[1]}{routine(r) && <span title="งานประจำ"><Icon name="refresh" className="ml-1.5 inline h-3 w-3 text-gold-400" /></span>}</b>
                            <small>{r[0]} · {r[10] && r[10] !== "-" && r[2] && r[2] !== "-" && r[2] !== r[10] && "มอบหมาย " + r[2] + " · "}{owner(r)}{isProxy(r) && <span className="proxy-badge ml-1.5" title={proxyLabel(r)}>ทำแทน</span>}</small>
                            {nd && p !== "done" && p !== "review" && <small className={`tl-nudge ${nd.reply ? "is-bad" : ""}`}>{nd.reply ? `ทำไม่ได้: ${nd.reply} · ${nd.replyBy} ${nd.replyAt}` : `ตามแล้ว ${nd.at}${nd.seenAt ? ` · ${nd.seenBy} เปิดดู ${nd.seenAt}` : " · ยังไม่เปิดดู"}`}</small>}
                          </span>
                          <em className={`tl-st is-${p}`}>{p === "late" ? lateText(r) : PHASE_TEXT[p]}</em>
                        </button>
                        <span className="tl-act">
                          {p === "late" && <button type="button" className="row-action is-ghost" onClick={() => setNudge({ k, msg: "" })}>{nd ? "ตามอีกครั้ง" : "ตามงาน"}</button>}
                          {p === "review" && <button type="button" className="row-action is-primary" onClick={() => openTask(k)}>ตรวจ ★</button>}
                          <RowMenu items={acts} i={k} />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
      </Section>

      {/* ตามงาน: ส่งถึงผู้รับผิดชอบใน KinApp (ไม่ระบุคน = ทุกคนในสาขา) */}
      <Modal open={!!nudge} title="ตามงาน" onClose={() => setNudge(null)}
        footer={<><button className="btn-soft" onClick={() => setNudge(null)}>ยกเลิก</button><button className="btn-primary" disabled={nudging} onClick={sendNudge}>{nudging ? "กำลังส่ง…" : "ส่งถึง KinApp"}</button></>}>
        {nudge && rows[nudge.k] && <div className="space-y-3">
          <p className="text-sm text-gold-700"><b className="font-semibold text-gold-800">{rows[nudge.k][1]}</b> · {rows[nudge.k][0]} · เวลา {String(rows[nudge.k][3]).slice(0, 5)}</p>
          <p className="text-sm text-gold-600">ส่งถึง: <b className="font-medium text-gold-800">{rows[nudge.k][2] && rows[nudge.k][2] !== "-" && rows[nudge.k][2] !== ANYONE ? rows[nudge.k][2] : `พยาบาลที่อยู่${String(rows[nudge.k][4] || "เวร").replace("กะ", "เวร")}ของวันนี้ (งานนี้ยังไม่ระบุผู้รับผิดชอบ · ยังไม่จัดเวร = ทุกคนในสาขา)`}</b></p>
          <Field label="ข้อความ (ถ้ามี)"><input value={nudge.msg} maxLength={200} onChange={(e) => setNudge({ ...nudge, msg: e.target.value })} placeholder="เช่น ช่วยทำก่อนพักเที่ยงนะ" /></Field>
          <p className="field-hint">พยาบาลจะเห็นแถบแดงใน KinApp ภายใน 1 นาที · เขากดส่งงาน หรือบอกเหตุผลถ้าทำไม่ได้ · ดูผลได้ใต้ชื่องานในหน้านี้</p>
        </div>}
      </Modal>

      {/* มอบหมายงาน: พิมพ์งานเอง หรือจิ้มจากรายการงาน · ครั้งเดียว / ทุกวัน / เลือกวัน */}
      <AssignDialog open={assign} onClose={() => setAssign(false)} date={date} dateText={date === todayIso() ? "วันนี้" : thaiDate(date)} people={assignPeople} staff={[...new Set([...people("กะเช้า"), ...people("กะดึก")])]} popular={popularTasks} master={effectiveTasks(master.map((r) => ({ r })), seesAllBranches(me?.role) ? undefined : me?.branch).map((x) => x.r)} cfg={shStart}
        onCreate={createTask} onRoutines={addRoutines} onDone={assignDone} />

      {/* งานประจำ */}
      <Modal open={routineOpen} wide title="งานประจำ (ทำซ้ำ)" onClose={() => setRoutineOpen(false)} footer={<button className="btn-primary" onClick={() => setRoutineOpen(false)}>ปิด</button>}>
        <p className="form-intro">ระบบสร้างงานเหล่านี้ให้เองตามวันที่ตั้ง ล่วงหน้า 14 วัน</p>
        <DataTable search={false} columns={["ผู้รับบริการ", "สาขา", "งาน", "เวร", "เวลา", "วัน", "ตั้งโดย"]} empty="ยังไม่มีงานประจำ"
          rows={routines.map((r) => [r.resident_name, r.branch_name, r.task_name, shiftLabel(r.shift), `${String(r.sched_time).slice(0, 5)}${r.end_time ? `–${String(r.end_time).slice(0, 5)}` : ""}`, r.days ? repeatText(parseRepeat(String(r.days).split(",").map((d) => DAYS_TH[Number(d) - 1]).join(" "))) : "ทุกวัน", r.created_by ?? "-"])}
          actions={[{ label: "หยุดทำซ้ำ", danger: true, onClick: (i) => stopRoutine(routines[i]) }]} />
      </Modal>



      <Modal open={!!who} title="มอบหมายผู้รับผิดชอบ" onClose={() => setWho(null)}
        footer={<>
          <button className="btn-soft" onClick={() => setWho(null)}>ยกเลิก</button>
          <button className="btn-primary" onClick={() => {
            if (!who) return;
            const r = [...rows[who.k]]; while (r.length < 11) r.push("-");
            r[2] = who.v === ANYONE ? "-" : who.v;
            update(who.k, r); setWho(null);
            toast(r[2] === "-" ? `งานนี้ให้ทุกคนใน${r[4]}ทำได้` : `มอบหมายให้ ${r[2]} แล้ว · ขึ้นใน "งานของฉัน" ของ KinApp`);
          }}>บันทึก</button>
        </>}>
        {who && (() => {
          const r = rows[who.k]; const duty = onDuty(r[4]);
          return (
            <div className="space-y-3">
              <p className="rounded-xl bg-cream-50 px-4 py-3 text-sm"><b>{r[1]}</b> · {r[0]}<br /><span className="text-gold-600">{timeText(r)} น. · {r[4]}</span></p>
              <ul className="pick-list">
                {[ANYONE, ...people(r[4])].map((n) => (
                  <li key={n}><label><input type="radio" name="owner" checked={who.v === n} onChange={() => setWho({ ...who, v: n })} />
                    <span>{n}{duty.includes(n) && <small className="ml-1 text-green-700">· เข้า{r[4].replace("กะ", "เวร")}วันนี้</small>}</span></label></li>
                ))}
              </ul>
              {!duty.length && <p className="text-sm text-gold-500">ยังไม่ได้จัดคนเข้า{r[4].replace("กะ", "เวร")}ของวันนี้ · จัดได้ที่เมนู &quot;ตารางเวร&quot;</p>}
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={cur !== null} wide title="ตรวจสอบผลการปฏิบัติงาน" onClose={() => setI(null)}
        footer={<>
          <button className={cur?.[5] === "รอทำ" ? "btn-primary" : "btn-soft"} onClick={() => setI(null)}>{cur?.[5] === "รอทำ" ? "ปิด" : "ยกเลิก"}</button>
          {cur?.[5] !== "รอทำ" && <button className="btn-primary" onClick={() => {
            if (i === null || !cur) return;
            if (cur[5] === "รอทำ") { toast("งานนี้พนักงานยังไม่ได้ส่ง ยังตรวจไม่ได้"); return; }
            update(i, cur.map((c, j) => (j === 5 ? "ตรวจแล้ว" : c)));
            // ดาวและความเห็นเก็บแยก ใช้คิด KPI ของพนักงานที่ส่งงาน
            fetch("/api/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "task_review", id: curId, stars: Number(star), note }) })
              .then((r) => toast(r.ok ? `บันทึกผลการตรวจแล้ว · ${star} ดาวนับเข้า KPI ของ${cur[10] && cur[10] !== "-" ? cur[10] : "พนักงาน"}` : "เปลี่ยนสถานะแล้ว แต่บันทึกดาวไม่สำเร็จ"))
              .catch(() => toast("เปลี่ยนสถานะแล้ว แต่บันทึกดาวไม่สำเร็จ"));
            setI(null);
          }}>{cur?.[5] === "ตรวจแล้ว" ? "บันทึกผลการตรวจใหม่" : "บันทึกผลการตรวจ"}</button>}
        </>}
      >
        {cur && (() => {
          const notSent = cur[5] === "รอทำ";
          const doer = filled(cur[10]) || filled(cur[2]) || `ทีม${cur[4] || "เวร"}`;
          const late = notSent ? null : lateBy(cur[3], cur[8]);
          return (
          <div className="space-y-5">
            {/* หัวสรุป: ผู้รับบริการ งาน สถานะ แล้วแถวเวลา/ผู้ทำ */}
            <div className="review-head">
              <div className="min-w-0">
                <p className="review-who">{cur[0]}</p>
                <h3>{cur[1]}</h3>
              </div>
              <span className="inline-flex flex-wrap items-center justify-end gap-1.5"><StatusBadge value={PHASE_TEXT[phase(cur)]} />{isProxy(cur) && <span className="proxy-badge">{proxyLabel(cur)}</span>}</span>
            </div>
            <div className="review-meta">
              <div><span>ผู้ปฏิบัติงาน</span><b>{doer}</b></div>
              <div><span>เวลาที่กำหนด</span><b>{timeText(cur)} น. · {cur[4]}</b></div>
              <div><span>ส่งงานเมื่อ</span><b>{notSent ? "ยังไม่ส่ง" : filled(cur[8]) ? `${cur[8]} น.` : "-"}</b>
                {late !== null && <em className={late > 15 ? "is-late" : "is-ok"}>{late > 15 ? `ช้า ${late} นาที` : "ตรงเวลา"}</em>}</div>
            </div>
            {filled(cur[6]) && <div className="review-order"><span>คำสั่งงาน</span><p>{cur[6]}</p></div>}

            {notSent ? (
              <p role="status" className="review-wait"><Icon name="calendar" className="h-5 w-5 shrink-0" /><span><b>พนักงานยังไม่ได้ส่งงานนี้</b>ตรวจได้หลังพนักงานกดส่งงานใน KinApp · ถ้าเลยเวลาแล้ว ลองกด &quot;มอบหมายคน&quot; เพื่อระบุคนรับผิดชอบ</span></p>
            ) : (<div className="review-cols">
            <section className="review-sec">
              <h4>สิ่งที่พนักงานส่งมา</h4>
              {filled(cur[9]) && <blockquote className="review-quote">{cur[9]}</blockquote>}
              {filled(cur[7]) && <div className="review-order"><span>สัญญาณชีพ (Vital Signs)</span><p>{cur[7]}</p></div>}
              <div>
                {shot === null ? <p className="text-sm text-gold-500">กำลังโหลดรูป…</p>
                  : shot.photo ? (<>
                    <button type="button" className={`task-proof ${big ? "is-big" : ""}`} onClick={() => setBig(!big)}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={shot.photo} alt={`รูปหลักฐาน ${cur[1]}`} />
                      <span>อัปโหลดเมื่อ {shot.at} น. · {big ? "กดเพื่อย่อ" : "กดเพื่อดูภาพเต็ม"}</span>
                    </button>
                    <label className="share-toggle mt-2"><input type="checkbox" checked={shot.share !== false} onChange={async (e) => {
                      const share = e.target.checked;
                      const r = await fetch("/api/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "task_share", id: curId, share }) });
                      if (r.ok) { setShot({ ...shot, share }); toast(share ? "แสดงรูปนี้ในสมุดภาพของครอบครัวแล้ว" : "ซ่อนรูปนี้จากครอบครัวแล้ว"); } else toast("เปลี่ยนการแชร์ไม่สำเร็จ");
                    }} /><span><b>แสดงในสมุดภาพของครอบครัว</b><small>เอาติ๊กออกเพื่อซ่อนรูปนี้จากญาติ (บันทึกในบันทึกการใช้งานระบบ)</small></span></label>
                  </>) : <p className="rounded-xl bg-cream-50 px-4 py-3 text-sm text-gold-600">ไม่มีรูปหลักฐาน (ส่งก่อนระบบเก็บรูป หรืออัปโหลดไม่สำเร็จ)</p>}
                {!filled(cur[9]) && !filled(cur[7]) && shot && !shot.photo && <p className="mt-2 text-xs text-gold-500">พนักงานไม่ได้เขียนบันทึกเพิ่ม</p>}
              </div>
            </section>

            <section className="review-sec">
              <h4>ผลการตรวจ</h4>
              <div className="review-rate" role="radiogroup" aria-label="ให้ดาว">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={star === String(n)} aria-label={`${n} ดาว · ${STAR_TEXT[n]}`}
                    className={Number(star) >= n ? "is-on" : ""} onClick={() => setStar(String(n))}><Icon name="star" className="h-8 w-8" /></button>
                ))}
                <span className="review-star-text"><b>{star} ดาว</b> · {STAR_TEXT[Number(star)]}</span>
              </div>
              <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-gold-500"><span>ดาวนับเข้า KPI ของ {doer}</span><OptionSettings group="tasks" lists={["review_notes"]} small label="ตั้งค่าข้อความ" /></p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_NOTES.map((q) => {
                  const on = note.includes(q);
                  return <button key={q} type="button" aria-pressed={on} className={`review-chip ${on ? "is-on" : ""}`}
                    onClick={() => setNote(on ? note.replace(q, "").replace(/\s*·\s*·\s*/g, " · ").replace(/^\s*·\s*|\s*·\s*$/g, "").trim() : note.trim() ? `${note.trim()} · ${q}` : q)}>{on ? "✓ " : "+ "}{q}</button>;
                })}
              </div>
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} aria-label="ความคิดเห็น / ข้อเสนอแนะ" placeholder="ความคิดเห็นถึงพนักงาน (ไม่บังคับ) · กดข้อความด้านบนเพื่อเติมเร็ว" />
            </section>
            </div>)}
          </div>
          );
        })()}
      </Modal>
    </>
  );
}
