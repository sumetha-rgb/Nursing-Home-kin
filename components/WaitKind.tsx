"use client";
import { useEffect, useState } from "react";
import { Field, Modal } from "./ui";
import { useApp } from "@/lib/app";
import { useSession } from "@/lib/session";
import { can, residentsLite } from "@/lib/perms";
import { handoff, residentsHandoff } from "@/lib/handoff";
import { refreshData } from "@/lib/store";
import { WAIT_EVENT } from "@/lib/staffIntent";
import { isOpd, OPD, waitContract } from "@/lib/rooms";
import { ChipChoice, TagInput } from "./ContractInputs";
import { useOptions } from "./OptionSettings";
import { NO_ALLERGY } from "@/lib/medicalLists";
import { OPD_EMPTY, opdProblem, type OpdInfo } from "@/lib/opd";

type Who = { id: string; name: string; branch: string; age: string | null };
/** คนที่กดเปิดสัญญา · id = อยู่ในทะเบียนแล้ว · key = ชื่อจาก Google Sheet ที่ยังไม่มีในทะเบียน (เพิ่มตอนกดไปต่อเท่านั้น) */
export type WaitTarget = { id?: string; key?: string; newPerson?: boolean; name: string; branch: string; age: string | null;
  /** เป็น OPD อยู่แล้ว = แก้ข้อมูล OPD อย่างเดียว */ edit?: boolean };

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
/** บันทึกเบอร์โทร แพ้ยา ผู้ติดต่อ ของ OPD · คืนข้อความเมื่อไม่สำเร็จ */
async function saveInfo(id: string, info: OpdInfo): Promise<string> {
  try {
    const r = await fetch("/api/wait-contract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "opd", id, info }) });
    return r.ok ? "" : ((await r.json().catch(() => null)) as { error?: string } | null)?.error || "บันทึกไม่สำเร็จ";
  } catch { return "เชื่อมต่อไม่ได้ · ลองใหม่"; }
}
/** บันทึกเป็น OPD จากข้อมูลล่าสุดของคนนี้บน server · chronic null = ไม่แตะโรคประจำตัวเดิม · คืนข้อความเมื่อไม่สำเร็จ (เช่น ชื่อซ้ำในสาขา) */
async function saveOpd(id: string, name: string, chronic: string | null): Promise<string> {
  try {
    const url = "/api/data/residents", l = await fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)) as { items?: { id: string; data: string[] }[] } | null;
    const it = l?.items?.find((x) => x.id === id);
    if (!it) return "ไม่พบชื่อนี้ในทะเบียน · โหลดหน้านี้ใหม่";
    // มีคนเปิดสัญญาให้ไปแล้วระหว่างนี้ = ไม่เปลี่ยนเป็น OPD ทับ
    if (!waitContract(it.data[5]) && !isOpd(it.data[5]) && !(it.data[5] ?? "").startsWith("ย้ายออก")) return "คนนี้เปิดสัญญาแล้ว · โหลดหน้านี้ใหม่";
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "upsert", items: [{ id, data: it.data.map((x, k) => (k === 0 ? name : k === 2 ? "-" : k === 4 && chronic !== null ? chronic : k === 5 ? OPD : k === 7 ? "" : x)) }] }) });
    return r.ok ? "" : ((await r.json().catch(() => null)) as { error?: string } | null)?.error || "บันทึกไม่สำเร็จ";
  } catch { return "เชื่อมต่อไม่ได้ · ลองใหม่"; }
}

/**
 * เปิดสัญญาให้คนที่รอเปิดสัญญา: เลือกประเภทก่อน (25 ธ.ค. 2569) · ใช้เฉพาะคนจากรายการรอเปิดสัญญา ฟอร์ม "เปิดสัญญาใหม่ / มัดจำห้อง" ไม่มีขั้นนี้
 *  IPD = ไปฟอร์มสัญญา เลือกห้องและเตียง · OPD = ลงทะเบียนโดยไม่มีสัญญาห้อง กรอกเบอร์โทรและแพ้ยา ระบบออก HN แล้วไปหน้าซื้อคอร์ส
 *  target.edit = แก้ข้อมูลของคนที่เป็น OPD แล้ว (หน้าผู้รับบริการ)
 */
