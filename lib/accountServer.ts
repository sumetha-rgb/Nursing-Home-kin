/**
 * KIN Account ฝั่ง server: ลงบัญชี กลับรายการ ตรวจงวดที่ปิด และดึงเอกสารจาก KIN Care มาลงบัญชีอัตโนมัติ
 *  ใช้เฉพาะใน route handler (app/api/account)
 *
 * การลงบัญชีจาก KIN Care (sync · เรียกซ้ำได้ ไม่ลงซ้ำ เพราะ acc_journals (src, src_id) ไม่ซ้ำ):
 *  ใบแจ้งหนี้   Dr ลูกหนี้ (ยอดสุทธิ) + มัดจำที่หัก · Cr รายได้ตามหมวด / เงินประกัน-มัดจำ · Cr ภาษีขายยังไม่ถึงกำหนด
 *  รับชำระ      Dr เงินสด/ธนาคาร/บัตร + ภาษีถูกหัก · Cr ลูกหนี้ · และโอน VAT ของงวดนี้ ภาษีขายยังไม่ถึงกำหนด → ภาษีขาย (ค่าบริการ VAT ถึงกำหนดเมื่อรับเงิน · lib/billing payTake)
 *  ใบลดหนี้     Dr รายได้ + VAT · Cr ลูกหนี้ (ส่วนที่หักยอดค้าง) / เงินคืนลูกค้าค้างจ่าย (ส่วนที่ต้องคืน)
 *  คืนเงินแล้ว   Dr เงินคืนลูกค้าค้างจ่าย · Cr ธนาคาร/เงินสด
 *  ยกเลิกใบ / แก้ยอดใบ หลังลงบัญชีแล้ว = กลับรายการเดิม (แล้วลงใหม่ถ้ายังใช้อยู่)
 *  งวดของเอกสารปิดแล้ว = ลงวันนี้แทน พร้อมหมายเหตุ
 */
import { createHash } from "crypto";
import { sql } from "./db";
import { CompanyCode, DEFAULT_CHART, Rules, companyOfLegal, mergeRules, r2, todayTh } from "./account";
import { BillItem, creditOf, groupOf, lineNet, parseItems, payTake, taxedCredit, vatOf } from "./billing";
import { buCatOf } from "./bu";
import { lineCode } from "./priceList";

export type JLine = { account: string; dr?: number; cr?: number; memo?: string };
export type PostIn = { company: string; date: string; branch?: string | null; src: string; srcId?: string | null; ref?: string | null; descr: string; lines: JLine[]; by: string; meta?: unknown; strictDate?: boolean;
  /** ลงในงวดที่ปิดแล้วได้ (ใช้เฉพาะรายการปิดบัญชีสิ้นปีและการยกเลิก ซึ่งต้องลงวันที่ 31 ธ.ค. หลังปิดงวดครบ) */
  allowLocked?: boolean };

const uid = () => crypto.randomUUID();

/** สร้างผังบัญชีและกฎตั้งต้นของบริษัท (ครั้งแรกเท่านั้น) */
export async function ensureCompany(c: string) {
  const [n] = (await sql`SELECT count(*)::int AS n FROM acc_accounts WHERE company = ${c}`) as { n: number }[];
  if (!n?.n) {
    for (const [code, name, type] of DEFAULT_CHART) await sql`INSERT INTO acc_accounts (company, code, name, type, updated_by) VALUES (${c}, ${code}, ${name}, ${type}, 'ระบบ') ON CONFLICT DO NOTHING`;
  }
}
export async function rulesOf(c: string): Promise<Rules> {
  const [r] = (await sql`SELECT value FROM acc_settings WHERE company = ${c} AND key = 'rules'`) as { value: Partial<Rules> }[];
  return mergeRules(r?.value);
}
export async function lockedSet(c: string) {
  const rows = (await sql`SELECT period FROM acc_periods WHERE company = ${c} AND locked`) as { period: string }[];
  return new Set(rows.map((r) => r.period));
}

/**
 * ลงบัญชี 1 รายการ · ตรวจ: เดบิต = เครดิต, บัญชีมีอยู่และเปิดใช้, งวดยังไม่ปิด
 *  strictDate = รายการที่คนบันทึกเอง (ปิดงวดแล้วต้องแจ้ง) · ไม่ใส่ = รายการอัตโนมัติ (ปิดงวดแล้วลงวันนี้แทน)
 *  ลงซ้ำ (src, srcId เดิมที่ยังไม่กลับรายการ) = คืน null
 */
