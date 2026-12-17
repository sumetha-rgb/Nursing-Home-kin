"use client";
import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { painColor, VIEWS, type BodyMark, type View } from "@/lib/physioExam";

/**
 * Body chart (11 ธ.ค. 2569): รูปร่างกาย ด้านหน้า หลัง ขวา ซ้าย · แบบมีเส้นกล้ามเนื้อ (17 ธ.ค. 2569)
 *  เลือก "จุดปวด" + ระดับ 0–10 หรือ "ข้อความ" แล้วแตะบนรูปเพื่อวาง · แตะจุดเพื่อใส่รายละเอียด/แก้/ลบ · ลากจุดเพื่อย้าย
 *  readOnly = แสดงอย่างเดียว (ประวัติ) · พิกัดในรูปแต่ละด้าน 100 × 260
 */
/** รูปร่างกายแบบ body chart ทางคลินิก มีเส้นแบ่งกล้ามเนื้อ (17 ธ.ค. 2569) · ร่างกว้างกว่ารูปเดิม (หน้า/หลัง 12% ข้าง 22%) ความสูงและตำแหน่งอวัยวะเท่าเดิม
 *  ด้านหน้า/หลังใช้เส้นรอบนอกเดียวกัน · ด้านซ้าย = ด้านขวากลับข้าง */
