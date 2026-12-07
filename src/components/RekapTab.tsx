"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { RekapData } from "@/lib/rekap";
import { LEVELS } from "@/lib/types";
import { Empty, LevelBadge, Notice, WeekChips, api, toMsg, useApp, useWeek, type Msg } from "./ui";

const cell = (v: number | null) => (v === null ? { c: "muted", t: "-" } : { c: v >= 75 ? "pill ok" : v >= 50 ? "pill warn" : "pill bad", t: String(v) });

export default function RekapTab() {
  const { program, go } = useApp();
  const [mode, setMode] = useState<"minggu" | "akumulasi">("minggu");
  const [week, setWeek] = useWeek(program, "rekap-week");
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(1);
  const [zero, setZero] = useState(false);
  const [asli, setAsli] = useState(true);
  const [lv, setLv] = useState("");
  const [d, setD] = useState<RekapData | null>(null);
  const [msg, setMsg] = useState<Msg>(null);

  useEffect(() => {
    if (program) { setFrom(program.week_from); setTo(program.week_to); }
  }, [program?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [a, b] = mode === "minggu" ? [week ?? 1, week ?? 1] : [from, to];
  const qs = useMemo(() => (program ? `program=${program.id}&from=${a}&to=${b}${zero ? "&zero=1" : ""}${lv ? `&level=${lv}` : ""}` : ""), [program, a, b, zero, lv]);

  const load = useCallback(async () => {
    if (!qs) return;
    const r = await api<RekapData>(`/api/rekap?${qs}`);
    if (r.ok) { setD(r.data); setMsg(null); } else { setD(null); setMsg(toMsg(r)); }
  }, [qs]);
  useEffect(() => { load(); }, [load]);

  if (!program) return <Empty>Buat program dulu di tab <button className="btn sm" onClick={() => go("program")}>Program</button></Empty>;
  const single = d?.weeks.length === 1;

  return (
    <>
      <div className="hero">
        <h1>Rekap Nilai</h1>
        <p>Pilih rekap mingguan atau akumulasi untuk rentang minggu mana pun, lalu unduh Excel atau PDF untuk dicetak.</p>
      </div>
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <button className={`chip ${mode === "minggu" ? "on" : ""}`} onClick={() => setMode("minggu")}>Rekap mingguan</button>
          <button className={`chip ${mode === "akumulasi" ? "on" : ""}`} onClick={() => setMode("akumulasi")}>Rekap akumulasi</button>
        </div>
        {mode === "minggu" ? (
          <WeekChips from={program.week_from} to={program.week_to} value={week} onChange={setWeek} />
        ) : (
          <div className="row">
            <label className="f" style={{ margin: 0 }} htmlFor="rf">Dari minggu</label>
            <input id="rf" className="input" style={{ width: 90 }} type="number" min={program.week_from} max={program.week_to} value={from} onChange={(e) => setFrom(Math.max(program.week_from, Number(e.target.value) || program.week_from))} />
            <label className="f" style={{ margin: 0 }} htmlFor="rt">sampai</label>
            <input id="rt" className="input" style={{ width: 90 }} type="number" min={from} max={program.week_to} value={to} onChange={(e) => setTo(Math.min(program.week_to, Math.max(from, Number(e.target.value) || from)))} />
          </div>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <select className="input" style={{ width: 150 }} value={lv} onChange={(e) => setLv(e.target.value)} aria-label="Filter level">
            <option value="">Semua level</option>
            {LEVELS.map((l) => <option key={l}>{l}</option>)}
          </select>
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={zero} onChange={(e) => setZero(e.target.checked)} /> Murid yang dapat buku tetapi belum ada nilai dihitung 0
          </label>
          <span className="grow" />
          <a className={`btn ${d?.rows.length ? "primary" : ""}`} aria-disabled={!d?.rows.length} href={`/api/rekap/download?${qs}&format=xlsx`}>Unduh Excel</a>
          <a className="btn" aria-disabled={!d?.rows.length} href={`/api/rekap/download?${qs}&format=pdf`}>Unduh PDF</a>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <b className="small">Report PDF</b>
          {mode === "minggu" ? (
            <>
              <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={asli} onChange={(e) => setAsli(e.target.checked)} /> Sertakan lembar asli</label>
              <a className="btn" aria-disabled={!d?.rows.length} href={`/api/rekap/report?program=${program.id}&type=minggu&week=${a}${asli ? "&asli=1" : ""}${lv ? `&level=${lv}` : ""}`}>Report minggu {a}</a>
            </>
          ) : (
            <a className="btn" aria-disabled={!d?.rows.length} href={`/api/rekap/report?program=${program.id}&type=akumulasi&from=${a}&to=${b}${lv ? `&level=${lv}` : ""}`}>Report akumulasi M{a}-M{b}</a>
          )}
          {(mode === "akumulasi" || a === program.week_to) && <a className="btn" href={`/api/rekap/report?program=${program.id}&type=akhir${lv ? `&level=${lv}` : ""}`}>Report akhir program</a>}
        </div>
        <p className="small muted" style={{ marginTop: 6 }}>Report minggu: ringkasan kelas + lembar lengkap tiap murid. Akumulasi/akhir: grafik progres, tren, dan detail per murid.</p>
      </div>
      <Notice m={msg} />
      {d && d.rows.length > 0 ? (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>NIS</th><th>Nama Murid</th><th>Kelas</th><th>Level</th>
                {single ? <><th>Judul Buku</th><th className="num">Nilai</th></> : <>{d.weeks.map((w) => <th key={w} className="num">M{w}</th>)}<th className="num">Jumlah</th><th className="num">Rata-rata</th></>}
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.nis}</td><td>{r.name}</td><td>{r.kelas || "-"}</td><td><LevelBadge level={r.level} /></td>
                  {single ? (
                    <><td>{r.titles[0] || "-"}</td><td className="num"><span className={cell(r.scores[0]).c}>{cell(r.scores[0]).t}</span></td></>
                  ) : (
                    <>
                      {r.scores.map((s, i) => <td key={i} className="num"><span className={cell(s).c}>{cell(s).t}</span></td>)}
                      <td className="num">{r.n ? r.sum : "-"}</td>
                      <td className="num"><b>{r.avg ?? "-"}</b></td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        d && <Empty>Belum ada data untuk pilihan ini. Rekap terisi setelah lembar scan dinilai.</Empty>
      )}
    </>
  );
}
