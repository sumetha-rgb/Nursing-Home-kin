"use client";
import { useEffect, useMemo, useState } from "react";
import { can, PERM_GROUPS, PERM_SUB, Perm } from "@/lib/perms";
import { ROLE_INFO, Role, SessionUser } from "@/lib/roles";
import { APPS, appsFor } from "@/lib/apps";
import { useApp } from "@/lib/app";
import { Section } from "./ui";

/**
 * สิทธิ์ตามตำแหน่ง (หน้า ทีมและสิทธิ์การใช้งาน)
 *  ทีละตำแหน่ง: แถบเลือกตำแหน่งด้านบน → สรุป (แอป เมนู สิทธิ์) → สวิตช์แยกกล่องตามกลุ่ม (เรียงแบบคอลัมน์ ไม่มีช่องว่าง)
 *  เทียบทุกตำแหน่ง: ตาราง เมนู × ตำแหน่ง
 *  ขอบเขต: ผู้บริหารองค์กร = ค่าทุกสาขา · ผู้จัดการสาขา = เฉพาะสาขาตัวเอง (ทับค่าทุกสาขา) แก้ได้ทุกตำแหน่งยกเว้นผู้บริหารและผู้จัดการสาขา
 *  มีผลทันทีกับทุกคนในตำแหน่งนั้น ยกเว้นคนที่ติ๊กสิทธิ์รายคนไว้
 */
type Level = "branch" | "all" | "code";
type RoleState = { perms: Perm[]; level: Level; by: string | null; at: string | null; n: number; own: number; fallback: Perm[] };
type Data = { roles: Record<Role, RoleState>; branch: string; editable: Role[]; scope: string };
const COLS: Role[] = ["Branch Admin", "Head Nurse", "Nurse", "Nurse Aide", "Physio", "Physio Aide", "OT", "Speech", "TCM", "Sports Sci", "Psych", "Music", "Cashier", "Finance", "Global Admin"];
const SUB_IDS = new Set(Object.values(PERM_SUB).flat());
const PARENT = Object.fromEntries(Object.entries(PERM_SUB).flatMap(([p, subs]) => (subs ?? []).map((s) => [s, p]))) as Record<Perm, Perm>;
const LABELS = Object.fromEntries(PERM_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label]))) as Record<Perm, string>;
const HINTS = Object.fromEntries(PERM_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.hint ?? ""]))) as Record<Perm, string>;
/** แอปขึ้นก่อน (พยาบาล ผู้ช่วย นักบำบัดใช้แอปเป็นหลัก) แล้วเมนู แล้วสิทธิ์การทำงาน */
const GROUPS = [...PERM_GROUPS.slice(-1), ...PERM_GROUPS.slice(0, -1)];
const MENU_IDS = PERM_GROUPS.slice(0, 5).flatMap((g) => g.items.map((i) => i.id));
const ACT_IDS = PERM_GROUPS[5]?.items.map((i) => i.id) ?? [];
const rowsOf = (g: (typeof PERM_GROUPS)[number]) => g.items.filter((i) => !SUB_IDS.has(i.id)).flatMap((i) => [i.id, ...(PERM_SUB[i.id] ?? [])]);
const brTh = (b: string) => (b.startsWith("สาขา") ? b : `สาขา${b}`);
const same = (a: Perm[], b: Set<Perm>) => a.length === b.size && a.every((p) => b.has(p));

