/** ใบแจ้งหนี้ / ใบเสร็จรับเงิน (ชุดข้อมูล "invoices") ใช้ได้ทั้งหน้าเว็บและ server */
import { lineCode, roomByPrice } from "./priceList";

/**
 * discount = ส่วนลดเป็นบาท · pct = ส่วนลดเป็น % ของยอดบรรทัด (ใช้ได้ทั้งสองอย่างพร้อมกัน)
 * บรรทัด credit ที่มี vat = มัดจำที่ออกใบกำกับภาษีไปแล้ว (price รวม VAT) ดู taxedCredit
 * vat = อัตราภาษีมูลค่าเพิ่ม (%) ที่บวกเพิ่มจากยอดหลังส่วนลด · 0 / ไม่มี = ไม่มี VAT · เก็บอัตราไว้ในบรรทัด ใบเก่าไม่เปลี่ยนเมื่อปรับอัตรา
 */
/** code = รหัสจากหน้าราคา (เช่น NS-21-M) เมื่อเลือกจากหน้าราคา · ใช้ดูยอดขายตามหมวด */
export type BillItem = { desc: string; qty: number; price: number; discount: number; pct?: number; vat?: number; credit?: boolean; code?: string };
/** อัตรา VAT เริ่มต้นของใบใหม่ (%) · แก้ได้ในฟอร์มใบแจ้งหนี้และสัญญา */
export const DEFAULT_VAT = 7;
/** อัตรา VAT ค่าห้องของสัญญา (คอลัมน์ room_vat) บวกเพิ่มจากค่าห้อง · ว่าง (สัญญาเก่า) = อัตราเริ่มต้น · 0 = ไม่คิด VAT */
export const contractVat = (r: string[]) => { const v = r[30]; return v === undefined || v === "" || v === "-" ? DEFAULT_VAT : Math.max(0, Number(v) || 0); };
/**
 * ราคารวม VAT → ราคาก่อน VAT (ค่าห้องรายเดือนในใบราคาเป็นราคารวม VAT แล้ว · สัญญาเก็บค่าห้องก่อน VAT)
 *  ปัดสตางค์ให้ ก่อน VAT + VAT (ปัดสตางค์แบบใบแจ้งหนี้) = ราคาเดิมพอดี · rate 0 = ไม่มี VAT คืนราคาเดิม
 */
export function baseOfIncl(price: number, rate: number) {
  if (!(rate > 0) || !(price > 0)) return price;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const b0 = r2((price * 100) / (100 + rate));
  for (const d of [0, 0.01, -0.01, 0.02, -0.02]) { const b = r2(b0 + d); if (r2(b + Math.round(b * rate) / 100) === price) return b; }
  return b0;
}
/** ราคาก่อน VAT → ราคารวม VAT (ปัดสตางค์แบบใบแจ้งหนี้) */
export const inclOf = (base: number, rate: number) => (rate > 0 ? Math.round((base + Math.round(base * rate) / 100) * 100) / 100 : base);
export type Invoice = {
  id: string; no?: string; date: string; who: string; hn: string; payer: string; address: string;
  kind: string; contract: string; items: string; total: number; discount: number; net: number;
  status: string; paid?: number; cash?: number; credit?: number; transfer?: number; paidDate?: string; cashier?: string; note?: string; slip?: boolean;
  /** เลขผู้เสียภาษีของผู้ชำระที่เป็นบริษัท 13 หลัก · payerBranch = "สำนักงานใหญ่" หรือ "สาขาที่ 00001" (ว่าง = บุคคลธรรมดา) */
  payerTaxId?: string; payerBranch?: string;
  /** ใบลดหนี้: เลขที่ใบเดิมที่อ้างอิง (server ใส่ให้) */
  ref?: string;
  /** สาขาของใบ (server ใส่ให้ อ่านอย่างเดียว) · ใช้เลือกบริษัทหัวเอกสารให้ตรงกับเลขที่ใบเสร็จ */
  branch?: string;
  /** หน่วยที่ติ๊กตอนออกใบของลาดพร้าว 71 (001 / 002) · ส่งไปให้ server ออกเลขเท่านั้น ไม่เก็บเป็นช่องในฐานข้อมูล (ดูจากเลขเอกสาร) */
  unit?: string;
};

export const BILL_KINDS = ["มัดจำ / แรกเข้า", "ค่าบริการรายเดือน", "ค่าหัตถการ", "คอร์สกายภาพ", "เวชภัณฑ์และอื่น ๆ", "สรุปค่าใช้จ่ายก่อนกลับบ้าน (D/C)"];
export const UNPAID = "ค้างชำระ", PARTIAL = "ชำระบางส่วน", PAID = "ชำระแล้ว", VOID = "ยกเลิก";
/**
 * ใบลดหนี้ (ออกจาก /api/billing op "credit_note" เท่านั้น) · ลดยอดของใบเดิมที่ออกใบกำกับภาษีไปแล้ว
 *  ลดหนี้แล้ว = หักยอดค้างของใบเดิมครบ · รอคืนเงิน = ใบเดิมชำระไปแล้ว ต้องคืนเงินลูกค้า · คืนเงินแล้ว = บันทึกการคืนเงินแล้ว
 *  ยอดของใบลดหนี้เป็นบวกในฐานข้อมูล · ทุกรายงานต้องนับเป็นลบ (signedNet / lineSign)
 */
