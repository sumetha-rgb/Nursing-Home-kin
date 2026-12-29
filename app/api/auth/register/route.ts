import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { hashPassword, normEmail, passwordProblem, startSession, validEmail } from "@/lib/auth";
import { audit, ipOf } from "@/lib/audit";
import { can, permsFor } from "@/lib/perms";
import { BRANCH_ROLES, STAFF_SIGNUP_ROLES, type Role } from "@/lib/roles";
import { pushTo } from "@/lib/push";

/** ใช้สิทธิ์จริงของสาขาและรายบุคคลเหมือนหน้าอนุมัติ */
async function notifyApprovers(branch: string, role: Role) {
  const staff = await sql`SELECT u.id, u.access_level AS role, u.permissions,
      (SELECT p.perms FROM role_perms p WHERE p.role = u.access_level AND p.branch_name IN (u.branch_name, '') ORDER BY p.branch_name = '' LIMIT 1) AS defaults
    FROM staff_users u WHERE u.branch_name = ${branch} AND coalesce(u.status, 'ทำงาน') = 'ทำงาน'
      AND u.access_level <> 'Global Admin'` as { id: string; role: Role; permissions: string[] | null; defaults: string[] | null }[];
  const ids = staff.filter(s => {
    const user = { role: s.role, perms: permsFor(s.role, s.permissions, s.defaults) };
    return can(user, "staff") || (can(user, "staff.approve") && (STAFF_SIGNUP_ROLES as string[]).includes(role));
  }).map(x => x.id);
  if (!ids.length) return;
  await pushTo(ids, {
    title: "มีผู้สมัครใหม่รออนุมัติ",
    body: `สาขา${branch} · กดเพื่อตรวจสอบคำขอสมัคร`,
    url: "/?view=staff&filter=pending",
    tag: `signup-${branch}`,
  });
}

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * สมัครสมาชิกเอง: เลือกตำแหน่งได้เฉพาะตำแหน่งในสาขา (BRANCH_ROLES · ไม่มีผู้จัดการสาขา ผู้บริหาร การเงิน · 21 ธ.ค. 2569)
 *  ผู้จัดการสาขาเห็นตำแหน่งที่เลือกเป็นค่าเริ่มต้นในหน้าต่างอนุมัติ และเปลี่ยนได้
 * ค่าเริ่มต้นต้องรอผู้ดูแลอนุมัติก่อนเข้าสู่ระบบ ตั้ง AUTO_APPROVE_SIGNUP=true เพื่อให้เข้าได้ทันที (เฉพาะพยาบาล · ตำแหน่งอื่นยังต้องรออนุมัติ)
 * กันบอท: ช่องกับดัก website (คนมองไม่เห็น กรอกมา = ตอบเหมือนสำเร็จแต่ไม่บันทึก) · สาขาต้องมีจริงและไม่ปิด
 *  · IP เดียวกันสมัครสำเร็จได้ไม่เกิน SIGNUP_PER_HOUR ครั้งต่อชั่วโมง (นับจากประวัติการใช้งาน action register)
 */
const SIGNUP_PER_HOUR = 5;
const NAME_MAX = 100;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (typeof body.website === "string" && body.website.trim()) return NextResponse.json({ pending: true }); // บอท
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = normEmail(body.email);
  const branch = typeof body.branch === "string" ? body.branch.trim() : "";
  if (!name) return NextResponse.json({ error: "กรุณากรอกชื่อ-นามสกุล" }, { status: 400 });
  if (name.length > NAME_MAX) return NextResponse.json({ error: `ชื่อ-นามสกุลยาวเกินไป (ไม่เกิน ${NAME_MAX} ตัวอักษร)` }, { status: 400 });
  if (!validEmail(email) || email.length > 200) return NextResponse.json({ error: "รูปแบบอีเมลไม่ถูกต้อง" }, { status: 400 });
  if (!branch) return NextResponse.json({ error: "กรุณาเลือกสาขาที่ปฏิบัติงาน" }, { status: 400 });
  const role = BRANCH_ROLES.find((r) => r === body.role) as Role | undefined;
  if (!role) return NextResponse.json({ error: "กรุณาเลือกตำแหน่ง" }, { status: 400 });
  const pwErr = passwordProblem(body.password);
  if (pwErr) return NextResponse.json({ error: pwErr }, { status: 400 });

  const [br] = await sql`SELECT 1 FROM branches WHERE name = ${branch} AND coalesce(status, '') <> 'ปิด' LIMIT 1`;
  if (!br) return NextResponse.json({ error: "ไม่พบสาขานี้ กรุณาเลือกสาขาจากรายการ" }, { status: 400 });

  const ip = ipOf(req);
  if (ip) {
    const [n] = (await sql`SELECT count(*)::int AS n FROM audit_logs
      WHERE at > now() - interval '1 hour' AND area = 'users' AND action = 'register' AND ip = ${ip}`) as { n: number }[];
    if (n.n >= SIGNUP_PER_HOUR) return NextResponse.json({ error: "สมัครจากเครื่องนี้บ่อยเกินไป กรุณาลองใหม่ในอีก 1 ชั่วโมง หรือให้ผู้จัดการสาขาสร้างบัญชีให้" }, { status: 429 });
  }

  const [dup] = await sql`SELECT 1 FROM staff_users WHERE lower(email) = ${email}`;
  if (dup) return NextResponse.json({ error: "อีเมลนี้มีบัญชีอยู่แล้ว" }, { status: 409 });

  const auto = process.env.AUTO_APPROVE_SIGNUP === "true" && role === "Nurse";
  const id = randomUUID();
  await sql`
    INSERT INTO staff_users (id, full_name, email, password_hash, contract_type, access_level, branch_name, status, sort_order)
    VALUES (${id}, ${name}, ${email}, ${await hashPassword(body.password)}, null, ${role}, ${branch}, ${auto ? "ทำงาน" : "รออนุมัติ"}, ${Date.now()})`;
  await audit(req, null, [{ area: "users", action: "register", recordId: id, summary: `${name} (${email})`, branch, after: { full_name: name, email, access_level: role, branch_name: branch, status: auto ? "ทำงาน" : "รออนุมัติ" } }], name);

  if (!auto) {
    await notifyApprovers(branch, role).catch(() => {}); // แจ้งเตือนไม่สำเร็จ ไม่ทำให้การสมัครล้ม
    return NextResponse.json({ pending: true });
  }
  const res = NextResponse.json({ pending: false, user: { id, name, email, role, branch, perms: permsFor(role) } });
  await startSession(res, id);
  return res;
}
