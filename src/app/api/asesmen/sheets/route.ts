import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { sheetsOfWeek } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const p = await programOr404(sp.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const week = num(sp.get("week"));
  if (!Number.isInteger(week)) return fail("Minggu tidak valid.");
  const rows = await sheetsOfWeek(p.id, week);
  return json(
    rows.map((s) => ({ id: s.id, student_id: s.student_id, nis: s.nis, name: s.name, kelas: s.kelas, level: s.level, title: s.title, status: s.status, total: s.score, edited: !!s.edited_at, has_scan: s.has_scan, note: s.note, source: s.source, corrected_by: s.corrected_by, graded: !!s.grade })),
  );
});
