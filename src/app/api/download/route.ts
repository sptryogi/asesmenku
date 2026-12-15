import { FILE_NAMES, buildDocx, buildEvaluasiPdf, buildPdf, safe, toDocInput, toReadInput } from "@/lib/docs";
import { fail, guard, num, programOr404 } from "@/lib/http";
import { scanOf, sheetById, sheetsOfWeek, type SheetFull } from "@/lib/store";
import { fileResponse, zipResponse, type ZipEntry } from "@/lib/zip";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const scanImg = async (programId: number, id: number) => {
  const sc = await scanOf(programId, id);
  return sc ? { bytes: new Uint8Array(Buffer.from(sc.b64, "base64")), type: sc.type } : null;
};
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

async function* entriesOf(s: SheetFull, root: { asli?: string; hasil?: string; pdf?: string }): AsyncGenerator<ZipEntry> {
  const di = toDocInput(s);
  const nm = safe(s.name);
  if (root.asli) {
    const sc = await scanOf(s.program_id, s.id);
    if (sc) yield { name: `${root.asli}/${s.level}/${nm}.${EXT[sc.type] ?? "jpg"}`, data: new Uint8Array(Buffer.from(sc.b64, "base64")) };
  }
  if (!di) {
    // baru dibaca (belum dinilai): hanya transkrip OCR dan jawaban editable
    const rd = toReadInput(s);
    if (root.hasil && rd) for (const n of [1, 2] as const) yield { name: `${root.hasil}/${s.level}/${nm}/${FILE_NAMES[n - 1]}`, data: await buildDocx(rd, n) };
    return;
  }
  if (root.hasil) {
    for (const n of [1, 2, 3, 4] as const) yield { name: `${root.hasil}/${s.level}/${nm}/${FILE_NAMES[n - 1]}`, data: await buildDocx(di, n) };
    yield { name: `${root.hasil}/${s.level}/${nm}/${nm}.pdf`, data: await buildPdf(di, await scanImg(s.program_id, s.id)) };
  }
  if (root.pdf) yield { name: `${root.pdf}/${s.level}/${nm}.pdf`, data: await buildPdf(di, await scanImg(s.program_id, s.id)) };
}

/**
 * Satu berkas:  ?program=&sheet=&file=1|2|3|4|pdf|scan|full
 * ZIP 1 minggu: ?program=&week=&kind=asli|hasil|pdf|semua[&level=Pemula|Madya|Mahir]
 * PDF semua evaluasi: ?program=&week=&kind=evaluasi[&level=]
 */
export const GET = guard(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const p = await programOr404(sp.get("program"));
  if (!p) return fail("Program tidak ditemukan.", 404);

  const sid = num(sp.get("sheet"));
  if (Number.isInteger(sid)) {
    const s = await sheetById(p.id, sid);
    if (!s) return fail("Lembar tidak ditemukan.", 404);
    const file = sp.get("file") ?? "full";
    const nm = safe(s.name);
    if (file === "scan") {
      const sc = await scanOf(p.id, s.id);
      if (!sc) return fail("Scan tidak tersimpan.", 404);
      return fileResponse(Buffer.from(sc.b64, "base64"), `${nm}.${EXT[sc.type] ?? "jpg"}`, sc.type);
    }
    const di = toDocInput(s);
    if (!di) {
      const rd = toReadInput(s);
      if ((file === "1" || file === "2") && rd) return fileResponse(await buildDocx(rd, Number(file) as 1 | 2), `${nm}_${FILE_NAMES[Number(file) - 1]}`, DOCX);
      return fail("Lembar belum dinilai. Koreksi jawabannya lalu tekan Nilai.", 409);
    }
    if (file === "1" || file === "2" || file === "3" || file === "4") return fileResponse(await buildDocx(di, Number(file) as 1 | 2 | 3 | 4), `${nm}_${FILE_NAMES[Number(file) - 1]}`, DOCX);
    if (file === "pdf") return fileResponse(await buildPdf(di, await scanImg(p.id, s.id)), `${nm}.pdf`, "application/pdf");
    // full: semua berkas satu murid (scan asli + 4 docx + PDF)
    return zipResponse(`${nm}_Minggu${s.week}_lengkap.zip`, async function* () {
      const sc = await scanOf(p.id, s.id);
      if (sc) yield { name: `Asli/${nm}.${EXT[sc.type] ?? "jpg"}`, data: new Uint8Array(Buffer.from(sc.b64, "base64")) };
      for (const n of [1, 2, 3, 4] as const) yield { name: `Hasil/${FILE_NAMES[n - 1]}`, data: await buildDocx(di, n) };
      yield { name: `Hasil/${nm}.pdf`, data: await buildPdf(di, await scanImg(p.id, s.id)) };
    });
  }

  const week = num(sp.get("week"));
  if (!Number.isInteger(week)) return fail("Minggu tidak valid.");
  const kind = sp.get("kind") ?? "semua";
  const level = sp.get("level");
  const list = (await sheetsOfWeek(p.id, week)).filter((s) => !level || s.level === level);
  if (!list.length) return fail("Belum ada lembar yang dinilai untuk unduhan ini.", 404);
  if (kind === "evaluasi") {
    const inputs = list.map(toDocInput).filter((x): x is NonNullable<typeof x> => !!x);
    if (!inputs.length) return fail("Belum ada lembar yang sudah dinilai untuk dibuatkan evaluasi.", 404);
    return fileResponse(await buildEvaluasiPdf(inputs), `Evaluasi_Minggu${week}${level ? `_${level}` : ""}.pdf`, "application/pdf");
  }
  const root = {
    asli: kind === "asli" || kind === "semua" ? "Folder_Asli" : undefined,
    hasil: kind === "hasil" || kind === "semua" ? "Hasil_Penilaian" : undefined,
    pdf: kind === "pdf" ? "PDF_per_Murid" : undefined,
  };
  return zipResponse(`AsesmenKu_Minggu${week}_${kind}${level ? `_${level}` : ""}.zip`, async function* () {
    for (const s of list) yield* entriesOf(s, root);
  });
});
