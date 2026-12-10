// Memotong lembar jadi 10 potongan jawaban (tanpa teks soal) memakai posisi teks cetak dari OCR khusus.
export type Box = { t: string; x1: number; y1: number; x2: number; y2: number };

/** Ambil teks + kotak dari keluaran OCR mentah: <｜ref｜>teks<｜/ref｜><｜box｜>[[x1,y1,x2,y2]]<｜/box｜> (skala 0-1000). */
export function parseBoxes(raw: string): Box[] {
  const out: Box[] = [];
  const re = /<｜ref｜>([\s\S]*?)<｜\/ref｜>\s*<｜box｜>\s*\[\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/g;
  for (let m; (m = re.exec(raw)); ) out.push({ t: m[1].trim(), x1: +m[2], y1: +m[3], x2: +m[4], y2: +m[5] });
  return out.sort((a, b) => a.y1 - b.y1);
}

const FOOT = /(?:\bN\s?L\s*[|Il]\s*A\s*:|NUSALITERASI|NLB\s*-|\bNAMA\s*:|\bTANGGAL\s*:)/i;

/** Pita jawaban soal 1..10 dalam skala 0-1000 (atas, bawah), atau null bila 10 soal tidak ditemukan dengan yakin. */
export function answerBands(boxes: Box[]): { top: number; bottom: number }[] | null {
  const q: Box[] = [];
  let last = -1;
  for (let n = 1; n <= 10; n++) {
    const b = boxes.find((x) => x.y1 > last && x.x1 < 220 && new RegExp(`^\\s*${n}\\s*[.)]`).test(x.t));
    if (!b) return null;
    q.push(b);
    last = b.y1;
  }
  const bands: { top: number; bottom: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const nextTop = i < 9 ? q[i + 1].y1 : (boxes.find((x) => x.y1 > q[9].y2 && FOOT.test(x.t))?.y1 ?? Math.min(1000, q[9].y2 + 120));
    // lanjutan soal (baris cetak kedua) ikut dibuang dari pita: ikuti rantai kotak yang menempel di bawah soal
    let end = q[i].y2;
    for (const b of boxes) if (b.y1 >= q[i].y1 && b.y1 < nextTop && b.x1 < 260 && b.y1 - end < 14 && b.y1 >= end - 6 && b !== q[i]) end = Math.max(end, b.y2);
    const top = end + 2, bottom = nextTop - 3;
    if (bottom - top < 12) return null;
    bands.push({ top, bottom });
  }
  return bands;
}

/** Potong gambar jadi 10 JPEG (lebar penuh kertas, diperbesar & dipertegas). */
export async function cropAnswers(image: Buffer, bands: { top: number; bottom: number }[]): Promise<Buffer[] | null> {
  let sharp: typeof import("sharp").default;
  try { sharp = (await import("sharp")).default; } catch { return null; }
  const base = await sharp(image).rotate().toBuffer();
  const meta = await sharp(base).metadata();
  const W = meta.width ?? 0, H = meta.height ?? 0;
  if (!W || !H) return null;
  const out: Buffer[] = [];
  for (const b of bands) {
    const top = Math.max(0, Math.round((b.top / 1000) * H) - 4), bottom = Math.min(H, Math.round((b.bottom / 1000) * H) + 4);
    const left = Math.round(W * 0.04), width = Math.round(W * 0.92), height = bottom - top;
    if (height < 20) return null;
    out.push(await sharp(base).extract({ left, top, width, height }).resize({ width: Math.min(2400, Math.round(width * 1.6)) }).normalise().jpeg({ quality: 92 }).toBuffer());
  }
  return out;
}
