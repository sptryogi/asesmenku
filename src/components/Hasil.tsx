"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { LEVELS, type Level } from "@/lib/types";
import { Empty, LevelBadge, Notice, api, patch, toMsg, useApp, type Msg } from "./ui";

type Item = { id: number; student_id: number; nis: string; name: string; kelas: string; level: Level; title: string; status: string; total: number | null; edited: boolean; has_scan: boolean; note: string | null; source: string };
type Butir = { no: number; skor: 0 | 5 | 10; komentar: string; tahan: boolean };
type Detail = {
  id: number; name: string; nis: string; kelas: string; level: Level; title: string; week: number; status: string; note: string | null; source: string; has_scan: boolean; edited: boolean;
  questions: string[]; ocr: string[]; answers: string[]; grade: { total: number; butir: Butir[] } | null; evaluasi: { label: string; text: string }[];
  book_title: string | null; qsrc: "list" | "scan"; conflict: { kind: "list" | "scan"; setId?: number; title: string } | null;
};
type Src = "scan" | "ocr" | "edit" | "nilai" | "eval";
const SRC: { id: Src; label: string; file: string }[] = [
  { id: "scan", label: "Scan asli", file: "Scan asli" },
  { id: "ocr", label: "1 · Transkrip OCR", file: "1_Transkrip_Asli_OCR.docx" },
  { id: "edit", label: "2 · Jawaban editable", file: "2_Jawaban_Editable.docx" },
  { id: "nilai", label: "3 · Penilaian", file: "3_Penilaian.docx" },
  { id: "eval", label: "4 · Evaluasi", file: "4_Evaluasi.docx" },
];
function QA({ i, q, children }: { i: number; q: string; children: React.ReactNode }) {
  return <div className="qa"><div className="q">{i + 1}. {q}</div>{children}</div>;
}
const statusPill = (s: string) => (s === "perlu_cek" ? <span className="pill warn">perlu dicek</span> : s === "dikonfirmasi" ? <span className="pill ok">sudah dicek</span> : null);

