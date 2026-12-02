import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { ROLES, Role, SessionUser } from "@/lib/roles";
import { ALL_PERMS, can, defaultsOf, PERM_LABEL, type Perm } from "@/lib/perms";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * สิทธิ์ตามตำแหน่ง (หน้า ทีมและสิทธิ์การใช้งาน › สิทธิ์ตามตำแหน่ง)
 *  ขอบเขต: ผู้บริหารองค์กร = ค่าทุกสาขา (branch_name "") · ผู้จัดการสาขา (และผู้บริหารที่ "ดูในฐานะสาขา") = เฉพาะสาขาตัวเอง ทับค่าทุกสาขา
 *  ผู้จัดการสาขาแก้ได้ทุกตำแหน่ง ยกเว้นผู้บริหารองค์กรและผู้จัดการสาขา · เปิดได้เฉพาะสิทธิ์ที่ตัวเองมี
 *  GET  : ค่าที่ใช้อยู่ของทุกตำแหน่งในขอบเขตนี้ + มาจากไหน (สาขา / ทุกสาขา / ค่าระบบ) + จำนวนคน
 *  POST { role, perms: string[] | null } : ตั้งค่าในขอบเขตนี้ (null = เลิกตั้ง กลับไปใช้ค่าระดับบน)
 *  มีผลทันทีกับทุกบัญชีในตำแหน่งนั้น (ในขอบเขต) ที่ไม่ได้ติ๊กสิทธิ์รายคน (lib/auth คำนวณสิทธิ์ทุกครั้งที่เรียก API)
 */
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
type Level = "branch" | "all" | "code";
/** "สาขา" + ชื่อ (ชื่อที่ขึ้นต้นด้วย สาขา อยู่แล้วไม่ต้องเติม) */
const brTh = (b: string) => (b.startsWith("สาขา") ? b : `สาขา${b}`);

/** ขอบเขตที่บัญชีนี้ตั้งได้ ("" = ทุกสาขา) และตำแหน่งที่แก้ได้ */
function scopeOf(me: SessionUser) {
  const top = me.role === "Global Admin" && !me.viewAs;
  if (top) return { branch: "", editable: ROLES.filter((r) => r !== "Global Admin") as Role[] };
  if (me.role === "Branch Admin" && can(me, "staff")) return { branch: me.branch, editable: ROLES.filter((r) => r !== "Global Admin" && r !== "Branch Admin") as Role[] };
  return { branch: me.branch, editable: [] as Role[] };
}

async function state(me: SessionUser) {
  const sc = scopeOf(me);
  const rows = (await sql`SELECT role, branch_name, perms, updated_by, to_char(updated_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS at
    FROM role_perms WHERE branch_name IN (${sc.branch}, '')`) as { role: string; branch_name: string; perms: string[]; updated_by: string | null; at: string }[];
  const counts = (await sql(`SELECT access_level AS role, count(*)::int AS n, count(*) FILTER (WHERE permissions IS NOT NULL)::int AS custom
      FROM staff_users WHERE status = 'ทำงาน' ${sc.branch ? "AND branch_name = $1" : ""} GROUP BY 1`, sc.branch ? [sc.branch] : [])) as { role: string; n: number; custom: number }[];
  const roles = Object.fromEntries(ROLES.map((r) => {
    const all = rows.find((x) => x.role === r && x.branch_name === ""), br = sc.branch ? rows.find((x) => x.role === r && x.branch_name === sc.branch) : undefined;
    const own = br ?? all, level: Level = br ? "branch" : all ? "all" : "code";
    const c = counts.find((x) => x.role === r);
    return [r, {
      perms: defaultsOf(r, own?.perms), level, by: own?.updated_by ?? null, at: own?.at ?? null, n: c?.n ?? 0, own: c?.custom ?? 0,
      /** ค่าระดับบน (ถ้าเลิกตั้งในขอบเขตนี้จะกลับไปใช้ค่านี้) */
      fallback: defaultsOf(r, sc.branch ? all?.perms : null),
    }];
  }));
  return { roles, branch: sc.branch, editable: sc.editable, scope: sc.branch ? brTh(sc.branch) : "ทุกสาขา" };
}

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!can(me, "staff")) return forbidden();
  return NextResponse.json(await state(me));
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const sc = scopeOf(me);
  if (!sc.editable.length) return forbidden("ตั้งสิทธิ์ตามตำแหน่งได้เฉพาะผู้บริหารองค์กรและผู้จัดการสาขา");
  const b = await req.json().catch(() => ({}));
  const role = String(b.role ?? "") as Role;
  if (!sc.editable.includes(role)) return bad(role === "Global Admin" ? "ผู้บริหารองค์กรได้ทุกสิทธิ์เสมอ" : "ตำแหน่งนี้แก้ได้เฉพาะผู้บริหารองค์กร");
  if (!Array.isArray(b.perms) && b.perms !== null) return bad("รายการสิทธิ์ไม่ถูกต้อง");
  const [cur] = (await sql`SELECT perms FROM role_perms WHERE role = ${role} AND branch_name IN (${sc.branch}, '') ORDER BY branch_name = '' LIMIT 1`) as { perms: string[] }[];
  const before = defaultsOf(role, cur?.perms);
  let list: Perm[] | null = Array.isArray(b.perms) ? ALL_PERMS.filter((p) => (b.perms as unknown[]).includes(p)) : null;
  if (list && me.role !== "Global Admin") {
    // เปิดได้เฉพาะสิทธิ์ที่ตัวเองมี · สิทธิ์เดิมที่ตัวเองไม่มีห้ามหายโดยไม่ตั้งใจ
    list = list.filter((p) => can(me, p) || before.includes(p));
    for (const p of before) if (!can(me, p) && !list.includes(p)) list.push(p);
  }
  if (list === null) await sql`DELETE FROM role_perms WHERE role = ${role} AND branch_name = ${sc.branch}`;
  else await sql`INSERT INTO role_perms (role, branch_name, perms, updated_by, updated_at) VALUES (${role}, ${sc.branch}, ${list}, ${me.name}, now())
                 ON CONFLICT (role, branch_name) DO UPDATE SET perms = EXCLUDED.perms, updated_by = EXCLUDED.updated_by, updated_at = now()`;
  const [aft] = (await sql`SELECT perms FROM role_perms WHERE role = ${role} AND branch_name IN (${sc.branch}, '') ORDER BY branch_name = '' LIMIT 1`) as { perms: string[] }[];
  const after = defaultsOf(role, aft?.perms);
  const added = after.filter((p) => !before.includes(p)).map((p) => PERM_LABEL[p]), removed = before.filter((p) => !after.includes(p)).map((p) => PERM_LABEL[p]);
  const where = sc.branch ? brTh(sc.branch) : "ทุกสาขา";
  await audit(req, me, [{ area: "users", action: "role_perms", recordId: `${role}${sc.branch ? `@${sc.branch}` : ""}`, branch: sc.branch || null,
    summary: `สิทธิ์ตามตำแหน่ง ${role} (${where})${list === null ? " · เลิกตั้ง กลับไปใช้ค่าระดับบน" : ""}${added.length ? ` · เปิด ${added.join(", ")}` : ""}${removed.length ? ` · ปิด ${removed.join(", ")}` : ""}`,
    before: { perms: before.map((p) => PERM_LABEL[p]).join(", ") }, after: { perms: after.map((p) => PERM_LABEL[p]).join(", ") } }]);
  return NextResponse.json(await state(me));
}

