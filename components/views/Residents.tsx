"use client";
/** ข้อมูลผู้รับบริการ (ทะเบียนและห้อง) · แยกจาก Core.tsx (2 ธ.ค. 2569) ให้แต่ละหน้าโหลดเฉพาะโค้ดของตัวเอง */
import { useEffect, useState } from "react";
import { isLive, WAIT_DEPOSIT, type Dlg } from "./contractShared";
import { useBranchNames, withBranches } from "@/lib/branches";
import Link from "next/link";
import Icon from "../Icon";
import { CONTRACTS, RESIDENTS, BRANCH_NAMES } from "@/lib/mock";
import { refreshData, useCrud } from "@/lib/store";
import { isNoAllergy } from "@/lib/medicalLists";
import { contractHandoff, residentsHandoff } from "@/lib/handoff";
import { fetchIntake, INTAKE_EVENT, intakeAgo } from "@/lib/vitalPlan";
import { useApp } from "@/lib/app";
import FamilyLinkDialog from "../care/FamilyLinkDialog";
import FamilyHub from "../care/FamilyHub";
import ResidentProfile from "../care/ResidentProfile";
import WaitKind, { type WaitTarget } from "../WaitKind";
import { useSession } from "@/lib/session";
import { can } from "@/lib/perms";
import { findRoom, freeBed, roomInfos, roomProblem, inBed, isOpd, OPD, WAIT_CONTRACT, waitContract } from "@/lib/rooms";
import { Avatar } from "../Avatar";
import { BlankForm, DataTable, Field, FieldDef, FormDialog, MenuButton, PageHeader, Section, Select } from "../ui";

const RES_FIELDS: FieldDef[] = [
  { label: "ชื่อ-นามสกุล", required: true },
  { label: "อายุ", type: "number" },
  { label: "ห้อง/เตียง" },
  { label: "สาขา", options: BRANCH_NAMES, required: true },
  { label: "โรคประจำตัว", area: true },
  { label: "สถานะ", options: ["เข้าอยู่ (Active)", WAIT_CONTRACT, "มัดจำ (จองห้อง)", "แอดมิท รพ. (Hospitalized)", OPD, "ย้ายออก (Inactive)"], required: true },
];

