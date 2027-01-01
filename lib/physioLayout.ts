/** รวมช่วงที่เวลาทับกันในคอลัมน์เดียว ใช้ขอบขวาสุดของกลุ่มเพื่อรวมนัดที่ทับกันเป็นทอด ๆ */
export function calendarGroups<T extends { s: number; e: number }>(events: T[]) {
  const groups: { s: number; e: number; items: T[] }[] = [];
  const sorted = events.filter(x => x.e > x.s).sort((a, b) => a.s - b.s || b.e - a.e);
  for (const event of sorted) {
    const last = groups[groups.length - 1];
    if (last && event.s < last.e) {
      last.items.push(event);
      last.e = Math.max(last.e, event.e);
    } else groups.push({ s: event.s, e: event.e, items: [event] });
  }
  return groups;
}

/** แกนเวลาเดียวกันทุกคอลัมน์ เพิ่มพื้นที่เฉพาะช่วงที่การ์ดเรียงกันไม่พอ */
export function calendarAxis(start: number, end: number, hourHeight: number, ranges: { s: number; e: number; height: number }[]) {
  const rate = hourHeight / 60;
  const offsets = new Float64Array(end - start + 1);
  for (const { s, e, height } of ranges) {
    const from = Math.max(start, s), to = Math.min(end, e);
    if (to <= from || height <= (to - from) * rate) continue;
    const size = height / (to - from);
    // หลายคนมีนัดซ้อนในช่วงเดียวกัน ใช้พื้นที่สูงสุดเพียงครั้งเดียว
    for (let i = from - start; i < to - start; i++) offsets[i] = Math.max(offsets[i], size - rate);
  }
  let extra = 0;
  for (let i = 0; i < offsets.length; i++) {
    const increase = offsets[i];
    offsets[i] = i * rate + extra;
    extra += increase;
  }
  const top = (minute: number) => {
    if (minute < start) return (minute - start) * rate;
    if (minute > end) return (minute - start) * rate + extra;
    return offsets[minute - start];
  };
  const height = (minute: number, duration: number) => top(minute + duration) - top(minute);
  const slotAt = (y: number) => {
    for (let m = start; m < end - 15; m += 15) {
      if (y < top(m + 7) + (top(m + 8) - top(m + 7)) / 2) return m;
    }
    return end - 15;
  };
  return { top, height, slotAt, total: top(end), stretched: extra > 0 };
}
