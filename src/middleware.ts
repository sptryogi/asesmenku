import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, roleOf } from "@/lib/auth";

// Tanpa kata sandi. Setiap pengguna memilih peran dulu (cookie). Pelihat hanya boleh membaca (GET); semua perubahan data ditolak di server.
export async function middleware(req: NextRequest) {
  const p = req.nextUrl.pathname;
  if (!p.startsWith("/api/") || p === "/api/role" || p === "/api/asesmen/worker") return NextResponse.next();
  const role = await roleOf(req.cookies.get(COOKIE)?.value);
  if (!role) return NextResponse.json({ ok: false, error: "Pilih peran terlebih dahulu." }, { status: 401 });
  if (role === "viewer" && req.method !== "GET" && req.method !== "HEAD") return NextResponse.json({ ok: false, error: "Peran Pelihat hanya dapat melihat dan mengunduh." }, { status: 403 });
  return NextResponse.next();
}

export const config = { matcher: ["/api/:path*"] };
