"use client";
import { useEffect, useState } from "react";
import Icon from "./Icon";
import { useSyncStatus } from "@/lib/store";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/**
 * เบราว์เซอร์ส่งสิทธิ์ติดตั้งมาครั้งเดียวตอนโหลดหน้า (มักก่อนเข้าสู่ระบบเสร็จ) จึงเก็บไว้ระดับไฟล์ ให้ปุ่มที่ขึ้นทีหลังใช้ได้
 *  จำไว้ด้วยว่าเป็นของแอปไหน: สลับหน้าโดยไม่โหลดใหม่ ต้องไม่หยิบสิทธิ์ของอีกแอปมาติดตั้ง
 */
const appOf = () => { const p = window.location.pathname; return p.startsWith("/account") ? "account" : /^\/(staff|pharmacy)/.test(p) ? "kinapp" : "console"; };
let held: { e: InstallEvent; app: string } | null = null;
let doneApp = "";
const PWA_EVENT = "kin-pwa";
const tell = () => window.dispatchEvent(new Event(PWA_EVENT));
if (typeof window !== "undefined") {
  // มาก่อนโค้ดนี้โหลด (app/layout รับไว้ให้)
  const early = (window as Window & { __kinInstall?: InstallEvent }).__kinInstall;
  if (early) held = { e: early, app: appOf() };
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); held = { e: e as InstallEvent, app: appOf() }; tell(); });
  window.addEventListener("appinstalled", () => { doneApp = appOf(); held = null; tell(); });
}

/**
 * ติดตั้งเป็นแอปบนเครื่อง (PWA) · KinApp, KIN Care และ KIN Account ใช้ร่วมกัน (แต่ละหน้ามี manifest ของตัวเอง)
 * service worker ลงทะเบียนเฉพาะ production (ตอน npm run dev ไฟล์เปลี่ยนตลอด ถ้า cache ไว้จะได้หน้าเก่า)
 */
export function usePwa() {
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {});
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone);
    const read = () => { setInstalled(standalone || doneApp === appOf()); setPrompt(held?.app === appOf() ? held.e : null); };
    read();
    window.addEventListener(PWA_EVENT, read);
    return () => window.removeEventListener(PWA_EVENT, read);
  }, []);

  const install = async () => {
    if (!prompt) return false;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    held = null; // ใช้ได้ครั้งเดียว · กดยกเลิก = เบราว์เซอร์ส่งมาให้ใหม่เอง หรือใช้เมนูของเบราว์เซอร์
    tell();
    return outcome === "accepted";
  };
  return { canInstall: !!prompt && !installed, iosHint: ios && !installed, installed, install };
}

/** แถบแจ้งสถานะ: ออฟไลน์ / กำลังส่งข้อมูลที่ค้าง */
export function OfflineBar() {
  const { online, pending } = useSyncStatus();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  if (!hydrated || (online && !pending)) return null;
  return (
    <div role="status" className={`flex items-center justify-center gap-2 px-4 py-2 text-center text-xs font-medium ${online ? "bg-amber-50 text-amber-900" : "bg-gold-800 text-white"}`}>
      <Icon name={online ? "refresh" : "alert"} className={`h-4 w-4 shrink-0 ${online ? "animate-spin" : ""}`} />
      {online
        ? `กำลังส่งข้อมูลที่บันทึกไว้ ${pending} รายการ…`
        : pending
          ? `ออฟไลน์ · บันทึกไว้ในเครื่อง ${pending} รายการ จะส่งให้อัตโนมัติเมื่อกลับมาออนไลน์`
          : "ออฟไลน์ · ใช้ข้อมูลล่าสุดในเครื่อง ยังบันทึกงานต่อได้"}
    </div>
  );
}
