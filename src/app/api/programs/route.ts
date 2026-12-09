import { db } from "@/lib/db";
import { fail, guard, json, num } from "@/lib/http";
import { listPrograms } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = guard(async (req: Request) => {
  const all = await listPrograms();
  const only = req.headers.get("x-ak-role") === "viewer" ? Number(req.headers.get("x-ak-prog")) : 0;
  return json(only ? all.filter((p) => p.id === only) : all);
});

type Body = { id?: number; name?: string; week_from?: number; week_to?: number };

function check(b: Body): string | null {
  const name = String(b.name ?? "").trim();
  if (!name) return "Nama program wajib diisi.";
  const f = num(b.week_from), t = num(b.week_to);
  if (!Number.isInteger(f) || !Number.isInteger(t) || f < 1 || t < f) return "Rentang minggu tidak valid (minggu akhir harus sama atau lebih besar dari minggu mulai).";
  if (t > 200) return "Minggu akhir maksimal 200.";
  return null;
}

export const POST = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as Body;
  const e = check(b);
  if (e) return fail(e);
  const q = await db();
  const r = await q.query(`INSERT INTO ak_programs (name, week_from, week_to) VALUES ($1, $2, $3) RETURNING id`, [String(b.name).trim().slice(0, 120), b.week_from, b.week_to]);
  return json({ ok: true, id: r[0].id });
});

export const PATCH = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as Body;
  const e = check(b);
  if (e) return fail(e);
  if (!Number.isInteger(num(b.id))) return fail("Program tidak ditemukan.", 404);
  const q = await db();
  const out = await q.query(`SELECT min(week)::int AS lo, max(week)::int AS hi FROM (SELECT week FROM ak_sheets WHERE program_id = $1 UNION ALL SELECT week FROM ak_question_sets WHERE program_id = $1) x`, [b.id]);
  if (out[0]?.lo !== null && out[0]?.lo !== undefined && (out[0].lo < Number(b.week_from) || out[0].hi > Number(b.week_to)))
    return fail(`Sudah ada data minggu ${out[0].lo}–${out[0].hi}; rentang baru harus mencakupnya.`);
  const r = await q.query(`UPDATE ak_programs SET name = $2, week_from = $3, week_to = $4 WHERE id = $1 RETURNING id`, [b.id, String(b.name).trim().slice(0, 120), b.week_from, b.week_to]);
  return r.length ? json({ ok: true }) : fail("Program tidak ditemukan.", 404);
});

export const DELETE = guard(async (req: Request) => {
  const id = num(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id)) return fail("Program tidak ditemukan.", 404);
  const q = await db();
  await q.query(`DELETE FROM ak_programs WHERE id = $1`, [id]); // murid, soal, lembar ikut terhapus (CASCADE)
  return json({ ok: true });
});
