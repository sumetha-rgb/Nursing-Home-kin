"use client";
import { usePushRefresh } from "@/lib/pushRefresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DataTable, PageHeader, Section, Select, Tabs } from "@/components/ui";
import CsvIcon from "@/components/CsvIcon";
import { SearchMulti, SearchSelect } from "@/components/SearchSelect";
import { OptionSettings } from "@/components/OptionSettings";
import PhysioAssign from "@/components/care/PhysioAssign";
import PhysioHistoryModal from "@/components/care/PhysioHistoryModal";
import PhysioReassign from "@/components/care/PhysioReassign";
import PhysioSlot from "@/components/care/PhysioSlot";
import PhysioCalendar from "@/components/care/PhysioCalendar";
import PhysioBook, { BookTarget } from "@/components/care/PhysioBook";
import PhysioAvail from "@/components/care/PhysioAvail";
import PhysioBlockDialog, { BlockTarget } from "@/components/care/PhysioBlock";
import PhysioHoursDialog, { HoursTarget } from "@/components/care/PhysioHours";
import ResidentProfile from "@/components/care/ResidentProfile";
import PhysioSheet from "@/components/care/PhysioSheet";
import { SHEET_BRANCHES, unitDisc } from "@/lib/rehabSheet";
import PhysioCloseCourse, { CloseTarget } from "@/components/care/PhysioCloseCourse";
import Icon from "@/components/Icon";
import PhysioLink from "@/components/care/PhysioLink";
import PhysioTap, { caseTarget } from "@/components/care/PhysioTap";
import PhysioRecordModal, { type RecordTarget } from "@/components/care/PhysioRecord";
import PhysioCarry, { type CarryTarget } from "@/components/care/PhysioCarry";
import { courseExpired, discTag, staffTag, teamOf, teamText, timeOn } from "@/lib/physio";
import { useSession } from "@/lib/session";
import { DISC_TH, DISCS, type Disc } from "@/lib/roles";
import { can } from "@/lib/perms";
import { useBranchNames } from "@/lib/branches";
import { downloadCsv } from "@/lib/store";
import { useApp } from "@/lib/app";
import { DAY_FULL, dowOf, leftOf, recorded, loadOf, onDate, type PhysioBlock, PhysioBoard, PhysioCase, payOf, PayState, schedOf, schedText, TRACK_TEXT, trackRows, TrackRow, TrackStatus, weekDates, addDays, dayLabel } from "@/lib/physio";

/**
 * ตารางทีมฟื้นฟู (เมนูงานดูแล): จ่ายเคสให้นักบำบัด · ตารางสัปดาห์รายคน · ภาระงาน · ผลงานเดือนนี้
 *  ข้อมูลจาก /api/clinic?op=physio_board · จ่ายเคสได้เมื่อมีสิทธิ์ "จ่ายเคสทีมฟื้นฟู"
 */
/** ใบแจ้งหนี้ของคอร์ส (คอลัมน์ในตารางเคสทั้งหมด) */
const PAY_SHORT: Record<PayState, string> = { free: "คอร์สฟรี", carry: "คอร์สยกมา", none: "ยังไม่ออกใบ", open: "ออกใบแล้ว · รอชำระ", paid: "ชำระแล้ว" };

/** แท็บของหน้าตารางทีมฟื้นฟู */
/** ชื่อแท็บ: ตารางงานทีมฟื้นฟู (นัดทั้งหมด) · ตารางว่างทีมฟื้นฟู (ใครว่างวันไหน) */
const PAGES = ["ตารางงานทีมฟื้นฟู", "ตารางว่างทีมฟื้นฟู", "ติดตามการส่งงาน", "เคสทั้งหมด", "ผลงานเดือนนี้"];

/** เฉพาะสาขาที่ยังจัดตารางใน Google Sheet (lib/rehabSheet) */
const SHEET_TAB = "เชื่อม Google Sheet";

