import type { Metadata, Viewport } from "next";
import { Noto_Sans_Thai } from "next/font/google";
import "./globals.css";
import Spotlight from "@/components/Spotlight";
import UpdateBar from "@/components/UpdateBar";
const thai = Noto_Sans_Thai({subsets:["thai","latin"],weight:["400","500","600","700"],variable:"--font-thai",display:"swap"});
// ระบบงานภายใน (ข้อมูลผู้รับบริการ) · ห้ามเครื่องมือค้นหาเก็บทุกหน้า รวมหน้าลิงก์ญาติ/แบบสอบถาม (ลิงก์ยังเปิดได้ตามปกติ) · SEO ทำที่เว็บ kinrehab.com
export const metadata: Metadata = {title:"KIN | The Art of Care",description:"พื้นที่ทำงานสำหรับทุกการดูแล · KIN Care Management",icons:{icon:"/logo-mark.png"},robots:{index:false,follow:false,nocache:true,googleBot:{index:false,follow:false}}};
export const viewport: Viewport = {width:"device-width",initialScale:1,themeColor:"#8B6E3E"};
export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="th" className={thai.variable}><head>{/* รับสิทธิ์ติดตั้งแอปให้ทันก่อนโค้ดหน้าเว็บโหลดเสร็จ (components/Pwa) */}<script dangerouslySetInnerHTML={{__html:'addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__kinInstall=e})'}} />{/* ฟอนต์เอกสารทางการ (components/print/Docs) */}<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" /><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" /></head><body className="min-h-dvh"><Spotlight /><UpdateBar />{children}</body></html>;
}
