import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { can } from "@/lib/perms";
import { DISC_TH, isTherapist, type EvalDisc as Disc, type SessionUser } from "@/lib/roles";
import { cleanScores, EVAL_TITLE } from "@/lib/rehabEval";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * แบบประเมินทีมฟื้นฟูรายเดือน (PT · OT) ต่อผู้รับบริการ
 *  GET  ?resident=…  หรือ ?course=… (KinApp)   ทุกครั้งของ PT และ OT เรียงตามวันที่ + สิทธิ์
 *  POST { op: "save", id?, residentId | courseId, disc, date, scores, note }   เพิ่ม (ไม่มี id) หรือแก้ (ผู้ประเมิน · ผู้จัดการ)
 *  POST { op: "delete", id }                                                ลบ (ผู้ประเมิน · ผู้จัดการ)
 * ดู: ทีมดูแลและทีมฟื้นฟูของสาขา + นักบำบัดที่อยู่ในทีมของคอร์สผู้รับบริการคนนี้ (รับงานข้ามสาขา)
 * บันทึก: สิทธิ์บันทึกการฟื้นฟู · นักกายภาพบันทึก PT นักกิจกรรมบำบัดบันทึก OT · ผู้จัดการ/ผู้บริหารเลือกได้ทั้งสอง
 */
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const scoped = (me: SessionUser) => me.role !== "Global Admin";
const canRead = (me: SessionUser) => can(me, "residents") || can(me, "health_logs") || can(me, "app.staff") || can(me, "careplan") || can(me, "physio.record");
const isBoss = (me: SessionUser) => me.role === "Branch Admin" || me.role === "Global Admin";
/** สาขาวิชาที่บันทึกได้: นักกายภาพ = PT · นักกิจกรรมบำบัด = OT · ผู้จัดการ/ผู้บริหาร = ทั้งสอง · อื่น ๆ = ไม่ได้ */
const discsOf = (me: SessionUser): Disc[] => !can(me, "physio.record") && !isBoss(me) ? [] : me.role === "Physio" || me.role === "Physio Aide" ? ["PT"] : me.role === "OT" ? ["OT"] : isTherapist(me.role) ? [] : ["PT", "OT"];
const missing = (e: unknown) => (e as { code?: string })?.code === "42P01";
const TH_AT = (col: string) => `to_char(${col} AT TIME ZONE 'Asia/Bangkok', 'DD/MM/') || (extract(year FROM ${col} AT TIME ZONE 'Asia/Bangkok')::int + 543) || to_char(${col} AT TIME ZONE 'Asia/Bangkok', ' HH24:MI')`;

