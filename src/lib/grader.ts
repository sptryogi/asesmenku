import { assessPrompt, norm, ocrPrompt, ocrSpellPrompt, parseSpell, parseAssessment, parseOcr, quoteFound, ASPEK_SOAL, type Assessment, type Key, type Ocr, type Prev } from "./assess";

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
  const img = { type: "image_url", image_url: { url: `data:${mediaType};base64,${image.toString("base64")}`, detail: "high" } };
  // Dua pembacaan terpisah: (A) lembar lengkap, (B) jawaban saja dieja huruf per huruf. B dipakai sebagai jawaban karena tidak mudah "membetulkan" kata;
  // bila A dan B berbeda pada suatu soal, soal itu ditandai agar admin memeriksanya.
  const [r, sp] = await Promise.all([ask([img, { type: "text", text: ocrPrompt() }], 4000), ask([img, { type: "text", text: ocrSpellPrompt() }], 3000)]);
  if (!r.ok) return r;
  const ocr = parseOcr(r.text);
  if (!ocr) {
    console.error("OCR tidak terbaca. Balasan model:", r.text.slice(0, 500));
    return { ok: false, error: `Hasil baca scan tidak dapat dipahami. Balasan model: "${r.text.replace(/\s+/g, " ").slice(0, 90) || "(kosong)"}"` };
  }
  const spelled = sp.ok ? parseSpell(sp.text) : null;
  if (spelled) {
    const diff: number[] = [];
    ocr.jawaban = ocr.jawaban.map((a, i) => {
      const b = spelled[i];
      if (norm(a) !== norm(b)) diff.push(i + 1);
      return b || a;
    });
    if (diff.length) {
      ocr.perluCek = true;
      ocr.alasan = `${ocr.alasan ? ocr.alasan + " " : ""}Dua kali pembacaan berbeda pada soal ${diff.join(", ")}; periksa jawaban itu pada lembar asli.`.slice(0, 300);
    }
  }
  return { ok: true, ocr };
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
