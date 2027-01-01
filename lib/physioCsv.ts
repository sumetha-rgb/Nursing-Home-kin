import { DAY_FULL, dowOf, minOn, monthLabel, placeOn, scheduleLeft, TRACK_TEXT, type PhysioBlock, type PhysioCase, type TrackRow } from "./physio";

/**
 * โหลดตารางทีมฟื้นฟูเป็น CSV (25 ธ.ค. 2569) · ได้ตามช่วงวันและตัวกรองที่เห็นบนจอ
 *  แบบตาราง = วันที่ เวลา แล้วคอลัมน์ต่อนักบำบัด (หน้าตาเหมือน Google Sheet) · แบบรายการ = 1 แถวต่อ 1 นัด (กรองและรวมยอดใน Excel ได้)
 *  นัดจากชีตที่ยังไม่ผูกคอร์ส (แถบสีฟ้า) อยู่ในไฟล์ด้วย ไฟล์จะได้ไม่ขาดนัด
 */
export type CsvSrc = { rows: TrackRow[]; blocks: PhysioBlock[]; cases: PhysioCase[]; /** คอลัมน์ตามลำดับบนจอ · id ว่าง = ยังไม่มีคนทำ */ cols: { id: string; name: string }[]; /** หน่วยของคอลัมน์ เช่น PT OT IPD */ unitOf: (id: string | null) => string };
type Csv = { columns: string[]; rows: string[][] };
const min = (t: string) => (/^\d{1,2}:\d{2}$/.test(t) ? Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]) : null);
const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const dmy = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${Number(d.slice(0, 4)) + 543}`;
const dTxt = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${Number(d.slice(0, 4)) + 543}`;
const bare = (n: string) => n.replace(/ · (PTA|PT|OT|ST|TCM|SS)$/, "");

/** ส่วนท้ายชื่อไฟล์: วันเดียว 25-12-2569 · หลายวัน 21-12-2569-ถึง-27-12-2569 · ทั้งเดือน ธันวาคม 2569 */
export const csvSpan = (from: string, to: string, month?: boolean) => (month ? monthLabel(from.slice(0, 7)) : from === to ? dmy(from) : `${dmy(from)}-ถึง-${dmy(to)}`);

function info(s: CsvSrc, x: TrackRow) {
  const c = s.cases.find((k) => k.id === x.caseId), a = min(x.time), len = c ? minOn(c, x.date) : 60;
  return { c, a, e: a === null || x.recordedOnly ? null : a + len, len, unit: x.service || s.unitOf(x.therapistId), place: placeOn(c, x.date).replace(/^\((.*)\)$/, "$1"), memo: c?.plan_slots?.memo?.[x.date] ?? "", no: x.no ?? (x.n ? String(x.n) : ""),
    left: String(scheduleLeft(x, x.sheetTotal ?? c?.total) ?? "") };
}

export function scheduleList(s: CsvSrc, branches = false): Csv {
  const out: { k: string; r: string[] }[] = [];
  for (const x of s.rows) {
    const i = info(s, x);
    out.push({ k: `${x.date}${String(i.a ?? 1441).padStart(4, "0")}`, r: [dTxt(x.date), DAY_FULL[dowOf(x.date)], i.a === null ? "" : hm(i.a), i.e === null ? "" : hm(i.e), i.c?.room ?? "", x.resident, ...(branches ? [i.c?.branch_name ?? ""] : []), i.c?.name ?? "", i.no, String(x.sheetTotal ?? i.c?.total ?? ""), i.left,
      x.therapist === "-" ? "ยังไม่มีคนทำ" : bare(x.therapist), x.therapistId ? i.unit : "", TRACK_TEXT[x.status], i.place, i.memo] });
  }
  for (const b of s.blocks) if (b.pt && b.ap) out.push({ k: `${b.date}${String(b.s ?? 1441).padStart(4, "0")}`, r: [dTxt(b.date), DAY_FULL[dowOf(b.date)], b.s == null ? "" : hm(b.s), b.e == null ? "" : hm(b.e), b.ap.room, b.ap.name, ...(branches ? [""] : []), b.ap.service ?? "", b.ap.no, b.ap.total === null ? "" : String(b.ap.total), "",
    b.therapist_name ?? "", b.ap.service || s.unitOf(b.therapist_id), `ยังไม่ผูกคอร์ส${b.ap.why ? ` (${b.ap.why})` : ""}`, b.ap.place.replace(/^\((.*)\)$/, "$1"), ""] });
  return { columns: ["วันที่", "วัน", "เวลาเริ่ม", "เวลาจบ", "ห้อง", "ผู้รับบริการ", ...(branches ? ["สาขา"] : []), "คอร์ส", "ครั้งที่", "จากทั้งหมด", "เหลือหลังทำ", "นักบำบัด", "หน่วย", "สถานะ", "ทำที่", "หมายเหตุ"],
    rows: out.sort((a, b) => a.k.localeCompare(b.k)).map((x) => x.r) };
}

export function scheduleGrid(s: CsvSrc): Csv {
  /** วันที่|นาที (-1 = ทั้งวัน · 1441 = ไม่ระบุเวลา) → คอลัมน์ → ข้อความ */
  const at = new Map<string, Map<string, string[]>>();
  const put = (date: string, t: number, id: string, text: string) => {
    const k = `${date}|${String(t + 1).padStart(4, "0")}`, m = at.get(k) ?? new Map<string, string[]>();
    m.set(id, [...(m.get(id) ?? []), text]); at.set(k, m);
  };
  const long = (n: number) => (n === 60 ? "" : ` ${n} นาที`);
  for (const x of s.rows) {
    const i = info(s, x), id = x.therapistId ?? "";
    put(x.date, i.a ?? 1441, id, `${i.c?.room ? `${i.c.room} ` : ""}${x.resident} · ${i.unit}${i.no && (i.c || x.sheetTotal) ? ` ${i.no}/${x.sheetTotal ?? i.c?.total}` : ""}${i.place ? ` (${i.place})` : ""}${x.recordedOnly ? " · เวลาบันทึก" : long(i.len)}${x.status === "done" ? " ✓ ทำแล้ว" : x.status === "missed" ? " ✗ ไม่ได้ทำ" : x.status === "noRecord" ? " ยังไม่บันทึก" : ""}${i.memo ? ` · ${i.memo}` : ""}`);
  }
  const ids = new Set(s.cols.map((c) => c.id));
  for (const b of s.blocks) if (!b.wish && ids.has(b.therapist_id)) put(b.date, b.s == null || b.e == null ? -1 : b.s, b.therapist_id, `${b.reason || "ไม่ว่าง"}${b.s == null || b.e == null || b.pt ? "" : ` (${hm(b.s)}–${hm(b.e)})`}`);
  const cols = s.cols.filter((c) => c.id || s.rows.some((x) => !x.therapistId));
  return { columns: ["วันที่", "เวลา", ...cols.map((c) => (c.id ? `${bare(c.name)} (${s.unitOf(c.id)})` : "ยังไม่มีคนทำ"))],
    rows: [...at.keys()].sort().map((k) => { const [d, t] = k.split("|"), n = Number(t) - 1, m = at.get(k)!;
      return [`${DAY_FULL[dowOf(d)]} ${dTxt(d)}`, n < 0 ? "ทั้งวัน" : n > 1440 ? "ไม่ระบุเวลา" : hm(n), ...cols.map((c) => (m.get(c.id) ?? []).join(" / "))]; }) };
}
