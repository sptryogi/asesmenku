import { COOKIE, SESSION_TTL, signSession } from "@/lib/auth";
import { fail, guard, json } from "@/lib/http";
import { clearFail, ipOf, login, noteFail, throttled } from "@/lib/users";

export const dynamic = "force-dynamic";

/** {user, pin} -> cookie sesi. */
export const POST = guard(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as { user?: string; pin?: string };
  const ip = "login|" + ipOf(req);
  const wait = await throttled(ip);
  if (wait) return fail(`Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(wait / 60)} menit.`, 429);
  const r = await login(String(b.user ?? ""), String(b.pin ?? ""));
  if (!r.ok) {
    await noteFail(ip);
    await new Promise((x) => setTimeout(x, 500));
    return fail(r.error, 401);
  }
  await clearFail(ip);
  const res = json({ ok: true, role: r.s.role, name: r.s.name, prog: r.s.prog });
  res.headers.append("set-cookie", `${COOKIE}=${await signSession(r.s)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL}`);
  return res;
});
