// Berkas hasil asesmen per murid: 4 docx (transkrip OCR, jawaban editable, penilaian pulpen merah, evaluasi) + 1 PDF ringkas.
import { AlignmentType, BorderStyle, Document, ImageRun, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { ASPEK_LABEL, ASPEK_MAX, ASPEK_ORDER, aspekRaw, catatan, ringkasanFallback, saranGuruFallback, type AspekKey, type GradeStored, type Key } from "./assess";
import { LOGO_PNG_B64 } from "./logo";
import type { SheetFull } from "./store";

export type DocInput = {
  name: string; nis: string; kelas: string; level: string; title: string; week: number; date: string; school: string; period: string;
  keys: Key[]; ocrAnswers: string[]; answers: string[]; grade: GradeStored; sumber: "buku" | "ai"; correctedBy?: string | null;
  /** Riwayat asesmen (laporan akhir program): satu baris per buku yang dikerjakan. */
  history?: HistRow[];
};
export type HistRow = { tanggal: string; buku: string; level: string; sub: number; tb: number; bm: number; nilai: number };

const RED = "D00000";

const p = (text: string, o: { bold?: boolean; size?: number; color?: string; italics?: boolean; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number } = {}) =>
  new Paragraph({ alignment: o.align, spacing: { after: o.after ?? 120 }, children: [new TextRun({ text, bold: o.bold, size: o.size ?? 22, color: o.color, italics: o.italics })] });

const head = (i: DocInput, judul: string): Paragraph[] => [
  p(`AsesmenKu - ${judul}`, { bold: true, size: 32, after: 60 }),
  p(`${i.name} | NIS ${i.nis}${i.kelas ? ` | Kelas ${i.kelas}` : ""} | Level ${i.level}`, { bold: true, after: 40 }),
  p(`Buku: ${i.title} | Minggu ke-${i.week} | ${i.date}`, { color: "555555", after: i.correctedBy ? 40 : 240 }),
  ...(i.correctedBy ? [p(`Sudah dikoreksi oleh admin: ${i.correctedBy}`, { bold: true, color: "1B6B3A", after: 240 })] : []),
];

const pack = (children: Paragraph[]) => Packer.toBuffer(new Document({ sections: [{ properties: { page: { margin: { top: 900, bottom: 900, left: 1100, right: 1100 } } }, children }] }));

function qa(i: DocInput, answers: string[], red?: boolean): Paragraph[] {
  const out: Paragraph[] = [];
  for (const k of i.keys) {
    const a = answers[k.no - 1]?.trim() || "(kosong)";
    out.push(p(`${k.no}. ${k.question}`, { bold: true, after: 40 }));
    if (red) {
      const b = i.grade.butir[k.no - 1];
      out.push(
        new Paragraph({
          spacing: { after: 160 },
          children: [
            new TextRun({ text: `${a}   `, size: 22 }),
            new TextRun({ text: `${b.skor}/10`, bold: true, color: RED, size: 30, font: "Segoe Script" }),
            ...(b.komentar ? [new TextRun({ text: `  ${b.komentar}`, color: RED, size: 18, italics: true })] : []),
          ],
        }),
      );
    } else out.push(p(a, { after: 160 }));
  }
  return out;
}

export const docTranskrip = (i: DocInput) => pack([...head(i, "Transkrip Asli (hasil OCR)"), p("Salinan tulisan tangan murid apa adanya oleh sistem. Tidak diperbaiki dan tidak diubah.", { italics: true, color: "555555", after: 200 }), ...qa(i, i.ocrAnswers)]);

export const docEditable = (i: DocInput) =>
  pack([...head(i, "Jawaban (dapat diedit)"), p("Perbaiki salah baca OCR di bawah ini. Setelah selesai, samakan jawaban di aplikasi (tombol Simpan & nilai ulang) agar penilaian ikut diperbarui.", { italics: true, color: "555555", after: 200 }), ...qa(i, i.answers)]);

export const docPenilaian = (i: DocInput) =>
  pack([
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      indent: { left: 6800 },
      spacing: { after: 160 },
      border: { top: { style: BorderStyle.SINGLE, size: 14, color: RED, space: 4 }, bottom: { style: BorderStyle.SINGLE, size: 14, color: RED, space: 4 }, left: { style: BorderStyle.SINGLE, size: 14, color: RED, space: 8 }, right: { style: BorderStyle.SINGLE, size: 14, color: RED, space: 8 } },
      children: [new TextRun({ text: `${i.grade.total}`, bold: true, color: RED, size: 88, font: "Segoe Script" }), new TextRun({ text: " /100", bold: true, color: RED, size: 32 })],
    }),
    ...head(i, "Hasil Penilaian"),
    ...qa(i, i.answers, true),
  ]);

