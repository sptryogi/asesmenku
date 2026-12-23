// Google Drive (REST v3) lewat OAuth refresh token milik pemilik Drive: file tercatat milik akun itu (tanpa masalah kuota akun layanan).
// Struktur: {SEKOLAH}/{Program}/Asesmen/Minggu N/{Folder Asli|Hasil Penilaian}/{Level}/... dan {SEKOLAH}/{Program}/Asesmen/REKAP.
// Semua penulisan memakai nama berkas yang tetap, sehingga nilai ulang / perubahan hanya menimpa berkas yang sama.
import { after } from "next/server";
import { buildDocx, buildPdf, FILE_NAMES, safe, toDocInput, toReadInput } from "./docs";
import { scanOf, type SheetFull } from "./store";
import { db } from "./db";
import { hmac, safeEqual } from "./auth";

/** Terkonfigurasi (client id/secret + folder SEKOLAH). Refresh token diambil dari database (hasil otorisasi di aplikasi) atau env GOOGLE_REFRESH_TOKEN. */
export const driveOn = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GDRIVE_SEKOLAH_ID);
const TOKEN_URL = () => (process.env.GDRIVE_TEST_BASE ? `${ROOT}/token` : "https://oauth2.googleapis.com/token");

const tidy = (v: string | null | undefined) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim() || null;
const cid = () => tidy(process.env.GOOGLE_CLIENT_ID) ?? "";
const csec = () => tidy(process.env.GOOGLE_CLIENT_SECRET) ?? "";
type Cand = { src: "database" | "env"; v: string };
let rt: { v: Cand[]; exp: number } | null = null;
let dbErr = "";
let driveTbl = false;
/** Tabel khusus token Drive (terpisah dari ak_settings yang dipakai antrean dengan kolom berbeda). */
async function ensureDriveTable(): Promise<void> {
  if (driveTbl) return;
  await (await db()).query(`CREATE TABLE IF NOT EXISTS ak_drive (key text PRIMARY KEY, val text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), updated_by text)`);
  driveTbl = true;
}
/** Calon refresh token: hasil otorisasi di aplikasi (database) dan env GOOGLE_REFRESH_TOKEN. Keduanya dicoba bergantian. */
async function refreshTokens(): Promise<Cand[]> {
  if (rt && rt.exp > Date.now()) return rt.v;
  const out: Cand[] = [];
  try {
    await ensureDriveTable();
    const r = (await (await db()).query(`SELECT val FROM ak_drive WHERE key = 'refresh_token'`)) as { val: string }[];
    const v = tidy(r[0]?.val);
    if (v) out.push({ src: "database", v });
  } catch (e) { dbErr = e instanceof Error ? e.message : String(e); }
  const e = tidy(process.env.GOOGLE_REFRESH_TOKEN);
  if (e && !out.some((x) => x.v === e)) out.push({ src: "env", v: e });
  rt = { v: out, exp: Date.now() + 20_000 };
  return out;
}
/** Simpan refresh token hasil otorisasi di aplikasi (menggantikan env). */
export async function saveRefreshToken(token: string, by: string): Promise<void> {
  await ensureDriveTable();
  await (await db()).query(`INSERT INTO ak_drive (key, val, updated_by) VALUES ('refresh_token', $1, $2) ON CONFLICT (key) DO UPDATE SET val = $1, updated_by = $2, updated_at = now()`, [token, by]);
  rt = null; tok = null; stat = null;
}
let stat: { v: { ok: boolean; error?: string }; exp: number } | null = null;
/** Apakah Drive benar-benar bisa dipakai sekarang (token valid)? Hasil di-cache singkat. */
export async function driveStatus(): Promise<{ ok: boolean; error?: string }> {
  if (!driveOn()) return { ok: false, error: "Google Drive belum dikonfigurasi." };
  if (stat && stat.exp > Date.now()) return stat.v;
  let v: { ok: boolean; error?: string };
  try { await token(); v = { ok: true }; } catch (e) { v = { ok: false, error: e instanceof Error ? e.message : String(e) }; }
  stat = { v, exp: Date.now() + (v.ok ? 60_000 : 15_000) };
  return v;
}

