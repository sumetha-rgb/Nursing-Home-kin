import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { can } from "@/lib/perms";
import { seesAllBranches, type SessionUser } from "@/lib/roles";
import { CAT_IDS, CatId, CATS, codeProblem, DEFAULT_ITEMS, isCat, PriceItem, Rate, RATE_UNITS, rateCode, RateUnit, sortItems } from "@/lib/priceList";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * ใบราคาและรหัส (ราคากลางทุกสาขา) · ทุกคนที่เข้าระบบอ่านได้ (ช่องเลือกค่าบริการในเอกสาร) · ผู้จัดการสาขาและผู้บริหารแก้ได้
 *  GET                         ทุกรายการ (รวมที่ปิดใช้) · ราคาที่ตั้งล่วงหน้าถึงวันมีผลแล้วจะเปลี่ยนให้ตอนอ่าน · ตารางว่าง = ตั้งต้นจากใบราคาเดิม
 *  GET  ?history=<id>          ประวัติการแก้ของรายการนั้น
 *  POST { op: "save", id?, code, cat, sub, name, rates: [{unit, price, label?, from?: index เดิม}], when?: "YYYY-MM-DD", reason }
 *                              ไม่มี id = เพิ่มรายการ · when = วันที่ราคาใหม่มีผล (ว่างหรือวันนี้ = มีผลทันที) · แก้รายการเดิมต้องมีเหตุผล
 *  POST { op: "cancel_next", id, i }       ยกเลิกราคาที่ตั้งล่วงหน้าของราคาที่ i
 *  POST { op: "active", id, active, reason? }  ปิดใช้ / เปิดใช้
 *  POST { op: "import", rows: [{code, name?, price?, status?}], reason, apply }  นำเข้า CSV · apply = false ดูผลก่อน
 *  POST { op: "sub_add", cat, name }             เพิ่มหมวดย่อย · ระบบจองช่วงรหัสว่างถัดไป (ช่วงละ 10 เลข เช่น NS-5x)
 *  POST { op: "sub_edit", id, name?, active? }   เปลี่ยนชื่อ (รายการในหมวดย่อยเปลี่ยนตาม) · ปิด/เปิดใช้ (ยังมีรายการที่ใช้อยู่ = ปิดไม่ได้)
 *  GET ตอบ subs: หมวดย่อยทั้งหมด (รวมที่ปิดใช้) พร้อมจำนวนรายการ
 *
 * ราคาของสาขา (26 พ.ย. 2569 · ตาราง price_branch): ผู้จัดการสาขาตั้งราคาของสาขาตัวเองได้ ไม่กระทบสาขาอื่น
 *  - ราคากลาง (price_items) = ราคาเริ่มต้นของทุกสาขา · สาขาที่ตั้งราคาเอง เก็บเฉพาะราคา (ตามลำดับราคา หน่วยต้องตรงกับราคากลาง)
 *  - GET: บัญชีสาขา = ราคาของสาขาตัวเอง (ราคาที่ไม่ได้ตั้ง = ราคากลาง) · ผู้บริหาร/การเงิน = ราคากลาง หรือ ?branch=สาขา
 *    รายการที่สาขาตั้งราคาเองมี central = ราคากลาง · ตอบ branch = สาขาที่ดูอยู่ (ว่าง = ราคากลาง)
 *  - save / cancel_next / import ของบัญชีสาขา (หรือผู้บริหารส่ง branch) = แก้ราคาของสาขานั้นเท่านั้น
 *    ชื่อ รหัส หมวดย่อย หน่วย จำนวนราคา ปิด/เปิดใช้ = ใช้ร่วมทุกสาขา แก้ได้เฉพาะผู้บริหาร (ราคากลาง)
 *  - POST { op: "branch_reset", id, branch? } = เลิกใช้ราคาของสาขา กลับไปใช้ราคากลาง
 *  - รายการเฉพาะสาขา (price_items.branch_name): ผู้จัดการสาขาเพิ่มรายการ = ใช้เฉพาะสาขาตัวเอง แก้ชื่อ รหัส ราคา ปิดใช้ได้เต็มที่ · สาขาอื่นไม่เห็น
 *  - active (ปิด/เปิดใช้) ของบัญชีสาขา = เฉพาะสาขานั้น (price_branch.active · ว่าง = ตามราคากลาง) · ผู้บริหารที่ราคากลาง = ทุกสาขา
 */
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const NO_TABLE = "ยังไม่ได้สร้างตารางใบราคาในฐานข้อมูล · ให้ผู้ดูแลระบบรัน npm run db:setup ก่อน";
const noTable = (e: unknown) => /price_(items|history|subs)/.test(String((e as Error)?.message ?? "")) && /does not exist/.test(String((e as Error)?.message ?? ""));
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const thDate = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${MON[m - 1]} ${String(y + 543).slice(2)}`; };
/** แก้ใบราคา: ผู้บริหาร (ราคากลาง) · ผู้จัดการสาขาและแคชเชียร์ (เฉพาะราคาของสาขาตัวเอง · แคชเชียร์ตั้งแต่ 15 ธ.ค. 2569) */
const canEdit = (me: SessionUser) => (me.role === "Global Admin" || me.role === "Branch Admin" || me.role === "Cashier") && can(me, "prices");
/** หมวดย่อยใช้ร่วมกันทุกสาขา: แก้ได้เฉพาะผู้บริหารและผู้จัดการสาขา (แคชเชียร์ไม่ได้) */
const canSubs = (me: SessionUser) => (me.role === "Global Admin" || me.role === "Branch Admin") && can(me, "prices");
const EDIT_WHO = "ผู้จัดการสาขา แคชเชียร์ และผู้บริหาร";
/** สาขาที่ดู/แก้ราคา: ผู้บริหาร/การเงิน = ที่ส่งมา (ว่าง = ราคากลาง) · บัญชีสาขา = สาขาตัวเองเสมอ */
const scopeOf = (me: SessionUser, want?: unknown) => (seesAllBranches(me.role) ? (typeof want === "string" && want.trim() && want !== "ส่วนกลาง" ? want.trim() : "") : me.branch ?? "");
const centralOnly = (me: SessionUser) => me.role === "Global Admin";
const who = (me: SessionUser) => `${me.name} · ${me.role === "Global Admin" ? "ผู้บริหาร" : `${me.role === "Cashier" ? "แคชเชียร์" : "ผู้จัดการสาขา"} ${me.branch ?? ""}`.trim()}`;

type Row = Omit<PriceItem, "group">;
const SELECT = `SELECT id, code, cat, sub, name, rates, old_codes AS old, active, branch_name AS branch, coalesce(updated_by, '') AS "updatedBy",
  to_char(updated_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS "updatedAt" FROM price_items`;
const all = async () => (await sql(SELECT)) as Row[];
const one = async (id: string) => ((await sql(`${SELECT} WHERE id = $1`, [id])) as Row[])[0];

async function log(entries: { item: Row; action: string; detail?: string; reason?: string; by: string }[]) {
  if (!entries.length) return;
  await sql(`INSERT INTO price_history (id, item_id, code, action, detail, reason, by_name)
    SELECT x.id, x.item_id, x.code, x.action, x.detail, x.reason, x.by_name FROM jsonb_to_recordset($1::jsonb)
      AS x(id text, item_id text, code text, action text, detail text, reason text, by_name text)`,
  [JSON.stringify(entries.map((e) => ({ id: crypto.randomUUID(), item_id: e.item.id, code: e.item.code, action: e.action, detail: e.detail || null, reason: e.reason || null, by_name: e.by })))]);
}
const write = (x: Row, by: string) =>
  sql(`UPDATE price_items SET code = $2, sub = $3, name = $4, rates = $5::jsonb, old_codes = $6, active = $7, updated_by = $8, updated_at = now() WHERE id = $1`,
    [x.id, x.code, x.sub, x.name, JSON.stringify(x.rates), x.old ?? [], x.active !== false, by]);

/* ---------- หมวดย่อย ---------- */
type SubRow = { id: string; cat: CatId; name: string; start: number; active: boolean; count: number };
/** หมวดย่อยทั้งหมด + จำนวนรายการ (ทั้งหมด / ที่ใช้อยู่) · ตารางว่าง = ตั้งต้นจาก CATS และชื่อหมวดย่อยที่มีในใบราคาอยู่แล้ว */
async function loadSubs(): Promise<(SubRow & { live: number })[]> {
  const [{ n }] = (await sql("SELECT count(*)::int AS n FROM price_subs")) as { n: number }[];
  if (!n) {
    const rows = CAT_IDS.flatMap((c) => CATS[c].subs.map(([name, start]) => ({ id: `ps-${c}-${start}`, cat: c, name, start })));
    await sql(`INSERT INTO price_subs (id, cat, name, start_no, updated_by) SELECT x.id, x.cat, x.name, x.start, 'ระบบ'
      FROM jsonb_to_recordset($1::jsonb) AS x(id text, cat text, name text, start int) ON CONFLICT DO NOTHING`, [JSON.stringify(rows)]);
  }
  return (await sql(`SELECT s.id, s.cat, s.name, s.start_no AS start, s.active,
      (SELECT count(*)::int FROM price_items i WHERE i.cat = s.cat AND i.sub = s.name) AS count,
      (SELECT count(*)::int FROM price_items i WHERE i.cat = s.cat AND i.sub = s.name AND i.active) AS live
    FROM price_subs s ORDER BY s.cat, s.start_no`)) as (SubRow & { live: number })[];
}
const subName = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

async function subAdd(me: SessionUser, b: Record<string, unknown>) {
  const cat = b.cat, name = subName(b.name);
  if (!isCat(cat)) return bad("กรุณาเลือกหมวด");
  if (name.length < 2 || name.length > 60) return bad("ชื่อหมวดย่อย 2–60 ตัวอักษร");
  const subs = (await loadSubs()).filter((x) => x.cat === cat);
  if (subs.some((x) => x.name.toLowerCase() === name.toLowerCase())) return bad(`มีหมวดย่อย "${name}" ในหมวด${CATS[cat].name}แล้ว`, 409);
  // ช่วงรหัสถัดไป: ต่อจากช่วงสุดท้าย (ช่วงละ 10 เลข) · เต็มที่ 90–99
  const start = (Math.floor(Math.max(0, ...subs.map((x) => x.start)) / 10) + 1) * 10;
  if (start > 90) return bad(`หมวด${CATS[cat].name}เพิ่มหมวดย่อยได้อีกไม่ได้ (รหัสเต็มถึง ${cat}-99)`);
  const id = `ps-${cat}-${start}`;
  await sql(`INSERT INTO price_subs (id, cat, name, start_no, updated_by) VALUES ($1, $2, $3, $4, $5)`, [id, cat, name, start, who(me)]);
  return { sub: { id, cat, name, start, active: true }, summary: `เพิ่มหมวดย่อย ${CATS[cat].name} · ${name} (${cat}-${start / 10}x)` };
}

async function subEdit(me: SessionUser, b: Record<string, unknown>) {
  const all = await loadSubs();
  const x = all.find((s) => s.id === b.id);
  if (!x) return bad("ไม่พบหมวดย่อย", 404);
  const name = b.name === undefined ? x.name : subName(b.name);
  const active = typeof b.active === "boolean" ? b.active : x.active;
  if (name.length < 2 || name.length > 60) return bad("ชื่อหมวดย่อย 2–60 ตัวอักษร");
  if (name !== x.name && all.some((s) => s.cat === x.cat && s.id !== x.id && s.name.toLowerCase() === name.toLowerCase())) return bad(`มีหมวดย่อย "${name}" ในหมวด${CATS[x.cat].name}แล้ว`, 409);
  if (!active && x.active && x.live) return bad(`ยังมี ${x.live} รายการที่ใช้อยู่ในหมวดย่อยนี้ · ย้ายไปหมวดย่อยอื่นหรือปิดใช้รายการก่อน`, 409);
  if (name === x.name && active === x.active) return bad("ยังไม่ได้แก้อะไร");
  const by = who(me);
  // เปลี่ยนชื่อ: รายการในหมวดย่อยนี้เปลี่ยนชื่อหมวดย่อยตาม (รหัสและราคาเดิม)
  await sql.transaction([
    sql(`UPDATE price_subs SET name = $2, active = $3, updated_by = $4, updated_at = now() WHERE id = $1`, [x.id, name, active, by]),
    ...(name !== x.name ? [sql(`UPDATE price_items SET sub = $3, updated_at = now() WHERE cat = $1 AND sub = $2`, [x.cat, x.name, name])] : []),
  ]);
  const what = [name !== x.name ? `เปลี่ยนชื่อ ${x.name} → ${name}${x.count ? ` (${x.count} รายการ)` : ""}` : "", active !== x.active ? (active ? `เปิดใช้ ${name}` : `ปิดใช้ ${name}`) : ""].filter(Boolean).join(" · ");
  return { summary: `หมวดย่อย ${CATS[x.cat].name} · ${what}` };
}

/** ตารางว่าง: ตั้งต้นจากใบราคาเดิม (รันซ้ำพร้อมกันได้ รหัสซ้ำจะข้าม) */
async function seed() {
  const [{ n }] = (await sql("SELECT count(*)::int AS n FROM price_items")) as { n: number }[];
  if (n) return;
  const rows = DEFAULT_ITEMS.map((x) => ({ id: crypto.randomUUID(), code: x.code, cat: x.cat, sub: x.sub, name: x.name, rates: x.rates, old_codes: x.old ?? [] }));
  const added = (await sql(`INSERT INTO price_items (id, code, cat, sub, name, rates, old_codes, updated_by)
    SELECT x.id, x.code, x.cat, x.sub, x.name, x.rates, ARRAY(SELECT jsonb_array_elements_text(x.old_codes)), 'ระบบ'
      FROM jsonb_to_recordset($1::jsonb) AS x(id text, code text, cat text, sub text, name text, rates jsonb, old_codes jsonb)
    ON CONFLICT (code) DO NOTHING RETURNING id, code, old_codes AS old`, [JSON.stringify(rows)])) as Row[];
  await log(added.map((item) => ({ item, action: "เพิ่มรายการ", detail: `ย้ายจากใบราคาเดิม · รหัสเดิม ${item.old?.join(", ")}`, by: "ระบบ" })));
}

/** ราคาที่ตั้งล่วงหน้าและถึงวันมีผลแล้ว: เปลี่ยนเป็นราคาปัจจุบัน */
async function applyDue(items: Row[]) {
  const d = today();
  for (const x of items) {
    const due = x.rates.filter((r) => r.next && r.next.from <= d);
    if (!due.length) continue;
    const detail = due.map((r) => `${r.unit}${r.label ? ` (${r.label})` : ""} ${money(r.price)} → ${money(r.next!.price)}`).join(" · ");
    x.rates = x.rates.map((r) => (r.next && r.next.from <= d ? { unit: r.unit, price: r.next.price, ...(r.label ? { label: r.label } : {}) } : r));
    await sql(`UPDATE price_items SET rates = $2::jsonb WHERE id = $1`, [x.id, JSON.stringify(x.rates)]);
    await log([{ item: x, action: "ราคาใหม่มีผล", detail: `ตามที่ตั้งไว้ · ${detail}`, by: "ระบบ" }]);
  }
}

/* ---------- ราคาของสาขา ---------- */
const sameRate = (a: { unit: string; label?: string }, b: { unit: string; label?: string }) => a.unit === b.unit && (a.label ?? "") === (b.label ?? "");
/** ของสาขา: ราคา (ว่าง = ราคากลาง) และปิด/เปิดใช้เฉพาะสาขา (null = ตามราคากลาง) */
type Ov = { rates: Rate[]; active: boolean | null };
/** ราคาของสาขา (item_id → ของสาขา) · ราคาที่ตั้งล่วงหน้าถึงวันแล้วเปลี่ยนให้ตอนอ่าน */
async function branchRates(branch: string) {
  const rows = (await sql(`SELECT item_id, rates, active FROM price_branch WHERE branch_name = $1`, [branch])) as { item_id: string; rates: Rate[]; active: boolean | null }[];
  const d = today(), out = new Map<string, Ov>();
  for (const r of rows) {
    if (r.rates.some((x) => x?.next && x.next.from <= d)) {
      r.rates = r.rates.map((x) => (x?.next && x.next.from <= d ? { unit: x.unit, price: x.next.price, ...(x.label ? { label: x.label } : {}), ...(x.room !== undefined ? { room: x.room } : {}) } : x));
      await sql(`UPDATE price_branch SET rates = $3::jsonb WHERE item_id = $1 AND branch_name = $2`, [r.item_id, branch, JSON.stringify(r.rates)]);
    }
    out.set(r.item_id, { rates: r.rates ?? [], active: r.active ?? null });
  }
  return out;
}
/** ราคากลาง + ราคาของสาขา (ราคาที่ i หน่วยไม่ตรงกับราคากลาง = ใช้ราคากลาง) · central = ราคากลาง (มีเมื่อสาขาตั้งราคาเอง) */
/** ห้องพัก: ราคารายสัปดาห์ที่สาขาตั้งเอง ตอนราคากลางไม่มี (ต่อท้ายราคากลาง · ไม่ตั้ง = รายวัน × 7) · 15 ธ.ค. 2569 */
const weekOnly = (x: Row) => x.cat === "RM" && !x.rates.some((c) => c.unit === "สัปดาห์");
const weekExtra = (x: Row, ov: Rate[]) => { const o = ov[x.rates.length]; return weekOnly(x) && o?.unit === "สัปดาห์" && !o.label ? o : undefined; };
function merge(x: Row, ovv?: Ov): Row & { central?: Rate[]; ownActive?: boolean } {
  if (!ovv) return x;
  const act = ovv.active === null ? {} : { active: ovv.active, ownActive: true };
  const ov = ovv.rates;
  if (!ov?.length) return { ...x, ...act };
  const rates = x.rates.map((c, i) => {
    const o = ov[i];
    if (!o || !sameRate(o, c)) return c;
    const room = o.room ?? c.room;
    return { unit: c.unit, price: o.price, ...(c.label ? { label: c.label } : {}), ...(room !== undefined ? { room } : {}), ...(o.next ? { next: o.next } : {}) };
  });
  const wk = weekExtra(x, ov);
  return { ...x, ...act, rates: wk ? [...rates, wk] : rates, central: x.rates };
}
/** บันทึกราคาของสาขา · ตรงกับราคากลางทุกราคาและไม่มีราคาตั้งล่วงหน้า = ลบ (กลับไปใช้ราคากลาง) */
async function writeBranch(x: Row, branch: string, rates: Rate[], by: string) {
  const plain = rates.length === x.rates.length && rates.every((r, i) => r.price === x.rates[i]?.price && !r.next && (r.room ?? null) === (x.rates[i]?.room ?? null));
  // ตรงกับราคากลาง: ลบราคาของสาขา (ยังปิด/เปิดใช้เฉพาะสาขาอยู่ = เก็บแถวไว้ ราคาว่าง)
  if (plain) await sql.transaction([
    sql(`DELETE FROM price_branch WHERE item_id = $1 AND branch_name = $2 AND active IS NULL`, [x.id, branch]),
    sql(`UPDATE price_branch SET rates = '[]'::jsonb, updated_by = $3, updated_at = now() WHERE item_id = $1 AND branch_name = $2`, [x.id, branch, by]),
  ]);
  else await sql(`INSERT INTO price_branch (item_id, branch_name, rates, updated_by) VALUES ($1, $2, $3::jsonb, $4)
    ON CONFLICT (item_id, branch_name) DO UPDATE SET rates = EXCLUDED.rates, updated_by = EXCLUDED.updated_by, updated_at = now()`, [x.id, branch, JSON.stringify(rates), by]);
  return plain;
}
const noBranchTable = (e: unknown) => /price_branch/.test(String((e as Error)?.message ?? "")) && /does not exist/.test(String((e as Error)?.message ?? ""));

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  try {
    const hid = req.nextUrl.searchParams.get("history");
    if (hid) {
      const rows = await sql(`SELECT action, coalesce(detail, '') AS detail, coalesce(reason, '') AS reason, coalesce(by_name, '') AS by, code,
          to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') AS at FROM price_history WHERE item_id = $1 ORDER BY created_at DESC LIMIT 200`, [hid]);
      return NextResponse.json({ items: rows });
    }
    await seed();
    const items = await all();
    await applyDue(items);
    const subs = await loadSubs().catch((e) => { if (noTable(e)) return null; throw e; });
    // ราคาของสาขา (ยังไม่มีตาราง = ราคากลาง)
    const branch = scopeOf(me, req.nextUrl.searchParams.get("branch"));
    const ov = branch ? await branchRates(branch).catch((e) => { if (noBranchTable(e)) return new Map<string, Ov>(); throw e; }) : new Map<string, Ov>();
    const seen = branch ? items.filter((x) => !x.branch || x.branch === branch) : items;
    return NextResponse.json({ items: sortItems(seen.map((x) => (x.branch ? x : merge(x, ov.get(x.id!))))), canEdit: canEdit(me), canSubs: canSubs(me), central: centralOnly(me), branch, ...(subs ? { subs } : {}) });
  } catch (e) {
    if (noTable(e)) return NextResponse.json({ items: DEFAULT_ITEMS, missing: NO_TABLE, canEdit: false });
    throw e;
  }
}

