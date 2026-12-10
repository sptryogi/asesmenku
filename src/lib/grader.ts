import { answerBands, cropAnswers, parseBoxes } from "./crops";
import { enhanceScan } from "./enhance";
import { assessPrompt, norm, ocrCropPrompt, ocrPrompt, parseAssessment, parseCrops, parseOcr, quoteFound, ASPEK_SOAL, type Assessment, type Key, type Ocr, type Prev } from "./assess";

const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-flash";
const ENDPOINT = `${(process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "")}/chat/completions`;

export const graderReady = () => !!process.env.DEEPSEEK_API_KEY;

type Ask = { ok: true; text: string } | { ok: false; error: string };

/** Panggilan DeepSeek generik (teks, atau teks + 1 gambar). Mode berpikir dimatikan: ia memakai jatah max_tokens sehingga JSON bisa kosong/terpotong. */
async function ask(content: unknown, max: number, model: string = MODEL): Promise<Ask> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return { ok: false, error: "DEEPSEEK_API_KEY belum diisi di Vercel (Settings → Environment Variables)." };
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: max, temperature: 0, thinking: { type: "disabled" }, messages: [{ role: "user", content }] }),
    });
    if (!res.ok) {
      console.error("DeepSeek gagal:", res.status, (await res.text()).slice(0, 300));
      return { ok: false, error: res.status === 429 ? "Layanan penilai sedang sibuk." : res.status === 401 ? "DEEPSEEK_API_KEY ditolak (salah/kedaluwarsa)." : `Layanan penilai gagal merespons (kode ${res.status}).` };
    }
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return { ok: true, text: j.choices?.[0]?.message?.content ?? "" };
  } catch (e) {
    console.error("DeepSeek error:", e);
    return { ok: false, error: "Tidak dapat menghubungi layanan penilai." };
  }
}

/** Tahap 1: OCR tulisan tangan -> transkrip apa adanya (tanpa menilai, tanpa memperbaiki). */
const BASE = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");

/** OCR khusus DeepSeek: hanya dipakai untuk mengetahui POSISI soal cetak (teks mentah + koordinat). */
async function ocrApi(image: Buffer, mediaType: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return { ok: false, error: "DEEPSEEK_API_KEY belum diisi." };
  try {
    const fd = new FormData();
    fd.append("purpose", "text_recognition");
    fd.append("file", new Blob([new Uint8Array(image)], { type: mediaType }), `scan.${mediaType.includes("png") ? "png" : "jpg"}`);
    const res = await fetch(`${BASE}/v1/tools/ocr`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(170_000) });
    const raw = await res.text();
    if (!res.ok) return { ok: false, error: `OCR API kode ${res.status}: ${raw.slice(0, 120)}` };
    const j = JSON.parse(raw.trim()) as { error?: { message?: string }; pages?: { text?: string }[] };
    if (j.error) return { ok: false, error: `OCR API: ${j.error.message ?? "gagal"}` };
    const text = (j.pages ?? []).map((p) => p.text ?? "").join("\n").trim();
    return text ? { ok: true, text } : { ok: false, error: "OCR API: teks kosong." };
  } catch (e) {
    return { ok: false, error: `OCR API: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Baca 10 potongan jawaban. Bila GEMINI_API_KEY ada, Gemini (lebih kuat untuk tulisan tangan) yang membaca; jika tidak, model DeepSeek bergambar. */
async function readPics(pics: Buffer[]): Promise<Ask> {
  const gk = process.env.GEMINI_API_KEY;
  if (gk) {
    try {
      const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const base = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
      const parts: unknown[] = [];
      pics.forEach((p, i) => parts.push({ text: `Gambar ${i + 1}:` }, { inline_data: { mime_type: "image/jpeg", data: p.toString("base64") } }));
      parts.push({ text: ocrCropPrompt() });
      const res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": gk }, body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4000 } }), signal: AbortSignal.timeout(120_000) });
      if (res.ok) {
        const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        if (text) return { ok: true, text };
      } else console.error("Gemini gagal:", res.status, (await res.text()).slice(0, 200));
    } catch (e) { console.error("Gemini gagal:", e instanceof Error ? e.message : e); }
  }
  const content: unknown[] = [];
  pics.forEach((p, i) => content.push({ type: "text", text: `Gambar ${i + 1}:` }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${p.toString("base64")}`, detail: "high" } }));
  content.push({ type: "text", text: ocrCropPrompt() });
  return ask(content, 4000, process.env.DEEPSEEK_OCR_MODEL || MODEL);
}

