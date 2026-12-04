# Boarding Pass — TikTok LIVE

Game boarding pass interaktif untuk TikTok LIVE. Viewer join → masuk antrean; gift menaikkan kelas.

| Syarat (kumulatif per sesi) | Kelas | Tampil di |
|---|---|---|
| join, 0 gift | EKONOMI | baris antre di ramp ekonomi |
| ≥ 1 diamond gift | BISNIS | baris antre di depan lounge business |
| ≥ 100 diamond | KRU KABIN | koridor di atas ramp business |
| ≥ 500 diamond | PILOT / CO-PILOT | koridor di atas ramp ekonomi (maks. 2 orang; sisanya kru) |

Coin di papan = nilai TikTok (diamond × 100). Naik kelas = pindah jalur dengan animasi masuk.

Panduan pemasangan, OBS, dan cara mencari bug: **[PANDUAN.md](PANDUAN.md)**.

## Siklus penerbangan

50 kursi penuh → semua penumpang & petugas berjalan naik → pesawat terbang ke tujuan → reset ke 0 dengan tujuan & nomor penerbangan baru → boarding lagi. Waktu bisa diatur lewat env `BOARDING_MS` dan `TAKEOFF_MS`.

## Status

| Bagian | Status |
|---|---|
| Aplikasi desktop (installer Windows) | ✅ `release/Boarding Pass LIVE Setup 1.0.0.exe` |
| Mode simulasi dengan foto asli | ✅ |
| Proxy avatar TikTok (Referer CDN, cache 1 jam, allowlist host) | ✅ |
| Koneksi TikTok LIVE asli | ⚠️ butuh Euler Stream `signKey` — lihat PANDUAN |
| Overlay error + log file | ✅ |
| Toolbar test (join/gift palsu) | ✅ |

## Menjalankan tanpa installer

```bash
npm install
npm run demo                    # simulasi viewer
node server.js --user @nama     # TikTok LIVE asli (butuh sign key)
npm run app                     # buka sebagai aplikasi Electron
```

Buka `http://localhost:3000`, atau di OBS → Browser Source 450×800.

## Struktur

```
server.js            HTTP + WebSocket + proxy avatar + aturan tier
public/index.html    layar game 9:16 (satu file, tanpa dependency)
electron/main.cjs    jendela aplikasi, menu, log, DevTools
electron/start.cjs   launcher dev (membersihkan ELECTRON_RUN_AS_NODE)
release/             hasil build
```

## API (untuk debugging)

| Endpoint | Fungsi |
|---|---|
| `GET /api/state` | snapshot state JSON |
| `GET/POST /api/debug?name=Rina&gift=520` | kirim join / gift palsu |
| `GET /avatar?u=<url>` | proxy avatar (host TikTok/randomuser saja) |
| `GET /api/shutdown` | matikan proses server |

Test: `npm test` (10 cek aturan tier & proxy avatar).
