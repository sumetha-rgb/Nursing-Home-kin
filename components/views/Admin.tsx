"use client";
import { useEffect, useMemo, useState } from "react";
import CsvIcon from "@/components/CsvIcon";
import { reloadBranches, useBranchNames } from "@/lib/branches";
import Icon from "../Icon";
import { BRANCHES, BRANCH_NAMES } from "@/lib/mock";
import { api, SessionUser, UserRow, useSession } from "@/lib/session";
import { BRANCH_ROLES, ROLE_INFO, ROLES, Role } from "@/lib/roles";
import PermDialog from "../PermDialog";
import RolePerms from "../RolePerms";
import { permsFor, type Perm } from "@/lib/perms";
import { APPS, appsFor } from "@/lib/apps";
import { PENDING_EVENT, takeStaffFilter } from "@/lib/staffIntent";
import { thDateText } from "@/lib/servicePeriod";
import { branchBeds, roomInfos } from "@/lib/rooms";
import { RESIDENTS } from "@/lib/mock";
import { downloadCsv, useCrud } from "@/lib/store";
import { useApp } from "@/lib/app";
import { Avatar } from "../Avatar";
import { DataTable, Field, FieldDef, FormDialog, Modal, PageHeader, Section, StatFilter, StatusBadge, Tabs } from "../ui";
import { Group, Item } from "./ContractView";
import BranchDialog from "./BranchDialog";
import CompanyDialog from "./CompanyDialog";
import { blankCompany, coLabel, type Company, isCodeOf, mergeCompanies, nextBranchCode, nextCompanyId, saveCompanies, useCompanies } from "@/lib/companies";
import { taxIdText } from "@/lib/taxInfo";

/* ---------- บริษัทและสาขา ---------- */
/* ช่องของฟอร์มสาขาอยู่ที่ BranchDialog (17 ช่อง ลำดับเดียวกับ lib/schema branches) · บริษัทอยู่ที่ lib/companies + CompanyDialog */
export const BRANCH_COLS = ["รหัสสาขา", "ชื่อสาขา", "นิติบุคคล", "เบอร์ติดต่อ", "ประเภทกิจการ", "บัญชีรับโอนหลัก", "บัญชีรับโอนสำรอง/ย่อย", "สถานะ"];
export const BRANCH_IDX = [0, 1, 2, 3, 7, 15, 16, 10];
const NO_CO = "ยังไม่ระบุบริษัท";
/** สีประจำบริษัท (ตามลำดับ CO-01, CO-02 …) · แถบด้านซ้ายและการ์ดสาขา */
const CO_COLORS = ["#8b6e3e", "#3f5f5a", "#6a4f7a", "#8a4f3a", "#3d5a80", "#5f6b2f"];
/** "ศูนย์ดูแลผู้สูงอายุ (Nursing Home)" → "ศูนย์ดูแลผู้สูงอายุ" */
const typeShort = (t?: string) => (t ?? "").replace(/\s*\(.*\)\s*$/, "") || "—";

/**
 * หน้าบริษัทและสาขา (15 ธ.ค. 2569): แถวละ 1 บริษัท · กดรูปตา = เปิดดูสาขาในบริษัท · กดรูปตาที่สาขา = ข้อมูลของสาขานั้น
 *  ข้อมูลระดับองค์กร: ผู้จัดการสาขาดูได้อย่างเดียว เพิ่ม/แก้/ลบได้เฉพาะผู้บริหาร (server บังคับด้วย)
 *  รหัสบริษัท CO-01 · รหัสสาขา CO-01-001 ระบบรันให้ (สาขาเดิมที่ยังใช้รหัสแบบเก่า ผู้บริหารกดออกรหัสใหม่ได้ทีเดียว)
 */
