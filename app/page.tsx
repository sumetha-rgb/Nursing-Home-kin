import type { Metadata } from "next";
import ConsoleApp from "./ConsoleApp";

// ติดตั้งเป็นแอปบนเครื่องได้ (PWA) · ใส่เฉพาะหน้านี้ ไม่ใส่ที่ layout เพราะหน้าของครอบครัวใช้ layout เดียวกัน
export const metadata: Metadata = { manifest: "/kincare.webmanifest" };

export default function Page() {
  return <ConsoleApp />;
}
