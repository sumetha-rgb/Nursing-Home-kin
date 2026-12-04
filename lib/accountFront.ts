/**
 * แก้เอกสาร KIN Care (หน้าบ้าน) จากแอปบัญชี · server เท่านั้น
 *  แก้ที่แถวจริงของ KIN Care (invoices / invoice_payments) หน้าบ้านจึงเห็นทันที แล้วแอปบัญชีดึงกลับไปลงบัญชีตามปกติ
 *  ไม่มีการแก้ยอดเงิน: ยอดผิด = ออกใบลดหนี้ (/api/billing) หรือยกเลิกใบที่ยังไม่รับเงิน
 */
import { sql } from "./db";
import { validTaxId } from "./billing";
import { voidQuery } from "./physioPackages";
import { r2 } from "./account";
import { payAcc, postJournal, rulesOf } from "./accountServer";
import { cardSettled } from "./accountCard";
import type { AuditEntry } from "./audit";

export type FrontResult = { error: string; status?: number } | { ok: true; log: AuditEntry; note?: string };
const err = (error: string, status = 400): FrontResult => ({ error, status });
const s = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[ \t]+/g, " ").trim().slice(0, n) : "");
const UNPAID = ["ค้างชำระ", "รอตรวจสอบยอด"], PAID = ["ชำระแล้ว", "ชำระบางส่วน"], FROM = " · แก้จากแอปบัญชี";

