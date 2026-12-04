/**
 * เติมข้อมูลลงแบบของกรมสรรพากร (ไฟล์ PDF ต้นฉบับจาก rd.go.th เก็บที่ public/rdforms) · ทำงานในเบราว์เซอร์ โหลดเฉพาะตอนกดพิมพ์
 *  pp30 = ภ.พ.30 (ฉบับ 1 ก.ย. 2568) · pnd3 / pnd53 + ใบแนบ (มี.ค. 2560 / ต.ค. 2560) · cert50 = หนังสือรับรอง 50 ทวิ (พ.ย. 2556)
 *  รายงานภาษีขาย/ซื้อ = วาดตารางตามแบบแนบท้ายประกาศอธิบดีฯ เกี่ยวกับภาษีมูลค่าเพิ่ม (ฉบับที่ 202)
 *  วิธีเติม: อ่านพิกัดช่องจากช่องกรอกในไฟล์ → วาดข้อความทับ → ลบช่องกรอกออก (ปุ่ม "ล้างข้อมูล" ไม่ติดไปกับงานพิมพ์)
 *  ตัวหนังสือไทยวาดเป็นเส้นจากฟอนต์ Sarabun ด้วยตำแหน่งสระ/วรรณยุกต์ของฟอนต์ (pdf-lib ฝังฟอนต์ปกติแล้ววรรณยุกต์ซ้อนกัน)
 *  สรรพากรออกแบบใหม่: เปลี่ยนไฟล์ใน public/rdforms แล้วตรวจชื่อช่องและพิกัดในไฟล์นี้
 */
import type { PDFDocument, PDFPage } from "pdf-lib";
import { r2 } from "./account";
import { bahtText } from "./billing";

/** ข้อมูลผู้เสียภาษีของบริษัท (เมนู 1.5) */
export type Profile = { name: string; taxId: string; branchNo: string; place: string; building: string; room: string; floor: string; village: string; no: string; moo: string; soi: string; yaek: string; road: string; tambon: string; amphoe: string; province: string; zip: string; phone: string; signer: string; position: string;
  /** วิธียื่น ภ.พ.30: separate = แยกยื่นรายสาขา · joint = ยื่นรวมกันที่สำนักงานใหญ่ (ได้รับอนุมัติแล้ว) · "" = มีสถานประกอบการแห่งเดียว */
  vatMode: "" | "joint" | "separate" };
