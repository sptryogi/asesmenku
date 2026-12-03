// Rekap nilai: mingguan (1 minggu) dan akumulasi (rentang minggu). Pembuat data + Excel + PDF.
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { scoresOf, studentsOf } from "./store";
import type { Level } from "./types";

export type RekapRow = { id: number; nis: string; name: string; kelas: string; level: Level; scores: (number | null)[]; titles: string[]; status: string[]; avg: number | null; sum: number; n: number };
export type RekapData = { weeks: number[]; rows: RekapRow[]; zeroMissing: boolean };

const r1 = (n: number) => Math.round(n * 10) / 10;
const rank = (l: string) => ["Pemula", "Madya", "Mahir"].indexOf(l);

export async function buildRekap(programId: number, from: number, to: number, opts: { zeroMissing?: boolean; level?: string; kelas?: string } = {}): Promise<RekapData> {
  const [studs, scores] = await Promise.all([studentsOf(programId), scoresOf(programId, from, to)]);
  const weeks = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const sc = new Map(scores.map((s) => [`${s.student_id}:${s.week}`, s]));
  const active = new Set(scores.map((x) => x.week)); // minggu yang sudah punya lembar
  const rows: RekapRow[] = [];
  for (const s of studs) {
    const has = weeks.filter((w) => sc.has(`${s.id}:${w}`));
    if (!has.length) continue; // tidak ikut asesmen pada rentang ini
    const lastW = has[has.length - 1];
    const level = (sc.get(`${s.id}:${lastW}`)?.level as Level | undefined) ?? s.level;
    if (opts.level && level !== opts.level) continue;
    if (opts.kelas && s.kelas !== opts.kelas) continue;
    const scoresRow = weeks.map((w) => {
      const x = sc.get(`${s.id}:${w}`);
      if (x && x.score !== null) return x.score;
      return opts.zeroMissing && active.has(w) ? 0 : null;
    });
    const got = scoresRow.filter((x): x is number => x !== null);
    const sum = r1(got.reduce((a, b) => a + b, 0));
    rows.push({
      id: s.id, nis: s.nis, name: s.name, kelas: s.kelas, level, scores: scoresRow,
      titles: weeks.map((w) => sc.get(`${s.id}:${w}`)?.title || ""),
      status: weeks.map((w) => sc.get(`${s.id}:${w}`)?.status ?? ""),
      avg: got.length ? r1(sum / got.length) : null, sum, n: got.length,
    });
  }
  rows.sort((a, b) => a.kelas.localeCompare(b.kelas, "id", { numeric: true }) || rank(a.level) - rank(b.level) || a.nis.localeCompare(b.nis, "id", { numeric: true }));
  return { weeks, rows, zeroMissing: !!opts.zeroMissing };
}

const fillFor = (v: number | null) => (v === null ? undefined : v >= 75 ? "FFDCFCE7" : v >= 50 ? "FFFFF4E0" : "FFFFE4E6");

export async function rekapXlsx(d: RekapData, programName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const single = d.weeks.length === 1;
  const ws = wb.addWorksheet(single ? `Rekap Minggu ${d.weeks[0]}` : `Akumulasi M${d.weeks[0]}-M${d.weeks[d.weeks.length - 1]}`, { views: [{ state: "frozen", xSplit: 3, ySplit: 3 }] });
  const head = single ? ["NIS", "Nama Murid", "Kelas", "Level", "Judul Buku", "Nilai"] : ["NIS", "Nama Murid", "Kelas", "Level", ...d.weeks.map((w) => `Minggu ${w}`), "Jumlah", "Rata-rata"];
  ws.addRow([`Rekap Nilai Asesmen Membaca - ${programName}`]).font = { bold: true, size: 14 };
  ws.addRow([single ? `Mingguan: minggu ke-${d.weeks[0]}` : `Akumulasi: minggu ke-${d.weeks[0]} sampai ke-${d.weeks[d.weeks.length - 1]}${d.zeroMissing ? " (tanpa nilai dihitung 0)" : " (rata-rata hanya dari minggu yang bernilai)"}`]).font = { italic: true, color: { argb: "FF555555" } };
  const hr = ws.addRow(head);
  hr.font = { bold: true, color: { argb: "FFFFFFFF" } };
  hr.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  hr.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4F46E5" } }));
  for (const r of d.rows) {
    const row = single ? ws.addRow([r.nis, r.name, r.kelas, r.level, r.titles[0], r.scores[0] ?? "-"]) : ws.addRow([r.nis, r.name, r.kelas, r.level, ...r.scores.map((x) => x ?? "-"), r.n ? r.sum : "-", r.avg ?? "-"]);
    row.eachCell((c, i) => {
      if (i > 4 && (!single || i === 6)) {
        c.alignment = { horizontal: "center" };
        if (typeof c.value === "number") c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillFor(c.value) ?? "FFFFFFFF" } };
      }
      c.border = { bottom: { style: "hair", color: { argb: "FFCBD5E1" } } };
    });
  }
  ws.columns = single ? [{ width: 14 }, { width: 32 }, { width: 8 }, { width: 10 }, { width: 38 }, { width: 9 }] : [{ width: 14 }, { width: 32 }, { width: 8 }, { width: 10 }, ...d.weeks.map(() => ({ width: 10 })), { width: 10 }, { width: 11 }];
  if (!single) {
    const t = wb.addWorksheet("Judul Buku per Minggu");
    t.addRow(["NIS", "Nama Murid", ...d.weeks.map((w) => `Minggu ${w}`)]).font = { bold: true };
    for (const r of d.rows) t.addRow([r.nis, r.name, ...r.titles]);
    t.columns = [{ width: 14 }, { width: 32 }, ...d.weeks.map(() => ({ width: 28 }))];
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const clean = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E]/g, "?");

