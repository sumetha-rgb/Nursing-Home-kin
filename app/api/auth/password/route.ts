import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, hashPassword, passwordProblem, sessionIdOf, unauthorized, verifyPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/** เปลี่ยนรหัสผ่านของตัวเอง ต้องยืนยันรหัสผ่านเดิม · เครื่องอื่นที่ล็อกอินค้างไว้ออกจากระบบทั้งหมด */
export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const [u] = await sql`SELECT password_hash FROM staff_users WHERE id = ${me.id}`;
  if (!(await verifyPassword(String(body.current ?? ""), u?.password_hash))) return NextResponse.json({ error: "รหัสผ่านเดิมไม่ถูกต้อง" }, { status: 400 });
  const pwErr = passwordProblem(body.next);
  if (pwErr) return NextResponse.json({ error: pwErr }, { status: 400 });
  await sql`UPDATE staff_users SET password_hash = ${await hashPassword(body.next)}, updated_at = now() WHERE id = ${me.id}`;
  // เครื่องอื่นที่ล็อกอินบัญชีนี้ค้างไว้ออกจากระบบ (เผื่อรหัสเดิมหลุด) · เครื่องที่กำลังเปลี่ยนใช้ต่อได้
  const out = await sql`DELETE FROM sessions WHERE user_id = ${me.id} AND id <> ${sessionIdOf(req)} RETURNING 1`;
  await audit(req, me, [{ area: "auth", action: "change_password", recordId: me.id, summary: out.length ? `${me.email} · ออกจากระบบเครื่องอื่น ${out.length} เครื่อง` : me.email }]);
  return NextResponse.json({ ok: true, signedOut: out.length });
}
