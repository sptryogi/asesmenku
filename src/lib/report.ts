// Report PDF: mingguan (ringkasan + tiap murid 5 halaman), akumulasi (progress), dan akhir program.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { ASPEK_LABEL, ASPEK_ORDER, ASPEK_SOAL, aspekRaw, aspekScore, catatan, nameOk, type AspekKey } from "./assess";
import { addEvaluasiPage, ascii, buildPdf, fmtDate, toDocInput, type DocInput } from "./docs";
import { bookBody, evidenceTokens, scanOf, sheetsOfWeek, type SheetFull } from "./store";

export type ReportKind = "minggu" | "akumulasi" | "akhir";
const W = 595.28, H = 841.89, M = 48, MAXW = W - 2 * M;
const navy = rgb(0.09, 0.25, 0.35), ink = rgb(0.1, 0.1, 0.1), grey = rgb(0.42, 0.42, 0.42), line = rgb(0.85, 0.87, 0.9);
const COLORS = [rgb(0.09, 0.25, 0.35), rgb(0.82, 0.2, 0.2), rgb(0.1, 0.55, 0.35), rgb(0.85, 0.55, 0.05)];
const r1 = (n: number) => Math.round(n * 10) / 10;
const mean = (xs: number[]) => (xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const show = (v: number | null | undefined) => (v === null || v === undefined ? "-" : String(v));

type Stu = { id: number; nis: string; name: string; level: string; kelas: string; by: Map<number, SheetFull> };

function trend(vals: number[]): { label: string; diff: number | null } {
  if (vals.length < 2) return { label: "kurang data", diff: null };
  const h = Math.floor(vals.length / 2);
  const diff = r1((mean(vals.slice(vals.length - h)) ?? 0) - (mean(vals.slice(0, h)) ?? 0));
  return { label: diff >= 5 ? "naik" : diff <= -5 ? "turun" : "stabil", diff };
}

export class Doc {
  pdf!: PDFDocument; font!: PDFFont; bold!: PDFFont; page!: PDFPage; y = 0; foot = ""; first = 0;
  static async make(foot: string) { const d = new Doc(); d.pdf = await PDFDocument.create(); d.font = await d.pdf.embedFont(StandardFonts.Helvetica); d.bold = await d.pdf.embedFont(StandardFonts.HelveticaBold); d.foot = foot; d.add(); return d; }
  add() { this.page = this.pdf.addPage([W, H]); this.y = H - M; }
  need(h: number) { if (this.y - h < M) this.add(); }
  wrap(t: string, f: PDFFont, size: number, w: number) {
    const out: string[] = [];
    for (const para of ascii(t).split(/\n/)) {
      let cur = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const test = cur ? `${cur} ${word}` : word;
        if (f.widthOfTextAtSize(test, size) > w && cur) { out.push(cur); cur = word; } else cur = test;
      }
      out.push(cur);
    }
    return out;
  }
  text(t: string, o: { b?: boolean; size?: number; color?: ReturnType<typeof rgb>; gap?: number; x?: number } = {}) {
    const f = o.b ? this.bold : this.font, size = o.size ?? 10, x = o.x ?? M;
    for (const ln of this.wrap(t, f, size, W - M - x)) { this.need(size + 4); this.y -= size + 2; this.page.drawText(ln, { x, y: this.y, size, font: f, color: o.color ?? ink }); }
    this.y -= o.gap ?? 5;
  }
  h1(t: string, sub?: string) { this.page.drawText(ascii(t), { x: M, y: this.y - 22, size: 22, font: this.bold, color: navy }); this.y -= 34; if (sub) this.text(sub, { color: grey, size: 10, gap: 10 }); }
  h2(t: string) { this.need(36); this.y -= 8; this.page.drawText(ascii(t), { x: M, y: this.y - 12, size: 13, font: this.bold, color: navy }); this.y -= 22; }
  stats(items: [string, string][]) {
    const w = MAXW / items.length;
    this.need(54);
    items.forEach(([k, v], n) => {
      const x = M + n * w;
      this.page.drawRectangle({ x: x + 2, y: this.y - 46, width: w - 4, height: 48, borderColor: line, borderWidth: 1 });
      this.page.drawText(ascii(v).slice(0, 20), { x: x + 8, y: this.y - 22, size: v.length > 7 ? 10 : 16, font: this.bold, color: navy });
      this.page.drawText(ascii(k).slice(0, 26), { x: x + 8, y: this.y - 38, size: 8, font: this.font, color: grey });
    });
    this.y -= 60;
  }
  table(head: string[], widths: number[], rows: string[][], o: { size?: number } = {}) {
    const size = o.size ?? 8.5, rh = 15;
    const fit = (t: string, w: number) => { let s = ascii(t); if (this.font.widthOfTextAtSize(s, size) <= w - 6) return s; while (s.length > 1 && this.font.widthOfTextAtSize(s + "..", size) > w - 6) s = s.slice(0, -1); return s + ".."; };
    const hdr = () => {
      this.need(rh * 2);
      this.page.drawRectangle({ x: M, y: this.y - rh + 4, width: MAXW, height: rh, color: navy });
      let x = M + 3; head.forEach((h, c) => { this.page.drawText(ascii(h), { x, y: this.y - rh + 8, size, font: this.bold, color: rgb(1, 1, 1) }); x += widths[c]; });
      this.y -= rh;
    };
    hdr();
    rows.forEach((r, n) => {
      if (this.y - rh < M) { this.add(); hdr(); }
      if (n % 2) this.page.drawRectangle({ x: M, y: this.y - rh + 4, width: MAXW, height: rh, color: rgb(0.94, 0.96, 0.97) });
      let x = M + 3; r.forEach((c, k) => { this.page.drawText(fit(c, widths[k]), { x, y: this.y - rh + 8, size, font: this.font }); x += widths[k]; });
      this.y -= rh;
    });
    this.y -= 8;
  }
  bars(items: { label: string; v: number | null }[]) {
    for (const it of items) {
      this.need(20);
      this.page.drawText(ascii(it.label), { x: M, y: this.y - 12, size: 9, font: this.font, color: ink });
      this.page.drawRectangle({ x: M + 120, y: this.y - 14, width: 300, height: 11, color: rgb(0.93, 0.95, 0.96) });
      if (it.v !== null) this.page.drawRectangle({ x: M + 120, y: this.y - 14, width: 3 * Math.min(100, it.v), height: 11, color: navy });
      this.page.drawText(show(it.v), { x: M + 428, y: this.y - 12, size: 9, font: this.bold });
      this.y -= 20;
    }
    this.y -= 4;
  }
  chart(labels: string[], series: { name: string; vals: (number | null)[] }[], h = 150) {
    this.need(h + 40);
    const x0 = M + 28, w = MAXW - 36, top = this.y - 8, bot = top - h;
    for (const g of [0, 25, 50, 75, 100]) {
      const yy = bot + (g / 100) * h;
      this.page.drawLine({ start: { x: x0, y: yy }, end: { x: x0 + w, y: yy }, thickness: 0.5, color: line });
      this.page.drawText(String(g), { x: M, y: yy - 3, size: 7.5, font: this.font, color: grey });
    }
    const n = labels.length, px = (i: number) => x0 + (n === 1 ? w / 2 : (i / (n - 1)) * w);
    const step = Math.max(1, Math.ceil(n / 14));
    labels.forEach((l, i) => { if (i % step === 0) this.page.drawText(ascii(l), { x: px(i) - 6, y: bot - 12, size: 7.5, font: this.font, color: grey }); });
    series.forEach((s, si) => {
      const col = COLORS[si % COLORS.length];
      let prev: { x: number; y: number } | null = null;
      s.vals.forEach((v, i) => {
        if (v === null) { prev = null; return; }
        const pt = { x: px(i), y: bot + (Math.min(100, Math.max(0, v)) / 100) * h };
        if (prev) this.page.drawLine({ start: prev, end: pt, thickness: 1.6, color: col });
        this.page.drawCircle({ x: pt.x, y: pt.y, size: 2.4, color: col });
        prev = pt;
      });
    });
    let lx = x0;
    series.forEach((s, si) => { this.page.drawRectangle({ x: lx, y: bot - 27, width: 8, height: 8, color: COLORS[si % COLORS.length] }); this.page.drawText(ascii(s.name), { x: lx + 12, y: bot - 26, size: 8, font: this.font }); lx += 24 + this.font.widthOfTextAtSize(ascii(s.name), 8) + 10; });
    this.y = bot - 40;
  }
  footers() {
    const pages = this.pdf.getPages();
    for (let i = this.first; i < pages.length; i++) pages[i].drawText(ascii(`${this.foot} | Halaman ${i + 1 - this.first}`), { x: M, y: 22, size: 8, font: this.font, color: grey });
  }
}

