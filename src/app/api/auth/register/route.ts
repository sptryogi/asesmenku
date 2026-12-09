import { ADMIN_USER, SUPER_USER, adminPin, pinHash, safeEqual, superPin } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, guard, json, num, programOr404 } from "@/lib/http";
import { ipOf, noteFail, throttled } from "@/lib/users";

export const dynamic = "force-dynamic";

/** Admin: {type:"admin", name, pin}. Pelihat: {type:"viewer", name, user, program, pin}. Keduanya menunggu persetujuan. */
export const POST = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as { type?: string; name?: string; user?: string; program?: number; pin?: string };
  const ip = "reg|" + ipOf(req);
  if (await throttled(ip)) return fail("Terlalu banyak percobaan. Coba lagi nanti.", 429);
  const name = String(b.name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const pin = String(b.pin ?? "").trim();
  if (name.length < 2) return fail("Nama wajib diisi.");
  if (!/^\d{4,12}$/.test(pin)) return fail("PIN harus 4–12 angka.");
  const q = await db();
  await noteFail(ip); // setiap pendaftaran dihitung: maksimum ~8 per 10 menit per alamat
  const h = await pinHash(pin);
  if (b.type === "admin") {
    if (safeEqual(pin, adminPin()) || safeEqual(pin, superPin())) return fail("PIN ini tidak bisa dipakai. Pilih PIN lain.");
    const dup = (await q.query(`SELECT 1 FROM ak_users WHERE role = 'admin' AND pin_hash = $1`, [h])) as unknown[];
    if (dup.length) return fail("PIN ini sudah dipakai admin lain. Pilih PIN lain.");
    await q.query(`INSERT INTO ak_users (role, username, name, pin_hash) VALUES ('admin', $1, $2, $3)`, [ADMIN_USER, name, h]);
    return json({ ok: true, message: "Pendaftaran terkirim. Tunggu persetujuan superadmin." });
  }
  if (b.type === "viewer") {
    const user = String(b.user ?? "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(user)) return fail("User 3–30 karakter: huruf kecil, angka, titik, strip, atau garis bawah.");
    if (user === ADMIN_USER || user === SUPER_USER) return fail("User ini tidak bisa dipakai.");
    const p = await programOr404(num(b.program));
    if (!p) return fail("Pilih program yang tersedia.");
    const dup = (await q.query(`SELECT 1 FROM ak_users WHERE role = 'viewer' AND lower(username) = $1`, [user])) as unknown[];
    if (dup.length) return fail("User sudah dipakai. Pilih user lain.");
    await q.query(`INSERT INTO ak_users (role, username, name, program_id, pin_hash) VALUES ('viewer', $1, $2, $3, $4)`, [user, name, p.id, h]);
    return json({ ok: true, message: "Pendaftaran terkirim. Tunggu persetujuan admin." });
  }
  return fail("Jenis pendaftaran tidak dikenal.");
});
