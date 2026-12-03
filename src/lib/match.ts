// Pencocokan longgar (murni, tanpa dependensi): nama murid, level, dan judul buku.
// Tahan salah ketik/salah baca 1 huruf, perbedaan huruf besar-kecil, tanda baca, dan judul pendek vs panjang.
import type { Level } from "./types";

export const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " dan ").replace(/[^a-z0-9]+/g, " ").trim();
const toks = (s: string) => fold(s).split(" ").filter((t) => t.length >= 2);
const STOP = new Set(["dan", "yang", "di", "ke", "dari", "the", "of", "and", "a", "untuk", "dengan", "pada", "oleh", "buku", "kisah", "cerita", "tentang"]);
const titleToks = (s: string) => fold(s).split(" ").filter((t) => t.length >= 3 && !STOP.has(t));

/** Jarak Levenshtein (kata pendek). */
function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}

/** Dua kata dianggap sama bila identik, atau (kata >= 5 huruf) berbeda paling banyak satu huruf. */
export function tokenEq(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.slice(i) === l.slice(i + 1);
}

/** Level dari teks bebas ("pemula", "Madya ", "MAHIR", "mahr", "Dasar"...). null bila tidak dikenali. */
export function normLevel(v: string): Level | null {
  const t = fold(v).split(" ").filter(Boolean);
  if (!t.length) return null;
  const has = (ws: string[]) => t.some((x) => ws.some((w) => x === w || tokenEq(x, w) || (x.length >= 3 && w.startsWith(x))));
  if (has(["pemula", "dasar", "basic", "beginner", "awal"])) return "Pemula";
  if (has(["madya", "menengah", "intermediate", "sedang"])) return "Madya";
  if (has(["mahir", "lanjut", "advanced", "tinggi"])) return "Mahir";
  return null;
}

/** Skor 0..1: porsi kata nama yang cocok (dua arah, ambil yang terbesar penyebutnya agar nama tambahan tidak menang mudah). */
export function nameScore(read: string, registered: string): number {
  const a = toks(read);
  const b = toks(registered);
  if (!a.length || !b.length) return 0;
  const used = new Set<number>();
  let hit = 0;
  for (const x of a) {
    const j = b.findIndex((y, k) => !used.has(k) && tokenEq(x, y));
    if (j >= 0) {
      used.add(j);
      hit++;
    }
  }
  return hit / Math.max(a.length, b.length);
}

const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
export const nisKey = (s: string) => alnum(s).replace(/^0+/, "");

/**
 * Cocokkan murid: NIS persis dulu (paling pasti), lalu NAMA (+ LEVEL bila ada) yang paling mirip dan jelas unggul.
 * null bila tidak ada kandidat cukup mirip atau ada dua kandidat setara (ambigu).
 */
export function matchStudent<T extends { id: number; nis: string; name: string; level?: string }>(cands: T[], nis: string, nama: string, level?: string): T | null {
  const n = nisKey(nis);
  if (n.length >= 2) {
    const hit = cands.filter((c) => nisKey(c.nis) === n);
    if (hit.length === 1) return hit[0];
  }
  const lv = fold(level ?? "");
  const scored = cands
    .map((c) => ({ c, s: nameScore(nama, c.name) + (lv && c.level && fold(c.level) === lv ? 0.1 : 0) }))
    .filter((x) => x.s >= 0.6)
    .sort((a, b) => b.s - a.s);
  return scored.length && (scored.length === 1 || scored[0].s - scored[1].s >= 0.15) ? scored[0].c : null;
}

