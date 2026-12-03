"use client";
import { useState } from "react";
import Icon from "./Icon";
import { usePwa } from "./Pwa";
import { Modal } from "./ui";

/** วิธีติดตั้งผ่านเมนูของเบราว์เซอร์ (ใช้เมื่อเบราว์เซอร์ยังไม่ให้ติดตั้งจากปุ่ม) */
const steps = (name: string): string[] => {
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return ["เปิดหน้านี้ใน Safari", "กดปุ่มแชร์ แล้วเลือก เพิ่มไปยังหน้าจอโฮม", `กด เพิ่ม แล้วเปิด ${name} จากไอคอน`];
  if (/android/i.test(ua)) return ["กดเมนู ⋮ มุมขวาบนของ Chrome", "เลือก เพิ่มลงในหน้าจอหลัก หรือ ติดตั้งแอป", `กด ติดตั้ง แล้วเปิด ${name} จากไอคอน`];
  if (/edg\//i.test(ua)) return ["กดเมนู ⋯ มุมขวาบนของ Edge", "เลือก แอป › ติดตั้งไซต์นี้เป็นแอป", "กด ติดตั้ง แล้วเลือกปักหมุดที่แถบงาน"];
  if (/chrome\//i.test(ua)) return ["กดเมนู ⋮ มุมขวาบนของ Chrome", "เลือก แคสต์ บันทึก และแชร์ › ติดตั้งหน้าเว็บเป็นแอป", "กด ติดตั้ง"];
  return ["คัดลอกที่อยู่เว็บนี้ไปเปิดใน Edge หรือ Chrome", "เข้าสู่ระบบ แล้วกดปุ่มนี้อีกครั้ง"];
};

/**
 * ปุ่ม "ติดตั้งบนเครื่องนี้" (เมนูซ้ายของ KIN Care และ KIN Account) · เปิดจากแอปที่ติดตั้งแล้ว = ไม่แสดง
 *  เบราว์เซอร์พร้อม = ขึ้นกล่องติดตั้งทันที · ไม่พร้อม (เช่น เคยติดตั้งแล้ว หรือเพิ่งกดยกเลิก) = บอกวิธีผ่านเมนู
 */
export default function InstallButton({ name, className }: { name: string; className: string }) {
  const pwa = usePwa();
  const [help, setHelp] = useState<string[] | null>(null);
  if (pwa.installed) return null;
  return (
    <>
      <button type="button" className={className} data-tip="ติดตั้งบนเครื่องนี้" aria-label={`ติดตั้ง ${name} บนเครื่องนี้`} title={`ติดตั้ง ${name} เป็นแอปบนเครื่องนี้`}
        onClick={() => { if (pwa.canInstall) pwa.install().catch(() => setHelp(steps(name))); else setHelp(steps(name)); }}>
        <Icon name="download" className="h-4 w-4 shrink-0" /><span>ติดตั้งบนเครื่องนี้</span>
      </button>
      <Modal open={!!help} title={`ติดตั้ง ${name} บนเครื่องนี้`} onClose={() => setHelp(null)} footer={<button type="button" className="btn-primary" onClick={() => setHelp(null)}>เข้าใจแล้ว</button>}>
        <ol className="install-steps">{help?.map((x) => <li key={x}>{x}</li>)}</ol>
        <p className="install-note">ถ้าเคยติดตั้งแล้ว เปิด {name} จากไอคอนบนเครื่องได้เลย · ถ้าเพิ่งกดยกเลิก โหลดหน้านี้ใหม่แล้วกดปุ่มอีกครั้ง</p>
      </Modal>
    </>
  );
}
