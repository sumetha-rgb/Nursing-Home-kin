"use client";
import { useEffect } from "react";

/**
 * ฟอนต์ Sarabun ของเอกสารทางการ / ใบแจ้งหนี้ / รายงานภาษี: โหลดเมื่อเปิดเอกสารครั้งแรก (17 ธ.ค. 2569)
 *  เดิมโหลดใน <head> ทุกหน้า ทำให้หน้าเว็บรอ Google ก่อนแสดงผล · ระหว่างโหลดใช้ Noto Sans Thai แทน
 */
const HREF = "https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap";
export function loadDocFont() {
  if (typeof document === "undefined" || document.querySelector(`link[href="${HREF}"]`)) return;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = HREF;
  document.head.appendChild(l);
}
export const useDocFont = () => useEffect(loadDocFont, []);