const squash = (s: string) => fold(s).replace(/ /g, "");
function simTok(a: string, b: string): number {
  if (a === b) return 1;
  if (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.9; // nama depan dipotong / separuh
  return Math.max(0, 1 - lev(a, b) / Math.max(a.length, b.length));
}
/** Skor nama longgar 0..1: kata per kata (nama depan/tengah/belakang, separuh nama, salah baca) + gabungan tanpa spasi ("al mukarok" ~ "Almubaarak"). */
export function looseScore(text: string, name: string): number {
  const a = toks(text), b = toks(name);
  if (!a.length || !b.length) return 0;
  const [S, L] = a.length <= b.length ? [a, b] : [b, a];
  const tok = S.reduce((t, x) => t + Math.max(...L.map((y) => simTok(x, y))), 0) / S.length;
  const sq = 1 - lev(squash(text), squash(name)) / Math.max(squash(text).length, squash(name).length);
  return Math.max(sq, tok * (0.75 + 0.25 * Math.min(1, S.length / L.length)));
}
/** Murid paling mirip secara longgar; null bila di bawah 0.6 atau ada dua kandidat berdekatan (ambigu). */
export function looseStudent<T extends { name: string }>(cands: T[], text: string): T | null {
  const sc = cands.map((c) => ({ c, s: looseScore(text, c.name) })).filter((x) => x.s >= 0.6).sort((p, q) => q.s - p.s);
  return sc.length && (sc.length === 1 || sc[0].s - sc[1].s >= 0.1) ? sc[0].c : null;
}
/** Petunjuk nama dari nama file scan: [nama lengkap tanpa kata siklus/minggu, bagian sebelum tanda "-"]. Kosong untuk lembar PDF multi-halaman ("hal.N"). */
export function fileNames(label: string): string[] {
  if (!label || /\shal\.\d+$/i.test(label)) return [];
  const base = label.replace(/\.[a-z0-9]{2,4}$/i, "");
  const clean = (x: string) => x.replace(/_+/g, " ").replace(/\b(siklus|minggu|week|m)\s*\d+\b/gi, " ").replace(/\s+/g, " ").trim();
  const full = clean(base.replace(/\s*[-–—]\s*/g, " "));
  const before = clean(base.split(/\s*[-–—]\s*/)[0]);
  return [...new Set([before, full].filter((x) => fold(x).length >= 2))];
}

/** Kemiripan dua judul buku, 0..1. Pendek vs panjang ("Freud" vs "Sigmund Freud") dianggap cocok bila semua kata sisi pendek ada di sisi panjang. */
export function titleScore(a: string, b: string): number {
  const fa = fold(a);
  const fb = fold(b);
  if (!fa || !fb) return 0;
  if (fa === fb) return 1;
  const ca = fa.replace(/ /g, ""), cb = fb.replace(/ /g, "");
  if (ca.length >= 8 && cb.length >= 8 && lev(ca, cb) <= Math.floor(Math.min(ca.length, cb.length) * 0.15)) return 0.9; // salah ketik/spasi, mis. "Marry Poppins" vs "Mary Poppins"
  const ta = titleToks(a);
  const tb = titleToks(b);
  if (!ta.length || !tb.length) return fa.includes(fb) || fb.includes(fa) ? 0.7 : 0;
  const near = (x: string, y: string) => tokenEq(x, y) || (x.length >= 4 && y.length >= 4 && lev(x, y) <= 1) || (x.length >= 5 && y.length >= 5 && (x.startsWith(y) || y.startsWith(x)));
  const hit = ta.filter((x) => tb.some((y) => near(x, y))).length;
  const short = Math.min(ta.length, tb.length);
  const base = hit / Math.max(ta.length, tb.length);
  const inside = hit === short && (short >= 2 || (short === 1 && (ta.length === 1 ? ta[0] : tb[0]).length >= 5));
  return inside ? Math.max(base, 0.6 + 0.3 * base) : base;
}

/** Pilih judul paling mirip dari daftar: sama persis dulu, lalu skor >= 0.6 yang jelas unggul. */
export function pickTitle<T>(items: T[], getTitle: (x: T) => string, text: string): T | null {
  const f = fold(text);
  if (!f) return null;
  const exact = items.filter((x) => fold(getTitle(x)) === f);
  if (exact.length >= 1) return exact[0];
  const scored = items
    .map((x) => ({ x, s: titleScore(getTitle(x), text) }))
    .filter((r) => r.s >= 0.6)
    .sort((p, q) => q.s - p.s);
  return scored.length && (scored.length === 1 || scored[0].s - scored[1].s >= 0.15) ? scored[0].x : null;
}

export const sameTitle = (a: string, b: string) => titleScore(a, b) >= 0.6;
