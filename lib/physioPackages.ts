import { randomUUID } from "node:crypto";
import { sql } from "@/lib/db";
import { isFreeRehabLine, parseItems, sessionsOf, totals } from "@/lib/billing";

/**
 * แพ็กเกจกายภาพในใบแจ้งหนี้ → คอร์สกายภาพ (นักกายภาพตัดครั้งได้ที่แท็บกายภาพ)
 *
 * ปัญหาเดิม (25 พ.ย. 2569): แพ็กเกจที่ใส่ในสัญญา/ใบแรกเข้า/ใบรายเดือน เช่น PT-22-P "ทีมฟื้นฟูวิชาชีพ 30 ครั้ง/เดือน"
 *  เก็บเงินแล้วแต่ไม่มีคอร์ส นักกายภาพจึงไม่มีครั้งให้ตัด (มีคอร์สเฉพาะที่ขายจากปุ่ม "ขายคอร์สกายภาพ")
 *
 * กติกา
 *  - บรรทัดที่นับ: รหัสแพ็กเกจกายภาพ PT-xx-P และชื่อมีจำนวนครั้ง (รวมทุกตัวเลข เช่น "วิชาชีพ 1 ครั้ง + พื้นฐาน 25 ครั้ง" = 26) × จำนวน
 *    ไม่นับบรรทัดคอร์สที่ขายจากปุ่มขายคอร์ส/ดึงเข้าใบ (ขึ้นต้น "คอร์ส" · มีคอร์สอยู่แล้ว) และกายภาพรายครั้ง
 *  - บรรทัด "แถม …" 0 บาทที่มีจำนวนครั้ง (คอร์สแถมในสัญญา) = คอร์สฟรี ตัดครั้งได้เหมือนกัน
 *  - 1 บรรทัด = 1 คอร์ส ผูกกับใบนั้น (invoice_id) · ใบรายเดือนแต่ละเดือนได้คอร์สใหม่ ครั้งที่เหลือของเดือนก่อนยังใช้ต่อได้ (ไม่มีวันหมดอายุ)
 *  - แก้ใบที่ยังไม่รับเงิน: ปรับจำนวนครั้งตาม · เอาบรรทัดออก = ลบคอร์สที่ยังไม่ได้ตัดครั้ง (ตัดไปแล้วคงไว้)
 *  - ยกเลิกใบ: ลบคอร์สที่ยังไม่ได้ตัดครั้ง (ดู voidQuery) · ตัดไปแล้วคงไว้และกลับเป็น "ยังไม่เรียกเก็บ" ให้ดึงเข้าใบใหม่
 *  - คอร์สที่ระบบสร้าง: created_by ขึ้นต้น AUTO_BY ใช้แยกจากคอร์สที่คนสร้างเอง
 */
export const AUTO_BY = "จากใบ";
/** คอร์สยกมา (ซื้อก่อนใช้ระบบ): created_by = "ยกมา <ใช้ไปก่อนเข้าระบบ> · ผู้บันทึก" · ราคา 0 ไม่ออกใบ ไม่มีวันหมดอายุ */
export const CARRY_BY = "ยกมา";
export const carryBy = (used: number, name: string) => `${CARRY_BY} ${used} · ${name}`;
/** ครั้งที่ใช้ไปก่อนเข้าระบบ (SQL) · NULL = ไม่ใช่คอร์สยกมา */
export const carrySql = (t: string) => `(substring(${t}.created_by from '^ยกมา ([0-9]+) ·'))::int`;

type Line = { desc?: string; qty?: number; price?: number; discount?: number; code?: string };
type Want = { code: string | null; name: string; total: number; price: number };

const r2 = (n: number) => Math.round(n * 100) / 100;
export const isPackageLine = (l: Line) => /^PT-\d+-P\d*$/.test(String(l.code ?? "")) && !/^\s*(คอร์ส|กายภาพรายครั้ง)/.test(String(l.desc ?? ""));
const isCourseLine = (l: Line) => isPackageLine(l) || isFreeRehabLine(l);

function wanted(itemsJson: unknown): Want[] {
  let lines: Line[] = [];
  try { const v = JSON.parse(String(itemsJson ?? "[]")); if (Array.isArray(v)) lines = v; } catch { return []; }
  return lines.filter(isCourseLine).flatMap((l) => {
    const qty = Math.max(1, Math.floor(Number(l.qty) || 1)), n = sessionsOf(String(l.desc));
    if (!(n > 0)) return [];
    const name = String(l.desc).replace(/\s*\((ล่วงหน้า|เดือน)[^)]*\)\s*$/, "").trim();
    return [{ code: l.code ? String(l.code) : null, name, total: n * qty, price: r2(qty * (Number(l.price) || 0) - (Number(l.discount) || 0)) }];
  });
}

