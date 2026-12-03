"use client";

import { useCallback, useEffect, useState } from "react";
import type { Program } from "@/lib/types";
import AsesmenTab from "./AsesmenTab";
import BukuTab from "./BukuTab";
import { Brand } from "./Logo";
import MuridTab from "./MuridTab";
import ProgramTab from "./ProgramTab";
import RekapTab from "./RekapTab";
import { AppCtx, api, post, type Role } from "./ui";

const TABS = [
  { id: "asesmen", label: "Asesmen", d: "M9 11l3 3 8-8M4 12v7a1 1 0 001 1h14a1 1 0 001-1v-5" },
  { id: "program", label: "Program", d: "M4 6h16M4 12h16M4 18h10" },
  { id: "murid", label: "Murid", d: "M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 20a8 8 0 0116 0" },
  { id: "buku", label: "Pustaka Buku", d: "M12 6v14M12 6C10 4 6 4 3 5v14c3-1 7-1 9 1 2-2 6-2 9-1V5c-3-1-7-1-9 1z" },
  { id: "rekap", label: "Rekap", d: "M5 20V10M12 20V4M19 20v-7" },
] as const;
const VIEWER_TABS = ["asesmen", "rekap"];
type TabId = (typeof TABS)[number]["id"];

export default function App() {
  const [tab, setTab] = useState<TabId>("asesmen");
  const [programs, setPrograms] = useState<Program[]>([]);
  const [pid, setPid] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  const [needPin, setNeedPin] = useState(false);

  const reload = useCallback(async () => {
    const r = await api<Program[]>("/api/programs");
    if (!r.ok) {
      setErr(r.error ?? "Gagal memuat.");
      setLoaded(true);
      return;
    }
    setErr("");
    setPrograms(r.data);
    setPid((cur) => {
      let saved: number | null = null;
      try {
        saved = Number(localStorage.getItem("ak:program")) || null;
      } catch {}
      const want = cur ?? saved;
      return r.data.find((p) => p.id === want)?.id ?? r.data[0]?.id ?? null;
    });
    setLoaded(true);
  }, []);

  useEffect(() => {
    api<{ role: Role | null; pin: boolean }>("/api/role").then((r) => { setRole(r.ok ? r.data.role : null); setNeedPin(!!r.data?.pin); });
  }, []);

  useEffect(() => {
    if (!role) return;
    reload();
    const h = location.hash.replace("#", "") as TabId;
    if (TABS.some((t) => t.id === h)) setTab(h);
  }, [reload, role]);

  const go = (t: string) => {
    if (!TABS.some((x) => x.id === t) || (role === "viewer" && !VIEWER_TABS.includes(t))) return;
    setTab(t as TabId);
    history.replaceState(null, "", `#${t}`);
    window.scrollTo({ top: 0 });
  };
  const program = programs.find((p) => p.id === pid) ?? null;
  const tabs = role === "viewer" ? TABS.filter((t) => VIEWER_TABS.includes(t.id)) : TABS;
  const pick = async (r: Role | null, pin?: string) => {
    const x = await post("/api/role", { role: r, pin });
    if (!x.ok) return x.error ?? "Gagal.";
    setRole(r);
    if (!r) { setPrograms([]); setPid(null); setLoaded(false); }
    if (r === "viewer" && !VIEWER_TABS.includes(tab)) setTab("asesmen");
    return "";
  };

  if (role === undefined) return <main className="container main"><p className="muted">Memuat…</p></main>;
  if (role === null) return <RolePicker needPin={needPin} onPick={pick} />;

  return (
    <AppCtx.Provider value={{ program, programs, reload, go, role }}>
      <header className="site-header">
        <div className="container">
          <div className="bar-top">
            <Brand size={38} />
            {programs.length > 0 && (
              <div className="prog-pick">
                <label className="small muted" htmlFor="progsel">Program</label>
                <select
                  id="progsel"
                  className="input sm"
                  value={pid ?? ""}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setPid(v);
                    try {
                      localStorage.setItem("ak:program", String(v));
                    } catch {}
                  }}
                >
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="prog-pick">
              <span className={`pill ${role === "operator" ? "info" : ""}`}>{role === "operator" ? "Pemroses" : "Pelihat"}</span>
              <button className="btn sm" onClick={() => pick(null)}>Ganti peran</button>
            </div>
          </div>
          <nav className="tabs" aria-label="Menu utama">
            {tabs.map((t) => (
              <button key={t.id} className={`tab ${tab === t.id ? "on" : ""}`} aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.d} /></svg>
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="container main">
        {err && <div className="notice err" role="alert">{err}</div>}
        {!loaded ? (
          <p className="muted">Memuat…</p>
        ) : (
          <>
            {tab === "asesmen" && <AsesmenTab />}
            {role === "operator" && tab === "program" && <ProgramTab onPick={(id) => { setPid(id); try { localStorage.setItem("ak:program", String(id)); } catch {} }} />}
            {role === "operator" && tab === "murid" && <MuridTab />}
            {role === "operator" && tab === "buku" && <BukuTab />}
            {tab === "rekap" && <RekapTab />}
          </>
        )}
      </main>
    </AppCtx.Provider>
  );
}

function RolePicker({ needPin, onPick }: { needPin: boolean; onPick: (r: Role, pin?: string) => Promise<string> }) {
  const [pin, setPin] = useState("");
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (r: Role) => {
    setBusy(true);
    setErr(await onPick(r, pin));
    setBusy(false);
  };
  return (
    <main className="container main" style={{ maxWidth: 560 }}>
      <div style={{ textAlign: "center", margin: "30px 0 18px" }}><Brand size={52} /></div>
      <div className="card">
        <h1 style={{ fontSize: 22, marginBottom: 4 }}>Masuk sebagai</h1>
        <p className="small muted">Pilih peran Anda. Anda dapat menggantinya kapan saja lewat tombol “Ganti peran”.</p>
        <button className="btn primary" style={{ width: "100%", justifyContent: "flex-start", textAlign: "left", padding: 14, height: "auto", marginTop: 10, borderRadius: 14, fontWeight: 400 }} disabled={busy} onClick={() => (needPin ? setAsk(true) : go("operator"))}>
          <span><b>Pemroses</b><br /><span className="small" style={{ opacity: 0.9 }}>Membuat program, unggah murid/buku/soal/scan, mengoreksi dan menilai ulang.</span></span>
        </button>
        {ask && (
          <form className="row" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); go("operator"); }}>
            <input className="input" type="password" inputMode="numeric" autoFocus placeholder="PIN pemroses" value={pin} onChange={(e) => setPin(e.target.value)} aria-label="PIN pemroses" style={{ maxWidth: 220 }} />
            <button className="btn primary" disabled={busy || !pin}>Masuk</button>
          </form>
        )}
        <button className="btn" style={{ width: "100%", justifyContent: "flex-start", textAlign: "left", padding: 14, height: "auto", marginTop: 10, borderRadius: 14, fontWeight: 400 }} disabled={busy} onClick={() => go("viewer")}>
          <span><b>Pelihat</b><br /><span className="small muted">Hanya melihat progres mingguan, hasil, dan rekap; boleh mengunduh Folder Asli &amp; Hasil Penilaian.</span></span>
        </button>
        {err && <div className="notice err" role="alert" style={{ marginTop: 10 }}>{err}</div>}
      </div>
    </main>
  );
}
