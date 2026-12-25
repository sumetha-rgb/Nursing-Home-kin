"use client";
import { useEffect, useState } from "react";
import CsvIcon from "@/components/CsvIcon";
import { DataTable, MetricGrid, Section, Tabs, Tile } from "../ui";
import Icon from "../Icon";
import { docDate, money } from "@/lib/billing";
import { boughtTotal, monthsIn, sessionsOf } from "@/lib/courseMoney";
import { downloadCsv } from "@/lib/store";
import { useSession } from "@/lib/session";
import { seesMoney } from "@/lib/perms";
import PhysioHistoryModal from "./PhysioHistoryModal";
import { MonthRangePicker, monthTh } from "../PeriodPicker";

type Course = { /** ใช้ก่อนบันทึกในระบบ ตามเลขในชีต */ from_sheet?: number | null; id: string; resident_name: string; branch_name: string; name: string; total: number; used: number; price: number; /** คอร์สยกมา: ใช้ไปก่อนเข้าระบบ (ไม่นับเป็นยอดขายและครั้งที่ทำในระบบ) */ carry?: number | null; status: string; created_by: string; billed: boolean; day: string; last_used: string | null; uses?: { d: string; an: string | null }[] };
const TABS = ["ยังเหลือ", "ใช้ครบแล้ว", "ทั้งหมด"];
/** มุมมองตาราง: 1 แถวต่อคอร์ส · 1 แถวต่อการฟื้นฟู 1 ครั้ง (ดูและค้นหาเลข AN) */
const VIEWS = ["รายคอร์ส", "รายครั้ง (เลข AN)"];

/**
 * คอร์สทีมฟื้นฟูในแดชบอร์ด: ขายไปกี่คอร์ส ใครซื้อ ใช้ไปกี่ครั้ง เหลือกี่ครั้ง
 *  branch ว่าง = ทุกสาขาที่บัญชีนี้เห็น (ผู้จัดการสาขาเห็นเฉพาะสาขาตัวเอง)
 */
