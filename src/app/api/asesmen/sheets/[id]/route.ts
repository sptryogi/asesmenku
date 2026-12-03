import { assessAnswers } from "@/lib/grader";
import { snap, total, type GradeStored } from "@/lib/assess";
import { evaluasiOf } from "@/lib/docs";
import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { pickExcerpts } from "@/lib/knowledge";
import { bookBody, findBook, nearBooks, sheetById, toKeys, updateSheet } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

export const GET = guard(async (req: Request, ctx: Ctx) => {
  const p = await programOr404(new URL(req.url).searchParams.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const s = await sheetById(p.id, Number((await ctx.params).id));
  if (!s) return fail("Lembar tidak ditemukan.", 404);
  return json({
    id: s.id, name: s.name, nis: s.nis, kelas: s.kelas, level: s.level, title: s.title, week: s.week, status: s.status, note: s.note, source: s.source,
    has_scan: s.has_scan, edited: !!s.edited_at, questions: s.questions, ocr: s.ocr?.jawaban ?? [], answers: s.answers ?? s.ocr?.jawaban ?? [],
    grade: s.grade ? { total: s.grade.total, butir: s.grade.butir } : null, evaluasi: evaluasiOf(s),
  });
});

/** PATCH {program, answers?, scores?, regrade?, confirm?}: simpan jawaban hasil edit, nilai manual, nilai ulang AI, atau tandai sudah dicek. */
export const PATCH = guard(async (req: Request, ctx: Ctx) => {
  const b = (await req.json().catch(() => ({}))) as { program?: number; answers?: string[]; scores?: number[]; regrade?: boolean; confirm?: boolean };
  const p = await programOr404(b.program);
  if (!p) return fail("Program tidak ditemukan.", 404);
  const s = await sheetById(p.id, Number((await ctx.params).id));
  if (!s || !s.grade || !s.ocr) return fail("Lembar tidak ditemukan.", 404);

  const answers = Array.isArray(b.answers) && b.answers.length === 10 ? b.answers.map((x) => String(x ?? "").slice(0, 1500)) : s.answers ?? s.ocr.jawaban;
  let grade: GradeStored = s.grade;
  let status = s.status;

  let book: { id: number | null; source: "buku" | "ai" } | undefined;
  let note: string | undefined;
  if (b.regrade) {
    // cari ulang bukunya: buku bisa saja baru diunggah setelah lembar ini pertama kali dinilai
    const bk = (await findBook(s.title)) ?? (s.book_id ? { id: s.book_id } : null);
    const body = bk ? await bookBody(bk.id) : null;
    book = { id: body ? bk!.id : null, source: body ? "buku" : "ai" };
    // catatan "buku belum ada" lama harus diperbarui mengikuti kenyataan sekarang
    const old = (s.note ?? "").replace(/Teks buku ".*?" belum ada di Pustaka; AI memakai pengetahuannya sendiri\.(?: Judul terdekat di Pustaka:.*?bila itu bukunya\.)?\s*/g, "").trim();
    if (body) note = old;
    else {
      const near = await nearBooks(s.title);
      note = `${old} Teks buku "${s.title}" belum ada di Pustaka; AI memakai pengetahuannya sendiri.${near.length ? ` Judul terdekat di Pustaka: ${near.map((x) => `"${x}"`).join(", ")} — samakan judulnya bila itu bukunya.` : ""}`.trim();
    }
    const r = await assessAnswers(s.level, s.title, toKeys(s.questions), answers, body ? pickExcerpts(body, s.questions, answers) : null);
    if (!r.ok) return fail(r.error, 502);
    grade = { ...r.a, total: total(r.a.butir), namaRead: s.grade.namaRead, nisRead: s.grade.nisRead, judulRead: s.grade.judulRead };
    status = "dinilai";
  } else if (Array.isArray(b.scores) && b.scores.length === 10) {
    const butir = s.grade.butir.map((x, i) => ({ ...x, skor: snap(b.scores![i]) }));
    grade = { ...s.grade, butir, total: total(butir) };
  }
  if (b.confirm) status = "dikonfirmasi";
  await updateSheet(s.id, { answers, grade, status, book, note });
  return json({ ok: true, total: grade.total });
});
