import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, hashPassword, normEmail, passwordProblem, unauthorized, validEmail } from "@/lib/auth";
import { BRANCH_ROLES, STAFF_SIGNUP_ROLES, ROLES, ROLE_INFO, Role, SessionUser } from "@/lib/roles";
import { ALL_PERMS, can, PERM_LABEL, permsFor } from "@/lib/perms";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * จัดการบัญชีทีม (ระบบจัดการ › ทีมและสิทธิ์การใช้งาน)
 *  Global Admin : ทุกบัญชี ทุกระดับ
 *  ระดับอื่นที่มีสิทธิ์เมนูทีม : เฉพาะบัญชีพยาบาล แคชเชียร์ และหัวหน้าพยาบาลในสาขาตัวเอง
 *  action "permissions" : ติ๊กสิทธิ์รายคน (ให้ได้ไม่เกินสิทธิ์ของตัวเอง · null = กลับไปใช้ค่าเริ่มต้นของตำแหน่ง)
 */
const STATUSES = ["ทำงาน", "รออนุมัติ", "พักงาน", "ลาออก"];
type Row = { id: string; full_name: string; email: string | null; contract_type: string | null; access_level: string; branch_name: string | null; status: string; last_login_at: string | null; permissions: string[] | null };

const err = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

async function listFor(me: SessionUser) {
  const rows = (me.role === "Global Admin"
    ? await sql`SELECT id, full_name, email, contract_type, access_level, branch_name, status, last_login_at::text, permissions, to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS created_at FROM staff_users ORDER BY sort_order DESC, created_at DESC`
    : await sql`SELECT id, full_name, email, contract_type, access_level, branch_name, status, last_login_at::text, permissions, to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS created_at FROM staff_users WHERE branch_name = ${me.branch} ORDER BY sort_order DESC, created_at DESC`) as Row[];
  return rows;
}

/** ระดับที่ไม่ใช่ผู้บริหาร แก้ได้เฉพาะพยาบาล/แคชเชียร์/หัวหน้าพยาบาลในสาขาตัวเอง */
const branchRole = (r: string) => (BRANCH_ROLES as string[]).includes(r);
const canManage = (me: SessionUser, target: { access_level: string; branch_name: string | null }) =>
  me.role === "Global Admin" || (branchRole(target.access_level) && target.branch_name === me.branch);

async function guard(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return { res: unauthorized() };
  if (!can(me, "staff")) return { res: forbidden() };
  return { me };
}

/** สิทธิ์อนุมัติอย่างเดียวไม่ให้จัดการบัญชี เปลี่ยนตำแหน่ง หรืออนุมัติหัวหน้าพยาบาล */
const canApproveSignups = (me: SessionUser) => can(me, "staff.approve") || can(me, "staff");
const approvableBy = (me: SessionUser, role: string) => can(me, "staff")
  ? branchRole(role)
  : can(me, "staff.approve") && (STAFF_SIGNUP_ROLES as string[]).includes(role);
const daysSince = (s: string | null) => (s ? Math.max(0, Math.floor((Date.now() - new Date(s).getTime()) / 864e5)) : 0);