const OUTLINE = "M44.4,31 C44.4,35 43.8,37 43.3,38.5 C38.8,41 31,42 25.4,44 C18.6,45 15.3,50 15.3,57 C14.2,66 13,76 11.9,86 C10.8,92 9.7,97 8.6,102 C6.3,110 5.2,118 4.6,125 C1.8,130 1.3,137 3.5,141 C5.8,144.5 9.7,144 10.8,140 C11.9,136 11.9,131 12.5,127 C14.7,118 17.5,108 19.2,100 C20.9,92 22,84 23.1,76 C23.7,70 24.8,66 26.5,63 C27.6,74 29.3,86 29.3,96 C29.3,103 30.4,108 30.4,114 C29.3,121 27,127 27,135 C27,151 29.3,169 31.5,185 C31.5,191 30.4,197 30.4,204 C29.3,215 31.5,229 33.8,239 C31.5,243 27.6,246.5 27.6,250 L45.5,250 C46.4,246 45.5,243 44.7,239 C44.4,228 45.5,214 45,204 C45.5,197 46.6,192 46.6,186 C47.8,170 49.1,154 50,142 C50.9,154 52.2,170 53.4,186 C53.4,192 54.5,197 55,204 C54.5,214 55.6,228 55.3,239 C54.5,243 53.6,246 54.5,250 L72.4,250 C72.4,246.5 68.5,243 66.2,239 C68.5,229 70.7,215 69.6,204 C69.6,197 68.5,191 68.5,185 C70.7,169 73,151 73,135 C73,127 70.7,121 69.6,114 C69.6,108 70.7,103 70.7,96 C70.7,86 72.4,74 73.5,63 C75.2,66 76.3,70 76.9,76 C78,84 79.1,92 80.8,100 C82.5,108 85.3,118 87.5,127 C88.1,131 88.1,136 89.2,140 C90.3,144 94.2,144.5 96.5,141 C98.7,137 98.2,130 95.4,125 C94.8,118 93.7,110 91.4,102 C90.3,97 89.2,92 88.1,86 C87,76 85.8,66 84.7,57 C84.7,50 81.4,45 74.6,44 C69,42 61.2,41 56.7,38.5 C56.2,37 55.6,35 55.6,31 Z";
const FRONT_M = "M43.3,41.5 C38.8,43.5 32.1,44.5 27,45.5 M27,46 C24.8,53 22,61 18.1,69 M50,66 C43.3,69.5 34.3,68.5 27,62.5 M40.5,70 C39.4,86 39.9,100 43.3,117 M41,79 C44.4,80 47.8,79.5 50,79 M41,91 C44.4,91.5 47.8,91 50,91 M41.6,103 C45,103.5 47.8,103 50,102.5 M30.4,70 L36,73.5 M30.4,76.5 L36,80 M31,83 L36,86.5 M30.4,116 C36.6,124 43.3,131 48.3,138 M19.2,69 C21.4,77 21.4,85 19.2,93 M13,91 C13,100 10.8,110 8,121 M28.7,128 C34.3,146 41,163 46.1,180 M36.6,140 C37.7,154 38.8,168 38.8,181 M31,152 C32.1,165 33.8,175 36,182 M45.5,166 C41.6,172 41.6,180 45,184.5 M35.4,200 C35.4,214 36.6,228 38.2,238 M45,200 C42.7,207 42.7,214 44.4,221 M56.7,41.5 C61.2,43.5 67.9,44.5 73,45.5 M73,46 C75.2,53 78,61 81.9,69 M50,66 C56.7,69.5 65.7,68.5 73,62.5 M59.5,70 C60.6,86 60.1,100 56.7,117 M59,79 C55.6,80 52.2,79.5 50,79 M59,91 C55.6,91.5 52.2,91 50,91 M58.4,103 C55,103.5 52.2,103 50,102.5 M69.6,70 L64,73.5 M69.6,76.5 L64,80 M69,83 L64,86.5 M69.6,116 C63.4,124 56.7,131 51.7,138 M80.8,69 C78.6,77 78.6,85 80.8,93 M87,91 C87,100 89.2,110 92,121 M71.3,128 C65.7,146 59,163 53.9,180 M63.4,140 C62.3,154 61.2,168 61.2,181 M69,152 C67.9,165 66.2,175 64,182 M54.5,166 C58.4,172 58.4,180 55,184.5 M64.6,200 C64.6,214 63.4,228 61.8,238 M55,200 C57.3,207 57.3,214 55.6,221 M50,46 L50,66 M50,68 L50,122 M35.4,188 a3.4,4 0 1,0 6.8,0 a3.4,4 0 1,0 -6.8,0 M57.8,188 a3.4,4 0 1,0 6.8,0 a3.4,4 0 1,0 -6.8,0";
const BACK_M = "M27,46 C34.3,50 43.3,57 50,82 M27,46.5 C24.8,54 22,62 18.1,70 M35.4,53 C33.2,61 33.8,68 37.1,73.5 C40.5,68 42.7,61 43.3,55 M28.2,66 C34.3,80 41,96 47.2,112 M45.5,86 C44.4,98 44.4,110 45.5,122 M19.2,71 C21.4,79 21.4,86 18.6,93 M13,93 C12.5,102 10.2,112 8,121 M50,128 C43.3,125.5 34.3,127.5 28.7,134 M31.5,146 C36.6,148.5 43.3,148.5 49.4,144 M38.8,150 C38.8,164 38.8,175 39.4,184 M33.8,189 C37.7,191 42.2,191 46.1,189 M32.1,198 C31,208 33.2,216 38.2,221 M45.5,198 C45.5,208 43.8,216 39.9,221 M39.4,223 L39.4,239 M73,46 C65.7,50 56.7,57 50,82 M73,46.5 C75.2,54 78,62 81.9,70 M64.6,53 C66.8,61 66.2,68 62.9,73.5 C59.5,68 57.3,61 56.7,55 M71.8,66 C65.7,80 59,96 52.8,112 M54.5,86 C55.6,98 55.6,110 54.5,122 M80.8,71 C78.6,79 78.6,86 81.4,93 M87,93 C87.5,102 89.8,112 92,121 M50,128 C56.7,125.5 65.7,127.5 71.3,134 M68.5,146 C63.4,148.5 56.7,148.5 50.6,144 M61.2,150 C61.2,164 61.2,175 60.6,184 M66.2,189 C62.3,191 57.8,191 53.9,189 M67.9,198 C69,208 66.8,216 61.8,221 M54.5,198 C54.5,208 56.2,216 60.1,221 M60.6,223 L60.6,239 M50,128 L50,143";
const SIDE = "M56.1,32 C57.3,36 58.5,39 60.4,42 C65.9,46 68.9,54 67.7,64 C65.3,72 63.4,80 64.6,90 C67.1,100 67.1,112 63.4,124 C62.2,130 62.2,135 63.4,141 C65.9,157 64.6,172 61.6,184 C61,190 59.8,195 59.1,200 C57.9,214 56.7,228 56.7,239 C60.4,243 69.5,245 74.4,247 L74.4,250 L45.1,250 C43.9,247 43.9,243 46.3,239 C43.9,231 41.5,222 40.2,212 C37.8,204 37.8,196 40.2,188 C40.2,180 37.8,168 37.8,156 C36.6,148 33.5,141 33.5,134 C31.7,126 31.7,120 34.1,114 C36.6,106 36.6,98 35.4,90 C32.9,80 31.7,68 32.9,58 C34.1,50 37.8,44 42.7,40 C43.9,37 43.9,35 43.9,32 Z";
const SIDE_M = "M37.8,66 C41.5,76 43.3,86 43.3,96 M45.1,98 C51.2,105 57.3,110 62.8,114 M42.7,117 C37.8,122 35.4,128 35.4,135 M47,141 C49.4,156 51.2,170 52.4,182 M40.2,150 C41.5,164 42.7,176 43.9,186 M62.2,146 C59.8,160 58.5,170 57.3,179 M41.5,196 C45.1,206 47.6,214 50,222 M57.3,201 C56.1,213 54.9,225 54.9,236 M47,15 C44.5,15.5 44.5,22.5 47,23 M56.8,190 a3,4 0 1,0 6,0 a3,4 0 1,0 -6,0";
const ARM = "M42.7,46.5 C37.8,52 39,62 40.2,72 C41.5,82 42.7,90 43.9,96 C45.1,106 47.6,116 50,124 C50.6,130 51.2,135 53.7,138.5 C57.3,139 59.1,135 57.9,129 C57.3,120 56.7,110 56.1,100 C56.1,92 57.3,84 57.3,76 C58.5,62 59.1,52 54.3,46 C51.2,42.5 45.1,42.5 42.7,46.5 Z";
const ARM_M = "M43.3,49 C45.7,57 48.8,63 51.2,68 M56.7,49 C55.5,57 53.7,63 51.2,68 M47.6,73 C48.8,81 50,89 50,95 M48.8,104 C51.2,112 52.4,120 53,127";

function Figure({ v }: { v: View }) {
  const side = v === "r" || v === "l";
  return (
    <g className="bc-fig" transform={v === "l" ? "translate(100,0) scale(-1,1)" : undefined}>
      <ellipse cx="50" cy="19" rx="12" ry="14" />
      {side ? <>
        <path d={SIDE} /><path className="bc-mus" d={SIDE_M} /><path d="M61.5,17 C63,19 64.5,20.5 65,22 L61.5,23.5" />
        <path d={ARM} /><path className="bc-mus" d={ARM_M} />
      </> : <><path d={OUTLINE} /><path className="bc-mus" d={v === "f" ? FRONT_M : BACK_M} /></>}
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
