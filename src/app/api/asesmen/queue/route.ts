import { after } from "next/server";
import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { dropFailed, queueStat, retryFailed, runAndChain } from "@/lib/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Progres penilaian: ?program=&week=&since=(epoch ms; default 30 menit terakhir). */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const p = await programOr404(sp.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const week = num(sp.get("week"));
  if (!Number.isInteger(week)) return fail("Minggu tidak valid.");
  const since = Number(sp.get("since")) || Date.now() - 30 * 60_000;
  return json(await queueStat(p.id, week, since));
});

/** Aksi: {program, week, action: "retry"|"drop"|"kick", item?, student?}. */
export const POST = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as { program?: number; week?: number; action?: string; item?: number; student?: number };
  const p = await programOr404(b.program);
  if (!p) return fail("Program tidak ditemukan.", 404);
  const week = num(b.week);
  if (!Number.isInteger(week)) return fail("Minggu tidak valid.");
  const origin = new URL(req.url).origin;
  if (b.action === "retry") {
    const n = await retryFailed(p.id, week, Number.isInteger(num(b.item)) ? num(b.item) : undefined, Number.isInteger(num(b.student)) ? num(b.student) : undefined);
    if (n) after(() => runAndChain(origin));
    return json({ ok: true, count: n });
  }
  if (b.action === "drop") {
    await dropFailed(p.id, week, Number.isInteger(num(b.item)) ? num(b.item) : undefined);
    return json({ ok: true });
  }
  if (b.action === "kick") {
    after(() => runAndChain(origin));
    return json({ ok: true });
  }
  return fail("Aksi tidak dikenal.");
});
