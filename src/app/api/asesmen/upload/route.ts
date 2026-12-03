import { after } from "next/server";
import { db } from "@/lib/db";
import { graderReady } from "@/lib/grader";
import { fail, guard, json, mediaType, num, programOr404 } from "@/lib/http";
import { enqueue, runAndChain } from "@/lib/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX = 4 * 1024 * 1024;

/** POST multipart: program, week, file (1 lembar scan sebagai gambar), student (opsional). Hanya disimpan ke antrean; dinilai di latar belakang. */
export const POST = guard(async (req: Request) => {
  const fd = await req.formData();
  const p = await programOr404(fd.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const week = num(fd.get("week"));
  if (!Number.isInteger(week) || week < p.week_from || week > p.week_to) return fail(`Minggu harus antara ${p.week_from} dan ${p.week_to}.`);
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return fail("File tidak ada.");
  if (file.size > MAX) return fail("Ukuran file lebih dari 4 MB.", 413);
  if (!graderReady()) return fail("Penilaian otomatis belum aktif: isi DEEPSEEK_API_KEY di Vercel (Settings → Environment Variables), lalu deploy ulang.", 503);

  const buf = Buffer.from(await file.arrayBuffer());
  const mt = mediaType(buf);
  if (!mt) return fail("Format scan harus JPG, PNG, atau WEBP (halaman PDF diubah otomatis oleh browser).", 415);

  const q = await db();
  const only = num(fd.get("student"));
  let studentId: number | null = null;
  if (Number.isInteger(only) && only > 0) {
    const ok = await q.query(`SELECT 1 FROM ak_students WHERE program_id = $1 AND id = $2`, [p.id, only]);
    if (!ok.length) return fail("Murid tidak ditemukan di program ini.");
    studentId = only;
  }
  await enqueue({ programId: p.id, week, studentId, b64: buf.toString("base64"), mediaType: mt, label: String(fd.get("label") || file.name || "scan") });
  const origin = new URL(req.url).origin;
  after(() => runAndChain(origin));
  return json({ ok: true, queued: true });
});
