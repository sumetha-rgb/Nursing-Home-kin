import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { can } from "@/lib/perms";
import { audit } from "@/lib/audit";
import { validTaxId } from "@/lib/billing";
import { AccType, CompanyCode, Rules, companyOfLegal, daysBetween, lastDayOf, mergeRules, nextPeriod, periodTh, r2, todayTh } from "@/lib/account";
import { NOT_CLOSE, balances, closeKey, closedOf, ensureCompany, lockedSet, postJournal, reverseJournal, rulesOf, saleTaxRows, syncKinCare, yearCloseState, yearMonths } from "@/lib/accountServer";
import { FrontResult, changed, editChannel, editPayer, voidInvoice } from "@/lib/accountFront";
import { buyRows, cardSave, cardState } from "@/lib/accountCard";
import { EMPTY_PROFILE, Place, Profile, splitAddress } from "@/lib/rdForms";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * KIN Account (แอปบัญชี /account) · สิทธิ์ "app.account" (การเงิน/บัญชี ผู้บริหาร)
 *  GET ?op=…&c=KN|KO · POST { op, c, … } · ทุกการบันทึกลงประวัติการใช้งาน (area "account")
 *  ตารางและการลงบัญชีอยู่ที่ lib/accountServer · ผังบัญชี/กฎอ่านจากฐานข้อมูลทุกครั้ง (แก้ในแอปแล้วมีผลทันที)
 */
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const comp = (v: unknown): CompanyCode | null => (v === "KN" || v === "KO" ? v : null);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const str = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const num = (v: unknown) => r2(Number(v) || 0);
const uid = () => crypto.randomUUID();
const ym = (d: string) => `${(Number(d.slice(0, 4)) + 543) % 100}${d.slice(5, 7)}`;
/** เลขที่เอกสารถัดไป: <prefix><ปีเดือน พ.ศ.>-0001 */
async function nextNo(table: "acc_bills" | "acc_requests", c: string, prefix: string, date: string) {
  const p = `${prefix}${ym(date)}-`;
  const [r] = (await sql(`SELECT coalesce(max(right(no, 4)::int), 0) + 1 AS n FROM ${table} WHERE company = $1 AND no LIKE $2 || '%'`, [c, p])) as { n: number }[];
  return `${p}${String(r.n).padStart(4, "0")}`;
}
async function accountsOf(c: string) {
  return (await sql`SELECT code, name, type, active, note FROM acc_accounts WHERE company = ${c} ORDER BY code`) as { code: string; name: string; type: AccType; active: boolean; note: string | null }[];
}
async function companyBranches(c: string) {
  const rows = (await sql`SELECT name, legal_entity FROM branches ORDER BY name`) as { name: string; legal_entity: string | null }[];
  return rows.filter((b) => companyOfLegal(b.legal_entity) === c).map((b) => b.name);
}
async function companyInfo() {
  const rows = (await sql`SELECT DISTINCT legal_entity FROM branches WHERE legal_entity IS NOT NULL`) as { legal_entity: string }[];
  return (["KN", "KO"] as CompanyCode[]).map((code) => ({ code, name: rows.find((r) => companyOfLegal(r.legal_entity) === code)?.legal_entity ?? (code === "KO" ? "บริษัท คิน ออริจิ้น" : "บริษัท ทีทรี") }));
}

/** สำนักงานใหญ่ของแต่ละบริษัท (ยืนยัน 3 ธ.ค. 2569) */
const HEAD_OFFICE: Record<string, string> = { KN: "ลาดพร้าว 71", KO: "สุขุมวิท 107" };
/**
 * สถานประกอบการของบริษัท · เลขสาขามาจาก "ข้อมูลผู้เสียภาษี" ของ KIN Care (ที่เดียวกับที่พิมพ์ในใบกำกับภาษี)
 *  สาขาที่ตั้งเป็นสำนักงานใหญ่แต่ไม่ใช่สำนักงานใหญ่จริง หรือยังไม่ใส่เลข = เลขว่าง (ห้ามเดา)
 */
async function placesOf(c: string): Promise<Place[]> {
  const [t] = (await sql`SELECT value FROM doc_settings WHERE key = 'tax_info'`) as { value: string }[];
  let info: Record<string, { office?: string }> = {}; try { info = JSON.parse(t?.value || "{}"); } catch { info = {}; }
  const rows = (await sql`SELECT name, address, phone, status FROM branches WHERE name = ANY(${await companyBranches(c)}) ORDER BY name`) as { name: string; address: string | null; phone: string | null; status: string | null }[];
  // "สาขาตัวอย่าง" = สาขาสมมุติสำหรับอัดคลิปสอนงาน ไม่ใช่สถานประกอบการจริง (ถ้ามีรายการบัญชี หน้าจอจะยังแสดงให้เห็น)
  return rows.filter((r) => r.name !== "สาขาตัวอย่าง").map((r) => {
    const hq = r.name === HEAD_OFFICE[c], n = (info[r.name]?.office ?? "").replace(/\D/g, "");
    return { name: r.name, hq, no: hq ? "00000" : Number(n) > 0 ? n.padStart(5, "0").slice(-5) : "", address: r.address ?? "", phone: r.phone ?? "", open: r.status === "เปิด" };
  }).sort((a, b) => Number(b.hq) - Number(a.hq) || (a.no || "99999").localeCompare(b.no || "99999") || a.name.localeCompare(b.name, "th"));
}

