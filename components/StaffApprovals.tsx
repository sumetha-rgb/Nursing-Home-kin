"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app";
import { usePoll } from "@/lib/autoRefresh";
import { ROLE_INFO, type Role, type SessionUser } from "@/lib/roles";
import { PENDING_EVENT } from "@/lib/staffIntent";
import Icon from "./Icon";

export default function StaffApprovals({ user, standalone = false }: { user: SessionUser; standalone?: boolean }) {
  const { toast } = useApp();
  const [signups, setSignups] = useState<{ id: string; name: string; email: string | null; branch: string | null; role: string; canApprove: boolean; days: number }[]>([]);
  const [askApprove, setAskApprove] = useState<string | null>(null);
  const [signupAll, setSignupAll] = useState(false);
  /** พับการ์ดคนสมัคร (จำในเครื่องเป็นรายชื่อที่เห็นแล้ว · มีคนสมัครใหม่เพิ่ม = เปิดเองอีกครั้ง) */
  const SU_HIDE = "kin-su-hidden:" + user.id;
  const [suHidden, setSuHidden] = useState<string[]>([]);
  useEffect(() => { try { setSuHidden(JSON.parse(localStorage.getItem(SU_HIDE) || "[]")); } catch { /* ไม่จำก็ได้ */ } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const suFolded = signups.length > 0 && signups.every((p) => suHidden.includes(p.id));
  const foldSignups = (fold: boolean) => { const v = fold ? signups.map((p) => p.id) : []; setSuHidden(v); try { localStorage.setItem(SU_HIDE, JSON.stringify(v)); } catch { /* ไม่จำก็ได้ */ } };
  const [approving, setApproving] = useState(false);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const loadSignups = async () => {
    try {
      const r = await fetch("/api/users?op=signups", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const d = await r.json();
      setSignups(d.items); setState("ok");
    } catch { setState("error"); }
  };
  usePoll(loadSignups, 60_000, [user.id, user.branch]);
  const roleTh = (r: string) => ROLE_INFO[r as Role]?.th ?? r;
  const approveNurse = async (p: { id: string; name: string; role: string }) => {
    setApproving(true);
    try {
      const r = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "approve_nurse", id: p.id, role: p.role }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || "อนุมัติไม่สำเร็จ"); setAskApprove(null); loadSignups(); return; }
      toast(`อนุมัติ ${p.name} เป็น${roleTh(p.role)}แล้ว · เข้าสู่ระบบได้ทันที`);
      setAskApprove(null); loadSignups();
      window.dispatchEvent(new Event(PENDING_EVENT));
    } catch { toast("ตรวจสอบผลอนุมัติไม่สำเร็จ กรุณาโหลดรายการอีกครั้ง"); loadSignups(); }
    finally { setApproving(false); }
  };

  if (state === "error") return <p role="alert" className="kn-su">โหลดคำขอสมัครไม่สำเร็จ <button className="btn-soft" onClick={loadSignups}>ลองใหม่</button></p>;
  if (!signups.length) return standalone ? <p className="kn-su" role="status">{state === "loading" ? "กำลังโหลด…" : "ไม่มีคำขอสมัครที่รออนุมัติ"}</p> : null;
  return <section className="kn-su" aria-label="คนสมัครเข้าทีม รออนุมัติ">
    <button type="button" className="kn-su-h" aria-expanded={!suFolded} onClick={() => foldSignups(!suFolded)}>
      <span className="kn-su-ic" aria-hidden><Icon name="id" className="h-[18px] w-[18px]" /></span>
      <span className="kn-su-ht"><b>{standalone ? "อนุมัติพนักงาน" : "คนสมัครเข้าทีม"} <span className="kn-su-n">{signups.length}</span></b><small>{suFolded ? "พับไว้ · กดเพื่อดูและอนุมัติ" : "รออนุมัติ · ตามตำแหน่งที่เลือกตอนสมัคร"}</small></span>
      <span className="kn-su-fold">{suFolded ? "แสดง" : "ซ่อน"}<Icon name="chevron" className={`h-4 w-4 ${suFolded ? "" : "rotate-180"}`} /></span>
    </button>
    {!suFolded && <>
    {(signupAll ? signups : signups.slice(0, 3)).map((p) => { const ask = askApprove === p.id; const ini = p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join(""); return (
      <div key={p.id} className={`kn-su-row ${ask ? "is-ask" : ""}`}>
        <div className="kn-su-p">
          <span className="kn-su-av" aria-hidden>{ini}</span>
          <span className="kn-su-who"><b>{p.name}</b><small>{p.days ? `สมัครเมื่อ ${p.days} วันก่อน` : "สมัครวันนี้"}{p.days >= 2 && <em> · รอนาน</em>}</small><small className="kn-su-mail">{roleTh(p.role)} · {p.email ?? "-"}</small></span>
          {!ask && (p.canApprove ? <button type="button" className="kn-su-ok" onClick={() => setAskApprove(p.id)}>อนุมัติ</button> : <small className="flex-none text-xs font-semibold text-amber-800">รอผู้จัดการสาขา</small>)}
        </div>
        {ask && <div className="kn-su-ask">
          <p>เข้าทีมเป็น <span className="kn-su-role"><Icon name="check" className="h-3.5 w-3.5" />{roleTh(p.role)}</span> {p.branch || user.branch}</p>
          <div className="kn-su-btns">
            <button type="button" className="kn-su-no" disabled={approving} onClick={() => setAskApprove(null)}>ยกเลิก</button>
            <button type="button" className="kn-su-yes" disabled={approving} onClick={() => approveNurse(p)}>{approving ? "กำลังอนุมัติ…" : "ยืนยันอนุมัติ"}</button>
          </div>
        </div>}
      </div>); })}
    {signups.length > 3 && <button type="button" className="kn-su-more" onClick={() => setSignupAll(!signupAll)}>{signupAll ? "ย่อ" : `ดูอีก ${signups.length - 3} คน`}</button>}
    <p className="kn-su-note">หากต้องการปฏิเสธคำขอหรือเปลี่ยนตำแหน่ง ให้ผู้จัดการสาขาดำเนินการในระบบจัดการ</p>
    </>}
  </section>;
}
