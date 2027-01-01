"use client";
import { useEffect, useState } from "react";

/** เปลี่ยนสีเมื่อถึงเวลาจบนัดตามเวลาไทย แม้เปิดตารางทิ้งไว้ */
export function usePhysioOverdue() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), 60000 - Date.now() % 60000);
    return () => window.clearTimeout(timer);
  }, [now]);

  return (date: string, end: number | null | undefined) => {
    const start = Date.parse(`${date}T00:00:00+07:00`);
    // ไม่ระบุเวลา ถือว่าเลยเวลาเมื่อสิ้นวัน
    return now >= start + (end != null && Number.isFinite(end) ? end : 1440) * 60000;
  };
}
