import { NextRequest, NextResponse } from "next/server";
import { dropFile, loadRows, saveFile } from "@/lib/files";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { can } from "@/lib/perms";
import type { SessionUser } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * รูปของแอปจัดยา (แยกจากข้อมูลยา จึงไม่ถูกดึงไปทุกครั้งที่ระบบรีเฟรช)
 *  POST { kind, id, photo, thumb? }
 *    label = รูปฉลากยาตอนรับเข้า (id = resident_medications.id) · pack = รูปซองยาที่จัดเสร็จ · give = รูปตอนให้ยา (KinApp · id = วันที่:มื้อ:รหัสยาตัวแรก)
 *    stock = รูปยาในคลังกลาง (id = stock_drugs.id · รูปเดียวใช้ทุกสาขา · มีรูปแล้ว เปลี่ยนได้เฉพาะผู้จัดการสาขา/หัวหน้าพยาบาลขึ้นไป)
 *    thumb = รูปเล็ก 96 px (~4 KB) ที่หน้าเว็บย่อให้ (label / stock) · เก็บเป็นแถว kind "<kind>_s" ในฐานข้อมูลตรง ๆ ไม่ผ่าน Blob
 *  GET  ?kind=…&ids=a,b   รูปของหลายรายการ → { photos: { [id]: dataUrl } } · label_s / stock_s = รูปเล็กแสดงหน้าชื่อยา (16 ธ.ค. 2569)
 *  ผู้ใช้ที่ไม่ใช่ผู้บริหารเห็นเฉพาะรูปของสาขาตัวเอง · รูปยาในคลังกลางไม่ผูกสาขา (ทุกสาขาเห็น)
 */
