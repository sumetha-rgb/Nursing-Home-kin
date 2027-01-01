import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { can } from "@/lib/perms";
import { validAppointmentDate } from "@/lib/physio";
import { pushTo } from "@/lib/push";
import { THERAPIST_ROLES, type SessionUser } from "@/lib/roles";
import { hrDualEmails, hrNicknames } from "@/lib/hrSync";
import { sameSheetSlot, isPmsCourse, carryName, carryWhyNot, diffDays, isPersonName, lookAlike, nameKey, parseTab, pickCourse, pushText, resolve, SHEET_BRANCHES, SHEET_V, sheetNo, type SheetDay, type SheetTab } from "@/lib/rehabSheet";
import { WAIT_CONTRACT_MSG } from "@/lib/rooms";
import { mergeWaiting } from "@/lib/residentMerge";
import { addCarry, addPeople, autoPeople, casesOf, keyHash, loadSheets, noTable, sheetNewNames, startsAt, type SheetLog, type SheetRow } from "@/lib/rehabSheetServer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * ตารางทีมฟื้นฟูจาก Google Sheet (24 ธ.ค. 2569 · กติกาอ่าน/จับคู่ใน lib/rehabSheet)
 *  POST { key, gid, name, url, gids, values, merges, bg }   สคริปต์ในชีตส่งแท็บที่เพิ่งแก้ (ไม่มีการเข้าระบบ · ใช้รหัสของชีต)
 *  GET  ?branch=                       สถานะการเชื่อม + รายการที่ต้องจับคู่ (สิทธิ์ จ่ายเคสทีมฟื้นฟู)
 *  POST { op: "connect", branch }      สร้างรหัสใหม่ (รหัสเดิมใช้ไม่ได้ทันที) · รหัสแสดงครั้งเดียว ในระบบเก็บเฉพาะค่าแฮช
 *  POST { op: "toggle", branch, on }   หยุดใช้/ใช้ตารางจากชีต (ข้อมูลที่จับคู่ไว้ไม่หาย)
 *  POST { op: "names", branch, items: [{ kind, name, ref }] }   จับคู่ชื่อ · ref null = ไม่ต้องดึง / ไม่อยู่ในระบบ · ref "" = ล้างที่จับคู่ไว้
 *  POST { op: "people", branch, keys }   เพิ่มชื่อในชีตที่ยังไม่มีในทะเบียนเป็นผู้รับบริการสถานะ รอเปิดสัญญา (แคชเชียร์เปิดสัญญาต่อ)
 *  POST { op: "link", date, cell, name, check? + remember? | record? | forget?, residentId?, newPerson?, courseId?, courseName? }   กดนัดของวันนี้หรือวันข้างหน้าในตาราง: ผูกชื่อ/คอร์สแล้วบันทึกต่อได้เลย (ไม่ทับที่จับคู่ไว้แล้ว · คอร์สยกมาใช้เลขจากชีตเท่านั้น)
 */
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const NO_TABLE = "ยังไม่ได้สร้างตาราง rehab_sheets ในฐานข้อมูล";
const TODAY = "(now() AT TIME ZONE 'Asia/Bangkok')::date";
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** แจ้งเตือนเฉพาะนัดวันนี้ถึงพรุ่งนี้ (ตอนหัวหน้าลงตารางทั้งสัปดาห์จะได้ไม่เด้งทุกนาที) · วันถัดไปตารางเปลี่ยนให้เงียบ ๆ */
const PUSH_DAYS = 1;
const MAX_BODY = 3_000_000;

const residentsOf = (branch: string) => sql(`SELECT id, full_name AS name, nullif(trim(room), '-') AS room, coalesce(status, '') LIKE 'รอเปิดสัญญา%' AS wait FROM residents WHERE branch_name = $1 AND coalesce(status, '') NOT LIKE 'ย้ายออก%' ORDER BY room, full_name`, [branch]) as unknown as Promise<{ id: string; name: string; room: string | null; wait: boolean }[]>;
const addLog = (branch: string, x: SheetLog) => sql(`UPDATE rehab_sheets SET log = (SELECT coalesce(jsonb_agg(q.x ORDER BY q.o), '[]') FROM (SELECT t.x, t.o FROM jsonb_array_elements($2::jsonb || log) WITH ORDINALITY t(x, o) ORDER BY t.o LIMIT 50) q) WHERE branch = $1`, [branch, JSON.stringify([x])]);
const nowTh = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 16).replace("T", " ");

