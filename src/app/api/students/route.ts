import { db } from "@/lib/db";
import { parseStudents } from "@/lib/excel";
import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { normLevel } from "@/lib/match";
import { studentsOf } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export const GET = guard(async (req: Request) => {
  const p = await programOr404(new URL(req.url).searchParams.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  return json(await studentsOf(p.id));
});

/** Unggah Excel murid (multipart: program, file). Murid dengan NIS yang sama diperbarui, bukan digandakan. */
export const POST = guard(async (req: Request) => {
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    // tambah / perbarui satu murid secara manual
    const b = (await req.json().catch(() => ({}))) as { program?: number; nis?: string; name?: string; kelas?: string; level?: string };
    const pr = await programOr404(b.program);
    if (!pr) return fail("Program tidak ditemukan. Buat program dulu.", 404);
    const name = String(b.name ?? "").trim().slice(0, 120);
    const lv = normLevel(String(b.level ?? ""));
    if (!name) return fail("Nama murid wajib diisi.");
    if (!lv) return fail("Level harus Pemula, Madya, atau Mahir.");
    const nis = String(b.nis ?? "").trim().slice(0, 40) || `M${Date.now().toString(36).toUpperCase()}`;
    const qq = await db();
    await qq.query(`INSERT INTO ak_students (program_id, nis, name, kelas, level) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (program_id, nis) DO UPDATE SET name = EXCLUDED.name, kelas = EXCLUDED.kelas, level = EXCLUDED.level`, [pr.id, nis, name, String(b.kelas ?? "").trim().slice(0, 40), lv]);
    return json({ ok: true, message: `Murid "${name}" disimpan.` });
  }
  const fd = await req.formData();
  const p = await programOr404(fd.get("program"));
  if (!p) return fail("Program tidak ditemukan. Buat program dulu.", 404);
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return fail("File Excel tidak ada.");
  if (file.size > 4 * 1024 * 1024) return fail("Ukuran file lebih dari 4 MB.", 413);
  const { rows, warnings, error } = await parseStudents(Buffer.from(await file.arrayBuffer()));
  if (error) return fail(error);
  if (!rows.length) return fail("Tidak ada baris murid yang valid.", 400, warnings);

  // NIS ganda di file: yang terakhir dipakai.
  const byNis = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const k = r.nis.trim();
    if (byNis.has(k)) warnings.push(`NIS ${k} muncul lebih dari sekali; baris ${r.row} yang dipakai.`);
    byNis.set(k, r);
  }
  const u = [...byNis.values()];
  const q = await db();
  const res = (await q.query(
    `INSERT INTO ak_students (program_id, nis, name, kelas, level)
     SELECT $1, t.nis, t.name, t.kelas, t.level FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS t(nis, name, kelas, level)
     ON CONFLICT (program_id, nis) DO UPDATE SET name = EXCLUDED.name, kelas = EXCLUDED.kelas, level = EXCLUDED.level
     RETURNING (xmax = 0) AS inserted`,
    [p.id, u.map((r) => r.nis.trim()), u.map((r) => r.name.trim()), u.map((r) => r.kelas.trim()), u.map((r) => r.level)],
  )) as { inserted: boolean }[];
  const added = res.filter((x) => x.inserted).length;
  return json({ ok: true, message: `${u.length} murid dibaca: ${added} baru, ${res.length - added} diperbarui.`, warnings: warnings.length ? warnings : undefined });
});

export const PATCH = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as { id?: number; nis?: string; name?: string; kelas?: string; level?: string };
  if (!Number.isInteger(num(b.id))) return fail("Murid tidak ditemukan.", 404);
  const level = b.level === undefined ? null : normLevel(b.level);
  if (b.level !== undefined && !level) return fail("Level harus Pemula, Madya, atau Mahir.");
  if (b.name !== undefined && !b.name.trim()) return fail("Nama tidak boleh kosong.");
  if (b.nis !== undefined && !b.nis.trim()) return fail("NIS tidak boleh kosong.");
  const q = await db();
  try {
    const r = await q.query(
      `UPDATE ak_students SET nis = COALESCE($2, nis), name = COALESCE($3, name), kelas = COALESCE($4, kelas), level = COALESCE($5, level) WHERE id = $1 RETURNING id`,
      [b.id, b.nis?.trim() ?? null, b.name?.trim() ?? null, b.kelas?.trim() ?? null, level],
    );
    return r.length ? json({ ok: true }) : fail("Murid tidak ditemukan.", 404);
  } catch (e) {
    if (/unique|duplicate/i.test(String(e))) return fail("NIS itu sudah dipakai murid lain di program ini.", 409);
    throw e;
  }
});

/** DELETE ?id=  (satu murid)  atau  ?program=&all=1  (semua murid program). */
export const DELETE = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const q = await db();
  if (sp.get("all") === "1") {
    const p = await programOr404(sp.get("program"));
    if (!p) return fail("Program tidak ditemukan.", 404);
    await q.query(`DELETE FROM ak_students WHERE program_id = $1`, [p.id]);
    return json({ ok: true });
  }
  const id = num(sp.get("id"));
  if (!Number.isInteger(id)) return fail("Murid tidak ditemukan.", 404);
  await q.query(`DELETE FROM ak_students WHERE id = $1`, [id]);
  return json({ ok: true });
});