async function readByCrops(image: Buffer, mediaType: string): Promise<string[] | null> {
  const o = await ocrApi(image, mediaType);
  if (!o.ok) { console.error(o.error); return null; }
  const bands = answerBands(parseBoxes(o.text));
  if (!bands) { console.error("OCR potongan: posisi 10 soal tidak ditemukan."); return null; }
  const pics = await cropAnswers(image, bands);
  if (!pics) return null;
  const r = await readPics(pics);
  if (!r.ok) { console.error(r.error); return null; }
  const out = parseCrops(r.text);
  if (!out) console.error("OCR potongan: balasan tidak dapat dipahami:", r.text.slice(0, 200));
  return out;
}

/**
 * Baca scan. (1) Seluruh lembar (dipertajam) dibaca model bergambar dengan prompt OCR: identitas, soal cetak, jawaban cadangan.
 * (2) Posisi soal cetak dicari dengan OCR khusus, tiap baris jawaban dipotong TANPA teks soal lalu dibaca huruf demi huruf, kemudian kata,
 *     agar model tidak menebak dari bunyi soal. Hasil (2) dipakai bila ada; bila gagal, hasil (1). DEEPSEEK_OCR_MODE=chat mematikan (2).
 */
export async function transcribeScan(image: Buffer, mediaType: string): Promise<{ ok: true; ocr: Ocr } | { ok: false; error: string }> {
  const full = (async () => {
    const e = await enhanceScan(image, mediaType);
    const r = await ask([{ type: "image_url", image_url: { url: `data:${e.type};base64,${e.buf.toString("base64")}`, detail: "high" } }, { type: "text", text: ocrPrompt() }], 4000, process.env.DEEPSEEK_OCR_MODEL || MODEL);
    if (!r.ok) return { err: r.error, ocr: null as Ocr | null };
    const ocr = parseOcr(r.text);
    if (!ocr) console.error("OCR tidak terbaca. Balasan model:", r.text.slice(0, 500));
    return { err: `Hasil baca scan tidak dapat dipahami. Balasan model: "${r.text.replace(/\s+/g, " ").slice(0, 90) || "(kosong)"}"`, ocr };
  })();
  const crops = process.env.DEEPSEEK_OCR_MODE === "chat" ? Promise.resolve(null) : readByCrops(image, mediaType).catch((e) => { console.error("Potong jawaban gagal:", e); return null; });
  const [f, c] = await Promise.all([full, crops]);
  if (!f.ocr) return { ok: false, error: f.err };
  if (c) {
    const diff: number[] = [];
    f.ocr.jawaban = f.ocr.jawaban.map((a, i) => { if (norm(a) !== norm(c[i])) diff.push(i + 1); return c[i]; });
    console.log("OCR potongan dipakai; berbeda dari bacaan penuh pada soal:", diff.join(",") || "-");
  } else console.error("OCR potongan tidak tersedia; memakai bacaan seluruh lembar.");
  return { ok: true, ocr: f.ocr };
}

/**
 * Tahap 2: menilai jawaban (teks) terhadap isi buku; dijalankan admin setelah koreksi. `prev` = penilaian sebelumnya dengan acuan yang sama:
 * soal yang jawabannya tidak berubah dikunci agar skornya tidak berubah-ubah. `body` = teks buku penuh untuk memverifikasi kutipan model.
 */
export async function assessAnswers(level: string, title: string, keys: Key[], answers: string[], excerpts: string | null, prev?: Prev | null, body?: string | null): Promise<{ ok: true; a: Assessment; unverified: number[] } | { ok: false; error: string }> {
  const r = await ask(assessPrompt(level, title, keys, answers, excerpts, prev), 5000);
  if (!r.ok) return r;
  const a = parseAssessment(r.text, answers, prev);
  if (!a) {
    console.error("Penilaian tidak terbaca. Balasan model:", r.text.slice(0, 500));
    return { ok: false, error: `Hasil penilaian tidak dapat dipahami. Balasan model: "${r.text.replace(/\s+/g, " ").slice(0, 90) || "(kosong)"}"` };
  }
  const unverified: number[] = [];
  if (body) {
    const bn = norm(body);
    for (const b of a.butir) {
      if (b.verif !== undefined && prev?.butir[b.no - 1]?.kutipan === b.kutipan) continue; // dikunci: hasil verifikasi lama dipakai
      const opinion = ASPEK_SOAL.berpikir_kritis.includes(b.no);
      const f = b.kutipan ? quoteFound(bn, b.kutipan) : null;
      b.verif = f === true || (opinion && !b.kutipan);
      if (!b.verif) unverified.push(b.no);
    }
  }
  return { ok: true, a, unverified };
}
