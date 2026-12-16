// Akses database (Neon). Semua fungsi memakai tabel berawalan ak_.
import { db } from "./db";
import { fold, titleScore } from "./match";
import { stripFooter, type GradeStored, type Key, type Ocr } from "./assess";
import type { Level, Program, Student } from "./types";

type Row = Record<string, any>;

// ---------- program ----------
export async function listPrograms(): Promise<Program[]> {
  const q = await db();
  const r = (await q.query(
    `SELECT p.id, p.name, p.week_from, p.week_to,
            (SELECT count(*)::int FROM ak_students s WHERE s.program_id = p.id) AS students,
            COALESCE((SELECT array_agg(DISTINCT x.week ORDER BY x.week) FROM ak_sheets x WHERE x.program_id = p.id), '{}') AS weeks_done
       FROM ak_programs p ORDER BY p.id DESC`,
  )) as Row[];
  return r.map((x) => ({ id: x.id, name: x.name, week_from: x.week_from, week_to: x.week_to, students: x.students, weeks_done: x.weeks_done ?? [] }));
}

export async function getProgram(id: number): Promise<{ id: number; name: string; week_from: number; week_to: number } | null> {
  const q = await db();
  const r = await q.query(`SELECT id, name, week_from, week_to FROM ak_programs WHERE id = $1`, [id]);
  return (r[0] as { id: number; name: string; week_from: number; week_to: number }) ?? null;
}

// ---------- murid ----------
export async function studentsOf(programId: number): Promise<Student[]> {
  const q = await db();
  const r = (await q.query(`SELECT id, program_id, nis, name, kelas, level FROM ak_students WHERE program_id = $1`, [programId])) as Student[];
  return r.sort((a, b) => a.nis.localeCompare(b.nis, "id", { numeric: true }));
}

// ---------- ringkasan per minggu ----------
export type WeekInfo = { week: number; soal: number; graded: number; avg: number | null };
export async function weekInfo(programId: number): Promise<WeekInfo[]> {
  const q = await db();
  const [s, g] = await Promise.all([
    q.query(`SELECT week, count(*)::int AS n FROM ak_question_sets WHERE program_id = $1 GROUP BY week`, [programId]) as unknown as Promise<Row[]>,
    q.query(`SELECT week, count(*)::int AS n, avg(score)::float AS avg FROM ak_sheets WHERE program_id = $1 GROUP BY week`, [programId]) as unknown as Promise<Row[]>,
  ]);
  const m = new Map<number, WeekInfo>();
  const get = (w: number) => m.get(w) ?? (m.set(w, { week: w, soal: 0, graded: 0, avg: null }), m.get(w)!);
  s.forEach((x) => (get(x.week).soal = x.n));
  g.forEach((x) => { get(x.week).graded = x.n; get(x.week).avg = x.avg === null ? null : Math.round(x.avg * 10) / 10; });
  return [...m.values()].sort((x, y) => x.week - y.week);
}

// ---------- buku (pustaka) ----------
export async function listBooks(): Promise<{ id: number; title: string; pages: number; chars: number; created_at: string }[]> {
  const q = await db();
  return (await q.query(`SELECT id, title, pages, chars, created_at::text AS created_at FROM ak_books ORDER BY title`)) as never;
}
export async function bookBody(id: number): Promise<string | null> {
  const q = await db();
  const r = await q.query(`SELECT body FROM ak_books WHERE id = $1`, [id]);
  return r[0] ? (r[0].body as string) : null;
}
export async function booksLite(): Promise<{ id: number; title: string; chars: number }[]> {
  const q = await db();
  return (await q.query(`SELECT id, title, chars FROM ak_books`)) as never;
}

/**
 * Cari buku di Pustaka untuk sebuah judul. Tidak pernah gagal hanya karena dua buku mirip:
 * (1) judul sama persis, (2) judul paling mirip (skor >= 0.6; bila seri pilih yang teksnya terpanjang),
 * (3) cadangan: judul tersebut tertulis di awal isi salah satu buku (halaman judul / sampul).
 */
export async function findBook(title: string): Promise<{ id: number; title: string } | null> {
  const t = title.trim();
  if (!t) return null;
  const books = await booksLite();
  const best = books
    .map((b) => ({ b, s: titleScore(b.title, t) }))
    .filter((r) => r.s >= 0.6)
    .sort((p, q) => q.s - p.s || q.b.chars - p.b.chars)[0];
  if (best) return { id: best.b.id, title: best.b.title };
  if (fold(t).length < 6) return null;
  const q = await db();
  const r = (await q.query(`SELECT id, title FROM ak_books WHERE position(lower($1) in lower(left(body, 8000))) > 0 ORDER BY chars DESC LIMIT 1`, [t])) as { id: number; title: string }[];
  return r[0] ?? null;
}