/** หัวแบบภาษีของบริษัท (เมนู 1.5) · ยังไม่บันทึก = เติมจากข้อมูลสาขาสำนักงานใหญ่ใน KIN Care ให้คนตรวจกับ ภ.พ.20 แล้วกดบันทึก */
async function profileOf(c: string): Promise<{ profile: Profile; saved: boolean }> {
  const [s] = (await sql`SELECT value FROM acc_settings WHERE company = ${c} AND key = 'profile'`) as { value: Partial<Profile> }[];
  if (s) return { profile: { ...EMPTY_PROFILE, ...s.value }, saved: true };
  const [t] = (await sql`SELECT value FROM doc_settings WHERE key = 'tax_info'`) as { value: string }[];
  let info: Record<string, { taxId?: string; office?: string }> = {}; try { info = JSON.parse(t?.value || "{}"); } catch { info = {}; }
  const names = await companyBranches(c);
  const rows = (await sql`SELECT name, address, phone FROM branches WHERE name = ANY(${names}) ORDER BY name`) as { name: string; address: string | null; phone: string | null }[];
  // หาสำนักงานใหญ่ไม่เจอ (เปลี่ยนชื่อสาขา) = สาขาที่ตั้งเป็นสำนักงานใหญ่และมีที่อยู่ครบ
  const hq = rows.find((r) => r.name === HEAD_OFFICE[c]) ?? rows.filter((r) => info[r.name]?.taxId && info[r.name]?.office === "สำนักงานใหญ่" && /^(เลขที่\s*)?\d/.test((r.address ?? "").trim()))[0];
  const taxId = (hq ? info[hq.name]?.taxId : names.map((n) => info[n]?.taxId).find(Boolean)) ?? "";
  return { profile: { ...EMPTY_PROFILE, name: (await companyInfo()).find((x) => x.code === c)?.name ?? "", taxId, ...(hq ? splitAddress(hq.address ?? "") : {}), phone: hq?.phone ?? "" }, saved: false };
}

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!can(me, "app.account")) return forbidden("บัญชีนี้ไม่มีสิทธิ์ใช้แอปบัญชี");
  const q = req.nextUrl.searchParams, op = q.get("op") ?? "";
  const c = comp(q.get("c")) ?? "KN";
  const today = todayTh();
  const p = /^\d{4}-\d{2}$/.test(q.get("p") ?? "") ? q.get("p")! : today.slice(0, 7);
  const from = isDate(q.get("from")) ? q.get("from")! : `${p}-01`, to = isDate(q.get("to")) ? q.get("to")! : lastDayOf(p);
  await ensureCompany(c);

  if (op === "boot") {
    const [accounts, rules, payAccounts, branches, companies, periods, prof, places] = await Promise.all([
      accountsOf(c), rulesOf(c),
      sql`SELECT name, detail, kind, branch_name, active FROM pay_accounts ORDER BY active DESC, sort_order, name`,
      companyBranches(c), companyInfo(), lockedSet(c), profileOf(c), placesOf(c),
    ]);
    return NextResponse.json({ accounts, rules, payAccounts, branches, companies, locked: [...periods], profile: prof.profile, profileSaved: prof.saved, places, today, me: { name: me.name, role: me.viewAs ?? me.role, canVoid: can(me, "invoices.void") } });
  }

  if (op === "dash") {
    const R = await rulesOf(c), accs = await accountsOf(c);
    const bal = await balances(c, to), pl = await balances(c, to, from, undefined, true);
    const cashAccs = accs.filter((a) => a.type === "A" && /^11[12]/.test(a.code) && a.code !== R.card);
    const typeOf = (code: string) => accs.find((a) => a.code === code)?.type;
    const sum = (b: typeof pl, t: AccType) => r2(Object.entries(b).filter(([k]) => typeOf(k) === t).reduce((n, [, v]) => n + (t === "R" ? -v.bal : v.bal), 0));
    const [reqWait] = (await sql`SELECT count(*)::int AS n, coalesce(sum(amount),0)::float AS a FROM acc_requests WHERE company = ${c} AND status = 'รออนุมัติ'`) as { n: number; a: number }[];
    const [reqPay] = (await sql`SELECT count(*)::int AS n, coalesce(sum(amount),0)::float AS a FROM acc_requests WHERE company = ${c} AND status = 'อนุมัติแล้ว'`) as { n: number; a: number }[];
    const [billSoon] = (await sql`SELECT count(*)::int AS n, coalesce(sum(total - wht),0)::float AS a FROM acc_bills WHERE company = ${c} AND status = 'ค้างจ่าย' AND due_date <= ${today}::date + 7`) as { n: number; a: number }[];
    const [bankOpen] = (await sql`SELECT count(*)::int AS n FROM acc_bank_lines WHERE company = ${c} AND line_id IS NULL`) as { n: number }[];
    const recent = (await sql`SELECT j.id, j.no, j.doc_date::text AS date, j.src, j.ref, j.descr, (SELECT sum(dr)::float FROM acc_lines WHERE journal_id = j.id) AS amt FROM acc_journals j WHERE j.company = ${c} ORDER BY j.created_at DESC LIMIT 8`);
    const months = (await sql(`SELECT to_char(j.doc_date, 'YYYY-MM') AS m, a.type, sum(l.cr - l.dr)::float AS v FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id JOIN acc_accounts a ON a.company = j.company AND a.code = l.account
      WHERE j.company = $1 AND a.type IN ('R','X') AND j.doc_date > ($2::date - interval '6 months') AND j.doc_date <= $2 AND ${NOT_CLOSE} GROUP BY 1, 2 ORDER BY 1`, [c, to])) as { m: string; type: string; v: number }[];
    const locked = await lockedSet(c), cw = (await cardState(c, await companyBranches(c))).wait;
    return NextResponse.json({
      cash: cashAccs.map((a) => ({ code: a.code, name: a.name, bal: bal[a.code]?.bal ?? 0 })),
      ar: bal[R.ar]?.bal ?? 0, ap: -(bal[R.ap]?.bal ?? 0), rev: sum(pl, "R"), exp: sum(pl, "X"),
      vatDue: r2(-(pl[R.vatOut]?.bal ?? 0) - (pl[R.vatIn]?.bal ?? 0)), whtDue: r2(-(pl[R.whtPay]?.bal ?? 0)),
      todo: { cardWait: { n: cw.length, a: r2(cw.reduce((n, x) => n + x.amount, 0)) }, reqWait, reqPay, billSoon, bankOpen: bankOpen.n, locked: locked.has(p) }, recent, months,
    });
  }

  if (op === "journals") {
    const src = q.get("src") ?? "", text = str(q.get("q"), 60);
    const rows = await sql(`SELECT j.id, j.no, j.doc_date::text AS date, j.src, j.ref, j.descr, j.branch_name AS branch, j.reversed_by, j.created_by AS by,
        (SELECT sum(dr)::float FROM acc_lines WHERE journal_id = j.id) AS amt, (SELECT string_agg(account, ' · ' ORDER BY line) FROM acc_lines WHERE journal_id = j.id) AS accs
      FROM acc_journals j WHERE j.company = $1 AND j.doc_date BETWEEN $2 AND $3 ${src ? "AND j.src = $4" : ""} ${text ? `AND (j.no ILIKE $${src ? 5 : 4} OR j.descr ILIKE $${src ? 5 : 4} OR j.ref ILIKE $${src ? 5 : 4})` : ""}
      ORDER BY j.doc_date DESC, j.no DESC LIMIT 800`, [c, from, to, ...(src ? [src] : []), ...(text ? [`%${text}%`] : [])]);
    return NextResponse.json({ rows });
  }
  if (op === "journal") {
    const id = q.get("id") ?? "";
    const [j] = await sql`SELECT j.*, j.doc_date::text AS date, to_char(j.created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS at, r.no AS rev_no FROM acc_journals j LEFT JOIN acc_journals r ON r.id = j.reversed_by WHERE j.id = ${id} AND j.company = ${c}`;
    if (!j) return bad("ไม่พบรายการ", 404);
    const lines = await sql`SELECT l.account, a.name, l.dr::float, l.cr::float, l.memo FROM acc_lines l LEFT JOIN acc_accounts a ON a.company = ${c} AND a.code = l.account WHERE l.journal_id = ${id} ORDER BY l.line`;
    const [orig] = j.src === "rev" ? await sql`SELECT id, no FROM acc_journals WHERE id = ${j.src_id}` : [];
    return NextResponse.json({ j, lines, orig: orig ?? null });
  }
  if (op === "ledger") {
    const account = str(q.get("account"), 10);
    const [o] = (await sql`SELECT coalesce(sum(l.dr - l.cr), 0)::float AS b FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id WHERE j.company = ${c} AND l.account = ${account} AND j.doc_date < ${from}`) as { b: number }[];
    const rows = await sql`SELECT j.id, j.no, j.doc_date::text AS date, j.src, j.ref, j.descr, l.dr::float, l.cr::float, l.memo FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id
      WHERE j.company = ${c} AND l.account = ${account} AND j.doc_date BETWEEN ${from} AND ${to} ORDER BY j.doc_date, j.no, l.line`;
    return NextResponse.json({ opening: r2(o.b), rows });
  }
  if (op === "tb" || op === "bs") {
    const accs = await accountsOf(c), bal = await balances(c, to);
    return NextResponse.json({ accounts: accs, bal });
  }
  if (op === "pl") {
    const branch = str(q.get("branch"), 80);
    const accs = await accountsOf(c), cur = await balances(c, to, from, branch || undefined, true);
    return NextResponse.json({ accounts: accs, bal: cur });
  }

  /* ---- ขาย / ลูกหนี้ (จาก KIN Care) ---- */
  if (op === "inv" || op === "aging" || op === "cns") {
    const legal = await companyBranches(c);
    const where = op === "aging" ? "AND i.status IN ('ค้างชำระ','ชำระบางส่วน') AND i.category <> 'ใบลดหนี้'" : op === "cns" ? "AND i.category = 'ใบลดหนี้'" : "AND i.category <> 'ใบลดหนี้' AND i.doc_date BETWEEN $2 AND $3";
    const rows = await sql(`SELECT i.id, i.doc_no, i.doc_date::text AS date, i.branch_name AS branch, i.payer_name AS payer, i.resident_name AS res, i.category, i.net::float, i.paid_total::float AS paid, i.status, i.ref_no, i.note, i.payer_address, i.payer_tax_id, i.payer_branch, (SELECT count(*)::int FROM invoice_payments p WHERE p.invoice_id = i.id) AS times,
        (SELECT no FROM acc_journals WHERE src IN ('inv','cn') AND src_id = i.id AND reversed_by IS NULL LIMIT 1) AS jno,
        (SELECT id FROM acc_journals WHERE src IN ('inv','cn') AND src_id = i.id AND reversed_by IS NULL LIMIT 1) AS jid
      FROM invoices i WHERE i.branch_name = ANY($1) ${where} ORDER BY i.doc_date DESC, i.doc_no DESC`, op === "inv" ? [legal, from, to] : [legal]);
    return NextResponse.json({ rows, today });
  }
  if (op === "pays") {
    const legal = await companyBranches(c);
    const rows = await sql`SELECT p.id, p.pay_date::text AS date, p.receipt_no, i.doc_no, i.payer_name AS payer, i.branch_name AS branch, p.cash::float, p.transfer::float, p.credit::float, p.edc::float, p.wht::float, p.amount::float, p.kind, p.transfer_account, p.transfer_ref, p.card_account, p.edc_account,
        (SELECT no FROM acc_journals WHERE src = 'pay' AND src_id = p.id AND reversed_by IS NULL LIMIT 1) AS jno, (SELECT id FROM acc_journals WHERE src = 'pay' AND src_id = p.id AND reversed_by IS NULL LIMIT 1) AS jid
      FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.branch_name = ANY(${legal}) AND p.pay_date BETWEEN ${from} AND ${to} ORDER BY p.pay_date DESC, p.created_at DESC`;
    const { wait, done } = await cardState(c, legal);
    return NextResponse.json({ rows, card: { ...Object.fromEntries(wait.map((x) => [x.key, ""])), ...done } });
  }
  if (op === "cashflow") {
    // เงินเข้าออกบัญชีเงิน (รหัสขึ้นต้น 111 / 112) · กลับรายการ = หักออกจากฝั่งเดิม ยอดเข้าออกจึงไม่บวมเมื่อมีการแก้
    const cs = q.get("all") ? ["KN", "KO"] : [c], card = (await rulesOf(c)).card;
    const opening = (await sql`SELECT l.account, sum(l.dr - l.cr)::float AS v FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id WHERE j.company = ANY(${cs}) AND l.account ~ '^11[12]' AND j.doc_date < ${from} GROUP BY 1`) as { account: string; v: number }[];
    const rows = await sql`SELECT j.doc_date::text AS date, l.account, CASE WHEN j.src = 'rev' THEN coalesce(o.src, 'rev') ELSE j.src END AS src,
        sum(CASE WHEN j.src = 'rev' THEN -l.cr ELSE l.dr END)::float AS inn, sum(CASE WHEN j.src = 'rev' THEN -l.dr ELSE l.cr END)::float AS out
      FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id LEFT JOIN acc_journals o ON j.src = 'rev' AND o.id = j.src_id
      WHERE j.company = ANY(${cs}) AND l.account ~ '^11[12]' AND j.doc_date BETWEEN ${from} AND ${to} GROUP BY 1, 2, 3 ORDER BY 1 DESC, 2`;
    // เงินเข้าออกจริงของเงินสดและธนาคาร ไม่นับย้ายระหว่างบัญชีกันเอง
    const [ext] = await sql`SELECT coalesce(sum(greatest(d - k, 0)), 0)::float AS inn, coalesce(sum(greatest(k - d, 0)), 0)::float AS out FROM (
      SELECT sum(CASE WHEN j.src = 'rev' THEN -l.cr ELSE l.dr END) AS d, sum(CASE WHEN j.src = 'rev' THEN -l.dr ELSE l.cr END) AS k FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id
      WHERE j.company = ANY(${cs}) AND l.account ~ '^11[12]' AND l.account <> ${card} AND j.doc_date BETWEEN ${from} AND ${to} GROUP BY coalesce(CASE WHEN j.src = 'rev' THEN j.src_id END, j.id)) x`;
    return NextResponse.json({ opening: Object.fromEntries(opening.map((x) => [x.account, r2(x.v)])), rows, ext });
  }
  if (op === "invpays") {
    const legal = await companyBranches(c), id = q.get("id") ?? "";
    const rows = await sql`SELECT p.id, p.pay_date::text AS date, to_char(p.created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS at, p.receipt_no, coalesce(p.kind, 'pay') AS kind, p.cash::float, p.transfer::float, p.credit::float, p.edc::float, p.wht::float, p.amount::float, p.transfer_account, p.transfer_ref, p.card_account, p.edc_account, p.cashier, p.note, j.no AS jno, j.id AS jid, (j.meta->>'vat')::float AS vat
      FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id LEFT JOIN acc_journals j ON j.src = 'pay' AND j.src_id = p.id AND j.reversed_by IS NULL
      WHERE p.invoice_id = ${id} AND i.branch_name = ANY(${legal}) ORDER BY p.created_at, p.id`;
    const { wait, done } = await cardState(c, legal);
    return NextResponse.json({ rows, card: Object.fromEntries([...wait.map((x) => [x.key, ""]), ...Object.entries(done)].filter(([k]) => (rows as { id: string }[]).some((r) => k.startsWith(`${r.id}:`)))) });
  }
  if (op === "card") {
    const { wait, sets } = await cardState(c, await companyBranches(c));
    const vendors = await sql`SELECT id, name, tax_id FROM acc_vendors WHERE company = ${c} AND active ORDER BY name`;
    return NextResponse.json({ wait, sets: sets.slice(0, 100), vendors });
  }
  if (op === "history") {
    // ประวัติของแอปบัญชี + เอกสาร KIN Care ของบริษัทนี้ที่แก้จากแอปบัญชี (ตารางเดียวกับ บันทึกการใช้งานระบบ)
    const w = ["((area = 'account' AND summary LIKE $1) OR (area = 'invoices' AND branch_name = ANY($2) AND (summary LIKE '%แก้จากแอปบัญชี%' OR summary LIKE 'ใบลดหนี้ %' OR summary LIKE '%คืนเงินลูกค้าแล้ว%')))", "(at AT TIME ZONE 'Asia/Bangkok')::date BETWEEN $3 AND $4"], ps: unknown[] = [`[${c}]%`, await companyBranches(c), from, to];
    const find = q.get("q")?.trim().slice(0, 80);
    if (find) { ps.push(`%${find.replace(/[%_\\]/g, (x) => `\\${x}`)}%`); w.push(`(summary ILIKE $${ps.length} OR actor_name ILIKE $${ps.length})`); }
    const rows = await sql(`SELECT id::text, to_char(at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS at, actor_name AS who, actor_role AS role, area, action, summary, before, after FROM audit_logs WHERE ${w.join(" AND ")} ORDER BY audit_logs.id DESC LIMIT 500`, ps);
    return NextResponse.json({ rows });
  }
  if (op === "syncstat") {
    const R = await rulesOf(c), legal = await companyBranches(c);
    const [s] = (await sql`SELECT
        (SELECT count(*)::int FROM invoices i WHERE i.branch_name = ANY(${legal}) AND i.doc_date >= ${R.startDate} AND i.status NOT IN ('ยกเลิก','รอตรวจสอบยอด')) AS docs,
        (SELECT count(*)::int FROM invoices i WHERE i.branch_name = ANY(${legal}) AND i.doc_date >= ${R.startDate} AND EXISTS (SELECT 1 FROM acc_journals j WHERE j.src IN ('inv','cn') AND j.src_id = i.id AND j.reversed_by IS NULL)) AS docs_posted,
        (SELECT count(*)::int FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.branch_name = ANY(${legal}) AND p.kind <> 'credit' AND p.pay_date >= ${R.startDate}) AS pays,
        (SELECT count(*)::int FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.branch_name = ANY(${legal}) AND p.kind <> 'credit' AND p.pay_date >= ${R.startDate} AND EXISTS (SELECT 1 FROM acc_journals j WHERE j.src = 'pay' AND j.src_id = p.id AND j.reversed_by IS NULL)) AS pays_posted,
        (SELECT count(*)::int FROM acc_journals WHERE company = ${c} AND src IN ('inv','pay','cn','refund')) AS journals,
        (SELECT max(created_at)::text FROM acc_journals WHERE company = ${c} AND src IN ('inv','pay','cn','refund')) AS last`) as Record<string, number | string>[];
    return NextResponse.json({ ...s, startDate: R.startDate, branches: legal });
  }

  /* ---- ซื้อ / เจ้าหนี้ ---- */
  if (op === "vendors") return NextResponse.json({ rows: await sql`SELECT * FROM acc_vendors WHERE company = ${c} ORDER BY active DESC, name` });
  if (op === "bills" || op === "apaging") {
    const rows = await sql(`SELECT b.*, b.doc_date::text AS date, b.due_date::text AS due, b.pay_date::text AS paid_date, b.sub::float, b.vat::float, b.total::float, b.wht::float, b.wht_rate::float, b.vat_rate::float,
        (SELECT id FROM acc_journals WHERE src = 'bill' AND src_id = b.id AND reversed_by IS NULL LIMIT 1) AS jid, (SELECT id FROM acc_journals WHERE src = 'billpay' AND src_id = b.id AND reversed_by IS NULL LIMIT 1) AS pjid
      FROM acc_bills b WHERE b.company = $1 ${op === "apaging" ? "AND b.status = 'ค้างจ่าย'" : "AND b.doc_date BETWEEN $2 AND $3"} ORDER BY b.doc_date DESC, b.no DESC`, op === "apaging" ? [c] : [c, from, to]);
    return NextResponse.json({ rows, today });
  }
  if (op === "reqs") {
    const rows = await sql`SELECT r.*, r.req_date::text AS date, r.pay_date::text AS paid_date, r.amount::float, (SELECT id FROM acc_journals WHERE src = 'req' AND src_id = r.id AND reversed_by IS NULL LIMIT 1) AS jid
      FROM acc_requests r WHERE r.company = ${c} ORDER BY r.created_at DESC LIMIT 300`;
    return NextResponse.json({ rows, limit: (await rulesOf(c)).approveLimit });
  }

  /* ---- เงิน / ธนาคาร ---- */
  if (op === "recon") {
    const account = str(q.get("account"), 10);
    const stmt = await sql`SELECT id, stmt_date::text AS date, descr, amount::float, line_id FROM acc_bank_lines WHERE company = ${c} AND account = ${account} AND stmt_date BETWEEN ${from} AND ${to} ORDER BY stmt_date, created_at`;
    const book = await sql`SELECT l.id, j.id AS jid, j.no, j.doc_date::text AS date, j.descr, (l.dr - l.cr)::float AS amount, EXISTS (SELECT 1 FROM acc_bank_lines b WHERE b.line_id = l.id) AS matched
      FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id WHERE j.company = ${c} AND l.account = ${account} AND j.doc_date BETWEEN ${from} AND ${to} ORDER BY j.doc_date, j.no`;
    const [ob] = (await sql`SELECT coalesce(sum(l.dr - l.cr), 0)::float AS b FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id WHERE j.company = ${c} AND l.account = ${account} AND j.doc_date <= ${to}`) as { b: number }[];
    return NextResponse.json({ stmt, book, book_end: r2(ob.b) });
  }

  /* ---- ทรัพย์สิน ---- */
  if (op === "assets" || op === "deprun") {
    const assets = (await sql`SELECT *, acquire_date::text AS date, cost::float, salvage::float FROM acc_assets WHERE company = ${c} ORDER BY code`) as Record<string, unknown>[];
    const runs = (await sql`SELECT src_id, meta, no, id FROM acc_journals WHERE company = ${c} AND src = 'dep' AND reversed_by IS NULL`) as { src_id: string; meta: Record<string, number>; no: string; id: string }[];
    const acc = (id: string) => r2(runs.reduce((n, r) => n + (Number(r.meta?.[id]) || 0), 0));
    const rows = assets.map((a) => ({ ...a, accum: acc(String(a.id)), monthly: r2((Number(a.cost) - Number(a.salvage)) / Number(a.life_months)) }));
    const run = runs.find((r) => r.src_id === `${c}:${p}`);
    return NextResponse.json({ rows, run: run ? { no: run.no, id: run.id } : null, period: p });
  }

  /* ---- ภาษี ---- */
  if (op === "vatout") return NextResponse.json({ rows: await saleTaxRows(c, from, to) });
  if (op === "whtin") {
    const acct = (await rulesOf(c)).whtRecv;
    const rows = await sql`SELECT j.id, j.no, j.doc_date::text AS date, j.src, j.ref, j.descr, j.branch_name AS branch, j.meta, sum(l.cr - l.dr)::float AS amt
      FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id WHERE j.company = ${c} AND l.account = ${acct} AND j.doc_date BETWEEN ${from} AND ${to}
      GROUP BY j.id ORDER BY j.doc_date, j.no`;
    return NextResponse.json({ rows });
  }
  if (op === "vatin") {
    return NextResponse.json({ rows: await buyRows(c, from, to) });
  }
  if (op === "pp30") {
    const R = await rulesOf(c), b = await balances(c, to, from);
    const rows = await saleTaxRows(c, from, to), sum = (k: "base" | "vat" | "exempt") => r2(rows.reduce((n, x) => n + x[k], 0));
    const bills = (await buyRows(c, from, to)).map((x) => ({ branch: x.branch, base: x.sub, vat: x.vat }));
    const buy = { base: r2(bills.reduce((n, x) => n + x.base, 0)), vat: r2(bills.reduce((n, x) => n + x.vat, 0)) };
    // แยกรายสถานประกอบการ · รายการส่วนกลาง (ไม่ระบุสาขา) = สำนักงานใหญ่
    const at = (b2: string | null) => b2 || HEAD_OFFICE[c], names = [...new Set([...(await placesOf(c)).map((x) => x.name), ...rows.map((x) => at(x.branch)), ...bills.map((x) => at(x.branch))])];
    const byPlace = names.map((name) => { const s = rows.filter((x) => at(x.branch) === name), g = bills.filter((x) => at(x.branch) === name), t = (k: "base" | "vat" | "exempt") => r2(s.reduce((n, x) => n + x[k], 0)); return { name, base: t("base"), exempt: t("exempt"), out: t("vat"), buyBase: r2(g.reduce((n, x) => n + x.base, 0)), inp: r2(g.reduce((n, x) => n + x.vat, 0)) }; });
    const np = nextPeriod(p);
    // ledger = ยอดตามบัญชี ใช้เทียบกับยอดในรายงาน (ต่างกัน = มีรายการปรับปรุงที่ไม่มีใบกำกับ)
    return NextResponse.json({ base: sum("base"), exempt: sum("exempt"), out: sum("vat"), buyBase: buy.base, inp: buy.vat, byPlace, ledgerOut: r2(-(b[R.vatOut]?.bal ?? 0)), ledgerIn: r2(b[R.vatIn]?.bal ?? 0), due: [`${np}-15`, `${np}-23`] });
  }
  if (op === "wht") {
    const rows = await sql`SELECT b.id, b.no, b.pv_no, b.pay_date::text AS date, b.vendor_name, b.vtype, b.sub::float, b.wht::float, b.wht_rate::float, b.lines, v.tax_id, v.tax_branch, v.address
      FROM acc_bills b LEFT JOIN acc_vendors v ON v.id = b.vendor_id WHERE b.company = ${c} AND b.status = 'จ่ายแล้ว' AND b.wht > 0 AND b.pay_date BETWEEN ${from} AND ${to} ORDER BY b.pay_date, b.no`;
    const np = nextPeriod(p);
    return NextResponse.json({ rows, due: [`${np}-07`, `${np}-15`], company: (await companyInfo()).find((x) => x.code === c) });
  }
  if (op === "years") {
    // ปีที่มีรายการ + ปีนี้ · สถานะปิดบัญชีสิ้นปี
    const ys = new Set(((await sql`SELECT DISTINCT extract(year FROM doc_date)::int AS y FROM acc_journals WHERE company = ${c}`) as { y: number }[]).map((r) => r.y));
    ys.add(Number(today.slice(0, 4)));
    const cl = (await sql`SELECT src_id, id, no, created_by AS by, to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS at, (meta->>'profit')::float AS profit
      FROM acc_journals WHERE company = ${c} AND src = 'close' AND reversed_by IS NULL`) as { src_id: string; id: string; no: string; by: string | null; at: string; profit: number | null }[];
    const rows = [...ys].sort((a, b) => b - a).map((y) => { const x = cl.find((r) => r.src_id === closeKey(c, y)); return { year: y, ended: today > `${y}-12-31`, closed: x ? { id: x.id, no: x.no, by: x.by, at: x.at, profit: x.profit ?? 0 } : null }; });
    return NextResponse.json({ rows });
  }
  if (op === "yearclose") {
    const y = Number(q.get("y"));
    if (!Number.isInteger(y) || y < 2000 || y > 2200) return bad("ปีไม่ถูกต้อง");
    return NextResponse.json(await yearCloseState(c, y));
  }
  if (op === "periods") {
    const rows = (await sql`SELECT to_char(doc_date, 'YYYY-MM') AS p, count(*)::int AS n FROM acc_journals WHERE company = ${c} GROUP BY 1 ORDER BY 1`) as { p: string; n: number }[];
    const lk = (await sql`SELECT period, locked, locked_by, to_char(locked_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS at FROM acc_periods WHERE company = ${c}`) as { period: string; locked: boolean; locked_by: string | null; at: string | null }[];
    const list = new Set([...rows.map((r) => r.p), today.slice(0, 7)]);
    const closedYears = new Set(((await sql`SELECT src_id FROM acc_journals WHERE company = ${c} AND src = 'close' AND reversed_by IS NULL`) as { src_id: string }[]).map((r) => r.src_id.slice(c.length + 1)));
    const out = [];
    for (const per of [...list].sort().reverse()) {
      const b = await balances(c, lastDayOf(per), `${per}-01`);
      const dr = r2(Object.values(b).reduce((n, v) => n + v.dr, 0)), cr = r2(Object.values(b).reduce((n, v) => n + v.cr, 0));
      const l = lk.find((x) => x.period === per);
      const [dep] = (await sql`SELECT count(*)::int AS n FROM acc_journals WHERE company = ${c} AND src = 'dep' AND src_id = ${`${c}:${per}`} AND reversed_by IS NULL`) as { n: number }[];
      const [bank] = (await sql`SELECT count(*) FILTER (WHERE line_id IS NULL)::int AS n, count(*)::int AS total FROM acc_bank_lines WHERE company = ${c} AND to_char(stmt_date, 'YYYY-MM') = ${per}`) as { n: number; total: number }[];
      const [reqs] = (await sql`SELECT count(*)::int AS n FROM acc_requests WHERE company = ${c} AND status IN ('รออนุมัติ','อนุมัติแล้ว') AND to_char(req_date, 'YYYY-MM') = ${per}`) as { n: number }[];
      const [assets] = (await sql`SELECT count(*)::int AS n FROM acc_assets WHERE company = ${c} AND status = 'ใช้งาน' AND acquire_date <= ${lastDayOf(per)}`) as { n: number }[];
      out.push({ period: per, n: rows.find((r) => r.p === per)?.n ?? 0, dr, cr, locked: !!l?.locked, by: l?.locked_by ?? null, at: l?.at ?? null, dep: dep.n > 0, needDep: assets.n > 0, bankOpen: bank.n, bankAll: bank.total, reqOpen: reqs.n, yearClosed: closedYears.has(per.slice(0, 4)) });
    }
    return NextResponse.json({ rows: out });
  }
  return bad("ไม่รู้จักคำสั่ง");
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!can(me, "app.account")) return forbidden("บัญชีนี้ไม่มีสิทธิ์ใช้แอปบัญชี");
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const op = str(b.op, 30), c = comp(b.c);
  // ผู้บริหารที่เปิด ดูในฐานะสาขา ค้างไว้ใน KIN Care ยังเป็นผู้บริหารในแอปบัญชี (บัญชีเป็นระดับบริษัท)
  const boss = (me.viewAs ?? me.role) === "Global Admin";
  const log = (action: string, summary: string, recordId?: string | null, d?: { before: unknown; after: unknown }) => audit(req, me, [{ area: "account", action, recordId: recordId ?? null, summary: `[${c ?? "-"}] ${summary}`, before: d?.before, after: d?.after }]);
  /** แก้เอกสารหน้าบ้าน: บันทึกประวัติ แล้วดึงกลับไปลงบัญชีทันที */
  const front = async (r: FrontResult) => {
    if ("error" in r) return bad(r.error, r.status);
    await audit(req, me, [r.log]);
    const y = await syncKinCare(me.name, c ?? undefined);
    return NextResponse.json({ ok: true, note: r.note ?? "", warn: y.errors.join(" · ") });
  };
  try {
    if (op === "sync") {
      const r = await syncKinCare(me.name, c ?? undefined);
      const n = r.inv + r.pay + r.cn + r.refund + r.reversed;
      if (n) await log("sync", `ดึงจาก KIN Care: ใบแจ้งหนี้ ${r.inv} · รับชำระ ${r.pay} · ใบลดหนี้ ${r.cn} · คืนเงิน ${r.refund} · กลับรายการ ${r.reversed}`);
      return NextResponse.json({ ok: true, ...r });
    }
    if (!c) return bad("กรุณาเลือกบริษัท");
    await ensureCompany(c);

    if (op === "account_save") {
      const code = str(b.code, 10), name = str(b.name, 120), type = str(b.type, 1) as AccType, active = b.active !== false, note = str(b.note, 200) || null;
      if (!/^\d{4,6}$/.test(code)) return bad("รหัสบัญชีต้องเป็นตัวเลข 4–6 หลัก");
      if (!name) return bad("กรุณาใส่ชื่อบัญชี");
      if (!["A", "L", "Q", "R", "X"].includes(type)) return bad("เลือกหมวดบัญชี");
      const [old] = (await sql`SELECT name, type, active, note FROM acc_accounts WHERE company = ${c} AND code = ${code}`) as { name: string; type: string; active: boolean; note: string | null }[];
      if (b.isNew && old) return bad(`รหัส ${code} มีอยู่แล้ว`);
      if (old && old.type !== type) {
        const [u] = (await sql`SELECT count(*)::int AS n FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id WHERE j.company = ${c} AND l.account = ${code}`) as { n: number }[];
        if (u.n) return bad("บัญชีนี้มีรายการแล้ว เปลี่ยนหมวดไม่ได้ (สร้างบัญชีใหม่แทน)");
      }
      if (!active) {
        const R = await rulesOf(c);
        const used = [...Object.entries(R).filter(([, v]) => v === code).map(([k]) => k), ...Object.entries(R.rev).filter(([, v]) => v === code).map(([k]) => `รายได้ ${k}`), ...Object.entries(R.payMap).filter(([, v]) => v === code).map(([k]) => k)];
        if (used.length) return bad(`บัญชีนี้ใช้อยู่ในกฎการลงบัญชี (${used.join(", ")}) เปลี่ยนกฎที่เมนู 1.4 ก่อนปิดใช้`);
      }
      await sql`INSERT INTO acc_accounts (company, code, name, type, active, note, updated_by) VALUES (${c}, ${code}, ${name}, ${type}, ${active}, ${note}, ${me.name})
        ON CONFLICT (company, code) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type, active = EXCLUDED.active, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now()`;
      await log(old ? "update" : "create", `ผังบัญชี ${code} ${name}${old && old.name !== name ? ` (เดิม ${old.name})` : ""}${!active ? " · ปิดใช้" : ""}`, code, old ? changed(old, { name, type, active, note }) : undefined);
      return NextResponse.json({ ok: true });
    }
    if (op === "rules_save") {
      const next = mergeRules(b.rules as Partial<Rules>);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(next.startDate)) return bad("วันที่เริ่มลงบัญชีไม่ถูกต้อง");
      const accs = (await accountsOf(c)).filter((a) => a.active).map((a) => a.code);
      const codes = [...Object.entries(next).filter(([k, v]) => typeof v === "string" && k !== "startDate").map(([, v]) => v as string), ...Object.values(next.rev), ...Object.values(next.payMap)].filter(Boolean);
      const miss = [...new Set(codes.filter((x) => !accs.includes(x)))];
      if (miss.length) return bad(`บัญชี ${miss.join(", ")} ไม่มีในผังบัญชีหรือปิดใช้อยู่`);
      const d = changed((await rulesOf(c)) as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>);
      await sql`INSERT INTO acc_settings (company, key, value, updated_by) VALUES (${c}, 'rules', ${JSON.stringify(next)}, ${me.name})
        ON CONFLICT (company, key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`;
      if (d.n) await log("update", `แก้กฎการลงบัญชีอัตโนมัติ ${d.n} ช่อง`, null, d);
      return NextResponse.json({ ok: true });
    }
    if (op === "profile_save") {
      const src = (b.profile ?? {}) as Record<string, unknown>;
      const pf = Object.fromEntries(Object.keys(EMPTY_PROFILE).map((k) => [k, str(src[k], 160)])) as unknown as Profile;
      pf.taxId = pf.taxId.replace(/\D/g, ""); pf.branchNo = (pf.branchNo.replace(/\D/g, "") || "0").padStart(5, "0").slice(-5); pf.vatMode = pf.vatMode === "joint" || pf.vatMode === "separate" ? pf.vatMode : "";
      if (!pf.name) return bad("กรุณาใส่ชื่อบริษัท");
      if (!validTaxId(pf.taxId)) return bad("เลขผู้เสียภาษี 13 หลักไม่ถูกต้อง");
      if (pf.zip && !/^\d{5}$/.test(pf.zip)) return bad("รหัสไปรษณีย์ต้องมี 5 หลัก");
      const was = await profileOf(c), d = changed(was.saved ? (was.profile as unknown as Record<string, unknown>) : {}, pf as unknown as Record<string, unknown>);
      await sql`INSERT INTO acc_settings (company, key, value, updated_by) VALUES (${c}, 'profile', ${JSON.stringify(pf)}, ${me.name})
        ON CONFLICT (company, key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`;
      if (d.n || !was.saved) await log(was.saved ? "update" : "create", `ข้อมูลบริษัทสำหรับแบบภาษี ${d.n} ช่อง`, null, d);
      return NextResponse.json({ ok: true });
    }
    if (op === "period_lock") {
      const period = str(b.period, 7), locked = !!b.locked, why = str(b.reason, 200);
      if (!/^\d{4}-\d{2}$/.test(period)) return bad("งวดไม่ถูกต้อง");
      // เดือนที่ยังไม่จบต้องเปิดไว้: เอกสาร KIN Care ของงวดที่ปิดแล้วจะมาลงที่เดือนนี้
      if (locked && period >= todayTh().slice(0, 7)) return bad("ปิดได้เมื่อจบเดือนแล้วเท่านั้น");
      if (!locked && !why) return bad("กรุณาใส่เหตุผลที่เปิดงวด");
      if (!locked && !boss) return forbidden("เปิดงวดที่ปิดแล้วได้เฉพาะผู้บริหาร");
      if (!locked) {
        const cl = await closedOf(c, Number(period.slice(0, 4)));
        if (cl) return bad(`ปี ${Number(period.slice(0, 4)) + 543} ปิดบัญชีสิ้นปีแล้ว (${cl.no}) ยกเลิกการปิดบัญชีปีนั้นก่อน (ท้ายหน้านี้) แล้วจึงเปิดงวด`);
      }
      if (locked) {
        const bl = await balances(c, lastDayOf(period));
        const d = Object.values(bl).reduce((n, v) => n + v.dr, 0), cr = Object.values(bl).reduce((n, v) => n + v.cr, 0);
        if (Math.abs(d - cr) > 0.01) return bad("งบทดลองไม่สมดุล ปิดงวดไม่ได้");
      }
      await sql`INSERT INTO acc_periods (company, period, locked, locked_by, locked_at) VALUES (${c}, ${period}, ${locked}, ${me.name}, now())
        ON CONFLICT (company, period) DO UPDATE SET locked = EXCLUDED.locked, locked_by = EXCLUDED.locked_by, locked_at = now()`;
      await log("update", `${locked ? "ปิด" : "เปิด"}งวด ${periodTh(period)} (${period})${why ? ` · ${why}` : ""}`, period);
      return NextResponse.json({ ok: true });
    }
    if (op === "year_close") {
      const y = Math.floor(Number(b.year));
      if (!(y >= 2000 && y <= 2200)) return bad("ปีไม่ถูกต้อง");
      const st = await yearCloseState(c, y);
      if (st.closed) return bad(`ปี ${y + 543} ปิดบัญชีไปแล้ว (${st.closed.no})`, 409);
      const fail = st.checks.filter((k) => k.must && !k.ok);
      if (fail.length) return bad(`ยังปิดบัญชีไม่ได้: ${fail.map((k) => `${k.label} (${k.value})`).join(" · ")}`);
      if (!st.lines.length) return bad("ปีนี้ไม่มียอดรายได้หรือค่าใช้จ่าย ไม่ต้องปิดบัญชี");
      // ล็อกทั้ง 12 เดือน: เอกสาร KIN Care ของปีนี้ที่เข้ามาทีหลังจะลงในเดือนปัจจุบันแทน
      for (const m of yearMonths(y)) await sql`INSERT INTO acc_periods (company, period, locked, locked_by, locked_at) VALUES (${c}, ${m}, true, ${me.name}, now())
        ON CONFLICT (company, period) DO UPDATE SET locked = true, locked_by = EXCLUDED.locked_by, locked_at = now() WHERE NOT acc_periods.locked`;
      const amt = Math.abs(st.profit).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const r = await postJournal({ company: c, date: `${y}-12-31`, src: "close", srcId: closeKey(c, y), ref: `ปิดบัญชีปี ${y + 543}`, by: me.name, allowLocked: true, meta: { year: y, rev: st.rev, exp: st.exp, profit: st.profit },
        descr: `ปิดบัญชีสิ้นปี ${y + 543} · ${st.profit >= 0 ? "กำไร" : "ขาดทุน"}สุทธิ ${amt} บาท โอนเข้า ${st.retained}`, lines: st.lines.map((l) => ({ account: l.account, dr: l.dr, cr: l.cr })) });
      if (!r) return bad(`ปี ${y + 543} ปิดบัญชีไปแล้ว`, 409);
      await log("create", `ปิดบัญชีสิ้นปี ${y + 543} · ${r.no} · รายได้ ${st.rev.toFixed(2)} ค่าใช้จ่าย ${st.exp.toFixed(2)} ${st.profit >= 0 ? "กำไร" : "ขาดทุน"} ${amt} บาท เข้า ${st.retained} · ล็อกงวดทั้งปี`, r.id);
      return NextResponse.json({ ok: true, ...r });
    }
    if (op === "year_reopen") {
      if (!boss) return forbidden("ยกเลิกการปิดบัญชีสิ้นปีได้เฉพาะผู้บริหาร");
      const y = Math.floor(Number(b.year)), why = str(b.reason, 200);
      if (!(y >= 2000 && y <= 2200)) return bad("ปีไม่ถูกต้อง");
      if (!why) return bad("กรุณาใส่เหตุผลที่ยกเลิกการปิดบัญชี");
      const cl = await closedOf(c, y);
      if (!cl) return bad(`ปี ${y + 543} ยังไม่ได้ปิดบัญชี`);
      if (await closedOf(c, y + 1)) return bad(`ปี ${y + 544} ปิดบัญชีแล้ว ยกเลิกปีนั้นก่อน`);
      // กลับรายการวันที่ 31 ธ.ค. เดิม งวดยังปิดอยู่ เปิดเฉพาะเดือนที่ต้องแก้เอง
      const r = await reverseJournal(cl.id, me.name, `ยกเลิกการปิดบัญชีสิ้นปี · ${why}`, true, `${y}-12-31`, true);
      await log("update", `ยกเลิกการปิดบัญชีสิ้นปี ${y + 543} (${cl.no}) · ${why}`, cl.id);
      return NextResponse.json({ ok: true, ...r });
    }
    if (op === "jv") {
      const date = str(b.date, 10), descr = str(b.descr, 200), lines = Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]) : [];
      if (!isDate(date)) return bad("กรุณาเลือกวันที่");
      if (!descr) return bad("กรุณาใส่คำอธิบาย");
      const ls = lines.map((l) => ({ account: str(l.account, 10), dr: num(l.dr), cr: num(l.cr), memo: str(l.memo, 120) || undefined })).filter((l) => l.dr || l.cr);
      if (ls.length < 2) return bad("ต้องมีอย่างน้อย 2 บรรทัด");
      if (ls.some((l) => l.dr && l.cr)) return bad("บรรทัดเดียวใส่ได้ทั้งเดบิตหรือเครดิตอย่างใดอย่างหนึ่ง");
      const src = b.kind === "open" ? "open" : "jv";
      const r = await postJournal({ company: c, date, branch: str(b.branch, 80) || null, src, ref: str(b.ref, 40) || null, descr, lines: ls, by: me.name, strictDate: true });
      await log("create", `${src === "open" ? "ยอดยกมา" : "รายการปรับปรุง"} ${r?.no ?? ""} · ${descr}`, r?.id);
      return NextResponse.json({ ok: true, ...r });
    }
    if (op === "reverse") {
      const id = str(b.id, 60), reason = str(b.reason, 200);
      if (!reason) return bad("กรุณาใส่เหตุผลที่กลับรายการ");
      const [j] = (await sql`SELECT src, no, doc_date::text AS date FROM acc_journals WHERE id = ${id} AND company = ${c}`) as { src: string; no: string; date: string }[];
      if (!j) return bad("ไม่พบรายการ", 404);
      if (!["jv", "open", "dep", "bank", "card"].includes(j.src)) return bad("รายการนี้มาจากเอกสาร ยกเลิกที่เอกสารต้นทาง (ใบตั้งหนี้ คำขอเบิก หรือ KIN Care)");
      // เงินบัตร: กลับวันเดิม ภาษีซื้อของเดือนนั้นจึงตรงกับรายงาน (งวดปิดแล้วต้องเปิดงวดก่อน)
      const r = j.src === "card" ? await reverseJournal(id, me.name, reason, true, j.date) : await reverseJournal(id, me.name, reason, true);
      if (j.src === "bank" || j.src === "card") await sql`UPDATE acc_bank_lines SET line_id = NULL WHERE line_id IN (SELECT id FROM acc_lines WHERE journal_id = ${id})`;
      await log("update", `กลับรายการ ${j.no} · ${reason}`, id);
      return NextResponse.json({ ok: true, ...r });
    }

    /* ---- ผู้ขาย / ตั้งหนี้ / จ่าย ---- */
    if (op === "vendor_save") {
      const id = str(b.id, 60) || uid(), name = str(b.name, 160);
      if (!name) return bad("กรุณาใส่ชื่อผู้ขาย");
      const vtype = b.vtype === "บุคคลธรรมดา" ? "บุคคลธรรมดา" : "นิติบุคคล", taxId = str(b.tax_id, 20).replace(/\D/g, "");
      if (taxId && taxId.length !== 13) return bad("เลขผู้เสียภาษีต้องมี 13 หลัก");
      const COLS = ["name", "vtype", "tax_id", "tax_branch", "address", "phone", "bank_info", "account", "wht_rate", "credit_days", "active"], vend = async () => Object.fromEntries(Object.entries(((await sql`SELECT *, wht_rate::float FROM acc_vendors WHERE id = ${id} AND company = ${c}`)[0] ?? {}) as Record<string, unknown>).filter(([k]) => COLS.includes(k)));
      const was = await vend();
      await sql`INSERT INTO acc_vendors (id, company, name, vtype, tax_id, tax_branch, address, phone, bank_info, account, wht_rate, credit_days, active)
        VALUES (${id}, ${c}, ${name}, ${vtype}, ${taxId || null}, ${str(b.tax_branch, 40) || null}, ${str(b.address, 300) || null}, ${str(b.phone, 40) || null}, ${str(b.bank_info, 120) || null}, ${str(b.account, 10) || null}, ${num(b.wht_rate)}, ${Math.max(0, Math.floor(Number(b.credit_days) || 0))}, ${b.active !== false})
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, vtype = EXCLUDED.vtype, tax_id = EXCLUDED.tax_id, tax_branch = EXCLUDED.tax_branch, address = EXCLUDED.address, phone = EXCLUDED.phone, bank_info = EXCLUDED.bank_info, account = EXCLUDED.account, wht_rate = EXCLUDED.wht_rate, credit_days = EXCLUDED.credit_days, active = EXCLUDED.active`;
      await log(b.id ? "update" : "create", `ผู้ขาย ${name}`, id, changed(was, await vend()));
      return NextResponse.json({ ok: true, id });
    }
    if (op === "bill_save") {
      const date = str(b.date, 10), due = str(b.due, 10), vendorId = str(b.vendor_id, 60);
      if (!isDate(date) || !isDate(due)) return bad("กรุณาใส่วันที่เอกสารและกำหนดจ่าย");
      const [v] = (await sql`SELECT * FROM acc_vendors WHERE id = ${vendorId} AND company = ${c}`) as { id: string; name: string; vtype: string }[];
      if (!v) return bad("กรุณาเลือกผู้ขาย (เพิ่มผู้ขายที่เมนู 3.1)");
      const lines = (Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]) : []).map((l) => ({ desc: str(l.desc, 160), account: str(l.account, 10), amount: num(l.amount) })).filter((l) => l.amount > 0);
      if (!lines.length || lines.some((l) => !l.desc || !l.account)) return bad("ใส่รายการ บัญชี และจำนวนเงินให้ครบ");
      const vatRate = num(b.vat_rate), whtRate = num(b.wht_rate);
      const sub = r2(lines.reduce((n, l) => n + l.amount, 0)), vat = r2((sub * vatRate) / 100), total = r2(sub + vat), wht = r2((sub * whtRate) / 100);
      const R = await rulesOf(c), id = uid(), no = await nextNo("acc_bills", c, "BL", date), branch = str(b.branch, 80) || null;
      const by = new Map<string, number>(); lines.forEach((l) => by.set(l.account, r2((by.get(l.account) ?? 0) + l.amount)));
      const j = await postJournal({ company: c, date, branch, src: "bill", srcId: id, ref: no, descr: `ตั้งหนี้ ${v.name} · ${lines[0].desc}${lines.length > 1 ? ` และอีก ${lines.length - 1} รายการ` : ""}`, by: me.name, strictDate: true,
        lines: [...[...by].map(([account, amt]) => ({ account, dr: amt })), { account: R.vatIn, dr: vat, memo: vat ? `ใบกำกับ ${str(b.ref, 40)}` : undefined }, { account: R.ap, cr: total, memo: v.name }] });
      await sql`INSERT INTO acc_bills (id, company, branch_name, no, doc_date, due_date, vendor_id, vendor_name, vtype, ref, lines, vat_rate, sub, vat, total, wht_rate, wht, note, created_by)
        VALUES (${id}, ${c}, ${branch}, ${no}, ${date}, ${due}, ${v.id}, ${v.name}, ${v.vtype}, ${str(b.ref, 40) || null}, ${JSON.stringify(lines)}, ${vatRate}, ${sub}, ${vat}, ${total}, ${whtRate}, ${wht}, ${str(b.note, 200) || null}, ${me.name})`;
      await log("create", `ตั้งหนี้ ${no} ${v.name} ${total.toFixed(2)} บาท · ${j?.no ?? ""}`, id);
      return NextResponse.json({ ok: true, no, jno: j?.no });
    }
    if (op === "bill_pay") {
      const id = str(b.id, 60), date = str(b.date, 10), account = str(b.account, 10);
      if (!isDate(date)) return bad("กรุณาเลือกวันที่จ่าย");
      const [bill] = (await sql`SELECT *, total::float, wht::float, wht_rate::float FROM acc_bills WHERE id = ${id} AND company = ${c}`) as Record<string, unknown>[];
      if (!bill) return bad("ไม่พบใบตั้งหนี้", 404);
      if (bill.status !== "ค้างจ่าย") return bad(`ใบนี้สถานะ ${bill.status}`, 409);
      const R = await rulesOf(c), total = Number(bill.total), wht = Number(bill.wht);
      const pv = `PV${ym(date)}-${String(bill.no).slice(-4)}`;
      const j = await postJournal({ company: c, date, branch: bill.branch_name as string | null, src: "billpay", srcId: id, ref: pv, descr: `จ่ายชำระ ${bill.no} · ${bill.vendor_name}`, by: me.name, strictDate: true,
        lines: [{ account: R.ap, dr: total }, { account, cr: r2(total - wht) }, { account: R.whtPay, cr: wht, memo: wht ? `${bill.vtype === "บุคคลธรรมดา" ? "ภ.ง.ด.3" : "ภ.ง.ด.53"} ${bill.wht_rate}%` : undefined }] });
      await sql`UPDATE acc_bills SET status = 'จ่ายแล้ว', pay_date = ${date}, pay_account = ${account}, pv_no = ${pv} WHERE id = ${id}`;
      await log("update", `จ่ายชำระ ${bill.no} ${bill.vendor_name} ${(total - wht).toFixed(2)} บาท${wht ? ` · หัก ณ ที่จ่าย ${wht.toFixed(2)}` : ""} · ${j?.no ?? ""}`, id);
      return NextResponse.json({ ok: true, jno: j?.no });
    }
    if (op === "bill_void") {
      const id = str(b.id, 60), reason = str(b.reason, 200);
      if (!reason) return bad("กรุณาใส่เหตุผล");
      const [bill] = (await sql`SELECT no, status FROM acc_bills WHERE id = ${id} AND company = ${c}`) as { no: string; status: string }[];
      if (!bill) return bad("ไม่พบใบตั้งหนี้", 404);
      if (bill.status !== "ค้างจ่าย") return bad("ยกเลิกได้เฉพาะใบที่ยังไม่จ่าย", 409);
      const [j] = (await sql`SELECT id FROM acc_journals WHERE src = 'bill' AND src_id = ${id} AND reversed_by IS NULL`) as { id: string }[];
      if (j) await reverseJournal(j.id, me.name, `ยกเลิกใบตั้งหนี้ ${bill.no}: ${reason}`, true);
      await sql`UPDATE acc_bills SET status = 'ยกเลิก', note = coalesce(note || ' · ', '') || ${`ยกเลิก: ${reason}`} WHERE id = ${id}`;
      await log("update", `ยกเลิกใบตั้งหนี้ ${bill.no} · ${reason}`, id);
      return NextResponse.json({ ok: true });
    }

    /* ---- ขอเบิก ---- */
    if (op === "req_save") {
      const date = str(b.date, 10) || todayTh(), descr = str(b.descr, 200), account = str(b.account, 10), amount = num(b.amount), byName = str(b.by_name, 80) || me.name;
      if (!descr || !account || !(amount > 0)) return bad("ใส่รายการ บัญชีค่าใช้จ่าย และจำนวนเงิน");
      const id = uid(), no = await nextNo("acc_requests", c, "RQ", date);
      await sql`INSERT INTO acc_requests (id, company, branch_name, no, req_date, by_name, descr, account, amount, created_by) VALUES (${id}, ${c}, ${str(b.branch, 80) || null}, ${no}, ${date}, ${byName}, ${descr}, ${account}, ${amount}, ${me.name})`;
      await log("create", `คำขอเบิก ${no} ${descr} ${amount.toFixed(2)} บาท`, id);
      return NextResponse.json({ ok: true, no });
    }
    if (op === "req_decide") {
      const id = str(b.id, 60), ok = !!b.ok, reason = str(b.reason, 200);
      const [r] = (await sql`SELECT no, status, amount::float FROM acc_requests WHERE id = ${id} AND company = ${c}`) as { no: string; status: string; amount: number }[];
      if (!r) return bad("ไม่พบคำขอ", 404);
      if (r.status !== "รออนุมัติ") return bad(`คำขอนี้สถานะ ${r.status}`, 409);
      const R = await rulesOf(c);
      if (ok && r.amount > R.approveLimit && !boss) return forbidden(`คำขอเกิน ${R.approveLimit.toLocaleString()} บาท ต้องให้ผู้บริหารอนุมัติ`);
      if (!ok && !reason) return bad("กรุณาใส่เหตุผลที่ไม่อนุมัติ");
      await sql`UPDATE acc_requests SET status = ${ok ? "อนุมัติแล้ว" : "ไม่อนุมัติ"}, approver = ${me.name}, decided_at = now(), reason = ${reason || null} WHERE id = ${id}`;
      await log("update", `${ok ? "อนุมัติ" : "ไม่อนุมัติ"}คำขอเบิก ${r.no}${reason ? ` · ${reason}` : ""}`, id);
      return NextResponse.json({ ok: true });
    }
    if (op === "req_pay") {
      const id = str(b.id, 60), date = str(b.date, 10), account = str(b.account, 10);
      if (!isDate(date)) return bad("กรุณาเลือกวันที่จ่าย");
      const [r] = (await sql`SELECT *, amount::float FROM acc_requests WHERE id = ${id} AND company = ${c}`) as Record<string, unknown>[];
      if (!r) return bad("ไม่พบคำขอ", 404);
      if (r.status !== "อนุมัติแล้ว") return bad("จ่ายได้เฉพาะคำขอที่อนุมัติแล้ว", 409);
      const j = await postJournal({ company: c, date, branch: r.branch_name as string | null, src: "req", srcId: id, ref: String(r.no), descr: `เบิกจ่าย ${r.no} · ${r.descr} (${r.by_name})`, by: me.name, strictDate: true,
        lines: [{ account: String(r.account), dr: Number(r.amount) }, { account, cr: Number(r.amount) }] });
      await sql`UPDATE acc_requests SET status = 'จ่ายแล้ว', pay_date = ${date}, pay_account = ${account} WHERE id = ${id}`;
      await log("update", `จ่ายคำขอเบิก ${r.no} ${Number(r.amount).toFixed(2)} บาท · ${j?.no ?? ""}`, id);
      return NextResponse.json({ ok: true, jno: j?.no });
    }

    /* ---- ทรัพย์สิน ---- */
    if (op === "asset_save") {
      const id = str(b.id, 60) || uid(), code = str(b.code, 30), name = str(b.name, 160), date = str(b.date, 10), cost = num(b.cost), life = Math.floor(Number(b.life_months) || 0);
      if (!code || !name || !isDate(date) || !(cost > 0) || !(life > 0)) return bad("ใส่รหัส ชื่อ วันที่ได้มา ราคาทุน และอายุการใช้งาน");
      const COLS = ["code", "name", "branch_name", "acquire_date", "cost", "salvage", "life_months", "account", "status"], asset = async () => Object.fromEntries(Object.entries(((await sql`SELECT *, acquire_date::text, cost::float, salvage::float FROM acc_assets WHERE id = ${id} AND company = ${c}`)[0] ?? {}) as Record<string, unknown>).filter(([k]) => COLS.includes(k)));
      const was = await asset();
      await sql`INSERT INTO acc_assets (id, company, code, name, branch_name, acquire_date, cost, salvage, life_months, account, status, created_by)
        VALUES (${id}, ${c}, ${code}, ${name}, ${str(b.branch, 80) || null}, ${date}, ${cost}, ${num(b.salvage ?? 1)}, ${life}, ${str(b.account, 10) || "1210"}, ${b.status === "ตัดจำหน่าย" ? "ตัดจำหน่าย" : "ใช้งาน"}, ${me.name})
        ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, name = EXCLUDED.name, branch_name = EXCLUDED.branch_name, acquire_date = EXCLUDED.acquire_date, cost = EXCLUDED.cost, salvage = EXCLUDED.salvage, life_months = EXCLUDED.life_months, account = EXCLUDED.account, status = EXCLUDED.status`;
      await log(b.id ? "update" : "create", `ทรัพย์สิน ${code} ${name} ${cost.toFixed(2)} บาท`, id, changed(was, await asset()));
      return NextResponse.json({ ok: true });
    }
    if (op === "dep_run") {
      const period = str(b.period, 7);
      if (!/^\d{4}-\d{2}$/.test(period)) return bad("งวดไม่ถูกต้อง");
      const end = lastDayOf(period), R = await rulesOf(c);
      const assets = (await sql`SELECT id, code, name, cost::float, salvage::float, life_months, acquire_date::text AS d FROM acc_assets WHERE company = ${c} AND status = 'ใช้งาน' AND acquire_date <= ${end}`) as { id: string; code: string; name: string; cost: number; salvage: number; life_months: number; d: string }[];
      const runs = (await sql`SELECT meta FROM acc_journals WHERE company = ${c} AND src = 'dep' AND reversed_by IS NULL`) as { meta: Record<string, number> }[];
      const meta: Record<string, number> = {};
      for (const a of assets) {
        const done = r2(runs.reduce((n, r) => n + (Number(r.meta?.[a.id]) || 0), 0)), left = r2(a.cost - a.salvage - done);
        const m = r2(Math.min(left, (a.cost - a.salvage) / a.life_months));
        if (m > 0) meta[a.id] = m;
      }
      const total = r2(Object.values(meta).reduce((n, v) => n + v, 0));
      if (!total) return bad("ไม่มีทรัพย์สินที่ต้องคิดค่าเสื่อมราคาในงวดนี้");
      const j = await postJournal({ company: c, date: end, src: "dep", srcId: `${c}:${period}`, ref: `DEP-${period}`, descr: `ค่าเสื่อมราคา ${period} (${Object.keys(meta).length} รายการ)`, by: me.name, strictDate: true, meta,
        lines: [{ account: R.depExp, dr: total }, { account: R.accDep, cr: total }] });
      if (!j) return bad("คิดค่าเสื่อมราคางวดนี้ไปแล้ว", 409);
      await log("create", `ค่าเสื่อมราคา ${period} ${total.toFixed(2)} บาท · ${j.no}`, j.id);
      return NextResponse.json({ ok: true, jno: j.no, total });
    }

    /* ---- ธนาคาร ---- */
    if (op === "bank_import") {
      const account = str(b.account, 10), text = typeof b.text === "string" ? b.text.slice(0, 50000) : "";
      const rows = text.split(/\r?\n/).map((l) => l.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.replace(/^"|"$/g, "").trim())).filter((x) => x.length >= 3);
      const parsed: { date: string; descr: string; amount: number }[] = [];
      for (const r of rows) {
        const dm = r[0].match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/), iso = r[0].match(/^\d{4}-\d{2}-\d{2}$/);
        let date = iso ? r[0] : dm ? `${Number(dm[3]) > 2400 ? Number(dm[3]) - 543 : dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}` : "";
        if (!isDate(date)) continue;
        const amount = r2(Number(r[r.length - 1].replace(/,/g, "")));
        if (!amount) continue;
        date = date.slice(0, 10); parsed.push({ date, descr: r.slice(1, -1).join(" ").slice(0, 200), amount });
      }
      if (!parsed.length) return bad("อ่านรายการไม่ได้ · รูปแบบแต่ละบรรทัด: วันที่, รายการ, จำนวนเงิน (เงินออกใส่ลบ)");
      for (const x of parsed) await sql`INSERT INTO acc_bank_lines (id, company, account, stmt_date, descr, amount, created_by) VALUES (${uid()}, ${c}, ${account}, ${x.date}, ${x.descr}, ${x.amount}, ${me.name})`;
      const m = await autoMatch(c, account);
      await log("create", `นำเข้ารายการธนาคาร ${account} ${parsed.length} รายการ · จับคู่อัตโนมัติ ${m}`);
      return NextResponse.json({ ok: true, n: parsed.length, matched: m });
    }
    if (op === "bank_match") {
      const account = str(b.account, 10), lineId = str(b.line_id, 60), id = str(b.id, 60);
      if (id && lineId) {
        const [x] = (await sql`UPDATE acc_bank_lines SET line_id = ${lineId} WHERE id = ${id} AND company = ${c} AND line_id IS NULL RETURNING descr, amount::float`) as { descr: string | null; amount: number }[];
        if (x) await log("update", `จับคู่ statement ${x.descr ?? ""} ${x.amount.toFixed(2)}`, id);
        return NextResponse.json({ ok: true });
      }
      const matched = await autoMatch(c, account);
      if (matched) await log("update", `จับคู่ statement อัตโนมัติ ${account} · ${matched} รายการ`);
      return NextResponse.json({ ok: true, matched });
    }
    if (op === "bank_unmatch") {
      const [x] = (await sql`UPDATE acc_bank_lines SET line_id = NULL WHERE id = ${str(b.id, 60)} AND company = ${c} AND line_id IS NOT NULL RETURNING descr, amount::float`) as { descr: string | null; amount: number }[];
      if (x) await log("update", `ยกเลิกจับคู่ statement ${x.descr ?? ""} ${x.amount.toFixed(2)}`, str(b.id, 60));
      return NextResponse.json({ ok: true });
    }
    if (op === "bank_post") {
      const id = str(b.id, 60), contra = str(b.contra, 10);
      const [x] = (await sql`SELECT *, stmt_date::text AS d, amount::float FROM acc_bank_lines WHERE id = ${id} AND company = ${c}`) as Record<string, unknown>[];
      if (!x) return bad("ไม่พบรายการ", 404);
      if (x.line_id) return bad("รายการนี้จับคู่แล้ว", 409);
      const amt = Number(x.amount), acc = String(x.account);
      const j = await postJournal({ company: c, date: String(x.d), src: "bank", ref: "STATEMENT", descr: String(x.descr || "รายการจากธนาคาร"), by: me.name, strictDate: true,
        lines: amt < 0 ? [{ account: contra, dr: -amt }, { account: acc, cr: -amt }] : [{ account: acc, dr: amt }, { account: contra, cr: amt }] });
      if (j) { const [l] = (await sql`SELECT id FROM acc_lines WHERE journal_id = ${j.id} AND account = ${acc} LIMIT 1`) as { id: string }[]; await sql`UPDATE acc_bank_lines SET line_id = ${l.id} WHERE id = ${id}`; }
      await log("create", `ลงรายการจากธนาคาร ${x.descr} ${amt.toFixed(2)} · ${j?.no ?? ""}`, j?.id);
      return NextResponse.json({ ok: true, jno: j?.no });
    }
    if (op === "bank_del") {
      const [x] = (await sql`DELETE FROM acc_bank_lines WHERE id = ${str(b.id, 60)} AND company = ${c} AND line_id IS NULL RETURNING descr, amount::float, stmt_date::text AS d`) as { descr: string | null; amount: number; d: string }[];
      if (x) await log("delete", `ลบรายการ statement ${x.d} ${x.descr ?? ""} ${x.amount.toFixed(2)}`, str(b.id, 60));
      return NextResponse.json({ ok: true });
    }

    if (op === "card_save") {
      const r = await cardSave(c, await companyBranches(c), b, me.name);
      if ("error" in r) return bad(r.error, r.status);
      await log("create", r.text, r.id);
      return NextResponse.json({ ok: true, id: r.id, no: r.no });
    }

    /* ---- แก้เอกสาร KIN Care จากแอปบัญชี (lib/accountFront) ---- */
    if (op === "front_payer") return front(await editPayer(await companyBranches(c), b));
    if (op === "front_channel") return front(await editChannel(c, await companyBranches(c), b, me.name));
    if (op === "front_void") {
      if (!can(me, "invoices.void")) return forbidden("ยกเลิกใบได้เฉพาะผู้มีสิทธิ์ยกเลิกใบแจ้งหนี้ / ใบเสร็จ");
      return front(await voidInvoice(await companyBranches(c), b));
    }
    return bad("ไม่รู้จักคำสั่ง");
  } catch (e) {
    return bad((e as Error).message || "บันทึกไม่สำเร็จ", 400);
  }
}

