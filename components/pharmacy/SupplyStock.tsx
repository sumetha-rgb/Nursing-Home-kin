"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Icon from "../Icon";
import { useApp } from "@/lib/app";
import { useSession } from "@/lib/session";
import { can } from "@/lib/perms";
import { useBranchNames } from "@/lib/branches";
import { money } from "@/lib/billing";
import { useAutoRefresh } from "@/lib/autoRefresh";
import { DataTable, Field, Modal, PageHeader, Section, Select, StatFilter } from "../ui";
import { QtyInput, QuickAdd, UnitPick } from "../SupplyBits";

/**
 * คลังเวชภัณฑ์ของสาขา (ผ้าอ้อม ถุงมือ สายให้อาหาร ฯลฯ)
 *  เพิ่มรายการ ตั้งราคา เติมสต็อก = ผู้มีสิทธิ์ "ผู้รับบริการ" (หัวหน้าพยาบาล ผู้จัดการ)
 *  เบิกให้ผู้ป่วยยังทำที่ประวัติผู้รับบริการ แท็บเวชภัณฑ์ · ยอดเบิกขึ้นเป็น "ยังไม่เรียกเก็บ" ที่หน้าใบแจ้งหนี้และใบเสร็จ
 */
type Item = { id: string; branch_name: string; name: string; unit: string; price: number; stock: number };
type Form = { id?: string; branch: string; name: string; unit: string; price: string; stock: string; add: string };

const LOW = 5;
const newSupply = (branch: string): Form => ({ branch, name: "", unit: "ชิ้น", price: "", stock: "", add: "" });
const UNITS = ["ชิ้น", "ห่อ", "แพ็ก", "กล่อง", "ขวด", "คู่"];

