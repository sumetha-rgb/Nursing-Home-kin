"use client";
import { useEffect, useState } from "react";
import Icon from "../Icon";
import { useApp } from "@/lib/app";
import { ThaiDateInput } from "../ui";

type Summary = { overview: string; nursing: { summary: string; points: string[] }; rehab: { summary: string; points: string[] }; watch: string[] };
type Item = { summary: Summary; sources: Record<string, number>; made_by: string | null; made_at: string };
type Resp = { week?: string; canMake: boolean; enabled: boolean; notReady?: boolean; item: Item | null; hasData?: boolean; stale?: boolean };

const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = day(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const mondayOf = (s: string) => { const d = day(s); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return iso(d); };
const todayTH = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
/** "1–7 ธ.ค. 2569" หรือ "29 ธ.ค. 2569 – 4 ม.ค. 2570" */
const weekText = (ws: string) => rangeText(ws, addDays(ws, 6));
function rangeText(from: string, to: string) {
  const a = day(from), b = day(to);
  if (from === to) return `${b.getUTCDate()} ${TH_MON[b.getUTCMonth()]} ${b.getUTCFullYear() + 543}`;
  const y = (d: Date) => d.getUTCFullYear() + 543, m = (d: Date) => TH_MON[d.getUTCMonth()];
  if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${b.getUTCDate()} ${m(b)} ${y(b)}`;
  if (y(a) === y(b)) return `${a.getUTCDate()} ${m(a)} – ${b.getUTCDate()} ${m(b)} ${y(b)}`;
  return `${a.getUTCDate()} ${m(a)} ${y(a)} – ${b.getUTCDate()} ${m(b)} ${y(b)}`;
}
const span = (from: string, to: string) => Math.round((day(to).getTime() - day(from).getTime()) / 864e5) + 1;
/** เลือกช่วงวันที่ได้ไม่เกิน 31 วัน (ตรงกับ API) */
const MAX_SPAN = 31;
const monthStart = (s: string) => `${s.slice(0, 7)}-01`;
const PRESETS: [string, () => [string, string]][] = [
  ["7 วันล่าสุด", () => [addDays(todayTH(), -6), todayTH()]],
  ["14 วันล่าสุด", () => [addDays(todayTH(), -13), todayTH()]],
  ["30 วันล่าสุด", () => [addDays(todayTH(), -29), todayTH()]],
  ["เดือนนี้", () => [monthStart(todayTH()), todayTH()]],
  ["เดือนที่แล้ว", () => { const end = addDays(monthStart(todayTH()), -1); return [monthStart(end), end]; }],
];
const madeText = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${Number(s.slice(0, 4)) + 543} ${s.slice(11, 16)}`;
const SRC: [string, string][] = [["nurse", "บันทึกพยาบาล"], ["rehab", "บันทึกทีมฟื้นฟู"], ["vitals", "สัญญาณชีพ"], ["alerts", "แจ้งเตือน"], ["incidents", "อุบัติการณ์"], ["wounds", "แผล"], ["handovers", "ส่งเวร"], ["meds", "ซองยา"], ["tasks", "งานดูแล"], ["records", "ผลตรวจ/ประเมิน"], ["evals", "แบบประเมินทีมฟื้นฟู"]];

/**
 * สรุปจาก AI: ภาพรวม · ด้านการพยาบาล · ด้านทีมฟื้นฟู (PT/OT) · สิ่งที่ควรติดตาม
 *  รายสัปดาห์ (จันทร์–อาทิตย์): เปิดดูแล้วระบบสรุปให้เอง · พยาบาลและทีมฟื้นฟูกด สรุปใหม่ ได้ · เก็บไว้ในระบบ
 *  เลือกช่วงวันที่ (ไม่เกิน 31 วัน): กด "สรุปช่วงนี้" เอง · ไม่เก็บไว้ ปิดหน้าต่างแล้วต้องสรุปใหม่
 *  ผลเป็นร่างช่วยอ่าน ตรวจกับบันทึกจริงก่อนใช้
 */
export default function WeekSummary({ residentId }: { residentId: string }) {
  const [mode, setMode] = useState<"week" | "range">("week");
  return (
    <div className="ws">
      <div className="segmented-tabs ws-mode" role="tablist" aria-label="ช่วงที่สรุป">
        {([["week", "รายสัปดาห์"], ["range", "เลือกช่วงวันที่"]] as const).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? "is-selected" : ""} onClick={() => setMode(k)}>{t}</button>
        ))}
      </div>
      {mode === "week" ? <WeekView residentId={residentId} /> : <RangeView residentId={residentId} />}
    </div>
  );
}