const QSTOP = new Set(["mengapa", "siapa", "siapakah", "bagaimana", "apakah", "menurutmu", "sebutkan", "jelaskan", "jika", "kenapa", "dimana", "kapan", "berapa", "tokoh", "setelah", "sebelum", "ceritakan", "tuliskan", "apabila", "andaikan", "menurut", "dalam", "pada", "cerita", "buku"]);
/** Kata bukti untuk memeriksa apakah sebuah buku memang memuat cerita ini: kata judul + nama/kata kapital dari soal. */
export function evidenceTokens(title: string, questions: string[]): string[] {
  const set = new Set<string>();
  for (const t of fold(title).split(" ")) if (t.length >= 3 && !["dan", "yang", "dari", "the", "and", "buku", "kisah", "cerita"].includes(t)) set.add(t);
  for (const q of questions) for (const w of q.match(/[A-Z][A-Za-z]{3,}/g) ?? []) if (!QSTOP.has(w.toLowerCase())) set.add(w.toLowerCase());
  return [...set].slice(0, 14);
}
async function hitsOf(ids: number[] | null, toks: string[]): Promise<{ id: number; title: string; chars: number; hits: number; present: number }[]> {
  const q = await db();
  return (await q.query(
    `SELECT id, title, chars,
            (SELECT coalesce(sum(c), 0) FROM (SELECT (length(lb) - length(replace(lb, t, ''))) / length(t) AS c FROM unnest($1::text[]) t) x)::float AS hits,
            (SELECT count(*) FROM (SELECT (length(lb) - length(replace(lb, t, ''))) / length(t) AS c FROM unnest($1::text[]) t) y WHERE c > 0)::int AS present
       FROM (SELECT id, title, chars, lower(body) AS lb FROM ak_books WHERE $2::int[] IS NULL OR id = ANY($2::int[])) b`, [toks, ids])) as never;
}

/** Semua buku yang judulnya cukup mirip (skor >= 0.6), bukan hanya satu. */
async function booksByTitle(title: string): Promise<{ id: number; title: string }[]> {
  const t = title.trim();
  if (!t) return [];
  return (await booksLite()).map((b) => ({ b, s: titleScore(b.title, t) })).filter((r) => r.s >= 0.6).sort((p, q) => q.s - p.s || q.b.chars - p.b.chars).map((r) => ({ id: r.b.id, title: r.b.title }));
}

/**
 * Pilih buku acuan berdasarkan BUKTI ISI, bukan hanya judul: judul panjang seperti "Aji Saka Asal-Usul Hanacaraka" bisa mirip dengan beberapa buku
 * ("Aji Saka", "Asal-Usul PD 1"), jadi dari semua kandidat judul dipilih yang isinya paling banyak memuat kata judul dan nama dari soal.
 * Bila tak ada yang memuat cerita itu, dicari dari isi semua buku; bila tetap tak ada, AI memakai pengetahuannya sendiri.
 */
export async function findBookFor(title: string, questions: string[], altTitle?: string): Promise<{ book: { id: number; title: string } | null; via: "judul" | "isi" | null; warn?: string }> {
  const cands = [...(await booksByTitle(title)), ...(altTitle ? await booksByTitle(altTitle) : [])].filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i);
  const toks = evidenceTokens(title || altTitle || "", questions);
  if (!toks.length) return { book: cands[0] ?? null, via: cands[0] ? "judul" : null };
  const need = Math.max(2, Math.ceil(toks.length * 0.4));
  const better = (a: { present: number; hits: number }, b: { present: number; hits: number }) => b.present - a.present || b.hits - a.hits;
  if (cands.length) {
    const ok = (await hitsOf(cands.map((c) => c.id), toks)).filter((h) => h.present >= need && h.hits >= 3).sort(better);
    if (ok[0]) return { book: { id: ok[0].id, title: ok[0].title }, via: "judul" };
  }
  const all = (await hitsOf(null, toks)).filter((h) => h.present >= Math.max(3, Math.ceil(toks.length * 0.5)) && h.hits >= 12).sort(better);
  const first = cands[0];
  if (all[0] && (all.length === 1 || all[0].present > all[1].present || all[0].hits >= all[1].hits * 2))
    return { book: { id: all[0].id, title: all[0].title }, via: "isi", warn: first ? `Periksa Pustaka: buku "${first.title}" tidak memuat cerita "${title}"; dipakai buku "${all[0].title}" karena isinya cocok.` : undefined };
  if (first) return { book: null, via: null, warn: `Periksa Pustaka: buku "${first.title}" tidak memuat kata-kata dari cerita "${title}" (kemungkinan file PDF-nya salah); tidak dipakai sebagai acuan.` };
  return { book: null, via: null };
}