export const CN_KIND = "ใบลดหนี้", CN_DONE = "ลดหนี้แล้ว", CN_REFUND = "รอคืนเงิน", CN_REFUNDED = "คืนเงินแล้ว";
export const CN_STATUSES = [CN_DONE, CN_REFUND, CN_REFUNDED];
export const isCN = (x: { kind?: string }) => x.kind === CN_KIND;
/** ยอดสุทธิที่ใช้รวมในรายงาน: ใบลดหนี้เป็นยอดลบ */
export const signedNet = (x: { kind?: string; net: number }) => (isCN(x) ? -x.net : x.net);
/** ตัวคูณยอดบรรทัดในรายงาน: บรรทัดของใบลดหนี้เป็นลบ */
export const lineSign = (x: { kind?: string }) => (isCN(x) ? -1 : 1);
/** ใบที่ระบบออกให้จากสัญญาที่ไม่ได้ระบุยอดล่วงหน้า · ยังรับชำระไม่ได้จนกว่าการเงินกดยืนยันยอด (เป็นค้างชำระ) */
export const DRAFT = "รอตรวจสอบยอด";
/** ยังเก็บเงินไม่ครบ (ยังไม่ได้รับชำระ หรือรับแล้วบางส่วน) */
export const isOpen = (x: { status: string }) => x.status === UNPAID || x.status === PARTIAL;
/** ยอดที่ยังค้างอยู่ */
export const balanceOf = (x: { net: number; paid?: number; kind?: string }) => (x.kind === CN_KIND ? 0 : Math.max(0, Math.round((x.net - (x.paid ?? 0)) * 100) / 100));
/** รายการรับชำระ 1 งวด (จาก /api/billing) */
/** amount = ยอดที่ตัดจากยอดค้าง (เงินที่รับ + ภาษีหัก ณ ที่จ่าย) · wht = ภาษีหัก ณ ที่จ่าย · kind: pay = รับเงิน · credit = ใบลดหนี้หักยอด */
export type Payment = { id: string; n: number; date: string; cash: number; credit: number; transfer: number; amount: number; wht?: number; kind?: string; cashier: string; note: string; slip: string | null; slipAt: string | null; paidBefore: number;
  /** เลขอ้างอิงการโอน */
  transferRef?: string | null;
  /** เงินโอนเข้าบัญชีไหน / รูดบัตรเครื่องไหน (ชื่อ ณ ตอนรับเงิน) */
  transferAccount?: string | null; cardAccount?: string | null;
  /** ส่วนของยอดบัตร (credit) ที่รูดผ่านเครื่อง EDC และเครื่องที่ใช้ */
  edc?: number; edcAccount?: string | null;
  /** เลขที่ใบเสร็จ / ใบกำกับภาษีของงวด (KN<รหัสสาขา>-RC… · มัดจำค่าห้อง KN<รหัสสาขา>-DPRC… · ใบเก่า KN-RC… / KO-RC…) · ว่าง = งวดก่อนเริ่มใช้ ใช้เลขเดิม (lib/receiptNo) */
  receiptNo?: string | null };
/** เลขผู้เสียภาษี 13 หลักถูกต้องตามเลขตรวจสอบ */
export const validTaxId = (v: string) => { const d = v.replace(/\D/g, ""); if (d.length !== 13) return false; let s = 0; for (let i = 0; i < 12; i++) s += Number(d[i]) * (13 - i); return (11 - (s % 11)) % 10 === Number(d[12]); };

export const parseItems = (json: string): BillItem[] => {
  try { const x = JSON.parse(json || "[]"); return Array.isArray(x) ? x.map((i) => ({ desc: String(i.desc ?? ""), qty: Number(i.qty) || 0, price: Number(i.price) || 0, discount: Number(i.discount) || 0, pct: Number(i.pct) || 0, vat: i.vat === true ? DEFAULT_VAT : Number(i.vat) || 0, ...(i.credit ? { credit: true } : {}), ...(typeof i.code === "string" && i.code ? { code: i.code } : {}) })) : []; }
  catch { return []; }
};
export const lineAmount = (i: BillItem) => i.qty * i.price;
/** ส่วนลดของบรรทัดค่าบริการในสัญญา / ใบเสนอราคา (บาท) = % ของยอดบรรทัด + ส่วนลดเป็นบาท (ข้อมูลเดิม) */
export const svcDiscount = (x: { qty: number; price: number; discount?: number; pct?: number }) => Math.round(x.qty * x.price * (Number(x.pct) || 0)) / 100 + (Number(x.discount) || 0);
/** ยอดบรรทัด = จำนวน × ราคาต่อหน่วย − ส่วนลด */
export const svcNet = (x: { qty: number; price: number; discount?: number; pct?: number }) => Math.max(0, x.qty * x.price - svcDiscount(x));
/** ส่วนลดรวมของบรรทัด = บาท + % ของยอดบรรทัด (ปัดเป็นสตางค์) */
export const lineDiscount = (i: BillItem) => Math.round((i.discount + (lineAmount(i) * (i.pct ?? 0)) / 100) * 100) / 100;
/** บรรทัดหักเงินที่รับไว้แล้ว (เช่น มัดจำห้องตอนจอง) · หักหลังรวม VAT ไม่ใช่ส่วนลด */
export const isCredit = (i: BillItem) => !!i.credit;
/** ยอดหักเงินที่รับไว้แล้วของใบ */
export const creditOf = (items: BillItem[]) => r2(items.filter(isCredit).reduce((n, i) => n + lineAmount(i), 0));
/**
 * ยอดของใบ: total = ก่อนส่วนลด · discount = ส่วนลด · grand = หลังส่วนลด + VAT · net = ยอดที่ต้องชำระ (grand − เงินที่รับไว้แล้ว)
 * VAT คิดแบบบวกเพิ่มจากยอดหลังส่วนลดของบรรทัดที่ติ๊ก vat (ปัดเป็นสตางค์) · บรรทัดหักเงินที่รับไว้แล้วไม่นับใน total / ส่วนลด / VAT
 */
