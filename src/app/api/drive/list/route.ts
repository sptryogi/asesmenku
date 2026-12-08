import { fail, guard, num, programOr404 } from "@/lib/http";
import { DRIVE_BASE, driveOn, listScans, scanFolderPath } from "@/lib/gdrive";

export const dynamic = "force-dynamic";

/** ?program=&week=&level=  → file scan di Drive: {Program}/Minggu N/{Level}. Tanpa parameter: hanya status koneksi. */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  if (!driveOn()) return Response.json({ ok: true, on: false });
  if (!sp.get("program")) return Response.json({ ok: true, on: true });
  const p = await programOr404(sp.get("program"));
  const week = num(sp.get("week")), level = sp.get("level") ?? "";
  if (!p || !Number.isInteger(week) || !["Pemula", "Madya", "Mahir"].includes(level)) return fail("Parameter tidak valid.");
  const r = await listScans(p.name, week, level);
  return Response.json({ ok: true, on: true, path: `${DRIVE_BASE}/${scanFolderPath(p.name, week, level).join("/")}`, folderUrl: r.folderUrl, files: r.files.map((f) => ({ id: f.id, name: f.name, size: Number(f.size ?? 0) })) });
});
