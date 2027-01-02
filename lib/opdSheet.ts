/**
 * เพิ่มนัดจาก KIN OPD ลง Google Sheet ของทีมฟื้นฟู (2 ม.ค. 2570) · ไฟล์นี้ไม่แตะฐานข้อมูลและไม่เรียกเครือข่าย
 *  เพิ่มได้เฉพาะช่องว่าง ไม่แก้ ไม่ลบ ไม่ทับของเดิม · ไม่เดา: หาวัน คอลัมน์ หรือเวลาไม่เจอ = ไม่เขียน
 *  ก่อนเขียนลองวางในสำเนาของข้อมูล แล้วอ่านด้วยกติกาเดียวกับระบบ (parseTab) · นัดใหม่ต้องอ่านได้ตรง และของเดิมต้องไม่เปลี่ยนแม้แต่ช่องเดียว
 */
import { colName, parseTab, type SheetDay, type SheetTab } from "./rehabSheet";

export const OPD_BRANCH = "ลาดพร้าว 71";
export const OPD_SERVICES = ["PT", "OT", "ST", "PMS"] as const;
export type OpdAdd = { requestId: string; date: string; start: string; minutes: number; therapist: string; patient: string; service: (typeof OPD_SERVICES)[number]; no: number | null; total: number | null; note: string };
/** ตำแหน่งนับจาก 1 (ตาม Google Sheet) · check = ข้อความที่ต้องยังเหมือนเดิมตอนเขียนจริง */
export type OpdPlan = { gid: string; row: number; col: number; rows: number; text: string; cell: string; check: { row: number; col: number; text: string }[] };
export type Fail = { error: string; code: string; status: number };
const fail = (code: string, error: string, status = 409): Fail => ({ code, error, status });

