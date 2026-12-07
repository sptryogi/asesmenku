// Logika murni penilaian asesmen (tanpa jaringan/DB): prompt OCR & penilai, parser, pembulatan skor 0/5/10, dan teks evaluasi.
import { nameScore } from "./match";
import type { Level } from "./types";

/** pertanyaan = soal cetak yang terbaca dari kertas; qsrc = asal soal yang dipakai; setId = id daftar soal PDF yang dipakai; conflict = pilihan lain (soal list PDF atau soal kertas) yang bisa dipakai pengganti. */
export type Ocr = { nis: string; nama: string; level?: string; judul: string; jawaban: string[]; pertanyaan?: string[]; qsrc?: "list" | "scan"; setId?: number; conflict?: { kind: "list" | "scan"; setId?: number; title: string }; perluCek: boolean; alasan: string };
export type Butir = { no: number; skor: 0 | 5 | 10; komentar: string; tahan: boolean };
export type Aspek = { kuat: number[]; perbaikan: number[]; tahan: number[]; saran: string };
export type AspekKey = "tata_bahasa" | "substansi" | "berpikir_kritis";
export type Assessment = { butir: Butir[]; aspek: Record<AspekKey, Aspek>; total: number };
export type GradeStored = Assessment & { namaRead?: string; nisRead?: string; judulRead?: string };
export type Key = { no: number; question: string };

export const ASPEK_LABEL: Record<AspekKey, string> = { substansi: "Substansi", tata_bahasa: "Tata bahasa", berpikir_kritis: "Berpikir kritis" };
export const ASPEK_ORDER: AspekKey[] = ["substansi", "tata_bahasa", "berpikir_kritis"];
/** Kelompok soal per aspek (ubah di sini bila susunan soal berbeda). */
export const ASPEK_SOAL: Record<AspekKey, number[]> = { substansi: [1, 2, 3], tata_bahasa: [4, 5, 6, 7], berpikir_kritis: [8, 9, 10] };
export const ASPEK_NOMOR: Record<AspekKey, string> = { substansi: "1-3", tata_bahasa: "4-7", berpikir_kritis: "8-10" };
/** Skor aspek 0-100 = jumlah skor butir / (10 x jumlah butir) x 100. null = ditahan (ada butir belum terbaca). */
export function aspekScore(butir: { no: number; skor: number; tahan: boolean }[], k: AspekKey): number | null {
  const bs = butir.filter((b) => ASPEK_SOAL[k].includes(b.no));
  if (!bs.length || bs.some((b) => b.tahan)) return null;
  return Math.round((bs.reduce((a, b) => a + b.skor, 0) / (10 * bs.length)) * 1000) / 10;
}
export const UNREADABLE = "[tidak terbaca]";

