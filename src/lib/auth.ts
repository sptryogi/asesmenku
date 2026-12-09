// Login: Admin Inti (user "admin"), Superadmin (user "superadmin"), admin terdaftar (user "admin" + PIN sendiri), dan pelihat (user + PIN, terbatas pada 1 program).
// Sesi = cookie bertanda tangan HMAC (Web Crypto: jalan di middleware/edge dan Node). Isi sesi: peran, id pengguna, nama, program (pelihat), kedaluwarsa.
export const COOKIE = "ak_session";
export type Role = "operator" | "viewer" | "superadmin"; // operator = admin (pemroses)
export type Session = { role: Role; uid: number; name: string; prog: number | null; exp: number };

export const ADMIN_USER = "admin";
export const SUPER_USER = "superadmin";
export const CORE_NAME = "Admin Inti";
/** PIN bawaan sesuai permintaan; ganti lewat env ADMIN_PIN / SUPERADMIN_PIN di Vercel. */
export const adminPin = () => process.env.ADMIN_PIN || "123";
export const superPin = () => process.env.SUPERADMIN_PIN || "53281";
const secret = () => process.env.SESSION_SECRET || `asesmenku:${adminPin()}:${superPin()}`;
export const SESSION_TTL = 60 * 60 * 24 * 14; // 14 hari

const enc = new TextEncoder();
export async function hmac(msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const pinHash = (pin: string) => hmac("pin:" + pin);

const b64 = (s: string) => btoa(String.fromCharCode(...enc.encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

export async function signSession(s: Omit<Session, "exp">): Promise<string> {
  const body = b64(JSON.stringify({ ...s, exp: Math.floor(Date.now() / 1000) + SESSION_TTL }));
  return `${body}.${await hmac("sess:" + body)}`;
}
export async function readSession(cookie: string | undefined): Promise<Session | null> {
  if (!cookie) return null;
  const [body, sig] = cookie.split(".");
  if (!body || !sig || !safeEqual(sig, await hmac("sess:" + body))) return null;
  try {
    const s = JSON.parse(unb64(body)) as Session;
    return s.exp > Date.now() / 1000 && ["operator", "viewer", "superadmin"].includes(s.role) ? s : null;
  } catch {
    return null;
  }
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
