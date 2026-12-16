# AsesmenKu

Aplikasi asesmen membaca mingguan: unggah soal (PDF) + scan jawaban murid → AI membaca tulisan (OCR, apa adanya) dan menilai (0/5/10 untuk substansi, tata bahasa, berpikir kritis) berdasarkan isi buku → hasil, rekap mingguan/akumulasi, dan unduhan folder.
Next.js 15 · Vercel · Neon (Postgres) · DeepSeek.

## Cara kerja singkat
1. **Program** — rentang minggu bebas (mis. 3–14), tanpa jadwal.
2. **Murid** — Excel: NIS, Nama Murid, Kelas, Level (Pemula/Madya/Mahir). Nama kolom boleh beda.
3. **Pustaka Buku** — PDF buku (8–10 atau lebih) sebagai pengetahuan penilai.
4. **Asesmen tiap minggu** — unggah scan jawaban. Murid dikenali dari NIS/nama di kertas; soal dibaca dari kertas. Bank pertanyaan Excel (tab Pustaka, opsional, disimpan di tabel `ak_bank`) dipakai sebagai acuan teks soal bila cocok dengan soal di kertas.
   - Murid dikenali berurutan dari: nama file (mis. `Ethan - Siklus 5.pdf`), NIS/nama di kertas, lalu kemiripan per kata. Bila tidak ada di data murid, muncul peringatan merah — tambahkan di tab Murid (Excel atau "Tambah satu murid manual"), lalu "Coba lagi".
   - Bila tidak ada list PDF untuk murid/minggu itu, soal diambil dari kertas yang sudah diisi. Bila judul di kertas berbeda dari list PDF murid, di lembar hasil ada tombol untuk memilih soal "sesuai kertas" atau "sesuai list PDF".
5. **Hasil & Rekap** — bandingkan scan/transkrip/jawaban edit/nilai, unduh, rekap Excel/PDF.

### Peran (tanpa kata sandi)
Saat dibuka, pengguna memilih peran (bisa diganti lewat "Ganti peran"):
- **Admin (pemroses)** — akses penuh. Admin inti: user `admin` (PIN awal `123`). Admin lain mendaftar lewat tab *Daftar admin* (nama + PIN), masuk dengan user `admin` + PIN sendiri setelah disetujui superadmin. Semua admin bekerja di sistem yang sama; tiap admin bebas memilih program/minggu sendiri.
- **Superadmin** — user `superadmin` (PIN awal `53281`): menyetujui/menolak/menghapus admin dan pelihat (admin inti tidak bisa dihapus).
- **Pelihat** — mendaftar (nama, user, program yang sudah ada, PIN), menunggu persetujuan superadmin, lalu hanya melihat progres mingguan, hasil, dan rekap; boleh mengunduh Folder Asli, Hasil Penilaian, dan rekap. Semua perubahan data ditolak server (403), bukan hanya disembunyikan.

> PIN bawaan (123 / 53281) pendek dan tertulis di kode. Untuk produksi, isi `ADMIN_PIN`, `SUPERADMIN_PIN`, dan `SESSION_SECRET` di Vercel.

---

## Deploy step by step

