import { fail, guard, num, programOr404 } from "@/lib/http";
import { buildReport, type ReportKind } from "@/lib/report";
import { safe } from "@/lib/docs";
import { bg, putRekap } from "@/lib/gdrive";
import { fileResponse } from "@/lib/zip";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** ?program=&type=minggu|akumulasi|akhir&week= | &from=&to=[&asli=1][&level=] */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const p = await programOr404(sp.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const kind = (["minggu", "akumulasi", "akhir"].includes(sp.get("type") ?? "") ? sp.get("type") : "minggu") as ReportKind;
  let from = num(sp.get("from")), to = num(sp.get("to"));
  if (kind === "minggu") from = to = num(sp.get("week"));
  if (kind === "akhir") { from = p.week_from; to = p.week_to; }
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to - from > 60) return fail("Rentang minggu tidak valid.");
  const pdf = await buildReport({ programId: p.id, programName: p.name, from, to, kind, asli: sp.get("asli") === "1", level: sp.get("level") || undefined });
  if (!pdf) return fail("Belum ada lembar dinilai pada rentang ini.", 404);
  const nm = kind === "minggu" ? `Minggu${from}` : kind === "akhir" ? "Akhir_Program" : `Akumulasi_M${from}-M${to}`;
  const fn = `Report_${safe(p.name, 30)}_${nm}${sp.get("level") ? `_${sp.get("level")}` : ""}${kind === "minggu" && sp.get("asli") !== "1" ? "_tanpa_asli" : ""}.pdf`;
  bg(() => putRekap(p.name, fn, pdf, "application/pdf"));
  return fileResponse(pdf, fn, "application/pdf");
});
