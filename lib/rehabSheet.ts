import type { PhysioBlock, PhysioCase, PlanSlots, Slot } from "./physio";
import { packSlots } from "./physio";
import { DISC_TH, type Disc } from "./roles";

/**
 * ตารางทีมฟื้นฟูจาก Google Sheet (24 ธ.ค. 2569 · เริ่มที่ลาดพร้าว 71) · ทางเดียว ชีต → ระบบ
 *  ไฟล์นี้ไม่แตะฐานข้อมูล: อ่านแท็บ (parseTab) → จับคู่ชื่อ (resolve) → วางทับตารางตอนอ่าน (overlay) → เทียบก่อน/หลัง (diffDays)
 *  วันที่มีในชีต = ชีตเป็นหลัก (แผนที่เก็บในคอร์สของวันนั้นไม่ใช้ แต่ไม่ถูกลบ · ปิดการเชื่อม = กลับมาเหมือนเดิม)
 *  ไม่เดา: ชื่อที่จับคู่ไม่ได้ / คอร์สที่ไม่รู้ว่าอันไหน แสดงเป็นช่วงไม่ว่าง และขึ้นรายการให้หัวหน้าเลือก
 *
 *  รูปแบบชีต: แถว 1 วันที่ (ช่องแรกของวัน) · แถว 2 หน่วย · แถว 3 ชื่อเล่น · แถว 4 เวลางาน · แถว 5 ลงไป ช่องละ 15 นาที (คอลัมน์ A = เวลา)
 *  นัด = "ห้อง ชื่อ" / "PT 17/30" / ห้องที่ทำ / หมายเหตุ · ความยาว = ช่องที่สีพื้นเดียวกันต่อเนื่อง · งานอื่น = ช่องที่รวมกัน (merge)
 */
/** สาขาที่ใช้ชีตได้ */
export const SHEET_BRANCHES = ["ลาดพร้าว 71"];
export const SHEET_LOCK = "วันนี้ใช้ตารางจาก Google Sheet · แก้ที่ชีต แล้วตารางในระบบเปลี่ยนตามเอง";

/** ข้อมูล 1 แท็บที่สคริปต์ในชีตส่งมา · merges = [แถว, คอลัมน์, จำนวนแถว, จำนวนคอลัมน์] (นับจาก 0) · bg = สีพื้นของแต่ละช่อง */
export type SheetTab = { gid: string; name: string; values: string[][]; merges?: number[][]; bg?: (string | number)[][] };
export type SheetAppt = { service?: string; nick: string; unit: string; s: number; e: number; room: string; name: string; no: string; total: number | null; place: string; memo: string; cell: string; /** คนไข้ OPD: ช่องนัดไม่มีเลขห้อง */ opd?: boolean };
/** s/e ว่าง = ทั้งวัน */
export type SheetBusy = { nick: string; unit: string; s: number | null; e: number | null; text: string; cell: string };
export type SheetBad = { cell: string; why: string };
export type SheetDay = { date: string; appts: SheetAppt[]; busy: SheetBusy[]; bad: SheetBad[]; nicks: { nick: string; unit: string }[]; /** รุ่นของกติกาอ่าน (SHEET_V) */ v?: number };
/** กติกาอ่านเปลี่ยน = เพิ่มเลขนี้ · วันที่เก็บไว้ด้วยรุ่นเก่าไม่เอามาเทียบเพื่อแจ้งเตือน (ไม่งั้นนัดเดิมจะขึ้นว่าเพิ่งเพิ่ม) */
export const SHEET_V = 3;

