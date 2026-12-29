"use client";
import { useEffect, useState } from "react";
import { Field, SaveButton } from "@/components/ui";
import { useApp } from "@/lib/app";
import { call, clinic, type Procedure } from "@/lib/clinic";
import { rateText, type PriceItem } from "@/lib/priceList";
import { money } from "@/lib/billing";

type Draft = { name: string; qty: string; price: string; code: string; unit: string };
const blank: Draft = { name: "", qty: "1", price: "", code: "", unit: "ครั้ง" };
const amount = (qty: number, price: number) => qty * Math.round(price * 100) / 100;

export default function ResidentProcedures({ residentId, branch, canAdd }: {
  residentId: string; branch: string | null; canAdd: boolean;
}) {
  const { toast } = useApp();
  const [items, setItems] = useState<Procedure[] | null>(null);
  const [rates, setRates] = useState<PriceItem[] | null>(null);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    setError("");
    call<{ items: Procedure[] }>(`/api/clinic?op=procedures&resident=${encodeURIComponent(residentId)}`)
      .then(d => { if (live) setItems(d.items); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [residentId, version]);
  useEffect(() => {
    if (!canAdd) return;
    let live = true;
    call<{ items: PriceItem[] }>(`/api/prices?branch=${encodeURIComponent(branch ?? "")}`)
      .then(d => { if (live) setRates(d.items.filter(x => x.cat === "NS" && x.active !== false)); })
      .catch(() => { if (live) setRates([]); });
    return () => { live = false; };
  }, [branch, canAdd]);
  const matches = rates?.filter(x => `${x.code} ${x.name} ${x.sub}`.toLowerCase().includes(query.trim().toLowerCase()));
  const qty = Number(draft?.qty), price = Number(draft?.price);
  const valid = draft && draft.name.trim() && Number.isSafeInteger(qty) && qty > 0 &&
    /^\d+(?:\.\d{1,2})?$/.test(draft.price) && Number.isSafeInteger(qty * Math.round(price * 100));
  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await clinic({ op: "procedure_add", residentId, ...draft, qty, price });
      setDraft(null); setQuery(""); setVersion(v => v + 1);
      toast("บันทึกหัตถการแล้ว");
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };
  return <div className="space-y-4">
    {canAdd && <section className="profile-box space-y-3">
      {!draft ? <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="!mb-0">งานพยาบาล{rates && ` · ${rates.length} รายการ`}</h4>
          <button type="button" className="btn-soft" onClick={() => setDraft(blank)}>+ เพิ่มรายการเอง</button>
        </div>
        <Field label="ค้นหาหัตถการ"><input type="search" placeholder="ชื่อ รหัส หรือหมวดย่อย" value={query} onChange={e => setQuery(e.target.value)} /></Field>
        <ul className="max-h-72 divide-y divide-cream-200 overflow-y-auto">
          {matches?.map(x => <li key={x.code} className="py-3">
            <p className="text-sm font-medium text-gold-900"><span className="mr-2 text-xs text-gold-600">{x.code}</span>{x.name}</p>
            <div className="mt-2 flex flex-wrap gap-2">{x.rates.map((r,i) =>
              <button type="button" key={i} className="btn-soft !px-3 !py-2 text-sm"
                onClick={() => setDraft({ ...blank, name: x.name, code: x.code, unit: r.label ? `${r.unit} (${r.label})` : r.unit, price: String(r.price) })}>
                + {rateText(r)}
              </button>)}</div>
          </li>)}
          {!matches?.length && <li className="py-3 text-sm text-gold-600">{!rates ? "กำลังโหลดใบราคา…" : rates.length ? "ไม่พบรายการที่ค้นหา" : "ไม่มีข้อมูลใบราคางานพยาบาล กรุณาเพิ่มรายการเอง"}</li>}
        </ul>
      </> : <>
        <h4>{draft.code || "เพิ่มรายการเอง"}</h4>
        <fieldset className="min-w-0 space-y-3" disabled={busy}>
          <Field label="ชื่อหัตถการ" required><input autoFocus={!draft.code} maxLength={250} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value, code: "" })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`จำนวน (${draft.unit})`} required><input type="number" min="1" step="1" inputMode="numeric" value={draft.qty} onChange={e => setDraft({ ...draft, qty: e.target.value })} /></Field>
            <Field label="ราคาต่อหน่วย (บาท)" required><input type="number" min="0" step="0.01" inputMode="decimal" value={draft.price} onChange={e => setDraft({ ...draft, price: e.target.value })} /></Field>
          </div>
          <p className="text-sm text-gold-700" aria-live="polite">{valid ? `รวม ${money(amount(qty, price))} บาท` : "กรอกชื่อ จำนวนเต็มอย่างน้อย 1 และราคาตั้งแต่ 0 บาท (ทศนิยมไม่เกิน 2 ตำแหน่ง)"}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-soft" onClick={() => setDraft(null)}>ยกเลิก</button>
            <SaveButton disabled={!valid} state={busy ? "busy" : null} onClick={save}>บันทึกหัตถการ</SaveButton>
          </div>
        </fieldset>
      </>}
    </section>}
    <section className="profile-box">
      <h4>ประวัติหัตถการ</h4>
      <p className="text-xs text-gold-600">บันทึกในประวัติผู้รับบริการเท่านั้น ยังไม่รวมในใบแจ้งหนี้อัตโนมัติ</p>
      {error ? <p role="alert">{error} <button className="btn-soft" onClick={() => setVersion(v => v + 1)}>ลองใหม่</button></p>
        : !items?.length ? <p className="mt-4 text-sm text-gold-600">{items ? "ยังไม่มีบันทึกหัตถการ" : "กำลังโหลด…"}</p>
        : <ul className="divide-y divide-cream-200">{items.map(({ id, name, at, author, data }) =>
          <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div className="min-w-0 break-words"><b>{data.code} {name}</b><p className="text-xs text-gold-600">{at} · {author}</p></div>
            <div>{data.qty} {data.unit} × {money(data.price)} = <b>{money(amount(data.qty, data.price))} บาท</b></div>
          </li>)}</ul>}
    </section>
  </div>;
}
