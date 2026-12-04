# Boarding Pass LIVE — Panduan Pakai & Cari Bug

## 1. Pasang aplikasi

File installer: `release/Boarding-Pass-LIVE-Setup-1.3.0.exe`

- Double-click → Next → pilih folder (default: `%LOCALAPPDATA%\Programs\Boarding Pass LIVE`) → Install.
- Muncul shortcut **Boarding Pass LIVE** di Desktop & Start Menu.
- Windows akan menampilkan peringatan **"Windows protected your PC"** karena installer belum ditandatangani (code signing). Klik **More info → Run anyway**. Ini wajar untuk aplikasi buatan sendiri.

## 2. Pakai

Saat dibuka, aplikasi langsung menampilkan layar game 9:16. Default mode = **Simulasi** (viewer palsu dengan foto asli, untuk uji tampilan).

### Bar kontrol mode (di jendela aplikasi)

Di bagian **atas jendela** ada bar kontrol:

| Bagian | Fungsi |
|---|---|
| 🟡/🟢/🔴 titik + teks | status mode sekarang + status koneksi TikTok |
| Tombol **SIMULASI / LIVE** | ON/OFF mode. Klik = pindah mode; antrean & viewer dari mode lama dikosongkan |
| **Sambung TikTok…** | buka form username + API key |

Bar ini **tidak muncul di OBS** — OBS membaca alamat `http://localhost:3000` tanpa parameter aplikasi, jadi rekaman tetap bersih.

Alamat server lokal: **http://localhost:3000** (kalau 3000 sudah dipakai, aplikasi otomatis pakai 3001, 3002, …).

### OBS
1. Sources → **+ → Browser**.
2. URL: `http://localhost:3000` (cek port sebenarnya di menu **Aplikasi → Salin link OBS**).
3. Width **450**, Height **800**.

### Live TikTok asli
Saat ini koneksi ke TikTok LIVE membutuhkan **sign server (Euler Stream API key)**. Tanpa itu, TikTok menolak (`Failed to retrieve Room ID`).

**Lewat menu (tanpa edit file):**

1. Menu **Aplikasi → Sambung TikTok LIVE…** (atau `Ctrl+L`).
2. Isi **Username TikTok** (tanpa `@`) dan **API Key Euler Stream**.
3. Klik **Simpan & Sambung**. Aplikasi otomatis pindah ke mode live dan reload tampilan.

**Ganti mode kapan saja:** tombol **SIMULASI / LIVE** di bar kontrol atas, atau menu **Mode**.

Label di layar menunjukkan mode saat ini: 🟡 MODE SIMULASI, 🟢 LIVE TIKTOK, 🔴 TIDAK TERSAMBUNG.
Status koneksi detail ada di **Cari bug → DevTools → Console** (`[tiktok] tersambung…` / `[tiktok] error…`).

> Jangan pernah memasukkan password TikTok. Aplikasi hanya butuh username + API key.

## 3. Aturan main

Semua dihitung **kumulatif per sesi** (tier tertinggi dipegang, tidak bisa turun saat gift terakhir kecil):

| Syarat | Hasil |
|---|---|
| Join, tanpa gift | Baris **EKONOMI** (antre di ramp hijau) |
| Gift apa pun (≥ 1 diamond) | **BISNIS** (antre di depan lounge) |
| Total diamond gift ≥ 100 | **KRU KABIN** (berjajar di koridor BUSINESS) |
| Total diamond gift ≥ 500 | **PILOT / CO-PILOT** (berjajar di koridor ECONOMY) |

| Total diamond gift ≥ 500 dan orang ke-3 dst | tetap **KRU KABIN** — pilot & co-pilot **maksimal 2** |

Coin di papan = nilai rupiah TikTok (diamond × 100).

