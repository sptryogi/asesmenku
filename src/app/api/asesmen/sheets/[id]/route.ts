import { bg, syncSheet } from "@/lib/gdrive";
import { assessAnswers, makeRingkasan } from "@/lib/grader";
import { rebuildAspek, snap, total, type GradeStored } from "@/lib/assess";
import { evaluasiOf } from "@/lib/docs";
import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { pickExcerpts } from "@/lib/knowledge";
import type { Ocr } from "@/lib/assess";
import { scanQuestions } from "@/lib/soalparse";
import { bookBody, findBookFor, nearBooks, questionSetById, setSheetQuestions, sheetById, toKeys, updateSheet } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

export const GET = guard(async (req: Request, ctx: Ctx) => {
  const p = await programOr404(new URL(req.url).searchParams.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const s = await sheetById(p.id, Number((await ctx.params).id));
  if (!s) return fail("Lembar tidak ditemukan.", 404);
  return json({
    id: s.id, name: s.name, nis: s.nis, kelas: s.kelas, level: s.level, title: s.title, week: s.week, status: s.status, note: s.note, source: s.source, book_title: s.book_title,
    has_scan: s.has_scan, edited: !!s.edited_at, questions: s.questions, ocr: s.ocr?.jawaban ?? [], answers: s.answers ?? s.ocr?.jawaban ?? [],
    corrected_by: s.corrected_by, grade: s.grade ? { total: s.grade.total, butir: s.grade.butir } : null, evaluasi: evaluasiOf(s), qsrc: s.ocr?.qsrc ?? "list", conflict: s.ocr?.conflict ?? null,
  });
});

/** PATCH {program, answers?, scores?, regrade?, confirm?}: simpan jawaban hasil edit, nilai manual, nilai ulang AI, atau tandai sudah dicek. */
export const PATCH = guard(async (req: Request, ctx: Ctx) => {
  const b = (await req.json().catch(() => ({}))) as { program?: number; answers?: string[]; scores?: number[]; regrade?: boolean; reeval?: boolean; fresh?: boolean; confirm?: boolean; use?: "list" | "scan" };
  const p = await programOr404(b.program);
  if (!p) return fail("Program tidak ditemukan.", 404);
  let s = await sheetById(p.id, Number((await ctx.params).id));
  if (!s || !s.ocr) return fail("Lembar tidak ditemukan.", 404);
  const by = decodeURIComponent(req.headers.get("x-ak-name") ?? "") || "Admin";

  // Pilih soal yang dipakai: "scan" = soal pada kertas yang sudah diisi, "list" = daftar soal PDF murid. Lalu dinilai ulang dengan jawaban yang ada.
  if (b.use) {
    const o = s.ocr, c = o.conflict;
    if (!c || c.kind !== b.use) return fail("Pilihan soal ini tidak tersedia untuk lembar ini.");
    let next: Ocr;
    let title: string;
    let questions: string[];
    if (b.use === "list") {
      const set = c.setId ? await questionSetById(p.id, c.setId) : null;
      if (!set) return fail("Daftar soal PDF tersebut sudah tidak ada.", 404);
      title = set.title;
      questions = set.questions;
      next = { ...o, qsrc: "list", setId: set.id, conflict: { kind: "scan", title: o.judul || s.title } };
    } else {
      const sq = scanQuestions(o.pertanyaan);
      if (sq.read < 5) return fail("Soal pada kertas tidak terbaca; tidak bisa dipakai.");
      title = o.judul || "(judul tidak terbaca)";
      questions = sq.questions;
      next = { ...o, qsrc: "scan", setId: undefined, conflict: { kind: "list", setId: o.setId ?? c.setId, title: s.title } };
    }
    await setSheetQuestions(s.id, { title, questions, ocr: next });
    const s2 = await sheetById(p.id, s.id);
    if (!s2 || !s2.ocr) return fail("Lembar tidak ditemukan.", 404);
    s = s2;
    if (s.grade) b.regrade = true; // sudah pernah dinilai -> nilai ulang dengan soal baru; belum dinilai -> hanya ganti soal
  }
  if (!s || !s.ocr) return fail("Lembar tidak ditemukan.", 404);

  const answers = Array.isArray(b.answers) && b.answers.length === 10 ? b.answers.map((x) => String(x ?? "").slice(0, 1500)) : s.answers ?? s.ocr.jawaban;
  let grade: GradeStored | null = s.grade;
  let status = s.status;

  let book: { id: number | null; source: "buku" | "ai" } | undefined;
  let note: string | undefined;
  if (b.regrade) {
    // cari ulang bukunya: buku bisa saja baru diunggah setelah lembar ini pertama kali dinilai
    const fb = await findBookFor(s.title, s.questions);
    const bk = fb.book;
    const body = bk ? await bookBody(bk.id) : null;
    book = { id: body ? bk!.id : null, source: body ? "buku" : "ai" };
    // catatan "buku belum ada" lama harus diperbarui mengikuti kenyataan sekarang
    const old = (s.note ?? "").replace(/Kutipan buku belum terverifikasi untuk nomor[^.]*\.[^.]*\.\s*/g, "").replace(/Periksa Pustaka:.*?(?:tidak dipakai sebagai acuan\.|karena isinya cocok\.)\s*/g, "").replace(/Teks buku ".*?" belum ada di Pustaka; AI memakai pengetahuannya sendiri\.(?: Judul terdekat di Pustaka:.*?bila itu bukunya\.)?\s*/g, "").trim();
    const warn = fb.warn ? ` ${fb.warn}` : "";
    if (body) note = `${old}${warn}`.trim();
    else {
      const near = await nearBooks(s.title);
      note = `${old}${warn} Teks buku "${s.title}" belum ada di Pustaka; AI memakai pengetahuannya sendiri.${near.length ? ` Judul terdekat di Pustaka: ${near.map((x) => `"${x}"`).join(", ")} — samakan judulnya bila itu bukunya.` : ""}`.trim();
    }
    // Excerpt buku TIDAK memakai jawaban murid (agar bahan penilaian sama setiap kali). Jawaban yang tak berubah dikunci skornya bila acuannya sama.
    const sameBook = !!s.grade && s.book_id === (body ? bk!.id : null);
    // pembanding = jawaban yang DIPAKAI saat penilaian terakhir (basis), bukan jawaban tersimpan sekarang (yang sudah berisi koreksi). Tanpa basis (data lama) tidak ada skor yang dikunci.
    const prev = sameBook && !b.fresh ? { answers: s.grade!.basis ?? [], butir: s.grade!.butir } : null;
    const r = await assessAnswers(s.level, s.title, toKeys(s.questions, s.ocr?.ref), answers, body ? pickExcerpts(body, s.questions, [], 45000) : null, prev, body);
    if (!r.ok) return fail(r.error, 502);
    grade = { ...r.a, total: total(r.a.butir), namaRead: s.ocr.nama, nisRead: s.ocr.nis, judulRead: s.ocr.judul, basis: answers };
    if (r.unverified.length) note = `${note ?? ""} Kutipan buku belum terverifikasi untuk nomor ${r.unverified.join(", ")}; periksa kunci jawabannya di tab Penilaian.`.trim();
    status = "dinilai";
  } else if (Array.isArray(b.scores) && b.scores.length === 10) {
    if (!s.grade) return fail("Lembar ini belum dinilai. Tekan Nilai dulu.");
    const butir = s.grade.butir.map((x, i) => ({ ...x, skor: snap(b.scores![i]), tahan: false }));
    grade = { ...s.grade, butir, aspek: rebuildAspek(butir, s.grade.aspek), total: total(butir) };
  }
  if (grade && (b.regrade || b.reeval || grade.total !== s.grade?.total || !grade.saranGuru)) { const rs = await makeRingkasan(s.name, s.level, grade); grade = { ...grade, ringkasan: rs.ringkasan, saranGuru: rs.saranGuru }; }
  if (b.confirm && grade) status = "dikonfirmasi";
  await updateSheet(s.id, { answers, grade, status, book, note, by });
  bg(async () => { const f = await sheetById(p.id, s.id); if (f) await syncSheet(p.name, f); }); // perbarui salinan di Drive
  return json({ ok: true, total: grade?.total ?? null });
});