/** รับ 1 แท็บจากชีต */
async function sync(req: NextRequest, b: Record<string, unknown>) {
  const key = str(b.key, 100);
  if (key.length < 20) return bad("รหัสไม่ถูกต้อง", 401);
  const [hit] = (await sql(`SELECT branch, is_on, ${TODAY}::text AS today, since::text AS since FROM rehab_sheets WHERE key_hash = $1`, [keyHash(key)])) as { branch: string; is_on: boolean; today: string; since: string }[];
  if (!hit) return bad("รหัสไม่ถูกต้อง หรือมีการสร้างรหัสใหม่แล้ว", 401);
  const { branch, today } = hit, tab: SheetTab = { gid: str(b.gid, 30), name: str(b.name, 100), values: b.values as string[][], merges: b.merges as number[][], bg: b.bg as number[][] };
  const url = str(b.url, 300), okUrl = /^https:\/\/docs\.google\.com\/spreadsheets\//.test(url) ? url : null;
  const seen = (tabName: string | null) => sql(`UPDATE rehab_sheets SET last_at = now(), last_tab = coalesce($2, last_tab), sheet_url = coalesce($3, sheet_url) WHERE branch = $1`, [branch, tabName, okUrl]);
  // แท็บที่คัดลอกไว้ (ชื่อขึ้นต้น สำเนา) และแท็บที่ไม่ใช่ตาราง = ไม่อ่าน
  const p = !tab.gid || /^(สำเนา|copy of)/i.test(tab.name) ? null : parseTab(tab);
  if (!p) { await seen(null); return NextResponse.json({ ok: true, skipped: true }); }
  const from = plus(today, -7), gids = (Array.isArray(b.gids) ? b.gids : []).map(String).slice(0, 500);
  const [had, cases, residents] = await Promise.all([loadSheets(branch, from, false), casesOf(branch), residentsOf(branch)]);
  const was = had[0], own = (await sql(`SELECT day::text AS day, gid FROM rehab_sheet_days WHERE branch = $1 AND day >= $2::date`, [branch, from])) as { day: string; gid: string }[];
  const gone = (g: string) => gids.length > 0 && !gids.includes(g);
  // วันเดียวกันอยู่ใน 2 แท็บ = ใช้แท็บเดิม
  const take = p.days.filter((d) => d.date >= from && !own.some((o) => o.day === d.date && o.gid !== tab.gid && !gone(o.gid)));
  const clash = p.days.filter((d) => d.date >= from && !take.includes(d));
  // วันที่หายไปจากแท็บนี้ (เปลี่ยนวันที่) หรือแท็บถูกลบ = เอาออก · หัววันที่ผิดอยู่ = ยังไม่ลบอะไร กันนัดหายตอนกำลังแก้
  const drop = own.filter((o) => o.day >= today && !take.some((d) => d.date === o.day) && (gone(o.gid) || (o.gid === tab.gid && !p.bad.length))).map((o) => o.day);
  const put = take.map((d) => sql(`INSERT INTO rehab_sheet_days (branch, day, gid, data) VALUES ($1, $2::date, $3, $4::jsonb)
      ON CONFLICT (branch, day) DO UPDATE SET gid = EXCLUDED.gid, data = EXCLUDED.data, updated_at = now() WHERE rehab_sheet_days.data IS DISTINCT FROM EXCLUDED.data OR rehab_sheet_days.gid <> EXCLUDED.gid`, [branch, d.date, tab.gid, JSON.stringify(d)]));
  await sql.transaction([...put, ...(drop.length ? [sql(`DELETE FROM rehab_sheet_days WHERE branch = $1 AND day = ANY($2::date[])`, [branch, drop])] : []), seen(tab.name)]);

  // เทียบเฉพาะวันที่เคยรับแล้ว (รับครั้งแรก/สัปดาห์ใหม่ และวันที่อ่านไว้ด้วยกติการุ่นเก่า = ไม่แจ้ง)
  const old = (was?.days ?? []).filter((d) => d.date >= today && d.v === SHEET_V), both = new Set(old.map((d) => d.date));
  const names = was?.names ?? { staff: {}, resident: {}, course: {} };
  const now: SheetDay[] = [...take.filter((d) => both.has(d.date)), ...old.filter((d) => !take.some((x) => x.date === d.date) && !drop.includes(d.date))];
  const a = resolve(old, names, cases, residents).placed, z = resolve(now, names, cases, residents).placed;
  const all = diffDays(a, z, today), until = plus(today, PUSH_DAYS), soon = hit.is_on ? diffDays(a.filter((x) => x.date <= until), z.filter((x) => x.date <= until), today) : [];
  const n = all.reduce((s, x) => s + x.lines.length, 0), fresh = take.filter((d) => d.date >= today && !both.has(d.date)).length;
  await Promise.all(soon.map((x) => pushTo([x.tid], { title: "ตารางทีมฟื้นฟูเปลี่ยน", body: pushText(x.lines), url: "/staff", tag: `physio-sheet-${x.tid}` })));
  // ทุกคนในชีตขึ้นเป็นผู้รับบริการ (รอเปิดสัญญา) ทันที แคชเชียร์เปิดสัญญาทีหลัง · เพิ่มไม่สำเร็จไม่ทำให้การรับตารางล้ม
  const people = hit.is_on ? await autoPeople(branch, [...(was?.days ?? []).filter((d) => !take.some((x) => x.date === d.date) && !drop.includes(d.date)), ...take], names, residents).catch((e) => { console.error("[rehab-sheet] เพิ่มชื่อไม่สำเร็จ", e); return [] as string[]; }) : [];
  if (people.length) await audit(req, null, [{ area: "residents", action: "create", recordId: `sheet:${branch}`, branch, summary: `เพิ่มผู้รับบริการรอเปิดสัญญาจาก Google Sheet ${people.length} คน · ${people.join(", ")}`.slice(0, 1500) }], "Google Sheet");
  // ชื่อที่รอเปิดสัญญาแต่ตรงกับคนที่เปิดสัญญาแล้ว (ต่างแค่คำนำหน้า) = รวมเป็นคนเดียว
  const merged = await mergeWaiting([branch]).catch((e) => { console.error("[rehab-sheet] รวมชื่อไม่สำเร็จ", e); return []; });
  if (merged.length) await audit(req, null, merged.map((m) => ({ area: "residents", action: "update" as const, recordId: m.id, branch, summary: `รวมชื่อรอเปิดสัญญากับคนที่เปิดสัญญาแล้ว · ${m.name}` })), "Google Sheet");
  const notes = [...(people.length ? [`เพิ่มผู้รับบริการรอเปิดสัญญา ${people.length} คน`] : []), ...(fresh ? [`รับตารางใหม่ ${fresh} วัน`] : []), ...(n ? [`เปลี่ยน ${n} นัด${soon.length ? ` · แจ้งเตือน ${soon.length} คน` : ""}`] : []), ...(drop.length ? [`เอาออก ${drop.length} วัน`] : []), ...(p.bad.length ? [`หัววันที่ต้องแก้ ${p.bad.length} ช่อง`] : []), ...(clash.length ? [`${clash.length} วันซ้ำกับแท็บอื่น ใช้แท็บเดิม`] : [])];
  if (notes.length) {
    await addLog(branch, { at: nowTh(), tab: tab.name, text: notes.join(" · "), lines: [...all.flatMap((x) => x.lines.map((l) => `${x.tname}: ${l}`)), ...p.bad.map((x) => `ช่อง ${x.cell}: ${x.why}`)].slice(0, 20) });
    if (n || drop.length) await audit(req, null, [{ area: "physio", action: "update", recordId: `sheet:${branch}`, branch, summary: `Google Sheet ตารางทีมฟื้นฟู (${tab.name}): ${notes.join(" · ")}` }], "Google Sheet");
  }
  return NextResponse.json({ ok: true, days: take.length, changed: n });
}

