/**
 * เมนู 5.3 รับเงินจากบัตร · server เท่านั้น
 *  รูดบัตรวันนี้ ธนาคารโอนเข้าวันหลังและหักค่าธรรมเนียม: ยอดรูดค้างอยู่ที่บัญชีเงินรอเรียกเก็บจากบัตร (กฎ card) จนกว่าจะบันทึกว่าเงินเข้า
 *  ไม่มีตารางใหม่ · 1 รอบเงินเข้า = รายการบัญชี src 'card' · meta.items = รายการที่เงินเข้าแล้ว ("<id งวดรับเงิน>:edc" หรือ ":card")
 */
import { sql } from "./db";
import { r2, todayTh } from "./account";
import { postJournal, reverseJournal, rulesOf } from "./accountServer";
import { validTaxId } from "./billing";

export type CardItem = { key: string; date: string; no: string; inv: string | null; payer: string | null; branch: string; kind: "edc" | "card"; channel: string; amount: number };
export type CardMeta = { items: string[]; channel: string; gross: number; bank: number; fee: number; vat: number; inv?: string; vendor?: { name: string; tax_id: string; tax_branch: string | null } };
export type CardSet = CardMeta & { id: string; no: string; date: string; by: string | null; account: string };

export async function cardState(c: string, branches: string[]) {
  const R = await rulesOf(c);
  const pays = (await sql`SELECT p.id, p.pay_date::text AS date, p.receipt_no, i.doc_no, i.payer_name, i.branch_name, p.credit::float, p.edc::float, p.edc_account, p.card_account
    FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.branch_name = ANY(${branches}) AND p.credit > 0 AND p.kind IS DISTINCT FROM 'credit' AND p.pay_date >= ${R.startDate} ORDER BY p.pay_date, p.created_at`) as { id: string; date: string; receipt_no: string | null; doc_no: string | null; payer_name: string | null; branch_name: string; credit: number; edc: number; edc_account: string | null; card_account: string | null }[];
  // เงินของงวดนี้ที่ลงไว้ในบัญชีรอเรียกเก็บจริง (ช่องทางที่จับคู่เข้าธนาคารโดยตรงที่เมนู 1.4 ไม่ต้องรอ)
  const have = new Map(((await sql`SELECT coalesce(j.meta->>'pay', j.src_id) AS pid, sum(l.dr - l.cr)::float AS v FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id
    WHERE j.company = ${c} AND j.reversed_by IS NULL AND l.account = ${R.card} AND (j.src = 'pay' OR (j.src = 'jv' AND j.meta->>'pay' IS NOT NULL)) GROUP BY 1`) as { pid: string; v: number }[]).map((x) => [x.pid, x.v]));
  const sets = ((await sql`SELECT j.id, j.no, j.doc_date::text AS date, j.created_by AS by, j.meta, (SELECT account FROM acc_lines l WHERE l.journal_id = j.id AND l.line = 1) AS account
    FROM acc_journals j WHERE j.company = ${c} AND j.src = 'card' AND j.reversed_by IS NULL ORDER BY j.doc_date DESC, j.no DESC`) as { id: string; no: string; date: string; by: string | null; account: string; meta: CardMeta }[]).map(({ meta, ...x }) => ({ ...x, ...meta })) as CardSet[];
  const done: Record<string, string> = {};
  sets.forEach((s) => s.items.forEach((k) => (done[k] = s.date)));
  const wait: CardItem[] = [];
  for (const p of pays) {
    let left = r2(have.get(p.id) ?? 0);
    const edc = p.edc_account ? r2(Math.min(p.credit, p.edc || p.credit)) : r2(p.edc || 0);
    for (const [kind, amount, channel] of [["edc", edc, p.edc_account ?? "EDC ไม่ระบุเครื่อง"], ["card", r2(p.credit - edc), p.card_account ?? "บัตรไม่ระบุช่องทาง"]] as ["edc" | "card", number, string][]) {
      if (amount < 0.005 || left < amount - 0.005) continue;
      left = r2(left - amount);
      const key = `${p.id}:${kind}`;
      if (!done[key]) wait.push({ key, date: p.date, no: p.receipt_no ?? p.doc_no ?? "", inv: p.doc_no, payer: p.payer_name, branch: p.branch_name, kind, channel, amount });
    }
  }
  return { wait, sets, done };
}

