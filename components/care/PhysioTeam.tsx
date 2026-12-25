"use client";
import { useCallback, useEffect, useState } from "react";
import { usePoll } from "@/lib/autoRefresh";
import { usePushRefresh } from "@/lib/pushRefresh";
import type { SessionUser } from "@/lib/roles";
import { staffTag, teamOf, type PhysioBlock, type PhysioBoard } from "@/lib/physio";
import PhysioCalendar from "./PhysioCalendar";
import PhysioHistoryModal from "./PhysioHistoryModal";

/**
 * KinApp แท็บตาราง → ทั้งทีม (24 ธ.ค. 2569): ตารางงานทีมฟื้นฟูแบบเดียวกับที่หัวหน้าเห็นในระบบจัดการ · กดนัดของวันนี้ = เปิดแบบบันทึกทันที
 *  จัดหรือย้ายนัดได้เฉพาะผู้จัดการสาขาและหัวหน้าทีมฟื้นฟู ที่ระบบจัดการ · กดนัดที่ทำแล้ว = ดูบันทึก
 *  ข้อมูลจาก /api/clinic?op=physio_board&team=1 (ดึงเฉพาะตอนเปิดมุมมองนี้ · เหตุผลที่คนอื่นไม่ว่างถูกซ่อนจาก server)
 */
export default function PhysioTeam({ user, watch, onAppt, onBlock, tick = 0 }: { user: SessionUser; /** กดนัดที่ยังไม่ทำ · คืน false = ไม่รู้จักเคสนี้ · ไม่ส่ง = ดูอย่างเดียว */ onAppt?: (caseId: string, date: string) => boolean; /** กดนัดสีฟ้าที่ยังไม่ผูกคอร์ส */ onBlock?: (b: PhysioBlock) => void; /** เปลี่ยน = เพิ่งบันทึก ดึงตารางใหม่ */ tick?: number; /** ผู้บริหารดูมุมมองของคนนี้: ใช้ข้อมูลที่ส่งมา ไม่ดึงเอง */ watch?: { board: PhysioBoard } }) {
  const [own, setD] = useState<PhysioBoard | null>(null);
  const ro = !!watch, d = watch?.board ?? own;
  const [err, setErr] = useState(false);
  const [hist, setHist] = useState<{ id: string; name: string } | null>(null);
  const load = useCallback(() => {
    if (ro) return;
    fetch("/api/clinic?op=physio_board&team=1", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((x) => { setD(x); setErr(false); }).catch(() => setErr(true));
  }, [ro]);
  usePushRefresh((t) => t.startsWith("physio"), load);
  usePoll(load, 120_000, [load]);
  useEffect(() => { if (tick) load(); }, [tick, load]);

  if (!d) return err
    ? <p className="pk-empty">โหลดตารางไม่สำเร็จ <button type="button" className="kn-link" onClick={load}>ลองใหม่</button></p>
    : <p className="pk-empty">กำลังโหลด…</p>;
  // คอลัมน์ = คนในทีมของสาขา + คนสาขาอื่นที่มาทำเคสที่นี่ (กติกาเดียวกับหน้าตารางทีมฟื้นฟู)
  const helping = new Set(d.cases.filter((c) => c.branch_name === user.branch).flatMap((c) => teamOf(c).map((t) => t.id)));
  const people = d.therapists.filter((t) => t.id === user.id || t.branch === user.branch || helping.has(t.id))
    .map((t) => { const tag = staffTag(t.role); return { id: t.id, name: tag ? `${t.name} · ${tag}` : t.name }; });
  return (
    <div className="pk-team">
      <PhysioCalendar d={d} cases={d.cases} therapists={people} today={d.date} canAssign={false} meId={user.id} compact
        openAll={!!onAppt} onBlock={onBlock}
        onOpen={(x) => { if (!x.caseId || (x.status !== "done" && onAppt?.(x.caseId, x.date))) return; setHist({ id: x.caseId, name: x.resident }); }} />
      <PhysioHistoryModal courseId={hist?.id ?? null} title={hist?.name ?? ""} onClose={() => setHist(null)} />
    </div>
  );
}
