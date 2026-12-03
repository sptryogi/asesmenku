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
