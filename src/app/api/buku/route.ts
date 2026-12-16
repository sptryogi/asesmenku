import { db } from "@/lib/db";
import { fail, guard, json, num } from "@/lib/http";
import { fold } from "@/lib/match";
import { findBook, listBooks } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_CHARS = 4_000_000;

/** Pustaka buku + (bila ?program=) judul soal program itu yang belum punya teks bukunya. */
export const GET = guard(async (req: Request) => {
  const books = await listBooks();
  const pid = num(new URL(req.url).searchParams.get("program"));
  let missing: { title: string; weeks: number[] }[] = [];
  if (Number.isInteger(pid)) {
    const q = await db();
    const r = (await q.query(`SELECT title, array_agg(DISTINCT week ORDER BY week) AS weeks FROM ak_sheets WHERE program_id = $1 AND title <> '' AND title NOT LIKE '(%' GROUP BY title ORDER BY min(week), title`, [pid])) as { title: string; weeks: number[] }[];
    const found = await Promise.all(r.map((x) => findBook(x.title)));
    missing = r.filter((_, i) => !found[i]);
  }
  return json({ books, missing });
});

/** Simpan teks buku (dibaca dari PDF di browser). Judul yang sama (mirip persis) menggantikan isi lama. */
export const POST = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as { title?: string; text?: string; pages?: number };
  const title = String(b.title ?? "").trim().slice(0, 200);
  const text = String(b.text ?? "").replace(/\u0000/g, "").trim();
  if (!title) return fail("Judul buku wajib diisi.");
  if (text.length < 200) return fail("Teks buku terlalu pendek atau PDF berupa gambar scan (tidak ada teks yang bisa dibaca).");
  if (text.length > MAX_CHARS) return fail("Teks buku terlalu besar (maks ±4 juta karakter).", 413);
  const q = await db();
  const same = ((await q.query(`SELECT id, title FROM ak_books`)) as { id: number; title: string }[]).find((x) => fold(x.title) === fold(title));
  if (same) {
    await q.query(`UPDATE ak_books SET title = $2, body = $3, pages = $4, chars = $5, created_at = now() WHERE id = $1`, [same.id, title, text, Math.max(0, Math.round(Number(b.pages) || 0)), text.length]);
    return json({ ok: true, message: `Buku "${title}" diperbarui (${text.length.toLocaleString("id-ID")} karakter).` });
  }
  await q.query(`INSERT INTO ak_books (title, body, pages, chars) VALUES ($1, $2, $3, $4)`, [title, text, Math.max(0, Math.round(Number(b.pages) || 0)), text.length]);
  return json({ ok: true, message: `Buku "${title}" disimpan (${text.length.toLocaleString("id-ID")} karakter).` });
});

export const PATCH = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as { id?: number; title?: string };
  const title = String(b.title ?? "").trim().slice(0, 200);
  if (!Number.isInteger(num(b.id)) || !title) return fail("Data tidak valid.");
  const q = await db();
  await q.query(`UPDATE ak_books SET title = $2 WHERE id = $1`, [b.id, title]);
  return json({ ok: true });
});

export const DELETE = guard(async (req: Request) => {
  const id = num(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id)) return fail("Buku tidak ditemukan.", 404);
  const q = await db();
  await q.query(`DELETE FROM ak_books WHERE id = $1`, [id]);
  return json({ ok: true });
});
