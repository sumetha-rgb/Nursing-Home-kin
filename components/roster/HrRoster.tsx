"use client";
import { useEffect, useRef, useState } from "react";
import type { HrRoster as Data, HrShift } from "@/lib/roster";

/**
 * ตารางเวรจาก KIN HR (ดูอย่างเดียว · 8 ธ.ค. 2569) หน้าตาเดียวกับ KIN HR
 *  ชื่อพนักงาน รหัสเวร สี วันหยุดนักขัตฤกษ์ และคำขอหยุด (จุดดำ/เทา) มาจาก KIN HR ทั้งหมด · จัดหรือย้ายเวรที่ KIN HR แล้วหน้านี้อัปเดตตาม
 *  คอม: ตารางทั้งรอบ (คน × วัน) · มือถือ: เลือกวัน แล้วดูว่าใครขึ้นเวรไหน (จัดกลุ่มตามเวร)
 */
const TONE: Record<HrShift["tone"] | "off", string> = {
  amber: "bg-amber-100 text-amber-900", violet: "bg-violet-100 text-violet-800", sky: "bg-sky-100 text-sky-800", emerald: "bg-emerald-100 text-emerald-800", off: "bg-stone-100 text-stone-500",
};
const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const wd = (d: string) => new Date(d + "T00:00:00").getDay();
const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
const red = (d: string, hol: Record<string, string>) => [0, 6].includes(wd(d)) || !!hol[d];

