import ExcelJS from "exceljs";
import { db } from "@/lib/db";
import { ensureBank, parseBank } from "@/lib/bank";
import { fail, guard, json } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Ringkasan bank pertanyaan: jumlah baris dan daftar judul per level. */
export const GET = guard(async () => {
  await ensureBank();
  const q = await db();
  const t = (await q.query(`SELECT title, level, count(*)::int AS n FROM ak_bank GROUP BY title, level ORDER BY title, level`)) as { title: string; level: string; n: number }[];
  return json({ titles: t, total: t.reduce((a, x) => a + x.n, 0) });
});

/** Unggah Excel (.xlsx): menggantikan seluruh bank. */
export const POST = guard(async (req: Request) => {
  const fd = await req.formData().catch(() => null);
  const f = fd?.get("file");
  if (!(f instanceof File)) return fail("File Excel tidak ada.");
  if (f.size > 4_000_000) return fail("File terlalu besar (maks 4 MB).", 413);
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(Buffer.from(await f.arrayBuffer()) as never); } catch { return fail("File tidak dapat dibaca. Gunakan file Excel (.xlsx)."); }
  const rows: string[][] = [];
  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(ws.rowCount, 20000); r++) {
      const row = ws.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= Math.min(ws.columnCount, 20); c++) cells.push(String(row.getCell(c).text ?? "").trim());
      rows.push(cells);
    }
    if (rows.length) break;
  }
  const { items, error } = parseBank(rows);
  if (error) return fail(error);
  if (!items.length) return fail("Tidak ada baris soal yang valid.");
  await ensureBank();
  const q = await db();
  await q.query(`DELETE FROM ak_bank`);
  for (let i = 0; i < items.length; i += 300) {
    const c = items.slice(i, i + 300);
    await q.query(
      `INSERT INTO ak_bank (isbn, title, level, no, question, answer) SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::int[], $5::text[], $6::text[])`,
      [c.map((x) => x.isbn), c.map((x) => x.title), c.map((x) => x.level), c.map((x) => x.no), c.map((x) => x.question), c.map((x) => x.answer)],
    );
  }
  const titles = new Set(items.map((x) => x.title)).size;
  return json({ ok: true, message: `${items.length} soal dari ${titles} judul tersimpan (menggantikan bank sebelumnya).` });
});

export const DELETE = guard(async () => {
  await ensureBank();
  const q = await db();
  await q.query(`DELETE FROM ak_bank`);
  return json({ ok: true });
});
