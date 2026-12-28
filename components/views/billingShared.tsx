"use client";
/** ฟังก์ชันใบแจ้งหนี้ที่หน้าอื่นใช้ร่วม (สัญญา ประวัติผู้ป่วย รายงาน) · แยกจาก Billing.tsx (2 ธ.ค. 2569) ให้หน้าเหล่านั้นไม่ต้องโหลดโค้ดหน้าใบแจ้งหนี้ทั้งหมด */
import { useState } from "react";
import { Branch } from "../billing/BillDoc";
import { contractFreeRehab, baseOfIncl, BILL_KINDS, isBookingItems, contractMeta, inclOf, BillItem, Invoice, isOpen, lineAmount, money, PAID, parseItems, todayIso, totals, lineNet, VOID, contractMonthLines, isRoomLine, isCN, hasExtraMonthLines, prepaidMonthsOf, roomOnlyPrepay } from "@/lib/billing";
import { useCrud } from "@/lib/store";
import { lineCode, pickName, rateCode, rateText, searchPrices } from "@/lib/priceList";
import { usePriceList } from "@/lib/usePrices";
import { useTaxInfo } from "@/lib/taxInfo";

/** รายการใบล่าสุดจากเซิร์ฟเวอร์ (ไม่ใช้ข้อมูลที่โหลดเก็บไว้) · ใช้เช็กใบแรกเข้าซ้ำ */
export async function freshInvoices(): Promise<Invoice[]> {
  const r = await fetch("/api/data/invoices", { cache: "no-store" });
  if (!r.ok) throw new Error("load");
  const d = await r.json();
  return ((d.items ?? []) as { data: Invoice }[]).map((x) => x.data);
}
export const blankItem = (): BillItem => ({ desc: "", qty: 1, price: 0, discount: 0, pct: 0 });