// ---- otorisasi OAuth dari dalam aplikasi ----
const stateSig = (ts: string) => hmac("drvstate:" + ts);
export async function makeState(): Promise<string> { const ts = String(Date.now()); return `${ts}.${await stateSig(ts)}`; }
export async function checkState(st: string): Promise<boolean> {
  const [ts, sig] = st.split(".");
  if (!ts || !sig || Date.now() - Number(ts) > 15 * 60_000 || Number(ts) > Date.now() + 60_000) return false;
  return safeEqual(sig, await stateSig(ts));
}
export function authUrl(redirect: string, state: string): string {
  const q = new URLSearchParams({ client_id: cid(), redirect_uri: redirect, response_type: "code", scope: "https://www.googleapis.com/auth/drive", access_type: "offline", prompt: "consent", include_granted_scopes: "true", state });
  return `${process.env.GDRIVE_TEST_BASE ? ROOT + "/auth" : "https://accounts.google.com/o/oauth2/v2/auth"}?${q}`;
}
export async function exchangeCode(code: string, redirect: string): Promise<{ ok: true; refresh: string } | { ok: false; error: string }> {
  const r = await fetch(TOKEN_URL(), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: cid(), client_secret: csec(), redirect_uri: redirect, grant_type: "authorization_code" }) });
  const j = (await r.json().catch(() => ({}))) as { refresh_token?: string; error?: string; error_description?: string };
  if (!r.ok || !j.refresh_token) return { ok: false, error: j.refresh_token === undefined && r.ok ? "Google tidak mengirim refresh token. Cabut akses aplikasi di akun Google lalu coba lagi." : `${j.error ?? r.status}: ${j.error_description ?? ""}` };
  return { ok: true, refresh: j.refresh_token };
}
export const DRIVE_BASE = "DR/Literasibaca/SEKOLAH";
// (alamat dapat diganti lewat env hanya untuk pengujian dengan Drive tiruan)
const ROOT = process.env.GDRIVE_TEST_BASE ?? "https://www.googleapis.com";
const API = `${ROOT}/drive/v3`;
const UP = `${ROOT}/upload/drive/v3`;
const FOLDER = "application/vnd.google-apps.folder";
const clean = (s: string) => s.replace(/[\\/]+/g, "-").trim() || "x";

