import { fail, guard, num, programOr404 } from "@/lib/http";
import { DRIVE_BASE, driveOn, driveStatus, listAdmin, listScans, scanFolderPath } from "@/lib/gdrive";

export const dynamic = "force-dynamic";

/** ?program=&week=&level=  → file scan di Drive: {Program}/Minggu N/{Level}. Tanpa parameter: hanya status koneksi. */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  if (!driveOn()) return Response.json({ ok: true, on: false, configured: false });
  const st = await driveStatus();
  if (!st.ok) return Response.json({ ok: true, on: false, configured: true, needsAuth: true, error: st.error });
  if (!sp.get("program")) return Response.json({ ok: true, on: true });
  const p = await programOr404(sp.get("program"));
  if (sp.get("kind") === "admin") {
    if (!p) return fail("Program tidak ditemukan.", 404);
    const a = await listAdmin(p.name);
    return Response.json({ ok: true, on: true, path: `${DRIVE_BASE}/${p.name}/Admin`, folderUrl: a.folderUrl, files: a.files.map((f) => ({ id: f.id, name: f.name, size: Number(f.size ?? 0) })) });
  }
  const week = num(sp.get("week")), level = sp.get("level") ?? "";
  if (!p || !Number.isInteger(week) || !["Pemula", "Madya", "Mahir"].includes(level)) return fail("Parameter tidak valid.");
  const r = await listScans(p.name, week, level);
  return Response.json({ ok: true, on: true, path: `${DRIVE_BASE}/${scanFolderPath(p.name, week, level).join("/")}`, folderUrl: r.folderUrl, files: r.files.map((f) => ({ id: f.id, name: f.name, size: Number(f.size ?? 0) })) });
});
