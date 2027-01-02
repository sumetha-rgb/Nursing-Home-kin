import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { keyHash } from "@/lib/rehabSheetServer";
import { ingest } from "@/lib/rehabSheetIngest";
import { sheetIdOf } from "@/lib/rehabSheetScript";
import { OPD_BRANCH, planAdd, publicDay, readAdd, realDate, type Fail } from "@/lib/opdSheet";
import type { SheetDay, SheetTab } from "@/lib/rehabSheet";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

/**
 * ตารางทีมฟื้นฟูสำหรับ KIN OPD (2 ม.ค. 2570 · เฉพาะลาดพร้าว 71 · คู่มือ docs/kin-opd-api.md)
 *  GET  ?from=&to=   ดูตาราง (ไม่เกิน 31 วัน)
 *  POST              เพิ่มนัดลงช่องว่างใน Google Sheet · แก้และลบไม่ได้
 *  Authorization: Bearer <คีย์> · ระบบเก็บเฉพาะค่าแฮชใน KIN_OPD_KEY_HASH · ไม่ตั้งค่า = ปิดใช้
 *  เขียนชีตผ่านสคริปต์แยก (scripts/kin-opd-sheet-writer.gs) ที่ REHAB_WRITE_URL / REHAB_WRITE_KEY · ไม่ตั้งค่า = ดูได้อย่างเดียว
 */
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const bad = (x: Fail) => json({ error: x.error, code: x.code }, x.status);
const isFail = (x: object): x is Fail => "error" in x;

function allowed(req: NextRequest) {
  const want = (process.env.KIN_OPD_KEY_HASH ?? "").trim().toLowerCase(), key = /^Bearer (\S{32,200})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  return /^[0-9a-f]{64}$/.test(want) && !!key && timingSafeEqual(Buffer.from(keyHash(key), "hex"), Buffer.from(want, "hex"));
}
const sheetOf = async () => ((await sql(`SELECT branch, is_on, sheet_url AS url, to_char(last_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS last_at,
  to_char(now() AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS now FROM rehab_sheets WHERE branch = $1`, [OPD_BRANCH])) as { branch: string; is_on: boolean; url: string | null; last_at: string | null; now: string }[])[0];
const DENY: Fail = { code: "unauthorized", error: "คีย์ไม่ถูกต้อง", status: 401 };
const OFF: Fail = { code: "sheet_off", error: "ตอนนี้ไม่ได้ใช้ตารางจาก Google Sheet", status: 503 };