### Siklus penerbangan
1. **BOARDING** — FINAL CALL, penumpang join & berjalan masuk.
2. **PENUH (50/50)** — banner boarding, semua penumpang + petugas berjalan naik ke pesawat.
3. **TERBANG** — pesawat membesar lalu naik ke langit menuju negara tujuan.
4. **RESET** — penumpang kosong kembali ke 0, tujuan & nomor penerbangan berganti, boarding baru mulai.

Ada **petugas boarding pass** di meja ECONOMY dan BUSINESS.

## 4. Pembaruan otomatis

Aplikasi **mengecek pembaruan sendiri** saat dibuka (lalu tiap 3 jam) ke:
`https://github.com/mahdalii/boarding-pass-live/releases`

- Update ditemukan → diunduh otomatis di latar belakang (progress di taskbar).
- Selesai → muncul tanya **"Restart sekarang"**; kalau pilih "Nanti", dipasang otomatis saat aplikasi ditutup.
- Menu **Aplikasi → Cek pembaruan sekarang** untuk cek manual; status (versi berjalan, saat mengunduh, siap restart) terlihat di menu itu juga.

> Auto-update hanya bekerja saat aplikasi sudah di-install lewat installer. Versi folder (portable) tidak memperbarui diri.

## 5. Cari bug saat bermain

| Alat | Cara buka | Untuk |
|---|---|---|
| **Overlay merah "Ada yang salah"** | muncul otomatis | error JavaScript di halaman + stack trace |
| **DevTools** | `F12` atau `Ctrl+Shift+I` | console, network, error live |
| **Reload tampilan** | `F5` | halaman blank / macet |
| **Menu → Cari bug → Test Join** | — | kirim viewer palsu |
| **Menu → Cari bug → Test Gift 60 / 520** | — | uji naik ke BISNIS / KRU / PILOT |
| **Log file** | menu **Aplikasi → Buka folder log** | semua error server & halaman (dengan jam) |

Kalau aplikasi tidak bisa dibuka: buka log, kirim 20 baris terakhir `app.log`.

## 6. Kalau ada masalah

- **Layar kosong / hitam** → `F5`. Masih kosong → menu **Cari bug → DevTools**, lihat tab Console.
- **Avatar tidak muncul** → jaringan memblokir `tiktokcdn.com` / `randomuser.me`. Overlay merah / console akan menunjukkan status `/avatar`.
- **Port 3000 dipakai OBS** → aplikasi otomatis pindah port; pakai link terbaru dari menu.
- **Aplikasi terbuka dua kali** → yang kedua otomatis fokus ke jendela yang sudah ada.

## 7. Build & rilis (developer)

```bash
npm install
npm run app        # jalankan versi dev (electron)
npm run dist       # hasilkan release/Boarding Pass LIVE Setup <versi>.exe
```

### Rilis baru (supaya auto-update jalan)

1. Naikkan versi di `package.json` (wajib lebih tinggi, mis. `1.1.2`).
2. Build + upload otomatis ke GitHub Releases:
   ```bash
   GH_TOKEN=$(gh auth token) npm run dist -- --publish always
   ```
   Ini ter-upload sebagai **draft**.
3. Tambahkan `latest.yml` (yang dibaca updater) lalu publikasikan:
   ```bash
   gh release upload v<versi> release/latest.yml --clobber
   gh release edit v<versi> --draft=false --title "Boarding Pass LIVE <versi>"
   ```
4. Pastikan nama asset = `Boarding-Pass-LIVE-Setup-<versi>.exe` (tanpa spasi). Kalau berubah, upload ulang dengan nama itu.

Repo: https://github.com/mahdalii/boarding-pass-live (publik).

Variabel shell di Windows kadang membawa `ELECTRON_RUN_AS_NODE=1` (mis. dari terminal lain). Aplikasi yang sudah di-package tidak terpengaruh; launcher dev `electron/start.cjs` sudah menghapusnya otomatis.

### Catatan 9router
Tidak ada bagian aplikasi ini yang menyentuh 9router.
