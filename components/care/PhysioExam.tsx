"use client";
import { useState } from "react";
import BodyChart from "./BodyChart";
import { examForm, MS_CELLS, ROM_OPTS, TEST_OPTS, type BodyMark, type Exam, type ExamField } from "@/lib/physioExam";

/**
 * Objective - ผลการตรวจประเมิน แบบติ๊ก (ตามแบบฟอร์มตรวจร่างกายของทีมฟื้นฟู · 11 ธ.ค. 2569)
 *  แสดงหัวข้อตามแบบตรวจที่เลือก (value.form = Neuro / Ortho)
 *  ทุกหัวข้อไม่บังคับ · ติ๊กแล้วกดซ้ำ = เอาออก · แต่ละหมวดพับเก็บได้ (หัวหมวดบอกจำนวนช่องที่กรอกแล้ว)
 */
export default function PhysioExam({ value, onChange }: { value: Exam; onChange: (e: Exam) => void }) {
  const [shut, setShut] = useState<Set<string>>(new Set());
  const e = value ?? {};
  const set = (k: string, v: Exam[string]) => { const n = { ...e }; if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) delete n[k]; else n[k] = v; onChange(n); };
  const str = (k: string) => (typeof e[k] === "string" ? (e[k] as string) : "");
  const arr = (k: string) => (Array.isArray(e[k]) ? (e[k] as string[]) : []);
  const filledOf = (fs: ExamField[]) => fs.filter((f) => e[f.k] !== undefined || e[`${f.k}_n`] !== undefined || e[`${f.k}_o`] !== undefined).length;

  const field = (f: ExamField) => {
    if (f.when && str(f.when[0]) !== f.when[1]) return null;
    if (f.type === "text") return (
      <label key={f.k} className={`ex-row${f.short ? "" : " is-wide"}`}><span className="ex-l">{f.label}</span>
        {f.short ? <input value={str(f.k)} placeholder={f.ph} onChange={(x) => set(f.k, x.target.value)} />
          : <textarea rows={2} value={str(f.k)} placeholder={f.ph} onChange={(x) => set(f.k, x.target.value)} />}</label>);
    if (f.type === "muscle") { const m = (e[f.k] && typeof e[f.k] === "object" && !Array.isArray(e[f.k]) ? e[f.k] : {}) as Record<string, string>;
      const put = (k: string, v: string) => { const n = { ...m, [k]: v }; if (!v) delete n[k]; set(f.k, Object.keys(n).length ? n : undefined); };
      return (
        <div key={f.k} className="ex-row is-wide"><span className="ex-l">{f.label}</span>
          <div className="ex-ms">
            <div className="ex-cross">{MS_CELLS.map(([k, t]) => (
              <label key={k}><small>{t}</small><input value={m[k] ?? ""} maxLength={12} placeholder="0–5" onChange={(x) => put(k, x.target.value)} aria-label={`Muscle strength ${t}`} /></label>))}</div>
            <textarea rows={3} value={m.note ?? ""} placeholder="รายละเอียด เช่น Hip flexor Rt 3/5 · Grip Lt 4/5" onChange={(x) => put("note", x.target.value)} aria-label="Muscle strength รายละเอียด" />
          </div>
        </div>); }
    if (f.type === "rom" || f.type === "test") {
      const m = (e[f.k] && typeof e[f.k] === "object" && !Array.isArray(e[f.k]) ? e[f.k] : {}) as Record<string, string>, rom = f.type === "rom";
      const put = (k: string, v: string) => { const n = { ...m, [k]: v }; if (!v) delete n[k]; set(f.k, Object.keys(n).length ? n : undefined); };
      const chip = (role: "radio" | "checkbox", on: boolean, t: string, tap: () => void) => (
        <button key={t} type="button" role={role} aria-checked={on} className={on ? "is-on" : ""} onClick={tap}><span aria-hidden className="ex-box">{on ? "✓" : ""}</span>{t}</button>);
      return (
        <div key={f.k} className="ex-row"><span className="ex-l">{f.label}</span>
          <div className="ex-in">
            <input value={m.at ?? ""} placeholder={f.ph} onChange={(x) => put("at", x.target.value)} aria-label={f.label} />
            <div className="pk-chips ex-chips" role="radiogroup" aria-label={`${f.label} ผล`}>{(rom ? ROM_OPTS : TEST_OPTS).map((o) => chip("radio", m.r === o, o, () => put("r", m.r === o ? "" : o)))}</div>
            {rom && m.r === "Limit ROM" && <div className="ex-limit" role="group" aria-label={`${f.label} Limit by`}><small>Limit by</small>
              {([["lp", "Pain at", "pain", "ตำแหน่งที่ปวด"], ["lr", "Resistance", "res", "___/___/___"]] as const).map(([k, t, d, ph]) => (
                <div key={k} className="pk-chips ex-chips">{chip("checkbox", m[k] === "1", t, () => put(k, m[k] ? "" : "1"))}
                  {m[k] === "1" && <input value={m[d] ?? ""} placeholder={ph} onChange={(x) => put(d, x.target.value)} aria-label={`${f.label} ${t}`} />}</div>))}
            </div>}
            {!rom && m.r === "Positive" && <input className="ex-sub" value={m.note ?? ""} placeholder="รายละเอียดผล Positive" onChange={(x) => put("note", x.target.value)} aria-label={`${f.label} รายละเอียดผล Positive`} />}
          </div>
        </div>);
    }
    if (f.type === "body") return (
      <div key={f.k} className="ex-row is-wide"><span className="ex-l">{f.label}</span>
        <BodyChart value={(e.marks ?? []) as BodyMark[]} onChange={(m) => set("marks", m.length ? m : undefined)} /></div>);
    const multi = f.type === "multi", cur = multi ? arr(f.k) : [str(f.k)];
    const tap = (o: string) => {
      if (!multi) return set(f.k, cur[0] === o ? undefined : o);
      const on = cur.includes(o);
      // ตัวเลือก "ไม่มี" ล้างข้ออื่น · เลือกข้ออื่นแล้วเอา "ไม่มี" ออก
      const n = on ? cur.filter((x) => x !== o) : f.none === o ? [o] : [...cur.filter((x) => x !== f.none), o];
      set(f.k, n);
    };
    return (
      <div key={f.k} className="ex-row"><span className="ex-l">{f.label}</span>
        <div className="ex-in">
          <div className="pk-chips ex-chips" role={multi ? "group" : "radiogroup"} aria-label={f.label}>
            {f.opts.map((o) => { const on = cur.includes(o); return (
              <button key={o} type="button" role={multi ? "checkbox" : "radio"} aria-checked={on} className={on ? "is-on" : ""} onClick={() => tap(o)}>
                <span aria-hidden className="ex-box">{on ? "✓" : ""}</span>{o}</button>); })}
          </div>
          {multi && f.other && <input className="ex-sub" value={str(`${f.k}_o`)} placeholder="อื่น ๆ (พิมพ์เอง)" onChange={(x) => set(`${f.k}_o`, x.target.value)} aria-label={`${f.label} อื่น ๆ`} />}
          {f.note && <input className="ex-sub" value={str(`${f.k}_n`)} placeholder={f.note} onChange={(x) => set(`${f.k}_n`, x.target.value)} aria-label={`${f.label} ${f.note}`} />}
        </div>
      </div>);
  };

  return (
    <div className="ex">
      {examForm(e).sections.map((s) => { const n = filledOf(s.fields), open = !shut.has(s.title); return (
        <section key={s.title} className="ex-sec">
          <button type="button" className="ex-h" aria-expanded={open} onClick={() => { const x = new Set(shut); open ? x.add(s.title) : x.delete(s.title); setShut(x); }}>
            <b>{s.title}</b>{n > 0 && <small>กรอกแล้ว {n}</small>}<span aria-hidden>{open ? "−" : "+"}</span>
          </button>
          {open && <div className="ex-body">{s.hint && <p className="ex-hint">{s.hint}</p>}{s.fields.map(field)}</div>}
        </section>); })}
    </div>
  );
}
