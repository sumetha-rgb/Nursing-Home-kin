"use client";
import { useCallback, useEffect, useState } from "react";
import CsvIcon from "@/components/CsvIcon";
import Icon from "@/components/Icon";
import { MenuButton, Modal, PageHeader, Section, Select, Tabs, TimeInput } from "@/components/ui";
import { downloadCsv } from "@/lib/store";
import RosterCalendar from "@/components/roster/RosterCalendar";
import { CycleRoster } from "@/components/roster/CycleRoster";
import { HrRoster } from "@/components/roster/HrRoster";
import { TH_MONTHS } from "@/lib/appointments";
import { useApp } from "@/lib/app";
import { useAutoRefresh } from "@/lib/autoRefresh";
import { ROLE_INFO, Role } from "@/lib/roles";
import { useBranchNames } from "@/lib/branches";
import { assignOne, Attendance, dayTitle, fetchDay, fetchHrRoster, fetchMonth, HR_ROSTER_URL, isoDate, Month, rosterCycle, SHIFTS, ymOf, type HrRoster as HrData } from "@/lib/roster";
import { hm, hourOf, isOfficeRole, lenText, officeRange, shiftError, shiftLength, shiftRange, shiftStartHour } from "@/lib/shifts";
import { reloadShiftStarts, useShiftCfg } from "@/lib/shiftsClient";

const TH_MONTHS_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
/** "26 พ.ย. 2569" */
const dmy = (d: string) => `${Number(d.slice(8, 10))} ${TH_MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(0, 4)) + 543}`;

