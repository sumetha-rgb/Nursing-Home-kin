"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePoll } from "@/lib/autoRefresh";
import type { Role, SessionUser } from "@/lib/roles";
import { boardFor, nameTag, onDate, schedOf, whoOn, type PhysioBoard } from "@/lib/physio";
import { can } from "@/lib/perms";
import PhysioKin, { type PhysioView } from "./PhysioKin";

/**
 * KinApp ของผู้บริหาร → ทีมฟื้นฟู (24 ธ.ค. 2569): เริ่มที่ทั้งทีม (ไม่เลือกคน) หรือเลือกนักบำบัด 1 คน แล้วเห็นหน้า วันนี้ / ตาราง / ผู้รับบริการ แบบที่คนนั้นเห็น · มีสิทธิ์บันทึกการฟื้นฟู = กดนัดของวันนี้บันทึกแทนได้ (เก็บว่าใครบันทึกแทนใคร) นอกนั้นดูอย่างเดียว
 *  ข้อมูลชุดเดียวจาก /api/clinic?op=physio_board (สิทธิ์ของผู้บริหารเอง) แล้วคัดเฉพาะของคนที่เลือก · เปลี่ยนคนไม่ต้องดึงใหม่
 *  เลือกดูในฐานะสาขาอยู่ = เลือกได้เฉพาะคนของสาขานั้น
 */
export default function PhysioWatch({ view, user, onResident }: { view: PhysioView; user: SessionUser; onResident?: (id: string, tab?: string) => void }) {
  const [d, setD] = useState<PhysioBoard | null>(null);
  const [err, setErr] = useState(false);
  const [sel, setSel] = useState("");
  const key = `kin.app.watch.${user.id}`;
  useEffect(() => { try { setSel(localStorage.getItem(key) ?? ""); } catch { /* ไม่จำก็ได้ */ } }, [key]);
  const load = useCallback(() => {
    fetch("/api/clinic?op=physio_board", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((x) => { setD(x); setErr(false); }).catch(() => setErr(true));
  }, []);
  usePoll(load, 120_000, [load]);
  const people = useMemo(() => (d?.therapists ?? []).filter((t) => user.role === "Global Admin" || t.branch === user.branch), [d, user.role, user.branch]);
  const branches = useMemo(() => [...new Set(people.map((t) => t.branch))].sort((a, b) => a.localeCompare(b, "th")), [people]);
  // ยังไม่เลือกคน = ทั้งทีมของสาขา · ไม่เคยเลือกเลย = สาขาที่มีนัดวันนี้มากที่สุด
  const teams = useMemo(() => branches.map((b) => ({ id: `team:${b}`, name: "", branch: b, role: "Physio" })), [branches]);
  const who = useMemo(() => {
    const hit = people.find((t) => t.id === sel) ?? teams.find((t) => t.id === sel);
    if (hit || !d) return hit;
    const at = new Map(people.map((t) => [t.id, t.branch])), n = new Map<string, number>(), add = (id?: string | null) => { const b = id ? at.get(id) : undefined; if (b !== undefined) n.set(b, (n.get(b) ?? 0) + 1); };
    for (const c of d.cases) if (onDate(schedOf(c), d.date)) add(whoOn(c, d.date)?.id);
    for (const b of d.blocks ?? []) if (b.pt && b.date === d.date) add(b.therapist_id);
    return [...teams].sort((a, b) => (n.get(b.branch) ?? 0) - (n.get(a.branch) ?? 0))[0];
  }, [people, teams, sel, d]);
  const team = !!who?.id.startsWith("team:");
  const board = useMemo(() => (d && who ? boardFor(d, who) : null), [d, who]);
  if (!d) return err
    ? <p className="pk-empty">โหลดตารางทีมฟื้นฟูไม่สำเร็จ <button type="button" className="kn-link" onClick={load}>ลองใหม่</button></p>
    : <p className="pk-empty">กำลังโหลด…</p>;
  if (!who || !board) return <p className="pk-empty">สาขานี้ยังไม่มีคนในทีมฟื้นฟู</p>;
  const pick = (id: string) => { setSel(id); try { localStorage.setItem(key, id); } catch { /* ไม่จำก็ได้ */ } };
  return <>
    <div className="pk-watch">
      <label htmlFor="pk-watch-sel">ดูมุมมองของ</label>
      <select id="pk-watch-sel" value={who.id} onChange={(e) => pick(e.target.value)}>
        {branches.map((b) => <optgroup key={b} label={b || "ยังไม่ระบุสาขา"}><option value={`team:${b}`}>ทั้งทีม {b} (ไม่เลือกคน)</option>{people.filter((t) => t.branch === b).map((t) => <option key={t.id} value={t.id}>{nameTag(t)}</option>)}</optgroup>)}
      </select>
      <small>{team ? "ยังไม่เลือกคน เห็นนัดของทุกคนในทีม" : "เห็นแบบเดียวกับที่คนนี้เห็น"}{can(user, "physio.record") ? " · กดนัดของวันนี้เพื่อบันทึกแทนได้" : " · ดูได้อย่างเดียว"}</small>
    </div>
    <PhysioKin key={who.id} view={view} user={{ id: who.id, name: who.name, email: "", role: who.role as Role, branch: who.branch }} watch={{ board, reload: load, team }} onCount={noCount} onResident={onResident} />
  </>;
}
const noCount = () => {};