export function totals(items: BillItem[]) {
  const sale = items.filter((i) => !isCredit(i));
  const total = sale.reduce((n, i) => n + lineAmount(i), 0);
  const discount = sale.reduce((n, i) => n + lineDiscount(i), 0);
  const grand = r2(total - discount + vatOf(sale).vat);
  return { total, discount, net: Math.max(0, r2(grand - creditOf(items))) };
}
/** ยอดรวมทั้งสิ้นรวม VAT ก่อนหักเงินที่รับไว้แล้ว */
export const grandOf = (items: BillItem[]) => { const sale = items.filter((i) => !isCredit(i)); return r2(sale.reduce((n, i) => n + lineNet(i), 0) + vatOf(sale).vat); };
/* ---------- มัดจำค่าห้องรวม VAT (23 ธ.ค. 2569) ----------
 * ยอดมัดจำที่ลูกค้าจ่าย (3,000 / 5,000) รวม VAT 7% แล้ว · ใบมัดจำแจกแจงก่อน VAT + VAT และเป็นใบกำกับภาษีของตัวเอง
 * ใบแรกเข้าหักมัดจำด้วยบรรทัด credit ที่มี vat = VAT ของมัดจำออกใบกำกับไปแล้ว ไม่คิดซ้ำ · credit ไม่มี vat = มัดจำแบบเดิม (ไม่มี VAT)
 */
/** ใบมัดจำค่าห้องตอนจอง: ทุกบรรทัดเป็นมัดจำห้องพัก (DP-02) */
export const isBookingItems = (items: BillItem[]) => { const sale = items.filter((i) => !i.credit && i.desc.trim()); return sale.length > 0 && sale.every((i) => lineCode(i) === "DP-02"); };
/** บรรทัดใบมัดจำจากยอดรวม VAT · บางยอด (เช่น 9,000) ถอด VAT แล้วบวกกลับขาด 1 สตางค์ จึงมีบรรทัดเศษสตางค์ให้ยอดตรงกับเงินที่รับ */
export function depositLines(desc: string, amount: number, rate = DEFAULT_VAT): BillItem[] {
  if (!(amount > 0)) return [];
  let price = baseOfIncl(amount, rate);
  // คิด VAT แบบเดียวกับยอดของใบ (vatOf)
  const incl = () => r2(price + r2((price * rate) / 100));
  while (incl() > amount + 0.001) price = r2(price - 0.01);
  const rest = r2(amount - incl());
  return [{ desc, qty: 1, price, discount: 0, vat: rate, code: "DP-02" }, ...(rest > 0 ? [{ desc: "มัดจำห้องพัก (เศษสตางค์จากการถอด VAT)", qty: 1, price: rest, discount: 0, code: "DP-02" }] : [])];
}
/** ส่วนของบรรทัดหักมัดจำที่ออกใบกำกับภาษีไปแล้วตอนรับมัดจำ: ยอดรวม VAT / ก่อน VAT / VAT */
export function taxedCredit(items: BillItem[]) {
  let incl = 0, vat = 0;
  // VAT ตรงกับใบมัดจำของยอดนั้นพอดี (รวมกรณีมีเศษสตางค์)
  for (const i of items) if (i.credit && i.vat) { const a = r2(lineAmount(i)); incl += a; vat += vatOf(depositLines("", a, i.vat)).vat; }
  return { incl: r2(incl), base: r2(incl - vat), vat: r2(vat) };
}
/**
 * ภาษีของใบที่หักมัดจำซึ่งออกใบกำกับภาษีไปแล้ว · null = ไม่มีมัดจำแบบนั้น (ใช้ vatOf ตามเดิม)
 *  gross = มูลค่าก่อน VAT ทั้งใบ · less = มัดจำก่อน VAT ที่หัก · base / vat / exempt = ภาษีที่เหลือของใบนี้ · ตัดแบบเดียวกับใบเสร็จรายงวด (payTake)
 */
