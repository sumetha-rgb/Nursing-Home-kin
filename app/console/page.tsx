import type { Metadata } from "next";
import ConsoleApp from "../ConsoleApp";

// หน้าเดียวกับ / · เป็นที่อยู่ของ KIN Care ตอนเปิดจากแอปที่ติดตั้ง
//  แอปที่ครอบทั้งเว็บ (scope "/") ทำให้ Chrome ไม่ยอมติดตั้ง KIN Account เพิ่ม จึงต้องมีที่อยู่ของตัวเอง
export const metadata: Metadata = { manifest: "/kincare.webmanifest" };

export default function Page() {
  return <ConsoleApp />;
}