/** ราคาที่ส่งมาจากหน้าเว็บ · from = ลำดับราคาเดิม (ไม่มี = ราคาที่เพิ่มใหม่) */
type InRate = { unit: RateUnit; price: number; label?: string; from?: number; room?: number };
function readRates(v: unknown): InRate[] | string {
  if (!Array.isArray(v) || !v.length) return "ต้องมีราคาอย่างน้อย 1 ราคา";
  if (v.length > 8) return "ราคาต่อรายการได้ไม่เกิน 8 ราคา";
  const out: InRate[] = [];
  for (const r of v as Record<string, unknown>[]) {
    const unit = r?.unit as RateUnit, price = Number(r?.price);
    if (!RATE_UNITS.includes(unit)) return "หน่วยราคาไม่ถูกต้อง";
    if (r?.price === "" || r?.price === null || !Number.isFinite(price) || price < 0 || price > 10_000_000) return `ราคา${unit}ไม่ถูกต้อง`;
    const label = typeof r.label === "string" ? r.label.trim().slice(0, 40) : "";
    const room = r?.room === "" || r?.room === null || r?.room === undefined ? NaN : Number(r.room);
    if (Number.isFinite(room) && (room < 0 || room > price)) return `ค่าห้องของราคา${unit}ต้องไม่ติดลบและไม่เกินราคา`;
    out.push({ unit, price: Math.round(price * 100) / 100, ...(label ? { label } : {}), ...(Number.isInteger(r.from) ? { from: r.from as number } : {}), ...(Number.isFinite(room) ? { room: Math.round(room * 100) / 100 } : {}) });
  }
  return out;
}
const rateName = (r: Rate) => `${r.unit}${r.label ? ` (${r.label})` : ""}`;

