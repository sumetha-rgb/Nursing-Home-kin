"use client";
import { useCallback, useEffect, useState } from "react";
import { Modal, Section } from "../ui";
import { SearchSelect } from "../SearchSelect";
import { useApp } from "@/lib/app";
import { staffTag } from "@/lib/physio";
import type { SheetCase } from "@/lib/rehabSheet";
import { sheetIdOf, sheetScript } from "@/lib/rehabSheetScript";

/**
 * แท็บ "เชื่อม Google Sheet" ของตารางทีมฟื้นฟู (สิทธิ์ จ่ายเคสทีมฟื้นฟู · ข้อมูลจาก /api/rehab-sheet)
 *  สถานะการเชื่อม · จับคู่ชื่อเล่นกับบัญชี · ผู้รับบริการที่ไม่พบ · คอร์สที่ต้องเลือก · ช่องที่ต้องแก้ในชีต · ประวัติ
 */
type Info = {
  ready: boolean; today: string; dates: string[]; appts: number; linked: number;
  sheet: { branch: string; on: boolean; since: string; url: string | null; last_at: string | null; last_tab: string | null; key_hint: string | null; log: { at: string; tab: string; text: string; lines?: string[] }[] } | null;
  staff: { nick: string; units: string[]; n: number; ref?: string | null; guess?: string | null }[];
  todo: { resident: { key: string; name: string; room: string; n: number; guess: string | null }[]; course: { key: string; name: string; total: number | null; options: SheetCase[]; n: number }[];
    nocourse: { name: string; room: string; n: number }[]; mismatch: { name: string; total: number; course: string; n: number }[]; bad: { cell: string; why: string; date: string }[] };
  matched: { key: string; ref: string | null; name: string }[];
  therapists: { id: string; name: string; branch: string; role: string }[]; residents: { id: string; name: string; room: string | null }[];
};
type Item = { kind: "staff" | "resident" | "course"; name: string; ref: string | null };
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const when = (t: string) => `${dm(t)} ${t.slice(11, 16)} น.`;

