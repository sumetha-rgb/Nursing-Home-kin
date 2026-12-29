"use client";
import { useEffect, useMemo, useState } from "react";
import Icon from "@/components/Icon";
import { AvatarEdit } from "@/components/Avatar";
import { useApp } from "@/lib/app";
import { DataTable, Field, Modal, StatusBadge } from "@/components/ui";
import ClinicalPanel, { ClinicalTab, useClinic } from "./Clinical";
import WoundLog from "./WoundLog";
import ResidentProcedures from "./ResidentProcedures";
import VitalsDialog from "./VitalsDialog";
import { newId, refreshData } from "@/lib/store";
import { readOnlyRole } from "@/lib/roles";
import VitalPlanCard from "./VitalPlanCard";
import { PrintModal, ProfileDoc, ReferralDoc } from "@/components/print/Docs";
import { MedPhotoModal } from "@/components/pharmacy/MedPhotos";
import { useBranchInfo } from "@/components/views/billingShared";
import { useSession } from "@/lib/session";
import ResidentBilling from "./ResidentBilling";
import { can, canNurseNote, seesCare } from "@/lib/perms";
import { call, clinic, HANDOVER_TYPES, ADMISSION_FIELDS, admPartInfo, nurDone, RECORD_KINDS, RECORDS, type RecordKind } from "@/lib/clinic";
import ResidentRecords from "./ResidentRecords";
import WeekSummary from "./WeekSummary";
import { notifyVitalsSaved, fetchProfile, Profile, thDate, thWhen } from "@/lib/care";
import { evaluateVitals, LEVEL_TH, levelOf, LIMITS, parseVitals, Vitals } from "@/lib/vitals";
import { isNoAllergy } from "@/lib/medicalLists";
import { WAIT_CONTRACT_MSG, waitContract } from "@/lib/rooms";
import { fetchVitalDue, INTAKE_SINCE, needOf, VITAL_DUE_EVENT } from "@/lib/vitalPlan";
import { planText, type MealPlan } from "@/lib/pharmacy";
import { mealByClock } from "@/components/pharmacy/GiveMeds";

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined || v === "" ? "-" : Array.isArray(v) ? (v.length ? v.join(", ") : "-") : String(v));
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n.toLocaleString("th-TH", { maximumFractionDigits: 2 }) : "-"; };

/* ---------- กราฟเส้นขนาดเล็ก (SVG) ---------- */
type Series = { label: string; color: string; points: { x: string; y: number }[] };
function MiniChart({ title, unit, series, lines = [] }: { title: string; unit: string; series: Series[]; lines?: { y: number; label: string; tone: "watch" | "critical" }[] }) {
  const pts = series.flatMap((s) => s.points);
  if (!pts.length) return null;
  const W = 560, H = 170, L = 34, R = 10, T = 14, B = 26;
  const ys = [...pts.map((p) => p.y), ...lines.map((l) => l.y)];
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const padY = Math.max((hi - lo) * 0.12, 2); lo -= padY; hi += padY;
  const n = Math.max(...series.map((s) => s.points.length));
  const xAt = (i: number) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const yAt = (y: number) => T + (1 - (y - lo) / (hi - lo)) * (H - T - B);
  const labels = series[0].points;
  const ticks = [lo + padY, (lo + hi) / 2, hi - padY].map((v) => Math.round(v * 10) / 10);
  return (
    <figure className="chart-card">
      <figcaption><span>{title}</span><small>{unit}</small></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`กราฟ${title}`} className="w-full">
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={yAt(t)} y2={yAt(t)} className="chart-grid" /><text x={L - 6} y={yAt(t) + 3} className="chart-axis" textAnchor="end">{t}</text></g>)}
        {lines.map((l) => <g key={l.label + l.y}><line x1={L} x2={W - R} y1={yAt(l.y)} y2={yAt(l.y)} className={`chart-limit is-${l.tone}`} /><text x={W - R} y={yAt(l.y) - 3} textAnchor="end" className={`chart-limit-label is-${l.tone}`}>{l.label}</text></g>)}
        {series.map((s) => (
          <g key={s.label}>
            <polyline fill="none" stroke={s.color} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" points={s.points.map((p, i) => `${xAt(i)},${yAt(p.y)}`).join(" ")} />
            {s.points.map((p, i) => <circle key={i} cx={xAt(i)} cy={yAt(p.y)} r={3.2} fill="#fff" stroke={s.color} strokeWidth={2}><title>{`${p.x} · ${s.label} ${p.y}`}</title></circle>)}
          </g>
        ))}
        {labels.map((p, i) => (n <= 6 || i % Math.ceil(n / 6) === 0 || i === n - 1) && <text key={i} x={xAt(i)} y={H - 8} textAnchor={n > 1 && i === n - 1 ? "end" : n > 1 && i === 0 ? "start" : "middle"} className="chart-axis">{p.x.split(" ")[0]}</text>)}
      </svg>
      {series.length > 1 && <div className="chart-legend">{series.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div>}
    </figure>
  );
}

const limitLines = (k: keyof Vitals) => {
  const l = LIMITS[k]; const out: { y: number; label: string; tone: "watch" | "critical" }[] = [];
  if (l.criticalHigh !== undefined) out.push({ y: l.criticalHigh, label: `ผิดปกติ ≥${l.criticalHigh}`, tone: "critical" });
  if (l.criticalLow !== undefined) out.push({ y: l.criticalLow, label: `ผิดปกติ <${l.criticalLow}`, tone: "critical" });
  return out;
};

/** หน้าผลตรวจรายบุคคล (ข้อมูลทั่วไป): ความจำ (TMSE) · ผลแลป · X-ray → ชนิดผลตรวจ */
const RECORD_TAB: Record<string, RecordKind> = Object.fromEntries(RECORD_KINDS.map((k) => [RECORDS[k].tab, k]));
/** สรุปรายสัปดาห์จาก AI (พยาบาล + ทีมฟื้นฟู) */
const WEEK_TAB = "สรุปรายสัปดาห์ (AI)";
const TABS = ["งานวันนี้", "ภาพรวม", "แรกรับ/ประเมิน", "บันทึกพยาบาล", "บันทึกผู้ช่วยพยาบาล", "แผล", "สัญญาณชีพ", "ยาและการให้ยา", "ทีมฟื้นฟู", "เวชภัณฑ์", "งานดูแล", "นัดหมาย", "สมุดส่งเวร", ...Object.keys(RECORD_TAB), WEEK_TAB, "หัตถการ", "ค่าใช้จ่าย"];
/** หัวข้อแบ่ง 4 หมวดตามงาน (9 ธ.ค. 2569): หน้าคอม = การ์ดหมวดด้านบน + หัวข้อย่อยของหมวดที่เลือก · มือถือ = ช่องในแผ่น "ทั้งหมด" */
type TabGroup = { label: string; icon: string; hint: string; tabs: string[]; money?: boolean };
/** แท็บแรกรับ */
const ADM_TAB = "แรกรับ/ประเมิน";
const TAB_GROUPS: TabGroup[] = [
  { label: "วันนี้", icon: "check", hint: "งาน การส่งเวร นัดหมาย", tabs: ["งานวันนี้", "ภาพรวม", "สมุดส่งเวร", "นัดหมาย", "งานดูแล"] },
  // แรกรับ/ประเมิน = หัวข้อย่อยแรกของหมวด · กดหมวดแล้วเปิดหน้าผลตรวจ (TMSE) ไม่เข้าแรกรับเอง (17 ธ.ค. 2569)
  { label: "ประวัติและผลตรวจ", icon: "files", hint: "แรกรับ TMSE แลป X-ray ADL", tabs: ["แรกรับ/ประเมิน", ...Object.keys(RECORD_TAB)] },
  { label: "บันทึกการดูแล", icon: "doc", hint: "พยาบาล ยา สัญญาณชีพ สรุปรายสัปดาห์", tabs: ["บันทึกพยาบาล", "บันทึกผู้ช่วยพยาบาล", "สัญญาณชีพ", "ยาและการให้ยา", "แผล", "ทีมฟื้นฟู", "เวชภัณฑ์", WEEK_TAB, "หัตถการ"] },
  { label: "การเงิน", icon: "receipt", hint: "ค่าใช้จ่ายและใบแจ้งหนี้", tabs: ["ค่าใช้จ่าย"], money: true },
];
/** มือถือ: 5 หัวข้อหลักบนแถบ (งานวันนี้ขึ้นก่อน) [แท็บ, ชื่อสั้น, ไอคอน] · ที่เหลืออยู่ในแผ่น "อื่น ๆ" */
const MOBILE_MAIN: [string, string, string][] = [["งานวันนี้", "งานวันนี้", "check"], ["ภาพรวม", "ภาพรวม", "heart"], ["สัญญาณชีพ", "สัญญาณชีพ", "pulse"], ["ยาและการให้ยา", "ยา", "pill"], ["บันทึกพยาบาล", "บันทึก", "doc"]];
/** มือถือ: ปุ่ม "บันทึก" รวม 2 หน้า สลับด้วยปุ่มด้านบน · เปิดหน้าของตำแหน่งตัวเองก่อน (ผู้ช่วยพยาบาล = บันทึกผู้ช่วยพยาบาล) */
const NOTE_TABS = ["บันทึกพยาบาล", "บันทึกผู้ช่วยพยาบาล"];
const TAB_ICON: Record<string, string> = { "งานวันนี้": "check", "ภาพรวม": "heart", "สมุดส่งเวร": "book", "นัดหมาย": "calendar", "งานดูแล": "list", "แรกรับ/ประเมิน": "files",
  [RECORDS.tmse.tab]: "brain", [RECORDS.lab.tab]: "flask", [RECORDS.xray.tab]: "xray", [RECORDS.adl.tab]: "walk", "บันทึกพยาบาล": "doc", "บันทึกผู้ช่วยพยาบาล": "user", "สัญญาณชีพ": "pulse", "ยาและการให้ยา": "pill",
  "แผล": "bandage", "ทีมฟื้นฟู": "walk", "เวชภัณฑ์": "box", [WEEK_TAB]: "star", "หัตถการ": "list", "ค่าใช้จ่าย": "receipt" };