const PHONE = /(?:\+?66|0)\d[\d\s-]{6,}\d/;
const hm = (v: string) => { const m = /^(\d{1,2})\s*[.:]\s*(\d{2})/.exec(v.trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const squash = (v: unknown) => (typeof v === "string" ? v.replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim() : "");
export const timeText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const realDate = (v: unknown): v is string => typeof v === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** ตรวจค่าที่ KIN OPD ส่งมา · now = เวลาไทย "YYYY-MM-DD HH:MM" */
export function readAdd(b: Record<string, unknown>, now: string): OpdAdd | Fail {
  const no = (why: string) => fail("invalid", why, 400);
  const requestId = typeof b.requestId === "string" ? b.requestId : "";
  if (!/^[\w-]{16,64}$/.test(requestId)) return no("requestId ต้องเป็นตัวอักษรอังกฤษ ตัวเลข - หรือ _ ยาว 16–64 ตัว (แนะนำ UUID)");
  if (!realDate(b.date)) return no("date ต้องเป็น YYYY-MM-DD (ค.ศ.)");
  const start = typeof b.start === "string" && /^([01]\d|2[0-3]):(00|15|30|45)$/.test(b.start) ? b.start : "";
  if (!start) return no("start ต้องเป็น HH:MM และลงท้าย 00 15 30 หรือ 45");
  if (`${b.date} ${start}` <= now) return no("เพิ่มนัดย้อนหลังไม่ได้");
  const minutes = b.minutes;
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 15 || minutes > 120 || minutes % 15) return no("minutes ต้องเป็น 15–120 และหาร 15 ลงตัว");
  const therapist = squash(b.therapist);
  if (!therapist || therapist.length > 40) return no("กรุณาระบุ therapist ตามชื่อเล่นที่ได้จาก GET");
  const raw = squash(b.patient), patient = /^(คุณ|นาย|นาง|น\.ส\.|ด\.[ชญ]\.)/.test(raw) ? raw : `คุณ ${raw}`;
  if (!raw || patient.length > 80) return no("กรุณาระบุชื่อผู้รับบริการ");
  const service = OPD_SERVICES.find((x) => x === b.service);
  if (!service) return no(`service ต้องเป็น ${OPD_SERVICES.join(" ")}`);
  const nth = b.no ?? null, total = b.total ?? null, ok = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 999;
  if ((nth === null) !== (total === null)) return no("no และ total ต้องส่งมาคู่กัน");
  if (nth !== null && (!ok(nth) || !ok(total) || (nth as number) > (total as number))) return no("no ต้องไม่เกิน total และเป็นเลขจำนวนเต็ม 1–999");
  const note = squash(b.note);
  if (note.length > 100) return no("note ยาวได้ไม่เกิน 100 ตัวอักษร");
  if (PHONE.test(note) || PHONE.test(raw)) return no("ไม่รับเบอร์โทรในชื่อหรือหมายเหตุ");
  if (/\d\s*\/\s*\d/.test(note)) return no("หมายเหตุห้ามมีเลขแบบ 1/10 · ระบบจะอ่านเป็นเลขครั้ง");
  return { requestId, date: b.date, start, minutes, therapist, patient, service, no: nth as number | null, total: total as number | null, note };
}

/** ข้อความในช่อง ตามแบบที่ทีมใช้: ชื่อ / PT 5/10 / OPD / หมายเหตุ */
export const cardText = (a: OpdAdd) => [a.patient, a.no ? `${a.service} ${a.no}/${a.total}` : a.service, "OPD", ...(a.note ? [a.note] : [])].join("\n");

const dayKey = (d: SheetDay) => JSON.stringify([d.appts, d.busy, d.bad, d.nicks]);

/** หาช่องที่จะเขียน · tab = แท็บที่เพิ่งอ่านจากชีตสด ๆ */
export function planAdd(tab: SheetTab, a: OpdAdd): OpdPlan | Fail {
  const before = parseTab(tab), day = before?.days.find((d) => d.date === a.date);
  if (!before || !day) return fail("no_day", "ยังไม่มีวันนี้ในชีต หรือหัววันที่ในชีตยังผิดอยู่ · ให้ทีมสร้างตารางของวันนั้นก่อน");
  const at = (r: number, c: number) => squash(tab.values[r]?.[c]), W = Math.max(...tab.values.map((r) => r.length));
  const isHead = (c: number) => /\d{1,2}\s*\/\s*\d{1,2}\s*\/\s*\d{2,4}/.test(at(0, c));
  const [y, m, d] = a.date.split("-").map(Number);
  const head = Array.from({ length: W }, (_, c) => c).filter((c) => { const x = /(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{2,4})/.exec(at(0, c)); return !!x && Number(x[1]) === d && Number(x[2]) === m && [y, y + 543].some((v) => v % 100 === Number(x[3]) % 100); });
  if (head.length !== 1) return fail("no_day", "หาคอลัมน์ของวันนี้ในชีตไม่ได้แน่ชัด");
  const cols: number[] = [];
  for (let c = head[0]; c < W && (c === head[0] || !isHead(c)); c++) if (at(2, c) === a.therapist) cols.push(c);
  if (!cols.length) return fail("no_therapist", `ไม่มีชื่อเล่น ${a.therapist} ในชีตของวันนี้`);
  if (cols.length > 1) return fail("no_therapist", `ชื่อเล่น ${a.therapist} มีมากกว่า 1 คอลัมน์ในวันนี้ · ให้เพิ่มที่ชีต`);
  const col = cols[0], unit = at(1, col);
  if (/ความงาม|home/i.test(unit)) return fail("no_therapist", "คอลัมน์นี้ไม่ใช่งานในตารางทีมฟื้นฟู");

  const s = hm(a.start)!, e = s + a.minutes, n = a.minutes / 15;
  const hours = /^(\d{1,2}\s*[.:]\s*\d{2})\s*(?:-|–|ถึง)\s*(\d{1,2}\s*[.:]\s*\d{2})/.exec(at(3, col)), h0 = hours && hm(hours[1]), h1 = hours && hm(hours[2]);
  if (h0 && h1 && h1 > h0 && (s < h0 || e > h1)) return fail("off_hours", `นอกเวลางานของ ${a.therapist} (${at(3, col)})`);
  if (day.busy.some((b) => b.nick === a.therapist && b.s === null)) return fail("off", `${a.therapist} หยุดวันนี้`);
  const taken = [...day.appts, ...day.busy].some((x) => x.nick === a.therapist && x.s !== null && x.s < e && s < x.e!);
  if (taken) return fail("taken", "เวลานี้ไม่ว่างแล้ว");

  const row = tab.values.findIndex((r, i) => i >= 4 && hm(squash(r?.[0])) === s);
  if (row < 0) return fail("no_time", "ไม่มีแถวของเวลานี้ในชีต");
  const check = [{ row: 1, col: head[0] + 1, text: at(0, head[0]) }, { row: 3, col: col + 1, text: at(2, col) }];
  for (let i = 0; i < n; i++) {
    const r = row + i, t = at(r, 0);
    if (r >= tab.values.length || hm(t) !== s + 15 * i) return fail("no_time", "แถวเวลาในชีตไม่ต่อเนื่องพอสำหรับนัดนี้");
    if (at(r, col)) return fail("taken", "เวลานี้ไม่ว่างแล้ว");
    if ((tab.merges ?? []).some(([mr, mc, mh, mw]) => r >= mr && r < mr + mh && col >= mc && col < mc + mw)) return fail("taken", "ช่องนี้ถูกรวมกับช่องอื่นอยู่ · ให้เพิ่มที่ชีต");
    check.push({ row: r + 1, col: 1, text: t });
  }
  const text = cardText(a), cell = `${colName(col)}${row + 1}`;

  // ลองวาง แล้วอ่านกลับ
  const values = tab.values.map((r, i) => { if (i !== row) return r; const x = [...r]; while (x.length <= col) x.push(""); x[col] = text; return x; });
  const after = parseTab({ ...tab, values, merges: [...(tab.merges ?? []), ...(n > 1 ? [[row, col, n, 1]] : [])] });
  const now = after?.days.find((x) => x.date === a.date), mine = now?.appts.find((x) => x.cell === cell);
  const want = a.no ? mine?.no === String(a.no) && mine?.total === a.total && mine?.service === a.service : mine?.no === "" && mine?.total === null;
  if (!now || !mine || mine.s !== s || mine.e !== e || squash(mine.name) !== a.patient || !want) return fail("unreadable", "ระบบอ่านชื่อหรือหมายเหตุแบบนี้กลับจากชีตไม่ตรง · ใช้ชื่อภาษาไทยไม่เกิน 3 คำ หรือให้เพิ่มที่ชีต", 422);
  const rest = after!.days.map((x) => dayKey(x === now ? { ...x, appts: x.appts.filter((y) => y !== mine) } : x));
  if (JSON.stringify(rest) !== JSON.stringify(before.days.map(dayKey))) return fail("unreadable", "ถ้าเพิ่มตรงนี้ นัดหรืองานข้างเคียงในชีตจะอ่านผิด · ให้เพิ่มที่ชีต", 422);
  return { gid: tab.gid, row: row + 1, col: col + 1, rows: n, text, cell, check };
}

/** ข้อมูลที่ส่งให้ KIN OPD: ไม่มีหมายเหตุ/อาการ และไม่บอกว่างานอื่นคืออะไร */
export const publicDay = (d: SheetDay) => ({
  date: d.date, therapists: d.nicks.map((x) => ({ name: x.nick, unit: x.unit })),
  appointments: d.appts.map((a) => ({ id: `${d.date}:${a.cell}`, therapist: a.nick, unit: a.unit, start: timeText(a.s), end: timeText(a.e), patient: a.name, room: a.room || null, opd: !!a.opd, service: a.service ?? null, no: a.no || null, total: a.total, place: a.place || null })),
  busy: d.busy.map((b) => ({ therapist: b.nick, start: b.s === null ? null : timeText(b.s), end: b.e === null ? null : timeText(b.e), allDay: b.s === null })),
});
