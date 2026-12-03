import { getProgram } from "./store";

export const json = (body: object, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export const fail = (error: string, status = 400, details?: string[]) => json({ ok: false, error, ...(details ? { details } : {}) }, status);

/** Bungkus handler: kesalahan tak terduga (mis. database tidak terhubung) jadi pesan jelas, bukan halaman error. */
export function guard<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A): Promise<Response> => {
    try {
      return await fn(...a);
    } catch (e) {
      console.error("API error:", e);
      const msg = e instanceof Error ? e.message : "Kesalahan tak dikenal.";
      return fail(/DATABASE_URL/.test(msg) ? msg : `Terjadi kesalahan di server: ${msg.slice(0, 200)}`, 500);
    }
  };
}

export const num = (v: unknown) => {
  if (v === null || v === undefined || v === "") return NaN;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

export async function programOr404(id: unknown) {
  const n = num(id);
  if (!Number.isInteger(n)) return null;
  return getProgram(n);
}

export const mediaType = (b: Buffer): string | null => {
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
};
