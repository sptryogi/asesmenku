// Logika murni penilaian asesmen (tanpa jaringan/DB): prompt OCR & penilai, parser, pembulatan skor 0/5/10, dan teks evaluasi.
import { nameScore } from "./match";
import type { Level } from "./types";

/** pertanyaan = soal cetak yang terbaca dari kertas; qsrc = asal soal yang dipakai; setId = id daftar soal PDF yang dipakai; conflict = pilihan lain (soal list PDF atau soal kertas) yang bisa dipakai pengganti. */
export type Ocr = { ref?: (string | null)[]; nis: string; nama: string; level?: string; judul: string; jawaban: string[]; pertanyaan?: string[]; qsrc?: "list" | "scan"; setId?: number; conflict?: { kind: "list" | "scan"; setId?: number; title: string }; perluCek: boolean; alasan: string };
/** tahan tidak dipakai lagi (selalu false): penilaian hanya dijalankan admin setelah mengoreksi. kunci/kutipan = jawaban acuan dan potongan buku asalnya; verif = kutipan ditemukan di teks buku. */
export type Butir = { no: number; skor: 0 | 5 | 10; komentar: string; tahan: boolean; kunci?: string; kutipan?: string; verif?: boolean };
export type Aspek = { kuat: number[]; perbaikan: number[]; tahan: number[]; saran: string };
export type AspekKey = "tata_bahasa" | "substansi" | "berpikir_kritis";
export type Assessment = { butir: Butir[]; aspek: Record<AspekKey, Aspek>; total: number };
export type GradeStored = Assessment & { namaRead?: string; nisRead?: string; judulRead?: string; ringkasan?: string; saranGuru?: string; basis?: string[] };
export type Key = { no: number; question: string; ref?: string };

export const ASPEK_LABEL: Record<AspekKey, string> = { substansi: "Substansi", tata_bahasa: "Tata bahasa", berpikir_kritis: "Berpikir mandiri" };
export const ASPEK_ORDER: AspekKey[] = ["substansi", "tata_bahasa", "berpikir_kritis"];
/** Kelompok soal per aspek (ubah di sini bila susunan soal berbeda). */
export const ASPEK_SOAL: Record<AspekKey, number[]> = { substansi: [1, 2, 3], tata_bahasa: [4, 5, 6, 7], berpikir_kritis: [8, 9, 10] };
export const ASPEK_NOMOR: Record<AspekKey, string> = { substansi: "1-3", tata_bahasa: "4-7", berpikir_kritis: "8-10" };
/** Skor aspek 0-100 = jumlah skor butir / (10 x jumlah butir) x 100. */
export function aspekScore(butir: { no: number; skor: number; tahan?: boolean }[], k: AspekKey): number | null {
  const bs = butir.filter((b) => ASPEK_SOAL[k].includes(b.no));
  if (!bs.length) return null;
  return Math.round((bs.reduce((a, b) => a + b.skor, 0) / (10 * bs.length)) * 1000) / 10;
}
/** Skor mentah per aspek (jumlah skor butir): substansi 0-30, tata bahasa 0-40, berpikir mandiri 0-30. */
export const ASPEK_MAX: Record<AspekKey, number> = { substansi: 30, tata_bahasa: 40, berpikir_kritis: 30 };
export const aspekRaw = (butir: { no: number; skor: number }[], k: AspekKey): number => butir.filter((b) => ASPEK_SOAL[k].includes(b.no)).reduce((a, b) => a + b.skor, 0);
export type Kategori = "sangat_baik" | "baik" | "sedang" | "kurang";
/** Kategori dari persentase (nilai/maksimum): 90-100 sangat baik, 75-89 baik, 60-74 sedang, 0-59 kurang. Berlaku untuk nilai keseluruhan dan tiap aspek. */
export const kategoriPct = (pct: number): Kategori => { const p = Math.round(pct); return p >= 90 ? "sangat_baik" : p >= 75 ? "baik" : p >= 60 ? "sedang" : "kurang"; };
export const kategori = (k: AspekKey | "total", v: number): Kategori => kategoriPct((v / (k === "total" ? 100 : ASPEK_MAX[k])) * 100);
export const KAT_LABEL: Record<Kategori, string> = { sangat_baik: "Sangat baik", baik: "Baik", sedang: "Sedang", kurang: "Kurang" };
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
export type Prev = { answers: string[]; butir: Butir[] };
const sameAns = (a: string | undefined, b: string | undefined) => norm(a ?? "") === norm(b ?? "");
/** Soal yang jawabannya tidak berubah sejak penilaian sebelumnya (dengan acuan yang sama): skornya DIKUNCI agar tidak berubah-ubah. */
export function fixedOf(prev: Prev | null | undefined, answers: string[]): Map<number, Butir> {
  const m = new Map<number, Butir>();
  if (prev) for (let i = 0; i < 10; i++) if (prev.butir[i] && prev.answers[i] !== undefined && sameAns(prev.answers[i], answers[i])) m.set(i + 1, prev.butir[i]);
  return m;
}