let tok: { v: string; exp: number } | null = null;
async function token(): Promise<string> {
  if (tok && tok.exp > Date.now() + 60_000) return tok.v;
  const cands = await refreshTokens();
  if (!cands.length) throw new Error("Google Drive belum diotorisasi. Admin: klik \"Hubungkan Google Drive\" di tab Asesmen.");
  const errs: string[] = [];
  for (const c of cands) {
    const r = await fetch(TOKEN_URL(), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cid(), client_secret: csec(), refresh_token: c.v, grant_type: "refresh_token" }),
    });
    const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (r.ok && j.access_token) {
      tok = { v: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
      return tok.v;
    }
    errs.push(`token ${c.src}: ${j.error ?? r.status}`);
  }
  const hint = errs.some((x) => x.includes("unauthorized_client") || x.includes("invalid_client")) ? " Penyebab umum: token dibuat dengan Client ID berbeda dari GOOGLE_CLIENT_ID/SECRET di Vercel, atau Client ID/Secret salah/ada spasi. Klik Hubungkan Google Drive (memakai client yang sama)." : errs.some((x) => x.includes("invalid_grant")) ? " Token kedaluwarsa/dicabut; klik Hubungkan Google Drive." : "";
  throw new Error(`Token Google gagal (${errs.join("; ")}${dbErr ? `; database: ${dbErr.slice(0, 120)}` : ""}).${hint}`);
}
async function g(url: string, init: RequestInit = {}): Promise<Response> {
  let last: Response | null = null;
  for (let n = 0; n < 4; n++) {
    const r = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${await token()}` } });
    if (r.status !== 429 && r.status < 500) {
      if (r.status === 401) tok = null;
      return r;
    }
    last = r;
    await new Promise((res) => setTimeout(res, 600 * (n + 1)));
  }
  return last!;
}
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
type DF = { id: string; name: string; mimeType: string; size?: string; parents?: string[]; webViewLink?: string };
const FL = "supportsAllDrives=true&includeItemsFromAllDrives=true";

async function child(parent: string, name: string, folder: boolean): Promise<DF | null> {
  const q = `'${parent}' in parents and name='${esc(name)}' and trashed=false and mimeType${folder ? "=" : "!="}'${FOLDER}'`;
  const r = await g(`${API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,webViewLink)&pageSize=5&${FL}`);
  if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return ((await r.json()) as { files: DF[] }).files[0] ?? null;
}

const inflight = new Map<string, Promise<string>>();
/** Folder (dibuat bila belum ada) di bawah folder SEKOLAH. Panggilan paralel untuk jalur yang sama digabung agar tidak terbentuk folder ganda. */
export function ensureFolder(path: string[]): Promise<string> {
  const key = path.join("/");
  let p = inflight.get(key);
  if (!p) {
    p = (async () => {
      const parent = path.length > 1 ? await ensureFolder(path.slice(0, -1)) : process.env.GDRIVE_SEKOLAH_ID!;
      const name = clean(path[path.length - 1]);
      const f = await child(parent, name, true);
      if (f) return f.id;
      const r = await g(`${API}/files?fields=id&${FL}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }) });
      if (!r.ok) throw new Error(`Buat folder gagal: ${(await r.text()).slice(0, 200)}`);
      const id = ((await r.json()) as { id: string }).id;
      // jika instance lain membuat folder yang sama bersamaan, pakai yang tertua agar semua sepakat pada satu folder
      try {
        const q = `'${parent}' in parents and name='${esc(name)}' and trashed=false and mimeType='${FOLDER}'`;
        const l = await g(`${API}/files?q=${encodeURIComponent(q)}&orderBy=createdTime&fields=files(id)&pageSize=5&${FL}`);
        const first = l.ok ? ((await l.json()) as { files: { id: string }[] }).files[0]?.id : undefined;
        if (first && first !== id) { await g(`${API}/files/${id}?${FL}`, { method: "DELETE" }).catch(() => {}); return first; }
      } catch { /* abaikan */ }
      return id;
    })();
    inflight.set(key, p);
    // cache singkat: hanya untuk menggabungkan panggilan paralel; folder yang dihapus/diganti di Drive terdeteksi lagi setelah 30 detik
    p.then(() => setTimeout(() => inflight.delete(key), 30_000), () => inflight.delete(key));
  }
  return p;
}

