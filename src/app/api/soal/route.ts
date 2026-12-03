import { db } from "@/lib/db";
import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { fold, matchStudent } from "@/lib/match";
import { studentsOf } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Row = Record<string, any>;

function weekOf(p: { week_from: number; week_to: number }, v: unknown): number | null {
  const w = num(v);
  return Number.isInteger(w) && w >= p.week_from && w <= p.week_to ? w : null;
}

/** Daftar soal minggu itu. */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const p = await programOr404(sp.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const w = weekOf(p, sp.get("week"));
  if (!w) return fail(`Minggu harus antara ${p.week_from} dan ${p.week_to}.`);
  const q = await db();
  const sets = (await q.query(
      `SELECT q.id, q.title, q.student_id, q.nis_read, q.name_read, q.level_read, q.questions, q.source, s.name AS student_name
         FROM ak_question_sets q LEFT JOIN ak_students s ON s.id = q.student_id
        WHERE q.program_id = $1 AND q.week = $2 ORDER BY q.title, q.id`,
      [p.id, w],
  )) as Row[];
  return json({ sets });
});

type Item = { title?: string; nama?: string; nis?: string; kelas?: string; level?: string; questions?: string[]; source?: string };

/** Simpan soal hasil baca PDF (dibaca di browser). Soal atas nama murid dipasangkan ke murid; selebihnya jadi soal umum per judul. */
export const POST = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as { program?: number; week?: number; items?: Item[] };
  const p = await programOr404(b.program);
  if (!p) return fail("Program tidak ditemukan.", 404);
  const w = weekOf(p, b.week);
  if (!w) return fail(`Minggu harus antara ${p.week_from} dan ${p.week_to}.`);
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) return fail("Tidak ada soal yang dikirim.");
  if (items.length > 1500) return fail("Terlalu banyak soal sekaligus (maks 1500 halaman).", 413);

  const students = await studentsOf(p.id);
  const cands = students.map((s) => ({ id: s.id, nis: s.nis, name: s.name, level: s.level }));
  const warnings: string[] = [];
  type Out = { sid: number | null; title: string; nis: string; name: string; level: string; qs: string[]; source: string };
  const byKey = new Map<string, Out>();
  let own = 0;
  for (const it of items) {
    const qs = (it.questions ?? []).map((x) => String(x ?? "").trim());
    const title = String(it.title ?? "").trim();
    const src = String(it.source ?? "").slice(0, 120);
    if (!title || qs.length !== 10 || qs.some((x) => !x)) {
      warnings.push(`${src || "Halaman"}: dilewati (${!title ? "judul tidak terbaca" : `terbaca ${qs.filter(Boolean).length} soal, harus 10`}).`);
      continue;
    }
    const nama = String(it.nama ?? "").trim();
    const nis = String(it.nis ?? "").trim();
    let sid: number | null = null;
    if (nama || nis) {
      const m = matchStudent(cands, nis, nama, it.level);
      if (m) sid = m.id;
      else warnings.push(`${src}: nama "${nama || nis}" tidak cocok dengan data murid; dipakai sebagai soal umum untuk judul "${title}".`);
    }
    const key = sid ? `s:${sid}` : `t:${fold(title)}`;
    if (sid) own++;
    byKey.set(key, { sid, title, nis, name: nama, level: String(it.level ?? ""), qs, source: src });
  }
  const list = [...byKey.values()];
  if (!list.length) return fail("Tidak ada halaman soal yang valid.", 400, warnings);

  const q = await db();
  const sids = list.filter((o) => o.sid).map((o) => o.sid as number);
  const gen = list.filter((o) => !o.sid).map((o) => fold(o.title));
  if (sids.length) await q.query(`DELETE FROM ak_question_sets WHERE program_id = $1 AND week = $2 AND student_id = ANY($3::int[])`, [p.id, w, sids]);
  if (gen.length) await q.query(`DELETE FROM ak_question_sets WHERE program_id = $1 AND week = $2 AND student_id IS NULL AND regexp_replace(lower(title), '[^a-z0-9]+', ' ', 'g') = ANY($3::text[])`, [p.id, w, gen]);
  await q.query(
    `INSERT INTO ak_question_sets (program_id, week, student_id, title, nis_read, name_read, level_read, questions, source)
     SELECT $1, $2, t.sid, t.title, t.nis, t.name, t.level, t.qs::jsonb, t.source
       FROM unnest($3::int[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[]) AS t(sid, title, nis, name, level, qs, source)`,
    [p.id, w, list.map((o) => o.sid), list.map((o) => o.title), list.map((o) => o.nis), list.map((o) => o.name), list.map((o) => o.level), list.map((o) => JSON.stringify(o.qs)), list.map((o) => o.source)],
  );
  return json({ ok: true, message: `${list.length} daftar soal tersimpan (${own} atas nama murid, ${list.length - own} per judul).`, warnings: warnings.length ? warnings : undefined });
});

/** DELETE ?id=  atau  ?program=&week=&all=1 */
export const DELETE = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const q = await db();
  if (sp.get("all") === "1") {
    const p = await programOr404(sp.get("program"));
    if (!p) return fail("Program tidak ditemukan.", 404);
    const w = weekOf(p, sp.get("week"));
    if (!w) return fail("Minggu tidak valid.");
    await q.query(`DELETE FROM ak_question_sets WHERE program_id = $1 AND week = $2`, [p.id, w]);
    return json({ ok: true });
  }
  const id = num(sp.get("id"));
  if (!Number.isInteger(id)) return fail("Soal tidak ditemukan.", 404);
  await q.query(`DELETE FROM ak_question_sets WHERE id = $1`, [id]);
  return json({ ok: true });
});