/** สถานประกอบการของบริษัท (จากข้อมูลสาขาและข้อมูลผู้เสียภาษีของ KIN Care) · no = เลขสาขา 5 หลัก "" = ยังไม่รู้ */
export type Place = { name: string; no: string; hq: boolean; address: string; phone: string; open: boolean };
/** หัวแบบของสถานประกอบการ: สำนักงานใหญ่ใช้หัวบริษัท · สาขาใช้ที่อยู่และเลขสาขาของตัวเอง */
export const placeProfile = (p: Profile, x: Place): Profile => (x.hq ? { ...p, branchNo: "00000" } : { ...p, branchNo: x.no, place: `สาขา${x.name}`, building: "", room: "", floor: "", village: "", no: "", moo: "", soi: "", yaek: "", road: "", tambon: "", amphoe: "", province: "", zip: "", ...splitAddress(x.address), phone: x.phone });
export const EMPTY_PROFILE: Profile = { name: "", taxId: "", branchNo: "00000", place: "", building: "", room: "", floor: "", village: "", no: "", moo: "", soi: "", yaek: "", road: "", tambon: "", amphoe: "", province: "", zip: "", phone: "", signer: "", position: "", vatMode: "separate" };
/** ช่องที่ยังขาดของหัวแบบ */
export const profileMissing = (p: Profile) => ([["name", "ชื่อบริษัท"], ["taxId", "เลขผู้เสียภาษี"], ["no", "เลขที่"], ["tambon", "ตำบล/แขวง"], ["amphoe", "อำเภอ/เขต"], ["province", "จังหวัด"], ["zip", "รหัสไปรษณีย์"]] as [keyof Profile, string][]).filter(([k]) => !String(p[k]).trim()).map(([, l]) => l);
/** แยกที่อยู่บรรทัดเดียวเป็นช่องของแบบ เช่น "6 ซอยนาคนิวาส 18 (ลาดพร้าว 71) แขวงลาดพร้าว เขตลาดพร้าว กรุงเทพมหานคร 10230" */
export function splitAddress(a: string): Partial<Profile> {
  const full = a.replace(/\s+/g, " ").trim(), zip = full.match(/\b(\d{5})$/)?.[1] ?? "", t = zip ? full.slice(0, -5).trim() : full;
  const KEY: [keyof Profile, RegExp][] = [["moo", /^หมู่(?:ที่)?|^ม\./], ["soi", /^ซอย|^ซ\./], ["road", /^ถนน|^ถ\./], ["tambon", /^ตำบล|^แขวง|^ต\./], ["amphoe", /^อำเภอ|^เขต|^อ\./], ["province", /^จังหวัด|^จ\.|^(?=กรุงเทพ)/]];
  const out: Partial<Record<keyof Profile, string>> = { no: t.match(/^(?:เลขที่\s*)?(\d[\d/-]*)/)?.[1] ?? "", zip };
  // ไล่ทีละคำ: เจอคำนำหน้า = เริ่มช่องใหม่ · ไม่ใช่ = ต่อท้ายช่องปัจจุบัน
  let cur: keyof Profile | null = null;
  for (const w of t.split(" ")) {
    const k = KEY.find(([, re]) => re.test(w));
    if (k) { cur = k[0]; out[cur] = w.replace(k[1], ""); } else if (cur) out[cur] = `${out[cur]} ${w}`.trim();
  }
  // "อำเภอปากเกร็ด นนทบุรี" (ไม่มีคำว่าจังหวัด)
  if (!out.province && out.amphoe?.includes(" ")) { const i = out.amphoe.lastIndexOf(" "); out.province = out.amphoe.slice(i + 1); out.amphoe = out.amphoe.slice(0, i); }
  return out as Partial<Profile>;
}
export const addressLine = (p: Profile) => {
  const bkk = /กรุงเทพ/.test(p.province);
  return [p.building && `อาคาร${p.building}`, p.room && `ห้อง ${p.room}`, p.floor && `ชั้น ${p.floor}`, p.village, p.no && `เลขที่ ${p.no}`, p.moo && `หมู่ ${p.moo}`, p.soi && `ซอย${p.soi}`, p.yaek && `แยก${p.yaek}`, p.road && `ถนน${p.road}`,
    p.tambon && `${bkk ? "แขวง" : "ตำบล"}${p.tambon}`, p.amphoe && `${bkk ? "เขต" : "อำเภอ"}${p.amphoe}`, p.province && (bkk ? p.province : `จังหวัด${p.province}`), p.zip].filter(Boolean).join(" ");
};