/**
 * ผูกนัด 1 นัด กับผู้รับบริการและคอร์ส (กดช่องในตาราง) → คอร์สที่พร้อมบันทึก
 *  check = ดูอย่างเดียวว่าบันทึกได้เลยไหม หรือยังต้องถามอะไร (need: person / course) · ไม่บันทึกอะไร
 *  check + remember = เพิ่งกดเลือกคน/คอร์สที่มีอยู่แล้ว: จำทันที ปิดฟอร์มโดยไม่บันทึกแล้วครั้งต่อไปไม่ถามซ้ำ (คนใหม่และคอร์สยกมายังเพิ่มตอนกดบันทึกเท่านั้น)
 *  forget = เลิกจำที่เลือกผิด: คนที่เลือกเอง หรือคนที่มีสิทธิ์จ่ายเคส · ไม่แก้บันทึกหรือคอร์สที่ตัดไปแล้ว
 *  record = ตอนกดบันทึกในแบบบันทึก: ชื่อที่ยังไม่มีในทะเบียนเพิ่มเป็น รอเปิดสัญญา · ไม่มีคอร์สและยกมาไม่ได้ = ตอบ nocourse (บันทึกโดยไม่ตัดครั้ง)
 *  ไม่ส่งทั้งสองอย่าง = ผูกอย่างเดียว (คนจัดตารางที่ไม่มีสิทธิ์บันทึก)
 */