export function assessPrompt(level: string, title: string, keys: Key[], answers: string[], excerpts: string | null, prev?: Prev | null): string {
  const fixed = fixedOf(prev, answers);
  const blok = keys.map((k) => {
    const base = `Soal ${k.no}: ${k.question}${k.ref ? `\nJawaban yang diharapkan (referensi dari bank soal): ${k.ref}` : ""}\nJawaban murid: ${answers[k.no - 1]?.trim() || "(kosong)"}`;
    const f = fixed.get(k.no);
    if (f) return `${base}\n(SUDAH DINILAI, JANGAN DIUBAH: skor ${f.skor}${f.kunci ? `; kunci: ${f.kunci}` : ""}. Salin skor ini.)`;
    const pk = prev?.butir[k.no - 1]?.kunci;
    return pk ? `${base}\n(Kunci dari penilaian sebelumnya: ${pk}. Pertahankan kunci ini kecuali jelas bertentangan dengan isi buku.)` : base;
  }).join("\n\n");
  const acuan = excerpts
    ? `ACUAN PENILAIAN = isi buku di bawah ini. Tentukan sendiri jawaban yang tepat dari isi buku, lalu bandingkan dengan jawaban murid. Cuplikan boleh terpotong ("[...]"); bila suatu fakta tidak ada di cuplikan, boleh dilengkapi pengetahuanmu tentang buku ini.\n<<<ISI BUKU\n${excerpts}\nISI BUKU>>>`
    : `ACUAN PENILAIAN: teks buku tidak tersedia. Gunakan pengetahuanmu sendiri tentang buku/tokoh/cerita "${title}". Bila kamu tidak yakin suatu fakta benar atau salah, jangan menghukum murid: beri 5 dan tulis di komentar bahwa jawaban belum dapat diverifikasi.`;
  return `Kamu guru penilai asesmen membaca yang adil dan konsisten. Buku: "${title}". ${LEVEL_RULE[level as Level] ?? LEVEL_RULE.Madya}

${acuan}

Soal dikelompokkan menurut aspek, dan tiap kelompok punya rubrik sendiri. Skor tiap soal HANYA 0, 5, atau 10.

A. Soal SUBSTANSI (soal 1-3):
- 10 = jawaban benar dan sesuai dengan pertanyaan.
- 5 = jawaban benar sebagian/kurang lengkap, atau benar tetapi ada salah tulis yang mengubah kata.
- 0 = jawaban jelas tidak benar.
- 0 = jawaban kosong.

B. Soal TATA BAHASA (soal 4-7):
- 10 = jawaban benar, ejaan benar, dan tanda baca benar (ejaan/tanda baca/kapital hanya diperiksa bila pertanyaannya menyangkut hal itu, lihat TOLERANSI).
- 5 = jawaban benar dengan maksimum 2 kesalahan ejaan dan/atau tanda baca.
- 0 = jawaban salah karena kesalahan huruf/tanda baca/ejaan 3 kali atau lebih.

C. Soal BERPIKIR MANDIRI / KRITIS (soal 8-10):
- 10 = jawaban menjawab substansi pertanyaan dan disertai alasan atau penjelasan.
- 5 = jawaban menjawab substansi pertanyaan, tetapi tanpa alasan atau penjelasan.
- 0 = jawaban tidak menjawab substansi pertanyaan.
- 0 = jawaban kosong.

Rubrik di atas yang menentukan skor; keterangan level murid hanya membantu menimbang ketika ragu. Soal 8-10 tidak punya jawaban benar-salah mutlak: nilai apakah substansi dijawab dan ada alasannya. Ejaan tidak menurunkan skor soal substansi lebih dari 5 dan tidak memengaruhi soal 8-10.
Jawaban yang mengandung ${UNREADABLE}: beri skor 0 dan tahan=true (bukti belum pasti, bukan jawaban kosong).

Bila sebuah soal punya "Jawaban yang diharapkan (referensi dari bank soal)", pakai itu sebagai pegangan utama jawaban yang benar untuk soal 1-7, dan sebagai contoh arah jawaban untuk soal 8-10 (jawaban murid boleh berbeda selama substansinya terjawab dan beralasan). Tetap cari kutipan di isi buku; bila referensi jelas bertentangan dengan isi buku, utamakan buku dan tulis hal itu di komentar.

CARA MENILAI (wajib, urut, untuk setiap soal):
1. Cari di ISI BUKU bagian yang menjawab soal itu. Salin potongannya PERSIS (maks. 25 kata, kata demi kata dari buku) ke "kutipan". Untuk soal 8-10 yang berupa pendapat, "kutipan" boleh kosong.
2. Tulis "kunci": jawaban yang benar menurut kutipan itu (singkat). Untuk soal pendapat tulis "pendapat bebas".
3. Bandingkan jawaban murid dengan "kunci", lalu beri skor menurut rubrik.
TOLERANSI (penting, nilai dengan adil dan murah hati, jangan terlalu tegas):
- Jawaban yang memuat kunci/jawaban benar TETAP BENAR walau lebih lengkap atau menyebut lebih dari yang diminta (misal kunci menyebut 1 tokoh utama, murid menyebut 2 tokoh dan salah satunya sesuai kunci, atau keduanya memang tokoh utama menurut buku: skor 10). Jawaban tambahan tidak menjadi alasan skor 0 selama tidak bertentangan dengan buku dan inti jawabannya benar.
- Jawaban dengan kata/makna yang berbeda dari kunci tetapi masih sama artinya (sinonim, parafrase, penjelasan dengan kalimat sendiri) dihitung benar. Jawaban kunci tidak harus sama persis kata demi kata.
- Jawaban yang benar sebagian atau mendekati kunci (hanya sebagian jawaban benar, atau benar tetapi kurang lengkap) boleh diberi 5. Skor 0 hanya untuk jawaban yang jelas salah/bertentangan dengan kunci, tidak menjawab pertanyaan, atau kosong.
- Bila ragu antara dua skor, pilih skor yang lebih tinggi, terutama untuk murid level Pemula dan Madya (toleransi paling besar untuk Pemula, lalu Madya, lebih ketat sedikit untuk Mahir).
- Soal 1-3 dan 8-10: JANGAN pedulikan huruf besar/kecil (kapital), tanda baca, atau ejaan kecil; nilai isi jawabannya saja. Salah eja yang masih jelas terbaca maksudnya tidak mengurangi skor.
- Soal 4-7 (aspek tata bahasa): periksa ejaan, tanda baca, atau huruf kapital HANYA bila pertanyaannya memang menyuruh/menyangkut hal itu (misal "tambahkan tanda baca", "tulis dengan huruf kapital yang benar", "perbaiki kalimat"). Bila pertanyaan tidak menyangkut hal itu, nilai isi jawabannya saja dan jangan mengurangi skor karena huruf kapital/tanda baca.
Tetap berlaku: dua jawaban yang artinya berlawanan (misal "tenang" dan "lemas") tidak mungkin sama-sama benar. Jawaban yang sama harus selalu mendapat skor yang sama. Nilai hanya dari kunci dan isi jawaban, bukan dari kesan atau panjang jawaban.

TULISAN EVALUASI (komentar dan saran) harus mudah dipahami murid dan guru SD/SMP: kalimat pendek, bahasa sehari-hari, tanpa istilah tinggi (jangan pakai kata seperti "relatif", "substansial", "komprehensif", "kognitif", "indikator"). "komentar" (maks. 15 kata) menyebut apa yang salah atau benar secara khusus, misalnya: jawaban murid 'lemas', padahal di buku pasrah artinya menyerah. "saran" (1-2 kalimat) harus sesuai pekerjaan murid ini: sebut nomor soal dan kesalahan nyatanya lalu beri satu langkah latihan yang masuk akal untuk kesalahan itu. DILARANG saran umum yang tidak terkait jawabannya (seperti "rajin membaca"). Bila semua soal di aspek itu nilainya 10, tulis saran singkat untuk mempertahankan.

${blok}

Balas HANYA JSON tanpa teks lain:
{"butir":[{"no":1,"kutipan":"...","kunci":"...","skor":10,"komentar":"<=15 kata","tahan":false}],"aspek":{"substansi":{"saran":""},"tata_bahasa":{"saran":""},"berpikir_kritis":{"saran":""}}}
"butir" harus berisi tepat 10 elemen, soal 1..10. Jangan memakai tanda kutip ganda (") di dalam teks kutipan/kunci/komentar/saran; pakai tanda kutip tunggal. Komentar singkat.`;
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
  const sv = (seg: string, k: string) => { const m = new RegExp(`"${k}"\\s*:\\s*"([\\s\\S]*?)"\\s*(?:,\\s*"|\\}|$)`).exec(seg); return m ? m[1].replace(/\\?"/g, "'") : ""; };
  for (const seg0 of parts) {
    const seg = seg0.split('"aspek"')[0];
    const m = /^"no"\s*:\s*(\d+)/.exec(seg);
    const sk = /"skor"\s*:\s*"?(\d+)/.exec(seg);
    if (!m || !sk) continue;
    butir.push({ no: Number(m[1]), skor: Number(sk[1]), komentar: sv(seg, "komentar"), kunci: sv(seg, "kunci"), kutipan: sv(seg, "kutipan"), tahan: false });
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

/** Skor dibulatkan ke 0/5/10 dan total DIHITUNG ULANG (bukan dari model). Soal yang dikunci (jawaban tak berubah) memakai skor lama. Daftar kuat/perbaikan dihitung dari skor, bukan dari model. */
export function parseAssessment(text: string, answers: string[], prev?: Prev | null): Assessment | null {
  const j = json(text) ?? salvage(text);
  if (!j || !Array.isArray(j.butir)) return null;
  const by = new Map<number, Record<string, unknown>>();
  for (const b of j.butir as Record<string, unknown>[]) by.set(Math.round(Number(b?.no)), b);
  if (by.size < 10 && ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10].every((n) => by.has(n))) return null;
  const fixed = fixedOf(prev, answers);
  const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const butir: Butir[] = Array.from({ length: 10 }, (_, i) => {
    const f = fixed.get(i + 1);
    if (f) return { ...f, tahan: false };
    const b = by.get(i + 1) ?? {};
    return { no: i + 1, skor: snap(b.skor), komentar: clip(b.komentar, 160), tahan: false, kunci: clip(b.kunci, 200), kutipan: clip(b.kutipan, 260) };
  });
  const a = (j.aspek ?? {}) as Record<string, unknown>;
  const grp = (k: AspekKey): Aspek => {
    const x = aspek(a[k]), bs = butir.filter((b) => ASPEK_SOAL[k].includes(b.no));
    return { kuat: bs.filter((b) => b.skor === 10).map((b) => b.no), perbaikan: bs.filter((b) => b.skor < 10).map((b) => b.no), tahan: [], saran: x.saran };
  };
  return { butir, aspek: { tata_bahasa: grp("tata_bahasa"), substansi: grp("substansi"), berpikir_kritis: grp("berpikir_kritis") }, total: butir.reduce((s, x) => s + x.skor, 0) };
}

/** Daftar kuat/perbaikan per aspek dihitung ulang dari skor (dipakai setelah nilai manual). */
export function rebuildAspek(butir: Butir[], old: Record<AspekKey, Aspek>): Record<AspekKey, Aspek> {
  const g = (k: AspekKey): Aspek => { const bs = butir.filter((b) => ASPEK_SOAL[k].includes(b.no)); return { kuat: bs.filter((b) => b.skor === 10).map((b) => b.no), perbaikan: bs.filter((b) => b.skor < 10).map((b) => b.no), tahan: [], saran: old[k]?.saran ?? "" }; };
  return { tata_bahasa: g("tata_bahasa"), substansi: g("substansi"), berpikir_kritis: g("berpikir_kritis") };
}

/** Apakah kutipan model benar-benar ada di teks buku (toleran terhadap perbedaan spasi/tanda baca/huruf besar). null = terlalu pendek untuk dicek. */
export function quoteFound(bodyNorm: string, quote: string): boolean | null {
  const nq = norm(quote), w = nq.split(" ").filter(Boolean);
  if (w.length < 3) return null;
  if (bodyNorm.includes(nq)) return true;
  const sh: string[] = [];
  for (let i = 0; i + 2 < w.length; i++) sh.push(w.slice(i, i + 3).join(" "));
  return sh.filter((x) => bodyNorm.includes(x)).length / sh.length >= 0.7;
}

export const total = (b: { skor: number }[]) => b.reduce((s, x) => s + x.skor, 0);
const list = (n: number[]) => n.join(", ");

/** Kalimat evaluasi per aspek, disusun tetap (bukan karangan model) dari daftar nomor + saran. */
export function aspekText(a: Aspek): string {
  const out: string[] = [];
  if (a.kuat.length) out.push(`Sudah baik: nomor ${list(a.kuat)}.`);
  if (a.perbaikan.length) out.push(`Perlu diperbaiki: nomor ${list(a.perbaikan)}.`);
  else if (a.kuat.length) out.push("Semua nomor pada aspek ini sudah baik.");
  if (!a.kuat.length && a.perbaikan.length) out.push("Belum ada nomor yang nilainya penuh.");
  if (a.saran) out.push(a.saran);
  return out.join(" ");
}

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type Meta = { registered: string; nama: string; tahan: number[]; sumber: "buku" | "ai" };

export function catatan(m: Meta): string[] {
  const out: string[] = [];
  const same = m.nama && norm(m.nama) === norm(m.registered);
  out.push(m.nama ? `Nama tulisan tangan: ${m.nama}${same ? "" : `; nama terdaftar: ${m.registered}`}.` : `Nama tulisan tangan tidak terbaca; nama terdaftar: ${m.registered}.`);
  out.push("");
  out.push(m.sumber === "buku" ? "Acuan penilaian: isi buku yang diunggah ke Pustaka Buku." : "Acuan penilaian: pengetahuan AI tentang buku ini (teks buku belum diunggah), jadi guru perlu mengecek detail jawabannya.");
  return out.filter(Boolean);
}

/** Nama di kertas "cocok" bila minimal setengah kata namanya mirip nama terdaftar; kosong = tidak diketahui (dianggap cocok). */
export function nameOk(read: string, registered: string): boolean {
  if (!norm(read)) return true;
  return nameScore(read, registered) >= 0.5;
}

// ---------- Ringkasan hasil (lembar evaluasi) ----------
const firstName = (n: string) => (n.trim().split(/\s+/)[0] || "Murid");
const nomor = (xs: number[]) => (xs.length ? ` (terutama nomor ${xs.join(", ")})` : "");

// ---------- Template kalimat baku (tanpa AI), redaksi dari draf yang disetujui ----------
// Kata "murid" pada template diganti nama depan murid saat disusun.
export const T_UMUM: Record<Kategori, string> = {
  sangat_baik: "Secara keseluruhan, murid menunjukkan hasil asesmen yang sangat baik dengan kemampuan yang berkembang secara optimal.",
  baik: "Secara keseluruhan, murid menunjukkan hasil asesmen yang baik dengan kemampuan yang sudah berkembang dan perlu terus ditingkatkan.",
  sedang: "Secara keseluruhan, murid menunjukkan hasil asesmen yang cukup dengan beberapa kemampuan yang masih perlu diperkuat melalui latihan.",
  kurang: "Secara keseluruhan, murid masih memerlukan pendampingan dan latihan lebih lanjut untuk meningkatkan kemampuan dalam mengerjakan asesmen tertulis.",
};
/** Kalimat evaluasi per aspek (kalimat kedua ringkasan memakai bagian sebelum koma pertama dari tiap kalimat, lalu dirangkai dengan kata sambung). */
export const T_ASPEK: Record<AspekKey, Record<Kategori, string>> = {
  substansi: {
    sangat_baik: "Pemahaman terhadap isi bacaan sudah sangat baik dan mampu menangkap informasi serta gagasan utama dengan tepat.",
    baik: "Pemahaman terhadap isi bacaan sudah baik, meskipun masih dapat ditingkatkan dalam menemukan informasi dan mengembangkan jawaban.",
    sedang: "Pemahaman terhadap isi bacaan cukup berkembang, tetapi masih perlu latihan dalam menemukan informasi penting dan menyusun jawaban yang lengkap.",
    kurang: "Pemahaman terhadap isi bacaan masih perlu diperkuat melalui latihan membaca dan mengenali informasi penting dalam cerita.",
  },
  tata_bahasa: {
    sangat_baik: "Penggunaan tata bahasa sudah sangat baik dengan susunan kalimat yang jelas, tepat, dan mudah dipahami.",
    baik: "Penggunaan tata bahasa sudah baik, meskipun masih terdapat beberapa bagian yang dapat diperbaiki agar kalimat lebih efektif.",
    sedang: "Penggunaan tata bahasa cukup berkembang, tetapi masih perlu latihan dalam menyusun kalimat, memilih kata, dan menggunakan ejaan secara tepat.",
    kurang: "Penggunaan tata bahasa masih perlu mendapat perhatian, terutama dalam menyusun kalimat yang utuh, menggunakan ejaan, dan menerapkan tanda baca.",
  },
  berpikir_kritis: {
    sangat_baik: "Kemampuan berpikir mandiri sudah sangat baik, terlihat dari kemampuan mengembangkan gagasan dan menyampaikan jawaban berdasarkan pemikiran sendiri.",
    baik: "Kemampuan berpikir mandiri sudah baik, meskipun masih dapat dikembangkan melalui penyampaian pendapat dan alasan yang lebih mendalam.",
    sedang: "Kemampuan berpikir mandiri mulai berkembang, tetapi masih perlu didorong untuk mengembangkan gagasan dan menyampaikan alasan dengan lebih jelas.",
    kurang: "Kemampuan berpikir mandiri masih perlu dilatih melalui kegiatan yang mendorong murid menyampaikan pendapat dan mengembangkan gagasan sendiri.",
  },
};
export const S_ASPEK: Record<AspekKey, Record<Kategori, string>> = {
  substansi: {
    sangat_baik: "Berikan bacaan dengan tingkat kompleksitas yang lebih tinggi dan pertanyaan yang mendorong murid menganalisis isi cerita secara lebih mendalam.",
    baik: "Dorong murid membaca berbagai jenis bacaan dan berlatih menemukan informasi penting serta menyertakan bukti dari bacaan dalam jawabannya.",
    sedang: "Bimbing murid membaca ulang cerita, mengidentifikasi gagasan utama, dan berlatih menjawab pertanyaan berdasarkan informasi yang terdapat dalam bacaan.",
    kurang: "Dampingi murid membaca teks sederhana secara bertahap, kemudian latih mengenali tokoh, peristiwa, dan informasi penting melalui pertanyaan panduan.",
  },
  tata_bahasa: {
    sangat_baik: "Berikan latihan menyusun paragraf yang lebih kompleks dengan memperhatikan variasi kalimat, ketepatan pilihan kata, dan penggunaan tanda baca.",
    baik: "Latih murid mengembangkan kalimat menjadi paragraf yang lebih runtut serta membiasakan pemeriksaan ejaan dan tanda baca setelah menulis.",
    sedang: "Berikan latihan menyusun kalimat lengkap, memilih kata yang sesuai, serta menggunakan huruf kapital dan tanda baca dengan tepat.",
    kurang: "Dampingi murid berlatih menyusun kalimat sederhana secara bertahap, mulai dari penggunaan subjek dan predikat hingga penerapan ejaan dan tanda baca dasar.",
  },
  berpikir_kritis: {
    sangat_baik: "Berikan pertanyaan terbuka dan kegiatan diskusi yang menantang agar murid semakin terampil mengembangkan gagasan, menyampaikan pendapat, dan memberikan alasan secara mandiri.",
    baik: "Libatkan murid dalam diskusi dan kegiatan bertukar pendapat agar semakin terbiasa mengembangkan ide serta menyampaikan alasan berdasarkan pemikirannya sendiri.",
    sedang: "Dorong murid mengikuti diskusi sederhana, menyampaikan pendapat, dan menjelaskan alasan atas jawabannya dengan bimbingan guru secara bertahap.",
    kurang: "Berikan pendampingan melalui pertanyaan pemantik dan diskusi sederhana agar murid mulai berani mengemukakan pendapat serta mengembangkan gagasannya sendiri.",
  },
};
export const S_UMUM: Record<Kategori, string> = {
  sangat_baik: "Pertahankan perkembangan kemampuan murid melalui latihan membaca dan menulis yang lebih bervariasi serta kegiatan belajar yang menantang.",
  baik: "Lanjutkan pembelajaran secara konsisten dengan memberikan latihan yang bervariasi untuk memperkuat kemampuan membaca, menulis, dan mengembangkan pemikiran mandiri.",
  sedang: "Berikan pendampingan dan latihan secara rutin dengan memberikan perhatian lebih pada aspek yang masih perlu ditingkatkan agar kemampuan murid berkembang lebih merata.",
  kurang: "Susun latihan bertahap dengan pendampingan lebih intensif, dimulai dari keterampilan dasar dan dilanjutkan dengan evaluasi berkala untuk memantau perkembangan murid.",
};
type GIn = { butir: Butir[]; total: number };
const positif = (c: Kategori) => c === "sangat_baik" || c === "baik";
/** Nama depan murid (huruf awal kapital); "murid" bila nama kosong. */
const sebut = (nama: string) => { const w = nama.trim().split(/\s+/)[0]; return w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : "murid"; };
const ganti = (t: string, n: string) => t.replace(/\bmurid\b/g, n);
const awalKecil = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** Ringkasan hasil: tepat 2 kalimat. Kalimat 1 = nilai keseluruhan. Kalimat 2 = bagian utama (sebelum koma pertama) dari kalimat evaluasi substansi, tata bahasa, dan berpikir mandiri, dirangkai berurutan dengan kata sambung: "serta" bila kategorinya sama, "sementara" bila kategorinya berbeda tetapi sama-sama baik atau sama-sama perlu ditingkatkan, "sedangkan" bila satu baik dan satunya perlu ditingkatkan (bila kata sambung yang sama akan muncul dua kali berturut-turut, yang kedua diganti "namun" atau "serta"). */
export function ringkasanKat(total: number, kat: [Kategori, Kategori, Kategori], nama = ""): string {
  const n = sebut(nama);
  const bagian = ASPEK_ORDER.map((k, i) => T_ASPEK[k][kat[i]].replace(/\.$/, "").split(",")[0]);
  const conn = (x: Kategori, y: Kategori) => (x === y ? "serta" : positif(x) === positif(y) ? "sementara" : "sedangkan");
  const c1 = conn(kat[0], kat[1]);
  let c2 = conn(kat[1], kat[2]);
  if (c2 === c1 && c1 !== "serta") c2 = c1 === "sedangkan" ? "namun" : "serta"; // hindari kata sambung yang sama dua kali berturut-turut
  const isi = c1 === "serta" && c2 === "serta" ? `${bagian[0]}, ${awalKecil(bagian[1])}, serta ${awalKecil(bagian[2])}` : `${bagian[0]}, ${c1} ${awalKecil(bagian[1])}, ${c2} ${awalKecil(bagian[2])}`;
  return `${ganti(T_UMUM[kategori("total", total)], n)} ${ganti(isi, n)}.`;
}
/** Saran untuk guru: tepat 4 kalimat (substansi, tata bahasa, berpikir mandiri, saran umum). */
export const saranKat = (kat: [Kategori, Kategori, Kategori], total: Kategori, nama = ""): string => {
  const n = sebut(nama);
  return [...ASPEK_ORDER.map((k, i) => S_ASPEK[k][kat[i]]), S_UMUM[total]].map((t) => ganti(t, n)).join(" ");
};
const katAspek = (g: GIn) => ASPEK_ORDER.map((k) => kategori(k, aspekRaw(g.butir, k))) as [Kategori, Kategori, Kategori];
export function ringkasanFallback(nama: string, g: GIn): string {
  return ringkasanKat(g.total, katAspek(g), nama);
}
export function saranGuruFallback(nama: string, g: GIn): string {
  return saranKat(katAspek(g), kategori("total", g.total), nama);
}

/** Pecah kalimat sederhana (untuk memeriksa jumlah kalimat ringkasan). */
export const sentences = (t: string): string[] => t.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z"'])/).filter((x) => x.trim());
