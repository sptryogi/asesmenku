import { db } from "@/lib/db";
import { fail, guard, json, num } from "@/lib/http";
import { forgetUser, type UserRow } from "@/lib/users";

export const dynamic = "force-dynamic";

const who = (req: Request) => ({ role: req.headers.get("x-ak-role"), name: decodeURIComponent(req.headers.get("x-ak-name") ?? "") });
const SEL = `SELECT u.id, u.role, u.username, u.name, u.program_id, p.name AS program_name, u.status, u.created_at::text AS created_at, u.decided_by
  FROM ak_users u LEFT JOIN ak_programs p ON p.id = u.program_id`;

/** Superadmin melihat semua pendaftar; admin hanya pelihat. */
export const GET = guard(async (req: Request) => {
  const w = who(req);
  const q = await db();
  const rows = (await q.query(`${SEL} ${w.role === "superadmin" ? "" : "WHERE u.role = 'viewer'"} ORDER BY (u.status = 'pending') DESC, u.id DESC`)) as UserRow[];
  return json({ ok: true, users: rows });
});

/** {id, action:"approve"|"reject"} */
export const PATCH = guard(async (req: Request) => {
  const w = who(req);
  const b = (await req.json().catch(() => ({}))) as { id?: number; action?: string };
  const q = await db();
  const u = ((await q.query(`SELECT id, role FROM ak_users WHERE id = $1`, [num(b.id)])) as { id: number; role: string }[])[0];
  if (!u) return fail("Pengguna tidak ditemukan.", 404);
  if (u.role === "admin" && w.role !== "superadmin") return fail("Hanya superadmin yang boleh mengelola admin.", 403);
  const st = b.action === "approve" ? "approved" : b.action === "reject" ? "rejected" : null;
  if (!st) return fail("Aksi tidak dikenal.");
  await q.query(`UPDATE ak_users SET status = $2, decided_by = $3 WHERE id = $1`, [u.id, st, w.name]);
  forgetUser(u.id);
  return json({ ok: true });
});

export const DELETE = guard(async (req: Request) => {
  const w = who(req);
  const q = await db();
  const id = num(new URL(req.url).searchParams.get("id"));
  const u = ((await q.query(`SELECT id, role FROM ak_users WHERE id = $1`, [id])) as { id: number; role: string }[])[0];
  if (!u) return fail("Pengguna tidak ditemukan.", 404);
  if (u.role === "admin" && w.role !== "superadmin") return fail("Hanya superadmin yang boleh menghapus admin.", 403);
  await q.query(`DELETE FROM ak_users WHERE id = $1`, [u.id]);
  forgetUser(u.id);
  return json({ ok: true });
});
