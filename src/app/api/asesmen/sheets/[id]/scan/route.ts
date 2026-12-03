import { fail, guard, num, programOr404 } from "@/lib/http";
import { scanOf } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = guard(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const p = await programOr404(new URL(req.url).searchParams.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const id = num((await ctx.params).id);
  const sc = Number.isInteger(id) ? await scanOf(p.id, id) : null;
  if (!sc) return fail("Scan tidak tersimpan.", 404);
  return new Response(Buffer.from(sc.b64, "base64"), { headers: { "content-type": sc.type, "cache-control": "private, max-age=300" } });
});