/** จับคู่รายการธนาคารกับรายการในบัญชีอัตโนมัติ: จำนวนเงินเท่ากัน วันที่ห่างไม่เกิน 5 วัน ยังไม่ถูกจับคู่ */
async function autoMatch(c: string, account: string) {
  const stmt = (await sql`SELECT id, stmt_date::text AS d, amount::float FROM acc_bank_lines WHERE company = ${c} AND account = ${account} AND line_id IS NULL ORDER BY stmt_date`) as { id: string; d: string; amount: number }[];
  if (!stmt.length) return 0;
  const book = (await sql`SELECT l.id, j.doc_date::text AS d, (l.dr - l.cr)::float AS amount FROM acc_lines l JOIN acc_journals j ON j.id = l.journal_id
    WHERE j.company = ${c} AND l.account = ${account} AND NOT EXISTS (SELECT 1 FROM acc_bank_lines b WHERE b.line_id = l.id)`) as { id: string; d: string; amount: number }[];
  let n = 0;
  for (const s of stmt) {
    const m = book.filter((x) => Math.abs(x.amount - s.amount) < 0.005 && Math.abs(daysBetween(x.d, s.d)) <= 5).sort((a, b) => Math.abs(daysBetween(a.d, s.d)) - Math.abs(daysBetween(b.d, s.d)))[0];
    if (!m) continue;
    book.splice(book.indexOf(m), 1);
    await sql`UPDATE acc_bank_lines SET line_id = ${m.id} WHERE id = ${s.id}`; n++;
  }
  return n;
}