export function Physio() {
  const { user } = useSession();
  const global = user?.role === "Global Admin";
  const canAssign = can(user, "physio.assign");
  const branches = useBranchNames();
  const [branch, setBranch] = useState("");
  const br = global ? branch : user?.branch ?? "";
  const sheetTab = canAssign && SHEET_BRANCHES.includes(br);
  const [d, setD] = useState<PhysioBoard | null>(null);
  const [pick, setPick] = useState<PhysioCase | null>(null);
  /** แท็บของหน้า (หน้ายาว 6 ส่วน → แยกเป็น 4 แท็บ) */
  const [pg, setPg] = useState("ตารางงานทีมฟื้นฟู");
  /** ติดตามการส่งงาน: ช่วงวัน · นักบำบัด · สถานะ · ประวัติที่เปิดดู */
  const [trk, setTrk] = useState("สัปดาห์นี้");
  const [trkWho, setTrkWho] = useState<string[]>([]);
  const [trkSt, setTrkSt] = useState("");
  /** กรองตามผู้รับบริการ (ชื่อ) */
  const [trkRes, setTrkRes] = useState("");
  /** โปรไฟล์ผู้รับบริการ (เปิดที่แท็บทีมฟื้นฟู) */
  const [prof, setProf] = useState<string | null>(null);
  /** ปิดคอร์ส (ผู้จัดการสาขา/ผู้บริหาร) */
  const [closeT, setCloseT] = useState<CloseTarget | null>(null);
  /** ปิดคอร์สได้: ผู้จัดการสาขา ผู้บริหาร ฝ่ายขาย/แคชเชียร์ */
  const boss = can(user, "billing");
  const { toast } = useApp();
  const [hist, setHist] = useState<{ id: string; name: string } | null>(null);
  /** เพิ่มคอร์สยกมา */
  const [carry, setCarry] = useState<CarryTarget | null>(null);
  /** กดนัดสีฟ้าจากชีต = ผูกคน/คอร์สให้ (นักบำบัดบันทึกใน KinApp) */
  const [linkB, setLinkB] = useState<PhysioBlock | null>(null);
  const [recT, setRecT] = useState<RecordTarget | null>(null);
  /** หน้าต่างย้ายเคส (ปุ่มบนหัวหน้า) */
  const [mv, setMv] = useState(false);
  /** นัดเดียว (คนทำแทนเฉพาะวัน) */
  const [slot, setSlot] = useState<{ c: PhysioCase; date: string } | null>(null);
  /** วางนัด / ย้ายนัด (ปฏิทิน) */
  const [book, setBook] = useState<BookTarget | null>(null);
  /** ตั้งนักบำบัดไม่ว่าง (ตารางว่าง) */
  const [blk, setBlk] = useState<BlockTarget | null>(null);
  /** ตั้งเวลางานนักบำบัด */
  const [hrsT, setHrsT] = useState<HoursTarget | null>(null);
  /** ดูทั้งทีม / เฉพาะนักกายภาพบำบัด (PT) / เฉพาะนักกิจกรรมบำบัด (OT) */
  const [disc, setDisc] = useState<"" | Disc>("");
  const load = useCallback((): Promise<void> => {
    return fetch(`/api/clinic?op=physio_board${br ? `&branch=${encodeURIComponent(br)}` : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((x) => setD(x ?? { cases: [], therapists: [], today: [], month: [], date: "" })).catch(() => {});
  }, [br]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!sheetTab) setPg((x) => (x === SHEET_TAB ? PAGES[0] : x)); }, [sheetTab]);
  // ได้แจ้งเตือนเรื่องกายภาพ (เช่น นักบำบัดขอคนแทน) = ดึงตารางใหม่ทันที
  usePushRefresh((t) => t.startsWith("physio"), load);

  const cases = useMemo(() => d?.cases ?? [], [d]);
  const today = d?.date ? dowOf(d.date) : -1;
  const doneIds = new Set((d?.today ?? []).map((x) => x.course_id));
  const low = cases.filter((c) => leftOf(c) <= 2);
  const unpaid = cases.filter((c) => payOf(c) === "none");
  const tIso = d?.date ?? new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const todayPlan = cases.filter((c) => (c.therapist_id || c.sheet?.includes(tIso)) && onDate(schedOf(c), tIso));
  /** วันจันทร์–อาทิตย์ของสัปดาห์นี้ (ตารางสัปดาห์ใช้วันที่จริง รองรับนัดแบบเลือกวันเอง) */
  /** สัปดาห์นี้ (ใช้กับติดตามการส่งงาน) · wk = สัปดาห์ที่กำลังดูในตาราง */
  const wk0 = weekDates(tIso);
  // แถวของตาราง = นักบำบัดในสาขา + คนที่มีเคสอยู่แต่ไม่อยู่ในรายชื่อแล้ว (ย้ายสาขา/ลาออก)
  // แถวของตาราง = นักบำบัดของสาขาที่เลือก (ทุกสาขา = ทุกคน) + คนสาขาอื่นที่มาทำเคสที่นี่ + คนที่ไม่อยู่ในทีมแล้วแต่ยังมีเคส
  const withCase = new Set(cases.flatMap((c) => teamOf(c).map((t) => t.id)));
  // ชื่อมีป้าย PT/PTA (ผู้ช่วย)/OT ตามตำแหน่ง · author = ชื่อจริง (เทียบกับผู้บันทึก)
  const tagOf = (role: string) => { const t = staffTag(role); return t ? ` · ${t}` : ""; };
  const rows = [...(d?.therapists ?? []).filter((t) => (!br || t.branch === br || withCase.has(t.id)) && (!disc || discTag(t.role) === disc))
      .map((t) => ({ id: t.id, name: (br && t.branch !== br ? `${t.name} · 📍${t.branch}` : t.name) + tagOf(t.role), branch: t.branch, author: t.name })),
    ...(disc ? [] : [...new Map(cases.filter((c) => c.therapist_id && !d?.therapists.some((t) => t.id === c.therapist_id)).map((c) => [c.therapist_id!, { id: c.therapist_id!, name: `${c.therapist_name} (ไม่อยู่ในทีมแล้ว)`, branch: c.branch_name, author: c.therapist_name ?? "" }])).values()])];
  const roleMap = Object.fromEntries((d?.therapists ?? []).map((t) => [t.id, t.role]));
  const nDisc = (x: Disc) => (d?.therapists ?? []).filter((t) => (!br || t.branch === br || withCase.has(t.id)) && discTag(t.role) === x).length;
  /** รหัสผู้รับบริการของแถวติดตาม (จากคอร์ส · คอร์สที่ครบแล้วเทียบชื่อ) */
  const residentOf = (x: TrackRow) => cases.find((c) => c.id === x.caseId)?.resident_id ?? cases.find((c) => c.resident_name === x.resident)?.resident_id ?? null;
  /** บันทึกแทนนักบำบัดจากตารางได้เลย (ผู้จัดการสาขา ผู้บริหาร หัวหน้าที่มีสิทธิ์บันทึกการฟื้นฟู) */
  const canRec = can(user, "physio.record");
  const recOk = (c: PhysioCase, date = tIso) => canRec && leftOf(c) > 0 && !courseExpired(c) && !(date === tIso ? d?.today.some((t) => t.course_id === c.id) : d?.log?.some((t) => t.course_id === c.id && t.date === date)) && !(d?.visits ?? []).some((v) => v.course_id === c.id && v.therapist_id !== user?.id);
  const openRow = (x: TrackRow) => {
    const c = cases.find((k) => k.id === x.caseId);
    if (x.status === "done" && x.caseId) return setHist({ id: x.caseId, name: x.resident });
    // นัดย้อนหลังเปิดแบบบันทึกโดยตรง ไม่เปิดให้แก้แผนของวันก่อน
    if (c && d && (!canAssign || x.date < tIso || c.sheet?.includes(x.date)) && recOk(c, x.date)) return setRecT(caseTarget(c, tIso, user, d.therapists, undefined, undefined, x.date));
    if (x.status === "noRecord" && x.caseId) return setHist({ id: x.caseId, name: x.resident });
    if (c && canAssign) { if (x.date >= (d?.date ?? "")) setSlot({ c, date: x.date }); else setPick(c); }
  };
  const todayIso = d?.date ?? new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  /** ลากนัดในปฏิทิน = ย้ายทันที (วัน เวลา คนทำ) · แถบแจ้งมีปุ่มเลิกทำ 10 วินาที · เวลาชน/ไม่ว่าง server ปฏิเสธ นัดกลับที่เดิม */
  const moveNow = async (x: TrackRow, date: string, time: string, tid?: string) => {
    const was = x.therapistId ?? "", to = tid ?? was;
    const send = async (body: object) => {
      const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "slot_move", courseId: x.caseId, ...body }) }).catch(() => null);
      return r?.ok ? "" : ((await r?.json().catch(() => null))?.error as string) || "เชื่อมต่อระบบไม่ได้ ลองใหม่อีกครั้ง";
    };
    const nameOf = (id: string) => d?.therapists.find((t) => t.id === id)?.name ?? x.therapist;
    const text = (dt: string, t: string, id: string) => `${dt === x.date && dt === date ? "" : `${dayLabel(dt)} `}${t || "ไม่ระบุเวลา"}${to !== was ? ` ${nameOf(id)}` : ""}`;
    const err = await send({ from: x.date, to: date, time, therapistId: to });
    if (err) { toast({ type: "warn", title: "ย้ายนัดไม่ได้", detail: err }); return load(); }
    // เลิกทำได้เมื่อที่เดิมยังลงนัดได้ (นัดที่เลยวันแล้ว หรือเดิมไม่มีคนทำ/ไม่มีเวลา ย้อนไม่ได้)
    const undo = x.date >= todayIso && was && x.time ? { label: "เลิกทำ", run: async () => {
      const e2 = await send({ from: date, to: x.date, time: x.time, therapistId: was });
      toast(e2 ? { type: "warn", title: "เลิกทำไม่ได้", detail: e2 } : { type: "edit", title: `นัด ${x.resident} กลับที่เดิมแล้ว`, detail: text(x.date, x.time, was) });
      load();
    } } : undefined;
    toast({ type: "edit", title: `ย้ายนัด ${x.resident} แล้ว`, detail: `${text(x.date, x.time, was)} → ${text(date, time, to)} · แจ้งใน KinApp แล้ว`, action: undo, ms: 10_000 });
    return load();
  };
  /** สถานะเคส (แยกจากใบแจ้งหนี้): ใกล้หมด / อยู่ระหว่างคอร์ส · คอร์สเป็นงานของทีม ไม่มีการจ่ายเคสรายคน */
  const caseState = (c: PhysioCase) => leftOf(c) <= 2 ? `ใกล้หมด · เหลือ ${leftOf(c)} ครั้ง` : "อยู่ระหว่างคอร์ส";
  const statusOf = (c: PhysioCase) => payOf(c) === "none" ? "ยังไม่ออกใบแจ้งหนี้" : leftOf(c) <= 2 ? `ใกล้หมด (เหลือ ${leftOf(c)})` : "อยู่ระหว่างคอร์ส";

  const exportMonth = () => {
    downloadCsv(`ทีมฟื้นฟู-ผลงานเดือนนี้${br ? `-${br}` : ""}`, ["นักบำบัด / ผู้บันทึก", "จำนวนครั้งที่บันทึกเดือนนี้", "เคสที่รับผิดชอบ", "ชั่วโมงตามแผนต่อสัปดาห์"],
      [...new Set([...rows.map((r) => r.author), ...(d?.month ?? []).map((m) => m.author)])].map((name) => {
        const r = rows.find((x) => x.author === name), l = r ? loadOf(cases, r.id) : { cases: 0, hours: 0 };
        return [name, String(d?.month.find((m) => m.author === name)?.n ?? 0), String(l.cases), String(l.hours)];
      }));
  };
  const exportCases = () => downloadCsv(`ทีมฟื้นฟู-เคสทั้งหมด${br ? `-${br}` : ""}`, ["ผู้รับบริการ", "สาขา", "ห้อง", "คอร์ส", "ใช้ไป", "ทั้งหมด", "เหลือ", "นักบำบัด", "วัน", "เวลา", "นาที", "สถานะ"],
    cases.map((c) => [c.resident_name, c.branch_name, c.room ?? "-", c.name, String(c.used), String(c.total), String(leftOf(c)), c.therapist_name ?? "-", schedText(c) || "-", c.plan_time ?? "-", String(c.plan_minutes ?? "-"), statusOf(c)]));

  return (
    <>
      <PageHeader title="ตารางทีมฟื้นฟู" sub={canAssign ? "คอร์สที่ซื้อแล้วเป็นงานของทีม · กดช่องว่างในตารางเพื่อลงนัดให้นักบำบัด" : "เคสและตารางของนักบำบัด"}
        actions={<>
          {(canAssign || user?.role === "Branch Admin" || user?.role === "Global Admin" || user?.role === "Cashier") && <button className="btn-soft" title="เพิ่มคอร์สที่ซื้อและทำไปบ้างแล้วก่อนใช้ระบบ" onClick={() => setCarry({})}><Icon name="plus" className="h-4 w-4" /> คอร์สยกมา</button>}
          {canAssign && <button className="btn-soft" title="ย้ายเคสทั้งหมดของนักบำบัดคนหนึ่งไปให้อีกคน (ลา ลาออก ย้ายสาขา)" onClick={() => setMv(true)}>⇄ ย้ายเคส</button>}
          <button className="btn-soft" onClick={exportCases}><CsvIcon /> เคสทั้งหมด</button>
          <button className="btn-soft" onClick={exportMonth}><CsvIcon /> ผลงานเดือนนี้</button>
          <OptionSettings group="physio" />
        </>} />
      {global && <div className="mb-4 max-w-xs"><Select aria-label="เลือกสาขา" placeholder="ทุกสาขา" options={branches} value={branch} onChange={setBranch} /></div>}
      {!d ? <p className="py-10 text-center text-sm text-gold-500">กำลังโหลด…</p> : <div className="space-y-5">
        <div className="pt-stats">
          <div><b>{cases.filter((c) => leftOf(c) > 0).length}</b><span>คอร์สของทีมที่ยังเหลือครั้ง</span></div>
          <div className={low.length ? "is-warn" : ""}><b>{low.length}</b><span>คอร์สใกล้หมด (เหลือ ≤ 2) · แจ้งญาติ</span></div>
          <div className={unpaid.length ? "is-warn" : ""}><b>{unpaid.length}</b><span>คอร์สที่แคชเชียร์ยังไม่ออกใบแจ้งหนี้ · ทำได้แล้ว</span></div>
          <div className="is-good"><b>{d.today.length}<small> / {todayPlan.length}</small></b><span>ทำแล้ววันนี้ / ตามแผนวัน{DAY_FULL[today] ?? ""}</span></div>
        </div>

        <div className="pt-pages"><Tabs tabs={sheetTab ? [...PAGES, SHEET_TAB] : PAGES} value={pg} onChange={setPg} /></div>
        {pg === SHEET_TAB && sheetTab && <PhysioSheet branch={br} onChanged={load} />}
        {pg !== SHEET_TAB && <div className="disc-pick" role="group" aria-label="เลือกดูตามวิชาชีพ">
          {([["", "ทั้งทีม", DISCS.reduce((s, x) => s + nDisc(x), 0)] as const, ...DISCS.filter((x) => x === "PT" || nDisc(x) > 0 || disc === x).map((x) => [x, `${x} ${DISC_TH[x]}`, nDisc(x)] as const)]).map(([k, t, n]) => (
            <button key={k || "all"} type="button" aria-pressed={disc === k} className={disc === k ? "is-selected" : ""} onClick={() => setDisc(k)}>{t} <small>{n}</small></button>))}
        </div>}

        {pg === "ตารางงานทีมฟื้นฟู" && <>
        <Section title="ตารางงานทีมฟื้นฟู" sub={canAssign ? "กดช่องว่างเพื่อลงนัด · ลากนัดไปช่องใหม่เพื่อย้ายเวลาหรือเปลี่ยนคนทำทันที · กดนัดเพื่อดูรายละเอียดหรือยกเลิก" : "นัดของนักบำบัดทุกคน"}>
          <PhysioCalendar d={d} cases={cases} therapists={rows} today={todayIso} canAssign={canAssign} openAll={canRec} onOpen={openRow} onlyIds={disc ? new Set([...rows.map((r) => r.id), ...(d.sheets ?? []).flatMap((s) => s.nicks ?? []).filter((n) => unitDisc(n.unit) === disc).map((n) => n.id)]) : null} onBlock={canAssign || canRec ? setLinkB : undefined}
            onAdd={(date, time, tid) => setBook({ mode: "add", date, time, tid })}
            onMove={moveNow} onBadDrop={(why) => toast({ type: "warn", title: "ย้ายมาตรงนี้ไม่ได้", detail: `${why} · นัดอยู่ที่เดิม` })} />
        </Section>
        </>}

        {pg === "ตารางว่างทีมฟื้นฟู" && <Section title="ตารางว่างทีมฟื้นฟู" sub="ดูว่านักบำบัดคนไหนว่างวันไหน · ตั้งวันลาล่วงหน้าได้ · เลือกเคสเพื่อดูเฉพาะคนที่ว่าง">
          <PhysioAvail cases={cases} therapists={rows} today={todayIso} branch={br || undefined} canAssign={canAssign} blocks={d.blocks} hrIds={d.hrIds} onBook={(date, time, cid, tid) => setBook({ mode: "add", date, time, cid, tid })}
            onBlock={(tid, tname, date) => setBlk({ tid, tname, date })} hours={d.hours} onHours={(tid, tname) => setHrsT({ tid, tname })} />
        </Section>}

        {pg === "ติดตามการส่งงาน" && (() => {
          // ติดตามการส่งงาน: นัดทุกนัดในช่วงที่เลือก พร้อมสถานะ · กดดูสิ่งที่บันทึกได้
          const range = trk === "วันนี้" ? [tIso, tIso] : trk === "สัปดาห์ก่อน" ? [addDays(wk0[0], -7), addDays(wk0[0], -1)] : trk === "30 วันล่าสุด" ? [addDays(tIso, -29), tIso] : [wk0[0], wk0[6]];
          const inRange = trackRows(d, range[0], range[1]);
          const resNames = [...new Set(inRange.map((x) => x.resident))].sort((a, b) => a.localeCompare(b, "th"));
          const trkIn = trkWho.filter((id) => rows.some((r) => r.id === id));
          const all = inRange.filter((x) => (!trkIn.length || (!!x.therapistId && trkIn.includes(x.therapistId))) && (!trkRes || x.resident === trkRes));
          const list = all.filter((x) => !trkSt || x.status === trkSt);
          // ที่ถึงกำหนด = ทำแล้ว + ไม่ได้ทำ + เช็คอินไม่บันทึก (ไม่นับนัดวันนี้ที่ยังรอทำ และนัดข้างหน้า)
          const due = all.filter((x) => x.status === "done" || x.status === "missed" || x.status === "noRecord");
          const doneN = due.filter((x) => x.status === "done").length, missN = due.filter((x) => x.status === "missed" || x.status === "noRecord").length;
          const pct = due.length ? Math.round((doneN / due.length) * 100) : null;
          const exportTrack = () => downloadCsv(`ทีมฟื้นฟู-ติดตามการส่งงาน-${range[0]}-ถึง-${range[1]}${br ? `-${br}` : ""}`, ["วันที่", "เวลานัด/บันทึก", "ผู้รับบริการ", "นักบำบัด", "สถานะ", "ผู้บันทึก", "เวลาเช็คอิน/บันทึก"],
            list.map((x) => [x.date, x.time, x.resident, x.therapist, TRACK_TEXT[x.status], x.author ?? "", x.at ?? ""]));
          return (
            <Section title="ติดตามการส่งงาน" sub="นัดที่วางไว้ เทียบกับที่นักบำบัดบันทึกจริง · &quot;ไม่ได้ทำ&quot; เริ่มนับจากวันที่มอบเคสหรือแก้แผนครั้งล่าสุด"
              actions={<><Tabs tabs={["วันนี้", "สัปดาห์นี้", "สัปดาห์ก่อน", "30 วันล่าสุด"]} value={trk} onChange={setTrk} /><button className="btn-soft" onClick={exportTrack}><CsvIcon /> ส่งออก</button></>}>
              <div className="pt-trk-sum">
                <span><b>{due.length}</b> นัดที่ถึงกำหนด</span>
                <span className="is-done"><b>{doneN}</b> ทำแล้ว</span>
                <span className={missN ? "is-miss" : ""}><b>{missN}</b> ไม่ได้ทำ / ไม่บันทึก</span>
                <span><b>{pct === null ? "-" : `${pct}%`}</b> ทำตามนัด</span>
                <span className="pc-pick"><SearchMulti ariaLabel="นักบำบัด (เลือกได้หลายคน)" placeholder="นักบำบัดทุกคน · พิมพ์ค้นหา" unit="คน" value={trkIn} onChange={setTrkWho} items={rows.map((r) => ({ value: r.id, label: r.name }))} /></span>
                <span className="pc-pick"><SearchSelect ariaLabel="ผู้รับบริการ" placeholder="ผู้รับบริการทุกคน · พิมพ์ค้นหา" value={trkRes} onChange={setTrkRes} items={resNames.map((n) => ({ value: n, label: n }))} /></span>
                <select aria-label="สถานะ" value={trkSt} onChange={(e) => setTrkSt(e.target.value)} className="!w-auto"><option value="">ทุกสถานะ</option>{(Object.keys(TRACK_TEXT) as TrackStatus[]).map((k) => <option key={k} value={k}>{TRACK_TEXT[k]}</option>)}</select>
              </div>
              <DataTable search={false} columns={["วันที่", "เวลา", "ผู้รับบริการ", "นักบำบัด", "สถานะ", "ผู้บันทึก"]}
                rows={list.map((x) => [dayLabel(x.date), x.time || "-", x.resident, x.therapist, x.status, x.author ? `${x.author} · ${x.at}` : x.status === "noRecord" ? `เช็คอิน ${x.at}` : "-"])}
                render={(k, col, value) => (col === 4 ? <span className={`pt-st is-${value}`}>{TRACK_TEXT[value as TrackStatus]}</span>
                  : col === 2 && residentOf(list[k]) ? <button type="button" className="pt-reslink" title="ดูข้อมูลผู้รับบริการ (แท็บทีมฟื้นฟู)" onClick={() => setProf(residentOf(list[k]))}>{value}</button> : undefined)}
                actions={[{ label: "ดูรายละเอียด", hidden: (k) => !list[k].caseId || !["done", "noRecord"].includes(list[k].status), onClick: (k) => setHist({ id: list[k].caseId!, name: list[k].resident }) },
                  { label: "ข้อมูลผู้รับบริการ", more: true, hidden: (k) => !residentOf(list[k]), onClick: (k) => setProf(residentOf(list[k])) }]}
                empty="ไม่มีนัดในช่วงนี้" />
            </Section>
          );
        })()}

        {pg === "เคสทั้งหมด" && <Section title={`เคสทั้งหมด (${cases.length})`} sub="คอร์สที่ยังเหลือครั้ง">
          <DataTable columns={["ผู้รับบริการ", "ห้อง", "คอร์ส", "ใช้ไป", "นักบำบัด", "วัน · เวลา", "ใบแจ้งหนี้", "สถานะเคส"]}
            rows={cases.map((c) => [c.resident_name, c.room ?? "-", c.name, `${c.used}/${c.total}`, teamText(c, roleMap) || "-", c.plan_time ? `${schedText(c)} ${c.plan_time} (${c.plan_minutes ?? 60} น.)` : "-", payOf(c), caseState(c)])}
            render={(row, col, value) => col === 0 ? <button type="button" className="pt-reslink" title="ดูข้อมูลผู้รับบริการ (แท็บทีมฟื้นฟู)" onClick={() => setProf(cases[row].resident_id)}>{value}</button>
              : col === 6 ? <span className={`pt-pay is-${value}`}>{value === "paid" ? "✓ " : ""}{PAY_SHORT[value as PayState]}</span>
              : col === 7 ? <span className={`pt-st is-${!cases[row].therapist_id ? "noRecord" : leftOf(cases[row]) <= 2 ? "todo" : "done"}`}>{value}</span> : undefined}
            actions={[{ label: "ประวัติ", hidden: (k) => recorded(cases[k]) === 0, onClick: (k) => setHist({ id: cases[k].id, name: cases[k].resident_name }) },
              { label: "ข้อมูลผู้รับบริการ", more: true, onClick: (k) => setProf(cases[k].resident_id) },
              ...(boss ? [{ label: "ปิดคอร์ส (ไม่ทำต่อ)", more: true, danger: true, hidden: (k: number) => recorded(cases[k]) === 0, onClick: (k: number) => { const c = cases[k]; setCloseT({ id: c.id, name: c.name, used: c.used, total: c.total, resident: c.resident_name, billed: c.billed, team: teamText(c) || undefined }); } }] : []), ...(canAssign ? [{ label: "จ่ายเคส", onClick: (k: number) => setPick(cases[k]) }] : [])]} empty="ยังไม่มีคอร์สทีมฟื้นฟูที่ใช้ได้" />
        </Section>}

        {pg === "ผลงานเดือนนี้" && <Section title="ผลงานเดือนนี้" sub="นักบำบัดแต่ละคนทำไปกี่ครั้ง (ทำ 1 ครั้ง = หักคอร์ส 1 ครั้ง) · ชั่วโมง = จากตอนถ่ายรูปเริ่มงาน ถึงตอนกดบันทึก · ทำแทน = ทำเคสของคนอื่น"
          actions={d.month.length ? <button className="btn-soft" onClick={() => downloadCsv(`ผลงานทีมฟื้นฟู-${d.date.slice(0, 7)}${br ? `-${br}` : ""}`, ["นักบำบัด", "ครั้ง", "ชั่วโมง", "เคส", "ทำแทน (ครั้ง)"], d.month.map((m) => [m.author, String(m.n), String(m.hours ?? 0), String(m.cases ?? 0), String(m.sub ?? 0)]))}><CsvIcon /> ส่งออกให้บัญชี</button> : undefined}>
          {d.month.length === 0 ? <p className="rounded-xl bg-cream-50 px-4 py-6 text-center text-sm text-gold-600">ยังไม่มีบันทึกการฟื้นฟูเดือนนี้</p> : (
            <DataTable search={false} columns={["นักบำบัด", "ครั้ง", "ชั่วโมง", "เคส", "ทำแทน"]}
              rows={d.month.map((m) => [m.author, String(m.n), (m.hours ?? 0).toFixed(1), String(m.cases ?? 0), String(m.sub ?? 0)])} />
          )}
        </Section>}
      </div>}
      <PhysioCarry target={carry} onClose={() => setCarry(null)} onSaved={load} />
      {canRec ? <PhysioTap b={linkB} today={todayIso} cases={d?.cases ?? []} therapists={d?.therapists ?? []} onClose={() => setLinkB(null)} onSaved={() => { setLinkB(null); load(); }} />
        : <PhysioLink b={linkB} today={todayIso} cases={d?.cases ?? []} onClose={() => setLinkB(null)} onDone={(c) => { setLinkB(null); load(); toast(`ผูก ${c.resident_name} กับ ${c.name} แล้ว · นักบำบัดบันทึกได้จาก KinApp`); }} />}
      <PhysioRecordModal target={recT} onClose={() => setRecT(null)} onSaved={() => { setRecT(null); load(); }} />
      <PhysioCloseCourse target={closeT} onClose={() => setCloseT(null)} onDone={load} />
      <ResidentProfile id={prof} initialTab="ทีมฟื้นฟู" onClose={() => { setProf(null); load(); }} />
      <PhysioHistoryModal courseId={hist?.id ?? null} title={hist?.name ?? ""} onClose={() => setHist(null)} />
      <PhysioSlot target={slot} blocks={d?.blocks} cases={cases} therapists={d?.therapists ?? []} today={todayIso} doneToday={!!slot && doneIds.has(slot.c.id)} onRecord={slot && recOk(slot.c, slot.date) ? () => { const { c, date } = slot; setSlot(null); setRecT(caseTarget(c, todayIso, user, d?.therapists ?? [], undefined, undefined, date)); } : undefined} onClose={() => setSlot(null)} onSaved={load} onEditPlan={(c) => setPick(c)} onMove={(c, date) => setBook({ mode: "move", c, from: date, date, time: timeOn(c, date) })} />
      <PhysioBook target={book} branch={br} doneIds={new Set((d?.today ?? []).flatMap((x) => (x.course_id ? [x.course_id] : [])))} cases={cases} therapists={d?.therapists ?? []} today={todayIso} blocks={d?.blocks} hours={d?.hours} onClose={() => setBook(null)} onSaved={load} />
      <PhysioBlockDialog target={blk} blocks={d?.blocks ?? []} today={todayIso} onClose={() => setBlk(null)} onSaved={load} />
      <PhysioHoursDialog target={hrsT} hours={d?.hours ?? []} onClose={() => setHrsT(null)} onSaved={load} />
      <PhysioReassign open={mv} cases={cases} therapists={d?.therapists ?? []} branch={br} onClose={() => setMv(false)} onSaved={load} />
      <PhysioAssign c={pick} cases={cases} therapists={d?.therapists ?? []} today={todayIso} blocks={d?.blocks} hours={d?.hours} doneToday={!!pick && doneIds.has(pick.id)} onClose={() => setPick(null)} onSaved={load} />
    </>
  );
}
