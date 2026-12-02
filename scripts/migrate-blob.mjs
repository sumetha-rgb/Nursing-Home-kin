// ย้ายรูปและไฟล์แนบที่ฝังในฐานข้อมูล (data URL) ไปเก็บใน Vercel Blob แบบส่วนตัว (2 ธ.ค. 2569)
//  npm run blob:migrate            ดูอย่างเดียวว่ามีอะไรจะย้าย (ไม่แก้ข้อมูล)
//  npm run blob:migrate -- --apply ย้ายจริง (ต้องมี DATABASE_URL และ BLOB_READ_WRITE_TOKEN)
//  รันซ้ำได้: ย้ายเฉพาะค่าที่ยังเป็น data URL · ค่าในฐานข้อมูลเปลี่ยนเป็น "blob:<pathname>" (lib/files.ts อ่านได้ทั้งสองแบบ)
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { put } from "@vercel/blob";

const envFile = ["../.env.local", "../.env"].map((p) => { try { return readFileSync(new URL(p, import.meta.url), "utf8"); } catch { return ""; } }).join("\n");
const env = (k) => process.env[k] ?? envFile.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1]?.trim().replace(/^"|"$/g, "");
const url = env("DATABASE_URL");
if (!url) throw new Error("ไม่พบ DATABASE_URL");
const APPLY = process.argv.includes("--apply");
if (APPLY && !env("BLOB_READ_WRITE_TOKEN")) throw new Error("ไม่พบ BLOB_READ_WRITE_TOKEN (คัดลอกจาก Vercel › Storage › Blob store › .env.local)");
if (APPLY) process.env.BLOB_READ_WRITE_TOKEN = env("BLOB_READ_WRITE_TOKEN");
const sql = neon(url);

/** [ตาราง, คอลัมน์, คีย์, โฟลเดอร์ใน Blob, เป็น JSON array ไหม] · ตรงกับจุดที่ app/api เรียก saveFile */
const COLS = [
  ["contracts", "employer_id_photo", ["id"], "idcards"],
  ["contracts", "resident_id_photo", ["id"], "idcards"],
  ["invoices", "slip", ["id"], "slips"],
  ["invoice_payments", "slip", ["id"], "slips"],
  ["daily_tasks", "photo", ["id"], "tasks"],
  ["facility_logs", "photo", ["id"], "facility"],
  ["family_updates", "photo", ["id"], "family"],
  ["incidents", "photo", ["id"], "incidents"],
  ["wound_logs", "photo", ["id"], "wounds"],
  ["attendance", "photo", ["id"], "attendance"],
  ["staff_bonus", "photo", ["id"], "bonus"],
  ["med_photos", "photo", ["kind", "ref_id"], "meds"],
  ["profile_photos", "photo", ["kind", "ref_id"], "profiles"],
  ["official_documents", "file_data", ["id"], "docs"],
  ["physio_visits", "checkin_photo", ["id"], "physio"],
  ["physio_visits", "work_photo", ["id"], "physio", true],
];
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };

async function upload(value, folder) {
  const m = value.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
  if (!m) return value;
  const type = m[1] || "application/octet-stream";
  const body = m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]), "utf8");
  const r = await put(`${folder}/migrated/${randomUUID()}.${EXT[type] ?? "bin"}`, body, { access: "private", contentType: type, addRandomSuffix: false });
  return "blob:" + r.pathname;
}

let total = 0, bytes = 0, done = 0;
for (const [t, c, keys, folder, isList] of COLS) {
  const rows = await sql(`SELECT ${keys.join(", ")}, ${c} AS v FROM ${t} WHERE ${c} LIKE '%data:%'`, []).catch(() => []);
  if (!rows.length) continue;
  const size = rows.reduce((n, r) => n + String(r.v).length, 0);
  total += rows.length; bytes += size;
  console.log(`${t}.${c}: ${rows.length} แถว ~${Math.round(size / 1024)} KB`);
  if (!APPLY) continue;
  for (const r of rows) {
    let next;
    if (isList && String(r.v).startsWith("[")) next = JSON.stringify(await Promise.all(JSON.parse(r.v).map((x) => (typeof x === "string" && x.startsWith("data:") ? upload(x, folder) : x))));
    else next = await upload(String(r.v), folder);
    // เปลี่ยนเฉพาะเมื่อค่ายังเป็นค่าเดิม (กันทับรูปที่เพิ่งบันทึกใหม่ระหว่างย้าย)
    const where = keys.map((k, i) => `${k} = $${i + 2}`).join(" AND ");
    await sql(`UPDATE ${t} SET ${c} = $1 WHERE ${where} AND ${c} = $${keys.length + 2}`, [next, ...keys.map((k) => r[k]), r.v]);
    done++;
  }
}
console.log(APPLY ? `ย้ายแล้ว ${done} แถว (~${Math.round(bytes / 1024)} KB)` : `จะย้าย ${total} แถว (~${Math.round(bytes / 1024)} KB) · ย้ายจริง: npm run blob:migrate -- --apply`);
