"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LEVELS, type Student } from "@/lib/types";
import { Empty, LevelBadge, Notice, api, del, patch, toMsg, useApp, type Msg } from "./ui";

export default function MuridTab() {
  const { program, reload, go } = useApp();
  const [rows, setRows] = useState<Student[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [lv, setLv] = useState("");
  const [ord, setOrd] = useState<"nis" | "nama">("nis");
  const [drv, setDrv] = useState(false);
  const [pick, setPick] = useState<{ path: string; url: string; files: { id: string; name: string; size: number }[] } | null>(null);
  useEffect(() => { api<{ on: boolean }>("/api/drive/list").then((r) => setDrv(!!(r.ok && r.data.on))); }, []);
  const file = useRef<HTMLInputElement>(null);
  const [nw, setNw] = useState({ nis: "", name: "", kelas: "", level: "Pemula" });

  const load = useCallback(async () => {
    if (!program) return setRows([]);
    const r = await api<Student[]>(`/api/students?program=${program.id}`);
    if (r.ok) setRows(r.data);
  }, [program]);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const f = q.trim().toLowerCase();
    const l = rows.filter((s) => (!lv || s.level === lv) && (!f || s.name.toLowerCase().includes(f) || s.nis.toLowerCase().includes(f) || s.kelas.toLowerCase().includes(f)));
    return l.sort((a, b) => (ord === "nama" ? a.name.localeCompare(b.name, "id", { sensitivity: "base" }) || a.nis.localeCompare(b.nis, "id", { numeric: true }) : a.nis.localeCompare(b.nis, "id", { numeric: true })));
  }, [rows, q, lv, ord]);

  if (!program) return <Empty>Buat program dulu di tab <button className="btn sm" onClick={() => go("program")}>Program</button></Empty>;

  async function upload(f: File) {
    setBusy(true);
    setMsg({ kind: "info", text: "Membaca file…" });
    const fd = new FormData();
    fd.append("program", String(program!.id));
    fd.append("file", f);
    const r = await api("/api/students", { method: "POST", body: fd });
    setBusy(false);
    setMsg(toMsg(r));
    if (r.ok) { await load(); await reload(); }
    if (file.current) file.current.value = "";
  }

  async function addOne() {
    const r = await api("/api/students", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ program: program!.id, ...nw }) });
    setMsg(toMsg(r));
    if (r.ok) { setNw({ nis: "", name: "", kelas: "", level: nw.level }); await load(); await reload(); }
  }

  async function edit(s: Student, patchBody: Partial<Student>) {
    const r = await patch("/api/students", { id: s.id, ...patchBody });
    if (!r.ok) setMsg(toMsg(r));
    await load();
  }

  const count = (l: string) => rows.filter((s) => s.level === l).length;

  return (
    <>
      <div className="hero">
        <h1>Data Murid</h1>
        <p>Unggah Excel dengan kolom NIS, Nama Murid, Kelas, dan Level (Pemula / Madya / Mahir). Nama kolom tidak harus persis sama.</p>
      </div>
      <Notice m={msg} onClose={() => setMsg(null)} />
      {pick && (
        <div className="card" role="dialog" aria-label="Excel murid di Drive">
          <div className="row between"><b>Excel di folder Admin ({pick.files.length})</b><a className="small" href={pick.url} target="_blank" rel="noreferrer">Buka folder di Drive ↗</a></div>
          <div className="small muted">{pick.path}</div>
          {!pick.files.length && <p className="small">Belum ada file Excel (.xlsx / Google Sheets) di folder itu. Taruh file murid di sana, lalu tutup dan buka lagi.</p>}
          <ul style={{ listStyle: "none", padding: 0, margin: "8px 0" }}>
            {pick.files.map((f) => (
              <li key={f.id} className="row" style={{ marginBottom: 4 }}>
                <span className="grow small">{f.name}</span>
                <button className="btn sm primary" disabled={busy} onClick={async () => {
                  setBusy(true); setMsg({ kind: "info", text: "Mengambil dari Drive…" });
                  try {
                    const x = await fetch(`/api/drive/file?program=${program.id}&kind=admin&id=${f.id}`);
                    if (!x.ok) throw new Error();
                    const b = await x.blob(); setPick(null); setBusy(false);
                    await upload(new File([b], f.name.endsWith(".xlsx") ? f.name : `${f.name}.xlsx`));
                  } catch { setBusy(false); setMsg({ kind: "err", text: "Gagal mengambil file dari Drive." }); }
                }}>Pakai</button>
              </li>
            ))}
          </ul>
          <button className="btn" onClick={() => setPick(null)}>Tutup</button>
        </div>
      )}
      <div className="card">
        <div className="row">
          <input ref={file} type="file" accept=".xlsx" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <button className="btn primary" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Mengunggah…" : "Unggah Excel murid"}</button>
          {drv && <button className="btn primary" disabled={busy} onClick={async () => {
            setBusy(true); const r = await api<{ path: string; folderUrl: string; files: { id: string; name: string; size: number }[] }>(`/api/drive/list?program=${program.id}&kind=admin`); setBusy(false);
            if (!r.ok) setMsg(toMsg(r)); else setPick({ path: r.data.path, url: r.data.folderUrl, files: r.data.files });
          }}>Ambil Excel dari Drive</button>}
          <a className="btn" href="/api/template?kind=murid">Unduh template</a>
          {rows.length > 0 && (
            <button className="btn danger" onClick={async () => {
              if (!confirm("Hapus SEMUA murid di program ini beserta hasil penilaiannya?")) return;
              setMsg(toMsg(await del(`/api/students?program=${program.id}&all=1`), "Semua murid dihapus."));
              await load(); await reload();
            }}>Hapus semua</button>
          )}
        </div>
        <details className="fold" style={{ marginTop: 10 }}>
          <summary>Tambah satu murid manual</summary>
          <form className="row" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); addOne(); }}>
            <input className="input sm" placeholder="NIS (boleh kosong)" value={nw.nis} onChange={(e) => setNw({ ...nw, nis: e.target.value })} style={{ maxWidth: 140 }} aria-label="NIS" />
            <input className="input sm" placeholder="Nama lengkap" value={nw.name} onChange={(e) => setNw({ ...nw, name: e.target.value })} style={{ maxWidth: 240 }} aria-label="Nama" />
            <input className="input sm" placeholder="Kelas" value={nw.kelas} onChange={(e) => setNw({ ...nw, kelas: e.target.value })} style={{ maxWidth: 90 }} aria-label="Kelas" />
            <select className="input sm" value={nw.level} onChange={(e) => setNw({ ...nw, level: e.target.value })} style={{ maxWidth: 120 }} aria-label="Level">{LEVELS.map((l) => <option key={l}>{l}</option>)}</select>
            <button className="btn sm primary" disabled={!nw.name.trim()}>Tambah</button>
          </form>
        </details>
        <p className="small muted" style={{ margin: "8px 0 0" }}>Mengunggah ulang aman: murid dengan NIS yang sama diperbarui, bukan digandakan.</p>
      </div>

      {rows.length > 0 ? (
        <>
          <div className="stats">
            <div className="stat"><div className="v">{rows.length}</div><div className="k">Total murid</div></div>
            {LEVELS.map((l) => <div key={l} className="stat"><div className="v">{count(l)}</div><div className="k">{l}</div></div>)}
          </div>
          <div className="row" style={{ marginBottom: 10 }}>
            <input className="input grow" style={{ maxWidth: 320 }} placeholder="Cari nama, NIS, atau kelas…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari murid" />
            <select className="input" style={{ width: 150 }} value={lv} onChange={(e) => setLv(e.target.value)} aria-label="Filter level">
              <option value="">Semua level</option>
              {LEVELS.map((l) => <option key={l}>{l}</option>)}
            </select>
            <select className="input" style={{ width: 150 }} value={ord} onChange={(e) => setOrd(e.target.value as "nis" | "nama")} aria-label="Urutan">
              <option value="nis">Urut NIS</option>
              <option value="nama">Urut abjad nama</option>
            </select>
            <span className="small muted">{shown.length} ditampilkan</span>
          </div>
          <div className="tablewrap">
            <table className="rtable">
              <thead><tr><th>NIS</th><th>Nama Murid</th><th>Kelas</th><th>Level</th><th /></tr></thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id}>
                    <td data-label="NIS">{s.nis}</td>
                    <td data-label="Nama"><input key={s.name} className="input sm" defaultValue={s.name} aria-label={`Nama ${s.name}`} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && edit(s, { name: e.target.value })} /></td>
                    <td data-label="Kelas"><input key={s.kelas} className="input sm" style={{ width: 90 }} defaultValue={s.kelas} aria-label={`Kelas ${s.name}`} onBlur={(e) => e.target.value !== s.kelas && edit(s, { kelas: e.target.value })} /></td>
                    <td data-label="Level">
                      <select className="input sm" style={{ width: 120 }} value={s.level} aria-label={`Level ${s.name}`} onChange={(e) => edit(s, { level: e.target.value as Student["level"] })}>
                        {LEVELS.map((l) => <option key={l}>{l}</option>)}
                      </select>
                    </td>
                    <td className="act"><button className="btn sm danger" onClick={async () => { if (confirm(`Hapus ${s.name}?`)) { await del(`/api/students?id=${s.id}`); await load(); await reload(); } }}>Hapus</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>Level murid dipakai untuk pengenalan di lembar scan dan penilaian berikutnya. <LevelBadge level="Mahir" /></p>
        </>
      ) : (
        <Empty>Belum ada murid. Unggah Excel untuk memulai.</Empty>
      )}
    </>
  );
}