/** ผู้จัดการสาขา/แคชเชียร์แก้ราคาของสาขา: แก้ได้เฉพาะราคา (และค่าห้อง) ของราคาเดิม · ตั้งวันที่มีผลล่วงหน้าได้
 *  ห้องพักที่ราคากลางไม่มีรายสัปดาห์: สาขาตั้ง/เลิกตั้งราคารายสัปดาห์ของสาขาเองได้ (ต่อท้าย) */
async function saveBranch(me: SessionUser, b: Record<string, unknown>, branch: string) {
  const id = String(b.id);
  const x = await one(id);
  if (!x) return bad("ไม่พบรายการ", 404);
  const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 300) : "";
  const when = typeof b.when === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.when) && b.when > today() ? b.when : "";
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : x.name;
  const code = typeof b.code === "string" ? b.code.trim().toUpperCase() : x.code;
  if (name !== x.name || code !== x.code || (typeof b.sub === "string" && b.sub !== x.sub)) return bad("ชื่อ รหัส และหมวดย่อยใช้ร่วมทุกสาขา แก้ได้เฉพาะผู้บริหาร · ผู้จัดการสาขาและแคชเชียร์แก้ได้เฉพาะราคาของสาขา");
  const rates = readRates(b.rates);
  if (typeof rates === "string") return bad(rates);
  const N = x.rates.length, tail = rates.slice(N);
  const tailOk = !tail.length || (tail.length === 1 && weekOnly(x) && tail[0].unit === "สัปดาห์" && !tail[0].label);
  if (rates.length < N || !tailOk || rates.slice(0, N).some((r, i) => r.from !== i || !sameRate(r, x.rates[i]))) return bad("เพิ่ม ลบ หรือเปลี่ยนหน่วยราคาได้เฉพาะผู้บริหาร · ผู้จัดการสาขาและแคชเชียร์แก้ได้เฉพาะราคา");
  const cur = merge(x, (await branchRates(branch)).get(id)).rates;
  const changes: string[] = [];
  if (cur.length > rates.length) changes.push(`เลิกตั้งราคารายสัปดาห์ของสาขา ${money(cur[N].price)} · ใช้รายวัน × 7`);
  const next: Rate[] = rates.map((r, i) => {
    const was = cur[i];
    if (!was) { changes.push(`ตั้งราคารายสัปดาห์ของสาขา ${money(r.price)}`); return { unit: r.unit, price: r.price, ...(r.room !== undefined ? { room: r.room } : {}) }; }
    const room = x.cat === "RM" ? r.room : was.room;
    if ((was.room ?? null) !== (room ?? null)) changes.push(`ค่าห้อง (มี VAT) ของราคา${rateName(r)} ${was.room !== undefined ? money(was.room) : "ค่าเริ่มต้น"} → ${room !== undefined ? money(room) : "ค่าเริ่มต้น"}`);
    const base = { unit: was.unit, ...(was.label ? { label: was.label } : {}), ...(room !== undefined ? { room } : {}) };
    if (r.price === was.price) return { ...base, price: was.price, ...(was.next ? { next: was.next } : {}) };
    if (when) { changes.push(`ราคา${rateName(r)} ${money(was.price)} → ${money(r.price)} มีผล ${thDate(when)}`); return { ...base, price: was.price, next: { price: r.price, from: when } }; }
    changes.push(`ราคา${rateName(r)} ${money(was.price)} → ${money(r.price)}`);
    return { ...base, price: r.price };
  });
  if (!changes.length) return bad("ยังไม่ได้แก้อะไร");
  if (!reason) return bad("กรุณาใส่เหตุผลที่แก้");
  const by = who(me);
  const plain = await writeBranch(x, branch, next, by);
  await log([{ item: x, action: "แก้ราคาสาขา", detail: `สาขา ${branch}: ${changes.join(" · ")}${plain ? " (ตรงกับราคากลาง ใช้ราคากลาง)" : ""}`, reason, by }]);
  return { item: merge(x, plain ? undefined : { rates: next, active: null }), summary: `สาขา ${branch} · ${x.code} ${x.name} · ${changes.join(" · ")}` };
}

