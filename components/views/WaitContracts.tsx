"use client";
import { useCallback, useEffect, useState } from "react";
import { DataTable, Field, Modal, PageHeader, Section } from "../ui";
import WaitKind, { waitPost, type WaitTarget } from "../WaitKind";
import { useApp } from "@/lib/app";
import { useSession } from "@/lib/session";
import { can } from "@/lib/perms";
import { WAIT_EVENT } from "@/lib/staffIntent";
import type { WaitPerson } from "@/lib/rooms";

/** เมนู "รอเปิดสัญญา": รวมคนที่ยังไม่มีสัญญาไว้หน้าเดียว · แคชเชียร์/ผู้จัดการกดเปิด ตำแหน่งอื่นดูอย่างเดียว */
export function WaitContracts() {
  const { user } = useSession();
  const { toast } = useApp();
  const [items, setItems] = useState<WaitPerson[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<WaitPerson | null>(null);
  const [pick, setPick] = useState<WaitTarget | null>(null);
  const canOpen = can(user, "contracts");
  const load = useCallback(() => {
    fetch("/api/wait-contract", { cache: "no-store" }).then(async (r) => { const d = await r.json().catch(() => null); if (!r.ok || !d?.items) throw new Error(d?.error || "โหลดรายการไม่สำเร็จ"); return d.items as WaitPerson[]; })
      .then((l) => { setItems(l); setErr(""); window.dispatchEvent(new CustomEvent(WAIT_EVENT, { detail: l.length })); }).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  const keyOf = (p: WaitPerson) => p.id.replace(/^sheet:/, "");
  const target = (p: WaitPerson, o: Partial<WaitTarget> = {}): WaitTarget => ({ ...(p.state === "wait" ? { id: p.id } : { key: keyOf(p) }), name: p.name, branch: p.branch, age: p.age, ...o });
  const open = (p: WaitPerson) => (p.near?.length ? setAsk(p) : setPick(target(p)));
  /** ชื่อคล้าย = คนเดียวกับในทะเบียน · คนที่ไม่ได้รอเปิดสัญญา จับคู่แล้วจบ ไม่ต้องเปิดใหม่ */
  const match = async (p: WaitPerson, residentId: string) => {
    setBusy(true);
    const d = await waitPost(p.state === "wait" ? { op: "same", id: p.id, residentId } : { op: "match", branch: p.branch, key: keyOf(p), residentId });
    setBusy(false);
    if ("error" in d) { toast(d.error); if (d.stale) { setAsk(null); load(); } return; }
    setAsk(null); load();
    if (d.wait) setPick({ id: d.resident.id, name: d.resident.name, branch: d.resident.branch, age: d.resident.age });
    else toast(`จับคู่กับ ${d.resident.name} แล้ว · คนนี้อยู่ในทะเบียนแล้ว`);
  };

  const rows = items ?? [], many = new Set(rows.map((r) => r.branch)).size > 1;
  const physio = (r: WaitPerson) => [r.no ? `ครั้งที่ ${r.no}${r.total ? `/${r.total}` : ""}` : "", r.done ? `บันทึกในระบบแล้ว ${r.done} ครั้ง` : ""].filter(Boolean).join(" · ") || "-";
  return (
    <>
      <PageHeader title="รอเปิดสัญญา" sub={canOpen ? "กดเปิดสัญญาจากหน้านี้ ครั้งที่ทีมฟื้นฟูบันทึกไว้จะอยู่กับคนเดิม" : "ดูได้อย่างเดียว · แคชเชียร์หรือผู้จัดการสาขาเป็นคนเปิดสัญญา"} />
      <Section title={items ? `ยังไม่ได้เปิดสัญญา ${rows.length} คน` : "ยังไม่ได้เปิดสัญญา"} actions={<button type="button" className="btn-soft" onClick={load}>โหลดใหม่</button>}>
        {err ? <p className="pl-warn" role="alert">{err}</p> : <DataTable loading={!items}
          columns={["ชื่อ-นามสกุล", "ห้อง", ...(many ? ["สาขา"] : []), "ทีมฟื้นฟู", "ที่มา"]}
          rows={rows.map((r) => [r.name, r.room ?? "-", ...(many ? [r.branch] : []), physio(r), r.state === "wait" ? (r.near?.length ? "ในทะเบียน · มีชื่อคล้าย" : "ในทะเบียน") : r.state === "near" ? "ตารางทีมฟื้นฟู · มีชื่อคล้าย" : "ตารางทีมฟื้นฟู"])}
          empty="ไม่มีคนรอเปิดสัญญา"
          actions={canOpen ? [
            { label: "เปิดสัญญา", tone: "primary", hidden: (i) => !!rows[i].near?.length, onClick: (i) => open(rows[i]) },
            { label: "ตรวจชื่อก่อน", tone: "primary", hidden: (i) => !rows[i].near?.length, onClick: (i) => open(rows[i]) },
          ] : undefined} />}
      </Section>
      <Modal open={!!ask} title={ask ? `${ask.room ?? ""} ${ask.name}`.trim() : ""} onClose={() => setAsk(null)} footer={<button type="button" className="btn-soft" onClick={() => setAsk(null)}>ปิด</button>}>
        {ask && <Field label="มีชื่อคล้ายกันในทะเบียน · คนนี้คือใคร">
          <div className="pl-pick">
            {(ask.near ?? []).map((r) => <button key={r.id} type="button" disabled={busy} onClick={() => match(ask, r.id)}><b>{r.name}</b><small>{r.room ? `ห้อง ${r.room}` : "ยังไม่มีห้อง"} · เป็นคนเดียวกัน</small></button>)}
            <button type="button" disabled={busy} onClick={() => { setPick(target(ask, ask.state === "wait" ? {} : { newPerson: true })); setAsk(null); }}><b>{ask.state === "wait" ? "คนละคน ยังไม่ได้เปิดสัญญา" : "คนใหม่ ยังไม่มีในทะเบียน"}</b><small>{ask.state === "wait" ? "" : `เพิ่ม ${ask.name} แล้ว`}เลือก IPD หรือ OPD ต่อ</small></button>
          </div>
        </Field>}
      </Modal>
      <WaitKind target={pick} onClose={() => setPick(null)} onStale={load} />
    </>
  );
}
