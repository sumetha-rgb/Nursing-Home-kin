import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { checkBranch, clearFailures, normEmail, recordFailure, startSession, tooManyAttempts, verifyPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";
import type { Role } from "@/lib/roles";
import { permsFor } from "@/lib/perms";
import { provisionFromHr } from "@/lib/hrAccount";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = normEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return NextResponse.json({ error: "กรุณากรอกอีเมลและรหัสผ่าน" }, { status: 400 });
  if (tooManyAttempts(email)) return NextResponse.json({ error: "ลองผิดหลายครั้งเกินไป กรุณารอ 10 นาทีแล้วลองใหม่" }, { status: 429 });

  const find = () => sql`
    SELECT id, password_hash, status, full_name AS name, email, access_level AS role, branch_name AS branch, permissions, (SELECT r.perms FROM role_perms r WHERE r.role = staff_users.access_level AND r.branch_name IN (coalesce(staff_users.branch_name, ''), '') ORDER BY r.branch_name = '' LIMIT 1) AS role_perms,
      to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS since
    FROM staff_users WHERE lower(email) = ${email}`;
  let [u] = await find();
  // ยังไม่มีบัญชี KIN Care: คนที่สมัครใช้งานที่ KIN HR (การพยาบาล วิชาชีพ) เข้าด้วยอีเมลและรหัสผ่านเดียวกันได้ (lib/hrAccount)
  if (!u) {
    const hr = await provisionFromHr(req, email, password).catch((e) => { console.error("[hrAccount]", e); return { ok: false as const }; });
    if (!hr.ok && "error" in hr && hr.error) return NextResponse.json({ error: hr.error }, { status: 403 });
    if (hr.ok) [u] = await find();
  }
  if (!u || !(await verifyPassword(password, u.password_hash))) {
    recordFailure(email);
    await audit(req, null, [{ area: "auth", action: "login_failed", summary: email, branch: u?.branch ?? null }], u?.name ?? email);
    return NextResponse.json({ error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" }, { status: 401 });
  }
  // รหัสผ่านถูกแล้ว แต่ยังไม่อนุมัติ: บอกชื่อและสาขาให้หน้าเข้าสู่ระบบแสดงขั้นตอนต่อ (ไม่บอกข้อมูลอื่น)
  if (u.status === "รออนุมัติ") return NextResponse.json({ error: "บัญชีนี้รอผู้จัดการสาขาอนุมัติ", pending: true, name: u.name, branch: u.branch ?? "", since: u.since ?? "" }, { status: 403 });
  if (u.status !== "ทำงาน") return NextResponse.json({ error: `บัญชีนี้ถูกระงับ (${u.status})` }, { status: 403 });

  clearFailures(email);
  const user = { id: u.id, name: u.name, email: u.email, role: u.role as Role, branch: u.branch ?? "", perms: permsFor(u.role as Role, u.permissions, u.role_perms) };
  await audit(req, user, [{ area: "auth", action: "login", recordId: u.id, summary: email }]);
  const res = NextResponse.json({ user: await checkBranch(user) });
  await startSession(res, u.id, body.remember !== false);
  return res;
}
