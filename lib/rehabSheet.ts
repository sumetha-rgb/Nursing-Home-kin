import type { PhysioBlock, PhysioCase, PlanSlots, Slot } from "./physio";
import { packSlots } from "./physio";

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
export type SheetAppt = { nick: string; unit: string; s: number; e: number; room: string; name: string; no: string; total: number | null; place: string; memo: string; cell: string };
/** s/e ว่าง = ทั้งวัน */
export type SheetBusy = { nick: string; unit: string; s: number | null; e: number | null; text: string; cell: string };
export type SheetBad = { cell: string; why: string };
export type SheetDay = { date: string; appts: SheetAppt[]; busy: SheetBusy[]; bad: SheetBad[]; nicks: { nick: string; unit: string }[] };

const clean = (v: unknown) => String(v ?? "").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").trim();
const one = (v: string) => v.replace(/\n+/g, " ").trim();
/** เบอร์โทรไม่เก็บเข้าระบบ */
const noPhone = (v: string) => v.replace(/(?:\+?66|0)[\d][\d\s-]{6,}\d/g, "").replace(/\s{2,}/g, " ").trim();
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
const PLACE = /^\(|ห้อง|ชั้น|ยิม|ธารา|สระ|เตียง/;
const isName = (v: string) => NAME.test(v) && !/\n/.test(v);
const isOff = (v: string) => /^(off|หยุด|ลา|vac(ation)?|วันหยุด)$/i.test(v.replace(/[.\s]/g, ""));
/** หน่วยที่เป็นคนไข้นอก: ไม่เก็บชื่อคนไข้ บอกแค่ว่าไม่ว่าง */
const outside = (unit: string) => (/opd/i.test(unit) ? "คนไข้ OPD" : /home/i.test(unit) ? "งาน Home" : "");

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
    const day: SheetDay = { date: h.date, appts: [], busy: [], bad: [], nicks: [] };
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
          day.appts.push({ nick, unit, s: T[r]!, e: endOf(last), room, name: noPhone(one(name)).slice(0, 80), no: m ? m[2].replace(/\s+/g, "") : "", total: m ? Number(m[3]) : null,
            place: pl >= 0 ? more[pl].slice(0, 60) : "", memo: noPhone(more.filter((_, x) => x !== pl).join(" · ")).slice(0, 200), cell });
          i = j - 1;
        } else {
          // งานอื่น (IC · ราวน์วอร์ด · ประชุม): ความยาว = ช่องที่รวมกัน · ข้อความต่อเนื่องในช่องถัดไปนับเป็นเรื่องเดียวกัน
          const parts = [v];
          let j = i + 1;
          const wide = span.get(`${r},${c}`);
          if (wide) { while (next(j) >= 0 && next(j) < r + wide) j++; }
          else for (let x = next(j); x >= 0 && at(x, c) && !isName(at(x, c)) && !span.has(`${x},${c}`); x = next(++j)) parts.push(at(x, c));
          const text = out || noPhone(one(parts.join(" "))).slice(0, 80) || "ไม่ว่าง";
          if (isOff(text) && filled.length === 1) { if (!day.busy.some((b) => b.nick === nick && b.s === null)) day.busy.push({ nick, unit, s: null, e: null, text: "หยุด", cell }); }
          else {
            day.busy.push({ nick, unit, s: T[r]!, e: endOf(rows[j - 1]), text, cell });
            // มีเลขครั้งแต่บรรทัดแรกไม่ใช่ "ห้อง ชื่อ" = น่าจะเป็นนัดที่พิมพ์ไม่ครบ
            if (!out && parts.slice(0, 4).some((x) => /^(PT|OT|ST|SLP|SS|CM|HD)\b/i.test(one(x)) && COUNT.test(one(x)))) day.bad.push({ cell, why: "น่าจะเป็นนัด แต่ช่องแรกไม่ใช่ \"ห้อง ชื่อ\" · แสดงเป็นช่วงไม่ว่างไว้ก่อน" });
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

export type SheetNames = { staff: Record<string, { id: string; name: string } | null>; resident: Record<string, string | null>; course: Record<string, string> };
type Res = { id: string; name: string; room?: string | null };
export type SheetCase = Pick<PhysioCase, "id" | "resident_id" | "resident_name" | "name" | "total" | "used">;
/** นัดที่จับคู่แล้ว (ใช้เทียบก่อน/หลังเพื่อแจ้งเตือน) · course ว่าง = แสดงเป็นช่วงไม่ว่าง */
export type Placed = SheetAppt & { date: string; tid: string; tname: string; key: string; course: string | null; why?: string };
export type Resolved = {
  dates: string[]; placed: Placed[]; busy: (SheetBusy & { date: string; tid: string; tname: string })[];
  /** ให้หัวหน้าทำต่อ */
  todo: { staff: { nick: string; unit: string; n: number }[]; resident: { key: string; name: string; room: string; n: number }[]; course: { key: string; name: string; total: number | null; options: SheetCase[]; n: number }[];
    nocourse: { name: string; room: string; n: number }[]; mismatch: { name: string; total: number; course: string; n: number }[]; bad: (SheetBad & { date: string })[] };
};

/**
 * จับคู่ชื่อในชีตกับบัญชีและคอร์ส
 *  คน: ตามที่หัวหน้าจับคู่ไว้เท่านั้น (null = ไม่ต้องดึง) · ผู้รับบริการ: ชื่อตรงกันพอดีคนเดียว หรือที่จับคู่ไว้
 *  คอร์ส: เลขเต็มตรงกันอันเดียว → ถ้ามีคอร์สเดียวใช้อันนั้น → ไม่งั้นรอหัวหน้าเลือก
 */
export function resolve(days: SheetDay[], names: SheetNames, cases: SheetCase[], residents?: Res[]): Resolved {
  const ppl = residents ?? [...new Map(cases.map((c) => [c.resident_id, { id: c.resident_id, name: c.resident_name }])).values()];
  const byKey = new Map<string, string | null>();
  for (const p of ppl) { const k = nameKey(p.name); byKey.set(k, byKey.has(k) && byKey.get(k) !== p.id ? null : p.id); }
  const out: Resolved = { dates: days.map((d) => d.date).sort(), placed: [], busy: [], todo: { staff: [], resident: [], course: [], nocourse: [], mismatch: [], bad: [] } };
  const add = <T extends { n: number }>(list: T[], same: (x: T) => boolean, make: () => T) => { const hit = list.find(same); if (hit) hit.n++; else list.push(make()); };
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    out.todo.bad.push(...d.bad.map((b) => ({ ...b, date: d.date })));
    for (const x of d.nicks) if (!(x.nick in names.staff)) add(out.todo.staff, (y) => y.nick === x.nick, () => ({ ...x, n: 1 }));
    for (const b of d.busy) { const t = names.staff[b.nick]; if (t) out.busy.push({ ...b, date: d.date, tid: t.id, tname: t.name }); }
    for (const a of d.appts) {
      const t = names.staff[a.nick];
      if (t === null) continue;
      const key = nameKey(a.name), rid = key in names.resident ? names.resident[key] : byKey.get(key) ?? null;
      let course: string | null = null, why = "", no = a.no;
      if (!rid) { why = names.resident[key] === null ? "" : "ยังไม่พบชื่อในทะเบียน"; if (!(key in names.resident)) add(out.todo.resident, (y) => y.key === key, () => ({ key, name: a.name, room: a.room, n: 1 })); }
      else {
        const mine = cases.filter((c) => c.resident_id === rid), eq = mine.filter((c) => a.total !== null && c.total === a.total), ck = `${rid}|${a.total ?? ""}`;
        const set = mine.find((c) => c.id === names.course[ck]);
        const hit = set ?? (eq.length === 1 ? eq[0] : mine.length === 1 ? mine[0] : null);
        if (hit) {
          course = hit.id;
          if (a.total !== null && hit.total !== a.total) { no = ""; if (!set) add(out.todo.mismatch, (y) => y.name === a.name && y.total === a.total, () => ({ name: a.name, total: a.total!, course: `${hit.name} (${hit.total} ครั้ง)`, n: 1 })); }
        } else if (mine.length) { why = "ยังไม่ได้เลือกคอร์ส"; add(out.todo.course, (y) => y.key === ck, () => ({ key: ck, name: a.name, total: a.total, options: eq.length ? eq : mine, n: 1 })); }
        else { why = "ไม่มีคอร์สที่เหลือครั้ง"; add(out.todo.nocourse, (y) => y.name === a.name, () => ({ name: a.name, room: a.room, n: 1 })); }
      }
      if (t) out.placed.push({ ...a, no, date: d.date, tid: t.id, tname: t.name, key: rid ?? key, course, ...(why ? { why } : {}) });
    }
  }
  return out;
}

const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
type Plan = Pick<PhysioCase, "id" | "used" | "total" | "therapist_id" | "therapist_name" | "plan_days" | "plan_time" | "plan_minutes"> & { plan_dates?: string[] | null; plan_slots?: PlanSlots | null };
/**
 * วางตารางจากชีตทับแผนของคอร์ส (ตอนอ่าน ไม่บันทึกลงคอร์ส) · วันที่มีในชีตใช้ชีตทั้งหมด วันอื่นใช้แผนเดิม
 *  นัดที่ลงคอร์สไม่ได้ (ไม่มีคอร์ส · นัดที่ 2 ของวันในคอร์สเดียวกัน · เกินครั้งที่เหลือ) = ช่วงไม่ว่างพร้อมชื่อ ไม่หายไปเงียบ ๆ
 *  done = มีบันทึกแล้ว: "คอร์ส|วันที่" และ "ชื่อผู้รับบริการ|วันที่" (คอร์สที่เพิ่งใช้ครบวันนี้ไม่อยู่ใน cases แล้ว)
 */
export function overlay<C extends Plan>(cases: C[], r: Resolved, today: string, done: Set<string>): { cases: (C & { sheet?: string[] })[]; blocks: PhysioBlock[] } {
  const cover = new Set(r.dates), blocks: PhysioBlock[] = [], by = new Map<string, Placed[]>();
  const asBlock = (p: Placed, why: string) => {
    if (done.has(`${nameKey(p.name)}|${p.date}`) && !p.course) return;
    blocks.push({ id: `sheet:${p.date}:${p.cell}`, therapist_id: p.tid, therapist_name: p.tname, date: p.date, s: p.s, e: p.e, by: null, sheet: true, pt: true, reason: `${p.room} ${p.name}${p.no && p.total ? ` ${p.no}/${p.total}` : ""}${p.place ? ` · ${p.place}` : ""}${why ? ` · ${why}` : ""}` });
  };
  for (const p of r.placed) if (p.course && cases.some((c) => c.id === p.course)) by.set(p.course, [...(by.get(p.course) ?? []), p]); else asBlock(p, p.why ?? "");
  const out = cases.map((c) => {
    const base = schedDates(c), mine = by.get(c.id) ?? [];
    if (!mine.length && !base(cover)) return c;
    const first = new Map<string, Placed>();
    for (const p of [...mine].sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s)) if (first.has(p.date)) asBlock(p, "นัดที่ 2 ของวันในคอร์สเดียวกัน"); else first.set(p.date, p);
    // เกินครั้งที่เหลือ: นับเฉพาะนัดที่ยังไม่ทำ ตั้งแต่วันนี้
    let left = c.total - c.used;
    const keep = [...first.values()].filter((p) => p.date < today || done.has(`${c.id}|${p.date}`) || left-- > 0 || (asBlock(p, "เกินจำนวนครั้งที่เหลือ"), false));
    const cut = <T,>(m?: Record<string, T>) => Object.fromEntries(Object.entries(m ?? {}).filter(([d]) => !cover.has(d))) as Record<string, T>;
    const s = c.plan_slots ?? {}, date = cut(s.date), at = cut(s.at), placeAt = cut(s.placeAt), memo = cut(s.memo), dur = cut(s.dur), no = cut(s.no), req = cut(s.req);
    for (const p of keep) {
      date[p.date] = { id: p.tid, name: p.tname } as Slot; at[p.date] = hm(p.s); dur[p.date] = p.e - p.s; placeAt[p.date] = p.place;
      if (p.memo) memo[p.date] = p.memo;
      if (p.no) no[p.date] = p.no;
      if (s.req?.[p.date]?.by.id === p.tid) req[p.date] = s.req[p.date];
    }
    const days = keep.map((p) => p.date), weekly = !!c.plan_days?.length && !c.plan_dates?.length;
    const slots = packSlots({ ...s, date, at, memo, dur, no, req, ...(weekly ? { add: [...new Set([...(s.add ?? []).filter((d) => !cover.has(d)), ...days])].sort(), skip: [...new Set([...(s.skip ?? []), ...cover])].filter((d) => !days.includes(d)).sort() } : { skip: (s.skip ?? []).filter((d) => !cover.has(d)) }) }) ?? {};
    // ห้องว่างในชีต = ว่าง ไม่ใช้ห้องประจำคอร์ส (packSlots เก็บค่าว่างในตารางย่อยไว้)
    if (Object.keys(placeAt).length) slots.placeAt = placeAt;
    const dates = weekly ? c.plan_dates : [...new Set([...(c.plan_dates ?? []).filter((d) => !cover.has(d)), ...(c.plan_dates?.length ? [] : (s.add ?? []).filter((d) => !cover.has(d))), ...days])].sort();
    return { ...c, plan_dates: dates?.length ? dates : null, plan_slots: slots, plan_time: c.plan_time ?? (keep[0] ? hm(keep[0].s) : null), therapist_id: c.therapist_id ?? keep[0]?.tid ?? null, therapist_name: c.therapist_name ?? keep[0]?.tname ?? null, sheet: days };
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

/** วางตารางจากชีตของทุกสาขาที่เชื่อมทับข้อมูลตารางทีมฟื้นฟู (physio_board) */
export function applySheets<C extends Plan & SheetCase & { branch_name: string }>(sheets: { branch: string; url: string | null; since: string; days: SheetDay[]; names: SheetNames }[], cases: C[], log: { course_id: string | null; resident_name: string; date: string }[], today: string) {
  const done = new Set(log.flatMap((l) => [`${l.course_id}|${l.date}`, `${nameKey(l.resident_name)}|${l.date}`]));
  let list: (C & { sheet?: string[] })[] = cases;
  const blocks: PhysioBlock[] = [], info: { branch: string; dates: string[]; url: string | null }[] = [], assigned: { course_id: string; date: string }[] = [];
  for (const s of sheets) {
    const mine = list.filter((c) => c.branch_name === s.branch), r = overlay(mine, resolve(s.days, s.names, mine), today, done), by = new Map(r.cases.map((c) => [c.id, c]));
    list = list.map((c) => by.get(c.id) ?? c); blocks.push(...r.blocks); info.push({ branch: s.branch, dates: s.days.map((d) => d.date), url: s.url });
    // "ไม่ได้ทำ" เริ่มนับจากวันที่เริ่มใช้ชีต
    for (const c of r.cases) if ((c as { sheet?: string[] }).sheet?.length) assigned.push({ course_id: c.id, date: s.since });
  }
  return { cases: list, blocks, sheets: info, assigned };
}
