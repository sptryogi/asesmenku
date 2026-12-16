// Bank pertanyaan (Excel) sebagai acuan OPSIONAL. Disimpan di database Neon (tabel ak_bank), dipakai bersama semua program.
// Soal tetap dibaca dari lembar scan murid; bila soal di scan cocok dengan bank, teks bank (bersih) yang dipakai.
import { db } from "./db";
import { fold, normLevel, pickTitle } from "./match";

export type BankRow = { title: string; level: string; no: number; question: string; answer: string };

let ready: Promise<void> | null = null;
/** Tabel dibuat sendiri saat pertama dipakai (aman untuk database yang sudah berjalan). */
export function ensureBank(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const q = await db();
      await q.query(`CREATE TABLE IF NOT EXISTS ak_bank (id serial PRIMARY KEY, isbn text NOT NULL DEFAULT '', title text NOT NULL, level text NOT NULL DEFAULT '', no int NOT NULL, question text NOT NULL, answer text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now())`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

/** Kolom Excel dikenali dari nama header (urutan bebas). */
export function parseBank(rows: string[][]): { items: (BankRow & { isbn: string })[]; error?: string } {
  const hi = rows.findIndex((r) => r.some((c) => fold(c) === "judul buku" || fold(c) === "judul") && r.some((c) => fold(c).startsWith("pertanyaan")));
  if (hi < 0) return { items: [], error: 'Header tidak ditemukan. Kolom yang dibutuhkan: "Judul Buku", "Pertanyaan", dan "Nomer Pertanyaan" (opsional: ISBN_13, Pembaca, Jawaban yang di harapkan).' };
  const h = rows[hi].map((c) => fold(c));
  const col = (f: (t: string) => boolean) => h.findIndex(f);
  const cT = col((t) => t === "judul buku" || t === "judul");
  const cQ = col((t) => t === "pertanyaan");
  const cN = col((t) => t.startsWith("nomer") || t.startsWith("nomor") || t === "no");
  const cL = col((t) => t === "pembaca" || t === "level");
  const cA = col((t) => t.startsWith("jawaban"));
  const cI = col((t) => t.startsWith("isbn"));
  if (cT < 0 || cQ < 0 || cN < 0) return { items: [], error: 'Kolom "Judul Buku", "Pertanyaan", dan "Nomer Pertanyaan" wajib ada.' };
  const items: (BankRow & { isbn: string })[] = [];
  for (const r of rows.slice(hi + 1)) {
    const no = parseInt(r[cN] ?? "", 10);
    const title = (r[cT] ?? "").trim();
    const question = (r[cQ] ?? "").trim();
    if (!title || !question || !(no >= 1 && no <= 10)) continue;
    items.push({ isbn: cI >= 0 ? (r[cI] ?? "").trim() : "", title, level: cL >= 0 ? (normLevel(r[cL] ?? "") ?? (r[cL] ?? "").trim()) : "", no, question, answer: cA >= 0 ? (r[cA] ?? "").trim() : "" });
  }
  return { items };
}

/** Soal bank untuk judul di kertas (dan level murid bila ada beberapa level dengan judul yang sama). Kosong bila tidak ada yang cocok. */
export async function bankFor(paperTitle: string, level: string): Promise<{ title: string; questions: (string | null)[]; answers: (string | null)[] } | null> {
  if (!paperTitle.trim()) return null;
  await ensureBank();
  const q = await db();
  const rows = (await q.query(`SELECT title, level, no, question, answer FROM ak_bank`)) as { title: string; level: string; no: number; question: string; answer: string }[];
  if (!rows.length) return null;
  const titles = [...new Set(rows.map((r) => r.title))];
  const t = pickTitle(titles, (x) => x, paperTitle);
  if (!t) return null;
  const mine = rows.filter((r) => r.title === t);
  const sameLv = mine.filter((r) => fold(r.level) === fold(level));
  const use = sameLv.length >= 5 ? sameLv : mine;
  const out: (string | null)[] = Array.from({ length: 10 }, () => null);
  const ans: (string | null)[] = Array.from({ length: 10 }, () => null);
  for (const r of use) if (r.no >= 1 && r.no <= 10 && out[r.no - 1] === null) { out[r.no - 1] = r.question; ans[r.no - 1] = r.answer || null; }
  return { title: t, questions: out, answers: ans };
}

const words = (s: string) => fold(s).split(" ").filter((w) => w.length >= 3);
/** Kemiripan kata (0..1) antara soal di kertas dan soal bank. */
export function qSim(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return 0;
  const hit = x.filter((w) => y.includes(w)).length;
  return hit / Math.max(x.length, y.length);
}

/** Gabungkan: soal kertas yang cocok dengan bank diganti teks bank; yang berbeda tetap soal kertas; yang tak terbaca diisi bank. */
export function mergeBank(scan: string[], bank: (string | null)[], bankAns: (string | null)[] = []): { questions: string[]; ref: (string | null)[]; fromBank: number; differ: number[]; read: number } {
  const questions: string[] = [];
  const differ: number[] = [];
  const ref: (string | null)[] = [];
  let fromBank = 0, read = 0;
  for (let i = 0; i < 10; i++) {
    const s = (scan[i] ?? "").trim();
    const b = bank[i];
    if (s) read++;
    if (b && (!s || qSim(s, b) >= 0.5)) { questions.push(b); ref.push(bankAns[i] ?? null); fromBank++; }
    else { ref.push(null); questions.push(s || "(soal tidak terbaca dari kertas)"); if (b && s) differ.push(i + 1); }
  }
  return { questions, ref, fromBank, differ, read };
}
