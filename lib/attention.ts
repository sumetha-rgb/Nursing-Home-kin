// ใช้ฝั่ง server เท่านั้น: เรื่องที่ต้องจัดการ ณ ตอนนี้ · ชุดเดียวกันทั้งการ์ด "สิ่งที่ต้องทำวันนี้" (หน้าแรก)
// และแถบ "ต้องจัดการ" (ภาพรวมและรายงาน) ตัวเลขจึงตรงกันทุกที่ · ส่งเฉพาะเรื่องที่บัญชีนี้มีสิทธิ์ · br ว่าง = ทุกสาขา
import { sql } from "@/lib/db";
import { can } from "@/lib/perms";
import { STAFF_SIGNUP_ROLES, type SessionUser } from "@/lib/roles";
import { fromDb, selectExpr, specFor } from "@/lib/schema";
import type { Invoice } from "@/lib/billing";
import { bkkToday, cycleDue, nextCycle } from "@/lib/servicePeriod";
import { vitalDueSummary } from "@/lib/vitalDue";
import { INTAKE_SINCE } from "@/lib/vitalPlan";
import { NUR_DONE_SQL } from "@/lib/clinic";
import { SHIFT_DAY_MIN_SQL, SHIFT_NIGHT_MIN_SQL } from "@/lib/shiftsServer";

/**
 * สัญญารายเดือนที่ครบรอบบิลแล้วหรือจะครบภายใน 7 วัน แต่ยังไม่มีใบของรอบนั้น
 *  รอบบิลนับตามวันเริ่มสัญญาและเดือนที่ชำระล่วงหน้าแล้ว (ตัวเดียวกับหน้าใบแจ้งหนี้ · lib/servicePeriod nextCycle)
 */
async function cyclesDue(br: string | null) {
  const spec = specFor("contracts")!;
  const raw = (await sql(`SELECT ${spec.cols.map(selectExpr).join(", ")} FROM contracts WHERE status = 'ใช้งานอยู่' ${br ? "AND branch_name = $1" : ""} ORDER BY contract_no`, br ? [br] : [])) as Record<string, unknown>[];
  const rows = raw.map((r) => spec.cols.map((c) => String(fromDb(c.t, r[c.col], "rows") ?? "")));
  if (!rows.length) return [];
  const inv = (await sql(`SELECT doc_date::text AS date, category AS kind, contract_no AS contract, items_json AS items, note, status
      FROM invoices WHERE contract_no = ANY($1) AND status <> 'ยกเลิก' AND category IN ('มัดจำ / แรกเข้า', 'ค่าบริการรายเดือน')`, [rows.map((r) => r[0])])) as unknown as Invoice[];
  const today = bkkToday();
  return rows.map((c) => ({ no: c[0], name: c[2], due: nextCycle(c, inv.filter((x) => x.contract === c[0])) }))
    .filter((x): x is { no: string; name: string; due: string } => cycleDue(x.due, today))
    .sort((a, b) => a.due.localeCompare(b.due));
}

/**
 * ผลลัพธ์ใช้ร่วมกันต่อ (สาขา + ชุดสิทธิ์) 30 วินาที · คนในสาขาเดียวกันที่สิทธิ์เหมือนกันเห็นชุดเดียวกันอยู่แล้ว
 *  เก็บเป็น Promise จึงรวมคำขอที่มาพร้อมกันให้คำนวณครั้งเดียว (เช่น ช่วงเปลี่ยนกะที่เปิดแอปพร้อมกัน)
 *  แคชอยู่ในหน่วยความจำของเซิร์ฟเวอร์แต่ละตัว · ข้อมูลช้ากว่าความจริงได้ไม่เกิน 30 วินาที (หน้าจอดึงใหม่ทุก 1 นาทีอยู่แล้ว)
 */
const SHARE_MS = 30_000;
const shared = new Map<string, { at: number; p: Promise<Record<string, unknown>> }>();
export function attention(me: SessionUser, br: string | null) {
  const flags = [can(me, "tasks") || can(me, "tasks.review"), can(me, "health_logs") || can(me, "residents"), can(me, "billing"), can(me, "contracts") || can(me, "billing"),
    can(me, "residents") || can(me, "app.pharmacy"), can(me, "rooms"), can(me, "roster"), can(me, "physio.assign"), can(me, "staff"), can(me, "feedbacks"), can(me, "staff.approve") && !!br];
  const key = `${br ?? "*"}|${flags.map(Number).join("")}`, now = Date.now(), hit = shared.get(key);
  if (hit && now - hit.at < SHARE_MS) return hit.p;
  const p = compute(flags, br);
  shared.set(key, { at: now, p });
  p.catch(() => shared.delete(key)); // ผิดพลาด = ไม่เก็บไว้ คำขอถัดไปคำนวณใหม่
  if (shared.size > 200) for (const [k, v] of shared) if (now - v.at >= SHARE_MS) shared.delete(k);
  return p;
}