const overlap = (c: string, items: string[]) => sql`SELECT id, no FROM acc_journals WHERE company = ${c} AND src = 'card' AND reversed_by IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(meta->'items') x WHERE x = ANY(${items})) ORDER BY created_at, no`;

export async function cardSave(c: string, branches: string[], b: Record<string, unknown>, by: string): Promise<{ error: string; status?: number } | { id: string; no: string; text: string }> {
  const err = (error: string, status = 400) => ({ error, status });
  const keys = [...new Set((Array.isArray(b.items) ? b.items : []).filter((x): x is string => typeof x === "string").slice(0, 500))], date = String(b.date ?? "");
  if (!keys.length) return err("เลือกรายการรูดบัตรที่ธนาคารโอนมาในรอบนี้");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return err("เลือกวันที่เงินเข้า");
  if (date > todayTh()) return err("วันที่เงินเข้าเป็นวันในอนาคตไม่ได้");
  const { wait } = await cardState(c, branches), its = wait.filter((x) => keys.includes(x.key));
  if (its.length !== keys.length) return err("มีรายการที่เงินเข้าแล้วหรือเปลี่ยนไป กรุณาโหลดหน้าใหม่", 409);
  if (new Set(its.map((x) => x.channel)).size > 1) return err("เลือกได้ทีละเครื่องหรือช่องทาง");
  if (its.some((x) => x.date > date)) return err("วันที่เงินเข้าต้องไม่ก่อนวันที่รูดบัตร");
  const gross = r2(its.reduce((n, x) => n + x.amount, 0)), bank = r2(Number(b.bank) || 0), fee = r2(Number(b.fee) || 0), vat = r2(Number(b.vat) || 0), hasInv = !!b.hasInv, inv = String(b.inv ?? "").trim().slice(0, 40);
  if (!(bank > 0) || fee < 0 || vat < 0) return err("ใส่ยอดที่เข้าธนาคารจริงและค่าธรรมเนียม");
  if (bank > gross + 0.005) return err("ยอดที่เข้าธนาคารมากกว่ายอดรูด ตรวจว่าเลือกรายการครบหรือยัง");
  if (Math.abs(r2(gross - bank - fee - vat)) > 0.005) return err("ค่าธรรมเนียมรวม VAT ต้องเท่ากับส่วนต่างของยอดรูดกับยอดที่เข้าธนาคาร");
  const R = await rulesOf(c), acc = String(b.account ?? "");
  const [a] = (await sql`SELECT code FROM acc_accounts WHERE company = ${c} AND code = ${acc} AND active AND type = 'A' AND code ~ '^11[12]'`) as { code: string }[];
  if (!a || acc === R.card) return err("เลือกบัญชีธนาคารที่เงินเข้า");
  let vendor: CardMeta["vendor"];
  if (vat > 0) {
    if (!hasInv) return err("ยังไม่มีใบกำกับภาษีของธนาคาร ขอคืน VAT ไม่ได้ · ให้รวม VAT ไว้ในค่าธรรมเนียม");
    if (!inv) return err("ใส่เลขที่ใบกำกับภาษีของธนาคาร");
    const [v] = (await sql`SELECT name, tax_id, tax_branch FROM acc_vendors WHERE id = ${String(b.vendor_id ?? "")} AND company = ${c}`) as { name: string; tax_id: string | null; tax_branch: string | null }[];
    if (!v) return err("เลือกธนาคารผู้ออกใบกำกับ (เพิ่มที่เมนู 3.1)");
    if (!v.tax_id || !validTaxId(v.tax_id)) return err(`ใส่เลขผู้เสียภาษีของ ${v.name} ที่เมนู 3.1 ก่อน`);
    vendor = { name: v.name, tax_id: v.tax_id, tax_branch: v.tax_branch };
  }
  const brs = [...new Set(its.map((x) => x.branch))], channel = its[0].channel;
  const meta: CardMeta = { items: keys, channel, gross, bank, fee, vat, ...(vendor ? { inv, vendor } : {}) };
  const j = await postJournal({ company: c, date, branch: brs.length === 1 ? brs[0] : null, src: "card", ref: inv || null, descr: `รับเงินจากบัตร ${channel} ${its.length} รายการ`, by, strictDate: true, meta: meta as unknown as Record<string, unknown>,
    lines: [{ account: acc, dr: bank, memo: `ธนาคารโอนเข้า ${channel}` }, { account: R.cardFee, dr: fee, memo: "ค่าธรรมเนียมรับบัตร" }, { account: R.vatIn, dr: vat, memo: vat ? `ใบกำกับ ${inv}` : undefined }, { account: R.card, cr: gross }] });
  if (!j) return err("ลงบัญชีไม่สำเร็จ", 500);
  // อีกเครื่องบันทึกรายการเดียวกันพร้อมกัน: รายการที่มาก่อนอยู่ รายการนี้ถอย
  const same = (await overlap(c, keys)) as { id: string; no: string }[];
  if (same.length > 1 && same[0].id !== j.id) { await reverseJournal(j.id, by, `ซ้ำกับ ${same[0].no}`, true, date); return err(`อีกเครื่องเพิ่งบันทึกรายการเดียวกัน (${same[0].no})`, 409); }
  return { ...j, text: `รับเงินจากบัตร ${channel} ${its.length} รายการ ยอดรูด ${gross.toFixed(2)} เข้าธนาคาร ${bank.toFixed(2)} ค่าธรรมเนียม ${fee.toFixed(2)} VAT ${vat.toFixed(2)} · ${j.no}` };
}
/** งวดรับเงินนี้บันทึกว่าเงินเข้าแล้วหรือยัง (กันแก้ช่องทางทีหลัง) */
export const cardSettled = async (c: string, payId: string) => ((await overlap(c, [`${payId}:edc`, `${payId}:card`])) as { no: string }[])[0]?.no ?? "";

