import { fail, guard, num, programOr404 } from "@/lib/http";
import { buildRekap, rekapPdf, rekapXlsx } from "@/lib/rekap";
import { safe } from "@/lib/docs";
import { bg, putRekap } from "@/lib/gdrive";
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
  const pdf = sp.get("format") === "pdf";
  const data = pdf ? await rekapPdf(d, p.name) : await rekapXlsx(d, p.name);
  const mime = pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const fn = `${name}${sp.get("level") ? `_${sp.get("level")}` : ""}.${pdf ? "pdf" : "xlsx"}`;
  bg(() => putRekap(p.name, fn, data, mime));
  return fileResponse(data, fn, mime);
});
