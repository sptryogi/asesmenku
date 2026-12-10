// Pekerjaan PDF/gambar di browser (pdfjs): baca teks soal/buku, ubah halaman scan jadi JPEG, perkecil foto.
import { itemsToLines, type TextItem } from "@/lib/soalparse";

export const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

async function load(file: File) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

type PdfItem = { str?: string; transform?: number[]; width?: number };
const toItems = (items: PdfItem[]): TextItem[] =>
  items.filter((i) => typeof i.str === "string" && i.transform).map((i) => ({ str: i.str!, x: i.transform![4], y: i.transform![5], w: i.width ?? 0 }));

/** Teks tiap halaman sebagai baris (untuk soal). */
export async function pdfPageLines(file: File, onPage?: (i: number, n: number) => void): Promise<string[][]> {
  const doc = await load(file);
  const out: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const tc = await pg.getTextContent();
    out.push(itemsToLines(toItems(tc.items as PdfItem[])));
    pg.cleanup();
    onPage?.(i, doc.numPages);
  }
  return out;
}

/** Seluruh teks buku (untuk Pustaka Buku). */
export async function pdfFullText(file: File, onPage?: (i: number, n: number) => void): Promise<{ text: string; pages: number }> {
  const pages = await pdfPageLines(file, onPage);
  return { text: pages.map((l) => l.join("\n")).join("\n\n"), pages: pages.length };
}

const toBlob = (c: HTMLCanvasElement, q: number) => new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", q));
/** JPEG kualitas tinggi; bila melebihi ~3,8 MB (batas unggah 4 MB) turunkan kualitas bertahap, resolusi tetap sama. */
async function toJpeg(c: HTMLCanvasElement, q: number): Promise<Blob | null> {
  let b = await toBlob(c, q);
  for (const lower of [0.75, 0.65]) if (b && b.size > 3.8 * 1024 * 1024) b = await toBlob(c, lower);
  return b;
}

/** PDF scan: tiap halaman dirender jadi JPEG saat dibutuhkan (hemat memori). */
export async function openScanPdf(file: File) {
  const doc = await load(file);
  return {
    n: doc.numPages,
    async page(i: number): Promise<Blob> {
      const pg = await doc.getPage(i);
      const v1 = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: Math.min(4, 3200 / Math.max(v1.width, v1.height)) });
      const c = document.createElement("canvas");
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      await pg.render({ canvasContext: c.getContext("2d")!, viewport: vp }).promise;
      const b = await toJpeg(c, 0.85);
      pg.cleanup();
      if (!b) throw new Error("render");
      return b;
    },
  };
}

/** Perkecil foto/scan gambar (maks 3200 px, JPEG) agar muat batas unggah 4 MB dan hemat database. */
export async function shrinkImage(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 3200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const b = await toJpeg(c, 0.85);
    if (b) return b;
  } catch {
    /* format tak dikenali browser: kirim apa adanya */
  }
  return file;
}
