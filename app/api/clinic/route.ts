import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { loadFile, saveFile } from "@/lib/files";
import { sql } from "@/lib/db";
import { currentUser, forbidden, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { HANDOVER_TYPES } from "@/lib/clinic";
import { readOnlyRole } from "@/lib/roles";
import { can, canAdmission, canNurseNote, NURSE_NOTE_KINDS } from "@/lib/perms";
import { opdOf, pickCare } from "@/lib/opdServer";
import { attention } from "@/lib/attention";
import { hrDualEmails, hrOffDays } from "@/lib/hrSync";
import { SHIFT_DAY_MIN_SQL } from "@/lib/shiftsServer";
import { DISCS, discOf, isTherapist, THERAPIST_ROLES, type SessionUser } from "@/lib/roles";
import { ADL_TESTS, ADM_PARTS, NOTE_KINDS, NOTE_LABEL, NoteKind, partKeys, RECORDS, RECORD_KINDS, TMSE_IDS, tmseSummary, type AdlData, type AdmPart, type RecordKind } from "@/lib/clinic";
import { hasDetail, scoreTest, TESTS } from "@/lib/rehabTests";
import { ptMeasure } from "@/lib/rehabEval";
import { cleanExam } from "@/lib/physioExam";
import { pushTo } from "@/lib/push";
import { courseLifeMonths, courseMinutes, dayLabel, dowOf, hideReasons, minOn, NO_RE, onDate, packSlots, schedOf, teamOf, thNowText, timeOn, validAppointmentDate, whoOn, type PhysioBlock, type PlanSlots } from "@/lib/physio";
import { INTAKE_SINCE } from "@/lib/vitalPlan";
import { AUTO_BY, CARRY_BY, carryBy, carrySql, courseCut, voidQuery, type CourseCut } from "@/lib/physioPackages";
import { thaiDateStamp } from "@/lib/receiptNo";
import { applySheets, sameSheetSlot, PICK_WHY, resolve, SHEET_LOCK, sheetNo, sheetPeople, withStarts, type SheetCase, type SheetLogRow } from "@/lib/rehabSheet";
import { addCarry, casesOf, loadSheets, sheetCovers, sheetSlots, startsOf } from "@/lib/rehabSheetServer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * งานพยาบาลและกายภาพรายบุคคล (เห็นเฉพาะสาขาตัวเอง ยกเว้นผู้บริหาร)
 *  GET  ?op=resident&id=…           ประเมินแรกรับ บันทึกทางคลินิก คอร์สทีมฟื้นฟู เวชภัณฑ์ที่เบิก
 *  GET  ?op=supplies                 รายการเวชภัณฑ์ในคลังของสาขา
 *  GET  ?op=courses&branch=…         คอร์สทีมฟื้นฟูที่ขายไปทั้งหมด (ผู้ซื้อ ใช้แล้ว คงเหลือ ใช้ล่าสุด) · แดชบอร์ด
 *  GET  ?op=unbilled&resident=…      เวชภัณฑ์และคอร์สทีมฟื้นฟูที่ยังไม่ออกใบแจ้งหนี้ (หน้าใบแจ้งหนี้และใบเสร็จ)
 *  GET  ?op=doc_file&id=…          ไฟล์แนบของเอกสารระเบียบ
 *  POST { op: "doc_file", id, name, data }   แนบ/เปลี่ยนไฟล์ (data URL ไม่เกิน 4 MB · รูปหรือ PDF)
 *  GET  ?op=doc_settings             ข้อความในเอกสาร (เช่น ข้อสัญญา)
 *  POST { op: "admission", residentId, data }             บันทึกประวัติและประเมินแรกรับ
 *  POST { op: "note", residentId, kind, title?, body?, data?, status? }   เพิ่มบันทึก
 *  POST { op: "note_status", id, status }                  ปิด/เปิดปัญหาใน Problem list
 *  POST { op: "note_delete", id }                          ลบบันทึก (ผู้เขียน หรือผู้มีสิทธิ์ผู้รับบริการ)
 *  POST { op: "course", residentId, name, total, price, freeReason? }   ซื้อคอร์สทีมฟื้นฟู · ราคา 0 = ให้ฟรี (ผู้จัดการขึ้นไป ต้องมีเหตุผล)
 *  POST { op: "course_use", courseId, body?, data?, photos?, visitId?, direct? }        ใช้คอร์ส 1 ครั้ง + Progress note (ทำได้ทันทีหลังซื้อ ไม่ต้องรอใบแจ้งหนี้ · เดิม: คอร์สที่มีราคาต้องออกใบแจ้งหนี้แล้ว)
 *  POST { op: "course_cancel", courseId }                  ยกเลิกคอร์สที่ยังไม่ได้ใช้และยังไม่ออกใบแจ้งหนี้ (เช่น กดซ้ำ)
 *  POST { op: "course_carry", residentId, name, total, next }   คอร์สยกมา (ซื้อก่อนใช้ระบบ) · next = ครั้งแรกที่จะทำในระบบ · courseId = แก้ · remove = ลบ (ก่อนบันทึกครั้งแรกเท่านั้น)
 *  POST { op: "course_cancel_bill", courseId, reason }     ยกเลิกคอร์สที่ออกใบแล้วแต่ยังไม่ใช้ (ใบยังไม่รับเงิน · สิทธิ์ขายคอร์ส + ยกเลิกใบ): ใบมีแค่คอร์สนี้ = ยกเลิกใบ · มีรายการอื่น = เอาบรรทัดคอร์สออก คิดยอดใหม่ (lib/physioPackages courseCut)
 *  GET  ?op=physio_board[&branch=]  ตารางทีมฟื้นฟู: คอร์สที่ยังเหลือครั้ง + ผู้รับผิดชอบ/แผน · นักบำบัดในสาขา · ทำแล้ววันนี้ · จำนวนครั้งเดือนนี้ต่อคน
 *       &team=1 = ตารางทั้งทีมแบบดูอย่างเดียวของนักบำบัด (KinApp แท็บตาราง → ทั้งทีม) · เหตุผลไม่ว่างของคนอื่นถูกซ่อน
 *  GET  ?op=physio_today            บันทึกการฟื้นฟูของวันนี้ในสาขา (KinApp พยาบาลเห็นว่าใครทำแล้ว)
 *  GET  ?op=physio_history&course=[&resident=1]  ประวัติการฟื้นฟูทุกครั้งของคอร์ส (resident=1 = ทุกคอร์สของผู้รับบริการคนนี้ · ใช้คัดลอกบันทึกเดิม) + เวลาเช็คอิน/บันทึก/ระยะเวลาจริง (ไม่ส่งรูป)
 *  GET  ?op=physio_photo&visit=&kind=checkin|work   รูปเช็คอิน / รูปงาน (ไฟล์รูป ใส่ใน <img src> ได้)
 *  GET  ?op=physio_sign&note=                     ลายเซ็นผู้รับบริการ/ญาติของบันทึกการฟื้นฟู (ส่งตอนบันทึก course_use { sign: { img, by, name } } · ไม่บังคับ)
 *  POST { op: "course_reassign", fromId, toId }     ย้ายเคสทั้งหมด (ที่ยังเหลือครั้ง) ของนักบำบัดคนหนึ่งไปให้อีกคน (สิทธิ์ จ่ายเคสทีมฟื้นฟู · เฉพาะสาขาที่ดูแล)
 *  จ่ายเคส / เปลี่ยนแผน / ย้ายเคส → แจ้งเตือนบนมือถือของนักบำบัดที่เกี่ยวข้อง
 *  POST { op: "physio_checkin", courseId, photo }    เช็คอินข้างเตียงพร้อมรูป (เวลาจาก server) · เช็คอินซ้ำ = ถ่ายรูปใหม่
 *  POST { op: "physio_checkin_cancel", visitId }     ยกเลิกเช็คอินที่ยังไม่ได้บันทึก (ของตัวเอง)
 *  นักบำบัด (ตำแหน่ง Physio) บันทึก course_use ส่ง direct หรือ visitId (เช็คอินค้างแบบเดิม) · photos (รูปงาน) ไม่บังคับ
 *  รับงานข้ามสาขา: นักบำบัดที่อยู่ในทีมของเคส (ผู้รับผิดชอบหลัก / คนทำประจำวัน / คนทำแทน · plan_slots) เห็น/เช็คอิน/บันทึก/ดูประวัติเคสนั้นได้แม้อยู่ต่างสาขา (เฉพาะเคสนั้น)
 *  POST { op: "course_close", courseId, reason }     ปิดคอร์สที่ใช้ไปแล้วแต่ไม่ทำต่อ (ผู้จัดการสาขา/ผู้บริหาร/ฝ่ายขาย · ต้องมีเหตุผล · เก็บผู้ปิด วันเวลาไทย) · ครั้งที่เหลือยกเลิก ประวัติคงไว้ · เงินคืนทำใบลดหนี้แยก
 *  POST { op: "slot_request", courseId, date, reason, cancel? }  นักบำบัดขอคนแทนนัดของตัวเอง · แจ้งผู้จัดการ/ฝ่ายขายของสาขา · ล้างเองเมื่อจัดคนแทนหรือยกเลิกนัด
 *  นักบำบัด (onlyMine): คอร์สเป็นงานของทีม · เห็นทุกเคสของสาขา (และเคสข้ามสาขาที่มีชื่ออยู่) · เช็คอินเคสไหนก็ได้ ยกเว้นมีคนอื่นกำลังทำอยู่
 *  POST { op: "slot_cancel", courseId, date }        ยกเลิกนัดวันนั้น (เลือกวันเอง = เอาวันออก · ทุกสัปดาห์ = ข้ามเฉพาะวันนั้น) · สิทธิ์ จ่ายเคสทีมฟื้นฟู
 *  POST { op: "physio_edit", id, body, data }         แก้ไขบันทึกการฟื้นฟูภายใน 7 วันหลังบันทึก (ผู้บันทึก หรือผู้จัดการสาขา) · ไม่เปลี่ยนจำนวนครั้ง/รูป · เก็บก่อน-หลังในบันทึกการใช้งาน
 *  POST { op: "slot_note", courseId, date, place, memo, placeAll }  ห้องที่ทำ + หมายเหตุของนัดวันนั้น (placeAll = ใช้ห้องนี้ทุกนัดของคอร์ส) · เก็บใน plan_slots · สิทธิ์ จ่ายเคส หรือ บันทึกการฟื้นฟู
 *  POST { op: "slot_set", courseId, date, therapistId }  คนทำแทนเฉพาะนัดวันนั้น (therapistId ว่าง = กลับเป็นคนประจำ) · สิทธิ์ จ่ายเคสทีมฟื้นฟู
 *  POST { op: "slot_move", courseId, from, to, time?, therapistId? }  ย้ายนัดครั้งเดียวไปวัน/เวลาอื่น (และคนทำ) · วันอื่นของคอร์สไม่เปลี่ยน · สิทธิ์ จ่ายเคสทีมฟื้นฟู
 *    slot_move / slot_add: เวลาชนกับนัดอื่นของนักบำบัดคนนั้น = 409 { error, clash } · ส่ง force: true เพื่อยืนยันลงนัดทับ
 *  POST { op: "block_add", therapistId, date, to?, days?, start?, end?, reason }  to = ถึงวันที่ (ตั้งเป็นช่วง ไม่เกิน 366 วัน) · days = เฉพาะวันในสัปดาห์ (0–6)
 *  (เดิม) POST { op: "block_add", therapistId, date, start?, end?, reason }  ตั้งนักบำบัดไม่ว่าง (ลา ป่วย ประชุม · ไม่ส่งเวลา = ทั้งวัน) · POST { op: "block_del", id } · สิทธิ์ จ่ายเคสทีมฟื้นฟู
 *    physio_board ตอบ blocks: ช่วงไม่ว่าง + งานทั่วไปที่ระบุคนและเวลา (task: true) ตั้งแต่ 7 วันก่อนถึง 90 วันข้างหน้า · hours: เวลางานรายคน
 *  POST { op: "hours_set", therapistId, start, end, days? }  ตั้งเวลางานนักบำบัด (days = วันที่เข้างาน 0–6 · ว่าง = ทุกวัน) · reset: true = กลับเป็น 08:00–19:00 ทุกวัน
 *  POST { op: "slot_add", courseId, date, time, therapistId }  เพิ่มนัดครั้งเดียว (กดช่องว่างในปฏิทิน) · คอร์สที่ยังไม่มีผู้รับผิดชอบ = คนที่เลือกเป็นผู้รับผิดชอบ · สิทธิ์ จ่ายเคสทีมฟื้นฟู
 *  POST { op: "course_plan", courseId, therapistId, days | dates, time, minutes }   จ่ายเคส/เปลี่ยนผู้รับผิดชอบ (สิทธิ์ จ่ายเคสทีมฟื้นฟู) · dates = เลือกวันเอง (YYYY-MM-DD)
 *  บันทึกการฟื้นฟู (course_use · note kind physio) ต้องมีสิทธิ์ บันทึกการฟื้นฟู · คนอื่นอ่านได้อย่างเดียว
 *  POST { op: "physio_free", residentId, cell, name, photos, body, data }   นัดจาก Google Sheet ของวันนี้ที่ยังไม่มีคอร์ส (25 ธ.ค. 2569): บันทึกได้ ไม่ตัดครั้ง · ขึ้นให้แคชเชียร์กำหนดราคา
 *  POST { op: "supply_item", id?, name, unit, price, stock } เพิ่ม/แก้เวชภัณฑ์ในคลัง
 *  POST { op: "supply_issue", residentId, itemId, qty }     เบิกเวชภัณฑ์ให้ผู้รับบริการ (ตัดสต็อก)
 *  POST { op: "supply_bill", ids, courseIds?, invoiceId }   ทำเครื่องหมายว่าออกใบแจ้งหนี้แล้ว
 *  POST { op: "doc_settings", key, value }                 ตั้งข้อความในเอกสาร (ผู้จัดการขึ้นไป)
 */
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
function imageResponse(src: string | null, missing = "ไม่พบรูป") {
  const m = src?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!m) return bad(missing, 404);
  const bytes = new Uint8Array(Buffer.from(m[2], "base64"));
  return new NextResponse(bytes, { headers: { "Content-Type": m[1], "Cache-Control": "private, max-age=86400" } });
}
const scoped = (me: SessionUser) => me.role !== "Global Admin";
const canRead = (me: SessionUser) => can(me, "residents") || can(me, "health_logs") || can(me, "app.staff") || can(me, "careplan");
const canManage = (me: SessionUser) => can(me, "residents");
/** ดูตารางทีมฟื้นฟูได้: เมนูตารางทีมฟื้นฟู จ่ายเคส หรือบันทึกการฟื้นฟู (นักบำบัด) */
const canPhysio = (me: SessionUser) => can(me, "physio") || can(me, "physio.assign") || can(me, "physio.record");
/**
 * ฝ่ายขาย/แคชเชียร์ (ดูกายภาพได้แต่ไม่มีสิทธิ์ข้อมูลการดูแล และไม่ใช่นักบำบัด · 8 ธ.ค. 2569):
 *  เห็นคอร์ส ครั้งที่ใช้/เหลือ วันเวลาที่ทำ ผู้ทำ นาที · ไม่เห็นเนื้อหาการรักษา (S/O/Dx/Intervention/Goal/Plan ปวด การเคลื่อนไหว สัญญาณชีพ) และรูป
 */
/** แพ้ยา แพ้อาหาร โรคประจำตัว ที่ต้องเห็นก่อนบันทึกการฟื้นฟู (จากสัญญา หรือตอนลงทะเบียน OPD) */
async function careOf(id?: string | null) {
  if (!id) return null;
  const [[r], [k], o] = await Promise.all([
    sql`SELECT status, chronic_diseases FROM residents WHERE id = ${id}` as unknown as Promise<{ status: string; chronic_diseases: string | null }[]>,
    sql(`SELECT drug_allergy, food_allergy FROM contracts WHERE resident_id = $1 AND coalesce(status, '') <> 'ยกเลิกสัญญา' ORDER BY (status IN ('ใช้งานอยู่', 'รอชำระเงินมัดจำ')) DESC NULLS LAST, created_at DESC LIMIT 1`, [id]) as unknown as Promise<Record<string, unknown>[]>,
    opdOf(id).catch(() => null)]);
  const x = pickCare(r?.status, k, o);
  return { drug: x?.drug_allergy ?? null, food: x?.food_allergy ?? null, chronic: r?.chronic_diseases ?? null };
}
const physioMeta = (me: SessionUser) => !canRead(me) && !can(me, "physio.record");
const CLIN_KEYS = ["body", "pain", "adl", "mobility", "plan", "activities", "vitals", "cc", "pe", "dx", "ix", "goal"];
const NOTE_META = ["course_id", "nocourse", "minutes", "minutes_fixed", "when", "edited_at", "edited_by", "disc"];
/** สาขาวิชาของบันทึกการฟื้นฟู (PT/OT) · บันทึกเก่าไม่มีค่า = PT */
const DISC = (n: string) => `coalesce(${n}.data->>'disc', 'PT')`;
function stripPhysio<T>(x: T): T {
  const o: Record<string, unknown> = { ...(x as Record<string, unknown>) };
  for (const k of CLIN_KEYS) if (k in o) o[k] = k === "body" ? "" : null;
  if (o.data && typeof o.data === "object") o.data = Object.fromEntries(Object.entries(o.data as Record<string, unknown>).filter(([k]) => NOTE_META.includes(k)));
  if ("work_n" in o) o.work_n = 0;
  if ("visit_id" in o) o.visit_id = null;
  if ("sign" in o) o.sign = null;
  return o as T;
}
const BKK_TODAY = "(now() AT TIME ZONE 'Asia/Bangkok')::date";
/** วันนัดของบันทึกการฟื้นฟู: บันทึกย้อนหลังหรือล่วงหน้า (data.for_date) = วันนัดนั้น · ปกติ = วันที่บันทึก */
const APPT_DAY = (n = "") => `coalesce((${n}data->>'for_date')::date, (${n}created_at AT TIME ZONE 'Asia/Bangkok')::date)`;
/** แยกวันนัดออกจากเวลาที่กดบันทึกจริง */
const appointmentDay = (value: unknown, today: string) =>
  value == null || value === "" ? today : validAppointmentDate(value) ? value : null;
const appointmentAudit = (day: string, today: string) =>
  day === today ? "" : ` · ${day < today ? "บันทึกย้อนหลังสำหรับนัด" : "บันทึกก่อนวันนัด"} ${dayLabel(day)}`;
/** รูปถ่ายจากเครื่อง (data URL ย่อแล้ว) ไม่เกิน ~500KB · ไม่ถูกต้อง = "" */
const imgOf = (v: unknown) => (typeof v === "string" && v.length <= 700_000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : "");
/** จำนวนรูปงาน (JSON array หรือรูปเดียวแบบเดิม) */
const WORK_N = (col: string) => `(CASE WHEN ${col} IS NULL THEN 0 WHEN left(${col}, 1) = '[' THEN json_array_length(${col}::json) ELSE 1 END)`;
/** เวลาเช็คอินของครั้งนั้น · บันทึกโดยไม่ได้เช็คอิน (ไม่มีรูปเช็คอิน) = ว่าง ไม่แสดงเวลาเริ่มที่คำนวณจากนาที */
const CHECKIN = (a = "") => `CASE WHEN ${a}checkin_photo <> '' THEN ${HM(`${a}checkin_at`)} END AS checkin`;
const HM = (col: string) => `to_char(${col} AT TIME ZONE 'Asia/Bangkok', 'HH24:MI')`;
/** บันทึกที่ยังไม่มีคอร์ส: ไม่มีแถวใน physio_visits (ต้องมีคอร์ส) · รูปและนาทีอยู่กับบันทึก */
const NOTE_VISITS = ` UNION ALL SELECT 'note:' || id, id, NULL, ${HM("created_at")}, coalesce((data->>'minutes_fixed')::int, (data->>'minutes')::int), ${WORK_N("(data->>'work_img')")} FROM clinical_notes WHERE resident_id = $1 AND kind = 'physio' AND data->>'nocourse' = 'true' AND data ? 'work_img'`;
/** ผู้จัดการสาขา/ผู้บริหารบันทึกแทน: คนที่ทำจริงตามตาราง (การ์ดอยู่ในคอลัมน์ของคนนั้น) · ผู้บันทึกยังเป็นคนที่เข้าระบบ */
/** disc = หน่วยตามชีต เมื่อหัวหน้าบันทึกจากคอลัมน์ที่ยังไม่จับคู่บัญชี (นักบำบัดใช้หน่วยของตัวเองเสมอ) */
async function doneBy(me: SessionUser, forId: unknown, disc?: unknown): Promise<{ id: string; name: string; disc: ReturnType<typeof discOf>; role?: string }> {
  const id = isBoss(me) && typeof forId === "string" ? forId.slice(0, 80) : "";
  const [t] = id && id !== me.id ? (await sql`SELECT id, full_name AS name, access_level AS role FROM staff_users WHERE id = ${id}`) as { id: string; name: string; role: string }[] : [];
  return t ? { ...t, disc: discOf(t.role) } : { id: me.id, name: me.name, disc: (isBoss(me) && DISCS.find((x) => x === disc)) || discOf(me.role) };
}
/** ผู้จัดการสาขาขึ้นไป (อนุมัติคอร์สฟรี) */
const isBoss = (me: SessionUser) => me.role === "Branch Admin" || me.role === "Global Admin";
/** ตั้งค่ากายภาพได้ทั้งหมด (คอร์สฟรี · เปลี่ยนนาทีต่อครั้งจากที่ซื้อ): ผู้จัดการสาขา ผู้บริหาร และแคชเชียร์ (ฝ่ายขายกายภาพ) */
const physioBoss = (me: SessionUser) => isBoss(me) || me.role === "Cashier";
/** อายุคอร์ส (lib/physio CourseLife): expires_on = วันสุดท้ายที่ใช้ได้ · life = ยังไม่ตัดครั้งแรก กี่เดือน (คอร์สจากใบ = ไม่มี) */
const LIFE = (t: string) => `to_char(${t}.expires_on, 'YYYY-MM-DD') AS expires_on,
  CASE WHEN ${t}.expires_on IS NOT NULL OR ${t}.used > 0 OR coalesce(${t}.created_by, '') LIKE '${AUTO_BY}%' OR ${carrySql(t)} IS NOT NULL THEN NULL WHEN ${t}.total <= 10 THEN 3 WHEN ${t}.total <= 20 THEN 4 ELSE 6 END AS life, ${carrySql(t)} AS carry, ${SHEET_BEFORE(t)} AS from_sheet`;
/** ใช้ไปกี่ครั้งก่อนบันทึกในระบบ ตามเลขใน Google Sheet (บันทึกแต่ละครั้งเก็บจำนวนที่ขยับตามชีตไว้ใน before) */
const SHEET_BEFORE = (t: string) => `(SELECT sum((n.data->>'before')::int)::int FROM clinical_notes n WHERE n.kind = 'physio' AND n.data->>'course_id' = ${t}.id AND n.data ? 'before')`;
/** แสดงจำนวนครั้งตามชีต (โหลดชีตเฉพาะเมื่อมีคอร์สที่ยังเหลือครั้ง) */
const sheetUsed = async <C extends { id: string; used: number; total?: number; from_sheet?: number | null }>(branch: string | null, rows: C[]) => (rows.some((c) => c.total === undefined || c.used < c.total) ? withStarts(rows, await startsOf(branch, thTodayIso())) : rows);
const thTodayIso = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const expiredMsg = (d: string) => `คอร์สนี้หมดอายุแล้ว (ใช้ได้ถึง ${d}) · ให้ผู้จัดการสาขาต่ออายุคอร์สก่อนจึงจะบันทึกได้`;
const TH_AT = (col: string) => `to_char(${col} AT TIME ZONE 'Asia/Bangkok', 'DD/MM/') || (extract(year FROM ${col} AT TIME ZONE 'Asia/Bangkok')::int + 543) || to_char(${col} AT TIME ZONE 'Asia/Bangkok', ' HH24:MI')`;
/** อยู่ในทีมของคอร์ส (ผู้รับผิดชอบหลัก หรือคนทำประจำวัน/ทำแทน) · ใช้กับสิทธิ์รับงานข้ามสาขา */
const inTeam = (c: { therapist_id?: unknown; plan_slots?: unknown }, id: string) => c.therapist_id === id || JSON.stringify(c.plan_slots ?? {}).includes(`"${id}"`);
/** SQL: ทีมของคอร์ส (plan_slots) มีรหัสนี้ · รหัสเป็น UUID ไม่มีอักขระพิเศษของ LIKE */
const slotHas = (col: string, p: string) => `coalesce(${col}::text, '') LIKE '%"' || ${p} || '"%'`;
type BusyCase = { id: string; branch_name?: string; resident_name: string; therapist_id: string | null; therapist_name: string | null; plan_days: number[] | null; plan_dates: string[] | null; plan_time: string | null; plan_minutes: number | null; plan_slots: PlanSlots | null };
/** เอาข้อมูลเฉพาะนัดของวันนั้นออก (ห้อง หมายเหตุ ความยาว เลขครั้ง) */
function dropDay(s: PlanSlots, date: string): PlanSlots {
  const cut = <T,>(m?: Record<string, T>) => { const o = { ...(m ?? {}) }; delete o[date]; return o; };
  return { ...s, placeAt: cut(s.placeAt), memo: cut(s.memo), dur: cut(s.dur), no: cut(s.no) };
}
const shiftDate = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const hmOf = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const minOf = (t: string) => { const x = /^(\d{1,2}):(\d{2})/.exec(t ?? ""); return x ? Number(x[1]) * 60 + Number(x[2]) : NaN; };
/**
 * งานทั่วไป (มอบหมายและตรวจงาน) ที่ระบุตัวนักบำบัดและเวลา = ช่วงไม่ว่างในตารางทีมฟื้นฟู (22 ธ.ค. 2569)
 *  ผู้รับผิดชอบเก็บเป็นชื่อ → จับคู่กับบัญชี (ชื่อซ้ำ = เอาคนสาขาเดียวกับงานก่อน) · งานที่ให้ทั้งทีม ("-") หรือไม่มีเวลา ไม่นับ
 *  ไม่มีเวลาจบ = 30 นาที · กะดึกก่อนเวลาเริ่มกะเช้า = เช้าวันถัดไป (กติกาเดียวกับ lib/attention) · br = เฉพาะงานหรือคนของสาขานั้น
 */