/** Skor hanya boleh 0, 5, atau 10. */
export const snap = (v: unknown): 0 | 5 | 10 => {
  const n = Number(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return 0;
  return n >= 7.5 ? 10 : n >= 2.5 ? 5 : 0;
};

function json(text: string): Record<string, unknown> | null {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
}

export function ocrPrompt(): string {
  return `Ini foto/scan satu lembar "ASESMEN MEMBACA" yang dijawab murid dengan tulisan tangan (10 soal bernomor).
Tugasmu HANYA menyalin (transkripsi/OCR) apa yang tertulis, BUKAN menilai dan BUKAN memperbaiki:
1. Baca identitas di bagian atas kertas: NAMA murid (terpenting), LEVEL (Pemula/Madya/Mahir) bila ada, NIS dan kelas bila ada, serta judul buku. Susunan kolom bisa berbeda-beda; tulis apa adanya.
2. Untuk soal 1-10, salin jawaban tulisan tangan PERSIS seperti tertulis, kata demi kata, huruf demi huruf: pertahankan salah eja, salah tata bahasa, singkatan, dan kalimat yang tidak utuh. JANGAN memperbaiki ejaan, tata bahasa, atau isi, jangan melengkapi kalimat, jangan merapikan.
3. DILARANG menebak. Jangan memakai teks soal, isi buku, atau logika cerita untuk menentukan kata yang dibaca; jawaban murid bisa salah atau tidak nyambung dengan soal, dan itu harus disalin apa adanya. Baca hanya dari goresan yang terlihat. Bila sebuah kata tidak jelas, tulis ${UNREADABLE} untuk kata itu saja (kata lain tetap disalin). Jangan mengarang kalimat yang terdengar masuk akal.
4. Jawaban kosong tulis "" (string kosong). Coretan yang dicoret murid tidak disalin.
5. Di "jawaban" salin hanya tulisan tangan murid. Teks soal cetak JANGAN masuk ke "jawaban". ABAIKAN teks cetak lain: judul/kop lembar, nomor halaman, footer/catatan kaki di bagian bawah kertas (mis. baris kecil berbunyi "NL | A: | S: | B:... | NAMA:... | LEVEL:... | BUKU:... | TANGGAL:..." — JANGAN disalin ke jawaban mana pun), watermark, logo, tanggal cetak, dan petunjuk pengerjaan. Jawaban terakhir (soal 10) berhenti di tulisan tangan terakhir; apa pun yang tercetak di bawahnya BUKAN bagian jawaban.
6. Salin juga teks SOAL cetak nomor 1-10 apa adanya ke "pertanyaan" (tanpa nomor, tanpa footer, tanpa tulisan tangan murid). Bila soal tidak tercetak/terbaca, tulis "".
7. Set perlu_cek=true bila foto buram/terpotong, nama tidak terbaca, atau ada soal yang tidak dapat dibaca; jelaskan singkat di "alasan".

Balas HANYA JSON tanpa teks lain, tepat 10 elemen pada "jawaban" dan 10 pada "pertanyaan" (urut soal 1..10):
{"nis":"","nama":"","level":"","judul":"","pertanyaan":["","","","","","","","","",""],"jawaban":["","","","","","","","","",""],"perlu_cek":false,"alasan":""}`;
}

/**
 * Footer cetak lembar ("NL | A:<kode> | S:<uuid> | B:NLB-.. | C:6 | W:tgl | P:1/1 NUSALITERASI | ID:.. | NAMA:.. | LEVEL:.. | BUKU:.. | TANGGAL:..") bukan jawaban/soal.
 * Dipotong mulai dari tanda pertama yang cocok, walau OCR sedikit berbeda (spasi, "I" untuk "|", dll).
 */
const FOOTER_SIGNS: RegExp[] = [
  /\bN\s?L\s*[|Il1]\s*A\s*:/i,
  /\bNUSALITERASI\b/i,
  /\bNLB\s*-\s*\d{4}\s*-\s*\d+/i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}/i,
  /[|Il]\s*[ASBCWP]\s*:\s*[^|\s]*\s*[|Il]\s*[ASBCWP]\s*:/i,
  /\bID\s*:\s*\d+\s*[|Il]\s*NAMA\s*:/i,
  /\bNAMA\s*:[^|]*[|Il]\s*LEVEL\s*:/i,
  /\bLEVEL\s*:[^|]*[|Il]\s*BUKU\s*:/i,
  /\bBUKU\s*:[^|]*[|Il]\s*TANGGAL\s*:/i,
  /\bTANGGAL\s*:\s*\d{4}-\d{2}-\d{2}/i,
  /\bNL[A-Za-z]?\s*[|Il1]\s*A\s*:/i,
  /\bA\s*:\s*[0-9a-f]{8,}/i,
  /\b(?=[0-9a-f]*\d)[0-9a-f]{12,}\b/i,
  /\bW\s*:\s*\d{4}-\d{2}-\d{2}/i,
  /\bP\s*:\s*\d+\s*\/\s*\d+\s*[A-Z]*\s*[|Il]?\s*(?:NUSALITERASI|ID\s*:)/i,
  /\bC\s*:\s*\d+\s*[|Il]\s*[WP]\s*:/i,
];
const FOOTER_TAIL = /(?:[\s|]*(?:\bN\s?L\b|\b[ASBCWP]\s*:[^|\s]*|\bNLB\b))+[\s|]*$/i;
export function stripFooter(t: string): { text: string; footer: string } {
  let at = -1;
  for (const r of FOOTER_SIGNS) {
    const m = r.exec(t);
    if (m && (at < 0 || m.index < at)) at = m.index;
  }
  if (at < 0) return { text: t, footer: "" };
  return { text: t.slice(0, at).replace(FOOTER_TAIL, "").replace(/[\s|]+$/, "").trim(), footer: t.slice(at) };
}
const fv = (f: string, k: string) => new RegExp(`${k}\\s*:\\s*([^|]*)`, "i").exec(f)?.[1]?.trim() ?? "";