/** สร้าง/ปรับคอร์สให้ตรงกับแพ็กเกจในใบ · เรียกหลังบันทึกใบ (ใบที่ยกเลิก/ใบลดหนี้ข้าม) · คืนข้อความสำหรับบันทึกการใช้งาน */
export async function syncPackageCourses(invoiceIds: string[]): Promise<{ id: string; branch: string | null; summary: string }[]> {
  if (!invoiceIds.length) return [];
  const invs = (await sql(`SELECT id, doc_no, resident_id, resident_name, branch_name, items_json, status, category FROM invoices WHERE id = ANY($1)`, [invoiceIds])) as
    { id: string; doc_no: string | null; resident_id: string | null; resident_name: string; branch_name: string | null; items_json: string; status: string | null; category: string | null }[];
  const out: { id: string; branch: string | null; summary: string }[] = [];
  for (const v of invs) {
    if (!v.resident_id || v.status === "ยกเลิก" || /ลดหนี้/.test(String(v.category ?? "")) || /ลดหนี้/.test(String(v.status ?? ""))) continue;
    const want = wanted(v.items_json);
    const have = (await sql(`SELECT id, price_code, total, used, coalesce(price, 0)::float AS price FROM physio_courses WHERE invoice_id = $1 AND created_by LIKE $2 ORDER BY created_at`, [v.id, `${AUTO_BY}%`])) as { id: string; price_code: string | null; total: number; used: number; price: number }[];
    if (!want.length && !have.length) continue;
    const left = [...have];
    for (const w of want) {
      const k = left.findIndex((h) => h.price_code === w.code && !h.price === !w.price);
      if (k >= 0) {
        const h = left.splice(k, 1)[0];
        if (h.total !== w.total) await sql(`UPDATE physio_courses SET total = GREATEST($2, used), name = $3, price = $4, status = CASE WHEN used >= GREATEST($2, used) THEN 'ครบแล้ว' ELSE 'ใช้งานอยู่' END WHERE id = $1`, [h.id, w.total, w.name, w.price]);
        continue;
      }
      const id = randomUUID();
      await sql(`INSERT INTO physio_courses (id, resident_id, resident_name, branch_name, name, total, price, created_by, price_code, invoice_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, v.resident_id, v.resident_name, v.branch_name, w.name, w.total, w.price, `${AUTO_BY} ${v.doc_no ?? ""}`.trim(), w.code, v.id]);
      out.push({ id, branch: v.branch_name, summary: `เพิ่มคอร์สกายภาพจากแพ็กเกจในใบ ${v.doc_no ?? ""} · ${w.name} ${w.total} ครั้ง · ${v.resident_name}` });
    }
    const drop = left.filter((h) => h.used === 0).map((h) => h.id);
    if (drop.length) await sql(`DELETE FROM physio_courses WHERE id = ANY($1) AND used = 0`, [drop]);
  }
  return out;
}

/** ยกเลิกใบ: คอร์สจากแพ็กเกจที่ยังไม่ได้ตัดครั้งลบทิ้ง (ต้องอยู่ก่อนคำสั่งคืน invoice_id = NULL ในชุดเดียวกัน) */
export const voidQuery = (voided: string[]) =>
  sql(`DELETE FROM physio_courses WHERE invoice_id = ANY($1) AND created_by LIKE $2 AND used = 0 AND EXISTS (SELECT 1 FROM invoices v WHERE v.id = physio_courses.invoice_id AND v.status = 'ยกเลิก')`, [voided, `${AUTO_BY}%`]);

/**
 * ยกเลิกคอร์สที่ออกใบแล้วแต่ยังไม่ได้ใช้ (ปุ่มบนการ์ดคอร์ส · /api/clinic course_cancel_bill)
 *  - ใบมีแค่คอร์สนี้ (ไม่นับบรรทัดหักเงินที่รับไว้แล้ว) → ยกเลิกทั้งใบ
 *  - ใบมีรายการอื่นด้วย → เอาเฉพาะบรรทัดคอร์สนี้ออก คิดยอดใบใหม่ (รายการอื่นคงเดิม · แอปบัญชีกลับรายการและลงใหม่ตามยอดใหม่เอง)
 *  - หาบรรทัดของคอร์สไม่เจอ/เจอหลายบรรทัด หรือยอดในใบไม่ตรงกับที่คำนวณ (มีการปรับยอดเอง) → ไม่ทำให้อัตโนมัติ
 */
export type CourseCut = { mode: "void" } | { mode: "line"; items: string; total: number; discount: number; net: number; line: string } | { mode: "no"; why: string };
type RawLine = Line & { credit?: boolean; vat?: unknown; pct?: number };
export function courseCut(k: { name: string; total: number; price?: number | null; price_code?: string | null; created_by?: string | null }, inv: { items_json: string | null; net: number }): CourseCut {
  let raw: RawLine[] = [];
  try { const v = JSON.parse(String(inv.items_json ?? "[]")); if (Array.isArray(v)) raw = v; } catch { return { mode: "no", why: "อ่านรายการในใบไม่ได้" }; }
  const auto = String(k.created_by ?? "").startsWith(AUTO_BY);
  const hits = raw.map((l, i) => ({ l, i })).filter(({ l }) => !l.credit && (auto
    ? isCourseLine(l) && String(l.code ?? "") === String(k.price_code ?? "") && (k.price == null || !(Number(l.price) > 0) === !Number(k.price)) && sessionsOf(String(l.desc ?? "")) * Math.max(1, Math.floor(Number(l.qty) || 1)) === k.total
    : /^\s*คอร์ส/.test(String(l.desc ?? "")) && String(l.desc).includes(k.name) && String(l.desc).includes(`${k.total} ครั้ง`)));
  if (hits.length !== 1) return { mode: "no", why: hits.length ? "ใบนี้มีบรรทัดคอร์สแบบเดียวกันหลายบรรทัด" : "หาบรรทัดของคอร์สนี้ในใบไม่เจอ" };
  const rest = raw.filter((_, i) => i !== hits[0].i);
  if (!rest.some((l) => !l.credit)) return { mode: "void" };
  const before = totals(parseItems(JSON.stringify(raw)));
  if (Math.abs(before.net - inv.net) > 0.005) return { mode: "no", why: "ยอดในใบถูกปรับเองไม่ตรงกับรายการ" };
  const after = totals(parseItems(JSON.stringify(rest)));
  return { mode: "line", items: JSON.stringify(rest), total: r2(after.total), discount: r2(after.discount), net: after.net, line: String(hits[0].l.desc ?? "") };
}
