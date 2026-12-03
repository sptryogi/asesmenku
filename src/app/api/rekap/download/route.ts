import { fail, guard, num, programOr404 } from "@/lib/http";
import { buildRekap, rekapPdf, rekapXlsx } from "@/lib/rekap";
import { safe } from "@/lib/docs";
import { fileResponse } from "@/lib/zip";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** ?program=&from=&to=&format=xlsx|pdf[&zero=1][&level=] */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const p = await programOr404(sp.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);
  const from = num(sp.get("from"));
  const to = num(sp.get("to"));
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to - from > 60) return fail("Rentang minggu tidak valid.");
  const d = await buildRekap(p.id, from, to, { zeroMissing: sp.get("zero") === "1", level: sp.get("level") || undefined, kelas: sp.get("kelas") || undefined });
  if (!d.rows.length) return fail("Belum ada data untuk rentang minggu ini.", 404);
  const name = `Rekap_${safe(p.name, 30)}_${from === to ? `Minggu${from}` : `Akumulasi_M${from}-M${to}`}`;
  if (sp.get("format") === "pdf") return fileResponse(await rekapPdf(d, p.name), `${name}.pdf`, "application/pdf");
  return fileResponse(await rekapXlsx(d, p.name), `${name}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
});