/** ช่องชื่อรายการ: พิมพ์อย่างน้อย 2 ตัวแล้วขึ้นค่าบริการจากใบราคา กดราคาแล้วชื่อกับราคาลงให้ · ไม่มีในใบราคาพิมพ์เองได้ */
export function LineDesc({ value, onText, onPick }: { value: string; onText: (v: string) => void; onPick: (desc: string, price: number, code: string) => void }) {
  const [open, setOpen] = useState(false);
  usePriceList();
  const list = open ? searchPrices(value, 8) : [];
  return (
    <div className="relative">
      <input value={value} placeholder="พิมพ์ 2 ตัวเพื่อค้นจากใบราคา หรือพิมพ์เอง" autoComplete="off" aria-label="รายการ"
        onChange={(e) => { onText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} />
      {list.length > 0 && (
        <div className="absolute z-30 mt-1 max-h-72 w-full min-w-[320px] overflow-auto rounded-2xl border border-gold-200 bg-white shadow-lg">
          <p className="sticky top-0 border-b border-cream-200 bg-cream-50 px-4 py-2 text-xs text-gold-600">จากใบราคาของศูนย์ · กดราคาแล้วชื่อกับราคาลงให้เลย</p>
          {list.map((x) => (
            <div key={x.code} className="border-b border-cream-100 px-4 py-2.5 last:border-0">
              <p className="text-sm font-medium text-gold-800"><span className="pl-code mr-1.5">{x.code}</span>{x.name}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">{x.rates.map((r, k) => (
                <button key={k} type="button" className="rounded-lg border border-gold-300 bg-cream-50 px-2.5 py-1 text-xs font-medium text-gold-800 hover:border-gold-600 hover:bg-gold-100"
                  onMouseDown={(e) => { e.preventDefault(); onPick(pickName(x), r.price, rateCode(x, k)); setOpen(false); }}>{rateText(r)}</button>
              ))}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export const num = (x: string) => Number(String(x).replace(/,/g, "")) || 0;
/** เหตุผลที่ใช้บ่อยของใบลดหนี้ */
/* เหตุผลออกใบลดหนี้: แก้ได้ที่ ตั้งค่าตัวเลือก (lib/optionLists cn_reasons) · อื่น ๆ = พิมพ์เอง ต่อท้ายเสมอ */
export const val = (x?: string) => num(x && x !== "-" ? x : "");

/** ใบที่ยังชำระไม่ครบ: ค้างมากี่วันนับจากวันที่ออกใบ (ต่อท้ายป้ายสถานะ "ค้างชำระ · 3 วัน") · เกิน 30 วัน = สีแดง */
export const overdueDays = (x: Invoice) => (isOpen(x) ? Math.max(0, Math.floor((new Date(todayIso()).getTime() - new Date(x.date).getTime()) / 864e5)) : -1);
/** ชื่อประเภทใบแบบสั้นในตาราง (ค่าที่เก็บในระบบไม่เปลี่ยน) */
export const kindShort = (k: string) => (k === "ค่าบริการรายเดือน" ? "รายเดือน" : k === "มัดจำ / แรกเข้า" ? "แรกเข้า" : /D\/C/.test(k) ? "จำหน่ายออก" : k === "เวชภัณฑ์และอื่น ๆ" ? "เวชภัณฑ์" : k);

// ค่าบริการต่อเดือนตามสัญญา (contractMonthLines) อยู่ที่ lib/billing ใช้ร่วมกับเอกสารพิมพ์สัญญา

/**
 * รายการใบแจ้งหนี้แรกเข้าจากสัญญา: ค่าบริการแจกแจง หักมัดจำห้องที่จ่ายตอนจอง (ที่บรรทัดค่าห้อง) · บวกเงินประกัน
 *  ยอด "ชำระล่วงหน้า" ใช้เมื่อสัญญาไม่มีรายการค่าบริการเลย
 */
export function contractStartLines(r: string[], prior: Invoice[] = []): BillItem[] {
  const prepaid = val(r[18]), deposit = val(r[19]), dep = roomDepositDue(r, prior), depVat = dep ? depositVatRate(r, prior) : 0;
  const months = prepaidMonths(r), pct = Math.min(100, Math.max(0, Math.floor(contractMeta(r).prepaidPct ?? 0)));
  // สัญญาใหม่: ล่วงหน้าเฉพาะค่าห้องและค่าบริการทางการแพทย์ · บริการเพิ่มเติมเก็บเดือนแรก (เดือนถัดไปออกใบรายเดือน)
  const roomOnly = roomOnlyPrepay(r);
  // ล่วงหน้าหลายเดือน: คูณจำนวนในแต่ละบรรทัด (VAT คิดตามยอดจริง) · ส่วนลดชำระล่วงหน้า (%) เฉพาะบรรทัดค่าห้อง
  const isRoomFee = (l: BillItem) => !!l.vat || isRoomLine(l.desc) || /^RM-/.test(lineCode(l));
  /** ส่วนลดค่าห้องลดเฉพาะค่าบริการห้องพัก (ไม่ลดค่าบริการทางการแพทย์ RM-MD) */
  const isRoomPart = (l: BillItem) => isRoomFee(l) && lineCode(l) !== "RM-MD";
  const r2 = (n: number) => Math.round(n * 100) / 100;
  /** ยอดรวม VAT ที่ตั้งใจเก็บของแต่ละบรรทัดค่าห้อง (ใช้เก็บเศษสตางค์จากการถอด VAT) */
  const want: number[] = [];
  const service = contractMonthLines(r).map((l, k) => {
    const off = pct && isRoomPart(l) ? pct : 0, mo = roomOnly && !isRoomFee(l) ? 1 : months;
    if (mo <= 1 && !off) return l;
    const desc = mo > 1 ? `${l.desc} (ล่วงหน้า ${mo} เดือน)` : l.desc;
    if (isRoomFee(l)) { const f = r2((l.vat ? inclOf(lineNet(l), l.vat) : lineNet(l)) * mo); want[k] = off ? r2((f * (100 - off)) / 100) : f; }
    if (!l.vat && !off) return { ...l, qty: l.qty * mo, desc };
    // บรรทัดที่มี VAT / มีส่วนลด: คิดจากราคารวม VAT ต่อเดือน × จำนวนเดือน (− ส่วนลด %) แล้วถอด VAT กลับ
    //  ยอดรวม VAT ตรงกับราคาที่ตกลง (เช่น 40,000 × 3 − 10% = 108,000.00) ไม่มีเศษสตางค์จากการปัด VAT ทีละเดือน
    const rate = l.vat ?? 0, full = r2(inclOf(lineNet(l), rate) * mo), gross = baseOfIncl(full, rate);
    const net = off ? baseOfIncl(r2((full * (100 - off)) / 100), rate) : gross;
    return { ...l, qty: 1, price: gross, discount: r2(gross - net), pct: 0, desc: off ? `${desc} · ส่วนลดค่าห้อง ${off}%` : desc };
  });
  // ส่วนลดค่าห้องเป็นบาท (รวม VAT): ลดเฉพาะค่าบริการห้องพัก (มี VAT · ถอด VAT จากยอดที่เหลือ)
  let rest = !pct ? Math.max(0, Math.floor(contractMeta(r).prepaidOff ?? 0)) : 0, noted = false;
  if (rest > 0) for (const k of service.map((l, k) => ({ l, k })).filter(({ l }) => isRoomPart(l)).map(({ k }) => k)) {
    if (rest <= 0) break;
    const l = service[k], rate = l.vat ?? 0, net = lineNet(l), incl = rate ? inclOf(net, rate) : net, cut = Math.min(rest, incl);
    const left = rate ? baseOfIncl(r2(incl - cut), rate) : r2(net - cut);
    service[k] = { ...l, discount: r2((l.discount ?? 0) + net - left), desc: noted ? l.desc : `${l.desc} · ส่วนลดค่าห้อง ${money(Math.max(0, Math.floor(contractMeta(r).prepaidOff ?? 0)))} บาท` };
    if (want[k] !== undefined) want[k] = r2(want[k] - cut);
    noted = true; rest = r2(rest - cut);
  }
  // เศษสตางค์: ค่าห้องรวม VAT บางยอด (เช่น 45,000) ถอด VAT แล้วบวกกลับไม่ได้ยอดเดิมพอดี · เอาส่วนต่าง ±0.0x ไปไว้ที่ค่าบริการทางการแพทย์ (ไม่มี VAT)
  if (months > 1 || pct || noted) {
    const idx = service.map((_, k) => k).filter((k) => want[k] !== undefined);
    const byRate: Record<number, number> = {};
    let got = 0;
    for (const k of idx) { const l = service[k], net = lineNet(l); got += net; if (l.vat) byRate[l.vat] = (byRate[l.vat] ?? 0) + net; }
    got += Object.entries(byRate).reduce((n, [rate, b]) => n + r2((b * Number(rate)) / 100), 0);
    const diff = r2(idx.reduce((n, k) => n + want[k], 0) - got), md = idx.find((k) => !service[k].vat && lineCode(service[k]) === "RM-MD");
    if (diff && md !== undefined && Math.abs(diff) < 1) { const l = service[md]; service[md] = { ...l, qty: 1, price: r2(l.qty * l.price + diff) }; }
  }
  if (!service.length && prepaid) service.push({ desc: "ชำระค่าบริการล่วงหน้า", qty: 1, price: prepaid, discount: 0 });
  return [
    ...service,
    ...(service.length ? contractFreeRehab(r) : []),
    ...(deposit ? [{ desc: "เงินประกัน", qty: 1, price: deposit, discount: 0, code: "DP-01" }] : []),
    // มัดจำห้องที่จ่ายตอนจอง = เงินที่รับไว้แล้ว หักหลังรวม VAT (VAT ค่าห้องคิดจากราคาเต็ม)
    //  ใบมัดจำที่มี VAT: ใส่อัตราไว้ที่บรรทัดหัก = VAT ส่วนนี้ออกใบกำกับไปแล้ว ไม่คิดซ้ำ (lib/billing taxedCredit)
    ...(dep ? [{ desc: ROOM_DEP_DESC, qty: 1, price: dep, discount: 0, credit: true, code: "AD-01", ...(depVat ? { vat: depVat } : {}) }] : []),
  ];
}
const ROOM_DEP_DESC = "หัก มัดจำห้องพักที่ชำระตอนจอง";
/**
 * มัดจำห้องที่ต้องหักในใบแรกเข้า · 0 = ไม่ต้องหัก
 *  ต่อสัญญาคัดลอกยอดมัดจำห้องมาที่สัญญาใหม่ด้วย: ถ้าเคยหักมัดจำก้อนเดียวกัน (AD-01 ยอดเท่ากัน) ในใบที่ไม่ยกเลิกของผู้รับบริการคนนี้แล้ว ไม่หักซ้ำ
 *  prior = ใบแจ้งหนี้ของสาขาเดียวกับสัญญา (ผู้เรียกกรองสาขาให้)
 */
export function roomDepositDue(r: string[], prior: Invoice[] = []) {
  const dep = val(r[27]);
  if (!dep) return 0;
  const used = prior.some((x) => x.status !== VOID && x.who === r[2] && parseItems(x.items).some((i) => i.credit && lineCode(i) === "AD-01" && Math.abs(lineAmount(i) - dep) < 0.005));
  return used ? 0 : dep;
}

/** อัตรา VAT ในใบมัดจำห้องที่รับไว้ (ใบล่าสุดที่ชำระแล้วของสัญญานี้ หรือของคนนี้) · 0 = ใบมัดจำแบบเดิมไม่มี VAT */
export function depositVatRate(r: string[], prior: Invoice[]) {
  const mine = prior.filter((x) => x.status === PAID && isBookingInvoice(parseItems(x.items))).sort((a, b) => b.date.localeCompare(a.date));
  const inv = (r[0] ? mine.find((x) => x.contract === r[0]) : undefined) ?? mine.find((x) => x.who === r[2]);
  return inv ? parseItems(inv.items).find((i) => i.vat && !i.credit)?.vat ?? 0 : 0;
}

/** ใบแรกเข้าของสัญญา (ออกจาก contractStartLines): ประเภทมัดจำ/แรกเข้า หรือมีเงินประกัน ค่าบริการล่วงหน้า หักมัดจำห้องตอนจอง */
export function isStartInvoice(x: Invoice, items?: BillItem[]) {
  const its = items ?? parseItems(x.items);
  // ใบมัดจำห้องตอนจอง (มีแต่บรรทัดมัดจำห้อง DP-02) ไม่ใช่ใบแรกเข้า: ยังไม่ได้เรียกเก็บค่าบริการเดือนแรก · ชำระแล้วยังไม่เริ่มสัญญา
  if (isBookingInvoice(its)) return false;
  if (x.kind === BILL_KINDS[0]) return true;
  if (x.kind === BILL_KINDS[5]) return false;
  return its.some((i) => { const d = i.desc.trim(); return (!i.credit && lineCode(i) === "DP-01") || d === ROOM_DEP_DESC || /\(ล่วงหน้า \d+ เดือน\)$|^ชำระค่าบริการล่วงหน้า/.test(d); });
}
/** ใบมัดจำค่าห้องตอนจอง: ทุกบรรทัดเป็นมัดจำห้องพัก (DP-02) */
export const isBookingInvoice = isBookingItems;
/** ยอดมัดจำห้องที่รับชำระแล้วของสัญญา (ใบมัดจำตอนจองที่ชำระครบ) · ใช้หักในใบแรกเข้าตอนเปิดสัญญาเต็ม */
export function bookingPaid(c: string[], invoices: Invoice[]) {
  return invoices.filter((x) => x.status === PAID && (c[0] ? x.contract === c[0] : x.who === c[2]) && isBookingInvoice(parseItems(x.items)))
    .reduce((n, x) => n + x.net, 0);
}
/** ใบมัดจำห้องล่าสุดของสัญญา (ไม่นับใบที่ยกเลิก) */
export const bookingInvoiceOf = (c: string[], invoices: Invoice[]) =>
  invoices.filter((x) => x.status !== VOID && (c[0] ? x.contract === c[0] : x.who === c[2]) && isBookingInvoice(parseItems(x.items))).sort((a, b) => b.date.localeCompare(a.date))[0];
const baseDesc = (d: string) => d.replace(/\s*\(ล่วงหน้า \d+ เดือน\)$/, "").trim();
/**
 * ใบนี้มีบรรทัดค่าห้อง / ค่าบริการรายเดือนตามสัญญาหรือไม่ (ดูจากบรรทัด ไม่ดูประเภทใบ เพราะประเภทใบแก้ได้)
 *  รหัส RM-* · ชื่อมีคำว่าห้อง (ไม่ใช่ยา เวชภัณฑ์ มัดจำ) · ชื่อตรงกับรายการรายเดือนของสัญญา c
 */
export function hasMonthLine(items: BillItem[], c?: string[]) {
  return hasMonthLineOf(items, c ? monthDescs(c) : null);
}
/** ชื่อรายการรายเดือนของสัญญา (ไม่มีวงเล็บล่วงหน้า) */
const monthDescs = (c: string[]) => new Set(contractMonthLines(c).map((l) => baseDesc(l.desc)));
function hasMonthLineOf(items: BillItem[], own: Set<string> | null) {
  return items.some((i) => {
    const d = i.desc.trim();
    if (i.credit || !(i.price > 0) || !d) return false;
    return /^RM-/.test(lineCode(i)) || (isRoomLine(d) && !/^(ยา|เวชภัณฑ์):|มัดจำ/.test(d)) || !!own?.has(baseDesc(d));
  });
}
/** วันเริ่มสัญญา (วว/ดด/ปปปป พ.ศ. หรือ YYYY-MM-DD) → "YYYY-MM" · ไม่มี = "" */
export function contractStartMonth(r: string[]) {
  const s = String(r[7] ?? "").trim();
  const iso = s.match(/^(\d{4})-(\d{2})/), th = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const ce = (y: number) => (y > 2400 ? y - 543 : y);
  if (iso) return `${ce(Number(iso[1]))}-${iso[2]}`;
  if (th) return `${ce(Number(th[3]))}-${th[2].padStart(2, "0")}`;
  return "";
}
const addMonths = (ym: string, n: number) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
/**
 * เดือน month ("YYYY-MM") ของสัญญา c เรียกเก็บแล้วหรือยัง (ใช้ตัดสิน "ครบรอบบิล" / "ออกใบเดือนนี้")
 *  (ก) ใบแรกเข้าที่ไม่ยกเลิกของสัญญานี้ ครอบคลุมเดือนเริ่มสัญญาถึงเดือนเริ่ม + จำนวนเดือนที่ชำระล่วงหน้า − 1 (ออกใบก่อนเดือนเริ่ม = นับเดือนที่ออกใบด้วย)
 *  (ข) ใบที่ไม่ยกเลิกของสัญญานี้ ลงวันที่ในเดือนนั้น ที่มีบรรทัดค่าห้อง/ค่าบริการรายเดือนตามสัญญา (หรือประเภทค่าบริการรายเดือน)
 *  ใบรอตรวจสอบยอดนับว่าออกแล้ว
 */
export function contractBilledFor(c: string[], month: string, invoices: Invoice[] | BilledIndex) {
  if (!c[0]) return false;
  const list = (Array.isArray(invoices) ? buildBilledIndex(invoices) : invoices).get(c[0]);
  if (!list?.length) return false;
  const start = contractStartMonth(c), months = prepaidMonths(c);
  let own: Set<string> | null = null; // รายการรายเดือนของสัญญา คำนวณครั้งเดียวเมื่อต้องใช้
  return list.some(({ x, items, isStart }) => {
    const d = (x.date ?? "").slice(0, 7);
    if (isStart) {
      const s = start || d, from = d && d < s ? d : s;
      if (from && month >= from && month <= addMonths(s, months - 1)) return true;
    }
    return d === month && (x.kind === BILL_KINDS[1] || hasMonthLineOf(items, own ??= monthDescs(c)));
  });
}
/** ใบที่ไม่ยกเลิก จัดกลุ่มตามเลขที่สัญญา พร้อมรายการที่แยกแล้ว (สร้างครั้งเดียวต่อรายการใบ ใช้กับ contractBilledFor หลายสัญญา) */
export type BilledIndex = Map<string, { x: Invoice; items: BillItem[]; isStart: boolean }[]>;
/** ใบที่เรียกเก็บค่าบริการเดือน month ของสัญญา c (เงื่อนไขเดียวกับ contractBilledFor) · ไม่พบ = undefined */
export function contractInvoiceFor(c: string[], month: string, invoices: Invoice[]) {
  const list = buildBilledIndex(invoices).get(c[0]);
  if (!list?.length) return undefined;
  const start = contractStartMonth(c), months = prepaidMonths(c), own = monthDescs(c);
  return list.find(({ x, items, isStart }) => {
    const d = (x.date ?? "").slice(0, 7);
    if (isStart) { const st = start || d, from = d && d < st ? d : st; if (from && month >= from && month <= addMonths(st, months - 1)) return true; }
    return d === month && (x.kind === BILL_KINDS[1] || hasMonthLineOf(items, own));
  })?.x;
}
/** วันเริ่มสัญญา → YYYY-MM-DD · ไม่มี = "" */
export const contractStartIso = (r: string[]) => {
  const t = String(r[7] ?? "").trim(), iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/), th = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (iso) return `${Number(iso[1]) > 2400 ? Number(iso[1]) - 543 : iso[1]}-${iso[2]}-${iso[3]}`;
  if (th) return `${Number(th[3]) > 2400 ? Number(th[3]) - 543 : th[3]}-${th[2].padStart(2, "0")}-${th[1].padStart(2, "0")}`;
  return "";
};
export function buildBilledIndex(invoices: Invoice[]): BilledIndex {
  const m: BilledIndex = new Map();
  for (const x of invoices) {
    if (!x.contract || x.status === VOID || isCN(x)) continue;
    const items = parseItems(x.items);
    const g = m.get(x.contract) ?? [];
    if (!g.length) m.set(x.contract, g);
    g.push({ x, items, isStart: isStartInvoice(x, items) });
  }
  return m;
}
/** ค่าบริการต่อเดือนตามสัญญา (รวม VAT) */
export const contractMonthTotal = (r: string[]) => totals(contractMonthLines(r)).net;
/** จำนวนเดือนที่ชำระล่วงหน้า (lib/billing prepaidMonthsOf) · สัญญาใหม่เก็บใน meta · สัญญาเก่า = ยอดล่วงหน้า ÷ ค่าบริการต่อเดือน */
export const prepaidMonths = prepaidMonthsOf;

/** หมายเหตุใบแจ้งหนี้แรกเข้า: มัดจำห้องที่หักแล้ว และยอดชำระล่วงหน้าที่ตกลงในสัญญา */
export function contractStartNote(r: string[], prior: Invoice[] = []): string {
  const prepaid = val(r[18]), dep = roomDepositDue(r, prior), months = prepaidMonths(r), m = contractMeta(r);
  const pct = Math.floor(m.prepaidPct ?? 0), n = Math.floor(m.installments ?? 1), off = !pct ? Math.floor(m.prepaidOff ?? 0) : 0;
  return [prepaid && contractMonthLines(r).length ? (roomOnlyPrepay(r) ? `ชำระค่าห้องและค่าบริการทางการแพทย์ล่วงหน้า ${months} เดือน${hasExtraMonthLines(r) ? " · บริการเพิ่มเติมเก็บรายเดือน" : ""}` : `ชำระค่าบริการล่วงหน้า ${months} เดือน`) : "", pct ? `ลดค่าบริการห้องพัก ${pct}%` : off ? `ลดค่าบริการห้องพัก ${money(off)} บาท` : "", dep ? `หักมัดจำห้องพักที่ชำระตอนจอง ${money(dep)} บาท` : "", n > 1 ? `แบ่งชำระ ${n} งวด` : ""].filter(Boolean).join(" · ");
}

/** ข้อมูลหัวกระดาษของสาขา จากหน้า "ข้อมูลสาขา" (แถว: รหัส, ชื่อ, นิติบุคคล, โทร, ที่อยู่, ...) */
export function useBranchInfo() {
  const { rows } = useCrud("branches", []);
  const tax = useTaxInfo();
  return (name: string): Branch => {
    const r = rows.find((x) => x[1] === name);
    return { name, legal: r?.[2] && r[2] !== "-" ? r[2] : "", address: r?.[4] && r[4] !== "-" ? r[4] : "", phone: r?.[3] && r[3] !== "-" ? r[3] : "", taxId: tax[name]?.taxId ?? "", office: tax[name]?.office ?? "" };
  };
}