export async function postJournal(p: PostIn): Promise<{ id: string; no: string } | null> {
  const lines = p.lines.map((l) => ({ account: l.account, dr: r2(Number(l.dr) || 0), cr: r2(Number(l.cr) || 0), memo: l.memo ?? null })).filter((l) => l.dr || l.cr);
  if (!lines.length) return null;
  const dr = r2(lines.reduce((n, l) => n + l.dr, 0)), cr = r2(lines.reduce((n, l) => n + l.cr, 0));
  if (Math.abs(dr - cr) > 0.005) throw new Error(`เดบิต ${dr.toFixed(2)} ไม่เท่ากับเครดิต ${cr.toFixed(2)}`);
  if (lines.some((l) => l.dr < 0 || l.cr < 0)) throw new Error("จำนวนเงินติดลบไม่ได้");
  const codes = [...new Set(lines.map((l) => l.account))];
  const acc = (await sql`SELECT code, active FROM acc_accounts WHERE company = ${p.company} AND code = ANY(${codes})`) as { code: string; active: boolean }[];
  const missing = codes.filter((c) => !acc.some((a) => a.code === c && a.active));
  if (missing.length) throw new Error(`บัญชี ${missing.join(", ")} ไม่มีในผังบัญชี หรือปิดใช้อยู่ (แก้ที่เมนู 1.3 / 1.4)`);
  let date = p.date, descr = p.descr;
  const locked = await lockedSet(p.company);
  if (!p.allowLocked && locked.has(date.slice(0, 7))) {
    if (p.strictDate) throw new Error(`งวด ${date.slice(0, 7)} ปิดแล้ว ลงรายการวันที่นี้ไม่ได้ (เปิดงวดได้ที่เมนู 1.2)`);
    descr = `${descr} · เอกสารวันที่ ${date} ลงงวดปัจจุบัน (งวดเดิมปิดแล้ว)`; date = todayTh();
  }
  const ym = date.slice(0, 7), prefix = `JV${(Number(ym.slice(0, 4)) + 543) % 100}${ym.slice(5, 7)}-`;
  for (let attempt = 0; attempt < 6; attempt++) {
    const id = uid();
    try {
      const qs = [
        sql`INSERT INTO acc_journals (id, company, no, doc_date, branch_name, src, src_id, ref, descr, meta, created_by)
          VALUES (${id}, ${p.company}, ${prefix} || lpad((SELECT coalesce(max(right(no, 4)::int), 0) + 1 FROM acc_journals WHERE company = ${p.company} AND no LIKE ${prefix} || '%')::text, 4, '0'),
            ${date}, ${p.branch ?? null}, ${p.src}, ${p.srcId ?? null}, ${p.ref ?? null}, ${descr}, ${p.meta ? JSON.stringify(p.meta) : null}, ${p.by})`,
        ...lines.map((l, i) => sql`INSERT INTO acc_lines (id, journal_id, line, account, dr, cr, memo) VALUES (${uid()}, ${id}, ${i + 1}, ${l.account}, ${l.dr}, ${l.cr}, ${l.memo})`),
      ];
      await sql.transaction(qs);
      const [j] = (await sql`SELECT no FROM acc_journals WHERE id = ${id}`) as { no: string }[];
      return { id, no: j.no };
    } catch (e) {
      const msg = String((e as Error).message);
      if (/acc_journals_src/.test(msg)) return null;
      if (attempt === 5 || !/duplicate key|unique/i.test(msg)) throw e;
    }
  }
  return null;
}

/** กลับรายการ: สร้างรายการกลับด้าน และทำเครื่องหมายว่ารายการเดิมถูกกลับแล้ว */
export async function reverseJournal(id: string, by: string, reason: string, strict = false, date = todayTh(), allowLocked = false) {
  const [j] = (await sql`SELECT * FROM acc_journals WHERE id = ${id}`) as Record<string, unknown>[];
  if (!j) throw new Error("ไม่พบรายการบัญชี");
  if (j.reversed_by) throw new Error("รายการนี้กลับรายการไปแล้ว");
  if (j.src === "rev") throw new Error("รายการกลับรายการ กลับซ้ำไม่ได้");
  const lines = (await sql`SELECT account, dr::float, cr::float, memo FROM acc_lines WHERE journal_id = ${id} ORDER BY line`) as { account: string; dr: number; cr: number; memo: string | null }[];
  const r = await postJournal({ company: String(j.company), date, branch: j.branch_name as string | null, src: "rev", srcId: id, ref: String(j.no), descr: `กลับรายการ ${j.no} · ${reason}`, lines: lines.map((l) => ({ account: l.account, dr: l.cr, cr: l.dr, memo: l.memo ?? undefined })), by, strictDate: strict, allowLocked });
  if (r) await sql`UPDATE acc_journals SET reversed_by = ${r.id} WHERE id = ${id}`;
  return r;
}

/* ---------------- ดึงเอกสารจาก KIN Care ---------------- */
type Inv = { id: string; doc_no: string | null; doc_date: string; branch_name: string | null; payer_name: string | null; resident_name: string | null; category: string; items_json: string; net: number; status: string; ref_no: string | null; note: string | null; updated: string; legal: string | null };
type Pay = { id: string; invoice_id: string; pay_date: string; cash: number; credit: number; edc: number; transfer: number; amount: number; wht: number; kind: string; transfer_account: string | null; card_account: string | null; edc_account: string | null; receipt_no: string | null; created_at: string };