export default function CourseSummary({ branch, compact, onTiles }: { branch: string; compact?: boolean; onTiles?: (t: Tile[]) => void }) {
  const { user } = useSession();
  const global = user?.role === "Global Admin";
  // ไม่มีสิทธิ์การเงิน (เช่น หัวหน้าพยาบาล) = ไม่เห็นราคาและยอดขายคอร์ส
  const fin = seesMoney(user);
  const [items, setItems] = useState<Course[] | null>(null);
  const [tab, setTab] = useState(TABS[0]);
  const [mode, setMode] = useState(VIEWS[0]);
  const each = mode === VIEWS[1];
  const [hist, setHist] = useState<Course | null>(null);
  // ช่วงเดือนของตารางและไฟล์ CSV (คอร์สที่ซื้อหรือมีการใช้ในช่วงนี้) · ว่าง = ทุกเดือน (ค่าเริ่มต้น)
  const nowMonth = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7);
  const [m0, setM0] = useState("");
  const [m1, setM1] = useState("");
  useEffect(() => {
    fetch(`/api/clinic?op=courses${branch ? `&branch=${encodeURIComponent(branch)}` : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setItems(d.items ?? [])).catch(() => setItems([]));
  }, [branch]);

  const list = items ?? [];
  const left = (c: Course) => Math.max(0, c.total - c.used);
  const month = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7);
  // คอร์สยกมาไม่ใช่คอร์สที่ขายในระบบ · ครั้งที่ใช้ก่อนเข้าระบบไม่นับในตัวเลขรวม
  const sold = list.filter((c) => c.carry == null), carried = list.length - sold.length;
  const old = (c: Course) => (c.carry ?? 0) + (c.from_sheet ?? 0), inUsed = (c: Course) => c.used - old(c), inTotal = (c: Course) => c.total - old(c);
  const thisMonth = sold.filter((c) => c.day.startsWith(month));
  const buyers = new Set((fin ? sold : list).map((c) => `${c.branch_name}|${c.resident_name}`)).size;
  const [mFrom, mTo] = m0 <= m1 ? [m0, m1] : [m1, m0];
  const inRange = (d: string) => !mFrom || (d.slice(0, 7) >= mFrom && d.slice(0, 7) <= mTo);
  const span = !mFrom ? "" : mFrom === mTo ? monthTh(mFrom) : `${monthTh(mFrom)} – ${monthTh(mTo)}`;
  const sumBaht = (l: number[]) => l.reduce((n, v) => n + Math.round(v * 100), 0) / 100;
  // ตารางและ CSV ใช้รายการเดียวกัน: ตามแท็บ และซื้อหรือใช้ในช่วงเดือนที่เลือก
  // รายครั้ง = ทุกคอร์สที่มีการใช้ในช่วงที่เลือก (ไม่แยกตามแท็บ)
  const picked = list.filter((c) => each || tab === "ทั้งหมด" || (tab === "ยังเหลือ" ? left(c) > 0 : left(c) === 0))
    .map((c) => ({ c, uses: sessionsOf(c).filter((u) => inRange(u.d)) })).filter((x) => x.uses.length || (!each && inRange(x.c.day)));
  const shown = picked.map((x) => x.c);
  const cols = ["ผู้รับบริการ", ...(global ? ["สาขา"] : []), "คอร์ส", "วันที่ซื้อ", ...(span ? ["ใช้ในช่วงที่เลือก"] : []), "ใช้แล้ว", "คงเหลือ", "ใช้ล่าสุด", ...(fin ? ["ราคา (บาท)", "ใบแจ้งหนี้"] : [])];
  const rows = picked.map(({ c, uses }) => [c.resident_name, ...(global ? [c.branch_name] : []), c.name, c.carry != null ? `ยกมา ${docDate(c.day)}` : docDate(c.day), ...(span ? [uses.length ? `${uses.length} ครั้ง${fin && c.price ? ` · ${money(sumBaht(uses.map((u) => u.baht)))} บาท` : ""}` : "-"] : []), `${c.used}/${c.total} ครั้ง`, `${left(c)} ครั้ง`, c.last_used ? docDate(c.last_used) : "ยังไม่ได้ใช้", ...(fin ? [c.price ? money(c.price) : "-", c.billed ? "ออกแล้ว" : c.price ? "รอออกใบ" : "-"] : [])]);

  // รายครั้ง: ล่าสุดอยู่บนสุด
  const visits = each ? picked.flatMap(({ c, uses }) => uses.map((u) => ({ c, u }))).sort((a, b) => b.u.d.localeCompare(a.u.d) || (b.u.an ?? "").localeCompare(a.u.an ?? "")) : [];
  const visitCols = ["วันที่ใช้", "เลข AN", "ผู้รับบริการ", ...(global ? ["สาขา"] : []), "คอร์ส", ...(fin ? ["มูลค่าที่ตัด (บาท)"] : [])];
  const visitRows = visits.map(({ c, u }) => [docDate(u.d), u.an ?? "-", c.resident_name, ...(global ? [c.branch_name] : []), c.name, ...(fin ? [c.price ? money(u.baht) : "-"] : [])]);
  const none = !items ? "กำลังโหลด…" : each ? `ยังไม่มีการใช้คอร์ส${span ? `ใน ${span}` : ""}`
    : tab === "ยังเหลือ" ? `ไม่มีคอร์สที่ยังใช้ไม่ครบ${span ? `ใน ${span}` : ""}`
      : tab === "ใช้ครบแล้ว" ? `ยังไม่มีคอร์สที่ใช้หมดทุกครั้ง${span ? `ใน ${span}` : ""} · ดูครั้งที่ใช้ไปแล้วได้ที่ "${VIEWS[1]}"`
        : span ? `ไม่มีคอร์สที่ซื้อหรือใช้ใน ${span}` : "ยังไม่มีคอร์สทีมฟื้นฟู";

  // ไม่มีสิทธิ์การเงิน (มุมงานดูแล): ดูการใช้คอร์ส ไม่แสดงจำนวนที่ขายและผู้ซื้อ
  const tiles = !fin ? [
        { label: "คอร์สที่ใช้อยู่", value: list.filter((c) => left(c) > 0).length, unit: "คอร์ส", icon: "receipt", accent: true, note: `ผู้รับบริการ ${buyers} คน` },
        { label: "ใช้ไปแล้ว", value: list.reduce((n, c) => n + inUsed(c), 0), unit: "ครั้ง", icon: "check", note: `จาก ${list.reduce((n, c) => n + inTotal(c), 0)} ครั้งในคอร์ส` },
        { label: "คงเหลือ", value: list.reduce((n, c) => n + left(c), 0), unit: "ครั้ง", icon: "history", note: `${list.filter((c) => left(c) > 0).length} คอร์สที่ยังใช้ไม่ครบ` },
        { label: "ใกล้หมด", value: list.filter((c) => left(c) > 0 && left(c) <= 2).length, unit: "คอร์ส", icon: "alert", note: "เหลือ 1–2 ครั้ง · แจ้งญาติเรื่องต่อคอร์ส" },
  ] : [
        { label: "คอร์สทีมฟื้นฟูที่ขาย", value: sold.length, unit: "คอร์ส", icon: "receipt", accent: true, note: `เดือนนี้ ${thisMonth.length} คอร์ส${fin ? ` · ${money(thisMonth.reduce((n, c) => n + c.price, 0))} บาท` : ""}${carried ? ` · ยกมา ${carried} คอร์ส ไม่นับ` : ""}` },
        { label: "ผู้ซื้อคอร์ส", value: buyers, unit: "คน", icon: "user", note: fin ? `ยอดขายรวม ${money(list.reduce((n, c) => n + c.price, 0))} บาท` : `ซื้อรวม ${list.length} คอร์ส` },
        { label: "ใช้ไปแล้ว", value: list.reduce((n, c) => n + inUsed(c), 0), unit: "ครั้ง", icon: "check", note: `จาก ${list.reduce((n, c) => n + inTotal(c), 0)} ครั้ง${carried ? "ที่ขายและยกมา" : "ที่ขาย"}` },
        { label: "คงเหลือ", value: list.reduce((n, c) => n + left(c), 0), unit: "ครั้ง", icon: "history", note: `${list.filter((c) => left(c) > 0).length} คอร์สที่ยังใช้ไม่ครบ` },
  ];
  /** วันที่ใน CSV แบบ 1/1/2570 (ไม่มี 0 นำหน้า · ปี พ.ศ.) */
  const dTxt = (d?: string | null) => (d ? `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${Number(d.slice(0, 4)) + 543}` : "");
  /** CSV ออกตามมุมมองที่เปิดอยู่ จำนวนแถวเท่ากับตาราง · แถวสุดท้ายของไฟล์ = รวมทั้งหมด
   *  รายคอร์ส: 1 แถวต่อคอร์ส (เรียงเหมือนตาราง) · รายครั้ง: 1 แถวต่อการใช้ 1 ครั้ง วันที่ใช้และเลข AN เป็นสองคอลัมน์แรก
   *  มูลค่าที่ตัด (ราคาคอร์ส ÷ จำนวนครั้ง · เฉพาะคนที่มีสิทธิ์การเงิน) อยู่ในคอลัมน์ของเดือนที่ใช้
   *  รายครั้ง: ค่าที่เป็นของทั้งคอร์ส (ราคาแพ็กเกจ จำนวนในคอร์ส ใช้แล้วทั้งหมด คงเหลือ) ขึ้นเฉพาะแถวแรกของคอร์ส เพื่อให้รวมยอดทั้งคอลัมน์แล้วไม่ซ้ำ */
  // ทุกเดือน = มีคอลัมน์เฉพาะเดือนที่มีการใช้จริง
  const csvMonths = mFrom ? monthsIn(mFrom, mTo) : [...new Set(picked.flatMap((x) => x.uses.map((u) => u.d.slice(0, 7))))].sort();
  // เลือกเดือนเดียว = คอลัมน์ของเดือนนั้นคือยอดในช่วงอยู่แล้ว ไม่ใส่ซ้ำ
  const csvSum = !mFrom || mFrom !== mTo;
  type Use = (typeof picked)[number]["uses"][number];
  const csvRow = (c: Course, uses: Use[], u?: Use, i = 0) => {
    const first = (v: string) => (i === 0 ? v : "");
    return [...(u ? [dTxt(u.d), u.an ?? ""] : []), c.resident_name, ...(global ? [c.branch_name] : []), c.carry != null ? `${c.name} (ยกมา ใช้ไปก่อนเข้าระบบ ${c.carry} ครั้ง)` : c.name, dTxt(c.day), monthTh(c.day.slice(0, 7)),
      ...(fin ? [c.billed ? "ออกแล้ว" : c.price ? "รอออกใบ" : ""] : []), first(String(boughtTotal(c))), ...(fin ? [first(c.price ? money(c.price) : "")] : []),
      ...(u ? [monthTh(u.d.slice(0, 7))] : []),
      ...csvMonths.flatMap((m) => { const on = (u ? [u] : uses).filter((x) => x.d.startsWith(m)); return [on.length ? String(on.length) : "", ...(fin ? [on.length ? money(sumBaht(on.map((x) => x.baht))) : ""] : [])]; }),
      ...(csvSum ? [first(uses.length ? String(uses.length) : ""), ...(fin ? [first(uses.length ? money(sumBaht(uses.map((x) => x.baht))) : "")] : [])] : []), first(String(c.used)), first(String(left(c)))];
  };
  const csvRows = each ? [...picked].sort((x, y) => x.c.day.localeCompare(y.c.day)).flatMap(({ c, uses }) => uses.map((u, i) => csvRow(c, uses, u, i))) : picked.map(({ c, uses }) => csvRow(c, uses));
  const csvCols = [...(each ? ["วันที่ใช้", "เลข AN"] : []), "ผู้รับบริการ", ...(global ? ["สาขา"] : []), "คอร์ส", "วันที่ซื้อ", "เดือนที่ซื้อ", ...(fin ? ["ใบแจ้งหนี้"] : []), "จำนวนในคอร์ส", ...(fin ? ["ราคาแพ็กเกจ (บาท)"] : []),
    ...(each ? ["เดือนที่ใช้"] : []), ...csvMonths.flatMap((m) => [`${monthTh(m)} (ครั้ง)`, ...(fin ? [`${monthTh(m)} (บาท)`] : [])]), ...(csvSum ? ["ใช้ในช่วงที่เลือก (ครั้ง)", ...(fin ? ["ใช้ในช่วงที่เลือก (บาท)"] : [])] : []), "ใช้แล้วทั้งหมด (ครั้ง)", "คงเหลือ (ครั้ง)"];
  /** แถวสุดท้ายของไฟล์: รวมทุกคอลัมน์ที่เป็นจำนวนครั้งและบาท */
  const csvFoot = (l: string[][]) => csvCols.map((h, i) => {
    if (i === 0) return "รวมทั้งหมด";
    if (h !== "จำนวนในคอร์ส" && !/\((ครั้ง|บาท)\)$/.test(h)) return "";
    const n = sumBaht(l.map((r) => Number(r[i].replace(/,/g, "")) || 0));
    return h.endsWith("(บาท)") ? money(n) : String(n);
  });
  const exportCsv = () => downloadCsv(`คอร์สทีมฟื้นฟู-${each ? "รายครั้ง" : `รายคอร์ส-${tab}`}-${!mFrom ? "ทุกเดือน" : mFrom === mTo ? mFrom : `${mFrom}-ถึง-${mTo}`}`, csvCols, csvRows, csvFoot);
  const key = JSON.stringify(tiles.map((t) => [t.label, t.value, t.note]));
  useEffect(() => { onTiles?.(tiles); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (compact) return <MetricGrid items={tiles} />;
  return (
    <div>
      <MetricGrid items={tiles} />
      <Section title="คอร์สทีมฟื้นฟู" sub={each ? `1 แถว = ฟื้นฟู 1 ครั้ง · ${span ? `เฉพาะที่ใช้ใน ${span}` : "ล่าสุดอยู่บนสุด"}` : span ? `เฉพาะคอร์สที่ซื้อหรือใช้ใน ${span}` : "คอร์สที่ซื้อ ใช้ไป และคงเหลือ"}
        actions={<>
          <Tabs tabs={VIEWS} value={mode} onChange={setMode} />
          {!each && <Tabs tabs={TABS} value={tab} onChange={setTab} />}
          <MonthRangePicker from={mFrom} to={mTo} max={nowMonth} right all ariaLabel="ช่วงเดือน (คอร์สที่ซื้อหรือใช้ในช่วงนี้)" onChange={(f, t) => { setM0(f); setM1(t); }} />
          <button className="btn-soft" onClick={exportCsv} disabled={!csvRows.length} title={each ? "1 แถว = ฟื้นฟู 1 ครั้ง มีเลข AN · ตามช่วงเดือนที่เลือก" : "1 แถว = 1 คอร์ส · ตามแท็บและช่วงเดือนที่เลือก"}><CsvIcon /> ส่งออก CSV {each ? "รายครั้ง" : "รายคอร์ส"} ({csvRows.length})</button>
        </>}>
        {each ? <DataTable key="visits" columns={visitCols} rows={visitRows} empty={none} actions={[{ label: "ดูบันทึก", onClick: (k) => setHist(visits[k].c) }]} />
          : <DataTable key="courses" columns={cols} rows={rows} badgeCols={fin ? [cols.length - 1] : []} empty={none}
            actions={[{ label: "ประวัติ / สรุปผล", hidden: (k) => !shown[k].used, onClick: (k) => setHist(shown[k]) }]} />}
      </Section>
      <PhysioHistoryModal courseId={hist?.id ?? null} title={hist?.resident_name ?? ""} onClose={() => setHist(null)} />
    </div>
  );
}
