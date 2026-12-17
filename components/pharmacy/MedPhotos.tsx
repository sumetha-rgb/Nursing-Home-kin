"use client";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import Icon from "../Icon";
import PhotoPicker from "../PhotoPicker";
import { Modal } from "../ui";
import { useApp } from "@/lib/app";

/** รูปของแอปจัดยา: label = ฉลากยาตอนรับเข้า · pack = ซองยาที่จัดเสร็จ · stock = รูปยาในคลังกลาง (เก็บแยกที่ /api/medphoto) */
export type MedPhotoKind = "label" | "pack" | "stock";
/** ชนิดที่มีรูปเล็กแสดงหน้าชื่อยา */
export type ThumbKind = "label" | "stock";
export type ThumbKey = { kind: ThumbKind; id: string };

/** รูปเล็กสำหรับแสดงหน้าชื่อยา: ตัดกลางเป็นสี่เหลี่ยมจัตุรัส 96 px (~4 KB) · ย่อในเครื่องผู้ใช้ ไม่เสียแรงเซิร์ฟเวอร์ */
export function makeThumb(dataUrl: string, size = 96): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const k = size / Math.min(img.width, img.height), w = img.width * k, h = img.height * k;
        const c = document.createElement("canvas"); c.width = c.height = size;
        c.getContext("2d")!.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(c.toDataURL("image/jpeg", 0.72));
      } catch { resolve(""); }
    };
    img.onerror = () => resolve("");
    img.src = dataUrl;
  });
}

/** รูปเล็กที่โหลดแล้ว (จำไว้ตลอดที่เปิดแอป) · ไม่ดึงซ้ำตอนระบบรีเฟรชข้อมูลทุก 20 วินาที
 *  ค่า: data URL = รูปเล็ก · "" = ยังไม่มีรูป · HAS = มีรูปใหญ่แต่ยังไม่มีรูปเล็ก (รูปเก่า) หรือดึงไม่ได้ชั่วคราว → แตะเปิดดูรูปใหญ่ */
export const HAS = "#";
const thumbs = new Map<string, string>();
const loading = new Set<string>();
const thumbSubs = new Set<() => void>();
const tkey = (k: ThumbKey) => `${k.kind}:${k.id}`;
const notify = () => thumbSubs.forEach((f) => f());
export function putThumb(k: ThumbKey, src: string) { thumbs.set(tkey(k), src); notify(); }

/** บันทึกรูปหลังบันทึกข้อมูลแล้ว · ไม่สำเร็จแจ้งผ่าน onFail (ข้อมูลยายังบันทึกอยู่) · label / stock ส่งรูปเล็กไปด้วย */
export async function saveMedPhoto(kind: MedPhotoKind, id: string | number, photo: string, onFail?: (msg: string) => void): Promise<boolean> {
  if (!photo) return false;
  const thumb = kind === "label" || kind === "stock" ? await makeThumb(photo) : "";
  try {
    const r = await fetch("/api/medphoto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id: String(id), photo, ...(thumb ? { thumb } : {}) }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "บันทึกรูปไม่สำเร็จ");
    if (kind === "label" || kind === "stock") putThumb({ kind, id: String(id) }, thumb);
    return true;
  } catch (e) {
    onFail?.(`บันทึกรูปไม่สำเร็จ · ${(e as Error).message}`);
    return false;
  }
}

/** รูปที่บันทึกก่อนมีรูปเล็ก: ดึงรูปใหญ่มาย่อในเครื่องแล้วแสดงเลย และส่งรูปเล็กกลับไปเก็บ (ครั้งต่อไปโหลดแค่รูปเล็ก) */
function healThumbs(kind: string, ids: string[]) {
  fetch(`/api/medphoto?kind=${kind}&ids=${encodeURIComponent(ids.join(","))}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { photos: {} }))
    .then(async (d: { photos?: Record<string, string> }) => {
      for (const id of ids) {
        const big = d.photos?.[id]; if (!big) continue;
        const thumb = await makeThumb(big); if (!thumb) continue;
        thumbs.set(`${kind}:${id}`, thumb); notify();
        fetch("/api/medphoto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id, thumbOnly: true, thumb }) }).catch(() => {});
      }
    }).catch(() => {});
}

/** รูปเล็กของยาหลายตัว: ดึงเฉพาะที่ยังไม่เคยโหลด (และไม่ได้กำลังโหลดอยู่) ทีละไม่เกิน 50
 *  คืนฟังก์ชันอ่าน: undefined = กำลังโหลด · "" = ยังไม่มีรูป · HAS = มีรูปใหญ่ (ไม่มีรูปเล็ก) · อื่น ๆ = รูปเล็ก
 *  แจ้งทุกหน้าที่ใช้อยู่เมื่อโหลดเสร็จเสมอ (เดิมเช็ก live ทำให้บางครั้งไม่วาดใหม่ ช่องรูปค้างว่าง · 17 ธ.ค. 2569) */
export function useMedThumbs(keys: ThumbKey[]) {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); thumbSubs.add(f); return () => { thumbSubs.delete(f); }; }, []);
  const want = Array.from(new Set(keys.map(tkey))).sort().join(",");
  useEffect(() => {
    const miss = want ? want.split(",").filter((k) => !thumbs.has(k) && !loading.has(k)) : [];
    if (!miss.length) return;
    miss.forEach((k) => loading.add(k));
    const byKind = new Map<string, string[]>();
    for (const k of miss) { const i = k.indexOf(":"); const kind = k.slice(0, i); byKind.set(kind, [...(byKind.get(kind) ?? []), k.slice(i + 1)]); }
    for (const [kind, ids] of byKind) for (let i = 0; i < ids.length; i += 50) {
      const part = ids.slice(i, i + 50);
      fetch(`/api/medphoto?kind=${kind}_s&ids=${encodeURIComponent(part.join(","))}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d: { photos?: Record<string, string>; full?: string[] }) => {
          for (const id of part) thumbs.set(`${kind}:${id}`, d.photos?.[id] || (d.full?.includes(id) ? HAS : ""));
          if (d.full?.length) healThumbs(kind, d.full);
        })
        // ดึงไม่ได้ (เน็ตหลุด) = แสดงเป็นแตะดูรูปใหญ่ไปก่อน ไม่จำ · ลองใหม่เมื่อรายการยาเปลี่ยนหรือเปิดหน้าใหม่
        .catch(() => { for (const id of part) thumbs.set(`${kind}:${id}`, HAS); setTimeout(() => part.forEach((id) => { if (thumbs.get(`${kind}:${id}`) === HAS) thumbs.delete(`${kind}:${id}`); }), 60_000); })
        .finally(() => { part.forEach((id) => loading.delete(`${kind}:${id}`)); notify(); });
    }
  }, [want]);
  return (k: ThumbKey | null) => (k ? thumbs.get(tkey(k)) : "");
}