### 0. Siapkan
- Akun GitHub, Vercel, dan DeepSeek ([platform.deepseek.com](https://platform.deepseek.com) → API keys → buat key).

### 1. Push ke GitHub
```bash
unzip asesmenku.zip && cd asesmenku
git init && git add . && git commit -m "AsesmenKu"
git branch -M main
git remote add origin https://github.com/<akun>/asesmenku.git   # repo baru, kosong
git push -u origin main
```

### 2. Import ke Vercel
Vercel → **Add New → Project** → pilih repo `asesmenku` → Framework otomatis *Next.js* → **jangan Deploy dulu** (atau boleh, nanti redeploy).

### 3. Sambungkan database Neon
Di project Vercel: **Storage → Create Database → Neon** (Marketplace) → beri nama (mis. `asesmenku-db`) → region **Singapore** → **Connect to Project** (centang Production, Preview, Development).
Vercel otomatis mengisi `DATABASE_URL` (aplikasi juga membaca `POSTGRES_URL`).

**Pakai DB Neon BukuFlow atau baru?** Dua-duanya bisa:
- *Disarankan: database baru* (langkah di atas). Kuota gratis Neon terpisah, dan scan/teks buku disimpan di database sehingga lebih cepat penuh bila digabung.
- *Memakai DB BukuFlow*: aman secara teknis karena semua tabel AsesmenKu berawalan `ak_` (tidak menyentuh tabel BukuFlow). Caranya: Neon console → project BukuFlow → **Connection string (pooled)** → tempel sebagai env `DATABASE_URL` di Vercel.

Tabel dibuat **otomatis** saat aplikasi pertama kali dibuka; tidak perlu menjalankan SQL.

### 4. Environment Variables
Vercel → **Settings → Environment Variables**:
| Nama | Isi | Wajib |
|---|---|---|
| `DEEPSEEK_API_KEY` | key DeepSeek | ya |
| `ADMIN_PIN` | PIN admin inti (bawaan 123) | disarankan |
| `SUPERADMIN_PIN` | PIN superadmin (bawaan 53281) | disarankan |
| `SESSION_SECRET` | rahasia penanda sesi | disarankan |
| `DEEPSEEK_MODEL` | default `deepseek-flash` | tidak |

### 5. Deploy / Redeploy
**Deployments → ⋯ → Redeploy** (env baru hanya berlaku setelah deploy ulang). Buka alamat `https://<nama>.vercel.app`.

### 6. Pemakaian pertama
1. Masuk sebagai **admin** → tab **Program** → buat program & rentang minggu.
2. Tab **Murid** → unggah Excel murid.
3. Tab **Pustaka Buku** → unggah PDF buku (lihat bagian di bawah).
4. Tab **Asesmen** → pilih minggu → unggah scan → tunggu bar progres.
5. Bagikan alamat aplikasi ke pengguna lain; mereka mendaftar sebagai pelihat.

### Catatan Vercel
- Paket Hobby cukup untuk mulai. Penilaian berjalan di latar belakang (aman bila halaman ditutup). `vercel.json` berisi cron harian sebagai jaring pengaman antrean.
- Ukuran 1 file scan ≤ 4 MB (halaman PDF diubah otomatis ke gambar di browser).

---

## Memperbarui pengetahuan AI (buku) step by step

AI menilai jawaban dengan **isi buku di Pustaka Buku**. Bila buku untuk judul itu belum ada, AI memakai pengetahuannya sendiri (ditandai "AI" pada hasil).

1. Siapkan PDF buku **berisi teks** (bisa diblok/disalin). PDF hasil foto/scan tidak terbaca → jalankan OCR dulu (mis. Adobe/Google Drive "Open with Docs") atau pakai versi digitalnya.
2. Beri nama file = **judul buku** (mis. `Sigmund Freud.pdf`). Awalan angka seperti `01_` dibuang otomatis. Judul tidak harus persis sama dengan judul di soal; dicocokkan dengan kemiripan (typo/judul pendek vs panjang tetap cocok).
3. Buka **Pustaka Buku → Unggah PDF buku**; boleh pilih 10 file atau lebih sekaligus. Tunggu "N dari N buku tersimpan".
4. Periksa daftar: kolom jumlah halaman dan karakter harus wajar. Judul bisa diubah langsung di kolom judul bila kurang pas.
5. Kotak **"Judul soal yang belum ada teks bukunya"** menampilkan judul minggu-minggu program yang belum punya buku — lengkapi bila perlu.
6. Menambah/memperbarui buku: unggah lagi PDF dengan judul yang sama → isinya **diganti**. Menghapus: tombol hapus pada buku.
7. Buku baru berlaku untuk lembar yang **dinilai setelahnya**. Untuk lembar lama: buka lembar → **Simpan & nilai ulang (AI)**.

Batas: ±3,6 juta karakter per buku (jauh di atas buku cerita biasa). AI hanya membaca cuplikan yang paling relevan dengan tiap soal, sehingga banyak buku tidak memperlambat penilaian.

---

## Pengembangan lokal
```bash
npm install
cp .env.example .env.local     # isi DATABASE_URL dan DEEPSEEK_API_KEY
npm run dev
npm test                       # tes pustaka (parsing PDF soal, pencocokan, penilaian, dokumen, rekap)
```


## Menghubungkan Google Drive (opsional)

Hasil penilaian, folder asli, rekap, dan report disalin otomatis ke Drive; file scan yang akan dinilai juga dipilih dari Drive.

**Struktur folder** (di bawah folder `DR/Literasibaca/SEKOLAH`, dibuat otomatis bila belum ada):
- `SEKOLAH/{Program}/Asesmen/Minggu N/Folder Asli/{Level}/` dan `.../Hasil Penilaian/{Level}/{Murid}/` (4 docx + PDF 5 halaman).
- `SEKOLAH/{Program}/Asesmen/REKAP/` untuk rekap (xlsx/pdf) dan report (mingguan, akumulasi, akhir program) yang pernah diunduh.
- `SEKOLAH/{Program}/Minggu N/{Pemula|Madya|Mahir}/` = tempat Anda menaruh file scan yang akan dinilai (tombol **Upload file Pemula/Madya/Mahir**).

Berkas diberi nama tetap, jadi **Nilai ulang / edit di aplikasi otomatis menimpa berkas yang sama** di Drive. Sebaliknya, berkas yang diedit langsung di Drive akan tertimpa lagi saat aplikasi menyimpan ulang (tombol "Simpan ulang semua hasil minggu ini ke Drive" juga menimpanya). Menghapus lembar di aplikasi tidak menghapus berkas di Drive.

**Mengapa perlu kunci Google, padahal folder sudah "anyone with the link - editor"?** Tautan publik hanya berlaku untuk orang yang membuka lewat browser; aplikasi (server) tetap harus masuk sebagai akun Google untuk menulis lewat API. Caranya sekali saja:

1. Buka https://console.cloud.google.com → buat project → **APIs & Services → Library → Google Drive API → Enable**.
2. **OAuth consent screen**: tipe External, isi nama aplikasi & email, tambahkan akun Google pemilik Drive sebagai *Test user*, lalu klik **Publish app** (status *In production*; tanpa ini refresh token kedaluwarsa tiap 7 hari. Peringatan "unverified app" boleh diabaikan untuk pemakaian sendiri).
3. **Credentials → Create credentials → OAuth client ID** → tipe *Web application* → Authorized redirect URI: `https://developers.google.com/oauthplayground`. Catat *Client ID* dan *Client secret*.
4. Buka https://developers.google.com/oauthplayground → ikon gerigi → centang *Use your own OAuth credentials* → isi Client ID/secret. Di kolom scope tulis `https://www.googleapis.com/auth/drive` → **Authorize APIs** (pakai akun pemilik Drive) → **Exchange authorization code for tokens** → salin **Refresh token**.
5. Buka folder `SEKOLAH` di Drive, salin ID dari alamatnya (`.../folders/<ID>`).
6. Di Vercel → Settings → Environment Variables isi: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GDRIVE_SEKOLAH_ID` → Redeploy.

Tanpa variabel itu, tombol upload kembali ke pemilih file di komputer dan tidak ada salinan Drive.

Catatan privasi: tautan "anyone with the link - editor" berarti siapa pun yang memegang tautan folder dapat melihat, mengubah, dan menghapus data murid (nama, nilai, scan). Pertimbangkan membatasinya ke akun tertentu; aplikasi tetap bekerja karena memakai akun pemilik.

**Token kedaluwarsa (7 hari)?** Client ID dan Client secret **tidak berubah** saat aplikasi di-publish. Yang perlu dibuat ulang hanya *refresh token*, **sekali** setelah status aplikasi menjadi *In production*: ulangi langkah 4 (OAuth Playground), ganti `GOOGLE_REFRESH_TOKEN` di Vercel, Redeploy. Token yang dibuat sebelum publish tetap kedaluwarsa 7 hari. Setelah itu token tidak kedaluwarsa sendiri; ia baru mati bila akses aplikasi dicabut di akun Google, atau tidak dipakai 6 bulan. Bila terjadi, pesan galat aplikasi menyebut "refresh token kedaluwarsa/dicabut" dan langkahnya sama.

**Excel murid dari Drive:** taruh file .xlsx (atau Google Sheets) di `SEKOLAH/{Program}/Admin`, lalu di tab Murid klik **Ambil Excel dari Drive**.


## Alur penilaian
Unggah/pilih file dari Drive → **Proses** (hanya OCR; Hasil Penilaian baru berisi transkrip + jawaban editable) → admin mengoreksi → **Simpan koreksi** (label "dikoreksi oleh {admin}") → **Nilai** (muncul penilaian, evaluasi, PDF lengkap).

## Otorisasi Google Drive dari dalam aplikasi
Refresh token tidak perlu lagi ditempel di Vercel. Di tab **Asesmen**, admin klik **Hubungkan Google Drive** (atau **Otorisasi ulang** bila token kedaluwarsa), pilih akun pemilik Drive, setujui; token baru tersimpan di database dan langsung dipakai. `GOOGLE_REFRESH_TOKEN` di env tinggal cadangan (token di database diutamakan).
Syarat satu kali di Google Cloud → Credentials → OAuth client → **Authorized redirect URIs**, tambahkan `https://<alamat-aplikasi>/api/drive/callback`. Env yang tetap wajib: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GDRIVE_SEKOLAH_ID`.
Selama Drive belum terhubung / token mati, tombol upload otomatis kembali ke pemilih file di komputer. Agar token tidak mati tiap 7 hari, ubah status OAuth consent screen dari *Testing* ke **In production**.

## Cara OCR tulisan tangan
Gambar dipertajam (resolusi tetap) lalu dibaca dengan prompt OCR. Bila `GEMINI_API_KEY` diisi (opsional; `GEMINI_MODEL` bawaan `gemini-3.5-flash-lite`), Gemini yang membaca; jika Gemini gagal (billing/kuota habis, error) atau balasannya tak terbaca, otomatis memakai DeepSeek bergambar (`DEEPSEEK_MODEL`, atau `DEEPSEEK_OCR_MODEL` bila diisi).

## Lembar evaluasi (Hasil Asesmen)
Template: logo Dian Rakyat kiri atas, judul "Hasil Asesmen", identitas (Nama Murid, Sekolah = nama program, NIS | Level, Kelas, Periode = tanggal lembar diproses), 4 kotak nilai (Substansi /30, Tata Bahasa /40, Berpikir Mandiri /30, Nilai Akhir /100), dan "Ringkasan hasil" 4-6 kalimat. Ringkasan ditulis AI saat admin menekan Nilai (instruksi rentang Sangat baik / Berkembang / Perlu perhatian); bila AI gagal atau jumlah kalimat di luar 4-6, dipakai ringkasan cadangan dari skor. Tombol **Semua evaluasi (PDF)** di tab Asesmen mingguan mengunduh satu PDF berisi semua halaman evaluasi minggu itu. Aspek "Berpikir kritis" kini bernama "Berpikir mandiri".
