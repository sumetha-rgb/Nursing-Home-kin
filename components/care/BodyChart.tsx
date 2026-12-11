"use client";
import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { painColor, VIEWS, type BodyMark, type View } from "@/lib/physioExam";

/**
 * Body chart (11 ธ.ค. 2569): รูปร่างกาย ด้านหน้า หลัง ขวา ซ้าย
 *  เลือก "จุดปวด" + ระดับ 0–10 หรือ "ข้อความ" แล้วแตะบนรูปเพื่อวาง · แตะจุดเพื่อใส่รายละเอียด/แก้/ลบ · ลากจุดเพื่อย้าย
 *  readOnly = แสดงอย่างเดียว (ประวัติ) · พิกัดในรูปแต่ละด้าน 100 × 260
 */
const FRONT = "M44,33 L56,33 L57,40 C67,41 75,43 78,50 L84,86 L89,124 L91,138 L84,140 L80,126 L73,92 L70,78 L69,116 L71,130 L67,186 L66,240 L71,250 L54,250 L54,240 L53,186 L50,140 L47,186 L46,240 L46,250 L29,250 L34,240 L33,186 L29,130 L31,116 L30,78 L27,92 L20,126 L16,140 L9,138 L11,124 L16,86 L22,50 C25,43 33,41 43,40 Z";
const SIDE = "M44,33 L56,33 L56,40 C63,42 66,50 65,62 C64,72 63,82 64,96 C65,108 64,118 61,128 L60,138 L61,186 L59,238 L70,244 L70,250 L46,250 L47,238 L43,186 L42,138 C38,126 36,114 37,100 C38,88 37,76 37,66 C36,52 38,42 44,40 Z";
const ARM = "M46,45 C53,47 56,60 56,76 L56,104 L55,132 C55,136 49,136 49,132 L48,104 C46,88 44,62 46,45 Z";

function Figure({ v }: { v: View }) {
  const side = v === "r" || v === "l";
  return (
    <g className="bc-fig" transform={v === "l" ? "translate(100,0) scale(-1,1)" : undefined}>
      <ellipse cx="50" cy="19" rx="12" ry="14" />
      {side ? <><path d={SIDE} /><path d="M61.5,17 L65,22 L61.5,23.5" /><path d={ARM} /></> : <path d={FRONT} />}
      {v === "b" && <path className="bc-line" d="M50,44 L50,124" />}
      {v === "f" && <circle className="bc-dot" cx="50" cy="106" r="1" />}
    </g>
  );
}
/** ข้างซ้าย/ขวาของผู้รับบริการ (ด้านหน้า: ขวาอยู่ซ้ายมือคนดู) */
const SIDES: Partial<Record<View, [string, string]>> = { f: ["R", "L"], b: ["L", "R"] };

let seq = 0;
const newId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

