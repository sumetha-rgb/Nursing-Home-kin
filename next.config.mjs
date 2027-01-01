import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

/**
 * NEXT_PUBLIC_BUILD_ID: รหัสเวอร์ชันของการ build แต่ละครั้ง (Vercel = commit)
 *  ฝังทั้งฝั่งหน้าเว็บและ /api/version · หน้าเว็บที่เปิดค้างไว้เทียบกับเซิร์ฟเวอร์ ถ้าไม่ตรง = มีเวอร์ชันใหม่ (components/UpdateBar)
 */
// ใช้รหัส commit (Vercel ตั้งให้ทั้งตอน build และตอนรัน จึงตรงกัน) · ไม่มี = ปิดการเตือน (เช่น เครื่องพัฒนา)
const BUILD_ID = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 12);

/** ป้องกันพื้นฐาน: ห้ามเว็บอื่นฝังหน้าเราใน iframe (กันหลอกกด) · ห้ามเบราว์เซอร์เดาชนิดไฟล์ · ไม่ส่งที่อยู่เต็มไปเว็บอื่น */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];
/** @param {string} phase @returns {import('next').NextConfig} */
const nextConfig = (phase) => ({
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  reactStrictMode: true,
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
  async headers() { return [{ source: "/:path*", headers: SECURITY_HEADERS }]; },
});
export default nextConfig;
