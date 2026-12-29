"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../Icon";
import CsvIcon from "../CsvIcon";
import { MenuButton, Modal } from "../ui";
import { downloadCsv } from "@/lib/store";
import { csvSpan, scheduleGrid, scheduleList } from "@/lib/physioCsv";
import { SearchMulti, SearchSelect } from "../SearchSelect";
import PhysioFolks from "./PhysioFolks";
import { dayLabel, type PhysioBlock, minOn, addDays, addMonth, DAY_FULL, DAY_TH, dowOf, monthCells, monthLabel, PhysioBoard, PhysioCase, TRACK_TEXT, trackRows, TrackRow, TrackStatus, WEEK, weekDates, blockHit, blockText, clashWord, wishOn, discTag, staffTag, hoursOn, placeOn, busyCases, onDate, schedOf } from "@/lib/physio";
import { DISCS } from "@/lib/roles";
import { isNick, nameKey, unitDisc } from "@/lib/rehabSheet";
import { useApp } from "@/lib/app";

/**
 * ปฏิทินกายภาพ (26 พ.ย. 2569) · แบบปฏิทินนัด: เดือน / สัปดาห์
 *  สัปดาห์ = ตารางเวลา (แถวชั่วโมง × คอลัมน์วัน) การ์ดนัดยาวตามนาทีของคอร์ส · เดือน = ช่องวัน แสดง 2 นัดแรก + "+N งานที่เหลือ" (กดไปดูสัปดาห์นั้น)
 *  การ์ด: เวลาเริ่ม–สิ้นสุด + นักบำบัด / ผู้รับบริการ · สีตามสถานะ (ทำแล้ว เขียว · ไม่ได้ทำ แดง · ไม่บันทึก ส้ม · นัดไว้/รอทำ น้ำเงิน)
 *  ตัวกรอง: นักบำบัด (เลือกได้หลายคน · ไม่เลือก = ทุกคน) · ผู้รับบริการ · สถานะ · ล้างตัวกรอง · พิมพ์ · ‹ วันนี้ ›
 *  กดนัด = เปลี่ยนคนทำ ย้ายวัน/เวลา ยกเลิก หรือแก้แผน (ผู้จัดการสาขา แคชเชียร์ · สิทธิ์ จ่ายเคสทีมฟื้นฟู)
 *  กดช่องว่าง (วัน + เวลา) = วางนัดใหม่ · กดค้างที่นัดแล้วลาก = ย้ายนัด (เมาส์: กดแล้วลาก · มือถือ: กดค้างครู่หนึ่งแล้วลาก) · ปล่อย = ย้ายทันที ไม่มีหน้าต่างยืนยัน (22 ธ.ค. 2569 · เลิกทำได้จากแถบแจ้ง) · ลากข้ามคอลัมน์ = เปลี่ยนคนทำด้วย
 *  ช่องที่วางไม่ได้ (นอกเวลางาน ไม่ว่าง มีนัดอื่นทับ วันที่ผ่านไปแล้ว) = การ์ดแดงพร้อมเหตุผล ปล่อยแล้วไม่ย้าย · server ตรวจซ้ำ
 *  รายวัน / สัปดาห์แบบชีต (ตามตารางทีมใน Google Sheet): คอลัมน์ต่อนักบำบัด หัวคอลัมน์ = หน่วย ชื่อ เวลางาน · แถวทีละ 15 นาที
 *   การ์ด = ห้อง+ชื่อ / PT ครั้งที่/ทั้งหมด · ห้องที่ทำ / หมายเหตุ (ตั้งในหน้าต่างนัด)
 *  ย้ายได้: นัดที่ยังไม่ทำ และนัดที่ไม่ได้ทำ (ย้ายไปวันนี้หรือข้างหน้าเป็นนัดชดเชย) · นัดที่บันทึกแล้วมีลายขีดขาว
 */