const CLINICAL: Record<string, ClinicalTab> = { "แรกรับ/ประเมิน": "admission", "บันทึกพยาบาล": "nursing", "บันทึกผู้ช่วยพยาบาล": "aide", "ทีมฟื้นฟู": "physio", "เวชภัณฑ์": "supplies" };

/** ประวัติรายบุคคล: กดชื่อผู้รับบริการแล้วเห็นทุกอย่างในหน้าเดียว (พิมพ์เป็นเอกสารได้) */
/** initialTab = เปิดที่แท็บนี้ (เช่น "ทีมฟื้นฟู" จากหน้าตารางทีมฟื้นฟู) · startAdmission = เปิดแท็บแรกรับพร้อมฟอร์มบันทึกแรกรับ (ป้ายรอแรกรับ)
 *  taskAction = ปุ่มของงานวันนี้แต่ละงานในแท็บภาพรวม (KinApp ส่งมา เช่น "ส่งงาน") · ไม่ส่ง = แสดงสถานะอย่างเดียว */
export default function ResidentProfile({ id, onClose, initialTab, startAdmission, taskAction }: { id: string | null; onClose: () => void; initialTab?: string; startAdmission?: boolean; taskAction?: (taskId: string) => { label: string; run: () => void } | null }) {
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState(TABS[0]);
  /** เปิดฟอร์มบันทึกแรกรับทันทีเมื่อแท็บแรกรับโหลดเสร็จ */
  const [autoAdm, setAutoAdm] = useState(false);
  const startAdm = () => { setTab("แรกรับ/ประเมิน"); setAutoAdm(true); };
  const { toast } = useApp();
  const { c, reload } = useClinic(id);
  const { user } = useSession();
  // แท็บค่าใช้จ่าย: เฉพาะคนที่ดูใบแจ้งหนี้หรือสัญญาได้ (แคชเชียร์ ผู้จัดการ ผู้บริหาร)
  const canMoney = can(user, "billing") || can(user, "contracts");
  // ฝ่ายขาย/แคชเชียร์ (ไม่มีสิทธิ์ข้อมูลการดูแล): ข้อมูลพื้นฐาน + แท็บทีมฟื้นฟู (คอร์ส · ซื้อคอร์ส) + ค่าใช้จ่าย · server ไม่ส่งข้อมูลการดูแลให้อยู่แล้ว (8 ธ.ค. 2569)
  const lite = !seesCare(user);
  const groups = (lite ? [{ label: "ทีมฟื้นฟู", icon: "walk", hint: "คอร์สและบันทึกการฟื้นฟู", tabs: ["ทีมฟื้นฟู"] }, ...TAB_GROUPS.filter((g) => g.money)] : TAB_GROUPS).filter((g) => !g.money || canMoney);
  const branchInfo = useBranchInfo();
  const [doc, setDoc] = useState<null | "profile" | "referral">(null);
  const [packPic, setPackPic] = useState<{ id: string; title: string } | null>(null);
  const [ref, setRef] = useState({ to: "", reason: "", summary: "" });
  useEffect(() => {
    if (!id) return;
    setP(null); setErr(""); setTab(lite ? (initialTab === "ค่าใช้จ่าย" ? initialTab : "ทีมฟื้นฟู") : startAdmission ? "แรกรับ/ประเมิน" : initialTab && TABS.includes(initialTab) ? initialTab : TABS[0]); setAutoAdm(!!startAdmission);
    let live = true;
    fetchProfile(id).then(data => { if (live) setP(data); }).catch(e => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [id]);

  const reloadProfile = (rid: string) => {
    fetchProfile(rid).then(data => setP(prev => prev?.resident.id === rid ? data : prev))
      .catch(() => toast("บันทึกแล้ว แต่โหลดประวัติใหม่ไม่สำเร็จ กรุณาเปิดประวัติอีกครั้ง"));
  };
  const writable = !readOnlyRole(user?.role);
  const canHandover = writable && (can(user, "app.staff") || can(user, "residents"));
  const canVitals = canHandover || (writable && can(user, "health_logs"));
  /** บันทึกสุขภาพ + สัญญาณชีพจากงานประจำวัน เรียงเก่า→ใหม่ */
  const vitals = useMemo(() => {
    if (!p) return [];
    const h = p.health.map((r) => ({ at: String(r.at ?? ""), v: parseVitals(r.vital_signs as string, r.o2_sat as string, r.dtx as string), row: r, src: "บันทึกสุขภาพ" }));
    const d = p.daily.filter((r) => r.vital_signs && r.vital_signs !== "-").map((r) => ({ at: `${r.work_date} ${String(r.time ?? "00:00").slice(0, 5)}`, v: parseVitals(r.vital_signs as string), row: r, src: "งานประจำวัน" }));
    return [...h, ...d].filter((x) => Object.keys(x.v).length || (x.row.weight_height && x.row.weight_height !== "-")).sort((a, b) => a.at.localeCompare(b.at));
  }, [p]);
  const recent = vitals.filter(x => Object.keys(x.v).length).slice(-30);
  const series = (k: keyof Vitals, label: string, color: string): Series => ({ label, color, points: recent.filter((x) => x.v[k] !== undefined).map((x) => ({ x: thDate(x.at), y: x.v[k]! })) });
  const last = [...vitals].reverse().find(x => Object.keys(x.v).length > 0);
  const lastFlags = last ? evaluateVitals(last.v) : [];
  const r = p?.resident;
  const openAlerts = (p?.alerts ?? []).filter((a) => a.status === "open");
  const activeMeds = (p?.meds ?? []).filter((m) => !m.on_hold && (m.status ?? "ปกติ") === "ปกติ");
  // วันนี้ตามเวลาไทย (UTC+7) · toISOString ตรง ๆ เป็นเวลา UTC ทำให้ 00:00–06:59 ยังเป็นเมื่อวาน
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  /** ประวัติการเบิกยา: ยาในตะกร้าที่คงเหลือเปลี่ยน (จากประวัติการแก้ไข) + เบิกจากคลังยากลาง · เรียงใหม่→เก่า */
  const medHistory = useMemo(() => {
    if (!p) return [];
    const ago = (d: unknown) => { if (!d) return "-"; const n = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 864e5); return !Number.isFinite(n) ? "-" : n <= 0 ? "วันนี้" : `${n} วันก่อน`; };
    const fx = (v: unknown) => { const s = String(v ?? "").trim(); const n = Number(s); return s !== "" && Number.isFinite(n) ? n : null; };
    const moves = (p.medMoves ?? []).flatMap((m) => {
      const b = fx(m.b), s = fx(m.s), u = str(m.unit) === "-" ? "" : ` ${str(m.unit)}`;
      if (m.action === "create") return s === null ? [] : [{ ts: String(m.ts), row: [str(m.at), ago(m.day), str(m.name), "เพิ่มยาใหม่", `${num(s)}${u}`, `${num(s)}${u}`, str(m.by), "-", "-"] }];
      if (b === null || s === null || b === s) return [];
      const out = s < b;
      return [{ ts: String(m.ts), row: [str(m.at), ago(m.day), str(m.name), out ? "เบิกออก" : "เติมยา / ปรับยอด", `${out ? "−" : "+"}${num(Math.abs(b - s))}${u}`, `${num(b)} → ${num(s)}${u}`, str(m.by), "-", "-"] }];
    });
    const central = (p.stockMeds ?? []).map((m) => ({ ts: String(m.ts ?? ""), row: [str(m.at), ago(m.day), str(m.name), "เบิกจากคลังกลาง", `${num(m.qty)} ${str(m.unit)}`, "-", str(m.moved_by),
      [m.basket ? "เข้าตะกร้ายา" : "ใช้ครั้งคราว", str(m.note) === "-" ? "" : str(m.note)].filter(Boolean).join(" · "), !m.priced ? "ไม่คิดเงิน" : m.billed ? "เรียกเก็บแล้ว" : "ยังไม่เรียกเก็บ"] }));
    // ประวัติการเบิก = การเคลื่อนไหวของยา · "ไม่ได้ให้เพราะ…" ไม่ตัดคงเหลือ จึงไม่อยู่ที่นี่ (ดูที่บันทึกการให้ยา)
    const taken = (p.withdrawals ?? []).filter((m) => !m.skip_reason).map((m) => { const u = str(m.unit) === "-" ? "" : ` ${str(m.unit)}`;
      const v = m.void_reason ? `ยกเลิกแล้ว: ${str(m.void_reason)} · ${str(m.voided_by)} (คืนคงเหลือ)` : "";
      return { ts: String(m.ts ?? ""), row: [str(m.at), ago(m.day), str(m.name), v ? "เบิกออก · ยกเลิกแล้ว" : "เบิกออก", `${v ? "" : "−"}${num(m.qty)}${u}${v ? " (คืนแล้ว)" : ""}`, `${num(m.b)} → ${num(m.s)}${u}`, str(m.by),
        [v, m.meal ? `มื้อ${str(m.meal)}` : "", str(m.note) === "-" ? "" : str(m.note)].filter(Boolean).join(" · ") || "-", "-"] }; });
    return [...taken, ...moves, ...central].sort((a, b) => b.ts.localeCompare(a.ts)).map((x) => x.row);
  }, [p, today]);
  /** บันทึกการให้ยา: การเบิก (ให้ยา) ทุกครั้ง · ไม่ได้ให้พร้อมเหตุผล · ยกเลิกแล้ว */
  const mar = useMemo(() => (p?.withdrawals ?? []).map((m) => {
    const u = str(m.unit) === "-" ? "" : ` ${str(m.unit)}`;
    return [str(m.at), str(m.meal), str(m.name), m.skip_reason ? "-" : `${num(m.qty)}${u}`, str(m.by),
      m.void_reason ? `ยกเลิก (${str(m.void_reason)})` : m.skip_reason ? `ไม่ได้ให้: ${str(m.skip_reason)}` : "ให้แล้ว"];
  }), [p]);
  // งานดูแลวันนี้ (วันทำงานเปลี่ยนตอน 07:00 เหมือน KinApp) · เรียงตามเวลาของวัน เช้าสุดก่อน งานหลังเที่ยงคืนอยู่ท้าย
  const workDay = new Date(Date.now()).toISOString().slice(0, 10);
  const hmNow = new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16);
  const ordT = (t: string) => (/^\d{2}:\d{2}/.test(t) ? (+t.slice(0, 2) * 60 + +t.slice(3, 5) - 420 + 1440) % 1440 : 9999);
  const todayTasks = (p?.daily ?? []).filter((t) => String(t.work_date) === workDay).map((t) => ({ id: String(t.id), time: String(t.time ?? "").slice(0, 5), end: String(t.end_time ?? "").slice(0, 5), name: String(t.task_name ?? ""), who: str(t.done_by ?? t.assignee), shift: str(t.shift), status: String(t.status ?? "รอทำ"), sent: String(t.sent ?? "").slice(0, 5) }))
    .sort((a, b) => ordT(a.time) - ordT(b.time));
  const upAppts = (p?.appts ?? []).filter((a) => String(a.date ?? "") >= today).sort((a, b) => `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`));
  const nextAppt = (p?.appts ?? []).filter((a) => String(a.date ?? "") >= today).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  // ---------- แถบหัวข้อบนมือถือ ----------
  const [sheet, setSheet] = useState(false);
  useEffect(() => { setSheet(false); }, [id]);
  /** สัญญาณชีพ: จำนวนรายการที่ถึงรอบ/เลยกำหนด (รอบการวัดรายบุคคล) */
  const [vdN, setVdN] = useState(0);
  useEffect(() => {
    if (!id || lite) return;
    const load = () => fetchVitalDue({ id }).then((d) => setVdN(d.items[0] ? needOf(d.items[0]).length : 0)).catch(() => {});
    load(); window.addEventListener(VITAL_DUE_EVENT, load); return () => window.removeEventListener(VITAL_DUE_EVENT, load);
  }, [id]);
  /** ยา: ยามื้อนี้ (ตามเวลา) ที่ยังไม่มีบันทึกวันนี้ · เทียบชื่อยากับบันทึกการให้ยา (ให้แล้ว/ไม่ได้ให้ นับว่าบันทึกแล้ว) */
  const mealNow = mealByClock();
  const medLeft = activeMeds.filter((m) => (Array.isArray(m.meals) ? (m.meals as string[]) : String(m.meals ?? "").split(/,\s*/)).includes(mealNow)
    && !(p?.withdrawals ?? []).some((w) => w.day === today && !w.void_reason && w.name === m.drug_name && String(w.meal ?? "").split(", ").includes(mealNow))).length;
  const hoN = p?.handovers.length ?? 0;
  const noteHome = canNurseNote(user) ? NOTE_TABS[0] : NOTE_TABS[1];
  const mainTabs: [string, string, string][] = MOBILE_MAIN.map((m) => (m[0] === NOTE_TABS[0] ? [noteHome, m[1], m[2]] : m));
  /** แท็บนี้อยู่บนแถบหลักไหม (2 หน้าบันทึกนับเป็นปุ่ม "บันทึก") */
  const onMain = (t: string) => mainTabs.some(([m]) => m === t) || NOTE_TABS.includes(t);
  /** สถานะสั้นของหัวข้อในแผ่น "อื่น ๆ" */
  const statusOf = (t: string) => {
    const last = (kind: string) => c?.notes.find((n) => n.kind === kind)?.at;
    if (t === "แรกรับ/ประเมิน") { const n = admPartInfo(c?.admission ?? null, "nur"); return n ? `บันทึกแล้ว ${n.at.slice(0, 10)}` : "ยังไม่ได้บันทึก"; }
    if (t === "บันทึกผู้ช่วยพยาบาล") return last("aide") ? `ล่าสุด ${last("aide")}` : "";
    if (t === "ทีมฟื้นฟู") { const a = (c?.courses ?? []).filter((x) => x.status !== "ปิดคอร์ส" && x.used < x.total); return a.length ? `คอร์สเหลือ ${a.reduce((n, x) => n + (x.total - x.used), 0)} ครั้ง` : ""; }
    if (t === "เวชภัณฑ์") return c?.supplies[0] ? `เบิกล่าสุด ${c.supplies[0].at}` : "";
    if (t === "งานดูแล") return todayTasks.length ? `วันนี้ค้าง ${todayTasks.filter((x) => x.status === "รอทำ").length} งาน` : "";
    if (t === "นัดหมาย") return nextAppt ? `นัด ${thDate(String(nextAppt.date), false)} ${String(nextAppt.time ?? "").slice(0, 5)}` : "";
    if (t === "สมุดส่งเวร") return hoN ? `${hoN} เรื่อง` : "";
    return "";
  };
  /** ตัวเลขเรื่องค้างของหัวข้อ (สีแดง) · หมวด = ผลรวมของหัวข้อในหมวด */
  const countOf = (t: string) => t === "สัญญาณชีพ" ? vdN : t === "ยาและการให้ยา" ? medLeft : t === "งานวันนี้" ? todayTasks.filter((x) => x.status === "รอทำ").length : t === "สมุดส่งเวร" ? hoN : 0;
  const groupCount = (g: TabGroup) => g.tabs.reduce((n, t) => n + countOf(t), 0);
  const curGroup = groups.find((g) => g.tabs.includes(tab)) ?? groups[0];
  /** กดหมวด → หัวข้อแรกของหมวด (หมวดบันทึกการดูแล = หน้าบันทึกของตำแหน่งตัวเอง) */
  // กดหมวด: บันทึกการดูแล = หน้าบันทึกของตำแหน่งตัวเอง · ประวัติและผลตรวจ = หน้าผลตรวจแรก (ไม่เด้งเข้าแรกรับ · แรกรับกดที่หัวข้อย่อยเอง) · หมวดอื่น = แท็บแรก
  const openGroup = (g: TabGroup) => setTab(g.tabs.includes(noteHome) ? noteHome : g.tabs.find((t) => t !== ADM_TAB) ?? g.tabs[0]);
  // ออกจากแท็บแรกรับแล้ว = ยกเลิกการเปิดฟอร์มแรกรับอัตโนมัติที่ค้างอยู่ (กลับมาที่แท็บแรกรับจะไม่เด้งฟอร์มขึ้นเอง)
  useEffect(() => { if (tab !== ADM_TAB) setAutoAdm(false); }, [tab]);
  // ข้อมูลสำคัญสำหรับการดูแลจากสัญญา · แพ้ยา/แพ้อาหาร ขึ้นแถบแดงทุกแท็บ
  const ci = p?.careInfo ?? null;
  const txt = (v: unknown) => { const s = String(v ?? "").trim(); return s && s !== "-" ? s : ""; };
  const allergy = ci ? [isNoAllergy(txt(ci.drug_allergy)) ? "" : `แพ้ยา: ${txt(ci.drug_allergy)}`, isNoAllergy(txt(ci.food_allergy)) ? "" : `แพ้อาหาร: ${txt(ci.food_allergy)}`].filter(Boolean) : [];
  const phone = ci ? txt(ci.employer_phone).replace(/\D/g, "") : "";
  /** OPD: ข้อมูลจากตอนลงทะเบียน (ไม่มีสัญญา) */
  const fromOpd = ci?.src === "opd", ownPhone = ci ? txt(ci.phone) : "";
  /** การ์ดรับเข้าใหม่ (แท็บภาพรวม): คนที่เข้าทะเบียนตั้งแต่วันที่เปิดใช้ · หายเองเมื่อมีห้อง แรกรับแล้ว และมียาประจำครบ */
  const created = String(r?.created ?? "");
  const regMeds = ci ? txt(ci.regular_meds) : "";
  const hasRoom = !!txt(r?.room);
  type Step = { t: string; done: boolean; sub: string; keep: boolean; act?: () => void; label?: string; primary?: boolean };
  const intakeSteps: Step[] = r && c ? [
    { t: "เปิดสัญญา", done: p!.contracts.length > 0 || (!!ci && !fromOpd), sub: p!.contracts.length ? `สัญญา ${str(p!.contracts[0].contract_no)}` : ci && !fromOpd ? "มีข้อมูลจากสัญญาแล้ว" : "ยังไม่มีสัญญาในระบบ", keep: false },
    { t: "เข้าห้องและเตียง", done: hasRoom, sub: hasRoom ? `ห้อง ${str(r.room)}` : "หัวหน้าพยาบาลหรือผู้จัดการสาขาจัดห้องที่เมนูห้องพักและเตียง", keep: true },
    { t: "บันทึกแรกรับและตั้งรอบการวัด", done: nurDone(c.admission), sub: nurDone(c.admission) ? `โดย ${admPartInfo(c.admission, "nur")!.by} · ${admPartInfo(c.admission, "nur")!.at}` : "แรกรับพยาบาล: ประวัติ สัญญาณชีพ รอบการวัด คัดกรอง และอาหาร", keep: true, act: startAdm, label: "บันทึกแรกรับ", primary: true },
    { t: "ยาประจำตัว", done: activeMeds.length > 0 || !regMeds || /^ไม่มี/.test(regMeds), sub: activeMeds.length ? `ในแท็บยา ${activeMeds.length} รายการ` : regMeds && !/^ไม่มี/.test(regMeds) ? `สัญญาระบุ ${regMeds} · ยังไม่ได้เพิ่มในแท็บยา` : "สัญญาระบุว่าไม่มียาประจำ", keep: true, act: () => setTab("ยาและการให้ยา"), label: "เพิ่มยา" },
  ] : [];
  const intake = created >= INTAKE_SINCE && String(r?.status ?? "").startsWith("เข้าอยู่") && intakeSteps.some((s) => s.keep && !s.done) ? intakeSteps : null;

  return (
    <>
    <Modal open={!!id} wide title={r ? `ประวัติผู้รับบริการ · ${r.full_name}` : "ประวัติผู้รับบริการ"} onClose={onClose}
      footer={<>{!lite && <><button className="btn-soft" disabled={!p} onClick={() => setDoc("referral")}><Icon name="send" className="h-4 w-4" /> ใบส่งต่อ</button><button className="btn-soft" disabled={!p} onClick={() => setDoc("profile")}><Icon name="print" className="h-4 w-4" /> พิมพ์สรุปประวัติ</button></>}<button className="btn-primary" onClick={onClose}>ปิด</button></>}>
      {err && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{err}</p>}
      {!p && !err && <p className="py-10 text-center text-sm text-gold-500">กำลังโหลดประวัติ…</p>}
      {p && r && (
        <div className="space-y-5">
          <div className="pf-head-m md:hidden">
            <AvatarEdit kind="resident" id={id!} name={r.full_name} size={46} onDone={(m) => toast(m)} title={<span className="min-w-0">
              <b>{r.full_name}</b>
              <small>{[r.hn ? `HN ${r.hn}` : "", r.age ? `${r.age} ปี` : "", r.room ? `ห้อง ${r.room}` : ""].filter(Boolean).join(" · ") || "-"}</small>
              {!lite && str(r.chronic_diseases) !== "-" && <small className="pf-head-cd">{str(r.chronic_diseases)}</small>}
              {lite && p.contracts.length > 0 && <small>สัญญา {str(p.contracts[0].contract_no)} · {str(p.contracts[0].status)}</small>}
            </span>} />
            {r.status && <StatusBadge value={r.status} />}
          </div>
          <div className="profile-head max-md:!hidden">
            <AvatarEdit kind="resident" id={id!} name={r.full_name} size={72} onDone={(m) => toast(m)} title={<span className="min-w-0">
              <span className="block text-lg font-semibold text-gold-900">{r.full_name}</span>
              <span className="block text-sm text-gold-600">{r.hn ? `HN ${r.hn} · ` : ""}อายุ {r.age ?? "-"} ปี · ห้อง {r.room ?? "-"} · สาขา{r.branch_name ?? "-"}</span>
              {!lite && <span className="mt-1 block text-sm text-gold-700">โรคประจำตัว: {str(r.chronic_diseases)}</span>}
              {lite && p.contracts.length > 0 && <span className="mt-1 block text-sm text-gold-700">สัญญา {str(p.contracts[0].contract_no)} · {str(p.contracts[0].status)}</span>}
            </span>} />
            {r.status && <StatusBadge value={r.status} />}
          </div>
          {waitContract(String(r.status ?? "")) && <p role="status" className="pl-warn">{WAIT_CONTRACT_MSG}</p>}
          {allergy.length > 0 && <p role="alert" className="care-allergy"><Icon name="alert" className="h-5 w-5 shrink-0" /><span><b>ระวัง · {allergy.join(" · ")}</b><small>{fromOpd ? "ข้อมูลตอนลงทะเบียน OPD" : "ข้อมูลจากสัญญา"} · ตรวจก่อนให้ยาและอาหารทุกครั้ง</small></span></p>}

          {/* มือถือ: แถบ 5 หัวข้อหลัก (งานวันนี้ก่อน) + อื่น ๆ ติดหัวจอตอนเลื่อน · ตัวเลข = เรื่องค้าง · อื่น ๆ = แผ่นเลื่อนขึ้นจากล่าง (หัวข้อที่เหลือ จัดกลุ่ม พร้อมสถานะล่าสุด) */}
          {!lite && <nav className="pf-tabs print-hide md:hidden" aria-label="หัวข้อ">
            {mainTabs.map(([t, short, ic]) => {
              const n = t === "สัญญาณชีพ" ? vdN : t === "ยาและการให้ยา" ? medLeft : t === "งานวันนี้" ? todayTasks.filter((x) => x.status === "รอทำ").length : 0;
              const on = tab === t || (NOTE_TABS.includes(t) && NOTE_TABS.includes(tab));
              return <button key={t} type="button" aria-current={on ? "page" : undefined} className={on ? "is-on" : ""} onClick={() => { setTab(t); setSheet(false); }}>
                <Icon name={ic} className="h-[19px] w-[19px]" />{short}{n > 0 && <i className="pf-n">{n}</i>}</button>;
            })}
            <button type="button" aria-haspopup="dialog" aria-expanded={sheet} className={onMain(tab) ? "" : "is-on"} onClick={() => setSheet(true)}>
              <Icon name="grid" className="h-[19px] w-[19px]" />{onMain(tab) ? "ทั้งหมด" : tab.length > 10 ? `${tab.slice(0, 9)}…` : tab}{hoN > 0 && <i className="pf-n">{hoN}</i>}</button>
          </nav>}
          {sheet && <div className="pf-sheet md:hidden" role="dialog" aria-modal="true" aria-label="หัวข้ออื่น" onClick={(e) => { if (e.target === e.currentTarget) setSheet(false); }}>
            <div className="pf-sheet-in">
              <span className="pf-grab" aria-hidden />
              {groups.map((g) => {
                const rest = g.tabs.filter((t) => !onMain(t));
                return rest.length ? <div key={g.label}><p className="pf-gh">{g.label}</p><div className="pf-tiles">{rest.map((t) => (
                  <button key={t} type="button" className={tab === t ? "is-on" : ""} onClick={() => { setTab(t); setSheet(false); }}>
                    <Icon name={TAB_ICON[t] ?? "doc"} className="h-[22px] w-[22px]" /><span>{t}</span>{statusOf(t) && <small>{statusOf(t)}</small>}{countOf(t) > 0 && <i className="pf-n">{countOf(t)}</i>}</button>))}</div></div> : null;
              })}
              <button type="button" className="pf-close" onClick={() => setSheet(false)}>ปิด</button>
            </div>
          </div>}

          <nav className={`pf-nav print-hide ${lite ? "" : "max-md:!hidden"}`} aria-label="เลือกหัวข้อ">
            <div className="pf-cats" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}>{groups.map((g) => {
              const n = groupCount(g);
              return <button key={g.label} type="button" aria-pressed={g === curGroup} className={g === curGroup ? "is-on" : ""} onClick={() => openGroup(g)}>
                <Icon name={g.icon} className="h-[22px] w-[22px] shrink-0" /><span><b>{g.label}</b><small>{g.hint}</small></span>{n > 0 && <i className="pf-n">{n}</i>}</button>;
            })}</div>
            {curGroup.tabs.length > 1 && <div className="pf-subs" role="tablist" aria-label={curGroup.label}>{curGroup.tabs.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "is-on" : ""} onClick={() => setTab(t)} title={statusOf(t) || undefined}>
                <Icon name={TAB_ICON[t] ?? "doc"} className="h-4 w-4" />{t}{countOf(t) > 0 && <i className="pf-n">{countOf(t)}</i>}</button>))}</div>}
          </nav>

          {!lite && curGroup.tabs.includes("งานวันนี้") && <div className="print-hide mb-4 flex flex-wrap gap-2" role="group" aria-label="ทางลัดบันทึกการดูแล">
            {NOTE_TABS.map(t => <button key={t} type="button" className="btn-soft flex-auto sm:flex-none" onClick={() => setTab(t)}>
              <Icon name={TAB_ICON[t]} className="h-4 w-4" />{t}<Icon name="arrow" className="h-4 w-4" />
            </button>)}
          </div>}
          {NOTE_TABS.includes(tab) && <div className="pf-notesw print-hide md:hidden" role="group" aria-label="เลือกบันทึก">{NOTE_TABS.map((t) => (
            <button key={t} type="button" aria-pressed={tab === t} className={tab === t ? "is-on" : ""} onClick={() => setTab(t)}>{t}</button>))}</div>}
          {tab === "แผล" && id && <WoundLog residentId={id} />}
          {RECORD_TAB[tab] && id && !lite && <ResidentRecords residentId={id} kind={RECORD_TAB[tab]} />}
          {tab === "หัตถการ" && !lite && <ResidentProcedures key={r.id} residentId={r.id} branch={r.branch_name} canAdd={writable && canNurseNote(user)} />}
          {tab === WEEK_TAB && id && !lite && <WeekSummary residentId={id} />}
          {tab === "ค่าใช้จ่าย" && canMoney && <ResidentBilling name={r.full_name} hn={r.hn as string | null | undefined} />}
          {tab === "งานวันนี้" && (
            <div className="grid gap-4">
              <section className="profile-box">
                <h4>งานดูแลวันนี้ {todayTasks.length > 0 && <span className="text-xs font-normal text-gold-500">ค้าง {todayTasks.filter((t) => t.status === "รอทำ").length} จาก {todayTasks.length} งาน · เช้าสุดอยู่บน</span>}</h4>
                {todayTasks.length ? <ul className="rp-tasks">{todayTasks.map((t) => {
                  const done = t.status !== "รอทำ", late = !done && !!t.time && ordT(t.time) < ordT(hmNow);
                  const act = !done && taskAction ? taskAction(t.id) : null;
                  return (
                    <li key={t.id} className={done ? "is-done" : late ? "is-late" : ""}>
                      <span className="rp-t-time">{t.time || "–"}{t.end ? `–${t.end}` : ""}</span>
                      <span className="rp-t-main"><b>{t.name}</b><small>{done ? `${t.status}${t.sent ? ` ${t.sent} น.` : ""}${t.who && t.who !== "-" ? ` · ${t.who}` : ""}` : `${late ? "เลยเวลา · " : ""}${t.who && t.who !== "-" ? t.who : `ทีม${t.shift !== "-" ? t.shift : "เวร"}`}`}</small></span>
                      {act ? <button type="button" className={`${act.label === "ส่งงาน" ? "btn-primary" : "btn-soft"} !px-3 !py-1.5 text-sm`} onClick={act.run}>{act.label}</button>
                        : <span className={`rp-t-st ${done ? "is-ok" : late ? "is-bad" : ""}`}>{done ? "✓ เสร็จ" : late ? "เลยเวลา" : "รอทำ"}</span>}
                    </li>
                  );
                })}</ul> : <p className="text-sm text-gold-500">วันนี้ไม่มีงานดูแลของคนนี้</p>}
              </section>
              <section className="profile-box">
                <h4>นัดหมายวันนี้</h4>
                {upAppts.filter((a) => String(a.date) === today).length ? <ul className="rp-tasks">{upAppts.filter((a) => String(a.date) === today).map((a) => (
                  <li key={String(a.id)}><span className="rp-t-time">{String(a.time ?? "").slice(0, 5) || "–"}</span><span className="rp-t-main"><b>{str(a.purpose)}</b>{a.caregiver ? <small>{str(a.caregiver)}</small> : null}</span></li>))}</ul>
                  : <p className="text-sm text-gold-500">วันนี้ไม่มีนัดหมาย{upAppts[0] ? ` · นัดถัดไป ${thDate(upAppts[0].date, false)} ${String(upAppts[0].time ?? "").slice(0, 5)} ${str(upAppts[0].purpose)}` : ""}</p>}
              </section>
            </div>
          )}

          {tab === "ภาพรวม" && (
            <div className="grid gap-4 md:grid-cols-2">
              {intake && <section className="profile-box md:col-span-2 !border-sky-200 !bg-sky-50/60">
                <h4>รับเข้าใหม่ · เหลือ {intake.filter((s) => s.keep && !s.done).length} ขั้นตอน <span className="text-xs font-normal text-gold-500">เข้าทะเบียน {thDate(created, false)}</span></h4>
                <ul className="space-y-2">{intake.map((s) => (
                  <li key={s.t} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2 ${s.done ? "border-cream-200" : "border-sky-300"}`}>
                    <span className="min-w-0"><b className={`block text-sm ${s.done ? "text-gold-600" : "text-gold-900"}`}>{s.done ? "✓ " : ""}{s.t}</b><small className="block text-xs text-gold-500">{s.sub}</small></span>
                    {s.done ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">เสร็จ</span>
                      : s.act && <button type="button" className={s.primary ? "btn-primary !px-3 !py-1.5 text-sm" : "btn-soft !px-3 !py-1.5 text-sm"} onClick={s.act}>{s.label}</button>}
                  </li>
                ))}</ul>
              </section>}
              {ci && <section className="profile-box md:col-span-2">
                <h4>ข้อมูลสำคัญสำหรับการดูแล</h4>
                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs text-gold-500">แพ้ยา</dt><dd className={isNoAllergy(txt(ci.drug_allergy)) ? "text-gold-800" : "font-semibold text-red-700"}>{isNoAllergy(txt(ci.drug_allergy)) ? "ไม่มีประวัติแพ้ยา" : txt(ci.drug_allergy)}</dd></div>
                  <div><dt className="text-xs text-gold-500">แพ้อาหาร</dt><dd className={isNoAllergy(txt(ci.food_allergy)) ? "text-gold-800" : "font-semibold text-red-700"}>{fromOpd && !txt(ci.food_allergy) ? "ไม่ได้ระบุ" : isNoAllergy(txt(ci.food_allergy)) ? "ไม่มีประวัติแพ้อาหาร" : txt(ci.food_allergy)}</dd></div>
                  {fromOpd ? <div><dt className="text-xs text-gold-500">เบอร์โทรผู้รับบริการ</dt><dd>{ownPhone ? <a className="font-medium text-gold-900 underline underline-offset-2" href={`tel:${ownPhone.replace(/[^\d+]/g, "")}`}>{ownPhone}</a> : "-"}</dd></div> : <>
                  <div><dt className="text-xs text-gold-500">ยา / เวชภัณฑ์ที่ใช้ประจำ (แจ้งตอนเปิดสัญญา)</dt><dd className="text-gold-800">{txt(ci.regular_meds) || "ไม่มี"}</dd></div>
                  <div><dt className="text-xs text-gold-500">โรงพยาบาลตามสิทธิ์</dt><dd className="text-gold-800">{[txt(ci.hospital), txt(ci.hospital_alt) ? `สำรอง ${txt(ci.hospital_alt)}` : ""].filter(Boolean).join(" · ") || "-"}</dd></div></>}
                  <div className="sm:col-span-2"><dt className="text-xs text-gold-500">ผู้ติดต่อฉุกเฉิน</dt><dd className="text-gold-800">{txt(ci.employer_name) || "-"}{txt(ci.relationship) ? ` (${txt(ci.relationship)})` : ""}{phone ? <> · <a className="font-medium text-gold-900 underline underline-offset-2" href={`tel:${phone}`}>{phone.length === 10 ? `${phone.slice(0, 3)}-${phone.slice(3, 6)}-${phone.slice(6)}` : phone}</a></> : ""}</dd></div>
                </dl>
              </section>}
              <section className="profile-box">
                <h4>สัญญาณชีพล่าสุด</h4>
                {last ? <>
                  <p className="text-xs text-gold-500">{thDate(last.at)} · {last.src}</p>
                  <p className="mt-1.5 text-sm font-medium text-gold-900">{str(last.row.vital_signs)}{last.row.o2_sat ? ` · O2 ${last.row.o2_sat}` : ""}{last.row.dtx && last.row.dtx !== "-" ? ` · DTX ${last.row.dtx}` : ""}</p>
                  <div className="mt-2"><StatusBadge value={LEVEL_TH[levelOf(lastFlags)]} /></div>
                </> : <p className="text-sm text-gold-500">ยังไม่มีบันทึก</p>}
              </section>
              <section className="profile-box">
                <h4>แจ้งเตือนที่รอรับทราบ</h4>
                {openAlerts.length ? <ul className="space-y-1.5 text-sm">{openAlerts.map((a) => <li key={String(a.id)} className={a.level === "critical" ? "text-red-700" : "text-amber-800"}>• {str(a.summary)} <span className="text-xs text-gold-500">({thWhen(a.created_at)})</span></li>)}</ul> : <p className="text-sm text-emerald-700">ไม่มีแจ้งเตือนค้าง</p>}
              </section>
              <section className="profile-box">
                <h4>ยาที่ใช้อยู่ ({activeMeds.length} รายการ)</h4>
                {activeMeds.length ? <ul className="space-y-1 text-sm text-gold-800">{activeMeds.slice(0, 6).map((m) => <li key={String(m.id)}>• {str(m.drug_name)} <span className="text-xs text-gold-500">{str(m.meals)}</span></li>)}</ul> : <p className="text-sm text-gold-500">ไม่มีรายการยา</p>}
              </section>
              <section className="profile-box">
                <h4>นัดหมาย</h4>
                {upAppts.length ? <ul className="space-y-1.5 text-sm">{upAppts.slice(0, 4).map((a) => <li key={String(a.id)} className="text-gold-800"><b className={String(a.date) === today ? "text-gold-900" : "font-medium"}>{String(a.date) === today ? "วันนี้" : thDate(a.date, false)} {String(a.time ?? "").slice(0, 5)}</b> · {str(a.purpose)}{a.caregiver ? <span className="text-xs text-gold-500"> ({str(a.caregiver)})</span> : null}</li>)}</ul>
                  : <p className="text-sm text-gold-500">ไม่มีนัดหมาย</p>}
              </section>
              <section className="profile-box">
                <h4>ส่งเวรล่าสุด</h4>
                {p.handovers[0] ? <p className="text-sm text-gold-800">{str(p.handovers[0].detail)} <span className="text-xs text-gold-500">({str(p.handovers[0].written_by)})</span></p> : <p className="text-sm text-gold-500">ยังไม่มีบันทึกส่งเวร</p>}
              </section>
              {p.contracts.length > 0 && <section className="profile-box md:col-span-2">
                <h4>สัญญาและแผนดูแล</h4>
                {p.contracts.map((c) => <p key={String(c.id)} className="text-sm text-gold-800">สัญญา {str(c.contract_no)} · ผู้ว่าจ้าง {str(c.employer_name)} · {num(c.monthly_fee)} บาท/เดือน · {str(c.status)}</p>)}
                {p.plans.map((c) => <p key={String(c.id)} className="text-sm text-gold-800">แผน {str(c.plan_name)} · ญาติ {str(c.relative_phone)}</p>)}
              </section>}
            </div>
          )}

          {tab === "สัญญาณชีพ" && (
            <div className="space-y-4">
              <VitalPlanCard key={r.id} residentId={r.id}>
                {(plan, busy) => canVitals && plan.custom && user && (
                  <VitalsDialog open resident={r.full_name} residents={[r.full_name]} recorder={user.name} inlinePlan={plan} planBusy={busy}
                    onClose={() => {}} onSave={async row => {
                      await call("/api/data/health", { op: "upsert", residentId: r.id, items: [{ id: newId(), data: row }] });
                      refreshData("health"); notifyVitalsSaved(); reloadProfile(r.id);
                    }} />
                )}
              </VitalPlanCard>
              {!vitals.length && <p className="rounded-xl bg-cream-50 px-4 py-6 text-center text-sm text-gold-500">ยังไม่มีบันทึกสัญญาณชีพ</p>}
              {vitals.length > 0 && <>
                {recent.length > 0 && <>
                <p className="text-xs text-gold-500">แสดง {recent.length} ครั้งล่าสุด · เส้นประสีแดง = เกณฑ์ผิดปกติ</p>
                <div className="grid gap-4 lg:grid-cols-2">
                  <MiniChart title="ความดันโลหิต" unit="mmHg" series={[series("sys", "ตัวบน", "#8b6e3e"), series("dia", "ตัวล่าง", "#c9a96a")].filter((s) => s.points.length)} lines={[{ y: 180, label: "ตัวบน ≥180", tone: "critical" }, { y: 90, label: "ตัวบน <90", tone: "critical" }]} />
                  <MiniChart title="ชีพจร" unit="ครั้ง/นาที" series={[series("pr", "PR", "#8b6e3e")].filter((s) => s.points.length)} lines={limitLines("pr")} />
                  <MiniChart title="ออกซิเจนในเลือด" unit="%" series={[series("o2", "O2 Sat", "#3f7a5c")].filter((s) => s.points.length)} lines={limitLines("o2")} />
                  <MiniChart title="อุณหภูมิ" unit="°C" series={[series("bt", "BT", "#b4643a")].filter((s) => s.points.length)} lines={limitLines("bt")} />
                  <MiniChart title="น้ำตาลปลายนิ้ว" unit="mg/dL" series={[series("dtx", "DTX", "#6b5a9a")].filter((s) => s.points.length)} lines={limitLines("dtx")} />
                </div>
                </>}
                <DataTable search={false} badgeCols={[5]} columns={["วันเวลา", "สัญญาณชีพ", "O2 Sat", "DTX", "น้ำหนัก / ส่วนสูง", "ผลประเมิน", "หมายเหตุ", "ผู้บันทึก"]}
                  rows={[...vitals].reverse().map((x) => [thDate(x.at), str(x.row.vital_signs), str(x.row.o2_sat), str(x.row.dtx), str(x.row.weight_height), Object.keys(x.v).length ? LEVEL_TH[levelOf(evaluateVitals(x.v))] : "-", str(x.row.note), str(x.row.recorded_by ?? x.row.assignee)])} />
              </>}
            </div>
          )}

          {tab === "ยาและการให้ยา" && (
            <div className="space-y-5">
              <div><h4 className="profile-sub">รายการยาประจำตัว</h4>
                <DataTable search={false} columns={["ชื่อยา", "ข้อบ่งใช้", "ขนาด", "มื้อ", "คงเหลือ", "สถานะ"]} empty="ไม่มีรายการยา"
                  rows={p.meds.map((m) => [`${str(m.drug_name)}${m.source === "คลังศูนย์" ? " · [คลังศูนย์]" : " · [ญาตินำมา]"}`, str(m.indication), m.meal_plan ? "แยกตามมื้อ" : `${num(m.dose)} ${str(m.unit)}`, m.meal_plan ? planText(m.meal_plan as MealPlan, str(m.unit)) : str(m.meals), `${num(m.stock)} ${str(m.unit)}`, m.on_hold ? "งดชั่วคราว" : str(m.status ?? "ปกติ")])} /></div>
              <div><h4 className="profile-sub !mb-0.5">ประวัติการเบิกยา</h4>
                <p className="mb-2 text-xs text-gold-500">เบิกยาจากตะกร้ายาของผู้รับบริการ (ให้ยาใน KinApp หรือเมนูเบิกยาใน KINmed) · เติมยา · เพิ่มยาใหม่ · เบิกจากคลังยากลาง · ใหม่สุดอยู่บน</p>
                <DataTable search={false} columns={["วันเวลา", "ผ่านมา", "ชื่อยา", "รายการ", "จำนวน", "คงเหลือ", "ผู้ทำรายการ", "หมายเหตุ", "สถานะเงิน"]} empty="ยังไม่มีประวัติการเบิกยา" minor={[1, 7]}
                  render={(_, col, v) => col === 3 ? <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${v.startsWith("เบิกออก") ? "bg-amber-50 text-amber-800" : v.startsWith("เบิกจากคลัง") ? "bg-sky-50 text-sky-800" : "bg-emerald-50 text-emerald-800"}`}>{v}</span> : undefined}
                  rows={medHistory} /></div>
              <div><h4 className="profile-sub">บันทึกการให้ยา (MAR)</h4>
                <p className="mb-2 text-xs text-gold-500">ให้ยาจาก KinApp แท็บให้ยา หรือ KINmed เมนูเบิกยา · ไม่ได้ให้ขึ้นพร้อมเหตุผล · ใหม่สุดอยู่บน</p>
                <DataTable search={false} columns={["วันเวลา", "มื้อ", "ยา", "จำนวน", "ผู้ให้ยา", "สถานะ"]} empty="ยังไม่มีบันทึกการให้ยา"
                  rows={mar} /></div>
              {p.packs.length > 0 && <details className="rounded-xl border border-cream-300 bg-white px-3 py-2"><summary className="cursor-pointer text-sm text-gold-700">ซองยาระบบเดิม (จัดซอง · ตรวจ QA) {p.packs.length} ซอง</summary>
                <div className="mt-2"><DataTable search={false} badgeCols={[6]} columns={["วันที่", "มื้อ", "รายการยา", "จัดโดย", "ตรวจ QA", "ผู้ให้ยา / เวลา", "สถานะ"]} empty="-"
                  actions={[{ label: "ดูรูปซอง", onClick: (i) => setPackPic({ id: String(p.packs[i].id), title: `รูปซองยา · มื้อ${str(p.packs[i].meal)} · ${thDate(p.packs[i].date as string, false)}` }) }]}
                  rows={p.packs.map((k) => [thDate(k.date, false), str(k.meal), str(k.items), str(k.packed_by), str(k.checked_by), k.given ? `${str(k.given_by)} · ${thDate(k.given_at)}` : "-", k.given ? "ให้ยาแล้ว" : k.qa_status === "ตรวจผ่าน" ? "ยังไม่ให้" : str(k.qa_status)])} /></div></details>}
            </div>
          )}

          {tab === "นัดหมาย" && (
            <div className="space-y-5">
              <div><h4 className="profile-sub">นัดหมายที่จะถึง</h4>
                <DataTable search={false} columns={["วันที่", "เวลา", "วัตถุประสงค์", "ผู้ดูแล"]} empty="ไม่มีนัดหมายที่จะถึง"
                  rows={upAppts.map((a) => [String(a.date) === today ? "วันนี้" : thDate(a.date, false), String(a.time ?? "-").slice(0, 5), str(a.purpose), str(a.caregiver)])} /></div>
              {p.appts.some((a) => String(a.date ?? "") < today) && <div><h4 className="profile-sub">นัดหมายที่ผ่านมา</h4>
                <DataTable search={false} columns={["วันที่", "เวลา", "วัตถุประสงค์", "ผู้ดูแล"]} empty="-"
                  rows={p.appts.filter((a) => String(a.date ?? "") < today).sort((a, b) => String(b.date).localeCompare(String(a.date))).map((a) => [thDate(a.date, false), String(a.time ?? "-").slice(0, 5), str(a.purpose), str(a.caregiver)])} /></div>}
            </div>
          )}

          {tab === "งานดูแล" && (
            <div className="space-y-5">
              <div><h4 className="profile-sub">งานดูแลย้อนหลัง</h4>
                <DataTable search={false} columns={["วันที่", "เวลา", "งาน", "ผู้รับผิดชอบ", "กะ", "สถานะ"]} empty="ไม่มีงานดูแล"
                  rows={[...p.daily.map((t) => [thDate(t.work_date, false), String(t.time ?? "-").slice(0, 5), str(t.task_name), str(t.assignee), str(t.shift), str(t.status)]),
                    ...p.tasks.map((t) => [thDate(t.date, false), String(t.time ?? "-").slice(0, 5), str(t.task_name), str(t.performed_by), str(t.category), str(t.status)])]} /></div>
            </div>
          )}

          {CLINICAL[tab] && id && <ClinicalPanel id={id} tab={CLINICAL[tab]} c={c} reload={reload} name={r.full_name} autoEdit={autoAdm && tab === "แรกรับ/ประเมิน"} onAutoDone={() => setAutoAdm(false)} onAide={() => setTab(NOTE_TABS[1])}
            needIntake={!!c && !nurDone(c.admission) && created >= INTAKE_SINCE && String(r.status ?? "").startsWith("เข้าอยู่")} onIntake={startAdm} />}

          {tab === "สมุดส่งเวร" && canHandover && <HandoverEntry key={r.id} residentId={r.id} onSaved={() => reloadProfile(r.id)} />}
          {tab === "สมุดส่งเวร" && (
            <DataTable search={false} columns={["หัวข้อ", "รายละเอียด", "ผู้เขียน", "เวลา"]} empty="ไม่มีบันทึกส่งเวร"
              rows={p.handovers.map((h) => [str(h.topic_type), str(h.detail), str(h.written_by), str(h.written_at)])} />
          )}
        </div>
      )}
      {p && r && (() => {
        const adm = c?.admission?.data ?? {};
        const vit = [...vitals].reverse().slice(0, 5).map((x) => [thDate(x.at), str(x.row.vital_signs), str(x.row.o2_sat), str(x.row.dtx), str(x.row.recorded_by ?? x.row.done_by ?? x.src)]);
        // พิมพ์สรุปประวัติ: การให้ยาล่าสุด 6 รายการ (ระบบใหม่) ต่อด้วยซองยาระบบเดิม
        const marPrint = [...(p.withdrawals ?? []).filter((m) => !m.void_reason).slice(0, 6).map((m) => [str(m.at).slice(0, 10), str(m.meal), str(m.name), m.skip_reason ? `ไม่ได้ให้: ${str(m.skip_reason)}` : `${str(m.by)} ${str(m.at).slice(11)}`]),
          ...p.packs.slice(0, 6).map((k) => [thDate(k.date, false), str(k.meal), str(k.items), k.given ? `${str(k.given_by)} ${thDate(k.given_at)}` : "รอให้ยา"])].slice(0, 6);
        const nn = (c?.notes ?? []).filter((n) => n.kind === "nurse").slice(0, 5).map((n) => [n.at, `${n.title ? `${n.title} · ` : ""}${n.body ?? ""}`, n.author ?? "-"]);
        const probs = (c?.notes ?? []).filter((n) => n.kind === "problem" && n.status !== "Resolved").map((n) => `${n.title}${n.body ? ` · ${n.body}` : ""}`);
        const contact = adm.emergency_name ? `${adm.emergency_name}${adm.emergency_relation ? ` (${adm.emergency_relation})` : ""}${adm.emergency_phone ? ` ${adm.emergency_phone}` : ""}` : p.contracts[0] ? `${str(p.contracts[0].employer_name)}${p.contracts[0].employer_phone ? ` ${str(p.contracts[0].employer_phone)}` : ""}` : undefined;
        const admItems = ADMISSION_FIELDS.filter((f) => ["diagnosis", "allergy_drug", "mobility", "fall_risk", "diet_type", "diet_note", "devices"].includes(f.key) && adm[f.key]).map((f) => [f.label, adm[f.key]] as [string, string]);
        const lastText = last ? `${thDate(last.at)} · ${str(last.row.vital_signs)}${last.row.o2_sat ? ` · O₂ ${last.row.o2_sat}` : ""}${last.row.dtx && last.row.dtx !== "-" ? ` · DTX ${last.row.dtx}` : ""}` : undefined;
        const meds = activeMeds.map((m) => m.meal_plan ? str(m.drug_name) + " · " + planText(m.meal_plan as MealPlan, str(m.unit)) : `${str(m.drug_name)} ${num(m.dose)} ${str(m.unit)} · ${str(m.meals)}`);
        const hn = String((r as Record<string, unknown>).hn ?? "") || undefined;
        return <>
          <PrintModal open={doc === "profile"} title="สรุปประวัติการดูแล" onClose={() => setDoc(null)}>
            <ProfileDoc name={r.full_name} hn={hn} age={r.age ? String(r.age) : undefined} room={r.room ?? undefined} branch={branchInfo(r.branch_name ?? "")} chronic={r.chronic_diseases ?? undefined}
              contact={contact} admission={admItems} vitals={vit} mar={marPrint} notes={nn} problems={probs} by={user?.name} />
          </PrintModal>
          <PrintModal open={doc === "referral"} title="ใบส่งต่อผู้รับบริการ" onClose={() => setDoc(null)}>
            <div className="mb-4 grid w-full max-w-[794px] gap-3 rounded-xl bg-white p-4 print-hide sm:grid-cols-2">
              <Field label="ส่งต่อไปยัง"><input value={ref.to} onChange={(e) => setRef({ ...ref, to: e.target.value })} placeholder="เช่น ห้องฉุกเฉิน รพ.ศิริราช" /></Field>
              <Field label="เหตุผลการส่งต่อ"><input value={ref.reason} onChange={(e) => setRef({ ...ref, reason: e.target.value })} placeholder="เช่น ไข้สูง 39.2 °C หายใจเหนื่อย" /></Field>
              <Field label="สรุปอาการและการดูแลที่ผ่านมา" className="sm:col-span-2"><textarea rows={2} value={ref.summary} onChange={(e) => setRef({ ...ref, summary: e.target.value })} /></Field>
            </div>
            <ReferralDoc name={r.full_name} hn={hn} age={r.age ? String(r.age) : undefined} branch={branchInfo(r.branch_name ?? "")} to={ref.to || "................................................"}
              reason={ref.reason || "-"} chronic={r.chronic_diseases ?? undefined} allergy={[adm.allergy_drug, adm.allergy_food].filter(Boolean).join(" · ") || undefined}
              diagnosis={adm.diagnosis} vitals={lastText} meds={meds} devices={adm.devices} summary={ref.summary || undefined} by={user?.name} />
          </PrintModal>
        </>;
      })()}
    </Modal>
    <MedPhotoModal open={!!packPic} title={packPic?.title ?? ""} items={packPic ? [{ kind: "pack", id: packPic.id, title: "รูปซองยาที่จัดเสร็จ" }] : []} onClose={() => setPackPic(null)} />
    </>
  );
}