type Res = { id: string; full_name: string; branch_name: string | null };
/** ผู้รับบริการ + ตรวจสิทธิ์: สาขาเดียวกัน หรืออยู่ในทีมของคอร์สใดคอร์สหนึ่งของคนนี้ */
async function residentOf(me: SessionUser, residentId: string, courseId: string) {
  const [r] = (courseId
    ? await sql`SELECT r.id, r.full_name, r.branch_name FROM physio_courses c JOIN residents r ON r.id = c.resident_id WHERE c.id = ${courseId}`
    : await sql`SELECT id, full_name, branch_name FROM residents WHERE id = ${residentId}`) as Res[];
  if (!r) return { res: bad("ไม่พบผู้รับบริการ", 404) };
  if (scoped(me) && r.branch_name !== me.branch) {
    const [t] = (await sql`SELECT 1 AS ok FROM physio_courses WHERE resident_id = ${r.id} AND (therapist_id = ${me.id} OR coalesce(plan_slots::text, '') LIKE ${`%"${me.id}"%`}) LIMIT 1`) as { ok: number }[];
    if (!t) return { res: forbidden("ดูได้เฉพาะผู้รับบริการในสาขาของคุณ หรือเคสที่คุณอยู่ในทีม") };
  }
  return { r };
}

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!canRead(me)) return forbidden();
  const q = req.nextUrl.searchParams;
  const o = await residentOf(me, q.get("resident") ?? "", q.get("course") ?? "");
  if (!o.r) return o.res;
  const base = { resident: { id: o.r.id, name: o.r.full_name }, canAdd: discsOf(me), canBoss: isBoss(me) };
  try {
    const rows = (await sql(`SELECT id, disc, eval_date::text AS date, scores, note, author, ${TH_AT("created_at")} AS at FROM rehab_evals
      WHERE resident_id = $1 ORDER BY eval_date, created_at LIMIT 200`, [o.r.id])) as { author: string | null }[];
    const [{ d: today }] = (await sql`SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date::text AS d`) as { d: string }[];
    return NextResponse.json({ ...base, today, items: rows.map((x) => ({ ...x, mine: x.author === me.name })) });
  } catch (e) {
    if (missing(e)) return NextResponse.json({ ...base, items: [], notReady: true });
    console.error("[rehab-eval]", e);
    return bad("โหลดแบบประเมินไม่สำเร็จ", 500);
  }
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const b = await req.json().catch(() => ({}));
  try {
    if (b.op === "delete") {
      const [x] = (await sql`SELECT id, disc, eval_date::text AS date, author, branch_name, resident_name FROM rehab_evals WHERE id = ${String(b.id ?? "")}`) as { id: string; disc: Disc; date: string; author: string | null; branch_name: string | null; resident_name: string }[];
      if (!x) return bad("ไม่พบแบบประเมิน", 404);
      if (scoped(me) && x.branch_name !== me.branch && x.author !== me.name) return forbidden();
      if (x.author !== me.name && !isBoss(me)) return forbidden("ลบได้เฉพาะผู้ประเมินหรือผู้จัดการสาขา");
      await sql`DELETE FROM rehab_evals WHERE id = ${x.id}`;
      await audit(req, me, [{ area: "rehab-eval", action: "delete", recordId: x.id, branch: x.branch_name, summary: `ลบ${EVAL_TITLE[x.disc]} ${x.date} · ${x.resident_name}`, before: x }]);
      return NextResponse.json({ ok: true });
    }
    if (b.op !== "save") return bad("คำสั่งไม่ถูกต้อง");
    const disc = b.disc === "OT" ? "OT" : b.disc === "PT" ? "PT" : null;
    if (!disc) return bad("เลือกกายภาพบำบัดหรือกิจกรรมบำบัด");
    if (!discsOf(me).includes(disc)) return forbidden(`บันทึก${EVAL_TITLE[disc]}ได้เฉพาะ${disc === "PT" ? "นักกายภาพบำบัด" : "นักกิจกรรมบำบัด"}และผู้จัดการ`);
    const o = await residentOf(me, String(b.residentId ?? ""), String(b.courseId ?? ""));
    if (!o.r) return o.res;
    const [{ d: today }] = (await sql`SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date::text AS d`) as { d: string }[];
    const date = String(b.date ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return bad("วันที่ประเมินไม่ถูกต้อง (ไม่เกินวันนี้)");
    const c = cleanScores(disc, b.scores);
    if ("error" in c) return bad(c.error);
    const note = typeof b.note === "string" ? b.note.trim().slice(0, 2000) : "";
    if (!Object.keys(c.scores).length && !note) return bad("กรอกผลอย่างน้อย 1 ข้อ");

    if (b.id) {
      const [x] = (await sql`SELECT id, resident_id, disc, eval_date::text AS date, scores, note, author FROM rehab_evals WHERE id = ${String(b.id)}`) as { id: string; resident_id: string; disc: Disc; date: string; scores: unknown; note: string | null; author: string | null }[];
      if (!x || x.resident_id !== o.r.id) return bad("ไม่พบแบบประเมิน", 404);
      if (x.author !== me.name && !isBoss(me)) return forbidden("แก้ได้เฉพาะผู้ประเมินหรือผู้จัดการสาขา");
      await sql`UPDATE rehab_evals SET disc = ${disc}, eval_date = ${date}, scores = ${JSON.stringify(c.scores)}::jsonb, note = ${note || null} WHERE id = ${x.id}`;
      await audit(req, me, [{ area: "rehab-eval", action: "update", recordId: x.id, branch: o.r.branch_name, summary: `แก้${EVAL_TITLE[disc]} ${date} · ${o.r.full_name}`, before: x, after: { disc, date, scores: c.scores, note } }]);
      return NextResponse.json({ ok: true, id: x.id });
    }
    const id = randomUUID();
    await sql`INSERT INTO rehab_evals (id, resident_id, resident_name, branch_name, disc, eval_date, scores, note, author)
      VALUES (${id}, ${o.r.id}, ${o.r.full_name}, ${o.r.branch_name}, ${disc}, ${date}, ${JSON.stringify(c.scores)}::jsonb, ${note || null}, ${me.name})`;
    await audit(req, me, [{ area: "rehab-eval", action: "create", recordId: id, branch: o.r.branch_name, summary: `${EVAL_TITLE[disc]} (${DISC_TH[disc]}) ${date} · ${o.r.full_name}` }]);
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    if (missing(e)) return bad("แบบประเมินพร้อมใช้หลังผู้ดูแลระบบอัปเดตฐานข้อมูล", 503);
    console.error("[rehab-eval]", e);
    return bad("บันทึกไม่สำเร็จ", 500);
  }
}