// Ringkasan lama (4-6 kalimat, tanpa saran guru) tidak dipakai lagi; dibuat ulang saat dinilai ulang. Sementara dipakai versi singkat dari skor.
export const ringkasanOf = (i: DocInput): string => (i.grade.saranGuru && i.grade.ringkasan?.trim()) || ringkasanFallback(i.name, i.grade);
export const saranOf = (i: DocInput): string => i.grade.saranGuru?.trim() || saranGuruFallback(i.name, i.grade);

export function evaluasiLines(i: DocInput): { label: string; text: string }[] {
  const tahan = [...new Set(i.grade.butir.filter((b) => b.tahan).map((b) => b.no))];
  return [
    { label: "Ringkasan hasil", text: ringkasanOf(i) },
    { label: "Saran untuk guru", text: saranOf(i) },
    { label: "Catatan pembacaan dan acuan", text: catatan({ registered: i.name, nama: i.grade.namaRead ?? "", tahan, sumber: i.sumber }).join(" ") },
  ];
}

// ---------- Lembar evaluasi (template Hasil Asesmen) ----------
const NAVY = "173F5A";
const BOXES: { k: AspekKey | "total"; label: string; max: number; fill: string }[] = [
  { k: "substansi", label: "SUBSTANSI", max: ASPEK_MAX.substansi, fill: "E8F0FA" },
  { k: "tata_bahasa", label: "TATA BAHASA", max: ASPEK_MAX.tata_bahasa, fill: "E6F4EC" },
  { k: "berpikir_kritis", label: "BERPIKIR MANDIRI", max: ASPEK_MAX.berpikir_kritis, fill: "FFF4D9" },
  { k: "total", label: "NILAI AKHIR", max: 100, fill: "ECE8F8" },
];
const nilaiOf = (i: DocInput, k: AspekKey | "total") => (k === "total" ? i.grade.total : aspekRaw(i.grade.butir, k));
const logoBuf = () => Buffer.from(LOGO_PNG_B64, "base64");
const bd = { style: BorderStyle.SINGLE, size: 4, color: "D5DEE8" };
const cell = (children: Paragraph[], o: { w: number; fill?: string }) =>
  new TableCell({ width: { size: o.w, type: WidthType.PERCENTAGE }, shading: o.fill ? { type: ShadingType.CLEAR, color: "auto", fill: o.fill } : undefined, margins: { top: 90, bottom: 90, left: 140, right: 140 }, borders: { top: bd, bottom: bd, left: bd, right: bd }, children });

