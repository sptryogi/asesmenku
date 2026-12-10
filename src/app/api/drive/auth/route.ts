import { NextResponse } from "next/server";
import { authUrl, driveOn, makeState } from "@/lib/gdrive";
import { origin } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Admin membuka ini untuk memberi izin Google Drive (menggantikan refresh token lama). */
export async function GET(req: Request) {
  if (!driveOn()) return NextResponse.json({ ok: false, error: "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, dan GDRIVE_SEKOLAH_ID belum diisi di Vercel." }, { status: 400 });
  return NextResponse.redirect(authUrl(`${origin(req)}/api/drive/callback`, await makeState()));
}