export function Residents() {
  const branchNames = useBranchNames();
  const { rows, ids, update, remove, loaded } = useCrud("residents", RESIDENTS);
  const { rows: roomRows } = useCrud("rooms", []);
  const { rows: conRows, ids: conIds } = useCrud("contracts", CONTRACTS);
  /** สัญญาของผู้รับบริการคนนี้ (ชื่อ + สาขา) · live = ใช้งานอยู่ / รอชำระมัดจำ */
  const contractsOf = (r: string[], live = false) => conRows.filter((c) => norm(c[2] ?? "") === norm(r[0]) && c[1] === r[3] && (!live || isLive(c)));
  const { confirm, toast, go } = useApp();
  const { user } = useSession();
  /** สัญญาที่จองห้องไว้ (รอชำระมัดจำ) ของคนนี้ · ต้องมีสิทธิ์เมนูสัญญา */
  //  เฉพาะคนที่สถานะ "มัดจำ (จองห้อง)" (คนที่เข้าอยู่/ย้ายออกแล้วแต่สัญญายังค้างสถานะเดิม ไม่แสดง ให้แก้ที่ทะเบียนสัญญา)
  const reservedOf = (r: string[]) => (can(user, "contracts") && (r[5] ?? "").startsWith("มัดจำ") ? contractsOf(r).find((c) => c[5] === WAIT_DEPOSIT) : undefined);
  const [sample, setSample] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  /** มาจากหน้าอื่น: "intake" = ตัวกรองรอแรกรับ · "physio:<id>" = เปิดประวัติที่แท็บทีมฟื้นฟู */
  const [came] = useState(() => residentsHandoff.take() ?? "");
  const [profile, setProfile] = useState<string | null>(came.startsWith("physio:") ? came.slice(7) : null);
  const [atPhysio, setAtPhysio] = useState(came.startsWith("physio:"));
  const [kindFor, setKindFor] = useState<WaitTarget | null>(null);
  const [family, setFamily] = useState<string | null>(null);
  const [hub, setHub] = useState(false);
  const [roomF, setRoomF] = useState("");
  const [statusF, setStatusF] = useState("");
  const canDelete = user?.role === "Global Admin" || user?.role === "Branch Admin";
  // ฝ่ายขาย/แคชเชียร์ (ไม่มีสิทธิ์ผู้รับบริการ · lib/perms residentsLite): ดูรายชื่อ ห้อง สถานะ แล้วเปิดประวัติไปที่แท็บทีมฟื้นฟู (ซื้อคอร์ส)
  //  ไม่มีโรคประจำตัว ป้ายแพ้ยา รอแรกรับ ลิงก์ครอบครัว แก้ไข/ลบ (8 ธ.ค. 2569)
  const lite = !can(user, "residents");
  const norm = (x: string) => x.trim().replace(/\s+/g, " ");
  // ตัวกรองห้อง: ห้องที่สร้างไว้ (เรียงตามสาขา ชั้น เลขห้อง) + ห้องที่บันทึกไว้แต่ยังไม่ได้สร้าง + "ยังไม่มีห้อง"
  const NO_ROOM_F = "ยังไม่มีห้อง";
  const multiBranch = new Set(rows.map((r) => r[3])).size > 1;
  const roomName = (no: string, branch: string) => (multiBranch ? `${no} (${branch})` : no);
  const roomOpts = [...new Set([...roomInfos(roomRows, rows).map((r) => roomName(r.no, r.branch)), ...rows.filter((r) => r[2] && r[2] !== "-").map((r) => roomName(r[2], r[3]))])];
  // ตัวกรองสถานะแบบปุ่มพร้อมจำนวน (สีเดียวกับป้ายสถานะ) · "ยังไม่มีห้อง" นับเฉพาะคนที่ยังพักอยู่
  const STATUS_F: { k: string; t: string; c: string }[] = [
    { k: "", t: "ทั้งหมด", c: "is-all" }, { k: "เข้าอยู่", t: "เข้าอยู่", c: "is-done" }, ...(rows.some((r) => waitContract(r[5])) || statusF === "รอเปิดสัญญา" ? [{ k: "รอเปิดสัญญา", t: "รอเปิดสัญญา", c: "is-review" }] : []), { k: "มัดจำ", t: "มัดจำ (จองห้อง)", c: "is-todo" },
    { k: "แอดมิท", t: "แอดมิท รพ.", c: "is-review" }, ...(rows.some((r) => isOpd(r[5])) ? [{ k: "OPD", t: "OPD", c: "is-todo" }] : []), { k: "ย้ายออก", t: "ย้ายออก", c: "is-todo" },
  ];
  const noRoomOf = (r: string[]) => (!r[2] || r[2] === "-") && inBed(r[5] ?? "");
  const byRoom = rows.map((r, i) => ({ r, i })).filter(({ r }) => !roomF || (roomF === NO_ROOM_F ? !r[2] || r[2] === "-" : roomName(r[2], r[3]) === roomF));
  const statusCount = (k: string) => byRoom.filter(({ r }) => !k || r[5].startsWith(k)).length;
  // รอแรกรับ: เข้าอยู่แล้วแต่ยังไม่มีแบบประเมินแรกรับ (api/care?op=intake) · ป้ายข้างชื่อ + ตัวกรอง + ปุ่มบันทึกแรกรับ
  const [intake, setIntake] = useState<Record<string, number>>({});
  const [intakeF, setIntakeF] = useState(came === "intake");
  const [admit, setAdmit] = useState(false);
  useEffect(() => {
    if (lite) return;
    const load = () => { fetchIntake().then((xs) => setIntake(Object.fromEntries(xs.map((x) => [x.id, x.days])))).catch(() => {}); };
    load(); window.addEventListener(INTAKE_EVENT, load); return () => window.removeEventListener(INTAKE_EVENT, load);
  }, []);
  const pendingOf = (i: number) => intake[ids[i]];
  const shown = byRoom.filter(({ r, i }) => (!statusF || r[5].startsWith(statusF)) && (!intakeF || pendingOf(i) !== undefined));
  const noRoomN = rows.filter(noRoomOf).length;
  const intakeN = rows.filter((_, i) => pendingOf(i) !== undefined).length;
  /** เปิดสัญญาให้คนที่รอเปิดสัญญา: เลือก IPD / OPD ก่อน (หน้าต่างเดียวกับเมนูรอเปิดสัญญา) */
  const openFor = (i: number) => setKindFor({ id: ids[i], name: rows[i][0], branch: rows[i][3], age: rows[i][1] });
  const openAdmit = (i: number) => { setAdmit(true); setProfile(ids[i]); };
  // ประวัติแพ้ยา/อาหารจากสัญญาล่าสุด (ป้ายแดงข้างชื่อ)
  const [allergy, setAllergy] = useState<Record<string, string>>({});
  useEffect(() => {
    if (lite) return;
    fetch("/api/care?op=allergies", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).then((d: { items: { name: string; branch: string; drug: string | null; food: string | null }[] }) => {
      const m: Record<string, string> = {};
      for (const x of d.items ?? []) {
        const t = [!isNoAllergy(x.drug ?? "") && x.drug ? `แพ้ยา: ${x.drug}` : "", !isNoAllergy(x.food ?? "") && x.food ? `แพ้อาหาร: ${x.food}` : ""].filter(Boolean).join(" · ");
        if (t) m[`${x.name}|${x.branch}`] = t;
      }
      setAllergy(m);
    }).catch(() => {});
  }, []);
  const cols = ["HN", "ชื่อ-นามสกุล", "อายุ", "ห้อง/เตียง", ...(multiBranch ? ["สาขา"] : []), ...(lite ? [] : ["โรคประจำตัว"]), "สถานะ"];
  return (
    <>
      <PageHeader
        title="ข้อมูลผู้รับบริการ (Residents)"
        actions={lite ? undefined : <><button className="btn-soft" onClick={() => setHub(true)}><Icon name="chat" className="h-4 w-4" /> ข่าวและลิงก์ญาติ</button><MenuButton label="เอกสาร" icon={<Icon name="print" className="h-4 w-4" />} items={[{ label: "ตัวอย่าง สบส. (แบบฟอร์มเปล่า)", onClick: () => setSample(true) }]} /></>}
      />
      <Section title="ทะเบียนผู้รับบริการ" actions={<div className="flex flex-wrap gap-2">
          <div className="min-w-40"><Select aria-label="กรองตามห้อง" options={[...roomOpts, NO_ROOM_F]} placeholder="ทุกห้อง" value={roomF} onChange={setRoomF} /></div>
          {(roomF || statusF || intakeF) && <button type="button" className="row-action" onClick={() => { setRoomF(""); setStatusF(""); setIntakeF(false); }}>ล้างตัวกรอง</button>}
        </div>}>
        <div className="stat-filter" role="radiogroup" aria-label="กรองตามสถานะ">
          {STATUS_F.map((f) => (
            <button key={f.t} type="button" role="radio" aria-checked={statusF === f.k} className={`${f.c} ${statusF === f.k ? "is-on" : ""}`} onClick={() => setStatusF(f.k)}>
              {f.k && <i aria-hidden />}{f.t} <b>{statusCount(f.k)}</b>
            </button>
          ))}
          {noRoomN > 0 && <button type="button" aria-pressed={roomF === NO_ROOM_F} className={`is-review ${roomF === NO_ROOM_F ? "is-on" : ""}`} onClick={() => setRoomF(roomF === NO_ROOM_F ? "" : NO_ROOM_F)}><i aria-hidden />ยังไม่มีห้อง <b>{noRoomN}</b></button>}
          {intakeN > 0 && <button type="button" aria-pressed={intakeF} className={`is-review ${intakeF ? "is-on" : ""}`} onClick={() => setIntakeF(!intakeF)}><i aria-hidden />รอแรกรับ <b>{intakeN}</b></button>}
        </div>
        <DataTable loading={!loaded}
          columns={cols}
          rows={shown.map(({ r }) => [r[6] || "-", r[0], r[1], r[2] && r[2] !== "-" ? `${r[2]}${r[7] ? ` · เตียง ${r[7]}` : ""}` : "-", ...(multiBranch ? [r[3]] : []), ...(lite ? [] : [r[4]]), r[5]])}
          render={(k, col, value) => {
            const r = shown[k]?.r;
            if (!r) return undefined;
            if (col === 1) {
              const a = allergy[`${r[0]}|${r[3]}`], wait = pendingOf(shown[k].i);
              return <span className="flex items-center gap-2.5"><Avatar kind="resident" id={ids[shown[k].i]} name={r[0]} size={32} /><span>{value}{a && <> <span className="v-check" title={a}>{/แพ้ยา/.test(a) ? "แพ้ยา" : "แพ้อาหาร"}</span></>}
                {wait !== undefined && <> <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-medium ${wait >= 1 ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200" : "bg-sky-50 text-sky-800 ring-1 ring-sky-200"}`}>รอแรกรับ · {intakeAgo(wait)}</span></>}</span></span>;
            }
            if (col === 3 && noRoomOf(r)) return <span className="text-gold-500">ยังไม่มีห้อง</span>;
            return undefined;
          }}
          empty={roomF || statusF || intakeF ? "ไม่พบผู้รับบริการตามตัวกรอง" : undefined}
          onRow={(k) => setProfile(ids[shown[k].i])} rowLabel={lite ? "กดเพื่อดูคอร์สทีมฟื้นฟู" : "กดเพื่อเปิดประวัติ"}
          actions={[
            // กดแถว = ประวัติ · จัดห้องขึ้นเฉพาะคนที่ยังพักอยู่แต่ยังไม่มีห้อง · ที่เหลืออยู่ใน ⋯ (ลบท้ายสุด)
            // จองห้องไว้ (สัญญารอชำระมัดจำ): ปุ่มหลัก = เปิดสัญญา (ฟอร์มเปิดสัญญาที่ดึงข้อมูลตอนจองมาให้ เลือกห้องในขั้นที่ 3)
            { label: "เริ่มใช้สัญญา (รับมัดจำ)", tone: "primary", hidden: (k) => !reservedOf(shown[k].r), onClick: (k) => { const c = reservedOf(shown[k].r); if (!c) return; contractHandoff.set(conIds[conRows.indexOf(c)]); go("contracts"); } },
            { label: "เปิดสัญญา", tone: "primary", hidden: (k) => !waitContract(shown[k].r[5]) || !can(user, "contracts"), onClick: (k) => openFor(shown[k].i) },
            { label: "จัดห้อง", tone: "primary", hidden: (k) => !noRoomOf(shown[k].r) || !can(user, "rooms") || !!reservedOf(shown[k].r), onClick: () => go("rooms") },
            // รอแรกรับ: เปิดประวัติที่แท็บแรกรับพร้อมฟอร์ม (มีส่วนรอบการวัดท้ายฟอร์ม)
            { label: "บันทึกแรกรับ", tone: "primary", hidden: (k) => pendingOf(shown[k].i) === undefined || (noRoomOf(shown[k].r) && can(user, "rooms") && !reservedOf(shown[k].r)), onClick: (k) => openAdmit(shown[k].i) },
            { label: lite ? "ทีมฟื้นฟู / ซื้อคอร์ส" : "ประวัติ", more: !lite, onClick: (k) => setProfile(ids[shown[k].i]) },
            { label: "ลิงก์ครอบครัว", more: true, hidden: () => lite, onClick: (k) => setFamily(ids[shown[k].i]) },
            { label: "ข้อมูล OPD", more: true, hidden: (k) => !isOpd(shown[k].r[5]) || !can(user, "contracts"), onClick: (k) => { const i = shown[k].i; setKindFor({ id: ids[i], name: rows[i][0], branch: rows[i][3], age: rows[i][1], edit: true }); } },
            { label: "แก้ไขข้อมูล", more: true, hidden: () => lite, onClick: (k) => setDlg({ mode: "edit", i: shown[k].i }) },
            // ลบได้เฉพาะผู้จัดการสาขา/ผู้บริหาร และคนที่ไม่เคยมีสัญญา (เช่น บันทึกผิด) · คนที่มีสัญญาให้ D/C / ย้ายออกแทน (server ตรวจซ้ำ)
            { label: "ลบ…", danger: true, more: true, hidden: (k) => !canDelete || contractsOf(shown[k].r).length > 0,
              onClick: (k) => confirm({ title: "ลบข้อมูลผู้รับบริการ", danger: true, okLabel: "ลบถาวร",
                message: `ต้องการลบ ${shown[k].r[0]} ออกจากทะเบียนใช่หรือไม่ · ข้อมูลแรกรับ บันทึกทางคลินิก งานประจำ ลิงก์และข่าวถึงครอบครัวของคนนี้จะถูกลบถาวร กู้คืนไม่ได้ · ถ้าไม่ได้พักแล้ว แนะนำให้แก้สถานะเป็น "ย้ายออก" แทน ประวัติจะยังอยู่ครบ`,
                onOk: () => { const n = shown[k].r[0]; remove(shown[k].i); toast(`ลบผู้รับบริการแล้ว · ${n}`); } }) },
          ]}
        />
      </Section>
      <FormDialog
        open={!!dlg} mode={dlg?.mode ?? "view"} title={dlg?.mode === "edit" ? "แก้ไขข้อมูลผู้รับบริการ" : "ข้อมูลผู้รับบริการ"}
        fields={withBranches(RES_FIELDS, branchNames)} value={dlg ? rows[dlg.i] : undefined} onClose={() => setDlg(null)}
        onSave={(v) => {
          if (!dlg) return;
          if (!norm(v[0])) return toast("กรุณากรอกชื่อ-นามสกุล");
          if (rows.some((r, j) => j !== dlg.i && norm(r[0]) === norm(v[0]) && r[3] === v[3])) return toast(`มีผู้รับบริการชื่อ "${norm(v[0])}" ในสาขา${v[3]}แล้ว กรุณาเพิ่มชื่อเล่นหรือเลขห้องต่อท้ายเพื่อแยกกัน`);
          const live = contractsOf(rows[dlg.i], true);
          // ย้ายสาขาไม่ได้ระหว่างมีสัญญา (สัญญา งานประจำ ลิงก์ครอบครัว ผูกกับสาขาเดิม) · server ตรวจซ้ำ
          if (v[3] !== rows[dlg.i][3] && live.length) return toast(`${rows[dlg.i][0]} ยังมีสัญญา ${live[0][0] || ""} (${live[0][5]}) ที่สาขา${rows[dlg.i][3]} จึงย้ายสาขาไม่ได้ · ให้ D/C สิ้นสุดสัญญาที่สาขาเดิมก่อน แล้วเปิดสัญญาใหม่ที่สาขา${v[3]}`);
          // ย้ายออกระหว่างมีสัญญา: ต้อง D/C หรือยกเลิกสัญญาก่อน (ระบบย้ายออก คืนห้อง และปิดลิงก์ครอบครัวให้เอง)
          if (isOpd(v[5]) && live.length) return toast(`${rows[dlg.i][0]} ยังมีสัญญา ${live[0][0] || ""} (${live[0][5]}) · ให้จำหน่ายออก (D/C) ที่เมนูสัญญาบริการก่อน แล้วค่อยเปลี่ยนเป็น OPD`);
          if (v[5].startsWith("ย้ายออก") && !rows[dlg.i][5].startsWith("ย้ายออก") && live.length) {
            const msg = `${rows[dlg.i][0]} ยังมีสัญญา ${live[0][0] || ""} (${live[0][5]}) · ให้ "จำหน่ายออก (D/C)" หรือ "ยกเลิกสัญญา" ที่เมนูสัญญาบริการก่อน ระบบจะเปลี่ยนเป็นย้ายออกและคืนห้องให้เอง`;
            return can(user, "contracts") ? confirm({ title: "ยังมีสัญญาที่ใช้งานอยู่", message: msg, okLabel: "ไปที่สัญญาบริการ", onOk: () => { setDlg(null); go("contracts"); } }) : toast(`${msg} (แจ้งผู้ดูแลสัญญา)`);
          }
          // ห้องที่สร้างไว้ในเมนูห้องพักและเตียง: เต็มหรือปิดปรับปรุงย้ายเข้าไม่ได้
          const problem = inBed(v[5] ?? "") ? roomProblem(findRoom(roomInfos(roomRows, rows), v[3], v[2]), rows[dlg.i][0]) : "";
          if (problem) return toast(problem);
          // เปลี่ยนห้องในหน้านี้ = ได้เตียงว่างลำดับแรกของห้องใหม่ (ห้องเดิม = เตียงเดิม)
          const oldRow = rows[dlg.i];
          const roomNew = findRoom(roomInfos(roomRows, rows), v[3], v[2]);
          const opd = isOpd(v[5]), bed = opd ? "" : oldRow[2] === v[2] ? oldRow[7] ?? "" : freeBed(roomNew, oldRow[0]);
          // เปลี่ยนห้อง: server เปลี่ยนห้องในสัญญาที่ใช้งานอยู่ตาม แล้วดึงทะเบียนสัญญาใหม่
          update(dlg.i, [norm(v[0]), v[1], opd ? "-" : v[2], v[3], v[4], v[5], oldRow[6] ?? "", bed]).then(() => refreshData("contracts")); setDlg(null); toast("บันทึกการแก้ไขแล้ว · ข้อมูลที่เกี่ยวข้องเปลี่ยนชื่อตามให้แล้ว");
        }} saveLabel="บันทึกการแก้ไข"
      />
      <ResidentProfile id={profile} startAdmission={admit} initialTab={atPhysio ? "ทีมฟื้นฟู" : undefined} onClose={() => { setProfile(null); setAdmit(false); setAtPhysio(false); }} />
      <WaitKind target={kindFor} onClose={() => setKindFor(null)} />
      <FamilyHub open={hub} onClose={() => setHub(false)} />
      <FamilyLinkDialog open={!!family} residentId={family ?? ""} onClose={() => setFamily(null)} />
      <BlankForm open={sample} title="แบบประเมินแรกรับ (แบบฟอร์มเปล่า)" onClose={() => setSample(false)}
        lines={["ชื่อ-สกุล ผู้รับบริการ", "สาขา", "วันเข้าอยู่ (รับดูแลเมื่อ)", "อายุ (ปี)", "BT อุณหภูมิ", "PR ชีพจร", "RR การหายใจ", "BP ความดันโลหิต", "O2SAT ออกซิเจน", "DTX น้ำตาล", "น้ำหนัก (ก.ก.)", "ส่วนสูง (ซ.ม.)", "ลงชื่อผู้ประเมิน", "วัน/เดือน/ปี ที่ประเมิน"]} />
    </>
  );
}

/* ---------- ข้อมูลงาน (Table) ---------- */
