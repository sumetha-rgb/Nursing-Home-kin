/**
 * วันหยุดจากตารางเวร KIN HR → ตารางทีมฟื้นฟู (22 ธ.ค. 2569) · กติกาล้วน ๆ ไม่ต่อฐานข้อมูล (ดึงข้อมูลที่ lib/hrSync hrOffDays)
 *  ดำ (must) อนุมัติแล้ว               = หยุด
 *  เทา (prefer) อนุมัติแล้ว            = หยุด · หัวหน้าใส่เวรให้วันนั้นใน KIN HR = ทำงาน
 *  ดำ/เทา รออนุมัติ                    = ขอหยุด (เตือน แต่ยังวางนัดได้)
 *  "หยุด" ที่หัวหน้าใส่ (มีแถว ไม่มีกะ) = หยุด
 *  ช่องว่างของคนที่จัดเวรแล้ว          = หยุด · ยังไม่ได้จัดเวร หรือช่วงที่ KIN HR ยังจัดไม่ถึง = วางนัดได้ตามปกติ
 */
export type HrOffKind = "off" | "wish";
export type HrOffIn = {
  /** วันที่มีเวร */ work: Set<string>;
  /** วันที่หัวหน้าใส่ "หยุด" */ none: Set<string>;
  /** คำขอหยุด (ไม่รวมที่ส่งกลับ) */ req: Map<string, { kind: "must" | "prefer"; approved: boolean }>;
  /** วันสุดท้ายที่แผนกนี้จัดเวรไว้ (ว่าง = ไม่ทราบ) */ last: string | null;
};
/** เวรห่างกันเกินนี้ (วัน) = คนละช่วง ช่วงกลางถือว่ายังไม่ได้จัด */
const GAP = 14;
/** ช่วงที่มีเวรน้อยกว่านี้ (วัน) = ยังไม่นับว่าจัดเวรแล้ว (เช่น ใส่เวรไว้วันเดียว) */
const MIN = 4;
/** หลังเวรสุดท้ายของคนนั้น นับช่องว่างเป็นหยุดได้ไม่เกินนี้ (และไม่เกินวันสุดท้ายที่แผนกจัดไว้) */
const TAIL = 7;
const DAY = 864e5;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);

/** ช่วงที่จัดเวรแล้วของคนนี้ [วันแรก, วันสุดท้าย] · ช่องว่างในช่วงนี้ = หยุด */
export function rostered(work: Iterable<string>, last: string | null): [string, string][] {
  const days = [...work].sort(), runs: string[][] = [];
  for (const d of days) { const r = runs[runs.length - 1]; if (r && ms(d) - ms(r[r.length - 1]) <= GAP * DAY) r.push(d); else runs.push([d]); }
  return runs.filter((r) => r.length >= MIN).map((r) => {
    const end = r[r.length - 1], tail = iso(ms(end) + TAIL * DAY);
    return [r[0], last && last > end ? (last < tail ? last : tail) : end];
  });
}

/** สถานะของแต่ละวันในช่วง from–to (เฉพาะวันที่หยุดหรือขอหยุด) */
export function offDays(x: HrOffIn, from: string, to: string): { date: string; kind: HrOffKind }[] {
  const runs = rostered(x.work, x.last), out: { date: string; kind: HrOffKind }[] = [];
  for (let n = ms(from), z = ms(to); n <= z; n += DAY) {
    const date = iso(n), r = x.req.get(date);
    const off = (r?.approved && r.kind === "must") || (!x.work.has(date) && (x.none.has(date) || !!r?.approved || runs.some(([a, b]) => date >= a && date <= b)));
    if (off) out.push({ date, kind: "off" });
    else if (r && !r.approved) out.push({ date, kind: "wish" });
  }
  return out;
}
