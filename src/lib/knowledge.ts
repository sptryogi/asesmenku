// Memilih cuplikan isi buku (dari teks PDF buku) yang relevan dengan soal, agar muat di konteks penilai AI.
import { fold } from "./match";

const STOP = new Set(["yang", "dengan", "untuk", "dari", "pada", "dalam", "atau", "adalah", "dapat", "kamu", "menurutmu", "jelaskan", "sebutkan", "apa", "siapa", "mengapa", "bagaimana", "kapan", "mana", "buku", "alasannya", "dalam", "akan", "oleh", "itu", "ini", "para", "bagian", "gagasan", "kaitkan"]);
// Kata dasar kasar: buang imbuhan umum agar "menyerah"/"penyerahan"/"menyerahkan" saling cocok.
const stem = (w: string) => {
  const p = w.replace(/^(meng|meny|mem|men|me|peng|peny|pem|pen|pe|ber|ter|di|ke|se)(?=.{4})/, "");
  const q = p.replace(/(kan|nya|an|i)$/, "");
  return q.length >= 4 ? q : p;
};
const words = (s: string) => [...new Set(fold(s).split(" ").filter((w) => w.length >= 4 && !STOP.has(w)).map(stem))];

/** Bagi teks buku jadi potongan ±700 karakter berdasarkan kalimat. */
export function chunkText(text: string, size = 700): string[] {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const sents = clean.split(/(?<=[.!?])\s+|\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const s of sents) {
    cur = cur ? `${cur} ${s}` : s;
    if (cur.length >= size) {
      out.push(cur);
      cur = "";
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Cuplikan buku untuk dinilai: seluruh teks bila muat, selain itu pembuka buku + potongan yang paling cocok dengan tiap soal (bobot IDF).
 * Jawaban murid dipakai ringan (bobot kecil) agar yang diambil tetap bagian buku yang relevan, bukan mengikuti kekeliruan murid.
 */
export function pickExcerpts(text: string, questions: string[], answers: string[], maxChars = 14000): string {
  const all = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
  if (all.length <= maxChars) return all;
  const chunks = chunkText(all);
  const cw = chunks.map(words);
  const df = new Map<string, number>();
  for (const ws of cw) for (const w of ws) df.set(w, (df.get(w) ?? 0) + 1);
  const idf = (w: string) => Math.log(1 + chunks.length / (df.get(w) ?? 1));
  const prio = new Map<number, number>(); // indeks potongan -> prioritas
  const bump = (i: number, p: number) => prio.set(i, Math.max(prio.get(i) ?? 0, p));
  bump(0, 1e6);
  if (chunks.length > 1) bump(1, 9e5);
  questions.forEach((q, qi) => {
    const qw = words(q);
    const aw = new Set(words(answers[qi] ?? ""));
    const scored = cw
      .map((ws, i) => {
        const set = new Set(ws);
        let s = 0;
        for (const w of qw) if (set.has(w)) s += idf(w);
        for (const w of aw) if (set.has(w)) s += 0.3 * idf(w);
        return { i, s };
      })
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 4);
    scored.forEach((x, rank) => {
      bump(x.i, 1000 + x.s - rank * 100);
      // potongan sebelum dan sesudah ikut dibawa: jawaban sering menyambung ke kalimat sekitarnya
      if (rank < 2) { if (x.i > 0) bump(x.i - 1, 500 + x.s - rank * 100); if (x.i < chunks.length - 1) bump(x.i + 1, 500 + x.s - rank * 100); }
    });
  });
  const keep = [...prio.entries()].sort((a, b) => b[1] - a[1]);
  const chosen: number[] = [];
  let used = 0;
  for (const [i] of keep) {
    if (used + chunks[i].length + 5 > maxChars) continue;
    chosen.push(i);
    used += chunks[i].length + 5;
  }
  chosen.sort((a, b) => a - b);
  let prev = -2;
  return chosen.map((i) => {
    const s = `${i === prev + 1 || prev === -2 ? "" : "[...]\n"}${chunks[i]}`;
    prev = i;
    return s;
  }).join("\n");
}