export function netTax(items: BillItem[]) {
  const c = taxedCredit(items);
  if (!(c.incl > 0)) return null;
  const grand = grandOf(items), cut = Math.min(c.incl, grand), g = vatOf(items), t = payTake(items, cut, r2(grand - cut));
  return { rates: g.rates.map((x) => x.rate), gross: g.base, less: r2(g.base - t.base), base: t.base, vat: t.vat, exempt: t.exempt, grand: r2(grand - cut) };
}
/** ยอดบรรทัดหลังส่วนลด (ก่อน VAT) */
export const lineNet = (i: BillItem) => Math.max(0, lineAmount(i) - lineDiscount(i));
function r2(n: number) { return Math.round(n * 100) / 100; }
/**
 * แยกยอด VAT ของใบ: rates = แต่ละอัตรา {rate, base, vat} · base / vat = รวมทุกอัตรา · exempt = มูลค่าที่ไม่มี VAT (หลังส่วนลด)
 * ภาษีคิดรวมต่ออัตราแล้วปัดเป็นสตางค์
 */
export function vatOf(all: BillItem[]) {
  const items = all.filter((i) => !i.credit);
  const rates = [...new Set(items.filter((i) => i.vat).map((i) => i.vat!))].sort((a, b) => a - b).map((rate) => {
    const base = r2(items.filter((i) => i.vat === rate).reduce((n, i) => n + lineNet(i), 0));
    return { rate, base, vat: r2((base * rate) / 100) };
  });
  return { rates, base: r2(rates.reduce((n, x) => n + x.base, 0)), vat: r2(rates.reduce((n, x) => n + x.vat, 0)), exempt: r2(items.filter((i) => !i.vat).reduce((n, i) => n + lineNet(i), 0)) };
}

/* ---------- ตัดชำระตามลำดับ (รับหลายงวด) ----------
 * เงินที่รับแต่ละงวดไปชำระรายการที่มี VAT ก่อน (ค่ารายการ + VAT ครบทีละรายการตามลำดับในใบ) แล้วค่อยรายการที่ไม่มี VAT
 * เงินที่หักไว้ในใบ (หักเงินที่รับไว้แล้ว เช่น มัดจำตอนจอง) นับเป็นเงินที่รับก่อนงวดแรก
 * ใช้กับ: ใบเสร็จรายงวด (VAT ของงวด + รายการที่ชำระ) · CSV ค้างชำระ/ชำระครบ (ชำระแล้ว/ค้างของแต่ละรายการ) · CSV การรับเงิน
 */
export type PayOrderLine = { k: number; item: BillItem; base: number; vat: number; incl: number };
/** รายการตามลำดับตัดชำระ · VAT ต่อรายการแบ่งจาก VAT ของอัตรานั้นตามสัดส่วน (เศษไปรายการสุดท้าย) ให้รวมตรงกับ vatOf */
export function payOrder(all: BillItem[]): PayOrderLine[] {
  const out: PayOrderLine[] = all.map((item, k) => ({ k, item, base: r2(lineNet(item)), vat: 0, incl: 0 })).filter((x) => !x.item.credit);
  for (const t of vatOf(all).rates) {
    const ls = out.filter((x) => x.item.vat === t.rate);
    let left = t.vat;
    ls.forEach((x, i) => { const v = i === ls.length - 1 ? r2(left) : r2(t.base ? (t.vat * x.base) / t.base : 0); x.vat = v; left = r2(left - v); });
  }
  out.forEach((x) => { x.incl = r2(x.base + x.vat); });
  return [...out.filter((x) => x.item.vat), ...out.filter((x) => !x.item.vat)];
}
export type PayTakeLine = PayOrderLine & { take: number; takeVat: number; done: boolean };
/** แบ่งยอด amount ที่รับ หลังจากรับไปแล้ว before (รวมเงินที่หักไว้ในใบ) ลงรายการตามลำดับตัดชำระ
 *  done = รายการนั้นชำระครบแล้ว ณ งวดนี้ · base/vat/exempt = แจกแจงภาษีของยอดนี้ */
export function payTake(all: BillItem[], before: number, amount: number) {
  const end = before + amount, lines: PayTakeLine[] = [];
  let pos = 0;
  for (const x of payOrder(all)) {
    const s = pos; pos = r2(pos + x.incl);
    const c0 = Math.min(x.incl, Math.max(0, before - s)), c1 = Math.min(x.incl, Math.max(0, end - s));
    const take = r2(c1 - c0);
    if (take <= 0.004) continue;
    // VAT ที่ชำระถึงจุด c (สะสม) · ครบรายการ = VAT ทั้งหมดของรายการ (เศษสตางค์ไม่ค้าง)
    const vatAt = (c: number) => (c >= x.incl - 0.005 ? x.vat : r2((c * x.vat) / (x.incl || 1)));
    lines.push({ ...x, take, takeVat: x.vat ? r2(vatAt(c1) - vatAt(c0)) : 0, done: c1 >= x.incl - 0.005 });
  }
  const vat = r2(lines.reduce((n, l) => n + l.takeVat, 0));
  const base = r2(lines.filter((l) => l.item.vat).reduce((n, l) => n + l.take - l.takeVat, 0));
  const exempt = r2(lines.filter((l) => !l.item.vat).reduce((n, l) => n + l.take, 0));
  return { lines, base, vat, exempt };
}

