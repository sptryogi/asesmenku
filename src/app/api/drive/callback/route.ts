import { NextResponse } from "next/server";
import { checkState, driveStatus, exchangeCode, saveRefreshToken } from "@/lib/gdrive";
import { origin } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Tujuan balik dari Google: tukar kode dengan refresh token baru lalu simpan di database. */
export async function GET(req: Request) {
  const o = origin(req);
  const sp = new URL(req.url).searchParams;
  const back = (r: string, m = "") => NextResponse.redirect(`${o}/?drive=${r}${m ? "&msg=" + encodeURIComponent(m.slice(0, 200)) : ""}#asesmen`);
  if (sp.get("error")) return back("batal", sp.get("error") ?? "");
  if (!(await checkState(sp.get("state") ?? ""))) return back("gagal", "Sesi otorisasi tidak valid atau kedaluwarsa. Ulangi dari tombol Hubungkan.");
  const code = sp.get("code");
  if (!code) return back("gagal", "Kode otorisasi tidak ada.");
  const r = await exchangeCode(code, `${o}/api/drive/callback`);
  if (!r.ok) return back("gagal", r.error);
  await saveRefreshToken(r.refresh, decodeURIComponent(req.headers.get("x-ak-name") ?? "admin"));
  // pastikan token baru benar-benar bisa dipakai (cocok dengan client id/secret di Vercel); bila tidak, tampilkan penyebab sebenarnya
  try { await driveStatus(); } catch (e) { return back("gagal", e instanceof Error ? e.message : "Token tersimpan tetapi tidak bisa dipakai."); }
  return back("ok");
}
