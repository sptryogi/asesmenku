"use client";

import { useEffect, useState } from "react";
import { Brand } from "./Logo";
import { api, post, type Role } from "./ui";

type Mode = "masuk" | "admin" | "pelihat";

export default function Login({ onDone }: { onDone: (r: Role, name: string) => void }) {
  const [mode, setMode] = useState<Mode>("masuk");
  const [f, setF] = useState({ user: "", pin: "", name: "", program: "" });
  const [progs, setProgs] = useState<{ id: number; name: string }[]>([]);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ programs: { id: number; name: string }[] }>("/api/auth/programs").then((r) => r.ok && setProgs(r.data.programs)); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setOk("");
    if (mode === "masuk") {
      const r = await post<{ role: Role; name: string }>("/api/auth/login", { user: f.user, pin: f.pin });
      if (r.ok) onDone(r.data.role, r.data.name); else setErr(r.error ?? "Gagal masuk.");
    } else {
      const body = mode === "admin" ? { type: "admin", name: f.name, pin: f.pin } : { type: "viewer", name: f.name, user: f.user, program: Number(f.program), pin: f.pin };
      const r = await post<{ message: string }>("/api/auth/register", body);
      if (r.ok) { setOk(r.data.message); setF({ user: "", pin: "", name: "", program: "" }); } else setErr(r.error ?? "Gagal mendaftar.");
    }
    setBusy(false);
  }

  const title = mode === "masuk" ? "Masuk ke akun Anda" : mode === "admin" ? "Pendaftaran admin" : "Pendaftaran pelihat";
  const sub = mode === "masuk" ? "Gunakan user dan PIN Anda." : mode === "admin" ? "Isi nama dan PIN pribadi. Setelah disetujui, masuk dengan user admin dan PIN ini." : "Pilih program yang ingin Anda pantau.";
  return (
    <main className="lg-wrap">
      <style>{CSS}</style>
      <section className="lg-hero" aria-hidden="true">
        <Brand size={46} />
        <h1>Asesmen membaca,<br />rapi dan konsisten.</h1>
        <p>Baca lembar jawaban, koreksi, lalu nilai dengan acuan buku. Semua tersimpan per program dan per minggu.</p>
        <ul>
          <li>Pembacaan lembar jawaban otomatis</li>
          <li>Koreksi admin sebelum penilaian</li>
          <li>Rekap dan laporan siap unduh</li>
        </ul>
      </section>
      <section className="lg-panel">
        <div className="lg-card">
          <div className="lg-brand-m"><Brand size={40} /></div>
          <div className="lg-tabs" role="tablist">
            {([["masuk", "Masuk"], ["admin", "Daftar admin"], ["pelihat", "Daftar pelihat"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? "on" : ""} onClick={() => { setMode(k); setErr(""); setOk(""); }}>{l}</button>
            ))}
          </div>
          <h2>{title}</h2>
          <p className="lg-sub">{sub}</p>
          <form onSubmit={submit} className="lg-form">
            {mode !== "masuk" && <label>Nama lengkap<input className="input" value={f.name} onChange={set("name")} autoComplete="name" /></label>}
            {mode !== "admin" && <label>User<input className="input" value={f.user} onChange={set("user")} autoCapitalize="none" autoComplete="username" placeholder={mode === "masuk" ? "" : "huruf kecil/angka, min. 3 karakter"} /></label>}
            {mode === "pelihat" && (
              <label>Program
                <select className="input" value={f.program} onChange={set("program")}>
                  <option value="">Pilih program…</option>
                  {progs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
            <label>PIN<input className="input" type="password" inputMode="numeric" value={f.pin} onChange={set("pin")} autoComplete={mode === "masuk" ? "current-password" : "new-password"} placeholder={mode === "masuk" ? "" : "4–12 angka"} /></label>
            <button className="btn primary lg-submit" disabled={busy || !f.pin || (mode === "masuk" ? !f.user : !f.name || (mode === "pelihat" && (!f.user || !f.program)))}>{busy ? "Memproses…" : mode === "masuk" ? "Masuk" : "Kirim pendaftaran"}</button>
          </form>
          {ok && <div className="notice ok" role="status" style={{ marginTop: 14 }}>{ok}</div>}
          {err && <div className="notice err" role="alert" style={{ marginTop: 14 }}>{err}</div>}
          {mode !== "masuk" && !ok && <p className="lg-note">Setelah mendaftar, akun baru aktif setelah disetujui. {mode === "pelihat" ? "Program harus sudah dibuat admin." : "PIN tidak boleh sama dengan admin lain."}</p>}
        </div>
      </section>
    </main>
  );
}

const CSS = `
.lg-wrap{min-height:100vh;display:grid;grid-template-columns:1.05fr 1fr;background:var(--surface)}
.lg-hero{background:linear-gradient(150deg,#312e81 0%,#4f46e5 55%,#0d9488 130%);color:#fff;padding:56px 56px;display:flex;flex-direction:column;justify-content:center;gap:18px}
.lg-hero .brand{color:#fff}
.lg-hero h1{font-family:var(--font-head);font-size:2.3rem;line-height:1.15;margin:18px 0 0;color:#fff}
.lg-hero p{margin:0;max-width:440px;color:#e0e7ff;font-size:1.02rem;line-height:1.55}
.lg-hero ul{list-style:none;padding:0;margin:8px 0 0;display:grid;gap:10px}
.lg-hero li{padding-left:28px;position:relative;color:#eef2ff}
.lg-hero li::before{content:"";position:absolute;left:0;top:3px;width:16px;height:16px;border-radius:50%;background:rgba(255,255,255,.2) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 8.5l2.7 2.7L12 5.5' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/16px no-repeat}
.lg-panel{display:flex;align-items:center;justify-content:center;padding:32px 20px;background:var(--bg)}
.lg-card{width:100%;max-width:420px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow-md);padding:28px}
.lg-brand-m{display:none;justify-content:center;margin-bottom:16px}
.lg-tabs{display:grid;grid-template-columns:repeat(3,1fr);background:var(--surface-2);border-radius:12px;padding:4px;gap:4px;margin-bottom:22px}
.lg-tabs button{border:0;background:transparent;border-radius:9px;padding:9px 6px;font:inherit;font-size:.86rem;font-weight:700;color:var(--muted);cursor:pointer}
.lg-tabs button.on{background:var(--surface);color:var(--primary);box-shadow:var(--shadow)}
.lg-tabs button:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
.lg-card h2{font-family:var(--font-head);font-size:1.45rem;margin:0 0 4px;color:var(--text)}
.lg-sub{margin:0 0 18px;color:var(--muted);font-size:.92rem;line-height:1.45}
.lg-form{display:grid;gap:14px}
.lg-form label{display:grid;gap:6px;font-size:.84rem;font-weight:700;color:var(--text)}
.lg-form .input{width:100%;font-weight:400}
.lg-submit{width:100%;justify-content:center;padding:12px;font-size:1rem;margin-top:4px}
.lg-note{margin:14px 0 0;font-size:.82rem;color:var(--muted);line-height:1.45}
@media (max-width:860px){.lg-wrap{grid-template-columns:1fr}.lg-hero{display:none}.lg-brand-m{display:flex}.lg-panel{align-items:flex-start;padding-top:40px;min-height:100vh}}
`;