/** px ต่อชั่วโมง: รายวัน/แบบชีตสูงกว่า ให้การ์ดนัดสั้น (30–45 นาที) อ่านออก */
const HOUR_WEEK = 66, HOUR_DAY = 96;
const toMin = (t: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(t ?? ""); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
const hm = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
/** ช่องที่นัดถูกลากไป · tid = คอลัมน์นักบำบัด (มุมมองที่ไม่แยกคน = undefined) · bad = วางไม่ได้เพราะอะไร */
type Drop = { x: TrackRow; date: string; time: string; tid?: string; bad: string };
const tone = (s: TrackStatus) => (s === "done" || s === "live" ? "ok" : s === "missed" ? "bad" : s === "noRecord" ? "warn" : "plan");

export default function PhysioCalendar({ d, cases, therapists, today, canAssign, onOpen, onAdd, onMove, onBadDrop, onBlock, onlyIds, meId, compact = false, openAll = false }: {
  /** กดดูนัดที่ยังไม่ทำได้ แม้ไม่มีสิทธิ์จัดตาราง (แอปนักบำบัด) */ openAll?: boolean;
  /** มือถือ (KinApp): แถบสั้น 2 แถว · ค้นหาและตัวกรองซ่อนหลังปุ่มแว่นขยาย */ compact?: boolean;
  /** กดนัดสีฟ้าจากชีตที่ยังไม่ผูกคอร์ส (ไม่ส่ง = ดูอย่างเดียว) */ onBlock?: (b: PhysioBlock) => void;
  /** KinApp: คอลัมน์ของฉันอยู่แรกและมีป้าย (ฉัน) */ meId?: string;
  d: PhysioBoard; cases: PhysioCase[];
  /** กรองทีมฟื้นฟูตามสาขาวิชา (PT/OT): แสดงเฉพาะนัดของคนเหล่านี้ · ไม่ส่ง = ทั้งทีม */ onlyIds?: Set<string> | null;
  /** นักบำบัดที่เลือกกรองได้ */ therapists: { id: string; name: string }[];
  today: string; canAssign: boolean;
  /** กดนัด (ทำแล้ว = ดูบันทึก · ยังไม่ทำ = เปลี่ยนคน/เวลาเฉพาะวัน หรือแผนทั้งคอร์ส) */ onOpen: (x: TrackRow) => void;
  /** กดช่องว่าง = วางนัด (วันที่ เวลา · คอลัมน์ของนักบำบัดคนไหน) */ onAdd?: (date: string, time: string, tid?: string) => void;
  /** ลากนัดไปช่องใหม่ = ย้ายทันที · tid = คอลัมน์ของคนที่วาง (ไม่ส่ง = คนเดิม) · จบเมื่อบันทึกและโหลดตารางใหม่แล้ว */ onMove?: (x: TrackRow, date: string, time: string, tid?: string) => Promise<void>;
  /** วางตรงนั้นไม่ได้ (เหตุผล) */ onBadDrop?: (why: string) => void;
}) {
  const { toast } = useApp();
  const [over, setOver] = useState("");
  /** ลากนัด (pointer: ใช้ได้ทั้งเมาส์และนิ้ว) · ghost = การ์ดที่ตามนิ้ว พร้อมวันเวลาที่จะวาง */
  const [ghost, setGhost] = useState<{ x: number; y: number; label: string; to: string; ok: boolean } | null>(null);
  /** ระหว่างลาก: การ์ดนัดย้ายไปแสดงที่ช่องปลายทาง (วัน + เวลาใหม่) · ตัวเดิมจางลง */
  const [drag, setDrop] = useState<Drop | null>(null);
  /** ปล่อยแล้ว กำลังบันทึก: การ์ดค้างที่ช่องใหม่จนตารางโหลดเสร็จ */
  const [saving, setSaving] = useState<Drop | null>(null);
  const drop = drag ?? saving;
  const skipClick = useRef(false);
  /** ย้ายได้: นัดที่ยังไม่ทำ (วันนี้/ข้างหน้า) และนัดที่ไม่ได้ทำ (ย้ายไปเป็นนัดชดเชย) */
  /** วันที่ใช้ตารางจาก Google Sheet: ลงนัด/ย้ายในระบบไม่ได้ · ดูทุกสาขา = เทียบสาขาของนักบำบัดในคอลัมน์ */
  const sheetOn = (dt: string, tid?: string) => !!d.sheets?.some((s) => s.dates.includes(dt) && (!tid || d.therapists.find((t) => t.id === tid)?.branch === s.branch) && (tid || cases.every((c) => c.branch_name === s.branch)));
  const fromSheet = (x: TrackRow) => !!cases.find((c) => c.id === x.caseId)?.sheet?.includes(x.date);
  /** ช่วงไม่ว่างที่กดดูรายละเอียด */
  const [info, setInfo] = useState<PhysioBlock | null>(null);
  const movable = (x: TrackRow) => !fromSheet(x) && canAssign && !!onMove && !!x.caseId && (x.status === "planned" || x.status === "todo" || x.status === "missed");
  const canAdd = (dt: string, tid?: string) => canAssign && !isNick(tid) && !!onAdd && dt >= today && !sheetOn(dt, tid);
  // เริ่มที่รายสัปดาห์แบบ Google Sheet (25 ธ.ค. 2569): 7 วัน แต่ละวันแยกคอลัมน์ตามคน · แถวทีละ 15 นาที · มือถือ week = แบบชีต
  const [mode, setMode] = useState<"day" | "sheet" | "week" | "month">(compact ? "week" : "sheet");
  /** ตารางหลายวันแบบชีต: คอม = "สัปดาห์แบบชีต" · KinApp = "สัปดาห์" และ "เดือน" */
  const gridM = compact && mode === "month", grid7 = mode === "sheet" || (compact && mode === "week") || gridM;
  const HOUR = mode === "day" || grid7 ? HOUR_DAY : HOUR_WEEK;
  const [at, setAt] = useState(today);
  const [picked, setPicked] = useState<string[]>([]);
  /** นักบำบัดที่เลือกดู (เฉพาะคนที่ยังอยู่ในรายชื่อ เช่น เปลี่ยนสาขาหรือสาขาวิชาแล้ว) · ว่าง = ทุกคน */
  const nicks = (d.sheets ?? []).flatMap((s) => s.nicks ?? []);
  const who = picked.filter((id) => therapists.some((t) => t.id === id) || nicks.some((x) => x.id === id)), inWho = (id: string | null) => !who.length || (!!id && who.includes(id));
  const [res, setRes] = useState("");
  const [st, setSt] = useState<TrackStatus | "">("");

  /** ปีที่กำลังดูในหน้าต่างเลือกเดือน (null = ปิด) */
  const [pickY, setPickY] = useState<number | null>(null);
  const wk = weekDates(at);
  const ym = at.slice(0, 7);
  const cells = monthCells(ym), span = gridM ? (cells.filter(Boolean) as string[]) : wk;
  const from = mode === "day" ? at : mode === "week" || mode === "sheet" ? wk[0] : `${ym}-01`, to = mode === "day" ? at : mode === "week" || mode === "sheet" ? wk[6] : (cells.filter(Boolean).pop() as string);
  const all = useMemo(() => trackRows(d, from, to), [d, from, to]);
  const minutesOf = (x: TrackRow) => { const c = cases.find((k) => k.id === x.caseId); return c ? minOn(c, x.date) : 60; };
  const resNames = useMemo(() => [...new Set(all.map((x) => x.resident))].sort((a, b) => a.localeCompare(b, "th")), [all]);
  const list = all.filter((x) => (!onlyIds || (!!x.therapistId && onlyIds.has(x.therapistId))) && inWho(x.therapistId) && (!res || x.resident === res) && (!st || x.status === st))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const onDay = (dt: string) => list.filter((x) => x.date === dt);
  /** นัดจากชีตที่ยังไม่ผูกคอร์ส (ช่องสีฟ้า) ตามช่วงและตัวกรองบนจอ · นับรวมในจำนวนนัดทุกที่ และใช้ใน CSV · กรองสถานะอยู่ = ไม่รวม */
  const loose = (d.blocks ?? []).filter((b) => b.pt && !st && b.date >= from && b.date <= to && inWho(b.therapist_id) && (!onlyIds || onlyIds.has(b.therapist_id)) && (!res || (!!b.ap && nameKey(b.ap.name) === nameKey(res))));
  const nDay = (dt: string) => onDay(dt).length + loose.filter((b) => b.date === dt).length;
  const filtered = !!(who.length || res || st);
  const [find, setFind] = useState(false);
  /** ช่วงที่ไม่มีนัดเลยของสาขาที่ใช้ชีต: บอกว่าเพราะชีตยังไม่ลง หรือก่อนวันที่เริ่มดึง (ไม่ปล่อยว่างให้สงสัย) */
  const emptyWhy = (() => {
    if (!d.sheets?.length || filtered || onlyIds || list.length + loose.length) return "";
    const first = d.sheets.flatMap((s) => s.dates).sort()[0], last = [...cases.flatMap((c) => c.sheet ?? []), ...(d.blocks ?? []).filter((b) => b.pt).map((b) => b.date)].sort().pop();
    return first && to < first ? `ระบบเริ่มใช้ตารางจาก Google Sheet ตั้งแต่ ${dayLabel(first)} · ก่อนหน้านั้นดูในชีต` : last && from > last ? `ในชีตลงนัดผู้รับบริการไว้ถึง ${dayLabel(last)} · ลงเพิ่มในชีตเมื่อไร จะขึ้นที่นี่เอง` : "";
  })();
  const step = (n: number) => setAt(mode === "day" ? addDays(at, n) : mode === "week" || mode === "sheet" ? addDays(at, n * 7) : `${addMonth(ym, n)}-01`);
  const label = mode === "day" ? `วัน${DAY_TH[dowOf(at)]} ${Number(at.slice(8, 10))} ${monthLabel(at.slice(0, 7))}${at === today ? " (วันนี้)" : ""}` : mode === "week" || mode === "sheet" ? (wk[0].slice(0, 7) === wk[6].slice(0, 7) ? `${Number(wk[0].slice(8, 10))} – ${Number(wk[6].slice(8, 10))} ${monthLabel(wk[0].slice(0, 7))}` : `${Number(wk[0].slice(8, 10))} ${monthLabel(wk[0].slice(0, 7))} – ${Number(wk[6].slice(8, 10))} ${monthLabel(wk[6].slice(0, 7))}`) : monthLabel(ym);
  const print = () => { document.body.classList.add("print-pcal"); window.print(); setTimeout(() => document.body.classList.remove("print-pcal"), 500); };

  // ตารางสัปดาห์: ช่วงชั่วโมง (อย่างน้อย 08:00–20:00 · ขยายตามนัดจริง)
  const times = list.filter((x) => (mode !== "month" || gridM) && !Number.isNaN(toMin(x.time))), looseT = loose.filter((b) => (mode !== "month" || gridM) && b.s != null && b.e != null);
  const h0 = Math.min(8, ...times.map((x) => Math.floor(toMin(x.time) / 60)), ...looseT.map((b) => Math.floor(b.s! / 60)));
  const h1 = Math.max(20, ...times.map((x) => Math.ceil((toMin(x.time) + minutesOf(x)) / 60)), ...looseT.map((b) => Math.ceil(b.e! / 60)));
  const hours = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  /** ช่องเงาตามเมาส์ในตารางสัปดาห์ (วันที่ + เวลาที่จะวาง) */
  const [hov, setHov] = useState<{ date: string; time: string } | null>(null);
  /** เวลาของจุดที่กด/วางในคอลัมน์วัน (ปัดทีละ 15 นาที) */
  const timeAt = (e: { currentTarget: HTMLElement; clientY: number }) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const m = Math.max(h0 * 60, Math.min(h1 * 60 - 15, h0 * 60 + Math.round(((y / HOUR) * 60) / 15) * 15));
    return hm(m);
  };
  /** ช่องที่นิ้ว/เมาส์อยู่: วันที่ + เวลา (สัปดาห์ = ตามตำแหน่ง · เดือน = เวลาเดิมของนัด) · วันที่ผ่านไปแล้ววางไม่ได้ */
  const targetAt = (cx: number, cy: number, x: TrackRow, grab: number) => {
    const el = (document.elementFromPoint(cx, cy) as HTMLElement | null)?.closest("[data-date]") as HTMLElement | null;
    const date = el?.dataset.date;
    if (!el || !date || date < today) return null;
    return { date, time: el.classList.contains("pc-col") ? timeAt({ currentTarget: el, clientY: cy - grab }) : x.time, tid: el.dataset.tid };
  };
  /** วางตรงนี้ไม่ได้เพราะอะไร ("" = วางได้) · กติกาเดียวกับ server (slot_move) */
  const badAt = (x: TrackRow, t: { date: string; time: string; tid?: string }) => {
    const c = cases.find((k) => k.id === x.caseId), id = t.tid ?? x.therapistId ?? "";
    if (!c) return "ไม่พบคอร์สนี้";
    if (t.date !== x.date && onDate(schedOf(c), t.date)) return "คอร์สนี้มีนัดวันนั้นแล้ว";
    if (!id || isNick(id)) return "วางในคอลัมน์ของนักบำบัด";
    if (d.sheets?.some((s) => s.branch === c.branch_name && s.dates.includes(t.date))) return "วันนี้ใช้ตารางจาก Google Sheet";
    const a = toMin(t.time), e = a + minutesOf(x);
    if (Number.isNaN(a)) return "";
    if (e > 1440) return "เกินเที่ยงคืน";
    const wh = hoursOn(d.hours, id, t.date), blk = blockHit(d.blocks, id, t.date, a, e)[0], hit = busyCases(cases, id, t.date, a, e, c.id)[0];
    return !wh ? "ไม่เข้างานวันนั้น" : a < wh.s || e > wh.e ? `นอกเวลางาน (${hm(wh.s)}–${hm(wh.e)})` : blk ? `ไม่ว่าง: ${blockText(blk)}` : hit ? `มีนัด ${hit.resident_name} อยู่แล้ว` : "";
  };
  /** กดค้างที่นัดแล้วลาก: เมาส์ = เริ่มเมื่อขยับเกิน 6px · นิ้ว = กดค้าง 280ms แล้วลาก (ไม่ให้หน้าเลื่อนระหว่างลาก) · ปล่อย = ย้ายทันที · ลากไปชิดขอบ = ตารางเลื่อนให้เอง */
  const press = (e: React.PointerEvent, x: TrackRow) => {
    if (!movable(x) || saving || e.button !== 0) return;
    const mouse = e.pointerType === "mouse", sx = e.clientX, sy = e.clientY;
    let on = false, to: Drop | null = null, lx = sx, ly = sy, tick = 0, near = 0;
    // จับตรงไหนของการ์ดก็ได้: เวลาเริ่มคิดจากขอบบนของการ์ด ไม่ใช่ตำแหน่งนิ้ว
    const slot = (e.currentTarget as HTMLElement).closest(".pc-slot:not(.pc-cluster)"), grab = slot ? sy - slot.getBoundingClientRect().top : 0;
    const wrap = (e.currentTarget as HTMLElement).closest(".pc-wwrap");
    const s0 = toMin(x.time), label = `${x.time}${Number.isNaN(s0) ? "" : `–${hm(s0 + minutesOf(x))}`} · ${x.resident}`;
    const show = (cx: number, cy: number) => {
      lx = cx; ly = cy;
      const t = targetAt(cx, cy, x, grab);
      to = t ? { x, ...t, bad: badAt(x, t) } : null;
      setOver(to?.date ?? "");
      setDrop(to ?? { x, date: "", time: "", bad: "" });
      // วางได้ = การ์ดย้ายไปช่องปลายทางให้เห็น · วางไม่ได้ = ป้ายแดงตามนิ้ว
      setGhost(to ? null : { x: cx, y: cy, label, ok: false, to: "วางวันที่ผ่านไปแล้วไม่ได้" });
    };
    /** ค้างชิดขอบ 0.4 วินาที: เลื่อนตารางซ้าย–ขวา (นักบำบัดหลายคน) และเลื่อนหน้าขึ้น–ลง (ผ่านขอบแวบเดียวไม่เลื่อน เวลาที่เล็งไว้ไม่เพี้ยน) */
    const edge = () => {
      const r = wrap?.getBoundingClientRect(), dx = !r ? 0 : lx > Math.min(r.right, window.innerWidth) - 44 ? 10 : lx < Math.max(r.left, 0) + 44 ? -10 : 0, dy = ly > window.innerHeight - 36 ? 8 : ly < (headRef.current?.getBoundingClientRect().bottom ?? 64) + 16 ? -8 : 0;
      if (!dx && !dy) { near = 0; return; }
      if (++near < 14) return;
      const l0 = wrap?.scrollLeft ?? 0, y0 = window.scrollY;
      if (dx) wrap!.scrollLeft += dx;
      if (dy) window.scrollBy(0, dy);
      if ((wrap?.scrollLeft ?? 0) !== l0 || window.scrollY !== y0) show(lx, ly);
    };
    const begin = (cx: number, cy: number) => { on = true; tick = window.setInterval(edge, 30); document.body.classList.add("pc-dragging"); navigator.vibrate?.(15); show(cx, cy); };
    const timer = mouse ? 0 : window.setTimeout(() => begin(sx, sy), 280);
    const move = (ev: PointerEvent) => {
      if (!on) {
        const far = Math.hypot(ev.clientX - sx, ev.clientY - sy);
        if (mouse && far > 6) begin(ev.clientX, ev.clientY);
        else if (!mouse && far > 10) done();
        return;
      }
      show(ev.clientX, ev.clientY);
    };
    const block = (ev: TouchEvent) => { if (on) ev.preventDefault(); };
    const done = () => {
      clearTimeout(timer); clearInterval(tick);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", done);
      document.removeEventListener("touchmove", block);
      document.body.classList.remove("pc-dragging"); setGhost(null); setOver(""); setDrop(null);
    };
    const up = () => {
      const was = on, t = to; done();
      if (!was) return;
      skipClick.current = true; setTimeout(() => { skipClick.current = false; }, 60);
      if (!t || (t.date === x.date && t.time === x.time && (t.tid === undefined || t.tid === (x.therapistId ?? "")))) return;
      if (t.bad) return onBadDrop?.(t.bad);
      setSaving(t);
      onMove!(x, t.date, t.time, t.tid).finally(() => setSaving(null));
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", done);
    document.addEventListener("touchmove", block, { passive: false });
  };
  /** วางนัดที่เวลาทับกันเป็นช่องซ้าย–ขวา */
  const lay = (items: TrackRow[]) => {
    const ev = items.filter((x) => !Number.isNaN(toMin(x.time))).map((x) => ({ x, s: toMin(x.time), e: toMin(x.time) + minutesOf(x), lane: 0, of: 1 }));
    const ends: number[] = [];
    for (const v of ev) { let l = ends.findIndex((e) => e <= v.s); if (l < 0) { l = ends.length; ends.push(0); } ends[l] = v.e; v.lane = l; }
    for (const v of ev) v.of = Math.max(1, ...ev.filter((o) => o.s < v.e && o.e > v.s).map((o) => o.lane + 1));
    return ev;
  };
  /** แบ่งนัดเป็นกลุ่มที่เวลาต่อเนื่องทับกัน · กลุ่มละ 1 นัด = การ์ดปกติ · หลายนัด = กล่องรวม */
  const groups = (items: TrackRow[]) => {
    const ev = items.filter((x) => !Number.isNaN(toMin(x.time))).map((x) => ({ x, s: toMin(x.time), e: toMin(x.time) + minutesOf(x) })).sort((a, b) => a.s - b.s);
    const out: { s: number; e: number; items: typeof ev }[] = [];
    for (const v of ev) { const g = out[out.length - 1]; if (g && v.s < g.e) { g.items.push(v); g.e = Math.max(g.e, v.e); } else out.push({ s: v.s, e: v.e, items: [v] }); }
    return out;
  };
  const nowMin = (() => { const d = new Date(Date.now() + 7 * 36e5); return d.getUTCHours() * 60 + d.getUTCMinutes(); })();
  const roleOf = (id: string | null) => d.therapists.find((t) => t.id === id)?.role ?? "";
  /** การ์ดตัวอย่างที่ช่องปลายทาง: เวลาใหม่ · วางไม่ได้ = แดงพร้อมเหตุผล */
  const preview = (t: Drop) => {
    const s1 = toMin(t.time), m1 = minutesOf(t.x);
    return Number.isNaN(s1) ? null : (
      <div className="pc-slot is-preview" style={{ top: ((s1 - h0 * 60) / 60) * HOUR + 1, height: Math.max((m1 / 60) * HOUR - 3, 38), left: 2, width: "calc(100% - 4px)" }}>
        <div className={`pc-ev is-${t.bad ? "bad is-nodrop" : "plan"}`}><b>{t.time}–{hm(s1 + m1)} {t.x.resident}</b><small>{t.bad ? `วางไม่ได้ · ${t.bad}` : t === saving ? "กำลังย้าย…" : "ปล่อยเพื่อย้ายมาที่นี่"}</small></div>
      </div>
    );
  };
  /** สาขาวิชาบนการ์ด (คอลัมน์ที่ยังไม่จับคู่บัญชี = ตามหน่วยในชีต) */
  const cardDisc = (id: string | null) => (isNick(id) ? unitDisc(nicks.find((n) => n.id === id)?.unit) : discTag(roleOf(id))) || "PT";
  /** จำนวนครั้งที่เหลือหลังนัดนี้ */
  const leftAfter = (x: TrackRow) => { const c = cases.find((k) => k.id === x.caseId); return c && x.n && x.n <= c.total ? ` · เหลือ ${c.total - x.n}` : ""; };
  const Card = ({ x, rich }: { x: TrackRow; rich?: boolean }) => {
    const s = toMin(x.time), e = Number.isNaN(s) ? NaN : s + minutesOf(x);
    // นัดวันนี้ที่เลยเวลาจบแล้วยังไม่บันทึก = แดง (เหมือนไม่ได้ทำ)
    const late = x.status === "todo" && x.date === today && !Number.isNaN(e) && e < nowMin;
    // นัดที่ยังไม่ทำแต่คนทำลา/ไม่ว่างช่วงนั้น = แดง "ชนวันลา" (ต้องย้ายหรือหาคนแทน)
    const lv = (x.status === "planned" || x.status === "todo") && x.therapistId ? blockHit(d.blocks, x.therapistId, x.date, Number.isNaN(s) ? undefined : s, Number.isNaN(e) ? undefined : e) : [];
    return (
      <button type="button" className={`pc-ev is-${late || lv.length ? "bad" : tone(x.status)} ${lv.length ? "is-leave" : ""} ${x.status === "done" ? "is-done" : ""} ${movable(x) ? "is-move" : ""} ${drop && drop.x.caseId === x.caseId && drop.x.date === x.date ? "is-src" : ""}`} disabled={!canAssign && !openAll && !["done", "noRecord"].includes(x.status)} onClick={(e) => { e.stopPropagation(); if (skipClick.current) return; onOpen(x); }}
        onPointerDown={(e) => press(e, x)} onContextMenu={(e) => { if (movable(x)) e.preventDefault(); }}
        title={`${x.time ? `${x.time}${Number.isNaN(e) ? "" : `–${hm(e)}`} · ` : ""}${x.therapist} · ${x.resident}${x.no ?? x.n ? ` · ครั้งที่ ${x.no ?? x.n}` : ""}${leftAfter(x)} · ${TRACK_TEXT[x.status]}${placeOn(cases.find((k) => k.id === x.caseId), x.date) ? ` · ${placeOn(cases.find((k) => k.id === x.caseId), x.date)}` : ""}${cases.find((k) => k.id === x.caseId)?.plan_slots?.memo?.[x.date] ? ` · หมายเหตุ: ${cases.find((k) => k.id === x.caseId)!.plan_slots!.memo![x.date]}` : ""}${x.cover ? " · มีคนทำแทน" : ""}${x.req ? ` · ขอคนแทน: ${x.req}` : ""}${lv.length ? ` · ${clashWord(lv)}: ${lv.map(blockText).join(", ")} · ลากไปวันอื่นหรือกดเพื่อเปลี่ยนคน` : ""}`}>
        {rich ? (() => { const c = cases.find((k) => k.id === x.caseId), len = Number.isNaN(e) ? 60 : e - s, pl = placeOn(c, x.date), memo = c?.plan_slots?.memo?.[x.date];
          // นัดสั้น: รวมบรรทัด (ไม่เกิน 30 นาที = 2 บรรทัด · 31–59 นาที = 3 บรรทัด) · หมายเหตุเต็มดูได้จากการชี้หรือกดนัด
          const mark = lv.length ? ` · ⚠ ${clashWord(lv)}` : late ? " · เลยเวลา" : "", st = x.status === "done" ? " ✓" : x.status === "missed" ? " ✗" : x.status === "noRecord" ? " !" : "";
          const unit = `${cardDisc(x.therapistId)}${c ? ` ${x.no ?? x.n ?? "-"}/${c.total}` : ""}${st}`, plTxt = pl ? (/^\(/.test(pl) ? pl : `(${pl})`) : "", tm = `${x.time}–${hm(e)}`;
          if (len < 60) return <>
            <b>{c?.room ? `${c.room} ` : ""}{x.resident}</b>
            {len <= 30 ? <small className="pc-unit">{unit}{plTxt ? ` ${plTxt}` : ""}{mark || ` · ${tm}`}</small> : <>
              <small className="pc-unit">{unit}{plTxt ? ` ${plTxt}` : ""}{mark}</small>
              <small className={memo ? "pc-memo" : "pc-time"} style={{ whiteSpace: "nowrap" }}>{memo || tm}</small></>}
          </>;
          return <>
          <b>{c?.room ? `${c.room} ` : ""}{x.resident}</b>
          <small className="pc-unit">{cardDisc(x.therapistId)}{c ? ` ${x.no ?? x.n ?? "-"}/${c.total}${leftAfter(x)}` : ""}{x.status === "done" ? " ✓" : x.status === "missed" ? " ✗" : x.status === "noRecord" ? " !" : ""}{x.req ? " · ขอแทน" : x.cover ? " · แทน" : ""}{lv.length ? ` · ⚠ ${clashWord(lv)}` : late ? " · เลยเวลา" : ""}</small>
          {placeOn(c, x.date) && <small className="pc-place">{/^\(/.test(placeOn(c, x.date)) ? placeOn(c, x.date) : `(${placeOn(c, x.date)})`}</small>}
          {c?.plan_slots?.memo?.[x.date] && <small className="pc-memo">{c.plan_slots.memo[x.date]}</small>}
          <small className="pc-time">{x.time ? `${x.time}${Number.isNaN(e) ? "" : `–${hm(e)}`}` : "ไม่ระบุเวลา"}</small>
        </>; })() : <>
        <b>{x.time ? `${x.time}${Number.isNaN(e) ? "" : `–${hm(e)}`} ` : ""}{x.therapist}{x.req ? " · ขอแทน" : x.cover ? " · แทน" : ""}</b>
        <small>{x.resident}{x.status === "done" ? " ✓" : x.status === "missed" ? " ✗" : x.status === "noRecord" ? " !" : lv.length ? ` · ⚠ ${clashWord(lv)} (${lv[0].reason || "ไม่ว่าง"})` : late ? " · เลยเวลา ยังไม่บันทึก" : ""}</small></>}
      </button>
    );
  };

  /** คอลัมน์นักบำบัด (เรียงตามหน่วย PT/OT/ST… แล้วชื่อ) · นัดที่ยังไม่มีคนทำ = คอลัมน์ท้าย */
  const unitOf = (id: string | null) => (isNick(id) ? nicks.find((x) => x.id === id)?.unit : staffTag(roleOf(id))) || "PT";
  const unitRank = (id: string) => { const u = unitOf(id), k = (DISCS as string[]).indexOf(isNick(id) ? unitDisc(u) : u); return (/^PTA/.test(u) ? 0.5 : k < 0 ? 99 : k) + (isNick(id) ? 0.1 : 0); };
  const staffCols = (rows: TrackRow[]) => {
    const ids = new Map<string, string>();
    for (const t of therapists) if (inWho(t.id)) ids.set(t.id, t.name);
    for (const x of rows) if (x.therapistId && !ids.has(x.therapistId) && (!onlyIds || onlyIds.has(x.therapistId))) ids.set(x.therapistId, x.therapist);
    // ชื่อเล่นในชีตที่ยังไม่จับคู่: ขึ้นเมื่อมีงานในช่วงที่ดู
    for (const x of nicks) if (inWho(x.id) && (!onlyIds || onlyIds.has(x.id)) && (d.blocks ?? []).some((b) => b.therapist_id === x.id && b.s != null && b.date >= from && b.date <= to)) ids.set(x.id, x.name);
    for (const [id] of ids) if (isNick(id)) ids.set(id, nicks.find((x) => x.id === id)?.name ?? ids.get(id)!);
    const cols: { id: string; name: string; rows: TrackRow[] }[] = [...ids.entries()].map(([id, name]) => ({ id, name, rows: rows.filter((x) => x.therapistId === id) }))
      .sort((a, b) => Number(b.id === meId) - Number(a.id === meId) || unitRank(a.id) - unitRank(b.id) || a.name.localeCompare(b.name, "th"));
    const none = rows.filter((x) => !x.therapistId);
    if (none.length) cols.push({ id: "", name: "ยังไม่มีคนทำ", rows: none });
    return cols;
  };
  /** ปุ่มเลือกดูของใคร (KinApp): ฉันก่อน แล้วคนที่มีนัดในช่วงที่ดู พร้อมจำนวนนัด · คนที่เลือกไว้แล้วยังอยู่แม้ช่วงนั้นไม่มีนัด */
  const folks = (() => {
    if (!compact) return [];
    const cnt = new Map<string, number>(), add = (id: string | null) => { if (id && (!onlyIds || onlyIds.has(id))) cnt.set(id, (cnt.get(id) ?? 0) + 1); };
    for (const x of all) add(x.therapistId);
    for (const b of d.blocks ?? []) if (b.pt && b.date >= from && b.date <= to) add(b.therapist_id);
    if (meId && therapists.some((t) => t.id === meId) && !cnt.has(meId)) cnt.set(meId, 0);
    for (const id of who) if (!cnt.has(id)) cnt.set(id, 0);
    return [...cnt].map(([id, n]) => ({ id, n, unit: unitOf(id), name: (nicks.find((x) => x.id === id)?.name ?? therapists.find((t) => t.id === id)?.name ?? "").split(" ")[0] })).filter((p) => p.name)
      .sort((a, b) => Number(b.id === meId) - Number(a.id === meId) || unitRank(a.id) - unitRank(b.id) || a.name.localeCompare(b.name, "th"));
  })();
  type Col = ReturnType<typeof staffCols>[number];
  /** ตารางสัปดาห์: วันที่ใช้ชีต (และทุกวันใน KinApp) ขึ้นเฉพาะคนที่มีงานวันนั้น จะได้ไม่ต้องเลื่อนผ่านคอลัมน์ว่าง · วันที่จัดในระบบเอง (วันนี้เป็นต้นไป) หัวหน้าเห็นทุกคนไว้วางนัด */
  const colsOn = (cols: Col[], dt: string) => (!compact && canAssign && dt >= today && !sheetOn(dt) ? cols.filter((c) => !isNick(c.id)) : cols.filter((c) => c.rows.some((x) => x.date === dt) || (d.blocks ?? []).some((b) => b.therapist_id === c.id && b.date === dt && b.s != null && !(st && b.pt))));
  const headRef = useRef<HTMLDivElement>(null);
  // Ignore mirrored scroll events so they don't interrupt a smooth day jump.
  const mirrored = useRef<{ element: HTMLDivElement; left: number } | null>(null);
  const syncScroll = (source: HTMLDivElement, target: HTMLDivElement | null) => {
    if (!target || (mirrored.current?.element === source && mirrored.current.left === source.scrollLeft)) return;
    target.scrollLeft = source.scrollLeft;
    mirrored.current = { element: target, left: target.scrollLeft };
  };
  const wrapRef = useRef<HTMLDivElement>(null);
  /** เลื่อนตารางไปที่วันนั้น (คอลัมน์แรกของวันชิดช่องเวลา) */
  const goDay = (dt: string, smooth = true) => { const w = headRef.current, h = w?.querySelector<HTMLElement>(`[data-dayhead="${dt}"]`); if (w && h) w.scrollTo({ left: Math.max(0, w.scrollLeft + h.getBoundingClientRect().left - w.getBoundingClientRect().left - w.clientLeft - 52), behavior: smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" }); };
  const jumpRef = useRef<HTMLDivElement>(null);
  /** แถบวันของเดือนยาวกว่าจอ: เลื่อนให้วันที่เลือกอยู่กลางแถบ */
  const midChip = (dt: string) => { const j = jumpRef.current, b = j?.querySelector<HTMLElement>(`[data-chip="${dt}"]`); if (j && b) j.scrollLeft += b.getBoundingClientRect().left - j.getBoundingClientRect().left - (j.clientWidth - b.offsetWidth) / 2; };
  // เปิดหน้าหรือเปลี่ยนสัปดาห์ = เริ่มที่วันนี้ (สัปดาห์อื่น = วันจันทร์) · เลือกคนใหม่ = กลับไปที่เดิม · ข้อมูลโหลดใหม่ไม่เลื่อนกลับ
  useEffect(() => { if (!grid7) return; const dt = span.includes(today) ? today : span[0]; goDay(dt, false); midChip(dt); }, [grid7, span[0], span.length, who.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  /** โหลดตารางเป็น CSV: ช่วงวันและตัวกรองตามที่เห็นบนจอ · รวมนัดจากชีตที่ยังไม่ผูกคอร์ส (กรองสถานะอยู่ = เฉพาะนัดที่ตรงสถานะ) */
  const saveCsv = (kind: "grid" | "list") => {
    const cols = staffCols(list), ids = new Set(cols.map((c) => c.id));
    const blocks = (d.blocks ?? []).filter((b) => b.date >= from && b.date <= to && ids.has(b.therapist_id) && !st && (!res || (!!b.ap && nameKey(b.ap.name) === nameKey(res))));
    const src = { rows: list, blocks, cases, cols, unitOf }, many = new Set(cases.map((c) => c.branch_name)).size > 1;
    const f = kind === "grid" ? scheduleGrid(src) : scheduleList(src, many);
    if (!f.rows.length) return toast("ช่วงที่เลือกไม่มีนัดให้โหลด");
    downloadCsv(`ตารางทีมฟื้นฟู-${kind === "grid" ? "แบบตาราง" : "แบบรายการ"}-${csvSpan(from, to, mode === "month")}`, f.columns, f.rows);
  };
  const csvBtn = <MenuButton label="โหลด CSV" iconOnly={compact} icon={<CsvIcon />} items={[
    { label: "แบบตาราง", hint: "เวลา × นักบำบัด เหมือนในชีต", onClick: () => saveCsv("grid") },
    { label: "แบบรายการ", hint: "1 แถว = 1 นัด ใช้กรองหรือรวมยอด", onClick: () => saveCsv("list") },
  ]} />;
  /** หัวคอลัมน์: หน่วย · ชื่อ · เวลางานวันนั้น (ลา/ไม่เข้างาน) */
  const colHead = (c: Col, dt: string) => {
    const n = c.rows.filter((x) => x.date === dt).length + loose.filter((b) => b.date === dt && b.therapist_id === c.id).length;
    const wh = c.id ? hoursOn(d.hours, c.id, dt) : null, off = c.id ? blockHit(d.blocks, c.id, dt).find((b) => b.s == null || b.e == null) : null;
    return (
      <span key={`h${dt}${c.id}`} className={`pc-dh pc-th ${meId && c.id === meId ? "is-me" : ""}`}>
        {c.id && <i className="pc-unit-h">{unitOf(c.id)}</i>}
        <b title={c.name}>{meId && openAll && c.id === meId ? "(ฉัน) " : ""}{c.name.replace(/ · (PTA|PT|OT|ST|TCM|SS)$/, "")}</b>
        <small>{!c.id ? `${n} นัด` : isNick(c.id) ? `${n ? `${n} นัด · ` : ""}ยังไม่จับคู่บัญชี` : off ? (off.reason || "ไม่ว่าง") : wh ? `${hm(wh.s)}–${hm(wh.e)}${mode === "day" || compact ? ` · ${n ? `${n} นัด` : "ว่าง"}` : ""}` : "ไม่เข้างาน"}</small>
        {c.id && !off && wishOn(d.blocks, c.id, dt) && <small className="pc-wish" title="ขอหยุดไว้ใน KIN HR ยังรออนุมัติ · วางนัดได้">ขอหยุด · รออนุมัติ</small>}
      </span>
    );
  };
  /** ช่องเวลาของนักบำบัด 1 คนใน 1 วัน: เส้นทุก 15 นาที · นอกเวลางาน = แรเงา · ช่วงไม่ว่าง = แถบเทา · การ์ดนัด */
  const colBody = (c: Col, dt: string, first = false) => {
    const rows = c.rows.filter((x) => x.date === dt), k = `${dt}|${c.id}`;
    return (
      <div key={`b${k}`} className={`pc-col ${dt === today ? "is-today-soft" : ""} ${dt < today ? "is-past" : ""} ${canAdd(dt, c.id) ? "can-add" : ""} ${sheetOn(dt, c.id) && canAssign ? "is-sheet" : ""} ${first ? "is-dstart" : ""}`} style={{ height: hours.length * HOUR }}
        title={canAdd(dt, c.id) ? "กดช่องว่างเพื่อวางนัด" : canAssign && dt >= today && sheetOn(dt, c.id) ? "ตารางวันนี้มาจาก Google Sheet · แก้ที่ชีต" : undefined}
        onClick={(e) => { if (skipClick.current || !canAdd(dt, c.id) || (e.target as HTMLElement).closest(".pc-ev")) return; onAdd!(dt, timeAt(e), c.id || undefined); }}
        onMouseMove={(e) => { if (!canAdd(dt, c.id) || (e.target as HTMLElement).closest(".pc-ev")) { if (hov) setHov(null); return; } const t = timeAt(e); if (hov?.date !== k || hov.time !== t) setHov({ date: k, time: t }); }}
        onMouseLeave={() => setHov(null)}
        data-date={dt} data-tid={c.id}>
        {!grid7 && hours.flatMap((h) => [0, 15, 30, 45].map((m) => <i key={`${h}:${m}`} className={`pc-line ${m ? "is-q" : ""}`} style={{ top: (h - h0 + m / 60) * HOUR }} />))}
        {c.id && !isNick(c.id) && (() => { const wh = hoursOn(d.hours, c.id, dt), top = (n: number) => ((n - h0 * 60) / 60) * HOUR, H = hours.length * HOUR;
          return !wh ? <i className="pc-off" style={{ top: 0, height: H }} /> : <>
            {wh.s > h0 * 60 && <i className="pc-off" style={{ top: 0, height: Math.min(H, top(wh.s)) }} />}
            {wh.e < h1 * 60 && <i className="pc-off" style={{ top: Math.max(0, top(wh.e)), height: H - Math.max(0, top(wh.e)) }} />}
          </>; })()}
        {c.id && blockHit(d.blocks, c.id, dt).map((b, _, all) => { const a = b.s ?? h0 * 60, z = b.e ?? h1 * 60;
          if (z <= h0 * 60 || a >= h1 * 60) return null; // นอกช่วงเวลาที่ตารางแสดง (เช่น งานกะดึก)
          // ช่วงไม่ว่างซ้อนเวลากัน = แบ่งช่องข้างกัน ไม่บังกัน
          const same = b.s == null ? [b] : all.filter((x) => x.s != null && x.s < z && a < x.e!), w = 100 / same.length;
          const tap = () => { if (!skipClick.current) { if (b.pt && b.ap && onBlock) onBlock(b); else setInfo(b); } };
          return (
          <div key={b.id} role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); tap(); }} onMouseMove={(e) => { e.stopPropagation(); if (hov) setHov(null); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tap(); } }} className={`pc-blk is-tap ${b.done && b.pt ? "is-done" : ""} ${b.task ? "is-task" : b.off ? "is-off" : b.pt ? "is-pt" : ""}`} style={{ top: ((a - h0 * 60) / 60) * HOUR, height: Math.max(((z - a) / 60) * HOUR, 22), ...(same.length > 1 ? { left: `calc(${same.indexOf(b) * w}% + 2px)`, right: "auto", width: `calc(${w}% - 4px)` } : {}) }}
            title={`${b.task ? "งานทั่วไป: " : ""}${blockText(b)}${b.task ? `${b.done ? " · ส่งงานแล้ว" : ""} · แก้หรือยกเลิกที่ มอบหมายและตรวจงาน` : b.off ? " · ตามตารางเวร KIN HR" : b.sheet ? " · จาก Google Sheet" : ""}`}><b>{b.reason || "ไม่ว่าง"}{b.done ? " ✓" : ""}</b>{b.off && <small>ตารางเวร KIN HR</small>}{b.s != null && b.e != null && <small>{b.task ? "งานทั่วไป · " : ""}{hm(b.s)}–{hm(b.e)}</small>}</div>); })}
        {hov?.date === k && !drop && <div className="pc-hover" style={{ top: ((toMin(hov.time) - h0 * 60) / 60) * HOUR + 1, height: HOUR / 2 - 3 }} aria-hidden><span>+ เริ่ม {hov.time}</span></div>}
        {lay(rows).map(({ x, s, e, lane, of }, j) => (
          <div key={`${x.caseId}${j}`} className="pc-slot" style={{ top: ((s - h0 * 60) / 60) * HOUR + 1, height: Math.max(((e - s) / 60) * HOUR - 3, 30), left: `calc(${(lane / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 4px)` }}>
            <Card x={x} rich />
          </div>
        ))}
        {drop?.date === dt && drop.tid === c.id && preview(drop)}
        {rows.some((x) => Number.isNaN(toMin(x.time))) && <div className="pc-notime">{rows.filter((x) => Number.isNaN(toMin(x.time))).map((x, j) => <Card key={j} x={x}/>)}</div>}
      </div>
    );
  };

  const summary = !compact && <div className="pc-lab">
    <p className="pc-label">{label} · {list.length + loose.length} นัด{filtered ? " (กรองอยู่)" : ""}</p>
    {csvBtn}
  </div>;

  return (
    <div className="pcal">
      {compact && <div className="pc-top">
        <div className="pc-top-a">
          <span className="pc-seg" role="group" aria-label="ช่วงที่ดู">
            {([["day", "วัน"], ["week", "สัปดาห์"], ["month", "เดือน"]] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{t}</button>)}
          </span>
          <button type="button" className={`pc-ico ${filtered ? "is-on" : ""}`} aria-expanded={find} aria-label={filtered ? "ค้นหาและกรอง (กรองอยู่)" : "ค้นหาและกรอง"} title="ค้นหาและกรอง" onClick={() => setFind(!find)}><Icon name={find ? "close" : "search"} className="h-5 w-5" /></button>
        </div>
        <div className="pc-top-b">
          <button type="button" className="pc-ico" aria-label={mode === "day" ? "วันก่อน" : mode === "week" ? "สัปดาห์ก่อน" : "เดือนก่อน"} onClick={() => step(-1)}><Icon name="chevron" className="h-5 w-5 rotate-90" /></button>
          <button type="button" className="pc-when" aria-haspopup="dialog" title="เลือกเดือน" onClick={() => setPickY(Number(at.slice(0, 4)))}>
            <b>{label.replace(" (วันนี้)", "").replace(/^วัน(?=[ก-ฮ]+\.)/, "")}<Icon name="chevron" className="h-4 w-4" /></b>
            <small>{list.length + loose.length} นัด{filtered ? " (กรองอยู่)" : ""}{from <= today && today <= to ? ` · ${mode === "day" ? "วันนี้" : mode === "week" ? "สัปดาห์นี้" : "เดือนนี้"}` : ""}</small>
          </button>
          <button type="button" className="pc-ico" aria-label={mode === "day" ? "วันถัดไป" : mode === "week" ? "สัปดาห์หน้า" : "เดือนถัดไป"} onClick={() => step(1)}><Icon name="chevron" className="h-5 w-5 -rotate-90" /></button>
          {csvBtn}
        </div>
        {!(from <= today && today <= to) && <button type="button" className="pc-back" onClick={() => setAt(today)}>กลับมาวันนี้</button>}
        {/* กดชื่อเดือน = เลือกเดือนไหนก็ได้ (ลูกศร = ทีละช่วง) */}
        <Modal open={pickY !== null} title="เลือกเดือน" onClose={() => setPickY(null)} footer={<><button type="button" className="btn-soft" onClick={() => setPickY(null)}>ปิด</button><button type="button" className="btn-primary" onClick={() => { setAt(today); setPickY(null); }}>กลับมาวันนี้</button></>}>
          {pickY !== null && <>
            <div className="pc-year"><button type="button" className="pc-ico" aria-label="ปีก่อน" onClick={() => setPickY(pickY - 1)}><Icon name="chevron" className="h-5 w-5 rotate-90" /></button><b>{pickY + 543}</b><button type="button" className="pc-ico" aria-label="ปีถัดไป" onClick={() => setPickY(pickY + 1)}><Icon name="chevron" className="h-5 w-5 -rotate-90" /></button></div>
            <div className="pc-months">{Array.from({ length: 12 }, (_, i) => `${pickY}-${String(i + 1).padStart(2, "0")}`).map((m) => <button key={m} type="button" aria-pressed={at.slice(0, 7) === m} className={today.slice(0, 7) === m ? "is-now" : ""}
              onClick={() => { setAt(today.slice(0, 7) === m ? today : `${m}-01`); setMode(mode === "week" ? "week" : "month"); setPickY(null); }}>{monthLabel(m).split(" ")[0]}{today.slice(0, 7) === m && <small>เดือนนี้</small>}</button>)}</div>
          </>}
        </Modal>
      </div>}
      {(!compact || find) && <div className="pc-bar">
        {!compact && <span className="pc-seg" role="group" aria-label="มุมมอง">
          <button type="button" aria-pressed={mode === "day"} onClick={() => setMode("day")}>วัน</button>
          <button type="button" aria-pressed={mode === "sheet"} onClick={() => setMode("sheet")} title="7 วัน แต่ละวันแยกคอลัมน์ตามนักบำบัด แบบตารางทีมใน Google Sheet">สัปดาห์แบบชีต</button>
          <button type="button" aria-pressed={mode === "week"} onClick={() => setMode("week")}>สัปดาห์</button>
          <button type="button" aria-pressed={mode === "month"} onClick={() => setMode("month")}>เดือน</button>
        </span>}
        {/* พิมพ์ค้นหาชื่อได้ (รายชื่อยาว) · ว่าง = ทุกคน · กด × ล้าง */}
        <span className="pc-pick"><SearchMulti ariaLabel="นักบำบัด (เลือกได้หลายคน)" placeholder="นักบำบัดทุกคน · พิมพ์ค้นหา" unit="คน" value={who} onChange={setPicked}
          items={[...therapists.map((t) => ({ value: t.id, label: t.name })), ...nicks.filter((x) => !onlyIds || onlyIds.has(x.id)).map((x) => ({ value: x.id, label: `${x.name} · ${x.unit}` }))]} /></span>
        <span className="pc-pick"><SearchSelect ariaLabel="ผู้รับบริการ" placeholder="ผู้รับบริการทุกคน · พิมพ์ค้นหา" value={res} onChange={setRes}
          items={resNames.map((n) => ({ value: n, label: n }))} /></span>
        <select value={st} onChange={(e) => setSt(e.target.value as TrackStatus | "")} aria-label="สถานะ"><option value="">ทุกสถานะ</option>{(Object.keys(TRACK_TEXT) as TrackStatus[]).map((k) => <option key={k} value={k}>{TRACK_TEXT[k]}</option>)}</select>
        <button type="button" className="btn-soft pc-clear" disabled={!filtered} onClick={() => { setPicked([]); setRes(""); setSt(""); }}>ล้างตัวกรอง</button>
        {!compact && <><button type="button" className="btn-soft" onClick={print}><Icon name="print" className="h-4 w-4" /> พิมพ์</button>
        <span className="pc-nav">
          <button type="button" aria-label={mode === "day" ? "วันก่อน" : mode !== "month" ? "สัปดาห์ก่อน" : "เดือนก่อน"} onClick={() => step(-1)}>‹</button>
          <button type="button" onClick={() => setAt(today)}>วันนี้</button>
          <button type="button" aria-label={mode === "day" ? "วันถัดไป" : mode !== "month" ? "สัปดาห์หน้า" : "เดือนถัดไป"} onClick={() => step(1)}>›</button>
        </span></>}
      </div>}
      {!compact && who.length > 1 && <div className="pc-chosen" aria-label="นักบำบัดที่เลือก">{[...therapists, ...nicks].filter((t) => who.includes(t.id)).map((t) => <button key={t.id} type="button" title="กดเพื่อเอาออก" aria-label={`เอา ${t.name} ออก`} onClick={() => setPicked(who.filter((x) => x !== t.id))}>{t.name}<Icon name="close" className="h-3 w-3" /></button>)}</div>}
      {d.hrFailed && <p className="pc-hrfail" role="status">ดึงวันหยุดจากตารางเวร KIN HR ไม่สำเร็จ · ตารางอาจไม่แสดงวันหยุด</p>}
      {canAssign && !!d.sheets?.some((s) => s.dates.some((x) => x >= from && x <= to)) && <p className="pc-sheetnote" role="note">ช่วงนี้ใช้ตารางจาก Google Sheet · ย้ายหรือเพิ่มนัดที่ชีต แล้วที่นี่เปลี่ยนตามใน 1–2 นาที{d.sheets.length === 1 && d.sheets[0].url && <> · <a href={d.sheets[0].url} target="_blank" rel="noreferrer">เปิดชีต</a></>}</p>}
      {!grid7 && summary}
      {emptyWhy && <p className="pc-empty" role="status">ยังไม่มีนัดในช่วงนี้ · {emptyWhy}</p>}
      {compact && folks.length > 1 && <PhysioFolks list={folks} value={who} meId={meId} onChange={setPicked} />}
      {mode === "day" || grid7 ? (() => {
        // รายวัน = คอลัมน์ต่อนักบำบัดของวันนั้น · แบบชีต = 7 วัน แต่ละวันแยกคอลัมน์ตามคน (หัววันคลุมทุกคอลัมน์ของวัน)
        const days = mode === "day" ? [at] : span;
        const cols = staffCols(list.filter((x) => days.includes(x.date)));
        const by = new Map(days.map((dt) => [dt, mode === "day" ? cols : colsOn(cols, dt)] as const)), of = (dt: string) => by.get(dt)!;
        const W = 132, minW = 52 + days.reduce((s, dt) => s + Math.max(1, of(dt).length), 0) * W;
        const gridClass = `pc-week pc-day ${grid7 ? "pc-sheet" : ""}`;
        const gridStyle = { gridTemplateColumns: mode === "day" ? `52px repeat(${Math.max(1, cols.length)}, minmax(170px, 1fr))` : `52px ${days.map((dt) => (of(dt).length ? `repeat(${of(dt).length}, minmax(${W}px, 1fr))` : `${W}px`)).join(" ")}`, minWidth: mode === "day" ? 52 + Math.max(1, cols.length) * 170 : minW, ...(grid7 ? { "--pc-h": `${HOUR}px` } as React.CSSProperties : {}) };
        const headings = (<>
          {grid7 && <>
            <span className="pc-corner" />
            {span.map((dt) => <button key={dt} type="button" data-dayhead={dt} style={{ gridColumn: `span ${Math.max(1, of(dt).length)}` }} title="ดูวันนี้แบบรายวัน" onClick={() => { setAt(dt); setMode("day"); }} className={`pc-dh pc-sd is-link ${dt === today ? "is-today" : ""}`}><span><i>วัน{DAY_TH[dowOf(dt)]} {Number(dt.slice(8, 10))}{of(dt).length > 1 ? ` ${monthLabel(dt.slice(0, 7))}` : ""}</i><small>{nDay(dt) ? `${nDay(dt)} นัด` : of(dt).length ? "" : "ไม่มีนัด"}</small></span></button>)}
          </>}
          <span className={`pc-corner ${grid7 ? "is-2" : ""}`} />
          {days.flatMap((dt) => (grid7 && !of(dt).length ? [<span key={`e${dt}`} className="pc-dh pc-th" />] : of(dt).map((c) => colHead(c, dt))))}
        </>);
        return (
          <div className={grid7 ? "pc-sheet-frame" : "min-w-0"}>
            {grid7 && <div className="pc-sheet-head">
              {summary}
              <div className={`pc-jump ${gridM ? "is-month" : ""}`} ref={jumpRef} role="group" aria-label="ไปที่วัน">{span.map((dt) => { const n = nDay(dt); return <button key={dt} type="button" data-chip={dt} className={`${dt === today ? "is-today" : ""} ${n ? "" : "is-none"}`} aria-label={`ไปที่ ${dayLabel(dt)} · ${n ? `${n} นัด` : "ไม่มีนัด"}`} onClick={() => goDay(dt)}><span>{DAY_TH[dowOf(dt)]}</span><b>{Number(dt.slice(8, 10))}</b><small>{n ? `${n} นัด` : "–"}</small></button>; })}</div>
              <div className="pc-wwrap pc-head-scroll" ref={headRef} onScroll={e => syncScroll(e.currentTarget, wrapRef.current)}>
                <div className={gridClass} style={gridStyle}>{headings}</div>
              </div>
            </div>}
            <div className="pc-wwrap" ref={wrapRef} onScroll={e => syncScroll(e.currentTarget, headRef.current)}>
              <div className={gridClass} style={gridStyle}>
                {!grid7 && headings}
                <div className="pc-hours" style={{ height: hours.length * HOUR }}>{hours.flatMap((h) => [0, 30].map((m) => <span key={`${h}:${m}`} className={m ? "is-half" : ""} style={{ top: (h - h0 + m / 60) * HOUR }}>{String(h).padStart(2, "0")}:{m ? "30" : "00"}</span>))}</div>
                {days.flatMap((dt) => (grid7 && !of(dt).length ? [<div key={`n${dt}`} className={`pc-col is-dstart ${dt < today ? "is-past" : ""}`} style={{ height: hours.length * HOUR }} />] : of(dt).map((c, k) => colBody(c, dt, grid7 && k === 0))))}
              </div>
            </div>
          </div>
        );
      })() : mode === "week" ? (
        <div className="pc-wwrap">
          <div className="pc-week" style={{ gridTemplateColumns: `52px repeat(7, minmax(0, 1fr))` }}>
            <span className="pc-corner" />
            {wk.map((dt) => <button key={dt} type="button" title="ดูตารางวันนี้แยกตามนักบำบัด" onClick={() => { setAt(dt); setMode("day"); }} className={`pc-dh is-link ${dt === today ? "is-today" : ""}`}><i>{DAY_TH[dowOf(dt)]}</i><b>{Number(dt.slice(8, 10))}</b><small>{nDay(dt) ? `${nDay(dt)} นัด ›` : ""}</small></button>)}
            <div className="pc-hours" style={{ height: hours.length * HOUR }}>{hours.map((h) => <span key={h} style={{ top: (h - h0) * HOUR }}>{String(h).padStart(2, "0")}:00</span>)}</div>
            {wk.map((dt) => {
              const day = onDay(dt);
              const noTime = day.filter((x) => Number.isNaN(toMin(x.time)));
              return (
                <div key={dt} className={`pc-col ${dt === today ? "is-today" : ""} ${dt < today ? "is-past" : ""} ${canAdd(dt) ? "can-add" : ""} ${over === dt ? "is-over" : ""}`} style={{ height: hours.length * HOUR }}
                  title={canAdd(dt) ? "กดช่องว่างเพื่อวางนัด" : undefined}
                  onClick={(e) => { if (skipClick.current || !canAdd(dt) || (e.target as HTMLElement).closest(".pc-ev")) return; onAdd!(dt, timeAt(e)); }}
                  onMouseMove={(e) => { if (!canAdd(dt) || (e.target as HTMLElement).closest(".pc-ev")) { if (hov) setHov(null); return; } const t = timeAt(e); if (hov?.date !== dt || hov.time !== t) setHov({ date: dt, time: t }); }}
                  onMouseLeave={() => setHov(null)}
                  data-date={dt}>
                  {hours.map((h) => <i key={h} className="pc-line" style={{ top: (h - h0) * HOUR }} />)}
                  {/* ช่องเงาตามเมาส์: เห็นเวลาเริ่มก่อนกดวางนัด (เวลาจบตั้งในหน้าต่าง) */}
                  {hov?.date === dt && !drop && <div className="pc-hover" style={{ top: ((toMin(hov.time) - h0 * 60) / 60) * HOUR + 1, height: HOUR / 2 - 3 }} aria-hidden><span>+ เริ่ม {hov.time}</span></div>}
                  {groups(day).map((g, k) => g.items.length === 1 ? (
                    <div key={`${g.items[0].x.caseId}${k}`} className="pc-slot" style={{ top: ((g.s - h0 * 60) / 60) * HOUR + 1, height: Math.max(((g.e - g.s) / 60) * HOUR - 3, 30), left: 2, width: "calc(100% - 4px)" }}>
                      <Card x={g.items[0].x} />
                    </div>
                  ) : (
                    /* นัดเวลาทับกัน: กล่องเดียวเต็มช่อง ไล่ตามเวลา · กดรายการ = เปิดนัด · กดหัว = ดูรายวัน (แยกคอลัมน์ตามนักบำบัด) */
                    <div key={`g${k}`} className="pc-slot pc-cluster" style={{ top: ((g.s - h0 * 60) / 60) * HOUR + 1, minHeight: Math.max(((g.e - g.s) / 60) * HOUR - 3, 30), left: 2, width: "calc(100% - 4px)" }}>
                      <button type="button" className="pc-cl-h" onClick={(e) => { e.stopPropagation(); setAt(dt); setMode("day"); }} title="ดูตารางรายวัน แยกตามนักบำบัด">{g.items.length} นัดซ้อนกัน<span>ดูรายวัน ›</span></button>
                      {g.items.map(({ x, s: a, e: b }, j) => (
                        <button key={`${x.caseId}${j}`} type="button" className={`pc-cl-row is-${x.status === "todo" && x.date === today && b < nowMin ? "bad" : tone(x.status)}`} disabled={!canAssign && !openAll && !["done", "noRecord"].includes(x.status)}
                          onClick={(e) => { e.stopPropagation(); if (skipClick.current) return; onOpen(x); }} onPointerDown={(e) => press(e, x)}
                          title={`${x.time}–${hm(b)} · ${x.therapist} · ${x.resident} · ${TRACK_TEXT[x.status]}`}>
                          <b>{x.time}</b><span>{x.resident}{x.status === "done" ? " ✓" : ""}</span>{new Set(g.items.map((y) => y.x.therapistId)).size > 1 && <small>{x.therapist.split(" ")[0]}</small>}
                        </button>))}
                    </div>
                  ))}
                  {drop?.date === dt && preview(drop)}
                  {noTime.length > 0 && <div className="pc-notime">{noTime.map((x, k) => <Card key={k} x={x}/>)}</div>}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="pc-month">
          {WEEK.map((w) => <span key={w} className="pc-mdow">{DAY_TH[w]}</span>)}
          {cells.map((dt, k) => {
            if (!dt) return <span key={k} className="pc-mday is-blank" />;
            const day = onDay(dt);
            return (
              <div key={dt} className={`pc-mday ${dt === today ? "is-today" : ""} ${dt < today ? "is-past" : ""} ${canAdd(dt) ? "can-add" : ""} ${over === dt ? "is-over" : ""}`}
                onClick={(e) => { if (skipClick.current || !canAdd(dt) || (e.target as HTMLElement).closest(".pc-ev, .pc-more")) return; onAdd!(dt, "09:00"); }}
                data-date={dt}>
                <span className="pc-mnum"><b>{Number(dt.slice(8, 10))}</b>{nDay(dt) > 0 && <small>{nDay(dt)} นัด</small>}</span>
                {drop?.date === dt && <div className={`pc-ev is-${drop.bad ? "bad is-nodrop" : "plan"} is-preview-m`}><b>{drop.time} {drop.x.resident}</b><small>{drop.bad ? `วางไม่ได้ · ${drop.bad}` : drop === saving ? "กำลังย้าย…" : "ปล่อยเพื่อย้ายมาที่นี่"}</small></div>}
                {day.slice(0, 2).map((x, j) => <Card key={j} x={x}/>)}
                {nDay(dt) > Math.min(2, day.length) && <button type="button" className="pc-more" onClick={() => { setAt(dt); setMode("day"); }}>+{nDay(dt) - Math.min(2, day.length)} งานที่เหลือ</button>}
              </div>
            );
          })}
        </div>
      )}
      <Modal open={!!info} title={info?.pt ? "นัดจาก Google Sheet" : info?.off ? "วันหยุด" : "ช่วงไม่ว่าง"} onClose={() => setInfo(null)} footer={<button type="button" className="btn-soft" onClick={() => setInfo(null)}>ปิด</button>}>
        {info && <div className="space-y-3">
          <div className="pa-slothead">
            <b>{info.reason || "ไม่ว่าง"}</b>
            <span>วัน{DAY_FULL[dowOf(info.date)]} {dayLabel(info.date).replace(/^\S+ /, "")} · {info.s == null || info.e == null ? "ทั้งวัน" : `${hm(info.s)}–${hm(info.e)} น.`}</span>
            <span>นักบำบัด: <b>{info.therapist_name ?? therapists.find((t) => t.id === info.therapist_id)?.name ?? "-"}</b></span>
          </div>
          {!info.hid && <p className="pc-sheetnote">{info.off ? "มาจากตารางเวร KIN HR · แก้ที่ KIN HR" : info.task ? `งานทั่วไป${info.done ? " · ส่งงานแล้ว" : ""} · แก้หรือยกเลิกที่ มอบหมายและตรวจงาน` : info.sheet ? `มาจาก Google Sheet · แก้ที่ชีต แล้วที่นี่เปลี่ยนตามใน 1–2 นาที${isNick(info.therapist_id) ? ` · ชื่อ “${info.therapist_name}” ในชีตยังไม่จับคู่กับบัญชี · หัวหน้าทีมฟื้นฟูจับคู่ได้ที่แท็บ เชื่อม Google Sheet` : ""}` : `ตั้งไว้ในระบบ${info.by ? ` โดย ${info.by}` : ""} · แก้ที่แท็บ ตารางว่างทีมฟื้นฟู`}</p>}
        </div>}
      </Modal>
      {ghost && <div className={`pc-ghost ${ghost.ok ? "" : "is-no"}`} style={{ left: ghost.x + 14, top: ghost.y + 14 }} aria-hidden="true"><b>{ghost.to}</b><small>{ghost.label}</small></div>}
      <div className="pc-legend" aria-label="คำอธิบายสี">
        <span className="is-done">ทำแล้ว · บันทึกแล้ว (ลายขีด)</span><span className="is-bad">ไม่ได้ทำ / เลยเวลายังไม่บันทึก</span><span className="is-warn">เช็คอินไม่บันทึก</span><span className="is-plan">นัดไว้ / รอทำ</span>
        
        <small>{canAssign ? "กดช่องว่างเพื่อวางนัด · ลากนัดไปช่องใหม่ = ย้ายเวลา วัน หรือคนทำทันที (มือถือ: กดค้างครู่หนึ่งแล้วลาก) · กดนัดเพื่อดูรายละเอียด ยกเลิก หรือแก้แผน" : "กดนัดที่ทำแล้วเพื่อดูบันทึก"} · “แทน” = มีคนทำแทน · “ขอแทน” = นักบำบัดขอคนแทน</small>
      </div>
      {compact && openAll && <p className="pk-tip">กดนัดของวันนี้ = บันทึกและตัดคอร์ส · นัดที่ทำแล้ว = ดูบันทึก</p>}
    </div>
  );
}
