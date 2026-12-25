"use client";
import { useEffect, useState } from "react";
import { Field, Modal } from "./ui";
import { useApp } from "@/lib/app";
import { useSession } from "@/lib/session";
import { can, residentsLite } from "@/lib/perms";
import { handoff, residentsHandoff } from "@/lib/handoff";
import { refreshData } from "@/lib/store";
import { WAIT_EVENT } from "@/lib/staffIntent";
import { OPD } from "@/lib/rooms";

type Who = { id: string; name: string; branch: string; age: string | null };
/** คนที่กดเปิดสัญญา · id = อยู่ในทะเบียนแล้ว · key = ชื่อจาก Google Sheet ที่ยังไม่มีในทะเบียน (เพิ่มตอนกดไปต่อเท่านั้น) */
export type WaitTarget = { id?: string; key?: string; newPerson?: boolean; name: string; branch: string; age: string | null };

/** เรียก api/wait-contract · คืน error เป็นข้อความ */
export async function waitPost(body: Record<string, unknown>): Promise<{ resident: Who; wait: boolean } | { error: string; stale: boolean }> {
  try {
    const r = await fetch("/api/wait-contract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = (await r.json().catch(() => null)) as { error?: string; resident?: Who; wait?: boolean } | null;
    return r.ok && d?.resident ? { resident: d.resident, wait: !!d.wait } : { error: d?.error || "บันทึกไม่สำเร็จ", stale: r.status === 409 };
  } catch { return { error: "เชื่อมต่อไม่ได้ · ลองใหม่", stale: false }; }
}

/** ดึงทะเบียนใหม่หลังปิดหน้าต่าง (lib/store ไม่ดึงระหว่างมีหน้าต่างเปิดอยู่) */
const fresh = async () => { await new Promise((ok) => setTimeout(ok, 60)); await refreshData("residents"); };
/** บันทึกเป็น OPD จากข้อมูลล่าสุดของคนนี้บน server · คืนข้อความเมื่อไม่สำเร็จ (เช่น ชื่อซ้ำในสาขา) */
async function saveOpd(id: string, name: string): Promise<string> {
  try {
    const url = "/api/data/residents", l = await fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)) as { items?: { id: string; data: string[] }[] } | null;
    const it = l?.items?.find((x) => x.id === id);
    if (!it) return "ไม่พบชื่อนี้ในทะเบียน · โหลดหน้านี้ใหม่";
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "upsert", items: [{ id, data: it.data.map((x, k) => (k === 0 ? name : k === 2 ? "-" : k === 5 ? OPD : k === 7 ? "" : x)) }] }) });
    return r.ok ? "" : ((await r.json().catch(() => null)) as { error?: string } | null)?.error || "บันทึกไม่สำเร็จ";
  } catch { return "เชื่อมต่อไม่ได้ · ลองใหม่"; }
}

/**
 * เปิดสัญญาให้คนที่รอเปิดสัญญา: เลือกประเภทก่อน (25 ธ.ค. 2569) · ใช้เฉพาะคนจากรายการรอเปิดสัญญา ฟอร์ม "เปิดสัญญาใหม่ / มัดจำห้อง" ไม่มีขั้นนี้
 *  IPD = ไปฟอร์มสัญญา เลือกห้องและเตียง · OPD = ไม่ทำสัญญาห้อง ระบบออก HN แล้วไปหน้าซื้อคอร์ส
 */
export default function WaitKind({ target, onClose, onStale }: { target: WaitTarget | null; onClose: () => void; onStale?: () => void }) {
  const { go, toast } = useApp();
  const { user } = useSession();
  const [kind, setKind] = useState<"ipd" | "opd">("ipd");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setKind("ipd"); setName(target?.name ?? ""); setBusy(false); }, [target]);
  if (!target) return null;

  const next = async () => {
    const full = name.trim().replace(/\s+/g, " ");
    if (kind === "opd" && !full) return toast("กรุณากรอกชื่อ-นามสกุล");
    setBusy(true);
    try {
      let who: Who = { id: target.id ?? "", name: target.name, branch: target.branch, age: target.age };
      if (!target.id) {
        const d = await waitPost({ op: "open", branch: target.branch, key: target.key, newPerson: target.newPerson });
        if ("error" in d) { toast(d.error); if (d.stale) { onClose(); onStale?.(); } return; }
        who = d.resident;
      }
      if (kind === "ipd") {
        const f = Array.from({ length: 29 }, () => "");
        f[1] = who.branch; f[2] = who.name; f[13] = who.age && who.age !== "-" ? who.age : ""; f[24] = "[]";
        handoff.set({ prefill: f, quoteId: "", quoteNo: "", residentId: who.id });
        onClose(); await fresh(); return go("contracts");
      }
      // OPD: คนเดิมในทะเบียน เปลี่ยนสถานะ ไม่มีห้อง/เตียง · server ออก HN ให้และเปลี่ยนชื่อในข้อมูลที่เกี่ยวข้องตาม
      const r = await saveOpd(who.id, full);
      if (r) return toast(r);
      onClose(); await fresh();
      window.dispatchEvent(new CustomEvent(WAIT_EVENT));
      if (can(user, "residents") || residentsLite(user)) { residentsHandoff.set(`physio:${who.id}`); go("residents"); toast(`${full} เป็น OPD แล้ว · ซื้อคอร์สได้ในหน้านี้`); }
      else { toast(`${full} เป็น OPD แล้ว`); onStale?.(); }
    } finally { setBusy(false); }
  };
  return (
    <Modal open title={`เปิดสัญญา · ${target.name}`} onClose={() => { if (!busy) onClose(); }} footer={<>
      <button type="button" className="btn-soft" disabled={busy} onClick={onClose}>ปิด</button>
      <button type="button" className="btn-primary" disabled={busy} onClick={next}>{busy ? "กำลังบันทึก…" : kind === "ipd" ? "ไปกรอกสัญญา" : "ยืนยัน OPD แล้วไปซื้อคอร์ส"}</button></>}>
      <fieldset className="wk">
        <legend>ประเภทผู้รับบริการ</legend>
        {([["ipd", "IPD พักที่ศูนย์", "ทำสัญญา เลือกห้องและเตียง"], ["opd", "OPD มาเฉพาะฟื้นฟู", "ไม่ทำสัญญาห้อง ไม่ใช้เตียง"]] as const).map(([k, t, d]) => (
          <label key={k} className={kind === k ? "is-on" : ""}><input type="radio" name="wait-kind" checked={kind === k} disabled={busy} onChange={() => setKind(k)} /><span><b>{t}</b><small>{d}</small></span></label>
        ))}
      </fieldset>
      {kind === "opd" && <div className="mt-4"><Field label="ชื่อ-นามสกุล (แก้ให้ตรงบัตรได้)"><input value={name} disabled={busy} onChange={(e) => setName(e.target.value)} /></Field></div>}
    </Modal>
  );
}
