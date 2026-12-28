// ใช้ฝั่ง server เท่านั้น: บัญชี KIN Care จากการสมัครใช้งานที่ KIN HR (21 ธ.ค. 2569)
//
//  พนักงานฝ่ายการพยาบาลและทีมวิชาชีพที่ "สมัครใช้งานเอง" ที่ KIN HR เข้า KIN Care ได้ด้วยอีเมลและรหัสผ่านเดียวกัน ไม่ต้องสมัครซ้ำ
//  ทำงานตอนเข้าสู่ระบบ: อีเมลนี้ยังไม่มีบัญชี KIN Care → อ่าน KIN HR ผ่านฟังก์ชัน kincare_signup_account (HR_DATABASE_URL อ่านอย่างเดียว)
//   → ต้องเป็นคนที่สมัครเองที่ KIN HR (มีประวัติ signup) · บัญชียังใช้งาน · ยังไม่ลาออก · แผนกเปิดให้สมัครเอง (การพยาบาล วิชาชีพ)
//   → รหัสผ่านตรงกับ KIN HR (bcrypt) → สร้างบัญชี KIN Care (เก็บรหัสแบบ scrypt ของ KIN Care เอง · หลังจากนี้รหัสสองระบบแยกกัน)
//  ตำแหน่ง: แปลงจากชื่อตำแหน่งของ KIN HR · ตำแหน่งที่แปลงไม่ได้ (เช่น แพทย์) = สร้างแบบรออนุมัติ ให้ผู้จัดการสาขาเลือกตำแหน่ง
//  สาขา: จับคู่ชื่อสาขา KIN HR กับ KIN Care (ตัด "KIN" วงเล็บ ช่องว่าง) · ไม่พบสาขาใน KIN Care = ไม่สร้าง แจ้งให้ติดต่อผู้จัดการสาขา
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import type { NextRequest } from "next/server";
import { audit } from "./audit";
import { hashPassword } from "./auth";
import { sql } from "./db";
import type { Role } from "./roles";

let client: NeonQueryFunction<false, false> | null = null;
function hr() {
  if (!client) client = neon(process.env.HR_DATABASE_URL!, { fetchOptions: { cache: "no-store" } });
  return client;
}

/** ชื่อตำแหน่งของ KIN HR → ตำแหน่ง KIN Care (ตรวจตามลำดับ · ผู้ช่วย... ต้องมาก่อนตำแหน่งหลัก) */
const POSITION_ROLE: [RegExp, Role][] = [
  [/ผู้ช่วย(นัก)?กายภาพ|ผู้ช่วย(ทีม)?ฟื้นฟู|\bPTA\b/, "Physio Aide"],
  [/กายภาพ/, "Physio"],
  [/กิจกรรมบำบัด/, "OT"],
  [/แก้ไขการพูด|อรรถบำบัด/, "Speech"],
  [/แพทย์แผนจีน/, "TCM"],
  [/วิทยาศาสตร์การกีฬา/, "Sports Sci"],
  [/นักจิตวิทยา|จิตบำบัด/, "Psych"],
  [/ดนตรีบำบัด/, "Music"],
  [/ผู้ช่วย(การ)?พยาบาล|\bPN\b|นักบริบาล|ผู้ช่วยเหลือคนไข้|\bNA\b|\bCG\b|ผู้ดูแลคนไข้|ดูแลผู้สูงอายุ/, "Nurse Aide"],
  [/พยาบาล/, "Nurse"],
];
/** แปลงไม่ได้: ใช้ตำแหน่งตั้งต้นตามแผนก แต่ต้องรออนุมัติ */
const DEPT_FALLBACK: Record<string, Role> = { การพยาบาล: "Nurse Aide", วิชาชีพ: "Physio" };

const brKey = (s: string) => s.replace(/\(.*?\)/g, "").replace(/^\s*KIN\s*/i, "").replace(/\s+/g, "").toLowerCase();
/** "KIN พระราม 3" ↔ "อ้อมกอด พระราม 3" · "KIN ลาดพร้าว 71 (สำนักงานใหญ่)" ↔ "ลาดพร้าว 71" */
const sameBranch = (a: string, b: string) => { const x = brKey(a), y = brKey(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

export type HrProvision = { ok: true } | { ok: false; error?: string };

/**
 * อีเมลนี้ยังไม่มีบัญชี KIN Care: ลองสร้างจากการสมัครที่ KIN HR
 * ok:false ไม่มี error = ไม่ใช่คนที่สมัครที่ KIN HR หรือรหัสผ่านไม่ตรง (ให้ตอบแบบเข้าสู่ระบบไม่สำเร็จตามปกติ)
 */
export async function provisionFromHr(req: NextRequest, email: string, password: string): Promise<HrProvision> {
  if (!process.env.HR_DATABASE_URL) return { ok: false };
  // kincare_reader อ่านตาราง users ไม่ได้ · ใช้ฟังก์ชันของ KIN HR ที่คืนเฉพาะคนที่สมัครเอง (HR-Cloud drizzle/0037)
  const rows = (await hr()(
    `SELECT password_hash, employee_id AS id, first_name, last_name, position_name AS position, dept_name AS dept, branch_name AS branch
       FROM kincare_signup_account($1)`,
    [email],
  )) as { password_hash: string; id: number; first_name: string; last_name: string; position: string | null; dept: string; branch: string | null }[];
  const h = rows[0];
  if (!h || !(await bcrypt.compare(password, h.password_hash))) return { ok: false };

  const careBranches = (await sql`SELECT name FROM branches WHERE coalesce(status, '') <> 'ปิด'`) as { name: string }[];
  const branch = h.branch ? careBranches.find((b) => sameBranch(h.branch!, b.name))?.name : undefined;
  if (!branch) return { ok: false, error: `สาขา${h.branch ? ` ${h.branch} ` : ""}ยังไม่มีใน KIN Care กรุณาติดต่อผู้จัดการสาขาให้สร้างบัญชีให้` };

  const mapped = POSITION_ROLE.find(([re]) => re.test(h.position ?? ""))?.[1];
  const role: Role = mapped ?? DEPT_FALLBACK[h.dept] ?? "Nurse Aide";
  const status = mapped ? "ทำงาน" : "รออนุมัติ";
  const name = `${h.first_name} ${h.last_name}`.trim();
  const id = randomUUID();
  // กันกดซ้ำพร้อมกัน: สร้างเฉพาะเมื่ออีเมลยังไม่มีบัญชี (ดัชนี lower(email) unique อยู่แล้ว)
  const ins = await sql`
    INSERT INTO staff_users (id, full_name, email, password_hash, contract_type, access_level, branch_name, status, sort_order)
    SELECT ${id}, ${name}, ${email}, ${await hashPassword(password)}, null, ${role}, ${branch}, ${status}, ${Date.now()}
    WHERE NOT EXISTS (SELECT 1 FROM staff_users WHERE lower(email) = ${email})
    RETURNING id`;
  if (!ins.length) return { ok: true };
  await audit(req, null, [{
    area: "users", action: "register", recordId: id, summary: `${name} (${email}) · สมัครที่ KIN HR (${h.position ?? h.dept})`, branch,
    after: { full_name: name, email, access_level: role, branch_name: branch, status, hr_employee_id: h.id },
  }], "KIN HR (สมัครใช้งาน)");
  return { ok: true };
}
