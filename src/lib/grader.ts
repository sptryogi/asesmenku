import { enhanceScan } from "./enhance";
import { assessPrompt, norm, ocrPrompt, parseAssessment, parseOcr, parseRingkasan, ringkasanFallback, ringkasanPrompt, saranGuruFallback, quoteFound, ASPEK_SOAL, type Assessment, type Key, type Ocr, type Prev } from "./assess";

const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-flash";
const ENDPOINT = `${(process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "")}/chat/completions`;

export const graderReady = () => !!process.env.DEEPSEEK_API_KEY;

type Ask = { ok: true; text: string } | { ok: false; error: string };

/** Panggilan DeepSeek generik (teks, atau teks + 1 gambar). Mode berpikir dimatikan: ia memakai jatah max_tokens sehingga JSON bisa kosong/terpotong. */
async function ask(content: unknown, max: number, model: string = MODEL, timeoutMs = 55_000): Promise<Ask> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return { ok: false, error: "DEEPSEEK_API_KEY belum diisi di Vercel (Settings → Environment Variables)." };
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: max, temperature: 0, thinking: { type: "disabled" }, messages: [{ role: "user", content }] }),
      signal: AbortSignal.timeout(timeoutMs),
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
/** Gemini (opsional, GEMINI_API_KEY): membaca gambar dengan prompt yang sama. Null bila tidak ada key atau panggilan gagal (lalu dipakai DeepSeek). */
async function askGemini(image: Buffer, mime: string, prompt: string, timeoutMs: number): Promise<string | null> {
  const gk = process.env.GEMINI_API_KEY;
  if (!gk) return null;
  try {
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const base = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
    const res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": gk },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime, data: image.toString("base64") } }, { text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4000 } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) { console.error("Gemini gagal, pakai DeepSeek:", res.status, (await res.text()).slice(0, 200)); return null; }
    const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
    // bagian "thought" (catatan berpikir model) bukan jawaban; dibuang agar JSON tidak tercampur teks penalaran
    const text = j.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("") ?? "";
    return text || null;
  } catch (e) {
    console.error("Gemini gagal, pakai DeepSeek:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Baca scan dengan prompt OCR (tidak diubah). Gambar dipertajam dulu (resolusi tetap).
 * Bila GEMINI_API_KEY diisi, Gemini yang membaca; bila Gemini gagal atau balasannya tidak dapat dipahami, DeepSeek bergambar yang membaca.
 */
export async function transcribeScan(image: Buffer, mediaType: string): Promise<{ ok: true; ocr: Ocr } | { ok: false; error: string }> {
  // Seluruh pembacaan harus selesai < 60 dtk (batas fungsi Vercel): Gemini maks 25 dtk, sisanya untuk DeepSeek.
  const t0 = Date.now();
  const e = await enhanceScan(image, mediaType);
  const g = await askGemini(e.buf, e.type, ocrPrompt(), 25_000);
  if (g) {
    const ocr = parseOcr(g);
    if (ocr) return { ok: true, ocr };
    console.error("Balasan Gemini tidak dapat dipahami, pakai DeepSeek:", g.slice(0, 200));
  }
  const r = await ask([{ type: "image_url", image_url: { url: `data:${e.type};base64,${e.buf.toString("base64")}`, detail: "high" } }, { type: "text", text: ocrPrompt() }], 4000, process.env.DEEPSEEK_OCR_MODEL || MODEL, Math.max(12_000, 50_000 - (Date.now() - t0)));
  if (!r.ok) return r;
  const ocr = parseOcr(r.text);
  if (!ocr) console.error("OCR tidak terbaca. Balasan model:", r.text.slice(0, 500));
  return ocr ? { ok: true, ocr } : { ok: false, error: `Hasil baca scan tidak dapat dipahami. Balasan model: "${r.text.replace(/\s+/g, " ").slice(0, 90) || "(kosong)"}"` };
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

/** Ringkasan hasil + saran guru. Pemetaan kalimat baku (menurut kategori nilai) dikirim ke AI sebagai acuan untuk dirangkai menjadi kalimat majemuk; bila AI gagal atau melanggar aturan (angka, >2 kalimat), dipakai kalimat pemetaan apa adanya. */
export async function makeRingkasan(nama: string, level: string, g: Assessment): Promise<{ ringkasan: string; saranGuru: string }> {
  const acuan = { ringkasan: ringkasanFallback(nama, g), saran: saranGuruFallback(nama, g) };
  const r = await ask(ringkasanPrompt(nama, level, g, acuan), 700, MODEL, 30_000).catch(() => ({ ok: false as const, error: "timeout", text: "" }));
  const ok = r.ok ? parseRingkasan(r.text) : { ringkasan: null, saran: null };
  if (!ok.ringkasan || !ok.saran) console.error("Ringkasan/saran AI sebagian tidak dipakai, pakai pemetaan:", r.ok ? r.text.slice(0, 200) : r.error);
  return { ringkasan: ok.ringkasan ?? acuan.ringkasan, saranGuru: ok.saran ?? acuan.saran };
}
