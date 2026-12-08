import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { driveOn, syncSheet } from "@/lib/gdrive";
import { sheetsOfWeek } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const STEP = 6;

/** POST {program, week, offset}: salin ulang semua lembar satu minggu ke Drive, bertahap (klien memanggil berulang sampai sisa 0). */
export const POST = guard(async (req: Request) => {
  if (!driveOn()) return fail("Google Drive belum dihubungkan (lihat README).", 400);
  const b = (await req.json().catch(() => ({}))) as { program?: number; week?: number; offset?: number };
  const p = await programOr404(String(b.program ?? ""));
  const week = num(String(b.week ?? ""));
  if (!p || !Number.isInteger(week)) return fail("Parameter tidak valid.");
  const list = await sheetsOfWeek(p.id, week);
  const off = Math.max(0, Math.floor(b.offset ?? 0));
  const part = list.slice(off, off + STEP);
  const errs: string[] = [];
  for (let i = 0; i < part.length; i += 2) {
    await Promise.all(part.slice(i, i + 2).map((s) => syncSheet(p.name, s).catch((e) => { errs.push(`${s.name}: ${String(e?.message ?? e).slice(0, 120)}`); })));
  }
  return json({ ok: true, total: list.length, next: off + part.length, remaining: Math.max(0, list.length - off - part.length), errors: errs });
});