export default function Hasil({ programId, week, refreshKey }: { programId: number; week: number; refreshKey: number }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [a, setA] = useState<Src>("scan");
  const [b, setB] = useState<Src>("nilai");
  const [two, setTwo] = useState(true);
  const [full, setFull] = useState(false);
  const ro = useApp().role !== "operator";
  const [missing, setMissing] = useState<string[] | null>(null);
  const [rg, setRg] = useState<{ i: number; n: number } | null>(null);

  const load = useCallback(async () => {
    const r = await api<Item[]>(`/api/asesmen/sheets?program=${programId}&week=${week}`);
    if (r.ok) setItems(r.data);
  }, [programId, week]);
  useEffect(() => { setSel(null); load(); }, [load, refreshKey]);
  useEffect(() => { api<{ missing: { title: string }[] }>(`/api/buku?program=${programId}`).then((r) => r.ok && setMissing(r.data.missing.map((m) => m.title))); }, [refreshKey, week, programId]);

  useEffect(() => {
    if (!full) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", k);
    return () => { document.body.style.overflow = ""; window.removeEventListener("keydown", k); };
  }, [full]);

  const grouped = useMemo(() => LEVELS.map((l) => ({ level: l, list: (items ?? []).filter((i) => i.level === l) })).filter((g) => g.list.length), [items]);
  const flat = useMemo(() => grouped.flatMap((g) => g.list), [grouped]);
  const idx = flat.findIndex((i) => i.id === sel);
  const dl = (kind: string, level?: string) => `/api/download?program=${programId}&week=${week}&kind=${kind}${level ? `&level=${level}` : ""}`;

  // lembar yang dulu dinilai tanpa teks buku, padahal kini bukunya sudah ada di Pustaka
  const regradable = (items ?? []).filter((i) => i.source === "ai" && missing !== null && !missing.includes(i.title));
  async function regradeAll(list: Item[]) {
    let fail = 0;
    for (let k = 0; k < list.length; k++) {
      setRg({ i: k + 1, n: list.length });
      const r = await patch(`/api/asesmen/sheets/${list[k].id}`, { program: programId, regrade: true });
      if (!r.ok) fail++;
    }
    setRg(null);
    setMsg({ kind: fail ? "warn" : "ok", text: `${list.length - fail} dari ${list.length} lembar dinilai ulang memakai teks buku.` });
    await load();
  }

  if (!items) return <p className="muted">Memuat hasil…</p>;
  if (!items.length) return <Empty>Belum ada lembar yang selesai dinilai untuk minggu ke-{week}.</Empty>;

  const avg = items.filter((i) => i.total !== null).reduce((s, i) => s + (i.total ?? 0), 0) / Math.max(1, items.filter((i) => i.total !== null).length);

  return (
    <>
      <Notice m={msg} onClose={() => setMsg(null)} />
      <div className="stats">
        <div className="stat"><div className="v">{items.length}</div><div className="k">Lembar dinilai</div></div>
        <div className="stat"><div className="v">{Math.round(avg * 10) / 10}</div><div className="k">Rata-rata nilai</div></div>
        <div className="stat"><div className="v">{items.filter((i) => i.status === "perlu_cek").length}</div><div className="k">Perlu dicek</div></div>
      </div>
      {!ro && regradable.length > 0 && (
        <div className="notice warn" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span className="grow">{regradable.length} lembar dinilai tanpa teks buku, dan bukunya kini sudah ada di Pustaka.</span>
          <button className="btn sm primary" disabled={!!rg} onClick={() => regradeAll(regradable)}>{rg ? `Menilai ${rg.i}/${rg.n}…` : "Nilai ulang dengan buku"}</button>
        </div>
      )}
      <div className="card">
        <div className="row">
          <b>Unduh minggu {week}:</b>
          <a className="btn sm primary" href={dl("semua")}>Semua (ZIP)</a>
          <a className="btn sm" href={dl("asli")}>Folder Asli</a>
          <a className="btn sm" href={dl("hasil")}>Hasil Penilaian</a>
          <a className="btn sm" href={dl("pdf")}>PDF per murid</a>
          {!ro && items.length > 0 && <button className="btn sm" style={{ marginLeft: "auto" }} disabled={!!rg} onClick={() => confirm(`Nilai ulang ${items.length} lembar minggu ${week} (buku dicari lagi, jawaban hasil edit dipakai)?`) && regradeAll(items)}>{rg ? `Menilai ${rg.i}/${rg.n}…` : "Nilai ulang semua"}</button>}
        </div>
      </div>

      <div className="card tree">
        <h3>Folder hasil</h3>
        {(["Folder Asli", "Hasil Penilaian"] as const).map((root) => (
          <details key={root} open={root === "Hasil Penilaian"}>
            <summary><b>📁 {root}</b></summary>
            <div className="kids">
              {grouped.map((g) => (
                <details key={g.level} open>
                  <summary><LevelBadge level={g.level} /> <span className="small muted">{g.list.length} murid</span>{" "}
                    <a className="small" href={dl(root === "Folder Asli" ? "asli" : "hasil", g.level)} onClick={(e) => e.stopPropagation()}>unduh ZIP level</a>
                  </summary>
                  <div className="kids">
                    {g.list.map((it) => (
                      <div key={it.id} className="frow">
                        {root === "Folder Asli" ? (
                          <button className="btn sm" onClick={() => { setSel(it.id); setA("scan"); }}>🖼 {it.name}</button>
                        ) : (
                          <details>
                            <summary>
                              <button className="btn sm" onClick={(e) => { e.preventDefault(); setSel(it.id); setA("scan"); setB("nilai"); setTwo(true); }}>📂 {it.name}</button>{" "}
                              <b className="red">{it.total ?? "-"}</b> {statusPill(it.status)} {it.source === "ai" && <span className="pill">tanpa teks buku</span>}
                            </summary>
                            <div className="kids">
                              {SRC.slice(1).map((s) => (
                                <div key={s.id} className="frow"><button className="chip" onClick={() => { setSel(it.id); setB(s.id); setTwo(true); }}>{s.file}</button></div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          </details>
        ))}
      </div>

      {sel && (
        <Viewer
          key={sel}
          programId={programId}
          id={sel}
          full={full}
          setFull={setFull}
          two={two}
          setTwo={setTwo}
          a={a}
          b={b}
          setA={setA}
          setB={setB}
          pos={idx}
          count={flat.length}
          onNav={(d) => flat[idx + d] && setSel(flat[idx + d].id)}
          onClose={() => { setSel(null); setFull(false); }}
          onChanged={load}
          setMsg={setMsg}
        />
      )}
    </>
  );
}

function Viewer(p: {
  programId: number; id: number; full: boolean; setFull: (v: boolean) => void; two: boolean; setTwo: (v: boolean) => void; a: Src; b: Src; setA: (s: Src) => void; setB: (s: Src) => void;
  pos: number; count: number; onNav: (d: number) => void; onClose: () => void; onChanged: () => void; setMsg: (m: Msg) => void;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [scores, setScores] = useState<number[]>([]);
  const { role } = useApp();
  const ro = role !== "operator";
  const [busy, setBusy] = useState<"" | "save" | "regrade" | "score" | "confirm">("");
  const [local, setLocal] = useState<Msg>(null);

  const load = useCallback(async () => {
    const r = await api<Detail>(`/api/asesmen/sheets/${p.id}?program=${p.programId}`);
    if (r.ok) {
      setD(r.data);
      setAnswers(r.data.answers);
      setScores(r.data.grade?.butir.map((x) => x.skor) ?? []);
    } else setLocal(toMsg(r));
  }, [p.id, p.programId]);
  useEffect(() => { load(); }, [load]);

  if (!d) return <div className="viewer"><div className="vhead"><span className="muted">Memuat…</span><button className="btn sm" onClick={p.onClose}>Tutup</button></div>{local && <Notice m={local} />}</div>;

  const dirtyAns = answers.some((x, i) => x !== d.answers[i]);
  const dirtyScore = scores.some((x, i) => x !== d.grade?.butir[i].skor);
  const total = scores.reduce((s, x) => s + x, 0);
  const base = `/api/download?program=${p.programId}&sheet=${d.id}`;

  async function run(kind: typeof busy, body: object, okText: string) {
    setBusy(kind);
    setLocal(kind === "regrade" ? { kind: "info", text: "AI sedang menilai ulang jawaban…" } : null);
    const r = await patch(`/api/asesmen/sheets/${d!.id}`, { program: p.programId, ...body });
    setBusy("");
    setLocal(toMsg(r, okText));
    if (r.ok) { await load(); p.onChanged(); }
  }

  function pane(s: Src) {
    switch (s) {
      case "scan":
        return d!.has_scan ? <img src={`/api/asesmen/sheets/${d!.id}/scan?program=${p.programId}`} alt={`Scan jawaban ${d!.name}`} /> : <Empty>Scan tidak tersimpan.</Empty>;
      case "ocr":
        return <><p className="small muted">Salinan tulisan tangan apa adanya, tidak diperbaiki.</p>{d!.questions.map((_, i) => <QA key={i} i={i} q={d!.questions[i]}><div className="a">{d!.ocr[i] || <span className="muted">(kosong)</span>}</div></QA>)}</>;
      case "edit":
        if (ro) return <>{d!.questions.map((_, i) => <QA key={i} i={i} q={d!.questions[i]}><div className="a">{answers[i] || <span className="muted">(kosong)</span>}</div></QA>)}</>;
        return (
          <>
            <p className="small muted">Perbaiki salah baca OCR di sini. Transkrip asli tetap tersimpan terpisah.</p>
            {d!.questions.map((_, i) => (
              <QA key={i} i={i} q={d!.questions[i]}>
                <textarea className="input" style={{ minHeight: 64 }} value={answers[i] ?? ""} aria-label={`Jawaban ${i + 1}`} onChange={(e) => setAnswers(answers.map((x, k) => (k === i ? e.target.value : x)))} />
                {answers[i] !== d!.ocr[i] && <button className="btn sm" onClick={() => setAnswers(answers.map((x, k) => (k === i ? d!.ocr[i] : x)))}>Kembalikan ke OCR</button>}
              </QA>
            ))}
            <div className="row" style={{ position: "sticky", bottom: 0, background: "#fff", padding: "8px 0" }}>
              <button className="btn" disabled={!dirtyAns || !!busy} onClick={() => run("save", { answers }, "Jawaban disimpan (nilai belum berubah).")}>Simpan jawaban</button>
              <button className="btn primary" disabled={!!busy} onClick={() => run("regrade", { answers, regrade: true }, "Dinilai ulang oleh AI.")}>{busy === "regrade" ? "Menilai…" : "Simpan & nilai ulang (AI)"}</button>
            </div>
            {busy === "regrade" && <div className="bar busy"><i style={{ width: "100%" }} /></div>}
          </>
        );
      case "nilai":
        return (
          <>
            <div className="score-big">{total}<small> /100</small></div>
            <p className="small muted">Nilai tiap soal hanya 0, 5, atau 10. Ubah manual bila perlu, lalu simpan.</p>
            {d!.questions.map((_, i) => {
              const bt = d!.grade!.butir[i];
              return (
                <QA key={i} i={i} q={d!.questions[i]}>
                  <div className="a">{answers[i] || <span className="muted">(kosong)</span>}</div>
                  <div className="row" style={{ marginTop: 4 }}>
                    <select className="input sm penscore" style={{ width: 90 }} disabled={ro} value={scores[i]} aria-label={`Nilai soal ${i + 1}`} onChange={(e) => setScores(scores.map((x, k) => (k === i ? Number(e.target.value) : x)))}>
                      {[0, 5, 10].map((v) => <option key={v} value={v}>{v}/10</option>)}
                    </select>
                    <span className="pen">{bt.komentar}{bt.tahan ? " (ditahan)" : ""}</span>
                  </div>
                </QA>
              );
            })}
            {!ro && <div className="row" style={{ position: "sticky", bottom: 0, background: "#fff", padding: "8px 0" }}>
              <button className="btn primary" disabled={!dirtyScore || !!busy} onClick={() => run("score", { scores }, "Nilai manual disimpan.")}>Simpan nilai</button>
              <button className="btn" disabled={!!busy || d!.status === "dikonfirmasi"} onClick={() => run("confirm", { confirm: true }, "Ditandai sudah dicek.")}>Tandai sudah dicek</button>
            </div>}
          </>
        );
      case "eval":
        return <>{d!.evaluasi.map((e) => <div key={e.label} className="qa"><div className="q">{e.label}</div><div className="a">{e.text}</div></div>)}</>;
    }
  }

  const renderPane = (v: Src, set: (s: Src) => void) => (
    <div className="pane">
      <div className="pane-h">
        <select className="input sm" value={v} onChange={(e) => set(e.target.value as Src)} aria-label="Pilih dokumen">
          {SRC.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        {v === "scan" ? <a className="btn sm" href={`${base}&file=scan`}>Unduh</a> : <a className="btn sm" href={`${base}&file=${SRC.findIndex((s) => s.id === v)}`}>Unduh .docx</a>}
      </div>
      <div className="pane-b">{pane(v)}</div>
    </div>
  );

  return (
    <div className={`viewer ${p.full ? "full" : ""}`}>
      <div className="vhead">
        <div>
          <b>{d.name}</b> <LevelBadge level={d.level} /> <span className="small muted">NIS {d.nis}{d.kelas ? ` · Kelas ${d.kelas}` : ""} · {d.title}</span>{" "}
          <b className="red">{total}</b>/100 {statusPill(d.status)} {d.edited && <span className="pill info">diedit</span>}
        </div>
        <div className="row">
          <button className="btn sm" disabled={p.pos <= 0} onClick={() => p.onNav(-1)} aria-label="Murid sebelumnya">‹</button>
          <span className="small muted">{p.pos + 1}/{p.count}</span>
          <button className="btn sm" disabled={p.pos >= p.count - 1} onClick={() => p.onNav(1)} aria-label="Murid berikutnya">›</button>
          <button className="btn sm" onClick={() => p.setTwo(!p.two)}>{p.two ? "1 jendela" : "2 jendela"}</button>
          <button className="btn sm" onClick={() => p.setFull(!p.full)}>{p.full ? "Keluar layar penuh" : "Layar penuh"}</button>
          <a className="btn sm primary" href={`${base}&file=full`}>Unduh lengkap</a>
          <a className="btn sm" href={`${base}&file=pdf`}>PDF</a>
          <button className="btn sm" onClick={p.onClose}>Tutup</button>
        </div>
      </div>
      {d.conflict && (
        <div style={{ padding: "0 12px 6px" }}>
          <div className="notice warn" style={{ marginBottom: 0 }}>
            <div>Soal dipakai: <b>{d.qsrc === "scan" ? "sesuai kertas yang sudah diisi" : "sesuai list PDF"}</b> ({d.title}). Pilihan lain: {d.conflict.kind === "list" ? "list PDF murid" : "soal pada kertas"} ({d.conflict.title}).</div>
            {!ro && <button className="btn sm primary" style={{ marginTop: 6 }} disabled={!!busy} onClick={() => run("regrade", { use: d.conflict!.kind }, "Soal diganti dan dinilai ulang.")}>{d.conflict.kind === "list" ? "Pakai soal sesuai list PDF (kosong)" : "Tetap pakai soal sesuai kertas (yang diisi)"}</button>}
          </div>
        </div>
      )}
      <div style={{ padding: "0 12px 6px" }}>{!ro && <button className="btn sm" style={{ marginRight: 8 }} disabled={!!busy} onClick={() => run("regrade", { regrade: true }, "Dinilai ulang; buku dicari lagi di Pustaka.")}>{busy === "regrade" ? "Menilai…" : "Nilai ulang"}</button>}<span className={`pill ${d.source === "buku" ? "ok" : "warn"}`}>{d.source === "buku" ? `Acuan: buku “${d.book_title ?? "Pustaka"}”` : "Acuan: pengetahuan AI (buku tidak ada)"}</span></div>
      {d.note && <div style={{ padding: "0 12px" }}><div className="notice warn" style={{ marginBottom: 0 }}>{d.note}</div></div>}
      {local && <div style={{ padding: "0 12px" }}><Notice m={local} onClose={() => setLocal(null)} /></div>}
      <div className={`panes ${p.two ? "two" : ""}`}>
        {renderPane(p.a, p.setA)}
        {p.two && renderPane(p.b, p.setB)}
      </div>
    </div>
  );
}