export function parseOcr(text: string): Ocr | null {
  const j = json(text);
  if (!j) return null;
  const raw = j.jawaban ?? j.answers ?? j.soal;
  const pick = (v: unknown): string => {
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      return String(o.teks ?? o.jawaban ?? o.text ?? "");
    }
    return String(v ?? "");
  };
  let arr: unknown[];
  if (Array.isArray(raw)) {
    const byNo = new Map<number, unknown>();
    raw.forEach((v, i) => byNo.set(v && typeof v === "object" && Number.isFinite(Number((v as Record<string, unknown>).no)) ? Number((v as Record<string, unknown>).no) : i + 1, v));
    arr = Array.from({ length: 10 }, (_, i) => byNo.get(i + 1));
  } else if (raw && typeof raw === "object") arr = Array.from({ length: 10 }, (_, i) => (raw as Record<string, unknown>)[String(i + 1)]);
  else return null;
  let footer = "";
  const jawaban = arr.map((v) => {
    const r = stripFooter(pick(v).trim());
    if (r.footer) footer = r.footer;
    return r.text.slice(0, 1500);
  });
  const pq = Array.isArray(j.pertanyaan) ? j.pertanyaan : [];
  const pertanyaan = pq.length ? Array.from({ length: 10 }, (_, i) => stripFooter(String(pq[i] ?? "").replace(/^\s*\d+\s*[.)]\s*/, "").trim()).text.slice(0, 600)) : undefined;
  return { pertanyaan, nis: String(j.nis ?? "").trim(), nama: String(j.nama ?? "").trim() || fv(footer, "NAMA"), level: String(j.level ?? "").trim() || fv(footer, "LEVEL"), judul: String(j.judul ?? "").trim() || fv(footer, "BUKU"), jawaban, perluCek: j.perlu_cek === true, alasan: String(j.alasan ?? "").trim().slice(0, 300) };
}

const LEVEL_RULE: Record<Level, string> = {
  Pemula: "Murid level PEMULA: maklumi ejaan, tanda baca, kalimat tidak utuh, dan bahasa sederhana. Nilai terutama pemahaman isi; jawaban singkat yang benar boleh 10.",
  Madya: "Murid level MADYA: maklumi salah ketik dan ejaan ringan. Harapkan kalimat cukup jelas dan jawaban cukup lengkap.",
  Mahir: "Murid level MAHIR: maklumi salah ketik, tetapi harapkan jawaban lengkap, tepat, dan untuk soal pendapat disertai alasan serta bukti dari bacaan.",
};