export default function SupplyStock() {
  const { toast } = useApp();
  const { user } = useSession();
  const manage = can(user, "residents");
  const branchNames = useBranchNames();
  const [branch, setBranch] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch("/api/clinic?op=supplies", { cache: "no-store" })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "โหลดคลังเวชภัณฑ์ไม่สำเร็จ"); setItems(d.items); setErr(""); })
      .catch((e) => setErr((e as Error).message));
  }, []);
  useEffect(load, [load]);
  useAutoRefresh(load);

  const multi = branchNames.length > 1;
  const defaultBranch = branch || (multi ? "" : branchNames[0] ?? "");
  useEffect(() => {
    if (!manage || !branchNames.length) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("page") !== "supplies" || url.searchParams.get("open") !== "add") return;
    setForm(newSupply(defaultBranch));
    url.searchParams.delete("open");
    window.history.replaceState(window.history.state, "", url);
  }, [manage, branchNames.length, defaultBranch]);
  const shown = useMemo(() => (items ?? []).filter((x) => !branch || x.branch_name === branch), [items, branch]);
  /** ตัวกรอง: "" ทั้งหมด · low เหลือน้อย · out หมดแล้ว */
  const [sf, setSf] = useState("");
  const list = shown.filter((x) => !sf || (sf === "low" ? x.stock > 0 && x.stock <= LOW : x.stock <= 0));

  /** หน้าต่างเติมสต็อก: รายการเดิม · จำนวนคงเหลือ (แก้ได้ในส่วน "นับแล้วไม่ตรง") · รับเข้า · หลังบันทึก */
  const orig = form?.id ? items?.find((x) => x.id === form.id) : undefined;
  const [fixOpen, setFixOpen] = useState(false);
  useEffect(() => { if (!form) setFixOpen(false); }, [form]);
  const now = Math.floor(Number(form?.stock) || 0), add = Math.floor(Number(form?.add) || 0), after = now + add;

  const save = async () => {
    if (!form || busy) return;
    const name = form.name.trim(), price = Number(form.price), stock = Math.floor(Number(form.stock) || 0) + Math.floor(Number(form.add) || 0);
    if (!name) return toast("กรุณากรอกชื่อเวชภัณฑ์");
    if (!(price >= 0) || form.price === "") return toast("กรุณากรอกราคาต่อหน่วย (ใส่ 0 ถ้าไม่คิดเงิน)");
    if (stock < 0) return toast("จำนวนคงเหลือต้องไม่ติดลบ");
    if (!form.id && multi && !form.branch) return toast("กรุณาเลือกสาขา");
    setBusy(true);
    try {
      const r = await fetch("/api/clinic", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "supply_item", id: form.id, branch: form.branch, name, unit: form.unit.trim() || "ชิ้น", price, stock }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "บันทึกไม่สำเร็จ");
      const added = Math.floor(Number(form.add) || 0);
      toast(form.id ? `บันทึกแล้ว · ${name}${added ? ` · รับเข้า ${added} ${form.unit}` : ""} · คงเหลือ ${stock} ${form.unit}` : `เพิ่มเวชภัณฑ์แล้ว · ${name} · คงเหลือ ${stock} ${form.unit}`);
      setForm(null); load();
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="คลังเวชภัณฑ์" sub="ของใช้ที่คิดเงินผู้ป่วย แยกตามสาขา"
        actions={<>
          {multi && <div className="min-w-44"><Select options={branchNames} placeholder="รวมทุกสาขา" value={branch} onChange={setBranch} /></div>}
          {manage && <button className="btn-primary" onClick={() => setForm(newSupply(defaultBranch))}><Icon name="plus" className="h-4 w-4" /> เพิ่มเวชภัณฑ์</button>}
        </>} />
      {err && <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{err}</p>}
      <Section title={branch ? `คงเหลือของสาขา${branch}` : multi ? "คงเหลือทุกสาขา" : "คงเหลือในคลัง"}>
        <StatFilter label="กรองเวชภัณฑ์" value={sf} onChange={setSf} items={[
          { k: "", t: "ทั้งหมด", n: shown.length, tone: "all" },
          { k: "low", t: "เหลือน้อย", n: shown.filter((x) => x.stock > 0 && x.stock <= LOW).length, tone: "warn" },
          { k: "out", t: "หมดแล้ว", n: shown.filter((x) => x.stock <= 0).length, tone: "bad" },
        ]} />
        <DataTable columns={[...(multi && !branch ? ["สาขา"] : []), "รายการ", "หน่วย", "ราคา/หน่วย (บาท)", "คงเหลือ", "สถานะ"]}
          rows={list.map((x) => [...(multi && !branch ? [x.branch_name] : []), x.name, x.unit, money(x.price), `${x.stock} ${x.unit}`, x.stock <= 0 ? "หมด" : x.stock <= LOW ? "เหลือน้อย" : "ปกติ"])}
          empty={!items ? "กำลังโหลด…" : manage ? "ยังไม่มีเวชภัณฑ์ · กด เพิ่มเวชภัณฑ์ ที่มุมขวาบน" : "ยังไม่มีเวชภัณฑ์ในคลัง · แจ้งหัวหน้าพยาบาลหรือผู้จัดการให้เพิ่มรายการ"}
          actions={manage ? [{ label: "เติมสต็อก / แก้ไข", onClick: (i) => { const x = list[i]; setForm({ id: x.id, branch: x.branch_name, name: x.name, unit: x.unit, price: String(x.price), stock: String(x.stock), add: "" }); } }] : []} />
      </Section>

      <Modal open={!!form} title={form?.id ? `เติมสต็อก · ${orig?.name ?? form.name}` : "เพิ่มเวชภัณฑ์"} onClose={() => setForm(null)}
        footer={<><button className="btn-soft" onClick={() => setForm(null)}>ยกเลิก</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : form?.id && add > 0 ? `บันทึก · รับเข้า ${add} ${form.unit}` : form?.id ? "บันทึก" : "เพิ่มเวชภัณฑ์"}</button></>}>
        {form && <div className={`sp ${form.id && orig ? "is-2col" : ""}`}>
          {form.id && orig ? <div className="sp sp-col">
            {/* คงเหลือตอนนี้ → หลังบันทึก */}
            <div className={`sp-now ${now <= 0 ? "is-out" : now <= LOW ? "is-low" : ""}`}>
              <div className="sp-now-v"><small>คงเหลือตอนนี้</small><b>{now}</b><span>{form.unit}</span>{now <= 0 ? <em>หมด</em> : now <= LOW ? <em>เหลือน้อย</em> : null}</div>
              {after !== now && <><span className="sp-now-arrow" aria-hidden>→</span><div className="sp-now-v is-after"><small>หลังบันทึก</small><b>{after}</b><span>{form.unit}</span></div></>}
            </div>
            <div className="sp-sec">
              <p className="sp-sec-h">รับเข้าเพิ่ม</p>
              <QtyInput label="จำนวนที่รับเข้า" value={form.add} onChange={(v) => setForm({ ...form, add: v })} unit={form.unit} autoFocus />
              <QuickAdd label="เพิ่มจำนวนด่วน" add value={form.add} onChange={(v) => setForm({ ...form, add: v })} steps={[10, 20, 50, 100]} />
            </div>
            <details className="sp-fix" open={fixOpen} onToggle={(e) => setFixOpen((e.target as HTMLDetailsElement).open)}>
              <summary>นับจริงไม่ตรงกับระบบ? แก้จำนวนคงเหลือ</summary>
              <div className="sp-fix-b">
                <Field label={`จำนวนที่นับได้จริง (${form.unit})`}><QtyInput label="จำนวนที่นับได้จริง" value={form.stock} onChange={(v) => setForm({ ...form, stock: v })} /></Field>
                {now !== orig.stock && <p className="sp-diff">ต่างจากในระบบ {now - orig.stock > 0 ? "+" : ""}{now - orig.stock} {form.unit} (ในระบบ {orig.stock})</p>}
              </div>
            </details>
          </div> : <>
            {multi && <Field label="สาขา" required><Select options={branchNames} placeholder="-- เลือกสาขา --" value={form.branch} onChange={(v) => setForm({ ...form, branch: v })} /></Field>}
          </>}
          <div className={form.id ? "sp-sec sp-col-r" : "sp-plain"}>
            {form.id && <p className="sp-sec-h">ข้อมูลรายการ</p>}
            <Field label="ชื่อเวชภัณฑ์" required><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="เช่น ผ้าอ้อมผู้ใหญ่ ไซซ์ L" autoFocus={!form.id} /></Field>
            <Field label="หน่วย"><UnitPick units={UNITS} value={form.unit} onChange={(v) => setForm({ ...form, unit: v })} /></Field>
            <div className="sp-row">
              <Field label="ราคาต่อหน่วย" required><div className="sp-money"><input type="number" min={0} inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="เช่น 25" /><span>บาท / {form.unit || "หน่วย"}</span></div></Field>
              {!form.id && <Field label="จำนวนเริ่มต้น"><QtyInput label="จำนวนเริ่มต้น" value={form.stock} onChange={(v) => setForm({ ...form, stock: v })} unit={form.unit} /></Field>}
            </div>
            {form.price === "0" && <p className="field-hint">ราคา 0 = เบิกให้ผู้ป่วยโดยไม่คิดเงิน</p>}
          </div>
        </div>}
      </Modal>
    </>
  );
}
