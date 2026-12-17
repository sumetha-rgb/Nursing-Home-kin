"use client";
import { useEffect, useRef } from "react";
import { isIdle, WAKE_EVENT } from "./store";

/**
 * ดึงข้อมูลใหม่เป็นระยะ (หน้าที่โหลดข้อมูลเองนอกชุดข้อมูลหลัก) · ปรับรอบแรก 17 ธ.ค. 2569
 *  - ดึงตามรอบเฉพาะตอนหน้าต่างเปิดอยู่และมีคนใช้เครื่อง (ไม่แตะเครื่อง 5 นาที = หยุด · lib/store isIdle)
 *  - กลับมาที่หน้าต่าง / เปิดแอปจากพื้นหลัง / แตะเครื่องหลังหยุดไป = ดึงทันที แต่ข้ามถ้าเพิ่งดึงไม่ถึง 30 วินาที
 *    (สลับหน้าต่างถี่ ๆ ไม่ยิงคำขอซ้ำทุกส่วนพร้อมกัน)
 *  เรียกฟังก์ชันล่าสุดเสมอ ไม่ต้องห่อ useCallback
 */
const AGAIN_MS = 30_000;

function poll(fn: { current: () => void }, ms: number, now: boolean) {
  let last = 0;
  const run = () => { last = Date.now(); fn.current(); };
  if (now) run(); else last = Date.now();
  const t = setInterval(() => { if (document.visibilityState === "visible" && !isIdle()) run(); }, ms);
  const again = () => { if (document.visibilityState === "visible" && Date.now() - last >= AGAIN_MS) run(); };
  window.addEventListener("focus", again);
  document.addEventListener("visibilitychange", again);
  window.addEventListener(WAKE_EVENT, again);
  return () => {
    clearInterval(t);
    window.removeEventListener("focus", again);
    document.removeEventListener("visibilitychange", again);
    window.removeEventListener(WAKE_EVENT, again);
  };
}

/** ดึงตามรอบ (ไม่ดึงตอนเริ่ม · หน้าที่โหลดครั้งแรกเอง) */
export function useAutoRefresh(load: () => void, ms = 60_000) {
  const fn = useRef(load);
  fn.current = load;
  useEffect(() => poll(fn, ms, false), [ms]);
}

/** ดึงทันที + ดึงตามรอบ · deps เปลี่ยน = เริ่มใหม่ (ดึงทันทีอีกครั้ง) */
export function usePoll(load: () => void, ms: number, deps: unknown[] = []) {
  const fn = useRef(load);
  fn.current = load;
  useEffect(() => poll(fn, ms, true), [ms, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * GET ที่หลายส่วนของหน้าเรียก url เดียวกันพร้อม ๆ กัน: ระหว่างคำขอแรกยังไม่ได้คำตอบ ส่วนอื่นรอคำตอบเดียวกัน
 *  เช่น roster?op=today จากหัวแอปและหน้าเช็คชื่อ · care?op=residents จากหลายแท็บ
 *  ได้คำตอบแล้ว = เรียกครั้งถัดไปดึงใหม่เสมอ (บันทึกแล้วดึงใหม่ได้ข้อมูลล่าสุด)
 */
const inflight = new Map<string, Promise<unknown>>();
export function sharedGet<T>(url: string, get: () => Promise<T>): Promise<T> {
  const hit = inflight.get(url);
  if (hit) return hit as Promise<T>;
  const p = get();
  inflight.set(url, p);
  const done = () => { if (inflight.get(url) === p) inflight.delete(url); };
  p.then(done, done);
  return p;
}
