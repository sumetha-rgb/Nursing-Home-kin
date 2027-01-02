// ใช้ฝั่ง server เท่านั้น: รับ 1 แท็บจาก Google Sheet เข้าฐานข้อมูล · ใช้ทั้งสคริปต์ในชีต (/api/rehab-sheet) และหลังเพิ่มนัดจาก KIN OPD (/api/opd/schedule)
import type { NextRequest } from "next/server";
import { sql } from "./db";
import { audit } from "./audit";
import { pushTo } from "./push";
import { mergeWaiting } from "./residentMerge";
import { diffDays, parseTab, pushText, resolve, SHEET_V, type SheetDay, type SheetTab } from "./rehabSheet";
import { autoPeople, casesOf, loadSheets, type SheetLog } from "./rehabSheetServer";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** แจ้งเตือนเฉพาะนัดวันนี้ถึงพรุ่งนี้ (ตอนหัวหน้าลงตารางทั้งสัปดาห์จะได้ไม่เด้งทุกนาที) · วันถัดไปตารางเปลี่ยนให้เงียบ ๆ */
const PUSH_DAYS = 1;

export const residentsOf = (branch: string) => sql(`SELECT id, full_name AS name, nullif(trim(room), '-') AS room, coalesce(status, '') LIKE 'รอเปิดสัญญา%' AS wait FROM residents WHERE branch_name = $1 AND coalesce(status, '') NOT LIKE 'ย้ายออก%' ORDER BY room, full_name`, [branch]) as unknown as Promise<{ id: string; name: string; room: string | null; wait: boolean }[]>;
const addLog = (branch: string, x: SheetLog) => sql(`UPDATE rehab_sheets SET log = (SELECT coalesce(jsonb_agg(q.x ORDER BY q.o), '[]') FROM (SELECT t.x, t.o FROM jsonb_array_elements($2::jsonb || log) WITH ORDINALITY t(x, o) ORDER BY t.o LIMIT 50) q) WHERE branch = $1`, [branch, JSON.stringify([x])]);
const nowTh = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 16).replace("T", " ");

/** รับ 1 แท็บ (ตรวจรหัสมาแล้ว) */
export async function ingest(req: NextRequest, hit: { branch: string; is_on: boolean; today: string }, b: Record<string, unknown>): Promise<{ ok: true; skipped?: true; days?: number; changed?: number }> {
  const { branch, today } = hit, tab: SheetTab = { gid: str(b.gid, 30), name: str(b.name, 100), values: b.values as string[][], merges: b.merges as number[][], bg: b.bg as number[][] };
  const url = str(b.url, 300), okUrl = /^https:\/\/docs\.google\.com\/spreadsheets\//.test(url) ? url : null;
  const seen = (tabName: string | null) => sql(`UPDATE rehab_sheets SET last_at = now(), last_tab = coalesce($2, last_tab), sheet_url = coalesce($3, sheet_url) WHERE branch = $1`, [branch, tabName, okUrl]);
  // แท็บที่คัดลอกไว้ (ชื่อขึ้นต้น สำเนา) และแท็บที่ไม่ใช่ตาราง = ไม่อ่าน
  const p = !tab.gid || /^(สำเนา|copy of)/i.test(tab.name) ? null : parseTab(tab);
  if (!p) { await seen(null); return { ok: true, skipped: true }; }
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
  return { ok: true, days: take.length, changed: n };
}