/** คำนวณทุกเรื่องพร้อมกัน (เดิมถามฐานข้อมูลทีละเรื่องต่อกัน 18 ครั้ง) */
async function compute([tasks, health, billing, contracts, stock, rooms, roster, physio, staff, feedbacks, approve]: boolean[], br: string | null) {
  const p = br ? [br] : [];
  const w = (col: string) => (br ? `AND ${col} = $1` : "");
  const TODAY = "(now() AT TIME ZONE 'Asia/Bangkok')::date";
  const out: Record<string, unknown> = {};
  const jobs: Promise<unknown>[] = [];
  const job = <T,>(f: () => Promise<T>, set: (v: T) => void) => jobs.push(f().then(set));
  const q = (text: string) => sql(text, p) as Promise<Record<string, unknown>[]>;
  const n = (rows: Record<string, unknown>[]) => (rows[0]?.n as number) ?? 0;
  if (tasks) {
    job(() => q(`SELECT shift, count(*)::int AS n FROM daily_tasks WHERE work_date = ${TODAY} AND status = 'เสร็จแล้ว' ${w("branch_name")} GROUP BY shift`), (v) => { out.review = v; });
    // งานวันนี้ที่เลยเวลาเกิน 30 นาทีแล้วยังไม่ส่ง (งานกะดึกก่อนเวลาเริ่มกะเช้าของสาขา เช่น 07:00 เป็นเวลาของเช้าวันถัดไป · lib/shifts) · เกณฑ์เดียวกับหน้ามอบหมายงาน
    // ความคืบหน้างานดูแลวันนี้ แยกสาขาและกะ (หน้างานวันนี้): ทั้งหมด · ส่งแล้ว · ถึงเวลาแล้ว (เวลาเริ่มผ่านไปแล้ว · ไม่มีเวลา = ถึงแล้ว) · ส่งแล้วในงานที่ถึงเวลา
    const DUE = `(scheduled_time IS NULL OR work_date + scheduled_time + (CASE WHEN shift = 'กะดึก' AND scheduled_time < (time '00:00' + make_interval(mins => ${SHIFT_DAY_MIN_SQL("daily_tasks.branch_name")})) THEN interval '1 day' ELSE interval '0' END) <= (now() AT TIME ZONE 'Asia/Bangkok'))`;
    job(() => q(`SELECT coalesce(branch_name, '') AS branch, coalesce(shift, '') AS shift, count(*)::int AS total, count(*) FILTER (WHERE status <> 'รอทำ')::int AS done,
        count(*) FILTER (WHERE ${DUE})::int AS due, count(*) FILTER (WHERE status <> 'รอทำ' AND ${DUE})::int AS "dueDone"
      FROM daily_tasks WHERE work_date = ${TODAY} ${w("branch_name")} GROUP BY 1, 2`).catch(() => undefined), (v) => { if (v) out.taskDay = v; });
    job(() => q(`SELECT task_name AS task, resident_name AS name, branch_name AS branch FROM daily_tasks
        WHERE work_date = ${TODAY} AND status = 'รอทำ' AND scheduled_time IS NOT NULL ${w("branch_name")}
          -- มีเวลาสิ้นสุด (ช่วงเวลาทำ เช่น 07:00–08:00) = เลยเวลาเมื่อเลยเวลาสิ้นสุด · ไม่มี = เวลาเริ่ม + 30 นาที
          AND work_date + coalesce(end_time, scheduled_time) + (CASE WHEN end_time IS NULL THEN interval '30 minutes' ELSE interval '0' END)
              + (CASE WHEN shift = 'กะดึก' AND coalesce(end_time, scheduled_time) < (time '00:00' + make_interval(mins => ${SHIFT_DAY_MIN_SQL("daily_tasks.branch_name")})) THEN interval '1 day' ELSE interval '0' END)
            < (now() AT TIME ZONE 'Asia/Bangkok')
        ORDER BY scheduled_time LIMIT 100`), (v) => { out.late = v; });
  }
  if (health) {
    // ค่าสัญญาณชีพผิดปกติที่ยังไม่มีพยาบาลกดรับทราบ (นานสุดกี่นาที)
    job(() => q(`SELECT count(*)::int AS n, coalesce(max(extract(epoch FROM now() - created_at) / 60), 0)::int AS oldest
        FROM care_alerts WHERE status = 'open' ${w("branch_name")}`), (v) => { out.alerts = v[0]; });
    // ผู้บริหาร: แยกสาขา (การ์ดสาขาในหน้างานวันนี้)
    if (!br) job(() => q(`SELECT branch_name AS branch, count(*)::int AS n FROM care_alerts WHERE status = 'open' GROUP BY 1`), (v) => { out.alertsBy = v; });
  }
  if (health) {
    // คนที่ถึงรอบวัดสัญญาณชีพตอนนี้ (ตามรอบที่ตั้งให้แต่ละคน · lib/vitalDue)
    job(() => vitalDueSummary(br).catch(() => undefined), (v) => { if (v) out.vitalDue = v; });
    // รอแรกรับและตั้งรอบการวัด: เข้าอยู่แล้ว (เข้าทะเบียนตั้งแต่วันที่เปิดใช้) แต่ยังไม่มีแบบประเมินแรกรับ · late = เกิน 1 วัน
    job(() => sql(`SELECT r.full_name AS name, ((now() AT TIME ZONE 'Asia/Bangkok')::date - (r.created_at AT TIME ZONE 'Asia/Bangkok')::date)::int AS days
        FROM residents r WHERE coalesce(r.status, '') LIKE 'เข้าอยู่%' AND r.created_at >= ($${p.length + 1}::date::timestamp AT TIME ZONE 'Asia/Bangkok')
          AND NOT EXISTS (SELECT 1 FROM resident_admissions a WHERE a.resident_id = r.id AND ${NUR_DONE_SQL}) ${w("r.branch_name")} ORDER BY r.created_at`, [...p, INTAKE_SINCE]).catch(() => undefined),
      (v) => { if (v) { const xs = v as { name: string; days: number }[]; out.intake = { n: xs.length, late: xs.filter((x) => x.days >= 1).length, names: xs.map((x) => x.name) }; } });
  }
  if (feedbacks) {
    // เรื่องร้องเรียนจากญาติที่ยังไม่ได้แก้ไข (เสียงจากครอบครัว)
    job(() => q(`SELECT count(*)::int AS n, coalesce(max(extract(epoch FROM now() - reported_at) / 86400), 0)::int AS days FROM complaints
        WHERE coalesce(status, '') <> 'แก้ไขแล้ว' ${w("branch_name")}`).catch(() => undefined), (v) => { if (v) out.complaints = v[0]; });
  }
  if (billing) {
    job(() => q(`SELECT count(*)::int AS n, coalesce(sum(net - coalesce(paid_total, 0)), 0)::float AS sum, to_char(min(doc_date), 'YYYY-MM-DD') AS oldest
      FROM invoices WHERE status IN ('ค้างชำระ', 'ชำระบางส่วน') ${w("branch_name")}`), (v) => { out.bills = v[0]; });
    if (!br) job(() => q(`SELECT branch_name AS branch, count(*)::int AS n, coalesce(sum(net - coalesce(paid_total, 0)), 0)::float AS sum
      FROM invoices WHERE status IN ('ค้างชำระ', 'ชำระบางส่วน') GROUP BY 1`), (v) => { out.billsBy = v; });
    job(() => q(`SELECT count(*)::int AS n, coalesce(sum(net - coalesce(paid_total, 0)), 0)::float AS sum
      FROM invoices WHERE status IN ('ค้างชำระ', 'ชำระบางส่วน') AND doc_date < ${TODAY} - 60 ${w("branch_name")}`), (v) => { out.debt60 = v[0]; });
    job(() => q(`SELECT count(*)::int AS n FROM clinical_notes WHERE kind = 'physio' AND data->>'nocourse' = 'true' AND invoice_id IS NULL ${w("branch_name")}`), (v) => { out.physio = n(v); });
    job(() => q(`SELECT count(*)::int AS n FROM invoices WHERE status = 'รอตรวจสอบยอด' ${w("branch_name")}`), (v) => { out.drafts = n(v); });
    job(() => q(`SELECT count(*)::int AS n FROM physio_courses WHERE coalesce(price, 0) > 0 AND invoice_id IS NULL ${w("branch_name")}`), (v) => { out.courses = n(v); });
    // ครบรอบบิล (ตามวันเริ่มสัญญา) แล้วหรือภายใน 7 วัน ยังไม่ออกใบของรอบนั้น
    job(() => cyclesDue(br), (v) => { out.monthDue = v; });
  }
  if (health) {
    // เหตุการณ์ไม่พึงประสงค์ที่หัวหน้ายังไม่รับทราบ (30 วันล่าสุด) · ตารางยังไม่ถูกสร้าง = ไม่แสดง
    job(() => q(`SELECT resident_name AS name, branch_name AS branch, kind, severity, floor(extract(epoch FROM now() - created_at) / 60)::int AS mins FROM incidents
        WHERE ack_by IS NULL AND created_at > now() - interval '30 days' ${w("branch_name")} ORDER BY created_at LIMIT 30`).catch(() => undefined), (v) => { if (v) out.incidents = v; });
  }
  if (contracts) {
    // ใบเสนอราคาถึงวันนัดโทรติดตาม (ยังไม่เปิดสัญญา และยังไม่หมดอายุ)
    job(() => q(`SELECT coalesce(doc_no, '') AS no, resident_name AS name, follow_up::text AS due FROM care_assessments
        WHERE follow_up IS NOT NULL AND follow_up <= ${TODAY} AND coalesce(contract_no, '') IN ('', '-')
          AND (quote_date IS NULL OR quote_date + coalesce(valid_days, 30) >= ${TODAY}) ${w("branch_name")}
        ORDER BY follow_up LIMIT 30`), (v) => { out.quoteCall = v; });
    job(() => q(`SELECT c.contract_no AS no, c.resident_name AS name,
        EXISTS (SELECT 1 FROM invoices i WHERE i.contract_no = c.contract_no AND i.status <> 'ยกเลิก') AS billed
      FROM contracts c WHERE c.status = 'รอชำระเงินมัดจำ' ${w("c.branch_name")} ORDER BY c.created_at LIMIT 20`), (v) => { out.deposit = v; });
    // มีชื่อในทะเบียนแล้วแต่ยังไม่ได้เปิดสัญญา (เพิ่มจากตารางทีมฟื้นฟู · เมนูรอเปิดสัญญา)
    job(() => q(`SELECT full_name AS name FROM residents WHERE status LIKE 'รอเปิดสัญญา%' ${w("branch_name")} ORDER BY room, full_name LIMIT 200`), (v) => { out.waitContract = v; });
  }
  if (stock) {
    // เกณฑ์เดียวกับแอปจัดยา: เหลือไม่พอ 2 วัน (ยาขวด/ยาทาเหลือ 1) · ไม่นับยาที่งดหรือผู้ที่ย้ายออกแล้ว
    job(() => Promise.all([
      q(`SELECT count(*)::int AS n FROM resident_medications m WHERE NOT m.on_hold
        AND coalesce(m.stock, 0) <= CASE WHEN m.is_bulk THEN 1 WHEN m.meal_plan IS NOT NULL THEN (SELECT sum((value->>'dose')::numeric) FROM jsonb_each(m.meal_plan)) * 2 ELSE coalesce(m.dose, 0) * cardinality(m.meals) * 2 END
        AND NOT EXISTS (SELECT 1 FROM residents r WHERE r.full_name = m.resident_name AND r.branch_name = m.branch_name AND r.status LIKE 'ย้ายออก%') ${w("m.branch_name")}`),
      q(`SELECT count(*)::int AS n FROM supply_items WHERE stock <= 5 ${w("branch_name")}`),
      q(`SELECT count(*)::int AS n FROM (SELECT 1 FROM stock_lots l JOIN stock_drugs d ON d.id = l.drug_id WHERE true ${w("l.branch_name")}
        GROUP BY d.id, d.min_qty, l.branch_name HAVING sum(l.qty) <= d.min_qty OR min(l.expiry) FILTER (WHERE l.qty > 0) <= ${TODAY} + 60) x`),
    ]), ([m, sp, ce]) => { out.stock = { meds: n(m), supplies: n(sp), central: n(ce) }; });
  }
  if (rooms) {
    // ผู้รับบริการที่ยังพักอยู่ (ไม่ใช่ย้ายออก) แต่ยังไม่ได้ระบุห้อง · เกณฑ์เดียวกับทะเบียนผู้รับบริการ
    //  ไม่นับคนที่จองห้องไว้แล้ว (สัญญารอชำระมัดจำที่เลือกห้องแล้ว) เพราะอยู่ในเรื่อง "รอชำระมัดจำ"
    job(() => q(`SELECT r.full_name AS name FROM residents r WHERE coalesce(r.status, '') NOT LIKE 'ย้ายออก%' AND coalesce(r.status, '') !~ '^(รอเปิดสัญญา|OPD)' AND (r.room IS NULL OR trim(r.room) IN ('', '-')) ${w("r.branch_name")}
        AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.resident_name = r.full_name AND c.branch_name = r.branch_name AND c.status = 'รอชำระเงินมัดจำ' AND coalesce(trim(c.room), '') NOT IN ('', '-'))
      ORDER BY r.full_name LIMIT 100`), (v) => { out.noRoom = v; });
  }
  if (roster) {
    // เวรวันนี้ที่เลยเวลาเข้างาน + ผ่อนผัน 15 นาทีแล้วยังไม่เช็คชื่อ (เกณฑ์เดียวกับ KPI)
    // ใครอยู่เวรวันนี้ (หน้างานวันนี้): started = ถึงเวลาเข้างานแล้ว · in = เช็คชื่อแล้ว · late = สายกี่นาที
    job(() => q(`SELECT s.staff_name AS name, s.shift, s.branch_name AS branch,
        (now() AT TIME ZONE 'Asia/Bangkok')::time >= (time '00:00' + make_interval(mins => CASE WHEN s.shift = 'ดึก' THEN ${SHIFT_NIGHT_MIN_SQL("s.branch_name")} ELSE ${SHIFT_DAY_MIN_SQL("s.branch_name")} END)) AS started,
        a.at IS NOT NULL AS "in", a.late_min AS late
      FROM staff_shifts s LEFT JOIN LATERAL (SELECT x.at, x.late_min FROM attendance x WHERE x.staff_id = s.staff_id AND x.work_date = s.shift_date AND x.shift = s.shift AND x.kind = 'in' ORDER BY x.at LIMIT 1) a ON true
      WHERE s.shift_date = ${TODAY} ${w("s.branch_name")} ORDER BY s.branch_name, s.shift, s.staff_name LIMIT 400`).catch(() => undefined), (v) => { if (v) out.onShift = v; });
    job(() => q(`SELECT s.staff_name AS name, s.shift, s.branch_name AS branch FROM staff_shifts s WHERE s.shift_date = ${TODAY} ${w("s.branch_name")}
        AND (now() AT TIME ZONE 'Asia/Bangkok')::time >= (time '00:00' + make_interval(mins => (CASE WHEN s.shift = 'ดึก' THEN ${SHIFT_NIGHT_MIN_SQL("s.branch_name")} ELSE ${SHIFT_DAY_MIN_SQL("s.branch_name")} END) + 15))
        AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.staff_id = s.staff_id AND a.work_date = s.shift_date AND a.shift = s.shift AND a.kind = 'in')
      ORDER BY s.shift, s.staff_name`), (v) => { out.checkin = v; });
    // วันนี้ถึงสิ้นเดือนที่ยังไม่มีคนเข้าเวรครบทั้งเช้าและดึก (นับเฉพาะสาขาที่มีผู้รับบริการพักอยู่) · เกณฑ์เดียวกับหน้าตารางเวร
    //  n = จำนวนวัน (ไม่นับซ้ำสาขา) · first = วันแรกที่ยังขาด · soon = ขาดภายใน 3 วัน (วันนี้ถึงมะรืน) · branches = จำนวนสาขาที่ขาด
    job(() => q(`SELECT count(DISTINCT day)::int AS n, min(day)::text AS first, count(DISTINCT day) FILTER (WHERE day <= ${TODAY} + 2)::int AS soon, count(DISTINCT name)::int AS branches FROM (
        SELECT b.name, d::date AS day FROM generate_series(${TODAY}, (date_trunc('month', ${TODAY}) + interval '1 month - 1 day')::date, interval '1 day') d
        CROSS JOIN (SELECT DISTINCT branch_name AS name FROM residents WHERE coalesce(status, '') NOT LIKE 'ย้ายออก%' ${w("branch_name")}) b
        WHERE (SELECT count(DISTINCT shift) FROM staff_shifts s WHERE s.branch_name = b.name AND s.shift_date = d::date) < 2) x`), (v) => { out.rosterGap = v[0]; });
  }
  if (physio) {
    // คอร์สทีมฟื้นฟูเป็นงานของทีม (ไม่มีการจ่ายเคสรายคน) · ไม่มีรายการ เคสรอจ่าย แล้ว
    // เมื่อวานมีนัดตามแผน แต่ไม่มีบันทึกการฟื้นฟูของคอร์สนั้น (เกณฑ์เดียวกับหน้าติดตามการส่งงาน: นับตั้งแต่วันจ่ายเคส/แก้แผนล่าสุด · แก้แผนวันนี้ = ไม่นับ)
    job(() => q(`SELECT c.resident_name AS name, coalesce(c.plan_slots->'date'->((${TODAY} - 1)::text)->>'name', c.plan_slots->'dow'->(extract(dow FROM ${TODAY} - 1)::int::text)->>'name', c.therapist_name, '-') AS who FROM physio_courses c LEFT JOIN residents r ON r.id = c.resident_id
        WHERE c.therapist_id IS NOT NULL AND c.used < c.total AND coalesce(r.status, '') NOT LIKE 'ย้ายออก%' ${w("c.branch_name")}
          AND NOT coalesce(c.plan_slots->'skip' ? ((${TODAY} - 1)::text), false)
          AND CASE WHEN coalesce(cardinality(c.plan_dates), 0) > 0 THEN (${TODAY} - 1)::text = ANY(c.plan_dates) ELSE extract(dow FROM ${TODAY} - 1)::int = ANY(coalesce(c.plan_days, '{}')) END
          AND NOT EXISTS (SELECT 1 FROM clinical_notes n WHERE n.kind = 'physio' AND n.data->>'course_id' = c.id AND coalesce((n.data->>'for_date')::date, (n.created_at AT TIME ZONE 'Asia/Bangkok')::date) = ${TODAY} - 1)
          AND (SELECT (max(a.at) AT TIME ZONE 'Asia/Bangkok')::date FROM audit_logs a WHERE a.area = 'physio' AND a.action = 'update' AND (a.summary LIKE 'จ่ายเคสกายภาพ%' OR a.summary LIKE 'จ่ายเคสทีมฟื้นฟู%') AND a.record_id = c.id) < ${TODAY}
        ORDER BY c.resident_name LIMIT 50`), (v) => { out.physioMissed = v; });
    // นักบำบัดขอคนแทน (วันนี้เป็นต้นไป) ที่ยังไม่มีใครจัด
    job(() => q(`SELECT c.resident_name AS name, r.key AS date, r.value->'by'->>'name' AS who, r.value->>'reason' AS reason
        FROM physio_courses c CROSS JOIN LATERAL jsonb_each(coalesce(c.plan_slots->'req', '{}'::jsonb)) r
        WHERE c.used < c.total AND r.key >= ${TODAY}::text ${w("c.branch_name")} ORDER BY r.key LIMIT 50`), (v) => { out.physioReq = v; });
    // คอร์สใกล้หมด (เหลือ 1–2 ครั้ง) · ฝ่ายขาย/ผู้จัดการเสนอต่อคอร์ส
    job(() => q(`SELECT c.resident_name AS name, (c.total - c.used)::int AS left FROM physio_courses c LEFT JOIN residents r ON r.id = c.resident_id
        WHERE c.used < c.total AND c.total - c.used <= 2 AND c.total > 2 AND coalesce(r.status, '') NOT LIKE 'ย้ายออก%' ${w("c.branch_name")}
        ORDER BY c.total - c.used, c.resident_name LIMIT 50`), (v) => { out.physioLow = v; });
  }
  if (staff || approve) {
    // คนสมัครใช้งานเองที่ยังรออนุมัติ (ผู้จัดการสาขา/ผู้บริหาร · เมนูทีมและสิทธิ์การใช้งาน) · days = รอมากี่วัน
    job(() => sql(`SELECT full_name AS name, branch_name AS branch, floor(extract(epoch FROM now() - created_at) / 86400)::int AS days
        FROM staff_users WHERE status = 'รออนุมัติ' ${w("branch_name")} ${staff ? "" : "AND coalesce(access_level, 'Nurse') = ANY($2)"}
        ORDER BY created_at LIMIT 50`, staff ? p : [...p, STAFF_SIGNUP_ROLES]), (v) => { out.signups = v; });
  }
  await Promise.all(jobs);
  return out;
}