/** ตารางเวรของสาขา: จัดเวรทั้งรอบ 26–25 แบบ KIN HR · ปฏิทินเช็คชื่อทั้งเดือน กดวันเพื่อจัดคนเข้าเวรและดูรูปเช็คชื่อ */
export function Roster() {
  const { toast } = useApp();
  const branches = useBranchNames();
  const today = isoDate(new Date());
  const [ym, setYm] = useState(ymOf(new Date()));
  const [branch, setBranch] = useState("");
  const [data, setData] = useState<Month | null>(null);
  const [error, setError] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<string, string[]>>({});
  /** รายชื่อเวรตอนเปิดหน้าต่าง (บันทึกเฉพาะคนที่เพิ่ม/เอาออก ไม่ทับคนที่คนอื่นเพิ่งจัด) */
  const [orig, setOrig] = useState<Record<string, string[]>>({});
  const [att, setAtt] = useState<Attendance[]>([]);
  const [photo, setPhoto] = useState<Attendance | null>(null);
  const [busy, setBusy] = useState(false);
  /** มุมมอง: จัดตารางเวรทั้งรอบ 26–25 แบบ KIN HR (แถว = คน · กดช่องแล้วเลือก D / N / D+N / หยุด) หรือปฏิทินเช็คชื่อทั้งเดือน */
  const [view, setView] = useState<"จัดตารางเวร" | "ปฏิทินเช็คชื่อ">("จัดตารางเวร");
  /** รอบเวรที่ดู ("2026-12" = 26 พ.ย. – 25 ธ.ค.) · ว่าง = รอบที่มีวันนี้ */
  const [cycYm, setCycYm] = useState("");
  const cyc = rosterCycle(today, cycYm || undefined);
  /** จำนวนช่องที่แก้แล้วยังไม่บันทึก (ถามก่อนเปลี่ยนรอบ/สาขา/มุมมอง) */
  const [dirty, setDirty] = useState(0);
  /** ตารางเวรจาก KIN HR (null = ไม่ได้เชื่อม หรือยังโหลดไม่เสร็จ) */
  const [hrData, setHrData] = useState<HrData | null>(null);
  const leaveOk = () => !dirty || window.confirm(`มีช่องที่แก้แล้วยังไม่บันทึก ${dirty} ช่อง · ทิ้งการแก้ไขนี้?`);

  const isGlobal = data?.me.role === "Global Admin";
  /** เวลากะของสาขาที่เปิดอยู่ (ชั่วโมงเริ่มกะเช้า · กะดึก +12) · ผู้จัดการสาขา/ผู้บริหารตั้งได้ที่ปุ่ม ตั้งเวลากะ */
  const shStart = useShiftCfg(data?.branch ?? branch);
  const canSetShift = data?.me.role === "Branch Admin" || isGlobal;
  /** หน้าต่างตั้งเวลากะ: เวลาเริ่มกะเช้า / กะดึก "HH:MM" */
  const [shiftDlg, setShiftDlg] = useState<{ d: string; n: string } | null>(null);
  const dlgCfg = shiftDlg ? { d: hourOf(shiftDlg.d), n: hourOf(shiftDlg.n) } : null;
  const dlgErr = dlgCfg ? shiftError(dlgCfg) : "";
  const dlgSame = !!dlgCfg && dlgCfg.d === shStart.d && dlgCfg.n === shStart.n;
  const saveShift = async () => {
    if (!shiftDlg || !dlgCfg || !data?.branch) return;
    if (dlgErr) return toast(dlgErr);
    setBusy(true);
    const r = await fetch("/api/roster", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "shift_start", branch: data.branch, day: shiftDlg.d, night: shiftDlg.n }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return toast(d.error || "บันทึกเวลากะไม่สำเร็จ");
    await reloadShiftStarts();
    setShiftDlg(null);
    toast(`ตั้งเวลากะ สาขา${data.branch} แล้ว · เช้า ${shiftRange(dlgCfg, false)} · ดึก ${shiftRange(dlgCfg, true)}`);
  };
  const load = useCallback(async () => {
    try {
      if (view === "จัดตารางเวร") {
        // รอบเวรคร่อม 2 เดือน: โหลดทั้งสองเดือนแล้วตัดเฉพาะวันในรอบ
        const c = rosterCycle(today, cycYm || undefined);
        const [a, b] = await Promise.all([fetchMonth(c.prev, branch || undefined), fetchMonth(c.ym, branch || undefined)]);
        const inC = (d: string) => d >= c.start && d <= c.end;
        setData({ ...b, shifts: [...a.shifts, ...b.shifts].filter((s) => inC(s.date)), attendance: [...a.attendance, ...b.attendance].filter((x) => inC(x.date)) });
        // เชื่อม KIN HR แล้ว: ตารางเวรที่แสดง = ตารางของ KIN HR (ชื่อพนักงานและเวรตาม KIN HR)
        setHrData(b.hr?.on ? await fetchHrRoster(c.start, c.end, b.branch ?? undefined) : null);
      } else setData(await fetchMonth(ym, branch || undefined));
      setError("");
    } catch (e) { setError((e as Error).message); }
  }, [view, cycYm, ym, branch, today]);
  useEffect(() => { load(); }, [load]);
  useAutoRefresh(load); // การเช็คชื่อของพยาบาลขึ้นเองระหว่างเปิดหน้าค้างไว้
  // ผู้บริหาร: เริ่มที่สาขาแรกเพื่อให้จัดเวรได้ทันที
  useEffect(() => { if (isGlobal && !branch && branches.length) setBranch(branches[0]); }, [isGlobal, branch, branches]);

  const openDay = async (d: string) => {
    if (!data) return;
    setDay(d);
    const cur = Object.fromEntries(SHIFTS.map((s) => [s.key, data.shifts.filter((x) => x.date === d && x.shift === s.key).map((x) => x.staff_id)]));
    setPick(cur); setOrig(cur);
    setAtt([]);
    try { setAtt((await fetchDay(d, data.branch ?? undefined)).attendance); } catch { /* แสดงเฉพาะตารางเวร */ }
  };
  /** บันทึกเฉพาะส่วนต่างทีละคน (เพิ่ม/เอาออก) · คนที่ไม่ได้แตะในหน้าจอนี้ไม่ถูกลบ แม้ข้อมูลในหน้าจอจะเก่า */
  const applyDiff = async (d: string, sh: string, from: string[], to: string[]) => {
    const br = data?.branch ?? undefined;
    for (const id of to.filter((x) => !from.includes(x))) await assignOne(d, sh, id, true, br);
    for (const id of from.filter((x) => !to.includes(x))) await assignOne(d, sh, id, false, br);
  };
  const save = async () => {
    if (!day || !data) return;
    setBusy(true);
    try {
      for (const s of SHIFTS) await applyDiff(day, s.key, orig[s.key] ?? [], pick[s.key] ?? []);
      toast(`บันทึกเวรแล้ว · วันที่ ${Number(day.slice(8))} · พยาบาลเห็นใน KinApp ทันที`);
      setDay(null); load();
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };
  const toggle = (shift: string, id: string) => setPick((p) => ({ ...p, [shift]: p[shift]?.includes(id) ? p[shift].filter((x) => x !== id) : [...(p[shift] ?? []), id] }));
  const copyPrev = () => {
    if (!day || !data) return;
    const prev = isoDate(new Date(new Date(day + "T00:00:00").getTime() - 864e5));
    const src = Object.fromEntries(SHIFTS.map((s) => [s.key, data.shifts.filter((x) => x.date === prev && x.shift === s.key).map((x) => x.staff_id)]));
    if (!Object.values(src).some((v) => v.length)) return toast("วันก่อนหน้าไม่มีเวรให้คัดลอก");
    setPick(src);
  };

  const shifts = data?.shifts ?? [];
  const attendance = data?.attendance ?? [];
  // สรุปการมาทำงานรายคน: นับเฉพาะเวรที่ถึงเวลาเข้างานแล้ว (+ผ่อนผัน 15 นาที) · ขาด 2 ครั้งขึ้นไปชื่อเป็นสีแดง
  const nowHm = new Date().toTimeString().slice(0, 5);
  const due = (s: { date: string; shift: string }) => s.date < today || (s.date === today && nowHm >= hm(shiftStartHour(shStart, s.shift === "ดึก") + 0.25));
  const report = (() => {
    const by = new Map<string, { name: string; due: number; ontime: number; late: number; lateMin: number; missed: number; extra: number }>();
    const row = (id: string, name: string) => { if (!by.has(id)) by.set(id, { name, due: 0, ontime: 0, late: 0, lateMin: 0, missed: 0, extra: 0 }); return by.get(id)!; };
    for (const s of shifts) {
      const a = attendance.find((x) => x.staff_id === s.staff_id && x.date === s.date && x.shift === s.shift && x.kind === "in");
      if (!a && !due(s)) continue;
      const r = row(s.staff_id, s.staff_name); r.due++;
      if (!a) r.missed++; else if ((a.late_min ?? 0) > 0) { r.late++; r.lateMin += a.late_min ?? 0; } else r.ontime++;
    }
    for (const a of attendance) if (a.kind === "in" && !a.shift) row(a.staff_id, a.staff_name).extra++;
    return [...by.values()].sort((a, b) => b.missed - a.missed || b.late - a.late || a.name.localeCompare(b.name));
  })();
  // วันนี้และวันข้างหน้าของเดือนที่ดู ที่ยังไม่มีคนเข้าเวรครบทั้งเช้าและดึก
  const [yy, mm] = ym.split("-").map(Number);
  const monthDays = Array.from({ length: new Date(yy, mm, 0).getDate() }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`).filter((d) => d >= today);
  const gapDays = monthDays.filter((d) => SHIFTS.some((sh) => !shifts.some((s) => s.date === d && s.shift === sh.key))).length;
  // ส่งออก CSV ของเดือนที่ดู: ทุกเวร (เช็คชื่อ สาย ขาด) และสรุปรายคน
  const fileTag = `${view === "จัดตารางเวร" ? `รอบ${cyc.ym}` : ym}${data?.branch ? `-${data.branch}` : ""}`;
  const exportShifts = () => {
    const rows = [...shifts].sort((a, b) => a.date.localeCompare(b.date) || a.shift.localeCompare(b.shift) || a.staff_name.localeCompare(b.staff_name)).map((s) => {
      const a = attendance.find((x) => x.staff_id === s.staff_id && x.date === s.date && x.shift === s.shift && x.kind === "in");
      const out = attendance.find((x) => x.staff_id === s.staff_id && x.date === s.date && x.shift === s.shift && x.kind === "out");
      const st = a ? ((a.late_min ?? 0) > 0 ? "สาย" : "ตรงเวลา") : due(s) ? "ขาด (ไม่ได้เช็คชื่อ)" : "ยังไม่ถึงเวลา";
      return [((d) => `${d[2]}/${d[1]}/${Number(d[0]) + 543}`)(s.date.split("-")), `เวร${s.shift}`, s.staff_name, a?.time ?? "", out?.time ?? "", a && (a.late_min ?? 0) > 0 ? String(a.late_min) : "", st];
    });
    downloadCsv(`ตารางเวร-${fileTag}`, ["วันที่", "เวร", "พนักงาน", "เช็คชื่อเข้า", "เช็คชื่อออก", "สาย (นาที)", "สถานะ"], rows);
    toast(`ส่งออกตารางเวรแล้ว ${rows.length} เวร`);
  };
  const exportReport = () => {
    downloadCsv(`สรุปการมาทำงาน-${fileTag}`, ["พนักงาน", "เวรที่ถึงเวลาแล้ว", "ตรงเวลา", "สาย (ครั้ง)", "สายรวม (นาที)", "ขาด (ครั้ง)", "เช็คชื่อนอกตาราง"],
      report.map((r) => [r.name, String(r.due), String(r.ontime), String(r.late), String(r.lateMin), String(r.missed), String(r.extra)]));
    toast(`ส่งออกสรุปรายคนแล้ว ${report.length} คน`);
  };
  // จัดเวรเฉพาะพยาบาล (พนักงานพยาบาลและหัวหน้าพยาบาล)
  const team = (data?.team ?? []).filter((t) => t.role === "Nurse" || t.role === "Nurse Aide" || t.role === "Head Nurse");
  /** เชื่อม KIN HR แล้ว: จัดเวรที่ KIN HR ที่เดียว หน้านี้แสดงตามอย่างเดียว */
  const hrOn = !!data?.hr?.on;
  const firstTab = hrOn ? "ตารางเวร KIN HR" : "จัดตารางเวร";
  const hrErr = hrData?.syncError || data?.hr?.error || "";


  return (
    <>
      <PageHeader title="ตารางเวร" sub={hrOn ? "ตารางเวรมาจาก KIN HR · จัดหรือย้ายเวรที่ KIN HR แล้วหน้านี้อัปเดตตามเอง" : view === "จัดตารางเวร" ? "กดที่ช่องเพื่อเลือกเวร D / N / D+N / หยุด แก้หลายช่องแล้วกดบันทึกครั้งเดียว" : "กดวันที่เพื่อจัดกะหรือดูการเช็คชื่อ"}
        actions={<>
          <Tabs tabs={[firstTab, "ปฏิทินเช็คชื่อ"]} value={view === "จัดตารางเวร" ? firstTab : view} onChange={(v) => { const next = v === firstTab ? "จัดตารางเวร" : "ปฏิทินเช็คชื่อ"; if (next !== view && leaveOk()) { setDirty(0); setView(next); } }} />
          {canSetShift && data?.branch && <button type="button" className="btn-soft" onClick={() => setShiftDlg({ d: hm(shStart.d), n: hm(shStart.n) })}><Icon name="clock" className="h-4 w-4" /> ตั้งเวลากะ <small className="text-gold-500">{hm(shStart.d)} / {hm(shStart.n)}</small></button>}
          {hrOn && <a className="btn-soft" href={HR_ROSTER_URL} target="_blank" rel="noopener noreferrer"><Icon name="external" className="h-4 w-4" /> จัดเวรที่ KIN HR</a>}
          <MenuButton label="ส่งออก CSV" icon={<CsvIcon />} items={[
            { label: view === "จัดตารางเวร" ? "ตารางเวรของรอบนี้" : "ตารางเวรของเดือน", hint: "เวลาเช็คชื่อ สาย ขาด", onClick: exportShifts },
            { label: "สรุปการมาทำงานรายคน", onClick: exportReport },
          ]} />
        </>} />
      {isGlobal && (
        <div className="mb-4 max-w-xs">
          <Select aria-label="เลือกสาขา" options={branches} value={branch} onChange={(v) => { if (leaveOk()) { setDirty(0); setBranch(v); } }} />
        </div>
      )}
      {view === "จัดตารางเวร" && <Section title={`${hrOn ? "ตารางเวร" : "จัดตารางเวร"}${data?.branch ? ` · สาขา${data.branch}` : ""}`}
        sub={hrOn ? "รอบ 26 – 25 · ข้อมูลจาก KIN HR (ดูอย่างเดียว) อัปเดตตาม KIN HR อัตโนมัติ · ระบบนับขาดและสายเฉพาะวันที่มีเวร" : "จัดเวรรอบ 26 – 25 เหมือน KIN HR · ระบบนับขาดและสายเฉพาะวันที่มีเวร วันที่ไม่ได้จัดถือว่าหยุด"}
        actions={<div className="flex w-full items-center justify-between rounded-full border border-cream-300 bg-cream-50 p-0.5 sm:w-auto">
          <button type="button" className="icon-button !rounded-full" aria-label="รอบก่อนหน้า" onClick={() => leaveOk() && setCycYm(cyc.prev)}><Icon name="chevron" className="h-4 w-4 rotate-90" /></button>
          <button type="button" className="min-w-32 px-3 text-center leading-tight" title="กลับไปรอบปัจจุบัน" onClick={() => cycYm && leaveOk() && setCycYm("")}>
            <span className="block text-sm font-semibold text-gold-900">รอบเวร {TH_MONTHS_FULL[cyc.month - 1]} {cyc.year + 543}</span>
            <span className="block text-xs text-gold-500">{dmy(cyc.start)} – {dmy(cyc.end)}</span>
          </button>
          <button type="button" className="icon-button !rounded-full" aria-label="รอบถัดไป" onClick={() => leaveOk() && setCycYm(cyc.next)}><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>
        </div>}>
        {error && <p role="alert" className="form-error mb-3"><Icon name="alert" className="h-4 w-4 shrink-0" />{error}</p>}
        {hrErr && <p role="alert" className="form-error mb-3"><Icon name="alert" className="h-4 w-4 shrink-0" />{hrErr}</p>}
        {!data ? <p className="py-6 text-center text-sm text-gold-500">กำลังโหลดตารางเวร…</p>
          : hrOn ? (hrData ? <HrRoster key={`${cyc.ym}|${data.branch ?? ""}`} data={hrData} dates={cyc.dates} today={today} /> : <p className="py-6 text-center text-sm text-gold-500">กำลังโหลดตารางเวรจาก KIN HR…</p>)
          : <CycleRoster key={`${cyc.ym}|${data.branch ?? ""}`} team={team} shifts={shifts} dates={cyc.dates} today={today} cfg={shStart} branch={data.branch}
          onSaved={load} onDirty={setDirty} toast={toast} />}
      </Section>}

      {view === "ปฏิทินเช็คชื่อ" && <Section title={`ตารางเวร${data?.branch ? ` · สาขา${data.branch}` : ""}`}
        actions={data && !hrOn && monthDays.length > 0 ? <span className={`rounded-full px-3 py-1 text-sm font-semibold ${gapDays ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{gapDays ? `ยังจัดเวรไม่ครบ ${gapDays} วัน` : "จัดเวรครบทุกวันแล้ว"}</span> : undefined}>
        {error && <p role="alert" className="form-error mb-3"><Icon name="alert" className="h-4 w-4 shrink-0" />{error}</p>}
        <RosterCalendar ym={ym} onMonth={setYm} shifts={shifts} attendance={attendance} today={today} selected={day} onDay={openDay} gaps={!!data} start={shStart} />
      </Section>}

      <Section title="สรุปการมาทำงานรายคน" sub={`ชื่อสีแดง = ขาด 2 ครั้งขึ้นไปใน${view === "จัดตารางเวร" ? "รอบนี้" : "เดือนนี้"}`}>
        {report.length ? <>
        <ul className="grid gap-2 sm:hidden">{report.map((r) => <li key={r.name} className="rounded-xl border border-cream-300 bg-white px-3 py-2.5">
          <div className="flex items-center justify-between gap-2"><b className={r.missed >= 2 ? "text-red-700" : r.missed === 1 ? "text-amber-800" : "text-gold-900"}>{r.name}</b>
            {r.missed > 0 && <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${r.missed >= 2 ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>ขาด {r.missed}</span>}</div>
          <p className="mt-0.5 text-xs leading-relaxed text-gold-600">ถึงเวลาแล้ว {r.due} เวร · ตรงเวลา {r.ontime} · สาย {r.late ? `${r.late} ครั้ง (รวม ${r.lateMin} นาที)` : "-"} · เช็คชื่อนอกตาราง {r.extra || "-"}</p>
        </li>)}</ul>
        <div className="hidden overflow-x-auto rounded-2xl border border-cream-300 sm:block">
          <table className="data-table w-full min-w-[640px]">
            <thead><tr><th scope="col">พนักงาน</th><th scope="col">เวรที่ถึงเวลาแล้ว</th><th scope="col">ตรงเวลา</th><th scope="col">สาย</th><th scope="col">ขาด</th><th scope="col">เช็คชื่อนอกตาราง</th></tr></thead>
            <tbody>{report.map((r) => <tr key={r.name}>
              <td className={r.missed >= 2 ? "font-semibold text-red-700" : r.missed === 1 ? "font-medium text-amber-800" : ""}>{r.name}</td>
              <td>{r.due}</td><td>{r.ontime}</td>
              <td className={r.late ? "text-amber-800" : ""}>{r.late ? `${r.late} ครั้ง · รวม ${r.lateMin} นาที` : "-"}</td>
              <td className={r.missed >= 2 ? "font-semibold text-red-700" : r.missed ? "text-amber-800" : ""}>{r.missed || "-"}</td>
              <td>{r.extra || "-"}</td>
            </tr>)}</tbody>
          </table>
        </div></> : <p className="rounded-xl bg-cream-50 px-4 py-6 text-center text-sm text-gold-600">ยังไม่มีเวรที่ถึงเวลาเข้างานใน{view === "จัดตารางเวร" ? "รอบนี้" : "เดือนนี้"}</p>}
      </Section>

      <Modal open={!!day} wide title={day ? `${hrOn ? "เวร" : "จัดเวร"} · ${dayTitle(day)}` : ""} onClose={() => setDay(null)}
        footer={hrOn ? <button type="button" className="btn-soft" onClick={() => setDay(null)}>ปิด</button> : <>
          <button type="button" className="btn-soft mr-auto" onClick={copyPrev}><Icon name="files" className="h-4 w-4" /> คัดลอกจากวันก่อน</button>
          <button type="button" className="btn-soft" onClick={() => setDay(null)}>ยกเลิก</button>
          <button type="button" className="btn-primary" disabled={busy || !data?.branch} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกเวร"}</button>
        </>}>
        {!data?.branch && <p role="alert" className="form-error mb-3"><Icon name="alert" className="h-4 w-4 shrink-0" />กรุณาเลือกสาขาก่อนจัดเวร</p>}
        {hrOn && <p className="mb-3 rounded-xl bg-cream-50 px-3 py-2 text-sm text-gold-700">เวรจัดที่ KIN HR · แสดงเฉพาะพยาบาลที่อีเมลในบัญชี KIN Care ตรงกับ KIN HR · <a className="font-semibold underline" href={HR_ROSTER_URL} target="_blank" rel="noopener noreferrer">แก้เวรที่ KIN HR</a></p>}
        <div className="grid gap-4 md:grid-cols-2">
          {SHIFTS.map((s) => (
            <div key={s.key}>
              <p className="label">{s.label} <small className="text-gold-500">{shiftRange(shStart, s.key === "ดึก")} · {pick[s.key]?.length ?? 0} คน</small></p>
              <ul className="pick-list">{team.map((t) => <li key={t.id}><label><input type="checkbox" checked={pick[s.key]?.includes(t.id) ?? false} disabled={hrOn} onChange={() => toggle(s.key, t.id)} /> <span>{t.name} <small className="text-gold-500">· {ROLE_INFO[t.role as Role]?.th ?? t.role}</small></span></label></li>)}</ul>
              {!team.length && <p className="text-sm text-gold-500">ยังไม่มีพยาบาลที่ทำงานอยู่ในสาขานี้</p>}
            </div>
          ))}
        </div>
        <p className="label mt-6">การเช็คชื่อของวันนี้</p>
        {att.length ? (
          <ul className="attend-list">
            {att.map((a) => (
              <li key={a.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {a.photo ? <button type="button" onClick={() => setPhoto(a)}><img src={a.photo} alt={`รูปเช็คชื่อ ${a.staff_name}`} /></button> : <span className="attend-nophoto" />}
                <div>
                  <b>{a.staff_name}</b>
                  <span>{a.kind === "in" ? "เข้างาน" : "ออกงาน"} {a.time} น. · {a.shift ? `เวร${a.shift}` : isOfficeRole(a.role) ? `เวลาปกติ ${officeRange()}` : "ไม่มีเวรในตาราง"}</span>
                  {(a.late_min ?? 0) > 0 && <em className="is-late">สาย {a.late_min} นาที</em>}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-gold-500">ยังไม่มีการเช็คชื่อ</p>}
      </Modal>

      <Modal open={!!photo} title={photo ? `${photo.staff_name} · ${photo.kind === "in" ? "เข้างาน" : "ออกงาน"} ${photo.time} น.` : ""} onClose={() => setPhoto(null)}
        footer={<button type="button" className="btn-primary" onClick={() => setPhoto(null)}>ปิด</button>}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo?.photo && <img src={photo.photo} alt="รูปเช็คชื่อ" className="w-full rounded-xl" />}
      </Modal>
      {/* ตั้งเวลากะของสาขา: 2 กะ กะละ 12 ชม. เลือกเวลาเริ่มกะเช้า · กะดึกเริ่มหลังจากนั้น 12 ชม. (lib/shifts) */}
      <Modal open={shiftDlg !== null} title={`ตั้งเวลากะ · สาขา${data?.branch ?? ""}`} onClose={() => setShiftDlg(null)}
        footer={<><button type="button" className="btn-soft" onClick={() => setShiftDlg(null)}>ยกเลิก</button><button type="button" className="btn-primary" disabled={busy || dlgSame || !!dlgErr} onClick={saveShift}>{busy ? "กำลังบันทึก…" : "บันทึกเวลากะ"}</button></>}>
        {shiftDlg && dlgCfg && <div className="space-y-4">
          <p className="form-intro">ทุกสาขามี 2 กะต่อกันครบ 24 ชั่วโมง · ตั้งเวลาเริ่มของแต่ละกะได้เอง (ชั่วโมงและนาที) · กะเช้าจบเมื่อกะดึกเริ่ม กะดึกจบเมื่อกะเช้าวันถัดไปเริ่ม</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><p className="label">เวลาเริ่มกะเช้า</p><TimeInput value={shiftDlg.d} onChange={(v) => setShiftDlg({ ...shiftDlg, d: v })} /></div>
            <div><p className="label">เวลาเริ่มกะดึก</p><TimeInput value={shiftDlg.n} onChange={(v) => setShiftDlg({ ...shiftDlg, n: v })} /></div>
          </div>
          {dlgErr ? <p role="alert" className="form-error"><Icon name="alert" className="h-4 w-4 shrink-0" />{dlgErr}</p> : <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl bg-cream-50 px-4 py-3"><small className="text-gold-600">กะเช้า · {lenText(shiftLength(dlgCfg, false))}</small><p className="text-lg font-semibold text-gold-900">{shiftRange(dlgCfg, false)}</p></div>
            <div className="rounded-xl bg-cream-50 px-4 py-3"><small className="text-gold-600">กะดึก · {lenText(shiftLength(dlgCfg, true))}</small><p className="text-lg font-semibold text-gold-900">{shiftRange(dlgCfg, true)}</p></div>
          </div>}
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">ใช้ทันทีกับทั้งสาขา: เวลาเช็คชื่อเข้างานและการนับสาย · รอบวัดสัญญาณชีพเวรเช้า/ดึก · การตัดวันของงานประจำวันและ KinApp · เวลางานแนะนำตอนมอบหมาย (1 ชม. หลังเริ่มกะ) · งานที่มอบหมายไปแล้วยังอยู่กะเดิม</p>
        </div>}
      </Modal>
    </>
  );
}
