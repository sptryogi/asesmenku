import { COOKIE } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function POST() {
  const r = Response.json({ ok: true });
  r.headers.append("set-cookie", `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  return r;
}
