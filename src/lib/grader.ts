import { assessPrompt, ocrPrompt, parseAssessment, parseOcr, type Assessment, type Key, type Ocr } from "./assess";

const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-flash";
const ENDPOINT = `${(process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "")}/chat/completions`;

export const graderReady = () => !!process.env.DEEPSEEK_API_KEY;

type Ask = { ok: true; text: string } | { ok: false; error: string };

/** Panggilan DeepSeek generik (teks, atau teks + 1 gambar). Mode berpikir dimatikan: ia memakai jatah max_tokens sehingga JSON bisa kosong/terpotong. */
async function ask(content: unknown, max: number): Promise<Ask> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return { ok: false, error: "DEEPSEEK_API_KEY belum diisi di Vercel (Settings → Environment Variables)." };
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: max, temperature: 0, thinking: { type: "disabled" }, messages: [{ role: "user", content }] }),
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
export async function transcribeScan(image: Buffer, mediaType: string): Promise<{ ok: true; ocr: Ocr } | { ok: false; error: string }> {
  const r = await ask([{ type: "image_url", image_url: { url: `data:${mediaType};base64,${image.toString("base64")}`, detail: "high" } }, { type: "text", text: ocrPrompt() }], 4000);
  if (!r.ok) return r;
  const ocr = parseOcr(r.text);
  if (!ocr) console.error("OCR tidak terbaca. Balasan model:", r.text.slice(0, 500));
  return ocr ? { ok: true, ocr } : { ok: false, error: `Hasil baca scan tidak dapat dipahami. Balasan model: "${r.text.replace(/\s+/g, " ").slice(0, 90) || "(kosong)"}"` };
}

/** Tahap 2: menilai jawaban (teks) terhadap isi buku. Murah; dipakai ulang saat jawaban diedit. */
export async function assessAnswers(level: string, title: string, keys: Key[], answers: string[], excerpts: string | null): Promise<{ ok: true; a: Assessment } | { ok: false; error: string }> {
  const r = await ask(assessPrompt(level, title, keys, answers, excerpts), 4000);
  if (!r.ok) return r;
  const a = parseAssessment(r.text, answers);
  if (!a) console.error("Penilaian tidak terbaca. Balasan model:", r.text.slice(0, 500));
  return a ? { ok: true, a } : { ok: false, error: `Hasil penilaian tidak dapat dipahami. Balasan model: "${r.text.replace(/\s+/g, " ").slice(0, 90) || "(kosong)"}"` };
}