function HandoverEntry({ residentId, onSaved }: { residentId: string; onSaved: () => void }) {
  const { toast } = useApp();
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState(HANDOVER_TYPES[0]);
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!detail.trim() || busy) return;
    setBusy(true);
    try {
      await clinic({ op: "handover_add", residentId, topic, detail });
      setDetail(""); setOpen(false); refreshData("staff-handover"); onSaved();
      toast("บันทึกส่งเวรแล้ว");
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };
  if (!open) return <button type="button" className="btn-primary" onClick={() => setOpen(true)}>+ เขียนส่งเวรใหม่</button>;
  return <fieldset className="profile-box space-y-3" disabled={busy}>
    <Field label="ประเภทเรื่องที่ส่ง"><select value={topic} onChange={e => setTopic(e.target.value)}>
      {HANDOVER_TYPES.map(t => <option key={t}>{t}</option>)}
    </select></Field>
    <Field label="รายละเอียดส่งเวร" required><textarea rows={4} maxLength={4000} value={detail} onChange={e => setDetail(e.target.value)} /></Field>
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="btn-soft" onClick={() => { setOpen(false); setDetail(""); }}>ยกเลิก</button>
      <button type="button" className="btn-primary" disabled={busy || !detail.trim()} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกส่งเวร"}</button>
    </div>
  </fieldset>;
}