/** เก็บเฉพาะช่องที่เปลี่ยน ไว้แสดง ค่าเดิม → ค่าใหม่ */
export function changed(a: Record<string, unknown>, b: Record<string, unknown>) {
  const flat = (o: Record<string, unknown>, p = ""): Record<string, unknown> => Object.entries(o).reduce((r, [k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? { ...r, ...flat(v as Record<string, unknown>, `${p}${k}.`) } : { ...r, [p + k]: v ?? "" }), {});
  const x = flat(a), y = flat(b), keys = Object.keys(y).filter((k) => String(x[k] ?? "") !== String(y[k] ?? ""));
  return { before: Object.fromEntries(keys.map((k) => [k, x[k] ?? ""])), after: Object.fromEntries(keys.map((k) => [k, y[k] ?? ""])), n: keys.length };
}

/** ข้อมูลผู้ชำระและหมายเหตุ · ใบที่รับเงินแล้วแก้ได้เฉพาะเลขผู้เสียภาษี สำนักงาน และหมายเหตุ (กติกาเดียวกับ KIN Care) */
export async function editPayer(branches: string[], b: Record<string, unknown>): Promise<FrontResult> {
  const [o] = (await sql`SELECT id, doc_no, branch_name, category, status, payer_name, payer_address, payer_tax_id, payer_branch, note FROM invoices WHERE id = ${s(b.id, 60)} AND branch_name = ANY(${branches})`) as Record<string, string | null>[];
  if (!o) return err("ไม่พบเอกสารของบริษัทนี้", 404);
  if (o.category === "ใบลดหนี้") return err("ใบลดหนี้แก้ข้อมูลผู้ชำระไม่ได้");
  const st = String(o.status), open = UNPAID.includes(st);
  if (!open && !PAID.includes(st)) return err(`เอกสารสถานะ "${st}" แก้ไม่ได้`, 409);
  const tax = s(b.payer_tax_id, 20).replace(/\D/g, ""), pb = tax ? s(b.payer_branch, 40) || "สำนักงานใหญ่" : "";
  if (tax && !validTaxId(tax)) return err("เลขผู้เสียภาษีผู้ชำระ 13 หลักไม่ถูกต้อง");
  if (pb && pb !== "สำนักงานใหญ่" && !/^สาขาที่ \d{5}$/.test(pb)) return err("สำนักงานของผู้ชำระต้องเป็น สำนักงานใหญ่ หรือ สาขาที่ ตามด้วยเลข 5 หลัก");
  const next = { payer_name: open ? s(b.payer_name, 160) : o.payer_name ?? "", payer_address: open ? s(b.payer_address, 400) : o.payer_address ?? "", payer_tax_id: tax, payer_branch: pb, note: s(b.note, 400) };
  if (!next.payer_name) return err("กรุณาใส่ชื่อผู้ชำระ");
  const d = changed(Object.fromEntries(Object.keys(next).map((k) => [k, o[k] ?? ""])), next);
  if (!d.n) return err("ไม่มีข้อมูลที่เปลี่ยน");
  const done = await sql`UPDATE invoices SET payer_name = ${next.payer_name}, payer_address = ${next.payer_address || null}, payer_tax_id = ${next.payer_tax_id || null}, payer_branch = ${next.payer_branch || null}, note = ${next.note || null}, updated_at = now()
    WHERE id = ${o.id} AND status = ${st} RETURNING id`;
  if (!done.length) return err("เอกสารนี้เพิ่งถูกแก้จากอีกเครื่อง กรุณาเปิดใหม่", 409);
  return { ok: true, log: { area: "invoices", action: "update", recordId: o.id, branch: o.branch_name, summary: `${o.doc_no ?? ""} · แก้ข้อมูลผู้ชำระ${FROM}`, before: d.before, after: d.after } };
}

/** ยกเลิกใบที่ยังไม่รับเงิน · คืนยา เวชภัณฑ์ คอร์ส ที่ผูกกับใบ เหมือนยกเลิกที่ KIN Care (app/api/data guardInvoices) */
export async function voidInvoice(branches: string[], b: Record<string, unknown>): Promise<FrontResult> {
  const id = s(b.id, 60), reason = s(b.reason, 200);
  if (!reason) return err("กรุณาใส่เหตุผลที่ยกเลิก");
  const [o] = (await sql`SELECT doc_no, branch_name, status, net::float, paid_total::float AS paid FROM invoices WHERE id = ${id} AND branch_name = ANY(${branches}) AND category <> 'ใบลดหนี้'`) as { doc_no: string | null; branch_name: string; status: string; net: number; paid: number }[];
  if (!o) return err("ไม่พบเอกสารของบริษัทนี้", 404);
  if (o.paid > 0 || !UNPAID.includes(o.status)) return err(`ยกเลิกไม่ได้ เอกสารสถานะ "${o.status}"${o.paid > 0 ? " และรับเงินแล้ว ให้ออกใบลดหนี้แทน" : ""}`, 409);
  const [done] = (await sql.transaction([
    sql`UPDATE invoices SET status = 'ยกเลิก', note = concat_ws(' · ', nullif(note, ''), ${`ยกเลิก: ${reason}`}::text), updated_at = now() WHERE id = ${id} AND coalesce(paid_total, 0) = 0 AND status = ANY(${UNPAID}) RETURNING id`,
    voidQuery([id]),
    ...["supply_issues", "stock_moves", "physio_courses", "clinical_notes"].map((t) => sql(`UPDATE ${t} SET invoice_id = NULL WHERE invoice_id = $1 AND EXISTS (SELECT 1 FROM invoices v WHERE v.id = $1 AND v.status = 'ยกเลิก')`, [id])),
  ])) as unknown as { id: string }[][];
  if (!done.length) return err("เอกสารนี้เพิ่งรับเงินหรือถูกแก้จากอีกเครื่อง กรุณาเปิดใหม่", 409);
  return { ok: true, log: { area: "invoices", action: "update", recordId: id, branch: o.branch_name, summary: `${o.doc_no ?? ""} · ยกเลิกใบ ${o.net.toFixed(2)} บาท · ${reason}${FROM}`, before: { status: o.status }, after: { status: "ยกเลิก" } } };
}

/** แคชเชียร์เลือกธนาคาร / เครื่อง EDC / ช่องทางบัตรผิด: แก้ที่งวดรับเงิน แล้วย้ายเงินในบัญชีให้ตรง (ยอดไม่เปลี่ยน ภาษีไม่เปลี่ยน) */
export async function editChannel(c: string, branches: string[], b: Record<string, unknown>, by: string): Promise<FrontResult> {
  const [p] = (await sql`SELECT p.id, p.receipt_no, p.pay_date::text AS d, p.cash::float, p.credit::float, p.edc::float, p.transfer::float, p.amount::float, p.wht::float, p.kind, p.transfer_account, p.transfer_ref, p.card_account, p.edc_account, i.doc_no, i.branch_name, i.id AS inv
    FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id WHERE p.id = ${s(b.id, 60)} AND i.branch_name = ANY(${branches})`) as { id: string; receipt_no: string | null; d: string; cash: number; credit: number; edc: number; transfer: number; amount: number; wht: number; kind: string; transfer_account: string | null; transfer_ref: string | null; card_account: string | null; edc_account: string | null; doc_no: string | null; branch_name: string; inv: string }[];
  if (!p || p.kind === "credit") return err("ไม่พบรายการรับเงินของบริษัทนี้", 404);
  const edc = p.edc_account ? r2(Math.min(p.credit, p.edc || p.credit)) : r2(p.edc || 0), card = r2(p.credit - edc);
  const opts = (await sql`SELECT kind, name, detail FROM pay_accounts WHERE branch_name IN ('ทุกสาขา', ${p.branch_name})`) as { kind: string; name: string; detail: string | null }[];
  const pick = (kind: string, v: unknown, old: string | null, has: boolean): string | null | false => { const t = s(v, 80); if (!has) return null; if (t === (old ?? "")) return old; return opts.some((o) => o.kind === kind && [o.name.trim(), (o.detail ?? "").trim()].filter(Boolean).join(" ") === t) ? t : false; };
  const ta = pick("transfer", b.transfer_account, p.transfer_account, p.transfer > 0), ea = pick("edc", b.edc_account, p.edc_account, edc > 0), ca = pick("card", b.card_account, p.card_account, card > 0);
  if (ta === false || ea === false || ca === false) return err("เลือกบัญชีหรือเครื่องจากรายการที่มีใน KIN Care");
  const next = { transfer_account: ta, transfer_ref: p.transfer > 0 ? s(b.transfer_ref, 40) || null : null, edc_account: ea, card_account: ca };
  const dif = changed({ transfer_account: p.transfer_account, transfer_ref: p.transfer_ref, edc_account: p.edc_account, card_account: p.card_account }, next);
  if (!dif.n) return err("ไม่มีข้อมูลที่เปลี่ยน");

  const settled = await cardSettled(c, p.id);
  if (settled) return err(`รายการนี้บันทึกว่าเงินบัตรเข้าแล้ว (${settled}) · กลับรายการที่เมนู 5.3 ก่อนแก้`, 409);
  const js = (await sql`SELECT id FROM acc_journals WHERE company = ${c} AND reversed_by IS NULL AND ((src = 'pay' AND src_id = ${p.id}) OR (src = 'jv' AND meta->>'pay' = ${p.id}))`) as { id: string }[];
  const ids = js.map((j) => j.id), move: { account: string; dr?: number; cr?: number; memo?: string }[] = [];
  if (ids.length) {
    const [m] = (await sql`SELECT count(*)::int AS n FROM acc_bank_lines b JOIN acc_lines l ON l.id = b.line_id WHERE l.journal_id = ANY(${ids})`) as { n: number }[];
    if (m.n) return err("รายการนี้จับคู่กับ statement แล้ว · ยกเลิกจับคู่ที่เมนู 5.2 ก่อนแก้", 409);
    const R = await rulesOf(c), want = new Map<string, number>(), add = (a: string, v: number) => v && want.set(a, r2((want.get(a) ?? 0) + v));
    add(payAcc(next.transfer_account, R.bank, R), p.transfer); add(payAcc(next.edc_account, R.card, R), edc); add(payAcc(next.card_account, R.card, R), card);
    // เงินที่ลงไว้จริง (ไม่นับเงินสด ลูกหนี้ ภาษี) เทียบกับที่ควรเป็น แล้วลงเฉพาะส่วนต่าง
    const skip = new Set([R.ar, R.vatDef, R.vatOut, R.whtRecv]);
    const have = new Map(((await sql`SELECT account, sum(dr - cr)::float AS v FROM acc_lines WHERE journal_id = ANY(${ids}) GROUP BY account`) as { account: string; v: number }[]).filter((x) => !skip.has(x.account)).map((x) => [x.account, r2(x.v)]));
    add(R.cash, r2(p.amount - p.credit - p.transfer - p.wht));
    for (const a of new Set([...want.keys(), ...have.keys()])) { const v = r2((want.get(a) ?? 0) - (have.get(a) ?? 0)); if (Math.abs(v) > 0.004) move.push(v > 0 ? { account: a, dr: v } : { account: a, cr: -v }); }
  }
  const done = await sql`UPDATE invoice_payments SET transfer_account = ${next.transfer_account}, transfer_ref = ${next.transfer_ref}, edc_account = ${next.edc_account}, card_account = ${next.card_account}
    WHERE id = ${p.id} AND transfer_account IS NOT DISTINCT FROM ${p.transfer_account} AND edc_account IS NOT DISTINCT FROM ${p.edc_account} AND card_account IS NOT DISTINCT FROM ${p.card_account} RETURNING id`;
  if (!done.length) return err("รายการนี้เพิ่งถูกแก้จากอีกเครื่อง กรุณาเปิดใหม่", 409);
  let jno = "";
  if (move.length) {
    try { const j = await postJournal({ company: c, date: p.d, branch: p.branch_name, src: "jv", ref: p.receipt_no ?? p.doc_no, descr: `แก้ช่องทางรับเงิน ${p.receipt_no ?? p.doc_no ?? ""}`, by, meta: { pay: p.id }, lines: move }); jno = j?.no ?? ""; }
    catch (e) { // ลงบัญชีไม่ได้ = คืนค่าเดิมที่หน้าบ้าน ไม่ให้สองฝั่งต่างกัน
      await sql`UPDATE invoice_payments SET transfer_account = ${p.transfer_account}, transfer_ref = ${p.transfer_ref}, edc_account = ${p.edc_account}, card_account = ${p.card_account} WHERE id = ${p.id}`;
      throw e;
    }
  }
  return { ok: true, note: jno, log: { area: "invoices", action: "update", recordId: p.inv, branch: p.branch_name, summary: `${p.receipt_no ?? p.doc_no ?? ""} · แก้ช่องทางรับเงิน${jno ? ` · ${jno}` : ""}${FROM}`, before: dif.before, after: dif.after } };
}
