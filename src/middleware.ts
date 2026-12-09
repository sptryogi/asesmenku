import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, readSession } from "@/lib/auth";

const PUBLIC = ["/api/auth/login", "/api/auth/register", "/api/auth/programs", "/api/auth/me", "/api/auth/logout", "/api/asesmen/worker"];
// yang boleh dibaca pelihat (GET), dan semuanya dibatasi pada program miliknya
const VIEWER_GET = ["/api/programs", "/api/weeks", "/api/rekap", "/api/asesmen/sheets", "/api/asesmen/queue", "/api/download"];

export async function middleware(req: NextRequest) {
  const p = req.nextUrl.pathname;
  if (!p.startsWith("/api/") || PUBLIC.includes(p)) return NextResponse.next();
  const s = await readSession(req.cookies.get(COOKIE)?.value);
  if (!s) return NextResponse.json({ ok: false, error: "Silakan masuk terlebih dahulu." }, { status: 401 });
  const deny = (m: string) => NextResponse.json({ ok: false, error: m }, { status: 403 });
  const read = req.method === "GET" || req.method === "HEAD";
  if (s.role === "superadmin" && !p.startsWith("/api/users")) return deny("Superadmin hanya mengelola pengguna.");
  if (s.role === "operator" && p.startsWith("/api/users") && !read && req.method !== "PATCH" && req.method !== "DELETE") return deny("Tidak diizinkan.");
  if (s.role === "viewer") {
    if (!read) return deny("Pelihat hanya dapat melihat dan mengunduh.");
    if (!VIEWER_GET.some((x) => p === x || p.startsWith(x + "/"))) return deny("Tidak diizinkan untuk pelihat.");
    const pr = req.nextUrl.searchParams.get("program");
    if (p !== "/api/programs" && String(s.prog) !== pr) return deny("Anda hanya dapat melihat program yang dipilih saat mendaftar.");
  }
  // Header identitas hanya diisi di sini (nilai kiriman klien selalu ditimpa).
  const h = new Headers(req.headers);
  h.set("x-ak-role", s.role); h.set("x-ak-uid", String(s.uid)); h.set("x-ak-name", encodeURIComponent(s.name)); h.set("x-ak-prog", s.prog === null ? "" : String(s.prog));
  return NextResponse.next({ request: { headers: h } });
}

export const config = { matcher: ["/api/:path*"] };