export default function PhysioSheet({ branch, onChanged }: { branch: string; onChanged: () => void }) {
  const { toast } = useApp();
  const [d, setD] = useState<Info | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  /** โค้ดที่เพิ่งสร้าง (มีรหัส · แสดงครั้งเดียว) */
  const [code, setCode] = useState("");
  /** ลิงก์ชีตที่จะเชื่อม (อยู่ในโค้ด) */
  const [link, setLink] = useState("");
  const [ask, setAsk] = useState<"" | "off" | "key">("");
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(async () => {
    const r = await fetch(`/api/rehab-sheet?branch=${encodeURIComponent(branch)}`, { cache: "no-store" }).catch(() => null), j = await r?.json().catch(() => null);
    if (r?.ok && j) { setD(j); setErr(""); } else setErr(j?.error || "โหลดไม่สำเร็จ ลองใหม่อีกครั้ง");
  }, [branch]);
  useEffect(() => { setD(null); load(); }, [load]);
  const post = async (body: object) => {
    setBusy(true);
    const r = await fetch("/api/rehab-sheet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ branch, ...body }) }).catch(() => null), j = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) { toast(j?.error || "บันทึกไม่สำเร็จ"); return null; }
    await load(); onChanged();
    return j as { key?: string };
  };
  const match = async (items: Item[], done: string) => { if (await post({ op: "names", items })) toast(done); };
  const sheetId = sheetIdOf(link);
  const connect = async () => { if (!sheetId) return; setAsk(""); const j = await post({ op: "connect" }); if (j?.key) setCode(sheetScript(window.location.origin, j.key, sheetId)); };
  const copy = async () => { try { await navigator.clipboard.writeText(code); toast("คัดลอกโค้ดแล้ว"); } catch { toast("คัดลอกไม่ได้ · เลือกข้อความในกล่องแล้วคัดลอกเอง"); } };

  if (err) return <Section title="เชื่อม Google Sheet"><p className="ps2-empty">{err} <button type="button" className="btn-soft" onClick={load}>ลองใหม่</button></p></Section>;
  if (!d) return <p className="py-10 text-center text-sm text-gold-500">กำลังโหลด…</p>;
  if (!d.ready) return <Section title="เชื่อม Google Sheet"><p className="ps2-empty">ส่วนนี้ยังไม่เปิดใช้ · ผู้ดูแลระบบต้องสร้างที่เก็บข้อมูลของชีตก่อน</p></Section>;
  const s = d.sheet;
  const people = (d.therapists ?? []).map((t) => ({ value: t.id, label: `${t.name}${staffTag(t.role) ? ` · ${staffTag(t.role)}` : ""}`, sub: t.branch !== branch ? t.branch : undefined }));
  const residents = (d.residents ?? []).map((r) => ({ value: r.id, label: r.name, badge: r.room ?? undefined }));
  const wait = s ? d.staff.filter((x) => x.ref === undefined) : [], set = s ? d.staff.filter((x) => x.ref !== undefined) : [], hint = wait.filter((x) => x.guess);
  const linkBox = <label className="ps2-link"><span>ลิงก์ Google Sheet</span>
    <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
    {link && !sheetId && <small role="alert">ลิงก์ไม่ถูกต้อง · คัดลอกจากช่องที่อยู่ตอนเปิดชีต</small>}</label>;
  const personOf = (id?: string | null) => people.find((p) => p.value === id)?.label ?? "บัญชีที่ไม่อยู่ในทีมแล้ว";

  return (<>
    <Section title="เชื่อม Google Sheet" sub="แก้ตารางในชีต แล้วตารางในระบบและ KinApp เปลี่ยนตามใน 1–2 นาที · ระบบไม่แก้ข้อมูลในชีต"
      actions={s ? <>
        {s.url && <a className="btn-soft" href={s.url} target="_blank" rel="noreferrer">เปิดชีต</a>}
        <button type="button" className="btn-soft" disabled={busy} onClick={() => { setLink(s.url ?? ""); setAsk("key"); }}>สร้างโค้ดใหม่</button>
        {s.on ? <button type="button" className="btn-soft" disabled={busy} onClick={() => setAsk("off")}>หยุดใช้ชีต</button>
          : <button type="button" className="btn-primary" disabled={busy} onClick={async () => { if (await post({ op: "toggle", on: true })) toast("ใช้ตารางจากชีตแล้ว"); }}>ใช้ตารางจากชีต</button>}
      </> : undefined}>
      {!s ? <div className="ps2-start">
        <p>ใช้เมื่อหัวหน้าทีมยังจัดตารางใน Google Sheet · วันที่มีในชีตจะใช้ตารางจากชีตทั้งหมด</p>
        {linkBox}
        <button type="button" className="btn-primary" disabled={busy || !sheetId} onClick={connect}>สร้างโค้ดเชื่อมต่อ</button>
      </div> : <>
        <p className={`ps2-state ${!s.on ? "is-off" : s.last_at ? "is-on" : "is-wait"}`} role="status">
          <b>{!s.on ? "หยุดใช้อยู่" : s.last_at ? "เชื่อมแล้ว" : "รอชีตส่งข้อมูลครั้งแรก"}</b>
          <span>{!s.on ? "ตารางใช้นัดที่ลงในระบบ · ชื่อที่จับคู่ไว้ยังอยู่" : s.last_at ? `รับล่าสุด ${when(s.last_at)}${s.last_tab ? ` · แท็บ ${s.last_tab}` : ""}` : "วางโค้ดที่ script.google.com แล้วเรียกใช้ kinSetup หนึ่งครั้ง"}</span>
        </p>
        {s.last_at && <div className="pt-stats">
          <div><b>{d.dates.length}</b><span>วันที่ใช้ตารางจากชีต{d.dates.length ? ` (${dm(d.dates[0])}–${dm(d.dates[d.dates.length - 1])})` : ""}</span></div>
          <div className="is-good"><b>{d.linked}<small> / {d.appts}</small></b><span>นัดที่ตรงกับคอร์สในระบบ</span></div>
          <div className={wait.length ? "is-warn" : ""}><b>{wait.length}</b><span>ชื่อเล่นที่ยังไม่จับคู่</span></div>
          <div className={d.todo.resident.length + d.todo.course.length ? "is-warn" : ""}><b>{d.todo.resident.length + d.todo.course.length}</b><span>ผู้รับบริการที่ต้องเลือก</span></div>
        </div>}
      </>}
    </Section>

    {s?.last_at && <>
      <Section title="ชื่อเล่นในชีต" sub="ตารางของคนที่ยังไม่จับคู่จะยังไม่ขึ้นในระบบ"
        actions={hint.length ? <button type="button" className="btn-primary" disabled={busy} onClick={() => match(hint.map((x) => ({ kind: "staff", name: x.nick, ref: x.guess! })), `จับคู่ ${hint.length} คนแล้ว`)}>ใช้ที่แนะนำทั้งหมด ({hint.length})</button> : undefined}>
        <ul className="ps2-list">
          {[...wait, ...set].map((x) => <li key={x.nick} className={x.ref === undefined ? "is-wait" : ""}>
            <span className="ps2-who"><b>{x.nick}</b><small>{x.units.join(", ") || "-"} · {x.n} นัด</small></span>
            {x.ref === undefined ? <span className="ps2-pick"><SearchSelect ariaLabel={`บัญชีของ ${x.nick}`} placeholder={x.guess ? `แนะนำ: ${personOf(x.guess)}` : "เลือกบัญชี · พิมพ์ค้นหา"} value="" items={people} onChange={(v) => v && match([{ kind: "staff", name: x.nick, ref: v }], `จับคู่ ${x.nick} แล้ว`)} /></span>
              : <span className="ps2-done">{x.ref ? personOf(x.ref) : "ไม่นำเข้าระบบ"}</span>}
            {x.ref === undefined ? <span className="ps2-act">{x.guess && <button type="button" className="btn-soft" disabled={busy} onClick={() => match([{ kind: "staff", name: x.nick, ref: x.guess! }], `จับคู่ ${x.nick} แล้ว`)}>ใช้ที่แนะนำ</button>}
              <button type="button" className="row-action" disabled={busy} onClick={() => match([{ kind: "staff", name: x.nick, ref: null }], `ไม่นำตารางของ ${x.nick} เข้าระบบ`)}>ไม่นำเข้า</button></span>
              : <span className="ps2-act"><button type="button" className="row-action" disabled={busy} onClick={() => match([{ kind: "staff", name: x.nick, ref: "" }], `เลือกบัญชีของ ${x.nick} ใหม่ได้แล้ว`)}>แก้</button></span>}
          </li>)}
        </ul>
      </Section>

      {(d.todo.resident.length > 0 || d.matched.length > 0) && <Section title="ผู้รับบริการที่ชื่อไม่ตรงกับทะเบียน" sub="นัดยังแสดงในตารางพร้อมชื่อ แต่ยังไม่ผูกกับคอร์ส">
        <ul className="ps2-list">
          {d.todo.resident.map((x) => <li key={x.key} className="is-wait">
            <span className="ps2-who"><b>{x.name}</b><small>ห้อง {x.room} · {x.n} นัด</small></span>
            <span className="ps2-pick"><SearchSelect ariaLabel={`ผู้รับบริการ ${x.name}`} placeholder={x.guess ? `ห้องเดียวกัน: ${residents.find((r) => r.value === x.guess)?.label ?? ""}` : "เลือกจากทะเบียน · พิมพ์ค้นหา"} value="" items={residents} onChange={(v) => v && match([{ kind: "resident", name: x.key, ref: v }], `จับคู่ ${x.name} แล้ว`)} /></span>
            <span className="ps2-act"><button type="button" className="row-action" disabled={busy} onClick={() => match([{ kind: "resident", name: x.key, ref: null }], "ซ่อนจากรายการแล้ว")}>ไม่มีในทะเบียน</button></span>
          </li>)}
          {d.matched.map((x) => <li key={x.key}>
            <span className="ps2-who"><b>{x.name}</b></span><span className="ps2-done">{x.ref ? residents.find((r) => r.value === x.ref)?.label ?? "ย้ายออกแล้ว" : "ไม่มีในทะเบียน"}</span>
            <span className="ps2-act"><button type="button" className="row-action" disabled={busy} onClick={() => match([{ kind: "resident", name: x.key, ref: "" }], "เลือกใหม่ได้แล้ว")}>แก้</button></span>
          </li>)}
        </ul>
      </Section>}

      {(d.todo.course.length > 0 || d.todo.nocourse.length > 0 || d.todo.mismatch.length > 0) && <Section title="คอร์สที่ต้องตรวจ" sub="ระบบไม่เลือกคอร์สให้เมื่อไม่แน่ใจ">
        <ul className="ps2-list">
          {d.todo.course.map((x) => <li key={x.key} className="is-wait">
            <span className="ps2-who"><b>{x.name}</b><small>ในชีตเขียน {x.total ? `/${x.total}` : "ไม่มีเลขครั้ง"} · {x.n} นัด</small></span>
            <span className="ps2-courses" role="group" aria-label={`คอร์สของ ${x.name}`}>{x.options.map((o) => <button key={o.id} type="button" className="btn-soft" disabled={busy} onClick={() => match([{ kind: "course", name: x.key, ref: o.id }], `เลือกคอร์สของ ${x.name} แล้ว`)}>{o.name} · ใช้ไป {o.used}/{o.total}</button>)}</span>
          </li>)}
          {d.todo.mismatch.map((x) => <li key={`m${x.name}${x.total}`}><span className="ps2-who"><b>{x.name}</b><small>{x.n} นัด</small></span><span className="ps2-done">ในชีตเขียน /{x.total} แต่ในระบบมี {x.course} · ใช้คอร์สนี้และนับครั้งตามระบบ</span></li>)}
          {d.todo.nocourse.map((x) => <li key={`n${x.name}`}><span className="ps2-who"><b>{x.name}</b><small>ห้อง {x.room} · {x.n} นัด</small></span><span className="ps2-done">ไม่มีคอร์สที่เหลือครั้ง · ตัดคอร์สไม่ได้จนกว่าจะขายคอร์ส</span></li>)}
        </ul>
      </Section>}

      {d.todo.bad.length > 0 && <Section title={`ช่องที่ควรแก้ในชีต ${d.todo.bad.length} ช่อง`}>
        <ul className="ps2-bad">{d.todo.bad.slice(0, 60).map((x, i) => <li key={i}><b>{dm(x.date)} · ช่อง {x.cell}</b> {x.why}</li>)}{d.todo.bad.length > 60 && <li>และอีก {d.todo.bad.length - 60} ช่อง</li>}</ul>
      </Section>}

      {s.log.length > 0 && <Section title="ประวัติที่รับจากชีต">
        <ul className="ps2-log">{s.log.map((x, i) => <li key={i}>
          <button type="button" aria-expanded={open === i} disabled={!x.lines?.length} onClick={() => setOpen(open === i ? null : i)}><b>{when(x.at)}</b> <span>{x.text}</span> <small>{x.tab}</small></button>
          {open === i && <ul>{x.lines!.map((l, k) => <li key={k}>{l}</li>)}</ul>}
        </li>)}</ul>
      </Section>}
    </>}

    <Modal open={!!code} wide title="ตั้งค่าโค้ดเชื่อมต่อ" onClose={() => setCode("")} footer={<><button type="button" className="btn-soft" onClick={() => setCode("")}>ปิด</button><button type="button" className="btn-primary" onClick={copy}>คัดลอกโค้ด</button></>}>
      <div className="space-y-3">
        <ol className="ps2-steps">
          <li>เข้า <a className="underline" href="https://script.google.com/home" target="_blank" rel="noreferrer">script.google.com</a> ด้วยบัญชี Google ที่แก้ชีตนี้ได้ แล้วกด <b>โปรเจ็กต์ใหม่</b></li>
          <li>วางโค้ดด้านล่างแทนโค้ดตัวอย่าง แล้วกดบันทึก · ถ้าเคยตั้งค่าแล้ว ให้เปิดโปรเจ็กต์เดิมแล้ววางทับ</li>
          <li>เลือกฟังก์ชัน <b>kinSetup</b> กด <b>เรียกใช้</b> แล้วกดอนุญาต (ทำครั้งเดียว)</li>
          <li>กลับมาหน้านี้ เพื่อจับคู่ชื่อเล่นกับบัญชี</li>
        </ol>
        <p>ไม่ต้องวางหรือเพิ่มอะไรในชีต คนที่ใช้ชีตเห็นเหมือนเดิม · โค้ดอ่านชีตอย่างเดียว</p>
        <p className="pk-vwarn">โค้ดแสดงครั้งเดียว และมีรหัสของชีตอยู่ข้างใน · อย่าส่งให้คนอื่น{/^http:\/\/(localhost|127)/.test(code.match(/KIN_URL = "([^"]+)/)?.[1] ?? "") ? " · โค้ดนี้สร้างจากเครื่องทดสอบ ใช้กับชีตจริงไม่ได้" : ""}</p>
        <textarea className="ps2-code" readOnly value={code} rows={12} aria-label="โค้ดสำหรับ Apps Script" onFocus={(e) => e.target.select()} />
      </div>
    </Modal>
    <Modal open={!!ask} title={ask === "off" ? "หยุดใช้ตารางจากชีต" : "สร้างโค้ดใหม่"} onClose={() => setAsk("")}
      footer={<><button type="button" className="btn-soft" onClick={() => setAsk("")}>ไม่เปลี่ยน</button>
        {ask === "off" ? <button type="button" className="btn-primary" disabled={busy} onClick={async () => { setAsk(""); if (await post({ op: "toggle", on: false })) toast("หยุดใช้ตารางจากชีตแล้ว"); }}>หยุดใช้ชีต</button>
          : <button type="button" className="btn-primary" disabled={busy || !sheetId} onClick={connect}>สร้างโค้ดใหม่</button>}</>}>
      {ask === "key" && linkBox}
      <p>{ask === "off" ? "นัดจากชีตจะหายจากตารางและ KinApp ทันที ตารางกลับไปใช้นัดที่ลงในระบบ · บันทึกการฟื้นฟูที่ทำแล้วไม่หาย และเปิดใช้ใหม่ได้" : "โค้ดเดิมจะส่งข้อมูลไม่ได้ทันที ต้องวางโค้ดใหม่แทน · ใช้เมื่อโค้ดเดิมหลุดไปถึงคนอื่น"}</p>
    </Modal>
  </>);
}