/* ---------- ค่าบริการต่อเดือนตามสัญญา (ใช้ร่วมกัน: หน้าใบแจ้งหนี้ ทะเบียนสัญญา เอกสารพิมพ์สัญญา) ---------- */
const numOf = (v?: string | null) => Number(String(v ?? "").replace(/,/g, "")) || 0;
const filled = (v?: string | null) => (!v || v === "-" ? "" : v);
/** room = ชื่อห้องที่ตั้งเองเมื่อกำหนดค่าห้องเอง (เก็บใน items_json ไม่ใช่รายการค่าบริการ) */
export type ContractLine = { desc: string; qty: number; unit: string; price: number; discount?: number; pct?: number; room?: boolean; code?: string; meta?: ContractMeta;
  /** ค่าห้องคิดรายวัน/รายสัปดาห์ (พักระยะสั้น): n = จำนวนวัน/สัปดาห์ · rate = ราคาต่อหน่วยรวม VAT · price = ยอดก่อน VAT ทั้งช่วง (qty 1) */
  stay?: "วัน" | "สัปดาห์"; n?: number; rate?: number;
  /** ส่วนหนึ่งของราคาห้อง (ค่าบริการทางการแพทย์ ไม่มี VAT) ระบบใส่ให้จากค่าห้องที่เลือก ไม่ใช่รายการที่กรอกเอง · part = ส่วนค่าห้อง (มี VAT) ต่อหน่วย */
  pkg?: boolean; part?: number };
/**
 * ข้อตกลงการชำระของสัญญา (เก็บเป็นบรรทัด meta ใน items_json ไม่ใช่รายการค่าบริการ)
 *  prepaidPct = ส่วนลดค่าห้อง (%) เมื่อชำระล่วงหน้าตั้งแต่ 2 เดือน · ใช้กับใบแรกเข้าเท่านั้น
 *  installments = แบ่งชำระใบแรกเข้ากี่งวด (1 = จ่ายครั้งเดียว)
 */
export type ContractMeta = { prepaidPct?: number; installments?: number;
  /** ส่วนลดค่าห้องชำระล่วงหน้าเป็นบาท (รวม VAT · ใช้แทน prepaidPct) */
  prepaidOff?: number;
  /** ชำระล่วงหน้ากี่เดือน (สัญญาใหม่ตั้งแต่ 17 พ.ย. 2569) · มีค่านี้ = ล่วงหน้าเฉพาะค่าห้องและค่าบริการทางการแพทย์ บริการเพิ่มเติมเก็บรายเดือน */
  prepaidMonths?: number;
  /** หน่วยของลาดพร้าว 71 ที่ติ๊กตอนเปิดสัญญา/จองห้อง (001 / 002) · ใช้ในเลขบิล (lib/billCodes) */
  unit?: string };
const rawLines = (r: string[]): ContractLine[] | null => { try { const x = JSON.parse(r[23] || "[]"); if (Array.isArray(x)) return x; } catch { /* สัญญาเก่า */ } return null; };
/** รายการค่าบริการของสัญญา · สัญญาเก่าที่ยังไม่มีรายการ: แปลงจากค่าบริการเพิ่มเติมรายเดือนเดิม */
export function contractLines(r: string[]): ContractLine[] {
  const x = rawLines(r);
  if (x) return x.filter((l) => !l.room && !l.meta);
  const extra = numOf(r[16]);
  return extra ? [{ desc: filled(r[15]) ? `ค่าบริการเพิ่มเติม (${r[15]})` : "ค่าบริการเพิ่มเติม", qty: 1, unit: "เดือน", price: extra }] : [];
}
/** ชื่อห้องที่ตั้งเอง (ค่าห้องกำหนดเอง) */
export const contractRoomName = (r: string[]) => rawLines(r)?.find((l) => l.room)?.desc?.trim() ?? "";
/** ข้อตกลงการชำระของสัญญา (ส่วนลดค่าห้องชำระล่วงหน้า · จำนวนงวด) */
/** สัญญาแบบเดิม: ค่าห้องในสัญญาบวก VAT เพิ่ม และยังไม่แยกค่าบริการทางการแพทย์ */
export const isOldRoomPricing = (r: string[]) => numOf(r[4]) > 0 && contractVat(r) > 0 && !rawLines(r)?.some((l) => l.pkg || l.stay);
/**
 * ปรับสัญญาแบบเดิมเป็นแบบใหม่: ค่าห้องเดิมถือเป็นราคารวม VAT แล้ว (ไม่บวก VAT เพิ่ม)
 *  แยกเป็นค่าห้อง (มี VAT · ไม่เกิน part เช่น 15,000) + ค่าบริการทางการแพทย์ (ส่วนที่เหลือ ไม่มี VAT) · คืนแถวสัญญาใหม่
 */
