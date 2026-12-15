"use client";
import { useEffect, useState } from "react";
import CsvIcon from "@/components/CsvIcon";
import { DataTable, MetricGrid, Section, Tabs, Tile } from "../ui";
import Icon from "../Icon";
import { docDate, money } from "@/lib/billing";
import { downloadCsv } from "@/lib/store";
import { useSession } from "@/lib/session";
import { seesMoney } from "@/lib/perms";
import PhysioHistoryModal from "./PhysioHistoryModal";
import { MonthRangePicker, monthTh } from "../PeriodPicker";

type Course = { id: string; resident_name: string; branch_name: string; name: string; total: number; used: number; price: number; status: string; created_by: string; billed: boolean; day: string; last_used: string | null; use_months?: Record<string, number> };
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
  // ช่วงเดือนของไฟล์ CSV (ตามวันที่ซื้อ) · ค่าเริ่มต้น = เดือนนี้
  const nowMonth = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7);
  const [m0, setM0] = useState(nowMonth);
  const [m1, setM1] = useState(nowMonth);
  useEffect(() => {
    fetch(`/api/clinic?op=courses${branch ? `&branch=${encodeURIComponent(branch)}` : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setItems(d.items ?? [])).catch(() => setItems([]));
  }, [branch]);

  const list = items ?? [];
  const left = (c: Course) => Math.max(0, c.total - c.used);
  const month = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7);
  const thisMonth = list.filter((c) => c.day.startsWith(month));
  const buyers = new Set(list.map((c) => `${c.branch_name}|${c.resident_name}`)).size;
  const shown = list.filter((c) => tab === "ทั้งหมด" || (tab === "ยังเหลือ" ? left(c) > 0 : left(c) === 0));
  const cols = ["ผู้รับบริการ", ...(global ? ["สาขา"] : []), "คอร์ส", "วันที่ซื้อ", "ใช้แล้ว", "คงเหลือ", "ใช้ล่าสุด", ...(fin ? ["ราคา (บาท)", "ใบแจ้งหนี้"] : [])];
  const rows = shown.map((c) => [c.resident_name, ...(global ? [c.branch_name] : []), c.name, docDate(c.day), `${c.used}/${c.total} ครั้ง`, `${left(c)} ครั้ง`, c.last_used ? docDate(c.last_used) : "ยังไม่ได้ใช้", ...(fin ? [c.price ? money(c.price) : "-", c.billed ? "ออกแล้ว" : c.price ? "รอออกใบ" : "-"] : [])]);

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
  /** CSV: วันที่ซื้อเป็นคอลัมน์แรก ตามด้วยเดือนที่ซื้อ (เช่น มกราคม 2570 · ใช้กรอง/จัดกลุ่มใน Excel)
   *  แทน "ใช้ล่าสุด" ด้วยคอลัมน์รายเดือน "ใช้ ธันวาคม 2569" = จำนวนครั้งที่ใช้ในเดือนนั้น (เพิ่มคอลัมน์ตามเดือนที่มีการใช้ของคอร์สในไฟล์ · เรียงเก่า → ใหม่) · ตัวเลขล้วน ไม่มีคำว่า "ครั้ง" (คำนวณต่อในโปรแกรมตารางได้) · เฉพาะคอร์สที่ซื้อในช่วงเดือนที่เลือก */
  const [mFrom, mTo] = m0 <= m1 ? [m0, m1] : [m1, m0];
  const csvList = shown.filter((c) => c.day.slice(0, 7) >= mFrom && c.day.slice(0, 7) <= mTo).sort((a, b) => a.day.localeCompare(b.day));
  const useMonths = [...new Set(csvList.flatMap((c) => Object.keys(c.use_months ?? {})))].sort();
  const exportCsv = () => downloadCsv(`คอร์สทีมฟื้นฟู-${tab}-${mFrom === mTo ? mFrom : `${mFrom}-ถึง-${mTo}`}`,
    ["วันที่ซื้อ", "เดือนที่ซื้อ", "ผู้รับบริการ", ...(global ? ["สาขา"] : []), "คอร์ส", "จำนวนในคอร์ส", "ใช้แล้ว", "คงเหลือ", ...useMonths.map((m) => `ใช้ ${monthTh(m)}`), ...(fin ? ["ราคา (บาท)", "ใบแจ้งหนี้"] : [])],
    csvList.map((c) => [dTxt(c.day), monthTh(c.day.slice(0, 7)), c.resident_name, ...(global ? [c.branch_name] : []), c.name, String(c.total), String(c.used), String(left(c)), ...useMonths.map((m) => (c.use_months?.[m] ? String(c.use_months[m]) : "")), ...(fin ? [c.price ? money(c.price) : "", c.billed ? "ออกแล้ว" : c.price ? "รอออกใบ" : ""] : [])]));
  const key = JSON.stringify(tiles.map((t) => [t.label, t.value, t.note]));
  useEffect(() => { onTiles?.(tiles); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (compact) return <MetricGrid items={tiles} />;
  return (
    <div>
      <MetricGrid items={tiles} />
      <Section title="คอร์สทีมฟื้นฟู" sub="คอร์สที่ซื้อ ใช้ไป และคงเหลือ"
        actions={<>
          <Tabs tabs={TABS} value={tab} onChange={setTab} />
          <MonthRangePicker from={mFrom} to={mTo} max={nowMonth} right ariaLabel="ช่วงเดือนที่ส่งออก (ตามวันที่ซื้อ)" onChange={(f, t) => { setM0(f); setM1(t); }} />
          <button className="btn-soft" onClick={exportCsv} title={`คอร์สที่ซื้อในช่วงเดือนที่เลือก ${csvList.length} คอร์ส`}><CsvIcon /> ส่งออก CSV ({csvList.length})</button>
        </>}>
        <DataTable columns={cols} rows={rows} badgeCols={fin ? [cols.length - 1] : []} empty={items ? (tab === "ยังเหลือ" ? "ไม่มีคอร์สที่ยังใช้ไม่ครบ" : "ยังไม่มีคอร์สทีมฟื้นฟู") : "กำลังโหลด…"}
          actions={[{ label: "ประวัติ / สรุปผล", hidden: (k) => !shown[k].used, onClick: (k) => setHist(shown[k]) }]} />
      </Section>
      <PhysioHistoryModal courseId={hist?.id ?? null} title={hist?.resident_name ?? ""} onClose={() => setHist(null)} />
    </div>
  );
}
