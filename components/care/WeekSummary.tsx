"use client";
import { useEffect, useState } from "react";
import Icon from "../Icon";
import { useApp } from "@/lib/app";

type Summary = { overview: string; nursing: { summary: string; points: string[] }; rehab: { summary: string; points: string[] }; watch: string[] };
type Item = { summary: Summary; sources: Record<string, number>; made_by: string | null; made_at: string };
type Resp = { week: string; canMake: boolean; enabled: boolean; notReady?: boolean; item: Item | null; hasData?: boolean; stale?: boolean };

const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = day(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const mondayOf = (s: string) => { const d = day(s); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return iso(d); };
const todayTH = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
/** "1–7 ธ.ค. 2569" หรือ "29 ธ.ค. 2569 – 4 ม.ค. 2570" */
function weekText(ws: string) {
  const a = day(ws), b = day(addDays(ws, 6));
  const y = (d: Date) => d.getUTCFullYear() + 543, m = (d: Date) => TH_MON[d.getUTCMonth()];
  if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${b.getUTCDate()} ${m(b)} ${y(b)}`;
  if (y(a) === y(b)) return `${a.getUTCDate()} ${m(a)} – ${b.getUTCDate()} ${m(b)} ${y(b)}`;
  return `${a.getUTCDate()} ${m(a)} ${y(a)} – ${b.getUTCDate()} ${m(b)} ${y(b)}`;
}
const madeText = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${Number(s.slice(0, 4)) + 543} ${s.slice(11, 16)}`;
const SRC: [string, string][] = [["nurse", "บันทึกพยาบาล"], ["rehab", "บันทึกทีมฟื้นฟู"], ["vitals", "สัญญาณชีพ"], ["alerts", "แจ้งเตือน"], ["incidents", "อุบัติการณ์"], ["wounds", "แผล"], ["handovers", "ส่งเวร"], ["meds", "ซองยา"], ["tasks", "งานดูแล"], ["records", "ผลตรวจ/ประเมิน"], ["evals", "แบบประเมินทีมฟื้นฟู"]];

/**
 * สรุปรายสัปดาห์จาก AI (จันทร์–อาทิตย์): ภาพรวม · ด้านการพยาบาล · ด้านทีมฟื้นฟู (PT/OT) · สิ่งที่ควรติดตาม
 *  เปิดดูแล้วระบบสรุปให้เอง (สัปดาห์ที่มีบันทึก) · พยาบาลและทีมฟื้นฟูกด สรุปใหม่ ได้ · ผลเป็นร่างช่วยอ่าน ตรวจกับบันทึกจริงก่อนใช้
 */
export default function WeekSummary({ residentId }: { residentId: string }) {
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

  const it = d?.item, s = it?.summary;
  const partial = week === thisWeek;
  const srcText = it ? SRC.filter(([k]) => (it.sources[k] ?? 0) > 0).map(([k, t]) => `${t} ${it.sources[k]}`).join(" · ") : "";
  const canRedo = !!d?.canMake && !!d?.enabled && !d?.notReady && !!it;

  return (
    <div className="ws">
      <div className="ws-bar">
        <div className="ws-week" role="group" aria-label="เลือกสัปดาห์">
          <button type="button" className="icon-button" aria-label="สัปดาห์ก่อน" onClick={() => setWeek(addDays(week, -7))}><Icon name="chevron" className="h-4 w-4 rotate-90" /></button>
          <div><b>{weekText(week)}</b><small>{partial ? "สัปดาห์นี้ (ยังไม่จบ)" : week === addDays(thisWeek, -7) ? "สัปดาห์ที่แล้ว" : "จันทร์–อาทิตย์"}</small></div>
          <button type="button" className="icon-button" aria-label="สัปดาห์ถัดไป" disabled={week >= thisWeek} onClick={() => setWeek(addDays(week, 7))}><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>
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

      {s && it && <article className={`ws-doc${busy ? " is-busy" : ""}`}>
        <section className="ws-sec is-over"><h4>ภาพรวม</h4><p>{s.overview}</p></section>
        <section className="ws-sec is-nurse"><h4><Icon name="doc" className="h-4 w-4" /> ด้านการพยาบาล</h4><p>{s.nursing.summary}</p>
          {s.nursing.points.length > 0 && <ul>{s.nursing.points.map((x, i) => <li key={i}>{x}</li>)}</ul>}</section>
        <section className="ws-sec is-rehab"><h4><Icon name="walk" className="h-4 w-4" /> ด้านทีมฟื้นฟู (กายภาพบำบัด · กิจกรรมบำบัด)</h4><p>{s.rehab.summary}</p>
          {s.rehab.points.length > 0 && <ul>{s.rehab.points.map((x, i) => <li key={i}>{x}</li>)}</ul>}</section>
        {s.watch.length > 0 && <section className="ws-sec is-watch"><h4><Icon name="alert" className="h-4 w-4" /> ควรติดตามสัปดาห์หน้า</h4>
          <ul>{s.watch.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
        <footer className="ws-foot">
          <p>สรุปโดย AI จาก {srcText || "บันทึกของสัปดาห์นี้"}</p>
          <p>สรุปเมื่อ {madeText(it.made_at)}{it.made_by ? ` · โดย ${it.made_by}` : ""}{partial ? " · สัปดาห์ยังไม่จบ ระบบสรุปใหม่เองเมื่อมีบันทึกเพิ่ม (ไม่เกินวันละ 2 ครั้ง)" : ""}</p>
          <p className="ws-warn">AI อาจสรุปคลาดเคลื่อน · ตรวจกับบันทึกจริงก่อนใช้ตัดสินใจหรือแจ้งญาติ</p>
        </footer>
      </article>}
    </div>
  );
}
