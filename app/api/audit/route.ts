import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { ACTION_GROUPS } from "@/lib/auditLabels";
import { can, seesMoney } from "@/lib/perms";
import { audit } from "@/lib/audit";
import { seesAllBranches } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const PAGE = 50;

/**
 * ประวัติการใช้งาน
 *  Global Admin : ทุกสาขา (กรองตามสาขาได้) รวมข้อมูลส่วนกลาง
 *  Branch Admin : เฉพาะรายการของสาขาตัวเอง (ข้อมูลที่เป็นของสาขา หรือผู้ทำรายการอยู่สาขานี้และไม่ระบุสาขาของข้อมูล)
 *  Nurse / Cashier : ไม่มีสิทธิ์
 * ตัวกรอง: ?group= &area= &branch= &q= &date=YYYY-MM-DD &before=<id>
 */
/**
 * บันทึกการส่งออกไฟล์ที่มีข้อมูลส่วนบุคคล (เช่น ทะเบียนสัญญา CSV)
 *  POST { what: "contracts" | "health" | "spend" | "appointments" | "mar" | "missed" | "vround" | "incidents", count }
 */
export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const b = (await req.json().catch(() => ({}))) as { what?: string; count?: number };
  const n = Math.max(0, Math.floor(Number(b.count) || 0));
  const branch = me.role === "Global Admin" ? null : me.branch;
  if (b.what === "contracts" && can(me, "contracts")) {
    await audit(req, me, [{ area: "contracts", action: "export", recordId: null, summary: `ส่งออกทะเบียนสัญญา CSV ${n} สัญญา (มีเลขบัตรประชาชนและที่อยู่)`, branch }]);
  } else if (b.what === "health" && can(me, "health_logs")) {
    await audit(req, me, [{ area: "health", action: "export", recordId: null, summary: `ส่งออกบันทึกสุขภาพ CSV ${n} รายการ (ข้อมูลสุขภาพ)`, branch }]);
  } else if (b.what === "spend" && seesMoney(me)) {
    await audit(req, me, [{ area: "billing", action: "export", recordId: null, summary: `ส่งออกค่าใช้จ่ายรายบุคคล CSV ${n} แถว (มีชื่อและยอดเงินของผู้รับบริการ)`, branch }]);
  } else if (b.what === "appointments" && can(me, "appointments")) {
    await audit(req, me, [{ area: "appointments", action: "export", recordId: null, summary: `ส่งออกนัดหมาย CSV ${n} รายการ (มีชื่อผู้รับบริการ)`, branch }]);
  } else if (b.what === "mar" && (can(me, "app.pharmacy") || can(me, "app.staff") || can(me, "health_logs"))) {
    await audit(req, me, [{ area: "pharmacy", action: "export", recordId: null, summary: `ส่งออกบันทึกการให้ยา CSV ${n} รายการ (ข้อมูลสุขภาพ)`, branch }]);
  } else if (b.what === "missed" && (can(me, "app.pharmacy") || can(me, "app.staff") || can(me, "health_logs"))) {
    await audit(req, me, [{ area: "pharmacy", action: "export", recordId: null, summary: `ส่งออกยาที่ยังไม่ได้ให้ CSV ${n} รายการ (ข้อมูลสุขภาพ)`, branch }]);
  } else if (b.what === "vround" && (can(me, "health_logs") || can(me, "residents"))) {
    await audit(req, me, [{ area: "health", action: "export", recordId: null, summary: `ส่งออกรอบวัดสัญญาณชีพรายคน CSV ${n} คน (ข้อมูลสุขภาพ)`, branch }]);
  } else if (b.what === "incidents" && (can(me, "health_logs") || can(me, "residents") || can(me, "tasks.review"))) {
    await audit(req, me, [{ area: "health", action: "export", recordId: null, summary: `ส่งออกเหตุการณ์ไม่พึงประสงค์ CSV ${n} เรื่อง (มีชื่อผู้รับบริการ)`, branch }]);
  } else return forbidden();
  return NextResponse.json({ ok: true });
}

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const q = req.nextUrl.searchParams;
  // ?maker=<id สัญญา> = ชื่อคนที่สร้างสัญญา (พิมพ์เป็นชื่อพยานในสัญญา) · ใช้สิทธิ์ดูสัญญา ไม่ต้องมีสิทธิ์ดูประวัติการใช้งาน
  const maker = q.get("maker");
  if (maker) {
    if (!can(me, "contracts")) return forbidden();
    const [x] = (await sql(`SELECT a.actor_name FROM audit_logs a JOIN contracts c ON c.id = a.record_id
      WHERE a.area = 'contracts' AND a.action = 'create' AND a.record_id = $1 AND ($2::boolean OR c.branch_name = $3)
      ORDER BY a.id LIMIT 1`, [maker, seesAllBranches(me.role), me.branch ?? ""])) as { actor_name: string | null }[];
    return NextResponse.json({ name: x?.actor_name ?? "" });
  }
  if (!can(me, "audit")) return forbidden();

  const parts: string[] = [];
  const params: unknown[] = [];
  const add = (cond: (p: string) => string, v: unknown) => { params.push(v); parts.push(cond(`$${params.length}`)); };

  if (me.role !== "Global Admin") add((p) => `(branch_name = ${p} OR (branch_name IS NULL AND actor_branch = ${p}))`, me.branch);
  else if (q.get("branch")) add((p) => `branch_name = ${p}`, q.get("branch"));
  const scope = [...parts];
  const scopeParams = [...params];

  const group = ACTION_GROUPS[q.get("group") ?? ""];
  if (group) add((p) => `action = ANY(${p})`, group);
  if (q.get("area") === "daily") parts.push(`area LIKE 'daily-%'`);
  else if (q.get("area")) add((p) => `area = ${p}`, q.get("area"));
  if (q.get("q")) add((p) => `(summary ILIKE ${p} OR actor_name ILIKE ${p} OR record_id = trim(both '%' from ${p}))`, `%${q.get("q")}%`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get("date") ?? "")) add((p) => `(at AT TIME ZONE 'Asia/Bangkok')::date = ${p}::date`, q.get("date"));
  if (/^\d+$/.test(q.get("before") ?? "")) add((p) => `id < ${p}`, Number(q.get("before")));

  const w = (list: string[]) => (list.length ? `WHERE ${list.join(" AND ")}` : "");
  const items = await sql(
    `SELECT id::text, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, actor_name, actor_role, actor_branch, branch_name, area, action, record_id, summary, before, after, ip
     FROM audit_logs ${w(parts)} ORDER BY audit_logs.id DESC LIMIT ${PAGE + 1}`, params);

  // สรุปวันนี้ (ตามขอบเขตที่มองเห็น ไม่ขึ้นกับตัวกรองอื่น)
  const today = `(at AT TIME ZONE 'Asia/Bangkok')::date = (now() AT TIME ZONE 'Asia/Bangkok')::date`;
  const [stats] = await sql(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE action IN ('create','update','delete','clear','replace','approve','register'))::int AS changes,
            count(*) FILTER (WHERE action IN ('delete','clear'))::int AS deletes,
            count(*) FILTER (WHERE action = 'login')::int AS logins,
            count(*) FILTER (WHERE action = 'login_failed')::int AS failed
     FROM audit_logs ${w([...scope, today])}`, scopeParams);

  const branches = me.role === "Global Admin"
    ? ((await sql`SELECT DISTINCT branch_name FROM audit_logs WHERE branch_name IS NOT NULL ORDER BY 1`) as { branch_name: string }[]).map((r) => r.branch_name)
    : [];

  return NextResponse.json({
    items: items.slice(0, PAGE),
    more: items.length > PAGE,
    stats,
    branches,
    scope: { role: me.role, branch: me.role === "Global Admin" ? null : me.branch },
  });
}