function WeekView({ residentId }: { residentId: string }) {
  const { toast } = useApp();
  const thisWeek = mondayOf(todayTH());
  const [week, setWeek] = useState(thisWeek);
  const [d, setD] = useState<Resp | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  /** สรุป: auto = ตอนเปิดดู (ระบบสรุปให้เอง) · manual = พยาบาล/ทีมฟื้นฟูกด สรุปใหม่ */
  const post = async (auto: boolean) => {
    const r = await fetch("/api/week-summary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resident: residentId, week, auto }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "สรุปไม่สำเร็จ");
    return j.item as Item;
  };
  // เปิดสัปดาห์ไหน โหลดสรุปที่มี · ยังไม่มี (หรือมีบันทึกใหม่/รูปแบบเก่า) และสัปดาห์นั้นมีบันทึก = สรุปให้เองโดยไม่ต้องกดปุ่ม
  useEffect(() => {
    let off = false;
    setD(null); setErr(""); setBusy(false);
    (async () => {
      try {
        const r = await fetch(`/api/week-summary?resident=${encodeURIComponent(residentId)}&week=${week}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "โหลดไม่สำเร็จ");
        if (off) return;
        setD(j);
        if (!(j.enabled && !j.notReady && j.hasData && (!j.item || j.stale))) return;
        setBusy(true);
        const item = await post(true);
        if (!off) setD((x) => (x ? { ...x, item, stale: false } : x));
      } catch (e) { if (!off) setErr((e as Error).message); } finally { if (!off) setBusy(false); }
    })();
    return () => { off = true; };
  }, [residentId, week]);

  const redo = async () => {
    setBusy(true); setErr("");
    try { const item = await post(false); setD((x) => (x ? { ...x, item, stale: false } : x)); toast("สรุปใหม่แล้ว"); }
    catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  const it = d?.item;
  const partial = week === thisWeek;
  const canRedo = !!d?.canMake && !!d?.enabled && !d?.notReady && !!it;

  return (
    <>
      <div className="ws-bar">
        <div className="ws-week" role="group" aria-label="เลือกสัปดาห์">
          <button type="button" className="icon-button" aria-label="สัปดาห์ก่อน" onClick={() => setWeek(addDays(week, -7))}><Icon name="chevron" className="h-4 w-4 rotate-90" /></button>
          <div><b>{weekText(week)}</b><small>{partial ? "สัปดาห์นี้ (ยังไม่จบ)" : week === addDays(thisWeek, -7) ? "สัปดาห์ที่แล้ว" : "จันทร์–อาทิตย์"}</small></div>
          <button type="button" className="icon-button" aria-label="สัปดาห์ถัดไป" disabled={week >= thisWeek} onClick={() => setWeek(addDays(week, 7))}><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>
          {/* กระโดดไปสัปดาห์ของวันที่เลือกจากปฏิทิน */}
          <ThaiDateInput className="ws-jump" label="ไปสัปดาห์ของวันที่" value={week} max={todayTH()} required onChange={(v) => v && setWeek(mondayOf(v))} />
          {week !== thisWeek && <button type="button" className="row-action" onClick={() => setWeek(thisWeek)}>สัปดาห์นี้</button>}
        </div>
        {canRedo && !busy && <button type="button" className="row-action inline-flex items-center gap-1" onClick={redo}><Icon name="refresh" className="h-3.5 w-3.5" /> สรุปใหม่</button>}
      </div>

      {err && <p role="alert" className="pk-empty">{err}</p>}
      {!d && !err && <p className="pk-empty">กำลังโหลด…</p>}
      {d?.notReady && <p role="status" className="ws-note">หน้านี้พร้อมใช้หลังผู้ดูแลระบบอัปเดตฐานข้อมูล</p>}
      {d && !d.notReady && !d.enabled && !it && <p role="status" className="ws-note">ยังไม่ได้ตั้งค่า AI ของระบบ · แจ้งผู้ดูแลระบบ</p>}
      {d && !d.notReady && d.enabled && !it && !busy && !err && !d.hasData && <p className="pk-empty">สัปดาห์นี้ยังไม่มีบันทึกให้สรุป</p>}
      {busy && <p role="status" className="ws-busy"><i aria-hidden /> AI กำลังสรุปสัปดาห์นี้ให้ · ประมาณ 30 วินาที</p>}
      {busy && !it && <div className="ws-skel" aria-hidden><i /><i /><i /></div>}
      {it && <Doc it={it} busy={busy} watchTitle="ควรติดตามสัปดาห์หน้า" from="บันทึกของสัปดาห์นี้"
        note={partial ? "สัปดาห์ยังไม่จบ ระบบสรุปใหม่เองเมื่อมีบันทึกเพิ่ม (ไม่เกินวันละ 2 ครั้ง)" : ""} />}
    </>
  );
}

/** เลือกช่วงวันที่เอง (ไม่เกิน 31 วัน) · กดสรุปเอง · จำผลไว้ระหว่างเปิดหน้าต่างนี้ (เปลี่ยนช่วงแล้วกลับมาไม่ต้องสรุปซ้ำ) */
function RangeView({ residentId }: { residentId: string }) {
  const { toast } = useApp();
  const today = todayTH();
  const [[from, to], setRange] = useState<[string, string]>(() => [addDays(today, -6), today]);
  const [d, setD] = useState<Resp | null>(null);
  const [done, setDone] = useState<Record<string, Item>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const key = `${from}|${to}`;
  const it = done[key];

  useEffect(() => {
    let off = false;
    setD(null); setErr("");
    fetch(`/api/week-summary?resident=${encodeURIComponent(residentId)}&from=${from}&to=${to}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "โหลดไม่สำเร็จ"); if (!off) setD(j); })
      .catch((e) => { if (!off) setErr((e as Error).message); });
    return () => { off = true; };
  }, [residentId, from, to]);

  /** เปลี่ยนวันเริ่ม/วันสิ้นสุด แล้วปรับอีกฝั่งให้ช่วงไม่กลับด้านและไม่เกิน 31 วัน */
  const setFrom = (v: string) => { if (!v) return; let t = to; if (t < v || span(v, t) > MAX_SPAN) t = addDays(v, MAX_SPAN - 1) > today ? today : addDays(v, MAX_SPAN - 1); setRange([v, t]); };
  const setTo = (v: string) => { if (!v) return; let f = from; if (f > v || span(f, v) > MAX_SPAN) f = addDays(v, -(MAX_SPAN - 1)); setRange([f, v]); };

  const make = async () => {
    setBusy(true); setErr("");
    const k = key;
    try {
      const r = await fetch("/api/week-summary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resident: residentId, from, to }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "สรุปไม่สำเร็จ");
      setDone((x) => ({ ...x, [k]: j.item as Item }));
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  const days = span(from, to);
  const ready = !!d && d.enabled && d.hasData;
  return (
    <>
      <div className="ws-range">
        <div className="ws-presets" role="group" aria-label="ช่วงที่ใช้บ่อย">
          {PRESETS.map(([t, f]) => { const [a, b] = f(); return (
            <button key={t} type="button" className={`ws-chip${a === from && b === to ? " is-on" : ""}`} aria-pressed={a === from && b === to} disabled={busy} onClick={() => setRange([a, b])}>{t}</button>
          ); })}
        </div>
        <div className="ws-dates">
          <label><span>ตั้งแต่</span><ThaiDateInput label="ตั้งแต่วันที่" value={from} max={today} required disabled={busy} onChange={setFrom} /></label>
          <label><span>ถึง</span><ThaiDateInput label="ถึงวันที่" value={to} min={from} max={today} required disabled={busy} onChange={setTo} /></label>
          <button type="button" className="btn-primary inline-flex items-center gap-1" disabled={!ready || busy} onClick={make}>
            <Icon name={it ? "refresh" : "star"} className="h-4 w-4" /> {it ? "สรุปใหม่" : "สรุปช่วงนี้"}
          </button>
        </div>
        <p className="ws-range-h"><b>{rangeText(from, to)}</b> · {days} วัน{to >= today ? " (ถึงวันนี้)" : ""} · เลือกได้ไม่เกิน {MAX_SPAN} วัน</p>
      </div>

      {err && <p role="alert" className="pk-empty">{err}</p>}
      {!d && !err && <p className="pk-empty">กำลังโหลด…</p>}
      {d && !d.enabled && <p role="status" className="ws-note">ยังไม่ได้ตั้งค่า AI ของระบบ · แจ้งผู้ดูแลระบบ</p>}
      {d && d.enabled && !d.hasData && !it && <p className="pk-empty">ช่วงนี้ยังไม่มีบันทึกให้สรุป</p>}
      {ready && !it && !busy && <p className="pk-empty">กด “สรุปช่วงนี้” ให้ AI สรุปบันทึกทั้ง {days} วัน</p>}
      {busy && <p role="status" className="ws-busy"><i aria-hidden /> AI กำลังสรุปช่วงนี้ให้ · ประมาณ 30–60 วินาที</p>}
      {busy && !it && <div className="ws-skel" aria-hidden><i /><i /><i /></div>}
      {it && <Doc it={it} busy={busy} watchTitle="ควรติดตามต่อ" from={`บันทึก ${days} วัน`} note="สรุปช่วงวันที่ไม่ถูกเก็บไว้ในระบบ · ปิดหน้าต่างแล้วต้องกดสรุปใหม่" />}
    </>
  );
}

function Doc({ it, busy, watchTitle, from, note }: { it: Item; busy: boolean; watchTitle: string; from: string; note: string }) {
  const s = it.summary;
  const srcText = SRC.filter(([k]) => (it.sources[k] ?? 0) > 0).map(([k, t]) => `${t} ${it.sources[k]}`).join(" · ");
  return (
    <article className={`ws-doc${busy ? " is-busy" : ""}`}>
      <section className="ws-sec is-over"><h4>ภาพรวม</h4><p>{s.overview}</p></section>
      <section className="ws-sec is-nurse"><h4><Icon name="doc" className="h-4 w-4" /> ด้านการพยาบาล</h4><p>{s.nursing.summary}</p>
        {s.nursing.points.length > 0 && <ul>{s.nursing.points.map((x, i) => <li key={i}>{x}</li>)}</ul>}</section>
      <section className="ws-sec is-rehab"><h4><Icon name="walk" className="h-4 w-4" /> ด้านทีมฟื้นฟู (กายภาพบำบัด · กิจกรรมบำบัด)</h4><p>{s.rehab.summary}</p>
        {s.rehab.points.length > 0 && <ul>{s.rehab.points.map((x, i) => <li key={i}>{x}</li>)}</ul>}</section>
      {s.watch.length > 0 && <section className="ws-sec is-watch"><h4><Icon name="alert" className="h-4 w-4" /> {watchTitle}</h4>
        <ul>{s.watch.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
      <footer className="ws-foot">
        <p>สรุปโดย AI จาก {srcText || from}</p>
        <p>สรุปเมื่อ {madeText(it.made_at)}{it.made_by ? ` · โดย ${it.made_by}` : ""}{note ? ` · ${note}` : ""}</p>
        <p className="ws-warn">AI อาจสรุปคลาดเคลื่อน · ตรวจกับบันทึกจริงก่อนใช้ตัดสินใจหรือแจ้งญาติ</p>
      </footer>
    </article>
  );
}