/** แถวภาษีซื้อ: ใบตั้งหนี้ที่มี VAT + VAT ค่าธรรมเนียมบัตรที่มีใบกำกับ (รายการที่กลับแล้วไม่นับ · กลับรายการลงวันเดิม บัญชีจึงตรงกัน) */
export type BuyRow = { no: string; date: string; branch: string | null; vendor_name: string; vtype: string; ref: string | null; sub: number; vat: number; status: string; tax_id: string | null; tax_branch: string | null };
export async function buyRows(c: string, from: string, to: string) {
  return (await sql`SELECT * FROM (
      SELECT no, doc_date::text AS date, branch_name AS branch, vendor_name, vtype, ref, sub::float, vat::float, status, (SELECT tax_id FROM acc_vendors v WHERE v.id = b.vendor_id) AS tax_id, (SELECT tax_branch FROM acc_vendors v WHERE v.id = b.vendor_id) AS tax_branch
      FROM acc_bills b WHERE company = ${c} AND vat > 0 AND status <> 'ยกเลิก' AND doc_date BETWEEN ${from} AND ${to}
      UNION ALL
      SELECT no, doc_date::text, branch_name, meta->'vendor'->>'name', 'นิติบุคคล', meta->>'inv', (meta->>'fee')::float, (meta->>'vat')::float, 'จ่ายแล้ว', meta->'vendor'->>'tax_id', meta->'vendor'->>'tax_branch'
      FROM acc_journals WHERE company = ${c} AND src = 'card' AND reversed_by IS NULL AND (meta->>'vat')::float > 0 AND doc_date BETWEEN ${from} AND ${to}
    ) x ORDER BY date, no`) as BuyRow[];
}