/** รูปยาเล็กหน้าชื่อยา · undefined = กำลังโหลด · รูป = แตะดูรูปใหญ่ · HAS = แตะดูรูปใหญ่ · "" = ยังไม่มีรูป แตะเพื่อเพิ่ม */
export function MedThumb({ src, name, onOpen }: { src: string | undefined; name: string; onOpen?: () => void }) {
  const box = "relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg border";
  const stop = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); onOpen?.(); };
  if (src === undefined) return <span className={`${box} animate-pulse border-cream-200 bg-cream-100`} aria-hidden="true" />;
  // eslint-disable-next-line @next/next/no-img-element
  if (src && src !== HAS) return <button type="button" className={`${box} border-cream-300 bg-cream-50`} onClick={stop} aria-label={`ดูรูปยา ${name}`}><img src={src} alt="" className="h-full w-full object-cover" /></button>;
  if (src === HAS) return <button type="button" className={`${box} border-cream-300 bg-cream-50 text-gold-500`} onClick={stop} aria-label={`ดูรูปยา ${name}`} disabled={!onOpen}><Icon name="pill" className="h-4 w-4" /></button>;
  return <button type="button" className={`${box} border-dashed border-amber-400 bg-amber-50 text-amber-700`} onClick={stop} aria-label={`เพิ่มรูปยา ${name}`} disabled={!onOpen}><Icon name="camera" className="h-4 w-4" /></button>;
}


/** เพิ่ม/เปลี่ยนรูปยาในคลังกลาง (รูปเดียวใช้ทุกสาขา ทุกคนที่เบิกยานี้) */
export function StockPhotoModal({ drug, replace = false, onClose, toast }: { drug: { id: string; name: string } | null; replace?: boolean; onClose: () => void; toast: (msg: string) => void }) {
  const [photo, setPhoto] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPhoto(""); }, [drug?.id]);
  const save = async () => {
    if (!drug || !photo || busy) return;
    setBusy(true);
    const ok = await saveMedPhoto("stock", drug.id, photo, toast);
    setBusy(false);
    if (ok) { toast(`${replace ? "เปลี่ยน" : "เพิ่ม"}รูปยาในคลังแล้ว · ${drug.name}`); onClose(); }
  };
  return (
    <Modal open={!!drug} title={drug ? `${replace ? "เปลี่ยน" : "เพิ่ม"}รูปยาในคลัง · ${drug.name}` : ""} onClose={onClose}
      footer={<><button className="btn-soft" onClick={onClose}>ยกเลิก</button><button className="btn-primary" disabled={!photo || busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกรูป"}</button></>}>
      {replace && drug && thumbs.get(`stock:${drug.id}`) && thumbs.get(`stock:${drug.id}`) !== HAS && <div className="mb-3 flex items-center gap-3 rounded-xl bg-cream-50 p-2.5 text-sm text-gold-700">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumbs.get(`stock:${drug.id}`)} alt="" className="h-14 w-14 rounded-lg border border-cream-300 object-cover" /><span>รูปปัจจุบัน · ถ่ายรูปใหม่ด้านล่างเพื่อเปลี่ยน</span></div>}
      <PhotoPicker value={photo} onChange={setPhoto} label="ถ่ายรูปกล่องหรือแผงยา" hint="ถ่ายให้เห็นชื่อยาและเม็ดยาชัด ๆ · รูปนี้ใช้กับทุกสาขาและผู้ป่วยทุกคนที่เบิกยานี้จากคลังกลาง" />
    </Modal>
  );
}

