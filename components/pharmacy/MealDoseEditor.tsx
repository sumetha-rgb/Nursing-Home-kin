"use client";
import { MEALS, TIMINGS, validMealPlan, type MealPlan } from "@/lib/pharmacy";

type Schedule = { meals: string[]; mealPlan?: MealPlan | null; timing: string };

export function scheduleError(s: Schedule & {bulk: boolean}, dose: number) {
  if (s.bulk) return "";
  if (!s.meals.length) return "กรุณาเลือกมื้อยาอย่างน้อย 1 มื้อ";
  if (s.mealPlan) return validMealPlan(s.mealPlan, s.meals) ? "" : "กรอกจำนวนให้ครบทุกมื้อที่เลือก มากกว่า 0 และทศนิยมไม่เกิน 2 ตำแหน่ง";
  return dose > 0 && Number.isFinite(dose) && Number(dose.toFixed(2)) === dose ? "" : "ตรวจสอบจำนวนต่อครั้ง ต้องมากกว่า 0 และทศนิยมไม่เกิน 2 ตำแหน่ง";
}

export default function MealDoseEditor({ value, dose, unit, stock, change }: {
  value: Schedule; dose: string; unit: string; stock: number;
  change: (schedule: Schedule, dose: string) => void;
}) {
  const { meals, mealPlan: plan, timing } = value;
  const total = meals.reduce((n,m) => n + Math.round((plan ? plan[m]?.dose : Number(dose)) * 100), 0) / 100;
  const complete = plan ? validMealPlan(plan, meals) : meals.length && Number(dose) > 0;
  const update = (m: string, slot: MealPlan[string] | null) => {
    const next = { ...plan };
    if (slot) next[m] = slot;
    else delete next[m];
    const active = MEALS.filter(k => next[k]);
    change({ meals: active, mealPlan: next, timing }, String(next[active[0]]?.dose || ""));
  };
  return <div className="space-y-3">
    <div role="group" aria-label="รูปแบบขนาดยา" className="grid grid-cols-2 gap-1 rounded-xl bg-cream-100 p-1">
      {["เท่ากันทุกมื้อ", "แยกตามมื้อ"].map((label,i) =>
        <button type="button" key={label} aria-pressed={!!plan === !!i}
          className={"rounded-lg px-2 py-3 text-sm font-semibold " + (!!plan === !!i ? "bg-gold-700 text-white shadow-sm" : "text-gold-800")}
          onClick={() => {
            if (!!plan === !!i) return;
            if (!i) {
              const first = plan?.[meals[0]];
              const same = meals.every(m => plan?.[m].dose === first?.dose && plan?.[m].timing === first?.timing);
              change({ meals, mealPlan: null, timing: same && first ? first.timing : TIMINGS[0] }, same ? dose : "");
            } else change({ meals, timing, mealPlan: Object.fromEntries(meals.map(m => [m, { dose: Number(dose), timing: TIMINGS.slice(1,5).includes(timing) ? timing : TIMINGS[0] }])) }, dose);
          }}>{label}</button>)}
    </div>
    {!plan && <div className="grid grid-cols-2 gap-3 text-sm">
      <label>ครั้งละ ({unit})<input type="number" min="0.01" step="0.01" value={dose} onChange={e => change({ meals, timing, mealPlan:null }, e.target.value)} /></label>
      <label>วิธีให้ยา<select value={timing} onChange={e => change({ meals, timing:e.target.value, mealPlan:null }, dose)}>
        {TIMINGS.map(t => <option key={t}>{t}</option>)}
      </select></label>
    </div>}
    <div className={plan ? "divide-y divide-cream-200" : "flex flex-wrap gap-2"}>
      {MEALS.map(m => {
        const active = meals.includes(m), slot = plan?.[m];
        return <div key={m} className={plan ? "grid grid-cols-2 items-center gap-2 py-2 sm:grid-cols-[120px_1fr_1.4fr]" : ""}>
          <label className={"flex cursor-pointer items-center gap-2 rounded-xl p-2 text-sm font-medium " + (active ? "bg-amber-50 text-gold-900" : "text-gold-600")}>
            <input type="checkbox" className="!h-5 !min-h-0 !w-5 accent-amber-800" checked={active}
              onChange={() => plan ? update(m, active ? null : { dose: 0, timing: TIMINGS[0] }) :
                change({ meals: MEALS.filter(k => k === m ? !active : meals.includes(k)), timing, mealPlan:null }, dose)} />{m}
          </label>
          {slot && <>
            <div className="flex items-center gap-2 text-sm">
              <input type="number" aria-label={"จำนวนมื้อ" + m} inputMode="decimal" min="0.01" step="0.01" value={slot.dose || ""}
                onChange={e => update(m,{ ...slot, dose:Number(e.target.value) })} />{unit}
            </div>
            <select className="col-span-2 sm:col-span-1" aria-label={"วิธีให้ยามื้อ" + m} value={slot.timing}
              onChange={e => update(m,{ ...slot, timing:e.target.value })}>
              {TIMINGS.slice(0,5).map((t,i) => <option value={t} key={t}>{i ? t : "ไม่ระบุ"}</option>)}
            </select>
          </>}
        </div>;
      })}
    </div>
    {plan && <p className="text-xs text-gold-700">ตรวจวิธีทานตามฉลากและคำเตือนให้ตรงกับแผนรายมื้อก่อนบันทึก</p>}
    <div aria-live="polite" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
      {complete ? <><b>รวม {total} {unit} ต่อวันที่ให้ยา</b>
        {stock > 0 && total > 0 && <> · พอใช้ {Math.floor(Math.round(stock*100)/Math.round(total*100))} วันที่ให้ครบทุกมื้อ</>}
        <p>ทุกมื้อใช้สต็อกเดียวกัน ตัดตามจำนวนที่บันทึกว่าให้จริง</p></> : "เลือกมื้อและกรอกจำนวนตามคำสั่งแพทย์ให้ครบ"}
    </div>
  </div>;
}