async function save(me: SessionUser, b: Record<string, unknown>) {
  // แก้รายการเดิมในขอบเขตสาขา = ราคาของสาขา · เพิ่มรายการใหม่ = รายการกลาง (ทุกสาขาเห็น)
  const branch = scopeOf(me, b.branch);
  if (branch && typeof b.id === "string" && b.id) {
    const it = await one(b.id);
    if (!it) return bad("ไม่พบรายการ", 404);
    if (it.branch && it.branch !== branch) return bad("รายการนี้เป็นของสาขาอื่น");
    if (!it.branch) return saveBranch(me, b, branch);
  }
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
  const cat = b.cat, code = typeof b.code === "string" ? b.code.trim().toUpperCase() : "";
  const sub = typeof b.sub === "string" ? b.sub : "";
  const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 300) : "";
  const when = typeof b.when === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.when) && b.when > today() ? b.when : "";
  if (!isCat(cat)) return bad("กรุณาเลือกหมวด");
  // หมวดย่อยต้องมีในตาราง (ใช้อยู่ · หรือเป็นหมวดย่อยเดิมของรายการที่แก้)
  const subRows = (await loadSubs()).filter((s) => s.cat === cat);
  const curSub = typeof b.id === "string" ? (await one(b.id))?.sub : undefined;
  if (!subRows.some((s) => s.name === sub && (s.active || s.name === curSub))) return bad("กรุณาเลือกหมวดย่อย");
  if (name.length < 2 || name.length > 200) return bad("กรุณาใส่ชื่อรายการ (2–200 ตัวอักษร)");
  const rates = readRates(b.rates);
  if (typeof rates === "string") return bad(rates);
  const items = sortItems(await all());
  const id = typeof b.id === "string" ? b.id : "";
  const prob = codeProblem(items, code, cat, id || undefined);
  if (prob) return bad(prob);
  const by = who(me);

  if (!id) {
    // เพิ่มจากราคาของสาขา = รายการเฉพาะสาขานั้น · จากราคากลาง = ทุกสาขา
    const own = scopeOf(me, b.branch) || null;
    const x: Row = { id: crypto.randomUUID(), code, cat, sub, name, rates: rates.map(({ from: _f, ...r }) => r), old: [], active: true, branch: own };
    await sql(`INSERT INTO price_items (id, code, cat, sub, name, rates, updated_by, branch_name) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`, [x.id, code, cat, sub, name, JSON.stringify(x.rates), by, own]);
    await log([{ item: x, action: "เพิ่มรายการ", detail: `${own ? `เฉพาะสาขา ${own} · ` : ""}${x.rates.map((r, i) => `${rateCode(x, i)} ${money(r.price)}/${rateName(r)}`).join(" · ")}`, reason, by }]);
    return { item: x, summary: `เพิ่ม ${code} ${name}${own ? ` (เฉพาะสาขา ${own})` : ""}` };
  }

  const old = items.find((x) => x.id === id);
  if (!old) return bad("ไม่พบรายการ", 404);
  if (old.cat !== cat) return bad("เปลี่ยนหมวดหลักไม่ได้ · ให้เพิ่มเป็นรายการใหม่แล้วปิดใช้รายการเดิม");
  const changes: string[] = [];
  if (old.code !== code) changes.push(`รหัส ${old.code} → ${code}`);
  if (old.name !== name) changes.push(`ชื่อ "${old.name}" → "${name}"`);
  if (old.sub !== sub) changes.push(`หมวดย่อย ${old.sub} → ${sub}`);
  const kept = new Set<number>();
  const next: Rate[] = rates.map((r) => {
    const was = r.from !== undefined ? old.rates[r.from] : undefined;
    if (!was) { changes.push(`เพิ่มราคา ${money(r.price)}/${rateName(r)}`); return { unit: r.unit, price: r.price, ...(r.label ? { label: r.label } : {}), ...(r.room !== undefined ? { room: r.room } : {}) }; }
    kept.add(r.from!);
    if (rateName(was) !== rateName(r)) changes.push(`หน่วย ${rateName(was)} → ${rateName(r)}`);
    if ((was.room ?? null) !== (r.room ?? null)) changes.push(`ค่าห้อง (มี VAT) ของราคา${rateName(r)} ${was.room !== undefined ? money(was.room) : "ค่าเริ่มต้น"} → ${r.room !== undefined ? money(r.room) : "ค่าเริ่มต้น"}`);
    const base = { unit: r.unit, ...(r.label ? { label: r.label } : {}), ...(r.room !== undefined ? { room: r.room } : {}) };
    if (r.price === was.price) return { ...base, price: was.price, ...(was.next ? { next: was.next } : {}) };
    if (when) { changes.push(`ราคา${rateName(r)} ${money(was.price)} → ${money(r.price)} มีผล ${thDate(when)}`); return { ...base, price: was.price, next: { price: r.price, from: when } }; }
    changes.push(`ราคา${rateName(r)} ${money(was.price)} → ${money(r.price)}`);
    return { ...base, price: r.price };
  });
  old.rates.forEach((r, i) => { if (!kept.has(i)) changes.push(`ลบราคา ${money(r.price)}/${rateName(r)}`); });
  if (!changes.length) return bad("ยังไม่ได้แก้อะไร");
  if (!reason) return bad("กรุณาใส่เหตุผลที่แก้");
  // เปลี่ยนรหัส: เก็บรหัสเดิมไว้ค้นหา · เปลี่ยนกลับไปใช้รหัสเดิมของตัวเอง = เอาออกจากรายการรหัสเดิม
  const oldCodes = old.code !== code ? [...new Set([...(old.old ?? []), old.code])].filter((c) => c !== code) : old.old ?? [];
  const x: Row = { ...old, code, sub, name, rates: next, old: oldCodes };
  await write(x, by);
  await log([{ item: x, action: "แก้ไข", detail: changes.join(" · "), reason, by }]);
  return { item: x, summary: `${code} ${name} · ${changes.join(" · ")}` };
}

