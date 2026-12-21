import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { hashPassword, normEmail, passwordProblem, startSession, validEmail } from "@/lib/auth";
import { audit, ipOf } from "@/lib/audit";
import { permsFor } from "@/lib/perms";
import { BRANCH_ROLES, NURSE_TEAM_ROLES, type Role } from "@/lib/roles";
import { pushTo } from "@/lib/push";

/**
 * แจ้งเตือนบนมือถือถึงคนที่อนุมัติได้ของสาขานั้น (ผู้จัดการสาขา หรือคนที่ได้สิทธิ์เมนูทีมเพิ่ม) · ผู้บริหารไม่ได้แจ้งเตือน เห็นในแถบต้องจัดการ
 *  สมัครเป็นทีมพยาบาล (nurseTeam) = แจ้งหัวหน้าพยาบาลของสาขาด้วย (อนุมัติใน KinApp ได้ · 21 ธ.ค. 2569)
 * tag เดียวต่อสาขา: หลายคนสมัครติดกัน แจ้งเตือนเดิมถูกแทนด้วยยอดล่าสุด "สมัครใหม่รออนุมัติ 3 คน"
 */
async function notifyApprovers(branch: string, nurseTeam: boolean) {
  const ids = (await sql`SELECT id FROM staff_users WHERE branch_name = ${branch} AND coalesce(status, 'ทำงาน') = 'ทำงาน' AND access_level <> 'Global Admin'
      AND (CASE WHEN permissions IS NULL THEN access_level = 'Branch Admin' ELSE 'staff' = ANY(permissions) END OR (${nurseTeam} AND access_level = 'Head Nurse'))`) as { id: string }[];
  if (!ids.length) return;
  const wait = (await sql`SELECT full_name FROM staff_users WHERE status = 'รออนุมัติ' AND branch_name = ${branch} ORDER BY created_at DESC LIMIT 20`) as { full_name: string }[];
  const names = wait.slice(0, 2).map((x) => x.full_name).join(", ") + (wait.length > 2 ? ` และอีก ${wait.length - 2} คน` : "");
  await pushTo(ids.map((x) => x.id), {
    title: wait.length > 1 ? `มีคนสมัครใหม่ รออนุมัติ ${wait.length} คน` : "มีคนสมัครใหม่ รออนุมัติ",
    body: `${names} · สาขา${branch} · กดเพื่อตรวจและเลือกตำแหน่ง`,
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
    await notifyApprovers(branch, (NURSE_TEAM_ROLES as string[]).includes(role)).catch(() => {}); // แจ้งเตือนไม่สำเร็จ ไม่ทำให้การสมัครล้ม
    return NextResponse.json({ pending: true });
  }
  const res = NextResponse.json({ pending: false, user: { id, name, email, role, branch, perms: permsFor(role) } });
  await startSession(res, id);
  return res;
}