const TH = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const be = (p: string) => String(Number(p.slice(0, 4)) + 543);
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${be(iso)}`;
const digits = (s: string) => (s || "").replace(/\D/g, "");
/** เลข 13 หลักตามกลุ่มของแบบ เช่น [1,4,5,2,1] → "0 1055 61155 23 6" (ช่องว่าง = ขีดคั่นในแบบ) */
const grouped = (id: string, g: number[]) => { const d = digits(id); if (d.length !== 13) return ""; let i = 0; return g.map((n) => { const x = d.slice(i, i + n); i += n; return x; }).join(" "); };
const ID5 = [1, 4, 5, 2, 1], ID53_X = [66.8, 83.2, 95, 111.6, 128.3, 140.5, 152.4, 170.9, 182.7, 194.5, 206.3, 218.1, 236.4];

/* eslint-disable @typescript-eslint/no-explicit-any */
type Rect = { x: number; y: number; w: number; h: number };
type Lib = { P: typeof import("pdf-lib"); font: any };
let libs: Promise<Lib> | null = null;
const getBytes = async (n: string) => { const r = await fetch(`/rdforms/${n}`); if (!r.ok) throw new Error(`โหลดแบบ ${n} ไม่สำเร็จ`); return r.arrayBuffer(); };
function loadLibs() {
  libs ??= (async () => {
    const [P, fk, f] = await Promise.all([import("pdf-lib"), import("@pdf-lib/fontkit"), getBytes("Sarabun-Regular.ttf")]);
    return { P, font: ((fk as any).default ?? fk).create(new Uint8Array(f)) };
  })().catch((e) => { libs = null; throw e; });
  return libs;
}

/** ตัวช่วยวาดลงหน้าเดียว */
class Pen {
  constructor(private L: Lib, public page: PDFPage, public rects: Record<string, Rect[]> = {}) {}
  private layout(t: string) { return this.L.font.layout(t); }
  width(t: string, size: number) { return (this.layout(t).advanceWidth * size) / this.L.font.unitsPerEm; }
  text(t: string, x: number, y: number, size = 10, align: "l" | "c" | "r" = "l") {
    if (!t) return;
    const run = this.layout(t), k = size / this.L.font.unitsPerEm, w = run.advanceWidth * k;
    let px = align === "r" ? -w : align === "c" ? -w / 2 : 0, d = "";
    run.glyphs.forEach((g: any, i: number) => { const p = run.positions[i]; const s = g.path.scale(k, -k).translate(px + p.xOffset * k, -p.yOffset * k).toSVG(); if (s) d += s; px += p.xAdvance * k; });
    if (d) this.page.drawSvgPath(d, { x, y, color: this.L.P.rgb(0, 0, 0.35), borderWidth: 0 });
  }
  /** ย่อตัวหนังสือให้พอดีความกว้าง */
  fit(t: string, x: number, y: number, w: number, size = 10, align: "l" | "c" | "r" = "l") { let s = size; while (s > 5 && this.width(t, s) > w) s -= 0.25; this.text(t, align === "c" ? x + w / 2 : align === "r" ? x + w : x, y, s, align); }
  r(name: string, i = 0) { const r = this.rects[name]?.[i]; if (!r) throw new Error(`แบบของสรรพากรไม่มีช่อง ${name} (ไฟล์แบบอาจเปลี่ยน)`); return r; }
  field(name: string, t: string, size = 10, align: "l" | "c" | "r" = "l") { const r = this.r(name); this.fit(t ?? "", r.x + 2, r.y + r.h / 2 - size * 0.3, r.w - 4, size, align); }
  /** ช่องละตัว */
  comb(name: string, t: string, cells: number, size = 11) { const r = this.r(name), c = r.w / cells; [...t].forEach((ch, i) => { if (ch !== " ") this.text(ch, r.x + c * (i + 0.5), r.y + r.h / 2 - size * 0.32, size, "c"); }); }
  /** เครื่องหมายถูก */
  tick(r: Rect) { const { x, y, w, h } = r; this.page.drawSvgPath(`M ${w * 0.15} ${-h * 0.5} L ${w * 0.42} ${-h * 0.18} L ${w * 0.95} ${-h * 1.0}`, { x, y, borderColor: this.L.P.rgb(0, 0, 0.35), borderWidth: 1.5 }); }
  /** จำนวนเงินแยกบาท / สตางค์ · sep = เส้นคั่น · right = ขอบขวาของช่องสตางค์ */
  money(v: number, sep: number, right: number, y: number, size = 10) {
    const n = Math.round(Math.abs(v) * 100), b = Math.floor(n / 100).toLocaleString("en-US"), s = String(n % 100).padStart(2, "0");
    this.text(v < 0 ? `(${b}` : b, sep - 3, y, size, "r"); this.text(v < 0 ? `${s})` : s, (sep + right) / 2, y, size, "c");
  }
}

/** เปิดแบบต้นฉบับ อ่านพิกัดช่อง แล้วลบช่องกรอก · pages = จำนวนหน้าที่ใช้ (ด้านหลังเป็นคำชี้แจง) */
async function openForm(L: Lib, file: string) {
  const { PDFDocument: Doc, PDFName } = L.P;
  const d = await Doc.load(await getBytes(file));
  const rects: Record<string, Rect[]> = {};
  for (const f of d.getForm().getFields()) rects[f.getName()] = f.acroField.getWidgets().map((w) => { const r = w.getRectangle(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  d.getPages().forEach((p) => p.node.delete(PDFName.of("Annots")));
  d.catalog.delete(PDFName.of("AcroForm"));
  return { d, rects };
}
const toBlob = async (d: PDFDocument) => new Blob([new Uint8Array(await d.save())], { type: "application/pdf" });
/** ช่องติ๊กเดือน: หาเดือน m (1–12) จากตำแหน่งในแบบ (เรียงลงก่อน แล้วไปขวา ทีละ 3) */
function monthRect(rs: Rect[], m: number) {
  const cols = [...rs].sort((a, b) => a.x - b.x), g = Math.floor((m - 1) / 3), col = cols.slice(g * 3, g * 3 + 3).sort((a, b) => b.y - a.y);
  return col[(m - 1) % 3];
}

/* ---------------- ภ.พ.30 ---------------- */
export type PP30Data = { period: string; salesTotal: number; zero: number; exempt: number; vatOut: number; buyBase: number; vatIn: number; carry: number; surcharge: number; penalty: number };
/** ช่อง 4, 8–12, 15, 16 ตามสูตรในแบบ */
export function pp30Calc(x: PP30Data) {
  const l4 = r2(x.salesTotal - x.zero - x.exempt), diff = r2(x.vatOut - x.vatIn), l8 = Math.max(0, diff), l9 = Math.max(0, -diff);
  const l11 = Math.max(0, r2(l8 - x.carry)), l12 = l8 > 0 ? Math.max(0, r2(x.carry - l8)) : r2(l9 + x.carry), extra = r2(x.surcharge + x.penalty), net = r2(l11 + extra - l12);
  return { l4, l8, l9, l11, l12, l15: Math.max(0, net), l16: Math.max(0, -net) };
}
export async function makePP30(pf: Profile, x: PP30Data): Promise<Blob> {
  const L = await loadLibs(), { d, rects } = await openForm(L, "pp30.pdf"), p = new Pen(L, d.getPage(0), rects), c = pp30Calc(x);
  p.comb("Text1.0", grouped(pf.taxId, ID5), 17); p.comb("Text1.1", pf.branchNo, 5);
  p.field("Text1.01", pf.name); p.field("Text1.3", pf.place || pf.name);
  ([["Text1.4", pf.building], ["Text1.5", pf.room], ["Text1.6", pf.floor], ["Text1.7", pf.village], ["Text1.8", pf.no], ["Text1.9", pf.moo], ["Text1.10", pf.soi], ["Text1.11", pf.yaek], ["Text1.111", pf.road], ["Text1.12", pf.tambon], ["Text1.13", pf.amphoe], ["Text1.14", pf.province], ["Text1.16", pf.phone]] as [string, string][]).forEach(([k, v]) => p.field(k, v));
  p.comb("Text1.15", pf.zip, 5);
  const top = (n: string) => [...rects[n]].sort((a, b) => b.y - a.y), left = (n: string) => [...rects[n]].sort((a, b) => a.x - b.x);
  if (pf.vatMode === "joint") { p.tick(top("Radio Button4")[1]); p.tick(left("Radio Button6")[0]); }
  if (pf.vatMode === "separate") { p.tick(top("Radio Button4")[0]); if (pf.branchNo === "00000") p.tick(left("Radio Button5")[0]); else { p.tick(left("Radio Button5")[1]); p.comb("Text1.19", pf.branchNo, 5); } }
  p.tick(left("Radio Button7")[0]); // ยื่นปกติ
  p.field("Text1.22", be(x.period), 10, "c"); p.tick(monthRect(rects["Radio Button3"], Number(x.period.slice(5, 7))));
  const A = (f: string, v: number, box: "a" | "b", always = false) => { if (!v && !always) return; const r = p.r(f); p.money(v, box === "a" ? 419.5 : 538, box === "a" ? 437 : 555.5, r.y + r.h / 2 - 3.5, 11); };
  A("Text2.1", x.salesTotal, "a", true); A("Text2.2", x.zero, "a"); A("Text2.3", x.exempt, "a"); A("Text2.4", c.l4, "a", true); A("Text2.5", x.vatOut, "b", true);
  A("Text2.6", x.buyBase, "a", true); A("Text2.7", x.vatIn, "b", true); A("Text2.8", c.l8, "b"); A("Text2.9", c.l9, "b"); A("Text2.10", x.carry, "b");
  A("Text2.11", c.l11, "a"); A("Text2.12", c.l12, "a"); A("Text2.13", x.surcharge, "a"); A("Text2.14", x.penalty, "a"); A("Text2.15", c.l15, "b"); A("Text2.16", c.l16, "b");
  if (c.l12 > 0) p.tick(p.r("Radio Button12")); else p.tick(p.r("Radio Button11"));
  p.field("Text2.19", pf.signer, 10, "c");
  return toBlob(d);
}

/* ---------------- ภ.ง.ด.3 / 53 และใบแนบ ---------------- */
export type WhtRow = { id: string; date: string; vendor: string; taxId: string; branchNo: string; address: string; desc: string; rate: number; base: number; tax: number; pv: string };
export type WhtPerson = { seq: number; vendor: string; taxId: string; branchNo: string; address: string; pays: WhtRow[] };
/** รวมตามผู้ถูกหัก (1 ลำดับใส่ได้ 3 รายการจ่าย · เกินขึ้นลำดับใหม่) · ลำดับนี้ใช้ในหนังสือรับรอง 50 ทวิ ด้วย */
export function whtPersons(rows: WhtRow[]): WhtPerson[] {
  const m = new Map<string, WhtRow[]>(); rows.forEach((r) => { const k = digits(r.taxId) || r.vendor; m.set(k, [...(m.get(k) ?? []), r]); });
  const out: WhtPerson[] = [];
  m.forEach((ps) => { for (let i = 0; i < ps.length; i += 3) { const a = ps[0]; out.push({ seq: out.length + 1, vendor: a.vendor, taxId: a.taxId, branchNo: a.branchNo, address: a.address, pays: ps.slice(i, i + 3) }); } });
  return out;
}
export async function makePnd(kind: "3" | "53", pf: Profile, period: string, rows: WhtRow[]): Promise<Blob> {
  const L = await loadLibs(), persons = whtPersons(rows), sheets = Math.max(1, Math.ceil(persons.length / 6));
  const base = r2(rows.reduce((n, r) => n + r.base, 0)), tax = r2(rows.reduce((n, r) => n + r.tax, 0));
  const { d, rects } = await openForm(L, `pnd${kind}.pdf`), p = new Pen(L, d.getPage(0), rects), k3 = kind === "3";
  p.comb("Text1.0", grouped(pf.taxId, ID5), 17); p.comb("Text1.1", pf.branchNo, 5); p.field("Text1.2", pf.name);
  ([["Text1.3", pf.building], ["Text1.4", pf.room], ["Text1.5", pf.floor], ["Text1.6", pf.village], ["Text1.7", pf.no], ["Text1.8", pf.moo], ["Text1.9", pf.soi], ["Text1.10", pf.yaek], ["Text1.11", pf.road], ["Text1.12", pf.tambon], ["Text1.13", pf.amphoe], ["Text1.14", pf.province]] as [string, string][]).forEach(([k, v]) => p.field(k, v));
  p.comb("Text1.15", pf.zip, 5);
  p.field(k3 ? "Text1.18" : "Text1.17", be(period), 10, "c"); p.tick(monthRect(rects["Radio Button10"], Number(period.slice(5, 7))));
  // ยื่นปกติ · มาตรา 3 เตรส · มีใบแนบ
  const left = (n: string) => [...rects[n]].sort((a, b) => a.x - b.x)[0], topOf = (n: string) => [...rects[n]].sort((a, b) => b.y - a.y)[0];
  p.tick(left(k3 ? "Radio Button0" : "Radio Button2")); p.tick(k3 ? left("Radio Button2") : topOf("Radio Button0")); p.tick(topOf("Radio Button3"));
  p.field("Text1.19", String(new Set(rows.map((r) => digits(r.taxId) || r.vendor)).size), 10, "c"); p.field("Text1.20", String(sheets), 10, "c");
  const S = k3 ? [509, 527] : [496.4, 514], M = (f: string, v: number) => { const r = p.r(f); p.money(v, S[0], S[1], r.y + r.h / 2 - 3.5, 11); };
  M("Text2.1", base); M("Text2.2", tax); M("Text2.4", tax);
  p.field("Text2.23", pf.signer, 10, "c"); p.field("Text2.24", pf.position, 10, "c");
  // ใบแนบ: แผ่นละ 6 ราย
  const AP = k3 ? [687.3, 707.3] : [686.4, 706], AT = k3 ? [784.5, 803] : [783.6, 802];
  for (let s = 0; s < sheets; s++) {
    const a = await openForm(L, `pnd${kind}-attach.pdf`), q = new Pen(L, a.d.getPage(0), a.rects), list = persons.slice(s * 6, s * 6 + 6);
    q.comb("Text1.0", grouped(pf.taxId, ID5), 17); q.comb("Text1.1", pf.branchNo, 5); q.field("Text1.2", String(s + 1), 10, "c"); q.field("Text1.3", String(sheets), 10, "c");
    let sb = 0, st = 0;
    list.forEach((w, i) => {
      // แถวที่ 1 ของใบแนบใช้ชื่อช่องเลขเลื่อนจากแถวอื่น → อ้างตำแหน่งจากช่องเลขผู้เสียภาษีของแถวแทน
      const n = i + 1, id = k3 ? (i ? `Text${n}.1` : "Text1.4") : `Text${n}.5`, r0 = q.r(id);
      q.text(String(w.seq), 40, r0.y + 5, 10, "c");
      // ภ.ง.ด.53: กล่องเลขในแบบไม่ห่างเท่ากัน ใช้จุดกึ่งกลางของแต่ละกล่อง
      if (k3) q.comb(id, grouped(w.taxId, ID5), 17);
      else if (digits(w.taxId).length === 13) [...digits(w.taxId)].forEach((ch, j) => q.text(ch, ID53_X[j], r0.y + r0.h / 2 - 3.5, 11, "c"));
      if (k3) {
        const cut = w.vendor.trim().lastIndexOf(" "), f1 = cut > 0 ? w.vendor.slice(0, cut) : w.vendor, f2 = cut > 0 ? w.vendor.slice(cut + 1) : "";
        q.fit(f1, 77, r0.y - 12, 165, 10); q.fit(f2, 278, r0.y - 12, 124, 10); q.fit(w.address, 82, r0.y - 29, 318, 9);
      } else { q.comb(`Text${n}.9`, w.branchNo, 5); q.fit(w.vendor, 75, r0.y - 10, 262, 9.5); q.fit(w.address, 81, r0.y - 21, 256, 8.5); }
      w.pays.forEach((x, j) => {
        const y = k3 ? r0.y + 5 - j * 16.7 : r0.y - 10 - j * 10.6, z = k3 ? 9 : 8.5;
        q.fit(dmy(x.date), 406, y, 58, z, "c"); q.fit(x.desc, 470, y, 108, z); q.text(String(x.rate), k3 ? 594 : 593, y, z, "c");
        q.money(x.base, AP[0], AP[1], y, z); q.money(x.tax, AT[0], AT[1], y, z); q.text("1", 813, y, z, "c");
        sb = r2(sb + x.base); st = r2(st + x.tax);
      });
    });
    const yT = k3 ? 141 : 158; q.money(sb, AP[0], AP[1], yT, 10); q.money(st, AT[0], AT[1], yT, 10);
    q.field("Text9.1", pf.signer, 10, "c"); q.field("Text9.2", pf.position, 10, "c");
    const [pg] = await d.copyPages(a.d, [0]); d.addPage(pg);
  }
  return toBlob(d);
}

/* ---------------- หนังสือรับรอง 50 ทวิ (ฉบับที่ 1 และ 2) ---------------- */
export async function makeCert(pf: Profile, x: WhtRow, seq: number, pnd: "3" | "53"): Promise<Blob> {
  const L = await loadLibs(), { d, rects } = await openForm(L, "cert50.pdf"), p = new Pen(L, d.getPage(0), rects);
  p.field("run_no", x.pv, 9); p.comb("id1", grouped(pf.taxId, ID5), 17); p.field("name1", pf.name); p.field("add1", addressLine(pf));
  p.comb("id1_2", grouped(x.taxId, ID5), 17); p.field("name2", x.vendor); p.field("add2", x.address); p.field("item", String(seq), 11, "c");
  p.tick(p.r(pnd === "3" ? "chk4" : "chk7"));
  const y5 = p.r("date14.0").y + 5, yT = p.r("pay1.14").y + 5;
  p.field("date14.0", dmy(x.date), 10, "c"); p.money(x.base, 475, 489.5, y5, 10); p.money(x.tax, 546.4, 560, y5, 10);
  p.money(x.base, 475, 489.5, yT, 10); p.money(x.tax, 546.4, 560, yT, 10);
  p.field("total", `(${bahtText(x.tax)})`, 11, "c"); p.tick(p.r("chk8"));
  p.field("date_pay", String(Number(x.date.slice(8, 10))), 10, "c"); p.field("month_pay", TH[Number(x.date.slice(5, 7)) - 1], 10, "c"); p.field("year_pay", be(x.date), 10, "c");
  const [copy] = await d.copyPages(d, [0]); d.addPage(copy);
  return toBlob(d);
}

/* ---------------- รายงานภาษีขาย / ภาษีซื้อ ---------------- */
export type VatRow = { date: string; no: string; name: string; taxId: string; branchNo: string; base: number; vat: number };
/** สาขาของคู่ค้าเป็นเลข 5 หลัก: "สำนักงานใหญ่" → 00000 · "สาขาที่ 00001" → 00001 · ไม่มีเลขผู้เสียภาษี = ว่าง */
export const branch5 = (b: string | null | undefined, taxId?: string | null) => { if (!digits(taxId ?? "")) return ""; const n = digits(b ?? ""); return n ? n.padStart(5, "0").slice(-5) : !b || /ใหญ่/.test(b) ? "00000" : ""; };
/** sections = สถานประกอบการละชุด (รายงานต้องทำแยกรายสถานประกอบการ) · เลขหน้านับใหม่ทุกชุด */
export async function makeVatReport(kind: "sale" | "buy", period: string, sections: { pf: Profile; rows: VatRow[] }[]): Promise<Blob> {
  const L = await loadLibs(), d = await L.P.PDFDocument.create();
  for (const s of sections) drawVatReport(L, d, kind, s.pf, period, s.rows);
  return toBlob(d);
}
function drawVatReport(L: Lib, d: PDFDocument, kind: "sale" | "buy", pf: Profile, period: string, rows: VatRow[]) {
  const sale = kind === "sale", N = 30, pages = Math.max(1, Math.ceil(rows.length / N));
  // คอลัมน์: ลำดับ | วันที่ | เลขที่ | ชื่อ | เลขผู้เสียภาษี | สถานประกอบการ | มูลค่า | ภาษี
  const C = [28, 52, 104, 188, 322, 398, 440, 506, 567.3], H = 17, TOP = 652, ink = L.P.rgb(0.35, 0.35, 0.35);
  for (let g = 0; g < pages; g++) {
    const page = d.addPage([595.28, 841.89]), p = new Pen(L, page), part = rows.slice(g * N, g * N + N);
    const line = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.6, color: ink });
    const boxes = (t: string, x: number, y: number, n: number) => { for (let i = 0; i < n; i++) { page.drawRectangle({ x: x + i * 13, y, width: 13, height: 14, borderWidth: 0.6, borderColor: ink }); if (t[i]) p.text(t[i], x + i * 13 + 6.5, y + 3.5, 10, "c"); } };
    p.text(sale ? "รายงานภาษีขาย" : "รายงานภาษีซื้อ", 297.6, 800, 15, "c"); p.text(`หน้า ${g + 1} / ${pages}`, 567, 800, 9, "r");
    p.text(`เดือนภาษี ${TH[Number(period.slice(5, 7)) - 1]}  ปี ${be(period)}`, 297.6, 780, 12, "c");
    p.fit(`ชื่อผู้ประกอบการ  ${pf.name}`, 28, 756, 242, 11); p.text("เลขประจำตัวผู้เสียภาษีอากร", 392, 756, 10, "r"); boxes(digits(pf.taxId), 398, 752, 13);
    p.fit(`ชื่อสถานประกอบการ  ${pf.place || pf.name}`, 28, 732, 270, 11);
    const hq = pf.branchNo === "00000", bx = (x: number, on: boolean) => { page.drawRectangle({ x, y: 728, width: 12, height: 12, borderWidth: 0.6, borderColor: ink }); if (on) p.tick({ x, y: 728, w: 12, h: 12 }); };
    bx(330, hq); p.text("สำนักงานใหญ่", 346, 731, 10); bx(420, !hq && !!pf.branchNo); p.text("สาขาที่", 436, 731, 10); boxes(hq ? "" : pf.branchNo, 472, 727, 5);
    // หัวตาราง
    const h1 = 706, mid = 680; line(C[0], h1, C[8], h1); line(C[0], TOP, C[8], TOP); line(C[1], mid, C[3], mid);
    const hd = (t: string[], a: number, b: number, y: number) => t.forEach((s, i) => p.fit(s, a + 1, y - i * 11, b - a - 2, 9, "c"));
    hd(["ลำดับ", "ที่"], C[0], C[1], 690); hd(["ใบกำกับภาษี"], C[1], C[3], 690); hd(["วัน เดือน ปี"], C[1], C[2], 664); hd(["เล่มที่ / เลขที่"], C[2], C[3], 664);
    hd(sale ? ["ชื่อผู้ซื้อสินค้า /", "ผู้รับบริการ"] : ["ชื่อผู้ขายสินค้า /", "ผู้ให้บริการ"], C[3], C[4], 690); hd(["เลขประจำตัวผู้เสียภาษี", sale ? "ของผู้ซื้อสินค้า /" : "ของผู้ขายสินค้า /", sale ? "ผู้รับบริการ" : "ผู้ให้บริการ"], C[4], C[5], 694);
    hd(["สถาน", "ประกอบการ"], C[5], C[6], 690); hd(["มูลค่าสินค้า", "หรือบริการ"], C[6], C[7], 690); hd(["จำนวนเงิน", "ภาษีมูลค่าเพิ่ม"], C[7], C[8], 690);
    const bot = TOP - N * H;
    part.forEach((r, i) => {
      const y = TOP - (i + 1) * H + 5; line(C[0], y - 5, C[8], y - 5);
      p.text(String(g * N + i + 1), (C[0] + C[1]) / 2, y, 8.5, "c"); p.text(dmy(r.date), (C[1] + C[2]) / 2, y, 8.5, "c"); p.fit(r.no, C[2] + 2, y, C[3] - C[2] - 4, 8.5); p.fit(r.name, C[3] + 2, y, C[4] - C[3] - 4, 8.5);
      p.fit(digits(r.taxId), C[4] + 2, y, C[5] - C[4] - 4, 8.5, "c"); p.text(r.branchNo, (C[5] + C[6]) / 2, y, 8.5, "c"); num(p, r.base, C[7] - 2, y, C[7] - C[6] - 4); num(p, r.vat, C[8] - 2, y, C[8] - C[7] - 4);
    });
    C.forEach((x, i) => line(x, i === 2 ? mid : h1, x, bot)); line(C[0], bot, C[8], bot);
    const tot = (label: string, list: VatRow[], y: number) => { p.text(label, C[6] - 4, y + 5, 9.5, "r"); num(p, r2(list.reduce((n, r) => n + r.base, 0)), C[7] - 2, y + 5, C[7] - C[6] - 4); num(p, r2(list.reduce((n, r) => n + r.vat, 0)), C[8] - 2, y + 5, C[8] - C[7] - 4); line(C[6], y, C[8], y); [C[6], C[7], C[8]].forEach((x) => line(x, y + H, x, y)); };
    if (pages > 1) tot("รวมหน้านี้", part, bot - H);
    if (g === pages - 1) tot(pages > 1 ? "รวมทั้งสิ้น" : "รวม", rows, bot - H * (pages > 1 ? 2 : 1));
    p.text("สถานประกอบการ: 00000 = สำนักงานใหญ่ · 00001 = สาขาที่ 1 · ตามแบบแนบท้ายประกาศอธิบดีกรมสรรพากรเกี่ยวกับภาษีมูลค่าเพิ่ม (ฉบับที่ 202)", 28, 30, 7.5);
  }
}
const num = (p: Pen, v: number, right: number, y: number, w: number) => { const t = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); p.fit(v < 0 ? `(${t})` : t, right - w, y, w, 8.5, "r"); };
