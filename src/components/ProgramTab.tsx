"use client";

import { useState } from "react";
import { Notice, del, patch, post, toMsg, useApp, type Msg } from "./ui";

type Form = { id?: number; name: string; from: number; to: number };

export default function ProgramTab({ onPick }: { onPick: (id: number) => void }) {
  const { programs, program, reload, go } = useApp();
  const [form, setForm] = useState<Form | null>(programs.length ? null : { name: "", from: 1, to: 10 });
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!form) return;
    setBusy(true);
    const body = { id: form.id, name: form.name, week_from: form.from, week_to: form.to };
    const r = form.id ? await patch("/api/programs", body) : await post("/api/programs", body);
    setBusy(false);
    if (!r.ok) return setMsg(toMsg(r));
    await reload();
    if (!form.id && r.data?.id) onPick(r.data.id);
    setForm(null);
    setMsg({ kind: "ok", text: form.id ? "Program diperbarui." : "Program dibuat. Lanjut: unggah data murid." });
    if (!form.id) go("murid");
  }

  async function remove(id: number, name: string) {
    if (!confirm(`Hapus program "${name}" beserta SEMUA data murid, soal, dan hasil penilaiannya? Tindakan ini tidak bisa dibatalkan.`)) return;
    const r = await del(`/api/programs?id=${id}`);
    setMsg(toMsg(r, "Program dihapus."));
    await reload();
  }

  return (
    <>
      <div className="hero">
        <h1>Program Asesmen</h1>
        <p>Tentukan rentang minggu program. Tidak ada jadwal: pengerjaan bisa dimulai kapan saja dan dari minggu ke berapa pun.</p>
      </div>
      <Notice m={msg} onClose={() => setMsg(null)} />

      {form ? (
        <div className="card hl">
          <h2>{form.id ? "Ubah program" : "Buat program baru"}</h2>
          <div className="fields">
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="f" htmlFor="pn">Nama program</label>
              <input id="pn" className="input" value={form.name} placeholder="mis. Literasi Semester Ganjil 2026" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="f" htmlFor="pf">Mulai dari minggu ke-</label>
              <input id="pf" className="input" type="number" min={1} max={200} value={form.from} onChange={(e) => setForm({ ...form, from: Number(e.target.value) })} />
            </div>
            <div>
              <label className="f" htmlFor="pt">Sampai minggu ke-</label>
              <input id="pt" className="input" type="number" min={1} max={200} value={form.to} onChange={(e) => setForm({ ...form, to: Number(e.target.value) })} />
            </div>
          </div>
          <p className="small muted">Contoh: program yang sudah berjalan sampai minggu ke-7 dan akan dinilai sampai minggu ke-12 → isi 1 sampai 12. Rentang bisa diubah nanti.</p>
          <div className="row">
            <button className="btn primary" disabled={busy || !form.name.trim()} onClick={save}>{busy ? "Menyimpan…" : "Simpan"}</button>
            {programs.length > 0 && <button className="btn" onClick={() => setForm(null)}>Batal</button>}
          </div>
        </div>
      ) : (
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="btn primary" onClick={() => setForm({ name: "", from: 1, to: 10 })}>+ Program baru</button>
        </div>
      )}

      {programs.map((p) => (
        <div key={p.id} className={`card ${program?.id === p.id ? "hl" : ""}`}>
          <div className="row between">
            <div>
              <h3 style={{ marginBottom: 2 }}>{p.name} {program?.id === p.id && <span className="pill info">aktif</span>}</h3>
              <div className="small muted">Minggu {p.week_from} – {p.week_to} · {p.students} murid · minggu bernilai: {p.weeks_done.length ? p.weeks_done.map((w) => `M${w}`).join(", ") : "belum ada"}</div>
            </div>
            <div className="row">
              {program?.id !== p.id && <button className="btn sm" onClick={() => onPick(p.id)}>Pakai program ini</button>}
              <button className="btn sm" onClick={() => setForm({ id: p.id, name: p.name, from: p.week_from, to: p.week_to })}>Ubah</button>
              <button className="btn sm danger" onClick={() => remove(p.id, p.name)}>Hapus</button>
            </div>
          </div>
        </div>
      ))}
    </>
  );
}