/** 3 judul Pustaka terdekat, untuk petunjuk saat buku tidak ditemukan. */
export async function nearBooks(title: string): Promise<string[]> {
  return (await booksLite()).map((b) => ({ t: b.title, s: titleScore(b.title, title) })).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.t);
}

// ---------- soal ----------
export async function setsOfWeek(programId: number, week: number): Promise<{ id: number; title: string; student_id: number | null; questions: string[] }[]> {
  const q = await db();
  return (await q.query(`SELECT id, title, student_id, questions FROM ak_question_sets WHERE program_id = $1 AND week = $2 ORDER BY id`, [programId, week])) as never;
}

export const toKeys = (qs: string[], ref?: (string | null)[]): Key[] => qs.map((question, i) => ({ no: i + 1, question, ...(ref?.[i] ? { ref: ref[i]! } : {}) }));

// ---------- lembar jawaban ----------
export type SheetFull = {
  id: number; program_id: number; student_id: number; week: number; level: Level; title: string; book_id: number | null; book_title: string | null; source: "buku" | "ai";
  nis: string; name: string; kelas: string; questions: string[]; ocr: Ocr | null; answers: string[] | null; grade: GradeStored | null;
  score: number | null; status: "dibaca" | "dinilai" | "perlu_cek" | "dikonfirmasi"; note: string | null; scan_type: string | null; has_scan: boolean; updated_at: string; edited_at: string | null;
  corrected_by: string | null; corrected_at: string | null; created_at: string; program_name: string;
};

const BASE = `SELECT s.id, s.program_id, s.student_id, s.week, s.level, s.title, s.book_id, (SELECT title FROM ak_books WHERE id = s.book_id) AS book_title, s.source, st.nis, st.name, st.kelas, s.questions, s.ocr, s.answers, s.grade,
       s.score::float AS score, s.status, (CASE WHEN s.source = 'buku' THEN btrim(regexp_replace(s.note, 'Teks buku ".*?" belum ada di Pustaka; AI memakai pengetahuannya sendiri\\.( Judul terdekat di Pustaka:.*?bila itu bukunya\\.)?\\s*', '', 'g')) ELSE s.note END) AS note, s.scan_type, (s.scan_b64 IS NOT NULL) AS has_scan, s.updated_at::text AS updated_at, s.edited_at::text AS edited_at, s.corrected_by, s.corrected_at::text AS corrected_at, s.created_at::text AS created_at, (SELECT name FROM ak_programs WHERE id = s.program_id) AS program_name
  FROM ak_sheets s JOIN ak_students st ON st.id = s.student_id`;
const rank = (l: string) => ["Pemula", "Madya", "Mahir"].indexOf(l);
const order = (a: SheetFull, b: SheetFull) => rank(a.level) - rank(b.level) || a.nis.localeCompare(b.nis, "id", { numeric: true }) || a.id - b.id;

/** Footer cetak lembar tidak boleh tampil di transkrip/jawaban, termasuk pada data lama. */
const noFooter = (xs: string[] | null | undefined) => (xs ? xs.map((x) => stripFooter(String(x ?? "")).text) : xs);
function cleanSheet(s: SheetFull): SheetFull {
  if (s.ocr) s.ocr = { ...s.ocr, jawaban: noFooter(s.ocr.jawaban) ?? [], pertanyaan: noFooter(s.ocr.pertanyaan) as string[] | undefined };
  s.answers = noFooter(s.answers) as string[] | null;
  s.questions = noFooter(s.questions) ?? [];
  // "ditahan" sudah tidak dipakai (penilaian hanya dijalankan admin setelah koreksi); data lama dibersihkan saat dibaca
  if (s.grade) s.grade = { ...s.grade, butir: s.grade.butir.map((b) => ({ ...b, tahan: false })), aspek: Object.fromEntries(Object.entries(s.grade.aspek).map(([k, v]) => [k, { ...v, tahan: [] }])) as never };
  return s;
}
export async function sheetsOfWeek(programId: number, week: number): Promise<SheetFull[]> {
  const q = await db();
  return ((await q.query(`${BASE} WHERE s.program_id = $1 AND s.week = $2`, [programId, week])) as SheetFull[]).map(cleanSheet).sort(order);
}
export async function sheetById(programId: number, id: number): Promise<SheetFull | null> {
  const q = await db();
  const r = ((await q.query(`${BASE} WHERE s.program_id = $1 AND s.id = $2`, [programId, id])) as SheetFull[])[0];
  return r ? cleanSheet(r) : null;
}
export async function sheetByStudent(programId: number, week: number, studentId: number): Promise<SheetFull | null> {
  const q = await db();
  const r = ((await q.query(`${BASE} WHERE s.program_id = $1 AND s.week = $2 AND s.student_id = $3 LIMIT 1`, [programId, week, studentId])) as SheetFull[])[0];
  return r ? cleanSheet(r) : null;
}
export async function scanOf(programId: number, id: number): Promise<{ b64: string; type: string } | null> {
  const q = await db();
  const r = await q.query(`SELECT scan_b64, scan_type FROM ak_sheets WHERE program_id = $1 AND id = $2`, [programId, id]);
  return r[0]?.scan_b64 ? { b64: r[0].scan_b64 as string, type: (r[0].scan_type as string) || "image/jpeg" } : null;
}

