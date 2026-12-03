// Akses database (Neon). Semua fungsi memakai tabel berawalan ak_.
import { db } from "./db";
import type { GradeStored, Key, Ocr } from "./assess";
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
export async function booksLite(): Promise<{ id: number; title: string }[]> {
  const q = await db();
  return (await q.query(`SELECT id, title FROM ak_books`)) as never;
}

// ---------- soal ----------
export async function setsOfWeek(programId: number, week: number): Promise<{ id: number; title: string; student_id: number | null; questions: string[] }[]> {
  const q = await db();
  return (await q.query(`SELECT id, title, student_id, questions FROM ak_question_sets WHERE program_id = $1 AND week = $2 ORDER BY id`, [programId, week])) as never;
}

export const toKeys = (qs: string[]): Key[] => qs.map((question, i) => ({ no: i + 1, question }));

// ---------- lembar jawaban ----------
export type SheetFull = {
  id: number; program_id: number; student_id: number; week: number; level: Level; title: string; book_id: number | null; source: "buku" | "ai";
  nis: string; name: string; kelas: string; questions: string[]; ocr: Ocr | null; answers: string[] | null; grade: GradeStored | null;
  score: number | null; status: "dinilai" | "perlu_cek" | "dikonfirmasi"; note: string | null; scan_type: string | null; has_scan: boolean; updated_at: string; edited_at: string | null;
};

const BASE = `SELECT s.id, s.program_id, s.student_id, s.week, s.level, s.title, s.book_id, s.source, st.nis, st.name, st.kelas, s.questions, s.ocr, s.answers, s.grade,
       s.score::float AS score, s.status, s.note, s.scan_type, (s.scan_b64 IS NOT NULL) AS has_scan, s.updated_at::text AS updated_at, s.edited_at::text AS edited_at
  FROM ak_sheets s JOIN ak_students st ON st.id = s.student_id`;
const rank = (l: string) => ["Pemula", "Madya", "Mahir"].indexOf(l);
const order = (a: SheetFull, b: SheetFull) => rank(a.level) - rank(b.level) || a.nis.localeCompare(b.nis, "id", { numeric: true }) || a.id - b.id;

export async function sheetsOfWeek(programId: number, week: number): Promise<SheetFull[]> {
  const q = await db();
  return ((await q.query(`${BASE} WHERE s.program_id = $1 AND s.week = $2`, [programId, week])) as SheetFull[]).sort(order);
}
export async function sheetById(programId: number, id: number): Promise<SheetFull | null> {
  const q = await db();
  return ((await q.query(`${BASE} WHERE s.program_id = $1 AND s.id = $2`, [programId, id])) as SheetFull[])[0] ?? null;
}
export async function scanOf(programId: number, id: number): Promise<{ b64: string; type: string } | null> {
  const q = await db();
  const r = await q.query(`SELECT scan_b64, scan_type FROM ak_sheets WHERE program_id = $1 AND id = $2`, [programId, id]);
  return r[0]?.scan_b64 ? { b64: r[0].scan_b64 as string, type: (r[0].scan_type as string) || "image/jpeg" } : null;
}

export async function upsertSheet(a: {
  programId: number; studentId: number; week: number; level: string; title: string; bookId: number | null; source: "buku" | "ai"; questions: string[];
  scanB64: string; scanType: string; ocr: Ocr; answers: string[]; grade: GradeStored; status: "dinilai" | "perlu_cek"; note: string;
}): Promise<number> {
  const q = await db();
  const r = await q.query(
    `INSERT INTO ak_sheets (program_id, week, student_id, level, title, book_id, source, questions, scan_b64, scan_type, ocr, answers, grade, score, status, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14, $15, $16)
     ON CONFLICT (program_id, week, student_id) DO UPDATE SET
       level = EXCLUDED.level, title = EXCLUDED.title, book_id = EXCLUDED.book_id, source = EXCLUDED.source, questions = EXCLUDED.questions,
       scan_b64 = EXCLUDED.scan_b64, scan_type = EXCLUDED.scan_type, ocr = EXCLUDED.ocr, answers = EXCLUDED.answers, grade = EXCLUDED.grade,
       score = EXCLUDED.score, status = EXCLUDED.status, note = EXCLUDED.note, edited_at = NULL, updated_at = now()
     RETURNING id`,
    [a.programId, a.week, a.studentId, a.level, a.title, a.bookId, a.source, JSON.stringify(a.questions), a.scanB64, a.scanType, JSON.stringify(a.ocr), JSON.stringify(a.answers), JSON.stringify(a.grade), a.grade.total, a.status, a.note.slice(0, 500)],
  );
  return r[0].id as number;
}

export async function updateSheet(id: number, a: { answers: string[]; grade: GradeStored; status: "dinilai" | "perlu_cek" | "dikonfirmasi"; note?: string | null; book?: { id: number | null; source: "buku" | "ai" } }): Promise<void> {
  const q = await db();
  await q.query(`UPDATE ak_sheets SET answers = $2::jsonb, grade = $3::jsonb, score = $4, status = $5, note = COALESCE($6, note), book_id = CASE WHEN $7::boolean THEN $8 ELSE book_id END, source = CASE WHEN $7::boolean THEN $9 ELSE source END, edited_at = now(), updated_at = now() WHERE id = $1`, [id, JSON.stringify(a.answers), JSON.stringify(a.grade), a.grade.total, a.status, a.note ?? null, !!a.book, a.book?.id ?? null, a.book?.source ?? "ai"]);
}

// ---------- rekap ----------
export type ScoreRow = { student_id: number; week: number; score: number | null; title: string; status: string; level: string };
export async function scoresOf(programId: number, from: number, to: number): Promise<ScoreRow[]> {
  const q = await db();
  return (await q.query(`SELECT student_id, week, score::float AS score, title, status, level FROM ak_sheets WHERE program_id = $1 AND week BETWEEN $2 AND $3`, [programId, from, to])) as never;
}