const clean = (v: unknown) => String(v ?? "").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").trim();
const one = (v: string) => v.replace(/\n+/g, " ").trim();
/** เบอร์โทรไม่เก็บเข้าระบบ */
const noPhone = (v: string) => v.replace(/(?:โทร[.\s]*)?(?:\+?66|0)[\d][\d\s-]{6,}\d/g, "").replace(/\s{2,}/g, " ").trim();
export const colName = (c: number) => { let s = ""; for (let n = c + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const timeOf = (v: string) => { const m = /^(\d{1,2})\s*[.:]\s*(\d{2})/.exec(v); const t = m ? Number(m[1]) * 60 + Number(m[2]) : NaN; return t >= 0 && t < 1440 ? t : null; };

const MONTHS = ["มค", "กพ", "มีค", "เมย", "พค", "มิย", "กค", "สค", "กย", "ตค", "พย", "ธค"];
const DAYS = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์"];
const iso = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
const yearOf = (y: number) => (y >= 2400 ? y - 543 : y >= 1900 ? y : y >= 50 ? y + 2500 - 543 : y + 2000);
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** ช่วงวันของแท็บจากชื่อ เช่น "20 ธ.ค 69 - 26 ธ.ค 69" · อ่านไม่ออก = null (นับ 7 วันถึงวันสุดท้าย กันพิมพ์ปีผิดในวันแรก) */
export function tabRange(name: string): [string, string] | null {
  const hit = [...clean(name).matchAll(/(\d{1,2})\s*([ก-ฮเ-ไ])\s*\.?\s*([ก-๙])\.?\s*([ก-ฮ])?\.?\s*(\d{2,4})?/g)].map((m) => ({ d: Number(m[1]), m: MONTHS.indexOf([m[2], m[3], m[4]].join("")) + 1, y: m[5] ? yearOf(Number(m[5])) : null }))
    .filter((x) => x.m > 0);
  const last = hit[hit.length - 1];
  if (!last?.y) return null;
  const end = iso(last.y, last.m, last.d);
  return !end ? null : hit.length > 1 ? [plus(end, -6), end] : [end, plus(end, 6)];
}

const NAME = /^(\d{3}(?:\/\d{1,2})?)\s*([^\d\s/+(][\s\S]*)$/;
const COUNT = /^([A-Za-z.\s]*?)\s*(\d{1,3}(?:\s*[+,]\s*\d{1,3}){0,3})\s*\/\s*(\d{1,3})(?!\d)\s*([\s\S]*)$/;
// ประเภทบริการอยู่หน้าเลขครั้ง แยกจากหน่วยงานของนักบำบัด (เช่น IPD)
const serviceOf = (prefix?: string) => {
  const label = prefix?.trim().toUpperCase().replace(/\./g, "").replace(/\s+/g, " ");
  return label?.replace(/\s/g, "") === "PMS" ? "PMS" : label || undefined;
};
const PLACE = /^\(|ห้อง|ชั้น|ยิม|ธารา|สระ|เตียง/;
/** เบอร์โทรที่อยู่ช่องของตัวเอง (081-…) ไม่ใช่ "ห้อง ชื่อ" */
const isName = (v: string) => NAME.test(v) && !/\n/.test(v) && /[ก-๙a-z]/i.test(v) && !/^0\d[\d\s-]{7,}/.test(v);
const isOff = (v: string) => /^(off|หยุด|ลา|vac(ation)?|วันหยุด)$/i.test(v.replace(/[.\s]/g, ""));
/** งานนอกสถานที่: ไม่เก็บชื่อคนไข้ บอกแค่ว่าไม่ว่าง */
const outside = (unit: string) => (/home/i.test(unit) ? "งาน Home" : "");
/** เลขครั้งในช่องคนไข้ OPD (ครั้งที่ไม่เกินจำนวนคอร์ส · ห้อง 202/1 ไม่ใช่เลขครั้ง): "62/75" "PT 10/75" "(64-65/75)" · ไม่ใช่วันที่ 01/12/2569 */
const OCOUNT = /(?<![\d/])(\d{1,3})(?:\s*[-+,]\s*(\d{1,3}))?\s*\/\s*(\d{1,3})(?![\d/]|\s*\/)/g;
/** คำที่ไม่ใช่ส่วนของชื่อ (ชื่อจบตรงนี้) */
const NOTNAME = /^(ทำ|ลงนัด|ลงคิว|ลงข้อมูล|ลงเอกสาร|นัด|โทร|ปวด|ตึง|ชา(?=ข้อ|มือ|ขา|แขน)|หมอนรอง|ครั้งละ|เวลา|คนไข้|เคส|คอร์ส|ตัดคอร์ส|ห้อง|นาที|วันที่|ซ้ำ|จาก|รอ|แจ้ง|ต้องการ|ใช้|ฟื้นฟู|ราวน|ประชุม|ฝึก|ปิด|หยุด|โปร|ประเมิน|สวัสดิการ)/;
/**
 * ช่องนัดของคนไข้ OPD (ไม่มีเลขห้อง · 25 ธ.ค. 2569): บรรทัดแรก = ชื่อ แล้วตามด้วย ลงนัด… / 62/75 / OPD / CF / อาการ / เบอร์โทร (ไม่เก็บเบอร์)
 *  ไม่เดา: ต้องขึ้นต้นด้วย คุณ หรือ NEW หรือมีเลขครั้ง / OPD / CF / ลงนัด / เบอร์โทร · ไม่งั้นเป็นงานอื่น (ประชุม ราวน์)
 */
export function opdCard(raw: string): { service?: string; name: string; no: string; total: number | null; place: string; memo: string } | null {
  const L = raw.split("\n").map((x) => x.trim()).filter(Boolean), top = (L[0] ?? "").replace(/^["'\s]*(?:(?:new|opd)\b[\s:]*)*/i, ""), isNew = /^["'\s]*new\b/i.test(L[0] ?? ""), khun = /^(คุณ|นาย|นาง|น\.ส\.|ด\.[ชญ]\.)/.test(top);
  const rest = [top, ...L.slice(1)].join("\n"), counts = [...rest.matchAll(OCOUNT)].filter((m) => Number(m[2] ?? m[1]) <= Number(m[3]) && Number(m[1]) > 0);
  if (!isNew && !khun && (/\d{1,2}[.:]\d{2}(?!\d)/.test(top) || !(counts.length || /\b(OPD|CF)\b/i.test(rest) || /ลงนัด|จาก\s*IPD/.test(rest) || noPhone(rest) !== rest.replace(/\s{2,}/g, " ").trim()))) return null;
  const word = (t: string) => /^[ก-๙.]+$/.test(t) && !NOTNAME.test(t), toks = top.split(/\s+/), max = toks[0] === "คุณ" ? 4 : 3;
  let n = 0;
  while (n < toks.length && n < max && word(toks[n])) n++;
  if (!n || (n === 1 && toks[0] === "คุณ")) return null;
  // นามสกุลอยู่บรรทัดถัดไป
  const down = khun && n === 1 && toks.length === 1 && !!L[1] && word(L[1]) && !/ปวด|เสื่อม|อักเสบ|ผ่าตัด|ไหล่|เข่า/.test(L[1]), name = [...toks.slice(0, n), ...(down ? [L[1]] : [])].join(" ");
  const total = counts.length ? Number(counts[0][3]) : null, same = counts.filter((m) => Number(m[3]) === total), no = [...new Set(same.flatMap((m) => [m[1], ...(m[2] ? [m[2]] : [])]))].slice(0, 4).join("+");
  const more = [...(isNew ? ["NEW"] : []), toks.slice(n).join(" "), ...L.slice(down ? 2 : 1)].map((x) => noPhone(x.replace(OCOUNT, "").replace(/\(\s*\)/g, "")).replace(/^(?:(?:PMS|PT|OT|ST|SLP|SS|T?CM|Music|HD|OPD|ทำ)\s*)+$/i, "").trim()).filter(Boolean), pl = more.findIndex((x) => /^\(?\s*(ห้อง|ชั้น|ยิม|สระ|เตียง)/.test(x));
  const prefix = counts.length ? rest.slice(0, counts[0].index).match(/\b(P\.?\s*M\.?\s*S\.?|PT(?:\s+OT)?|OT|ST|SLP|SS|T?CM|Music|HD)\s*\(?\s*$/i)?.[1] : undefined;
  return { service: serviceOf(prefix), name: name.slice(0, 80), no, total, place: pl >= 0 ? more[pl].slice(0, 60) : "", memo: more.filter((_, x) => x !== pl).join(" · ").slice(0, 200) };
}

/** อ่าน 1 แท็บ · ไม่ใช่แท็บตาราง = null · วันที่ไม่ตรงกับชื่อแท็บ (คัดลอกแท็บแล้วยังไม่แก้วันที่) = ไม่รับวันนั้น แจ้งใน bad */
export function parseTab(tab: SheetTab): { days: SheetDay[]; bad: SheetBad[] } | null {
  const V = (Array.isArray(tab.values) ? tab.values : []).slice(0, 120).map((r) => (Array.isArray(r) ? r.slice(0, 400).map(clean) : []));
  if (V.length < 6) return null;
  const W = Math.max(...V.map((r) => r.length)), bad: SheetBad[] = [], range = tabRange(tab.name);
  const at = (r: number, c: number) => V[r]?.[c] ?? "";
  const heads: { c: number; date: string }[] = [];
  for (let c = 1; c < W; c++) {
    const m = /(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{2,4})/.exec(at(0, c));
    if (!m) continue;
    const date = iso(yearOf(Number(m[3])), Number(m[2]), Number(m[1])), cell = `${colName(c)}1`;
    const day = DAYS.findIndex((x) => at(0, c).includes(x));
    if (!date) bad.push({ cell, why: "วันที่ไม่มีจริง" });
    else if (range && (date < range[0] || date > range[1])) bad.push({ cell, why: "วันที่ไม่ตรงกับชื่อแท็บ · ยังไม่นำวันนี้เข้าระบบ" });
    else if (day >= 0 && day !== new Date(`${date}T00:00:00Z`).getUTCDay()) bad.push({ cell, why: "ชื่อวันไม่ตรงกับวันที่ · ยังไม่นำวันนี้เข้าระบบ" });
    else if (heads.some((h) => h.date === date)) bad.push({ cell, why: "วันที่ซ้ำกับวันอื่นในแท็บ · ยังไม่นำวันนี้เข้าระบบ" });
    else { heads.push({ c, date }); continue; }
    heads.push({ c, date: "" });
  }
  if (!heads.length) return null;
  // เวลาของแต่ละแถว · แถวว่างช่วงพักเที่ยง = ไม่มีเวลา
  const T = V.map((r, i) => (i < 4 ? null : timeOf(r[0] ?? "")));
  // แถวที่ไม่ได้พิมพ์เวลา (รวมช่วงพักเที่ยง): เติมเมื่อจำนวนแถวตรงกับเวลาที่หายไปพอดี
  for (let i = 5, p = -1; i <= T.length; i++) {
    if (T[i - 1] !== null) p = i - 1;
    if (T[i] === null || T[i] === undefined || p < 0 || i - p < 2) continue;
    if (T[i]! - T[p]! === 15 * (i - p)) for (let x = p + 1; x < i; x++) T[x] = T[p]! + 15 * (x - p);
  }
  const rows = T.flatMap((t, i) => (t === null ? [] : [i]));
  if (rows.length < 8) return null;
  /** เวลาจบของแถว = แถวถัดไปที่มีเวลา ถ้าห่าง 15 นาที · ไม่งั้น +15 */
  const endOf = (r: number) => T[r]! + 15;
  const span = new Map<string, number>();
  for (const m of tab.merges ?? []) if (Array.isArray(m) && m[2] > 1) span.set(`${m[0]},${m[1]}`, Math.min(m[2], 60));
  const color = (r: number, c: number) => { const x = tab.bg?.[r]?.[c]; return x === undefined || x === null || /^#?(f{6}|0|)$/i.test(String(x)) ? "" : String(x); };

  const days: SheetDay[] = [];
  heads.forEach((h, k) => {
    if (!h.date) return;
    const day: SheetDay = { date: h.date, appts: [], busy: [], bad: [], nicks: [], v: SHEET_V };
    for (let c = h.c; c < (heads[k + 1]?.c ?? W); c++) {
      const unit = one(at(1, c)).slice(0, 40), nick = one(at(2, c)).slice(0, 40), hrs = one(at(3, c));
      if (/ความงาม/.test(unit)) continue;
      const filled = rows.filter((r) => at(r, c)), out = outside(unit);
      if (!nick) { if (filled.length && unit && !out) day.bad.push({ cell: `${colName(c)}3`, why: "คอลัมน์นี้ไม่มีชื่อนักบำบัด" }); continue; }
      day.nicks.push({ nick, unit });
      if (isOff(nick) || isOff(hrs)) { day.busy.push({ nick, unit, s: null, e: null, text: "หยุด", cell: `${colName(c)}4` }); }
      for (let r = 4; r < V.length; r++) if (T[r] === null && at(r, c) && !out) day.bad.push({ cell: `${colName(c)}${r + 1}`, why: "แถวนี้ไม่มีเวลาในคอลัมน์ A" });
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i], v = at(r, c), cell = `${colName(c)}${r + 1}`;
        if (!v) continue;
        const next = (j: number) => (j < rows.length && T[rows[j]] === T[rows[j - 1]]! + 15 ? rows[j] : -1);
        if (isName(v)) {
          // การ์ดนัด: เก็บข้อความต่อเนื่องจนเจอช่องว่างหรือชื่อคนถัดไป แล้วต่อช่องว่างที่สีพื้นเดียวกัน (รวมไม่เกิน 4 ช่อง)
          const [, room, name] = NAME.exec(v)!, rest: string[] = [], bg = color(r, c);
          let j = i + 1;
          for (let x = next(j); x >= 0 && at(x, c) && !isName(at(x, c)) && j - i < 8; x = next(++j)) rest.push(at(x, c));
          for (let x = next(j); bg && x >= 0 && !at(x, c) && color(x, c) === bg && j - i < 4; x = next(++j));
          const last = rows[j - 1], cnt = rest.map((x) => COUNT.exec(one(x))).findIndex(Boolean), m = cnt >= 0 ? COUNT.exec(one(rest[cnt]))! : null;
          const more = [...(m?.[4] ? [m[4]] : []), ...rest.filter((_, x) => x !== cnt).map(one)].filter(Boolean);
          const pl = more.findIndex((x) => PLACE.test(x));
          day.appts.push({ nick, unit, service: serviceOf(m?.[1]), s: T[r]!, e: endOf(last), room, name: noPhone(one(name)).slice(0, 80), no: m ? m[2].replace(/\s+/g, "") : "", total: m ? Number(m[3]) : null,
            place: pl >= 0 ? more[pl].slice(0, 60) : "", memo: noPhone(more.filter((_, x) => x !== pl).join(" · ")).slice(0, 200), cell });
          i = j - 1;
        } else {
          // งานอื่น (IC · ราวน์วอร์ด · ประชุม): ความยาว = ช่องที่รวมกัน · ข้อความต่อเนื่องในช่องถัดไปนับเป็นเรื่องเดียวกัน
          const parts = [v];
          let j = i + 1;
          const wide = span.get(`${r},${c}`);
          if (wide) { while (next(j) >= 0 && next(j) < r + wide) j++; }
          else for (let x = next(j); x >= 0 && at(x, c) && !isName(at(x, c)) && !span.has(`${x},${c}`); x = next(++j)) parts.push(at(x, c));
          const card = out ? null : opdCard(parts.join("\n"));
          if (card) { day.appts.push({ nick, unit, s: T[r]!, e: endOf(rows[j - 1]), room: "", ...card, cell, opd: true }); i = j - 1; continue; }
          const text = out || noPhone(one(parts.join(" "))).slice(0, 80) || "ไม่ว่าง";
          if (isOff(text) && filled.length === 1) { if (!day.busy.some((b) => b.nick === nick && b.s === null)) day.busy.push({ nick, unit, s: null, e: null, text: "หยุด", cell }); }
          else {
            day.busy.push({ nick, unit, s: T[r]!, e: endOf(rows[j - 1]), text, cell });
            // มีเลขครั้งแต่บรรทัดแรกไม่ใช่ "ห้อง ชื่อ" = น่าจะเป็นนัดที่พิมพ์ไม่ครบ
            if (!out && parts.slice(0, 4).some((x) => /^(PMS|PT|OT|ST|SLP|SS|T?CM|Music|HD)\b/i.test(one(x)) && COUNT.test(one(x)))) day.bad.push({ cell, why: "น่าจะเป็นนัด แต่ช่องแรกไม่ใช่ \"ห้อง ชื่อ\" · แสดงเป็นช่วงไม่ว่างไว้ก่อน" });
          }
          i = j - 1;
        }
      }
    }
    // ชื่อเล่นซ้ำหลายคอลัมน์ในวันเดียว = รวมเป็นคนเดียว
    for (const x of day.nicks) { const u = [...new Set(day.nicks.filter((y) => y.nick === x.nick).map((y) => y.unit))]; if (u.length > 1 && x.unit === u[0]) day.bad.push({ cell: "แถว 3", why: `ชื่อเล่น "${x.nick}" อยู่ 2 หน่วยในวันเดียวกัน (${u.join(", ")}) · ระบบถือเป็นคนเดียวกัน ถ้าคนละคนให้แก้ชื่อในชีต` }); }
    day.nicks = day.nicks.filter((x, i) => day.nicks.findIndex((y) => y.nick === x.nick) === i);
    days.push(day);
  });
  return { days, bad };
}

/** ชื่อสำหรับเทียบ: ตัดคำนำหน้า ช่องว่าง จุด */
export const nameKey = (v: string) => clean(v).toLowerCase().replace(/^(คุณ|นางสาว|นาง|นาย|น\.?\s?ส\.?|ด\.?ช\.?|ด\.?ญ\.?|mrs?\.?|ms\.?|miss)\s*/i, "").replace(/[\s.\-()]+/g, "");
/** คำนำหน้าบอกเพศ · ไม่มีหรือ "คุณ" = ไม่รู้ */
const sexOf = (v: string) => { const s = clean(v); return /^(นาย|ด\.?\s?ช\.?|mr\b)/i.test(s) ? "m" : /^(นางสาว|นาง|น\.?\s?ส\.?|ด\.?\s?ญ\.?|mrs\b|ms\b|miss\b)/i.test(s) ? "f" : ""; };
/** ชื่อและนามสกุลเดียวกัน ไม่สนคำนำหน้า · ต้องมีนามสกุลทั้งคู่ · นาย กับ นาง/นางสาว = คนละคน */
export const samePerson = (x: string, y: string) => {
  const two = (v: string) => clean(v).replace(/^(คุณ|นางสาว|นาง|นาย|น\.?\s?ส\.?|ด\.?ช\.?|ด\.?ญ\.?|mrs?\.?|ms\.?|miss)\s*/i, "").split(/\s+/).filter(Boolean).length > 1;
  return nameKey(x) === nameKey(y) && two(x) && two(y) && !(sexOf(x) && sexOf(y) && sexOf(x) !== sexOf(y));
};

export type SheetNames = { staff: Record<string, { id: string; name: string } | null>; resident: Record<string, string | null>; course: Record<string, string>;
  /** คนที่ชีตนับแยกหลายชุด: "ผู้รับบริการ|จำนวนครั้ง" → หน่วย → หน่วยหลักของชุด (unitSeries) */ split?: Record<string, Record<string, string>> };
/** wait = อยู่ในทะเบียนแล้วแต่ยังไม่ได้เปิดสัญญา */
type Res = { id: string; name: string; room?: string | null; wait?: boolean };
/** เหตุผลของนัดที่คนนี้ยังไม่ได้เปิดสัญญา (หน้าต่างกดนัดใช้ข้อความนี้ตรวจ) */
export const WAIT_WHY = "ยังไม่ได้เปิดสัญญา";
/** ชื่อในชีตที่ยังไม่มีในทะเบียน และไม่คล้ายใคร (ระบบเพิ่มเป็นรอเปิดสัญญาให้เองเมื่อชีตอัปเดต) */
const NEW_WHY = "รอเปิดสัญญา", NEAR_WHY = "มีชื่อคล้ายในทะเบียน กดเพื่อเลือก";
export type SheetCase = Pick<PhysioCase, "id" | "resident_id" | "resident_name" | "name" | "total" | "used" | "carry">;
/** เลขครั้งในชีต 1 นัด: [ชื่อ, จำนวนครั้ง, หน่วย, วันที่, เลขครั้ง] */
export type UnitRow = [string, number, string, string, string];
/**
 * ชีตนับครั้งของคนเดียวกันเป็นกี่ชุด (25 ธ.ค. 2569) เช่น วิชาชีพ IPD 1 · OT 2 · IPD 3 กับพื้นฐาน PTA 1–7 ในคอร์ส 15 ครั้งเท่ากัน
 *  หน่วยที่เลขต่อกันตามวัน = ชุดเดียวกัน · เลขชนหรือย้อนข้ามหน่วย 2 จุดขึ้นไป (หรือชนตั้งแต่ครั้งที่ 1–2) = คนละชุด · จุดเดียว = น่าจะพิมพ์ผิด ไม่แยก
 *  ชื่อชุด = หน่วยหลัก ตามลำดับ ORDER (คงที่ แม้มีหน่วยอื่นมาต่อทีหลัง)
 */
export function unitSeries(rows: UnitRow[], idOf: (name: string) => string): Record<string, Record<string, string>> {
  const ORDER = ["IPD", "OPD", "PTA", "OT", "SLP", "ST", "SS"], rank = (u: string) => { const i = ORDER.indexOf(u.toUpperCase()); return i < 0 ? ORDER.length : i; };
  type R = { u: string; d: string; a: number; z: number };
  const by = new Map<string, R[]>(), out: Record<string, Record<string, string>> = {};
  for (const [name, total, u, d, no] of rows) { const n = (no.match(/\d+/g) ?? []).map(Number); if (n[0] > 0) { const k = `${idOf(name)}|${total}`; by.set(k, [...(by.get(k) ?? []), { u, d, a: n[0], z: n[n.length - 1] }]); } }
  for (const [k, list] of by) {
    const units = [...new Set(list.map((x) => x.u))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)), total = Number(k.slice(k.lastIndexOf("|") + 1)), sets: { main: string; rows: R[] }[] = [];
    if (units.length < 2) continue;
    const clash = (have: R[], add: R[]) => { const m = [...have, ...add].sort((x, y) => x.d.localeCompare(y.d) || x.a - y.a); let n = 0, early = false; m.forEach((x, i) => { const p = m[i - 1]; if (p && have.includes(x) !== have.includes(p) && x.a <= p.z && p.z < total) { n++; if (x.a <= 2) early = true; } else if (p && have.includes(x) !== have.includes(p) && x.a === p.a) n++; }); return { n, bad: n >= 2 || (n > 0 && early) }; };
    for (const u of units) {
      const mine = list.filter((x) => x.u === u), fit = sets.map((s) => ({ s, ...clash(s.rows, mine) })).filter((x) => !x.bad).sort((x, y) => x.n - y.n)[0];
      if (fit) fit.s.rows.push(...mine); else sets.push({ main: u, rows: [...mine] });
    }
    if (sets.length > 1) out[k] = Object.fromEntries(sets.flatMap((s) => [...new Set(s.rows.map((x) => x.u))].map((u) => [u, s.main])));
  }
  return out;
}
/** PMS มีเลขครั้งของตัวเอง แม้คนเดียวกัน หน่วยเดียวกัน และจำนวนครั้งเท่ากับ PT */
export const isPmsCourse = (name: string) => /(?:^|[^a-z])p\.?\s*m\.?\s*s(?![a-z])/i.test(name);
export const matchesService = (c: { name: string; total: number }, a: { service?: string; total: number | null }) =>
  a.service === "PMS" ? isPmsCourse(c.name) && c.total === a.total
    : !isPmsCourse(c.name) && (!!a.service || a.total === null || c.total === a.total);
/** ตรวจข้อมูลของช่องที่เปิดไว้กับชีตล่าสุดก่อนผูกหรือตัดคอร์ส */
export function sameSheetSlot(a: Pick<SheetAppt, "service" | "no" | "total">, slot: Record<string, unknown>) {
  return (slot.service ?? "") === (a.service ?? "") && slot.no === a.no && slot.total === a.total;
}

export const PICK_WHY = "ยังไม่ได้เลือกคอร์ส", NOCOURSE_WHY = "ไม่มีคอร์สที่เหลือครั้ง";
/**
 * คอร์สของนัดในชีต (ใช้ที่เดียวกันทั้งตารางและตอนกดบันทึก) · mine = คอร์สที่ยังเหลือครั้งของคนนี้
 *  key = ชื่อที่ใช้จำการจับคู่ · options = ต้องให้คนเลือก · extra = ชีตนับมากกว่าจำนวนคอร์สที่มี (แยกเป็นคอร์สยกมาได้) · units = หน่วยในชุดเดียวกัน
 */
export function pickCourse<C extends SheetCase>(mine: C[], names: SheetNames, id: string, a: { service?: string; unit?: string; total: number | null }): { key: string; course: C | null; options: C[]; extra: boolean; units: string[] | null } {
  mine = mine.filter((c) => matchesService(c, a));
  const sk = `${id}|${a.total ?? ""}`;
  if (a.service === "PMS") {
    const key = `${sk}|service:PMS`;
    const course = mine.find((c) => c.id === names.course[key]) ?? (mine.length === 1 ? mine[0] : null);
    return { key, course, options: course ? [] : mine, extra: false, units: null };
  }
  const sp = names.split?.[sk], main = sp?.[a.unit ?? ""], key = main ? `${sk}|${main}` : sk;
  const eq = mine.filter((c) => a.total !== null && c.total === a.total), set = mine.find((c) => c.id === names.course[key]) ?? null;
  if (sp && main && (eq.length || !mine.length)) {
    const mains = [...new Set(Object.values(sp))], taken = new Set(mains.filter((m) => m !== main).map((m) => names.course[`${sk}|${m}`])), open = eq.filter((c) => !taken.has(c.id)), extra = mains.length > eq.length;
    const course = set ?? (open.length === 1 && !extra ? open[0] : null);
    return { key, course, options: course ? [] : open, extra, units: Object.keys(sp).filter((u) => sp[u] === main) };
  }
  const course = set ?? (eq.length === 1 ? eq[0] : mine.length === 1 ? mine[0] : null);
  return { key, course, options: course ? [] : eq.length ? eq : mine, extra: false, units: null };
}
/** นัดที่จับคู่แล้ว (ใช้เทียบก่อน/หลังเพื่อแจ้งเตือน) · course ว่าง = แสดงเป็นช่วงไม่ว่าง */
export type Placed = SheetAppt & { date: string; tid: string; tname: string; key: string; rid?: string; course: string | null; why?: string; /** คนหรือคอร์สนี้มีคนกดเลือกไว้ (ชื่อในชีตไม่ตรงกับทะเบียน หรือเลือกคอร์สเอง) */ pin?: true };
/** คอลัมน์ในชีตที่ยังไม่จับคู่กับบัญชี: ใช้ชื่อเล่นแทนรหัสบัญชี */
export const nickId = (nick: string) => `nick:${nick}`;
export const isNick = (id?: string | null) => !!id?.startsWith("nick:");
export type Resolved = {
  dates: string[]; placed: Placed[]; busy: (SheetBusy & { date: string; tid: string; tname: string })[];
  /** ให้หัวหน้าทำต่อ */
  todo: { staff: { nick: string; unit: string; n: number }[]; resident: { key: string; name: string; room: string; n: number }[]; course: { key: string; name: string; total: number | null; options: SheetCase[]; n: number }[];
    nocourse: { name: string; room: string; service?: string; total: number | null; n: number }[]; mismatch: { name: string; total: number; course: string; n: number }[]; bad: (SheetBad & { date: string })[] };
};

/**
 * จับคู่ชื่อในชีตกับบัญชีและคอร์ส
 *  คน: ตามที่หัวหน้าจับคู่ไว้เท่านั้น (null = ไม่ต้องดึง) · ผู้รับบริการ: ชื่อตรงกันพอดีคนเดียว หรือที่จับคู่ไว้
 *  คอร์ส: เลขเต็มตรงกันอันเดียว → ถ้ามีคอร์สเดียวใช้อันนั้น → ไม่งั้นรอหัวหน้าเลือก
 *  open = ใช้แสดงตาราง: ชื่อเล่นที่หัวหน้ายังไม่จับคู่ก็ขึ้นเป็นคอลัมน์ของตัวเอง (ดูและบันทึกได้เหมือนนัดอื่น · ไม่แจ้งเตือน เพราะยังไม่รู้ว่าเป็นบัญชีไหน)
 */
export function resolve(days: SheetDay[], names: SheetNames, cases: SheetCase[], residents?: Res[], open = false): Resolved {
  const ppl: Res[] = residents ?? [...new Map(cases.map((c) => [c.resident_id, { id: c.resident_id, name: c.resident_name }])).values()];
  const byKey = new Map<string, string | null>();
  for (const p of ppl) { const k = nameKey(p.name); byKey.set(k, byKey.has(k) && byKey.get(k) !== p.id ? null : p.id); }
  const out: Resolved = { dates: days.map((d) => d.date).sort(), placed: [], busy: [], todo: { staff: [], resident: [], course: [], nocourse: [], mismatch: [], bad: [] } };
  const seen = new Map<string, string>(), newWhy = (a: SheetAppt) => { const k = `${a.room}|${a.name}`; if (!seen.has(k)) seen.set(k, !isPersonName(a.name) ? "ยังไม่พบชื่อในทะเบียน" : lookAlike(a, ppl).length ? NEAR_WHY : NEW_WHY); return seen.get(k)!; };
  const add = <T extends { n: number }>(list: T[], same: (x: T) => boolean, make: () => T) => { const hit = list.find(same); if (hit) hit.n++; else list.push(make()); };
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    out.todo.bad.push(...d.bad.map((b) => ({ ...b, date: d.date })));
    for (const x of d.nicks) if (!(x.nick in names.staff)) add(out.todo.staff, (y) => y.nick === x.nick, () => ({ ...x, n: 1 }));
    const who = (nick: string) => { const t = names.staff[nick]; return t === undefined && open ? { id: nickId(nick), name: nick } : t; };
    for (const b of d.busy) { const t = who(b.nick); if (t) out.busy.push({ ...b, date: d.date, tid: t.id, tname: t.name }); }
    for (const a of d.appts) {
      const t = who(a.nick);
      if (t === null) continue;
      if (isNote(a.name)) { if (t) out.busy.push({ nick: a.nick, unit: a.unit, s: a.s, e: a.e, text: `${a.room} ${a.name}`.trim(), cell: a.cell, date: d.date, tid: t.id, tname: t.name }); continue; }
      const key = nameKey(a.name), rid = key in names.resident ? names.resident[key] : byKey.get(key) ?? null;
      let course: string | null = null, why = "", pin = !!rid && !!names.resident[key] && byKey.get(key) !== rid;
      if (!rid) { why = names.resident[key] === null ? "" : newWhy(a); if (!(key in names.resident)) add(out.todo.resident, (y) => y.key === key, () => ({ key, name: a.name, room: a.room, n: 1 })); }
      else {
        const mine = cases.filter((c) => c.resident_id === rid), pk = pickCourse(mine, names, rid, a), hit = pk.course, set = hit && names.course[pk.key] === hit.id;
        if (hit) {
          course = hit.id; pin ||= set === true;
          if (a.total !== null && hit.total !== a.total && !set) { add(out.todo.mismatch, (y) => y.name === a.name && y.total === a.total, () => ({ name: a.name, total: a.total!, course: `${hit.name} (${hit.total} ครั้ง)`, rid, no: a.no, n: 1 })); }
        } else if (pk.options.length) { why = PICK_WHY; add(out.todo.course, (y) => y.key === pk.key, () => ({ key: pk.key, name: `${a.name}${a.service ? ` · ${a.service}` : ""}${pk.units ? ` (${pk.units.join("+")})` : ""}`, total: a.total, options: pk.options, n: 1 })); }
        else if (ppl.find((p) => p.id === rid)?.wait) why = WAIT_WHY;
        else { why = NOCOURSE_WHY; add(out.todo.nocourse, (y) => y.name === a.name && y.service === a.service && y.total === a.total, () => ({ name: a.name, service: a.service, room: a.room, rid, total: a.total, no: a.no, n: 1 })); }
      }
      if (t) out.placed.push({ ...a, date: d.date, tid: t.id, tname: t.name, key: rid ?? key, ...(rid ? { rid } : {}), course, ...(why ? { why } : {}), ...(pin ? { pin } : {}) });
    }
  }
  return out;
}

/** ครั้งที่ในชีต (ตัวเลขแรก เช่น "15" "7+8") · อ่านไม่ได้ = null */
export const sheetNo = (no: string) => { const n = Number(/^\d+/.exec(no)?.[0]); return Number.isInteger(n) && n > 0 ? n : null; };
/**
 * นักบำบัดเพิ่มคอร์สยกมาจากนัดในชีตเองได้ไหม (ข้อความ = เหตุผลที่ไม่ได้) · จำนวนใช้ตามชีตเท่านั้น
 *  ครั้งที่ 1 หรือเคยมีคอร์สในระบบแล้ว = คอร์สใหม่ ต้องขายผ่านแคชเชียร์ (กันทำฟรีโดยไม่มีใบ)
 */
export const carryWhyNot = (a: { no: string; total: number | null }, hadCourse: boolean) => {
  const n = sheetNo(a.no);
  return !n || !a.total ? "ชีตไม่ได้เขียนครั้งที่และจำนวนคอร์ส" : n > a.total ? `ชีตเขียนครั้งที่ ${n} เกินคอร์ส ${a.total} ครั้ง` : hadCourse ? "คอร์สในระบบใช้ครบแล้ว ต้องซื้อคอร์สใหม่" : n === 1 ? "เป็นครั้งที่ 1 ของคอร์สใหม่ ต้องซื้อคอร์สก่อน" : "";
};
/** หัวคอลัมน์ในชีต (IPD · OT · SLP · CM = แพทย์แผนจีน · Music …) → สาขาวิชา */
export const unitDisc = (u?: string): Disc => (/^OT/i.test(u ?? "") ? "OT" : /^(ST|SLP)/i.test(u ?? "") ? "ST" : /^(TCM|CM)\b/i.test(u ?? "") ? "TCM" : /^SS/i.test(u ?? "") ? "SS" : /^PSY/i.test(u ?? "") ? "PSY" : /^MUS/i.test(u ?? "") ? "MUS" : "PT");
/** ชื่อคอร์สยกมาที่ตั้งให้เอง เช่น กายภาพบำบัด 20 ครั้ง */
export const carryName = (unit: string | undefined, total: number, service?: string) => `${service === "PMS" ? "PMS" : DISC_TH[unitDisc(unit)]} ${total} ครั้ง`;
/** ข้อความที่พิมพ์ทับชื่อในช่องนัด เช่น "แจ้งของด มีฉีดยา" · ไม่ใช่ชื่อคน และไม่ใช่นัดที่ต้องบันทึก */
export const isNote = (v: string) => /แจ้ง\s?(ของด|งด|ขอ|ว่า|ลา|หยุด|ยกเลิก|เลื่อน)|ขอ(งด|ยกเลิก|เลื่อน)|ยกเลิก|เลื่อน(นัด|วัน|เวลา|เป็น|ไป)|งด(นัด|ทำ|กายภาพ|ฝึก|วันนี้)|ฉีดยา|นัดหมอ|พบแพทย์|หาหมอ|ไป\s?รพ|โรงพยาบาล|แอดมิท|admit|ไม่(ทำ|มา|สบาย|สะดวก|อยู่|ว่าง)|กลับบ้าน/i.test(clean(v)) || /^งด(\s|$)/.test(clean(v));
/** เป็นชื่อคนที่เพิ่มในทะเบียนได้ (ช่องนัดที่มีตัวเลขหรือเป็นหมายเหตุ = ไม่ใช่) */
export const isPersonName = (v: string) => !!nameKey(v) && !/[0-9๐-๙]/.test(v) && !isNote(v);
/** ความคล้ายของชื่อ 0–1 (ใช้แนะนำเท่านั้น คนกดยืนยันเอง) */
export const nameSim = (x: string, y: string) => {
  const g = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2))), a = g(nameKey(x)), b = g(nameKey(y));
  return a.size + b.size ? (2 * [...a].filter((k) => b.has(k)).length) / (a.size + b.size) : 0;
};

/** คนในทะเบียนที่น่าจะเป็นชื่อนี้ (คล้ายมาก หรือคล้ายและห้องเดียวกัน) · คล้ายที่สุดก่อน */
export const lookAlike = <R extends { name: string; room?: string | null }>(a: { name: string; room: string }, list: R[]): R[] => {
  const rm = (x?: string | null) => (x ?? "").replace(/\s/g, "");
  return list.map((r) => ({ r, k: nameSim(a.name, r.name) + (rm(r.room) && rm(r.room) === rm(a.room) ? 0.3 : 0) })).filter((x) => x.k >= 0.7).sort((x, y) => y.k - x.k).map((x) => x.r);
};

/**
 * ชื่อในชีตที่ยังไม่มีในทะเบียน และเพิ่มเป็นผู้รับบริการใหม่ได้ · ห้อง = นัดล่าสุด
 *  ไม่รวม: ชื่อที่จับคู่หรือซ่อนไว้แล้ว · ข้อความในช่องนัดที่ไม่ใช่ชื่อ (มีตัวเลข) · ชื่อคล้ายคนในทะเบียน (ต้องให้คนเลือกเอง กันเพิ่มซ้ำ)
 */
export function newNames(days: SheetDay[], names: SheetNames, residents: Res[]): { key: string; name: string; room: string }[] {
  const out = new Map<string, { key: string; name: string; room: string }>();
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) for (const a of d.appts) {
    const key = nameKey(a.name);
    if (!isPersonName(a.name) || key in names.resident || names.staff[a.nick] === null) continue;
    if (residents.some((r) => nameKey(r.name) === key) || lookAlike(a, residents).length) continue;
    out.set(key, { key, name: a.name.trim().replace(/\s+/g, " "), room: a.room });
  }
  return [...out.values()].sort((a, b) => a.room.localeCompare(b.room, "th", { numeric: true }));
}

/** คนในชีตที่ยังไม่มีคอร์สให้ตัด · new = ยังไม่มีในทะเบียน · near = มีชื่อคล้ายในทะเบียน · wait = รอเปิดสัญญา · nocourse = เปิดสัญญาแล้วแต่ไม่มีคอร์สเหลือ */
export type SheetPerson = { id: string; name: string; room: string | null; state: "new" | "near" | "wait" | "nocourse"; no?: string; total?: number | null };
/** ผู้รับบริการที่อยู่ในชีต (นัดถัดไป หรือล่าสุดใน 7 วันก่อน) แต่ไม่มีคอร์สเหลือ · hasCourse = คนที่แสดงพร้อมคอร์สอยู่แล้ว */
export function sheetPeople(days: SheetDay[], names: SheetNames, residents: Res[], hasCourse: Set<string>, today: string): SheetPerson[] {
  const out = new Map<string, SheetPerson & { date: string }>(), byKey = new Map<string, Res | null>(), byId = new Map(residents.map((r) => [r.id, r]));
  for (const r of residents) { const k = nameKey(r.name); byKey.set(k, byKey.has(k) ? null : r); }
  for (const d of days.filter((x) => x.date >= plus(today, -7)).sort((a, b) => a.date.localeCompare(b.date))) for (const a of d.appts) {
    const key = nameKey(a.name);
    if (names.staff[a.nick] === null || names.resident[key] === null || isNote(a.name)) continue;
    const r = names.resident[key] ? byId.get(names.resident[key]!) : byKey.get(key);
    if (r ? hasCourse.has(r.id) : !isPersonName(a.name)) continue;
    const id = r?.id ?? `sheet:${key}`, had = out.get(id);
    if (had && had.date >= today) continue;
    out.set(id, { id, name: r?.name ?? a.name, room: r?.room ?? a.room, state: r ? (r.wait ? "wait" : "nocourse") : lookAlike(a, residents).length ? "near" : "new", no: a.no, total: a.total, date: d.date });
  }
  for (const r of residents) if (r.wait && !hasCourse.has(r.id) && !out.has(r.id)) out.set(r.id, { id: r.id, name: r.name, room: r.room ?? null, state: "wait", date: "" });
  return [...out.values()].map(({ date: _d, ...x }) => x);
}

/** จำนวนครั้งที่ทำไปแล้วตามเลขในชีต · why = เลขในชีตใช้ไม่ได้ ต้องให้คนตรวจ (ไม่เดา) */
export type SheetStart = { used: number; why?: string };
/**
 * จำนวนครั้งอิงเลข "ครั้งที่" ในชีต (25 ธ.ค. 2569)
 *  คอร์สที่ยังไม่เคยบันทึก (used 0): มีนัดวันนี้หรือวันข้างหน้า = เลขของนัดนั้นลบ 1 · ไม่มี = เลขของนัดล่าสุดที่ผ่านมา
 *  คอร์สที่บันทึกแล้วหรือคอร์สยกมา: นัดถัดไปในชีตนำหน้าระบบ (มีครั้งที่ไม่ได้บันทึก) = ขยับตามชีต · ชีตน้อยกว่า = ใช้เลขในระบบ (ไม่คืนครั้ง) · ต่างกันเกิน 5 หรือเลขไม่ต่อกัน = ไม่ขยับ ให้คนตรวจ (กันพิมพ์ผิด)
 *  เลขในชีตไม่ชัด = ใช้เลขของนัดถัดไปไปก่อน พร้อมบอกเหตุผลให้ตรวจ
 *  หน่วยต่างกันใช้เลขซ้ำกัน (IPD ครั้งที่ 14 · OT ครั้งที่ 13–14) = ชีตนับคนละชุด รวมเป็นคอร์สเดียวไม่ได้
 *  เลขต้องไล่ขึ้นตามวัน · กลับไปเริ่มที่ 1 ได้เมื่อรอบก่อนครบแล้วเท่านั้น
 */
export function sheetStarts(days: { date: string; appts: Pick<SheetAppt, "nick" | "unit" | "service" | "name" | "no" | "total" | "s">[] }[], names: SheetNames, cases: SheetCase[], residents: Res[] | undefined, today: string): Map<string, SheetStart> {
  const out = new Map<string, SheetStart>();
  if (!cases.length) return out;
  // จับคู่แบบเดียวกับตาราง แต่ไม่ต้องรู้ว่านักบำบัดคือใคร
  const staff = Object.fromEntries(days.flatMap((d) => d.appts.map((a) => [a.nick, { id: a.nick, name: a.nick }])));
  const placed = resolve(days.map((d) => ({ date: d.date, appts: d.appts as SheetAppt[], busy: [], bad: [], nicks: [] })), { ...names, staff }, cases, residents).placed;
  const D = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`, gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  for (const c of cases) {
    const isNew = c.used === 0 && c.carry == null;
    const all = placed.filter((p) => p.course === c.id && p.total === c.total).map((p) => { const n = (p.no.match(/\d+/g) ?? []).map(Number); return { date: p.date, s: p.s, unit: p.unit, a: n[0] ?? 0, z: n[n.length - 1] ?? 0 }; })
      .filter((x) => x.a > 0).sort((x, y) => x.date.localeCompare(y.date) || x.a - y.a || x.s - y.s);
    const next = all.find((x) => x.date >= today)?.date;
    let run = all.filter((x) => x.date < today || x.date === next);
    const turn = run.findLastIndex((x, i) => i > 0 && x.a === 1 && run[i - 1].z >= c.total);
    if (turn > 0) run = run.slice(turn);
    if (!run.length) {
      // 2 คอร์สจำนวนเท่ากัน: ยังไม่รู้ว่าเลขในชีตเป็นของคอร์สไหน จนกว่าจะมีคนเลือก
      const p = isNew ? placed.filter((x) => x.rid === c.resident_id && !x.course && matchesService(c, x) && x.total === c.total && sheetNo(x.no)).sort((x, y) => x.date.localeCompare(y.date)) : [], x = p.find((y) => y.date >= today) ?? p[p.length - 1];
      const sp = x && x.service !== "PMS" && names.split?.[`${c.resident_id}|${c.total}`];
      if (sp) out.set(c.id, { used: 0, why: `ชีตนับแยก ${[...new Set(Object.values(sp))].map((m) => { const l = placed.filter((y) => y.rid === c.resident_id && matchesService(c, y) && y.total === c.total && sp[y.unit] === m && sheetNo(y.no)).sort((y, z) => y.date.localeCompare(z.date)), y = l.find((z) => z.date >= today) ?? l[l.length - 1]; return y ? `${Object.keys(sp).filter((u) => sp[u] === m).join("+")} ครั้งที่ ${y.no}` : ""; }).filter(Boolean).join(" · ")} · กดช่องนัดในตารางแล้วเลือกคอร์ส ระบบจะนับต่อจากชีต` });
      else if (x) out.set(c.id, { used: 0, why: `ชีตเขียนครั้งที่ ${x.no}/${x.total} แต่มีคอร์ส ${c.total} ครั้งมากกว่า 1 คอร์ส · กดช่องนัดในตารางแล้วเลือกคอร์ส ระบบจะนับต่อจากชีต` });
      continue;
    }
    /** เลขที่ใช้ได้ของนัดถัดไป (หลายนัดในวันเดียว = เริ่มจากเลขน้อยสุด นัดต่อไปของวันระบบนับต่อเอง) */
    const on = run.filter((x) => x.date === next && x.a <= c.total).map((x) => x.a), near = on.length ? Math.min(...on) : 0, guess = Math.max(0, near - 1);
    const units = [...new Set(run.map((x) => x.unit))];
    if (isNew && !names.split && run.some((x) => run.some((y) => y.a === x.a && y.unit !== x.unit))) { out.set(c.id, { used: guess, why: `ชีตนับแยกกัน ${units.map((u) => { const x = run.filter((y) => y.unit === u).pop()!; return `${u} ครั้งที่ ${x.z}`; }).join(" · ")} แต่ในระบบมีคอร์สเดียว` }); continue; }
    const odd = run.findIndex((x, i) => x.z < x.a || x.z > c.total || (i > 0 && (x.a < run[i - 1].a || x.z - run[i - 1].z > 2 * (gap(run[i - 1].date, x.date) + 1))));
    const say = (x: { date: string; a: number }) => `${D(x.date)} ครั้งที่ ${x.a}`;
    if (!isNew) {
      if (guess > c.used) out.set(c.id, odd >= 0 || guess - c.used > 5 ? { used: c.used, why: `ชีตเขียนครั้งที่ ${near} แต่ระบบนับถึงครั้งที่ ${c.used}` } : { used: guess });
      continue;
    }
    if (odd >= 0) { out.set(c.id, { used: guess, why: odd ? `เลขครั้งในชีตไม่ต่อกัน (${say(run[odd - 1])} แล้ว ${say(run[odd])})` : `เลขครั้งในชีตไม่ตรงกับคอร์ส ${c.total} ครั้ง (${say(run[odd])})` }); continue; }
    const up = run.find((x) => x.date >= today), last = run[run.length - 1], used = up ? up.a - 1 : last.z;
    if (used >= c.total) out.set(c.id, { used: 0, why: `ในชีตทำครบ ${last.z}/${c.total} แล้ว (${D(last.date)})` });
    else if (used > 0) out.set(c.id, { used });
  }
  return out;
}
/** ใส่จำนวนครั้งตามชีต (ตอนอ่าน ไม่บันทึกลงคอร์ส) · from_sheet = ครั้งที่นับจากชีตโดยไม่มีบันทึกในระบบ */
export const withStarts = <C extends { id: string; used: number; from_sheet?: number | null }>(cases: C[], m: Map<string, SheetStart>): (C & { from_sheet?: number | null; sheet_unsure?: string })[] =>
  m.size ? cases.map((c) => { const x = m.get(c.id), up = x ? Math.max(0, x.used - c.used) : 0; return !x ? c : { ...c, ...(up ? { used: c.used + up, from_sheet: (c.from_sheet ?? 0) + up } : {}), ...(x.why ? { sheet_unsure: x.why } : {}) }; }) : cases;

const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
type Plan = Pick<PhysioCase, "id" | "used" | "total" | "therapist_id" | "therapist_name" | "plan_days" | "plan_time" | "plan_minutes"> & { plan_dates?: string[] | null; plan_slots?: PlanSlots | null };
/**
 * วางตารางจากชีตทับแผนของคอร์ส (ตอนอ่าน ไม่บันทึกลงคอร์ส) · วันที่มีในชีตใช้ชีตทั้งหมด วันอื่นใช้แผนเดิม
 *  นัดที่ลงคอร์สไม่ได้ (ไม่มีคอร์ส · นัดที่ 2 ของวันในคอร์สเดียวกัน · เกินครั้งที่เหลือ) = ช่วงไม่ว่างพร้อมชื่อ ไม่หายไปเงียบ ๆ
 *  done = มีบันทึกแล้ว: "คอร์ส|วันที่" และ "ชื่อผู้รับบริการ|วันที่" (คอร์สที่เพิ่งใช้ครบวันนี้ไม่อยู่ใน cases แล้ว)
 */
export function overlay<C extends Plan>(cases: C[], r: Resolved, today: string, done: Set<string>, count: Map<string, number> = new Map(), log: SheetLogRow[] = []): { cases: (C & { sheet?: string[]; sheet_no?: Record<string, string>; sheet_slot?: PhysioCase["sheet_slot"]; sheet_pin?: { cell: string; name: string } })[]; blocks: PhysioBlock[] } {
  const cover = new Set(r.dates), blocks: PhysioBlock[] = [], by = new Map<string, Placed[]>();
  // นัดที่ยังไม่มีคอร์สแต่บันทึกแล้ว (บันทึกขึ้นเป็นรายการ ทำแล้ว อยู่แล้ว) = ไม่แสดงช่องสีฟ้าซ้ำ · บันทึก 1 ครั้งซ่อน 1 นัด: ช่องเดียวกันก่อน แล้วตามเวลา
  const hide = new Set<Placed>(), open = r.placed.filter((p) => !p.course || !cases.some((c) => c.id === p.course)).sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s);
  const left0 = log.filter((l) => !l.course_id || !r.placed.some((p) => p.course === l.course_id && p.date === l.date && cases.some((c) => c.id === p.course)));
  const his = (l: SheetLogRow, p: Placed) => l.date === p.date && (p.service === "PMS") === (l.service === "PMS") && (p.rid && l.resident_id ? l.resident_id === p.rid : nameKey(l.resident_name) === nameKey(p.name));
  for (const byCell of [true, false]) for (let i = left0.length - 1; i >= 0; i--) { const l = left0[i], p = open.find((x) => !hide.has(x) && his(l, x) && (!byCell || (!!l.cell && l.cell === x.cell))); if (p) { hide.add(p); left0.splice(i, 1); } }
  const asBlock = (p: Placed, why: string, nth?: number) => {
    const did = nth ? count.get(`${p.course}|${p.date}`) ?? 0 : 0;
    if (hide.has(p)) return;
    blocks.push({ id: `sheet:${p.date}:${p.cell}`, therapist_id: p.tid, therapist_name: p.tname, date: p.date, s: p.s, e: p.e, by: null, sheet: true, pt: true, ...(nth && did >= nth ? { done: true } : {}), reason: `${p.room ? `${p.room} ` : ""}${p.name}${p.service ? ` ${p.service}` : ""}${p.no && p.total ? ` ${p.no}/${p.total}${!p.course && /^\d+$/.test(p.no) && Number(p.no) <= p.total ? ` (เหลือ ${p.total - Number(p.no)})` : ""}` : ""}${p.place ? ` · ${p.place}` : ""}${p.opd ? " · OPD" : ""}${why ? ` · ${why}` : ""}`, ap: { room: p.room, name: p.name, service: p.service, no: p.no, total: p.total, place: p.place, why, cell: p.cell, unit: p.unit, ...(p.rid ? { rid: p.rid } : {}), ...(p.course ? { course: p.course } : {}), ...(nth ? { nth, did } : {}), ...(p.pin ? { pin: p.pin } : {}) } });
  };
  for (const p of r.placed) if (p.course && cases.some((c) => c.id === p.course)) by.set(p.course, [...(by.get(p.course) ?? []), p]); else asBlock(p, p.why ?? "");
  const out = cases.map((c) => {
    const base = schedDates(c), mine = by.get(c.id) ?? [];
    if (!mine.length && !base(cover)) return c;
    const first = new Map<string, Placed>(), more = new Map<string, number>();
    for (const p of [...mine].sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s)) if (first.has(p.date)) { const n = (more.get(p.date) ?? 1) + 1; more.set(p.date, n); asBlock(p, `นัดที่ ${n} ของวันในคอร์สเดียวกัน`, n); } else first.set(p.date, p);
    // เกินครั้งที่เหลือ: นับเฉพาะนัดที่ยังไม่ทำ ตั้งแต่วันนี้
    let left = c.total - c.used;
    const keep = [...first.values()].filter((p) => p.date < today || done.has(`${c.id}|${p.date}`) || left-- > 0 || (asBlock(p, "เกินจำนวนครั้งที่เหลือ"), false));
    const cut = <T,>(m?: Record<string, T>) => Object.fromEntries(Object.entries(m ?? {}).filter(([d]) => !cover.has(d))) as Record<string, T>;
    const s = c.plan_slots ?? {}, date = cut(s.date), at = cut(s.at), placeAt = cut(s.placeAt), memo = cut(s.memo), dur = cut(s.dur), no = cut(s.no), req = cut(s.req), sheetNo: Record<string, string> = {}, sheetSlot: NonNullable<PhysioCase["sheet_slot"]> = {};
    for (const p of keep) {
      date[p.date] = { id: p.tid, name: p.tname, ...(isNick(p.tid) ? { unit: p.unit } : {}) } as Slot; at[p.date] = hm(p.s); dur[p.date] = p.e - p.s; placeAt[p.date] = p.place;
      if (p.memo) memo[p.date] = p.memo;
      // แสดงตามชีต ส่วนยอดตัดจริงยังคำนวณจากคอร์ส
      sheetSlot[p.date] = { cell: p.cell, service: p.service, no: p.no, total: p.total };
      if (p.no) sheetNo[p.date] = p.no;
      if (s.req?.[p.date]?.by.id === p.tid) req[p.date] = s.req[p.date];
    }
    const pinned = keep.find((p) => p.date === today && p.pin);
    const days = keep.map((p) => p.date), weekly = !!c.plan_days?.length && !c.plan_dates?.length;
    const slots = packSlots({ ...s, date, at, memo, dur, no, req, ...(weekly ? { add: [...new Set([...(s.add ?? []).filter((d) => !cover.has(d)), ...days])].sort(), skip: [...new Set([...(s.skip ?? []), ...cover])].filter((d) => !days.includes(d)).sort() } : { skip: (s.skip ?? []).filter((d) => !cover.has(d)) }) }) ?? {};
    // ห้องว่างในชีต = ว่าง ไม่ใช้ห้องประจำคอร์ส (packSlots เก็บค่าว่างในตารางย่อยไว้)
    if (Object.keys(placeAt).length) slots.placeAt = placeAt;
    const first1 = keep.find((p) => !isNick(p.tid));
    const dates = weekly ? c.plan_dates : [...new Set([...(c.plan_dates ?? []).filter((d) => !cover.has(d)), ...(c.plan_dates?.length ? [] : (s.add ?? []).filter((d) => !cover.has(d))), ...days])].sort();
    return { ...c, plan_dates: dates?.length ? dates : null, plan_slots: slots, plan_time: c.plan_time ?? (keep[0] ? hm(keep[0].s) : null), therapist_id: c.therapist_id ?? first1?.tid ?? null, therapist_name: c.therapist_name ?? first1?.tname ?? null, sheet: days, sheet_no: sheetNo, sheet_slot: sheetSlot, ...(pinned ? { sheet_pin: { cell: pinned.cell, name: pinned.name } } : {}) };
  });
  for (const b of r.busy) blocks.push({ id: `sheet:${b.date}:${b.cell}`, therapist_id: b.tid, therapist_name: b.tname, date: b.date, s: b.s, e: b.e, reason: b.text, by: null, sheet: true });
  return { cases: out, blocks };
}
/** แผนเดิมของคอร์สมีนัดในวันที่ชีตคลุมไหม */
const schedDates = (c: Plan) => (cover: Set<string>) => !!c.plan_dates?.some((d) => cover.has(d)) || !!c.plan_slots?.add?.some((d) => cover.has(d)) || (!!c.plan_days?.length && !c.plan_dates?.length && [...cover].some((d) => c.plan_days!.includes(new Date(`${d}T00:00:00Z`).getUTCDay())));

/** สิ่งที่เปลี่ยนของนักบำบัดแต่ละคน (นัดวันนี้เป็นต้นไป) · ข้อความมีแค่ชื่อและเวลา */
export function diffDays(was: Placed[], now: Placed[], from: string): { tid: string; tname: string; lines: string[] }[] {
  const out = new Map<string, { tid: string; tname: string; lines: string[] }>();
  const say = (t: { tid: string; tname: string }, line: string) => { const x = out.get(t.tid) ?? { tid: t.tid, tname: t.tname, lines: [] }; x.lines.push(line); out.set(t.tid, x); };
  const D = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."], day = (d: string) => `${D[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
  const a = was.filter((x) => x.date >= from), b = now.filter((x) => x.date >= from);
  /** จับคู่นัดเก่ากับใหม่ทีละเกณฑ์: เหมือนเดิม → เวลาเดิมคนเดิม → คนเดิมวันเดียวกัน → เวลาเดิมเปลี่ยนคน → วันเดียวกัน → ย้ายวัน (ลำดับนี้กันจับคู่ข้ามนัด) */
  const who = (x: Placed, y: Placed) => x.key === y.key || nameKey(x.name) === nameKey(y.name);
  const pair = (ok: (x: Placed, y: Placed) => boolean, then: (x: Placed, y: Placed) => void, key = who) => {
    for (let i = a.length - 1; i >= 0; i--) { const j = b.findIndex((y) => key(a[i], y) && ok(a[i], y)); if (j >= 0) { then(a[i], b[j]); a.splice(i, 1); b.splice(j, 1); } }
  };
  const moved = (x: Placed, y: Placed) => {
    const from1 = `${day(x.date)} ${hm(x.s)}`, to1 = `${x.date === y.date ? "" : `${day(y.date)} `}${hm(y.s)}`;
    if (x.tid === y.tid) say(y, `${y.name} ย้าย ${from1} → ${to1}`);
    else { say(x, `${x.name} ${from1} เปลี่ยนให้ ${y.tname} ทำ`); say(y, `นัดเพิ่ม ${y.name} ${day(y.date)} ${hm(y.s)}`); }
  };
  const same = (x: Placed, y: Placed) => x.date === y.date && x.tid === y.tid && x.s === y.s;
  pair((x, y) => same(x, y) && x.service !== y.service, (_, y) => say(y, `${y.name} ${day(y.date)} ${hm(y.s)} เปลี่ยนบริการเป็น ${y.service || y.unit}`));
  pair((x, y) => same(x, y) && x.e === y.e && x.place === y.place && x.memo === y.memo, () => {});
  // แก้ตัวสะกดชื่อ (ห้อง เวลา คนทำเดิม) = นัดเดิม ไม่แจ้ง
  pair((x, y) => same(x, y) && x.e === y.e, () => {}, (x, y) => !!x.room && x.room === y.room);
  pair(same, (x, y) => say(y, `${y.name} ${day(y.date)} ${hm(y.s)} ${x.e !== y.e ? `เปลี่ยนเป็น ${y.e - y.s} นาที` : "แก้ห้องหรือหมายเหตุ"}`));
  pair((x, y) => x.date === y.date && x.tid === y.tid, moved);
  pair((x, y) => x.date === y.date && x.s === y.s, moved);
  pair((x, y) => x.date === y.date, moved);
  pair((x, y) => x.tid === y.tid, moved);
  for (const x of a) say(x, `ยกเลิก ${x.name} ${day(x.date)} ${hm(x.s)}`);
  for (const y of b) say(y, `นัดเพิ่ม ${y.name} ${day(y.date)} ${hm(y.s)}`);
  return [...out.values()];
}
/** ข้อความแจ้งเตือน 1 คน = 1 ข้อความ */
export const pushText = (lines: string[]) => `${lines.slice(0, 3).join(" · ")}${lines.length > 3 ? ` · และอีก ${lines.length - 3} นัด` : ""}`;

/** นัดในชีตก่อนวันที่เริ่มเชื่อม (ใช้อ่านเลขครั้งเท่านั้น ไม่แสดงในตาราง) */
export type SheetLogRow = { course_id: string | null; resident_id?: string | null; resident_name: string; date: string; cell?: string | null; service?: string | null };
export type OldDay = { date: string; appts: Pick<SheetAppt, "nick" | "unit" | "service" | "name" | "no" | "total" | "s">[] };
/** ชื่อเล่นที่ยังไม่จับคู่ (หัวคอลัมน์ในตาราง) · unit = หน่วยในชีต เช่น IPD */
export type SheetNick = { id: string; name: string; unit: string };
const openNicks = (days: SheetDay[], names: SheetNames): SheetNick[] => {
  const by = new Map<string, string[]>();
  for (const d of days) for (const x of d.nicks) if (!(x.nick in names.staff)) by.set(x.nick, [...new Set([...(by.get(x.nick) ?? []), x.unit])]);
  return [...by].map(([name, units]) => ({ id: nickId(name), name, unit: units.slice(0, 2).join("/") }));
};
/** วางตารางจากชีตของทุกสาขาที่เชื่อมทับข้อมูลตารางทีมฟื้นฟู (physio_board) */
export function applySheets<C extends Plan & SheetCase & { branch_name: string }>(sheets: { branch: string; url: string | null; since: string; days: SheetDay[]; old?: OldDay[]; names: SheetNames; residents?: Res[] }[], cases: C[], log: SheetLogRow[], today: string) {
  const done = new Set(log.map((l) => `${l.course_id}|${l.date}`)), count = new Map<string, number>();
  for (const l of log) count.set(`${l.course_id}|${l.date}`, (count.get(`${l.course_id}|${l.date}`) ?? 0) + 1);
  let list: (C & { sheet?: string[] })[] = cases;
  const blocks: PhysioBlock[] = [], info: { branch: string; dates: string[]; url: string | null; nicks: SheetNick[] }[] = [], assigned: { course_id: string; date: string }[] = [];
  for (const s of sheets) {
    const raw = list.filter((c) => c.branch_name === s.branch), mine = withStarts(raw, sheetStarts([...(s.old ?? []), ...s.days], s.names, raw, s.residents, today)), r = overlay(mine, resolve(s.days, s.names, mine, s.residents, true), today, done, count, log), by = new Map(r.cases.map((c) => [c.id, c]));
    list = list.map((c) => by.get(c.id) ?? c); blocks.push(...r.blocks.map((b) => ({ ...b, branch: s.branch }))); info.push({ branch: s.branch, dates: s.days.map((d) => d.date), url: s.url, nicks: openNicks(s.days, s.names) });
    // "ไม่ได้ทำ" เริ่มนับจากวันที่เริ่มใช้ชีต
    for (const c of r.cases) if ((c as { sheet?: string[] }).sheet?.length) assigned.push({ course_id: c.id, date: s.since });
  }
  return { cases: list, blocks, sheets: info, assigned };
}
