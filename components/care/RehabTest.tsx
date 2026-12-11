"use client";
import { Fragment } from "react";
import { avg, speeds, scoreTest, TMSE, type Detail, type TestDef } from "@/lib/rehabTests";

/**
 * แบบทดสอบรายข้อในแบบประเมินทีมฟื้นฟู (11 ธ.ค. 2569): เห็นคำถาม/วิธีทดสอบตามแบบฟอร์มของทีม เลือกคำตอบ ระบบรวมคะแนนให้
 *  TUG: กรอกเวลา 3 ครั้ง → เฉลี่ยให้ · 10MWT: กรอกเวลาเดินปกติ/เร็ว → ความเร็วแต่ละครั้งและค่าเฉลี่ย
 */
export default function RehabTest({ t, value, onChange }: { t: TestDef; value: string; onChange: (detail: string, total: string) => void }) {
  const r = scoreTest(t, value);
  const d = r.d;
  const emit = (nd: Detail) => { const x = scoreTest(t, nd); onChange(JSON.stringify(x.d), x.total === null ? "" : String(x.total)); };

  if (t.kind === "pick") return (
    <div className="rt">
      {t.intro && <p className="rt-intro">{t.intro}</p>}
      <ol className="rt-items">{t.items.map((it, i) => { const cur = d.a?.[i] ?? null; return (
        <Fragment key={it.n}>
        {it.head && <li className="rt-head" aria-hidden>{it.head}</li>}
        <li className={`rt-item${cur !== null ? " is-done" : ""}`}>
          <p className="rt-q"><b>{it.n}.</b> {it.title}{it.sub && t.subs && <small> · {t.subs.find(([k]) => k === it.sub)?.[1]}</small>}</p>
          {it.how && <p className="rt-how"><span>คำสั่ง</span>{it.how}</p>}
          {it.note && <p className="rt-how"><span>Note</span>{it.note}</p>}
          <div className="rt-opts" role="radiogroup" aria-label={`${it.n}. ${it.title}`}>
            {it.opts.map(([v, txt, code]) => { const on = code !== undefined ? d.c?.[i] === code : cur === v; return (
              <button key={code ?? v} type="button" role="radio" aria-checked={on} className={on ? "is-on" : ""}
                onClick={() => {
                  if (code !== undefined) { const c = [...(d.c ?? t.items.map(() => null))]; c[i] = on ? null : code; return emit({ c }); }
                  const a = [...(d.a ?? t.items.map(() => null))]; a[i] = on ? null : v; emit({ a }); }}>
                <b>{code ?? v}</b><span>{txt}{code !== undefined && code !== String(v) ? ` (${v} คะแนน)` : ""}</span>
              </button>); })}
          </div>
        </li></Fragment>); })}</ol>
      {t.subs && <div className="rt-subs">{t.subs.map(([k, label, max]) => {
        const idx = t.items.map((it, i) => (it.sub === k ? i : -1)).filter((i) => i >= 0);
        const vals = idx.map((i) => d.a?.[i] ?? null), done = vals.filter((x) => x !== null).length;
        return <span key={k}>{label} <b>{vals.reduce<number>((s, x) => s + (x ?? 0), 0)}/{max}</b>{done < idx.length && <small> · ตอบแล้ว {done}/{idx.length}</small>}</span>; })}
        <span className="is-total">รวม <b>{r.total ?? "–"}/{t.subs.reduce((s, x) => s + x[2], 0)}</b></span></div>}
    </div>
  );

  if (t.kind === "check") { const on = new Set(d.ok ?? []); const put = (id: string) => { const s = new Set(on); s.has(id) ? s.delete(id) : s.add(id); emit({ ok: Array.from(s) }); };
    return (
      <div className="rt">
        {t.intro && <p className="rt-intro">{t.intro}</p>}
        {TMSE.map((g, gi) => (
          <section key={g.en} className="rt-sec">
            <p className="rt-q"><b>{gi + 1}. {g.th}</b> <small>{g.en}</small></p>
            <p className="rt-how">{g.how}</p>
            <div className="tm-rows">{g.items.map((x, k) => { const id = `${gi}.${k}`, c = on.has(id), sub = x.n.split(".").length > 2; return (
              <Fragment key={id}>
                {x.h && <p className="tm-h">{x.h}</p>}
                <button type="button" role="checkbox" aria-checked={c} onClick={() => put(id)} className={`tm-row${sub ? " is-sub" : ""}${c ? " is-on" : ""}`}>
                  <span className="tm-n">{x.n}</span><span className="tm-q">{x.q}</span><span aria-hidden className="tm-box">{c ? "✓" : ""}</span>
                </button>
              </Fragment>); })}</div>
          </section>))}
      </div>
    );
  }

  const timeRow = (xs: (number | null)[] | undefined, n: number, set: (a: (number | null)[]) => void, sp?: (number | null)[]) => (
    <div className="rt-times">{Array.from({ length: n }, (_, i) => (
      <label key={i} className="rt-time"><span>ครั้งที่ {i + 1}</span>
        <span className="rt-time-in"><input type="number" inputMode="decimal" min={0} step={0.01} value={xs?.[i] ?? ""} placeholder="0.00" aria-label={`ครั้งที่ ${i + 1} (วินาที)`}
          onChange={(e) => { const a = Array.from({ length: n }, (_, j) => xs?.[j] ?? null); a[i] = e.target.value === "" ? null : Number(e.target.value); set(a); }} /><i>วินาที</i></span>
        {sp && <small>{sp[i] ? `${sp[i]} m/s` : " "}</small>}
      </label>))}
    </div>
  );

  if (t.kind === "time") { const a = avg(d.t); return (
    <div className="rt">
      <dl className="rt-steps">{t.steps.map(([h, x]) => <div key={h}><dt>{h}</dt><dd>{x}</dd></div>)}</dl>
      <TugPic />
      {timeRow(d.t, t.trials, (x) => emit({ t: x }))}
      <p className={`rt-avg${a !== null && a > 14 ? " is-bad" : a !== null ? " is-ok" : ""}`}>เฉลี่ยใช้เวลา <b>{a ?? "–"}</b> วินาที{a !== null ? ` · จาก ${r.got} ครั้ง` : " · กรอกอย่างน้อย 1 ครั้ง"}</p>
      {t.note && <p className="rt-note">{t.note}</p>}
    </div>
  ); }

  const sn = speeds(t, d.n), sf = speeds(t, d.f), an = avg(sn), af = avg(sf);
  return (
    <div className="rt">
      <p className="rt-intro">{t.intro}</p>
      <ol className="rt-list">{t.steps.map((x) => <li key={x}>{x}</li>)}</ol>
      <MwtPic />
      <p className="rt-q"><b>เดินความเร็วปกติ</b> <small>ระยะจับเวลา {t.dist} เมตร</small></p>
      {timeRow(d.n, t.trials, (x) => emit({ n: x, f: d.f }), sn)}
      <p className="rt-avg">ความเร็วเฉลี่ย <b>{an ?? "–"}</b> m/s{an === null ? " · กรอกอย่างน้อย 1 ครั้ง" : " · ใช้เป็นผล 10MWT"}</p>
      <p className="rt-q"><b>เดินความเร็วสูงสุด</b> <small>ไม่บังคับ · ไม่ใช่การวิ่ง</small></p>
      {timeRow(d.f, t.trials, (x) => emit({ n: d.n, f: x }), sf)}
      <p className="rt-avg">ความเร็วเฉลี่ย <b>{af ?? "–"}</b> m/s</p>
    </div>
  );
}

