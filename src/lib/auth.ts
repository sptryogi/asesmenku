// Peran pengguna (tanpa kata sandi): "pemroses" (akses penuh) dan "pelihat" (hanya melihat & mengunduh).
// Cookie pelihat = "viewer". Cookie pemroses = "operator.<hmac>"; bila OPERATOR_PIN diisi, memilih peran pemroses meminta PIN itu.
// Memakai Web Crypto (jalan di middleware/edge dan Node).
export const COOKIE = "ak_role";
export type Role = "operator" | "viewer";

export const pinRequired = () => !!process.env.OPERATOR_PIN;

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Cookie pemroses; berubah bila PIN/rahasia diganti, sehingga sesi lama otomatis tidak berlaku. */
export async function operatorCookie(): Promise<string> {
  return "operator." + (await hmac(process.env.SESSION_SECRET || process.env.OPERATOR_PIN || "asesmenku", `asesmenku-operator:${process.env.OPERATOR_PIN ?? ""}`));
}

export async function roleOf(cookie: string | undefined): Promise<Role | null> {
  if (cookie === "viewer") return "viewer";
  if (cookie && safeEqual(cookie, await operatorCookie())) return "operator";
  return null;
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
