"use client";
import { usePushRefresh } from "@/lib/pushRefresh";
import { usePhysioOverdue } from "./usePhysioOverdue";
import { fromText } from "@/components/Toaster";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { usePoll } from "@/lib/autoRefresh";
import { Modal } from "../ui";
import Icon from "../Icon";
import { useApp } from "@/lib/app";
import { discOf, evalDiscOf, isTherapist, toDisc, type Disc, type SessionUser } from "@/lib/roles";
import RehabTeam from "./RehabTeam";
import { nextDue } from "@/lib/rehabEval";
import PhysioRecordModal, { RecordTarget } from "./PhysioRecord";
import PhysioTeam from "./PhysioTeam";
import PhysioTap, { caseTarget } from "./PhysioTap";
import { useSession } from "@/lib/session";
import { can } from "@/lib/perms";
import { hm, toMin } from "./PhysioFields";
import { addDays, sheetSessionLabel, minOn, placeOn, courseMinutes, courseExpired, courseLifeText, inCase, timeOn, whoOn, trackRows, TRACK_TEXT, type PhysioBlock, type TrackRow } from "@/lib/physio";
import { addMonth, DAY_FULL, DAY_TH, dayLabel, dowOf, monthCells, monthLabel, projectDates, WEEK, leftOf, recorded, loadOf, onDate, PAY_TEXT, payOf, PhysioBoard, PhysioCase, PhysioHistory, PhysioVisit, photoUrl, schedOf, vitalsText, weekDates } from "@/lib/physio";

export type PhysioView = "ptoday" | "pweek" | "pcases";
/** งานทั่วไปของวันนี้ที่กดส่งได้จากหน้านี้ (ข้อมูลและหน้าต่างส่งงานอยู่ที่ StaffApp) */
type TaskAct = { done: boolean; late: boolean; open: () => void; send?: () => void };
const short = (n: string) => n.replace(/^(คุณ|นาย|นางสาว|นาง)\s*/, "");

/**
 * KinApp ของนักบำบัด: วันนี้ (คิวตามเวลา) · ตารางสัปดาห์ · เคสของฉัน
 *  แท็บผู้รับบริการ: กดบันทึกการฟื้นฟูได้เลย ไม่ต้องเช็คอิน (22 ธ.ค. 2569)
 *  แท็บวันนี้ / ตาราง: กดบันทึกการฟื้นฟูได้เลยเช่นกัน (รูปงานไม่บังคับ · ตัดคอร์ส 1 ครั้ง) · เช็คอินเก่าที่ค้างอยู่ยังเขียนบันทึกต่อได้
 *  ข้อมูลจาก /api/clinic?op=physio_board (สาขาตัวเอง) · onCount = จำนวนเคสวันนี้ที่ยังไม่ได้บันทึก (ตัวเลขบนเมนูล่าง)
 */