export function HrRoster({ data, dates, today }: { data: Data; dates: string[]; today: string }) {
  const byId = new Map(data.shifts.map((s) => [s.id, s]));
  const rows = data.rows;
  const shiftOf = (r: (typeof rows)[number], d: string) => (r.cells[d] ? byId.get(r.cells[d]) ?? null : null);
  const perDay = dates.map((d) => rows.filter((r) => shiftOf(r, d)).length);
  const offDay = dates.map((d) => rows.filter((r) => r.offs[d]).length);
  const [mDay, setMDay] = useState(dates.includes(today) ? today : dates[0]);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.querySelector<HTMLElement>("[data-selected]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [mDay]);

  if (!rows.length) return <p className="rounded-2xl bg-cream-50 px-4 py-6 text-center text-sm text-gold-600">KIN HR ยังไม่มีพนักงานตามตารางเวรของสาขานี้ (ตั้งสาขาของพนักงานได้ที่ KIN HR)</p>;
  // ใช้เฉพาะกะที่มีในรอบนี้ในคำอธิบายสี (รายการกะทั้งหมดของ KIN HR ยาวเกิน)
  const used = data.shifts.filter((s) => rows.some((r) => Object.values(r.cells).includes(s.id)));

  // มือถือ: ใครขึ้นเวรวันนั้น จัดกลุ่มตามเวร
  const md = dates.includes(mDay) ? mDay : dates[0];
  const groups = used.map((s) => ({ s, people: rows.filter((r) => r.cells[md] === s.id) })).filter((g) => g.people.length);
  const off = rows.filter((r) => !shiftOf(r, md));

  return (
    <div>
      <div className="mb-3 hidden flex-wrap items-center gap-1.5 text-xs sm:flex">
        {used.map((s) => <span key={s.id} className={cx("rounded-md px-1.5 py-0.5", TONE[s.tone])} title={s.name}>{s.label}<span className="ml-1 opacity-70">{s.time}</span></span>)}
        <span className={cx("rounded-md px-1.5 py-0.5", TONE.off)}>หยุด</span>
        {offDay.some(Boolean) && <span className="ml-1 text-gold-500">จุดดำ = ขอหยุด (ต้องหยุดจริง) · จุดเทา = ขอหยุด (สลับได้)</span>}
      </div>

      {/* มือถือ */}
      <section className="sm:hidden">
        <div ref={strip} className="-mx-4 mb-3 flex snap-x gap-1.5 overflow-x-auto px-4 pb-2">
          {dates.map((d, i) => (
            <button key={d} type="button" data-selected={d === md || undefined} onClick={() => setMDay(d)}
              className={cx("flex w-12 shrink-0 snap-center flex-col items-center rounded-2xl border py-1.5 text-center", d === md ? "border-gold-700 bg-gold-700 text-white" : "border-cream-300 bg-white text-gold-900")}>
              <span className={cx("text-[10px]", d !== md && (red(d, data.holidays) ? "text-rose-600" : "text-gold-500"))}>{d === today ? "วันนี้" : WD[wd(d)]}</span>
              <span className="text-base font-semibold leading-tight tabular-nums">{Number(d.slice(8))}</span>
              <span className={cx("text-[10px] tabular-nums", d === md ? "text-cream-100" : "text-gold-400")}>{perDay[i]} คน</span>
            </button>
          ))}
        </div>
        <p className="mb-2 text-sm font-semibold text-gold-900">{WD[wd(md)]} {Number(md.slice(8))}/{Number(md.slice(5, 7))}/{Number(md.slice(0, 4)) + 543}
          {data.holidays[md] && <span className="ml-2 text-xs font-normal text-rose-600">{data.holidays[md]}</span>}</p>
        <div className="space-y-2.5">
          {groups.map(({ s, people }) => (
            <div key={s.id} className="rounded-2xl border border-cream-300 bg-white p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className={cx("rounded-lg px-2 py-0.5 text-sm font-semibold", TONE[s.tone])}>{s.label}</span>
                <span className="text-xs text-gold-500">{s.time}</span>
                <span className="ml-auto text-xs font-medium text-gold-700">{people.length} คน</span>
              </div>
              <ul className="flex flex-wrap gap-1.5">{people.map((p) => <li key={p.id} className="rounded-full bg-cream-100 px-2.5 py-1 text-[13px] text-gold-900">{p.name}</li>)}</ul>
            </div>
          ))}
          {!groups.length && <p className="rounded-2xl bg-cream-50 p-4 text-center text-sm text-gold-500">วันนี้ยังไม่มีใครมีเวร</p>}
          {off.length > 0 && <p className="px-1 text-xs leading-relaxed text-gold-500"><span className="font-medium text-gold-600">หยุด {off.length} คน:</span> {off.map((p) => p.name).join(", ")}</p>}
        </div>
      </section>

      {/* คอม: ตารางทั้งรอบ */}
      <div className="hidden overflow-x-auto rounded-3xl border border-cream-300 bg-white sm:block">
        <table className="w-full min-w-[1180px] table-fixed border-collapse text-xs">
          <colgroup><col className="w-36" />{dates.map((d) => <col key={d} />)}<col className="w-11" /></colgroup>
          <thead>
            <tr className="bg-cream-50 text-gold-700">
              <th className="sticky left-0 z-10 bg-cream-50 px-3 py-2 text-left font-medium">พนักงาน</th>
              {dates.map((d) => (
                <th key={d} title={data.holidays[d]} className={cx("px-0.5 py-1.5 text-center font-medium", red(d, data.holidays) && "text-rose-600", d === today && "bg-gold-100")}>
                  <span className="block text-[10px]">{WD[wd(d)]}</span>{Number(d.slice(8))}
                </th>
              ))}
              <th className="px-1 py-1.5 text-center text-[10px] font-medium" title="จำนวนวันที่มีเวรในรอบนี้">เวร</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-cream-200">
                <td className="sticky left-0 z-10 truncate bg-white px-3 py-1.5">
                  <span className="block truncate font-medium text-gold-900" title={r.name}>{r.name}</span>
                  <span className="block truncate text-[10px] text-gold-500">{r.sub}</span>
                </td>
                {dates.map((d) => {
                  const s = shiftOf(r, d), o = r.offs[d];
                  return (
                    <td key={d} className={cx("relative p-0.5", d === today && "bg-cream-50")}>
                      {o && <span className={cx("absolute right-0 top-0 z-[1] size-2 rounded-full ring-1 ring-white", o === "must" ? "bg-stone-900" : "bg-stone-400", o === "must" && s && "ring-2 ring-rose-500")}
                        title={o === "must" ? "ขอหยุด (ดำ · ต้องหยุดจริง)" : "ขอหยุด (เทา · สลับได้)"} />}
                      <span title={s ? `${s.name} ${s.time}` : "หยุด"} className={cx("block truncate rounded-md py-1 text-center text-[11px] font-medium", s ? TONE[s.tone] : "text-stone-300")}>{s ? s.label : "-"}</span>
                    </td>
                  );
                })}
                <td className="px-1 text-center font-medium text-gold-800">{dates.filter((d) => shiftOf(r, d)).length}</td>
              </tr>
            ))}
            {rows.length > 1 && (
              <tr className="border-t-2 border-cream-300 bg-cream-50 text-[11px] text-gold-800">
                <td className="sticky left-0 z-10 bg-cream-50 px-3 py-1.5 font-medium">รวมขึ้นเวร (คน)</td>
                {perDay.map((n, i) => <td key={dates[i]} className="text-center font-medium">{n || ""}</td>)}
                <td />
              </tr>
            )}
            {offDay.some(Boolean) && (
              <tr className="bg-stone-50 text-[11px] text-stone-700">
                <td className="sticky left-0 z-10 bg-stone-50 px-3 py-1.5 font-medium">ขอหยุด (คน)</td>
                {offDay.map((n, i) => <td key={dates[i]} className="text-center font-medium">{n || ""}</td>)}
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