export type PhotoItem = { kind: MedPhotoKind; id: string | number; title: string };

/** หน้าต่างดูรูป: โหลดเฉพาะตอนเปิด (รูปไม่ติดไปกับข้อมูลที่รีเฟรชอัตโนมัติ)
 *  ฉลากยา / รูปยาในคลังที่ยังไม่มีรูป: กดข้อความ "ยังไม่มีรูป · กดเพิ่มรูป" แล้วถ่ายรูปใส่ได้ในหน้าต่างนี้เลย (17 ธ.ค. 2569) */
export function MedPhotoModal({ open, title, items, onClose, extra }: { open: boolean; title: string; items: PhotoItem[]; onClose: () => void; extra?: ReactNode }) {
  const { toast } = useApp();
  const [photos, setPhotos] = useState<Record<string, string> | null>(null);
  const [adding, setAdding] = useState<{ key: string; photo: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = items.map((x) => `${x.kind}:${x.id}`).join(",");
  const addPhoto = async (x: PhotoItem) => {
    if (!adding?.photo || busy) return;
    setBusy(true);
    const ok = await saveMedPhoto(x.kind, x.id, adding.photo, toast);
    setBusy(false);
    if (!ok) return;
    setPhotos((p) => ({ ...(p ?? {}), [adding.key]: adding.photo }));
    setAdding(null);
    toast(`เพิ่มรูปแล้ว · ${x.title}`);
  };
  useEffect(() => {
    if (!open) return;
    setPhotos(null); setAdding(null);
    const kinds = Array.from(new Set(items.map((x) => x.kind)));
    Promise.all(kinds.map((k) => fetch(`/api/medphoto?kind=${k}&ids=${encodeURIComponent(items.filter((x) => x.kind === k).map((x) => String(x.id)).join(","))}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { photos: {} }))
      .then((d: { photos: Record<string, string> }) => Object.fromEntries(Object.entries(d.photos ?? {}).map(([id, p]) => [`${k}:${id}`, p])))))
      .then((all) => setPhotos(Object.assign({}, ...all)))
      .catch(() => setPhotos({}));
  }, [open, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} wide title={title} onClose={onClose} footer={<>{extra}<button className="btn-primary" onClick={onClose}>ปิด</button></>}>
      {photos === null ? <p className="py-6 text-center text-sm text-gold-500">กำลังโหลดรูป…</p> : (
        <div className={items.length > 1 ? "grid gap-4 sm:grid-cols-2" : ""}>{items.map((x) => {
          const k = `${x.kind}:${x.id}`, src = photos[k], canAdd = x.kind === "label" || x.kind === "stock";
          return (
            <figure key={`${x.kind}:${x.id}`} className="min-w-0">
              {items.length > 1 && <figcaption className="mb-2 truncate text-sm font-medium text-gold-800">{x.title}</figcaption>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {src ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={x.title} className="w-full rounded-xl border border-cream-300" /></a>
                : adding?.key === k ? <div className="space-y-3">
                  <PhotoPicker value={adding.photo} onChange={(u) => setAdding({ key: k, photo: u })} label={x.kind === "stock" ? "ถ่ายรูปกล่องหรือแผงยา" : "ถ่ายรูปกล่องหรือฉลากยา"}
                    hint={x.kind === "stock" ? "รูปนี้ใช้กับทุกสาขาและผู้ป่วยทุกคนที่เบิกยานี้จากคลังกลาง" : "ถ่ายกล่องหรือฉลากยาของผู้ป่วยคนนี้ ให้เห็นชื่อยาชัด ๆ"} />
                  <div className="flex justify-end gap-2"><button type="button" className="btn-soft" onClick={() => setAdding(null)}>ยกเลิก</button>
                    <button type="button" className="btn-primary" disabled={!adding.photo || busy} onClick={() => addPhoto(x)}>{busy ? "กำลังบันทึก…" : "บันทึกรูป"}</button></div>
                </div>
                : canAdd ? <button type="button" className="flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50 px-4 py-7 text-sm font-medium text-amber-800 hover:bg-amber-100" onClick={() => setAdding({ key: k, photo: "" })}>
                  <Icon name="camera" className="h-6 w-6" />{x.kind === "stock" ? "ยังไม่มีรูปยานี้ในคลังกลาง · กดเพิ่มรูป" : "ยังไม่มีรูปฉลากยา · กดเพิ่มรูป"}</button>
                : <p className="rounded-xl bg-cream-50 px-4 py-8 text-center text-sm text-gold-500">ไม่มีรูป (บันทึกก่อนระบบเริ่มเก็บรูป)</p>}
            </figure>
          );
        })}</div>
      )}
    </Modal>
  );
}