export async function rekapPdf(d: RekapData, programName: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 842, H = 595, M = 32, RH = 17;
  const single = d.weeks.length === 1;
  const fixed: { h: string; w: number; get: (r: RekapRow) => string }[] = [
    { h: "NIS", w: 62, get: (r) => r.nis },
    { h: "Nama Murid", w: 168, get: (r) => r.name },
    { h: "Kelas", w: 40, get: (r) => r.kelas },
    { h: "Level", w: 46, get: (r) => r.level },
  ];
  const fit = (t: string, size: number, max: number, f = font) => {
    let s = clean(t);
    if (f.widthOfTextAtSize(s, size) <= max) return s;
    while (s.length > 1 && f.widthOfTextAtSize(s + "..", size) > max) s = s.slice(0, -1);
    return s + "..";
  };
  const sub = single ? `Rekap mingguan - minggu ke-${d.weeks[0]}` : `Rekap akumulasi - minggu ke-${d.weeks[0]} sampai ke-${d.weeks[d.weeks.length - 1]}${d.zeroMissing ? " (tanpa nilai = 0)" : ""}`;
  const base = fixed.reduce((a, c) => a + c.w, 0);
  const tail = single ? [] : [{ h: "Jumlah", w: 48, get: (r: RekapRow) => (r.n ? String(r.sum) : "-") }, { h: "Rata2", w: 48, get: (r: RekapRow) => (r.avg === null ? "-" : String(r.avg)) }];
  const tailW = tail.reduce((a, c) => a + c.w, 0);
  const PER = single ? 1 : Math.max(1, Math.floor((W - 2 * M - base - tailW) / 40));
  const chunks: number[][] = [];
  for (let i = 0; i < d.weeks.length; i += PER) chunks.push(d.weeks.map((_, k) => k).slice(i, i + PER));

  let page = pdf.addPage([W, H]);
  let y = H - M;
  const header = (idx: number[]) => {
    page.drawText(clean(`Rekap Nilai Asesmen Membaca - ${programName}`), { x: M, y: y - 4, size: 14, font: bold, color: rgb(0.31, 0.27, 0.9) });
    page.drawText(clean(sub), { x: M, y: y - 20, size: 9, font, color: rgb(0.4, 0.4, 0.4) });
    y -= 40;
    page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: RH, color: rgb(0.93, 0.93, 1) });
    let x = M + 3;
    for (const c of fixed) { page.drawText(c.h, { x, y, size: 8.5, font: bold }); x += c.w; }
    if (single) { page.drawText("Judul Buku", { x, y, size: 8.5, font: bold }); x += 290; page.drawText("Nilai", { x, y, size: 8.5, font: bold }); }
    else {
      for (const k of idx) { page.drawText(`M${d.weeks[k]}`, { x, y, size: 8.5, font: bold }); x += 40; }
      for (const c of tail) { page.drawText(c.h, { x, y, size: 8.5, font: bold }); x += c.w; }
    }
    y -= RH;
  };
  for (const [ci, idx] of chunks.entries()) {
    if (ci > 0) { page = pdf.addPage([W, H]); y = H - M; }
    header(idx);
    d.rows.forEach((r, n) => {
      if (y < M + RH) { page = pdf.addPage([W, H]); y = H - M; header(idx); }
      if (n % 2) page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: RH, color: rgb(0.97, 0.97, 0.99) });
      let x = M + 3;
      for (const c of fixed) { page.drawText(fit(c.get(r), 8, c.w - 6), { x, y, size: 8, font }); x += c.w; }
      if (single) { page.drawText(fit(r.titles[0] || "-", 8, 280), { x, y, size: 8, font }); x += 290; page.drawText(r.scores[0] === null ? "-" : String(r.scores[0]), { x, y, size: 8.5, font: bold }); }
      else {
        for (const k of idx) { page.drawText(r.scores[k] === null ? "-" : String(r.scores[k]), { x, y, size: 8, font }); x += 40; }
        for (const c of tail) { page.drawText(c.get(r), { x, y, size: 8, font: bold }); x += c.w; }
      }
      y -= RH;
    });
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) => p.drawText(`Halaman ${i + 1}/${pages.length}`, { x: W - M - 60, y: 14, size: 8, font, color: rgb(0.5, 0.5, 0.5) }));
  return Buffer.from(await pdf.save());
}
