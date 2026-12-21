// ใช้ฝั่ง server เท่านั้น: รหัสผ่าน, session cookie และการตรวจสิทธิ์
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "./db";
import { seesAllBranches, ROLES, Role, SessionUser, isTherapist, THERAPIST_ROLES, NURSE_TEAM_ROLES } from "./roles";
import { permsFor, ROLE_PERMS, type Perm } from "./perms";
import { hrDualEmails } from "./hrSync";

/** ตำแหน่งที่ติ๊ก 2 ฝ่ายได้ (KIN HR): ทีมพยาบาล + ทีมฟื้นฟู */
const DUAL_ROLES: Role[] = [...NURSE_TEAM_ROLES, "Head Nurse", ...THERAPIST_ROLES];

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export const COOKIE = "kin_session";
/** ผู้บริหารเลือกดูทีละสาขา: ชื่อสาขาที่กำลังดู (ตั้งที่ /api/auth/view) · ว่าง = ดูทุกสาขา */
export const VIEW_COOKIE = "kin_view_branch";
/** ชื่อสาขาภาษาไทยเก็บใน cookie แบบ base64url (ค่า cookie ต้องเป็นอักขระ ASCII) */
export const packView = (b: string) => Buffer.from(b, "utf8").toString("base64url");
const unpackView = (v: string) => { try { return Buffer.from(v, "base64url").toString("utf8").trim(); } catch { return ""; } };
/** จดจำฉันไว้ = อยู่ในระบบ 30 วัน · ไม่จดจำ = ออกเองเมื่อปิดเบราว์เซอร์ (และหมดอายุใน 12 ชั่วโมง) */
const SESSION_DAYS = 30;
const SHORT_HOURS = 12;

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function verifyPassword(pw: string, stored: string | null) {
  const [algo, salt, hash] = (stored ?? "").split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), want.length);
  return timingSafeEqual(want, got);
}
export const passwordProblem = (pw: unknown) => (typeof pw !== "string" || pw.length < 8 ? "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร" : null);
export const normEmail = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

const tokenId = (token: string) => createHash("sha256").update(token).digest("hex");

export async function startSession(res: NextResponse, userId: string, remember = true) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + (remember ? SESSION_DAYS * 864e5 : SHORT_HOURS * 3600e3));
  await sql`INSERT INTO sessions (id, user_id, expires_at) VALUES (${tokenId(token)}, ${userId}, ${expires.toISOString()})`;
  await sql`UPDATE staff_users SET last_login_at = now() WHERE id = ${userId}`;
  // ล้างรายการเข้าสู่ระบบที่หมดอายุแล้ว (ทุกบัญชี) · เข้าสู่ระบบวันละหลายครั้งพอให้ตารางไม่โตเรื่อย ๆ
  await sql`DELETE FROM sessions WHERE expires_at < now() - interval '1 day'`;
  res.cookies.set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", ...(remember ? { expires } : {}) });
}

/** id ของ session ที่ใช้อยู่ในคำขอนี้ (sha256 ของ token ใน cookie) · ไม่มี cookie = "" */
export const sessionIdOf = (req: NextRequest) => { const t = req.cookies.get(COOKIE)?.value; return t ? tokenId(t) : ""; };

export async function endSession(req: NextRequest, res: NextResponse) {
  const token = req.cookies.get(COOKIE)?.value;
  if (token) await sql`DELETE FROM sessions WHERE id = ${tokenId(token)}`;
  res.cookies.set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  res.cookies.set(VIEW_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

/** ผู้ใช้จาก cookie (ต้องมีสถานะ "ทำงาน" และ session ยังไม่หมดอายุ) */
export async function currentUser(req: NextRequest): Promise<SessionUser | null> {
  const token = req.cookies.get(COOKIE)?.value;
  if (!token) return null;
  const [u] = await sql`
    SELECT u.id, u.full_name, u.email, u.access_level, u.branch_name, u.permissions,
      (SELECT r.perms FROM role_perms r WHERE r.role = u.access_level AND r.branch_name IN (coalesce(u.branch_name, ''), '') ORDER BY r.branch_name = '' LIMIT 1) AS role_perms
    FROM sessions s JOIN staff_users u ON u.id = s.user_id
    WHERE s.id = ${tokenId(token)} AND s.expires_at > now() AND u.status = 'ทำงาน'`;
  if (!u || !ROLES.includes(u.access_level as Role)) return null;
  const me: SessionUser = { id: u.id, name: u.full_name, email: u.email, role: u.access_level as Role, branch: u.branch_name ?? "", perms: permsFor(u.access_level as Role, u.permissions, u.role_perms) };
  // ทำงานได้ทั้ง 2 ฝ่าย (ติ๊กใน KIN HR · จับคู่อีเมล): นักบำบัดได้สิทธิ์งานพยาบาลแบบผู้ช่วยพยาบาล · พยาบาลได้สิทธิ์บันทึกการฟื้นฟู
  if (DUAL_ROLES.includes(me.role) && me.email && (await hrDualEmails()).has(me.email.trim().toLowerCase())) {
    me.dual = true;
    me.perms = [...new Set([...(me.perms ?? []), ...(isTherapist(me.role) ? ROLE_PERMS["Nurse Aide"] : ["physio.record" as Perm])])];
  }
  // ผู้บริหารเลือก "ดูในฐานะสาขา": ทุก API เห็นและบันทึกเหมือนผู้จัดการสาขานั้น (ตรวจชื่อสาขาตอนตั้งค่าแล้ว) · สิทธิ์เมนูคงเดิม
  const view = me.role === "Global Admin" ? unpackView(req.cookies.get(VIEW_COOKIE)?.value ?? "") : "";
  return view ? { ...me, role: "Branch Admin", branch: view, viewAs: "Global Admin" } : me;
}

/** ตรวจว่าสาขาของบัญชีมีอยู่ในหน้า "ข้อมูลสาขา" และเปิดให้บริการหรือไม่ */
export async function checkBranch(u: SessionUser): Promise<SessionUser> {
  if (seesAllBranches(u.role)) return { ...u, branchCheck: "all" };
  const [b] = await sql`SELECT status FROM branches WHERE name = ${u.branch} LIMIT 1`;
  const st = String(b?.status ?? "");
  return { ...u, branchCheck: !b ? "missing" : st === "ปิด" ? "closed" : st === "เตรียมเปิด" ? "upcoming" : "ok" };
}

export const unauthorized = () => NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
export const forbidden = (msg = "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้") => NextResponse.json({ error: msg }, { status: 403 });

/** กันการเดารหัสผ่าน: ผิดเกิน 5 ครั้งใน 10 นาที ต่ออีเมล (เก็บในหน่วยความจำของ server) */
const fails = new Map<string, { n: number; until: number }>();
export function tooManyAttempts(email: string) {
  const f = fails.get(email);
  return !!f && f.n >= 5 && f.until > Date.now();
}
export function recordFailure(email: string) {
  const f = fails.get(email);
  const fresh = !f || f.until < Date.now();
  fails.set(email, { n: fresh ? 1 : f!.n + 1, until: Date.now() + 10 * 60e3 });
}
export const clearFailures = (email: string) => fails.delete(email);
