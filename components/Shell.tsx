"use client";
import AppSwitcher from "./AppSwitcher";
import InstallButton from "./InstallButton";
import { ReactNode, useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import Icon from "./Icon";
import { NAV, ViewId } from "@/lib/nav";
import { Modal, PrintFooter, PrintLetterhead } from "./ui";
import AlertsBell from "./care/AlertsBell";
import BranchNotice, { BranchBadge, WorkspaceIdentity } from "./BranchNotice";
import { ROLE_INFO, seesAllBranches, SessionUser } from "@/lib/roles";
import { can } from "@/lib/perms";
import { Avatar, AvatarEdit } from "./Avatar";
import { useApp } from "@/lib/app";
import { isIdle, SYNC_ERROR_EVENT } from "@/lib/store";
import { PENDING_EVENT, WAIT_EVENT, wantStaffFilter } from "@/lib/staffIntent";
type Props={view:ViewId;views:ViewId[];onView:(v:ViewId)=>void;user:SessionUser;onLogout:()=>void;onChangePassword:()=>void;children:ReactNode};
/** ลำดับกลุ่มบนเมนูซ้าย · บริหารอยู่บนสุด (เห็นเฉพาะผู้มีสิทธิ์ภาพรวมหรือสาขา) */
const GROUPS=[{id:4,label:"บริหาร",en:"MANAGEMENT"},{id:0,label:"งานดูแล",en:"CARE"},{id:1,label:"ขายและการเงิน",en:"SALES & FINANCE"},{id:3,label:"ทีมงาน",en:"PEOPLE"},{id:2,label:"เครื่องมือและระบบ",en:"TOOLS"}];
export default function Shell({view,views,onView,user,onLogout,onChangePassword,children}:Props) {
  /** เมนูที่บัญชีนี้มีสิทธิ์ (ลิงก์แอปทีมดูแลแสดงเมื่อใช้ KinApp ได้) */
  const nav=NAV.filter(n=>n.kind==="view"?views.includes(n.id):can(user,n.perm))
    .map(n=>n.kind==="view"&&n.id==="staff"&&!can(user,"staff")?{...n,label:"อนุมัติพนักงาน"}:n);
  // รูปโปรไฟล์: กดรูปมุมขวาบน หรือเมนูบัญชีมุมซ้ายล่าง → เปลี่ยนรูป
  const [photoOpen,setPhotoOpen]=useState(false);
  const { toast }=useApp();
  // ระบบปฏิเสธการบันทึก (เช่น ใบนี้มีการรับเงินแล้ว / ไม่มีสิทธิ์) ต้องบอกเหตุผล ไม่ใช่ย้อนค่ากลับเงียบ ๆ · งานประจำวันแสดงในหน้ามอบหมายงานเอง
  useEffect(()=>{
    const onErr=(e:Event)=>{const d=(e as CustomEvent<{key:string;message:string}>).detail;if(d?.message&&!d.key.startsWith("daily-"))toast({type:"warn",title:"บันทึกไม่สำเร็จ",detail:`${d.message} · หน้าจอแสดงข้อมูลล่าสุดจากระบบแล้ว`});};
    window.addEventListener(SYNC_ERROR_EVENT,onErr);
    return()=>window.removeEventListener(SYNC_ERROR_EVENT,onErr);
  },[toast]);
  const [open,setOpen]=useState(false);
  // เมนูซ้ายแบบย่อ (เฉพาะจอคอม) เหลือไอคอน · จำไว้ในเครื่องนี้ · ชี้หรือ Tab ไปที่ไอคอนแล้วขึ้นชื่อเมนู
  const [mini,setMini]=useState(()=>{try{return localStorage.getItem("kin-side")==="mini";}catch{return false;}});
  const [tip,setTip]=useState<{y:number;t:string}|null>(null);
  const fold=()=>{const v=!mini;setMini(v);setTip(null);try{localStorage.setItem("kin-side",v?"mini":"");}catch{/* ไม่มีที่เก็บ */}};
  const showTip=(e:{target:EventTarget})=>{if(!mini)return;const el=(e.target as HTMLElement).closest<HTMLElement>("[data-tip]");if(!el){setTip(null);return;}const b=el.getBoundingClientRect();setTip({y:b.top+b.height/2,t:el.dataset.tip!});};
  const [menu,setMenu]=useState(false);
  const [command,setCommand]=useState(false);
  const [query,setQuery]=useState("");
  const searchRef=useRef<HTMLInputElement>(null);
  const current=nav.find(n=>n.kind==="view"&&n.id===view);
  const group=GROUPS.find(g=>g.id===current?.group);
  // คนสมัครรออนุมัติ (ตัวเลขแดงที่เมนูทีมและสิทธิ์การใช้งาน) · ดึงตอนเปิด ทุก 2 นาทีที่หน้าจอเปิดอยู่ ตอนกลับมาที่หน้าต่าง และหลังอนุมัติ
  const [pendingN,setPendingN]=useState(0);
  const staffMgr=views.includes("staff");
  useEffect(()=>{
    if(!staffMgr)return;
    const load=()=>fetch("/api/users?op=pending",{cache:"no-store"}).then(r=>r.ok?r.json():{n:0}).then(d=>setPendingN(Number(d.n)||0)).catch(()=>{});
    load();
    const t=setInterval(()=>{if(document.visibilityState==="visible"&&!isIdle())load();},120_000);
    window.addEventListener("focus",load);window.addEventListener(PENDING_EVENT,load);
    return()=>{clearInterval(t);window.removeEventListener("focus",load);window.removeEventListener(PENDING_EVENT,load);};
  },[staffMgr]);
  // คนรอเปิดสัญญา (ตัวเลขที่เมนู) · ถามตอนเปิด ตอนกลับมาที่หน้าต่าง (ห่างกันอย่างน้อย 2 นาที) และหลังเปิดสัญญา · ไม่ถามวนตามเวลา
  const [waitN,setWaitN]=useState(0);
  const seesWait=views.includes("wait_contracts");
  useEffect(()=>{
    if(!seesWait)return;
    let last=0,t:ReturnType<typeof setTimeout>|undefined;
    const load=()=>{last=Date.now();fetch("/api/wait-contract?op=n",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{if(d)setWaitN(Number(d.n)||0);}).catch(()=>{});};
    const focus=()=>{if(Date.now()-last>120_000)load();};
    const changed=(e:Event)=>{const n=(e as CustomEvent<number|null>).detail;if(typeof n==="number"){last=Date.now();setWaitN(n);}else{clearTimeout(t);t=setTimeout(load,3000);}};
    load();
    window.addEventListener("focus",focus);window.addEventListener(WAIT_EVENT,changed);
    return()=>{clearTimeout(t);window.removeEventListener("focus",focus);window.removeEventListener(WAIT_EVENT,changed);};
  },[seesWait]);
  const navigate=(v:ViewId)=>{if(v==="staff"&&pendingN>0)wantStaffFilter("รออนุมัติ");onView(v);setOpen(false);setCommand(false);setQuery("");};
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key==="k"){e.preventDefault();setCommand(v=>!v);}if(e.key==="Escape"){setOpen(false);setMenu(false);}};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[]);
  useEffect(()=>{if(command)searchRef.current?.focus();},[command]);
  useEffect(()=>{if(!open)return;const old=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{document.body.style.overflow=old;};},[open]);
  const sidebar=<div className="sidebar-inner"><a href={typeof window!=="undefined"&&window.location.pathname==="/console"?"/console":"/"} className="sidebar-brand"><Image src="/logo-mark.png" alt="KIN" width={43} height={34} /><div><span className="sidebar-wordmark">KIN<span>care</span></span><span className="sidebar-brand-caption">ระบบจัดการ</span></div></a><button type="button" className="sidebar-fold" data-tip="กางเมนู" aria-expanded={!mini} aria-label={mini?"กางเมนู":"ย่อเมนู"} title={mini?undefined:"ย่อเมนูเหลือไอคอน ได้พื้นที่ทำงานกว้างขึ้น"} onClick={fold}><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={mini?"m3.5 4 4 4-4 4M8.5 4l4 4-4 4":"m12.5 4-4 4 4 4M7.5 4l-4 4 4 4"} /></svg><span>{mini?"กาง":"ย่อ"}</span></button><WorkspaceIdentity user={user} /><nav className="sidebar-nav" aria-label="เมนูหลัก" onScroll={()=>setTip(null)}>{GROUPS.filter(g=>nav.some(n=>n.group===g.id)).map(g=><div key={g.id} className="nav-group"><p className="nav-group-title">{g.label}<span>{g.en}</span></p>{nav.filter(n=>n.group===g.id).map(n=>n.kind==="view"?<button key={n.id} data-tip={n.label} className={`nav-item ${view===n.id?"is-active":""}`} aria-current={view===n.id?"page":undefined} onClick={()=>navigate(n.id)}><Icon name={n.icon} /><span>{n.label}</span>{n.id==="staff"&&pendingN>0?<span className="nav-count" aria-label={`สมัครใหม่รออนุมัติ ${pendingN} คน`}>{pendingN}</span>:n.id==="wait_contracts"&&waitN>0?<span className="nav-count is-calm" aria-label={`รอเปิดสัญญา ${waitN} คน`}>{waitN}</span>:view===n.id&&<span className="active-dot" />}</button>:<Link key={n.label} data-tip={n.label} className="nav-item" href={n.href} target={n.href.startsWith("/") ? undefined : "_blank"} rel={n.href.startsWith("/") ? undefined : "noreferrer"} onClick={() => setOpen(false)}><Icon name={n.icon} /><span>{n.label}</span>{!n.href.startsWith("/") && <Icon name="external" className="nav-external" />}</Link>)}</div>)}</nav><div className="sidebar-bottom"><div className="sidebar-note"><Icon name="heart" className="h-4 w-4" /><span>A little more care, every day.</span></div><InstallButton name="KIN Care" className="side-install" /><div className="account-wrap">{menu&&<div className="account-menu"><button onClick={()=>{setMenu(false);setPhotoOpen(true);}}><Icon name="camera" />เปลี่ยนรูปโปรไฟล์</button><button onClick={()=>{setMenu(false);onChangePassword();}}><Icon name="lock" />เปลี่ยนรหัสผ่าน</button><button onClick={onLogout}><Icon name="logout" />ออกจากระบบ</button></div>}<button className="account-button" data-tip={user.name} aria-expanded={menu} onClick={()=>setMenu(!menu)}><Avatar kind="staff" id={user.id} name={user.name} size={36} className="account-photo" /><span><strong>{user.name}</strong><small>{ROLE_INFO[user.role].th}{user.role!=="Global Admin"?` · ${user.branch}`:""}</small></span><Icon name="chevron" className={`ml-auto h-4 w-4 ${menu?"rotate-180":""}`} /></button></div></div></div>;
  return <div className={`app-shell ${mini?"is-mini":""}`}><aside className="desktop-sidebar" onMouseOver={showTip} onFocus={showTip} onMouseLeave={()=>setTip(null)} onBlur={()=>setTip(null)} onClick={()=>setTip(null)}>{sidebar}</aside>{mini&&tip&&<span className="side-tip" style={{top:tip.y}} aria-hidden>{tip.t}</span>}{open&&<div className="mobile-drawer"><button className="drawer-scrim" aria-label="ปิดเมนู" onClick={()=>setOpen(false)} /><aside><button className="drawer-close icon-button" aria-label="ปิดเมนู" onClick={()=>setOpen(false)}><Icon name="close" /></button>{sidebar}</aside></div>}<div className="app-body"><header className="topbar"><div className="flex min-w-0 items-center gap-3"><button className="icon-button relative lg:hidden" onClick={()=>setOpen(true)} aria-label={pendingN>0?`เปิดเมนู · สมัครใหม่รออนุมัติ ${pendingN} คน`:"เปิดเมนู"}><Icon name="menu" />{pendingN>0&&<i className="menu-dot" aria-hidden />}</button><span className="topbar-section">{group?.label}</span><span className="topbar-slash">/</span><span className="topbar-current">{current?.label}</span></div><div className="flex items-center gap-3"><BranchBadge user={user} />{(can(user,"health_logs")||can(user,"residents"))&&<AlertsBell />}<AppSwitcher user={user} current="console" /><button className="command-trigger" aria-label="ค้นหาเมนู" onClick={()=>setCommand(true)}><Icon name="search" className="h-4 w-4" /><span>ค้นหาเมนู</span><kbd>Ctrl K</kbd></button><button type="button" className="topbar-avatar topbar-photo" title={`${user.name} · เปลี่ยนรูปโปรไฟล์`} aria-label="เปลี่ยนรูปโปรไฟล์" onClick={()=>setPhotoOpen(true)}><Avatar kind="staff" id={user.id} name={user.name} size={36} /></button></div></header><main className="workspace-main" key={view}><PrintLetterhead title={current?.label} className="page-letterhead" /><BranchNotice user={user} />{children}<PrintFooter /></main><footer className="workspace-footer"><span>KIN CARE MANAGEMENT</span><span>ด้วยความใส่ใจ ในทุกรายละเอียด <span className="footer-star">✳</span></span></footer></div><Modal open={photoOpen} title="รูปโปรไฟล์" onClose={()=>setPhotoOpen(false)} footer={<button className="btn-primary" onClick={()=>setPhotoOpen(false)}>เสร็จ</button>}><AvatarEdit kind="staff" id={user.id} name={user.name} size={96} onDone={(m)=>toast(m)} title={<span className="ka-me-name"><b>{user.name}</b><small>{ROLE_INFO[user.role].th}{user.role!=="Global Admin"?` · ${user.branch}`:""}</small></span>} /></Modal><Modal open={command} title="ไปที่พื้นที่ทำงาน" onClose={()=>setCommand(false)}><div className="command-search"><Icon name="search" /><input ref={searchRef} value={query} onChange={e=>setQuery(e.target.value)} placeholder="ค้นหาชื่อเมนู เช่น สาขา ผู้สูงอายุ" aria-label="ค้นหาเมนู" /></div><div className="command-results">{nav.filter(n=>n.kind==="view"&&n.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(n=>n.kind==="view"&&<button key={n.id} onClick={()=>navigate(n.id)}><Icon name={n.icon} /><span>{n.label}</span><Icon name="arrow" className="ml-auto h-4 w-4" /></button>)}{!nav.some(n=>n.kind==="view"&&n.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))&&<p className="p-5 text-center text-gold-500">ไม่พบเมนูที่ค้นหา</p>}</div></Modal></div>;
}