export default function BodyChart({ value, onChange, readOnly = false }: { value: BodyMark[]; onChange?: (m: BodyMark[]) => void; readOnly?: boolean }) {
  const [tool, setTool] = useState<{ kind: "pain"; lv: number } | { kind: "text"; t: string }>({ kind: "pain", lv: 5 });
  const [sel, setSel] = useState<string | null>(null);
  const drag = useRef<{ id: string; moved: boolean; sx: number; sy: number } | null>(null);
  /** แตะที่ว่าง: วางจุดตอนยกนิ้ว (ไม่ขยับ) · ปัดเลื่อนหน้าจอ = ไม่วาง (มือถือ) */
  const tapAt = useRef<{ v: View; sx: number; sy: number } | null>(null);
  const marks = value ?? [];
  const put = (m: BodyMark[]) => onChange?.(m);
  const upd = (id: string, p: Partial<BodyMark>) => put(marks.map((m) => (m.id === id ? { ...m, ...p } : m)));
  const at = (e: { clientX: number; clientY: number }, svg: SVGSVGElement) => {
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const r = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: Math.max(0, Math.min(100, Math.round(r.x * 10) / 10)), y: Math.max(0, Math.min(260, Math.round(r.y * 10) / 10)) };
  };
  const down = (e: RPointerEvent<SVGSVGElement>, v: View) => {
    if (readOnly) return;
    const id = (e.target as Element).closest("[data-mark]")?.getAttribute("data-mark");
    if (id) { drag.current = { id, moved: false, sx: e.clientX, sy: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); return; }
    tapAt.current = { v, sx: e.clientX, sy: e.clientY };
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
    d.moved = true;
    upd(d.id, at(e, e.currentTarget));
  };
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    const d = drag.current; drag.current = null;
    if (d) { if (!d.moved) setSel(sel === d.id ? null : d.id); return; }
    const t = tapAt.current; tapAt.current = null;
    // แตะที่ว่าง = วางจุดใหม่ตามเครื่องมือที่เลือก
    if (!t || Math.hypot(e.clientX - t.sx, e.clientY - t.sy) > 8 || (tool.kind === "text" && !tool.t.trim())) return;
    const m: BodyMark = { id: newId(), v: t.v, ...at(e, e.currentTarget), ...(tool.kind === "pain" ? { lv: tool.lv } : { t: tool.t.trim().slice(0, 40) }) };
    put([...marks, m]); setSel(m.id);
  };
  const cur = marks.find((m) => m.id === sel) ?? null;
  // ดูอย่างเดียว: แสดงเฉพาะด้านที่มีจุด (ประวัติไม่ยาวเกิน)
  const views = readOnly ? VIEWS.filter(([v]) => marks.some((m) => m.v === v)) : VIEWS;
  const LV = Array.from({ length: 11 }, (_, i) => i);

  return (
    <div className={`bc${readOnly ? " is-ro" : ""}`}>
      {!readOnly && <div className="bc-tools">
        <div className="bc-tool">
          <button type="button" aria-pressed={tool.kind === "pain"} className={tool.kind === "pain" ? "is-on" : ""} onClick={() => setTool({ kind: "pain", lv: tool.kind === "pain" ? tool.lv : 5 })}>จุดปวด</button>
          <button type="button" aria-pressed={tool.kind === "text"} className={tool.kind === "text" ? "is-on" : ""} onClick={() => setTool({ kind: "text", t: tool.kind === "text" ? tool.t : "" })}>ข้อความ</button>
        </div>
        {tool.kind === "pain" ? <div className="bc-lv" role="radiogroup" aria-label="ระดับความปวดของจุดที่จะวาง">
          {LV.map((n) => <button key={n} type="button" role="radio" aria-checked={tool.lv === n} className={tool.lv === n ? "is-on" : ""} style={{ ["--c" as string]: painColor(n) }} onClick={() => setTool({ kind: "pain", lv: n })}>{n}</button>)}
        </div> : <input className="bc-text" value={tool.t} maxLength={40} placeholder="พิมพ์ข้อความ เช่น แผลกดทับ, บวม, ชา" onChange={(e) => setTool({ kind: "text", t: e.target.value })} aria-label="ข้อความที่จะวางบนรูป" />}
        <p className="bc-hint">{tool.kind === "text" && !tool.t.trim() ? "พิมพ์ข้อความก่อน แล้วแตะบนรูปเพื่อวาง" : "แตะบนรูปเพื่อวาง · แตะจุดเพื่อใส่รายละเอียด · ลากเพื่อย้าย"}</p>
      </div>}

      <div className="bc-figs" style={readOnly ? { gridTemplateColumns: `repeat(${views.length}, minmax(0, 120px))` } : undefined}>{views.map(([v, label]) => (
        <figure key={v}>
          <svg viewBox="0 0 100 260" role={readOnly ? "img" : "application"} aria-label={`รูปร่างกาย${label}`}
            onPointerDown={(e) => down(e, v)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; tapAt.current = null; }}>
            <rect width="100" height="260" fill="transparent" />
            <Figure v={v} />
            {SIDES[v] && <><text className="bc-side" x="5" y="72">{SIDES[v]![0]}</text><text className="bc-side" x="95" y="72">{SIDES[v]![1]}</text></>}
            {marks.filter((m) => m.v === v).map((m) => (
              <g key={m.id} data-mark={m.id} className={`bc-mark${sel === m.id ? " is-sel" : ""}`}>
                <title>{[m.t, m.lv !== undefined ? `ปวด ${m.lv}/10` : "", m.note].filter(Boolean).join(" · ")}</title>
                {m.lv !== undefined && <><circle cx={m.x} cy={m.y} r="7" fill={painColor(m.lv)} /><text className="bc-n" x={m.x} y={m.y + 2.3}>{m.lv}</text></>}
                {m.t && <text className="bc-t" x={m.x} y={m.lv !== undefined ? m.y - 9 : m.y + 2.5}>{m.t}</text>}
                {/* พื้นที่กดให้ใหญ่กว่าจุด (นิ้วบนมือถือ) */}
                <circle cx={m.x} cy={m.lv !== undefined ? m.y : m.y} r="10" fill="transparent" />
              </g>))}
          </svg>
          <figcaption>{label}</figcaption>
        </figure>))}</div>

      {!readOnly && cur && <div className="bc-edit">
        <div className="bc-edit-h"><b>{VIEWS.find(([k]) => k === cur.v)?.[1]} · {cur.lv !== undefined ? `จุดปวด ${cur.lv}/10` : "ข้อความ"}</b>
          <button type="button" className="row-action" onClick={() => setSel(null)}>เสร็จ</button></div>
        <div className="bc-lv" role="radiogroup" aria-label="ระดับความปวดของจุดนี้">
          {LV.map((n) => <button key={n} type="button" role="radio" aria-checked={cur.lv === n} className={cur.lv === n ? "is-on" : ""} style={{ ["--c" as string]: painColor(n) }} onClick={() => upd(cur.id, { lv: cur.lv === n && cur.t ? undefined : n })}>{n}</button>)}
        </div>
        <input value={cur.t ?? ""} maxLength={40} placeholder="ข้อความบนรูป (ไม่บังคับ) เช่น เข่าขวา" onChange={(e) => upd(cur.id, { t: e.target.value || undefined })} aria-label="ข้อความบนรูป" />
        <textarea rows={2} value={cur.note ?? ""} maxLength={300} placeholder="รายละเอียด เช่น ปวดตื้อ ๆ เวลาเดิน ร้าวลงน่อง" onChange={(e) => upd(cur.id, { note: e.target.value || undefined })} aria-label="รายละเอียดของจุดนี้" />
        <button type="button" className="row-action danger" onClick={() => { put(marks.filter((m) => m.id !== cur.id)); setSel(null); }}>ลบจุดนี้</button>
      </div>}

      {marks.length > 0 && <ol className="bc-list">{marks.map((m) => (
        <li key={m.id} className={sel === m.id ? "is-sel" : ""} onClick={readOnly ? undefined : () => setSel(m.id)}>
          {m.lv !== undefined ? <i style={{ background: painColor(m.lv) }}>{m.lv}</i> : <i className="is-t">T</i>}
          <span><b>{VIEWS.find(([k]) => k === m.v)?.[1]}{m.t ? ` · ${m.t}` : ""}</b>{m.note ? ` — ${m.note}` : ""}</span>
        </li>))}</ol>}
    </div>
  );
}