export function docEvaluasi(i: DocInput): Promise<Buffer> {
  const info: [string, string, string, string][] = [["Nama Murid", i.name, "Level", i.level], ["Sekolah", i.school || "-", "Kelas", i.kelas || "-"], ["NIS", i.nis, "Periode", i.period]];
  const infoRows = info.map((r) => new TableRow({ children: [cell([p(r[0], { color: "6B7A89", size: 20, after: 0 })], { w: 18, fill: "F7F9FB" }), cell([p(r[1], { bold: true, size: 21, after: 0 })], { w: 32, fill: "F7F9FB" }), cell([p(r[2], { color: "6B7A89", size: 20, after: 0 })], { w: 18, fill: "F7F9FB" }), cell([p(r[3], { bold: true, size: 21, after: 0 })], { w: 32, fill: "F7F9FB" })] }));
  const boxes = new TableRow({ children: BOXES.map((b) => cell([p(b.label, { bold: true, color: "5B6B7B", size: 18, align: AlignmentType.CENTER, after: 80 }), p(String(nilaiOf(i, b.k)), { bold: true, color: NAVY, size: 56, align: AlignmentType.CENTER, after: 0 }), p(`dari ${b.max}`, { color: "6B7A89", size: 16, align: AlignmentType.CENTER, after: 0 })], { w: 25, fill: b.fill })) });
  const h2 = (t: string) => p(t, { bold: true, color: NAVY, size: 28, after: 100 });
  return Packer.toBuffer(new Document({
    sections: [{
      properties: { page: { margin: { top: 900, bottom: 900, left: 1100, right: 1100 } } },
      children: [
        new Paragraph({ spacing: { after: 160 }, children: [new ImageRun({ type: "png", data: logoBuf(), transformation: { width: 48, height: 63 }, altText: { title: "Logo", description: "Logo Dian Rakyat", name: "logo" } })] }),
        p("Hasil Asesmen", { bold: true, color: NAVY, size: 56, after: 20 }),
        p("Hasil asesmen membaca tertulis murid", { color: "6B7A89", size: 20, after: 240 }),
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: infoRows }),
        p("", { after: 200 }),
        h2("Nilai"),
        p(`Judul buku: ${i.title}`, { color: "5B6B7B", size: 21, after: 100 }),
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [boxes] }),
        p("", { after: 200 }),
        h2("Ringkasan hasil"),
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: [cell([p(ringkasanOf(i), { size: 22, after: 0 })], { w: 100, fill: "E8F5EC" })] })] }),
        p("", { after: 200 }),
        h2("Saran untuk guru"),
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: [cell([p(saranOf(i), { size: 22, after: 0 })], { w: 100, fill: "FFF7E6" })] })] }),
      ],
    }],
  }));
}

export const safe = (s: string, n = 60) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._ -]+/g, "").trim().replace(/\s+/g, "_").slice(0, n) || "x";

export const FILE_NAMES = ["1_Transkrip_Asli_OCR.docx", "2_Jawaban_Editable.docx", "3_Penilaian.docx", "4_Evaluasi.docx"] as const;

export async function buildDocx(i: DocInput, which: 1 | 2 | 3 | 4): Promise<Uint8Array> {
  const fn = [docTranskrip, docEditable, docPenilaian, docEvaluasi][which - 1];
  return new Uint8Array(await fn(i));
}

// ---------- PDF ringkas (penilaian + evaluasi + transkrip asli) ----------
export const ascii = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E]/g, "?");

export type ScanImg = { bytes: Uint8Array; type: string };

const hex = (h: string) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4), 16) / 255);

