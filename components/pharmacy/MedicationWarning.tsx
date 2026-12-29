"use client";
import { useEffect, useState } from "react";
import type { Drug } from "@/lib/pharmacy";
import Icon from "../Icon";

export function useWarningReview(patient: string, date: string, meal: string) {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const scope = JSON.stringify([patient, date, meal]);
  useEffect(() => { setChecked(new Set()); }, [scope]);
  const key = (d: Drug) => JSON.stringify([scope, d.id, d.name, d.warn]);
  const pending = (d: Drug) => d.warn.some(w => w.trim()) && !checked.has(key(d));
  function toggle(d: Drug, on: boolean) {
    setChecked(prev => {
      const next = new Set(prev);
      if (on) next.add(key(d));
      else next.delete(key(d));
      return next;
    });
  }
  return { pending, toggle, clear: () => setChecked(new Set()) };
}

export function MedicationWarning({ drug, review, required }: {
  drug: Drug; review: ReturnType<typeof useWarningReview>; required: boolean;
}) {
  const warnings = drug.warn.filter(w => w.trim());
  if (!warnings.length) return null;
  return <div className="col-span-full mt-2 rounded-xl border-2 border-red-300 bg-red-50 p-3 text-sm text-red-900">
    <strong className="flex items-center gap-2 text-red-800">
      <Icon name="alert" className="h-5 w-5 shrink-0" />คำเตือนพิเศษ · {drug.name}
    </strong>
    <ul className="my-2 list-disc space-y-1 break-words pl-5 font-medium">
      {warnings.map((warning,i) => <li key={i}>{warning}</li>)}
    </ul>
    {required && <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg bg-white px-3 py-2 font-semibold">
      <input type="checkbox" className="!h-5 !min-h-0 !w-5 shrink-0 accent-red-700"
        aria-label={"อ่านและรับทราบคำเตือนแล้ว " + drug.name} checked={!review.pending(drug)}
        onChange={e => review.toggle(drug, e.target.checked)} />
      อ่านและรับทราบคำเตือนแล้ว
    </label>}
  </div>;
}