export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("op") === "signups") {
    const me = await currentUser(req);
    if (!me) return unauthorized();
    if (!canApproveSignups(me)) return forbidden();
    const rows = (me.role === "Global Admin" && !me.viewAs
      ? await sql`SELECT id, full_name AS name, email, access_level AS role, branch_name AS branch, created_at::text AS at FROM staff_users WHERE status = 'รออนุมัติ' ORDER BY created_at`
      : await sql`SELECT id, full_name AS name, email, access_level AS role, branch_name AS branch, created_at::text AS at FROM staff_users WHERE status = 'รออนุมัติ' AND branch_name = ${me.branch} ORDER BY created_at`) as { id: string; name: string; email: string | null; role: string | null; branch: string | null; at: string | null }[];
    return NextResponse.json({ items: rows.filter(r => can(me, "staff") || approvableBy(me, r.role ?? "Nurse")).map((r) => ({ id: r.id, name: r.name, email: r.email, branch: r.branch, role: r.role ?? "Nurse", canApprove: approvableBy(me, r.role ?? "Nurse"), days: daysSince(r.at) })) });
  }
  // ?op=pending: จำนวนคนสมัครรออนุมัติ (ตัวเลขที่เมนู "ทีมและสิทธิ์การใช้งาน") · ผู้จัดการนับเฉพาะสาขาตัวเอง
  if (req.nextUrl.searchParams.get("op") === "pending") {
    const me = await currentUser(req);
    if (!me) return unauthorized();
    if (!canApproveSignups(me)) return forbidden();
    const [r] = !can(me, "staff")
      ? await sql`SELECT count(*)::int AS n FROM staff_users WHERE status = 'รออนุมัติ' AND branch_name = ${me.branch} AND coalesce(access_level,'Nurse') = ANY(${STAFF_SIGNUP_ROLES})`
      : me.role === "Global Admin"
      ? await sql`SELECT count(*)::int AS n FROM staff_users WHERE status = 'รออนุมัติ'`
      : await sql`SELECT count(*)::int AS n FROM staff_users WHERE status = 'รออนุมัติ' AND branch_name = ${me.branch}`;
    return NextResponse.json({ n: (r?.n as number) ?? 0 });
  }
  const g = await guard(req);
  if (!g.me) return g.res;
  return NextResponse.json({ users: await listFor(g.me), me: g.me });
}

