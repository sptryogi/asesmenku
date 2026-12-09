import { ADMIN_USER, CORE_NAME, SUPER_USER, adminPin, pinHash, safeEqual, superPin, type Session } from "./auth";
import { db } from "./db";

export type UserRow = { id: number; role: "admin" | "viewer"; username: string; name: string; program_id: number | null; program_name: string | null; status: "pending" | "approved" | "rejected"; created_at: string; decided_by: string | null };

/** Batas percobaan masuk/daftar per alamat IP: 8 kali gagal dalam 10 menit -> ditahan 10 menit. */
export async function throttled(key: string): Promise<number> {
  const q = await db();
  const r = (await q.query(`SELECT until FROM ak_login_fail WHERE ip = $1 AND until > now()`, [key])) as { until: string }[];
  return r[0] ? Math.ceil((new Date(r[0].until).getTime() - Date.now()) / 1000) : 0;
}
export async function noteFail(key: string): Promise<void> {
  const q = await db();
  await q.query(
    `INSERT INTO ak_login_fail (ip, n, first_at) VALUES ($1, 1, now())
     ON CONFLICT (ip) DO UPDATE SET
       n = CASE WHEN ak_login_fail.first_at < now() - interval '10 minutes' THEN 1 ELSE ak_login_fail.n + 1 END,
       first_at = CASE WHEN ak_login_fail.first_at < now() - interval '10 minutes' THEN now() ELSE ak_login_fail.first_at END,
       until = CASE WHEN ak_login_fail.first_at >= now() - interval '10 minutes' AND ak_login_fail.n + 1 >= 8 THEN now() + interval '10 minutes' ELSE NULL END`,
    [key],
  );
}
export async function clearFail(key: string): Promise<void> {
  const q = await db();
  await q.query(`DELETE FROM ak_login_fail WHERE ip = $1`, [key]);
}
export const ipOf = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";

export type LoginResult = { ok: true; s: Omit<Session, "exp"> } | { ok: false; error: string };

export async function login(user: string, pin: string): Promise<LoginResult> {
  const u = user.trim().toLowerCase();
  const bad: LoginResult = { ok: false, error: "User atau PIN salah." };
  if (!u || !pin) return bad;
  if (u === SUPER_USER) return safeEqual(pin, superPin()) ? { ok: true, s: { role: "superadmin", uid: -1, name: "Superadmin", prog: null } } : bad;
  const q = await db();
  if (u === ADMIN_USER) {
    if (safeEqual(pin, adminPin())) return { ok: true, s: { role: "operator", uid: 0, name: CORE_NAME, prog: null } };
    const r = (await q.query(`SELECT id, name, status FROM ak_users WHERE role = 'admin' AND pin_hash = $1`, [await pinHash(pin)])) as { id: number; name: string; status: string }[];
    const x = r[0];
    if (!x) return bad;
    if (x.status === "pending") return { ok: false, error: "Pendaftaran Anda masih menunggu persetujuan superadmin." };
    if (x.status === "rejected") return { ok: false, error: "Pendaftaran Anda ditolak." };
    return { ok: true, s: { role: "operator", uid: x.id, name: x.name, prog: null } };
  }
  const r = (await q.query(`SELECT id, name, status, program_id FROM ak_users WHERE role = 'viewer' AND lower(username) = $1 AND pin_hash = $2`, [u, await pinHash(pin)])) as { id: number; name: string; status: string; program_id: number }[];
  const x = r[0];
  if (!x) return bad;
  if (x.status === "pending") return { ok: false, error: "Pendaftaran Anda masih menunggu persetujuan admin." };
  if (x.status === "rejected") return { ok: false, error: "Pendaftaran Anda ditolak." };
  return { ok: true, s: { role: "viewer", uid: x.id, name: x.name, prog: x.program_id } };
}

/** Sesi masih berlaku bila akunnya tidak dihapus/ditolak (dicek di DB, di-cache 20 detik per instance). */
const alive = new Map<number, { ok: boolean; at: number }>();
export async function stillValid(uid: number): Promise<boolean> {
  if (uid <= 0) return true;
  const c = alive.get(uid);
  if (c && Date.now() - c.at < 20_000) return c.ok;
  const q = await db();
  const r = (await q.query(`SELECT 1 FROM ak_users WHERE id = $1 AND status = 'approved'`, [uid])) as unknown[];
  alive.set(uid, { ok: r.length > 0, at: Date.now() });
  return r.length > 0;
}
export const forgetUser = (uid: number) => alive.delete(uid);