export async function GET(req: NextRequest) {
  if (!allowed(req)) return bad(DENY);
  const q = req.nextUrl.searchParams, from = q.get("from"), to = q.get("to");
  const span = realDate(from) && realDate(to) ? (Date.parse(to) - Date.parse(from)) / 864e5 : -1;
  if (span < 0 || span > 30) return bad({ code: "invalid", error: "from และ to ต้องเป็น YYYY-MM-DD และห่างกันไม่เกิน 31 วัน", status: 400 });
  const st = await sheetOf();
  if (!st?.is_on) return bad(OFF);
  const rows = (await sql(`SELECT data FROM rehab_sheet_days WHERE branch = $1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [OPD_BRANCH, from, to])) as { data: SheetDay }[];
  return json({ branch: OPD_BRANCH, updatedAt: st.last_at, sheetUrl: st.url, canAdd: !!(process.env.REHAB_WRITE_URL && process.env.REHAB_WRITE_KEY), days: rows.map((r) => publicDay(r.data)) });
}

type Reply = { ok?: boolean; code?: string; done?: { cell: string; sig: string }; sheetId?: string; url?: string; gids?: string[]; tab?: SheetTab };
/** เรียกสคริปต์ที่เขียนชีต · ไม่ตอบหรือตอบไม่ใช่ JSON = null (ไม่รู้ว่าเขียนไปหรือยัง) */
async function script(body: Record<string, unknown>): Promise<Reply | null> {
  try {
    const r = await fetch(process.env.REHAB_WRITE_URL!, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, key: process.env.REHAB_WRITE_KEY }), signal: AbortSignal.timeout(25_000), cache: "no-store" });
    return r.ok ? ((await r.json()) as Reply) : null;
  } catch (e) { console.error("[opd] เรียกสคริปต์ไม่สำเร็จ", (e as Error).message); return null; }
}
const SCRIPT_ERR: Record<string, Fail> = {
  taken: { code: "taken", error: "เวลานี้ไม่ว่างแล้ว", status: 409 },
  changed: { code: "changed", error: "ตารางในชีตเพิ่งเปลี่ยน · โหลดใหม่แล้วลองอีกครั้ง", status: 409 },
  busy: { code: "busy", error: "มีคนกำลังเพิ่มนัดอยู่ · ลองใหม่อีกครั้ง", status: 503 },
  no_day: { code: "no_day", error: "ยังไม่มีวันนี้ในชีต · ให้ทีมสร้างตารางของวันนั้นก่อน", status: 409 },
};

export async function POST(req: NextRequest) {
  if (!allowed(req)) return bad(DENY);
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(process.env.REHAB_WRITE_URL ?? "") || !process.env.REHAB_WRITE_KEY) return bad({ code: "add_off", error: "ยังไม่เปิดให้เพิ่มนัด", status: 503 });
  const raw = await req.text();
  let b: unknown;
  try { b = raw.length > 5000 ? null : JSON.parse(raw); } catch { b = null; }
  if (!b || typeof b !== "object" || Array.isArray(b)) return bad({ code: "invalid", error: "ข้อมูลไม่ถูกต้อง", status: 400 });
  const st = await sheetOf();
  if (!st?.is_on) return bad(OFF);
  const a = readAdd(b as Record<string, unknown>, st.now);
  if (isFail(a)) return bad(a);
  const sig = keyHash(JSON.stringify(a)), lost: Fail = { code: "unknown", error: "ยังไม่รู้ผล · ส่งซ้ำด้วย requestId เดิม ระบบจะไม่เพิ่มซ้ำ", status: 504 };
  const reply = (cell: string, repeated: boolean, synced: boolean) => json({ ok: true, id: `${a.date}:${cell}`, cell, repeated, synced }, repeated ? 200 : 201);
  const again = (d: { cell: string; sig: string }) => (d.sig === sig ? reply(d.cell, true, true) : bad({ code: "request_reused", error: "requestId นี้ใช้กับนัดอื่นไปแล้ว", status: 409 }));

  const live = await script({ op: "read", date: a.date, requestId: a.requestId });
  if (!live) return bad({ code: "sheet_down", error: "ติดต่อ Google Sheet ไม่ได้ · ยังไม่ได้เพิ่มนัด ลองใหม่อีกครั้ง", status: 503 });
  if (live.done) return again(live.done);
  if (!live.ok || !live.tab) return bad(SCRIPT_ERR[live.code ?? ""] ?? { code: "sheet_down", error: "อ่าน Google Sheet ไม่สำเร็จ · ยังไม่ได้เพิ่มนัด", status: 503 });
  const plan = planAdd(live.tab, a);
  if (isFail(plan)) return bad(plan);

  const put = await script({ op: "add", requestId: a.requestId, sig, plan });
  if (!put) return bad(lost);
  if (put.done) return again(put.done);
  if (!put.ok) return bad(SCRIPT_ERR[put.code ?? ""] ?? lost);
  // สำเนาชีตที่ใช้ทดสอบ (คนละไฟล์กับที่เชื่อมไว้) = ไม่นำเข้าฐานข้อมูล
  const real = !!put.sheetId && sheetIdOf(st.url ?? "") === put.sheetId;
  await audit(req, null, [{ area: "physio", action: "create", recordId: `opd:${a.requestId}`, branch: OPD_BRANCH, summary: `${real ? "" : "[ทดสอบกับสำเนาชีต] "}เพิ่มนัดลง Google Sheet จาก KIN OPD: ${a.patient} · ${a.date} ${a.start} (${a.minutes} นาที) · ${a.therapist} · ช่อง ${plan.cell}`, after: { gid: plan.gid, cell: plan.cell, rows: plan.rows, text: plan.text } }], "KIN OPD");
  // สคริปต์เขียนชีตไม่ทำให้ตัวแจ้งการแก้ของชีตทำงาน จึงนำแท็บที่ได้กลับมาเข้าระบบเอง
  let synced = false;
  if (real && put.tab) try { await ingest(req, { branch: OPD_BRANCH, is_on: st.is_on, today: st.now.slice(0, 10) }, { ...put.tab, url: put.url, gids: put.gids }); synced = true; } catch (e) { console.error("[opd] เพิ่มในชีตแล้ว แต่นำเข้าระบบไม่สำเร็จ", e); }
  return reply(plan.cell, false, synced);
}
