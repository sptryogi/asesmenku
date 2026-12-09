"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Program } from "@/lib/types";

export type Role = "operator" | "viewer" | "superadmin";
export type Ctx = { program: Program | null; programs: Program[]; reload: () => Promise<void>; go: (tab: string) => void; role: Role; me: string };
export const AppCtx = createContext<Ctx>({ program: null, programs: [], reload: async () => {}, go: () => {}, role: "viewer", me: "" });
export const useApp = () => useContext(AppCtx);

export type Msg = { kind: "ok" | "err" | "warn" | "info"; text: string; items?: string[] } | null;

/** fetch JSON yang tidak melempar: selalu mengembalikan {ok:false,error} bila gagal. */
export async function api<T = any>(url: string, init?: RequestInit): Promise<{ ok: boolean; error?: string; details?: string[]; data: T }> {
  try {
    const r = await fetch(url, init);
    const j = await r.json().catch(() => null);
    if (r.status === 401 && !url.startsWith("/api/auth/")) {
      location.reload(); // sesi berakhir / akun dinonaktifkan -> tampilkan halaman masuk
      return { ok: false, error: "Silakan masuk kembali.", data: j };
    }
    if (!r.ok || (j && j.ok === false)) return { ok: false, error: j?.error ?? `Gagal (kode ${r.status}).`, details: j?.details, data: j };
    return { ok: true, data: j as T, ...(j?.warnings ? { details: j.warnings } : {}) };
  } catch {
    return { ok: false, error: "Tidak dapat terhubung ke server. Periksa koneksi internet.", data: null as T };
  }
}
export const post = <T = any>(url: string, body: unknown) => api<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
export const patch = <T = any>(url: string, body: unknown) => api<T>(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
export const del = (url: string) => api(url, { method: "DELETE" });

export function Notice({ m, onClose }: { m: Msg; onClose?: () => void }) {
  if (!m) return null;
  return (
    <div className={`notice ${m.kind}`} role={m.kind === "err" ? "alert" : "status"}>
      <div className="row between" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
        <span>{m.text}</span>
        {onClose && <button className="btn sm" style={{ minHeight: 26, padding: "0 10px" }} onClick={onClose} aria-label="Tutup">×</button>}
      </div>
      {m.items && m.items.length > 0 && <ul>{m.items.slice(0, 60).map((x, i) => <li key={i}>{x}</li>)}{m.items.length > 60 && <li>…dan {m.items.length - 60} lainnya</li>}</ul>}
    </div>
  );
}

export const toMsg = (r: { ok: boolean; error?: string; details?: string[]; data: any }, okText?: string): Msg =>
  r.ok ? { kind: r.details?.length ? "warn" : "ok", text: okText ?? r.data?.message ?? "Berhasil.", items: r.details } : { kind: "err", text: r.error ?? "Gagal.", items: r.details };

export function Pill({ kind, children }: { kind?: "ok" | "bad" | "warn" | "info"; children: ReactNode }) {
  return <span className={`pill ${kind ?? ""}`}>{children}</span>;
}

export const LevelBadge = ({ level }: { level: string }) => <span className={`badge ${level}`}>{level}</span>;

/** Pemilih minggu (chip) di dalam rentang program, dengan keterangan status kecil di bawah angka. */
export function WeekChips({ from, to, value, onChange, sub }: { from: number; to: number; value: number | null; onChange: (w: number) => void; sub?: (w: number) => string }) {
  const ws = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return (
    <div className="chips" role="tablist" aria-label="Pilih minggu">
      {ws.map((w) => (
        <button key={w} role="tab" aria-selected={value === w} className={`chip ${value === w ? "on" : ""}`} onClick={() => onChange(w)}>
          Minggu {w}
          {sub && <small>{sub(w) || " "}</small>}
        </button>
      ))}
    </div>
  );
}

/** Pilihan minggu tersimpan per program di localStorage (aman bila storage tidak tersedia). */
export function useWeek(program: Program | null, key: string): [number | null, (w: number) => void] {
  const [w, setW] = useState<number | null>(null);
  useEffect(() => {
    if (!program) return setW(null);
    let v: number | null = null;
    try {
      const s = Number(localStorage.getItem(`ak:${key}:${program.id}`));
      if (Number.isInteger(s) && s >= program.week_from && s <= program.week_to) v = s;
    } catch {}
    setW(v ?? program.week_from);
  }, [program?.id, program?.week_from, program?.week_to, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = useCallback(
    (x: number) => {
      setW(x);
      try {
        if (program) localStorage.setItem(`ak:${key}:${program.id}`, String(x));
      } catch {}
    },
    [program, key],
  );
  return [w, set];
}

export function useInterval(fn: () => void, ms: number | null) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (ms === null) return;
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export const fmtEta = (s: number) => (s < 60 ? `${s} detik` : `${Math.ceil(s / 60)} menit`);