const sheetOk = (s: SheetFull) => !!s.grade && s.score !== null;
const aspV = (s: SheetFull, k: AspekKey) => (s.grade ? aspekScore(s.grade.butir, k) : null);

const pearson = (x: number[], y: number[]): number | null => {
  const n = x.length;
  if (n < 5) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? Math.round((sxy / Math.sqrt(sxx * syy)) * 100) / 100 : null;
};
const pct = (n: number, t: number) => (t ? `${Math.round((n / t) * 100)}%` : "-");

/** Analisis nilai per aspek: per kelas, per level, keterkaitan antaraspek, dan pola jawaban (lengkap/sebagian/salah) per aspek. */
export function analisis(d: Doc, flat: SheetFull[], list: Stu[]) {
  const avgOf = (ss: SheetFull[], k: AspekKey) => mean(ss.map((s) => aspV(s, k)).filter((v): v is number => v !== null));
  const grp = (key: (s: SheetFull) => string, label: string, order?: string[]) => {
    const keys = [...new Set(flat.map(key))].sort((p, q) => (order ? order.indexOf(p) - order.indexOf(q) : p.localeCompare(q, "id", { numeric: true })));
    const rows = keys.map((g) => {
      const ss = flat.filter((s) => key(s) === g);
      return { g, ss, n: new Set(ss.map((s) => s.student_id)).size, v: ASPEK_ORDER.map((k) => avgOf(ss, k)), t: mean(ss.map((s) => s.score as number)) };
    });
    d.h2(label);
    d.table([label.split(" ").pop() as string, "Murid", "Substansi", "Tata bahasa", "Berpikir mandiri", "Rata-rata"], [120, 56, 76, 76, 96, 70], rows.map((r) => [r.g || "-", String(r.n), ...r.v.map(show), show(r.t)]));
    return rows;
  };
  d.add();
  d.h1("Analisis Nilai per Aspek", "Nilai aspek skala 0-100 (rata-rata seluruh lembar dalam periode).");
  const kel = grp((s) => s.kelas || "-", "Analisis per Kelas");
  const lev = grp((s) => s.level, "Analisis per Level", ["Pemula", "Madya", "Mahir"]);
  const lines: string[] = [];
  const best = (rows: { g: string; t: number | null }[], w: string) => { const r = rows.filter((x) => x.t !== null).sort((p, q) => (q.t as number) - (p.t as number)); if (r.length >= 2) lines.push(`${w} tertinggi: ${r[0].g} (${r[0].t}); terendah: ${r[r.length - 1].g} (${r[r.length - 1].t}).`); };
  best(kel, "Rata-rata kelas"); best(lev, "Rata-rata level");
  for (const r of lev) { const vs = ASPEK_ORDER.map((k, i) => ({ k, v: r.v[i] })).filter((x) => x.v !== null).sort((p, q) => (p.v as number) - (q.v as number)); if (vs.length) lines.push(`Level ${r.g}: paling lemah di ${ASPEK_LABEL[vs[0].k]} (${vs[0].v}), paling kuat di ${ASPEK_LABEL[vs[vs.length - 1].k]} (${vs[vs.length - 1].v}).`); }
  d.h2("Keterkaitan antaraspek");
  const per = list.map((x) => { const ss = [...x.by.values()]; return ASPEK_ORDER.map((k) => avgOf(ss, k)); }).filter((v) => v.every((z) => z !== null)) as number[][];
  const rel: string[] = [];
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
    const r = pearson(per.map((v) => v[a]), per.map((v) => v[b]));
    if (r === null) continue;
    const m = Math.abs(r), kuat = m >= 0.6 ? "kuat" : m >= 0.3 ? "sedang" : "lemah";
    rel.push(`${ASPEK_LABEL[ASPEK_ORDER[a]]} dan ${ASPEK_LABEL[ASPEK_ORDER[b]]}: keterkaitan ${kuat}${m >= 0.3 ? (r > 0 ? " (murid yang kuat di satu aspek cenderung kuat di aspek lainnya)" : " (murid yang kuat di satu aspek cenderung lebih lemah di aspek lainnya)") : " (kedua aspek berjalan hampir terpisah)"}, r = ${r}.`);
  }
  if (!rel.length) d.text("Data murid belum cukup (minimal 5 murid) untuk menghitung keterkaitan antaraspek.", { size: 9.5, color: grey });
  for (const t of [...rel, ...lines]) d.text(`- ${t}`, { size: 9.5, gap: 3 });

  // pola jawaban per butir
  d.h2("Pola jawaban per aspek");
  const cnt = (k: AspekKey) => { const c = [0, 0, 0]; for (const s of flat) for (const b of s.grade!.butir) if (ASPEK_SOAL[k].includes(b.no)) c[b.skor === 10 ? 0 : b.skor === 5 ? 1 : 2]++; return c; };
  const LBL: Record<AspekKey, [string, string, string]> = {
    substansi: ["Jawaban benar dan lengkap", "Benar tetapi ada salah tulis / kurang lengkap", "Jawaban salah atau kosong"],
    tata_bahasa: ["Benar, ejaan dan tanda baca tepat", "Benar dengan 1-2 kesalahan ejaan/tanda baca", "Salah 3 kali atau lebih"],
    berpikir_kritis: ["Menjawab dan disertai alasan/penjelasan", "Menjawab tetapi tanpa penjelasan", "Tidak menjawab substansi / kosong"],
  };
  const rows: string[][] = [];
  const sum: string[] = [];
  for (const k of ASPEK_ORDER) {
    const c = cnt(k), t = c[0] + c[1] + c[2];
    LBL[k].forEach((l, i) => rows.push([i === 0 ? ASPEK_LABEL[k] : "", l, String(c[i]), pct(c[i], t)]));
    sum.push(k === "substansi" ? `Substansi: ${pct(c[0], t)} jawaban benar dan lengkap, ${pct(c[2], t)} salah atau kosong.`
      : k === "tata_bahasa" ? `Tata bahasa: ${pct(c[0], t)} jawaban tanpa kesalahan, ${pct(c[1], t)} dengan 1-2 kesalahan, ${pct(c[2], t)} dengan 3 kesalahan atau lebih.`
      : `Berpikir mandiri: ${pct(c[0], t)} jawaban disertai alasan, ${pct(c[1], t)} hanya jawaban tanpa penjelasan, ${pct(c[2], t)} tidak menjawab.`);
  }
  d.table(["Aspek", "Pola jawaban", "Butir", "Persen"], [96, 262, 50, 60], rows);
  d.text("Satu butir = satu soal pada satu lembar. Soal substansi 1-3, tata bahasa 4-7, berpikir mandiri 8-10.", { size: 8.5, color: grey, gap: 6 });
  for (const t of sum) d.text(`- ${t}`, { size: 9.5, gap: 3 });
}