export default function RolePerms({ me, onChanged }: { me: SessionUser | null; onChanged?: (defaults: Partial<Record<Role, Perm[]>>) => void }) {
  const { toast, confirm } = useApp();
  const [d, setD] = useState<Data | null>(null);
  const [draft, setDraft] = useState<Partial<Record<Role, Set<Perm>>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<Role>("Nurse");
  const [compare, setCompare] = useState(false);
  const take = (x: Data) => {
    setD(x); setDraft(Object.fromEntries(COLS.map((r) => [r, new Set(x.roles[r].perms)])));
    onChanged?.(Object.fromEntries(COLS.map((r) => [r, x.roles[r].perms])));
  };
  const load = () => fetch("/api/roleperms").then(async (r) => { const x = await r.json(); if (!r.ok) throw new Error(x.error || "โหลดไม่สำเร็จ"); take(x); }).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const canRole = (r: Role) => !!d?.editable.includes(r);
  const anyEdit = !!d?.editable.length;
  const top = me?.role === "Global Admin" && !me.viewAs;
  /** ผู้จัดการสาขาเปิดได้เฉพาะสิทธิ์ที่ตัวเองมี */
  const mine = (p: Perm) => top || can(me, p);
  const changed = useMemo(() => (d ? COLS.filter((r) => canRole(r) && draft[r] && !same(d.roles[r].perms, draft[r]!)) : []), [d, draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const people = changed.reduce((n, r) => n + (d!.roles[r].n - d!.roles[r].own), 0);
  const where = d ? (d.branch ? `เฉพาะ${brTh(d.branch)}` : "ทุกสาขา") : "";

  const toggle = (r: Role, p: Perm) => {
    if (!canRole(r)) return;
    const s = new Set(draft[r]);
    if (s.has(p)) { s.delete(p); (PERM_SUB[p] ?? []).forEach((x) => s.delete(x)); } else s.add(p);
    setDraft({ ...draft, [r]: s });
  };
  const post = (role: Role, perms: Perm[] | null) => fetch("/api/roleperms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role, perms }) })
    .then(async (r) => { const x = await r.json(); if (!r.ok) throw new Error(x.error || "บันทึกไม่สำเร็จ"); return x as Data; });

  const save = () => {
    if (!d || !changed.length) return;
    const lines = changed.map((r) => {
      const was = new Set(d.roles[r].perms), now = draft[r]!;
      const add = [...now].filter((p) => !was.has(p)).length, off = [...was].filter((p) => !now.has(p)).length;
      return `${ROLE_INFO[r].th}: ${[add ? `เปิด ${add}` : "", off ? `ปิด ${off}` : ""].filter(Boolean).join(" · ")}`;
    });
    const lockout = changed.includes("Branch Admin") && !draft["Branch Admin"]!.has("staff") ? " · ผู้จัดการสาขาจะเข้าหน้าทีมและสิทธิ์ไม่ได้" : "";
    confirm({
      title: `บันทึกสิทธิ์ตามตำแหน่ง (${where})`, okLabel: "บันทึก", danger: !!lockout,
      message: `${lines.join(" · ")} · มีผลทันทีกับ ${people} คน${d.branch ? ` ใน${brTh(d.branch)}` : ""} (คนที่ตั้งสิทธิ์รายคนไว้ไม่เปลี่ยน)${lockout}`,
      onOk: async () => {
        setBusy(true);
        try { let last: Data | null = null; for (const r of changed) last = await post(r, [...draft[r]!]); if (last) take(last); toast(`บันทึกสิทธิ์ตามตำแหน่งแล้ว · ${changed.map((r) => ROLE_INFO[r].th).join(", ")}`); }
        catch (e) { toast((e as Error).message); load(); }
        finally { setBusy(false); }
      },
    });
  };
  const reset = (r: Role) => {
    const back = d!.branch ? "ค่าทุกสาขา" : "ค่าเริ่มต้นระบบ";
    confirm({
      title: `ใช้${back} · ${ROLE_INFO[r].th}`, okLabel: `ใช้${back}`,
      message: `เลิกตั้ง${where} สิทธิ์ของตำแหน่ง${ROLE_INFO[r].th}กลับไปเป็น${back} มีผลกับ ${d!.roles[r].n - d!.roles[r].own} คน`,
      onOk: async () => { setBusy(true); try { take(await post(r, null)); toast(`${ROLE_INFO[r].th} กลับไปใช้${back}แล้ว`); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } },
    });
  };

  const levelText = (x: RoleState, r: Role) => r === "Global Admin" ? "ทุกสิทธิ์เสมอ"
    : x.level === "branch" ? "ตั้งเฉพาะสาขานี้" : x.level === "all" ? (d?.branch ? "ตามค่าทุกสาขา" : "ตั้งเอง") : "ค่าเริ่มต้นระบบ";
  const appsOf = (r: Role) => appsFor({ role: r, perms: [...(draft[r] ?? [])] } as SessionUser).map((a) => APPS[a].name);
  const countOf = (r: Role, ids: Perm[]) => ids.filter((p) => draft[r]?.has(p)).length;

  const Switch = ({ r, p }: { r: Role; p: Perm }) => {
    const on = !!draft[r]?.has(p), parentOff = !!PARENT[p] && !draft[r]?.has(PARENT[p]);
    const diff = !!d && canRole(r) && on !== d.roles[r].perms.includes(p);
    const why = r === "Global Admin" ? "ผู้บริหารองค์กรได้ทุกสิทธิ์เสมอ" : !canRole(r) ? (anyEdit ? "ตำแหน่งนี้แก้ได้เฉพาะผู้บริหารองค์กร" : "แก้ได้เฉพาะผู้บริหารและผู้จัดการสาขา")
      : parentOff ? "เปิดเมนูด้านบนก่อน" : !on && !mine(p) ? "บัญชีของคุณไม่มีสิทธิ์นี้ จึงเปิดให้ตำแหน่งอื่นไม่ได้" : undefined;
    return (
      <div className={`perm-row ${SUB_IDS.has(p) ? "is-sub" : ""} ${parentOff ? "is-dis" : ""} ${on ? "is-on" : "is-off"}`}>
        <span className="perm-t">{LABELS[p]}{HINTS[p] && <small>{HINTS[p]}</small>}</span>
        {diff && <em className="perm-diff">{on ? "เปิดเพิ่ม" : "ปิด"}</em>}
        <button type="button" role="switch" aria-checked={on} aria-label={`${ROLE_INFO[r].th} · ${LABELS[p]}`} className="perm-sw"
          disabled={!!why || busy} onClick={() => toggle(r, p)} title={why}><i aria-hidden /></button>
      </div>
    );
  };
  const Cell = ({ r, p }: { r: Role; p: Perm }) => {
    const on = !!draft[r]?.has(p), parentOff = !!PARENT[p] && !draft[r]?.has(PARENT[p]);
    const diff = !!d && canRole(r) && on !== d.roles[r].perms.includes(p);
    const dis = !canRole(r) || parentOff || (!on && !mine(p)) || busy;
    return (
      <td className={`rp-c ${diff ? "is-diff" : ""} ${r === "Global Admin" ? "is-lock" : ""}`}>
        <button type="button" role="checkbox" aria-checked={on} disabled={dis} onClick={() => toggle(r, p)} aria-label={`${ROLE_INFO[r].th} · ${LABELS[p]}`}>{on ? "✓" : ""}</button>
      </td>
    );
  };

  const x = d?.roles[sel];
  const apps = d ? appsOf(sel) : [];
  const canReset = !!d && !!x && canRole(sel) && (d.branch ? x.level === "branch" : x.level === "all");
  return (
    <Section title="สิทธิ์ตามตำแหน่ง"
      sub={!d ? undefined : anyEdit ? `ตั้งว่าแต่ละตำแหน่งเห็นเมนูอะไรและทำอะไรได้ · มีผล${where} ทุกคนในตำแหน่ง ยกเว้นคนที่ตั้งสิทธิ์รายคนไว้` : "ดูว่าแต่ละตำแหน่งเห็นเมนูอะไรและทำอะไรได้ · แก้ได้เฉพาะผู้บริหารและผู้จัดการสาขา"}
      actions={d ? <div className="rp-mode" role="group" aria-label="มุมมอง">
        <button type="button" aria-pressed={!compare} onClick={() => setCompare(false)}>ทีละตำแหน่ง</button>
        <button type="button" aria-pressed={compare} onClick={() => setCompare(true)}>เทียบทุกตำแหน่ง</button>
      </div> : undefined}>
      {err && <p className="text-sm text-red-700">{err}</p>}
      {!d && !err && <p className="text-sm text-gold-600">กำลังโหลด…</p>}
      {d && <div className="rp3">
        <div className="rp3-tabs" role="tablist" aria-label="ตำแหน่ง">
          {COLS.map((r) => { const y = d.roles[r]; return (
            <button key={r} type="button" role="tab" aria-selected={!compare && sel === r} className={changed.includes(r) ? "is-diff" : ""} onClick={() => { setSel(r); setCompare(false); }}>
              <span className="rp3-name">{ROLE_INFO[r].th}{changed.includes(r) && <i className="rp2-dot" title="แก้แล้วยังไม่บันทึก" />}</span>
              <small>{y.n} คน</small><small className={y.level !== "code" && r !== "Global Admin" ? "is-own" : ""}>{levelText(y, r)}{!canRole(r) && r !== "Global Admin" ? " · ดูอย่างเดียว" : ""}</small>
            </button>); })}
        </div>

        {!compare && x && <>
          <div className="rp2-head">
            <div className="rp2-who">
              <h3>{ROLE_INFO[sel].th} <span>เห็นอะไรบ้าง</span></h3>
              <p>{x.n} คน{x.own ? ` · ${x.own} คนตั้งสิทธิ์รายคนไว้ (ไม่เปลี่ยนตาม)` : ""} · นับ{d.scope}</p>
              <div className="rp2-tag">
                <em className={`rp-tag ${x.level === "branch" || (x.level === "all" && !d.branch) ? "is-own" : ""}`}>{levelText(x, sel)}{x.by && x.level !== "code" ? ` · ${x.by} ${x.at ?? ""}` : ""}</em>
                {canReset && <button type="button" className="rp2-reset" onClick={() => reset(sel)} disabled={busy}>{d.branch ? "กลับไปใช้ค่าทุกสาขา" : "คืนค่าเริ่มต้นระบบ"}</button>}
                {!canRole(sel) && sel !== "Global Admin" && <em className="rp-tag">ดูได้อย่างเดียว</em>}
              </div>
            </div>
            <div className="rp2-sum">
              <span><small>แอปที่เข้าได้</small><b className="rp2-apps">{apps.length ? apps.map((a) => <i key={a}>{a}</i>) : "ไม่มี"}</b></span>
              <span><small>เมนู</small><b>{countOf(sel, MENU_IDS)}</b></span>
              <span><small>สิทธิ์การทำงาน</small><b>{countOf(sel, ACT_IDS)}</b></span>
            </div>
          </div>
          <div className="rp3-grid">
            {GROUPS.map((g) => { const rows = rowsOf(g); if (!rows.length) return null; const n = rows.filter((p) => draft[sel]?.has(p)).length; return (
              <section key={g.title} className="perm-box">
                <h4>{g.title.replace(/^เมนู/, "")} <span className="rp2-n">{n}/{rows.length}</span></h4>
                <div>{rows.map((p) => <Switch key={p} r={sel} p={p} />)}</div>
              </section>); })}
          </div>
        </>}

        {compare && <div className="rp-wrap">
          <table className="rp">
            <thead><tr>
              <th className="rp-l">เมนู / สิทธิ์</th>
              {COLS.map((r) => <th key={r} className={`rp-h ${changed.includes(r) ? "is-diff" : ""}`}><button type="button" className="rp-hbtn" onClick={() => { setSel(r); setCompare(false); }} title="เปิดดูตำแหน่งนี้"><b>{ROLE_INFO[r].th}</b><small>{d.roles[r].n} คน</small></button></th>)}
            </tr></thead>
            <tbody>
              {GROUPS.map((g) => [
                <tr key={g.title} className="rp-g"><th colSpan={COLS.length + 1}>{g.title}</th></tr>,
                ...rowsOf(g).map((p) => (
                  <tr key={p} className={SUB_IDS.has(p) ? "is-sub" : ""}>
                    <th className="rp-l" scope="row"><span>{LABELS[p]}</span></th>
                    {COLS.map((r) => <Cell key={r} r={r} p={p} />)}
                  </tr>)),
              ])}
            </tbody>
          </table>
        </div>}

        {anyEdit && changed.length > 0 && (
          <div className="rp-bar" role="status">
            <span>แก้ <b>{changed.map((r) => ROLE_INFO[r].th).join(", ")}</b> ({where}) · มีผลกับ <b>{people}</b> คน</span>
            <button type="button" className="btn-soft" disabled={busy} onClick={() => take(d)}>ยกเลิก</button>
            <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
          </div>
        )}
      </div>}
    </Section>
  );
}
