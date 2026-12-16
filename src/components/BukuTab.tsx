"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pdfFullText } from "./pdfclient";
import { Empty, Notice, api, del, patch, post, toMsg, useApp, type Msg } from "./ui";

type Book = { id: number; title: string; pages: number; chars: number; created_at: string };
type Data = { books: Book[]; missing: { title: string; weeks: number[] }[] };

const MAX_TEXT = 3_600_000; // muat batas 4,5 MB body fungsi Vercel

const titleOf = (name: string) => name.replace(/\.pdf$/i, "").replace(/^\d+[_\-.\s]+(?=\D)/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();

export default function BukuTab() {
  const { program } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [prog, setProg] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const xl = useRef<HTMLInputElement>(null);
  const [bank, setBank] = useState<{ titles: { title: string; level: string; n: number }[]; total: number } | null>(null);
  const loadBank = useCallback(async () => { const r = await api<{ titles: { title: string; level: string; n: number }[]; total: number }>("/api/bank"); if (r.ok) setBank(r.data); }, []);
  useEffect(() => { loadBank(); }, [loadBank]);
  async function uploadBank(f: File) {
    setBusy(true);
    const fd = new FormData();
    fd.append("file", f);
    try {
      const res = await fetch("/api/bank", { method: "POST", body: fd });
      const j = await res.json().catch(() => ({}));
      setMsg(res.ok ? { kind: "ok", text: j.message ?? "Bank pertanyaan tersimpan." } : { kind: "err", text: j.error ?? "Gagal menyimpan bank pertanyaan." });
    } catch { setMsg({ kind: "err", text: "Gagal mengunggah file." }); }
    setBusy(false);
    if (xl.current) xl.current.value = "";
    await loadBank();
  }

  const load = useCallback(async () => {
    const r = await api<Data>(`/api/buku${program ? `?program=${program.id}` : ""}`);
    if (r.ok) setData(r.data);
  }, [program]);
  useEffect(() => { load(); }, [load]);

  async function upload(files: File[]) {
    setBusy(true);
    const notes: string[] = [];
    let ok = 0;
    for (const f of files) {
      try {
        setProg(`Membaca ${f.name}…`);
        const { text, pages } = await pdfFullText(f, (i, n) => setProg(`Membaca ${f.name}: halaman ${i}/${n}`));
        let t = text;
        if (t.length > MAX_TEXT) {
          t = t.slice(0, MAX_TEXT);
          notes.push(`${f.name}: teks dipotong di ${MAX_TEXT.toLocaleString("id-ID")} karakter (terlalu besar).`);
        }
        setProg(`Menyimpan ${f.name}…`);
        const r = await post("/api/buku", { title: titleOf(f.name), text: t, pages });
        if (r.ok) ok++;
        else notes.push(`${f.name}: ${r.error}`);
      } catch {
        notes.push(`${f.name}: PDF tidak dapat dibaca.`);
      }
    }
    setProg("");
    setBusy(false);
    setMsg({ kind: notes.length ? (ok ? "warn" : "err") : "ok", text: `${ok} dari ${files.length} buku tersimpan.`, items: notes });
    await load();
    if (file.current) file.current.value = "";
  }

  return (
    <>
      <div className="hero">
        <h1>Pustaka Buku</h1>
        <p>Unggah PDF buku yang dipakai (8–10 buku atau lebih). Isinya menjadi acuan AI saat menilai jawaban murid. Judul diambil dari nama file dan bisa diubah.</p>
      </div>
      <Notice m={msg} onClose={() => setMsg(null)} />
      <div className="card">
        <div className="row">
          <input ref={file} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => e.target.files?.length && upload([...e.target.files])} />
          <button className="btn primary" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Memproses…" : "Unggah PDF buku"}</button>
          <span className="small muted">Bisa memilih banyak file. PDF harus berisi teks (bukan hasil foto/scan).</span>
        </div>
        {prog && <div className="notice info" style={{ marginBottom: 0 }}>{prog}</div>}
      </div>

      <div className="card">
        <h2>Bank pertanyaan (Excel, opsional)</h2>
        <p className="small muted">Kolom: ISBN_13, Judul Buku, Pembaca (level), Nomer Pertanyaan, Pertanyaan, Jawaban yang di harapkan. Dipakai sebagai acuan teks soal: bila soal di kertas murid cocok dengan bank, teks bank yang dipakai; bila berbeda, soal di kertas yang dipakai. Kolom jawaban dipakai sebagai referensi jawaban saat menilai soal yang cocok dengan bank (isi buku tetap acuan utama bila bertentangan). Mengunggah file baru menggantikan bank lama.</p>
        <div className="row">
          <input ref={xl} type="file" accept=".xlsx" hidden onChange={(e) => e.target.files?.[0] && uploadBank(e.target.files[0])} />
          <button className="btn primary" disabled={busy} onClick={() => xl.current?.click()}>Unggah Excel pertanyaan</button>
          {(bank?.total ?? 0) > 0 && <button className="btn danger sm" onClick={async () => { if (confirm("Hapus seluruh bank pertanyaan?")) { await del("/api/bank"); await loadBank(); } }}>Hapus bank</button>}
          {bank && <span className="small muted">{bank.total ? `${bank.total} soal · ${new Set(bank.titles.map((t) => t.title)).size} judul tersimpan` : "Belum ada bank pertanyaan."}</span>}
        </div>
      </div>

      {program && data && data.missing.length > 0 && (
        <div className="notice warn">
          <b>Judul soal di program “{program.name}” yang belum ada teks bukunya:</b>
          <ul>{data.missing.map((m) => <li key={m.title}>{m.title} <span className="muted">(minggu {m.weeks.join(", ")})</span></li>)}</ul>
          Bila dibiarkan, AI menilai memakai pengetahuannya sendiri tentang buku itu.
        </div>
      )}

      {data && data.books.length ? (
        <div className="tablewrap">
          <table className="rtable">
            <thead><tr><th>Judul</th><th className="num">Halaman</th><th className="num">Karakter</th><th /></tr></thead>
            <tbody>
              {data.books.map((b) => (
                <tr key={b.id}>
                  <td data-label="Judul"><input key={b.title} className="input sm" defaultValue={b.title} aria-label={`Judul ${b.title}`} onBlur={async (e) => { const v = e.target.value.trim(); if (v && v !== b.title) { setMsg(toMsg(await patch("/api/buku", { id: b.id, title: v }), "Judul diubah.")); await load(); } }} /></td>
                  <td className="num" data-label="Halaman">{b.pages || "-"}</td>
                  <td className="num" data-label="Karakter">{b.chars.toLocaleString("id-ID")}</td>
                  <td className="act"><button className="btn sm danger" onClick={async () => { if (confirm(`Hapus buku "${b.title}"?`)) { await del(`/api/buku?id=${b.id}`); await load(); } }}>Hapus</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        data && <Empty>Belum ada buku di Pustaka.</Empty>
      )}
    </>
  );
}