export async function buildReport(a: { programId: number; programName: string; from: number; to: number; kind: ReportKind; asli: boolean; level?: string }): Promise<Uint8Array | null> {
  const weeks = Array.from({ length: a.to - a.from + 1 }, (_, i) => a.from + i);
  const all: SheetFull[][] = [];
  for (const w of weeks) all.push((await sheetsOfWeek(a.programId, w)).filter((s) => sheetOk(s) && (!a.level || s.level === a.level)));
  const flat = all.flat();
  if (!flat.length) return null;
  const stu = new Map<number, Stu>();
  for (const s of flat) {
    const x = stu.get(s.student_id) ?? { id: s.student_id, nis: s.nis, name: s.name, level: s.level, kelas: s.kelas, by: new Map() };
    x.by.set(s.week, s); x.level = s.level; stu.set(s.student_id, x);
  }
  const list = [...stu.values()];
  const today = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
  const scoreOf = (x: Stu) => weeks.map((w) => x.by.get(w)?.score ?? null);
  const nz = (xs: (number | null)[]) => xs.filter((v): v is number => v !== null);
  const aspAvg = (ss: SheetFull[], k: AspekKey) => mean(ss.map((s) => aspV(s, k)).filter((v): v is number => v !== null));

  const title = a.kind === "minggu" ? `Report Asesmen Minggu ke-${a.from}` : a.kind === "akhir" ? "Report Akhir Program" : `Report Akumulasi Minggu ${a.from}-${a.to}`;
  const d = await Doc.make(`${a.programName} | ${title}`);
  d.h1(title, `${a.programName} | Dicetak ${today}${a.level ? ` | Level ${a.level}` : ""}`);

  const avgAll = mean(flat.map((s) => s.score as number));
  const need = flat.filter((s) => s.status === "perlu_cek").length;

  if (a.kind === "minggu") {
    const ss = all[0];
    const hi = ss.reduce((m, s) => ((s.score as number) > (m.score as number) ? s : m), ss[0]);
    const lo = ss.reduce((m, s) => ((s.score as number) < (m.score as number) ? s : m), ss[0]);
    const lvc = (["Madya", "Mahir", "Pemula"] as const).map((l) => ({ l, n: ss.filter((s) => s.level === l).length })).filter((x) => x.n);
    const idOf = (s: SheetFull) => !nameOk(s.ocr?.nama ?? s.grade?.namaRead ?? "", s.name);
    const ident = ss.filter(idOf).length;
    const koreksi = ss.filter((s) => s.corrected_by).length;
    d.text(`${ss.length} lembar dinilai: ${lvc.map((x) => `${x.n} ${x.l}`).join(", ")}. Laporan memuat daftar nilai per murid, catatan pemeriksaan, transkripsi sepuluh jawaban, skor tiap butir, tiga nilai aspek, dan lembar asli.`, { size: 9.5 });
    d.text(`${koreksi} dari ${ss.length} lembar sudah dikoreksi admin. ${ident} lembar memerlukan konfirmasi nama/identitas.`, { size: 9.5 });
    d.text(`Tanggal cetak laporan: ${today}. Nama tulisan tangan, nama cetak, dan catatan yang berbeda tetap dicatat; tidak dilakukan penggabungan murid secara otomatis.`, { size: 9.5, gap: 8 });
    d.h2("Cara membaca");
    d.text("TB = Tata bahasa, soal 4-7. S = Substansi, soal 1-3. BM = Berpikir mandiri, soal 8-10 yang memerlukan penalaran. Nilai 0-100. I = identitas perlu konfirmasi.", { size: 9.5, gap: 8 });
    d.stats([["Murid dinilai", String(ss.length)], ["Rata-rata nilai", show(avgAll)], ["Tertinggi", `${hi.score}`], ["Terendah", `${lo.score}`], ["Perlu dicek", String(need)]]);
    d.text(`Nilai tertinggi: ${hi.name} (${hi.score}). Nilai terendah: ${lo.name} (${lo.score}).`, { size: 9.5, color: grey, gap: 8 });
    d.h2("Rata-rata per level");
    d.bars((["Pemula", "Madya", "Mahir"] as const).map((l) => ({ label: `${l} (${ss.filter((s) => s.level === l).length} murid)`, v: mean(ss.filter((s) => s.level === l).map((s) => s.score as number)) })).filter((x) => !x.label.includes("(0 ")));
    d.h2("Rata-rata per aspek (skor 0-100)");
    d.bars(ASPEK_ORDER.map((k) => ({ label: ASPEK_LABEL[k], v: aspAvg(ss, k) })));
    d.h2("Sebaran nilai");
    d.bars([{ label: "Nilai 75-100", v: r1((ss.filter((s) => (s.score as number) >= 75).length / ss.length) * 100) }, { label: "Nilai 50-74", v: r1((ss.filter((s) => (s.score as number) >= 50 && (s.score as number) < 75).length / ss.length) * 100) }, { label: "Nilai di bawah 50", v: r1((ss.filter((s) => (s.score as number) < 50).length / ss.length) * 100) }]);
    d.text("Sebaran dalam persen murid.", { size: 8.5, color: grey });
    d.h2("Daftar laporan");
    d.table(["NIS", "Nama", "Level", "TB", "S", "BM", "Tinjau"], [62, 200, 52, 50, 50, 50, 34], ss.map((s) => [s.nis, s.name, s.level, show(aspV(s, "tata_bahasa")), show(aspV(s, "substansi")), show(aspV(s, "berpikir_kritis")), idOf(s) ? "I" : "-"]));
    // catatan pemeriksaan (hanya lembar yang perlu perhatian)
    const notes = ss.map((s) => {
      const parts: string[] = [];
      const rn = s.ocr?.nama ?? s.grade?.namaRead ?? "";
      const cat = catatan({ registered: s.name, nama: rn, tahan: [], sumber: s.source });
      if (idOf(s) || !rn.trim()) parts.push(cat[0]);
      if (s.note) parts.push(s.note);
      return { s, text: parts.join(" ") };
    }).filter((x) => x.text);
    d.add();
    d.h2("Catatan untuk pemeriksaan");
    d.text("Konfirmasikan nama sebelum menghubungkan hasil dengan NIS. Periksa lembar yang bercatatan dengan scan aslinya.", { size: 9.5, gap: 10 });
    if (!notes.length) d.text("Tidak ada lembar yang memerlukan catatan khusus.", { size: 9.5, color: grey });
    for (const n of notes) { d.need(40); d.text(`${n.s.nis} - ${n.s.name}`, { b: true, size: 10, gap: 1 }); d.text(n.text, { size: 9.5, gap: 8 }); }
    // acuan teks buku: potongan isi buku yang dipakai menilai lembar minggu ini
    d.add();
    d.h2("Acuan teks buku");
    d.text("Potongan berikut berasal dari teks buku di Pustaka yang digunakan memeriksa isi jawaban. Tanda ... menunjukkan potongan konteks, bukan kalimat baru. Contoh jawaban terbuka pada laporan bukan satu-satunya jawaban yang diterima.", { size: 9.5, gap: 10 });
    const seen = new Set<string>();
    for (const s of ss) {
      const key = s.book_id ? `b${s.book_id}` : `t${s.title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      d.need(60);
      if (!s.book_id) { d.text(`${s.title || "-"}`, { b: true, size: 10.5, gap: 1 }); d.text("Teks buku tidak ada di Pustaka; penilaian memakai pengetahuan AI, jadi detail jawaban perlu dicek guru.", { size: 9.5, gap: 8 }); continue; }
      d.text(`${s.book_title || s.title} | NLB-${String(s.book_id).padStart(4, "0")}`, { b: true, size: 10.5, gap: 2 });
      const body = (await bookBody(s.book_id)) ?? "";
      const low = body.toLowerCase(), toks = evidenceTokens(s.title, s.questions);
      const spots: number[] = [];
      for (const t of toks) { const p = low.indexOf(t.toLowerCase()); if (p >= 0 && spots.every((q) => Math.abs(q - p) > 600)) spots.push(p); if (spots.length >= 2) break; }
      if (!spots.length) spots.push(0);
      for (const p of spots) { const st = Math.max(0, p - 120); d.text(`"${st > 0 ? "..." : ""}${body.slice(st, st + 380).replace(/\s+/g, " ").trim()}..."`, { size: 9, color: grey, gap: 5 }); }
      d.y -= 4;
    }
  } else {
    const wk = weeks.map((_, i) => mean(nz(all[i].map((s) => s.score))));
    const got = nz(wk);
    const tr = trend(got);
    d.stats([["Murid", String(list.length)], ["Minggu dinilai", String(all.filter((x) => x.length).length)], ["Rata-rata keseluruhan", show(avgAll)], ["Tren kelas", tr.label], ["Perlu dicek", String(need)]]);
    d.h2("Grafik rata-rata per minggu");
    const lv = (["Pemula", "Madya", "Mahir"] as const).filter((l) => flat.some((s) => s.level === l));
    d.chart(weeks.map((w) => `M${w}`), [{ name: "Semua", vals: wk }, ...lv.map((l) => ({ name: l, vals: weeks.map((_, i) => mean(nz(all[i].filter((s) => s.level === l).map((s) => s.score)))) }))]);
    d.text(tr.diff === null ? "Belum cukup minggu untuk menilai tren." : `Rata-rata kelas ${tr.label === "stabil" ? "relatif stabil" : tr.label} (selisih ${tr.diff > 0 ? "+" : ""}${tr.diff} poin antara paruh awal dan paruh akhir periode).`, { size: 9.5, gap: 8 });
    d.h2("Rata-rata per aspek selama periode");
    d.bars(ASPEK_ORDER.map((k) => ({ label: ASPEK_LABEL[k], v: aspAvg(flat, k) })));
    d.h2("Ringkasan per murid");
    const sum = list.map((x) => { const v = nz(scoreOf(x)); return { x, v, avg: mean(v), t: trend(v) }; });
    d.table(["NIS", "Nama", "Level", "Rata2", "Terakhir", "Terbaik", "Tren"], [58, 170, 50, 48, 52, 52, 60], sum.map(({ x, v, avg, t }) => [x.nis, x.name, x.level, show(avg), show(v[v.length - 1]), show(v.length ? Math.max(...v) : null), t.label]));
    if (a.kind === "akhir") analisis(d, flat, list);
    if (a.kind === "akhir") {
      const ranked = sum.filter((s) => s.avg !== null).sort((p, q) => (q.avg as number) - (p.avg as number));
      const imp = sum.filter((s) => s.t.diff !== null).sort((p, q) => (q.t.diff as number) - (p.t.diff as number));
      d.add();
      d.h2("Kesimpulan program");
      d.text(`Program ${a.programName} mencakup ${weeks.length} minggu dengan ${list.length} murid dinilai dan rata-rata keseluruhan ${show(avgAll)}. ${tr.diff === null ? "" : `Secara umum capaian kelas ${tr.label === "stabil" ? "relatif stabil" : tr.label} (${tr.diff > 0 ? "+" : ""}${tr.diff} poin).`}`, { gap: 8 });
      const asp = ASPEK_ORDER.map((k) => ({ k, v: aspAvg(flat, k) })).filter((x) => x.v !== null).sort((p, q) => (q.v as number) - (p.v as number));
      if (asp.length) d.text(`Aspek terkuat: ${ASPEK_LABEL[asp[0].k]} (${asp[0].v}). Aspek yang paling perlu ditingkatkan: ${ASPEK_LABEL[asp[asp.length - 1].k]} (${asp[asp.length - 1].v}).`, { gap: 8 });
      d.h2("Capaian tertinggi (rata-rata)");
      d.table(["Nama", "Level", "Rata2"], [260, 80, 80], ranked.slice(0, 5).map((s) => [s.x.name, s.x.level, show(s.avg)]));
      d.h2("Peningkatan terbesar");
      d.table(["Nama", "Level", "Selisih (poin)"], [260, 80, 100], imp.slice(0, 5).map((s) => [s.x.name, s.x.level, `${(s.t.diff as number) > 0 ? "+" : ""}${s.t.diff}`]));
      d.h2("Perlu pendampingan (rata-rata terendah)");
      d.table(["Nama", "Level", "Rata2", "Tren"], [220, 80, 70, 80], ranked.slice(-5).reverse().map((s) => [s.x.name, s.x.level, show(s.avg), s.t.label]));
    }
    // detail per murid (akumulasi); laporan akhir memakai lembar evaluasi di bagian akhir
    if (a.kind !== "akhir") for (const { x, v, avg, t } of sum) {
      d.add();
      d.h1(x.name, `NIS ${x.nis}${x.kelas ? ` | Kelas ${x.kelas}` : ""} | Level ${x.level}`);
      const ss = weeks.map((w) => x.by.get(w)).filter((s): s is SheetFull => !!s);
      d.stats([["Rata-rata", show(avg)], ["Nilai terakhir", show(v[v.length - 1])], ["Terbaik", show(v.length ? Math.max(...v) : null)], ["Terendah", show(v.length ? Math.min(...v) : null)], ["Tren", t.label]]);
      d.chart(weeks.map((w) => `M${w}`), [{ name: "Nilai", vals: scoreOf(x) }, ...ASPEK_ORDER.map((k) => ({ name: ASPEK_LABEL[k], vals: weeks.map((w) => { const s = x.by.get(w); return s ? aspV(s, k) : null; }) }))]);
      const av = ASPEK_ORDER.map((k) => ({ k, v: aspAvg(ss, k) })).filter((z) => z.v !== null).sort((p, q) => (q.v as number) - (p.v as number));
      const last = weeks[weeks.length - 1];
      d.text(`Performa sampai minggu ke-${last}: rata-rata ${show(avg)} dari ${v.length} lembar. ${t.diff === null ? "Belum cukup data untuk melihat tren." : `Nilai ${t.label}${t.label === "stabil" ? "" : ` ${Math.abs(t.diff)} poin`} dibanding paruh awal periode.`}${av.length > 1 ? ` Aspek terkuat: ${ASPEK_LABEL[av[0].k]} (${av[0].v}); perlu ditingkatkan: ${ASPEK_LABEL[av[av.length - 1].k]} (${av[av.length - 1].v}).` : ""}`, { gap: 8 });
      d.table(["Minggu", "Judul buku", "Subst.", "T.Bhs", "B.Krit", "Nilai"], [48, 214, 46, 46, 46, 46], ss.map((s) => [`M${s.week}`, s.title || "-", show(aspV(s, "substansi")), show(aspV(s, "tata_bahasa")), show(aspV(s, "berpikir_kritis")), show(s.score)]));
    }
  }
  d.footers();
  if (a.kind === "akhir") {
    // lembar evaluasi tiap murid: sama seperti evaluasi harian (nilai & catatan dari asesmen terbaru) + riwayat asesmen
    for (const x of list) {
      const ss = weeks.map((w) => x.by.get(w)).filter((z): z is SheetFull => !!z);
      const last = ss[ss.length - 1];
      const di = toDocInput(last);
      if (!di) continue;
      const history: DocInput["history"] = ss.map((z) => ({ tanggal: fmtDate(z.created_at, "short"), buku: z.title || "-", level: z.level, sub: aspekRaw(z.grade!.butir, "substansi"), tb: aspekRaw(z.grade!.butir, "tata_bahasa"), bm: aspekRaw(z.grade!.butir, "berpikir_kritis"), nilai: z.grade!.total }));
      await addEvaluasiPage(d.pdf, { ...di, history });
    }
    return d.pdf.save();
  }
  if (a.kind !== "minggu") return d.pdf.save();

  // mingguan: tempel lembar lengkap (4-5 halaman) tiap murid
  d.first = 0;
  for (const s of all[0]) {
    const di = toDocInput(s);
    if (!di) continue;
    const sc = a.asli ? await scanOf(a.programId, s.id) : null;
    const one = await PDFDocument.load(await buildPdf(di, sc ? { bytes: new Uint8Array(Buffer.from(sc.b64, "base64")), type: sc.type } : null));
    const idx = one.getPageIndices().filter((i, n, arr) => a.asli || n < arr.length - 1);
    for (const p of await d.pdf.copyPages(one, idx)) d.pdf.addPage(p);
  }
  return d.pdf.save();
}
