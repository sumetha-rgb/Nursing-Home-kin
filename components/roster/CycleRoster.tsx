"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ROLE_INFO, type Role } from "@/lib/roles";
import { assignBulk, type Shift } from "@/lib/roster";
import { hm, type ShiftCfg } from "@/lib/shifts";

/**
 * ตารางจัดเวรทั้งรอบ (คน × วัน) หน้าตาแบบ KIN HR (8 ธ.ค. 2569)
 *  แต่ละช่องเป็นปุ่มเล็ก กดแล้วเลือก D / N / D+N / หยุด จากเมนูเดียวกัน · แก้หลายช่องแล้วกด "บันทึกตารางเวร" ครั้งเดียว
 *  กรอบส้ม = แก้แล้วยังไม่บันทึก · กรอบน้ำตาล = จัดไว้แล้ว · ส่งไปบันทึกเฉพาะช่องที่แก้ (op assign_bulk)
 *  มือถือ: จัดทีละวัน (แถบเลือกวัน + รายชื่อพร้อมช่องเลือกเวร) · กด "ดูแบบตาราง" เพื่อดูทั้งรอบ
 *  D = กะเช้า · N = กะดึก · D+N = ควบ 2 กะ (เวลาตามที่ตั้งของสาขา)
 */
type Member = { id: string; name: string; role: string };
type Code = "" | "D" | "N" | "DN";
const CODES: Exclude<Code, "">[] = ["D", "N", "DN"];
const LABEL: Record<Code, string> = { D: "D", N: "N", DN: "D+N", "": "หยุด" };
/** สีประจำกะ เหมือน KIN HR: กะเช้า = เขียว · กะดึก = ม่วง · 24 ชม. = เหลือง · หยุด = เทา */
const TONE: Record<Code, string> = { D: "bg-emerald-100 text-emerald-800", N: "bg-violet-100 text-violet-800", DN: "bg-amber-100 text-amber-900", "": "bg-stone-100 text-stone-500" };
const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const wd = (d: string) => new Date(d + "T00:00:00").getDay();
const codeOf = (l: string[]): Code => (l.includes("เช้า") && l.includes("ดึก") ? "DN" : l.includes("เช้า") ? "D" : l.includes("ดึก") ? "N" : "");
const shiftsOf = (c: Code) => (c === "DN" ? ["เช้า", "ดึก"] : c === "D" ? ["เช้า"] : c === "N" ? ["ดึก"] : []);
const ROLE_ORDER = ["Head Nurse", "Nurse", "Nurse Aide"];
const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function CycleRoster({ team, shifts, dates, today, cfg, branch, onSaved, onDirty, toast }: {
  team: Member[]; shifts: Shift[]; dates: string[]; today: string; cfg: ShiftCfg; branch: string | null;
  onSaved: () => Promise<void> | void; onDirty?: (n: number) => void; toast: (m: string) => void;
}) {
  const time: Record<Code, string> = { D: `${hm(cfg.d)}–${hm(cfg.n)}`, N: `${hm(cfg.n)}–${hm(cfg.d)}`, DN: `${hm(cfg.d)}–${hm(cfg.d)}`, "": "" };
  const rows = useMemo(() => [...team].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name, "th")), [team]);
  /** ค่าที่จัดไว้ในฐานข้อมูล: "staffId|date" → code */
  const base = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of shifts) { const k = `${s.staff_id}|${s.date}`; m.set(k, [...(m.get(k) ?? []), s.shift]); }
    return new Map([...m].map(([k, l]) => [k, codeOf(l)]));
  }, [shifts]);
  const [changes, setChanges] = useState<Record<string, Code>>({});
  const [open, setOpen] = useState<{ id: string; d: string; x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [mTable, setMTable] = useState(false);
  const [mDay, setMDay] = useState(dates.includes(today) ? today : dates[0]);
  const menu = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const nChanged = Object.keys(changes).length;
  useEffect(() => { onDirty?.(nChanged); }, [nChanged]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    const scroll = () => setOpen(null);
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc); window.addEventListener("scroll", scroll, true);
    menu.current?.querySelector<HTMLButtonElement>("button[aria-checked='true']")?.focus({ preventScroll: true });
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", scroll, true); };
  }, [open]);
  // มือถือ: เลื่อนแถบวันให้วันที่เลือกอยู่กลางจอ
  useEffect(() => { strip.current?.querySelector<HTMLElement>("[data-selected]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [mDay, mTable]);

  const key = (id: string, d: string) => `${id}|${d}`;
  const orig = (id: string, d: string): Code => (base.get(key(id, d)) as Code) ?? "";
  const valueOf = (id: string, d: string): Code => changes[key(id, d)] ?? orig(id, d);
  const put = (id: string, d: string, v: Code) => setChanges((c) => {
    const n = { ...c }, k = key(id, d);
    if (v === orig(id, d)) delete n[k]; else n[k] = v;
    return n;
  });
  const pick = (v: Code) => { if (open) put(open.id, open.d, v); setOpen(null); };
  const perDay = dates.map((d) => rows.filter((r) => valueOf(r.id, d)).length);
  const perShift = (sh: "D" | "N") => dates.map((d) => rows.filter((r) => { const v = valueOf(r.id, d); return v === sh || v === "DN"; }).length);
  const dCount = perShift("D"), nCount = perShift("N");

  const save = async () => {
    if (!branch) return toast("กรุณาเลือกสาขาก่อนจัดเวร");
    if (!nChanged) return;
    setBusy(true);
    try {
      const items = Object.entries(changes).map(([k, v]) => { const [staffId, date] = k.split("|"); return { staffId, date, shifts: shiftsOf(v) }; });
      const r = await assignBulk(items, branch);
      await onSaved();
      setChanges({});
      toast(`บันทึกตารางเวรแล้ว ${r.changed} ช่อง · พยาบาลเห็นใน KinApp ทันที`);
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };

  const openMenu = (e: React.MouseEvent<HTMLButtonElement>, id: string, d: string) => {
    if (!branch) return toast("กรุณาเลือกสาขาก่อนจัดเวร");
    const b = e.currentTarget.getBoundingClientRect();
    setOpen({ id, d, x: Math.max(8, Math.min(b.left, window.innerWidth - 208)), y: Math.min(b.bottom + 4, window.innerHeight - 236) });
  };
  const nameOf = (id: string) => rows.find((r) => r.id === id)?.name ?? "";
  const roleTh = (r: string) => ROLE_INFO[r as Role]?.th ?? r;

  if (!rows.length) return <p className="rounded-2xl bg-cream-50 px-4 py-6 text-center text-sm text-gold-600">ยังไม่มีพยาบาลที่ทำงานอยู่ในสาขานี้</p>;

  const legend = (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      {CODES.map((c) => <span key={c} className={cx("rounded-md px-1.5 py-0.5", TONE[c])}>{LABEL[c]}<span className="ml-1 opacity-70">{time[c]}</span></span>)}
      <span className={cx("rounded-md px-1.5 py-0.5", TONE[""])}>หยุด</span>
    </span>
  );

  const saveBar = (label: string) => (
    <div className="sticky bottom-3 z-20 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cream-300 bg-white/95 p-2 pl-3 shadow-soft backdrop-blur">
      <p className="text-xs leading-snug text-gold-600">
        กดที่ช่องเพื่อเลือกเวร · <span className="whitespace-nowrap">กรอบส้ม = แก้แล้วยังไม่บันทึก</span> · <span className="whitespace-nowrap">กรอบน้ำตาล = จัดไว้แล้ว</span>
        {nChanged > 0 && <b className="ml-2 text-amber-700">แก้ไว้ {nChanged} ช่อง</b>}
      </p>
      <div className="flex shrink-0 gap-2">
        {nChanged > 0 && <button type="button" className="rounded-xl px-3 py-2 text-sm text-gold-600 hover:bg-cream-100" disabled={busy} onClick={() => setChanges({})}>ยกเลิกที่แก้</button>}
        <button type="button" className="btn-primary !min-h-0 !py-2 whitespace-nowrap" disabled={!nChanged || busy} onClick={save}>{busy ? "กำลังบันทึก…" : `${label}${nChanged ? ` (${nChanged})` : ""}`}</button>
      </div>
    </div>
  );

  const summaryRow = (title: string, counts: number[], cls: string, warn = false) => (
    <tr className={cx("text-[11px]", cls)}>
      <td className={cx("sticky left-0 z-10 px-3 py-1.5 font-medium", cls)}>{title}</td>
      {counts.map((n, i) => <td key={dates[i]} className={cx("text-center font-medium", warn && !n && dates[i] >= today && "bg-rose-50 text-rose-600")}>{n || (warn && dates[i] >= today ? "0" : "")}</td>)}
      <td />
    </tr>
  );

  const md = dates.includes(mDay) ? mDay : dates[0];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="hidden sm:inline">{legend}</span>
        <button type="button" className="text-sm font-medium text-gold-700 underline-offset-4 hover:underline sm:hidden" onClick={() => setMTable(!mTable)}>{mTable ? "กลับไปจัดทีละวัน" : "ดูแบบตาราง"}</button>
      </div>

      {/* มือถือ: จัดทีละวัน */}
      {!mTable && <section className="sm:hidden">
        <div ref={strip} className="-mx-4 mb-3 flex snap-x gap-1.5 overflow-x-auto px-4 pb-2">
          {dates.map((d, i) => (
            <button key={d} type="button" data-selected={d === md || undefined} onClick={() => setMDay(d)}
              className={cx("flex w-12 shrink-0 snap-center flex-col items-center rounded-2xl border py-1.5 text-center", d === md ? "border-gold-700 bg-gold-700 text-white" : "border-cream-300 bg-white text-gold-900")}>
              <span className={cx("text-[10px]", d !== md && ([0, 6].includes(wd(d)) ? "text-rose-600" : "text-gold-500"))}>{d === today ? "วันนี้" : WD[wd(d)]}</span>
              <span className="text-base font-semibold leading-tight tabular-nums">{Number(d.slice(8))}</span>
              <span className={cx("text-[10px] tabular-nums", d === md ? "text-cream-100" : "text-gold-400")}>{perDay[i]} คน</span>
            </button>
          ))}
        </div>
        <p className="mb-2 text-sm font-semibold text-gold-900">{WD[wd(md)]} {Number(md.slice(8))}/{Number(md.slice(5, 7))}/{Number(md.slice(0, 4)) + 543}
          <span className="ml-2 text-xs font-normal text-gold-500">D {dCount[dates.indexOf(md)]} คน · N {nCount[dates.indexOf(md)]} คน</span></p>
        <ul className="divide-y divide-cream-200 rounded-2xl border border-cream-300 bg-white">
          {rows.map((r) => {
            const v = valueOf(r.id, md), changed = key(r.id, md) in changes;
            return (
              <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-gold-900">{r.name}</span>
                  <span className="block truncate text-xs text-gold-500">{roleTh(r.role)}</span>
                </span>
                <select value={v} aria-label={`เวรของ ${r.name}`} onChange={(e) => put(r.id, md, e.target.value as Code)}
                  className={cx("!w-[10.75rem] shrink-0 cursor-pointer !rounded-xl !border-0 !py-2 !pl-2.5 text-[13px] font-semibold", TONE[v], orig(r.id, md) && !changed && "ring-1 ring-gold-500", changed && "ring-2 ring-amber-500")}>
                  <option value="">หยุด</option>
                  {CODES.map((c) => <option key={c} value={c}>{LABEL[c]} {c === "DN" ? "24 ชม." : time[c]}</option>)}
                </select>
              </li>
            );
          })}
        </ul>
        <div className="sticky bottom-3 z-20 mt-3 flex items-center justify-between gap-2 rounded-2xl border border-cream-300 bg-white/95 p-2 pl-3 shadow-soft backdrop-blur">
          <span className="min-w-0 text-xs leading-snug text-gold-600">{nChanged ? <b className="text-amber-700">แก้ไว้ {nChanged} ช่อง</b> : "เลือกเวรของแต่ละคน แล้วกดบันทึก"}</span>
          <span className="flex shrink-0 gap-1">
            {nChanged > 0 && <button type="button" className="rounded-xl px-2 py-2 text-sm text-gold-600" disabled={busy} onClick={() => setChanges({})}>ยกเลิก</button>}
            <button type="button" className="btn-primary !min-h-0 !py-2 whitespace-nowrap" disabled={!nChanged || busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกเวร"}</button>
          </span>
        </div>
      </section>}

      {/* คอม (และมือถือที่กดดูแบบตาราง): ตารางทั้งรอบ */}
      <div className={mTable ? "" : "hidden sm:block"}>
        <div className="overflow-x-auto rounded-3xl border border-cream-300 bg-white">
          <table className="w-full min-w-[1180px] table-fixed border-collapse text-xs">
            <colgroup><col className="w-36" />{dates.map((d) => <col key={d} />)}<col className="w-11" /></colgroup>
            <thead>
              <tr className="bg-cream-50 text-gold-700">
                <th className="sticky left-0 z-10 bg-cream-50 px-3 py-2 text-left font-medium">พนักงาน</th>
                {dates.map((d) => (
                  <th key={d} className={cx("px-0.5 py-1.5 text-center font-medium", [0, 6].includes(wd(d)) && "text-rose-600", d === today && "bg-gold-100")}>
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
                    <span className="block truncate text-[10px] text-gold-500">{roleTh(r.role)}</span>
                  </td>
                  {dates.map((d) => {
                    const v = valueOf(r.id, d), changed = key(r.id, d) in changes, isOpen = open?.id === r.id && open.d === d;
                    return (
                      <td key={d} className={cx("p-0.5", d === today && "bg-cream-50")}>
                        <button type="button" aria-haspopup="menu" aria-expanded={isOpen} onClick={(e) => (isOpen ? setOpen(null) : openMenu(e, r.id, d))}
                          title={v ? `${LABEL[v]} ${time[v]}` : "หยุด"} aria-label={`${r.name} วันที่ ${Number(d.slice(8))} · ${v ? `${LABEL[v]} ${time[v]}` : "หยุด"}`}
                          className={cx("block w-full truncate rounded-md py-1 text-center text-[11px] font-medium", TONE[v], orig(r.id, d) && !changed && "ring-1 ring-gold-500", changed && "ring-2 ring-amber-500", isOpen && "outline outline-2 outline-gold-700")}>
                          {v ? LABEL[v] : "-"}
                        </button>
                      </td>
                    );
                  })}
                  <td className="px-1 text-center font-medium text-gold-800">{dates.filter((d) => valueOf(r.id, d)).length}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-cream-300" />
              {summaryRow("รวมขึ้นเวร (คน)", perDay, "bg-cream-50 text-gold-800")}
              {summaryRow("D กะเช้า (คน)", dCount, "bg-white text-emerald-800", true)}
              {summaryRow("N กะดึก (คน)", nCount, "bg-white text-violet-800", true)}
            </tbody>
          </table>
        </div>
        {saveBar("บันทึกตารางเวร")}
      </div>

      {open && createPortal(
        <div ref={menu} role="menu" aria-label={`เวรของ ${nameOf(open.id)}`} style={{ left: open.x, top: open.y }}
          className="fixed z-50 w-48 rounded-2xl border border-cream-300 bg-white p-1.5 shadow-2xl">
          <p className="px-2 pb-1.5 pt-1 text-[11px] text-gold-500">{nameOf(open.id)} · {WD[wd(open.d)]} {Number(open.d.slice(8))}</p>
          {[...CODES, "" as Code].map((c) => {
            const on = valueOf(open.id, open.d) === c;
            return (
              <button key={c || "off"} type="button" role="menuitemradio" aria-checked={on} onClick={() => pick(c)}
                className={cx("flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-cream-100", on && "bg-cream-100 font-semibold")}>
                <span className={cx("rounded px-1.5 py-0.5 text-[11px] font-semibold", TONE[c])}>{LABEL[c]}</span>
                {c && <span className="ml-auto text-[11px] tabular-nums text-gold-500">{time[c]}</span>}
              </button>
            );
          })}
        </div>, document.body)}
    </div>
  );
}