export function Branches() {
  const {rows,add,update,updateMany,remove,clear}=useCrud("branches",BRANCHES);
  const {toast,confirm}=useApp();
  const {user}=useSession();
  const canEdit=user?.role==="Global Admin";
  const store=useCompanies();
  /** เตียงของสาขา: ถ้ามีห้องในเมนูห้องพักและเตียง นับจากห้อง (ไม่ต้องพิมพ์เอง) ไม่มี = ใช้ค่าที่กรอกไว้ */
  const roomRows=useCrud("rooms",[]).rows, resRows=useCrud("residents",RESIDENTS).rows;
  const beds=new Map(branchBeds(roomInfos(roomRows,resRows)).map(b=>[b.branch,b]));
  const bedsOf=(r:string[])=>beds.get(r[1])?beds.get(r[1])!.capacity:Number(r[5])||0;
  // บริษัทที่บันทึกไว้ + ชื่อนิติบุคคลของสาขาที่ยังไม่อยู่ในรายการ (ออกรหัสต่อท้ายให้)
  const companies=mergeCompanies(store.list,rows.map(r=>r[2]??""));
  const unsaved=companies.length!==store.list.length;
  const coOf=(r:string[])=>companies.find(c=>c.name.trim()===(r[2]??"").trim());
  const codes=rows.map(r=>r[0]??"");
  const codeFor=(company:string,keep:string)=>{const co=companies.find(c=>c.name.trim()===company.trim());if(!co)return keep;return keep&&isCodeOf(co.id,keep)?keep:nextBranchCode(co.id,codes);};
  const [layout,setLayout]=useState("แยกตามบริษัท");
  const [query,setQuery]=useState("");
  const [open,setOpen]=useState<Set<string>>(new Set());
  const toggle=(id:string)=>setOpen(p=>{const n=new Set(p);if(n.has(id))n.delete(id);else n.add(id);return n;});
  const [dlg,setDlg]=useState<{mode:"add"|"edit";i:number;co?:string}|null>(null);
  const [view,setView]=useState<number|null>(null);
  const [coDlg,setCoDlg]=useState<{mode:"add"|"edit";c:Company}|null>(null);
  const q=query.trim();
  const hit=(r:string[])=>!q||[r[0],r[1],r[2],r[3]].some(v=>(v??"").includes(q));
  const all=rows.map((r,i)=>({r,i}));
  const groups=[...companies.map(c=>({c:c as Company|null,list:all.filter(({r})=>coOf(r)?.id===c.id)})),{c:null as Company|null,list:all.filter(({r})=>!coOf(r))}]
    .filter(g=>g.c||g.list.length)
    .map(g=>({...g,hits:g.list.filter(({r})=>hit(r)),coHit:!!q&&!!g.c&&[g.c.id,g.c.name,g.c.short].some(v=>v.includes(q))}))
    .filter(g=>!q||g.hits.length||g.coHit);
  /** สาขาที่รหัสยังไม่ตรงรูปแบบของบริษัท (รหัสเดิมแบบ KIN-SK107 หรือย้ายบริษัทมา) */
  const stale=all.filter(({r})=>{const co=coOf(r);return !!co&&!isCodeOf(co.id,r[0]??"");});
  const recode=()=>confirm({title:"ออกรหัสสาขาใหม่",message:`สาขา ${stale.length} แห่งจะได้รหัสใหม่ตามบริษัท (เช่น ${stale[0]?nextBranchCode(coOf(stale[0].r)!.id,codes):"CO-01-001"}) · รหัสสาขาใช้แสดงในระบบเท่านั้น ไม่กระทบเลขเอกสารหรือเอกสารที่ออกไปแล้ว`,okLabel:"ออกรหัสใหม่",onOk:async()=>{
    const taken=[...codes],ch:[number,string[]][]=[];
    for(const {r,i} of stale){const c=nextBranchCode(coOf(r)!.id,taken);taken.push(c);ch.push([i,r.map((v,k)=>k===0?c:v)]);}
    try{if(unsaved)await saveCompanies(companies);await updateMany(ch);toast(`ออกรหัสสาขาใหม่แล้ว ${ch.length} สาขา`);}catch(e){toast((e as Error).message);}
  }});
  const saveCompany=async(c:Company)=>{
    const prev=companies.find(x=>x.id===c.id);
    await saveCompanies(prev?companies.map(x=>x.id===c.id?c:x):[...companies,c]);
    // เปลี่ยนชื่อบริษัท: สาขาในบริษัทเปลี่ยนชื่อนิติบุคคลตาม (เอกสารที่ออกใหม่ใช้ชื่อใหม่)
    if(prev&&prev.name.trim()!==c.name.trim()){const ch=all.filter(({r})=>(r[2]??"").trim()===prev.name.trim()).map(({r,i})=>[i,r.map((v,k)=>k===2?c.name:v)] as [number,string[]]);if(ch.length){await updateMany(ch);setTimeout(reloadBranches,1500);}}
    setCoDlg(null);toast(prev?`บันทึกบริษัทแล้ว · ${c.id}`:`เพิ่มบริษัทแล้ว · ${c.id}`);
  };
  const deleteCompany=(c:Company)=>confirm({title:"ลบบริษัท",message:`ต้องการลบ ${c.id} ${c.name} ใช่หรือไม่ (บริษัทนี้ไม่มีสาขาแล้ว)`,danger:true,okLabel:"ลบบริษัท",onOk:async()=>{try{await saveCompanies(companies.filter(x=>x.id!==c.id));toast(`ลบบริษัทแล้ว · ${c.id}`);}catch(e){toast((e as Error).message);}}});
  const deleteBranch=(i:number)=>confirm({title:"ลบสาขา",message:`ต้องการลบสาขา ${rows[i][1]} ใช่หรือไม่`,danger:true,okLabel:"ลบสาขา",onOk:()=>{const n=rows[i][1];remove(i);toast(`ลบสาขาแล้ว · ${n}`);}});
  const table=all.map(({r})=>BRANCH_IDX.map(k=>r[k]));
  const tShown=all.filter(({r})=>hit(r));
  return <>
    <PageHeader title="บริษัทและสาขา" sub={canEdit?"กดรูปตาเพื่อดูสาขาในบริษัท · กดรูปตาที่สาขาเพื่อดูข้อมูลสาขา":"ดูได้อย่างเดียว · แก้ไขแจ้งผู้บริหาร"} actions={<><button className="btn-soft" onClick={()=>downloadCsv("สาขา",["รหัสบริษัท",...BRANCH_COLS],all.map(({r})=>[coOf(r)?.id??"",...BRANCH_IDX.map(k=>r[k])]))}><CsvIcon /> ส่งออก CSV</button>{canEdit&&<button className="btn-soft" onClick={()=>setCoDlg({mode:"add",c:blankCompany(nextCompanyId(companies))})}><Icon name="plus" className="h-4 w-4" />เพิ่มบริษัท</button>}{canEdit&&<button className="btn-primary" onClick={()=>setDlg({mode:"add",i:-1})}><Icon name="plus" className="h-4 w-4" />เพิ่มสาขา</button>}</>} />
    <div className="mb-5 flex flex-wrap items-center justify-between gap-4"><p className="stat-sum !ml-0">บริษัท <b>{companies.length}</b> · สาขา <b>{rows.length}</b> · เปิดให้บริการ <b>{rows.filter(r=>r[10]==="เปิด").length}</b> · เตียงรองรับ <b>{rows.reduce((n,r)=>n+bedsOf(r),0)}</b></p><Tabs tabs={["แยกตามบริษัท","ตารางสาขาทั้งหมด"]} value={layout} onChange={setLayout} /></div>
    {canEdit&&(stale.length>0||unsaved)&&<div className="cb-notice"><Icon name="info" className="h-4 w-4" /><p>{stale.length>0?<>สาขา <b>{stale.length}</b> แห่งยังใช้รหัสแบบเดิม (เช่น {stale[0].r[0]||"ไม่มีรหัส"}) · กดออกรหัสใหม่ให้รันตามบริษัท</>:<>รายชื่อบริษัทยังไม่ได้บันทึก (ระบบสร้างจากชื่อนิติบุคคลของสาขาให้ก่อน)</>}</p>{stale.length>0?<button className="btn-soft" onClick={recode}>ออกรหัสใหม่ {stale.length} สาขา</button>:<button className="btn-soft" onClick={async()=>{try{await saveCompanies(companies);toast("บันทึกรายชื่อบริษัทแล้ว");}catch(e){toast((e as Error).message);}}}>บันทึกรายชื่อบริษัท</button>}</div>}
    <div className="table-search mb-5"><Icon name="search" /><input aria-label="ค้นหาบริษัทหรือสาขา" placeholder="ค้นหาบริษัท ชื่อสาขา หรือรหัส…" value={query} onChange={e=>setQuery(e.target.value)} /></div>
    {layout==="แยกตามบริษัท"?<div className="cb-list">
      {groups.map((g,gi)=>{const id=g.c?.id??"none",op=open.has(id)||(!!q&&g.hits.length>0),list=q&&!g.coHit?g.hits:g.list,openN=g.list.filter(({r})=>r[10]==="เปิด").length;
        // แบบ B (15 ธ.ค. 2569): สีประจำบริษัทตามลำดับ · ตัวเลขใหญ่ สาขา / เปิดให้บริการ / เตียง / เข้าพัก · กดรูปตาแล้วสาขาเป็นการ์ดย่อย
        const color=g.c?CO_COLORS[gi%CO_COLORS.length]:"#a39a8a";
        const cap=g.list.reduce((n,{r})=>n+bedsOf(r),0),ppl=g.list.reduce((n,{r})=>n+(beds.get(r[1])?.people??0),0),pct=cap?Math.round(ppl/cap*100):null;
        const name=g.c?coLabel(g.c):NO_CO;
        return <section className={`cb-row${op?" is-open":""}`} key={id} style={{["--co" as string]:color}}>
          <div className="cb-head">
            <div className="cb-strip" aria-hidden="true"><Icon name="building" className="h-7 w-7" /><span><small>รหัสบริษัท</small><b>{g.c?.id??"—"}</b></span></div>
            <div className="cb-main">
              <button type="button" className="cb-title" onClick={()=>toggle(id)} aria-expanded={op}><b>{name}</b><small>{g.c?[g.c.name,g.c.taxId&&`เลขผู้เสียภาษี ${taxIdText(g.c.taxId)}`].filter(Boolean).join(" · "):"สาขาที่ยังไม่ได้เลือกบริษัท"}</small></button>
              <div className="cb-stats">
                <span><b>{g.list.length}</b><small>สาขา</small></span>
                <span className="is-good"><b>{openN}</b><small>เปิดให้บริการ</small></span>
                <span><b>{cap}</b><small>เตียง</small></span>
                <span><b>{pct===null?"–":`${pct}%`}</b><small>เข้าพัก</small></span>
              </div>
              <div className="cb-tools">
                <button type="button" className="cb-eye" onClick={()=>toggle(id)} aria-expanded={op} aria-label={`${op?"ซ่อน":"ดู"}สาขาของ ${name}`} title={op?"ซ่อนสาขา":"ดูสาขา"}><Icon name="eye" className="h-5 w-5" /></button>
                {canEdit&&g.c&&<button type="button" className="cb-edit" onClick={()=>setCoDlg({mode:"edit",c:g.c!})} aria-label={`แก้ไขบริษัท ${name}`} title="แก้ไขบริษัท"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /></svg></button>}
                {canEdit&&!g.c&&<span className="cb-edit is-blank" aria-hidden="true" />}
              </div>
            </div>
          </div>
          {op&&<div className="cb-body">
            {list.map(({r,i})=>{const b=beds.get(r[1]),n=bedsOf(r),bp=b&&b.capacity?Math.round(b.people/b.capacity*100):0;return <article className="cb-card" key={i}>
              <div className="cb-card-top"><span className="cb-code">{r[0]||"—"}</span><StatusBadge value={r[10]||"-"} /></div>
              <b className="cb-card-name">{r[1]}</b>
              <small className="cb-card-sub">{typeShort(r[7])}{r[3]&&r[3].trim()!=="-"?` · ${r[3]}`:""}</small>
              <span className="cb-card-beds">{b?<>พักอยู่ <b>{b.people}</b> / {b.capacity} เตียง</>:n?<>{n} เตียง</>:"ยังไม่มีห้องพัก"}</span>
              <span className="cb-bar" aria-hidden="true"><i style={{width:`${bp}%`}} /></span>
              <div className="cb-card-acts">
                <button type="button" className="cb-view" onClick={()=>setView(i)}><Icon name="eye" className="h-4 w-4" />ดูข้อมูลสาขา</button>
                {canEdit&&<button type="button" className="row-action" onClick={()=>setDlg({mode:"edit",i})}>แก้ไข</button>}
                {canEdit&&<button type="button" className="row-action danger" onClick={()=>deleteBranch(i)}>ลบ</button>}
              </div>
            </article>;})}
            {canEdit&&g.c&&<button type="button" className="cb-add" onClick={()=>setDlg({mode:"add",i:-1,co:g.c!.name})}><span aria-hidden="true">+</span>เพิ่มสาขาใน{name}</button>}
            {!list.length&&!canEdit&&<p className="cb-empty">ยังไม่มีสาขาในบริษัทนี้</p>}
            {canEdit&&g.c&&!g.list.length&&<button type="button" className="row-action danger cb-del" onClick={()=>deleteCompany(g.c!)}>ลบบริษัท</button>}
          </div>}
        </section>;})}
      {!groups.length&&<div className="card empty-state">{q?"ไม่พบบริษัทหรือสาขาที่ค้นหา":"ยังไม่มีบริษัท"}</div>}
    </div>:<Section title="ทะเบียนสาขา"><DataTable search={false} columns={["รหัสบริษัท",...BRANCH_COLS]} rows={tShown.map(({r})=>[coOf(r)?.id??"—",...BRANCH_IDX.map(k=>r[k])])} actions={[{label:"ดู",onClick:k=>setView(tShown[k].i)},...(canEdit?[{label:"แก้ไข",onClick:(k:number)=>setDlg({mode:"edit",i:tShown[k].i})},{label:"ลบ",danger:true,more:true,onClick:(k:number)=>deleteBranch(tShown[k].i)}]:[])]} /></Section>}
    <details className="mt-8 text-xs text-gold-500"><summary className="cursor-pointer">การจัดการข้อมูลขั้นสูง</summary><div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-100 bg-red-50/40 p-5"><p>ลบข้อมูลทุกสาขาออกจากระบบตัวอย่าง</p><button className="btn-danger" onClick={()=>confirm({title:"ล้างสาขาทั้งหมด",message:"ต้องการลบข้อมูลสาขาทั้งหมดใช่หรือไม่",danger:true,okLabel:"ล้างทั้งหมด",onOk:()=>{clear();toast("ล้างข้อมูลแล้ว");}})}>ล้างข้อมูลสาขา</button></div></details>
    {/* ข้อมูลสาขา (รูปตา): หน้าอ่านแบ่งกลุ่ม · ผู้บริหารกดแก้ไขต่อได้ */}
    <Modal open={view!==null&&!!rows[view]} wide title="ข้อมูลสาขา" onClose={()=>setView(null)} footer={<>{canEdit&&view!==null&&<button className="btn-soft" onClick={()=>{const i=view;setView(null);setDlg({mode:"edit",i});}}>แก้ไขข้อมูลสาขา</button>}<button className="btn-primary" onClick={()=>setView(null)}>ปิด</button></>}>
      {view!==null&&rows[view]&&(()=>{const r=rows[view],b=beds.get(r[1]),co=coOf(r),tel=(r[3]??"").replace(/\D/g,""),has=(v?:string)=>!!v&&v.trim()!==""&&v.trim()!=="-";return <div className="space-y-5">
        <div className="cv-head"><div className="min-w-0"><p className="text-xs text-gold-500">{r[0]||"-"} · {typeShort(r[7])}</p><h3 className="truncate text-lg font-semibold text-gold-900">สาขา{r[1]}</h3><p className="text-sm text-gold-600">{co?`${co.id} · ${co.name}`:NO_CO}</p></div>
          <div className="text-right"><StatusBadge value={r[10]||"-"} />{b&&<p className="mt-2 text-sm text-gold-700">เตียง <b className="text-gold-900">{b.people}/{b.capacity}</b> · ว่าง {b.free}</p>}</div></div>
        <Group title="ติดต่อ">
          <Item k="เบอร์ติดต่อศูนย์" v={tel?<a className="underline-offset-2 hover:underline" href={`tel:${tel}`}>{r[3]}</a>:"-"} />
          <Item k="อีเมล" v={has(r[9])?<a className="underline-offset-2 hover:underline" href={`mailto:${r[9]}`}>{r[9]}</a>:"-"} />
          <Item k="ที่อยู่ศูนย์" v={r[4]} wide />
          <Item k="พิกัด" v={has(r[11])?<a className="underline-offset-2 hover:underline" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${encodeURIComponent(r[11])}`}>เปิดแผนที่ ({r[11]})</a>:"-"} wide />
        </Group>
        <Group title="บริษัทและใบอนุญาต">
          <Item k="บริษัท (นิติบุคคล)" v={co?`${co.id} · ${co.name}`:r[2]} />
          <Item k="ประเภทเจ้าของ" v={r[6]} />
          <Item k="จำนวนเตียง" v={`${bedsOf(r)} เตียง`} />
          <Item k="ใบอนุญาตประกอบกิจการ" v={r[13]} wide />
        </Group>
        <Group title="บัญชีรับโอน">
          <Item k="ธนาคารและชื่อบัญชี" v={r[14]} wide />
          <Item k="เลขบัญชีหลัก" v={r[15]} />
          <Item k="เลขบัญชีสำรอง" v={r[16]} />
        </Group>
        {has(r[8])&&<Group title="จุดเด่นของสาขา"><Item k="" v={r[8]} wide /></Group>}
        {!canEdit&&<p className="text-xs text-gold-500">ข้อมูลสาขาแก้ไขได้เฉพาะผู้บริหาร</p>}
      </div>;})()}
    </Modal>
    {/* ฟอร์มสาขา: หน้าเดียว 3 คอลัมน์ ไม่ต้องเลื่อน (BranchDialog) · แก้ไข = ชื่อสาขาล็อก · รหัสสาขาระบบรันให้ */}
    <BranchDialog open={!!dlg&&canEdit} mode={dlg?.mode??"add"} names={rows.map(r=>r[1])} companies={companies} defaultCompany={dlg?.co} codeFor={codeFor}
      bedsFromRooms={!!(dlg&&dlg.mode==="edit"&&beds.get(rows[dlg.i]?.[1]))}
      value={dlg?.mode==="edit"?rows[dlg.i].map((v,k)=>k===5?String(bedsOf(rows[dlg.i])):(v??"").trim()==="-"?"":v):undefined}
      onClose={()=>setDlg(null)} onSave={async v=>{const ed=dlg?.mode==="edit";if(ed)update(dlg!.i,v);else add(v);setDlg(null);if(unsaved)saveCompanies(companies).catch(()=>{});setTimeout(reloadBranches,1500);toast(`${ed?"แก้ไขข้อมูลสาขาแล้ว":"เพิ่มสาขาแล้ว"} · ${v[0]} ${v[1]}`);}} />
    <CompanyDialog value={coDlg?.c??null} mode={coDlg?.mode??"add"} names={companies.filter(c=>c.id!==coDlg?.c.id).map(c=>c.name)} branchCount={coDlg?rows.filter(r=>(r[2]??"").trim()===coDlg.c.name.trim()).length:0} onClose={()=>setCoDlg(null)} onSave={saveCompany} />
  </>;
}

/* ---------- ผู้ใช้งานระบบ (บัญชีล็อกอินจริง ผ่าน /api/users) ---------- */
const TYPES = ["B (NJY GROUP)", "MF (Master Franchise)", "F (Franchise)"];
const STATUSES = ["ทำงาน", "รออนุมัติ", "พักงาน", "ลาออก"];
const STAFF_COLS = ["ชื่อ-นามสกุล", "อีเมล", "ประเภทสัญญา", "ตำแหน่ง", "สาขา", "สถานะ"];
const roleTh = (r: string) => (r in ROLE_INFO ? ROLE_INFO[r as Role].th : r);
/** วันเวลาที่สมัคร "2026-11-12 14:20" → "12 พ.ย. 14:20" · รอมากี่วัน */
const signedAt = (s?: string) => (s ? `${thDateText(s.slice(0, 10)).replace(/ \d{4}$/, "")} ${s.slice(11, 16)}` : "");
const waitDays = (s?: string) => (s ? Math.floor((Date.now() - new Date(s.replace(" ", "T") + ":00+07:00").getTime()) / 864e5) : 0);
/** งานหลักของแต่ละตำแหน่ง (หน้าต่างอนุมัติ) */
const ROLE_NOTE: Partial<Record<Role, string>> = {
  Nurse: "งานเวร จ่ายยา บันทึกการดูแล จัดยา", "Nurse Aide": "งานเวร ให้ยา และบันทึกผู้ช่วยพยาบาลใน KinApp · ไม่รวมแอปห้องยา", Physio: "ทีมฟื้นฟู (PT) · เห็นเฉพาะเคสที่ได้รับมอบหมาย", "Physio Aide": "เหมือนนักกายภาพบำบัด · ทีมฟื้นฟู (PT) เห็นเฉพาะเคสที่ได้รับมอบหมาย", OT: "ทีมฟื้นฟู (OT) · เห็นเฉพาะเคสที่ได้รับมอบหมาย", Cashier: "สัญญา การเงิน ห้องพัก ขายคอร์สทีมฟื้นฟู",
  "Head Nurse": "งานดูแล ห้องพัก ตรวจงาน อนุมัติพนักงานในสาขา และแอปของทีมดูแล", Finance: "ดูและส่งออกข้อมูลการเงินทุกสาขา (ดูอย่างเดียว)", "Branch Admin": "ทุกเมนูของสาขา รวมทีมและสิทธิ์การใช้งาน",
};

/**
 * อนุมัติคนสมัครใหม่: เลือกตำแหน่ง (บอกแอปที่ใช้ได้) · สาขา = ผู้จัดการแก้ไม่ได้ ผู้บริหารย้ายได้ · ไม่อนุมัติ = ยืนยันแล้วลบคำขอ
 *  ทุกครั้งบันทึกในประวัติการแก้ไข (users · approve / reject)
 */
function ApproveDialog({ u, global, branches, onClose, onApprove, onReject }: {
  u: UserRow | null; global: boolean; branches: string[]; onClose: () => void;
  onApprove: (role: Role, branch: string) => Promise<boolean>; onReject: () => Promise<boolean>;
}) {
  const roles: Role[] = global ? [...BRANCH_ROLES, "Finance", "Branch Admin"] : [...BRANCH_ROLES];
  const [role, setRole] = useState<Role>("Nurse");
  const [branch, setBranch] = useState("");
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (u) { setRole(roles.includes(u.access_level as Role) ? (u.access_level as Role) : "Nurse"); setBranch(u.branch_name ?? ""); setAsk(false); } }, [u]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!u) return null;
  const days = waitDays(u.created_at);
  const act = async (f: () => Promise<boolean>) => { setBusy(true); try { if (await f()) onClose(); } finally { setBusy(false); } };
  return (
    <Modal open title={ask ? "ไม่อนุมัติคำขอนี้" : "อนุมัติบัญชี"} onClose={onClose}
      footer={ask
        ? <><button className="btn-soft" onClick={() => setAsk(false)} disabled={busy}>ย้อนกลับ</button><button className="btn-danger" disabled={busy} onClick={() => act(onReject)}>ยืนยัน ไม่อนุมัติ</button></>
        : <><button className="btn-soft apv-no" onClick={() => setAsk(true)} disabled={busy}><Icon name="close" className="h-4 w-4" />ไม่อนุมัติ</button><button className="btn-primary" disabled={busy || !branch} onClick={() => act(() => onApprove(role, branch))}><Icon name="check" className="h-4 w-4" />{busy ? "กำลังบันทึก…" : `อนุมัติเป็น${ROLE_INFO[role].th}`}</button></>}>
      {ask
        ? <p className="apv-confirm">ไม่อนุมัติ <b>{u.full_name}</b> ใช่ไหม · คำขอนี้จะถูกลบ และบันทึกในประวัติการแก้ไข ถ้าสมัครผิด เจ้าตัวสมัครใหม่ได้ด้วยอีเมลเดิม</p>
        : <div className="apv">
          <div className="apv-who"><Avatar kind="staff" id={u.id} name={u.full_name} size={46} /><div><b>{u.full_name}</b><small>{u.email}{u.created_at ? ` · สมัคร ${signedAt(u.created_at)}` : ""}{days >= 2 ? ` · รอ ${days} วัน` : ""}</small></div></div>
          <fieldset><legend>ตำแหน่ง</legend>
            <div className="apv-roles">{roles.map((r) => (
              <label key={r} className={role === r ? "is-on" : ""}>
                <input type="radio" name="apv-role" checked={role === r} onChange={() => setRole(r)} />
                <span><b>{ROLE_INFO[r].th}</b><span className="apv-apps">{appsFor({ role: r, perms: permsFor(r) } as SessionUser).map((a) => <i key={a}>{APPS[a].name}</i>)}</span><small>{ROLE_NOTE[r]}</small></span>
              </label>
            ))}</div>
          </fieldset>
          <div><p className="apv-label">สาขา</p>
            {global
              ? <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="สาขา">{!branches.includes(branch) && <option value={branch}>{branch || "-- เลือกสาขา --"}</option>}{branches.map((b) => <option key={b}>{b}</option>)}</select>
              : <><p className="apv-fixed">{branch}</p><p className="apv-help">ผู้จัดการสาขาอนุมัติได้เฉพาะสาขาตัวเอง ถ้าคนนี้สมัครผิดสาขา กด &quot;ไม่อนุมัติ&quot; แล้วให้สมัครใหม่ หรือแจ้งผู้บริหารให้ย้ายสาขา</p></>}
          </div>
          <p className="apv-help">อนุมัติแล้วเข้าสู่ระบบได้ทันทีด้วยอีเมลและรหัสผ่านที่ตั้งไว้ ปรับสิทธิ์รายคนเพิ่มได้ภายหลังที่เมนู &quot;สิทธิ์การใช้งาน&quot;</p>
        </div>}
    </Modal>
  );
}

/** ชื่อไทยของตำแหน่ง → รหัสตำแหน่งในระบบ (ฟอร์มเลือกเป็นชื่อไทย) */
const roleId = (th: string) => ROLES.find((r) => ROLE_INFO[r].th === th) ?? th;

export function Staff() {
  const branchNames = useBranchNames();
  const { toast, confirm } = useApp();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [me, setMe] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [dlg, setDlg] = useState<{ mode: "add" | "edit"; u?: UserRow } | null>(null);
  const [reset, setReset] = useState<UserRow | null>(null);
  const [newPw, setNewPw] = useState("");
  // เปิดจากแถบต้องจัดการ / แจ้งเตือน / ตัวเลขที่เมนู → ตัวกรอง "รออนุมัติ"
  const [filter, setFilter] = useState(() => takeStaffFilter() ?? "ทั้งหมด");
  const [approve, setApprove] = useState<UserRow | null>(null);
  /** กรองตามตำแหน่ง ("" = ทุกตำแหน่ง) */
  const [roleF, setRoleF] = useState("");
  const [perm, setPerm] = useState<UserRow | null>(null);
  /** ค่าเริ่มต้นของแต่ละตำแหน่ง (จากตาราง สิทธิ์ตามตำแหน่ง) ใช้เทียบในหน้าต่างสิทธิ์รายคน */
  const [roleDefs, setRoleDefs] = useState<Partial<Record<Role, Perm[]>>>({});

  const run = async (body?: object, ok?: string) => {
    try {
      const r = await api.users(body) as { users: UserRow[]; me?: SessionUser };
      setUsers(r.users); if (r.me) setMe(r.me);
      if (ok) toast(ok);
      window.dispatchEvent(new Event(PENDING_EVENT)); // ตัวเลขรออนุมัติที่เมนูอัปเดตทันที
      return true;
    } catch (e) { toast((e as Error).message); return false; }
    finally { setLoading(false); }
  };
  useEffect(() => { run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const global = me?.role === "Global Admin";
  const levels: string[] = (global ? [...ROLES] : BRANCH_ROLES).map(roleTh);
  const branches = global ? ["ทุกสาขา", ...branchNames] : [me?.branch ?? ""];
  const fields: FieldDef[] = [
    { label: "ชื่อ-นามสกุล", required: true },
    { label: "อีเมล (ใช้เข้าสู่ระบบ)", type: "email", required: true },
    ...(dlg?.mode === "add" ? [{ label: "รหัสผ่านเริ่มต้น (อย่างน้อย 8 ตัวอักษร)", type: "password", required: true }] : []),
    { label: "ประเภทสัญญา", options: TYPES },
    { label: "ตำแหน่ง", options: levels, required: true },
    { label: "สาขา", options: branches, required: true },
    { label: "สถานะ", options: STATUSES, required: true },
  ];
  const toForm = (u: UserRow) => [u.full_name, u.email ?? "", u.contract_type ?? "", roleTh(u.access_level), u.branch_name ?? "", u.status];
  const save = async (v: string[]) => {
    const add = dlg?.mode === "add";
    const [full_name, email, ...rest] = v;
    const [password, contract_type, level, branch_name, status] = add ? rest : ["", ...rest];
    const access_level = roleId(level);
    const ok = await run(add ? { action: "create", full_name, email, password, contract_type, access_level, branch_name, status }
      : { action: "update", id: dlg!.u!.id, full_name, email, contract_type, access_level, branch_name, status }, add ? "สร้างบัญชีเรียบร้อย" : "บันทึกข้อมูลสมาชิกเรียบร้อย");
    if (ok) setDlg(null);
  };

  // ค่าเริ่มต้นของฟอร์มต้องคงที่ระหว่างพิมพ์ (FormDialog รีเซตเมื่อ value เปลี่ยน)
  const formValue = useMemo(() => dlg?.mode === "edit" && dlg.u ? toForm(dlg.u) : dlg?.mode === "add" ? ["", "", "", TYPES[0], roleTh("Nurse"), global ? "" : me?.branch ?? "", "ทำงาน"] : undefined, [dlg]); // eslint-disable-line react-hooks/exhaustive-deps
  const byStatus = users.filter((u) => filter === "ทั้งหมด" || u.status === filter);
  const shown = byStatus.filter((u) => !roleF || u.access_level === roleF);
  /** จำนวนคนต่อตำแหน่ง (ตามสถานะที่เลือก) · ตำแหน่งที่ไม่มีใครไม่แสดงในตัวกรอง */
  const roleN = (r: string) => byStatus.filter((u) => u.access_level === r).length;
  const pending = users.filter((u) => u.status === "รออนุมัติ").length;
  return <>
    <PageHeader title="ทีมและสิทธิ์การใช้งาน" sub={global ? "บัญชีเข้าสู่ระบบและสิทธิ์ของทีม" : `บัญชีของทีมสาขา${me?.branch ?? ""}`}
      actions={<><button className="btn-soft" onClick={() => downloadCsv("ผู้ใช้งานระบบ", STAFF_COLS, users.map(toForm))}><CsvIcon /> ส่งออก CSV</button><button className="btn-primary" onClick={() => setDlg({ mode: "add" })}><Icon name="plus" className="h-4 w-4" />สร้างบัญชีสมาชิก</button></>} />
    <Section title="สมาชิกทีม KIN">
      <StatFilter label="กรองตามสถานะ" value={filter} onChange={setFilter} items={[
        { k: "ทั้งหมด", t: "ทั้งหมด", n: users.length, tone: "all" },
        ...STATUSES.map((st) => ({ k: st, t: st, n: users.filter((u) => u.status === st).length, tone: (st === "ทำงาน" ? "good" : st === "รออนุมัติ" ? "warn" : "muted") as "good" | "warn" | "muted" })),
      ]} summary={<>มีบัญชีเข้าระบบ <b>{users.filter((u) => u.email).length}</b> คน</>} />
      <StatFilter label="กรองตามตำแหน่ง" value={roleF} onChange={setRoleF} items={[
        { k: "", t: "ทุกตำแหน่ง", n: byStatus.length, tone: "all" },
        ...[...ROLES].reverse().filter((r) => roleN(r) > 0 || roleF === r).map((r) => ({ k: r, t: ROLE_INFO[r].th, n: roleN(r), tone: "muted" as const })),
      ]} summary={roleF ? <>ตำแหน่ง{ROLE_INFO[roleF as Role]?.th ?? roleF} <b>{shown.length}</b> คน</> : undefined} />
      <DataTable columns={[...STAFF_COLS.slice(0, 3), "ตำแหน่ง", "สิทธิ์", ...STAFF_COLS.slice(4)]} rows={shown.map((u) => [u.full_name, u.email ?? "—", u.contract_type ?? "—", roleTh(u.access_level), u.access_level === "Global Admin" ? "ทุกสิทธิ์" : u.permissions ? `กำหนดเอง ${u.permissions.length} รายการ` : "ตามตำแหน่ง", u.branch_name ?? "—", u.status])}
        empty={loading ? "กำลังโหลดรายชื่อ…" : "ไม่พบสมาชิก"}
        render={(n, col) => (col === 0 && shown[n] ? <span className="flex items-center gap-2.5"><Avatar kind="staff" id={shown[n].id} name={shown[n].full_name} size={32} /><b className="font-semibold">{shown[n].full_name}</b></span>
          : col === 6 && shown[n]?.status === "รออนุมัติ" ? <span className={`apv-wait ${waitDays(shown[n].created_at) >= 2 ? "is-late" : ""}`}>รออนุมัติ<small>{shown[n].created_at ? `สมัคร ${signedAt(shown[n].created_at)}` : ""}{waitDays(shown[n].created_at) >= 2 ? ` · รอ ${waitDays(shown[n].created_at)} วัน` : ""}</small></span> : undefined)}
        onRow={(n) => (shown[n].status === "รออนุมัติ" ? setApprove(shown[n]) : setDlg({ mode: "edit", u: shown[n] }))} rowLabel="กดเพื่อแก้ไขข้อมูลสมาชิก"
        actions={[
          { label: "อนุมัติ", tone: "primary", hidden: (n) => shown[n].status !== "รออนุมัติ", onClick: (n) => setApprove(shown[n]) },
          { label: "แก้ไข", more: true, onClick: (n) => setDlg({ mode: "edit", u: shown[n] }) },
          { label: "สิทธิ์การใช้งาน", more: true, onClick: (n) => setPerm(shown[n]) },
          { label: "รีเซตรหัสผ่าน", more: true, onClick: (n) => { setNewPw(""); setReset(shown[n]); } },
          { label: "ลบบัญชี", danger: true, more: true, onClick: (n) => { const u = shown[n]; confirm({ title: "ลบบัญชีสมาชิก", message: `ต้องการลบบัญชี ${u.full_name} ใช่หรือไม่ บัญชีนี้จะเข้าสู่ระบบไม่ได้อีก`, danger: true, okLabel: "ลบบัญชี", onOk: () => { run({ action: "delete", id: u.id }, "ลบบัญชีเรียบร้อย"); } }); } },
        ]} />
    </Section>
    <div className="mt-5"><RolePerms me={me} onChanged={setRoleDefs} /></div>
    <ApproveDialog u={approve} global={global} branches={branchNames} onClose={() => setApprove(null)}
      onApprove={(role, branch) => run({ action: "approve", id: approve!.id, access_level: role, branch_name: branch }, `อนุมัติ ${approve!.full_name} เป็น${ROLE_INFO[role].th} สาขา${branch}แล้ว`)}
      onReject={() => run({ action: "reject", id: approve!.id }, `ไม่อนุมัติ ${approve!.full_name} · ลบคำขอแล้ว`)} />
    <PermDialog user={perm} me={me} roleDefaults={roleDefs} onClose={() => setPerm(null)}
      onSave={async (list) => { if (perm && await run({ action: "permissions", id: perm.id, permissions: list }, list ? `บันทึกสิทธิ์ของ ${perm.full_name} แล้ว` : `${perm.full_name} กลับไปใช้สิทธิ์ตามตำแหน่งแล้ว`)) setPerm(null); }} />
    <FormDialog open={!!dlg} mode={dlg?.mode ?? "add"} title={dlg?.mode === "edit" ? "แก้ไขสมาชิกทีม" : "สร้างบัญชีสมาชิกทีม KIN"} fields={fields}
      value={formValue}
      onClose={() => setDlg(null)} onSave={save} saveLabel={dlg?.mode === "edit" ? "บันทึก" : "สร้างบัญชี"} />
    <Modal open={!!reset} title={`รีเซตรหัสผ่าน · ${reset?.full_name ?? ""}`} onClose={() => setReset(null)}
      footer={<><button className="btn-soft" onClick={() => setReset(null)}>ยกเลิก</button><button className="btn-primary" onClick={async () => { if (await run({ action: "reset_password", id: reset!.id, password: newPw }, "ตั้งรหัสผ่านใหม่แล้ว แจ้งรหัสให้สมาชิกทราบ")) setReset(null); }}>ตั้งรหัสผ่านใหม่</button></>}>
      <p className="mb-4 text-sm text-gold-600">สมาชิกจะถูกออกจากระบบทุกเครื่อง และต้องเข้าสู่ระบบด้วยรหัสใหม่</p>
      <Field label="รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)" required><input type="text" autoComplete="off" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></Field>
    </Modal>
  </>;
}