export async function upsertSheet(a: {
  programId: number; studentId: number; week: number; level: string; title: string; bookId: number | null; source: "buku" | "ai"; questions: string[];
  scanB64: string; scanType: string; ocr: Ocr; answers: string[]; grade: GradeStored | null; status: "dibaca" | "dinilai" | "perlu_cek"; note: string;
}): Promise<number> {
  const q = await db();
  const r = await q.query(
    `INSERT INTO ak_sheets (program_id, week, student_id, level, title, book_id, source, questions, scan_b64, scan_type, ocr, answers, grade, score, status, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14, $15, $16)
     ON CONFLICT (program_id, week, student_id) DO UPDATE SET
       level = EXCLUDED.level, title = EXCLUDED.title, book_id = EXCLUDED.book_id, source = EXCLUDED.source, questions = EXCLUDED.questions,
       scan_b64 = EXCLUDED.scan_b64, scan_type = EXCLUDED.scan_type, ocr = EXCLUDED.ocr, answers = EXCLUDED.answers, grade = EXCLUDED.grade,
       score = EXCLUDED.score, status = EXCLUDED.status, note = EXCLUDED.note, edited_at = NULL, corrected_by = NULL, corrected_at = NULL, updated_at = now()
     RETURNING id`,
    [a.programId, a.week, a.studentId, a.level, a.title, a.bookId, a.source, JSON.stringify(a.questions), a.scanB64, a.scanType, JSON.stringify(a.ocr), JSON.stringify(a.answers), a.grade ? JSON.stringify(a.grade) : null, a.grade?.total ?? null, a.status, a.note.slice(0, 500)],
  );
  return r[0].id as number;
}

/** Ganti soal yang dipakai pada lembar (pilihan "sesuai kertas" / "sesuai list PDF"). */
export async function setSheetQuestions(id: number, a: { title: string; questions: string[]; ocr: Ocr }): Promise<void> {
  const q = await db();
  await q.query(`UPDATE ak_sheets SET title = $2, questions = $3::jsonb, ocr = $4::jsonb, updated_at = now() WHERE id = $1`, [id, a.title, JSON.stringify(a.questions), JSON.stringify(a.ocr)]);
}

export async function questionSetById(programId: number, id: number): Promise<{ id: number; title: string; questions: string[] } | null> {
  const q = await db();
  const r = (await q.query(`SELECT id, title, questions FROM ak_question_sets WHERE program_id = $1 AND id = $2`, [programId, id])) as { id: number; title: string; questions: string[] }[];
  return r[0] ?? null;
}

export async function updateSheet(id: number, a: { answers: string[]; grade: GradeStored | null; status: "dibaca" | "dinilai" | "perlu_cek" | "dikonfirmasi"; note?: string | null; book?: { id: number | null; source: "buku" | "ai" }; by?: string }): Promise<void> {
  const q = await db();
  await q.query(
    `UPDATE ak_sheets SET answers = $2::jsonb, grade = $3::jsonb, score = $4, status = $5, note = COALESCE($6, note), book_id = CASE WHEN $7::boolean THEN $8 ELSE book_id END, source = CASE WHEN $7::boolean THEN $9 ELSE source END,
       corrected_by = COALESCE($10, corrected_by), corrected_at = CASE WHEN $10::text IS NULL THEN corrected_at ELSE now() END, edited_at = now(), updated_at = now() WHERE id = $1`,
    [id, JSON.stringify(a.answers), a.grade ? JSON.stringify(a.grade) : null, a.grade?.total ?? null, a.status, a.note ?? null, !!a.book, a.book?.id ?? null, a.book?.source ?? "ai", a.by ?? null],
  );
}

// ---------- rekap ----------
export type ScoreRow = { student_id: number; week: number; score: number | null; title: string; status: string; level: string };
export async function scoresOf(programId: number, from: number, to: number): Promise<ScoreRow[]> {
  const q = await db();
  return (await q.query(`SELECT student_id, week, score::float AS score, title, status, level FROM ak_sheets WHERE program_id = $1 AND week BETWEEN $2 AND $3`, [programId, from, to])) as never;
}
