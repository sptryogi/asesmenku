// Antrean penilaian latar belakang. Unggahan hanya disimpan (cepat); OCR & penilaian AI dikerjakan di sini,
// oleh SATU pekerja sekaligus (dijaga "lease" di ak_settings) agar tidak membanjiri API penilai.
import { db } from "./db";
import { assessAnswers, transcribeScan } from "./grader";
import { nameOk, total } from "./assess";
import { fileNames, looseStudent, matchStudent, sameTitle } from "./match";
import { pickExcerpts } from "./knowledge";
import { resolveSet } from "./soalparse";
import { bookBody, findBookFor, getProgram, nearBooks, setsOfWeek, sheetByStudent, toKeys, upsertSheet } from "./store";
import { driveOn, syncSheet } from "./gdrive";
import type { Ocr } from "./assess";
import { scanQuestions } from "./soalparse";
import type { Level } from "./types";

type Row = Record<string, any>;

const BATCH = 4; // lembar dinilai paralel per putaran
const MAX_TRY = 2; // percobaan per lembar bila layanan penilai gagal
const LEASE_KEY = "queue_lease";

export async function enqueue(a: { programId: number; week: number; studentId: number | null; b64: string; mediaType: string; label: string }): Promise<void> {
  const q = await db();
  await q.query(`INSERT INTO ak_queue (program_id, week, student_id, image_b64, media_type, label) VALUES ($1, $2, $3, $4, $5, $6)`, [a.programId, a.week, a.studentId, a.b64, a.mediaType, a.label.slice(0, 120)]);
}

async function takeLease(ms: number): Promise<boolean> {
  const q = await db();
  const now = Date.now();
  const r = await q.query(`INSERT INTO ak_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE ak_settings.value::bigint < $3 RETURNING key`, [LEASE_KEY, String(now + ms), now]);
  return r.length > 0;
}
const dropLease = async () => (await db()).query(`UPDATE ak_settings SET value = '0' WHERE key = $1`, [LEASE_KEY]).catch(() => {});

export async function pendingCount(): Promise<number> {
  const q = await db();
  const r = await q.query(`SELECT count(*)::int AS n FROM ak_queue WHERE status = 'menunggu'`);
  return r[0].n as number;
}

type Item = { id: number; program_id: number; week: number; student_id: number | null; image_b64: string; media_type: string; attempts: number; label: string | null };
type Outcome = { status: "selesai" | "perlu_cek" | "gagal" | "ulang"; student?: number; score?: number; note: string };

/** Salin lembar yang baru dinilai ke Google Drive (bila terhubung). Gagal/lambat tidak menghambat antrean. */
async function driveSync(programId: number, week: number, studentId: number): Promise<void> {
  if (!driveOn()) return;
  try {
    const [p, s] = await Promise.all([getProgram(programId), sheetByStudent(programId, week, studentId)]);
    if (p && s) await Promise.race([syncSheet(p.name, s), new Promise((_, rej) => setTimeout(() => rej(new Error("batas waktu")), 20_000))]);
  } catch (e) { console.error("Drive sync:", e); }
}