export function splitOldRoom(r: string[], part: number) {
  const total = numOf(r[4]), rate = contractVat(r), p = Math.min(part, total), med = Math.round((total - p) * 100) / 100;
  const lines = rawLines(r) ?? [];
  const next = [...(med > 0 ? [{ desc: "ค่าบริการทางการแพทย์", qty: 1, unit: "เดือน", price: med, code: "RM-MD", pkg: true }] : []), ...lines];
  return { row: r.map((x, k) => (k === 4 ? String(baseOfIncl(p, rate)) : k === 23 ? JSON.stringify(next) : x)), total, part: p, med, rate };
}
/**
 * ปรับบรรทัดค่าห้อง (มี VAT) ในใบที่ยังไม่ชำระแบบเดียวกัน: ยอดเดิมของบรรทัด (หลังส่วนลด) = ราคารวม VAT
 *  แยกเป็นค่าห้อง (part × จำนวนเดือนในบรรทัด) + ค่าบริการทางการแพทย์ · บรรทัดอื่นไม่เปลี่ยน
 */
export function splitOldRoomLines(items: BillItem[], part: number) {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return items.flatMap((l) => {
    if (l.credit || !l.vat || !isRoomLine(l.desc) || /^ค่าบริการทางการแพทย์/.test(l.desc)) return [l];
    const months = Number(l.desc.match(/\(ล่วงหน้า (\d+) เดือน\)/)?.[1] ?? 1) || 1;
    const total = r2(l.qty * l.price - (l.discount ?? 0) - (l.pct ? (l.qty * l.price * l.pct) / 100 : 0));
    const p = Math.min(total, part * months), med = r2(total - p);
    const room = { ...l, qty: 1, price: baseOfIncl(p, l.vat), discount: 0, pct: 0 };
    return med > 0 ? [room, { desc: `ค่าบริการทางการแพทย์${months > 1 ? ` (ล่วงหน้า ${months} เดือน)` : ""}`, qty: 1, price: med, discount: 0, code: "RM-MD" }] : [room];
  });
}
/** สัญญาพักระยะสั้น (ค่าห้องรายวัน/รายสัปดาห์): ไม่สร้างใบค่าบริการรายเดือนให้อัตโนมัติ */
export const isStayContract = (r: string[]) => !!rawLines(r)?.some((l) => l.stay);
export const contractMeta = (r: string[]): ContractMeta => rawLines(r)?.find((l) => l.meta)?.meta ?? {};
/** บรรทัดราคาห้อง: ค่าบริการห้องพัก (มี VAT) และค่าบริการทางการแพทย์ส่วนของราคาห้อง (RM-MD) · ที่เหลือ = บริการเพิ่มเติม */
export const isRoomFeeLine = (l: { desc: string; vat?: number; code?: string }) => !!l.vat || isRoomLine(l.desc) || /^RM-/.test(lineCode(l as BillItem));
/**
 * จำนวนเดือนที่ชำระล่วงหน้า · สัญญาใหม่ = meta.prepaidMonths · สัญญาเก่า = ยอดล่วงหน้า ÷ ค่าบริการต่อเดือน · ไม่ระบุ = 1
 */
export function prepaidMonthsOf(r: string[]) {
  const m = Math.floor(contractMeta(r).prepaidMonths ?? 0);
  if (m > 0) return Math.min(12, m);
  const prepaid = numOf(r[18]), t = totals(contractMonthLines(r)).net;
  return prepaid && t ? Math.min(12, Math.max(1, Math.round(prepaid / t))) : 1;
}
/** สัญญาใหม่ที่ชำระล่วงหน้าเฉพาะค่าห้อง (บริการเพิ่มเติมเก็บรายเดือน) และเลือกล่วงหน้าเกิน 1 เดือน */
export const roomOnlyPrepay = (r: string[]) => (contractMeta(r).prepaidMonths ?? 0) > 1;
/** สัญญานี้มีบริการเพิ่มเติมรายเดือน (นอกจากราคาห้อง) */
export const hasExtraMonthLines = (r: string[]) => contractMonthLines(r).some((l) => !isRoomFeeLine(l));
/** รายการรายเดือนของรอบที่เริ่มวันที่ cycle · ค่าห้องยังอยู่ในช่วงที่จ่ายล่วงหน้า (roomUntil = วันแรกที่ต้องเก็บค่าห้องอีก) = เอาเฉพาะบริการเพิ่มเติม */
export const cycleMonthLines = (r: string[], cycle: string | null, roomUntil: string) =>
  contractMonthLines(r).filter((l) => !(roomUntil && cycle && cycle < roomUntil && isRoomFeeLine(l)));

/** แบ่งยอดเป็น n งวด: งวดละเท่ากัน (ปัดสตางค์) งวดสุดท้ายรับเศษ */
export function splitInstallments(total: number, n: number) {
  const k = Math.max(1, Math.floor(n)), per = Math.floor((total / k) * 100) / 100;
  return Array.from({ length: k }, (_, i) => (i < k - 1 ? per : Math.round((total - per * (k - 1)) * 100) / 100));
}
/** หมายเหตุใบแจ้งหนี้ที่แบ่งชำระ: "แบ่งชำระ 3 งวด" · อ่านกลับด้วย installmentsOf */
export const installmentsOf = (note?: string) => Number(String(note ?? "").match(/แบ่งชำระ (\d+) งวด/)?.[1] ?? 0) || 0;
/** บรรทัดค่าห้อง (คิด VAT ค่าห้อง) */
export const isRoomLine = (d: string) => /ห้อง|room/i.test(d);

