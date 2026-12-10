import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let client: NeonQueryFunction<false, false> | null = null;

/** Klien Neon (HTTP, tanpa koneksi persisten: cocok untuk serverless di Vercel). */
export function sql(): NeonQueryFunction<false, false> {
  if (!client) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error("DATABASE_URL belum diatur. Hubungkan database Neon di Vercel (Storage) atau isi DATABASE_URL di .env.local.");
    client = neon(url);
  }
  return client;
}

// Semua tabel berawalan ak_ supaya aman bila database Neon yang sama dipakai aplikasi lain (mis. BukuFlow).
const LV = `('Pemula','Madya','Mahir')`;
export const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS ak_programs (
    id serial PRIMARY KEY,
    name text NOT NULL,
    week_from int NOT NULL DEFAULT 1 CHECK (week_from >= 1),
    week_to int NOT NULL DEFAULT 10,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (week_to >= week_from)
  )`,
  `CREATE TABLE IF NOT EXISTS ak_students (
    id serial PRIMARY KEY,
    program_id int NOT NULL REFERENCES ak_programs (id) ON DELETE CASCADE,
    nis text NOT NULL,
    name text NOT NULL,
    kelas text NOT NULL DEFAULT '',
    level text NOT NULL CHECK (level IN ${LV}),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (program_id, nis)
  )`,
  `CREATE TABLE IF NOT EXISTS ak_books (
    id serial PRIMARY KEY,
    title text NOT NULL,
    body text NOT NULL,
    pages int NOT NULL DEFAULT 0,
    chars int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS ak_question_sets (
    id serial PRIMARY KEY,
    program_id int NOT NULL REFERENCES ak_programs (id) ON DELETE CASCADE,
    week int NOT NULL CHECK (week >= 1),
    title text NOT NULL,
    student_id int REFERENCES ak_students (id) ON DELETE CASCADE,
    nis_read text NOT NULL DEFAULT '',
    name_read text NOT NULL DEFAULT '',
    level_read text NOT NULL DEFAULT '',
    questions jsonb NOT NULL,
    source text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ak_qs_week ON ak_question_sets (program_id, week)`,
  `CREATE TABLE IF NOT EXISTS ak_queue (
    id serial PRIMARY KEY,
    program_id int NOT NULL REFERENCES ak_programs (id) ON DELETE CASCADE,
    week int NOT NULL,
    student_id int,
    image_b64 text,
    media_type text NOT NULL,
    label text,
    status text NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu', 'diproses', 'selesai', 'perlu_cek', 'gagal')),
    attempts int NOT NULL DEFAULT 0,
    result_student int,
    score numeric(5, 1),
    note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    finished_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS ak_queue_idx ON ak_queue (status, id)`,
  `CREATE INDEX IF NOT EXISTS ak_queue_prog ON ak_queue (program_id, week)`,
  `CREATE TABLE IF NOT EXISTS ak_sheets (
    id serial PRIMARY KEY,
    program_id int NOT NULL REFERENCES ak_programs (id) ON DELETE CASCADE,
    week int NOT NULL CHECK (week >= 1),
    student_id int NOT NULL REFERENCES ak_students (id) ON DELETE CASCADE,
    level text NOT NULL,
    title text NOT NULL DEFAULT '',
    book_id int,
    source text NOT NULL DEFAULT 'ai',
    questions jsonb NOT NULL,
    scan_b64 text,
    scan_type text,
    ocr jsonb,
    answers jsonb,
    grade jsonb,
    score numeric(5, 1),
    status text NOT NULL DEFAULT 'dinilai',
    note text,
    edited_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (program_id, week, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS ak_settings (key text PRIMARY KEY, value text NOT NULL)`,
  // v3: status 'dibaca' (OCR saja, belum dinilai) + siapa yang mengoreksi
  `ALTER TABLE ak_sheets DROP CONSTRAINT IF EXISTS ak_sheets_status_check`,
  `ALTER TABLE ak_sheets ADD CONSTRAINT ak_sheets_status_check CHECK (status IN ('dibaca', 'dinilai', 'perlu_cek', 'dikonfirmasi'))`,
  `ALTER TABLE ak_sheets ADD COLUMN IF NOT EXISTS corrected_by text`,
  `ALTER TABLE ak_sheets ADD COLUMN IF NOT EXISTS corrected_at timestamptz`,
  // v3: pengguna (admin terdaftar & pelihat). Admin Inti dan Superadmin tidak disimpan di sini (PIN dari env).
  `CREATE TABLE IF NOT EXISTS ak_settings (key text PRIMARY KEY, val text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), updated_by text)`,
  `CREATE TABLE IF NOT EXISTS ak_login_fail (ip text PRIMARY KEY, n int NOT NULL DEFAULT 0, until timestamptz, first_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS ak_users (
    id serial PRIMARY KEY,
    role text NOT NULL CHECK (role IN ('admin', 'viewer')),
    username text NOT NULL,
    name text NOT NULL,
    program_id int REFERENCES ak_programs (id) ON DELETE CASCADE,
    pin_hash text NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at timestamptz NOT NULL DEFAULT now(),
    decided_by text
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ak_users_viewer_name ON ak_users (lower(username)) WHERE role = 'viewer'`,
];

let ready: Promise<void> | null = null;

/** Membuat tabel bila belum ada (cukup 1 query pengecekan pada start dingin). Tidak perlu menjalankan skrip setup manual. */
export function ensureDb(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const r = await sql().query(`SELECT to_regclass('public.ak_settings') AS t`);
      if (r[0]?.t) return;
      for (const s of SCHEMA) await sql().query(s);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

/** Pintasan: pastikan tabel ada, lalu kembalikan klien. */
export async function db(): Promise<NeonQueryFunction<false, false>> {
  await ensureDb();
  return sql();
}
