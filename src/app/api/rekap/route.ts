import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { buildRekap } from "@/lib/rekap";

export const dynamic = "force-dynamic";

/** ?program=&from=&to=[&zero=1][&level=] — from=to untuk rekap mingguan. */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const p = await programOr404(sp.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const from = num(sp.get("from"));
  const to = num(sp.get("to"));
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to - from > 60) return fail("Rentang minggu tidak valid.");
  return json(await buildRekap(p.id, from, to, { zeroMissing: sp.get("zero") === "1", level: sp.get("level") || undefined, kelas: sp.get("kelas") || undefined }));
});
