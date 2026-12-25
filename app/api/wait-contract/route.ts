import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { can, canWait } from "@/lib/perms";
import type { SessionUser } from "@/lib/roles";
import { isPersonName, lookAlike, nameKey, SHEET_BRANCHES, sheetPeople } from "@/lib/rehabSheet";
import { addPeople, loadSheets } from "@/lib/rehabSheetServer";
import { waitContract, type WaitPerson } from "@/lib/rooms";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * เมนู "รอเปิดสัญญา" (25 ธ.ค. 2569): คนที่มีชื่อแล้วแต่ยังไม่มีสัญญา = สถานะรอเปิดสัญญาในทะเบียน + ชื่อใน Google Sheet ทีมฟื้นฟูที่ยังไม่มีในทะเบียน
 *  GET              รายการ · GET ?op=n = จำนวน (ตัวเลขที่เมนู)
 *  POST { op: "open", branch, key, newPerson? }    ชื่อจากชีตที่ยังไม่มีในทะเบียน: เพิ่มเป็นรอเปิดสัญญา แล้วส่งคนกลับไปให้ฟอร์มเปิดสัญญา · มีชื่อคล้าย = ต้องยืนยันว่าเป็นคนใหม่
 *  POST { op: "match", branch, key, residentId }   ชื่อคล้าย: เป็นคนเดียวกับคนในทะเบียน
 * ดูได้ = lib/perms canWait · กดเปิด/จับคู่ได้ = สิทธิ์สัญญาบริการ · ไม่แก้อะไรในชีต
 */
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const todayTh = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
type Row = { id: string; name: string; branch: string; age: string | null };

/** ผู้บริหาร = ทุกสาขา (null) · คนอื่น = สาขาตัวเอง */
const scope = (me: SessionUser) => (me.role === "Global Admin" ? null : me.branch || "-");