const KINDS = ["label", "pack", "give", "stock"];
const THUMB = ["label", "stock"];
const READ = [...KINDS, ...THUMB.map((k) => `${k}_s`)];
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const isManager = (me: SessionUser) => ["Global Admin", "Branch Admin", "Head Nurse"].includes(me.role);
const allowed = (me: SessionUser) => isManager(me) || can(me, "app.pharmacy") || can(me, "app.staff") || can(me, "residents");

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!allowed(me)) return forbidden();
  const q = req.nextUrl.searchParams;
  const kind = q.get("kind") ?? "";
  if (!READ.includes(kind)) return bad("unknown kind");
  const ids = (q.get("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 50);
  if (!ids.length) return NextResponse.json({ photos: {} });
  try {
    const rows = (me.role === "Global Admin"
      ? await sql`SELECT ref_id, photo FROM med_photos WHERE kind = ${kind} AND ref_id = ANY(${ids})`
      : await sql`SELECT ref_id, photo FROM med_photos WHERE kind = ${kind} AND ref_id = ANY(${ids}) AND (branch_name = ${me.branch} OR branch_name IS NULL)`) as { ref_id: string; photo: string }[];
    if (kind.endsWith("_s")) {
      // รูปเล็กเก็บในฐานข้อมูลตรง ๆ ไม่ต้องดึงจาก Blob · full = รายการที่มีรูปใหญ่แต่ยังไม่มีรูปเล็ก (รูปก่อนมีรูปเล็ก) ให้หน้าเว็บแสดงเป็น "แตะดูรูป" ไม่ใช่ "ยังไม่มีรูป"
      const base = kind.slice(0, -2), left = ids.filter((id) => !rows.some((r) => r.ref_id === id));
      const full = left.length ? ((me.role === "Global Admin"
        ? await sql`SELECT ref_id FROM med_photos WHERE kind = ${base} AND ref_id = ANY(${left})`
        : await sql`SELECT ref_id FROM med_photos WHERE kind = ${base} AND ref_id = ANY(${left}) AND (branch_name = ${me.branch} OR branch_name IS NULL)`) as { ref_id: string }[]).map((r) => r.ref_id) : [];
      return NextResponse.json({ photos: Object.fromEntries(rows.map((r) => [r.ref_id, r.photo])), full });
    }
    return NextResponse.json({ photos: Object.fromEntries((await loadRows(rows, ["photo"])).map((r) => [r.ref_id, r.photo])) });
  } catch (e) {
    console.error("[api/medphoto]", e);
    return bad("database error", 500);
  }
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!allowed(me)) return forbidden();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const kind = String(b.kind ?? ""), id = String(b.id ?? "").slice(0, 60), photo = typeof b.photo === "string" ? b.photo : "";
  const thumb = THUMB.includes(kind) && typeof b.thumb === "string" && b.thumb.startsWith("data:image/") && b.thumb.length <= 40_000 ? b.thumb : "";
  if (!KINDS.includes(kind) || !id) return bad("ข้อมูลไม่ครบ");
  // รูปเล็กอย่างเดียว: หน้าเว็บย่อจากรูปที่บันทึกไว้ก่อนมีรูปเล็ก · เพิ่มได้เฉพาะเมื่อมีรูปใหญ่อยู่แล้ว ไม่ทับรูปเล็กเดิม (สาขาตามรูปใหญ่)
  if (b.thumbOnly === true) {
    if (!thumb) return bad("ข้อมูลไม่ครบ");
    try {
      await sql`INSERT INTO med_photos (kind, ref_id, branch_name, photo, taken_by)
        SELECT ${`${kind}_s`}, ref_id, branch_name, ${thumb}, taken_by FROM med_photos
        WHERE kind = ${kind} AND ref_id = ${id} AND (${me.role === "Global Admin"} OR branch_name = ${me.branch} OR branch_name IS NULL)
        ON CONFLICT (kind, ref_id) DO NOTHING`;
      return NextResponse.json({ ok: true });
    } catch (e) {
      console.error("[api/medphoto]", e);
      return bad("database error", 500);
    }
  }
  if (!photo.startsWith("data:image/")) return bad("กรุณาถ่ายรูปก่อนบันทึก");
  if (photo.length > 900_000) return bad("รูปมีขนาดใหญ่เกินไป กรุณาถ่ายใหม่");
  try {
    let drugName = "";
    // รูปยาในคลังกลาง: ต้องเป็นยาที่มีอยู่จริง · ไม่ผูกสาขา · มีรูปแล้ว เปลี่ยนได้เฉพาะผู้จัดการ
    if (kind === "stock") {
      const d = (await sql`SELECT name FROM stock_drugs WHERE id = ${id}`) as { name: string }[];
      if (!d.length) return bad("ไม่พบยานี้ในคลังกลาง", 404);
      drugName = d[0].name;
    }
    const old = (await sql`SELECT photo FROM med_photos WHERE kind = ${kind} AND ref_id = ${id}`) as { photo: string }[];
    if (kind === "stock" && old.length && !isManager(me)) return forbidden("ยานี้มีรูปในคลังแล้ว · เปลี่ยนรูปได้เฉพาะผู้จัดการสาขาและหัวหน้าพยาบาลขึ้นไป");
    const branch = kind === "stock" || me.role === "Global Admin" ? null : me.branch;
    const saved = await saveFile(photo, "meds");
    await sql.transaction([
      sql`INSERT INTO med_photos (kind, ref_id, branch_name, photo, taken_by) VALUES (${kind}, ${id}, ${branch}, ${saved}, ${me.name})
        ON CONFLICT (kind, ref_id) DO UPDATE SET photo = EXCLUDED.photo, taken_by = EXCLUDED.taken_by, created_at = now()`,
      // รูปเล็กตามรูปใหญ่เสมอ: ไม่มีรูปเล็กส่งมา = ลบรูปเล็กเดิม (กันรูปเล็กไม่ตรงกับรูปใหม่)
      ...(THUMB.includes(kind) ? [thumb
        ? sql`INSERT INTO med_photos (kind, ref_id, branch_name, photo, taken_by) VALUES (${`${kind}_s`}, ${id}, ${branch}, ${thumb}, ${me.name})
            ON CONFLICT (kind, ref_id) DO UPDATE SET photo = EXCLUDED.photo, branch_name = EXCLUDED.branch_name, taken_by = EXCLUDED.taken_by, created_at = now()`
        : sql`DELETE FROM med_photos WHERE kind = ${`${kind}_s`} AND ref_id = ${id}`] : []),
    ]);
    if (old[0] && old[0].photo !== saved) await dropFile(old[0].photo);
    if (kind === "stock") await audit(req, me, [{ area: "stock", action: "update", recordId: id, summary: `${old.length ? "เปลี่ยน" : "เพิ่ม"}รูปยาในคลังกลาง · ${drugName}`, branch: null }]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[api/medphoto]", e);
    return bad("database error", 500);
  }
}
