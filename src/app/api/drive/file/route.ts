import { fail, guard, num, programOr404 } from "@/lib/http";
import { driveOn, ensureFolder, openScan, scanFolderPath } from "@/lib/gdrive";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** ?program=&week=&level=&id=  → isi file (dialirkan, tidak dibatasi 4,5 MB). Hanya file di folder scan minggu itu. */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  if (!driveOn()) return fail("Google Drive belum dihubungkan.", 400);
  const p = await programOr404(sp.get("program"));
  const admin = sp.get("kind") === "admin";
  const week = admin ? 0 : num(sp.get("week")), level = sp.get("level") ?? "", id = sp.get("id") ?? "";
  if (!p || !Number.isInteger(week) || (!admin && !["Pemula", "Madya", "Mahir"].includes(level)) || !/^[\w-]{3,}$/.test(id)) return fail("Parameter tidak valid.");
  const up = await openScan(await ensureFolder(admin ? [p.name, "Admin"] : scanFolderPath(p.name, week, level)), id);
  if (!up || !up.ok || !up.body) return fail("File tidak ditemukan di folder tersebut.", 404);
  return new Response(up.body, { headers: { "content-type": up.headers.get("content-type") ?? "application/octet-stream", "cache-control": "no-store" } });
});