/** Satu halaman Lembar Evaluasi (template Hasil Asesmen). pageNo = [halaman, total] untuk PDF gabungan, null untuk PDF per murid. */
async function drawEvaluasi(pdf: PDFDocument, page0: PDFPage, i: DocInput, pageNo: [number, number] | null): Promise<void> {
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(Buffer.from(LOGO_PNG_B64, "base64"));
  const W = 595.28, H = 841.89, M = 50, CW = W - 2 * M;
  const navy = hex(NAVY), grey = rgb(0.42, 0.48, 0.54), line = hex("D5DEE8");
  let page = page0;
  let y = H - M;
  page.drawImage(logo, { x: M, y: y - 58, width: 44, height: 58 });
  y -= 58 + 34;
  page.drawText("Hasil Asesmen", { x: M, y, size: 28, font: bold, color: navy });
  y -= 16;
  page.drawText("Hasil asesmen membaca tertulis murid", { x: M, y, size: 9.5, font, color: grey });
  y -= 22;
  // tabel identitas 3 baris x 4 kolom
  const rows: [string, string, string, string][] = [["Nama Murid", i.name, "Level", i.level], ["Sekolah", i.school || "-", "Kelas", i.kelas || "-"], ["NIS", i.nis, "Periode", i.period]];
  const cw = [CW * 0.18, CW * 0.32, CW * 0.18, CW * 0.32], rh = 30;
  rows.forEach((r, ri) => {
    let x = M;
    r.forEach((t, ci) => {
      page.drawRectangle({ x, y: y - rh, width: cw[ci], height: rh, color: hex("F7F9FB"), borderColor: line, borderWidth: 0.8 });
      const f = ci % 2 ? bold : font, size = ci % 2 ? 10.5 : 10;
      let txt = ascii(t); while (txt.length > 3 && f.widthOfTextAtSize(txt, size) > cw[ci] - 16) txt = txt.slice(0, -2);
      page.drawText(txt, { x: x + 10, y: y - rh / 2 - 3.5, size, font: f, color: ci % 2 ? rgb(0.1, 0.1, 0.1) : grey });
      x += cw[ci];
    });
    y -= rh;
  });
  y -= 26;
  page.drawText("Nilai", { x: M, y, size: 15, font: bold, color: navy });
  y -= 15;
  {
    let tt = ascii(`Judul buku: ${i.title}`);
    while (tt.length > 3 && font.widthOfTextAtSize(tt, 10.5) > CW) tt = tt.slice(0, -2);
    page.drawText(tt, { x: M, y, size: 10.5, font, color: grey });
  }
  y -= 12;
  const hist = i.history && i.history.length ? i.history : null;
  const bw = (CW - 3 * 8) / 4, bh = hist ? 74 : 92;
  BOXES.forEach((b, n) => {
    const x = M + n * (bw + 8);
    page.drawRectangle({ x, y: y - bh, width: bw, height: bh, color: hex(b.fill), borderColor: line, borderWidth: 0.8 });
    const lw = bold.widthOfTextAtSize(b.label, 8.5);
    page.drawText(b.label, { x: x + (bw - lw) / 2, y: y - 20, size: 8.5, font: bold, color: grey });
    const v = String(nilaiOf(i, b.k)), vw = bold.widthOfTextAtSize(v, hist ? 26 : 32);
    page.drawText(v, { x: x + (bw - vw) / 2, y: y - (hist ? 49 : 60), size: hist ? 26 : 32, font: bold, color: navy });
    const mx = `dari ${b.max}`, mw = font.widthOfTextAtSize(mx, 8);
    page.drawText(mx, { x: x + (bw - mw) / 2, y: y - (hist ? 64 : 79), size: 8, font, color: grey });
  });
  y -= bh + 22;

  const foot = (pg: PDFPage) => {
    pg.drawLine({ start: { x: M, y: 38 }, end: { x: W - M, y: 38 }, thickness: 0.6, color: line });
    pg.drawText("Dian Rakyat - Hasil Asesmen", { x: M, y: 24, size: 8, font, color: grey });
    if (pageNo) { const t = `Halaman ${pageNo[0]} dari ${pageNo[1]}`; pg.drawText(t, { x: W - M - font.widthOfTextAtSize(t, 8), y: 24, size: 8, font, color: grey }); }
  };
  const need = (h: number) => { if (y - h < 50) { foot(page); page = pdf.addPage([W, H]); y = H - M; } };

  // riwayat asesmen (laporan akhir program): tepat setelah kotak nilai
  if (hist) {
    need(60);
    page.drawText("Riwayat asesmen", { x: M, y, size: 13, font: bold, color: navy });
    y -= 8;
    const cols = [0.14, 0.27, 0.13, 0.14, 0.19, 0.13].map((f) => f * CW);
    const head = ["Tanggal", "Buku / tingkat", "Substansi", "Tata bahasa", "Berpikir mandiri", "Rata-rata"];
    const row = (cells: string[], isHead: boolean) => {
      need(18);
      let x = M;
      page.drawRectangle({ x: M, y: y - 17, width: CW, height: 17, color: isHead ? hex("E8F0FA") : undefined, borderColor: line, borderWidth: 0.5 });
      cells.forEach((t, ci) => {
        const f = isHead ? bold : font, size = 8;
        let txt = ascii(t); while (txt.length > 3 && f.widthOfTextAtSize(txt, size) > cols[ci] - 8) txt = txt.slice(0, -2);
        page.drawText(txt, { x: x + 4, y: y - 12, size, font: f, color: rgb(0.1, 0.1, 0.1) });
        x += cols[ci];
      });
      y -= 17;
    };
    row(head, true);
    for (const h of hist) row([h.tanggal, `${h.buku} (${h.level})`, `${h.sub}/30`, `${h.tb}/40`, `${h.bm}/30`, String(h.nilai)], false);
    y -= 30;
  }

  const box = (title: string, text: string, fill: string, border: string) => {
    const words = ascii(text).split(/\s+/).filter(Boolean), lines: string[] = [];
    let cur = "";
    for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (font.widthOfTextAtSize(t, 10.5) > CW - 32 && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    const lh = 15.5, bhh = lines.length * lh + 20;
    need(bhh + 30);
    page.drawText(title, { x: M, y, size: 15, font: bold, color: navy });
    y -= 12;
    page.drawRectangle({ x: M, y: y - bhh, width: CW, height: bhh, color: hex(fill), borderColor: hex(border), borderWidth: 0.9 });
    lines.forEach((ln, n) => page.drawText(ln, { x: M + 16, y: y - 20 - n * lh + 4, size: 10.5, font, color: rgb(0.1, 0.1, 0.1) }));
    y -= bhh + 22;
  };
  box("Ringkasan hasil", ringkasanOf(i), "E8F5EC", "2E8B57");
  box("Saran untuk guru", saranOf(i), "FFF7E6", "D9A21B");
  foot(page);
}

/** Tambahkan lembar evaluasi satu murid (1 halaman, atau lebih bila riwayatnya panjang) ke PDF yang sedang dibuat. */
export const addEvaluasiPage = (pdf: PDFDocument, i: DocInput) => drawEvaluasi(pdf, pdf.addPage([595.28, 841.89]), i, null);

/** PDF berisi lembar evaluasi semua murid (satu halaman per murid). */
export async function buildEvaluasiPdf(list: DocInput[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (let n = 0; n < list.length; n++) await drawEvaluasi(pdf, pdf.addPage([595.28, 841.89]), list[n], [n + 1, list.length]);
  return pdf.save();
}

/** 5 halaman: hasil penilaian, lembar evaluasi, transkrip OCR asli, transkrip perbaikan, lembar asli (scan). */
export async function buildPdf(i: DocInput, scan?: ScanImg | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 50, MAXW = W - 2 * M;
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const red = rgb(0.82, 0, 0), ink = rgb(0.1, 0.1, 0.1), grey = rgb(0.4, 0.4, 0.4);
  const need = (h: number) => { if (y - h < M) { page = pdf.addPage([W, H]); y = H - M; } };
  const wrap = (t: string, f: PDFFont, size: number, w: number) => {
    const lines: string[] = [];
    for (const para of ascii(t).split(/\n/)) {
      let cur = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const test = cur ? `${cur} ${word}` : word;
        if (f.widthOfTextAtSize(test, size) > w && cur) { lines.push(cur); cur = word; } else cur = test;
      }
      lines.push(cur);
    }
    return lines;
  };
  const text = (t: string, o: { f?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; gap?: number; indent?: number } = {}) => {
    const f = o.f ?? font, size = o.size ?? 10.5, ind = o.indent ?? 0;
    for (const ln of wrap(t, f, size, MAXW - ind)) { need(size + 4); y -= size + 2; page.drawText(ln, { x: M + ind, y, size, font: f, color: o.color ?? ink }); }
    y -= o.gap ?? 6;
  };
  const title = (t: string) => { need(34); y -= 6; page.drawText(ascii(t), { x: M, y: y - 16, size: 15, font: bold, color: ink }); y -= 26; };
  const ident = () => {
    text(`${i.name} | NIS ${i.nis}${i.kelas ? ` | Kelas ${i.kelas}` : ""} | Level ${i.level}`, { f: bold, size: 11, gap: 2 });
    text(`Buku: ${i.title} | Minggu ke-${i.week} | ${i.date}`, { color: grey, size: 9.5, gap: i.correctedBy ? 2 : 12 });
    if (i.correctedBy) text(`Sudah dikoreksi oleh admin: ${i.correctedBy}`, { f: bold, size: 9.5, color: rgb(0.1, 0.42, 0.23), gap: 12 });
  };

  // Halaman 1: penilaian, total besar merah di kanan atas.
  const tot = `${i.grade.total}`;
  page.drawRectangle({ x: W - M - 120, y: H - M - 52, width: 120, height: 56, borderColor: red, borderWidth: 2 });
  page.drawText(tot, { x: W - M - 112, y: H - M - 38, size: 34, font: bold, color: red });
  page.drawText("/100", { x: W - M - 112 + bold.widthOfTextAtSize(tot, 34) + 3, y: H - M - 38, size: 13, font: bold, color: red });
  title("Hasil Penilaian Asesmen Membaca");
  ident();
  y = Math.min(y, H - M - 66);
  for (const k of i.keys) {
    const b = i.grade.butir[k.no - 1];
    text(`${k.no}. ${k.question}`, { f: bold, gap: 2 });
    text(i.answers[k.no - 1]?.trim() || "(kosong)", { indent: 10, gap: 2 });
    text(`Nilai ${b.skor}/10${b.komentar ? ` - ${b.komentar}` : ""}`, { f: bold, color: red, size: 10, indent: 10, gap: 10 });
  }
  await drawEvaluasi(pdf, pdf.addPage([W, H]), i, null);
  const qaPage = (judul: string, ans: string[]) => {
    page = pdf.addPage([W, H]); y = H - M;
    title(judul);
    ident();

    for (const k of i.keys) {
      text(`${k.no}. ${k.question}`, { f: bold, gap: 2 });
      text(ans[k.no - 1]?.trim() || "(kosong)", { indent: 10, gap: 10 });
    }
  };
  qaPage("Transkrip Asli (hasil OCR)", i.ocrAnswers);
  qaPage("Transkrip Hasil Perbaikan", i.answers);
  page = pdf.addPage([W, H]); y = H - M;
  title("Lembar Asli (scan)");
  ident();
  let img: Awaited<ReturnType<typeof pdf.embedJpg>> | null = null;
  try { if (scan) img = /png/i.test(scan.type) ? await pdf.embedPng(scan.bytes) : await pdf.embedJpg(scan.bytes); } catch { img = null; }
  if (img) {
    const sc = Math.min(MAXW / img.width, (y - M) / img.height);
    page.drawImage(img, { x: M + (MAXW - img.width * sc) / 2, y: y - img.height * sc, width: img.width * sc, height: img.height * sc });
  } else text(scan ? "Format gambar scan tidak dapat ditampilkan di PDF." : "Lembar asli tidak tersimpan.", { color: grey });
  return pdf.save();
}

const NO_GRADE: GradeStored = { butir: [], aspek: { substansi: { kuat: [], perbaikan: [], tahan: [], saran: "" }, tata_bahasa: { kuat: [], perbaikan: [], tahan: [], saran: "" }, berpikir_kritis: { kuat: [], perbaikan: [], tahan: [], saran: "" } }, total: 0 };
/** Untuk lembar yang baru dibaca (belum dinilai): hanya boleh dipakai untuk docx 1 (transkrip OCR) dan 2 (jawaban editable). */
export function toReadInput(s: SheetFull): DocInput | null {
  const i = toDocInput(s);
  if (i) return i;
  if (!s.ocr) return null;
  return { ...toDocInput({ ...s, grade: NO_GRADE })!, grade: NO_GRADE };
}
/** Tanggal id-ID dari timestamp database; tidak pernah "Invalid Date". */
export const fmtDate = (v: string | null | undefined, month: "short" | "long"): string => {
  let t = String(v ?? "").trim().replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00");
  if (!/[zZ]$|[+-]\d\d:?\d\d$/.test(t)) t += "Z";
  let d = new Date(t);
  if (Number.isNaN(d.getTime())) d = new Date();
  return d.toLocaleDateString("id-ID", { day: "numeric", month, year: "numeric", timeZone: "Asia/Jakarta" });
};
export function toDocInput(s: SheetFull): DocInput | null {
  if (!s.grade || !s.ocr) return null;
  return {
    name: s.name, nis: s.nis, kelas: s.kelas, level: s.level, title: s.title || "-", week: s.week,
    date: fmtDate(s.updated_at, "short"),
    school: s.program_name, period: fmtDate(s.created_at, "long"),
    keys: s.questions.map((question, idx) => ({ no: idx + 1, question })), ocrAnswers: s.ocr.jawaban, answers: s.answers ?? s.ocr.jawaban, grade: s.grade, sumber: s.source, correctedBy: s.corrected_by,
  };
}

/** Teks evaluasi untuk tampilan layar (dipakai API detail). */
export const evaluasiOf = (s: SheetFull) => {
  const i = toDocInput(s);
  return i ? evaluasiLines(i) : [];
};
