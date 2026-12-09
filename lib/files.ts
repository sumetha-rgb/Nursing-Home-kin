import { randomUUID } from "node:crypto";
import { del, get, put } from "@vercel/blob";

/**
 * เก็บรูปและไฟล์แนบใน Vercel Blob แบบส่วนตัว (private) แทนการฝังในฐานข้อมูล (2 ธ.ค. 2569)
 *  ค่าในคอลัมน์: "blob:<pathname>" = เก็บใน Blob · "data:..." = แบบเดิม (ข้อมูลเก่า หรือยังไม่ได้ตั้ง Blob store)
 *  ยังไม่ได้ตั้ง Blob store (ไม่มี BLOB_READ_WRITE_TOKEN / BLOB_STORE_ID) = เก็บแบบเดิมทุกอย่าง ระบบทำงานได้ปกติ
 *  อ่าน: server ดึงจาก Blob แล้วส่งให้หน้าเว็บเป็น data URL เหมือนเดิม (หน้าเว็บไม่ต้องแก้ · ไฟล์ไม่มีลิงก์สาธารณะ)
 */
const PREFIX = "blob:";
export const blobOn = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
export const isBlobRef = (v: unknown): v is string => typeof v === "string" && v.startsWith(PREFIX);

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };

/** data URL → เก็บใน Blob คืน "blob:<pathname>" · ค่าอื่น (ว่าง / blob: เดิม / ยังไม่ตั้ง Blob) คืนค่าเดิม */
export async function saveFile(value: string | null | undefined, folder: string): Promise<string | null> {
  if (!value) return value ?? null;
  if (!blobOn() || !value.startsWith("data:")) return value;
  const m = value.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
  if (!m) return value;
  const type = m[1] || "application/octet-stream";
  const body = m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]), "utf8");
  const path = `${folder}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${EXT[type] ?? "bin"}`;
  const r = await put(path, body, { access: "private", contentType: type, addRandomSuffix: false });
  return PREFIX + r.pathname;
}

/** รูปหลายรูปที่เก็บเป็น JSON array (เช่น รูปงานการฟื้นฟู) */
export async function saveFileList(json: string | null | undefined, folder: string): Promise<string | null> {
  if (!json || !blobOn()) return json ?? null;
  let list: unknown;
  try { list = JSON.parse(json); } catch { return saveFile(json, folder); }
  if (!Array.isArray(list)) return json;
  return JSON.stringify(await Promise.all(list.map((x) => (typeof x === "string" ? saveFile(x, folder) : x))));
}

/** "blob:<pathname>" → data URL (ดึงจาก Blob) · ค่าอื่นคืนค่าเดิม · ดึงไม่ได้ = null */
export async function loadFile(value: string | null | undefined): Promise<string | null> {
  if (!isBlobRef(value)) return value ?? null;
  try {
    const r = await get(value.slice(PREFIX.length), { access: "private" });
    if (!r || r.statusCode !== 200) return null;
    const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
    return `data:${r.blob.contentType || "application/octet-stream"};base64,${buf.toString("base64")}`;
  } catch (e) { console.error("[loadFile]", value, e); return null; }
}

/** JSON array ของรูป → แปลงแต่ละรูปเป็น data URL */
export async function loadFileList(json: string | null | undefined): Promise<string | null> {
  if (!json || !json.includes(PREFIX)) return json ?? null;
  let list: unknown;
  try { list = JSON.parse(json); } catch { return loadFile(json); }
  if (!Array.isArray(list)) return json;
  return JSON.stringify(await Promise.all(list.map((x) => (typeof x === "string" ? loadFile(x) : x))));
}

/** แถวที่มีรูป: แปลงคอลัมน์ที่ระบุเป็น data URL (ใช้กับรายการที่ส่งรูปไปด้วย) */
export async function loadRows<T extends Record<string, unknown>>(rows: T[], cols: (keyof T)[]): Promise<T[]> {
  if (!rows.some((r) => cols.some((c) => isBlobRef(r[c])))) return rows;
  return Promise.all(rows.map(async (r) => {
    const o = { ...r };
    for (const c of cols) if (isBlobRef(o[c])) (o as Record<string, unknown>)[c as string] = await loadFile(o[c] as string);
    return o;
  }));
}

/** ลบไฟล์เดิมเมื่อเปลี่ยน/ลบรูป (ไม่สำเร็จก็ไม่เป็นไร) */
export async function dropFile(value: string | null | undefined) {
  if (!isBlobRef(value)) return;
  try { await del(value.slice(PREFIX.length)); } catch (e) { console.error("[dropFile]", value, e); }
}