/** Simpan berkas; bila nama yang sama sudah ada di folder itu, isinya diperbarui (bukan dobel). */
export async function putFile(folderId: string, name: string, data: Uint8Array | Buffer, mime: string): Promise<void> {
  const ex = await child(folderId, name, false);
  if (ex) {
    const r = await g(`${UP}/files/${ex.id}?uploadType=media&${FL}`, { method: "PATCH", headers: { "content-type": mime }, body: new Uint8Array(data) });
    if (!r.ok) throw new Error(`Perbarui ${name} gagal: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  const b = "ak" + Math.random().toString(36).slice(2);
  const head = Buffer.from(`--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folderId] })}\r\n--${b}\r\ncontent-type: ${mime}\r\n\r\n`);
  const body = Buffer.concat([head, Buffer.from(data), Buffer.from(`\r\n--${b}--`)]);
  const r = await g(`${UP}/files?uploadType=multipart&${FL}`, { method: "POST", headers: { "content-type": `multipart/related; boundary=${b}` }, body });
  if (!r.ok) throw new Error(`Unggah ${name} gagal: ${(await r.text()).slice(0, 200)}`);
}

const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const weekPath = (program: string, week: number) => [clean(program), "Asesmen", `Minggu ${week}`];

/** Dorong satu lembar: scan ke "Folder Asli", dan (bila sudah dinilai) 4 docx + PDF lengkap ke "Hasil Penilaian". */
export async function syncSheet(program: string, s: SheetFull): Promise<void> {
  if (!driveOn()) return;
  const nm = safe(s.name), base = weekPath(program, s.week);
  const sc = await scanOf(s.program_id, s.id);
  const jobs: Promise<void>[] = [];
  if (sc) jobs.push(ensureFolder([...base, "Folder Asli", s.level]).then((f) => putFile(f, `${nm}.${EXT[sc.type] ?? "jpg"}`, Buffer.from(sc.b64, "base64"), sc.type)));
  const di = toDocInput(s);
  const rd = di ?? toReadInput(s);
  if (rd) {
    // Baru dibaca: hanya transkrip OCR + jawaban editable. Penilaian, evaluasi, dan PDF lengkap muncul setelah admin menekan Nilai.
    jobs.push((async () => {
      const f = await ensureFolder([...base, "Hasil Penilaian", s.level, nm]);
      for (const n of (di ? [1, 2, 3, 4] : [1, 2]) as (1 | 2 | 3 | 4)[]) await putFile(f, FILE_NAMES[n - 1], await buildDocx(rd, n), MIME_DOCX);
      if (di) await putFile(f, `${nm}.pdf`, await buildPdf(di, sc ? { bytes: new Uint8Array(Buffer.from(sc.b64, "base64")), type: sc.type } : null), "application/pdf");
    })());
  }
  const rs = await Promise.allSettled(jobs);
  const bad = rs.find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
  if (bad) throw bad.reason;
}

export async function putRekap(program: string, filename: string, data: Uint8Array | Buffer, mime: string): Promise<void> {
  if (!driveOn()) return;
  await putFile(await ensureFolder([clean(program), "Asesmen", "REKAP"]), filename, data, mime);
}

/** Folder tempat file scan yang harus diunggah: {Program}/Minggu N/{Level}. */
export const scanFolderPath = (program: string, week: number, level: string) => [clean(program), `Minggu ${week}`, level];
export async function listScans(program: string, week: number, level: string) {
  const id = await ensureFolder(scanFolderPath(program, week, level));
  const q = `'${id}' in parents and trashed=false and mimeType!='${FOLDER}' and (mimeType='application/pdf' or mimeType contains 'image/')`;
  const r = await g(`${API}/files?q=${encodeURIComponent(q)}&orderBy=name&pageSize=200&fields=files(id,name,mimeType,size)&${FL}`);
  if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const folder = await g(`${API}/files/${id}?fields=webViewLink&${FL}`).then((x) => x.json()).catch(() => ({})) as { webViewLink?: string };
  return { folderId: id, folderUrl: folder.webViewLink ?? `https://drive.google.com/drive/folders/${id}`, files: ((await r.json()) as { files: DF[] }).files };
}
const SHEET = "application/vnd.google-apps.spreadsheet";
/** Excel murid: SEKOLAH/{Program}/Admin (xlsx, atau Google Sheets yang diekspor ke xlsx). */
export async function listAdmin(program: string) {
  const id = await ensureFolder([clean(program), "Admin"]);
  const q = `'${id}' in parents and trashed=false and (mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' or mimeType='${SHEET}')`;
  const r = await g(`${API}/files?q=${encodeURIComponent(q)}&orderBy=name&pageSize=100&fields=files(id,name,mimeType,size)&${FL}`);
  if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const folder = await g(`${API}/files/${id}?fields=webViewLink&${FL}`).then((x) => x.json()).catch(() => ({})) as { webViewLink?: string };
  return { folderId: id, folderUrl: folder.webViewLink ?? `https://drive.google.com/drive/folders/${id}`, files: ((await r.json()) as { files: DF[] }).files };
}
/** Unduh isi satu file, hanya bila memang berada di folder yang dimaksud (mencegah membaca file Drive lain). */
export async function openScan(folderId: string, fileId: string): Promise<Response | null> {
  const m = await g(`${API}/files/${encodeURIComponent(fileId)}?fields=parents,mimeType&${FL}`);
  const meta = m.ok ? ((await m.json()) as DF) : null;
  if (!meta?.parents?.includes(folderId)) return null;
  if (meta.mimeType === SHEET) return g(`${API}/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}`);
  return g(`${API}/files/${encodeURIComponent(fileId)}?alt=media&${FL}`);
}

/** Jalankan setelah respons terkirim; kegagalan Drive tidak pernah mengganggu aplikasi. */
export function bg(fn: () => Promise<unknown>): void {
  if (!driveOn()) return;
  const run = async () => { try { await fn(); } catch (e) { console.error("Drive:", e); } };
  try { after(run); } catch { void run(); }
}
