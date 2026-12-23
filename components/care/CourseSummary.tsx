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

type Course = { id: string; resident_name: string; branch_name: string; name: string; total: number; used: number; price: number; status: string; created_by: string; billed: boolean; day: string; last_used: string | null; uses?: { d: string; an: string | null }[] };
const TABS = ["ยังเหลือ", "ใช้ครบแล้ว", "ทั้งหมด"];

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
  const thisMonth = list.filter((c) => c.day.startsWith(month));
  const buyers = new Set(list.map((c) => `${c.branch_name}|${c.resident_name}`)).size;
  const [mFrom, mTo] = m0 <= m1 ? [m0, m1] : [m1, m0];
  const inRange = (d: string) => !mFrom || (d.slice(0, 7) >= mFrom && d.slice(0, 7) <= mTo);
  const span = !mFrom ? "" : mFrom === mTo ? monthTh(mFrom) : `${monthTh(mFrom)} – ${monthTh(mTo)}`;
  const sumBaht = (l: number[]) => l.reduce((n, v) => n + Math.round(v * 100), 0) / 100;
  // ตารางและ CSV ใช้รายการเดียวกัน: ตามแท็บ และซื้อหรือใช้ในช่วงเดือนที่เลือก
  const picked = list.filter((c) => tab === "ทั้งหมด" || (tab === "ยังเหลือ" ? left(c) > 0 : left(c) === 0))
    .map((c) => ({ c, uses: sessionsOf(c).filter((u) => inRange(u.d)) })).filter((x) => x.uses.length || inRange(x.c.day));
  const shown = picked.map((x) => x.c);
  const cols = ["ผู้รับบริการ", ...(global ? ["สาขา"] : []), "คอร์ส", "วันที่ซื้อ", ...(span ? ["ใช้ในช่วงที่เลือก"] : []), "ใช้แล้ว", "คงเหลือ", "ใช้ล่าสุด", ...(fin ? ["ราคา (บาท)", "ใบแจ้งหนี้"] : [])];
  const rows = picked.map(({ c, uses }) => [c.resident_name, ...(global ? [c.branch_name] : []), c.name, docDate(c.day), ...(span ? [uses.length ? `${uses.length} ครั้ง${fin && c.price ? ` · ${money(sumBaht(uses.map((u) => u.baht)))} บาท` : ""}` : "-"] : []), `${c.used}/${c.total} ครั้ง`, `${left(c)} ครั้ง`, c.last_used ? docDate(c.last_used) : "ยังไม่ได้ใช้", ...(fin ? [c.price ? money(c.price) : "-", c.billed ? "ออกแล้ว" : c.price ? "รอออกใบ" : "-"] : [])]);

  // ไม่มีสิทธิ์การเงิน (มุมงานดูแล): ดูการใช้คอร์ส ไม่แสดงจำนวนที่ขายและผู้ซื้อ
  const tiles = !fin ? [
        { label: "คอร์สที่ใช้อยู่", value: list.filter((c) => left(c) > 0).length, unit: "คอร์ส", icon: "receipt", accent: true, note: `ผู้รับบริการ ${buyers} คน` },
        { label: "ใช้ไปแล้ว", value: list.reduce((n, c) => n + c.used, 0), unit: "ครั้ง", icon: "check", note: `จาก ${list.reduce((n, c) => n + c.total, 0)} ครั้งในคอร์ส` },
        { label: "คงเหลือ", value: list.reduce((n, c) => n + left(c), 0), unit: "ครั้ง", icon: "history", note: `${list.filter((c) => left(c) > 0).length} คอร์สที่ยังใช้ไม่ครบ` },
        { label: "ใกล้หมด", value: list.filter((c) => left(c) > 0 && left(c) <= 2).length, unit: "คอร์ส", icon: "alert", note: "เหลือ 1–2 ครั้ง · แจ้งญาติเรื่องต่อคอร์ส" },
  ] : [
        { label: "คอร์สทีมฟื้นฟูที่ขาย", value: list.length, unit: "คอร์ส", icon: "receipt", accent: true, note: `เดือนนี้ ${thisMonth.length} คอร์ส${fin ? ` · ${money(thisMonth.reduce((n, c) => n + c.price, 0))} บาท` : ""}` },
        { label: "ผู้ซื้อคอร์ส", value: buyers, unit: "คน", icon: "user", note: fin ? `ยอดขายรวม ${money(list.reduce((n, c) => n + c.price, 0))} บาท` : `ซื้อรวม ${list.length} คอร์ส` },
        { label: "ใช้ไปแล้ว", value: list.reduce((n, c) => n + c.used, 0), unit: "ครั้ง", icon: "check", note: `จาก ${list.reduce((n, c) => n + c.total, 0)} ครั้งที่ขาย` },
        { label: "คงเหลือ", value: list.reduce((n, c) => n + left(c), 0), unit: "ครั้ง", icon: "history", note: `${list.filter((c) => left(c) > 0).length} คอร์สที่ยังใช้ไม่ครบ` },
  ];
  /** วันที่ใน CSV แบบ 1/1/2570 (ไม่มี 0 นำหน้า · ปี พ.ศ.) */
  const dTxt = (d?: string | null) => (d ? `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${Number(d.slice(0, 4)) + 543}` : "");
  /** CSV: 1 แถวต่อการใช้คอร์ส 1 ครั้งในช่วงเดือนที่เลือก (ตามแท็บที่เปิดอยู่) · วันที่ใช้และเลข AN เป็นสองคอลัมน์แรก · คอร์สที่ซื้อในช่วงนี้แต่ยังไม่ได้ใช้ = 1 แถว ช่องวันที่ใช้ว่าง
   *  มูลค่าที่ตัดของครั้งนั้น (ราคาคอร์ส ÷ จำนวนครั้ง · เฉพาะคนที่มีสิทธิ์การเงิน) อยู่ในคอลัมน์ของเดือนที่ใช้
   *  ค่าที่เป็นของทั้งคอร์ส (ราคาแพ็กเกจ จำนวนในคอร์ส ใช้แล้วทั้งหมด คงเหลือ) ขึ้นเฉพาะแถวแรกของคอร์ส เพื่อให้รวมยอดทั้งคอลัมน์แล้วไม่ซ้ำ · คอลัมน์สุดท้าย = คงเหลือ
   *  รวมช่วงที่เลือก = ครั้งและบาทของคอร์สนั้นทุกเดือนที่เลือก · แถวสุดท้ายของไฟล์ = รวมทั้งหมด */
  // ทุกเดือน = มีคอลัมน์เฉพาะเดือนที่มีการใช้จริง
  const csvMonths = mFrom ? monthsIn(mFrom, mTo) : [...new Set(picked.flatMap((x) => x.uses.map((u) => u.d.slice(0, 7))))].sort();
  const csvList = [...picked].sort((a, b) => a.c.day.localeCompare(b.c.day));
  const csvRows = csvList.flatMap(({ c, uses }) => (uses.length ? uses : [null]).map((u, i) => {
    const first = (v: string) => (i === 0 ? v : "");
    return [u ? dTxt(u.d) : "", u?.an ?? "", c.resident_name, ...(global ? [c.branch_name] : []), c.name, dTxt(c.day), monthTh(c.day.slice(0, 7)),
      ...(fin ? [c.billed ? "ออกแล้ว" : c.price ? "รอออกใบ" : ""] : []), first(String(boughtTotal(c))), ...(fin ? [first(c.price ? money(c.price) : "")] : []),
      u ? monthTh(u.d.slice(0, 7)) : "", ...csvMonths.flatMap((m) => { const on = u?.d.startsWith(m); return [on ? "1" : "", ...(fin ? [on ? money(u!.baht) : ""] : [])]; }),
      first(uses.length ? String(uses.length) : ""), ...(fin ? [first(uses.length ? money(sumBaht(uses.map((x) => x.baht))) : "")] : []), first(String(c.used)), first(String(left(c)))];
  }));
  const csvCols = ["วันที่ใช้", "เลข AN", "ผู้รับบริการ", ...(global ? ["สาขา"] : []), "คอร์ส", "วันที่ซื้อ", "เดือนที่ซื้อ", ...(fin ? ["ใบแจ้งหนี้"] : []), "จำนวนในคอร์ส", ...(fin ? ["ราคาแพ็กเกจ (บาท)"] : []),
      "เดือนที่ใช้", ...csvMonths.flatMap((m) => [`${monthTh(m)} (ครั้ง)`, ...(fin ? [`${monthTh(m)} (บาท)`] : [])]), "รวมช่วงที่เลือก (ครั้ง)", ...(fin ? ["รวมช่วงที่เลือก (บาท)"] : []), "ใช้แล้วทั้งหมด (ครั้ง)", "คงเหลือ (ครั้ง)"];
  /** แถวสุดท้ายของไฟล์: รวมทุกคอลัมน์ที่เป็นจำนวนครั้งและบาท */
  const csvFoot = (l: string[][]) => csvCols.map((h, i) => {
    if (i === 0) return "รวมทั้งหมด";
    if (h !== "จำนวนในคอร์ส" && !/\((ครั้ง|บาท)\)$/.test(h)) return "";
    const n = sumBaht(l.map((r) => Number(r[i].replace(/,/g, "")) || 0));
    return h.endsWith("(บาท)") ? money(n) : String(n);
  });
  const exportCsv = () => downloadCsv(`คอร์สทีมฟื้นฟู-${tab}-${!mFrom ? "ทุกเดือน" : mFrom === mTo ? mFrom : `${mFrom}-ถึง-${mTo}`}`, csvCols, csvRows, csvFoot);
  const key = JSON.stringify(tiles.map((t) => [t.label, t.value, t.note]));
  useEffect(() => { onTiles?.(tiles); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (compact) return <MetricGrid items={tiles} />;
  return (
    <div>
      <MetricGrid items={tiles} />
      <Section title="คอร์สทีมฟื้นฟู" sub={span ? `เฉพาะคอร์สที่ซื้อหรือใช้ใน ${span}` : "คอร์สที่ซื้อ ใช้ไป และคงเหลือ"}
        actions={<>
          <Tabs tabs={TABS} value={tab} onChange={setTab} />
          <MonthRangePicker from={mFrom} to={mTo} max={nowMonth} right all ariaLabel="ช่วงเดือน (คอร์สที่ซื้อหรือใช้ในช่วงนี้)" onChange={(f, t) => { setM0(f); setM1(t); }} />
          <button className="btn-soft" onClick={exportCsv} disabled={!csvRows.length} title={`${csvRows.length} แถว จาก ${csvList.length} คอร์สที่ซื้อหรือใช้ในช่วงเดือนที่เลือก`}><CsvIcon /> ส่งออก CSV ({csvRows.length})</button>
        </>}>
        <DataTable columns={cols} rows={rows} badgeCols={fin ? [cols.length - 1] : []} empty={items ? (span ? `ไม่มีคอร์สที่ซื้อหรือใช้ใน ${span}` : tab === "ยังเหลือ" ? "ไม่มีคอร์สที่ยังใช้ไม่ครบ" : "ยังไม่มีคอร์สทีมฟื้นฟู") : "กำลังโหลด…"}
          actions={[{ label: "ประวัติ / สรุปผล", hidden: (k) => !shown[k].used, onClick: (k) => setHist(shown[k]) }]} />
      </Section>
      <PhysioHistoryModal courseId={hist?.id ?? null} title={hist?.resident_name ?? ""} onClose={() => setHist(null)} />
    </div>
  );
}