async function link(req: NextRequest, me: SessionUser, branch: string, b: Record<string, unknown>) {
  const dry = b.check === true, rec = dry || b.record === true;
  if (rec && !can(me, "physio.record")) return forbidden("บันทึกการฟื้นฟูได้เฉพาะนักบำบัด (สิทธิ์ บันทึกการฟื้นฟู)");
  const [{ d: today }] = (await sql(`SELECT ${TODAY}::text AS d`)) as { d: string }[];
  const on = b.date;
  if (!validAppointmentDate(on)) return bad("วันนัดไม่ถูกต้อง");
  if (on < today && !rec && b.forget !== true) return bad("ผูกนัดย้อนหลังได้เมื่อบันทึกการฟื้นฟูเท่านั้น");
  const fromDay = on < today ? on : today;
  const [[st], cases] = await Promise.all([loadSheets(branch, fromDay), casesOf(branch)]);
  const day = st?.days.find((d) => d.date === on), a = day?.appts.find((x) => x.cell === str(b.cell, 10));
  if (!st || !a || a.name !== str(b.name, 80) || (b.forget !== true && !sameSheetSlot(a, b))) return bad("นัดนี้ในชีตเพิ่งเปลี่ยน · ปิดแล้วเปิดตารางใหม่", 409);
  const key = nameKey(a.name), same = st.residents.filter((r) => nameKey(r.name) === key);
  if (st.names.resident[key] === null) return bad("หัวหน้าทีมฟื้นฟูตั้งไว้ว่าชื่อนี้ไม่อยู่ในระบบ · แจ้งหัวหน้าให้แก้ที่แท็บ เชื่อม Google Sheet", 409);
  const known = st.names.resident[key] ?? (same.length === 1 ? same[0].id : null), rid = known ?? str(b.residentId, 80);
  let who = st.residents.find((r) => r.id === rid);
  if (rid && !who) return bad("ไม่พบผู้รับบริการในสาขานี้", 404);
  if (known && b.residentId && b.residentId !== known) return bad(`ชื่อนี้จับคู่กับ ${who!.name} อยู่แล้ว · ถ้าผิดให้หัวหน้าทีมฟื้นฟูแก้`, 409);
  // ชื่อที่ยังไม่มีในทะเบียน: เพิ่มให้ตอนกดบันทึก · มีคนชื่อคล้ายกัน = ต้องให้คนกดเลือกเอง (ไม่เดา)
  const canNew = rec && !same.length && isPersonName(a.name), near = who ? [] : lookAlike(a, st.residents).slice(0, 4), fresh = !who && canNew && (b.newPerson === true || !near.length);
  if (!who && !fresh) return dry ? NextResponse.json({ ok: true, need: "person", near: near.map((r) => ({ id: r.id, name: r.name, room: r.room })), canNew }) : bad("กรุณาเลือกผู้รับบริการ");
  const mine = who ? cases.filter((c) => c.resident_id === rid) : [], id0 = who ? rid : key, pk = pickCourse(mine, st.names, id0, a), ck = pk.key;
  /** ชื่อในชีตตรงกับคนนี้คนเดียวอยู่แล้ว (ไม่ได้เกิดจากการเลือก) */
  const auto = same.length === 1 && same[0].id === who?.id;
  if (b.forget === true) {
    // ชื่อตรงกันอยู่แล้ว = ไม่ลบการจับคู่คน (แคชเชียร์แก้ชื่อภายหลังแล้วนัดยังตามไป) ลบเฉพาะคอร์สที่เลือกไว้
    const kinds = [...(who && !auto ? ["resident"] : []), "course"], own = can(me, "physio.assign") ? null : me.name;
    const del = (await sql(`DELETE FROM rehab_sheet_names WHERE branch = $1 AND kind = ANY($2::text[]) AND name = CASE kind WHEN 'resident' THEN $3 ELSE $4 END AND ($5::text IS NULL OR made_by = $5) RETURNING kind`, [branch, kinds, key, ck, own])) as { kind: string }[];
    if (!del.length) return bad("ชื่อหรือคอร์สนี้คนอื่นเลือกไว้ · แจ้งหัวหน้าทีมฟื้นฟูแก้ที่แท็บ เชื่อม Google Sheet", 409);
    await audit(req, me, [{ area: "physio", action: "update", recordId: who?.id ?? `sheet:${branch}`, branch, summary: `เลิกจับคู่นัดจาก Google Sheet: ${a.name}${del.some((x) => x.kind === "resident") ? ` ≠ ${who!.name}` : " · เลือกคอร์สใหม่"}` }]);
    return NextResponse.json({ ok: true });
  }
  /** คอร์สยกมาของชุดที่ชีตนับแยก: ชื่อมีหน่วยกำกับ ไม่ปนกับคอร์สของชุดอื่น */
  const tag = pk.units ? ` (${pk.units.join("+")})` : "", ownName = a.total ? `${carryName(a.unit, a.total, a.service)}${tag}` : "";
  // คอร์สยกมาจากนัดข้างหน้า: นับจากนัดแรกที่ยังไม่ถึงของชุดเดียวกัน (ไม่ข้ามครั้งของนัดก่อนหน้าที่ยังไม่ได้ทำ)
  const nos = st.days.filter((d) => d.date >= today && d.date < on).flatMap((d) => d.appts.filter((x) => nameKey(x.name) === key && x.total === a.total && (x.service === "PMS") === (a.service === "PMS") && (!pk.units || pk.units.includes(x.unit))).map((x) => sheetNo(x.no))).filter((n): n is number => !!n && n <= (sheetNo(a.no) ?? 0));
  const from = nos.length ? { ...a, no: String(Math.min(...nos)) } : a;
  /** ยกคอร์สมาจากเลขในชีตไม่ได้ = เหตุผล (ครั้งที่ 1 · ไม่มีเลข · คอร์สเดิมครบ) */
  const whyNot = async () => {
    if (!who) return carryWhyNot(from, false);
    const history = await sql`SELECT DISTINCT name FROM physio_courses WHERE resident_id = ${rid}` as { name: string }[];
    const hadCourse = pk.units ? !!st.names.course[ck] || history.some((c) => c.name === ownName)
      : history.some((c) => isPmsCourse(c.name) === (a.service === "PMS"));
    return carryWhyNot(from, hadCourse);
  };
  // ชีตนับแยกมากกว่าจำนวนคอร์สที่มี = เลือกแยกเป็นคอร์สของชุดนี้ได้ (นับต่อจากชีต)
  const canOwn = pk.options.length > 0 && pk.extra && !(await whyNot()), own = canOwn && b.courseId === "new";
  let course = pk.course, chose = false;
  if (!course && pk.options.length && !own) {
    course = pk.options.find((c) => c.id === str(b.courseId, 80)) ?? null; chose = true;
    if (!course && !dry) return bad("กรุณาเลือกคอร์สที่จะใช้");
  }
  if (b.courseId && !own && course?.id !== b.courseId) return bad("คอร์สไม่ตรงกับนัดในชีต · ปิดแล้วเปิดตารางใหม่", 409);
  if (!course && !pk.options.length && who?.wait && !rec) return bad(`${who.name} ${WAIT_CONTRACT_MSG}`, 409);
  const no = course || pk.options.length ? "" : await whyNot();
  if (no && !rec) return bad(`${no} · แจ้งหัวหน้าทีมฟื้นฟูหรือแคชเชียร์`, 409);
  // ครั้งที่อิงเลขในชีต: คิดเหมือนเลือกคอร์สนั้นแล้ว (เลขก่อนเลือกกับตอนบันทึกจึงตรงกัน)
  const starts = mine.length ? await startsAt(branch, fromDay) : null, startOf = (c: { id: string }) => starts?.({ [ck]: c.id }).get(c.id), usedOf = (c: { id: string; used: number }) => Math.max(c.used, startOf(c)?.used ?? 0);
  if (dry) {
    const pins = b.remember === true ? [...(who && !known ? [keep("resident", key, rid)] : []), ...(course && chose ? [keep("course", ck, course.id)] : [])] : [];
    if (pins.length) {
      await sql.transaction(pins);
      await audit(req, me, [{ area: "physio", action: "update", recordId: course?.id ?? who!.id, branch, summary: `จับคู่นัดจาก Google Sheet: ${a.name} = ${who!.name}${course && chose ? ` · ใช้คอร์ส ${course.name}` : ""}` }]);
    }
    if (!course && pk.options.length && !own) {
      // ผู้ช่วย (PTA) = คอร์สพื้นฐาน · หน่วยอื่น = คอร์สวิชาชีพ: แนะนำไว้บนสุด คนกดเลือกเอง
      const fit = (c: { name: string }) => (/^PTA/i.test(a.unit) ? /พื้นฐาน/ : /วิชาชีพ/).test(c.name);
      return NextResponse.json({ ok: true, need: "course", resident: { id: rid, name: who!.name }, units: pk.units, options: [...pk.options].sort((x, y) => Number(fit(y)) - Number(fit(x))).map((c) => ({ id: c.id, name: c.name, total: c.total, used: usedOf(c), fit: fit(c) })), own: canOwn ? { name: ownName, total: a.total, used: sheetNo(from.no)! - 1 } : null });
    }
    if (course) { const [x] = (await sql(`SELECT to_char(expires_on, 'DD/MM/YYYY') AS d FROM physio_courses WHERE id = $1 AND expires_on < ${TODAY}`, [course.id])) as { d: string }[]; if (x) return bad(`คอร์ส ${course.name} หมดอายุแล้ว (${x.d}) · แจ้งผู้จัดการสาขาต่ออายุก่อนบันทึก`, 409); }
    return NextResponse.json({ ok: true, need: null, resident: { id: who?.id ?? null, name: who?.name ?? a.name, room: who?.room ?? a.room, fresh, wait: fresh || !!who?.wait }, nocourse: no, pin: !!who && (!auto || !!st.names.course[ck] || (!!course && chose)),
      course: course ? { id: course.id, name: course.name, total: course.total, used: usedOf(course), warn: startOf(course)?.why ?? "" } : no ? null : { id: null, name: ownName, total: a.total, used: sheetNo(from.no)! - 1, warn: "" } });
  }
  // ---- บันทึกจริงตั้งแต่บรรทัดนี้
  const say: string[] = [], put: ReturnType<typeof keep>[] = [];
  function keep(kind: string, name: string, ref: string) { return sql`INSERT INTO rehab_sheet_names (branch, kind, name, ref, made_by) VALUES (${branch}, ${kind}, ${name}, ${ref}, ${me.name}) ON CONFLICT (branch, kind, name) DO UPDATE SET ref = EXCLUDED.ref, made_by = EXCLUDED.made_by, made_at = now() WHERE ${kind} = 'course'`; }
  if (fresh) {
    const added = await addPeople(branch, [{ key, name: a.name.trim().replace(/\s+/g, " "), room: a.room }], me.name);
    [who] = (await sql`SELECT r.id, r.full_name AS name, nullif(trim(r.room), '-') AS room, true AS wait FROM rehab_sheet_names n JOIN residents r ON r.id = n.ref WHERE n.branch = ${branch} AND n.kind = 'resident' AND n.name = ${key}`) as { id: string; name: string; room: string | null; wait: boolean }[];
    if (!who) return bad("เพิ่มชื่อไม่สำเร็จ · ปิดแล้วกดนัดนี้ใหม่", 409);
    if (added.length) say.push(`เพิ่ม ${who.name} ในทะเบียน (รอเปิดสัญญา)`);
  } else if (!known) { put.push(keep("resident", key, rid)); say.push(`จับคู่ ${a.name} = ${who!.name}`); }
  if (course && chose) { put.push(keep("course", ck, course.id)); say.push(`ใช้คอร์ส ${course.name}`); }
  if (!course && !no) {
    const typed = str(b.courseName, 100), name = typed ? (tag && !typed.includes(tag.trim()) ? `${typed}${tag}` : typed) : rec ? ownName : "", used = sheetNo(from.no)! - 1, id = randomUUID();
    if (!name) return bad("กรุณากรอกชื่อคอร์ส");
    if (isPmsCourse(name) !== (a.service === "PMS")) return bad("ชื่อคอร์สต้องตรงกับประเภทบริการ PMS หรือกายภาพในชีต");
    if (!(await addCarry(id, { id: who!.id, full_name: who!.name, branch_name: branch }, name, a.total!, used, me.name))) return bad("มีคนเพิ่มคอร์สนี้ไปแล้ว · ปิดแล้วเปิดตารางใหม่", 409);
    course = { id, resident_id: who!.id, resident_name: who!.name, name, total: a.total!, used };
    // ชุดที่ชีตนับแยก: จำว่าชุดนี้ใช้คอร์สนี้ (ชุดอื่นของคนเดียวกันไม่มาตัดคอร์สนี้)
    if (pk.units) put.push(keep("course", `${who!.id}${ck.slice(id0.length)}`, id));
    say.push(`คอร์สยกมา ${name} ${a.total} ครั้ง · ใช้ไปก่อนเข้าระบบ ${used} (เลขจากชีต)`);
  }
  if (put.length) await sql.transaction(put);
  if (say.length) await audit(req, me, [{ area: "physio", action: "update", recordId: course?.id ?? who!.id, branch, summary: `ผูกนัดจาก Google Sheet ${on === today ? "วันนี้" : on}: ${say.join(" · ")} · ${who!.name}` }]);
  return NextResponse.json({ ok: true, resident: { id: who!.id, name: who!.name }, nocourse: no, course: course ? { ...course, used: usedOf(course), room: who!.room } : null });
}

