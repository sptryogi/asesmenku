import { fail, guard, json, programOr404 } from "@/lib/http";
import { weekInfo } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = guard(async (req: Request) => {
  const p = await programOr404(new URL(req.url).searchParams.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  return json(await weekInfo(p.id));
});