async function taskBlocks(ids: string[], from: string, to: string, br?: string | null): Promise<PhysioBlock[]> {
  if (!ids.length) return [];
  const rows = (await sql(`SELECT t.id, s.id AS tid, s.full_name AS tname, t.task_name, t.status,
      (t.work_date + (CASE WHEN t.shift = 'กะดึก' AND t.scheduled_time < (time '00:00' + make_interval(mins => ${SHIFT_DAY_MIN_SQL("t.branch_name")})) THEN 1 ELSE 0 END))::text AS date,
      (extract(epoch FROM t.scheduled_time) / 60)::int AS s, (extract(epoch FROM t.end_time) / 60)::int AS e
    FROM daily_tasks t JOIN LATERAL (SELECT u.id, u.full_name, u.branch_name FROM staff_users u
      WHERE u.full_name = trim(t.assignee) AND coalesce(u.status, 'ทำงาน') = 'ทำงาน' ORDER BY (u.branch_name IS NOT DISTINCT FROM t.branch_name) DESC, u.id LIMIT 1) s ON true
    WHERE t.work_date BETWEEN $2::date - 1 AND $3::date AND t.scheduled_time IS NOT NULL AND coalesce(trim(t.assignee), '-') NOT IN ('', '-')
      AND s.id = ANY($1::text[]) AND ($4::text IS NULL OR t.branch_name = $4 OR s.branch_name = $4)
    ORDER BY t.work_date, t.scheduled_time LIMIT 2000`, [ids, from, to, br ?? null]).catch(() => [])) as { id: string; tid: string; tname: string; task_name: string | null; status: string | null; date: string; s: number; e: number | null }[];
  return rows.filter((r) => r.date >= from && r.date <= to).map((r) => ({ id: `task:${r.id}`, therapist_id: r.tid, therapist_name: r.tname, date: r.date, s: r.s,
    // เวลาจบก่อนเวลาเริ่ม = ข้ามเที่ยงคืน → นับถึงสิ้นวัน
    e: Math.min(1440, r.e == null ? r.s + 30 : r.e > r.s ? r.e : 1440), reason: r.task_name || "งานทั่วไป", by: null, task: true, done: !!r.status && r.status !== "รอทำ" }));
}
/** วันหยุดจากตารางเวร KIN HR = ไม่ว่างทั้งวันในตารางทีมฟื้นฟู (22 ธ.ค. 2569 · กติกา lib/hrOff) */
async function offBlocks(ids: string[], from: string, to: string): Promise<{ blocks: PhysioBlock[]; hrIds: string[]; hrFailed: boolean }> {
  const r = await hrOffDays(ids, from, to);
  return { hrIds: r.linked, hrFailed: !!r.failed, blocks: r.days.map((x) => ({ id: `hr:${x.staff}:${x.date}`, therapist_id: x.staff, therapist_name: null, date: x.date, s: null, e: null, by: null,
    ...(x.kind === "off" ? { reason: "หยุด", off: true } : { reason: "ขอหยุด (รออนุมัติ)", wish: true }) })) };
}
/**
 * นักบำบัดไม่ว่างช่วง a0–a1 (นาที) ของวันไหนบ้าง · ใช้ "ห้ามลงนัด" ทุกทาง (วางนัด ย้ายนัด จ่ายเคส คนทำแทน)
 *  ลา / ไม่ว่าง (ตั้งไว้) · วันหยุดตามตารางเวร KIN HR · ไม่เข้างานวันนั้น · นอกเวลางาน (เฉพาะคนที่ตั้งเวลางาน) · มีนัดอื่นที่ยังทำไม่จบทับเวลา
 *  27 พ.ย. 2569: เดิมเตือนแล้วกดยืนยันลงทับได้ → เปลี่ยนเป็นลงไม่ได้ ต้องเลือกเวลา/วัน/คนอื่น
 */
async function busyOn(who: { id: string; name: string }, dates: string[], a0: number, a1: number, skipCourse: string) {
  if (!dates.length || Number.isNaN(a0)) return [] as { date: string; why: string }[];
  const span = [...dates].sort();
  const [blk0, hrs, ks, tasks, hrOff, sheets] = await Promise.all([
    sql(`SELECT date::text AS date, start_min AS s, end_min AS e, reason FROM physio_blocks WHERE therapist_id = $1 AND date = ANY($2::date[])`, [who.id, dates]).catch(() => []) as Promise<{ date: string; s: number | null; e: number | null; reason: string | null }[]>,
    sql(`SELECT start_min AS s, end_min AS e, days FROM physio_hours WHERE therapist_id = $1`, [who.id]).catch(() => []) as Promise<{ s: number; e: number; days: number[] | null }[]>,
    sql(`SELECT id, resident_name, branch_name, therapist_id, therapist_name, plan_days, plan_dates, plan_time, plan_minutes, plan_slots FROM physio_courses
         WHERE id <> $1 AND used < total AND coalesce(status, '') <> 'ปิดคอร์ส' AND (therapist_id = $2 OR ${slotHas("plan_slots", "$2")})`, [skipCourse, who.id]) as unknown as Promise<BusyCase[]>,
    taskBlocks([who.id], span[0], span[span.length - 1]),
    hrOffDays([who.id], span[0], span[span.length - 1], true),
    loadSheets(null, span[0]),
  ]);
  // วันที่ใช้ตารางจาก Google Sheet: นัดและงานในชีตนับเป็นไม่ว่าง · แผนที่เก็บในคอร์สของสาขานั้นไม่นับ
  const sheetBusy = sheets.flatMap((s) => s.days.flatMap((x) => [...x.appts.map((a) => ({ ...a, why: `${a.room} ${a.name}` })), ...x.busy.map((a) => ({ ...a, why: a.text }))]
    .filter((a) => s.names.staff[a.nick]?.id === who.id).map((a) => ({ date: x.date, s: a.s, e: a.e, reason: `${a.why} (Google Sheet)` }))));
  const inSheet = (branch: string | undefined, d: string) => sheets.some((s) => s.branch === branch && s.days.some((x) => x.date === d));
  const blk = [...hrOff.days.filter((x) => x.kind === "off").map((x) => ({ date: x.date, s: null, e: null, reason: "หยุดตามตารางเวร KIN HR" })), ...blk0, ...tasks, ...sheetBusy];
  const wh = hrs[0], DAY = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
  const out: { date: string; why: string }[] = [];
  for (const d of dates) {
    const k = blk.filter((x) => x.date === d && (x.s == null || x.e == null || (x.s < a1 && a0 < x.e)));
    let why = k.length ? `${k.map((x) => `${x.reason ?? "ไม่ว่าง"} ${x.s == null || x.e == null ? "ทั้งวัน" : `${hmOf(x.s)}–${hmOf(x.e)}`}`).join(", ")}`
      : wh?.days?.length && !wh.days.includes(dowOf(d)) ? `ไม่เข้างานวัน${DAY[dowOf(d)]}`
      : wh && (a0 < wh.s || a1 > wh.e) ? `นอกเวลางาน (${hmOf(wh.s)}–${hmOf(wh.e)})` : "";
    if (!why) {
      const hit = ks.filter((x) => !inSheet(x.branch_name, d) && onDate(schedOf(x), d) && whoOn(x, d)?.id === who.id).find((x) => { const s = minOf(timeOn(x, d)); return !Number.isNaN(s) && s < a1 && a0 < s + minOn(x, d); });
      if (hit) { const s = minOf(timeOn(hit, d)); why = `มีนัด ${hit.resident_name} ${hmOf(s)}–${hmOf(s + minOn(hit, d))} (ยังทำไม่จบ)`; }
    }
    if (why) out.push({ date: d, why });
  }
  return out;
}
/** เห็น/ทำได้เฉพาะงานของตัวเอง: นักบำบัด (หรือพนักงานที่มีแค่สิทธิ์บันทึกการฟื้นฟู) · ไม่ใช่ผู้ดูภาพรวมหรือผู้จ่ายเคส */
const onlyMine = (me: SessionUser) => !can(me, "physio") && !can(me, "physio.assign");
const text = (v: unknown, max = 2000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** ข้อมูลบันทึกการฟื้นฟู: when (วันเวลาที่ทำ "YYYY-MM-DD HH:MM") ต้องถูกรูปแบบและไม่เกินเวลาปัจจุบัน (เวลาไทย) · ไม่ถูก = ไม่เก็บ */
function physioData(d: Record<string, unknown>) {
  const w = typeof d.when === "string" ? d.when.trim() : "";
  const nowTh = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 16).replace("T", " ");
  const ok = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(w) && !Number.isNaN(Date.parse(w.replace(" ", "T") + ":00Z")) && w <= nowTh;
  const { when: _w, an: _a, for_date: _f, ...rest } = d; // eslint-disable-line @typescript-eslint/no-unused-vars
  // Objective แบบติ๊ก: เก็บเฉพาะช่องและตัวเลือกที่รู้จัก
  if ("exam" in rest) rest.exam = cleanExam(rest.exam);
  return ok ? { ...rest, when: w } : rest;
}
/** เลข AN ของการฟื้นฟู 1 ครั้ง: AN + ปีเดือนวันที่บันทึก (พ.ศ.) + ลำดับของวัน 4 หลัก · นับรวมทุกสาขา · เก็บใน data.an · ออกแล้วไม่เปลี่ยน
 *  ล็อกระหว่างออกเลข กันสองเครื่องได้เลขเดียวกัน · ดูเลขในประวัติการใช้งานด้วย กันเลขของบันทึกที่ลบไปแล้วถูกใช้ซ้ำ · ออกไม่สำเร็จ = null (บันทึกยังอยู่ครบ) */
