import type { Metadata } from "next";
import Link from "next/link";
import { ACCOUNT_APP_OFF } from "@/lib/perms";
import AccountApp from "./AccountApp";

export const metadata: Metadata = {
  title: "บัญชี | KIN Account",
  manifest: "/kinaccount.webmanifest",
  icons: { icon: "/logo-mark.png" },
};

/** แอปบัญชีปิดใช้งาน (ACCOUNT_APP_OFF ใน lib/perms) · เปิดจากลิงก์เดิมหรือแอปที่ติดตั้งไว้ = แจ้งว่าปิดแล้ว */
export default function Page() {
  if (!ACCOUNT_APP_OFF) return <AccountApp />;
  return (
    <main className="grid min-h-dvh place-items-center px-5">
      <section className="card w-full max-w-md p-8 text-center">
        <p className="kicker justify-center">KIN ACCOUNT</p>
        <h1 className="mt-3 text-2xl font-medium text-gold-800">แอปบัญชีปิดใช้งานแล้ว</h1>
        <p className="mt-3 text-sm leading-7 text-gold-600">ใบแจ้งหนี้ ใบเสร็จ และการรับชำระ ยังใช้ได้ตามปกติในระบบจัดการ</p>
        <Link href="/" className="btn-primary mt-6 inline-flex w-full justify-center">ไประบบจัดการ</Link>
      </section>
    </main>
  );
}
