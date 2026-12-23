import { closedInfo } from "./physio";

/** มูลค่าต่อครั้งของคอร์สทีมฟื้นฟู = ราคาคอร์ส ÷ จำนวนครั้ง
 *  หารไม่ลงตัว: ปัดลงเป็นสตางค์ เศษไปอยู่ครั้งสุดท้าย (ใช้ครบ = เท่าราคาคอร์สพอดี)
 *  เป็นมูลค่างานที่ทำแล้ว ไม่ใช่เงินรับ (เงินรับนับครั้งเดียวตอนจ่ายค่าคอร์ส) */
const satang = (n: number) => Math.round(n * 100);
export const perSession = (price: number, total: number) => (total > 0 ? Math.floor(satang(price) / total) / 100 : 0);
/** มูลค่าสะสมเมื่อใช้ไปแล้ว n ครั้ง */
export const usedValue = (price: number, total: number, n: number) =>
  n <= 0 || total <= 0 ? 0 : n >= total ? satang(price) / 100 : (satang(perSession(price, total)) * n) / 100;

/** จำนวนครั้งที่ซื้อ · คอร์สที่ปิดก่อนครบ ระบบลด total เหลือเท่าที่ใช้ ต้องหารด้วยจำนวนที่ซื้อจริง */
export const boughtTotal = (c: { name: string; total: number }) => closedInfo(c.name)?.total ?? c.total;

/** การใช้คอร์สทีละครั้ง (เก่า → ใหม่) พร้อมมูลค่าของครั้งนั้น · ครั้งที่ไม่มีบันทึกในระบบ (used มากกว่าบันทึก) นับว่าใช้ก่อนครั้งแรกที่มีบันทึก */
export function sessionsOf(c: { name: string; price: number; total: number; used: number; uses?: { d: string; an: string | null }[] }) {
  const uses = c.uses ?? [], total = boughtTotal(c), before = Math.max(0, c.used - uses.length);
  return uses.map((u, i) => ({ ...u, baht: (satang(usedValue(c.price, total, before + i + 1)) - satang(usedValue(c.price, total, before + i))) / 100 }));
}

/** ทุกเดือนในช่วง (YYYY-MM ถึง YYYY-MM) */
export function monthsIn(from: string, to: string) {
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)); ; m++) {
    if (m > 12) { m = 1; y++; }
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k > to) return out;
    out.push(k);
  }
}
