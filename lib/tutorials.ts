import type { Role } from "./roles";

/** วิดีโอสอนใช้งาน (YouTube แบบไม่เป็นสาธารณะ) · อัดคลิปใหม่แล้วเปลี่ยนแค่ youtube ตรงนี้ */
export type Tutorial = { no: number; title: string; who: string; topics: string[]; youtube: string; roles: Role[] };

/** แสดงตามตำแหน่ง (roles) · คลิปของตำแหน่งตัวเองขึ้นก่อน · ผู้บริหารเห็นทุกคลิป */
export const TUTORIALS: Tutorial[] = [
  { no: 1, title: "ภาพรวมองค์กร สาขา และสิทธิ์การใช้งาน", who: "ผู้บริหารองค์กร", youtube: "https://youtu.be/TnnMTa3ZdaU", roles: ["Global Admin"],
    topics: ["ภาพรวมและรายงาน", "ข้อมูลสาขา", "ตั้งค่า", "ดูในฐานะสาขา", "ทีมและสิทธิ์", "KPI พนักงาน"] },
  { no: 2, title: "ทีม งาน กายภาพ และราคาของสาขา", who: "ผู้จัดการสาขา", youtube: "https://youtu.be/pyusYvZ0hpo", roles: ["Global Admin", "Branch Admin"],
    topics: ["สร้างบัญชีและสิทธิ์", "จ่ายเคสทีมฟื้นฟู", "ตารางว่างทีมฟื้นฟู", "ราคาของสาขา", "งานส่วนกลาง", "KPI"] },
  { no: 3, title: "ดูแลภาพรวมของวันและตรวจงาน", who: "หัวหน้าพยาบาล", youtube: "https://youtu.be/Nc-YtmVBLjg", roles: ["Global Admin", "Branch Admin", "Head Nurse"],
    topics: ["แจ้งเตือนค่าผิดปกติ", "รอบการวัด", "บันทึกพยาบาล", "มอบหมายและตรวจงาน", "ตารางเวร", "ห้องพักและเตียง"] },
  { no: 4, title: "ใช้ KinApp ในหนึ่งเวร", who: "พยาบาล", youtube: "https://youtu.be/_jZ1pX3xjRE", roles: ["Global Admin", "Branch Admin", "Head Nurse", "Nurse"],
    topics: ["เช็คชื่อ", "ส่งงานพร้อมรูป", "วัดสัญญาณชีพ", "ให้ยา", "บันทึกพยาบาล", "ส่งข่าวญาติ"] },
  { no: 5, title: "ใช้ KinApp ในหนึ่งเวร", who: "ผู้ช่วยพยาบาล", youtube: "https://youtu.be/7Apz3AeOf_4", roles: ["Global Admin", "Branch Admin", "Head Nurse", "Nurse Aide"],
    topics: ["เช็คชื่อ", "ส่งงานพร้อมรูป", "วัดสัญญาณชีพ", "ให้ยา", "บันทึกผู้ช่วยพยาบาล", "ส่งข่าวญาติ"] },
  { no: 6, title: "ใช้ KinApp ทุกวัน", who: "ทีมฟื้นฟู (นักกายภาพบำบัด · นักกิจกรรมบำบัด)", youtube: "https://youtu.be/e4okKKw7fqk", roles: ["Global Admin", "Branch Admin", "Physio", "Physio Aide", "OT"],
    topics: ["คิววันนี้", "เช็คอินข้างเตียง", "บันทึกการฟื้นฟู", "ตารางสัปดาห์และเดือน", "เคสของฉัน"] },
  { no: 7, title: "เปิดสัญญา ออกใบแจ้งหนี้ และรับชำระ", who: "แคชเชียร์", youtube: "https://youtu.be/jHnpD6Nik8w", roles: ["Global Admin", "Branch Admin", "Cashier"],
    topics: ["ห้องว่าง", "เปิดสัญญาใหม่", "ใบแจ้งหนี้", "รับชำระและใบเสร็จ", "ตารางทีมฟื้นฟู", "ส่งออกข้อมูล"] },
  { no: 8, title: "ดูยอด รายงานภาษีขาย และส่งออกข้อมูล", who: "การเงิน / บัญชี", youtube: "https://youtu.be/rUv--A5-G0U", roles: ["Global Admin", "Finance"],
    topics: ["ภาพรวม", "ใบแจ้งหนี้และใบเสร็จ", "รับเงินแยกตามบัญชี", "รายงานภาษีขาย", "รายได้ตามฝ่าย", "ส่งออกข้อมูล"] },
  { no: 9, title: "รับยา จัดยา ตรวจ QA", who: "ห้องยา", youtube: "https://youtu.be/2jV9e0MS0KU", roles: ["Global Admin", "Branch Admin", "Head Nurse", "Nurse", "Nurse Aide"],
    topics: ["รับยาเข้าคลัง", "จัดยาลงซอง", "ตรวจ QA", "รายงาน"] },
];

/** เลขคลิปที่ตำแหน่งนี้เห็น เรียงตามลำดับ */
export const tutorialsFor = (role?: string | null) => TUTORIALS.filter((t) => !role || (t.roles as string[]).includes(role)).map((t) => t.no);

/** รหัสวิดีโอจากลิงก์ YouTube ทุกรูปแบบ (watch?v=, youtu.be/, shorts/) */
export function youtubeId(url: string) {
  const m = url.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  return m ? m[1] : /^[\w-]{11}$/.test(url) ? url : "";
}