export default function WaitKind({ target, onClose, onStale }: { target: WaitTarget | null; onClose: () => void; onStale?: () => void }) {
  const { go, toast } = useApp();
  const { user } = useSession();
  const [kind, setKind] = useState<"ipd" | "opd">("ipd");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<OpdInfo>(OPD_EMPTY);
  const [chronic, setChronic] = useState("");
  /** โหลดข้อมูลเดิมของคนนี้แล้ว · wait = กำลังโหลด · bad = โหลดไม่ได้ (ห้ามบันทึกทับ) */
  const [had, setHad] = useState<"wait" | "ok" | "bad">("ok");
  const relOpts = useOptions("relations").values, drugOpts = useOptions("allergy_drugs").values, foodOpts = useOptions("food_allergens").values;
  const load = async (id: string) => {
    setHad("wait");
    const d = await fetch(`/api/wait-contract?op=opd&id=${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { info: OpdInfo; chronic: string } | null;
    return d;
  };
  useEffect(() => {
    setKind(target?.edit ? "opd" : "ipd"); setName(target?.name ?? ""); setBusy(false); setInfo(OPD_EMPTY); setChronic(""); setHad("ok");
    if (!target?.id) return;
    let live = true;
    load(target.id).then((d) => { if (!live) return; if (d) { setInfo(d.info); setChronic(d.chronic); } setHad(d ? "ok" : "bad"); });
    return () => { live = false; };
  }, [target]);
  if (!target) return null;
  const put = (x: Partial<OpdInfo>) => setInfo((v) => ({ ...v, ...x }));

  const next = async () => {
    const full = name.trim().replace(/\s+/g, " ");
    const miss = kind !== "opd" ? "" : !full ? "กรุณากรอกชื่อ-นามสกุล" : opdProblem(info);
    if (miss) return toast(miss);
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
      const r = (await saveInfo(who.id, info)) || (await saveOpd(who.id, full, target.id || chronic.trim() ? chronic.trim() : null));
      if (r) return toast(r);
      onClose(); await fresh();
      window.dispatchEvent(new CustomEvent(WAIT_EVENT));
      if (target.edit) return toast(`บันทึกข้อมูล OPD ของ ${full} แล้ว`);
      if (can(user, "residents") || residentsLite(user)) { residentsHandoff.set(`physio:${who.id}`); go("residents"); toast(`${full} เป็น OPD แล้ว · ซื้อคอร์สได้ในหน้านี้`); }
      else { toast(`${full} เป็น OPD แล้ว`); onStale?.(); }
    } finally { setBusy(false); }
  };
  return (
    <Modal open title={`${target.edit ? "ข้อมูล OPD" : kind === "opd" ? "ลงทะเบียน OPD" : "เปิดสัญญา"} · ${target.name}`} onClose={() => { if (!busy) onClose(); }} footer={<>
      <button type="button" className="btn-soft" disabled={busy} onClick={onClose}>ปิด</button>
      <button type="button" className="btn-primary" disabled={busy || (kind === "opd" && had !== "ok")} onClick={next}>{busy ? "กำลังบันทึก…" : target.edit ? "บันทึก" : kind === "ipd" ? "ไปกรอกสัญญา" : "ลงทะเบียน OPD แล้วไปซื้อคอร์ส"}</button></>}>
      {!target.edit && <fieldset className="wkind">
        <legend>ประเภทผู้รับบริการ</legend>
        {([["ipd", "IPD พักที่ศูนย์", "ทำสัญญา เลือกห้องและเตียง"], ["opd", "OPD มาเฉพาะฟื้นฟู", "ไม่มีสัญญาห้อง เก็บเงินตอนซื้อคอร์ส"]] as const).map(([k, t, d]) => (
          <label key={k} className={kind === k ? "is-on" : ""}><input type="radio" name="wait-kind" checked={kind === k} disabled={busy} onChange={() => setKind(k)} /><span><b>{t}</b><small>{d}</small></span></label>
        ))}
      </fieldset>}
      {kind === "opd" && (had === "wait" ? <p role="status" className="wkind-note mt-4">กำลังโหลดข้อมูลเดิม…</p> : had === "bad" ? <p role="alert" className="wkind-note mt-4">โหลดข้อมูลเดิมไม่ได้ · ปิดแล้วเปิดใหม่อีกครั้ง</p> : <div className="wkind-f">
        <Field label="ชื่อ-นามสกุล" required><input value={name} disabled={busy} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="เบอร์โทร" required><input type="tel" inputMode="tel" autoComplete="off" value={info.phone} disabled={busy} placeholder="เช่น 081-234-5678" onChange={(e) => put({ phone: e.target.value })} /></Field>
        <Field label="ประวัติแพ้ยา" required className="is-wide"><TagInput label="ประวัติแพ้ยา" value={info.drug_allergy} onChange={(v) => put({ drug_allergy: v })} suggestions={drugOpts} none={NO_ALLERGY} quick={["Penicillin", "Sulfonamide (Sulfa)", "Aspirin", "NSAIDs"]} placeholder="พิมพ์ชื่อยาที่แพ้" /></Field>
        <Field label="ประวัติแพ้อาหาร" optional className="is-wide"><TagInput label="ประวัติแพ้อาหาร" value={info.food_allergy} onChange={(v) => put({ food_allergy: v })} suggestions={foodOpts} none={NO_ALLERGY} quick={["อาหารทะเล", "นมวัว", "ไข่", "ถั่วลิสง"]} placeholder="พิมพ์อาหารที่แพ้" /></Field>
        <Field label="โรคประจำตัว" optional className="is-wide"><input value={chronic} disabled={busy} placeholder="เช่น ความดันสูง เบาหวาน" onChange={(e) => setChronic(e.target.value)} /></Field>
        <h4 className="is-wide">ผู้ติดต่อฉุกเฉิน</h4>
        <Field label="ชื่อผู้ติดต่อ" optional><input value={info.contact_name} disabled={busy} onChange={(e) => put({ contact_name: e.target.value })} /></Field>
        <Field label="เบอร์ผู้ติดต่อ" optional><input type="tel" inputMode="tel" autoComplete="off" value={info.contact_phone} disabled={busy} onChange={(e) => put({ contact_phone: e.target.value })} /></Field>
        <Field label="ความเกี่ยวข้อง" optional className="is-wide"><ChipChoice label="ความเกี่ยวข้อง" options={info.contact_rel && !relOpts.includes(info.contact_rel) ? [...relOpts, info.contact_rel] : relOpts} value={info.contact_rel} onChange={(v) => put({ contact_rel: v })} /></Field>
      </div>)}
    </Modal>
  );
}