export default function PhysioKin({ view, user, onCount, onResident, taskOf, otherTasks, otherN = 0, watch }: {
  /** ผู้บริหารดูมุมมองของนักบำบัดคนนี้ (user = คนที่ถูกดู): ใช้ข้อมูลที่ส่งมา ไม่ดึงเอง · บันทึกแทนได้เมื่อมีสิทธิ์ · ไม่มีปุ่มแก้ หรือขอคนแทน */ watch?: { board: PhysioBoard; reload: () => void; /** ยังไม่เลือกคน = เห็นนัดของทั้งทีมในสาขา */ team?: boolean };
  view: PhysioView; user: SessionUser; onCount: (n: number) => void;
  /** เปิดหน้าประวัติผู้รับบริการ (tab = แท็บที่เปิด เช่น "ทีมฟื้นฟู") */ onResident?: (id: string, tab?: string) => void;
  /** งานทั่วไป (รหัสงาน) → ส่งงานได้จากรายการวันนี้ */ taskOf?: (id: string) => TaskAct | null;
  /** จำนวนงานทั่วไปของฉันที่ยังไม่ได้ส่ง (รวมกับนัด = ตัวเลขบนตัวกรอง งานของฉัน ตรงกับเมนูล่าง) */ otherN?: number;
  /** ส่วนใต้นัดของฉัน: งานอื่นที่ไม่ได้อยู่ในรายการ (shown = รหัสงานที่แสดงไปแล้ว) */ otherTasks?: (shown: Set<string>) => ReactNode }) {
  const { toast, confirm } = useApp();
  const [own, setD] = useState<PhysioBoard | null>(null);
  const ro = !!watch, d = watch?.board ?? own;
  /** คนที่เข้าระบบจริง (ตอนผู้บริหารดูมุมมองของนักบำบัด user = คนที่ถูกดู) · canRec = กดบันทึกจากหน้านี้ได้ */
  const { user: signed } = useSession();
  const me = ro ? signed : user, canRec = !ro || can(signed, "physio.record");
  const [recT, setRecT] = useState<RecordTarget | null>(null);
  const [busy, setBusy] = useState(false);
  /** นัดสีฟ้าจากชีตที่แตะอยู่ (เปิดแบบบันทึกต่อทันที) · tick = บอกตารางทั้งทีมให้ดึงใหม่ */
  const [linkB, setLinkB] = useState<PhysioBlock | null>(null);
  const [tick, setTick] = useState(0);
  /** หน้าต่างขอคนแทน */
  const [ask, setAsk] = useState<{ c: PhysioCase; date: string; reason: string } | null>(null);
  /** การฟื้นฟูของเคสนี้: บันทึกทุกคอร์สของผู้รับบริการคนนี้ ทุกวิชาชีพ + แบบประเมินรายเดือน · start = เปิดที่สาขานี้ · evals = มาจากแถบแบบประเมิน */
  const [hist, setHist] = useState<{ c: PhysioCase; items: PhysioHistory[] | null; start?: Disc; evals?: boolean } | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  /** แท็บตาราง: เปิดที่ทั้งทีม (ตารางเดียวกับหัวหน้า ดูอย่างเดียว) · ของฉัน สัปดาห์ / เดือน · วันที่เลือกในปฏิทิน · รายละเอียดนัด */
  const [cal, setCal] = useState<"week" | "month" | "team">("team");
  const [ym, setYm] = useState(() => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 7));
  const [pick, setPick] = useState("");
  /** แท็บวันนี้: ค้นหา (ชื่อ ห้อง HN คอร์ส นักบำบัด) · ช่วงวันที่ · นัดของฉัน / ทั้งทีม */
  const [fq, setFq] = useState("");
  const [rng, setRng] = useState<"today" | "tomorrow" | "7d" | "custom">("today");
  const [rf, setRf] = useState(""), [rt, setRt] = useState("");
  /** ตัวกรอง ทั้งหมด / งานของฉัน / งานของทีม · ยังไม่เลือก = วันนี้เห็นทั้งหมด ช่วงวันอื่นเห็นของฉัน */
  const [whoSel, setWhoSel] = useState<"all" | "me" | "team" | null>(null);
  /** แท็บผู้รับบริการ: ค้นหา */
  const [rq, setRq] = useState("");
  /** กรองตามห้อง (ปุ่มเตียง · ใช้ร่วมกันทั้งแท็บวันนี้และผู้รับบริการ) · "" = ทุกห้อง · "-" = ยังไม่มีห้อง */
  const [room, setRoom] = useState("");
  const [roomOpen, setRoomOpen] = useState(false);
  const [appt, setAppt] = useState<{ c: PhysioCase; date: string; n: number; doneAt?: string } | null>(null);
  const load = useCallback(() => {
    if (ro) return void watch?.reload();
    fetch("/api/clinic?op=physio_board", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((x) => x && setD(x)).catch(() => {});
  }, [ro, watch?.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  // ได้แจ้งเตือนเรื่องกายภาพ (ได้เคส เปลี่ยนนัด ทำแทน ยกเลิก) = ดึงใหม่ทันที ไม่ต้องรอรอบ 1 นาที · ดูมุมมองของคนอื่น = หน้าที่ส่งข้อมูลมาดึงเอง
  usePushRefresh((t) => t.startsWith("physio"), load);
  usePoll(() => { if (!ro) load(); }, 60_000, [load]);

  const cases = d?.cases ?? [];
  // เคสที่ฉันอยู่ในทีม (หลัก / ประจำบางวัน / ทำแทน) · คิวและปฏิทิน = เฉพาะนัดที่ฉันเป็นคนทำ
  const mine = cases.filter((c) => inCase(c, user.id));
  const myDay = (c: PhysioCase, date: string) => whoOn(c, date)?.id === user.id;
  const dow = d?.date ? dowOf(d.date) : new Date().getDay();
  const done = new Map((d?.today ?? []).filter((x) => x.course_id).map((x) => [x.course_id!, x]));
  const tIso = d?.date ?? new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const overdue = usePhysioOverdue();
  const lateCase = (c: PhysioCase, date: string) => overdue(date, toMin(timeOn(c, date)) + minOn(c, date));
  const alreadyRecorded = (c: PhysioCase, date: string) => date === tIso ? done.has(c.id) : d?.log?.some((r) => r.course_id === c.id && r.date === date);
  // นัดวันนี้ (ทุกสัปดาห์ หรือเลือกวันเอง)
  const queue = mine.filter((c) => onDate(schedOf(c), tIso) && myDay(c, tIso)).sort((a, b) => timeOn(a, tIso).localeCompare(timeOn(b, tIso)));
  const pending = queue.filter((c) => !done.has(c.id)).length;
  useEffect(() => { onCount(pending); }, [pending, onCount]);
  const monthN = d?.month.find((m) => m.author === user.name)?.n ?? 0;
  /** เช็คอินของฉันที่ยังไม่ได้บันทึก (กำลังทำ) */
  const visitOf = (c: PhysioCase) => (d?.visits ?? []).find((v) => v.course_id === c.id && v.therapist_id === user.id);
  /** คนอื่นในทีมเช็คอินเคสนี้ไว้แล้ว (กำลังทำ) · เคสเป็นงานของทีม ใครก็ทำได้ แต่ไม่ทำซ้อนกัน */
  const busyOf = (c: PhysioCase) => (d?.visits ?? []).find((v) => v.course_id === c.id && v.therapist_id !== user.id);
  /** งานของทีม: คอร์สที่ยังเหลือครั้ง (หรือทำแล้ววันนี้) ที่ไม่ได้อยู่ในนัดของฉันวันนี้ · นัดของคนอื่นวันนี้ขึ้นก่อน */
  const teamOf = (skip: Set<string>) => cases.filter((c) => !skip.has(c.id) && (leftOf(c) > 0 || done.has(c.id)))
    .sort((a, b) => Number(done.has(a.id)) - Number(done.has(b.id)) || Number(onDate(schedOf(b), tIso)) - Number(onDate(schedOf(a), tIso)) || timeOn(a, tIso).localeCompare(timeOn(b, tIso)) || a.resident_name.localeCompare(b.resident_name, "th"));
  const post = async (body: object) => {
    const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const x = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(x.error || "บันทึกไม่สำเร็จ");
    return x;
  };
  /** บัญชีทดลอง (@kin.test): มีปุ่มใช้รูปทดสอบ (คอมที่ไม่มีกล้อง) · อัปโหลดไฟล์ไม่ได้ทุกบัญชี · บัญชีจริงต้องถ่ายจากกล้องเท่านั้น */
  const testMode = /@kin\.test$/i.test(me?.email ?? "");
  /** ข้อผิดพลาดจากระบบ = แจ้งแบบเตือน (ไม่ใช่สีเขียวเหมือนทำสำเร็จ) */
  const fail = (e: unknown) => toast({ ...fromText(e instanceof Error ? e.message : String(e)), type: "warn" });
  const cancelIn = (c: PhysioCase, v: PhysioVisit) => confirm({
    title: "ยกเลิกครั้งนี้", danger: true, okLabel: "ยกเลิกครั้งนี้",
    message: `ยกเลิกครั้งที่เริ่ม ${v.at} น. ของ ${c.resident_name}? รูปที่ถ่ายตอนเริ่มจะถูกลบ · ยังไม่ตัดคอร์ส และกดบันทึกการฟื้นฟูใหม่ได้`,
    onOk: async () => { try { await post({ op: "physio_checkin_cancel", visitId: v.id }); toast("ยกเลิกครั้งนี้แล้ว"); load(); } catch (e) { fail(e); } },
  });
  const openHist = async (c: PhysioCase, to: { start?: Disc; evals?: boolean } = {}) => {
    setHist({ c, items: null, ...to });
    const x = await fetch(`/api/clinic?op=physio_history&course=${encodeURIComponent(c.id)}&resident=1`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    setHist({ c, items: x?.items ?? [], ...to });
  };
  /** ดูสิ่งที่เพิ่งบันทึก: เปิดที่สาขาของคนที่บันทึกครั้งล่าสุด (อาจเป็นเพื่อนร่วมทีมคนละวิชาชีพ) */
  const openLast = (c: PhysioCase) => openHist(c, { start: c.recent[0] ? toDisc(c.recent[0].disc) : undefined });

  /** เปิดฟอร์มบันทึก · v = เช็คอินไว้แล้ว · ไม่มี = บันทึกได้เลย (นาทีเติมตามแผน แก้ได้) · ค่าเริ่มต้นจากครั้งก่อน */
  const open = (c: PhysioCase, v?: PhysioVisit, date?: string) => setRecT(caseTarget(c, tIso, me, d?.therapists ?? [], v, undefined, date));
  /** มีคนกำลังทำเคสนี้อยู่ (ดูมุมมองของคนอื่น = เช็คอินของคนที่ถูกดูก็นับ เขียนต่อแทนกันไม่ได้) */
  const liveBy = (c: PhysioCase) => (ro ? (d?.visits ?? []).find((v) => v.course_id === c.id && v.therapist_id !== me?.id) : busyOf(c));
  /** แตะนัดในตาราง: นัดของวันนี้ที่ยังไม่ทำ = เปิดแบบบันทึกทันที · นอกนั้น (วันอื่น ทำแล้ว มีคนทำอยู่ คอร์สหมดอายุ) = รายละเอียดนัด */
  const tapAppt = (x: { c: PhysioCase; date: string; n: number; doneAt?: string }) => {
    const { c } = x;
    if (canRec && x.date === tIso && !x.doneAt && !done.has(c.id) && !liveBy(c) && !courseExpired(c) && leftOf(c) > 0) open(c, ro ? undefined : visitOf(c)); else setAppt(x);
  };

  /** ขอคนแทน: นัดของฉันที่ทำไม่ได้ (ป่วย ลา ติดงาน) → แจ้งผู้จัดการ/ฝ่ายขาย · มีคำขอแล้ว = แสดงสถานะ + ถอนคำขอ */
  const reqBox = (c: PhysioCase, date: string, after?: () => void) => {
    const r = c.plan_slots?.req?.[date];
    if (ro) return r && r.by.id === user.id ? <div className="pk-reqnote" role="status"><b>ขอคนแทนแล้ว</b> · {r.reason}</div> : null;
    if (r && r.by.id === user.id) return (
      <div className="pk-reqnote" role="status"><b>ขอคนแทนแล้ว</b> · {r.reason} · รอผู้จัดการหรือฝ่ายขายจัดให้
        <button type="button" onClick={async () => { try { await post({ op: "slot_request", courseId: c.id, date, cancel: true }); toast("ถอนคำขอคนแทนแล้ว"); after?.(); load(); } catch (e) { fail(e); } }}>ถอนคำขอ</button></div>
    );
    return <button type="button" className="pk-again pk-askcover" onClick={() => { after?.(); setAsk({ c, date, reason: "" }); }}>ทำไม่ได้? ขอคนแทน</button>;
  };
  const sendAsk = async () => {
    if (!ask || !ask.reason.trim()) return toast("กรุณาเลือกหรือพิมพ์เหตุผล");
    setBusy(true);
    try { await post({ op: "slot_request", courseId: ask.c.id, date: ask.date, reason: ask.reason.trim() }); toast("ส่งคำขอคนแทนแล้ว · แจ้งผู้จัดการและฝ่ายขายแล้ว"); setAsk(null); load(); }
    catch (e) { fail(e); }
    finally { setBusy(false); }
  };

  /**
   * แจ้งในแอปเมื่อนัดของฉันเปลี่ยน (ใช้ได้แม้ไม่ได้เปิดรับแจ้งเตือนมือถือ)
   *  เทียบนัดของฉัน 14 วันข้างหน้ากับครั้งล่าสุดที่เห็นในเครื่องนี้ · เปิดแอปใหม่หลังมีการเปลี่ยนก็แจ้ง
   *  ไม่นับนัดที่บันทึกแล้ววันนี้ และวันที่เพิ่งเข้าช่วง 14 วัน (กันแจ้งผิด)
   */
  useEffect(() => {
    if (!d?.date || ro) return;
    const today = d.date, end = addDays(today, 14), doneT = new Set((d.today ?? []).map((x) => x.course_id));
    const now: Record<string, string> = {};
    for (const c of d.cases) if (inCase(c, user.id)) for (const p of projectDates(c, today, doneT.has(c.id)))
      if (p.date <= end && whoOn(c, p.date)?.id === user.id) now[`${c.id}|${p.date}`] = `${c.resident_name.replace(/^(คุณ|นาย|นางสาว|นาง)\s*/, "")} ${dayLabel(p.date).replace(/ \S+$/, "")} ${c.plan_time ?? ""}`.trim();
    const key = `kin.physio.mine.${user.id}`;
    let prev: { end: string; keys: Record<string, string> } | null = null;
    try { prev = JSON.parse(localStorage.getItem(key) ?? "null"); } catch { prev = null; }
    try { localStorage.setItem(key, JSON.stringify({ end, keys: now })); } catch { /* ไม่จำก็ได้ */ }
    if (!prev?.keys) return;
    const upto = prev.end < end ? prev.end : end;
    const inWin = (k: string) => { const dt = k.split("|")[1]; return dt >= today && dt <= upto; };
    const added = Object.entries(now).filter(([k]) => inWin(k) && !(k in prev!.keys)).map(([, v]) => v);
    const gone = Object.entries(prev.keys).filter(([k]) => inWin(k) && !(k in now) && !(k.split("|")[1] === today && doneT.has(k.split("|")[0]))).map(([, v]) => v);
    if (!added.length && !gone.length) return;
    const list = (xs: string[]) => `${xs.slice(0, 3).join(", ")}${xs.length > 3 ? ` และอีก ${xs.length - 3} นัด` : ""}`;
    toast({ type: "edit", title: "นัดทีมฟื้นฟูของคุณเปลี่ยน", detail: [added.length ? `นัดใหม่: ${list(added)}` : "", gone.length ? `ไม่ใช่ของคุณแล้ว/ยกเลิก: ${list(gone)}` : ""].filter(Boolean).join(" · "), ms: 9000 });
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps

  /** เวลาจบของนัด (เริ่ม + ความยาวที่คนจัดตารางตั้ง) */
  const endOn = (c: PhysioCase, date: string) => { const a = toMin(timeOn(c, date)); return Number.isFinite(a) ? hm(a + minOn(c, date)) : ""; };
  /** ห้องที่ทำ + หมายเหตุที่ผู้จัดการ/หัวหน้าทีมฟื้นฟูใส่ในตาราง (นักบำบัดดูอย่างเดียว) */
  const slotInfo = (c: PhysioCase | undefined, date: string) => {
    const p = placeOn(c, date), m = c?.plan_slots?.memo?.[date];
    return p || m ? <em className="pk-slot">{p && <span>ทำที่ {p}</span>}{m && <span className="is-memo">{m}</span>}</em> : null;
  };

  /** แถบแบบประเมินรายเดือน: บอกสถานะตามสาขาวิชาของคนที่เข้าระบบ · สาขาที่ยังไม่มีแบบฟอร์มไม่แสดง (ยังไม่เคย / ครบกำหนด = ส้ม · ยังไม่ถึง = ขาวขอบทอง) */
  const evalBar = (c: PhysioCase) => {
    const ed = evalDiscOf(user.role);
    if (!ed) return null;
    const last = c.evals?.[ed], due = last ? nextDue(last) : null, now = !due || due <= tIso;
    const th = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${String(Number(s.slice(0, 4)) + 543).slice(2)}`;
    if (ro) return (
      <div className={`pk-eval ${now ? "is-due" : ""}`}><Icon name="chart" className="h-5 w-5" />
        <span><b>แบบประเมินรายเดือน</b><small>{!last ? "ยังไม่ได้ประเมินครั้งแรก" : now ? `ครบกำหนดแล้ว · ล่าสุด ${th(last)}` : `ครั้งถัดไป ${th(due!)}`}</small></span></div>
    );
    return (
      <button type="button" className={`pk-eval ${now ? "is-due" : ""}`} onClick={() => openHist(c, { start: ed, evals: true })}>
        <Icon name="chart" className="h-5 w-5" />
        <span><b>แบบประเมินรายเดือน</b><small>{!last ? "ยังไม่ได้ประเมินครั้งแรก" : now ? `ครบกำหนดแล้ว · ล่าสุด ${th(last)}` : `ครั้งถัดไป ${th(due!)}`}</small></span>
        <i aria-hidden>›</i>
      </button>
    );
  };

  /** การ์ดเคส: เวลา ชื่อ ห้อง ครั้งที่ ผลครั้งก่อน แผน และปุ่มบันทึก */
  const card = (c: PhysioCase, opts: { time?: boolean; who?: boolean; note?: string } = {}) => {
    const dn = done.get(c.id), left = leftOf(c), last = c.recent[0], v = visitOf(c);
    /** นัดวันนี้ที่ได้มาจากการทำแทน */
    const cover = c.plan_slots?.date?.[tIso]?.id === user.id && !c.sheet?.includes(tIso);
    // งานของทีม: บันทึกได้ทุกเคส · มีคนอื่นกำลังทำ = บอกชื่อแทนปุ่ม · นัดวันนี้เป็นของคนอื่น = บอกไว้ (ทำแทนได้)
    const busy = v ? null : busyOf(c);
    const other = !dn && onDate(schedOf(c), tIso) && !myDay(c, tIso) ? whoOn(c, tIso)?.name : null;
    // อายุคอร์ส: หมดอายุแล้วบันทึกไม่ได้ (ผู้จัดการสาขาต่ออายุได้ที่ระบบจัดการ)
    const life = left > 0 ? courseLifeText(c) : null, expired = left > 0 && courseExpired(c), canGo = canRec && left > 0 && !dn && !expired;
    const late = !dn && onDate(schedOf(c), tIso) && lateCase(c, tIso);
    return (
      <li key={c.id} className={`pk-card ${dn && !v ? "is-done" : ""} ${late ? "is-late" : v ? "is-live" : ""}`}>
        <div className="pk-top">
          {opts.time && <span className="pk-time is-range">{timeOn(c, tIso) || "--:--"}{endOn(c, tIso) && <small>ถึง {endOn(c, tIso)}</small>}</span>}
          <div className="pk-who"><b>{c.resident_name}{cover && <em className="pk-cover">ทำแทน</em>}</b><small>{c.branch_name !== user.branch && <em className="pk-away">📍 {c.branch_name}</em>}{c.room ? `ห้อง ${c.room}${c.bed ? ` · เตียง ${c.bed}` : ""}` : "ยังไม่มีห้อง"}{opts.who ? ` · ${c.therapist_name ?? "ยังไม่มีผู้รับผิดชอบ"}` : ""}</small></div>
          {dn ? <span className="pk-st is-done">✓ {dn.at}</span> : expired ? <span className="pk-st is-warn">หมดอายุ</span> : late ? <span className="pk-st is-late">เลยเวลา</span> : left <= 2 ? <span className="pk-st is-warn">เหลือ {left}</span> : null}
        </div>
        {dn && !v
          ? <p className="pk-meta"><b className="pk-donetxt">✓ ทำแล้ว</b> · ครั้งที่ {c.used}/{c.total} · เหลือ {left} · บันทึก {dn.at} น.{dn.author && dn.author !== user.name ? ` โดย ${dn.author}` : ""}</p>
          : <p className="pk-meta">{c.name} · {sheetSessionLabel(c.sheet_slot?.[tIso]) || `ครั้งที่ ${c.plan_slots?.no?.[tIso] ?? Math.min(c.used + 1, c.total)} จาก ${c.total}`}{left > 0 ? ` · คอร์สจะเหลือ ${left - 1}` : ""}{c.plan_minutes ? ` · ${minOn(c, tIso)} นาที` : ""}{other ? ` · นัดวันนี้ของ ${other} ${timeOn(c, tIso)}` : ""}</p>}
        {onDate(schedOf(c), tIso) && !(dn && !v) && slotInfo(c, tIso)}
        {opts.note && <p className="pk-mine">{opts.note}</p>}
        {last && <p className="pk-last">ครั้งก่อน {last.at.slice(0, 5)}: {[last.pain ? `ปวด ${last.pain}` : "", last.mobility ?? ""].filter(Boolean).join(" · ") || "-"}{last.plan ? <><br />แผน: {last.plan}</> : null}</p>}
        {c.recent.length > 1 && c.recent.some((n) => n.pain) && <p className="pk-trend">ความปวด {c.recent.slice().reverse().map((n) => n.pain || "–").join(" → ")}</p>}
        {life && life.tone !== "ok" && <p className={`pc-life is-${life.tone}`}>{life.text}{expired ? " · บันทึกไม่ได้ แจ้งผู้จัดการสาขาให้ต่ออายุคอร์ส" : ""}</p>}
        {payOf(c) !== "free" && <p className={`pk-pay is-${payOf(c)}`}>{payOf(c) === "paid" ? "✓ " : ""}{PAY_TEXT[payOf(c)]}</p>}
        {ro && (v || busy) ? <p className="pk-live is-other"><i aria-hidden />{(v ?? busy)!.therapist_name ?? "นักบำบัด"} กำลังทำ · เริ่ม {(v ?? busy)!.at} น.</p>
          : v ? <>
            <button type="button" className="btn-primary pk-go" onClick={() => open(c, v)}><Icon name="doc" className="h-5 w-5" /> เขียนบันทึกต่อ (เริ่ม {v.at} น.)</button>
            <button type="button" className="pk-again" onClick={() => cancelIn(c, v)}>ยกเลิกครั้งนี้</button>
          </> : busy ? <p className="pk-live is-other"><i aria-hidden />{busy.therapist_name ?? "นักบำบัดคนอื่น"} กำลังทำ · เริ่ม {busy.at} น.</p>
          : canGo && <button type="button" className="btn-primary pk-go" onClick={() => open(c)}><Icon name="doc" className="h-5 w-5" /> บันทึกการฟื้นฟู ครั้งที่ {c.used + 1}</button>}
        {opts.time && !dn && !v && left > 0 && myDay(c, tIso) && reqBox(c, tIso)}
        {(dn && !v
          ? <button type="button" className="btn-soft pk-detail" onClick={() => openLast(c)}>ดูรายละเอียดที่บันทึก</button>
          : <button type="button" className="pk-again" onClick={() => openHist(c)}>ดูบันทึกของทีม ทุกวิชาชีพ</button>)}
        {evalBar(c)}
      </li>
    );
  };

  const teamIds = new Set([...(d?.therapists ?? []).filter((t) => t.branch === user.branch), ...(d?.sheets ?? []).filter((s) => s.branch === user.branch).flatMap((s) => s.nicks ?? [])].map((t) => t.id));
  /** ช่วงไม่ว่างของฉันวันนั้น ที่หัวหน้า/ผู้จัดการตั้งไว้ (ราวน์วอร์ด ประชุม ลา) · ทั้งวันขึ้นก่อน */
  const blks = (date: string) => (d?.blocks ?? []).filter((b) => !b.wish && (watch?.team ? !!b.pt && teamIds.has(b.therapist_id) : b.therapist_id === user.id) && b.date === date).sort((a, b) => (a.s ?? -1) - (b.s ?? -1));
  /** จำนวนนัดของวัน (รวมนัดจากชีตที่ยังไม่ผูกคอร์ส ซึ่งเก็บเป็นแถบสีฟ้า) */
  const dayN = (dt: string, n: number) => { const pt = blks(dt).filter((b) => b.pt).length; return n + pt ? `${n + pt} นัด` : blks(dt).length ? "ไม่มีนัด" : "ว่าง"; };
  const taskId = (b: PhysioBlock) => b.id.replace(/^task:/, "");
  const blkRow = (b: PhysioBlock, you = "") => {
    const all = b.s == null || b.e == null, tm = <b>{all ? "ทั้งวัน" : <>{hm(b.s!)}<small>ถึง {hm(b.e!)}</small></>}</b>;
    const ptLate = b.pt && !b.done && overdue(b.date, b.e);
    if (b.pt && b.ap && canRec) return <li key={`blk${b.id}`} className={`pk-blk is-pt ${b.done ? "is-done" : ptLate ? "is-late" : ""}`}>{tm}<button type="button" className="pk-blk-t" onClick={() => setLinkB(b)}><strong>{b.reason}{b.done ? " ✓" : ""}</strong><small>{watch?.team ? `${b.therapist_name ?? "-"} · ` : you}{b.done ? "บันทึกแล้ว" : ptLate ? "เลยเวลา · กดเพื่อบันทึก ›" : "กดเพื่อบันทึก ›"}</small></button></li>;
    if (!b.task) return <li key={`blk${b.id}`} className={`pk-blk ${ptLate ? "is-pt is-late" : b.pt ? "is-pt" : ""}`}>{tm}<span><strong>{b.reason || "ไม่ว่าง"}</strong><small>{watch?.team ? `${b.therapist_name ?? "-"} · ` : you}{b.off ? "ตามตารางเวร KIN HR" : b.pt ? "นัดผู้รับบริการ · จาก Google Sheet" : b.sheet ? "จาก Google Sheet" : "ไม่รับนัดช่วงนี้"}{b.by ? ` · ${b.by} ตั้งไว้` : ""}</small></span></li>;
    // งานทั่วไป: กดชื่องานดูรายละเอียด · กดส่ง = ถ่ายรูปส่งให้หัวหน้าตรวจ (เฉพาะงานของวันนี้)
    const t = taskOf?.(taskId(b)) ?? null, dn = t ? t.done : !!b.done, late = !!t?.late && !dn;
    const body = <><strong>{b.reason}</strong><small>{you}งานทั่วไป{dn ? " · ส่งงานแล้ว ✓" : late ? " · เลยเวลาแล้ว" : t?.send ? " · เสร็จแล้วถ่ายรูปส่ง" : ""}</small></>;
    return <li key={`blk${b.id}`} className={`pk-blk is-task ${late ? "is-late" : ""} ${dn ? "is-done" : ""}`}>{tm}
      {t ? <button type="button" className="pk-blk-t" onClick={t.open}>{body}</button> : <span>{body}</span>}
      {t?.send && !dn && <button type="button" className="kn-cam" onClick={t.send}><Icon name="camera" className="h-4 w-4" />ส่ง</button>}</li>;
  };
  /** แทรกช่วงไม่ว่างในรายการนัดของวันนั้น เรียงตามเวลา */
  const withBlks = (date: string, items: { t: string; el: ReactNode }[], you = "") =>
    [...blks(date).map((b) => ({ t: b.s == null ? "" : hm(b.s), el: blkRow(b, you) as ReactNode })), ...items].sort((a, b) => a.t.localeCompare(b.t)).map((x) => x.el);

  // ตารางยังไม่มา (ช้า/ออฟไลน์): งานอื่นและปุ่มรายงานเหตุการณ์ยังใช้ได้
  if (!d) return <><p className="rounded-2xl bg-cream-50 py-6 text-center text-sm text-gold-500">กำลังโหลดเคสทีมฟื้นฟู…</p>{view === "ptoday" && otherTasks?.(new Set())}</>;
  // ตัวกรองห้อง: หน้าตาเดียวกับแท็บผู้รับบริการของพยาบาล (ปุ่มเตียงข้างช่องค้นหา → หน้าต่างเลือกห้อง)
  const roomKey = (c: PhysioCase | undefined) => { const r = c?.room?.trim() ?? ""; return r && r !== "-" ? r : "-"; };
  const inRoom = (c: PhysioCase | undefined) => !room || (!!c && roomKey(c) === room);
  const roomName = (r: string) => (r === "-" ? "ยังไม่มีห้อง" : `ห้อง ${r}`);
  const active = cases.filter((c) => leftOf(c) > 0 || done.has(c.id));
  const headN = (l: PhysioCase[]) => new Set(l.map((c) => c.resident_id)).size;
  const rooms = [...new Set(active.map(roomKey))].sort((a, b) => Number(a === "-") - Number(b === "-") || a.localeCompare(b, "th", { numeric: true }));
  const roomBtn = (rooms.length > 1 || room) && (
    <button type="button" className={`kn-roombtn ${room ? "is-on" : ""}`} onClick={() => setRoomOpen(true)} aria-label={`เลือกห้อง · ตอนนี้ ${room ? roomName(room) : "ทุกห้อง"}`}>
      <Icon name="bed" className="h-4 w-4" /><span>{room ? (room === "-" ? "ไม่มีห้อง" : room) : "ห้อง"}</span><i aria-hidden="true">▾</i>
    </button>);
  const roomNote = room && <p className="kn-roomnote"><span>ดูเฉพาะ <b>{roomName(room)}</b></span><button type="button" onClick={() => setRoom("")}>ดูทุกห้อง</button></p>;
  return (
    <>
      {view === "ptoday" && (() => {
        const norm = (x: string) => x.toLowerCase().replace(/\s+/g, "");
        const q = norm(fq);
        const hit = (c: PhysioCase | undefined, extra = "") => inRoom(c) && (!q || norm([c?.resident_name, c?.room, c?.hn, c?.name, c?.therapist_name, extra].filter(Boolean).join(" ")).includes(q));
        const on = !!(q || room);
        const minD = addDays(tIso, -41);
        const [from, to] = rng === "tomorrow" ? [addDays(tIso, 1), addDays(tIso, 1)] : rng === "7d" ? [tIso, addDays(tIso, 6)]
          : rng === "custom" ? [rf || tIso, rt && rt >= (rf || tIso) ? rt : rf || tIso] : [tIso, tIso];
        const bar = (
          <div className="pk-filter">
            <div className="kn-find"><label className="ka-search"><Icon name="search" className="h-4 w-4" /><input value={fq} onChange={(e) => setFq(e.target.value)} placeholder="ค้นหาชื่อ ห้อง HN หรือคอร์ส" aria-label="ค้นหาเคสทีมฟื้นฟู" />
              {fq && <button type="button" className="pk-clear" aria-label="ล้างคำค้นหา" onClick={() => setFq("")}>×</button>}</label>{roomBtn}</div>
            {roomNote}
            <div className="pk-chips" role="group" aria-label="ช่วงวันที่">
              {([["today", "วันนี้"], ["tomorrow", "พรุ่งนี้"], ["7d", "7 วันข้างหน้า"], ["custom", "เลือกช่วงวันที่"]] as const).map(([k, t]) => (
                <button key={k} type="button" aria-pressed={rng === k} className={rng === k ? "is-on" : ""} onClick={() => { setRng(k); if (k === "custom" && !rf) { setRf(tIso); setRt(addDays(tIso, 6)); } }}>{t}</button>))}
            </div>
            {rng === "custom" && <div className="pk-range">
              <label>ตั้งแต่<input type="date" value={rf} min={minD} onChange={(e) => setRf(e.target.value)} /></label>
              <label>ถึง<input type="date" value={rt} min={rf || minD} onChange={(e) => setRt(e.target.value)} /></label>
            </div>}
          </div>
        );
        /** ตัวกรองงาน (ใช้ได้ทุกช่วงวัน): งานของฉัน = นัดของฉัน + งานที่ระบุชื่อฉัน · งานของทีม = ไม่ใช่ของฉัน ใครทำก็ได้ / นัดของคนอื่น */
        const rWho = watch?.team ? "all" : whoSel ?? (rng === "today" ? "all" : "me");
        const whoBar = (me: number, team: number) => !watch?.team && (
          <div className="pk-who3" role="group" aria-label="ดูงานของ">
            {([["all", "ทั้งหมด", null], ["me", "งานของฉัน", me], ["team", "งานของทีม", team]] as const).map(([k, t, n]) => (
              <button key={k} type="button" aria-pressed={rWho === k} className={rWho === k ? "is-on" : ""} onClick={() => setWhoSel(k)}>{t}{n != null && <em>{n}</em>}</button>))}
          </div>);
        if (rng === "today" && !watch?.team) {
          const q1 = queue.filter((c) => hit(c));
          const team = teamOf(new Set(queue.map((c) => c.id))).filter((c) => hit(c));
          // ตัวเลข = งานที่เหลือ (ค้นหาอยู่ = จำนวนที่พบ)
          const teamN = on ? team.length : team.filter((c) => !done.has(c.id)).length;
          return <>
            <div className="ka-head"><div><h1>ทีมฟื้นฟูวันนี้</h1><p>{DAY_FULL[dow]} · ทำแล้ว {queue.length - pending}/{queue.length} · เดือนนี้ {monthN} ครั้ง</p></div></div>
            {bar}
            {whoBar(on ? q1.length : pending + otherN, teamN)}
            {rWho !== "team" && <>
            <h2 className="pk-sec">งานของฉันวันนี้<small>นัดที่จัดให้คุณ และงานที่มอบให้คุณโดยตรง</small></h2>
            {q1.length === 0
              ? <p className="pk-empty">{on ? "ไม่พบนัดของคุณที่ตรงกับตัวกรอง" : `วันนี้ไม่มีนัดของคุณ · เลือกทำเคสจาก${rWho === "me" ? "แท็บงานของทีมได้" : "งานของทีมด้านล่างได้"}`}</p>
              : on && <ul className="pk-list">{q1.map((c) => card(c, { time: true }))}</ul>}
            {!on && (q1.length > 0 || blks(tIso).length > 0) && <ul className="pk-list">{withBlks(tIso, q1.map((c) => ({ t: timeOn(c, tIso), el: card(c, { time: true }) })))}</ul>}
            {!on && otherTasks?.(new Set(blks(tIso).filter((b) => b.task).map(taskId)))}
            </>}
            {rWho !== "me" && (team.length > 0 || on || rWho === "team") && <>
              <h2 className="pk-sec">งานของทีม<small>คอร์สที่ซื้อแล้วเป็นงานของทีม ใครทำก็กดบันทึกได้</small></h2>
              {team.length ? <ul className="pk-list">{team.map((c) => card(c))}</ul> : <p className="pk-empty">{on ? "ไม่พบเคสที่ตรงกับตัวกรอง" : "ตอนนี้ไม่มีงานของทีม"}</p>}
            </>}
          </>;
        }
        // ช่วงวันอื่น: นัดทุกนัดในช่วง (วันที่ผ่านมา = ทำแล้ว / ไม่ได้ทำ · ข้างหน้า = ตามแผน) แยกตามวัน
        const found = trackRows(d, from, to).filter((x) => hit(cases.find((c) => c.id === x.caseId), `${x.resident} ${x.therapist}`));
        const isMe = (x: TrackRow) => x.therapistId === user.id, meN = found.filter(isMe).length;
        const rows = rWho === "all" ? found : found.filter((x) => isMe(x) === (rWho === "me"));
        /** ช่วงไม่ว่างและงานทั่วไปของฉัน (ไม่แสดงตอนดูงานของทีม หรือกำลังค้นหา) */
        const showB = rWho !== "team" && !on;
        const days = [...new Set([...rows.map((x) => x.date), ...(showB ? (d.blocks ?? []).filter((b) => !b.wish && (watch?.team ? !!b.pt && teamIds.has(b.therapist_id) : b.therapist_id === user.id) && b.date >= from && b.date <= to).map((b) => b.date) : [])])].sort();
        const openRow = (x: TrackRow) => {
          const c = cases.find((k) => k.id === x.caseId);
          if (!c) return;
          if (x.status === "done") return void (recorded(c) > 0 && openLast(c));
          tapAppt({ c, date: x.date, n: projectDates(c, tIso, done.has(c.id)).find((p) => p.date === x.date)?.n ?? Math.min(c.used + 1, c.total) });
        };
        const lbl = from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`;
        return <>
          <div className="ka-head"><div><h1>นัดทีมฟื้นฟู</h1><p>{lbl} · {rows.length + (watch?.team && showB ? days.reduce((s, x) => s + blks(x).length, 0) : 0)} นัด</p></div></div>
          {bar}
          {whoBar(meN, found.length - meN)}
          {days.length === 0 ? <p className="pk-empty">{on ? "ไม่พบนัดที่ตรงกับตัวกรองในช่วงนี้" : rWho === "me" ? "ไม่มีนัดของคุณในช่วงนี้" : rWho === "team" ? "ไม่มีนัดของทีมในช่วงนี้" : "ไม่มีนัดในช่วงนี้"}</p>
            : <ul className="pk-week">{days.map((dt) => { const list = rows.filter((x) => x.date === dt); return (
              <li key={dt} className={dt === tIso ? "is-today" : ""}>
                <h3>{DAY_FULL[dowOf(dt)]} {Number(dt.slice(8, 10))} {monthLabel(dt.slice(0, 7))}{dt === tIso && <em>วันนี้</em>}<small>{list.length + (watch?.team && showB ? blks(dt).length : 0)} นัด</small></h3>
                <ul className="pk-appts">{(showB ? (l: { t: string; el: ReactNode }[]) => withBlks(dt, l, rWho === "all" ? "คุณ · " : "") : (l: { t: string; el: ReactNode }[]) => l.map((y) => y.el))(list.map((x, k) => { const c = cases.find((y) => y.id === x.caseId); return { t: x.time, el: (
                  <li key={`${x.caseId}${k}`}><button type="button" className={`pk-appt ${x.status === "done" ? "is-done" : c && lateCase(c, x.date) ? "is-miss" : ""}`} onClick={() => openRow(x)}>
                    <b>{x.time || "--:--"}</b>
                    <span><strong>{x.resident}</strong><small>{[c?.room ? `ห้อง ${c.room}` : "", rWho === "me" ? "" : isMe(x) ? "คุณ" : x.therapist, TRACK_TEXT[x.status]].filter(Boolean).join(" · ")}</small>{x.status !== "done" && slotInfo(c, x.date)}</span>
                    <i aria-hidden>{x.status === "done" ? "✓" : x.status === "missed" ? "✗" : "›"}</i>
                  </button></li>) }; }))}</ul>
              </li>); })}</ul>}
        </>;
      })()}

      {view === "pweek" && (() => {
        // นัดของฉันรายวัน รวมทั้งนัดที่เลยเวลาแล้วยังไม่มีบันทึก
        const byDay = new Map<string, { c: PhysioCase; n: number; doneAt?: string }[]>();
        const put = (d: string, x: { c: PhysioCase; n: number; doneAt?: string }) => byDay.set(d, [...(byDay.get(d) ?? []), x]);
        for (const l of d.mylog ?? []) { const c = cases.find((k) => k.id === l.course_id); if (c) put(l.date, { c, n: Number(l.title?.match(/ครั้งที่ (\d+)/)?.[1]) || 0, doneAt: l.at }); }
        if (!watch?.team && cal !== "team") {
          const from = cal === "week" ? weekDates(tIso)[0] : `${ym}-01`;
          const to = cal === "week" ? tIso : `${addMonth(ym, 1)}-01`;
          const since = addDays(tIso, -42); // ช่วงที่บอร์ดส่งประวัติของทั้งทีมมาให้
          for (const x of trackRows(d, from < since ? since : from, addDays(to < tIso ? to : tIso, -1))) {
            if (x.therapistId !== user.id || (x.status !== "missed" && x.status !== "noRecord")) continue;
            const c = cases.find((k) => k.id === x.caseId);
            if (c) put(x.date, { c, n: c.used + 1 });
          }
        }
        // นัดวันนี้ของฉันที่คนอื่นบันทึกแทนแล้ว (เช่น ผู้จัดการบันทึกจากระบบจัดการ) · ให้ตารางตรงกับแท็บวันนี้
        for (const c of mine) {
          const t = done.get(c.id);
          if (t && myDay(c, tIso) && !(d.mylog ?? []).some((l) => l.course_id === c.id && l.date === tIso)) put(tIso, { c, n: c.used, doneAt: t.at });
        }
        for (const c of mine) for (const p of projectDates(c, tIso, done.has(c.id))) if (myDay(c, p.date)) put(p.date, { c, n: p.n });
        byDay.forEach((l, dt) => l.sort((x, y) => timeOn(x.c, dt).localeCompare(timeOn(y.c, dt))));
        const sel = pick || tIso;
        /** เวลาที่แสดง: ตรงวันนัด = เวลานัด (แม้บันทึกแล้ว) · ทำนอกวันนัด = เวลาที่บันทึก */
        const slotT = (x: { c: PhysioCase; doneAt?: string }, dt: string) => (!x.doneAt || onDate(schedOf(x.c), dt) ? timeOn(x.c, dt) : "") || (x.doneAt ?? "");
        const row = (x: { c: PhysioCase; n: number; doneAt?: string }, date: string) => (
          <li key={`${x.c.id}${date}${x.n}`}><button type="button" className={`pk-appt ${x.doneAt ? "is-done" : lateCase(x.c, date) ? "is-miss" : ""}`} onClick={() => tapAppt({ c: x.c, date, n: x.n, doneAt: x.doneAt })}>
            <b>{slotT(x, date) || "--:--"}</b>
            <span><strong>{x.c.resident_name}{!x.doneAt && x.c.plan_slots?.date?.[date]?.id === user.id && !x.c.sheet?.includes(date) && <em className="pk-cover">ทำแทน</em>}{!x.doneAt && x.c.plan_slots?.req?.[date]?.by.id === user.id && <em className="pk-req">ขอคนแทนแล้ว</em>}</strong><small>{x.c.room ? `ห้อง ${x.c.room} · ` : ""}{sheetSessionLabel(x.c.sheet_slot?.[date]) || `ครั้งที่ ${x.c.plan_slots?.no?.[date] ?? x.n}/${x.c.total}`}{x.doneAt ? ` · บันทึก ${x.doneAt} น.` : ` · ${minOn(x.c, date)} นาที`}</small>{!x.doneAt && slotInfo(x.c, date)}</span>
            <i aria-hidden>{x.doneAt ? "✓" : "›"}</i>
          </button></li>
        );
        return <>
          <div className="ka-head"><div><h1>ตาราง</h1><p>{watch?.team ? `ทั้งทีม ${user.branch} · ${cases.length} คอร์ส` : `${mine.length} เคส · ${loadOf(cases, user.id).hours} ชม./สัปดาห์`}</p></div></div>
          {/* สลับมุมมอง: แถบเต็มความกว้าง ไอคอน + คำอธิบาย กดง่ายบนมือถือ */}
          {!watch?.team && <div className="pk-seg is-who" role="radiogroup" aria-label="ตารางของใคร">
            {([["team", "users", "ทั้งทีม"], ["week", "user", ro ? user.name.split(" ")[0] : "ของฉัน"]] as const).map(([v, ic, t]) => { const on = (cal === "team") === (v === "team"); return (
              <button key={v} type="button" role="radio" aria-checked={on} className={on ? "is-on" : ""} onClick={() => !on && setCal(v)}>
                <Icon name={ic} className="h-5 w-5" /><b>{t}</b>
              </button>
            ); })}
          </div>}
          {!watch?.team && cal !== "team" && <span className="pc-seg pk-own" role="group" aria-label="ช่วงที่ดู">
            {([["week", "สัปดาห์"], ["month", "เดือน"]] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={cal === k} onClick={() => setCal(k)}>{t}</button>)}
          </span>}
          {cal === "team" || watch?.team ? <PhysioTeam user={user} watch={watch} tick={tick} onBlock={canRec ? setLinkB : undefined} onAppt={!canRec ? undefined : (id, date) => { const c = cases.find((k) => k.id === id); if (!c) return false; tapAppt({ c, date, n: projectDates(c, tIso, done.has(c.id)).find((p) => p.date === date)?.n ?? Math.min(c.used + 1, c.total) }); return true; }} /> : cal === "week" ? <ul className="pk-week">{weekDates(tIso).map((dt) => {
            const list = byDay.get(dt) ?? [];
            return (
              <li key={dt} className={dt === tIso ? "is-today" : dt < tIso ? "is-past" : ""}>
                <h3>{DAY_FULL[dowOf(dt)]} {Number(dt.slice(8, 10))}{dt === tIso && <em>วันนี้</em>}<small>{dayN(dt, list.length)}</small></h3>
                {(list.length > 0 || blks(dt).length > 0) && <ul className="pk-appts">{withBlks(dt, list.map((x) => ({ t: slotT(x, dt), el: row(x, dt) })))}</ul>}
              </li>
            );
          })}</ul> : <>
            <div className="pk-cal">
              <div className="pk-cal-h">
                <button type="button" aria-label="เดือนก่อน" onClick={() => setYm(addMonth(ym, -1))}>‹</button>
                <b>{monthLabel(ym)}</b>
                <button type="button" aria-label="เดือนถัดไป" onClick={() => setYm(addMonth(ym, 1))}>›</button>
              </div>
              <div className="pk-cal-g">
                {WEEK.map((x) => <span key={x} className="pk-cal-dow">{DAY_TH[x]}</span>)}
                {monthCells(ym).map((dt, k) => {
                  if (!dt) return <span key={k} />;
                  const list = byDay.get(dt) ?? [], doneN = list.filter((x) => x.doneAt).length;
                  return (
                    <button key={dt} type="button" aria-pressed={sel === dt} aria-label={`${dayLabel(dt)} · ${list.length ? `${list.length} เคส` : "ไม่มีนัด"}${blks(dt).length ? ` · ไม่ว่าง: ${blks(dt).map((b) => b.reason || "ไม่ว่าง").join(" ")}` : ""}`}
                      className={`pk-cal-d ${sel === dt ? "is-sel" : ""} ${dt === tIso ? "is-today" : ""} ${dt < tIso ? "is-past" : ""}`} onClick={() => setPick(dt)}>
                      {Number(dt.slice(8, 10))}
                      {list.length > 0 && <small className={doneN === list.length ? "is-done" : ""}>{list.length}</small>}
                      {blks(dt).length > 0 && <i className="pk-cal-blk" aria-hidden />}
                    </button>
                  );
                })}
              </div>
              <p className="pk-cal-key"><i className="is-plan" />มีนัด <i className="is-done" />บันทึกครบแล้ว <i className="is-blk" />ไม่ว่าง · ตัวเลข = จำนวนเคส</p>
            </div>
            <section className="pk-day">
              <h3>{dayLabel(sel)}{sel === tIso && <em>วันนี้</em>}<small>{dayN(sel, (byDay.get(sel) ?? []).length)}</small></h3>
              {(byDay.get(sel) ?? []).length || blks(sel).length ? <ul className="pk-appts">{withBlks(sel, (byDay.get(sel) ?? []).map((x) => ({ t: slotT(x, sel), el: row(x, sel) })))}</ul> : <p className="pk-empty">ไม่มีนัดวันนี้</p>}
            </section>
          </>}
        </>;
      })()}

      {view === "pcases" && (() => {
        // ผู้รับบริการ: ทุกคนที่มีคอร์สทีมฟื้นฟูเหลือครั้งในสาขา (งานของทีม ไม่มีจ่ายเคสรายคน) · ค้นหาชื่อ/ห้อง/HN
        // คนละ 1 การ์ด · แต่ละคอร์สมีปุ่มเดียวบอกสิ่งที่ต้องทำ: บันทึกการฟื้นฟู → เขียนบันทึกต่อ → บันทึกแล้ววันนี้
        // เรียง: กำลังทำอยู่ · มีนัดของฉันวันนี้ · มีนัดของฉันวันอื่น · ที่เหลือตามห้อง
        const norm = (x: string) => x.toLowerCase().replace(/\s+/g, "");
        const q = norm(rq);
        const my = (c: PhysioCase) => projectDates(c, tIso, done.has(c.id)).filter((p) => myDay(c, p.date));
        const shown = active.filter((c) => inRoom(c) && (!q || norm([c.resident_name, c.room, c.hn, c.name].filter(Boolean).join(" ")).includes(q)));
        const people = [...new Map(shown.map((c) => [c.resident_id, c.resident_name])).entries()].map(([rid, name]) => {
          const cs = shown.filter((c) => c.resident_id === rid).map((c) => ({ c, my: my(c) }));
          return { rid, name, room: cs[0].c.room, bed: cs[0].c.bed, cs, rank: cs.some((x) => visitOf(x.c)) ? 0 : cs.some((x) => x.my[0]?.date === tIso) ? 1 : cs.some((x) => x.my.length > 0) ? 2 : 3 };
        }).sort((x, y) => x.rank - y.rank || (x.room ?? "~").localeCompare(y.room ?? "~", "th", { numeric: true }) || x.name.localeCompare(y.name, "th"));
        /** มีนัดในตารางแล้วแต่แคชเชียร์ยังไม่ได้เปิดสัญญา */
        const waiting = (d.waiting ?? []).filter((w) => (!room || (w.room ?? "") === room) && (!q || norm(`${w.name} ${w.room ?? ""}`).includes(q))).sort((x, y) => (x.room ?? "~").localeCompare(y.room ?? "~", "th", { numeric: true }));
        /** คอร์ส 1 รายการ: ชื่อ ครั้งที่ นัดถัดไป และปุ่มเดียวตามสถานะ */
        const course = (c: PhysioCase, next?: string) => {
          const dn = done.get(c.id), v = visitOf(c), b = v ? null : busyOf(c), left = leftOf(c), expired = left > 0 && courseExpired(c), pay = payOf(c);
          return (
            <li key={c.id} className="pk-do">
              <p className="pk-do-h"><b>{c.name}</b>{left <= 2 && <span className="pk-st is-warn">เหลือ {left}</span>}</p>
              <p className="pk-meta">ใช้แล้ว {c.used}/{c.total} ครั้ง{c.from_sheet && c.from_sheet === c.used ? " (ตามชีต)" : ""}{next ? <> · <b className="pk-do-next">{next === tIso ? "นัดของคุณวันนี้" : `นัดของคุณ ${dayLabel(next)}`}{timeOn(c, next) ? ` ${timeOn(c, next)} น.` : ""}</b></> : ""}</p>
              {c.sheet_unsure && <p className="pk-unsure">{c.sheet_unsure}{/เลือกคอร์ส/.test(c.sheet_unsure) ? "" : <> · ระบบจะนับครั้งถัดไปเป็นครั้งที่ {c.used + 1} · {ro ? "ให้หัวหน้าทีมฟื้นฟูตรวจก่อน" : "แจ้งหัวหน้าทีมฟื้นฟูตรวจก่อนบันทึก"}</>}</p>}
              {(pay === "none" || pay === "open") && <p className={`pk-pay is-${pay}`}>{PAY_TEXT[pay]}</p>}
              {ro && !(canRec && !v && !b && !dn && !expired) ? (v || b ? <p className="pk-live is-other"><i aria-hidden />{(v ?? b)!.therapist_name ?? "นักบำบัด"} กำลังทำ · เริ่ม {(v ?? b)!.at} น.</p>
                  : dn ? <button type="button" className="pk-do-ok" onClick={() => openLast(c)}><span>✓ บันทึกแล้ววันนี้ {dn.at} น.{dn.an && <small>{dn.an}</small>}</span><em>ดูบันทึก ›</em></button>
                  : expired ? <p className="pc-life is-bad">คอร์สหมดอายุ</p>
                  : null)
                : v ? <>
                  <button type="button" className="btn-primary pk-go" onClick={() => open(c, v)}><Icon name="doc" className="h-5 w-5" /> เขียนบันทึกต่อ (เริ่ม {v.at} น.)</button>
                  <button type="button" className="pk-again" onClick={() => cancelIn(c, v)}>ยกเลิกครั้งนี้</button>
                </>
                : b ? <p className="pk-live is-other"><i aria-hidden />{b.therapist_name ?? "นักบำบัดคนอื่น"} กำลังทำ · เริ่ม {b.at} น.</p>
                : dn ? <button type="button" className="pk-do-ok" onClick={() => openLast(c)}><span>✓ บันทึกแล้ววันนี้ {dn.at} น.{dn.an && <small>{dn.an}</small>}</span><em>ดูบันทึก ›</em></button>
                : expired ? <p className="pc-life is-bad">คอร์สหมดอายุ บันทึกไม่ได้ · แจ้งผู้จัดการสาขาให้ต่ออายุคอร์ส</p>
                : <button type="button" className="btn-primary pk-go" onClick={() => open(c)}><Icon name="doc" className="h-5 w-5" /> บันทึกการฟื้นฟู ครั้งที่ {c.used + 1}</button>}
            </li>
          );
        };
        return <>
          <div className="ka-head"><div><h1>ผู้รับบริการ</h1><p>{people.length} คนที่มีคอร์สทีมฟื้นฟู · {shown.length} คอร์ส{waiting.length ? ` · ในตารางที่ยังไม่มีคอร์ส ${waiting.length} คน` : ""}</p></div></div>
          {!canRec ? <p className="pk-howto">หน้านี้ดูได้อย่างเดียว · ปุ่ม <b>บันทึกการฟื้นฟู</b> อยู่ในบัญชีของนักบำบัด</p> : ro ? <p className="pk-howto">กด <b>บันทึกการฟื้นฟู</b> = บันทึกแทนนักบำบัด ตัดคอร์ส 1 ครั้ง · ผู้บันทึกเป็นชื่อของคุณ</p> : <p className="pk-howto">ทำเสร็จแล้วกด <b>บันทึกการฟื้นฟู</b> → เขียนบันทึก (แนบรูปได้ ไม่บังคับ) → กดบันทึก · ระบบตัดคอร์ส 1 ครั้ง</p>}
          <div className="kn-find"><label className="ka-search"><Icon name="search" className="h-4 w-4" /><input value={rq} onChange={(e) => setRq(e.target.value)} placeholder="ค้นหาชื่อ ห้อง หรือ HN" aria-label="ค้นหาผู้รับบริการ" />
            {rq && <button type="button" className="pk-clear" aria-label="ล้างคำค้นหา" onClick={() => setRq("")}>×</button>}</label>{roomBtn}</div>
          {roomNote}
          {people.length === 0 ? waiting.length === 0 && <p className="pk-empty">{q || room ? "ไม่พบผู้รับบริการที่ตรงกับตัวกรอง" : "ยังไม่มีผู้รับบริการที่มีคอร์สทีมฟื้นฟูเหลือครั้ง · ผู้รับบริการที่ยังไม่มีคอร์ส ให้ฝ่ายขายเปิดคอร์สก่อน"}</p>
            : <ul className="pk-people">{people.map((p) => (
              <li key={p.rid} className={`pk-person ${p.rank === 0 ? "is-live" : p.rank === 1 ? "is-today" : ""}`}>
                <div className="pk-person-h">
                  <span><b>{p.name}</b><small>{p.room ? `ห้อง ${p.room}${p.bed ? ` · เตียง ${p.bed}` : ""}` : "ยังไม่มีห้อง"}</small></span>
                  {onResident && p.rid && <button type="button" onClick={() => onResident(p.rid)} aria-label={`เปิดหน้าประวัติ ${p.name}`}>ดูประวัติ ›</button>}
                </div>
                <ul>{p.cs.map(({ c, my }) => course(c, my[0]?.date))}</ul>
                <button type="button" className="btn-soft pk-detail" onClick={() => openHist(p.cs[0].c)}>ดูบันทึกของทีม ทุกวิชาชีพ</button>
                {!watch?.team && evalBar(p.cs[0].c)}
              </li>
            ))}</ul>}
          {([[false, "ยังไม่ได้เปิดสัญญา", "กรุณาแจ้งแคชเชียร์เพื่อเปิดสัญญา · งานวันนี้บันทึกได้เลยโดยแตะช่องในแท็บตาราง"], [true, "ยังไม่มีคอร์ส", "กรุณาแจ้งแคชเชียร์เปิดคอร์ส · งานวันนี้บันทึกได้เลยโดยแตะช่องในแท็บตาราง"]] as const).map(([has, title, hint]) => ({ has, title, hint, list: waiting.filter((w) => (w.state === "nocourse") === has) })).filter((g) => g.list.length > 0).map((g) => <section key={g.title} className="pk-waits">
            <h2>{g.title} <small>{g.list.length} คน</small></h2>
            <p className="pl-warn">{g.hint}</p>
            <ul>{g.list.map((w) => <li key={w.id}>
              <span><b>{w.name}</b><small>{w.room && w.room !== "-" ? `ห้อง ${w.room}` : "ยังไม่มีห้อง"}{w.no && w.total ? ` · ในชีตครั้งที่ ${w.no}/${w.total}` : ""}{w.state === "near" ? " · มีชื่อคล้ายในทะเบียน" : ""}</small></span>
              {onResident && !w.id.startsWith("sheet:") && <button type="button" onClick={() => onResident(w.id)} aria-label={`เปิดหน้าประวัติ ${w.name}`}>ดูประวัติ ›</button>}
            </li>)}</ul>
          </section>)}
        </>;
      })()}

      <Modal open={roomOpen} title="เลือกห้อง" onClose={() => setRoomOpen(false)}>
        <div className="kn-roomgrid">
          <button type="button" aria-pressed={!room} onClick={() => { setRoom(""); setRoomOpen(false); }}><b>ทุกห้อง</b><small>{headN(active)} คน</small></button>
          {rooms.map((r) => { const l = active.filter((c) => roomKey(c) === r), my = l.filter((c) => queue.some((x) => x.id === c.id) && !done.has(c.id)).length; return (
            <button key={r} type="button" aria-pressed={room === r} onClick={() => { setRoom(r); setRoomOpen(false); }}>
              <b>{r === "-" ? "ยังไม่มีห้อง" : r}</b><small>{headN(l)} คน</small>
              {my > 0 && <span><em className="is-warn">นัดของฉันวันนี้ {my}</em></span>}
            </button>); })}
        </div>
      </Modal>

      <Modal open={!!ask} title="ขอคนแทน" onClose={() => setAsk(null)}
        footer={<><button className="btn-soft" onClick={() => setAsk(null)}>ยกเลิก</button><button className="btn-primary" disabled={busy || !ask?.reason.trim()} onClick={sendAsk}>{busy ? "กำลังส่ง…" : "ส่งคำขอ"}</button></>}>
        {ask && <div className="pk-form">
          <p className="pk-who-line"><b>{ask.c.resident_name}</b> · {dayLabel(ask.date)}{ask.date === tIso ? " (วันนี้)" : ""} · {timeOn(ask.c, ask.date) || "-"} น.</p>
          <p className="pk-meta">ระบบแจ้งผู้จัดการสาขาและฝ่ายขายให้หาคนทำแทน · นัดยังเป็นของคุณจนกว่าจะมีคนรับ</p>
          <p className="pk-sub">เหตุผล</p>
          <div className="pk-chips">{["ป่วย / ลา", "ติดงานอื่น", "เหตุฉุกเฉิน"].map((x) => <button key={x} type="button" aria-pressed={ask.reason === x} className={ask.reason === x ? "is-on" : ""} onClick={() => setAsk({ ...ask, reason: x })}>{x}</button>)}</div>
          <input value={ask.reason} onChange={(e) => setAsk({ ...ask, reason: e.target.value })} maxLength={200} placeholder="หรือพิมพ์เหตุผลเอง" aria-label="เหตุผลที่ขอคนแทน" />
        </div>}
      </Modal>
      <Modal open={!!hist} wide title={hist ? `การฟื้นฟู · ${hist.c.resident_name}` : ""} onClose={() => setHist(null)} footer={<button className="btn-primary" onClick={() => setHist(null)}>ปิด</button>}>
        {hist && <RehabTeam key={`${hist.c.id}${hist.start ?? ""}`} items={hist.items} own={isTherapist(user.role) ? discOf(user.role) : null} start={hist.start} evalFirst={hist.evals} evalOf={{ courseId: hist.c.id }} onEval={load} onEdit={ro ? undefined : (h) => setRecT({ courseId: hist.c.id, courseName: hist.c.name, used: hist.c.used, total: hist.c.total, residentName: hist.c.resident_name, edit: h })} />}
      </Modal>
      <Modal open={!!zoom} title="รูปภาพ" onClose={() => setZoom(null)} footer={<button className="btn-primary" onClick={() => setZoom(null)}>ปิด</button>}>
        {zoom && <img src={zoom} alt="รูปการฟื้นฟู" className="pk-zoom" />}
      </Modal>
      <PhysioRecordModal target={recT} testMode={testMode} onClose={() => setRecT(null)} onSaved={() => { const h = recT?.edit ? hist : null; setRecT(null); load(); setTick((n) => n + 1); if (h) openHist(h.c, { start: h.start, evals: h.evals }); }} />
      <PhysioTap b={linkB} today={tIso} cases={cases} therapists={d?.therapists ?? []} testMode={testMode} onClose={() => setLinkB(null)} onSaved={() => { setLinkB(null); load(); setTick((n) => n + 1); }} />
      <Modal open={!!appt} title={appt ? appt.c.resident_name : ""} onClose={() => setAppt(null)}
        footer={appt ? <>
          <button className="btn-soft" onClick={() => { const c = appt.c; setAppt(null); appt.doneAt ? openLast(c) : openHist(c); }}>{appt.doneAt ? "ดูสิ่งที่บันทึก" : "ดูบันทึกของทีม"}</button>
          {canRec && !appt.doneAt && !alreadyRecorded(appt.c, appt.date) && !(appt.date === tIso && !ro && visitOf(appt.c)) && !liveBy(appt.c) && !courseExpired(appt.c) && leftOf(appt.c) > 0 && <button className="btn-primary" onClick={() => { const { c, date } = appt; setAppt(null); open(c, undefined, date); }}>{appt.date < tIso ? "บันทึกย้อนหลัง" : "บันทึกการฟื้นฟู"}</button>}
          {!ro && appt.date === tIso && !appt.doneAt && visitOf(appt.c) && <button className="btn-primary" onClick={() => { const c = appt.c, v = visitOf(c)!; setAppt(null); open(c, v); }}>เขียนบันทึกต่อ</button>}
          <button className="btn-soft" onClick={() => setAppt(null)}>ปิด</button>
        </> : undefined}>
        {appt && !appt.doneAt && appt.date >= tIso && !(appt.date === tIso && visitOf(appt.c)) && <div className="mb-3">{reqBox(appt.c, appt.date, () => setAppt(null))}</div>}
        {appt && <div className="pk-form">
          <dl className="pk-kv">
            <dt>วันที่</dt><dd>{dayLabel(appt.date)}{appt.date === tIso ? " (วันนี้)" : ""}</dd>
            <dt>{appt.doneAt ? "บันทึกเมื่อ" : "เวลานัด"}</dt><dd>{appt.doneAt ?? `${timeOn(appt.c, appt.date) || "-"}${endOn(appt.c, appt.date) ? `–${endOn(appt.c, appt.date)}` : ""}`} น.{!appt.doneAt && appt.c.plan_minutes ? ` · ${minOn(appt.c, appt.date)} นาที` : ""}</dd>
            {!appt.doneAt && !alreadyRecorded(appt.c, appt.date) && lateCase(appt.c, appt.date) && <><dt>สถานะ</dt><dd className="is-late">เลยเวลา · ยังไม่ได้บันทึก</dd></>}
            <dt>ห้อง</dt><dd>{appt.c.room ? `${appt.c.room}${appt.c.bed ? ` · เตียง ${appt.c.bed}` : ""}` : "ยังไม่มีห้อง"}</dd>
            {!appt.doneAt && placeOn(appt.c, appt.date) && <><dt>ทำที่</dt><dd>{placeOn(appt.c, appt.date)}</dd></>}
            {!appt.doneAt && appt.c.plan_slots?.memo?.[appt.date] && <><dt>หมายเหตุ</dt><dd>{appt.c.plan_slots.memo[appt.date]}</dd></>}
            <dt>คอร์ส</dt><dd>{appt.c.name}</dd>
            {appt.c.sheet_slot?.[appt.date]?.no && <><dt>ตามชีต</dt><dd>{sheetSessionLabel(appt.c.sheet_slot[appt.date])}</dd></>}
            <dt>{appt.c.sheet_slot?.[appt.date]?.no ? "ในคอร์ส" : "ครั้งที่"}</dt><dd>{appt.c.plan_slots?.no?.[appt.date] ?? appt.n} จาก {appt.c.total}{appt.n > 0 && appt.n <= appt.c.total ? ` · ${appt.doneAt ? "" : "ทำแล้วจะ"}เหลือ ${appt.c.total - appt.n}` : ""}{appt.doneAt ? " · บันทึกแล้ว ✓" : appt.date > tIso ? " (ตามแผน)" : ""}</dd>
            {appt.c.hn && <><dt>HN</dt><dd>{appt.c.hn}</dd></>}
          </dl>
          {!appt.doneAt && appt.c.recent[0] && <div className="pk-last">
            ครั้งก่อน {appt.c.recent[0].at.slice(0, 5)}: {[appt.c.recent[0].pain ? `ปวด ${appt.c.recent[0].pain}` : "", appt.c.recent[0].mobility ?? ""].filter(Boolean).join(" · ") || "-"}
            {appt.c.recent[0].dx && <><br />วินิจฉัย: {appt.c.recent[0].dx}</>}
            {appt.c.recent[0].plan && <><br />แผน: {appt.c.recent[0].plan}</>}
          </div>}
          {payOf(appt.c) !== "free" && <p className={`pk-pay is-${payOf(appt.c)}`}>{payOf(appt.c) === "paid" ? "✓ " : ""}{PAY_TEXT[payOf(appt.c)]}</p>}
        </div>}
      </Modal>
      <button type="button" className="pk-refresh" onClick={watch?.reload ?? load} aria-label="โหลดเคสใหม่"><Icon name="history" className="h-4 w-4" /> โหลดใหม่</button>
    </>
  );
}
