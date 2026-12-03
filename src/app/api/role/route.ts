import { COOKIE, operatorCookie, pinRequired, roleOf, safeEqual } from "@/lib/auth";

export const dynamic = "force-dynamic";

const cookie = (v: string, age: number) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const cookieOf = (req: Request) => req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);

/** Peran saat ini + apakah pemroses meminta PIN. */
export async function GET(req: Request) {
  return Response.json({ role: await roleOf(cookieOf(req)), pin: pinRequired() });
}

/** Pilih peran: {role:"viewer"} atau {role:"operator", pin?}. {role:null} = keluar / ganti peran. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { role?: string | null; pin?: string };
  const res = (role: string | null, v: string, age: number) => {
    const r = Response.json({ ok: true, role });
    r.headers.append("set-cookie", cookie(v, age));
    return r;
  };
  if (!b.role) return res(null, "", 0);
  if (b.role === "viewer") return res("viewer", "viewer", 60 * 60 * 24 * 90);
  if (b.role === "operator") {
    const need = process.env.OPERATOR_PIN;
    if (need && !(b.pin && safeEqual(String(b.pin), need))) {
      await new Promise((r) => setTimeout(r, 600));
      return Response.json({ ok: false, error: "PIN salah." }, { status: 401 });
    }
    return res("operator", await operatorCookie(), 60 * 60 * 24 * 90);
  }
  return Response.json({ ok: false, error: "Peran tidak dikenal." }, { status: 400 });
}
