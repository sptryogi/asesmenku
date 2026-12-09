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

  return (
    <main className="container main" style={{ maxWidth: 480 }}>
      <div style={{ textAlign: "center", margin: "30px 0 18px" }}><Brand size={52} /></div>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          {([["masuk", "Masuk"], ["admin", "Daftar admin"], ["pelihat", "Daftar pelihat"]] as const).map(([k, l]) => (
            <button key={k} type="button" className={`btn sm ${mode === k ? "primary" : ""}`} onClick={() => { setMode(k); setErr(""); setOk(""); }}>{l}</button>
          ))}
        </div>
        <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
          {mode !== "masuk" && <input className="input" placeholder="Nama lengkap" value={f.name} onChange={set("name")} aria-label="Nama lengkap" autoComplete="name" />}
          {mode !== "admin" && <input className="input" placeholder={mode === "masuk" ? "User (admin / user pelihat)" : "User untuk masuk (huruf kecil/angka)"} value={f.user} onChange={set("user")} aria-label="User" autoCapitalize="none" autoComplete="username" />}
          {mode === "pelihat" && (
            <select className="input" value={f.program} onChange={set("program")} aria-label="Program yang dilihat">
              <option value="">Pilih program yang ingin dilihat…</option>
              {progs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <input className="input" type="password" inputMode="numeric" placeholder={mode === "masuk" ? "PIN" : "PIN (4–12 angka)"} value={f.pin} onChange={set("pin")} aria-label="PIN" autoComplete={mode === "masuk" ? "current-password" : "new-password"} />
          <button className="btn primary" disabled={busy || !f.pin || (mode === "masuk" ? !f.user : !f.name || (mode === "pelihat" && (!f.user || !f.program)))}>{busy ? "Memproses…" : mode === "masuk" ? "Masuk" : "Kirim pendaftaran"}</button>
        </form>
        {mode === "admin" && <p className="small muted" style={{ marginTop: 8 }}>Admin masuk dengan user <b>admin</b> dan PIN pribadi. Pendaftaran perlu disetujui superadmin. PIN tidak boleh sama dengan admin lain.</p>}
        {mode === "pelihat" && <p className="small muted" style={{ marginTop: 8 }}>Pelihat hanya dapat melihat dan mengunduh program yang dipilih. Pendaftaran perlu disetujui admin. Program harus sudah dibuat admin.</p>}
        {ok && <div className="notice ok" role="status" style={{ marginTop: 10 }}>{ok}</div>}
        {err && <div className="notice err" role="alert" style={{ marginTop: 10 }}>{err}</div>}
      </div>
    </main>
  );
}
