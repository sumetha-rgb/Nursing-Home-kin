import type { Exam } from "./physioExam";

export type PhysioForm = {
  photos: string[]; vit: Record<string, string>; exam: Exam;
  cc: string; pe: string; dx: string; ix: string; goal: string; plan: string;
  showVit: boolean; showTx: boolean; minutes: string; date: string; time: string;
};

// เก็บในแท็บนี้เท่านั้น ไม่เขียนรูปหรือข้อมูลผู้รับบริการทั้งเคสลงที่เก็บร่าง
const prefix = "kin.physio.draft.v1:";
const lifetime = 2 * 60 * 60 * 1000;
type Draft = { at: number; fields: Omit<PhysioForm, "photos">; full: boolean; photoCount: number };

export function clearPhysioDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key);
  } catch { /* เบราว์เซอร์ปิดที่เก็บข้อมูล */ }
}

export function readPhysioDraft(id: string) {
  let draft: Draft | undefined;
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (!key.startsWith(prefix)) continue;
      let d: Draft | null = null;
      try { d = JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { /* ลบร่างที่อ่านไม่ได้ */ }
      if (!d?.fields?.exam || !d.fields.vit || !(d.at > Date.now() - lifetime)
        || ![d.fields.cc, d.fields.pe, d.fields.dx, d.fields.ix, d.fields.goal, d.fields.plan, d.fields.minutes].every((v) => typeof v === "string")) {
        sessionStorage.removeItem(key);
      } else if (key === prefix + id) draft = d;
    }
  } catch { /* ใช้ฟอร์มต่อได้แม้ไม่มีที่เก็บร่าง */ }
  return draft;
}

export function writePhysioDraft(id: string, form: PhysioForm, full: boolean) {
  const { photos, ...fields } = form;
  try {
    const draft: Draft = { at: Date.now(), fields, full, photoCount: photos.length };
    sessionStorage.setItem(prefix + id, JSON.stringify(draft));
    return true;
  } catch { return false; }
}

export function removePhysioDraft(id: string) {
  try { sessionStorage.removeItem(prefix + id); } catch { /* ไม่มีที่เก็บร่าง */ }
}