const CN_KIND = "ใบลดหนี้";
/** ลายเซ็นเนื้อหาใบแจ้งหนี้: เปลี่ยนวันที่ สาขา ประเภท ผู้ชำระ หรือรายการ โดยยอดรวมเท่าเดิม ก็ต้องลงบัญชีใหม่ */
const sigOf = (i: Inv) => createHash("sha1").update(JSON.stringify([i.doc_date, i.branch_name, i.category, i.payer_name, i.resident_name, parseItems(i.items_json)])).digest("hex");
const SKIP_STATUS = ["ยกเลิก", "รอตรวจสอบยอด"];
/** บัญชีรายได้ / เงินรับล่วงหน้าของรายการในใบ */
function accOfItem(i: BillItem, R: Rules) {
  const g = groupOf(i);
  if (g === "dep") return lineCode(i) === "DP-01" || /^เงินประกัน/.test(i.desc.trim()) ? R.depIns : R.depRoom;
  const cat = buCatOf(i);
  const key = cat === "OT" && g === "goods" ? "GD" : cat;
  return R.rev[key] || R.rev.OT;
}
const sumBy = (rows: { account: string; amt: number }[]) => { const m = new Map<string, number>(); rows.forEach((r) => m.set(r.account, r2((m.get(r.account) ?? 0) + r.amt))); return [...m]; };

export function invoiceLines(inv: Pick<Inv, "items_json" | "net">, R: Rules): JLine[] {
  const items = parseItems(inv.items_json);
  const sale = items.filter((i) => !i.credit);
  const vat = vatOf(items).vat, net = r2(Number(inv.net) || 0);
  const grand = r2(sale.reduce((n, i) => n + lineNet(i), 0) + vat);
  const credit = Math.min(creditOf(items), grand), used = r2(grand - net);
  const vatNow = used > 0.004 ? payTake(items, 0, Math.min(credit, used)).vat : 0;
  // มัดจำที่ออกใบกำกับภาษีแล้วตอนรับเงิน: VAT ลงภาษีขายไปแล้ว · ล้างเงินมัดจำเฉพาะส่วนก่อน VAT และไม่ลงภาษีขายซ้ำ
  const taxed = Math.min(taxedCredit(items).vat, used), out = r2(vatNow - taxed);
  return [
    { account: R.ar, dr: net },
    { account: R.depRoom, dr: used > 0.004 ? r2(used - taxed) : 0, memo: used > 0.004 ? "หักเงินมัดจำที่รับไว้แล้ว" : undefined },
    ...sumBy(sale.map((i) => ({ account: accOfItem(i, R), amt: lineNet(i) }))).map(([account, amt]) => ({ account, cr: amt })),
    { account: R.vatOut, cr: out > 0 ? out : 0, dr: out < 0 ? -out : 0, memo: out ? "VAT ส่วนที่ชำระด้วยมัดจำ" : undefined },
    { account: R.vatDef, cr: r2(vat - vatNow) },
  ];
}
/** บัญชีเงินของช่องทางที่แคชเชียร์เลือก · KIN Care เก็บ "ชื่อ เลขบัญชี" จึงเทียบทั้งชื่อเต็มก่อน แล้วค่อยเทียบเฉพาะชื่อ */
export const payAcc = (name: string | null, fallback: string, R: Rules) => {
  if (!name) return fallback;
  const k = R.payMap[name] ? name : Object.keys(R.payMap).filter((x) => R.payMap[x] && name.startsWith(`${x} `)).sort((a, b) => b.length - a.length)[0];
  return (k && R.payMap[k]) || fallback;
};