async function importRows(me: SessionUser, b: Record<string, unknown>) {
  const rows = Array.isArray(b.rows) ? (b.rows as Record<string, unknown>[]).slice(0, 2000) : [];
  if (!rows.length) return bad("ไม่พบแถวข้อมูลในไฟล์");
  const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 300) : "";
  // บัญชีสาขา: นำเข้าเฉพาะราคาของสาขา (สถานะปิด/เปิดใช้ไม่เปลี่ยน)
  const branch = scopeOf(me, b.branch);
  const base = await all();
  const ov = branch ? await branchRates(branch) : null;
  const items = sortItems(ov ? base.filter((x) => !x.branch || x.branch === branch).map((x) => (x.branch ? x : merge(x, ov.get(x.id!)))) : base);
  const flat = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  type Plan = { row: number; code: string; name: string; change?: string; skip?: string };
  const plan: Plan[] = [];
  const touched = new Map<string, { x: Row; changes: string[] }>();
  rows.forEach((r, k) => {
    const full = String(r.code ?? "").trim().toUpperCase(), nm = String(r.name ?? "").trim();
    const p: Plan = { row: k + 2, code: full, name: nm };
    plan.push(p);
    const m = full.match(/^([A-Z]{2}-\d{2})-([A-Z]\w{0,2})$/);
    const x = m && items.find((i) => i.code === m[1]);
    if (!x) { p.skip = full ? "ไม่พบรหัสนี้ในใบราคา" : "ไม่มีรหัส"; return; }
    p.name = x.name;
    // ชื่อที่อ่านไม่ออก (ไฟล์ไม่ใช่ UTF-8) ไม่ใช้ตรวจ
    if (nm && !nm.includes("�") && flat(nm) !== flat(x.name)) { p.skip = "ชื่อไม่ตรงกับรหัส"; return; }
    const t = touched.get(x.id!) ?? { x: { ...x, rates: x.rates.map((y) => ({ ...y })) }, changes: [] };
    const i = t.x.rates.findIndex((_, j) => rateCode(t.x, j) === full);
    if (i < 0) { p.skip = "ไม่พบราคานี้ในรายการ"; return; }
    const out: string[] = [];
    const price = r.price === undefined || r.price === "" ? NaN : Number(String(r.price).replace(/,/g, ""));
    const rate = t.x.rates[i];
    if (Number.isFinite(price) && price >= 0 && price !== rate.price) {
      out.push(`ราคา ${money(rate.price)} → ${money(price)}`);
      t.x.rates[i] = { unit: rate.unit, price, ...(rate.label ? { label: rate.label } : {}) };
    }
    const st = String(r.status ?? "").trim();
    const want = branch ? null : st === "ปิดใช้" ? false : st === "ใช้อยู่" ? true : null;
    if (want !== null && want !== (t.x.active !== false)) { out.push(want ? "เปิดใช้" : "ปิดใช้"); t.x.active = want; }
    if (!out.length) { p.change = "ไม่เปลี่ยน"; return; }
    p.change = out.join(" · ");
    t.changes.push(`${full} ${out.join(" · ")}`);
    touched.set(x.id!, t);
  });
  const changed = [...touched.values()].filter((t) => t.changes.length);
  if (b.apply !== true) return { plan, count: changed.length };
  if (!changed.length) return bad("ไม่มีรายการที่ต้องเปลี่ยน");
  if (!reason) return bad("กรุณาใส่เหตุผลที่นำเข้า");
  const by = who(me);
  if (branch) {
    for (const t of changed) { const c = base.find((x) => x.id === t.x.id)!; if (c.branch === branch) { await write(t.x, by); continue; } await writeBranch(c, branch, t.x.rates.map(({ unit, price, label, room, next }) => ({ unit, price, ...(label ? { label } : {}), ...(room !== undefined ? { room } : {}), ...(next ? { next } : {}) })), by); }
    await log(changed.map((t) => ({ item: t.x, action: "นำเข้า CSV (ราคาสาขา)", detail: `สาขา ${branch}: ${t.changes.join(" · ")}`, reason, by })));
    return { plan, count: changed.length, summary: `สาขา ${branch} · นำเข้า CSV · เปลี่ยน ${changed.length} รายการ` };
  }
  for (const t of changed) await write(t.x, by);
  await log(changed.map((t) => ({ item: t.x, action: "นำเข้า CSV", detail: t.changes.join(" · "), reason, by })));
  return { plan, count: changed.length, summary: `นำเข้า CSV · เปลี่ยน ${changed.length} รายการ` };
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!canEdit(me)) return forbidden(`แก้ใบราคาได้เฉพาะ${EDIT_WHO}`);
  // บัญชีสาขาต้องผูกสาขา · ไม่มีสาขา = ห้ามแก้ (กันไปแก้ราคากลางโดยไม่ตั้งใจ)
  if (!seesAllBranches(me.role) && !me.branch) return forbidden("บัญชีนี้ยังไม่ได้ผูกสาขา · แก้ใบราคาไม่ได้");
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const by = who(me);
  try {
    let out: { summary?: string } & Record<string, unknown>;
    // รายการเฉพาะสาขาของสาขาที่ทำอยู่ = แก้ได้เหมือนราคากลาง · รายการของสาขาอื่น = ห้าม
    const target = typeof b.id === "string" && (b.op === "active" || b.op === "cancel_next" || b.op === "branch_reset") ? await one(b.id) : undefined;
    const scope = scopeOf(me, b.branch);
    if (target?.branch && target.branch !== scope && !centralOnly(me)) return bad("รายการนี้เป็นของสาขาอื่น");
    const ownItem = !!target?.branch && (target.branch === scope || centralOnly(me));
    if (b.op === "save") {
      const r = await save(me, b);
      if (r instanceof NextResponse) return r;
      out = r;
    } else if (!ownItem && (b.op === "branch_reset" || (b.op === "cancel_next" && scopeOf(me, b.branch)))) {
      // ราคาของสาขา: ยกเลิกราคาที่ตั้งล่วงหน้า / กลับไปใช้ราคากลาง
      const branch = scopeOf(me, b.branch);
      if (!branch) return bad("เลือกสาขาก่อน");
      const x = typeof b.id === "string" ? await one(b.id) : undefined;
      if (!x) return bad("ไม่พบรายการ", 404);
      const ov = (await branchRates(branch)).get(x.id!);
      if (!ov?.rates.length) return bad("สาขานี้ใช้ราคากลางอยู่แล้ว");
      if (b.op === "branch_reset") {
        // กลับไปใช้ราคากลาง (ปิด/เปิดใช้เฉพาะสาขาคงไว้)
        await writeBranch(x, branch, x.rates, by);
        await log([{ item: x, action: "แก้ราคาสาขา", detail: `สาขา ${branch}: กลับไปใช้ราคากลาง`, by }]);
        out = { item: x, summary: `สาขา ${branch} · ${x.code} กลับไปใช้ราคากลาง`, branch };
      } else {
        const cur = merge(x, ov).rates, r = cur[Number(b.i)];
        if (!r?.next) return bad("ราคานี้ไม่มีราคาที่ตั้งล่วงหน้า");
        const detail = `สาขา ${branch}: ยกเลิกราคาใหม่ ${rateName(r)} ${money(r.next.price)} ที่จะมีผล ${thDate(r.next.from)}`;
        await writeBranch(x, branch, cur.map((y, j) => (j === Number(b.i) ? { unit: y.unit, price: y.price, ...(y.label ? { label: y.label } : {}), ...(y.room !== undefined ? { room: y.room } : {}) } : y)), by);
        await log([{ item: x, action: "แก้ราคาสาขา", detail, by }]);
        out = { item: x, summary: `${x.code} · ${detail}`, branch };
      }
    } else if (!ownItem && b.op === "active" && scopeOf(me, b.branch)) {
      // ปิด/เปิดใช้เฉพาะสาขา (สาขาอื่นไม่เปลี่ยน) · ตรงกับราคากลาง = ตามราคากลาง
      const branch = scopeOf(me, b.branch);
      const x = typeof b.id === "string" ? await one(b.id) : undefined;
      if (!x) return bad("ไม่พบรายการ", 404);
      const want = b.active === true;
      const cur = merge(x, (await branchRates(branch)).get(x.id!));
      if ((cur.active !== false) === want) return bad(want ? "รายการนี้ใช้อยู่แล้ว" : "รายการนี้ปิดใช้อยู่แล้ว");
      const own = want === (x.active !== false) ? null : want;
      await sql.transaction([
        sql(`INSERT INTO price_branch (item_id, branch_name, rates, active, updated_by) VALUES ($1, $2, '[]'::jsonb, $3, $4)
          ON CONFLICT (item_id, branch_name) DO UPDATE SET active = EXCLUDED.active, updated_by = EXCLUDED.updated_by, updated_at = now()`, [x.id, branch, own, by]),
        sql(`DELETE FROM price_branch WHERE item_id = $1 AND branch_name = $2 AND active IS NULL AND rates = '[]'::jsonb`, [x.id, branch]),
      ]);
      const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 300) : "";
      await log([{ item: x, action: want ? "เปิดใช้ (สาขา)" : "ปิดใช้ (สาขา)", detail: `สาขา ${branch}`, reason, by }]);
      out = { item: x, summary: `สาขา ${branch} · ${want ? "เปิดใช้" : "ปิดใช้"} ${x.code} ${x.name}`, branch };
    } else if (b.op === "cancel_next" || b.op === "active") {
      // ราคากลาง และปิด/เปิดใช้ทุกสาขา: เฉพาะผู้บริหาร
      if (!centralOnly(me) && !ownItem) return forbidden(b.op === "active" ? "ปิด/เปิดใช้ทุกสาขา ทำได้เฉพาะผู้บริหาร" : "ราคากลางแก้ได้เฉพาะผู้บริหาร");
      const x = typeof b.id === "string" ? await one(b.id) : undefined;
      if (!x) return bad("ไม่พบรายการ", 404);
      if (b.op === "cancel_next") {
        const r = x.rates[Number(b.i)];
        if (!r?.next) return bad("ราคานี้ไม่มีราคาที่ตั้งล่วงหน้า");
        const detail = `ยกเลิกราคาใหม่ ${rateName(r)} ${money(r.next.price)} ที่จะมีผล ${thDate(r.next.from)}`;
        x.rates = x.rates.map((y, j) => (j === Number(b.i) ? { unit: y.unit, price: y.price, ...(y.label ? { label: y.label } : {}) } : y));
        await write(x, by);
        await log([{ item: x, action: "แก้ไข", detail, by }]);
        out = { item: x, summary: `${x.code} · ${detail}` };
      } else {
        const active = b.active === true;
        if ((x.active !== false) === active) return bad(active ? "รายการนี้ใช้อยู่แล้ว" : "รายการนี้ปิดใช้อยู่แล้ว");
        const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 300) : "";
        x.active = active;
        await write(x, by);
        await log([{ item: x, action: active ? "เปิดใช้" : "ปิดใช้", reason, by }]);
        out = { item: x, summary: `${active ? "เปิดใช้" : "ปิดใช้"} ${x.code} ${x.name}` };
      }
    } else if (b.op === "sub_add" || b.op === "sub_edit") {
      if (!canSubs(me)) return forbidden("หมวดย่อยใช้ร่วมกันทุกสาขา · แก้ได้เฉพาะผู้จัดการสาขาและผู้บริหาร");
      const r = b.op === "sub_add" ? await subAdd(me, b) : await subEdit(me, b);
      if (r instanceof NextResponse) return r;
      out = r;
    } else if (b.op === "import") {
      const r = await importRows(me, b);
      if (r instanceof NextResponse) return r;
      out = r;
    } else return bad("คำสั่งไม่ถูกต้อง");
    if (out.summary) await audit(req, me, [{ area: "prices", action: "update", recordId: (out.item as Row | undefined)?.id ?? null, summary: out.summary, branch: scopeOf(me, b.branch) || "ส่วนกลาง" }]);
    return NextResponse.json(out);
  } catch (e) {
    if (noTable(e)) return bad(NO_TABLE, 503);
    if (noBranchTable(e)) return bad("ยังไม่ได้สร้างตารางราคาของสาขา · ให้ผู้ดูแลระบบรัน npm run db:setup ก่อน", 503);
    if (/duplicate key/.test(String((e as Error)?.message))) return bad("รหัสนี้ถูกใช้แล้ว · โหลดหน้าใหม่แล้วลองอีกครั้ง", 409);
    throw e;
  }
}