/** ภาพประกอบ TUG: เก้าอี้ → เดิน 3 เมตร → เส้นบนพื้น → กลับหลังหัน → กลับมานั่ง */
function TugPic() {
  return (
    <svg className="rt-pic" viewBox="0 0 420 120" role="img" aria-label="ลุกจากเก้าอี้ เดินไป 3 เมตร กลับหลังหัน เดินกลับมานั่ง">
      <g fill="none" stroke="#6b5634" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M26 30v50M26 58h30v22M56 58v-4" /><path d="M22 80l4 24M56 80l-4 24" />
      </g>
      <text x="14" y="20" fontSize="12" fill="#6b5634">ลุกจากเก้าอี้</text>
      <line x1="78" y1="40" x2="78" y2="100" stroke="#c0392b" strokeWidth="4" />
      <line x1="356" y1="40" x2="356" y2="100" stroke="#c0392b" strokeWidth="4" />
      <path d="M90 56H340a16 16 0 0 1 0 32H96" fill="none" stroke="#8b6e3e" strokeWidth="5" strokeLinecap="round" />
      <path d="M104 78l-12 10 12 10" fill="none" stroke="#8b6e3e" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <text x="216" y="48" fontSize="13" fill="#3f3118" textAnchor="middle">3 เมตร</text>
      <text x="364" y="28" fontSize="12" fill="#6b5634">กลับหลังหัน</text>
      <text x="216" y="114" fontSize="12" fill="#6b5634" textAnchor="middle">เดินกลับมานั่งเก้าอี้ตัวเดิม</text>
    </svg>
  );
}
/** ภาพประกอบ 10MWT: ทางเดิน 14 เมตร · 0–2 เมตร เร่ง · 2–12 เมตร จับเวลา 10 เมตร · 12–14 เมตร ชะลอ */
function MwtPic() {
  const x = (m: number) => 20 + (m * 380) / 14;
  return (
    <svg className="rt-pic" viewBox="0 0 420 86" role="img" aria-label="ทางเดิน 14 เมตร จับเวลาช่วง 2 ถึง 12 เมตร">
      <rect x={x(2)} y="30" width={x(12) - x(2)} height="22" rx="6" fill="#f3ecdf" stroke="#8b6e3e" />
      <line x1={x(0)} y1="52" x2={x(14)} y2="52" stroke="#6b5634" strokeWidth="3" strokeLinecap="round" />
      {[0, 2, 12, 14].map((m) => <g key={m}><line x1={x(m)} y1="44" x2={x(m)} y2="60" stroke={m === 2 || m === 12 ? "#c0392b" : "#6b5634"} strokeWidth="3" /><text x={x(m)} y="76" fontSize="12" fill="#3f3118" textAnchor="middle">{m} ม.</text></g>)}
      <text x={x(7)} y="45" fontSize="12.5" fill="#6b4f22" textAnchor="middle">จับเวลา 10 เมตร</text>
      <text x={x(1)} y="22" fontSize="11" fill="#8c7a58" textAnchor="middle">เร่งความเร็ว</text>
      <text x={x(13)} y="22" fontSize="11" fill="#8c7a58" textAnchor="middle">ชะลอ</text>
    </svg>
  );
}
