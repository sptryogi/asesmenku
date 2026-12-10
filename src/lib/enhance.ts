/** Pertajam scan sebelum dibaca AI: putar sesuai EXIF, regangkan kontras, tajamkan goresan tipis. Resolusi tidak diubah. Gagal = pakai gambar asli. */
export async function enhanceScan(image: Buffer, mediaType: string): Promise<{ buf: Buffer; type: string }> {
  try {
    const sharp = (await import("sharp")).default;
    const buf = await sharp(image).rotate().normalise({ lower: 1, upper: 99 }).sharpen({ sigma: 1.1, m1: 0.8, m2: 2.5 }).jpeg({ quality: 93 }).toBuffer();
    return { buf, type: "image/jpeg" };
  } catch (e) {
    console.error("Pertajam gambar gagal, memakai gambar asli:", e instanceof Error ? e.message : e);
    return { buf: image, type: mediaType };
  }
}