/** สาขาที่จัดการได้: ผู้บริหาร = เลือกได้ · คนอื่น = สาขาตัวเอง */
const branchOf = (me: SessionUser, want: string) => { const b = me.role === "Global Admin" ? want : me.branch ?? ""; return SHEET_BRANCHES.includes(b) ? b : null; };

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดตารางทีมฟื้นฟู");
  const branch = branchOf(me, req.nextUrl.searchParams.get("branch") ?? "");
  if (!branch) return bad("สาขานี้ยังไม่ได้ใช้ตารางจาก Google Sheet");
  try {
    await sql`SELECT 1 FROM rehab_sheets LIMIT 1`;
  } catch (e) { if (noTable(e)) return NextResponse.json({ ready: false }); throw e; }
  const [{ d: today }] = (await sql(`SELECT ${TODAY}::text AS d`)) as { d: string }[];
  const [st] = await loadSheets(branch, today, false);
  if (!st) return NextResponse.json({ ready: true, sheet: null });
  const [cases, residents, staff] = await Promise.all([casesOf(branch), residentsOf(branch),
    sql(`SELECT id, full_name AS name, coalesce(branch_name, '') AS branch, access_level AS role FROM staff_users s WHERE coalesce(status, 'ทำงาน') = 'ทำงาน' AND (access_level = ANY($1) OR (access_level IN ('Nurse', 'Nurse Aide', 'Head Nurse') AND ('physio.record' = ANY(coalesce(permissions, '{}')) OR lower(trim(email)) = ANY($2::text[])))) ORDER BY (branch_name = $3) DESC, full_name`,
      [THERAPIST_ROLES, [...(await hrDualEmails())], branch]) as unknown as Promise<{ id: string; name: string; branch: string; role: string }[]>]);
  const fresh = await sheetNewNames(st);
  const r = resolve(st.days, st.names, cases, residents), nk = await hrNicknames(staff.map((s) => s.id));
  const nicks = new Map<string, { nick: string; units: string[]; n: number }>();
  for (const d of st.days) for (const x of d.nicks) { const v = nicks.get(x.nick) ?? { nick: x.nick, units: [], n: 0 }; if (x.unit && !v.units.includes(x.unit)) v.units.push(x.unit); nicks.set(x.nick, v); }
  for (const d of st.days) for (const a of d.appts) { const v = nicks.get(a.nick); if (v) v.n++; }
  /** แนะนำเมื่อมีคนเดียวเท่านั้น: ชื่อเล่นใน KIN HR ตรงกัน หรือชื่อจริงตรงกัน */
  const guess = (nick: string) => { const k = nameKey(nick), m = staff.filter((s) => nameKey(nk[s.id] ?? "") === k || nameKey(s.name.split(/\s+/)[0]) === k); return m.length === 1 ? m[0].id : null; };
  const { days: _d, names, residents: _r, ...sheet } = st;
  return NextResponse.json({
    ready: true, sheet: sheet as SheetRow, today, dates: r.dates, appts: st.days.reduce((s, d) => s + d.appts.length, 0),
    linked: r.placed.filter((x) => x.course).length, staff: [...nicks.values()].map((x) => ({ ...x, ref: x.nick in names.staff ? names.staff[x.nick]?.id ?? null : undefined, guess: x.nick in names.staff ? undefined : guess(x.nick) })),
    todo: { ...r.todo, resident: r.todo.resident.map((x) => { const m = residents.filter((p) => p.room && p.room.replace(/\s/g, "") === x.room); return { ...x, guess: m.length === 1 ? m[0].id : null }; }) },
    // ที่จับคู่ไว้แล้ว (แก้ได้) · ชื่อในชีตเก็บเป็นชื่อที่ตัดช่องว่าง
    matched: Object.entries(names.resident).map(([k, ref]) => ({ key: k, ref, name: st.days.flatMap((d) => d.appts).find((a) => nameKey(a.name) === k)?.name ?? k })),
    therapists: staff, residents, fresh,
  });
}

