// Berkas hasil asesmen per murid: 4 docx (transkrip OCR, jawaban editable, penilaian pulpen merah, evaluasi) + 1 PDF ringkas.
import { AlignmentType, BorderStyle, Document, Packer, Paragraph, TextRun } from "docx";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { ASPEK_LABEL, ASPEK_NOMOR, ASPEK_ORDER, aspekScore, aspekText, catatan, type GradeStored, type Key } from "./assess";
import type { SheetFull } from "./store";

export type DocInput = {
  name: string; nis: string; kelas: string; level: string; title: string; week: number; date: string;
  keys: Key[]; ocrAnswers: string[]; answers: string[]; grade: GradeStored; sumber: "buku" | "ai"; correctedBy?: string | null;
};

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

export function evaluasiLines(i: DocInput): { label: string; text: string }[] {
  const tahan = [...new Set(i.grade.butir.filter((b) => b.tahan).map((b) => b.no))];
  return [
    ...ASPEK_ORDER.map((k) => ({ label: ASPEK_LABEL[k], text: aspekText(i.grade.aspek[k]) })),
    { label: "Catatan pembacaan dan acuan", text: catatan({ registered: i.name, nama: i.grade.namaRead ?? "", tahan, sumber: i.sumber }).join(" ") },
  ];
}

export const docEvaluasi = (i: DocInput) =>
  pack([...head(i, "Lembar Evaluasi"), p(`Nilai total: ${i.grade.total}/100`, { bold: true, color: RED, size: 26, after: 200 }), ...evaluasiLines(i).flatMap((e) => [p(e.label, { bold: true, size: 24, after: 40 }), p(e.text, { after: 200 })])]);

export const safe = (s: string, n = 60) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._ -]+/g, "").trim().replace(/\s+/g, "_").slice(0, n) || "x";

export const FILE_NAMES = ["1_Transkrip_Asli_OCR.docx", "2_Jawaban_Editable.docx", "3_Penilaian.docx", "4_Evaluasi.docx"] as const;

export async function buildDocx(i: DocInput, which: 1 | 2 | 3 | 4): Promise<Uint8Array> {
  const fn = [docTranskrip, docEditable, docPenilaian, docEvaluasi][which - 1];
  return new Uint8Array(await fn(i));
}

// ---------- PDF ringkas (penilaian + evaluasi + transkrip asli) ----------
export const ascii = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E]/g, "?");

export type ScanImg = { bytes: Uint8Array; type: string };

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
  page = pdf.addPage([W, H]); y = H - M;
  const navy = rgb(0.09, 0.25, 0.35);
  const h2 = (t: string) => { need(30); y -= 8; page.drawText(ascii(t), { x: M, y: y - 12, size: 13, font: bold, color: navy }); y -= 22; };
  page.drawText("Lembar Evaluasi", { x: M, y: y - 20, size: 24, font: bold, color: navy }); y -= 40;
  ident();
  y -= 14;
  // tabel aspek: Aspek | Nomor yang dinilai | Skor / 100
  const cols = [M + 8, M + 190, M + 400], rowH = 22;
  page.drawRectangle({ x: M, y: y - 6, width: MAXW, height: rowH, color: navy });
  ["Aspek", "Nomor yang dinilai", "Skor / 100"].forEach((h, c) => page.drawText(h, { x: cols[c], y: y, size: 10, font: bold, color: rgb(1, 1, 1) }));
  y -= rowH;
  (["tata_bahasa", "substansi", "berpikir_kritis"] as const).forEach((k, n) => {
    if (n % 2) page.drawRectangle({ x: M, y: y - 6, width: MAXW, height: rowH, color: rgb(0.93, 0.96, 0.97) });
    const sc = aspekScore(i.grade.butir, k);
    page.drawText(ascii(ASPEK_LABEL[k]), { x: cols[0], y, size: 10, font });
    page.drawText(ASPEK_NOMOR[k], { x: cols[1], y, size: 10, font });
    page.drawText(sc === null ? "Ditahan" : String(sc), { x: cols[2], y, size: 10, font: bold, color: sc === null ? grey : ink });
    y -= rowH;
  });
  y -= 8;
  h2("Dasar penilaian");
  text("Setiap soal diberi skor 0, 5, atau 10. Skor aspek = jumlah skor soal pada aspek itu / (10 x jumlah soal aspek) x 100. Tiga aspek dilaporkan terpisah; nilai total (0-100) adalah jumlah skor 10 soal.", { size: 9.5, gap: 4 });
  text("Substansi (soal 1-3): 10 jawaban benar sesuai pertanyaan; 5 benar tetapi ada salah tulis/salah eja; 0 tidak benar atau kosong.", { size: 9.5, gap: 4 });
  text("Tata bahasa (soal 4-7): 10 jawaban benar, ejaan dan tanda baca benar; 5 benar dengan maksimum 2 salah eja/tanda baca; 0 salah karena kesalahan huruf, tanda baca, atau ejaan 3 kali atau lebih.", { size: 9.5, gap: 4 });
  text("Berpikir mandiri (soal 8-10): 10 menjawab substansi disertai alasan/penjelasan; 5 menjawab substansi tanpa alasan; 0 tidak menjawab substansi atau kosong.", { size: 9.5, gap: 8 });
  const ev = evaluasiLines(i);
  for (const k of ["tata_bahasa", "substansi", "berpikir_kritis"] as const) { h2(ASPEK_LABEL[k]); text(aspekText(i.grade.aspek[k]), { size: 10, gap: 6 }); }
  h2("Catatan pembacaan dan acuan");
  text(ev[ev.length - 1].text, { size: 10, gap: 6 });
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
export function toDocInput(s: SheetFull): DocInput | null {
  if (!s.grade || !s.ocr) return null;
  const d = new Date(s.updated_at.replace(" ", "T") + (/[zZ]|[+-]\d\d(:?\d\d)?$/.test(s.updated_at) ? "" : "Z"));
  return {
    name: s.name, nis: s.nis, kelas: s.kelas, level: s.level, title: s.title || "-", week: s.week,
    date: d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }),
    keys: s.questions.map((question, idx) => ({ no: idx + 1, question })), ocrAnswers: s.ocr.jawaban, answers: s.answers ?? s.ocr.jawaban, grade: s.grade, sumber: s.source, correctedBy: s.corrected_by,
  };
}

/** Teks evaluasi untuk tampilan layar (dipakai API detail). */
export const evaluasiOf = (s: SheetFull) => {
  const i = toDocInput(s);
  return i ? evaluasiLines(i) : [];
};