/** Prompt penilai. `excerpts` = isi buku (cuplikan); null = buku tidak tersedia, AI memakai pengetahuannya sendiri. */
export function assessPrompt(level: string, title: string, keys: Key[], answers: string[], excerpts: string | null): string {
  const blok = keys.map((k) => `Soal ${k.no}: ${k.question}\nJawaban murid: ${answers[k.no - 1]?.trim() || "(kosong)"}`).join("\n\n");
  const acuan = excerpts
    ? `ACUAN PENILAIAN = isi buku di bawah ini. Tentukan sendiri jawaban yang tepat dari isi buku, lalu bandingkan dengan jawaban murid. Cuplikan boleh terpotong ("[...]"); bila suatu fakta tidak ada di cuplikan, boleh dilengkapi pengetahuanmu tentang buku ini.\n<<<ISI BUKU\n${excerpts}\nISI BUKU>>>`
    : `ACUAN PENILAIAN: teks buku tidak tersedia. Gunakan pengetahuanmu sendiri tentang buku/tokoh/cerita "${title}". Bila kamu tidak yakin suatu fakta benar atau salah, jangan menghukum murid: beri 5 dan tulis di komentar bahwa jawaban belum dapat diverifikasi.`;
  return `Kamu guru penilai asesmen membaca yang adil dan konsisten. Buku: "${title}". ${LEVEL_RULE[level as Level] ?? LEVEL_RULE.Madya}

${acuan}

Soal dikelompokkan menurut aspek, dan tiap kelompok punya rubrik sendiri. Skor tiap soal HANYA 0, 5, atau 10.

A. Soal SUBSTANSI (soal 1-3):
- 10 = jawaban benar dan sesuai dengan pertanyaan.
- 5 = jawaban benar, tetapi ada salah tulis atau salah eja.
- 0 = jawaban tidak benar.
- 0 = jawaban kosong.

B. Soal TATA BAHASA (soal 4-7):
- 10 = jawaban benar, ejaan benar, dan tanda baca benar.
- 5 = jawaban benar dengan maksimum 2 kesalahan ejaan dan/atau tanda baca.
- 0 = jawaban salah karena kesalahan huruf/tanda baca/ejaan 3 kali atau lebih.

C. Soal BERPIKIR MANDIRI / KRITIS (soal 8-10):
- 10 = jawaban menjawab substansi pertanyaan dan disertai alasan atau penjelasan.
- 5 = jawaban menjawab substansi pertanyaan, tetapi tanpa alasan atau penjelasan.
- 0 = jawaban tidak menjawab substansi pertanyaan.
- 0 = jawaban kosong.

Rubrik di atas yang menentukan skor; keterangan level murid hanya membantu menimbang ketika ragu. Soal 8-10 tidak punya jawaban benar-salah mutlak: nilai apakah substansi dijawab dan ada alasannya. Ejaan tidak menurunkan skor soal substansi lebih dari 5 dan tidak memengaruhi soal 8-10.
Jawaban yang mengandung ${UNREADABLE}: beri skor 0 dan tahan=true (bukti belum pasti, bukan jawaban kosong).

Setelah itu isi evaluasi tiga aspek dengan menyebut NOMOR soal. Isi tiap aspek hanya dengan nomor soal dari kelompoknya (substansi 1-3, tata_bahasa 4-7, berpikir_kritis 8-10). Tiap aspek: "kuat" (nomor dengan bukti kuat), "perbaikan" (nomor yang perlu diperbaiki), "tahan" (nomor yang belum bisa dinilai pasti karena tidak terbaca), "saran" (1-2 kalimat arahan latihan untuk murid, bahasa Indonesia sederhana).

${blok}

Balas HANYA JSON tanpa teks lain:
{"butir":[{"no":1,"skor":10,"komentar":"<=15 kata","tahan":false}],"aspek":{"substansi":{"kuat":[],"perbaikan":[],"tahan":[],"saran":""},"tata_bahasa":{"kuat":[],"perbaikan":[],"tahan":[],"saran":""},"berpikir_kritis":{"kuat":[],"perbaikan":[],"tahan":[],"saran":""}}}
"butir" harus berisi tepat 10 elemen, soal 1..10. Jangan memakai tanda kutip ganda (") di dalam teks komentar/saran; pakai tanda kutip tunggal. Komentar singkat.`;
}

const nums = (v: unknown): number[] => (Array.isArray(v) ? [...new Set(v.map((x) => Math.round(Number(x))).filter((n) => n >= 1 && n <= 10))].sort((a, b) => a - b) : []);
const aspek = (v: unknown): Aspek => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { kuat: nums(o.kuat), perbaikan: nums(o.perbaikan), tahan: nums(o.tahan), saran: String(o.saran ?? "").trim().slice(0, 400) };
};

