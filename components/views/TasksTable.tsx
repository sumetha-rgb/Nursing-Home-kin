"use client";
/** ข้อมูลงานดูแลย้อนหลัง (ตาราง) · แยกจาก Core.tsx (2 ธ.ค. 2569) ให้แต่ละหน้าโหลดเฉพาะโค้ดของตัวเอง */
import { useEffect, useState } from "react";
import CsvIcon from "@/components/CsvIcon";
import { useBranchNames } from "@/lib/branches";
import Icon from "../Icon";
import { downloadCsv } from "@/lib/store";
import { docDate } from "@/lib/billing";
import { DataTable, Field, PageHeader, Section, Select, DateField } from "../ui";

export function TasksTable() {
  const branchNames = useBranchNames();
  const iso = (d: number) => new Date(Date.now() + 7 * 3600e3 - d * 864e5).toISOString().slice(0, 10);
  const [branch, setBranch] = useState("");
  const [from, setFrom] = useState(iso(6));
  const [to, setTo] = useState(iso(0));
  const [rows, setRows] = useState<string[][] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setRows(null);
    const q = new URLSearchParams({ op: "tasklog", from, to, ...(branch ? { branch } : {}) });
    fetch(`/api/ops?${q}`, { cache: "no-store" }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error);
      setRows((j.rows as Record<string, string | number | null>[]).map((x) => [docDate(String(x.date)), String(x.branch ?? "-"), String(x.resident ?? "-"), String(x.shift ?? "-"), String(x.task ?? "-"), String(x.who ?? "-"), String(x.time ?? "-"), String(x.sent ?? "-"), String(x.status ?? "-"), x.stars ? `${x.stars} ดาว` : "-"]));
      setErr(""); }).catch((e) => { setErr((e as Error).message); setRows([]); });
  }, [from, to, branch]);
  const cols = ["วันที่", "สาขา", "ผู้รับบริการ", "กะ", "งาน", "ผู้ทำ / ผู้รับผิดชอบ", "เวลางาน", "ส่งเมื่อ", "สถานะ", "ดาวผู้ตรวจ"];
  return (
    <>
      <PageHeader title="งานดูแลย้อนหลัง" sub="งานทุกงานย้อนหลังตามช่วงวันที่"
        actions={<>
          {branchNames.length > 1 && <div className="min-w-44"><Select options={branchNames} placeholder="รวมทุกสาขา" value={branch} onChange={setBranch} /></div>}
          <button className="btn-primary" disabled={!rows?.length} onClick={() => downloadCsv(`งานดูแลย้อนหลัง-${from}-${to}`, cols, rows ?? [])}><CsvIcon /> ส่งออก CSV</button>
        </>} />
      <Section>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <DateField aria-label="ตั้งแต่วันที่" className="!w-auto" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          <span className="text-sm text-gold-600">ถึง</span>
          <DateField aria-label="ถึงวันที่" className="!w-auto" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
          <span className="text-xs text-gold-500">ดูย้อนหลังได้ครั้งละไม่เกิน 3 เดือน</span>
        </div>
        {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{err}</p>}
        <DataTable columns={cols} rows={rows ?? []} badgeCols={[8]} empty={rows === null ? "กำลังโหลด…" : "ไม่มีงานในช่วงวันที่นี้"} />
      </Section>
    </>
  );
}