/** ดึงและลงบัญชีเอกสารจาก KIN Care ที่ยังไม่ได้ลง (ทุกบริษัท หรือบริษัทเดียว) · คืนจำนวนที่ลงในครั้งนี้ */
export async function syncKinCare(by: string, only?: CompanyCode) {
  const out = { inv: 0, pay: 0, cn: 0, refund: 0, reversed: 0, errors: [] as string[] };
  const comps: CompanyCode[] = only ? [only] : ["KN", "KO"];
  const R: Record<string, Rules> = {};
  for (const c of comps) { await ensureCompany(c); R[c] = await rulesOf(c); }
  const start = comps.map((c) => R[c].startDate).sort()[0];
  const invs = (await sql`SELECT i.id, i.doc_no, i.doc_date::text, i.branch_name, i.payer_name, i.resident_name, i.category, i.items_json, i.net::float, i.status, i.ref_no, i.note,
      to_char(i.updated_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS updated, b.legal_entity AS legal
    FROM invoices i LEFT JOIN branches b ON b.name = i.branch_name WHERE i.doc_date >= ${start}`) as Inv[];
  const pays = (await sql`SELECT p.id, p.invoice_id, p.pay_date::text, p.cash::float, p.credit::float, p.edc::float, p.transfer::float, p.amount::float, p.wht::float, p.kind,
      p.transfer_account, p.card_account, p.edc_account, p.receipt_no, p.created_at::text
    FROM invoice_payments p WHERE p.invoice_id = ANY(${invs.map((i) => i.id)}) ORDER BY p.pay_date, p.created_at`) as Pay[];
  const posted = (await sql`SELECT id, src, src_id, doc_date::text AS date, meta FROM acc_journals WHERE src IN ('inv','pay','cn','refund') AND reversed_by IS NULL`) as { id: string; src: string; src_id: string; date: string; meta: { net?: number; sig?: string } | null }[];
  const has = (src: string, id: string) => posted.find((p) => p.src === src && p.src_id === id);
  const byInv = new Map<string, Pay[]>(); pays.forEach((p) => byInv.set(p.invoice_id, [...(byInv.get(p.invoice_id) ?? []), p]));
  const byNo = new Map(invs.map((i) => [i.doc_no ?? "", i]));

  for (const inv of invs) {
    const c = companyOfLegal(inv.legal); if (!comps.includes(c)) continue;
    const Rc = R[c]; if (inv.doc_date < Rc.startDate) continue;
    const base = { company: c, branch: inv.branch_name, by: "ระบบ (KIN Care)" };
    try {
      if (inv.category === CN_KIND) {
        if (!["ลดหนี้แล้ว", "รอคืนเงิน", "คืนเงินแล้ว"].includes(inv.status)) continue;
        if (!has("cn", inv.id)) {
          const items = parseItems(inv.items_json), net = r2(inv.net), v = vatOf(items).vat;
          const refund = r2(Number(String(inv.note ?? "").match(/ต้องคืนเงินลูกค้า ([\d.]+)/)?.[1] ?? 0)), applied = r2(net - refund);
          // บัญชีรายได้ที่ลด: หมวดหลักของใบเดิม (มี VAT / ไม่มี VAT)
          const orig = byNo.get(inv.ref_no ?? ""), os = orig ? parseItems(orig.items_json).filter((i) => !i.credit) : [], svc = os.filter((i) => groupOf(i) !== "dep"), oi = svc.length ? svc : os;
          const main = (vat: boolean) => { const xs = oi.filter((i) => !!i.vat === vat).sort((a, b) => lineNet(b) - lineNet(a)); return xs[0] ? accOfItem(xs[0], Rc) : vat ? Rc.rev.RM : Rc.rev.OT; };
          const vDef = net ? r2((v * applied) / net) : 0;
          const r = await postJournal({ ...base, date: inv.doc_date, src: "cn", srcId: inv.id, ref: inv.doc_no, descr: `ใบลดหนี้ อ้างอิง ${inv.ref_no ?? "-"} · ${inv.payer_name ?? ""}`, meta: { net, base: r2(items.filter((i) => i.vat).reduce((n, i) => n + lineNet(i), 0)), vat: v, payer: inv.payer_name },
            lines: [...sumBy(items.map((i) => ({ account: main(!!i.vat), amt: lineNet(i) }))).map(([account, amt]) => ({ account, dr: amt })),
              { account: Rc.vatDef, dr: vDef }, { account: Rc.vatOut, dr: r2(v - vDef) },
              { account: Rc.ar, cr: applied, memo: "หักยอดค้างของใบเดิม" }, { account: Rc.refund, cr: refund, memo: refund ? "ต้องคืนเงินลูกค้า" : undefined }] });
          if (r) out.cn++;
        }
        if (inv.status === "คืนเงินแล้ว" && !has("refund", inv.id)) {
          const refund = r2(Number(String(inv.note ?? "").match(/ต้องคืนเงินลูกค้า ([\d.]+)/)?.[1] ?? 0));
          const cash = /\(เงินสด/.test(inv.note ?? "");
          const r = await postJournal({ ...base, date: inv.updated, src: "refund", srcId: inv.id, ref: inv.doc_no, descr: `คืนเงินลูกค้าตามใบลดหนี้ · ${inv.payer_name ?? ""}`,
            lines: [{ account: Rc.refund, dr: refund }, { account: cash ? Rc.cash : Rc.bank, cr: refund }] });
          if (r) out.refund++;
        }
        continue;
      }
      const cur = has("inv", inv.id);
      if (SKIP_STATUS.includes(inv.status)) {
        // กลับรายการลงวันที่เดิมของใบ (งวดนั้นปิดแล้ว = ลงวันนี้) ยอดของเดือนนั้นจึงไม่ค้างหรือซ้ำ
        if (cur) { await reverseJournal(cur.id, base.by, inv.status === "ยกเลิก" ? `ยกเลิก ${inv.doc_no ?? ""} ใน KIN Care` : "ใบกลับไปรอตรวจสอบยอด", false, cur.date); out.reversed++; }
        continue;
      }
      const sig = sigOf(inv), netChanged = !!cur && Math.abs((cur.meta?.net ?? 0) - r2(inv.net)) > 0.005;
      // รายการที่ลงก่อนมีลายเซ็น เทียบเฉพาะยอดรวม
      const changed = netChanged || (!!cur?.meta?.sig && cur.meta.sig !== sig);
      if (cur && changed) { await reverseJournal(cur.id, base.by, `${netChanged ? "ยอด" : "รายละเอียด"}ใบ ${inv.doc_no ?? ""} เปลี่ยนใน KIN Care`, false, cur.date); out.reversed++; }
      if (!cur || changed) {
        const r = await postJournal({ ...base, date: inv.doc_date, src: "inv", srcId: inv.id, ref: inv.doc_no, descr: `${inv.category} · ${inv.payer_name ?? ""}${inv.resident_name ? ` (${inv.resident_name})` : ""}`, meta: { net: r2(inv.net), sig }, lines: invoiceLines(inv, Rc) });
        if (r) out.inv++;
      }
      // รับชำระ
      const items = parseItems(inv.items_json);
      let before = Math.min(creditOf(items), r2(items.filter((i) => !i.credit).reduce((n, i) => n + lineNet(i), 0) + vatOf(items).vat));
      for (const p of byInv.get(inv.id) ?? []) {
        const amount = r2(p.amount);
        if (p.kind !== "credit" && !has("pay", p.id) && p.pay_date >= Rc.startDate) {
          const pt = payTake(items, before, amount), vt = pt.vat;
          const card = r2(p.credit), transfer = r2(p.transfer), wht = r2(p.wht);
          // credit = ยอดบัตรทั้งหมด · แยกส่วนที่รูดเครื่อง EDC ออก (เงินเข้าคนละที่ ค่าธรรมเนียมคนละแบบ)
          const edc = p.edc_account ? r2(Math.min(card, p.edc || card)) : 0, online = r2(card - edc);
          const cash = r2(amount - card - transfer - wht);
          const r = await postJournal({ ...base, date: p.pay_date, src: "pay", srcId: p.id, ref: p.receipt_no ?? inv.doc_no, descr: `รับชำระ ${inv.doc_no ?? ""} · ${inv.payer_name ?? ""}`, meta: { base: pt.base, vat: pt.vat, exempt: pt.exempt, inv: inv.doc_no, payer: inv.payer_name },
            lines: [{ account: Rc.cash, dr: cash > 0 ? cash : 0 }, { account: payAcc(p.transfer_account, Rc.bank, Rc), dr: transfer, memo: p.transfer_account ? `โอนเข้า ${p.transfer_account}` : undefined },
              { account: payAcc(p.edc_account, Rc.card, Rc), dr: edc, memo: `รูดบัตร ${p.edc_account}` },
              { account: payAcc(p.card_account, Rc.card, Rc), dr: online, memo: p.card_account ? (p.card_account.startsWith("บัตร") ? p.card_account : `บัตรเครดิต ${p.card_account}`) : undefined },
              { account: Rc.whtRecv, dr: wht }, { account: Rc.ar, cr: cash < 0 ? r2(amount + cash) : amount },
              { account: Rc.vatDef, dr: vt, memo: vt ? "VAT ถึงกำหนดเมื่อรับเงิน" : undefined }, { account: Rc.vatOut, cr: vt }] });
          if (r) out.pay++;
        }
        before = r2(before + amount);
      }
    } catch (e) { out.errors.push(`${inv.doc_no ?? inv.id}: ${(e as Error).message}`); }
  }
  // ใบที่ยังไม่รับเงินแล้วถูกลบใน KIN Care (ใบที่รับเงินแล้วลบไม่ได้)
  const gone = (await sql`SELECT j.id, j.ref, j.doc_date::text AS date FROM acc_journals j WHERE j.src = 'inv' AND j.reversed_by IS NULL AND j.company = ANY(${comps}) AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.id = j.src_id)`) as { id: string; ref: string | null; date: string }[];
  for (const g of gone) try { await reverseJournal(g.id, "ระบบ (KIN Care)", `ลบ ${g.ref ?? "ใบแจ้งหนี้"} ใน KIN Care`, false, g.date); out.reversed++; } catch (e) { out.errors.push(`${g.ref ?? g.id}: ${(e as Error).message}`); }
  return out;
}

/* ---------------- ภาษีขายของงวด (ใช้ในรายงานภาษีขายและ ภ.พ.30) ---------------- */
export type SaleTaxRow = { id: string; jno: string; src: string; date: string; no: string; name: string; taxId: string; payerBranch: string; branch: string | null; base: number; vat: number; exempt: number; note?: string };
/**
 * แถวภาษีขายจากรายการบัญชีของงวด · vat = ยอดที่ลงบัญชีภาษีขาย (รวมแล้วเท่ากับบัญชีภาษีขายของงวดเสมอ)
 *  base / exempt คิดจากเอกสารต้นทาง (lib/billing payTake) · exempt = ค่าบริการที่ไม่มี VAT ไม่รวมเงินประกัน/มัดจำ (ไม่ใช่ยอดขาย)
 *  ใบลดหนี้ = ยอดลบเฉพาะส่วนที่เคยรับเงินแล้ว (ส่วนที่ยังไม่รับเงิน ภาษียังไม่ถึงกำหนด จึงไม่เคยยื่น)
 */
export async function saleTaxRows(c: string, from: string, to: string): Promise<SaleTaxRow[]> {
  const R = await rulesOf(c);
  const js = (await sql`SELECT j.id, j.no, j.src, j.src_id, j.doc_date::text AS date, j.ref, j.descr, j.branch_name AS branch, o.src AS osrc, o.src_id AS osrc_id,
      coalesce((SELECT sum(l.cr - l.dr) FROM acc_lines l WHERE l.journal_id = j.id AND l.account = ${R.vatOut}), 0)::float AS vat
    FROM acc_journals j LEFT JOIN acc_journals o ON j.src = 'rev' AND o.id = j.src_id
    WHERE j.company = ${c} AND j.doc_date BETWEEN ${from} AND ${to} ORDER BY j.doc_date, j.ref, j.no`) as { id: string; no: string; src: string; src_id: string | null; date: string; ref: string | null; descr: string | null; branch: string | null; osrc: string | null; osrc_id: string | null; vat: number }[];
  const key = js.map((j) => ({ j, src: j.src === "rev" ? j.osrc ?? "" : j.src, sid: (j.src === "rev" ? j.osrc_id : j.src_id) ?? "", sign: j.src === "rev" ? -1 : 1 }));
  const payIds = key.filter((k) => k.src === "pay").map((k) => k.sid);
  const pr = (await sql`SELECT id, invoice_id FROM invoice_payments WHERE id = ANY(${payIds})`) as { id: string; invoice_id: string }[];
  const invIds = [...new Set([...pr.map((p) => p.invoice_id), ...key.filter((k) => k.src === "inv" || k.src === "cn").map((k) => k.sid)])];
  const invs = new Map(((await sql`SELECT id, doc_no, payer_name, resident_name, payer_tax_id, payer_branch, items_json, net::float, note FROM invoices WHERE id = ANY(${invIds})`) as { id: string; doc_no: string | null; payer_name: string | null; resident_name: string | null; payer_tax_id: string | null; payer_branch: string | null; items_json: string; net: number; note: string | null }[]).map((i) => [i.id, i]));
  const all = (await sql`SELECT id, invoice_id, amount::float FROM invoice_payments WHERE invoice_id = ANY(${invIds}) ORDER BY pay_date, created_at`) as { id: string; invoice_id: string; amount: number }[];
  const exOf = (t: ReturnType<typeof payTake>) => r2(t.lines.filter((l) => !l.item.vat && groupOf(l.item) !== "dep").reduce((n, l) => n + l.take, 0));
  const out: SaleTaxRow[] = [];
  for (const { j, src, sid, sign } of key) {
    const inv = invs.get(src === "pay" ? pr.find((p) => p.id === sid)?.invoice_id ?? "" : sid);
    let base = 0, exempt = 0, note: string | undefined;
    if (inv && src === "pay") {
      const items = parseItems(inv.items_json), gross = r2(items.filter((i) => !i.credit).reduce((n, i) => n + lineNet(i), 0) + vatOf(items).vat);
      let before = Math.min(creditOf(items), gross), t: ReturnType<typeof payTake> | null = null;
      for (const p of all.filter((x) => x.invoice_id === inv.id)) { if (p.id === sid) { t = payTake(items, before, r2(p.amount)); break; } before = r2(before + r2(p.amount)); }
      if (t) { base = t.base; exempt = exOf(t); }
    } else if (inv && src === "inv") {
      const items = parseItems(inv.items_json), used = creditOf(items);
      if (used > 0.004) { const t = payTake(items, 0, used); base = r2(t.base - taxedCredit(items).base); exempt = exOf(t); note = "ส่วนที่ชำระด้วยมัดจำ"; }
    } else if (inv && src === "cn") {
      const v = vatOf(parseItems(inv.items_json)), refund = Number(String(inv.note ?? "").match(/ต้องคืนเงินลูกค้า ([\d.]+)/)?.[1] ?? 0), k = inv.net ? refund / inv.net : 0;
      base = -r2(v.base * k); exempt = -r2(v.exempt * k); note = "ใบลดหนี้";
    } else if (Math.abs(j.vat) > 0.004) { base = r2((sign * j.vat) / 0.07); note = "รายการปรับปรุง (มูลค่าคำนวณจากภาษี)"; }
    base = r2(base * sign); exempt = r2(exempt * sign);
    if (src === "refund" || (!j.vat && !base && !exempt)) continue;
    out.push({ id: j.id, jno: j.no, src: j.src, date: j.date, no: j.ref ?? j.no, name: inv?.payer_name || inv?.resident_name || j.descr || "", taxId: inv?.payer_tax_id ?? "", payerBranch: inv?.payer_branch ?? "", branch: j.branch, base, vat: r2(j.vat), exempt, note: j.src === "rev" ? `กลับรายการ${note ? " · " + note : ""}` : note });
  }
  return out;
}

/* ---------------- ยอดคงเหลือ ---------------- */
/**
 * ยอด (เดบิต − เครดิต) ของทุกบัญชีในช่วงวันที่ · from ว่าง = ตั้งแต่ต้น
 *  noClose = ไม่นับรายการปิดบัญชีสิ้นปี (ใช้กับงบกำไรขาดทุน ไม่งั้นรายได้ค่าใช้จ่ายของปีที่ปิดแล้วเป็นศูนย์)
 */
export async function balances(c: string, to: string, from?: string, branch?: string, noClose = false) {
  const rows = (await sql(`SELECT l.account, sum(l.dr)::float AS dr, sum(l.cr)::float AS cr FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id
      WHERE j.company = $1 AND j.doc_date <= $2 ${from ? "AND j.doc_date >= $3" : ""} ${branch ? `AND j.branch_name = ${from ? 4 : 3}` : ""} ${noClose ? `AND ${NOT_CLOSE}` : ""} GROUP BY l.account`,
    [c, to, ...(from ? [from] : []), ...(branch ? [branch] : [])])) as { account: string; dr: number; cr: number }[];
  return Object.fromEntries(rows.map((r) => [r.account, { dr: r2(r.dr), cr: r2(r.cr), bal: r2(r.dr - r.cr) }])) as Record<string, { dr: number; cr: number; bal: number }>;
}

/* ---------------- ปิดบัญชีสิ้นปี (เมนู 1.2) ---------------- */
/**
 * ปิดบัญชีสิ้นปี = รายการ src "close" ลงวันที่ 31 ธ.ค. (src_id "<บริษัท>:<ปี ค.ศ.>")
 *  กลับยอดบัญชีรายได้และค่าใช้จ่ายทุกบัญชีให้เป็นศูนย์ ส่วนต่าง (กำไร/ขาดทุน) เข้าบัญชีกำไรสะสม (กฎ retained)
 *  ก่อนปิดต้องปิดงวดครบทุกเดือนของปี · ปิดแล้วล็อกทั้ง 12 เดือน เปิดงวดในปีนั้นไม่ได้จนกว่าผู้บริหารยกเลิกการปิดบัญชี
 *  สินทรัพย์ หนี้สิน ทุน ไม่ต้องยกยอด เพราะยอดเป็นยอดสะสมจากรายการอยู่แล้ว
 */
/** รายการปิดบัญชีสิ้นปีและรายการที่กลับมัน (ใช้กับ alias j) */
export const NOT_CLOSE = `NOT (j.src = 'close' OR (j.src = 'rev' AND EXISTS (SELECT 1 FROM acc_journals cj WHERE cj.id = j.src_id AND cj.src = 'close')))`;
export const closeKey = (c: string, y: number) => `${c}:${y}`;
export const yearMonths = (y: number) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`);
export type YearCheck = { label: string; value: string; ok: boolean; must: boolean; go?: string };
export type CloseLine = { account: string; name: string; dr: number; cr: number };
export type Closed = { id: string; no: string; by: string | null; at: string };

export async function closedOf(c: string, y: number) {
  const [x] = (await sql`SELECT id, no, created_by AS by, to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS at FROM acc_journals
    WHERE company = ${c} AND src = 'close' AND src_id = ${closeKey(c, y)} AND reversed_by IS NULL`) as Closed[];
  return x ?? null;
}

/** สถานะการปิดบัญชีของปี: รายการตรวจ · รายการที่จะลง (หรือที่ลงไปแล้ว) · รายได้ ค่าใช้จ่าย กำไร */
export async function yearCloseState(c: string, y: number) {
  const R = await rulesOf(c), end = `${y}-12-31`, today = todayTh();
  const accs = (await sql`SELECT code, name, type, active FROM acc_accounts WHERE company = ${c}`) as { code: string; name: string; type: string; active: boolean }[];
  const acc = new Map(accs.map((a) => [a.code, a]));
  const isPL = (code: string) => ["R", "X"].includes(acc.get(code)?.type ?? "");
  const closed = await closedOf(c, y), nextClosed = !!(await closedOf(c, y + 1));
  let lines: CloseLine[];
  if (closed) {
    lines = ((await sql`SELECT account, dr::float, cr::float FROM acc_lines WHERE journal_id = ${closed.id} ORDER BY line`) as { account: string; dr: number; cr: number }[]).map((l) => ({ ...l, name: acc.get(l.account)?.name ?? "" }));
  } else {
    // ยอดสะสมถึงสิ้นปี: ปีก่อน ๆ ที่ปิดแล้วเป็นศูนย์ จึงเหลือเฉพาะของปีนี้
    const bal = await balances(c, end);
    lines = Object.entries(bal).filter(([k, v]) => isPL(k) && Math.abs(v.bal) > 0.004).sort(([a], [b]) => a.localeCompare(b))
      .map(([account, v]) => ({ account, name: acc.get(account)?.name ?? "", dr: v.bal < 0 ? r2(-v.bal) : 0, cr: v.bal > 0 ? r2(v.bal) : 0 }));
    const diff = r2(lines.reduce((n, l) => n + l.dr - l.cr, 0));
    if (Math.abs(diff) > 0.004) lines.push({ account: R.retained, name: acc.get(R.retained)?.name ?? "", dr: diff < 0 ? -diff : 0, cr: diff > 0 ? diff : 0 });
  }
  const pl = lines.filter((l) => isPL(l.account));
  const rev = r2(pl.filter((l) => acc.get(l.account)?.type === "R").reduce((n, l) => n + l.dr - l.cr, 0));
  const exp = r2(pl.filter((l) => acc.get(l.account)?.type === "X").reduce((n, l) => n + l.cr - l.dr, 0));

  const checks: YearCheck[] = [];
  if (!closed) {
    const months = yearMonths(y), startM = R.startDate.slice(0, 7);
    const used = (await sql`SELECT to_char(doc_date, 'YYYY-MM') AS p FROM acc_journals WHERE company = ${c} AND doc_date BETWEEN ${`${y}-01-01`} AND ${end} GROUP BY 1`) as { p: string }[];
    const lk = new Set(((await sql`SELECT period FROM acc_periods WHERE company = ${c} AND locked AND period = ANY(${months})`) as { period: string }[]).map((r) => r.period));
    const need = months.filter((m) => m >= startM || used.some((u) => u.p === m)), open = need.filter((m) => !lk.has(m));
    const TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."], mTh = (m: string) => TH[Number(m.slice(5)) - 1];
    checks.push({ label: "จบปีแล้ว", value: today > end ? "จบแล้ว" : `ปิดได้ตั้งแต่ 1 ม.ค. ${y + 544}`, ok: today > end, must: true });
    checks.push({ label: "ปิดงวดครบทุกเดือน", value: !need.length ? "ไม่มีงวดในปีนี้" : open.length ? `ยังเปิด: ${open.map(mTh).join(" ")}` : `ปิดครบ ${need.length} งวด ✓`, ok: !open.length, must: true, go: "periods" });
    const prev = await balances(c, `${y - 1}-12-31`), prevLeft = Object.entries(prev).some(([k, v]) => isPL(k) && Math.abs(v.bal) > 0.004);
    checks.push({ label: `ปิดบัญชีปี ${y + 542} แล้ว`, value: prevLeft ? "ยังมีรายได้/ค่าใช้จ่ายของปีก่อนค้าง ปิดปีก่อนก่อน" : "เรียบร้อย ✓", ok: !prevLeft, must: true });
    const bal = await balances(c, end), dr = r2(Object.values(bal).reduce((n, v) => n + v.dr, 0)), cr = r2(Object.values(bal).reduce((n, v) => n + v.cr, 0));
    checks.push({ label: "งบทดลอง ณ 31 ธ.ค.", value: Math.abs(dr - cr) < 0.01 ? "สมดุล ✓" : `ไม่สมดุล (ต่าง ${r2(dr - cr)})`, ok: Math.abs(dr - cr) < 0.01, must: true, go: "tb" });
    const re = acc.get(R.retained);
    checks.push({ label: "บัญชีกำไรสะสม", value: !re ? `ไม่มีบัญชี ${R.retained} ในผังบัญชี` : !re.active ? `${R.retained} ปิดใช้อยู่` : re.type !== "Q" ? `${R.retained} ไม่ใช่หมวดส่วนของเจ้าของ` : `${R.retained} ${re.name} ✓`, ok: !!re && re.active && re.type === "Q", must: true, go: "rules" });
    // ไม่บังคับ: งานที่ควรทำก่อนปิด
    const assets = (await sql`SELECT acquire_date::text AS d FROM acc_assets WHERE company = ${c} AND status = 'ใช้งาน'`) as { d: string }[];
    const deps = new Set(((await sql`SELECT src_id FROM acc_journals WHERE company = ${c} AND src = 'dep' AND reversed_by IS NULL AND src_id LIKE ${`${c}:${y}-%`}`) as { src_id: string }[]).map((r) => r.src_id.slice(c.length + 1)));
    const noDep = need.filter((m) => assets.some((a) => a.d <= `${m}-31`) && !deps.has(m));
    checks.push({ label: "ค่าเสื่อมราคารายเดือน", value: !assets.length ? "ไม่มีทรัพย์สิน" : noDep.length ? `ยังไม่ลง: ${noDep.map(mTh).join(" ")}` : "ลงครบ ✓", ok: !noDep.length, must: false, go: "deprun" });
    const [bank] = (await sql`SELECT count(*)::int AS n FROM acc_bank_lines WHERE company = ${c} AND line_id IS NULL AND stmt_date BETWEEN ${`${y}-01-01`} AND ${end}`) as { n: number }[];
    checks.push({ label: "กระทบยอดธนาคาร", value: bank.n ? `ยังไม่จับคู่ ${bank.n} รายการ` : "ไม่มีค้าง ✓", ok: !bank.n, must: false, go: "recon" });
    const [reqs] = (await sql`SELECT count(*)::int AS n FROM acc_requests WHERE company = ${c} AND status IN ('รออนุมัติ','อนุมัติแล้ว') AND req_date BETWEEN ${`${y}-01-01`} AND ${end}`) as { n: number }[];
    checks.push({ label: "คำขอเบิกค้าง", value: reqs.n ? `${reqs.n} รายการ` : "ไม่มี ✓", ok: !reqs.n, must: false, go: "reqs" });
  }
  const can = !closed && lines.length > 0 && checks.every((k) => !k.must || k.ok);
  return { year: y, closed, nextClosed, can, checks, lines, rev, exp, profit: r2(rev - exp), retained: R.retained };
}