/** Cadangan bila JSON model rusak (mis. tanda kutip ganda di komentar): ambil no/skor/tahan dan daftar aspek dengan regex. Wajib 10 butir lengkap, kalau tidak null (dinilai ulang). */
function salvage(text: string): Record<string, unknown> | null {
  const t = text.replace(/```(?:json)?/gi, "");
  const parts = t.split(/(?="no"\s*:\s*\d+)/).slice(1);
  const butir: Record<string, unknown>[] = [];
  for (const seg of parts) {
    const m = /^"no"\s*:\s*(\d+)\s*,\s*"skor"\s*:\s*(\d+)/.exec(seg);
    if (!m) continue;
    const k = /"komentar"\s*:\s*"([\s\S]*?)"\s*,\s*"tahan"/.exec(seg);
    butir.push({ no: Number(m[1]), skor: Number(m[2]), komentar: k ? k[1].replace(/\\?"/g, "'") : "", tahan: /"tahan"\s*:\s*true/.test(seg.split('"aspek"')[0]) });
  }
  if (new Set(butir.map((b) => b.no)).size < 10) return null;
  const arr = (blok: string, key: string) => {
    const m = new RegExp(`"${key}"\\s*:\\s*\\[([^\\]]*)\\]`).exec(blok);
    return m ? (m[1].match(/\d+/g) ?? []).map(Number) : [];
  };
  const asp = (name: string) => {
    const i = t.indexOf(`"${name}"`);
    const blok = i < 0 ? "" : t.slice(i, i + 900);
    const sr = /"saran"\s*:\s*"([\s\S]*?)"\s*\}/.exec(blok);
    return { kuat: arr(blok, "kuat"), perbaikan: arr(blok, "perbaikan"), tahan: arr(blok, "tahan"), saran: sr ? sr[1].replace(/\\?"/g, "'") : "" };
  };
  return { butir, aspek: { tata_bahasa: asp("tata_bahasa"), substansi: asp("substansi"), berpikir_kritis: asp("berpikir_kritis") } };
}

/** Skor dibulatkan ke 0/5/10 dan total DIHITUNG ULANG (bukan dari model). Soal yang tidak dikembalikan model = 0 + tahan. */
export function parseAssessment(text: string, answers: string[]): Assessment | null {
  const j = json(text) ?? salvage(text);
  if (!j || !Array.isArray(j.butir)) return null;
  const by = new Map<number, Record<string, unknown>>();
  for (const b of j.butir as Record<string, unknown>[]) by.set(Math.round(Number(b?.no)), b);
  const butir: Butir[] = Array.from({ length: 10 }, (_, i) => {
    const b = by.get(i + 1);
    const unread = answers[i]?.includes(UNREADABLE) ?? false;
    return { no: i + 1, skor: b ? snap(b.skor) : 0, komentar: String(b?.komentar ?? (b ? "" : "Tidak dinilai model.")).trim().slice(0, 160), tahan: unread || b?.tahan === true || !b };
  });
  const a = (j.aspek ?? {}) as Record<string, unknown>;
  const grp = (k: AspekKey): Aspek => {
    const x = aspek(a[k]), g = ASPEK_SOAL[k], inG = (n: number) => g.includes(n);
    return { kuat: x.kuat.filter(inG), perbaikan: x.perbaikan.filter(inG), tahan: butir.filter((b) => b.tahan && inG(b.no)).map((b) => b.no), saran: x.saran };
  };
  return { butir, aspek: { tata_bahasa: grp("tata_bahasa"), substansi: grp("substansi"), berpikir_kritis: grp("berpikir_kritis") }, total: butir.reduce((s, x) => s + x.skor, 0) };
}

export const total = (b: { skor: number }[]) => b.reduce((s, x) => s + x.skor, 0);
const list = (n: number[]) => n.join(", ");

/** Kalimat evaluasi per aspek, disusun tetap (bukan karangan model) dari daftar nomor + saran. */
export function aspekText(a: Aspek): string {
  const out: string[] = [];
  out.push(a.kuat.length ? `Bukti relatif kuat pada nomor ${list(a.kuat)}.` : "Belum ada butir dengan bukti kuat pada aspek ini.");
  if (a.tahan.length) out.push(`Nilai aspek ditahan; baca ulang nomor ${list(a.tahan)}.`);
  if (a.perbaikan.length) out.push(`Fokus perbaikan nomor ${list(a.perbaikan)}.`);
  if (a.saran) out.push(a.saran);
  return out.join(" ");
}

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type Meta = { registered: string; nama: string; tahan: number[]; sumber: "buku" | "ai" };

export function catatan(m: Meta): string[] {
  const out: string[] = [];
  const same = m.nama && norm(m.nama) === norm(m.registered);
  out.push(m.nama ? `Nama tulisan tangan ${m.nama}${same ? "" : `; nama terdaftar ${m.registered}`}.` : `Nama tulisan tangan tidak terbaca; nama terdaftar ${m.registered}.`);
  if (m.tahan.length) out.push(`Ejaan jawaban ${list(m.tahan)} kurang jelas; perlu verifikasi.`);
  out.push("Penanda [tidak terbaca] atau poin ditahan berarti bukti belum pasti, bukan jawaban kosong. Skor satu aspek ditahan bila ada butirnya yang belum terbaca.");
  out.push(m.sumber === "buku" ? "Acuan penilaian: isi buku yang diunggah ke Pustaka Buku." : "Acuan penilaian: pengetahuan AI tentang buku ini (teks buku belum diunggah), sehingga ketepatan detail perlu dicek guru.");
  return out;
}

/** Nama di kertas "cocok" bila minimal setengah kata namanya mirip nama terdaftar; kosong = tidak diketahui (dianggap cocok). */
export function nameOk(read: string, registered: string): boolean {
  if (!norm(read)) return true;
  return nameScore(read, registered) >= 0.5;
}