async function numberSession(noteId: string): Promise<string | null> {
  const [t] = (await sql`SELECT to_char(created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS d FROM clinical_notes WHERE id = ${noteId}`) as { d: string }[];
  if (!t) return null;
  const pre = `AN${thaiDateStamp(t.d)}`;
  const out = (await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext('physio-an'))`,
    sql(`UPDATE clinical_notes SET data = data || jsonb_build_object('an', $2::text || lpad((SELECT coalesce(max(x.n), 0) + 1 FROM (
            SELECT right(k.data->>'an', 4)::int AS n FROM clinical_notes k WHERE k.kind = 'physio' AND k.data->>'an' LIKE $2::text || '%'
            UNION ALL SELECT substring(a.summary FROM $2::text || '(\\d{4})')::int FROM audit_logs a WHERE a.area = 'physio' AND a.at > now() - interval '1 day' AND a.summary LIKE '%' || $2::text || '%') x)::text, 4, '0'))
          WHERE id = $1 AND data->>'an' IS NULL RETURNING data->>'an' AS an`, [noteId, pre]),
  ])) as unknown as { an: string }[][];
  return out[1]?.[0]?.an ?? null;
}
/** ยังไม่ได้เรียกเก็บ = ไม่ผูกใบแจ้งหนี้ หรือผูกกับใบที่ยกเลิกแล้ว (ข้อมูลเก่าก่อนที่การยกเลิกใบจะคืนรายการให้เอง) */
const unbilledSql = (col: string) => `(${col} IS NULL OR EXISTS (SELECT 1 FROM invoices v WHERE v.id = ${col} AND v.status = 'ยกเลิก'))`;
/** invoice_id ที่ส่งให้หน้าเว็บ: ผูกกับใบที่ยกเลิกแล้ว = ว่าง (ยังไม่เรียกเก็บ) */
const billedId = `CASE WHEN ${unbilledSql("invoice_id")} THEN NULL ELSE invoice_id END`;
/** ใบที่ยังไม่รับเงิน (ยกเลิกคอร์สพร้อมใบ หรือเอาบรรทัดคอร์สออกจากใบได้) */
const INV_OPEN = ["ค้างชำระ", "รอตรวจสอบยอด"];
type CutInv = { course: string; name: string; total: number; price: number; created_by: string | null; price_code: string | null; inv: string; doc_no: string | null; status: string | null; items_json: string | null; net: number; paid: number };
const cutOf = (x: CutInv): CourseCut => (x.paid > 0 || !INV_OPEN.includes(String(x.status ?? "")) ? { mode: "no", why: "รับเงินแล้ว" } : courseCut(x, x));
/** เติมเลขที่ใบ (inv_no) · inv_cut = ยกเลิกคอร์สจากการ์ดได้แบบไหน (void ยกเลิกทั้งใบ · line เอาบรรทัดออก ยอดใบเหลือ inv_after) */
async function withInvoice<T extends { id: string; invoice_id?: string | null }>(rows: T[]): Promise<(T & { inv_no: string | null; inv_cut: "void" | "line" | null; inv_net: number | null; inv_after: number | null; inv_why: string | null })[]> {
  const ids = rows.filter((r) => r.invoice_id).map((r) => r.id);
  const invs = ids.length ? ((await sql(`SELECT c.id AS course, c.name, c.total, coalesce(c.price, 0)::float AS price, c.created_by, c.price_code, v.id AS inv, v.doc_no, v.status, v.items_json, v.net::float AS net, coalesce(v.paid_total, 0)::float AS paid
      FROM physio_courses c JOIN invoices v ON v.id = c.invoice_id WHERE c.id = ANY($1)`, [ids])) as CutInv[]) : [];
  const by = new Map(invs.map((v) => [v.course, v]));
  return rows.map((r) => { const v = r.invoice_id ? by.get(r.id) : undefined, cut = v ? cutOf(v) : null;
    return { ...r, inv_no: v?.doc_no ?? null, inv_cut: cut && cut.mode !== "no" ? cut.mode : null, inv_net: v?.net ?? null, inv_after: cut?.mode === "line" ? cut.net : cut?.mode === "void" ? 0 : null, inv_why: cut?.mode === "no" ? cut.why : null }; });
}

/** บันทึกที่ต้องรอบันทึกแรกรับก่อน (รับเข้าใหม่) */
const INTAKE_FIRST = ["nurse", "problem", "aide"];
/** รับเข้าใหม่ (เข้าอยู่ · เข้าทะเบียนตั้งแต่วันที่เปิดใช้) ที่ยังไม่มีแบบประเมินแรกรับ · เกณฑ์เดียวกับป้าย รอแรกรับ */
async function needsIntake(rid: string) {
  const [x] = (await sql`SELECT 1 AS n FROM residents r WHERE r.id = ${rid} AND coalesce(r.status, '') LIKE 'เข้าอยู่%'
    AND r.created_at >= (${INTAKE_SINCE}::date::timestamp AT TIME ZONE 'Asia/Bangkok') AND NOT EXISTS (SELECT 1 FROM resident_admissions a WHERE a.resident_id = r.id AND (a.data->>'_nur_at' IS NOT NULL OR a.data->>'_doc_at' IS NULL))`) as { n: number }[];
  return !!x;
}
/** ผลตรวจรายบุคคล (TMSE ผลแลป X-ray): บันทึกได้ = พยาบาล (เขียนบันทึกพยาบาล) หรือนักบำบัด */
const canRecordDoc = (me: SessionUser) => canRead(me) && (canNurseNote(me) || can(me, "physio.record"));
async function residentOf(me: SessionUser, id: string) {
  const [r] = (await sql`SELECT id, full_name, branch_name, chronic_diseases FROM residents WHERE id = ${id}`) as { id: string; full_name: string; branch_name: string; chronic_diseases: string | null }[];
  if (!r) return { res: bad("ไม่พบผู้รับบริการ", 404) };
  if (scoped(me) && r.branch_name !== me.branch) return { res: forbidden("ดูได้เฉพาะผู้รับบริการในสาขาของคุณ") };
  return { r };
}

export async function GET(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const q = req.nextUrl.searchParams;
  try {
    switch (q.get("op")) {
      case "physio_board": {
        if (!canPhysio(me)) return forbidden();
        const br = scoped(me) ? me.branch : q.get("branch") || null;
        const p = br ? [br] : [];
        const w = (col: string) => (br ? `AND ${col} = $1` : "");
        // สาขานี้ หรือของฉัน (เคสข้ามสาขาที่ถูกจ่ายให้ · บันทึก/เช็คอินที่ฉันทำ) · $1 = สาขา, $2 = รหัส/ชื่อฉัน
        const pm = br ? [br, me.id] : [me.id], pn = br ? [br, me.name] : [me.name];
        const wOr = (col: string, mine: string) => (br ? `AND (${col} = $1 OR ${mine} = $2)` : "");
        const [cases0, therapists, today0, month] = await Promise.all([
          sql(`SELECT c.id, c.resident_id, c.resident_name, c.branch_name, nullif(trim(r.hn), '') AS hn, nullif(trim(r.room), '-') AS room, nullif(nullif(trim(r.bed), '-'), '') AS bed, c.name, c.total, c.used, coalesce(c.price, 0)::float AS price,
                NOT ${unbilledSql("c.invoice_id")} AS billed, coalesce((SELECT v.status = 'ชำระแล้ว' FROM invoices v WHERE v.id = c.invoice_id), false) AS paid, c.therapist_id, c.therapist_name, c.plan_days, c.plan_time, c.plan_minutes, c.plan_dates, c.plan_slots, c.price_code, ${LIFE("c")},
                (SELECT json_object_agg(e.disc, e.d) FROM (SELECT disc, max(eval_date)::text AS d FROM rehab_evals WHERE resident_id = c.resident_id GROUP BY disc) e) AS evals,
                coalesce((SELECT json_agg(x) FROM (SELECT ${TH_AT("n.created_at")} AS at, n.author, n.title, n.body, ${DISC("n")} AS disc, n.data->>'pain' AS pain, n.data->>'plan' AS plan, n.data->>'mobility' AS mobility, n.data->>'cc' AS cc, n.data->>'dx' AS dx
                  FROM clinical_notes n WHERE n.kind = 'physio' AND n.data->>'course_id' = c.id ORDER BY n.created_at DESC LIMIT 3) x), '[]') AS recent
              FROM physio_courses c LEFT JOIN residents r ON r.id = c.resident_id
              WHERE c.used < c.total AND coalesce(r.status, '') NOT LIKE 'ย้ายออก%' ${br ? `AND (c.branch_name = $1 OR c.therapist_id = $2 OR ${slotHas("c.plan_slots", "$2")})` : "AND $1::text IS NOT NULL"}
              ORDER BY c.resident_name, c.created_at`, pm),
          // นักบำบัด = ตำแหน่งนักบำบัด หรือคนที่ติ๊กสิทธิ์บันทึกการฟื้นฟูรายคน (ผู้บริหาร/ผู้จัดการไม่นับ แม้มีสิทธิ์)
          // ทุกสาขา (จ่ายเคสข้ามสาขาได้) + ภาระงานรวมทุกสาขา (จำนวนเคสที่ยังเหลือครั้ง)
          sql(`SELECT s.id, s.full_name AS name, coalesce(s.branch_name, '') AS branch, s.access_level AS role,
                (SELECT count(*)::int FROM physio_courses c WHERE (c.therapist_id = s.id OR ${slotHas("c.plan_slots", "s.id")}) AND c.used < c.total) AS cases_all
              FROM staff_users s
              WHERE coalesce(s.status, 'ทำงาน') = 'ทำงาน' AND (s.access_level IN (${THERAPIST_ROLES.map((r) => `'${r}'`).join(", ")}) OR (s.access_level IN ('Nurse', 'Nurse Aide', 'Head Nurse') AND ('physio.record' = ANY(coalesce(s.permissions, '{}')) OR lower(trim(s.email)) = ANY($1::text[]))))
              ORDER BY s.full_name`, [[...(await hrDualEmails())]]),
          sql(`SELECT n.data->>'course_id' AS course_id, n.resident_name, n.author, to_char(n.created_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS at, n.data->>'pain' AS pain, n.data->>'an' AS an, ${DISC("n")} AS disc
              FROM clinical_notes n WHERE n.kind = 'physio' AND ${APPT_DAY("n.")} = ${BKK_TODAY} ${wOr("n.branch_name", "n.author")} ${br ? "" : "AND $1::text IS NOT NULL"} ORDER BY n.created_at`, pn),
          // ผลงานเดือนนี้ต่อผู้บันทึก: ครั้ง · ชั่วโมงที่ทำ (นาทีที่แก้ไว้ > เช็คอินถึงบันทึก > นาทีที่บันทึก) · จำนวนเคส · ครั้งที่ทำแทน (ไม่ใช่ผู้รับผิดชอบหลักของคอร์ส)
          sql(`SELECT coalesce(n.author, '-') AS author, count(*)::int AS n,
                round(coalesce(sum(coalesce((n.data->>'minutes_fixed')::numeric, extract(epoch FROM v.done_at - v.checkin_at) / 60, (n.data->>'minutes')::numeric)), 0) / 60, 1)::float AS hours,
                count(DISTINCT n.data->>'course_id')::int AS cases,
                count(*) FILTER (WHERE c.therapist_id IS NOT NULL AND s.full_name IS DISTINCT FROM n.author)::int AS sub
              FROM clinical_notes n LEFT JOIN physio_visits v ON v.note_id = n.id
                LEFT JOIN physio_courses c ON c.id = n.data->>'course_id' LEFT JOIN staff_users s ON s.id = c.therapist_id
              WHERE n.kind = 'physio' AND date_trunc('month', n.created_at AT TIME ZONE 'Asia/Bangkok') = date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok') ${wOr("n.branch_name", "n.author")} ${br ? "" : "AND $1::text IS NOT NULL"} GROUP BY 1 ORDER BY 2 DESC`, pn),
        ]);
        const [{ d }] = (await sql(`SELECT ${BKK_TODAY}::text AS d`)) as { d: string }[];
        // ฝ่ายขาย/แคชเชียร์: บันทึกล่าสุดของเคสไม่มีเนื้อหาการรักษา
        const meta = physioMeta(me);
        const cases = meta ? (cases0 as Record<string, unknown>[]).map((c) => ({ ...c, evals: null, recent: ((c.recent ?? []) as Record<string, unknown>[]).map(stripPhysio) })) : cases0;
        const today = meta ? (today0 as Record<string, unknown>[]).map(stripPhysio) : today0;
        // เช็คอินวันนี้ที่ยังไม่ได้บันทึก (กำลังทำ)
        const visits = await sql(`SELECT id, course_id, therapist_id, therapist_name, ${HM("checkin_at")} AS at, to_char(checkin_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS iso
            FROM physio_visits WHERE note_id IS NULL AND (checkin_at AT TIME ZONE 'Asia/Bangkok')::date = ${BKK_TODAY} ${wOr("branch_name", "therapist_id")} ${br ? "" : "AND $1::text IS NOT NULL"} ORDER BY checkin_at`, pm);
        // บันทึกการฟื้นฟูของฉัน 90 วันล่าสุด (ปฏิทินใน KinApp: วันที่ผ่านมาบันทึกเคสไหนไปแล้ว)
        const mylog = await sql(`SELECT n.data->>'course_id' AS course_id, (${APPT_DAY("n.")})::text AS date, ${HM("n.created_at")} AS at, n.title, n.resident_name
            FROM clinical_notes n WHERE n.kind = 'physio' AND n.author = $1 AND n.created_at > now() - interval '90 days' ORDER BY n.created_at`, [me.name]);
        // ติดตามการส่งงาน (42 วันล่าสุด): บันทึกจริง · เช็คอินที่ไม่ได้บันทึก (วันก่อน ๆ) · วันที่จ่ายเคส/แก้แผนล่าสุด (จากบันทึกการใช้งาน · อ่านอย่างเดียว)
        const ids = (cases as { id: string }[]).map((c) => c.id);
        const [log, stale, assigned0, sheetRows] = await Promise.all([
          // by_id = นักบำบัดที่เช็คอินทำครั้งนั้นจริง (ไม่ใช่ผู้รับผิดชอบเคสปัจจุบัน · ย้ายเคสแล้วผลงานเดิมยังเป็นของคนเดิม)
          sql(`SELECT n.id, n.data->>'course_id' AS course_id, n.resident_name, n.author, ${DISC("n")} AS disc, (${APPT_DAY("n.")})::text AS date, ${HM("n.created_at")} AS at, n.title,
                n.resident_id, n.data->'sheet'->>'cell' AS cell, n.data->'sheet'->>'at' AS slot,
                n.data->'sheet'->>'service' AS service, n.data->'sheet'->>'no' AS sheet_no, (n.data->'sheet'->>'total')::int AS sheet_total,
                coalesce(n.data->>'by_id', (SELECT v.therapist_id FROM physio_visits v WHERE v.note_id = n.id LIMIT 1)) AS by_id
              FROM clinical_notes n WHERE n.kind = 'physio' AND n.created_at > now() - interval '42 days' ${wOr("n.branch_name", "n.author")} ${br ? "" : "AND $1::text IS NOT NULL"} ORDER BY n.created_at`, pn),
          sql(`SELECT course_id, resident_name, therapist_name, ((checkin_at AT TIME ZONE 'Asia/Bangkok')::date)::text AS date, ${HM("checkin_at")} AS at
              FROM physio_visits WHERE note_id IS NULL AND checkin_at > now() - interval '42 days' AND (checkin_at AT TIME ZONE 'Asia/Bangkok')::date < ${BKK_TODAY}
                ${wOr("branch_name", "therapist_id")} ${br ? "" : "AND $1::text IS NOT NULL"}`, pm),
          ids.length ? sql(`SELECT record_id AS course_id, ((max(at) AT TIME ZONE 'Asia/Bangkok')::date)::text AS date FROM audit_logs
              WHERE area = 'physio' AND action = 'update' AND (summary LIKE 'จ่ายเคสกายภาพ%' OR summary LIKE 'จ่ายเคสทีมฟื้นฟู%') AND record_id = ANY($1) GROUP BY record_id`, [ids]) : Promise.resolve([]),
          loadSheets(br, shiftDate(d, -42)),
        ]);
        // วันที่มีใน Google Sheet ใช้ตารางจากชีตแทนแผนในคอร์ส (lib/rehabSheet · ไม่บันทึกทับ)
        const sh = sheetRows.length ? applySheets(sheetRows, cases as unknown as (Parameters<typeof applySheets>[1][number])[], log as SheetLogRow[], d) : null;
        const early = new Map<string, string[]>();
        for (const l of log as { course_id: string | null; date: string }[]) if (l.course_id && l.date > d) early.set(l.course_id, [...(early.get(l.course_id) ?? []), l.date]);
        const shown = ((sh ? sh.cases : cases) as { id: string }[]).map((c) => (early.has(c.id) ? { ...c, early: early.get(c.id) } : c)), sheets = sh?.sheets, has = new Set((cases as { resident_id: string }[]).map((c) => c.resident_id));
        const waiting = sheetRows.flatMap((s) => sheetPeople(s.days, s.names, s.residents, has, d).map((x) => ({ ...x, branch: s.branch })));
        const assigned = sh ? [...(assigned0 as { course_id: string; date: string }[]), ...sh.assigned.filter((x) => !(assigned0 as { course_id: string }[]).some((y) => y.course_id === x.course_id))] : assigned0;
        // ตารางทั้งทีมใน KinApp (team=1 · ดึงเฉพาะตอนเปิดมุมมองนี้): นักบำบัดเห็นตารางเดียวกับหัวหน้า แต่ดูอย่างเดียว และไม่เห็นเหตุผลที่เพื่อนร่วมทีมไม่ว่าง
        const team = onlyMine(me) && q.get("team") === "1";
        if (onlyMine(me) && !team) {
          // นักบำบัด: คอร์สเป็นงานของทีม (ไม่มีการจ่ายเคสรายคน) · เห็นทุกเคสของสาขา + เคสข้ามสาขาที่มีชื่ออยู่
          // เช็คอินที่ค้าง (visits) ส่งของทุกคน ให้รู้ว่าเคสไหนมีคนกำลังทำ · ผลงานเดือนนี้ = ของตัวเอง
          // ช่วงไม่ว่างที่หัวหน้า/ผู้จัดการตั้งไว้ (ราวน์วอร์ด ประชุม ลา) · ส่งเฉพาะของตัวเอง ไม่เห็นวันลาของคนอื่น
          const blocks = await sql(`SELECT id, therapist_id, therapist_name, date::text AS date, start_min AS s, end_min AS e, reason, created_by AS by FROM physio_blocks
              WHERE therapist_id = $1 AND date BETWEEN ${BKK_TODAY} - 7 AND ${BKK_TODAY} + 400 ORDER BY date, start_min NULLS FIRST`, [me.id]).catch(() => []);
          const [tasks, off] = await Promise.all([taskBlocks([me.id], shiftDate(d, -7), shiftDate(d, 90)), offBlocks([me.id], shiftDate(d, -7), shiftDate(d, 90))]);
          return NextResponse.json({ waiting, cases: shown, therapists, today, month: (month as { author: string }[]).filter((m) => m.author === me.name),
            visits, mylog, log, stale, assigned, blocks: [...off.blocks, ...blocks, ...tasks, ...(sh?.blocks ?? []).filter((b) => b.therapist_id === me.id)], sheets, date: d });
        }
        // ช่วงไม่ว่างของนักบำบัด (ลา ป่วย ประชุม) · ยังไม่มีตาราง = ไม่มี
        const blocks = await sql(`SELECT id, therapist_id, therapist_name, date::text AS date, start_min AS s, end_min AS e, reason, created_by AS by FROM physio_blocks
            WHERE date BETWEEN ${BKK_TODAY} - 7 AND ${BKK_TODAY} + 400 ${br ? "AND (branch_name = $1 OR branch_name IS NULL)" : "AND $1::text IS NOT NULL"} ORDER BY date, start_min NULLS FIRST`, [br ?? "-"]).catch(() => []);
        const tids = (therapists as { id: string }[]).map((t) => t.id);
        const [hours, tasks, off] = await Promise.all([
          sql(`SELECT therapist_id, start_min AS s, end_min AS e, days FROM physio_hours`).catch(() => []),
          taskBlocks(tids, shiftDate(d, -7), shiftDate(d, 90), br),
          offBlocks(tids, shiftDate(d, -7), shiftDate(d, 90)),
        ]);
        const busy = [...off.blocks, ...blocks, ...tasks, ...(sh?.blocks ?? [])] as PhysioBlock[];
        if (team) return NextResponse.json({ waiting, sheets, cases: shown, therapists, today, month: [], visits, log, stale, assigned, blocks: hideReasons(busy, me.id), hrFailed: off.hrFailed, hours, date: d });
        return NextResponse.json({ waiting, sheets, cases: shown, therapists, today, month, visits, mylog, log, stale, assigned, blocks: busy, hrIds: off.hrIds, hrFailed: off.hrFailed, hours, date: d });
      }
      case "physio_history": {
        if (!canRead(me) && !canPhysio(me)) return forbidden();
        // course=note:<รหัสบันทึก> = ครั้งเดียวที่บันทึกโดยยังไม่มีคอร์ส
        const only = /^note:(.+)$/.exec(q.get("course") ?? "")?.[1];
        if (only) {
          const [n] = await sql(`SELECT n.branch_name, n.id, n.title, n.body, n.author, ${TH_AT("n.created_at")} AS at, n.data->>'pain' AS pain, n.data->>'adl' AS adl, n.data->>'mobility' AS mobility, n.data->>'plan' AS plan,
              n.data->'activities' AS activities, n.data->'vitals' AS vitals, n.data->>'cc' AS cc, n.data->>'pe' AS pe, n.data->'exam' AS exam, n.data->>'dx' AS dx, n.data->>'ix' AS ix, n.data->>'goal' AS goal, n.data->>'when' AS "when", n.data->>'an' AS an, ${DISC("n")} AS disc,
              (SELECT s.access_level FROM staff_users s WHERE s.full_name = n.author ORDER BY (coalesce(s.status, 'ทำงาน') = 'ทำงาน') DESC LIMIT 1) AS author_role,
              'note:' || n.id AS visit_id, NULL AS checkin, ${HM("n.created_at")} AS done, coalesce((n.data->>'minutes_fixed')::int, (n.data->>'minutes')::int) AS minutes, ${WORK_N("(n.data->>'work_img')")} AS work_n,
              n.data->>'edited_at' AS edited, n.data->>'edited_by' AS edited_by, to_char(n.created_at + interval '7 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS edit_until
            FROM clinical_notes n WHERE n.id = $1 AND n.kind = 'physio' AND n.data->>'nocourse' = 'true'`, [only]) as Record<string, unknown>[];
          if (!n) return bad("ไม่พบบันทึก", 404);
          if (scoped(me) && n.branch_name !== me.branch) return forbidden();
          return NextResponse.json({ items: physioMeta(me) ? [stripPhysio(n)] : [n], course: null });
        }
        const [c] = (await sql`SELECT id, branch_name, therapist_id, plan_slots, resident_name, resident_id, name, total, used FROM physio_courses WHERE id = ${q.get("course") ?? ""}`) as { id: string; branch_name: string; therapist_id: string | null; plan_slots: unknown; resident_name: string; name: string; total: number; used: number }[];
        if (!c) return bad("ไม่พบคอร์ส", 404);
        if (scoped(me) && c.branch_name !== me.branch && !inTeam(c, me.id)) return forbidden();
        const items = await sql(`SELECT n.id, n.title, n.body, n.author, ${TH_AT("n.created_at")} AS at, n.data->>'pain' AS pain, n.data->>'adl' AS adl, n.data->>'mobility' AS mobility, n.data->>'plan' AS plan,
              n.data->'activities' AS activities, n.data->'vitals' AS vitals, n.data->>'cc' AS cc, n.data->>'pe' AS pe, n.data->'exam' AS exam, n.data->>'dx' AS dx, n.data->>'ix' AS ix, n.data->>'goal' AS goal, n.data->>'when' AS "when", n.data->>'an' AS an, ${DISC("n")} AS disc,
              (SELECT s.access_level FROM staff_users s WHERE s.full_name = n.author ORDER BY (s.id = v.therapist_id) DESC NULLS LAST, (coalesce(s.status, 'ทำงาน') = 'ทำงาน') DESC LIMIT 1) AS author_role,
              v.id AS visit_id, ${CHECKIN("v.")}, ${HM("v.done_at")} AS done,
              coalesce((n.data->>'minutes_fixed')::int, round(extract(epoch FROM v.done_at - v.checkin_at) / 60)::int, (n.data->>'minutes')::int) AS minutes, ${WORK_N("v.work_photo")} AS work_n,
              n.data->>'edited_at' AS edited, n.data->>'edited_by' AS edited_by, n.data->'sign' AS sign,
              to_char(n.created_at + interval '7 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS edit_until
            FROM clinical_notes n LEFT JOIN physio_visits v ON v.note_id = n.id
            WHERE n.kind = 'physio' AND ${q.get("resident") && (c as { resident_id?: string | null }).resident_id ? "(n.data->>'course_id' = $1 OR n.resident_id = $2)" : "n.data->>'course_id' = $1"} ORDER BY n.created_at DESC LIMIT 200`, q.get("resident") && (c as { resident_id?: string | null }).resident_id ? [c.id, (c as { resident_id?: string | null }).resident_id] : [c.id]);
        return NextResponse.json({ items: physioMeta(me) ? (items as Record<string, unknown>[]).map(stripPhysio) : items, course: { name: c.name, total: c.total, used: c.used, branch: c.branch_name, resident: c.resident_name },
          ...(q.get("resident") && !physioMeta(me) ? { care: await careOf((c as { resident_id?: string | null }).resident_id) } : {}) });
      }
      case "procedures": {
        if (!canRead(me)) return forbidden();
        const o = await residentOf(me, q.get("resident") ?? "");
        if (!o.r) return o.res;
        const items = await sql(`SELECT id, title AS name, author, data, ${TH_AT("created_at")} AS at
          FROM resident_records WHERE resident_id = $1 AND kind = 'procedure' ORDER BY created_at DESC`, [o.r.id]);
        return NextResponse.json({ items });
      }
      case "records": {
        // ผลตรวจรายบุคคลชนิดเดียว (ไม่ส่งรูป · n = จำนวนรูป เปิดทีละรูปที่ record_photo)
        if (!canRead(me)) return forbidden();
        const kind = q.get("kind") ?? "";
        if (!(RECORD_KINDS as string[]).includes(kind)) return bad("ชนิดผลตรวจไม่ถูกต้อง");
        const o = await residentOf(me, q.get("resident") ?? "");
        if (!o.r) return o.res;
        let items: unknown[];
        try {
          // data (รายข้อของ ADL) อ่านผ่าน to_jsonb ให้ใช้ได้แม้ฐานข้อมูลยังไม่มีคอลัมน์ data
          items = await sql(`SELECT r.id, r.kind, r.rec_date::text AS date, r.title, r.score, r.note, r.author, ${TH_AT("r.created_at")} AS at,
              coalesce(json_array_length(CASE WHEN r.photos LIKE '[%' THEN r.photos::json END), 0) AS n, to_jsonb(r) -> 'data' AS data
            FROM resident_records r WHERE r.resident_id = $1 AND r.kind = $2 ORDER BY r.rec_date DESC NULLS LAST, r.created_at DESC LIMIT 200`, [o.r.id, kind]);
        } catch (e) {
          // ฐานข้อมูลยังไม่มีตาราง resident_records (ยังไม่ได้รัน db:setup) → หน้าแจ้ง "รอเปิดใช้" แทน error
          if (/resident_records/.test(String((e as Error).message))) return NextResponse.json({ items: [], canAdd: false, canDelete: false, notReady: true });
          throw e;
        }
        // ADL ต้องมีคอลัมน์ data (ALTER TABLE ใน db/schema.sql) · ยังไม่มี = ดูได้ แต่ซ่อนปุ่มบันทึกและแจ้งรออัปเดต (ไม่ให้กรอกทั้งฟอร์มแล้วบันทึกไม่ได้)
        const adlReady = kind !== "adl" || ((await sql`SELECT 1 FROM information_schema.columns WHERE table_name = 'resident_records' AND column_name = 'data'`) as unknown[]).length > 0;
        return NextResponse.json({ items: (items as { author: string | null }[]).map((x) => ({ ...x, mine: x.author === me.name })), canAdd: canRecordDoc(me) && adlReady, canDelete: isBoss(me) || can(me, "residents"), ...(adlReady ? {} : { notReady: true }) });
      }
      case "record_photo": {
        if (!canRead(me)) return forbidden();
        const [x] = (await sql`SELECT branch_name, photos FROM resident_records WHERE id = ${q.get("id") ?? ""}`) as { branch_name: string | null; photos: string | null }[];
        if (!x) return bad("ไม่พบรูป", 404);
        if (scoped(me) && x.branch_name !== me.branch) return forbidden();
        let list: unknown = [];
        try { list = JSON.parse(x.photos ?? "[]"); } catch { list = []; }
        const src = Array.isArray(list) ? String(list[Math.max(0, Number(q.get("i")) || 0)] ?? "") : "";
        return imageResponse(await loadFile(src));
      }
      case "physio_sign": {
        // ลายเซ็นผู้รับบริการ/ญาติของบันทึกการฟื้นฟู · สิทธิ์เดียวกับรูปงาน
        if (!canRead(me) && !canPhysio(me)) return forbidden();
        if (physioMeta(me)) return forbidden("ลายเซ็นดูได้เฉพาะทีมดูแลและนักบำบัด");
        const [n] = (await sql`SELECT n.branch_name, n.data->>'sign_img' AS img, c.therapist_id AS owner, c.plan_slots AS slots FROM clinical_notes n LEFT JOIN physio_courses c ON c.id = n.data->>'course_id' WHERE n.id = ${q.get("note") ?? ""} AND n.kind = 'physio'`) as { branch_name: string; img: string | null; owner: string | null; slots: unknown }[];
        if (!n?.img) return bad("ไม่พบลายเซ็น", 404);
        if (scoped(me) && n.branch_name !== me.branch && !inTeam({ therapist_id: n.owner, plan_slots: n.slots }, me.id)) return forbidden();
        return imageResponse(await loadFile(n.img), "ไม่พบลายเซ็น");
      }
      case "physio_photo": {
        if (!canRead(me) && !canPhysio(me)) return forbidden();
        if (physioMeta(me)) return forbidden("รูปการฟื้นฟูดูได้เฉพาะทีมดูแลและนักบำบัด");
        const work = q.get("kind") === "work", ofNote = /^note:(.+)$/.exec(q.get("visit") ?? "")?.[1];
        const [v] = (ofNote ? await sql`SELECT branch_name, '' AS checkin_photo, data->>'work_img' AS work_photo, data->>'by_id' AS therapist_id, NULL AS owner, NULL AS slots FROM clinical_notes WHERE id = ${ofNote} AND kind = 'physio'`
          : await sql`SELECT v.branch_name, v.checkin_photo, v.work_photo, v.therapist_id, c.therapist_id AS owner, c.plan_slots AS slots FROM physio_visits v LEFT JOIN physio_courses c ON c.id = v.course_id WHERE v.id = ${q.get("visit") ?? ""}`) as { branch_name: string; checkin_photo: string; work_photo: string | null; therapist_id: string | null; owner: string | null; slots: unknown }[];
        if (!v) return bad("ไม่พบรูป", 404);
        if (scoped(me) && v.branch_name !== me.branch && v.therapist_id !== me.id && !inTeam({ therapist_id: v.owner, plan_slots: v.slots }, me.id)) return forbidden();
        // รูปงาน: JSON array (หลายรูป) หรือ data URL เดียว (แบบเดิม) · i = ลำดับรูป
        let src = String((work ? v.work_photo : v.checkin_photo) ?? "");
        if (work && src.startsWith("[")) { try { src = String((JSON.parse(src) as string[])[Math.max(0, Number(q.get("i")) || 0)] ?? ""); } catch { src = ""; } }
        return imageResponse(await loadFile(src));
      }
      case "physio_today": {
        if (!canRead(me) && !canPhysio(me)) return forbidden();
        const br = scoped(me) ? me.branch : q.get("branch") || null;
        const today = await sql(`SELECT n.resident_name, n.author, to_char(n.created_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS at, n.data->>'pain' AS pain
            FROM clinical_notes n WHERE n.kind = 'physio' AND (n.created_at AT TIME ZONE 'Asia/Bangkok')::date = ${BKK_TODAY} ${br ? "AND n.branch_name = $1" : ""} ORDER BY n.created_at`, br ? [br] : []);
        return NextResponse.json({ today: physioMeta(me) ? (today as Record<string, unknown>[]).map(stripPhysio) : today });
      }
      case "resident": {
        // ผู้มีสิทธิ์งานกายภาพแต่ไม่ได้ดูข้อมูลการดูแล (ฝ่ายขาย/แคชเชียร์): เฉพาะส่วนกายภาพ = คอร์ส บันทึกการฟื้นฟู และการเช็คอิน · ไม่ส่งแบบประเมิน บันทึกอื่น หรือเวชภัณฑ์
        const physioOnly = !canRead(me) && canPhysio(me);
        if (!canRead(me) && !physioOnly) return forbidden();
        const o = await residentOf(me, q.get("id") ?? "");
        if (!o.r) return o.res;
        const id = o.r.id;
        if (physioOnly) {
          const [notes, courses, visits] = await Promise.all([
            sql(`SELECT id, kind, title, body, data - 'sign_img' - 'work_img' AS data, status, author, ${TH_AT("created_at")} AS at FROM clinical_notes WHERE resident_id = $1 AND kind = 'physio' ORDER BY created_at DESC LIMIT 300`, [id]),
            sql(`SELECT id, name, total, used, price::float, status, created_by, ${billedId} AS invoice_id, ${TH_AT("created_at")} AS at, therapist_id, therapist_name, plan_days, plan_time, plan_minutes, plan_dates, plan_slots, coalesce((SELECT v.status = 'ชำระแล้ว' FROM invoices v WHERE v.id = physio_courses.invoice_id), false) AS paid, ${LIFE("physio_courses")},
              coalesce((SELECT json_object_agg(s.id, s.access_level) FROM staff_users s WHERE s.id = physio_courses.therapist_id OR ${slotHas("physio_courses.plan_slots", "s.id")}), '{}') AS team_roles FROM physio_courses WHERE resident_id = $1 ORDER BY created_at DESC`, [id]),
            sql(`SELECT id, note_id, ${CHECKIN()}, ${HM("done_at")} AS done, round(extract(epoch FROM done_at - checkin_at) / 60)::int AS minutes, ${WORK_N("work_photo")} AS work_n
                FROM physio_visits WHERE resident_id = $1 AND note_id IS NOT NULL${NOTE_VISITS}`, [id]),
          ]);
          // ฝ่ายขาย/แคชเชียร์: บันทึกการฟื้นฟูเหลือแค่ครั้งที่ วันเวลา ผู้ทำ นาที · การเช็คอินไม่ส่งรหัส (เปิดรูปไม่ได้)
          const meta = physioMeta(me);
          return NextResponse.json({ admission: null, notes: meta ? (notes as Record<string, unknown>[]).map(stripPhysio) : notes, courses: await sheetUsed(o.r.branch_name, (await withInvoice(courses as { id: string; invoice_id: string | null }[])) as unknown as { id: string; used: number; carry: number | null }[]), supplies: [],
            visits: meta ? (visits as Record<string, unknown>[]).map((v) => ({ ...v, id: null, work_n: 0 })) : visits, contractAllergy: null, physioOnly: true, meta });
        }
        const [adm] = (await sql(`SELECT data, assessed_by, ${TH_AT("updated_at")} AS at FROM resident_admissions WHERE resident_id = $1`, [id])) as Record<string, unknown>[];
        // author_role = ตำแหน่งของผู้บันทึก (จับคู่ชื่อในทีม · คนที่ยังทำงานก่อน) ใช้ต่อท้ายชื่อ เช่น นภา (ผู้ช่วยพยาบาล)
        const notes = await sql(`SELECT n.id, n.kind, n.title, n.body, n.data - 'sign_img' - 'work_img' AS data, n.status, n.author, ${TH_AT("n.created_at")} AS at,
            (SELECT s.access_level FROM staff_users s WHERE s.full_name = n.author ORDER BY (coalesce(s.status, 'ทำงาน') = 'ทำงาน') DESC LIMIT 1) AS author_role
            FROM clinical_notes n WHERE n.resident_id = $1 ORDER BY n.created_at DESC LIMIT 300`, [id]);
        const courses = await sql(`SELECT id, name, total, used, price::float, status, created_by, ${billedId} AS invoice_id, ${TH_AT("created_at")} AS at, therapist_id, therapist_name, plan_days, plan_time, plan_minutes, plan_dates, plan_slots, coalesce((SELECT v.status = 'ชำระแล้ว' FROM invoices v WHERE v.id = physio_courses.invoice_id), false) AS paid, ${LIFE("physio_courses")},
              coalesce((SELECT json_object_agg(s.id, s.access_level) FROM staff_users s WHERE s.id = physio_courses.therapist_id OR ${slotHas("physio_courses.plan_slots", "s.id")}), '{}') AS team_roles FROM physio_courses WHERE resident_id = $1 ORDER BY created_at DESC`, [id]);
        const supplies = await sql(`SELECT id, item_name, unit, qty, price::float, issued_by, ${billedId} AS invoice_id, ${TH_AT("created_at")} AS at FROM supply_issues WHERE resident_id = $1 ORDER BY created_at DESC LIMIT 200`, [id]);
        // เช็คอิน/รูปงานของบันทึกการฟื้นฟู (ไม่ส่งรูป · เปิดดูทีละรูป)
        const visits = await sql(`SELECT id, note_id, ${CHECKIN()}, ${HM("done_at")} AS done, round(extract(epoch FROM done_at - checkin_at) / 60)::int AS minutes, ${WORK_N("work_photo")} AS work_n
            FROM physio_visits WHERE resident_id = $1 AND note_id IS NOT NULL${NOTE_VISITS}`, [id]);
        // ค่าเริ่มต้นช่องแพ้ยา/แพ้อาหารในแบบประเมินแรกรับ จากสัญญาล่าสุด
        const [fromContract] = (await sql(`SELECT drug_allergy, food_allergy, regular_meds, hospital, employer_name, relationship, employer_phone FROM contracts WHERE (resident_id = $1 OR (resident_id IS NULL AND resident_name = $2)) AND coalesce(status, '') <> 'ยกเลิกสัญญา' ORDER BY created_at DESC LIMIT 1`, [id, o.r.full_name])) as { drug_allergy: string | null; food_allergy: string | null; regular_meds: string | null; hospital: string | null; employer_name: string | null; relationship: string | null; employer_phone: string | null }[];
        return NextResponse.json({ admission: adm ?? null, notes, courses: await sheetUsed(o.r.branch_name, (await withInvoice(courses as { id: string; invoice_id: string | null }[])) as unknown as { id: string; used: number; carry: number | null }[]), supplies, visits, contractAllergy: fromContract ?? null, chronic: o.r.chronic_diseases ?? null });
      }
      case "courses": {
        if (!canRead(me) && !can(me, "billing") && !can(me, "dashboard")) return forbidden();
        const br = scoped(me) ? me.branch : q.get("branch") || null;
        const rows = await sql(`SELECT c.id, c.resident_name, c.branch_name, c.name, c.total, c.used, coalesce(c.price, 0)::float AS price, c.status, c.created_by, ${carrySql("c")} AS carry, ${SHEET_BEFORE("c")} AS from_sheet,
            NOT ${unbilledSql("c.invoice_id")} AS billed, to_char(c.created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS day,
            (SELECT to_char(max(n.created_at) AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') FROM clinical_notes n WHERE n.kind = 'physio' AND n.data->>'course_id' = c.id) AS last_used,
            (SELECT coalesce(json_agg(json_build_object('d', to_char(n.created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD'), 'an', n.data->>'an') ORDER BY n.created_at), '[]'::json) FROM clinical_notes n WHERE n.kind = 'physio' AND n.data->>'course_id' = c.id) AS uses
          FROM physio_courses c ${br ? "WHERE c.branch_name = $1" : ""} ORDER BY c.created_at DESC LIMIT 500`, br ? [br] : []);
        return NextResponse.json({ items: await sheetUsed(br, rows as { id: string; used: number; carry: number | null }[]) });
      }
      case "own_supplies": {
        // เวชภัณฑ์ของผู้ป่วย (ญาตินำมา) · ?resident=ID = คนเดียว (รายการ + ประวัติ 100 ครั้งล่าสุด) · ไม่ส่ง = ทุกคนในสาขา (หน้าตรวจสอบ)
        if (!canRead(me) && !can(me, "app.pharmacy")) return forbidden();
        const rid = q.get("resident") ?? "";
        if (rid) {
          const o = await residentOf(me, rid);
          if (!o.r) return o.res;
          const items = await sql(`SELECT id, name, unit, stock::float, note, ${TH_AT("updated_at")} AS at FROM resident_supplies WHERE resident_id = $1 ORDER BY (stock > 0) DESC, name`, [o.r.id]);
          const moves = await sql(`SELECT id, supply_id, name, unit, kind, qty::float, stock_after::float, note, by_name, ${TH_AT("created_at")} AS at FROM resident_supply_moves WHERE resident_id = $1 ORDER BY created_at DESC LIMIT 100`, [o.r.id]);
          return NextResponse.json({ items, moves });
        }
        const br = scoped(me) ? me.branch : null;
        const items = await sql(`SELECT s.id, s.branch_name, s.resident_id, s.resident_name, r.room, s.name, s.unit, s.stock::float, ${TH_AT("s.updated_at")} AS at,
            (SELECT ${TH_AT("m.created_at")} FROM resident_supply_moves m WHERE m.supply_id = s.id AND m.kind = 'ตรวจนับ' ORDER BY m.created_at DESC LIMIT 1) AS counted_at
          FROM resident_supplies s LEFT JOIN residents r ON r.id = s.resident_id
          WHERE coalesce(r.status, '') NOT LIKE 'ย้ายออก%' ${br ? "AND s.branch_name = $1" : ""} ORDER BY s.resident_name, s.name LIMIT 2000`, br ? [br] : []);
        return NextResponse.json({ items });
      }
      case "supplies": {
        if (!canRead(me) && !can(me, "app.pharmacy")) return forbidden();
        const rows = scoped(me)
          ? await sql`SELECT id, branch_name, name, unit, price::float, stock FROM supply_items WHERE branch_name = ${me.branch} ORDER BY name`
          : await sql`SELECT id, branch_name, name, unit, price::float, stock FROM supply_items ORDER BY branch_name, name`;
        return NextResponse.json({ items: rows });
      }
      case "home": {
        // การ์ด "สิ่งที่ต้องทำวันนี้" หน้าแรก · ชุดเดียวกับแถบ "ต้องจัดการ" ในภาพรวมและรายงาน (lib/attention.ts) · ผู้บริหารนับทุกสาขา
        return NextResponse.json(await attention(me, scoped(me) ? me.branch : null));
      }
      case "unbilled": {
        if (!can(me, "billing") && !can(me, "contracts")) return forbidden();
        const o = await residentOf(me, q.get("resident") ?? "");
        if (!o.r) return o.res;
        const rows = await sql(`SELECT id, item_name, unit, qty, price::float, ${TH_AT("created_at")} AS at FROM supply_issues WHERE resident_id = $1 AND ${unbilledSql("invoice_id")} ORDER BY created_at`, [o.r.id]);
        const courses = await sql(`SELECT id, name, total, price::float, ${TH_AT("created_at")} AS at FROM physio_courses WHERE resident_id = $1 AND ${unbilledSql("invoice_id")} AND coalesce(price, 0) > 0 ORDER BY created_at`, [o.r.id]);
        // ยาจากคลังยากลางที่เบิกให้ผู้ป่วยแล้วยังไม่เรียกเก็บ · ยาที่ยังไม่มีราคาขายขึ้นเป็นราคา 0 ให้แคชเชียร์กำหนดราคา (ไม่หายเงียบ)
        const meds = await sql(`SELECT m.id, d.name || CASE WHEN m.price IS NULL THEN ' (ยังไม่มีราคา)' ELSE '' END AS name, d.unit, (-m.delta)::float AS qty, coalesce(m.price, 0)::float AS price, ${TH_AT("m.created_at")} AS at
          FROM stock_moves m JOIN stock_drugs d ON d.id = m.drug_id
          WHERE m.resident_id = $1 AND m.reason = 'เบิกให้ผู้ป่วย' AND ${unbilledSql("m.invoice_id")} ORDER BY m.created_at`, [o.r.id]);
        // กายภาพที่ทำโดยยังไม่มีคอร์ส: แคชเชียร์กำหนดราคาตอนออกใบแจ้งหนี้
        const sessions = await sql(`SELECT id, ${TH_AT("created_at")} AS at FROM clinical_notes WHERE resident_id = $1 AND kind = 'physio' AND data->>'nocourse' = 'true' AND ${unbilledSql("invoice_id")} ORDER BY created_at`, [o.r.id]);
        return NextResponse.json({ items: rows, courses, meds, sessions });
      }
      case "doc_file": {
        if (!can(me, "official-docs")) return forbidden();
        const [d] = (await sql`SELECT file_name, file_data, branch_name FROM official_documents WHERE id = ${q.get("id") ?? ""}`) as Record<string, string>[];
        if (!d?.file_data) return bad("ยังไม่มีไฟล์แนบ", 404);
        if (scoped(me) && d.branch_name && d.branch_name !== me.branch) return forbidden();
        return NextResponse.json({ name: d.file_name, data: await loadFile(d.file_data) });
      }
      case "doc_settings": {
        const rows = (await sql`SELECT key, value FROM doc_settings`) as { key: string; value: string }[];
        return NextResponse.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
      }
      default:
        return bad("unknown op");
    }
  } catch (e) {
    console.error("[api/clinic]", e);
    return bad("database error", 500);
  }
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return unauthorized();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    switch (b.op) {
      case "handover_add": {
        if (readOnlyRole(me.role) || !(can(me, "app.staff") || can(me, "residents"))) return forbidden();
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        const topic = String(b.topic ?? ""), detail = String(b.detail ?? "").trim();
        if (!HANDOVER_TYPES.includes(topic) || !detail || detail.length > 4000) return bad("ตรวจสอบหัวข้อและรายละเอียดส่งเวร");
        const id = randomUUID(), r = o.r;
        await sql(`INSERT INTO shift_handovers (id, resident_id, resident_name, branch_name, topic_type, detail, written_by, written_at, sort_order)
          VALUES ($1,$2,$3,$4,$5,$6,$7,${TH_AT("now()")},$8)`, [id, r.id, r.full_name, r.branch_name, topic, detail, me.name, Date.now()]);
        await audit(req, me, [{ area: "staff-handover", action: "create", recordId: id, branch: r.branch_name, summary: `ส่งเวร · ${topic} · ${r.full_name}` }]);
        return NextResponse.json({ ok: true, id });
      }
      case "procedure_add": {
        if (!canRead(me) || !canNurseNote(me) || readOnlyRole(me.role)) return forbidden();
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        const { qty, price } = b;
        const name = typeof b.name === "string" ? b.name.trim() : "";
        const unit = String(b.unit ?? "ครั้ง").trim(), code = String(b.code ?? "");
        if (!name || name.length > 250 || !unit || unit.length > 60 || code.length > 40) return bad("ตรวจสอบชื่อและหน่วยหัตถการ");
        if (typeof qty !== "number" || !Number.isSafeInteger(qty) || qty < 1 ||
            typeof price !== "number" || price < 0 || Math.round(price * 100) / 100 !== price ||
            !Number.isSafeInteger(qty * Math.round(price * 100))) return bad("ตรวจสอบจำนวนและราคาต่อหน่วย");
        const id = randomUUID(), r = o.r;
        await sql(`INSERT INTO resident_records (id, resident_id, resident_name, branch_name, kind, rec_date, title, author, data)
          VALUES ($1,$2,$3,$4,'procedure',${BKK_TODAY},$5,$6,$7::jsonb)`,
          [id, r.id, r.full_name, r.branch_name, name, me.name, JSON.stringify({ qty, price, unit, code })]);
        await audit(req, me, [{ area: "records", action: "create", recordId: id, branch: r.branch_name, summary: `บันทึกหัตถการ ${name} × ${qty} · ${r.full_name}` }]);
        return NextResponse.json({ ok: true, id });
      }
      case "record_add": {
        // ผลตรวจ 1 ครั้ง: วันที่ (ไม่เกินวันนี้) หัวข้อ คะแนน (TMSE 0–30) รูปไม่เกิน 6 รูป บันทึก · ต้องมีรูป คะแนน หรือบันทึกอย่างน้อย 1 อย่าง
        if (!canRecordDoc(me)) return forbidden("บันทึกผลตรวจได้เฉพาะพยาบาลและนักบำบัด");
        const kind = String(b.kind ?? "") as RecordKind;
        if (!(RECORD_KINDS as string[]).includes(kind)) return bad("ชนิดผลตรวจไม่ถูกต้อง");
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        const [{ d: today }] = (await sql(`SELECT ${BKK_TODAY}::text AS d`)) as { d: string }[];
        const date = String(b.date ?? "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return bad("วันที่ไม่ถูกต้อง (ไม่เกินวันนี้)");
        const photos = (Array.isArray(b.photos) ? b.photos : []).map(imgOf).filter(Boolean);
        if (photos.length > 6) return bad("แนบรูปได้ไม่เกิน 6 รูป");
        const title = String(b.title ?? "").trim().slice(0, 200);
        const sc = RECORDS[kind].score;
        // TMSE ติ๊กรายข้อ: เซิร์ฟเวอร์นับคะแนนเอง (ไม่เชื่อคะแนนจากเครื่อง) และสรุปรายด้าน + ข้อที่ทำไม่ได้ไว้ต้นบันทึก
        const tm = kind === "tmse" && Array.isArray(b.tmse) ? Array.from(new Set((b.tmse as unknown[]).map(String))).filter((x) => TMSE_IDS.includes(x)) : null;
        const free = String(b.note ?? "").trim();
        const note = (tm ? tmseSummary(tm) + (free ? `
${free}` : "") : free).slice(0, 4000);
        // ADL: Barthel / MORSE รายข้อ · เซิร์ฟเวอร์รวมคะแนนเอง · ทำอย่างน้อย 1 แบบทดสอบ และแบบที่เริ่มทำต้องตอบครบทุกข้อ
        let adl: AdlData | null = null;
        if (kind === "adl") {
          const src = b.tests && typeof b.tests === "object" ? (b.tests as Record<string, unknown>) : {};
          adl = {};
          for (const k of ADL_TESTS) {
            const r = scoreTest(TESTS[k], src[k]);
            if (!hasDetail(r.d)) continue;
            if (r.total === null) return bad(`${ptMeasure(k)?.label ?? k} ยังตอบไม่ครบ (${r.got}/${r.of} ข้อ)`);
            adl[k] = { a: r.d.a ?? [], total: r.total };
          }
          if (!Object.keys(adl).length) return bad("กรุณาทำแบบทดสอบอย่างน้อย 1 อย่าง (Barthel Index หรือ MORSE)");
        }
        const score = tm ? tm.length : adl ? adl.barthel?.total ?? null : sc && String(b.score ?? "").trim() !== "" ? Number(b.score) : null;
        if (sc && score !== null && (!Number.isInteger(score) || score < 0 || score > sc.max)) return bad(`คะแนนต้องอยู่ระหว่าง 0–${sc.max}`);
        if (!photos.length && !note && score === null && !adl) return bad("กรุณาแนบรูป ใส่คะแนน หรือเขียนบันทึกอย่างน้อย 1 อย่าง");
        const id = randomUUID();
        const saved = await Promise.all(photos.map((p) => saveFile(p, "records")));
        if (adl) {
          // บันทึก ADL ต้องมีคอลัมน์ data (ALTER TABLE ใน db/schema.sql) · ยังไม่ได้อัปเดตฐานข้อมูล → แจ้งให้รอ ไม่ใช่ error
          try {
            await sql`INSERT INTO resident_records (id, resident_id, resident_name, branch_name, kind, rec_date, title, score, photos, note, author, data)
              VALUES (${id}, ${o.r.id}, ${o.r.full_name}, ${o.r.branch_name}, ${kind}, ${date}, ${title || null}, ${score}, ${JSON.stringify(saved)}, ${note || null}, ${me.name}, ${JSON.stringify(adl)}::jsonb)`;
          } catch (e) {
            if (/column "data"/.test(String((e as Error).message))) return bad("บันทึก ADL พร้อมใช้หลังผู้ดูแลระบบอัปเดตฐานข้อมูล");
            throw e;
          }
        } else await sql`INSERT INTO resident_records (id, resident_id, resident_name, branch_name, kind, rec_date, title, score, photos, note, author)
          VALUES (${id}, ${o.r.id}, ${o.r.full_name}, ${o.r.branch_name}, ${kind}, ${date}, ${title || null}, ${score}, ${JSON.stringify(saved)}, ${note || null}, ${me.name})`;
        const scoreText = adl ? ADL_TESTS.filter((k) => adl![k]).map((k) => ` ${ptMeasure(k)?.label ?? k} ${adl![k]!.total}`).join("") : score !== null ? ` ${score} คะแนน` : "";
        await audit(req, me, [{ area: "records", action: "create", recordId: id, branch: o.r.branch_name, summary: `${RECORDS[kind].title}${title ? ` ${title}` : ""}${scoreText} · ${o.r.full_name}` }]);
        return NextResponse.json({ ok: true, id });
      }
      case "record_delete": {
        const [x] = (await sql`SELECT id, kind, title, author, branch_name, resident_name FROM resident_records WHERE id = ${String(b.id ?? "")}`) as { id: string; kind: RecordKind; title: string | null; author: string | null; branch_name: string | null; resident_name: string }[];
        if (!x) return bad("ไม่พบรายการ", 404);
        if (scoped(me) && x.branch_name !== me.branch) return forbidden();
        if (x.author !== me.name && !isBoss(me) && !can(me, "residents")) return forbidden("ลบได้เฉพาะผู้บันทึกหรือผู้จัดการสาขา");
        await sql`DELETE FROM resident_records WHERE id = ${x.id}`;
        await audit(req, me, [{ area: "records", action: "delete", recordId: x.id, branch: x.branch_name, summary: `ลบ${RECORDS[x.kind]?.title ?? "ผลตรวจ"}${x.title ? ` ${x.title}` : ""} · ${x.resident_name}` }]);
        return NextResponse.json({ ok: true });
      }
      case "admission": {
        if (!canRead(me)) return forbidden();
        // บันทึกแรกรับ: พยาบาล (สิทธิ์ เขียนบันทึกพยาบาล · หัวหน้าพยาบาล ผู้จัดการ) และทีมฟื้นฟู (สิทธิ์ บันทึกการฟื้นฟู)
        if (!canAdmission(me)) return forbidden("บันทึกแรกรับได้เฉพาะพยาบาลและทีมฟื้นฟู");
        // 2 แท็บ (18 ธ.ค. 2569): part = nur แรกรับพยาบาล (เฉพาะพยาบาล) · doc = Admission แพทย์ · ส่งเฉพาะช่องของแท็บตัวเอง แล้วรวมกับข้อมูลเดิม (อีกแท็บไม่หาย)
        //  ไม่ส่ง part = หน้าเว็บรุ่นก่อน (ส่งทั้งฟอร์ม) → นับเป็นแรกรับพยาบาล
        const part: AdmPart | null = b.part === "nur" || b.part === "doc" ? b.part : null;
        if ((part ?? "nur") === "nur" && !canNurseNote(me)) return forbidden("แรกรับพยาบาลบันทึกได้เฉพาะพยาบาล (สิทธิ์ เขียนบันทึกพยาบาล)");
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        const raw = obj(b.data) as Record<string, unknown>, allow = part ? new Set(partKeys(part)) : null;
        const clean = Object.fromEntries(Object.entries(raw).filter(([k, v]) => !k.startsWith("_") && (!allow || allow.has(k)) && (typeof v === "string" || typeof v === "number")).map(([k, v]) => [k, String(v).slice(0, 4000)]));
        const data = JSON.stringify(clean);
        if (data.length > 60000) return bad("ข้อมูลยาวเกินไป");
        const p = part ?? "nur";
        await sql(`INSERT INTO resident_admissions (resident_id, branch_name, data, assessed_by, updated_at)
            VALUES ($1, $2, $3::jsonb || jsonb_build_object('_${p}_at', ${TH_AT("now()")}, '_${p}_by', $4::text), $4, now())
          ON CONFLICT (resident_id) DO UPDATE SET data = ${part ? "resident_admissions.data || " : ""}EXCLUDED.data, assessed_by = EXCLUDED.assessed_by, updated_at = now()`,
          [o.r.id, o.r.branch_name, data, me.name]);
        await audit(req, me, [{ area: "admissions", action: "update", recordId: o.r.id, summary: `${ADM_PARTS[p].label} · ${o.r.full_name}`, branch: o.r.branch_name }]);
        return NextResponse.json({ ok: true });
      }
      case "note": {
        if (!canRead(me)) return forbidden();
        const kind = String(b.kind ?? "");
        if (!(NOTE_KINDS as readonly string[]).includes(kind)) return bad("ประเภทบันทึกไม่ถูกต้อง");
        if (kind === "physio" && !can(me, "physio.record")) return forbidden("บันทึกการฟื้นฟูได้เฉพาะนักบำบัด (สิทธิ์ บันทึกการฟื้นฟู)");
        if (NURSE_NOTE_KINDS.includes(kind) && !canNurseNote(me)) return forbidden("บันทึกพยาบาลเขียนได้เฉพาะพยาบาล (สิทธิ์ เขียนบันทึกพยาบาล) · เขียนบันทึกผู้ช่วยพยาบาลแทนได้");
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        // รับเข้าใหม่ที่ยังไม่บันทึกแรกรับ: Nurse Note / Problem list / บันทึกผู้ช่วยพยาบาล ต้องรอพยาบาลบันทึกแรกรับก่อน (ฉีดอินซูลิน ใบส่งต่อ กายภาพ ไม่ติด)
        if (INTAKE_FIRST.includes(kind) && await needsIntake(o.r.id)) return bad("ต้องบันทึกแรกรับก่อน · ให้พยาบาลบันทึกประวัติและประเมินแรกรับแล้วจึงเขียนบันทึกนี้ได้", 409);
        const title = text(b.title, 200), body = text(b.body, 4000);
        if (!title && !body) return bad("กรุณากรอกรายละเอียดบันทึก");
        const id = randomUUID();
        await sql`INSERT INTO clinical_notes (id, resident_id, resident_name, branch_name, kind, title, body, data, status, author)
                  VALUES (${id}, ${o.r.id}, ${o.r.full_name}, ${o.r.branch_name}, ${kind}, ${title || null}, ${body || null}, ${JSON.stringify(obj(b.data))}::jsonb, ${text(b.status, 40) || null}, ${me.name})`;
        await audit(req, me, [{ area: "clinical", action: "create", recordId: id, summary: `${NOTE_LABEL[kind as NoteKind] ?? kind} · ${o.r.full_name}${title ? ` · ${title}` : ""}`, branch: o.r.branch_name }]);
        return NextResponse.json({ ok: true, id });
      }
      case "note_status": case "note_delete": {
        if (!canRead(me)) return forbidden();
        const [n] = (await sql`SELECT id, resident_name, branch_name, author, kind FROM clinical_notes WHERE id = ${String(b.id ?? "")}`) as Record<string, string>[];
        if (!n) return bad("ไม่พบบันทึก", 404);
        if (scoped(me) && n.branch_name !== me.branch) return forbidden();
        if (b.op === "note_status" && NURSE_NOTE_KINDS.includes(n.kind) && !canNurseNote(me)) return forbidden("เปลี่ยนสถานะปัญหาได้เฉพาะพยาบาล (สิทธิ์ เขียนบันทึกพยาบาล)");
        if (b.op === "note_delete") {
          if (n.author !== me.name && !canManage(me)) return forbidden("ลบได้เฉพาะบันทึกที่ตัวเองเขียน");
          await sql`DELETE FROM clinical_notes WHERE id = ${n.id}`;
          await audit(req, me, [{ area: "clinical", action: "delete", recordId: n.id, summary: `${n.kind} · ${n.resident_name}`, branch: n.branch_name }]);
        } else {
          await sql`UPDATE clinical_notes SET status = ${text(b.status, 40)}, updated_at = now() WHERE id = ${n.id}`;
        }
        return NextResponse.json({ ok: true });
      }
      case "course": {
        // ขายคอร์ส = ผู้มีสิทธิ์ใบแจ้งหนี้และใบเสร็จ (ผู้จัดการสาขา ผู้บริหาร ฝ่ายขาย/แคชเชียร์) · ซื้อแล้วออกใบแจ้งหนี้ต่อได้ทันที
        if (!can(me, "billing")) return forbidden("ขายคอร์สได้เฉพาะผู้จัดการสาขาหรือฝ่ายขาย");
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        const total = Math.floor(Number(b.total)), price = Math.max(0, Number(b.price) || 0), why = text(b.freeReason, 200);
        let name = text(b.name, 120);
        if (!name || !(total > 0 && total <= 500)) return bad("กรุณากรอกชื่อคอร์สและจำนวนครั้ง (1–500)");
        // คอร์สฟรีปลดล็อกการบันทึกการฟื้นฟูโดยไม่ต้องออกใบแจ้งหนี้ · อนุญาตเฉพาะผู้จัดการพร้อมเหตุผล
        if (!price) {
          if (!physioBoss(me)) return bad("กรุณากรอกราคาคอร์ส · คอร์สฟรีต้องให้ผู้จัดการสาขาเป็นผู้บันทึก");
          if (!why) return bad("กรุณาระบุเหตุผลที่ให้คอร์สฟรี");
          name = `${name} (ฟรี: ${why})`.slice(0, 200);
        }
        // รหัสในใบราคา (เลือกคอร์สจากใบราคา)
        const code = text(b.priceCode, 20) || null;
        const id = randomUUID();
        await sql`INSERT INTO physio_courses (id, resident_id, resident_name, branch_name, name, total, price, created_by, price_code) VALUES (${id}, ${o.r.id}, ${o.r.full_name}, ${o.r.branch_name}, ${name}, ${total}, ${price}, ${me.name}, ${code})`;
        await audit(req, me, [{ area: "physio", action: "create", recordId: id, summary: `คอร์ส ${name} ${total} ครั้ง${code ? ` (${code})` : ""} · ${o.r.full_name}`, branch: o.r.branch_name }]);
        return NextResponse.json({ ok: true, id });
      }
      case "course_carry": {
        // คอร์สยกมา: ซื้อและทำไปบ้างแล้วก่อนใช้ระบบ · ตั้งจำนวนทั้งคอร์สและครั้งแรกที่จะทำในระบบ · ราคา 0 (ไม่ออกใบ ไม่นับยอดขาย) · ไม่มีวันหมดอายุ
        // แก้หรือลบได้จนกว่าจะมีบันทึกหรือเช็คอินครั้งแรกในระบบ (หลังจากนั้นเลขครั้งในบันทึกอ้างจำนวนนี้แล้ว)
        if (!physioBoss(me) && !can(me, "physio.assign")) return forbidden("เพิ่มคอร์สยกมาได้เฉพาะผู้จัดการสาขา แคชเชียร์ และหัวหน้าทีมฟื้นฟู");
        const cid = text(b.courseId, 80);
        const fresh = (t: string) => `${carrySql(t)} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clinical_notes n WHERE n.kind = 'physio' AND n.data->>'course_id' = ${t}.id) AND NOT EXISTS (SELECT 1 FROM physio_visits v WHERE v.course_id = ${t}.id)`;
        const [was] = cid ? ((await sql(`SELECT id, resident_id, resident_name, branch_name, name, total, used, (${fresh("c")}) AS fresh FROM physio_courses c WHERE id = $1`, [cid])) as { id: string; resident_id: string; resident_name: string; branch_name: string; name: string; total: number; used: number; fresh: boolean }[]) : [];
        if (cid && !was) return bad("ไม่พบคอร์ส", 404);
        if (was && scoped(me) && was.branch_name !== me.branch) return forbidden();
        const LOCKED = "คอร์สนี้มีการบันทึกหรือเช็คอินในระบบแล้ว แก้หรือลบไม่ได้ · ถ้าไม่ทำต่อให้ใช้ ปิดคอร์ส";
        if (was && !was.fresh) return bad(LOCKED, 409);
        if (was && b.remove === true) {
          const gone = await sql(`DELETE FROM physio_courses c WHERE id = $1 AND ${fresh("c")} RETURNING id`, [was.id]);
          if (!gone.length) return bad(LOCKED, 409);
          await audit(req, me, [{ area: "physio", action: "delete", recordId: was.id, summary: `ลบคอร์สยกมา ${was.name} ${was.used}/${was.total} · ${was.resident_name}`, branch: was.branch_name, before: { name: was.name, total: was.total, used: was.used } }]);
          return NextResponse.json({ ok: true });
        }
        const name = text(b.name, 120), total = Number(b.total), next = Number(b.next), used = next - 1;
        if (!name) return bad("กรุณากรอกชื่อคอร์ส");
        if (!Number.isInteger(total) || total < 1 || total > 500) return bad("จำนวนครั้งทั้งคอร์สต้องเป็น 1–500");
        if (!Number.isInteger(next) || next < 1 || next > total) return bad(`ครั้งแรกที่จะทำในระบบต้องอยู่ระหว่าง 1–${total}`);
        if (was) {
          const done = await sql(`UPDATE physio_courses c SET name = $2, total = $3, used = $4, created_by = $5 WHERE id = $1 AND ${fresh("c")} RETURNING id`, [was.id, name, total, used, carryBy(used, me.name)]);
          if (!done.length) return bad(LOCKED, 409);
          await audit(req, me, [{ area: "physio", action: "update", recordId: was.id, summary: `แก้คอร์สยกมา ${was.name} ${was.used}/${was.total} → ${name} ${used}/${total} · ${was.resident_name}`, branch: was.branch_name, before: { name: was.name, total: was.total, used: was.used }, after: { name, total, used } }]);
          return NextResponse.json({ ok: true, id: was.id });
        }
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        const id = randomUUID();
        if (!(await addCarry(id, o.r, name, total, used, me.name))) return bad(`${o.r.full_name} มีคอร์สยกมา ${name} ${total} ครั้งอยู่แล้ว · แก้ที่คอร์สเดิม หรือตั้งชื่อให้ต่างกัน`, 409);
        await audit(req, me, [{ area: "physio", action: "create", recordId: id, summary: `คอร์สยกมา ${name} ${total} ครั้ง · ใช้ไปก่อนเข้าระบบ ${used} · เริ่มครั้งที่ ${next} · ${o.r.full_name}`, branch: o.r.branch_name }]);
        return NextResponse.json({ ok: true, id });
      }
      case "course_use": {
        if (!can(me, "physio.record")) return forbidden("บันทึกการฟื้นฟูได้เฉพาะนักบำบัด (สิทธิ์ บันทึกการฟื้นฟู)");
        const [c] = (await sql(`SELECT id, name, branch_name, resident_id, resident_name, therapist_id, plan_days, plan_dates, plan_slots, plan_minutes, used, total, created_by,
          (created_at AT TIME ZONE 'Asia/Bangkok')::date::text AS created_day, to_char(expires_on, 'YYYY-MM-DD') AS exp, ${BKK_TODAY}::text AS today FROM physio_courses WHERE id = $1`, [String(b.courseId ?? "")])) as (Parameters<typeof schedOf>[0] & {
          id: string; name: string; branch_name: string; resident_id: string; resident_name: string; therapist_id: string | null;
          exp: string | null; today: string; created_day: string; used: number; total: number; created_by: string | null; plan_minutes: number | null;
        })[];
        if (!c) return bad("ไม่พบคอร์ส", 404);
        if (scoped(me) && c.branch_name !== me.branch && !inTeam(c, me.id)) return forbidden();
        if (c.exp && c.exp < c.today) return bad(expiredMsg(c.exp), 409);
        const day = appointmentDay(b.forDate, c.today);
        if (!day) return bad("วันนัดไม่ถูกต้อง");
        const otherDay = day !== c.today;
        // ตรวจช่องนัดอีกครั้งก่อนตัดยอด เผื่อชีตเปลี่ยนบริการระหว่างเปิดแบบบันทึก
        let sheet;
        if (b.slot) {
          const slot = obj(b.slot), [st] = await loadSheets(c.branch_name, day);
          const days = st?.days.filter((d) => d.date === day) ?? [];
          const appt = days.length ? resolve(days, st.names, await casesOf(c.branch_name), st.residents, true).placed.find((p) => p.cell === slot.cell) : undefined;
          if (!appt || appt.course !== c.id || !sameSheetSlot(appt, slot)) return bad("นัดหรือคอร์สในชีตเปลี่ยนแล้ว · ปิดแล้วเปิดตารางใหม่", 409);
          const duplicate = await sql(`SELECT 1 FROM clinical_notes n WHERE n.kind = 'physio' AND n.resident_id = $1
            AND ${APPT_DAY("n.")} = $2::date AND n.data->'sheet'->>'cell' = $3 LIMIT 1`, [c.resident_id, day, appt.cell]);
          if (duplicate.length) return bad("นัดช่องนี้มีบันทึกแล้ว · ไม่ตัดคอร์สซ้ำ", 409);
          const at = `${String(Math.floor(appt.s / 60)).padStart(2, "0")}:${String(appt.s % 60).padStart(2, "0")}`;
          sheet = { cell: appt.cell, service: appt.service, no: appt.no, total: appt.total, at };
        }
        if (otherDay && b.visitId) return bad("ไม่สามารถใช้เช็คอินของวันนี้กับนัดวันอื่นได้");
        if (otherDay && !sheet) {
          const fromSheet = (await sheetCovers(c.branch_name, [day])).has(day);
          // แผนรายสัปดาห์ไม่ใช่นัดก่อนเปิดคอร์ส ส่วนชีตอาจมีนัดจริงก่อนผูกคอร์ส
          const scheduled = fromSheet ? await sheetSlots(c.branch_name, c.id, day) : day >= c.created_day && onDate(schedOf(c), day);
          if (!scheduled) return bad("ไม่พบนัดวันนั้นของคอร์สนี้ · ปิดแล้วเปิดตารางใหม่", 409);
        }
        /** อายุคอร์ส: ตั้งวันหมดอายุตอนตัดครั้งแรก (คอร์สที่ขาย · คอร์สจากใบไม่มีวันหมดอายุ) */
        const life = !c.exp && Number(c.used) === 0 && !String(c.created_by ?? "").startsWith(AUTO_BY) && !String(c.created_by ?? "").startsWith(`${CARRY_BY} `) ? courseLifeMonths(Number(c.total)) : 0;
        // นักบำบัด: บันทึกได้เลย ไม่ต้องเช็คอินก่อน (22 ธ.ค. 2569) · รูปงานไม่บังคับ (25 ธ.ค. 2569) · เช็คอินค้างไว้ = ผูกกับเช็คอินนั้น
        // รูปงาน 0–10 รูป (เก็บเป็น JSON array ในช่อง work_photo)
        const photos = (Array.isArray(b.photos) ? b.photos : [b.photo]).map(imgOf).filter(Boolean).slice(0, 10);
        let visitId = text(b.visitId, 80);
        const field = otherDay || isTherapist(me.role) || !!visitId || b.direct === true;
        if (field) {
          if (visitId) {
            const [v] = (await sql`SELECT id FROM physio_visits WHERE id = ${visitId} AND course_id = ${c.id} AND note_id IS NULL AND therapist_id = ${me.id}`) as { id: string }[];
            if (!v) return bad("การเช็คอินนี้บันทึกหรือยกเลิกไปแล้ว · ปิดหน้านี้แล้วเปิดใหม่", 409);
          } else {
            // เช็คอินค้างวันนี้: ของฉัน = ใช้ต่อ · ของคนอื่น = กำลังทำอยู่ ไม่ให้ซ้อน
            const live = (await sql(`SELECT id, therapist_id, therapist_name AS name FROM physio_visits WHERE course_id = $1 AND note_id IS NULL
                AND (checkin_at AT TIME ZONE 'Asia/Bangkok')::date = ${BKK_TODAY}`, [c.id])) as { id: string; therapist_id: string | null; name: string | null }[];
            const other = live.find((v) => v.therapist_id !== me.id);
            if (other) return bad(`${other.name || "นักบำบัดคนอื่น"} กำลังทำเคสนี้อยู่ (เช็คอินแล้ว ยังไม่บันทึก)`, 409);
            visitId = otherDay ? "" : live[0]?.id ?? "";
            // ไม่มีเช็คอิน: กันกดซ้ำ/ส่งซ้ำจนตัดคอร์สเกิน (วันละ 1 ครั้งต่อคอร์ส เหมือนปุ่มใน KinApp)
            if (!visitId) {
              // ชีตลงนัดคอร์สนี้ 2 นัดในวันเดียว (เช่น PT และ OT) = บันทึกได้ครบตามจำนวนนัด · nth = ครั้งที่เท่าไรของวันนี้ที่กำลังบันทึก
              const nth = Number(b.nth) || 1;
              const dups = (await sql(`SELECT author, ${HM("created_at")} AS at FROM clinical_notes WHERE kind = 'physio' AND data->>'course_id' = $1
                  AND ${APPT_DAY()} = $2::date ORDER BY created_at DESC`, [c.id, day])) as { author: string | null; at: string }[], dup = dups[0];
              if (dup && (nth !== dups.length + 1 || nth > (await sheetSlots(c.branch_name, c.id, day)))) return bad(`${otherDay ? `นัด${dayLabel(day)} บันทึกแล้ว` : "คอร์สนี้บันทึกแล้ววันนี้"} ${dup.at} น.${dup.author ? ` โดย ${dup.author}` : ""} · ไม่ตัดคอร์สซ้ำ`, 409);
            }
          }
        }
        /** บันทึกโดยไม่ได้เช็คอิน: นาทีที่ทำ = ที่กรอก (ไม่กรอก = ตามแผน) */
        const direct = field && !visitId, askMin = Math.round(Number(obj(b.data).minutes)) || Number(c.plan_minutes) || 60, mins = Math.min(300, Math.max(1, askMin));
        const workPhoto = photos.length ? JSON.stringify(await Promise.all(photos.map((p) => saveFile(p, "physio")))) : null, by = await doneBy(me, b.forId, b.disc);
        // ซื้อคอร์สแล้วทำกายภาพได้ทันที ไม่ต้องรอใบแจ้งหนี้ (หน้าจอบอกสถานะ: ยังไม่ออกใบ / รอชำระ / ชำระแล้ว)
        // ตัดครั้งในคำสั่งเดียว กันสองเครื่องกดพร้อมกันจนเกินจำนวน
        // ลายเซ็นผู้รับบริการ/ญาติ (ไม่บังคับ): ข้อมูลผู้เซ็นอยู่ใน data.sign · รูปอยู่ใน data.sign_img (ไม่ส่งไปกับรายการบันทึก · เปิดดูที่ op=physio_sign)
        const sg = obj(b.sign), signPng = imgOf(sg.img);
        const sign = signPng ? { sign: { by: text(sg.by, 20) === "ญาติ" ? "ญาติ" : "ผู้รับบริการ", name: text(sg.name, 80) || null }, sign_img: await saveFile(signPng, "physio-sign") } : {};
        // นับยอดตั้งต้นจากชีตถึงก่อนวันนัด เพื่อไม่นับนัดย้อนหลังครั้งนี้ซ้ำ
        const before = Math.max(Number(c.used), (await startsOf(c.branch_name, day < c.today ? day : c.today)).get(c.id)?.used ?? 0);
        const done = (await sql`UPDATE physio_courses SET used = greatest(used, ${before}::int) + 1, status = CASE WHEN greatest(used, ${before}::int) + 1 >= total THEN 'ครบแล้ว' ELSE status END,
                                  expires_on = CASE WHEN ${life}::int > 0 AND used = 0 AND expires_on IS NULL THEN (${c.today}::date + make_interval(months => ${life}::int))::date ELSE expires_on END
                                WHERE id = ${c.id} AND used = ${c.used}::int AND greatest(used, ${before}::int) < total AND (expires_on IS NULL OR expires_on >= ${c.today}::date)
                                RETURNING used, total, to_char(expires_on, 'YYYY-MM-DD') AS expires_on`) as { used: number; total: number; expires_on: string | null }[];
        if (!done.length) return bad("ยอดคอร์สเปลี่ยนไป ใช้ครบ หรือหมดอายุแล้ว · โหลดตารางใหม่ก่อนบันทึก", 409);
        const skip = done[0].used === before + 1 ? before - Number(c.used) : 0;
        const id = randomUUID();
        await sql`INSERT INTO clinical_notes (id, resident_id, resident_name, branch_name, kind, title, body, data, author)
                  VALUES (${id}, ${c.resident_id}, ${c.resident_name}, ${c.branch_name}, 'physio', ${`${c.name} ครั้งที่ ${done[0].used}/${done[0].total}`}, ${text(b.body, 4000) || null},
                          ${JSON.stringify({ ...physioData(obj(b.data)), ...(direct ? { minutes: mins } : {}), course_id: c.id, ...(sheet ? { sheet } : {}), ...(otherDay ? { for_date: day } : {}), session: done[0].used, ...(skip > 0 ? { before: skip } : {}), disc: by.disc, ...sign })}::jsonb, ${me.name})`;
        const an = await numberSession(id).catch((e) => { console.error("numberSession", e); return null; });
        if (visitId) await sql`UPDATE physio_visits SET note_id = ${id}, work_photo = ${workPhoto}, done_at = now() WHERE id = ${visitId} AND note_id IS NULL`;
        // ไม่ได้เช็คอิน: เก็บครั้งนี้ไว้ด้วย (รูปงาน คนทำ นาที) · checkin_photo ว่าง = ไม่มีรูปเช็คอิน
        if (direct) await sql`INSERT INTO physio_visits (id, course_id, resident_id, resident_name, branch_name, therapist_id, therapist_name, checkin_photo, checkin_at, work_photo, note_id, done_at)
            VALUES (${randomUUID()}, ${c.id}, ${c.resident_id}, ${c.resident_name}, ${c.branch_name}, ${by.id}, ${by.name}, '', now() - make_interval(mins => ${mins}::int), ${workPhoto}, ${id}, now())`;
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, summary: `ใช้คอร์ส ${c.name} ครั้งที่ ${done[0].used}/${done[0].total}${skip > 0 ? ` (นับต่อจาก ${before} ครั้งในชีต)` : ""}${appointmentAudit(day, c.today)}${an ? ` · ${an}` : ""} · ${c.resident_name}${life && done[0].expires_on ? ` · เริ่มนับอายุคอร์ส ${life} เดือน ใช้ได้ถึง ${done[0].expires_on}` : ""}`, branch: c.branch_name }]);
        return NextResponse.json({ ok: true, used: done[0].used, total: done[0].total, expires_on: done[0].expires_on, an });
      }
      case "physio_checkin": {
        if (!can(me, "physio.record")) return forbidden("เช็คอินทีมฟื้นฟูได้เฉพาะนักบำบัด");
        const [c] = (await sql`SELECT id, resident_id, resident_name, branch_name, name, used, total, therapist_id, plan_slots, plan_days, plan_dates,
            to_char(expires_on, 'YYYY-MM-DD') AS exp, coalesce(expires_on < (now() AT TIME ZONE 'Asia/Bangkok')::date, false) AS expired FROM physio_courses WHERE id = ${String(b.courseId ?? "")}`) as Record<string, string & number>[];
        if (!c) return bad("ไม่พบคอร์ส", 404);
        if ((c as unknown as { expired: boolean }).expired) return bad(expiredMsg(c.exp), 409);
        if (scoped(me) && c.branch_name !== me.branch && !inTeam(c, me.id)) return forbidden("เคสนี้อยู่ต่างสาขาและไม่ได้จ่ายให้คุณ");
        // งานของทีม: นักบำบัดในสาขาเช็คอินเคสไหนก็ได้ (ไม่ต้องเป็นนัดของตัวเอง) · กันทำซ้อน: มีคนอื่นเช็คอินค้างวันนี้ = รอคนนั้นบันทึกก่อน
        const [busy] = (await sql(`SELECT therapist_name AS name FROM physio_visits WHERE course_id = $1 AND therapist_id <> $2 AND note_id IS NULL
            AND (checkin_at AT TIME ZONE 'Asia/Bangkok')::date = ${BKK_TODAY} LIMIT 1`, [c.id, me.id])) as { name: string }[];
        if (busy) return bad(`${busy.name || "นักบำบัดคนอื่น"} กำลังทำเคสนี้อยู่ (เช็คอินแล้ว ยังไม่บันทึก)`, 409);
        if (Number(c.used) >= Number(c.total)) return bad("คอร์สนี้ใช้ครบจำนวนครั้งแล้ว", 409);
        const shot = imgOf(b.photo);
        if (!shot) return bad("กรุณาถ่ายรูปเช็คอิน");
        const photo = await saveFile(shot, "physio");
        // เช็คอินซ้ำวันเดียวกัน (ยังไม่บันทึก) = ถ่ายรูปใหม่และเริ่มเวลาใหม่
        const again = (await sql(`UPDATE physio_visits SET checkin_photo = $1, checkin_at = now() WHERE course_id = $2 AND therapist_id = $3 AND note_id IS NULL
            AND (checkin_at AT TIME ZONE 'Asia/Bangkok')::date = ${BKK_TODAY} RETURNING id, ${HM("checkin_at")} AS at`, [photo, c.id, me.id])) as { id: string; at: string }[];
        const row = again[0] ?? ((await sql(`INSERT INTO physio_visits (id, course_id, resident_id, resident_name, branch_name, therapist_id, therapist_name, checkin_photo)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, ${HM("checkin_at")} AS at`, [randomUUID(), c.id, c.resident_id, c.resident_name, c.branch_name, me.id, me.name, photo])) as { id: string; at: string }[])[0];
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, summary: `เช็คอินทีมฟื้นฟู ${c.resident_name} · ${c.name} ครั้งที่ ${Number(c.used) + 1}/${c.total} · ${row.at}`, branch: c.branch_name }]);
        return NextResponse.json({ ok: true, visitId: row.id, at: row.at });
      }
      case "physio_checkin_cancel": {
        if (!can(me, "physio.record")) return forbidden();
        const gone = (await sql`DELETE FROM physio_visits WHERE id = ${text(b.visitId, 80)} AND therapist_id = ${me.id} AND note_id IS NULL RETURNING course_id, resident_name, branch_name`) as { course_id: string; resident_name: string; branch_name: string }[];
        if (!gone.length) return bad("ไม่พบเช็คอินที่ยกเลิกได้", 404);
        await audit(req, me, [{ area: "physio", action: "delete", recordId: gone[0].course_id, summary: `ยกเลิกเช็คอินทีมฟื้นฟู ${gone[0].resident_name}`, branch: gone[0].branch_name }]);
        return NextResponse.json({ ok: true });
      }
      case "course_reassign": {
        if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จ่ายเคสทีมฟื้นฟู");
        const from = text(b.fromId, 80), to = text(b.toId, 80);
        if (!from || !to || from === to) return bad("กรุณาเลือกนักบำบัดที่จะรับเคสแทน");
        const [t] = (await sql`SELECT full_name FROM staff_users WHERE id = ${to}`) as { full_name: string }[];
        if (!t) return bad("ไม่พบนักบำบัดที่จะรับเคส", 404);
        // ย้ายเฉพาะเคสที่ยังเหลือครั้ง · ผู้ที่ไม่ใช่ผู้บริหาร = เฉพาะสาขาตัวเอง · ผู้บริหารเลือกสาขาได้ (ว่าง = ทุกสาขา)
        // ผู้รับผิดชอบหลัก = from → to · คนทำประจำวัน/ทำแทน (plan_slots) ที่เป็น from → to · คนที่กลายเป็นคนเดียวกับผู้รับผิดชอบหลักไม่ต้องเก็บซ้ำ
        const rbr = scoped(me) ? me.branch : text(b.branch, 80) || null;
        const list = (await sql(`SELECT id, name, resident_name, branch_name, therapist_id, therapist_name, plan_slots FROM physio_courses
            WHERE used < total AND (therapist_id = $1 OR ${slotHas("plan_slots", "$1")}) ${rbr ? "AND branch_name = $2" : ""}`, rbr ? [from, rbr] : [from])) as { id: string; name: string; resident_name: string; branch_name: string; therapist_id: string | null; therapist_name: string | null; plan_slots: PlanSlots | null }[];
        const swap = (m: Record<string, { id: string; name: string }> | undefined, owner: string | null) => {
          const out = Object.fromEntries(Object.entries(m ?? {}).map(([k, v]) => [k, v.id === from ? { id: to, name: t.full_name } : v]).filter(([, v]) => (v as { id: string }).id !== owner));
          return Object.keys(out).length ? out : undefined;
        };
        const moved: typeof list = [];
        for (const k of list) {
          const owner = k.therapist_id === from ? to : k.therapist_id, oname = k.therapist_id === from ? t.full_name : k.therapist_name;
          const dow = swap(k.plan_slots?.dow, owner), date = swap(k.plan_slots?.date, owner);
          const skip = k.plan_slots?.skip?.length ? k.plan_slots.skip : undefined;
          const rqk = Object.fromEntries(Object.entries(k.plan_slots?.req ?? {}).filter(([, v]) => v.by.id !== from));
          const req = Object.keys(rqk).length ? rqk : undefined;
          const tm = (k.plan_slots?.team ?? []).map((v) => (v.id === from ? { id: to, name: t.full_name } : v)).filter((v, i, arr) => arr.findIndex((y) => y.id === v.id) === i);
          const team = tm.length > 1 ? tm : undefined;
          // เก็บนัดเพิ่ม/เวลาเฉพาะวัน (add · at) ไว้ด้วย
          const slots = packSlots({ ...(k.plan_slots ?? {}), dow, date, skip, req, team });
          await sql`UPDATE physio_courses SET therapist_id = ${owner}, therapist_name = ${oname}, plan_slots = ${slots ? JSON.stringify(slots) : null}::jsonb WHERE id = ${k.id}`;
          moved.push(k);
        }
        if (!moved.length) return bad("ไม่มีเคสที่ย้ายได้", 404);
        const [f0] = (await sql`SELECT full_name FROM staff_users WHERE id = ${from}`) as { full_name: string }[];
        await audit(req, me, moved.map((m) => ({ area: "physio", action: "update", recordId: m.id, branch: m.branch_name,
          summary: `จ่ายเคสทีมฟื้นฟู ${m.name} · ${m.resident_name}: ย้ายจาก ${f0?.full_name ?? "-"} → ${t.full_name} (ย้ายเคสทั้งหมด)` })));
        await Promise.all([
          pushTo([to], { title: `ได้รับเคสทีมฟื้นฟูเพิ่ม ${moved.length} เคส`, body: `ย้ายมาจาก ${f0?.full_name ?? "-"} · ${moved.slice(0, 3).map((m) => m.resident_name).join(", ")}${moved.length > 3 ? " …" : ""}`, url: "/staff", tag: "physio-reassign" }),
          pushTo([from], { title: `เคสทีมฟื้นฟูถูกย้าย ${moved.length} เคส`, body: `ย้ายไปให้ ${t.full_name}`, url: "/staff", tag: "physio-reassign" }),
        ]);
        return NextResponse.json({ ok: true, moved: moved.length });
      }
      case "course_extend": {
        // ต่ออายุคอร์สที่มีวันหมดอายุ: ผู้จัดการสาขา/ผู้บริหาร · วันที่ใหม่ต้องไม่ก่อนวันนี้ · เหตุผลบังคับ · เก็บเดิม→ใหม่ในประวัติการใช้งาน
        if (!isBoss(me)) return forbidden("ต่ออายุคอร์สได้เฉพาะผู้จัดการสาขาหรือผู้บริหาร");
        const why = text(b.reason, 200), until = String(b.until ?? "");
        if (!why) return bad("กรุณาระบุเหตุผลที่ต่ออายุ");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) return bad("กรุณาเลือกวันที่ใช้ได้ถึง");
        const [c] = (await sql`SELECT id, name, resident_name, branch_name, used, total, to_char(expires_on, 'YYYY-MM-DD') AS exp, ${until}::date < (now() AT TIME ZONE 'Asia/Bangkok')::date AS past FROM physio_courses WHERE id = ${String(b.courseId ?? "")}`) as { id: string; name: string; resident_name: string; branch_name: string; used: number; total: number; exp: string | null; past: boolean }[];
        if (!c) return bad("ไม่พบคอร์ส", 404);
        if (scoped(me) && c.branch_name !== me.branch) return forbidden();
        if (!c.exp) return bad("คอร์สนี้ไม่มีวันหมดอายุ", 409);
        if (c.used >= c.total) return bad("คอร์สนี้ใช้ครบหรือปิดไปแล้ว", 409);
        if (c.past) return bad("วันที่ใช้ได้ถึงต้องไม่ก่อนวันนี้");
        await sql`UPDATE physio_courses SET expires_on = ${until}::date WHERE id = ${c.id}`;
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, branch: c.branch_name,
          summary: `ต่ออายุคอร์ส ${c.name} · ${c.resident_name}: ใช้ได้ถึง ${c.exp} → ${until} · เหตุผล ${why}`, before: { expires_on: c.exp }, after: { expires_on: until } }]);
        return NextResponse.json({ ok: true, until });
      }
      case "course_close": {
        // ปิดคอร์ส: total = ครั้งที่ใช้ไปแล้ว (หายจากทุกรายการคอร์สที่ยังเหลือครั้ง) · เก็บจำนวนเดิมและเหตุผลไว้ในชื่อคอร์ส (แบบเดียวกับคอร์สฟรี) · ล้างนัดและทีม
        // ผู้จัดการสาขา ผู้บริหาร ฝ่ายขาย/แคชเชียร์ (สิทธิ์ใบแจ้งหนี้และใบเสร็จ) · เก็บชื่อผู้ปิด วันที่ไทย และเวลาไว้กับคอร์ส
        if (!can(me, "billing")) return forbidden("ปิดคอร์สได้เฉพาะผู้จัดการสาขาหรือฝ่ายขาย");
        const why = text(b.reason, 200);
        if (!why) return bad("กรุณาระบุเหตุผลที่ปิดคอร์ส");
        const [c] = (await sql`SELECT id, name, resident_name, branch_name, used, total, therapist_id, therapist_name, plan_slots, plan_days, plan_dates, plan_time, plan_minutes FROM physio_courses WHERE id = ${String(b.courseId ?? "")}`) as { id: string; name: string; resident_name: string; branch_name: string; used: number; total: number; therapist_id: string | null; therapist_name: string | null; plan_slots: PlanSlots | null; plan_days: number[] | null; plan_dates: string[] | null; plan_time: string | null; plan_minutes: number | null }[];
        if (!c) return bad("ไม่พบคอร์ส", 404);
        if (scoped(me) && c.branch_name !== me.branch) return forbidden();
        if (c.used >= c.total) return bad("คอร์สนี้ใช้ครบหรือปิดไปแล้ว", 409);
        if (c.used === 0) return bad("คอร์สนี้ยังไม่เคยใช้ · ใช้ปุ่ม ยกเลิกคอร์ส แทน (ถ้าออกใบแจ้งหนี้แล้ว ให้แคชเชียร์ยกเลิกใบก่อน)", 409);
        const left = c.total - c.used;
        const name = `${c.name} (ปิดคอร์ส: ${why.replace(/[()]/g, "")} · ซื้อ ${c.total} ครั้ง ใช้ ${c.used} · ปิดโดย ${me.name} ${thNowText()})`.slice(0, 400);
        const done = (await sql`UPDATE physio_courses SET total = used, status = 'ปิดคอร์ส', name = ${name}, plan_days = NULL, plan_dates = NULL, plan_slots = NULL, plan_time = NULL, plan_minutes = NULL
            WHERE id = ${c.id} AND used < total AND used = ${c.used} RETURNING id`) as { id: string }[];
        if (!done.length) return bad("คอร์สเพิ่งมีการบันทึก · กรุณาเปิดใหม่แล้วลองอีกครั้ง", 409);
        const team = teamOf(c);
        if (team.length) await pushTo(team.map((t) => t.id), { title: "ปิดคอร์สทีมฟื้นฟู", body: `${c.resident_name} · ยกเลิกนัดที่เหลือ ${left} ครั้ง · ${why}`, url: "/staff", tag: `physio-${c.id}` });
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, branch: c.branch_name,
          summary: `ปิดคอร์ส ${c.name} · ${c.resident_name}: ใช้ ${c.used}/${c.total} · ยกเลิก ${left} ครั้ง · เหตุผล ${why}`,
          before: { name: c.name, total: c.total, used: c.used, therapist: c.therapist_name, days: c.plan_days, dates: c.plan_dates, time: c.plan_time, team: c.plan_slots }, after: { name, total: c.used, status: "ปิดคอร์ส" } }]);
        return NextResponse.json({ ok: true, left });
      }
      case "slot_request": {
        // นักบำบัดขอคนแทนนัดของตัวเอง (ป่วย ลา ติดงาน) · แจ้งผู้จัดการ/ฝ่ายขายของสาขา · cancel = ถอนคำขอของตัวเอง
        if (!can(me, "physio.record")) return forbidden("ขอคนแทนได้เฉพาะนักบำบัด");
        const [c] = (await sql`SELECT id, name, resident_name, branch_name, therapist_id, therapist_name, plan_days, plan_dates, plan_time, plan_slots FROM physio_courses WHERE id = ${String(b.courseId ?? "")} AND used < total`) as { id: string; name: string; resident_name: string; branch_name: string; therapist_id: string | null; therapist_name: string | null; plan_days: number[] | null; plan_dates: string[] | null; plan_time: string | null; plan_slots: PlanSlots | null }[];
        if (!c) return bad("ไม่พบนัดนี้", 404);
        const date = String(b.date ?? ""), cancel = b.cancel === true;
        const [{ d: todayIso }] = (await sql(`SELECT ${BKK_TODAY}::text AS d`)) as { d: string }[];
        // วันที่ใช้ Google Sheet: ดูนัดจากชีต (คำขอยังเก็บในคอร์ส)
        const shs = /^\d{4}-\d{2}-\d{2}$/.test(date) && (await sheetCovers(c.branch_name, [date])).size ? await loadSheets(c.branch_name, date) : [];
        const all = shs.length ? (await sql`SELECT id, resident_id, resident_name, branch_name, name, total, used, therapist_id, therapist_name, plan_days, plan_dates, plan_time, plan_minutes, plan_slots FROM physio_courses WHERE branch_name = ${c.branch_name} AND used < total`) as unknown as (SheetCase & typeof c & { plan_minutes: number | null })[] : [];
        const v = shs.length ? applySheets(shs, all, [], todayIso).cases.find((x) => x.id === c.id) ?? c : c;
        if (!v.therapist_id || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayIso || !onDate(schedOf(v), date)) return bad("ขอคนแทนได้เฉพาะนัดวันนี้หรือวันข้างหน้า");
        const rq = { ...(c.plan_slots?.req ?? {}) };
        if (cancel) {
          if (rq[date]?.by.id !== me.id) return forbidden("ถอนได้เฉพาะคำขอของคุณ");
          delete rq[date];
        } else {
          if (whoOn(v, date)?.id !== me.id) return forbidden("ขอคนแทนได้เฉพาะนัดของคุณ");
          const reason = text(b.reason, 200);
          if (!reason) return bad("กรุณาระบุเหตุผลที่ขอคนแทน");
          rq[date] = { by: { id: me.id, name: me.name }, reason, at: thNowText() };
        }
        const { req: _old, ...rest } = c.plan_slots ?? {};
        const slots = { ...rest, ...(Object.keys(rq).length ? { req: rq } : {}) };
        await sql`UPDATE physio_courses SET plan_slots = ${Object.keys(slots).length ? JSON.stringify(slots) : null}::jsonb WHERE id = ${c.id}`;
        const when = `${["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."][dowOf(date)]} ${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))} ${timeOn(v, date)} น.`;
        if (!cancel) {
          // คนที่จัดคนแทนได้ในสาขา: ผู้จัดการสาขา ฝ่ายขาย/แคชเชียร์ หรือคนที่ได้สิทธิ์จ่ายเคสรายคน
          const boss = (await sql`SELECT id FROM staff_users WHERE coalesce(status, 'ทำงาน') = 'ทำงาน' AND branch_name = ${c.branch_name}
              AND (access_level IN ('Branch Admin', 'Cashier') OR 'physio.assign' = ANY(coalesce(permissions, '{}')))`) as { id: string }[];
          if (boss.length) await pushTo(boss.map((x) => x.id), { title: "ขอคนแทนทีมฟื้นฟู", body: `${me.name} · ${c.resident_name} · ${when} · ${rq[date].reason}`, url: "/", tag: `physio-req-${c.id}-${date}` });
        }
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, branch: c.branch_name,
          summary: cancel ? `ถอนคำขอคนแทนทีมฟื้นฟู ${c.resident_name} วันที่ ${date}` : `ขอคนแทนทีมฟื้นฟู ${c.resident_name} วันที่ ${date}: ${rq[date].reason}` }]);
        return NextResponse.json({ ok: true });
      }
      case "slot_cancel": {
        // ยกเลิกนัดวันเดียว (เลือกวันผิด / ผู้รับบริการไม่สะดวก) · วันอื่นไม่เปลี่ยน · ไม่นับเป็นการจ่ายเคสใหม่
        if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จ่ายเคสทีมฟื้นฟู");
        const [c] = (await sql`SELECT id, name, resident_name, branch_name, therapist_id, therapist_name, plan_days, plan_dates, plan_time, plan_slots FROM physio_courses WHERE id = ${String(b.courseId ?? "")} AND used < total`) as { id: string; name: string; resident_name: string; branch_name: string; therapist_id: string | null; therapist_name: string | null; plan_days: number[] | null; plan_dates: string[] | null; plan_time: string | null; plan_slots: PlanSlots | null }[];
        if (!c) return bad("ไม่พบคอร์สที่จ่ายเคสแล้ว", 404);
        if (scoped(me) && c.branch_name !== me.branch) return forbidden();
        const date = String(b.date ?? "");
        const [{ d: todayIso }] = (await sql(`SELECT ${BKK_TODAY}::text AS d`)) as { d: string }[];
        if (/^\d{4}-\d{2}-\d{2}$/.test(date)) { if ((await sheetCovers(c.branch_name, [date])).size) return bad(SHEET_LOCK, 409); }
        if (!c.therapist_id) return bad("ไม่พบคอร์สที่จ่ายเคสแล้ว", 404);
        const explicitPlan = !!c.plan_dates?.length;
        const onPlan = onDate(schedOf(c), date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayIso || !onPlan) return bad("ยกเลิกได้เฉพาะนัดวันนี้หรือวันข้างหน้า");
        const who = whoOn(c, date);
        const when = `${["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."][dowOf(date)]} ${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))} ${timeOn(c, date)} น.`;
        const dmap = { ...(c.plan_slots?.date ?? {}) }; delete dmap[date];
        const at = { ...(c.plan_slots?.at ?? {}) }; delete at[date];
        // นัดเพิ่มเฉพาะวัน = เอาออก · นัดตามแผนทุกสัปดาห์ = ข้ามวันนั้น
        const isAdd = !explicitPlan && !!c.plan_slots?.add?.includes(date);
        const add = (c.plan_slots?.add ?? []).filter((d) => d !== date && d >= todayIso);
        const keepFrom = new Date(Date.parse(`${todayIso}T00:00:00Z`) - 120 * 864e5).toISOString().slice(0, 10);
        const skip = explicitPlan || isAdd ? (c.plan_slots?.skip ?? []) : [...new Set([...(c.plan_slots?.skip ?? []), date])].filter((d) => d >= keepFrom).sort();
        const rq = { ...(c.plan_slots?.req ?? {}) }; delete rq[date];
        const slots = packSlots({ ...dropDay(c.plan_slots ?? {}, date), date: dmap, at, add, skip, req: rq });
        const dates = explicitPlan ? c.plan_dates!.filter((d) => d !== date) : null;
        await sql`UPDATE physio_courses SET plan_dates = ${explicitPlan ? (dates!.length ? dates : null) : c.plan_dates}, plan_slots = ${slots ? JSON.stringify(slots) : null}::jsonb WHERE id = ${c.id}`;
        if (who) await pushTo([who.id], { title: "ยกเลิกนัดทีมฟื้นฟู", body: `${c.resident_name} · ${when}`, url: "/staff", tag: `physio-${c.id}-${date}` });
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, branch: c.branch_name,
          summary: `ยกเลิกนัดทีมฟื้นฟู ${c.resident_name} วันที่ ${date} (${who?.name ?? "-"})`, before: { date, therapist: who?.name ?? null }, after: { date, cancelled: true } }]);
        return NextResponse.json({ ok: true });
      }
      case "physio_edit": {
        // แก้ไขบันทึกการฟื้นฟู: ผู้บันทึก หรือผู้จัดการสาขา · แก้เนื้อหา สัญญาณชีพ ผลการทำ และนาทีที่ทำ · จำนวนครั้ง รูป และเวลาบันทึกเดิมไม่เปลี่ยน
        const [n] = (await sql`SELECT id, resident_name, branch_name, author, title, body, data, created_at > now() - interval '7 days' AS fresh FROM clinical_notes WHERE id = ${text(b.id, 80)} AND kind = 'physio'`) as { id: string; resident_name: string; branch_name: string; author: string | null; title: string | null; body: string | null; data: Record<string, unknown>; fresh: boolean }[];
        if (!n) return bad("ไม่พบบันทึกการฟื้นฟู", 404);
        if (!n.fresh) return bad("แก้ไขได้ภายใน 7 วันหลังบันทึกเท่านั้น", 409);
        if (n.author !== me.name && !isBoss(me)) return forbidden("แก้ไขได้เฉพาะผู้บันทึก หรือผู้จัดการสาขา");
        if (scoped(me) && n.branch_name !== me.branch && n.author !== me.name) return forbidden();
        const d = physioData(obj(b.data)), KEYS = ["pain", "adl", "plan", "mobility", "activities", "vitals", "cc", "pe", "exam", "dx", "ix", "goal", "when"] as const;
        const changed: Record<string, unknown> = Object.fromEntries(KEYS.filter((k) => k in d).map((k) => [k, d[k]]));
        const mins = Number(d.minutes);
        if (d.minutes !== undefined && d.minutes !== null && d.minutes !== "") {
          if (!(Number.isInteger(mins) && mins > 0 && mins <= 300)) return bad("ระยะเวลาที่ทำต้องเป็น 1–300 นาที");
          changed.minutes_fixed = mins;
        }
        const stamp = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 16).replace("T", " ");
        const next = { ...(n.data ?? {}), ...changed, edited_at: stamp, edited_by: me.name };
        const body = text(b.body, 4000) || null;
        await sql`UPDATE clinical_notes SET body = ${body}, data = ${JSON.stringify(next)}::jsonb, updated_at = now() WHERE id = ${n.id}`;
        const before = Object.fromEntries(Object.keys(changed).map((k) => [k, (n.data ?? {})[k] ?? null]));
        await audit(req, me, [{ area: "physio", action: "update", recordId: n.id, branch: n.branch_name,
          summary: `แก้ไขบันทึกการฟื้นฟู ${n.title ?? ""} · ${n.resident_name}${n.author && n.author !== me.name ? ` (บันทึกโดย ${n.author})` : ""}`, before: { ...before, body: n.body }, after: { ...changed, body } }]);
        return NextResponse.json({ ok: true });
      }
      case "slot_note": {
        // ห้องที่ทำ / หมายเหตุของนัด (แบบตารางทีมใน Google Sheet) · ไม่เปลี่ยนวัน เวลา คนทำ
        if (!can(me, "physio.assign") && !can(me, "physio.record")) return forbidden("บัญชีนี้ไม่มีสิทธิ์แก้นัดทีมฟื้นฟู");
        const [c] = (await sql`SELECT id, resident_name, branch_name, plan_slots FROM physio_courses WHERE id = ${String(b.courseId ?? "")}`) as { id: string; resident_name: string; branch_name: string | null; plan_slots: PlanSlots | null }[];
        if (!c) return bad("ไม่พบคอร์ส", 404);
        if (scoped(me) && c.branch_name !== me.branch) return forbidden();
        const date = String(b.date ?? "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad("วันที่ไม่ถูกต้อง");
        if ((await sheetCovers(c.branch_name, [date])).size) return bad(SHEET_LOCK, 409);
        const place = text(b.place, 60), memo = text(b.memo, 200);
        const s0 = c.plan_slots ?? {};
        const pa = { ...(s0.placeAt ?? {}) }, mm = { ...(s0.memo ?? {}) };
        let def = s0.place ?? "";
        // ทุกนัด = ห้องประจำคอร์ส · เฉพาะนัดนี้ = เก็บเมื่อไม่ตรงห้องประจำ (ว่าง = ใช้ห้องประจำ)
        if (b.placeAll) { def = place; delete pa[date]; } else if (!place || place === def) delete pa[date]; else pa[date] = place;
        if (memo) mm[date] = memo; else delete mm[date];
        // เลขครั้งที่พิมพ์เอง (ว่าง = ให้ระบบนับ) · แสดงบนนัดเท่านั้น ไม่เปลี่ยนจำนวนครั้งที่ตัดจริง · ไม่ส่งมา = คงเดิม
        const nn = { ...(s0.no ?? {}) };
        if ("no" in b) { const no = text(b.no, 16).replace(/\s+/g, ""); if (no && !NO_RE.test(no)) return bad("เลขครั้งต้องเป็นตัวเลข เช่น 26 หรือ 21+22"); if (no) nn[date] = no; else delete nn[date]; }
        const slots = packSlots({ ...s0, place: def || undefined, placeAt: pa, memo: mm, no: nn });
        await sql`UPDATE physio_courses SET plan_slots = ${slots ? JSON.stringify(slots) : null}::jsonb WHERE id = ${c.id}`;
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, branch: c.branch_name,
          summary: `ห้อง/หมายเหตุนัดทีมฟื้นฟู ${c.resident_name} วันที่ ${date}${place ? ` · ${place}` : ""}${memo ? ` · ${memo}` : ""}${nn[date] !== s0.no?.[date] ? ` · เลขครั้ง ${nn[date] ?? "ตามระบบ"}` : ""}`, before: { place: s0.placeAt?.[date] ?? s0.place ?? null, memo: s0.memo?.[date] ?? null, no: s0.no?.[date] ?? null }, after: { place: place || null, memo: memo || null, no: nn[date] ?? null, all: !!b.placeAll } }]);
        return NextResponse.json({ ok: true });
      }
      case "slot_set": {
        // คนทำแทนเฉพาะนัดวันนั้น (ลา / สลับเวร) · ไม่เปลี่ยนแผนทั้งคอร์ส · ไม่นับเป็นการจ่ายเคสใหม่ (วันเริ่มนับ "ไม่ได้ทำ" คงเดิม)
        if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จ่ายเคสทีมฟื้นฟู");
        const [c] = (await sql`SELECT id, name, resident_name, branch_name, therapist_id, therapist_name, plan_days, plan_dates, plan_time, plan_minutes, plan_slots FROM physio_courses WHERE id = ${String(b.courseId ?? "")} AND used < total`) as { id: string; name: string; resident_name: string; branch_name: string; therapist_id: string | null; therapist_name: string | null; plan_days: number[] | null; plan_dates: string[] | null; plan_time: string | null; plan_minutes: number | null; plan_slots: PlanSlots | null }[];
        if (!c) return bad("ไม่พบคอร์สที่จ่ายเคสแล้ว", 404);
        if (scoped(me) && c.branch_name !== me.branch) return forbidden();
        const date = String(b.date ?? "");
        const [{ d: todayIso }] = (await sql(`SELECT ${BKK_TODAY}::text AS d`)) as { d: string }[];
        if (/^\d{4}-\d{2}-\d{2}$/.test(date)) { if ((await sheetCovers(c.branch_name, [date])).size) return bad(SHEET_LOCK, 409); }
        if (!c.therapist_id) return bad("ไม่พบคอร์สที่จ่ายเคสแล้ว", 404);
        const onPlan = onDate(schedOf(c), date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayIso || !onPlan) return bad("เลือกได้เฉพาะนัดวันนี้หรือวันข้างหน้า");
        const tid = text(b.therapistId, 80);
        const base = c.plan_slots?.dow?.[String(dowOf(date))] ?? { id: c.therapist_id, name: c.therapist_name ?? "-" };
        const prev = c.plan_slots?.date?.[date] ?? base;
        let next = base;
        if (tid && tid !== base.id) {
          const [t] = (await sql`SELECT full_name FROM staff_users WHERE id = ${tid}`) as { full_name: string }[];
          if (!t) return bad("ไม่พบนักบำบัด", 404);
          next = { id: tid, name: t.full_name };
        }
        if (next.id !== prev.id) {
          const tt = timeOn(c, date), a0 = minOf(tt), busy = await busyOn(next, [date], a0, a0 + minOn(c, date), c.id);
          if (busy.length) return NextResponse.json({ error: `${next.name} ไม่ว่าง ${dayLabel(date)} ${tt}: ${busy[0].why} · เลือกคนอื่น`, busy: busy[0].why }, { status: 409 });
        }
        const dmap = { ...(c.plan_slots?.date ?? {}) };
        if (next.id === base.id) delete dmap[date]; else dmap[date] = next;
        // จัดคนทำแทนแล้ว (หรือกลับเป็นคนประจำ) = ปิดคำขอคนแทนของวันนั้น
        const rq = { ...(c.plan_slots?.req ?? {}) }; delete rq[date];
        const slots = packSlots({ ...(c.plan_slots ?? {}), date: dmap, req: rq });
        await sql`UPDATE physio_courses SET plan_slots = ${slots ? JSON.stringify(slots) : null}::jsonb WHERE id = ${c.id}`;
        if (prev.id !== next.id) {
          const when = `${["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."][dowOf(date)]} ${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))} ${timeOn(c, date)} น.`;
          await Promise.all([
            pushTo([next.id], { title: next.id === base.id ? "กลับมาทำนัดทีมฟื้นฟู" : "ทำแทนทีมฟื้นฟู", body: `${c.resident_name} · ${when}`, url: "/staff", tag: `physio-${c.id}-${date}` }),
            pushTo([prev.id], { title: "นัดทีมฟื้นฟูมีคนทำแทน", body: `${c.resident_name} · ${when} · ${next.name} ทำแทน`, url: "/staff", tag: `physio-${c.id}-${date}` }),
          ]);
          await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, branch: c.branch_name,
            summary: `ทำแทนทีมฟื้นฟู ${c.resident_name} วันที่ ${date}: ${prev.name} → ${next.name}`, before: { date, therapist: prev.name }, after: { date, therapist: next.name } }]);
        }
        return NextResponse.json({ ok: true });
      }
      case "hours_set": {
        // เวลางานนักบำบัดรายคน · ผู้จัดการสาขา แคชเชียร์ (จ่ายเคสทีมฟื้นฟู)
        if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดตารางทีมฟื้นฟู");
        const tid = text(b.therapistId, 80);
        const [t] = (await sql`SELECT full_name, branch_name FROM staff_users WHERE id = ${tid}`) as { full_name: string; branch_name: string | null }[];
        if (!t) return bad("ไม่พบนักบำบัด", 404);
        if (scoped(me) && t.branch_name !== me.branch) return forbidden("ตั้งได้เฉพาะนักบำบัดของสาขาตัวเอง");
        if (b.reset) {
          await sql`DELETE FROM physio_hours WHERE therapist_id = ${tid}`;
          await audit(req, me, [{ area: "physio", action: "update", recordId: tid, branch: t.branch_name, summary: `เวลางาน ${t.full_name}: กลับเป็น 08:00–19:00 ทุกวัน` }]);
          return NextResponse.json({ ok: true });
        }
        const mm = (v: unknown) => { const x = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "")); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
        const s0 = mm(b.start), e0 = mm(b.end);
        if (s0 == null || e0 == null || e0 <= s0) return bad("เวลาเข้า–ออกงานไม่ถูกต้อง");
        const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort();
        if (Array.isArray(b.days) && !days.length) return bad("เลือกวันที่เข้างานอย่างน้อย 1 วัน");
        await sql`INSERT INTO physio_hours (therapist_id, start_min, end_min, days, updated_by) VALUES (${tid}, ${s0}, ${e0}, ${days.length && days.length < 7 ? days : null}, ${me.name})
          ON CONFLICT (therapist_id) DO UPDATE SET start_min = EXCLUDED.start_min, end_min = EXCLUDED.end_min, days = EXCLUDED.days, updated_by = EXCLUDED.updated_by, updated_at = now()`;
        await audit(req, me, [{ area: "physio", action: "update", recordId: tid, branch: t.branch_name, summary: `เวลางาน ${t.full_name}: ${String(b.start)}–${String(b.end)} · ${days.length && days.length < 7 ? days.map((x) => ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."][x]).join(" ") : "ทุกวัน"}` }]);
        return NextResponse.json({ ok: true });
      }
      case "block_add":
      case "block_del": {
        // นักบำบัดไม่ว่าง: ลา / ป่วย / ประชุม · ทั้งวัน หรือช่วงเวลา · ผู้จัดการสาขา แคชเชียร์ (จ่ายเคสทีมฟื้นฟู)
        if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดตารางทีมฟื้นฟู");
        if (b.op === "block_del") {
          const [x] = (await sql(`DELETE FROM physio_blocks WHERE id = $1 ${scoped(me) ? "AND (branch_name = $2 OR branch_name IS NULL)" : ""} RETURNING therapist_name, date::text AS date, reason, branch_name`, scoped(me) ? [text(b.id, 80), me.branch] : [text(b.id, 80)])) as { therapist_name: string; date: string; reason: string | null; branch_name: string | null }[];
          if (!x) return bad("ไม่พบรายการ", 404);
          await audit(req, me, [{ area: "physio", action: "delete", recordId: text(b.id, 80), branch: x.branch_name, summary: `ยกเลิกไม่ว่าง ${x.therapist_name} วันที่ ${x.date} (${x.reason ?? "-"})` }]);
          return NextResponse.json({ ok: true });
        }
        const date = String(b.date ?? ""), tid = text(b.therapistId, 80), reason = text(b.reason, 60) || "ไม่ว่าง";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad("เลือกวันที่");
        const mm = (v: unknown) => { const x = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "")); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
        const s0 = mm(b.start), e0 = mm(b.end);
        if ((s0 == null) !== (e0 == null) || (s0 != null && e0! <= s0)) return bad("เวลาเริ่ม–สิ้นสุดไม่ถูกต้อง");
        const [t] = (await sql`SELECT full_name, branch_name FROM staff_users WHERE id = ${tid}`) as { full_name: string; branch_name: string | null }[];
        if (!t) return bad("ไม่พบนักบำบัด", 404);
        const id = crypto.randomUUID(), bn = scoped(me) ? me.branch : t.branch_name;
        // ตั้งเป็นช่วงวัน (ลาทั้งเดือน ฯลฯ): ทุกวันตั้งแต่ date ถึง to · เลือกเฉพาะวันในสัปดาห์ได้ · ข้ามวันที่ตั้งเหตุผลเดียวกันไว้แล้ว
        const to = /^\d{4}-\d{2}-\d{2}$/.test(String(b.to ?? "")) ? String(b.to) : date;
        if (to < date) return bad("วันสิ้นสุดต้องไม่ก่อนวันเริ่ม");
        const dows = Array.isArray(b.days) ? (b.days as unknown[]).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6) : [];
        const list: string[] = [];
        for (let x = date; x <= to && list.length < 400; x = new Date(Date.parse(`${x}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) if (!dows.length || dows.includes(dowOf(x))) list.push(x);
        if (!list.length) return bad("ไม่มีวันที่ตรงกับวันที่เลือก");
        if (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`) > 366 * 864e5) return bad("ตั้งได้ไม่เกิน 1 ปีต่อครั้ง");
        if (!b.force) {
          type K = { id: string; resident_name: string; therapist_id: string | null; therapist_name: string | null; plan_days: number[] | null; plan_dates: string[] | null; plan_time: string | null; plan_minutes: number | null; plan_slots: PlanSlots | null };
          const ks = (await sql(`SELECT id, resident_name, therapist_id, therapist_name, plan_days, plan_dates, plan_time, plan_minutes, plan_slots FROM physio_courses
              WHERE used < total AND coalesce(status, '') <> 'ปิดคอร์ส' AND (therapist_id = $1 OR ${slotHas("plan_slots", "$1")})`, [tid])) as K[];
          const toM = (t: string) => { const x = /^(\d{1,2}):(\d{2})/.exec(t); return x ? Number(x[1]) * 60 + Number(x[2]) : NaN; };
          const hits: string[] = [];
          for (const d of list) for (const k of ks) {
            if (!onDate(schedOf(k), d) || whoOn(k, d)?.id !== tid) continue;
            const t0 = toM(timeOn(k, d)), t1 = t0 + minOn(k, d);
            if (s0 == null || Number.isNaN(t0) || (t0 < e0! && s0 < t1)) hits.push(`${dayLabel(d)} ${timeOn(k, d) || ""} ${k.resident_name}`.replace(/\s+/g, " "));
          }
          if (hits.length) return NextResponse.json({ error: `${t.full_name} มีนัดอยู่แล้ว ${hits.length} นัดในช่วงนี้: ${hits.slice(0, 5).join(" · ")}${hits.length > 5 ? ` และอีก ${hits.length - 5} นัด` : ""}`, booked: hits }, { status: 409 });
        }
        const rows = list.map((x, i) => ({ id: i ? crypto.randomUUID() : id, date: x }));
        await sql(`INSERT INTO physio_blocks (id, therapist_id, therapist_name, branch_name, date, start_min, end_min, reason, created_by)
          SELECT x.id, $1, $2, $3, x.date::date, $4, $5, $6, $7 FROM jsonb_to_recordset($8::jsonb) AS x(id text, date text)
          WHERE NOT EXISTS (SELECT 1 FROM physio_blocks p WHERE p.therapist_id = $1 AND p.date = x.date::date AND p.reason = $6 AND p.start_min IS NOT DISTINCT FROM $4 AND p.end_min IS NOT DISTINCT FROM $5)`,
          [tid, t.full_name, bn, s0, e0, reason, me.name, JSON.stringify(rows)]);
        await audit(req, me, [{ area: "physio", action: "create", recordId: id, branch: bn, summary: `ตั้งไม่ว่าง ${t.full_name} ${list.length > 1 ? `${date} ถึง ${to} (${list.length} วัน)` : `วันที่ ${date}`} ${s0 == null ? "ทั้งวัน" : `${String(b.start)}–${String(b.end)}`} (${reason})` }]);
        return NextResponse.json({ ok: true, id });
      }
      case "slot_move":
      case "slot_add": {
        // ย้ายนัดครั้งเดียว / เพิ่มนัดครั้งเดียว (ปฏิทินกายภาพ) · วันอื่นของคอร์สไม่เปลี่ยน · ติดตามการส่งงาน KinApp และแจ้งเตือนใช้วันเวลาใหม่
        if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จ่ายเคสทีมฟื้นฟู");
        type C = { id: string; name: string; resident_name: string; branch_name: string; therapist_id: string | null; therapist_name: string | null; plan_days: number[] | null; plan_dates: string[] | null; plan_time: string | null; plan_minutes: number | null; plan_slots: PlanSlots | null; used: number; total: number; price_code: string | null };
        const [c] = (await sql`SELECT id, name, resident_name, branch_name, therapist_id, therapist_name, plan_days, plan_dates, plan_time, plan_minutes, plan_slots, used, total, price_code FROM physio_courses WHERE id = ${String(b.courseId ?? "")} AND used < total AND coalesce(status, '') <> 'ปิดคอร์ส'`) as C[];
        if (!c) return bad("ไม่พบคอร์สที่ยังเหลือครั้ง", 404);
        if (scoped(me) && c.branch_name !== me.branch) return forbidden();
        const isMove = b.op === "slot_move";
        const [{ d: todayIso }] = (await sql(`SELECT ${BKK_TODAY}::text AS d`)) as { d: string }[];
        const okDate = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x);
        const from = isMove ? String(b.from ?? "") : "", to = String(isMove ? b.to ?? "" : b.date ?? "");
        const time = /^\d{2}:\d{2}$/.test(String(b.time ?? "")) ? String(b.time) : "";
        if (!okDate(to) || to < todayIso) return bad("เลือกได้เฉพาะวันนี้หรือวันข้างหน้า");
        if ((await sheetCovers(c.branch_name, isMove && okDate(from) ? [from, to] : [to])).size) return bad(SHEET_LOCK, 409);
        if (!isMove && !time) return bad("กรุณาเลือกเวลา");
        // ความยาวเฉพาะนัด (22 ธ.ค. 2569: ตั้งเองได้ ไม่ล็อก 1 ชม.) · ไม่ส่งมา = เท่าเดิมของนัด / ตามแผนของคอร์ส
        const planMin = c.plan_minutes ?? courseMinutes(c) ?? 60, askMin = b.minutes === undefined || b.minutes === null ? null : Number(b.minutes);
        if (askMin !== null && !(Number.isInteger(askMin) && askMin >= 5 && askMin <= 300)) return bad("ความยาวนัดต้องอยู่ระหว่าง 5–300 นาที");
        const no = text(b.no, 16).replace(/\s+/g, ""), place = text(b.place, 60), memo = text(b.memo, 200);
        if (no && !NO_RE.test(no)) return bad("เลขครั้งต้องเป็นตัวเลข เช่น 26 หรือ 21+22");
        const sched = schedOf(c);
        if (isMove) {
          // นัดที่เลยวันแล้วแต่ไม่ได้ทำ ย้ายไปวันใหม่ได้ (นัดชดเชย) · นัดที่บันทึกแล้ว / เช็คอินแล้วย้ายไม่ได้
          if (!okDate(from) || !onDate(sched, from)) return bad("ไม่พบนัดวันนั้นของคอร์สนี้");
          if (from < todayIso) {
            const [v] = (await sql`SELECT 1 FROM physio_visits WHERE course_id = ${c.id} AND (checkin_at AT TIME ZONE 'Asia/Bangkok')::date = ${from}::date LIMIT 1`) as unknown[];
            if (v) return bad("นัดวันนั้นเช็คอินแล้ว ย้ายไม่ได้");
          }
          const [done] = (await sql`SELECT 1 FROM clinical_notes WHERE kind = 'physio' AND data->>'course_id' = ${c.id} AND coalesce((data->>'for_date')::date, (created_at AT TIME ZONE 'Asia/Bangkok')::date) = ${from}::date LIMIT 1`) as unknown[];
          if (done) return bad("นัดวันนั้นบันทึกแล้ว ย้ายไม่ได้");
        }
        if (to !== from && onDate(sched, to)) return bad("วันนั้นมีนัดของคอร์สนี้อยู่แล้ว · เลือกวันอื่น หรือกดนัดวันนั้นเพื่อแก้");
        // คนทำ: ที่เลือก (หรือคนเดิมของนัดนี้) · คอร์สที่ยังไม่มีผู้รับผิดชอบ = คนที่เลือกเป็นผู้รับผิดชอบหลัก
        const tid = text(b.therapistId, 80);
        let pick: { id: string; name: string } | null = null;
        if (tid) { const [t] = (await sql`SELECT full_name FROM staff_users WHERE id = ${tid}`) as { full_name: string }[]; if (!t) return bad("ไม่พบนักบำบัด", 404); pick = { id: tid, name: t.full_name }; }
        const was = isMove ? whoOn(c, from) : null;
        const who = pick ?? was ?? (c.therapist_id ? { id: c.therapist_id, name: c.therapist_name ?? "-" } : null);
        if (!who) return bad("กรุณาเลือกนักบำบัด");
        const main = c.therapist_id ? { id: c.therapist_id, name: c.therapist_name ?? "-" } : who;
        const planTime = c.plan_time ?? time;
        const explicitPlan = !!c.plan_dates?.length;
        const ps: PlanSlots = { ...(c.plan_slots ?? {}) };
        const dmap = { ...(ps.date ?? {}) }, at = { ...(ps.at ?? {}) }, rq = { ...(ps.req ?? {}) };
        let add = [...(ps.add ?? [])], skip = [...(ps.skip ?? [])], dates = explicitPlan ? [...c.plan_dates!] : null;
        const oldTime = isMove ? timeOn(c, from) : "", oldMin = isMove ? minOn({ ...c, plan_minutes: planMin }, from) : planMin, len = askMin ?? oldMin;
        // ห้อง หมายเหตุ และเลขครั้งของนัด: ย้ายนัด = ย้ายตามไปวันใหม่ · วางนัดใหม่ = ที่กรอก
        const day = isMove ? { place: ps.placeAt?.[from] ?? "", memo: ps.memo?.[from] ?? "", no: ps.no?.[from] ?? "" } : { place: place === (ps.place ?? "") ? "" : place, memo, no };
        const ps1 = dropDay(isMove ? dropDay(ps, from) : ps, to);
        if (day.place) ps1.placeAt![to] = day.place;
        if (day.memo) ps1.memo![to] = day.memo;
        if (day.no) ps1.no![to] = day.no;
        if (len !== planMin) ps1.dur![to] = len;
        if (isMove) {
          // เอานัดเดิมออก (เลือกวันเอง = เอาวันออก · นัดเพิ่ม = เอาออก · ทุกสัปดาห์ = ข้ามวันนั้น)
          if (explicitPlan) dates = dates!.filter((x) => x !== from);
          else if (add.includes(from)) add = add.filter((x) => x !== from);
          else skip = [...new Set([...skip, from])];
          delete dmap[from]; delete at[from]; delete rq[from];
        }
        // ใส่นัดใหม่ (ทุกสัปดาห์: วันในแผนที่เคยข้าม = ไม่ข้ามแล้ว · วันอื่น = นัดเพิ่ม)
        if (explicitPlan) dates = [...new Set([...dates!, to])].sort();
        else if (c.plan_days?.includes(dowOf(to)) && skip.includes(to)) skip = skip.filter((x) => x !== to);
        else add = [...new Set([...add, to])].sort();
        const t2 = time || oldTime || planTime || "";
        // นัดทับเวลา: นัดอื่นของนักบำบัดคนนี้วันนั้นที่ช่วงเวลาซ้อนกัน (ตามวันเวลาจริงของแต่ละนัด) · ยืนยันแล้ว (force) จึงบันทึก
        // นักบำบัดไม่ว่าง (ลา · ไม่เข้างาน · นอกเวลางาน · มีนัดอื่นทับ) = ลงไม่ได้
        if (t2) {
          const a0 = minOf(t2), busy = await busyOn(who, [to], a0, a0 + len, c.id);
          if (a0 + len > 1440) return bad("เวลาจบต้องไม่เกินเที่ยงคืน");
          if (busy.length) return NextResponse.json({ error: `${who.name} ไม่ว่าง ${dayLabel(to)} ${t2}–${hmOf(a0 + len)}: ${busy[0].why} · เลือกเวลา วัน หรือนักบำบัดคนอื่น`, busy: busy[0].why }, { status: 409 });
        }
        if (t2 && t2 !== planTime) at[to] = t2; else delete at[to];
        const base = ps.dow?.[String(dowOf(to))] ?? main;
        if (who.id !== base.id) dmap[to] = who; else delete dmap[to];
        const slots = packSlots({ ...ps1, date: dmap, at, req: rq, add: add.filter((x) => x >= todayIso), skip: skip.filter((x) => x >= new Date(Date.parse(`${todayIso}T00:00:00Z`) - 120 * 864e5).toISOString().slice(0, 10)).sort() });
        await sql`UPDATE physio_courses SET plan_dates = ${explicitPlan ? (dates!.length ? dates : null) : c.plan_dates}, plan_slots = ${slots ? JSON.stringify(slots) : null}::jsonb,
          therapist_id = ${main.id}, therapist_name = ${main.name}, plan_time = ${planTime || null}, plan_minutes = ${planMin} WHERE id = ${c.id}`;
        const lbl = (d: string, t: string, m: number) => `${["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."][dowOf(d)]} ${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))} ${t}${Number.isNaN(minOf(t)) ? "" : `–${hmOf(minOf(t) + m)}`} น.`;
        const notify = [...new Set([who.id, ...(was && was.id !== who.id ? [was.id] : [])])];
        await pushTo(notify, { title: isMove ? "ย้ายนัดทีมฟื้นฟู" : "นัดทีมฟื้นฟูเพิ่ม", body: `${c.resident_name} · ${isMove ? `${lbl(from, oldTime, oldMin)} → ` : ""}${lbl(to, t2, len)}${!isMove && place ? ` · ${place}` : ""}${was && was.id !== who.id ? ` · ${who.name} ทำ` : ""}`, url: "/staff", tag: `physio-${c.id}-${to}` });
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id, branch: c.branch_name,
          summary: isMove ? `ย้ายนัดทีมฟื้นฟู ${c.resident_name}: ${from} ${oldTime} (${was?.name ?? "-"}) → ${to} ${t2} (${who.name})${len !== oldMin ? ` · ${oldMin} → ${len} นาที` : ""}` : `เพิ่มนัดทีมฟื้นฟู ${c.resident_name}: ${to} ${t2} ${len} นาที (${who.name})`,
          before: isMove ? { date: from, time: oldTime, minutes: oldMin, therapist: was?.name ?? null } : null, after: { date: to, time: t2, minutes: len, therapist: who.name, ...(isMove ? {} : { place: place || null, memo: memo || null, no: no || null }) } }]);
        return NextResponse.json({ ok: true });
      }
      case "course_plan": {
        if (!can(me, "physio.assign")) return forbidden("บัญชีนี้ไม่มีสิทธิ์จ่ายเคสทีมฟื้นฟู");
        const [c] = (await sql`SELECT id, resident_name, branch_name, name, total, used, therapist_id, therapist_name, plan_days, plan_time, plan_minutes, plan_dates, plan_slots, price_code FROM physio_courses WHERE id = ${String(b.courseId ?? "")}`) as Record<string, unknown>[];
        if (!c) return bad("ไม่พบคอร์ส", 404);
        if (scoped(me) && c.branch_name !== me.branch) return forbidden();
        const tid = text(b.therapistId, 80);
        let tname: string | null = null;
        if (tid) {
          const [t] = (await sql`SELECT full_name, branch_name FROM staff_users WHERE id = ${tid}`) as { full_name: string; branch_name: string | null }[];
          if (!t) return bad("ไม่พบนักบำบัด", 404);
          tname = t.full_name;
        }
        const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
        const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.time ?? "")) ? String(b.time) : null;
        const minutes = Math.min(180, Math.max(10, Math.round(Number(b.minutes) || 60)));
        // ความยาวต่อครั้งล็อกตามที่ซื้อ (courseMinutes) · ต่างจากที่ซื้อ: เฉพาะผู้จัดการสาขา/ผู้บริหาร และต้องมีเหตุผล
        //  ค่าที่ผู้จัดการเคยตั้งไว้แล้ว (plan_minutes เดิม) คนอื่นบันทึกซ้ำได้ (เช่น ฝ่ายขายเปลี่ยนวัน) แต่เปลี่ยนเป็นค่าอื่นไม่ได้
        const bought = courseMinutes({ price_code: c.price_code as string | null, name: c.name as string });
        const offPlan = !!tid && bought != null && minutes !== bought;
        const minutesWhy = text(b.minutesWhy, 200);
        if (offPlan && minutes !== Number(c.plan_minutes)) {
          if (!physioBoss(me)) return forbidden(`คอร์สนี้ซื้อครั้งละ ${bought} นาที · เปลี่ยนความยาวได้เฉพาะผู้จัดการสาขา`);
          if (!minutesWhy) return bad(`คอร์สนี้ซื้อครั้งละ ${bought} นาที · กรุณาใส่เหตุผลที่เปลี่ยนเป็น ${minutes} นาที`);
        }
        // เลือกวันเอง: วันที่ YYYY-MM-DD ไม่ซ้ำ เรียงตามวัน ไม่เกินจำนวนครั้งที่เหลือ (เกินตัดท้าย) · มีวันที่ = ไม่ใช้แผนรายสัปดาห์
        const left = Math.max(0, Number(c.total) - Number(c.used));
        const dates = [...new Set((Array.isArray(b.dates) ? b.dates : []).map(String).filter((d) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) && !Number.isNaN(Date.parse(d))))].sort().slice(0, Math.min(100, left || 100));
        const weekly = dates.length ? [] : days;
        if (tid && ((!weekly.length && !dates.length) || !time)) return bad("กรุณาเลือกวันและเวลานัดทีมฟื้นฟู");
        // ทีม: คนทำประจำวัน (dow "0"–"6" → รหัส) เฉพาะวันที่อยู่ในแผน และไม่ใช่ผู้รับผิดชอบหลัก · คนทำแทนเฉพาะวัน (date) ที่ยังไม่ถึงและยังอยู่ในแผน = คงไว้
        const planDow = new Set((dates.length ? dates.map(dowOf) : weekly).map(String));
        const want = tid ? Object.entries((b.slots && typeof b.slots === "object" ? (b.slots as { dow?: Record<string, unknown> }).dow : null) ?? {})
          .map(([k, v]) => [k, text(v, 80)] as const).filter(([k, v]) => planDow.has(k) && v && v !== tid) : [];
        // ทีมประจำเคส (ติ๊กหลายคน · รวมผู้รับผิดชอบหลัก) ไม่เกิน 8 คน
        const crewIds = tid ? [...new Set([tid, ...(Array.isArray((b.slots as { team?: unknown })?.team) ? ((b.slots as { team: unknown[] }).team.map((x) => text(x, 80)).filter(Boolean)) : [])])].slice(0, 8) : [];
        const lookup = [...new Set([...want.map(([, v]) => v), ...crewIds.filter((x) => x !== tid)])];
        const names = lookup.length ? new Map(((await sql`SELECT id, full_name FROM staff_users WHERE id = ANY(${lookup})`) as { id: string; full_name: string }[]).map((x) => [x.id, x.full_name])) : new Map<string, string>();
        if (lookup.some((v) => !names.has(v))) return bad("ไม่พบนักบำบัดบางคนในทีม", 404);
        const crew = crewIds.map((id) => ({ id, name: id === tid ? tname ?? "-" : names.get(id)! }));
        const oldSlots = (c.plan_slots ?? null) as PlanSlots | null;
        const [{ d: todayIso }] = (await sql(`SELECT ${BKK_TODAY}::text AS d`)) as { d: string }[];
        const keepDate = Object.fromEntries(Object.entries(oldSlots?.date ?? {}).filter(([d]) => tid && d >= todayIso && (dates.length ? dates.includes(d) : weekly.includes(dowOf(d)))));
        const dow = Object.fromEntries(want.map(([k, v]) => [k, { id: v, name: names.get(v)! }]));
        const keepSkip = (oldSlots?.skip ?? []).filter((d) => tid && !dates.length && d >= todayIso && weekly.includes(dowOf(d)));
        const keepReq = Object.fromEntries(Object.entries(oldSlots?.req ?? {}).filter(([d]) => tid && d >= todayIso && (dates.length ? dates.includes(d) : weekly.includes(dowOf(d)))));
        // นัดเพิ่มเฉพาะวัน (ปฏิทิน) ยังอยู่เมื่อแก้แผนแบบทุกสัปดาห์ · เวลาเฉพาะวันเก็บเฉพาะวันที่ยังมีนัด
        const keepAdd = (oldSlots?.add ?? []).filter((d) => tid && !dates.length && d >= todayIso && !weekly.includes(dowOf(d)));
        const keepAt = Object.fromEntries(Object.entries(oldSlots?.at ?? {}).filter(([d]) => tid && d >= todayIso && (dates.length ? dates.includes(d) : weekly.includes(dowOf(d)) || keepAdd.includes(d))));
        const slots0: PlanSlots | null = Object.keys(dow).length || Object.keys(keepDate).length || keepSkip.length || Object.keys(keepReq).length || crew.length > 1
          ? { ...(Object.keys(dow).length ? { dow } : {}), ...(Object.keys(keepDate).length ? { date: keepDate } : {}), ...(keepSkip.length ? { skip: keepSkip } : {}), ...(Object.keys(keepReq).length ? { req: keepReq } : {}), ...(crew.length > 1 ? { team: crew } : {}) } : null;
        /** วันที่ผ่านมาแล้ว หรือยังมีนัดในแผนใหม่ = เก็บข้อมูลเฉพาะนัดไว้ */
        const still = <T,>(m?: Record<string, T>) => Object.fromEntries(Object.entries(m ?? {}).filter(([d]) => tid && (d < todayIso || (dates.length ? dates.includes(d) : weekly.includes(dowOf(d)) || keepAdd.includes(d))))) as Record<string, T>;
        const slots = packSlots({ ...(slots0 ?? {}), add: keepAdd, at: keepAt, ...(tid ? { place: oldSlots?.place, placeAt: still(oldSlots?.placeAt), memo: still(oldSlots?.memo), dur: still(oldSlots?.dur), no: still(oldSlots?.no) } : {}) });
        // ชนวันลา / ไม่ว่าง / ไม่เข้างาน / นอกเวลางาน (27 พ.ย. 2569: เดิมจ่ายเคสลงทับวันลาได้โดยไม่เตือน)
        //  วันนัด = วันที่เลือก หรือวันในสัปดาห์ตั้งแต่วันนี้ (ไม่เกินครั้งที่เหลือ · ไม่เกิน 400 วัน) · คนทำของแต่ละวันตามทีม/วันประจำ
        // ไม่ว่าง (ลา · ไม่เข้างาน · นอกเวลางาน · มีนัดอื่นทับ) วันไหน = บันทึกไม่ได้ · วันนัด = วันที่เลือก หรือวันในสัปดาห์ตั้งแต่วันนี้ (ไม่เกินครั้งที่เหลือ)
        if (tid && time) {
          const a0 = minOf(time), a1 = a0 + minutes;
          const when: string[] = dates.length ? dates.filter((d) => d >= todayIso) : [];
          if (!dates.length) for (let i = 0, x = todayIso; i < 400 && when.length < Math.max(1, Math.min(left, 120)); i++, x = new Date(Date.parse(`${x}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) if (weekly.includes(dowOf(x)) && !keepSkip.includes(x)) when.push(x);
          // วันที่ใช้ตารางจาก Google Sheet ไม่ใช้แผนนี้ จึงไม่ต้องตรวจว่าว่างไหม
          const cov = await sheetCovers(c.branch_name as string, when);
          const doer = (d: string): { id: string; name: string } => (keepDate[d] as { id?: string; name?: string } | undefined)?.id ? keepDate[d] as { id: string; name: string } : dow[String(dowOf(d))] ?? { id: tid, name: tname ?? "-" };
          const byWho = new Map<string, { who: { id: string; name: string }; dates: string[] }>();
          for (const d of when.filter((x) => !cov.has(x))) { const w = doer(d); const g = byWho.get(w.id) ?? { who: w, dates: [] }; g.dates.push(d); byWho.set(w.id, g); }
          const issues = (await Promise.all([...byWho.values()].map(async (g) => (await busyOn(g.who, g.dates, a0, a1, c.id as string)).map((x) => `${dayLabel(x.date)} ${g.who.name} ${x.why}`)))).flat();
          if (issues.length) return NextResponse.json({ error: `บันทึกไม่ได้ · นักบำบัดไม่ว่าง ${issues.length} วัน: ${issues.slice(0, 4).join(" · ")}${issues.length > 4 ? ` และอีก ${issues.length - 4} วัน` : ""} · เลือกเวลา วัน หรือคนอื่น`, leave: issues }, { status: 409 });
        }
        await sql`UPDATE physio_courses SET therapist_id = ${tid || null}, therapist_name = ${tname}, plan_days = ${weekly.length ? weekly : null}, plan_dates = ${tid && dates.length ? dates : null},
                  plan_time = ${time}, plan_minutes = ${tid ? minutes : null}, plan_slots = ${slots ? JSON.stringify(slots) : null}::jsonb WHERE id = ${c.id as string}`;
        const DAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
        const was = c.therapist_name ? `${c.therapist_name}` : "ยังไม่มีผู้รับผิดชอบ";
        const teamNote = `${Object.keys(dow).length ? ` · ประจำวัน: ${Object.entries(dow).map(([k, v]) => `${DAY[Number(k)]} ${v.name}`).join(", ")}` : ""}${crew.length > 1 ? ` · ทีมประจำเคส: ${crew.map((x) => x.name).join(", ")}` : ""}`;
        const now = tname ? `${tname} · ${dates.length ? `เลือกวันเอง ${dates.length} วัน (${dates[0]} ถึง ${dates[dates.length - 1]})` : weekly.map((d) => DAY[d]).join(" ")} ${time} (${minutes} นาที)${teamNote}` : "ยังไม่มีผู้รับผิดชอบ";
        // แจ้งเตือนมือถือ (ข้อความสั้น เห็นบนหน้าจอล็อก): คนที่เพิ่งเข้าทีม = ได้เคส · คนเดิมที่ยังอยู่ = เปลี่ยนนัด · คนที่ออกจากทีม = เคสถูกย้าย
        const oldTeam = teamOf({ therapist_id: c.therapist_id as string | null, therapist_name: c.therapist_name as string | null, plan_slots: oldSlots });
        const newTeam = tid ? teamOf({ therapist_id: tid, therapist_name: tname, plan_slots: slots }) : [];
        const daysOf = (id: string) => { if (dates.length) { const n = dates.filter((d) => (keepDate[d]?.id ?? dow[String(dowOf(d))]?.id ?? tid) === id).length; return n ? `${n} วันที่เลือก` : ""; } return weekly.filter((x) => (dow[String(x)]?.id ?? tid) === id).map((x) => DAY[x]).join(" "); };
        const pushes: Promise<number>[] = [];
        for (const t of newTeam) {
          const fresh = !oldTeam.some((o) => o.id === t.id);
          pushes.push(pushTo([t.id], { title: fresh ? "ได้รับเคสทีมฟื้นฟูใหม่" : "เปลี่ยนนัดทีมฟื้นฟู", body: daysOf(t.id) ? `${c.resident_name} · ${daysOf(t.id)} ${time ?? ""} น.` : `${c.resident_name} · เข้าทีมประจำเคส (ผู้จัดการจะส่งไปเป็นรายนัด)`, url: "/staff", tag: `physio-${c.id}` }));
        }
        for (const o of oldTeam) if (!newTeam.some((t) => t.id === o.id)) pushes.push(pushTo([o.id], { title: "เคสทีมฟื้นฟูถูกย้าย", body: `${c.resident_name} · ย้ายไปให้ ${tname ?? "ผู้อื่น"}`, url: "/staff", tag: `physio-${c.id}` }));
        await Promise.all(pushes);
        await audit(req, me, [{ area: "physio", action: "update", recordId: c.id as string, branch: c.branch_name as string,
          summary: `จ่ายเคสทีมฟื้นฟู ${c.name} · ${c.resident_name}: ${was} → ${now}${offPlan ? ` · ไม่ตรงที่ซื้อ (ซื้อ ${bought} นาที)${minutesWhy ? ` เหตุผล: ${minutesWhy}` : ""}` : ""}`,
          before: { therapist: c.therapist_name, days: c.plan_days, dates: c.plan_dates, time: c.plan_time, minutes: c.plan_minutes, team: c.plan_slots ?? null }, after: { therapist: tname, days: weekly, dates, time, minutes: tid ? minutes : null, team: slots } }]);
        return NextResponse.json({ ok: true });
      }
      case "course_cancel": {
        if (!can(me, "billing")) return forbidden("ยกเลิกคอร์สได้เฉพาะผู้จัดการสาขาหรือฝ่ายขาย");
        const gone = (await sql(`DELETE FROM physio_courses WHERE id = $1 AND used = 0 AND ${unbilledSql("invoice_id")} ${scoped(me) ? "AND branch_name = $2" : ""}
                                 RETURNING id, name, resident_name, branch_name`, scoped(me) ? [String(b.courseId ?? ""), me.branch] : [String(b.courseId ?? "")])) as { id: string; name: string; resident_name: string; branch_name: string }[];
        if (!gone.length) return bad("ยกเลิกไม่ได้ · คอร์สนี้ใช้ไปแล้วหรือออกใบแจ้งหนี้แล้ว", 409);
        await audit(req, me, [{ area: "physio", action: "delete", recordId: gone[0].id, summary: `ยกเลิกคอร์ส ${gone[0].name} · ${gone[0].resident_name}`, branch: gone[0].branch_name }]);
        return NextResponse.json({ ok: true });
      }
      case "course_cancel_bill": {
        // คอร์สที่ออกใบแจ้งหนี้แล้วแต่ยังไม่ได้ใช้: ยกเลิกใบ (ไม่คิดเงิน) และลบคอร์สในคำสั่งชุดเดียวกัน · ใบยกเลิกแล้วยังอยู่ในระบบพร้อมเหตุผล
        if (!can(me, "billing") || !can(me, "invoices.void")) return forbidden("ยกเลิกคอร์สพร้อมใบแจ้งหนี้ได้เฉพาะผู้มีสิทธิ์ยกเลิกใบแจ้งหนี้ / ใบเสร็จ (ผู้จัดการสาขา ผู้บริหาร)");
        const reason = String(b.reason ?? "").trim().slice(0, 200);
        if (!reason) return bad("กรุณาใส่เหตุผลที่ยกเลิก");
        const [k] = (await sql(`SELECT id, name, total, used, coalesce(price, 0)::float AS price, resident_name, branch_name, invoice_id, created_by, price_code FROM physio_courses WHERE id = $1 ${scoped(me) ? "AND branch_name = $2" : ""}`,
          scoped(me) ? [String(b.courseId ?? ""), me.branch] : [String(b.courseId ?? "")])) as { id: string; name: string; total: number; used: number; price: number; resident_name: string; branch_name: string | null; invoice_id: string | null; created_by: string | null; price_code: string | null }[];
        if (!k) return bad("ไม่พบคอร์สนี้", 404);
        if (k.used > 0) return bad("คอร์สนี้ใช้ไปแล้ว · ใช้ปุ่ม ปิดคอร์ส (ไม่ทำต่อ) แทน", 409);
        const [v] = k.invoice_id ? ((await sql(`SELECT id, doc_no, status, net::float, coalesce(paid_total, 0)::float AS paid, items_json FROM invoices WHERE id = $1`, [k.invoice_id])) as { id: string; doc_no: string | null; status: string | null; net: number; paid: number; items_json: string | null }[]) : [];
        if (!v || v.status === "ยกเลิก") return bad("คอร์สนี้ไม่มีใบแจ้งหนี้แล้ว · กดปุ่ม ยกเลิกคอร์ส ได้เลย", 409);
        if (v.paid > 0 || !INV_OPEN.includes(String(v.status ?? ""))) return bad(`ใบ ${v.doc_no ?? ""} สถานะ "${v.status}"${v.paid > 0 ? " รับเงินแล้ว" : ""} ยกเลิกไม่ได้ · ถ้าต้องคืนเงินให้ออกใบลดหนี้ที่เมนูใบแจ้งหนี้และใบเสร็จ`, 409);
        const cut = courseCut(k, v);
        if (cut.mode === "no") return bad(`เอาคอร์สออกจากใบ ${v.doc_no ?? ""} ให้อัตโนมัติไม่ได้ (${cut.why}) · ให้ยกเลิกใบที่เมนูใบแจ้งหนี้และใบเสร็จ แล้วออกใบใหม่`, 409);
        const tag = `(ยกเลิกคอร์สจากหน้าทีมฟื้นฟู)`;
        if (cut.mode === "line") {
          // เอาเฉพาะบรรทัดคอร์สออก · ใบต้องยังเหมือนตอนอ่าน (กันอีกเครื่องแก้/รับเงินแทรก)
          const [done] = (await sql.transaction([
            sql(`UPDATE invoices SET items_json = $2, total = $3, discount = $4, net = $5, note = concat_ws(' · ', nullif(note, ''), $6::text), updated_at = now()
                 WHERE id = $1 AND coalesce(paid_total, 0) = 0 AND status = ANY($7) AND items_json IS NOT DISTINCT FROM $8 RETURNING id`,
              [v.id, cut.items, cut.total, cut.discount, cut.net, `เอาออก: ${cut.line} · ${reason} ${tag}`, INV_OPEN, v.items_json]),
            sql(`DELETE FROM physio_courses WHERE id = $1 AND used = 0 AND EXISTS (SELECT 1 FROM invoices v WHERE v.id = $2 AND v.items_json = $3)`, [k.id, v.id, cut.items]),
          ])) as unknown as { id: string }[][];
          if (!done.length) return bad("ใบนี้เพิ่งรับเงินหรือถูกแก้จากอีกเครื่อง · กรุณาโหลดหน้าใหม่", 409);
          await audit(req, me, [
            { area: "invoices", action: "update", recordId: v.id, branch: k.branch_name ?? undefined, summary: `${v.doc_no ?? ""} · เอาบรรทัด ${cut.line} ออก · ยอด ${v.net.toFixed(2)} → ${cut.net.toFixed(2)} บาท · ${reason} ${tag}`, before: { net: v.net, items: v.items_json }, after: { net: cut.net, items: cut.items } },
            { area: "physio", action: "delete", recordId: k.id, branch: k.branch_name ?? undefined, summary: `ยกเลิกคอร์ส ${k.name} ${k.total} ครั้ง · ${k.resident_name} · เอาออกจากใบ ${v.doc_no ?? ""} · ${reason}` },
          ]);
          return NextResponse.json({ ok: true, doc: v.doc_no, mode: "line", net: cut.net });
        }
        const [done] = (await sql.transaction([
          sql(`UPDATE invoices SET status = 'ยกเลิก', note = concat_ws(' · ', nullif(note, ''), $2::text), updated_at = now() WHERE id = $1 AND coalesce(paid_total, 0) = 0 AND status = ANY($3) RETURNING id`, [v.id, `ยกเลิก: ${reason} ${tag}`, INV_OPEN]),
          voidQuery([v.id]),
          ...["supply_issues", "stock_moves", "physio_courses", "clinical_notes"].map((t) => sql(`UPDATE ${t} SET invoice_id = NULL WHERE invoice_id = $1 AND EXISTS (SELECT 1 FROM invoices v WHERE v.id = $1 AND v.status = 'ยกเลิก')`, [v.id])),
          sql(`DELETE FROM physio_courses WHERE id = $1 AND used = 0 AND EXISTS (SELECT 1 FROM invoices v WHERE v.id = $2 AND v.status = 'ยกเลิก')`, [k.id, v.id]),
        ])) as unknown as { id: string }[][];
        if (!done.length) return bad("ใบนี้เพิ่งรับเงินหรือถูกแก้จากอีกเครื่อง · กรุณาโหลดหน้าใหม่", 409);
        await audit(req, me, [
          { area: "invoices", action: "update", recordId: v.id, branch: k.branch_name ?? undefined, summary: `${v.doc_no ?? ""} · ยกเลิกใบ ${v.net.toFixed(2)} บาท · ${reason} ${tag}`, before: { status: v.status }, after: { status: "ยกเลิก" } },
          { area: "physio", action: "delete", recordId: k.id, branch: k.branch_name ?? undefined, summary: `ยกเลิกคอร์ส ${k.name} ${k.total} ครั้ง · ${k.resident_name} · พร้อมยกเลิกใบ ${v.doc_no ?? ""} · ${reason}` },
        ]);
        return NextResponse.json({ ok: true, doc: v.doc_no, mode: "void", net: 0 });
      }
      case "physio_free": {
        // เฉพาะนัดใน Google Sheet ที่ยังไม่มีคอร์ส (ลงงานก่อน แคชเชียร์เปิดคอร์สหรือกำหนดราคาทีหลัง) · นอกนั้นต้องมีคอร์สก่อน
        if (!can(me, "physio.record")) return forbidden("บันทึกการฟื้นฟูได้เฉพาะนักบำบัด (สิทธิ์ บันทึกการฟื้นฟู)");
        const [r] = (await sql(`SELECT id, full_name, branch_name, ${BKK_TODAY}::text AS today FROM residents WHERE id = $1`, [text(b.residentId, 80)])) as { id: string; full_name: string; branch_name: string; today: string }[];
        if (!r) return bad("ไม่พบผู้รับบริการ", 404);
        if (scoped(me) && r.branch_name !== me.branch) return forbidden();
        const on = appointmentDay(b.forDate, r.today);
        if (!on) return bad("วันนัดไม่ถูกต้อง");
        const cell = text(b.cell, 10), [st] = await loadSheets(r.branch_name, on), day = st?.days.filter((x) => x.date === on) ?? [];
        const mine = day.length ? resolve(day, st.names, await casesOf(r.branch_name), st.residents, true).placed.filter((x) => x.rid === r.id) : [], a = mine.find((x) => x.cell === cell);
        if (!a || a.name !== text(b.name, 80) || !sameSheetSlot(a, b)) return bad(st ? "นัดนี้ในชีตเพิ่งเปลี่ยน · ปิดแล้วเปิดตารางใหม่" : "ต้องมีคอร์สทีมฟื้นฟูก่อนจึงจะบันทึกได้", 409);
        if (a.course || a.why === PICK_WHY) return bad("ตอนนี้มีคอร์สแล้ว · ปิดแล้วกดนัดนี้ใหม่เพื่อตัดคอร์ส", 409);
        const photos = (Array.isArray(b.photos) ? b.photos : []).map(imgOf).filter(Boolean).slice(0, 10);
        const mins = Math.min(300, Math.max(1, Math.round(Number(obj(b.data).minutes)) || a.e - a.s || 60)), by = await doneBy(me, b.forId, b.disc);
        const workImg = photos.length ? JSON.stringify(await Promise.all(photos.map((p) => saveFile(p, "physio")))) : "";
        const id = randomUUID(), at = `${String(Math.floor(a.s / 60)).padStart(2, "0")}:${String(a.s % 60).padStart(2, "0")}`, no = sheetNo(a.no);
        const data = { ...physioData(obj(b.data)), minutes: mins, nocourse: true, ...(on !== r.today ? { for_date: on } : {}), by_id: by.id, disc: by.disc, sheet: { cell, at, service: a.service, no: a.no, total: a.total }, ...(workImg ? { work_img: workImg } : {}) };
        // บันทึกได้ไม่เกินจำนวนนัดของคนนี้ในชีตวันนั้น และช่องละ 1 ครั้ง (กันกดซ้ำหรือสองคนกดพร้อมกัน)
        const [, put] = (await sql.transaction([sql(`SELECT pg_advisory_xact_lock(hashtext('physio-free'))`),
          sql(`INSERT INTO clinical_notes (id, resident_id, resident_name, branch_name, kind, title, body, data, author)
            SELECT $1, $2, $3, $4, 'physio', $5, $6, $7::jsonb, $8
            WHERE (SELECT count(*) FROM clinical_notes n WHERE n.kind = 'physio' AND n.resident_id = $2 AND ${APPT_DAY("n.")} = $11::date) < $9::int
              AND NOT EXISTS (SELECT 1 FROM clinical_notes n WHERE n.kind = 'physio' AND n.resident_id = $2 AND n.data->'sheet'->>'cell' = $10 AND ${APPT_DAY("n.")} = $11::date) RETURNING id`,
            [id, r.id, r.full_name, r.branch_name, `การฟื้นฟู${a.service ? ` ${a.service}` : ""} (ยังไม่มีคอร์ส)${no && a.total ? ` · ในชีตครั้งที่ ${no}/${a.total}` : ""}`, text(b.body, 4000) || null, JSON.stringify(data), me.name, mine.length, cell, on])])) as unknown as { id: string }[][];
        if (!put.length) return bad("นัดนี้บันทึกแล้ว · ไม่บันทึกซ้ำ", 409);
        const an = await numberSession(id).catch((e) => { console.error("numberSession", e); return null; });
        await audit(req, me, [{ area: "physio", action: "create", recordId: id, summary: `บันทึกการฟื้นฟูโดยยังไม่มีคอร์ส${appointmentAudit(on, r.today)}${an ? ` · ${an}` : ""} · ${r.full_name} · รอแคชเชียร์${by.id !== me.id ? ` · บันทึกแทน ${by.name}` : ""}`, branch: r.branch_name }]);
        return NextResponse.json({ ok: true, an, nocourse: true });
      }
      case "supply_item": {
        if (!canManage(me)) return forbidden("บัญชีนี้ไม่มีสิทธิ์จัดการคลังเวชภัณฑ์");
        const name = text(b.name, 120);
        if (!name) return bad("กรุณากรอกชื่อเวชภัณฑ์");
        const price = Math.max(0, Number(b.price) || 0), stock = Math.max(0, Math.floor(Number(b.stock) || 0)), unit = text(b.unit, 30) || "ชิ้น";
        const branch = scoped(me) ? me.branch : text(b.branch, 120) || me.branch;
        const id = typeof b.id === "string" && b.id ? b.id : randomUUID();
        if (b.id) {
          const [it] = (await sql`SELECT branch_name FROM supply_items WHERE id = ${id}`) as { branch_name: string }[];
          if (!it) return bad("ไม่พบรายการ", 404);
          if (scoped(me) && it.branch_name !== me.branch) return forbidden();
          await sql`UPDATE supply_items SET name = ${name}, unit = ${unit}, price = ${price}, stock = ${stock} WHERE id = ${id}`;
        } else {
          await sql`INSERT INTO supply_items (id, branch_name, name, unit, price, stock) VALUES (${id}, ${branch}, ${name}, ${unit}, ${price}, ${stock})`;
        }
        await audit(req, me, [{ area: "supplies", action: b.id ? "update" : "create", recordId: id, summary: `เวชภัณฑ์ ${name} คงเหลือ ${stock} ${unit}`, branch }]);
        return NextResponse.json({ ok: true, id });
      }
      case "supply_issue": {
        if (!canRead(me)) return forbidden();
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        const qty = Math.floor(Number(b.qty));
        if (!(qty > 0 && qty <= 1000)) return bad("กรุณาระบุจำนวนที่เบิก");
        // ตัดสต็อกในคำสั่งเดียว: ของไม่พอ = ไม่ตัด (กันสองเครื่องเบิกพร้อมกันจนติดลบ)
        const left = (await sql(`UPDATE supply_items SET stock = stock - $1 WHERE id = $2 AND stock >= $1 ${scoped(me) ? "AND branch_name = $3" : ""}
                                RETURNING id, name, unit, price::float, stock, branch_name`, scoped(me) ? [qty, String(b.itemId ?? ""), me.branch] : [qty, String(b.itemId ?? "")])) as { id: string; name: string; unit: string; price: number; stock: number; branch_name: string }[];
        if (!left.length) return bad("เวชภัณฑ์ในคลังไม่พอ หรือไม่พบรายการ", 409);
        const it = left[0];
        const id = randomUUID();
        await sql`INSERT INTO supply_issues (id, branch_name, resident_id, resident_name, item_id, item_name, unit, qty, price, issued_by)
                  VALUES (${id}, ${o.r.branch_name}, ${o.r.id}, ${o.r.full_name}, ${it.id}, ${it.name}, ${it.unit}, ${qty}, ${it.price}, ${me.name})`;
        await audit(req, me, [{ area: "supplies", action: "update", recordId: id, summary: `เบิก ${it.name} ${qty} ${it.unit} · ${o.r.full_name}`, branch: o.r.branch_name }]);
        return NextResponse.json({ ok: true, id, stock: it.stock });
      }
      case "own_supply_in": {
        // รับเวชภัณฑ์ที่ญาตินำมา · รายการเดิม (supplyId หรือชื่อ+หน่วยเดียวกัน) = เพิ่มจำนวน · ไม่มี = สร้างใหม่
        if (!canRead(me) && !can(me, "app.pharmacy")) return forbidden();
        const o = await residentOf(me, String(b.residentId ?? ""));
        if (!o.r) return o.res;
        const qty = Math.round(Number(b.qty) * 100) / 100;
        if (!(qty > 0 && qty <= 100000)) return bad("กรุณาระบุจำนวนที่รับ");
        const name = text(b.name, 120), unit = text(b.unit, 30) || "ชิ้น", note = text(b.note, 300) || null;
        let [it] = (b.supplyId ? await sql`SELECT id, name, unit FROM resident_supplies WHERE id = ${String(b.supplyId)} AND resident_id = ${o.r.id}`
          : await sql`SELECT id, name, unit FROM resident_supplies WHERE resident_id = ${o.r.id} AND lower(name) = lower(${name}) AND coalesce(unit, '') = ${unit} LIMIT 1`) as { id: string; name: string; unit: string }[];
        if (!it) {
          if (!name) return bad("กรุณากรอกชื่อเวชภัณฑ์");
          const id = randomUUID();
          await sql`INSERT INTO resident_supplies (id, branch_name, resident_id, resident_name, name, unit, stock, created_by) VALUES (${id}, ${o.r.branch_name}, ${o.r.id}, ${o.r.full_name}, ${name}, ${unit}, 0, ${me.name})`;
          it = { id, name, unit };
        }
        const [after] = (await sql`UPDATE resident_supplies SET stock = stock + ${qty}, updated_at = now() WHERE id = ${it.id} RETURNING stock::float`) as { stock: number }[];
        await sql`INSERT INTO resident_supply_moves (id, supply_id, branch_name, resident_id, resident_name, name, unit, kind, qty, stock_after, note, by_name)
                  VALUES (${randomUUID()}, ${it.id}, ${o.r.branch_name}, ${o.r.id}, ${o.r.full_name}, ${it.name}, ${it.unit}, 'รับเข้า', ${qty}, ${after.stock}, ${note}, ${me.name})`;
        await audit(req, me, [{ area: "supplies", action: "update", recordId: it.id, summary: `รับเวชภัณฑ์จากญาติ ${it.name} ${qty} ${it.unit} · ${o.r.full_name} (คงเหลือ ${after.stock})`, branch: o.r.branch_name }]);
        return NextResponse.json({ ok: true, id: it.id, stock: after.stock });
      }
      case "own_supply_use":
      case "own_supply_count": {
        // เบิกใช้ (ตัดคงเหลือ · ของไม่พอ = ไม่ตัด) / ตรวจนับ (ตั้งคงเหลือตามที่นับจริง บันทึกส่วนต่าง)
        if (!canRead(me) && !can(me, "app.pharmacy")) return forbidden();
        const [it] = (await sql`SELECT id, branch_name, resident_id, resident_name, name, unit, stock::float FROM resident_supplies WHERE id = ${String(b.supplyId ?? "")}`) as { id: string; branch_name: string; resident_id: string; resident_name: string; name: string; unit: string; stock: number }[];
        if (!it) return bad("ไม่พบรายการ", 404);
        if (scoped(me) && it.branch_name !== me.branch) return forbidden();
        const note = text(b.note, 300) || null;
        let qty: number, after: number;
        if (b.op === "own_supply_use") {
          qty = Math.round(Number(b.qty) * 100) / 100;
          if (!(qty > 0 && qty <= 100000)) return bad("กรุณาระบุจำนวนที่เบิก");
          const r = (await sql`UPDATE resident_supplies SET stock = stock - ${qty}, updated_at = now() WHERE id = ${it.id} AND stock >= ${qty} RETURNING stock::float`) as { stock: number }[];
          if (!r.length) return bad(`ของไม่พอ · คงเหลือ ${it.stock} ${it.unit}`, 409);
          after = r[0].stock;
        } else {
          const counted = Math.round(Number(b.counted) * 100) / 100;
          if (!(counted >= 0 && counted <= 100000) || b.counted === "" || b.counted == null) return bad("กรุณาใส่จำนวนที่นับได้จริง");
          qty = Math.round((counted - it.stock) * 100) / 100;
          if (qty !== 0 && !note) return bad("จำนวนไม่ตรงกับในระบบ · กรุณาใส่หมายเหตุ เช่น ญาตินำกลับ หรือใช้ไปแล้วไม่ได้บันทึก");
          await sql`UPDATE resident_supplies SET stock = ${counted}, updated_at = now() WHERE id = ${it.id}`;
          after = counted;
        }
        await sql`INSERT INTO resident_supply_moves (id, supply_id, branch_name, resident_id, resident_name, name, unit, kind, qty, stock_after, note, by_name)
                  VALUES (${randomUUID()}, ${it.id}, ${it.branch_name}, ${it.resident_id}, ${it.resident_name}, ${it.name}, ${it.unit}, ${b.op === "own_supply_use" ? "เบิกใช้" : "ตรวจนับ"}, ${qty}, ${after}, ${note}, ${me.name})`;
        await audit(req, me, [{ area: "supplies", action: "update", recordId: it.id, summary: b.op === "own_supply_use" ? `เบิกใช้เวชภัณฑ์ของผู้ป่วย ${it.name} ${qty} ${it.unit} · ${it.resident_name} (คงเหลือ ${after})` : `ตรวจนับเวชภัณฑ์ของผู้ป่วย ${it.name} · ${it.resident_name} · ในระบบ ${it.stock} นับได้ ${after}${qty ? ` (ต่าง ${qty > 0 ? "+" : ""}${qty})` : " (ตรงกัน)"}`, branch: it.branch_name }]);
        return NextResponse.json({ ok: true, stock: after, diff: b.op === "own_supply_count" ? qty : undefined });
      }
      case "supply_bill": {
        if (!can(me, "billing") && !can(me, "contracts")) return forbidden();
        const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, 200);
        const cids = (Array.isArray(b.courseIds) ? b.courseIds : []).map(String).slice(0, 50);
        if (cids.length) await sql(`UPDATE physio_courses SET invoice_id = $1 WHERE id = ANY($2) AND ${unbilledSql("invoice_id")} ${scoped(me) ? "AND branch_name = $3" : ""}`,
          scoped(me) ? [String(b.invoiceId ?? ""), cids, me.branch] : [String(b.invoiceId ?? ""), cids]);
        const nids = (Array.isArray(b.noteIds) ? b.noteIds : []).map(String).slice(0, 200);
        if (nids.length) await sql(`UPDATE clinical_notes SET invoice_id = $1 WHERE id = ANY($2) AND ${unbilledSql("invoice_id")} ${scoped(me) ? "AND branch_name = $3" : ""}`,
          scoped(me) ? [String(b.invoiceId ?? ""), nids, me.branch] : [String(b.invoiceId ?? ""), nids]);
        const mids = (Array.isArray(b.medIds) ? b.medIds : []).map(String).slice(0, 200);
        if (mids.length) await sql(`UPDATE stock_moves SET invoice_id = $1 WHERE id = ANY($2) AND ${unbilledSql("invoice_id")} ${scoped(me) ? "AND branch_name = $3" : ""}`,
          scoped(me) ? [String(b.invoiceId ?? ""), mids, me.branch] : [String(b.invoiceId ?? ""), mids]);
        if (!ids.length) return NextResponse.json({ ok: true });
        await sql(`UPDATE supply_issues SET invoice_id = $1 WHERE id = ANY($2) AND ${unbilledSql("invoice_id")} ${scoped(me) ? "AND branch_name = $3" : ""}`,
          scoped(me) ? [String(b.invoiceId ?? ""), ids, me.branch] : [String(b.invoiceId ?? ""), ids]);
        return NextResponse.json({ ok: true });
      }
      case "doc_file": {
        if (!can(me, "official-docs")) return forbidden();
        const data = typeof b.data === "string" ? b.data : "";
        if (!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,/.test(data) || data.length > 5_600_000) return bad("แนบได้เฉพาะรูปหรือ PDF ขนาดไม่เกิน 4 MB");
        const [d] = (await sql`SELECT id, title, branch_name FROM official_documents WHERE id = ${String(b.id ?? "")}`) as Record<string, string>[];
        if (!d) return bad("ไม่พบเอกสาร", 404);
        if (scoped(me) && d.branch_name && d.branch_name !== me.branch) return forbidden();
        await sql`UPDATE official_documents SET file_name = ${text(b.name, 200) || "ไฟล์แนบ"}, file_data = ${await saveFile(data, "docs")}, updated_at = now() WHERE id = ${d.id}`;
        await audit(req, me, [{ area: "docs", action: "update", recordId: d.id, summary: `แนบไฟล์ · ${d.title}`, branch: d.branch_name }]);
        return NextResponse.json({ ok: true });
      }
      case "doc_settings": {
        if (me.role !== "Global Admin" && me.role !== "Branch Admin") return forbidden("ตั้งข้อความเอกสารได้เฉพาะผู้จัดการขึ้นไป");
        const key = text(b.key, 60);
        if (!/^[a-z_]+$/.test(key)) return bad("ชื่อการตั้งค่าไม่ถูกต้อง");
        // บริษัทที่สาขาสังกัด (lib/companies): ระดับองค์กร แก้ได้เฉพาะผู้บริหาร เหมือนข้อมูลสาขา
        if (key === "companies" && me.role !== "Global Admin") return forbidden("แก้ข้อมูลบริษัทได้เฉพาะผู้บริหาร");
        if (key === "companies") { try { if (!Array.isArray(JSON.parse(String(b.value)))) return bad("ข้อมูลบริษัทไม่ถูกต้อง"); } catch { return bad("ข้อมูลบริษัทไม่ถูกต้อง"); } }
        const value = typeof b.value === "string" ? b.value.slice(0, 20000) : "";
        await sql`INSERT INTO doc_settings (key, value, updated_by, updated_at) VALUES (${key}, ${value}, ${me.name}, now())
                  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`;
        await audit(req, me, [{ area: "doc_settings", action: "update", recordId: key, summary: `ข้อความเอกสาร · ${key}`, branch: null }]);
        return NextResponse.json({ ok: true });
      }
      default:
        return bad("unknown op");
    }
  } catch (e) {
    console.error("[api/clinic]", e);
    return bad("database error", 500);
  }
}
