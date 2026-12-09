import { COOKIE, readSession } from "@/lib/auth";
import { stillValid } from "@/lib/users";

export const dynamic = "force-dynamic";
const cookieOf = (req: Request) => req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);

export async function GET(req: Request) {
  const s = await readSession(cookieOf(req));
  if (!s || !(await stillValid(s.uid).catch(() => true))) return Response.json({ ok: true, user: null });
  return Response.json({ ok: true, user: { role: s.role, name: s.name, prog: s.prog } });
}