/**
 * ค่าบริการต่อเดือนตามสัญญา (แจกแจงรายการ)
 *  มีรายการค่าห้องในสัญญา = ค่าห้องรวมค่าดูแลแล้ว ไม่ใส่ราคาโปรแกรมซ้ำ · ไม่มี = ราคาโปรแกรม + รายการอื่น
 *  VAT ค่าห้อง (contractVat) บวกเพิ่มที่ราคาโปรแกรม/ค่าห้อง และบรรทัดที่เป็นค่าห้อง
 */
export function contractMonthLines(r: string[]): BillItem[] {
  const no = r[6] && r[6] !== "-" ? r[6] : "";
  const items = contractLines(r).filter((x) => x.price > 0);
  const hasRoom = items.some((x) => isRoomLine(x.desc));
  const rate = contractVat(r);
  const fee = numOf(r[4]), kind = roomByPrice(fee), own = contractRoomName(r);
  // ชื่อห้องที่ตั้งเอง (ค่าห้องกำหนดเอง) > ประเภทห้องจากราคาในใบราคา > ชื่อโปรแกรม
  const feeDesc = own ? (/^ห้อง/.test(own) ? `ค่า${own}` : `ค่าห้อง ${own}`) : kind ? `ค่า${kind.name}${kind.promo ? " ราคาโปรโมชัน" : ""}` : r[21] && r[21] !== "-" ? r[21] : "ค่าบริการรายเดือน";
  return [
    ...(!hasRoom && fee ? [{ desc: `${feeDesc}${no ? ` · ห้อง ${no}` : ""}`, qty: 1, price: fee, discount: 0, vat: rate, code: lineCode({ desc: feeDesc, price: fee }) }] : []),
    ...items.map((x) => {
      const room = isRoomLine(x.desc);
      return { desc: no && room && !x.desc.includes(no) ? `${x.desc} · ห้อง ${no}` : x.desc, qty: x.qty, price: x.price, discount: Number(x.discount) || 0, pct: Number(x.pct) || 0, vat: room ? rate : 0, ...(lineCode(x) ? { code: lineCode(x) } : {}) };
    }),
  ];
}
/** จำนวนครั้งในชื่อรายการ (รวมทุกตัวเลข เช่น "วิชาชีพ 1 ครั้ง + พื้นฐาน 25 ครั้ง" = 26) */
export const sessionsOf = (desc: string) => [...desc.matchAll(/(\d+)\s*ครั้ง/g)].reduce((t, m) => t + Number(m[1]), 0);
/** บรรทัดคอร์สฟื้นฟูที่แถมในใบแจ้งหนี้ (ราคา 0 · ชื่อขึ้นต้น "แถม" และมีจำนวนครั้ง) */
export const isFreeRehabLine = (l: { desc?: string; price?: number }) => !(Number(l.price) > 0) && /^\s*แถม/.test(String(l.desc ?? "")) && /กายภาพ|ฟื้นฟู|บำบัด|เสริมความแข็งแรง/.test(String(l.desc)) && sessionsOf(String(l.desc)) > 0;
/**
 * คอร์สฟื้นฟูที่แถมในสัญญา (รายการราคา 0 ที่มีจำนวนครั้ง) → บรรทัด "แถม …" 0 บาทในใบแรกเข้า (ให้ครั้งเดียว ไม่ซ้ำในใบรายเดือน)
 *  จำนวนครั้งอยู่ในชื่อเสมอและ qty = 1: กรอก "5 ครั้ง" ทั้งในชื่อและช่องจำนวน (หน่วยครั้ง) = 5 ครั้ง ไม่ใช่ 25
 */
export function contractFreeRehab(r: string[]): BillItem[] {
  return contractLines(r).flatMap((l) => {
    if (l.price > 0 || l.stay || l.pkg) return [];
    const name = l.desc.trim().replace(/^แถม\s*/, ""), qty = Math.max(1, Math.floor(Number(l.qty) || 1)), n = sessionsOf(name), once = l.unit === "ครั้ง" || n === qty;
    const desc = `แถม ${n ? name : `${name} ${l.unit === "ครั้ง" ? `${qty} ครั้ง` : ""}`}`.trim();
    const item: BillItem = { desc, qty: n && !once ? qty : 1, price: 0, discount: 0, ...(l.code ? { code: l.code } : {}) };
    return isFreeRehabLine(item) ? [item] : [];
  });
}
/**
 * ยอดต่อเดือนของสัญญา (จาก contractMonthLines · ตรงกับใบแจ้งหนี้และ "ต่อเดือน (รวม VAT)" ในทะเบียนสัญญา)
 *  feeIn = คิดราคาโปรแกรมเป็นบรรทัดค่าห้อง (สัญญาไม่มีรายการค่าห้อง) · base = ก่อน VAT · vat = ภาษี · total = รวม VAT
 */