export async function POST(req: NextRequest) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return bad("ข้อมูลใหญ่เกินไป", 413);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (!b.op) return await sync(req, b);
    const me = await currentUser(req);
    if (!me) return unauthorized();
    if (!can(me, "physio.assign") && !(b.op === "link" && can(me, "physio.record"))) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดตารางทีมฟื้นฟู");
    const branch = branchOf(me, str(b.branch, 80));
    if (!branch) return bad("สาขานี้ยังไม่ได้ใช้ตารางจาก Google Sheet");
    if (b.op === "link") return await link(req, me, branch, b);
    const log = (summary: string) => audit(req, me, [{ area: "physio", action: "update", recordId: `sheet:${branch}`, branch, summary }]);
    if (b.op === "people") {
      const [st] = await loadSheets(branch, "2000-01-01", false);
      if (!st) return bad("ยังไม่ได้เชื่อมชีต", 404);
      // รับเฉพาะชื่อที่มีในชีตจริงและยังไม่มีในทะเบียน (ชื่อและห้องใช้จากชีต ไม่ใช้ค่าที่ส่งมา)
      const keys = (Array.isArray(b.keys) ? b.keys : []).map(String), list = (await sheetNewNames(st)).filter((x) => keys.includes(x.key));
      const put = await addPeople(branch, list, me.name);
      if (put.length) await audit(req, me, [{ area: "residents", action: "create", recordId: `sheet:${branch}`, branch, summary: `เพิ่มผู้รับบริการรอเปิดสัญญาจาก Google Sheet ${put.length} คน · ${put.join(", ")}`.slice(0, 1500) }]);
      return NextResponse.json({ ok: true, added: put.length });
    }
    if (b.op === "connect") {
      const key = randomBytes(32).toString("base64url");
      await sql`INSERT INTO rehab_sheets (branch, key_hash, key_hint, created_by) VALUES (${branch}, ${keyHash(key)}, ${key.slice(-4)}, ${me.name})
        ON CONFLICT (branch) DO UPDATE SET key_hash = EXCLUDED.key_hash, key_hint = EXCLUDED.key_hint`;
      await log("สร้างรหัสเชื่อม Google Sheet ตารางทีมฟื้นฟู");
      return NextResponse.json({ ok: true, key });
    }
    if (b.op === "toggle") {
      const on = b.on === true;
      // เปิดใช้อีกครั้ง = เริ่มนับจากวันนี้ (วันที่หยุดไปใช้แผนในระบบ)
      const r = await sql(`UPDATE rehab_sheets SET is_on = $2, since = CASE WHEN $2 AND NOT is_on THEN ${TODAY} ELSE since END WHERE branch = $1 RETURNING branch`, [branch, on]);
      if (!r.length) return bad("ยังไม่ได้เชื่อมชีต", 404);
      await log(on ? "ใช้ตารางทีมฟื้นฟูจาก Google Sheet" : "หยุดใช้ตารางทีมฟื้นฟูจาก Google Sheet");
      return NextResponse.json({ ok: true });
    }
    if (b.op === "names") {
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200).map((x: Record<string, unknown>) => ({ kind: str(x?.kind, 10), name: str(x?.name, 160), ref: x?.ref === null ? null : str(x?.ref, 80) }));
      if (!items.length || items.some((x) => !["staff", "resident", "course"].includes(x.kind) || !x.name || (x.kind === "course" && x.ref === null))) return bad("ข้อมูลจับคู่ไม่ครบ");
      const refs = (k: string) => [...new Set(items.filter((x) => x.kind === k && x.ref).map((x) => x.ref as string))];
      const [s, r, c] = await Promise.all([sql`SELECT id FROM staff_users WHERE id = ANY(${refs("staff")})`, sql`SELECT id FROM residents WHERE branch_name = ${branch} AND id = ANY(${refs("resident")})`, sql`SELECT id, resident_id, name, total FROM physio_courses WHERE branch_name = ${branch} AND id = ANY(${refs("course")})`]) as { id: string; resident_id?: string; name: string; total: number }[][];
      if (s.length < refs("staff").length || r.length < refs("resident").length || c.length < refs("course").length) return bad("ไม่พบบัญชี ผู้รับบริการ หรือคอร์สที่เลือก", 404);
      if (items.some((x) => x.kind === "course" && x.ref && c.find((y) => y.id === x.ref)?.resident_id !== x.name.split("|")[0])) return bad("คอร์สที่เลือกไม่ใช่ของผู้รับบริการคนนี้");
      for (const x of items) if (x.kind === "course" && x.ref) {
        const selected = c.find((y) => y.id === x.ref)!;
        const pms = x.name.endsWith("|service:PMS");
        if (isPmsCourse(selected.name) !== pms || (pms && selected.total !== Number(x.name.split("|")[1]))) return bad("คอร์สที่เลือกไม่ตรงกับบริการในชีต");
      }
      await sql.transaction(items.map((x) => x.ref === "" ? sql`DELETE FROM rehab_sheet_names WHERE branch = ${branch} AND kind = ${x.kind} AND name = ${x.name}`
        : sql`INSERT INTO rehab_sheet_names (branch, kind, name, ref, made_by) VALUES (${branch}, ${x.kind}, ${x.name}, ${x.ref}, ${me.name}) ON CONFLICT (branch, kind, name) DO UPDATE SET ref = EXCLUDED.ref, made_by = EXCLUDED.made_by, made_at = now()`));
      await log(`จับคู่ชื่อใน Google Sheet ตารางทีมฟื้นฟู ${items.length} รายการ`);
      return NextResponse.json({ ok: true });
    }
    return bad("ไม่รู้จักคำสั่งนี้");
  } catch (e) {
    if (noTable(e)) return bad(NO_TABLE, 503);
    console.error("[rehab-sheet]", e);
    return bad("บันทึกไม่สำเร็จ", 500);
  }
}