async function list(br: string | null): Promise<WaitPerson[]> {
  const today = todayTh();
  const [rows, sheets] = await Promise.all([
    sql(`SELECT r.id, r.full_name AS name, nullif(trim(r.room), '-') AS room, r.branch_name AS branch, r.age::text AS age,
        (SELECT count(*)::int FROM clinical_notes n WHERE n.resident_id = r.id AND n.kind = 'physio') AS done
      FROM residents r WHERE r.status LIKE 'รอเปิดสัญญา%' AND ($1::text IS NULL OR r.branch_name = $1) ORDER BY r.branch_name, r.room, r.full_name`, [br]) as unknown as Promise<(Row & { room: string | null; done: number })[]>,
    br && !SHEET_BRANCHES.includes(br) ? Promise.resolve([]) : loadSheets(br, plus(today, -7)),
  ]);
  const out = new Map<string, WaitPerson>(rows.map((r) => [r.id, { ...r, state: "wait" as const }]));
  const fresh: WaitPerson[] = [];
  for (const s of sheets) for (const p of sheetPeople(s.days, s.names, s.residents, new Set(), today)) {
    const had = out.get(p.id);
    if (had) { had.no = p.no; had.total = p.total; }
    else if (p.state === "new" || p.state === "near") fresh.push({ id: p.id, name: p.name, room: p.room, branch: s.branch, age: null, done: 0, no: p.no, total: p.total, state: p.state,
      ...(p.state === "near" ? { near: lookAlike({ name: p.name, room: p.room ?? "" }, s.residents).slice(0, 4).map((r) => ({ id: r.id, name: r.name, room: r.room })) } : {}) });
  }
  return [...out.values(), ...fresh].sort((a, b) => a.branch.localeCompare(b.branch, "th") || (a.room ?? "~").localeCompare(b.room ?? "~", "th", { numeric: true }) || a.name.localeCompare(b.name, "th"));
}

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!canWait(me)) return forbidden("บัญชีนี้ไม่มีสิทธิ์ดูรายการรอเปิดสัญญา");
  const items = await list(scope(me));
  return NextResponse.json(req.nextUrl.searchParams.get("op") === "n" ? { n: items.length } : { items });
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  if (!can(me, "contracts")) return forbidden("บัญชีนี้ไม่มีสิทธิ์เปิดสัญญา");
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const branch = me.role === "Global Admin" ? str(b.branch, 80) : me.branch, key = str(b.key, 160);
  if (!SHEET_BRANCHES.includes(branch) || !key) return bad("ไม่พบรายการนี้");
  try {
    const [st] = await loadSheets(branch, plus(todayTh(), -7));
    // ชื่อและห้องใช้จากชีตจริง ไม่ใช้ค่าที่ส่งมา · นัดล่าสุดก่อน
    const a = st?.days.flatMap((d) => d.appts).reverse().find((x) => nameKey(x.name) === key);
    if (!st || !a || !isPersonName(a.name)) return bad("ชื่อนี้ไม่อยู่ในตารางแล้ว · โหลดหน้านี้ใหม่", 409);
    const one = async (id: string) => ((await sql(`SELECT id, full_name AS name, branch_name AS branch, age::text AS age, coalesce(status, '') AS status FROM residents WHERE id = $1 AND branch_name = $2`, [id, branch])) as (Row & { status: string })[])[0];
    const reply = (r: Row & { status: string }) => NextResponse.json({ ok: true, resident: { id: r.id, name: r.name, branch: r.branch, age: r.age }, wait: waitContract(r.status) });
    const pinned = st.names.resident[key];

    if (b.op === "match") {
      const id = str(b.residentId, 80), r = id ? await one(id) : undefined;
      if (!r || r.status.startsWith("ย้ายออก")) return bad("ไม่พบผู้รับบริการในสาขานี้", 404);
      if (pinned && pinned !== id) return bad("มีคนจับคู่ชื่อนี้กับคนอื่นไปแล้ว · โหลดหน้านี้ใหม่", 409);
      if (!pinned) {
        await sql`INSERT INTO rehab_sheet_names (branch, kind, name, ref, made_by) VALUES (${branch}, 'resident', ${key}, ${id}, ${me.name}) ON CONFLICT (branch, kind, name) DO NOTHING`;
        await audit(req, me, [{ area: "physio", action: "update", recordId: id, branch, summary: `จับคู่ชื่อใน Google Sheet ทีมฟื้นฟู ${a.name} = ${r.name}` }]);
      }
      return reply(r);
    }
    if (b.op === "open") {
      // มีชื่อนี้ในทะเบียนแล้ว (มีคนเพิ่มไปก่อน หรือเคยพักแล้วย้ายออก) = ใช้คนเดิม ไม่สร้างซ้ำ
      const same = (await sql(`SELECT id, full_name AS name FROM residents WHERE branch_name = $1`, [branch])) as { id: string; name: string }[];
      const had = pinned ? await one(pinned) : undefined, hit = same.filter((r) => nameKey(r.name) === key);
      if (had) return reply(had);
      if (hit.length > 1) return bad("มีชื่อนี้ในทะเบียนมากกว่า 1 คน · ตรวจที่หน้าผู้รับบริการก่อน", 409);
      if (hit.length) return reply((await one(hit[0].id))!);
      if (b.newPerson !== true && lookAlike(a, st.residents).length) return bad("มีชื่อคล้ายกันในทะเบียน · เลือกก่อนว่าเป็นคนเดียวกันหรือไม่", 409);
      const name = a.name.trim().replace(/\s+/g, " "), put = await addPeople(branch, [{ key, name, room: a.room }], me.name);
      if (put.length) await audit(req, me, [{ area: "residents", action: "create", recordId: `sheet:${branch}`, branch, summary: `เพิ่มผู้รับบริการรอเปิดสัญญาจาก Google Sheet · ${name}` }]);
      const [r] = (await sql(`SELECT id FROM residents WHERE branch_name = $1 AND regexp_replace(trim(full_name), '\\s+', ' ', 'g') = $2`, [branch, name])) as { id: string }[];
      const got = r && (await one(r.id));
      return got ? reply(got) : bad("เพิ่มชื่อไม่สำเร็จ · ลองใหม่", 409);
    }
    return bad("ไม่รู้จักคำสั่งนี้");
  } catch (e) {
    console.error("[wait-contract]", e);
    return bad("บันทึกไม่สำเร็จ", 500);
  }
}
