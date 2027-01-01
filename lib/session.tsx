"use client";
import { useCallback, useEffect, useState } from "react";
import type { SessionUser } from "./roles";
import { clearOfflineData, setOfflineOwner } from "./store";
import { setBranchScope } from "./branches";
import { clearPhysioDrafts } from "./physioDraft";

export type { SessionUser };

async function post<T>(url: string, body?: object): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "เกิดข้อผิดพลาด กรุณาลองใหม่"), { data });
  return data as T;
}

export const api = {
  login: (email: string, password: string, remember = true) => post<{ user: SessionUser }>("/api/auth/login", { email, password, remember }),
  register: (b: { name: string; email: string; password: string; branch: string; role: string; website?: string }) => post<{ pending: boolean; user?: SessionUser }>("/api/auth/register", b),
  logout: () => post("/api/auth/logout"),
  changePassword: (current: string, next: string) => post<{ ok: boolean; signedOut?: number }>("/api/auth/password", { current, next }),
  users: (body?: object) => (body ? post<{ users: UserRow[] }>("/api/users", body) : fetch("/api/users", { cache: "no-store" }).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d as { users: UserRow[] }; })),
};

export type UserRow = { id: string; full_name: string; email: string | null; contract_type: string | null; access_level: string; branch_name: string | null; status: string; last_login_at: string | null; permissions: string[] | null; created_at?: string };

/** ออกจากระบบ → เครื่องนี้เลิกรับแจ้งเตือนของบัญชีนี้ (ลบจาก server ก่อน cookie หมด) · ไม่ยกเลิกในเบราว์เซอร์ คนที่เข้าระบบต่อเปิดใช้ได้ทันที */
async function dropPush() {
  try {
    if (!("serviceWorker" in navigator)) return;
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription();
    if (sub) await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "unsubscribe", endpoint: sub.endpoint }) });
  } catch { /* ignore */ }
}

/** ผู้ใช้ล่าสุดที่เข้าสู่ระบบในเครื่องนี้ ใช้เปิดแอปตอนออฟไลน์ (server ยังตรวจ cookie ทุกครั้งที่ส่งข้อมูล) */
const LAST_USER = "kin-user";
const remember = (u: SessionUser | null) => { try { if (u) localStorage.setItem(LAST_USER, JSON.stringify(u)); else localStorage.removeItem(LAST_USER); } catch { /* ignore */ } };
const remembered = (): SessionUser | null => { try { return JSON.parse(localStorage.getItem(LAST_USER) ?? "null"); } catch { return null; } };

/**
 * ผู้ใช้ปัจจุบัน ใช้ร่วมกันทุกส่วนของหน้า: ถาม /api/auth/me ครั้งเดียวแล้วแบ่งคำตอบ (เดิมทุกส่วนที่เรียก useSession ถามเอง ~14 ครั้งต่อการเปิดหน้า)
 *  คำตอบใช้ได้ 30 วินาที (ส่วนที่เปิดใหม่หลังจากนั้นถามใหม่) · server ยังตรวจ cookie ทุกครั้งที่ดึง/ส่งข้อมูลอยู่แล้ว
 */
type Me = { user: SessionUser | null; offline: boolean };
const ME_MS = 30_000;
let me: { at: number; p: Promise<Me> } | null = null;
const meListeners = new Set<(u: SessionUser | null) => void>();
function loadMe(): Promise<Me> {
  if (me && Date.now() - me.at < ME_MS) return me.p;
  const p = fetch("/api/auth/me", { cache: "no-store" })
    .then((r) => r.json())
    .then((d): Me => ({ user: d.user ?? null, offline: false }))
    .catch((): Me => ({ user: remembered(), offline: true })); // ออฟไลน์: ใช้ผู้ใช้ล่าสุดในเครื่อง
  me = { at: Date.now(), p };
  return p;
}
/** เปลี่ยนผู้ใช้ (เข้า/ออกจากระบบ) → ทุกส่วนของหน้าเห็นพร้อมกัน */
function shareMe(u: SessionUser | null) {
  me = { at: Date.now(), p: Promise.resolve({ user: u, offline: false }) };
  meListeners.forEach((f) => f(u));
}

/** สถานะการเข้าสู่ระบบของหน้านี้ (ตรวจจาก cookie ผ่าน /api/auth/me) */
export function useSession() {
  const [user, setUserState] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);
  const apply = useCallback((u: SessionUser | null) => {
    if (u) setOfflineOwner(u.id);
    else clearPhysioDrafts();
    setBranchScope(u);
    remember(u);
    setUserState(u);
  }, []);
  const setUser = useCallback((u: SessionUser | null) => { apply(u); shareMe(u); }, [apply]);
  useEffect(() => {
    let live = true;
    const on = (u: SessionUser | null) => { if (live) apply(u); };
    meListeners.add(on);
    // เปิดแอปทันทีด้วยผู้ใช้ล่าสุดในเครื่อง (ไม่ต้องรอ /api/auth/me) แล้วค่อยยืนยันกับ server · cookie หมด → กลับหน้าเข้าสู่ระบบ
    const last = remembered();
    if (last) { setBranchScope(last); setUserState(last); setReady(true); }
    loadMe()
      .then((m) => { if (!live) return; if (m.offline) { setBranchScope(m.user); setUserState(m.user); } else apply(m.user); })
      .finally(() => { if (live) setReady(true); });
    return () => { live = false; meListeners.delete(on); };
  }, [apply]);
  const logout = useCallback(async () => {
    await dropPush();
    await api.logout().catch(() => {});
    clearOfflineData();
    remember(null);
    me = null;
    setUserState(null);
    window.location.reload();
  }, []);
  return { user, ready, setUser, logout };
}