export function contractMonthSum(r: string[]) {
  const items = contractMonthLines(r);
  const feeIn = !contractLines(r).some((x) => x.price > 0 && isRoomLine(x.desc));
  return { feeIn, rate: contractVat(r), base: r2(items.reduce((n, i) => n + lineNet(i), 0)), vat: vatOf(items).vat, total: totals(items).net };
}

/**
 * สาขาของใบแจ้งหนี้: สาขาที่บันทึกไว้ในใบ (server) · ใบที่เพิ่งสร้างยังไม่มี: สาขาของสัญญาของใบ → สาขาของผู้รับบริการชื่อนั้น → สาขาของผู้ใช้
 *  contracts / residents = แถวของ useCrud("contracts") / useCrud("residents")
 */
export const invoiceBranch = (inv: Invoice, contracts: string[][], residents: string[][], userBranch?: string | null) =>
  (inv.branch && !["ทุกสาขา", "ส่วนกลาง"].includes(inv.branch) ? inv.branch : undefined) ?? (inv.contract ? contracts.find((c) => c[0] === inv.contract)?.[1] : undefined) ?? residents.find((r) => r[0] === inv.who)?.[3] ?? userBranch ?? "";

export const money = (n: number | undefined) => (n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 2026-10-28 → 28-10-2569 (รูปแบบวันที่ในใบเสร็จ) */
export const docDate = (iso?: string) => { if (!iso) return "-"; const [y, m, d] = iso.slice(0, 10).split("-"); return `${d}-${m}-${Number(y) + 543}`; };
/** วันที่ในไฟล์ CSV: 2026-11-23 → 23/11/2569 (ว่าง = "") · ใช้แบบเดียวกันทุกไฟล์ในหน้าส่งออกข้อมูล */
export const csvDate = (iso?: string | null) => { const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${Number(m[1]) + 543}` : ""; };
export const todayIso = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

/* ---------- จำนวนเงินเป็นตัวอักษร ---------- */
const DIGIT = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const PLACE = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];
function readInt(n: number): string {
  if (n === 0) return "";
  if (n >= 1_000_000) return readInt(Math.floor(n / 1_000_000)) + "ล้าน" + readInt(n % 1_000_000);
  const s = String(n);
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i]), p = s.length - i - 1;
    if (d === 0) continue;
    if (p === 1 && d === 1) out += "สิบ";
    else if (p === 1 && d === 2) out += "ยี่สิบ";
    else if (p === 0 && d === 1 && s.length > 1) out += "เอ็ด";
    else out += DIGIT[d] + PLACE[p];
  }
  return out;
}
/** 1500 → "หนึ่งพันห้าร้อยบาทถ้วน" · 1500.25 → "หนึ่งพันห้าร้อยบาทยี่สิบห้าสตางค์" */
export function bahtText(amount: number) {
  const satang = Math.round(amount * 100);
  const baht = Math.floor(satang / 100), st = satang % 100;
  if (!baht && !st) return "ศูนย์บาทถ้วน";
  return (baht ? readInt(baht) + "บาท" : "") + (st ? readInt(st) + "สตางค์" : "ถ้วน");
}

/**
 * หมวดในใบแจ้งหนี้ (หน้าแรกแสดงยอดตามหมวด · หน้า 2 แจกแจงรายการ)
 *  room = ค่าห้อง (มี VAT) · med = ค่าบริการทางการแพทย์ (ส่วนแยกจากราคาห้อง + งานพยาบาล + แพทย์/บุคลากร)
 *  goods = ยา เวชภัณฑ์ อุปกรณ์ อื่น ๆ · extra = กายภาพ แพ็กเกจ คอร์ส · dep = เงินประกัน / มัดจำ (แสดงเป็นบรรทัดของตัวเอง)
 */
export type BillGrp = "room" | "med" | "goods" | "extra" | "dep";
export const BILL_GROUPS: [Exclude<BillGrp, "dep">, string, string][] = [["room", "ค่าบริการห้องพัก", "ROOM CHARGE"], ["med", "ค่าบริการทางการแพทย์", "MEDICAL SERVICES"],
  ["goods", "ค่าสินค้าและบริการอื่น ๆ", "GOODS & OTHER SERVICES"], ["extra", "ค่าบริการเสริม", "ADDITIONAL SERVICES"]];
export function groupOf(i: BillItem): BillGrp {
  const d = i.desc.trim(), code = lineCode(i);
  if (code === "DP-01" || code === "DP-02" || /^เงินประกัน|^มัดจำห้อง/.test(d)) return "dep";
  if (code === "RM-MD" || /^(NS|CR)-/.test(code) || /^ค่าบริการทางการแพทย์/.test(d)) return "med";
  if (/^RM-/.test(code) || isRoomLine(d) || /^ค่าบริการรายเดือน|^ชำระค่าบริการล่วงหน้า/.test(d)) return "room";
  if (/^PT-/.test(code) || /คอร์ส|กายภาพ|แพ็กเกจ/.test(d)) return "extra";
  return "goods";
}
/** ยอดบรรทัดรวม VAT (หลังส่วนลด) */
export const inclNet = (i: BillItem) => (i.vat ? Math.round(lineNet(i) * (100 + i.vat)) / 100 : lineNet(i));