async function gradeItem(it: Item): Promise<Outcome> {
  const q = await db();
  const retry = (error: string): Outcome => ({ status: it.attempts < MAX_TRY ? "ulang" : "gagal", note: error });
  const students = (await q.query(`SELECT id, nis, name, level FROM ak_students WHERE program_id = $1`, [it.program_id])) as { id: number; nis: string; name: string; level: Level }[];
  if (!students.length) return { status: "gagal", note: "Data murid belum diunggah." };

  let target = it.student_id ? students.find((x) => x.id === it.student_id) ?? null : null;
  if (it.student_id && !target) return { status: "gagal", note: "Murid tidak ditemukan di program ini." };

  // Tahap 1: OCR (transkrip tulisan tangan apa adanya).
  const t = await transcribeScan(Buffer.from(it.image_b64, "base64"), it.media_type);
  if (!t.ok) return retry(t.error);
  const ocr = t.ocr;

  // Urutan pengenalan murid: (1) nama file (utuh, lalu bagian sebelum "-"), (2) NIS/nama di kertas, (3) kemiripan per kata (nama depan/tengah/belakang, separuh nama).
  let viaFile = false;
  if (!target) {
    const fn = fileNames(it.label ?? "");
    for (const f of fn) {
      const h = matchStudent(students, "", f) ?? looseStudent(students, f);
      if (h) { target = students.find((x) => x.id === h.id) ?? null; viaFile = true; break; }
    }
    if (!target) {
      const hit = matchStudent(students, ocr.nis, ocr.nama, ocr.level) ?? (ocr.nama ? looseStudent(students, ocr.nama) : null);
      target = hit ? students.find((x) => x.id === hit.id) ?? null : null;
    }
    if (!target) {
      const who = [fileNames(it.label ?? "")[0], ocr.nama].filter(Boolean).map((x) => `"${x}"`).join(" / ") || "(nama tidak terbaca)";
      return { status: "gagal", note: `TIDAK ADA DI DATA MURID: ${who} tidak cocok dengan murid mana pun (sudah dicek nama file, NIS, dan kemiripan nama). Tambahkan dulu di tab Murid, lalu tekan "Coba lagi"; atau pilih muridnya secara manual.` };
    }
  }

  // Soal: PDF atas nama murid, atau soal dengan judul yang sama dengan judul di kertas.
  const sets = await setsOfWeek(it.program_id, it.week);
  const res = resolveSet(sets, target.id, ocr.judul);
  let questions: string[];
  let title: string;
  const paperTitle = ocr.judul || "";
  let qsrc: "list" | "scan" = "list";
  const notes: string[] = [];
  if (res.set) {
    questions = res.set.questions;
    title = res.set.title;
    if (questions.length < 10) return { status: "gagal", note: `Soal "${title}" hanya ${questions.length} nomor (harus 10).` };
  } else {
    // tidak ada daftar soal yang cocok: pakai soal yang tercetak di lembar yang sudah diisi
    const sq = scanQuestions(ocr.pertanyaan);
    if (sq.read < 5) return { status: "gagal", note: `Tidak ada daftar soal yang cocok untuk ${target.name}${paperTitle ? ` (judul di kertas "${paperTitle}")` : ""}, dan soal pada kertas juga tidak terbaca. Unggah PDF soalnya lalu "Coba lagi".` };
    questions = sq.questions;
    title = paperTitle || "(judul tidak terbaca)";
    qsrc = "scan";
    notes.push(res.alt ? `Soal diambil dari kertas karena berbeda dengan list PDF ${target.name} ("${res.alt.title}").` : `Soal diambil dari kertas (tidak ada list PDF untuk murid/judul ini).`);
    if (sq.read < 10) notes.push(`Hanya ${sq.read} dari 10 soal pada kertas yang terbaca; periksa.`);
    if (!paperTitle) notes.push("Judul buku di kertas tidak terbaca; isi judul agar buku di Pustaka dapat dipakai.");
  }
  const keys = toKeys(questions);
  const conflict: Ocr["conflict"] = res.alt ? { kind: "list", setId: res.alt.setId, title: res.alt.title } : undefined;
  if (res.set && res.alt) {
    // judul di kertas berbeda dari PDF murid, tetapi ada soal bersudul sama dengan kertas: itu yang dipakai; PDF murid jadi pilihan lain
    notes.push(`Judul di kertas ("${paperTitle}") berbeda dari list PDF ${target.name} ("${res.alt.title}"); dinilai memakai soal "${title}".`);
  }
  const ocrStored: Ocr = { ...ocr, qsrc, setId: res.set?.id, conflict };

  // Acuan: isi buku di Pustaka bila ada, kalau tidak AI memakai pengetahuannya sendiri.
  const fb = await findBookFor(title, questions, ocr.judul);
  const book = fb.book;
  const body = book ? await bookBody(book.id) : null;
  const excerpts = body ? pickExcerpts(body, questions, ocr.jawaban) : null;

  // Tahap 2: penilaian teks; skor hanya 0/5/10.
  const as = await assessAnswers(target.level, title, keys, ocr.jawaban, excerpts);
  if (!as.ok) return retry(as.error);

  if (!viaFile && !nameOk(ocr.nama, target.name)) notes.push(`Nama di kertas "${ocr.nama}" berbeda dari ${target.name}; pastikan lembar ini benar milik murid tersebut.`);
  if (res.set && !res.alt && ocr.judul && !sameTitle(ocr.judul, title)) notes.push(`Judul di kertas "${ocr.judul}" berbeda dari soal "${title}".`);
  if (as.a.butir.some((b) => b.tahan)) notes.push("Ada jawaban yang tidak terbaca.");
  if (ocr.perluCek) notes.push(ocr.alasan || "Scan kurang jelas.");
  if (fb.warn) notes.push(fb.warn);
  if (!body) {
    const near = await nearBooks(title);
    notes.push(`Teks buku "${title}" belum ada di Pustaka; AI memakai pengetahuannya sendiri.${near.length ? ` Judul terdekat di Pustaka: ${near.map((x) => `"${x}"`).join(", ")} — samakan judulnya bila itu bukunya.` : ""}`);
  }

  const status = notes.some((n) => !/^(Teks buku|Soal diambil dari kertas \(tidak ada)/.test(n)) ? "perlu_cek" : "dinilai";
  const sum = total(as.a.butir);
  await upsertSheet({
    programId: it.program_id, studentId: target.id, week: it.week, level: target.level, title: title, bookId: book?.id ?? null, source: body ? "buku" : "ai",
    questions, scanB64: it.image_b64, scanType: it.media_type, ocr: ocrStored, answers: ocr.jawaban,
    grade: { ...as.a, total: sum, nisRead: ocr.nis, namaRead: ocr.nama, judulRead: ocr.judul }, status, note: notes.join(" "),
  });
  return { status: status === "perlu_cek" ? "perlu_cek" : "selesai", student: target.id, score: sum, note: notes.join(" ") };
}

/** Kerjakan antrean sampai habis atau waktu `budgetMs` habis. Mengembalikan true bila masih ada yang menunggu. */
export async function runQueue(budgetMs: number): Promise<boolean> {
  if (!(await takeLease(budgetMs + 20_000))) return false; // sudah ada pekerja lain
  const q = await db();
  const end = Date.now() + budgetMs;
  try {
    await q.query(`UPDATE ak_queue SET status = 'menunggu' WHERE status = 'diproses' AND started_at < now() - interval '3 minutes'`);
    while (Date.now() < end - 12_000) {
      const got = (await q.query(
        `UPDATE ak_queue SET status = 'diproses', started_at = now(), attempts = attempts + 1
          WHERE id IN (SELECT id FROM ak_queue WHERE status = 'menunggu' ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
        RETURNING id, program_id, week, student_id, image_b64, media_type, attempts, label`,
      )) as Row[];
      if (!got.length) break;
      await Promise.all(
        (got as Item[]).map(async (it) => {
          let r: Outcome;
          try {
            r = await gradeItem(it);
          } catch (e) {
            console.error("Antrean gagal:", e);
            r = { status: it.attempts < MAX_TRY ? "ulang" : "gagal", note: "Kesalahan sistem saat menilai." };
          }
          if (r.student && (r.status === "selesai" || r.status === "perlu_cek")) await driveSync(it.program_id, it.week, r.student);
          if (r.status === "ulang") await q.query(`UPDATE ak_queue SET status = 'menunggu', note = $2 WHERE id = $1`, [it.id, r.note]);
          else
            // gambar dibuang setelah selesai (sudah tersalin ke lembar hasil); yang gagal disimpan agar bisa diproses ulang
            await q.query(
              `UPDATE ak_queue SET status = $2, result_student = $3, score = $4, note = $5, finished_at = now(), image_b64 = CASE WHEN $2 = 'gagal' THEN image_b64 ELSE NULL END WHERE id = $1`,
              [it.id, r.status, r.student ?? null, r.score ?? null, r.note.slice(0, 400)],
            );
        }),
      );
    }
  } finally {
    await dropLease();
  }
  return (await pendingCount()) > 0;
}

/** Jalankan antrean, lalu sambung pekerja baru bila masih ada sisa (batas waktu fungsi per panggilan). */
export async function runAndChain(origin: string): Promise<void> {
  const more = await runQueue(42_000);
  if (more) await fetch(`${origin}/api/asesmen/worker`, { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => {});
}

export type QueueStat = { menunggu: number; diproses: number; selesai: number; perlu_cek: number; gagal: number };
export type QueueView = { stat: QueueStat; total: number; done: number; eta: number; failed: { id: number; label: string | null; note: string | null; student_id: number | null }[] };

/** Status antrean sejak `since` (epoch ms): jumlah per status, perkiraan sisa waktu, dan daftar yang gagal. */
export async function queueStat(programId: number, week: number, since: number): Promise<QueueView> {
  const q = await db();
  const ts = new Date(since).toISOString();
  const r = (await q.query(`SELECT status, count(*)::int AS n FROM ak_queue WHERE program_id = $1 AND week = $2 AND created_at >= $3 GROUP BY status`, [programId, week, ts])) as Row[];
  const stat: QueueStat = { menunggu: 0, diproses: 0, selesai: 0, perlu_cek: 0, gagal: 0 };
  for (const x of r) stat[x.status as keyof QueueStat] = x.n;
  const failed = (await q.query(`SELECT id, label, note, student_id FROM ak_queue WHERE program_id = $1 AND week = $2 AND status = 'gagal' ORDER BY id DESC LIMIT 60`, [programId, week])) as QueueView["failed"];
  const av = (await q.query(`SELECT avg(extract(epoch FROM finished_at - started_at))::float AS s FROM (SELECT started_at, finished_at FROM ak_queue WHERE finished_at IS NOT NULL AND started_at IS NOT NULL ORDER BY id DESC LIMIT 20) t`)) as { s: number | null }[];
  const per = Math.min(90, Math.max(8, av[0]?.s ?? 25));
  const todo = stat.menunggu + stat.diproses;
  const totalN = todo + stat.selesai + stat.perlu_cek + stat.gagal;
  return { stat, total: totalN, done: totalN - todo, eta: Math.ceil(todo / BATCH) * Math.round(per), failed };
}

/** Ulangi item gagal (semua, atau satu item dengan murid yang dipilih manual). */
export async function retryFailed(programId: number, week: number, itemId?: number, studentId?: number): Promise<number> {
  const q = await db();
  if (itemId) {
    const r = await q.query(`UPDATE ak_queue SET status = 'menunggu', attempts = 0, student_id = COALESCE($4, student_id), created_at = now() WHERE id = $1 AND program_id = $2 AND week = $3 AND status = 'gagal' AND image_b64 IS NOT NULL RETURNING id`, [itemId, programId, week, studentId ?? null]);
    return r.length;
  }
  const r = await q.query(`UPDATE ak_queue SET status = 'menunggu', attempts = 0, created_at = now() WHERE program_id = $1 AND week = $2 AND status = 'gagal' AND image_b64 IS NOT NULL RETURNING id`, [programId, week]);
  return r.length;
}

/** Buang item gagal (bersama gambarnya). */
export async function dropFailed(programId: number, week: number, itemId?: number): Promise<void> {
  const q = await db();
  await q.query(`DELETE FROM ak_queue WHERE program_id = $1 AND week = $2 AND status = 'gagal' AND ($3::int IS NULL OR id = $3)`, [programId, week, itemId ?? null]);
}
