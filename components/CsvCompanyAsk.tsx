"use client";
/**
 * ถามก่อนส่งออก CSV ว่าจะเอาข้อมูลของบริษัทไหน (หรือทุกบริษัท)
 *  ใช้กับทุกไฟล์ที่มีคอลัมน์ "สาขา" (ผ่าน downloadCsv ใน lib/store) · ถามเฉพาะเมื่อข้อมูลในไฟล์มีมากกว่าหนึ่งบริษัท
 *  บริษัทของแต่ละแถวดูจากชื่อสาขา → นิติบุคคลของสาขา (lib/branches) · แถวที่หาบริษัทไม่ได้ไปอยู่ใน "ไม่ระบุบริษัท"
 *  เลือกบริษัทเดียว = ไฟล์มีเฉพาะแถวของบริษัทนั้น และชื่อไฟล์ต่อท้ายด้วยชื่อย่อบริษัท
 */
import { useEffect, useState } from "react";
import { Modal } from "./ui";
import { setCsvAsk, type CsvPick } from "@/lib/store";
import { loadBranchCompany } from "@/lib/branches";
import { coLabel, mergeCompanies, useCompanies } from "@/lib/companies";

const NONE = "";
type Group = { key: string; id: string; label: string; legal: string; rows: number; branches: string[] };
type Ask = { name: string; total: number; groups: Group[]; pick: (k: string | null) => void };

export default function CsvCompanyAsk() {
  const { list } = useCompanies();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [sel, setSel] = useState("*");
  useEffect(() => {
    const f = async (name: string, columns: string[], rows: string[][]): Promise<CsvPick | null> => {
      const bi = columns.indexOf("สาขา");
      if (bi < 0 || !rows.length) return { rows, suffix: "" };
      const coOf = await loadBranchCompany();
      const legalOf = (r: string[]) => coOf(String(r[bi] ?? "").trim()).trim();
      const legals = [...new Set(rows.map(legalOf))];
      if (legals.filter((x) => x && x !== "-").length < 2) return { rows, suffix: "" };
      const cos = mergeCompanies(list, legals);
      const groups: Group[] = cos.filter((c) => legals.includes(c.name.trim())).map((c) => {
        const mine = rows.filter((r) => legalOf(r) === c.name.trim());
        return { key: c.name.trim(), id: c.id, label: coLabel(c), legal: c.name, rows: mine.length, branches: [...new Set(mine.map((r) => String(r[bi])))] };
      });
      const rest = rows.filter((r) => !groups.some((g) => g.key === legalOf(r)));
      if (rest.length) groups.push({ key: NONE, id: "", label: "ไม่ระบุบริษัท", legal: "สาขาที่ยังไม่ได้เลือกบริษัท หรือแถวที่ไม่มีสาขา", rows: rest.length, branches: [...new Set(rest.map((r) => String(r[bi] || "ไม่มีสาขา")))] });
      const k = await new Promise<string | null>((res) => { setSel("*"); setAsk({ name, total: rows.length, groups, pick: res }); });
      setAsk(null);
      if (k === null) return null;
      if (k === "*") return { rows, suffix: "" };
      const g = groups.find((x) => x.key === k)!;
      return { rows: rows.filter((r) => (k === NONE ? !groups.some((x) => x.key && x.key === legalOf(r)) : legalOf(r) === k)), suffix: `-${g.id || "ไม่ระบุบริษัท"}-${g.label}` };
    };
    setCsvAsk(f);
    return () => setCsvAsk(null);
  }, [list]);

  if (!ask) return null;
  const named = ask.groups.filter((g) => g.key !== NONE).length;
  const allText = named === 2 ? "ทั้งสองบริษัท" : `ทุกบริษัท (${named})`;
  const opts = [{ key: "*", title: allText, sub: ask.groups.map((g) => g.label).join(" + "), rows: ask.total, id: "", branches: [] as string[] },
    ...ask.groups.map((g) => ({ key: g.key, title: g.label, sub: g.legal, rows: g.rows, id: g.id, branches: g.branches }))];
  return (
    <Modal open title="ส่งออกข้อมูลของบริษัทไหน" onClose={() => ask.pick(null)}
      footer={<><button type="button" className="btn-soft" onClick={() => ask.pick(null)}>ยกเลิก</button>
        <button type="button" className="btn-primary" onClick={() => ask.pick(sel)}>ส่งออก CSV ({opts.find((o) => o.key === sel)?.rows ?? 0} แถว)</button></>}>
      <p className="csvco-file">ไฟล์ <b>{ask.name}</b></p>
      <div className="csvco-list" role="radiogroup" aria-label="เลือกบริษัท">
        {opts.map((o) => (
          <button key={o.key || "none"} type="button" role="radio" aria-checked={sel === o.key} className={`csvco-opt${sel === o.key ? " is-on" : ""}${o.key === "*" ? " is-all" : ""}`} onClick={() => setSel(o.key)}>
            <i aria-hidden="true" />
            <span className="csvco-txt">
              <b>{o.id && <em>{o.id}</em>}{o.title}</b>
              <small>{o.sub}</small>
              {o.branches.length > 0 && <small className="csvco-br">สาขา: {o.branches.join(" · ")}</small>}
            </span>
            <span className="csvco-n"><b>{o.rows.toLocaleString("th-TH")}</b><small>แถว</small></span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
