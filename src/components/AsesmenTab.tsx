"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { identFromFilename, parseQuestionPage } from "@/lib/soalparse";
import type { WeekInfo } from "@/lib/store";
import type { QueueView } from "@/lib/queue";
import Hasil from "./Hasil";
import { isPdf, openScanPdf, pdfPageLines, shrinkImage } from "./pdfclient";
import { Empty, LevelBadge, Notice, WeekChips, api, del, fmtEta, post, toMsg, useApp, useInterval, useWeek, type Msg } from "./ui";

type SoalData = { sets: { id: number; title: string; student_id: number | null; student_name: string | null; name_read: string; questions: string[]; source: string }[] };

export default function AsesmenTab() {
  const { program, role, go } = useApp();
  const ro = role !== "operator";
  const [studs, setStuds] = useState<{ id: number; name: string }[]>([]);
  const [week, setWeek] = useWeek(program, "asesmen-week");
  const [info, setInfo] = useState<WeekInfo[]>([]);
  const [soal, setSoal] = useState<SoalData | null>(null);
  const [qv, setQv] = useState<QueueView | null>(null);
  const [msgSoal, setMsgSoal] = useState<Msg>(null);
  const [msgScan, setMsgScan] = useState<Msg>(null);
  const [prog, setProg] = useState("");
  const [up, setUp] = useState<{ done: number; total: number } | null>(null);
  const [rk, setRk] = useState(0);
  const since = useRef(Date.now() - 30 * 60_000);
  const idle = useRef(0);
  const soalFile = useRef<HTMLInputElement>(null);
  const scanFile = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // Google Drive: pilih file scan dari folder {Program}/Minggu N/{Level}, dan salin hasil ke Drive
  type DFile = { id: string; name: string; size: number };
  const [drv, setDrv] = useState<boolean | null>(null);
  const [pick, setPick] = useState<{ level: string; path: string; url: string; files: DFile[]; sel: Set<string> } | null>(null);
  const [pickBusy, setPickBusy] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [drvInfo, setDrvInfo] = useState<{ configured?: boolean; needsAuth?: boolean; error?: string }>({});
  useEffect(() => { api<{ on: boolean; configured?: boolean; needsAuth?: boolean; error?: string }>("/api/drive/list").then((r) => { setDrv(r.ok ? !!r.data.on : false); if (r.ok) setDrvInfo(r.data); }); }, []);
  useEffect(() => {
    // hasil otorisasi Google Drive (dari /api/drive/callback)
    const q = new URLSearchParams(location.search); const d = q.get("drive");
    if (!d) return;
    setMsgScan(d === "ok" ? { kind: "ok", text: "Google Drive berhasil dihubungkan. Izin baru sudah tersimpan." } : { kind: "warn", text: `Otorisasi Google Drive ${d === "batal" ? "dibatalkan" : "gagal"}${q.get("msg") ? `: ${q.get("msg")}` : "."}` });
    history.replaceState(null, "", location.pathname + location.hash);
  }, []);
  async function openPick(level: string) {
    if (!program) return;
    setPickBusy(level); setMsgScan(null);
    const r = await api<{ path: string; folderUrl: string; files: DFile[] }>(`/api/drive/list?program=${program.id}&week=${week}&level=${level}`);
    setPickBusy(null);
    if (!r.ok) { setMsgScan(toMsg(r)); return; }
    setPick({ level, path: r.data.path, url: r.data.folderUrl, files: r.data.files, sel: new Set(r.data.files.map((f) => f.id)) });
  }
  async function useDriveFiles() {
    if (!pick || !program) return;
    const chosen = pick.files.filter((f) => pick.sel.has(f.id));
    setPickBusy("ambil"); setMsgScan(null);
    const files: File[] = [], bad: string[] = [];
    for (const f of chosen) {
      try {
        const r = await fetch(`/api/drive/file?program=${program.id}&week=${week}&level=${pick.level}&id=${f.id}`);
        if (!r.ok) throw new Error();
        const b = await r.blob();
        files.push(new File([b], f.name, { type: b.type || (/\.pdf$/i.test(f.name) ? "application/pdf" : "image/jpeg") }));
      } catch { bad.push(f.name); }
    }
    setPickBusy(null); setPick(null);
    if (bad.length) setMsgScan({ kind: "err", text: `${bad.length} file gagal diambil dari Drive.`, items: bad });
    if (files.length) await uploadScans(files);
  }
  async function syncDrive() {
    if (!program) return;
    let off = 0; const errs: string[] = [];
    for (;;) {
      setSyncMsg(`Menyimpan ke Drive… ${off}`);
      const r = await post("/api/drive/sync", { program: program.id, week, offset: off });
      if (!r.ok) { setSyncMsg(null); setMsgScan(toMsg(r)); return; }
      errs.push(...(r.data.errors ?? []));
      if (!r.data.remaining) { setSyncMsg(null); setMsgScan(errs.length ? { kind: "warn", text: `Tersimpan ke Drive; ${errs.length} lembar gagal.`, items: errs } : { kind: "ok", text: `${r.data.total} lembar tersimpan ke Drive (Asesmen/Minggu ${week}).` }); return; }
      off = r.data.next;
    }
  }

  const loadInfo = useCallback(async () => {
    if (!program) return;
    const r = await api<WeekInfo[]>(`/api/weeks?program=${program.id}`);
    if (r.ok) setInfo(r.data);
  }, [program]);

  const loadSoal = useCallback(async () => {
    if (!program || !week) return;
    const r = await api<SoalData>(`/api/soal?program=${program.id}&week=${week}`);
    if (r.ok) setSoal(r.data);
  }, [program, week]);

  const pollQueue = useCallback(async () => {
    if (!program || !week) return;
    const r = await api<QueueView>(`/api/asesmen/queue?program=${program.id}&week=${week}&since=${since.current}`);
    if (!r.ok) return;
    setQv((prev) => {
      if (prev && prev.done !== r.data.done) setRk((k) => k + 1);
      return r.data;
    });
    const active = r.data.stat.menunggu + r.data.stat.diproses;
    // jaring pengaman: ada yang menunggu tetapi tidak ada yang diproses beberapa saat -> bangunkan pekerja
    if (r.data.stat.menunggu > 0 && r.data.stat.diproses === 0) {
      if (++idle.current >= 2) {
        idle.current = 0;
        post("/api/asesmen/queue", { program: program.id, week, action: "kick" });
      }
    } else idle.current = 0;
    if (!active) loadInfo();
  }, [program, week, loadInfo]);

  useEffect(() => { setSoal(null); setQv(null); setMsgSoal(null); setMsgScan(null); since.current = Date.now() - 30 * 60_000; loadSoal(); pollQueue(); }, [program?.id, week]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadInfo(); }, [loadInfo]);
  useEffect(() => { if (program && !ro) api<{ id: number; name: string }[]>(`/api/students?program=${program.id}`).then((r) => r.ok && setStuds(r.data)); }, [program?.id, ro]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = (qv?.stat.menunggu ?? 0) + (qv?.stat.diproses ?? 0) > 0;
  useInterval(pollQueue, active || up ? 3000 : null);

  if (!program) return <Setup step={0} />;
  if (!program.students) return <Setup step={1} />;
  const prg = program;
  const wk = week ?? prg.week_from;
  const wi = info.find((i) => i.week === wk);

  // ---------- 1. unggah soal ----------
  async function uploadSoal(files: File[]) {
    setMsgSoal({ kind: "info", text: "Membaca PDF soal…" });
    const items: object[] = [];
    const notes: string[] = [];
    for (const f of files) {
      try {
        const pages = await pdfPageLines(f, (i, n) => setProg(`Membaca ${f.name}: halaman ${i}/${n}`));
        const fn = identFromFilename(f.name);
        pages.forEach((lines, i) => {
          const q = parseQuestionPage(lines);
          const src = `${f.name}${pages.length > 1 ? ` hal. ${i + 1}` : ""}`;
          if (!q) return notes.push(`${src}: bukan lembar asesmen (tidak ada "Nama:" / soal bernomor).`);
          items.push({ title: q.title, nama: q.nama || (pages.length === 1 ? fn.nama : ""), nis: q.nis || (pages.length === 1 ? fn.nis : ""), kelas: q.kelas, level: q.level, questions: q.questions, source: src });
        });
      } catch {
        notes.push(`${f.name}: PDF tidak dapat dibaca.`);
      }
    }
    setProg("");
    if (!items.length) return setMsgSoal({ kind: "err", text: "Tidak ada halaman soal yang terbaca.", items: notes });
    let saved = 0;
    const warn: string[] = [...notes];
    for (let i = 0; i < items.length; i += 150) {
      const r = await post("/api/soal", { program: prg.id, week: wk, items: items.slice(i, i + 150) });
      if (!r.ok) return setMsgSoal({ kind: "err", text: r.error ?? "Gagal menyimpan soal.", items: r.details });
      saved += items.slice(i, i + 150).length;
      warn.push(...(r.details ?? []));
    }
    setMsgSoal({ kind: warn.length ? "warn" : "ok", text: `${saved} halaman soal dibaca dan disimpan.`, items: warn });
    await loadSoal();
    await loadInfo();
    if (soalFile.current) soalFile.current.value = "";
  }

  // ---------- 2. unggah scan ----------
  async function sendScan(blob: Blob, label: string): Promise<string | null> {
    const fd = new FormData();
    fd.append("program", String(prg.id));
    fd.append("week", String(wk));
    fd.append("label", label);
    fd.append("file", blob, `${label}.jpg`);
    const r = await api("/api/asesmen/upload", { method: "POST", body: fd });
    return r.ok ? null : r.error ?? "Gagal";
  }

  async function uploadScans(files: File[]) {
    if (!files.length) return;
    since.current = Date.now() - 2000;
    setMsgScan(null);
    const errs: string[] = [];
    const jobs: { label: string; get: () => Promise<Blob> }[] = [];
    try {
      for (const f of files) {
        if (isPdf(f)) {
          const doc = await openScanPdf(f);
          for (let i = 1; i <= doc.n; i++) jobs.push({ label: `${f.name}${doc.n > 1 ? ` hal.${i}` : ""}`, get: () => doc.page(i) });
        } else jobs.push({ label: f.name, get: () => shrinkImage(f) });
      }
    } catch {
      errs.push("Ada PDF yang tidak dapat dibuka.");
    }
    setUp({ done: 0, total: jobs.length });
    let done = 0;
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const j = jobs[next++];
        try {
          const e = await sendScan(await j.get(), j.label);
          if (e) errs.push(`${j.label}: ${e}`);
        } catch {
          errs.push(`${j.label}: gagal dibaca/diunggah.`);
        }
        setUp({ done: ++done, total: jobs.length });
      }
    };
    await Promise.all([worker(), worker()]);
    setUp(null);
    setMsgScan(errs.length ? { kind: "err", text: `${jobs.length - errs.length} lembar masuk antrean penilaian; ${errs.length} gagal diunggah.`, items: errs } : { kind: "ok", text: `${jobs.length} lembar masuk antrean. Penilaian berjalan di latar belakang; halaman ini boleh ditutup.` });
    if (scanFile.current) scanFile.current.value = "";
    await pollQueue();
  }

  const pct = qv && qv.total ? Math.round((qv.done / qv.total) * 100) : 0;

  return (
    <>
      <div className="hero">
        <h1>Asesmen Membaca</h1>
        <p>{ro ? "Pantau progres penilaian tiap minggu dan lihat hasilnya." : "Pilih minggu → unggah daftar soal → unggah scan jawaban → AI membaca (OCR); admin mengoreksi lalu menekan Nilai. Murid dan judul buku dikenali langsung dari lembar scan."}</p>
      </div>
      <div className="card">
        <WeekChips from={prg.week_from} to={prg.week_to} value={wk} onChange={setWeek} sub={(w) => { const x = info.find((i) => i.week === w); return x?.graded ? `${x.graded} dinilai${x.avg !== null ? ` · rata² ${x.avg}` : ""}` : x?.soal ? `${x.soal} soal` : "kosong"; }} />
      </div>

      {/* 1. SOAL */}
      {!ro && <section className="card" aria-labelledby="h-soal">
        <h2 id="h-soal">1 · Daftar pertanyaan (PDF)</h2>
        <p className="small muted">Satu PDF per murid, atau satu PDF berisi banyak halaman (satu halaman per judul). Judul, nama, dan soal 1–10 dibaca otomatis. Murid tanpa PDF atas namanya memakai soal yang judulnya sama dengan judul buku yang tertulis di lembar scan jawabannya.</p>
        <div className="row">
          <input ref={soalFile} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => e.target.files?.length && uploadSoal([...e.target.files])} />
          <button className="btn primary" disabled={!!prog} onClick={() => soalFile.current?.click()}>{prog ? "Membaca…" : "Unggah PDF soal"}</button>
          {(soal?.sets.length ?? 0) > 0 && (
            <button className="btn danger sm" onClick={async () => { if (confirm(`Hapus semua daftar soal minggu ke-${wk}?`)) { await del(`/api/soal?program=${prg.id}&week=${wk}&all=1`); await loadSoal(); await loadInfo(); } }}>Hapus semua soal minggu ini</button>
          )}
        </div>
        {prog && <div className="notice info">{prog}</div>}
        <Notice m={msgSoal} onClose={() => setMsgSoal(null)} />
        {soal && soal.sets.length > 0 && (
          <details className="fold" style={{ marginTop: 10 }} open={soal.sets.length <= 6}>
            <summary>{soal.sets.length} daftar soal tersimpan minggu ini</summary>
            <div className="tablewrap" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th>Judul</th><th>Untuk</th><th /></tr></thead>
                <tbody>
                  {soal.sets.map((x) => (
                    <tr key={x.id}>
                      <td>{x.title}</td>
                      <td>{x.student_name ? x.student_name : <span className="pill info">semua murid dengan judul ini</span>}</td>
                      <td><button className="btn sm danger" onClick={async () => { await del(`/api/soal?id=${x.id}`); await loadSoal(); await loadInfo(); }}>Hapus</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>}

      {/* 2. SCAN */}
      {!ro && <section className="card" aria-labelledby="h-scan">
        <h2 id="h-scan">2 · Unggah hasil scan jawaban</h2>
        <p className="small muted">{drv ? <>Pilih level untuk membuka folder Drive <b>{program?.name}/Minggu {week}/&lt;Level&gt;</b>, lalu pilih file scan yang akan diproses (dibaca saja; penilaian dilakukan admin setelah koreksi).</> : "PDF (satu murid satu halaman, boleh banyak halaman), atau gambar JPG/PNG satu murid satu file."} Murid dikenali dari NIS/nama di kertas, dan soalnya dari judul buku di kertas — tidak perlu file alokasi.</p>
        {drv ? (
          <div className="row" style={{ marginTop: 8 }}>
            {(["Pemula", "Madya", "Mahir"] as const).map((l) => (
              <button key={l} className="btn primary" disabled={!!up || !!pickBusy} onClick={() => openPick(l)}>{pickBusy === l ? "Membuka Drive…" : `Upload file ${l}`}</button>
            ))}
            {up && <span className="small">Mengunggah {up.done}/{up.total}…</span>}
          </div>
        ) : (
        <div
          className={`drop ${over ? "over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); uploadScans([...e.dataTransfer.files]); }}
        >
          <input ref={scanFile} type="file" accept="application/pdf,.pdf,image/*" multiple hidden onChange={(e) => e.target.files && uploadScans([...e.target.files])} />
          <button className="btn primary" disabled={!!up} onClick={() => scanFile.current?.click()}>{up ? `Mengunggah ${up.done}/${up.total}…` : "Pilih file scan"}</button>
          <div className="small muted" style={{ marginTop: 6 }}>atau seret file ke sini {drv === false && !drvInfo.needsAuth && "(Google Drive belum dikonfigurasi — lihat README)"}</div>
        </div>
        )}
        {!ro && drvInfo.configured && (
          <div className={`notice ${drvInfo.needsAuth ? "warn" : ""}`} style={{ marginTop: 10 }}>
            <div className="row between">
              <span className="small">{drvInfo.needsAuth ? <><b>Google Drive belum terhubung / izinnya kedaluwarsa.</b> Upload sementara lewat komputer. {drvInfo.error ? <span className="muted">({drvInfo.error.slice(0, 140)})</span> : null}</> : "Google Drive terhubung."}</span>
              <a className={`btn sm ${drvInfo.needsAuth ? "primary" : ""}`} href="/api/drive/auth">{drvInfo.needsAuth ? "Hubungkan Google Drive" : "Otorisasi ulang"}</a>
            </div>
          </div>
        )}
        {up && <div className="bar" style={{ marginTop: 10 }}><i style={{ width: `${Math.round((up.done / Math.max(1, up.total)) * 100)}%` }} /></div>}
        {pick && (
          <div className="card" style={{ marginTop: 10 }} role="dialog" aria-label={`File ${pick.level} di Drive`}>
            <div className="row between"><b>{pick.level} · {pick.files.length} file</b><a className="small" href={pick.url} target="_blank" rel="noreferrer">Buka folder di Drive ↗</a></div>
            <div className="small muted">{pick.path}</div>
            {!pick.files.length && <p className="small">Folder masih kosong. Taruh file scan (PDF/JPG/PNG) di folder itu lewat Drive, lalu klik “Segarkan”.</p>}
            {pick.files.length > 0 && (
              <ul style={{ listStyle: "none", padding: 0, margin: "8px 0", maxHeight: 220, overflow: "auto" }}>
                {pick.files.map((f) => (
                  <li key={f.id}><label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={pick.sel.has(f.id)} onChange={(e) => { const n = new Set(pick.sel); e.target.checked ? n.add(f.id) : n.delete(f.id); setPick({ ...pick, sel: n }); }} />{f.name} <span className="muted">({Math.max(1, Math.round(f.size / 1024))} KB)</span></label></li>
                ))}
              </ul>
            )}
            <div className="row">
              <button className="btn primary" disabled={!pick.sel.size || !!pickBusy} onClick={useDriveFiles}>{pickBusy === "ambil" ? "Mengambil dari Drive…" : `Proses ${pick.sel.size} file`}</button>
              <button className="btn" disabled={!!pickBusy} onClick={() => openPick(pick.level)}>Segarkan</button>
              <button className="btn" onClick={() => setPick(null)}>Tutup</button>
            </div>
          </div>
        )}
        {drv && (
          <div className="row small" style={{ marginTop: 10 }}>
            <button className="btn sm" disabled={!!syncMsg} onClick={syncDrive}>{syncMsg ?? "Simpan ulang semua hasil minggu ini ke Drive"}</button>
            <span className="muted">Hasil otomatis tersimpan ke Drive: Asesmen/Minggu {week}/Folder Asli dan Hasil Penilaian.</span>
          </div>
        )}
        <Notice m={msgScan} onClose={() => setMsgScan(null)} />

        {qv && qv.total > 0 && (
          <div style={{ marginTop: 14 }} aria-live="polite">
            <div className="row between small">
              <b>{active ? "AI sedang membaca…" : "Pembacaan selesai"}</b>
              <span>{qv.done} dari {qv.total} lembar{active && qv.eta ? ` · sisa ± ${fmtEta(qv.eta)}` : ""}</span>
            </div>
            <div className={`bar ${active ? "busy" : "done"}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
            <div className="row small" style={{ marginTop: 6 }}>
              <span className="pill ok">{qv.stat.selesai} selesai</span>
              {qv.stat.perlu_cek > 0 && <span className="pill warn">{qv.stat.perlu_cek} perlu dicek</span>}
              {qv.stat.gagal > 0 && <span className="pill bad">{qv.stat.gagal} gagal</span>}
              {qv.stat.menunggu > 0 && <span className="pill">{qv.stat.menunggu} menunggu</span>}
            </div>
          </div>
        )}

        {qv && qv.failed.length > 0 && (
          <div className="notice err" style={{ marginTop: 12 }}>
            <div className="row between">
              <b>{qv.failed.length} lembar gagal diproses</b>
              <span className="row">
                <button className="btn sm" onClick={async () => { await post("/api/asesmen/queue", { program: prg.id, week: wk, action: "retry" }); pollQueue(); }}>Coba lagi semua</button>
                <button className="btn sm danger" onClick={async () => { if (confirm("Buang semua lembar yang gagal?")) { await post("/api/asesmen/queue", { program: prg.id, week: wk, action: "drop" }); pollQueue(); } }}>Buang semua</button>
              </span>
            </div>
            {qv.failed.map((f) => (
              <div key={f.id} style={{ marginTop: 8, fontWeight: 500 }}>
                {f.note?.startsWith("TIDAK ADA DI DATA MURID") ? (
                  <div style={{ background: "#fee2e2", border: "1px solid #dc2626", borderRadius: 10, padding: "8px 10px", color: "#7f1d1d" }}>
                    <b>⚠ {f.label || `Lembar ${f.id}`}</b>: {f.note}
                    <div style={{ marginTop: 6 }}><button className="btn sm primary" onClick={() => go("murid")}>Buka tab Murid → tambah murid</button></div>
                  </div>
                ) : (
                  <div><b>{f.label || `Lembar ${f.id}`}</b>: {f.note}</div>
                )}
                <div className="row" style={{ marginTop: 4 }}>
                  <select className="input sm" style={{ maxWidth: 260 }} defaultValue="" aria-label="Pilih murid untuk lembar ini" onChange={async (e) => { if (e.target.value) { await post("/api/asesmen/queue", { program: prg.id, week: wk, action: "retry", item: f.id, student: Number(e.target.value) }); pollQueue(); } }}>
                    <option value="">Ini milik murid… (pilih)</option>
                    {[...studs].sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" })).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <button className="btn sm" onClick={async () => { await post("/api/asesmen/queue", { program: prg.id, week: wk, action: "retry", item: f.id }); pollQueue(); }}>Coba lagi</button>
                  <button className="btn sm danger" onClick={async () => { await post("/api/asesmen/queue", { program: prg.id, week: wk, action: "drop", item: f.id }); pollQueue(); }}>Buang</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>}

      {ro && wi && (
        <div className="card">
          <div className="row">
            <span className="pill ok">{wi.graded} lembar dibaca</span>
            {wi.avg !== null && <span className="pill info">rata-rata {wi.avg}</span>}
            <span className="pill">{wi.soal} daftar soal</span>
          </div>
        </div>
      )}

      {/* 3. HASIL */}
      <section aria-labelledby="h-hasil">
        <h2 id="h-hasil" style={{ margin: "18px 0 10px" }}>{ro ? "" : "3 · "}Hasil minggu ke-{wk}</h2>
        <Hasil programId={prg.id} week={wk} refreshKey={rk} />
      </section>
    </>
  );
}

function Setup({ step }: { step: 0 | 1 }) {
  const { go, role } = useApp();
  if (role !== "operator") return <div className="card"><h2>Belum ada data</h2><p className="muted">Pemroses belum membuat program atau mengunggah data murid.</p></div>;
  return (
    <>
      <div className="hero">
        <h1>Selamat datang di AsesmenKu</h1>
        <p>Siapkan dulu program Anda. Setelah itu halaman ini menjadi tempat mengunggah soal dan scan jawaban tiap minggu — tanpa file alokasi.</p>
      </div>
      <div className="card">
        <ol className="steps">
          <li className={step > 0 ? "done" : ""}><span className="n">1</span><div className="grow"><b>Buat program</b><div className="small muted">Tentukan rentang minggu (mis. minggu 1 sampai 12).</div></div><button className="btn sm primary" onClick={() => go("program")}>Buka</button></li>
          <li className={step > 1 ? "done" : ""}><span className="n">2</span><div className="grow"><b>Unggah data murid</b><div className="small muted">Excel: NIS, Nama Murid, Kelas, Level.</div></div><button className="btn sm" onClick={() => go("murid")} disabled={step < 1}>Buka</button></li>
          <li><span className="n">3</span><div className="grow"><b>Unggah PDF buku ke Pustaka</b><div className="small muted">Menjadi acuan AI saat menilai jawaban.</div></div><button className="btn sm" onClick={() => go("buku")}>Buka</button></li>
        </ol>
      </div>
    </>
  );
}