export async function POST(req: NextRequest) {
  // อนุมัติตามตำแหน่งที่สมัครเท่านั้น
  const peek = await req.clone().json().catch(() => ({}));
  if (peek?.action === "approve_nurse") {
    const me = await currentUser(req);
    if (!me) return unauthorized();
    if (!canApproveSignups(me)) return forbidden("ไม่มีสิทธิ์อนุมัติพนักงาน");
    const [t] = (await sql`SELECT id, full_name, email, access_level, branch_name, status FROM staff_users WHERE id = ${String(peek.id ?? "")}`) as Row[];
    if (!t) return err("ไม่พบคำขอนี้", 404);
    if (t.status !== "รออนุมัติ") return err("คำขอนี้ได้รับการอนุมัติหรือยกเลิกไปแล้ว");
    if (!(me.role === "Global Admin" && !me.viewAs) && t.branch_name !== me.branch) return forbidden("อนุมัติได้เฉพาะคนที่สมัครเข้าสาขาของคุณ");
    const role = (t.access_level || "Nurse") as Role;
    if (peek.role && peek.role !== role) return err("ตำแหน่งที่สมัครเปลี่ยนแล้ว กรุณาตรวจสอบอีกครั้ง", 409);
    if (!approvableBy(me, role)) return forbidden(`ตำแหน่ง${ROLE_INFO[role]?.th ?? role} ผู้จัดการสาขาเป็นคนอนุมัติในระบบจัดการ`);
    const [approved] = await sql`UPDATE staff_users SET status = 'ทำงาน', access_level = ${role}, updated_at = now()
      WHERE id = ${t.id} AND status = 'รออนุมัติ' AND branch_name IS NOT DISTINCT FROM ${t.branch_name}
        AND access_level IS NOT DISTINCT FROM ${t.access_level} RETURNING id`;
    if (!approved) return err("ข้อมูลคำขอเปลี่ยนแล้ว กรุณาตรวจสอบอีกครั้ง", 409);
    await audit(req, me, [{ area: "users", action: "approve", recordId: t.id, summary: `${t.full_name}${t.email ? ` (${t.email})` : ""} · อนุมัติเป็น${ROLE_INFO[role]?.th ?? role}`, branch: t.branch_name,
      before: { status: t.status, access_level: t.access_level }, after: { status: "ทำงาน", access_level: role } }]);
    return NextResponse.json({ ok: true });
  }
  const g = await guard(req);
  if (!g.me) return g.res;
  const me = g.me;
  const b = await req.json().catch(() => ({}));

  const pick = (x: Record<string, unknown>) => ({
    full_name: typeof x.full_name === "string" ? x.full_name.trim() : "",
    email: normEmail(x.email),
    contract_type: typeof x.contract_type === "string" ? x.contract_type : null,
    access_level: (ROLES as readonly string[]).includes(x.access_level as string) ? (x.access_level as Role) : "Nurse",
    branch_name: typeof x.branch_name === "string" ? x.branch_name : "",
    status: STATUSES.includes(x.status as string) ? (x.status as string) : "ทำงาน",
  });

  switch (b.action) {
    case "create": {
      const v = pick(b);
      if (!v.full_name) return err("กรุณากรอกชื่อ-นามสกุล");
      if (!validEmail(v.email)) return err("รูปแบบอีเมลไม่ถูกต้อง");
      const pwErr = passwordProblem(b.password);
      if (pwErr) return err(pwErr);
      if (me.role !== "Global Admin") { if (!branchRole(v.access_level)) v.access_level = "Nurse"; v.branch_name = me.branch; }
      const [dup] = await sql`SELECT 1 FROM staff_users WHERE lower(email) = ${v.email}`;
      if (dup) return err("อีเมลนี้มีบัญชีอยู่แล้ว", 409);
      const id = randomUUID();
      await sql`
        INSERT INTO staff_users (id, full_name, email, password_hash, contract_type, access_level, branch_name, status, sort_order)
        VALUES (${id}, ${v.full_name}, ${v.email}, ${await hashPassword(b.password)}, ${v.contract_type}, ${v.access_level}, ${v.branch_name}, ${v.status}, ${Date.now()})`;
      await audit(req, me, [{ area: "users", action: "create", recordId: id, summary: `${v.full_name} (${v.email})`, branch: v.branch_name || null, after: v }]);
      break;
    }
    case "update": case "approve": case "reject": case "reset_password": case "delete": case "permissions": {
      const [t] = (await sql`SELECT id, full_name, email, contract_type, access_level, branch_name, status, permissions FROM staff_users WHERE id = ${String(b.id)}`) as Row[];
      if (!t) return err("ไม่พบบัญชีนี้", 404);
      if (!canManage(me, t)) return forbidden();
      const self = t.id === me.id;
      const before = { full_name: t.full_name, email: t.email, contract_type: t.contract_type, access_level: t.access_level, branch_name: t.branch_name, status: t.status };
      const log = (action: string, after?: object) => audit(req, me, [{ area: "users", action, recordId: t.id, summary: `${t.full_name}${t.email ? ` (${t.email})` : ""}`, branch: t.branch_name, before, after }]);
      if (b.action === "permissions") {
        if (self) return err("แก้สิทธิ์ของตัวเองไม่ได้ ให้ผู้ดูแลคนอื่นแก้ให้");
        if (t.access_level === "Global Admin") return err("ผู้บริหารองค์กรได้ทุกสิทธิ์เสมอ");
        // ให้ได้เฉพาะสิทธิ์ที่ตัวเองมี
        const list = Array.isArray(b.permissions) ? ALL_PERMS.filter((p) => b.permissions.includes(p) && can(me, p)) : null;
        if (list && me.role !== "Global Admin") {
          // สิทธิ์เดิมของคนนี้ที่ตัวเองไม่มี ห้ามถูกตัดทิ้งโดยไม่ตั้งใจ
          const [rs] = (await sql`SELECT perms FROM role_perms WHERE role = ${t.access_level} AND branch_name IN (${t.branch_name ?? ""}, '') ORDER BY branch_name = '' LIMIT 1`) as { perms: string[] }[];
          for (const p of permsFor(t.access_level as Role, t.permissions, rs?.perms)) if (!can(me, p) && !list.includes(p)) list.push(p);
        }
        await sql`UPDATE staff_users SET permissions = ${list}, updated_at = now() WHERE id = ${t.id}`;
        await log("permissions", { permissions: list ? list.map((p) => PERM_LABEL[p]).join(", ") : "ค่าเริ่มต้นของตำแหน่ง" });
      } else if (b.action === "approve") {
        // อนุมัติพร้อมเลือกตำแหน่ง · ผู้จัดการสาขาให้ได้เฉพาะตำแหน่งระดับสาขา และสาขาคงเป็นสาขาตัวเอง · ผู้บริหารย้ายสาขาได้
        if (t.status !== "รออนุมัติ") return err("บัญชีนี้ไม่ได้รออนุมัติแล้ว");
        const global = me.role === "Global Admin";
        const role = typeof b.access_level === "string" && b.access_level ? b.access_level : t.access_level;
        if (!(global ? (ROLES as readonly string[]).includes(role) : branchRole(role))) return err("เลือกตำแหน่งนี้ไม่ได้");
        const branch = global && typeof b.branch_name === "string" && b.branch_name.trim() ? b.branch_name.trim() : t.branch_name;
        await sql`UPDATE staff_users SET status = 'ทำงาน', access_level = ${role}, branch_name = ${branch}, updated_at = now() WHERE id = ${t.id}`;
        await log("approve", { ...before, status: "ทำงาน", access_level: role, branch_name: branch });
      } else if (b.action === "reject") {
        // ไม่อนุมัติ = ลบคำขอสมัคร (เฉพาะบัญชีที่ยังรออนุมัติ) · อีเมลเดิมสมัครใหม่ได้
        if (t.status !== "รออนุมัติ") return err("บัญชีนี้ไม่ได้รออนุมัติแล้ว");
        await sql`DELETE FROM staff_users WHERE id = ${t.id} AND status = 'รออนุมัติ'`;
        await log("reject");
      } else if (b.action === "reset_password") {
        const pwErr = passwordProblem(b.password);
        if (pwErr) return err(pwErr);
        await sql.transaction([
          sql`UPDATE staff_users SET password_hash = ${await hashPassword(b.password)}, updated_at = now() WHERE id = ${t.id}`,
          sql`DELETE FROM sessions WHERE user_id = ${t.id}`, // บังคับให้ล็อกอินใหม่ด้วยรหัสใหม่
        ]);
        await log("reset_password");
      } else if (b.action === "delete") {
        if (self) return err("ลบบัญชีของตัวเองไม่ได้");
        await sql`DELETE FROM staff_users WHERE id = ${t.id}`;
        await log("delete");
      } else {
        const v = pick(b);
        if (!v.full_name) return err("กรุณากรอกชื่อ-นามสกุล");
        if (v.email && !validEmail(v.email)) return err("รูปแบบอีเมลไม่ถูกต้อง");
        if (me.role !== "Global Admin") { if (!branchRole(v.access_level)) v.access_level = "Nurse"; v.branch_name = me.branch; }
        if (self && (v.access_level !== me.role || v.status !== "ทำงาน")) return err("เปลี่ยนระดับสิทธิ์หรือระงับบัญชีของตัวเองไม่ได้");
        if (v.email) {
          const [dup] = await sql`SELECT 1 FROM staff_users WHERE lower(email) = ${v.email} AND id <> ${t.id}`;
          if (dup) return err("อีเมลนี้มีบัญชีอยู่แล้ว", 409);
        }
        await sql`
          UPDATE staff_users SET full_name = ${v.full_name}, email = ${v.email || null}, contract_type = ${v.contract_type},
            access_level = ${v.access_level}, branch_name = ${v.branch_name}, status = ${v.status}, updated_at = now()
          WHERE id = ${t.id}`;
        if (v.status !== "ทำงาน") await sql`DELETE FROM sessions WHERE user_id = ${t.id}`;
        await log("update", v);
      }
      break;
    }
    default:
      return err("unknown action");
  }
  return NextResponse.json({ users: await listFor(me), me });
}
