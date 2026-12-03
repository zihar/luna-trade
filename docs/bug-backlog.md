# Backlog bug (lintas area)

Bug yang dilaporkan tapi belum bisa direproduksi / belum dikerjakan. Bug khusus drawing tetap di
`docs/drawing-tools-gap-plan.md` (bagian "Bug diketahui"). Satu item = satu PR kecil (CLAUDE.md #1).

## B1 — TF chart "pindah sendiri" + menu klik-kanan muncul (intermittent)

**Dilaporkan:** 2026-11-27, pengguna (produksi `release` = `51f1e95`). Tak tahu tombol apa yang
ditekan; yang jelas menu klik-kanan chart ikut muncul di layar. Belum bisa direproduksi.

**Hasil telusur kode (2026-11-27):** TIDAK ada jalur otomatis yang mengganti TF — tak ada timer,
sync antar-tab (`storage`), sync server, atau event sintetis yang menyentuh `currentTF`. Semua
pergantian TF lewat input pengguna:

| # | Pemicu | Lokasi | Rawan tak sengaja? |
|---|---|---|---|
| 1 | Klik tombol TF di bar | `js/tf-bar.js` `rebuildTFBar` | kecil |
| 2 | Klik TF di dropdown ⌄ | `js/tf-bar.js` `buildTFMenu` | kecil |
| 3 | Ketik digit saat fokus BUKAN di input → dialog "Change interval" → Enter | `js/keyboard.js` `openIntervalDialog` | **ya** — mis. mengetik lot/harga "15"+Enter saat field order tak terfokus → M15 |
| 4 | Multi-chart: double-click header panel sekunder / tombol aktifkan → simbol+TF ditukar | `js/multi-chart.js` `activatePanel` / `focusIntoPrimary` | **ya** — terlihat "pindah sendiri" |
| 5 | Enter/Space saat tombol panel sekunder masih terfokus (default action tombol) | `js/multi-chart.js` | mungkin |

Rilis 2026-11-26 (#230 Position Style, #231 cheat-sheet, #232 draw guard) tak menyentuh jalur di
atas; #231 di `keyboard.js` hanya menambah `?` dan Ctrl/⌘+/. #229 (rilis 2026-11-25) mengubah
`loadInit` (TF yang diganti saat memuat ikut dimuat) — tak memilih TF sendiri.

Menu klik-kanan (`js/context-menu.js`) hanya dari event `contextmenu` asli (klik kanan, atau
ketuk dua jari di trackpad Mac); Ctrl+klik diabaikan; tertutup oleh klik mana pun / blur.

**Langkah berikut:**
1. **Instrumentasi (disarankan, PR kecil):** tambahkan sumber ke `track('timeframe',{tf, src})` —
   `bar` / `menu` / `hotkey` / `panel` — supaya kejadian berikutnya langsung menunjuk pemicunya.
2. Cek tabel `events` produksi di sekitar waktu kejadian (urutan `timeframe` vs `layout`,
   `symbol`, `chart_settings`, …):
   `ssh forex-alertd "sqlite3 <DB_PATH> \"SELECT ts,name,props FROM events WHERE ts>=datetime('now','-2 day') ORDER BY ts\""`
3. Tanyakan ke pelapor: pakai layout multi-chart? Simbol ikut berganti atau hanya TF? (simbol ikut
   ganti ⇒ hampir pasti jalur #4). Mac + trackpad?

---

Item B2–B4 berasal dari **validasi produksi 2026-12-01** (`release` = `main` = `ee1a592`, PR #283).
Ringkasan sehat saat itu: 97 file statis identik byte-per-byte dgn `release`; 144 request API
sesudah login semuanya < 400; console 0 pesan saat boot & saat ganti TF H1→M15→D→H1; drawing tetap
di tempat sesudah ganti TF (#283 terverifikasi). Belum dicek: log server EC2 (alias SSH
`forex-alertd` tak ada di mesin yg memvalidasi) & alur yg mengubah data (order/alert/drawing baru).

## B2 — Lonjakan ~95 request quote watchlist bikin API antre ±3,4 detik (tiap 60 detik)

**Status (2026-12-03):** opsi 2 dikerjakan — `GET /api/quotes` (quotes.go) + `refreshQuotes()` satu
request. Opsi 1 (HTTP/2 nginx) belum; masih berguna utk request lain yang serentak saat boot.

**Ditemukan:** 2026-12-01, validasi produksi (Performance API, akun yg sudah login).

**Gejala terukur** (96 request `/api/candles` dalam ±17 detik pertama sesudah reload):

| Metrik | p50 | p95 | max |
|---|---|---|---|
| antre di browser (`requestStart − startTime`) | 2.367 ms | 3.304 ms | 3.443 ms |
| TTFB server | 116 ms | 395 ms | 1.850 ms |
| total | 2.468 ms | 3.418 ms | 5.402 ms |

Server cepat; waktunya habis **mengantre di browser**. `/api/account`, `/positions`, `/journal`,
`/alerts`, `/news/*` ikut tertahan ±3,4 detik.

**Akar masalah:**
- `refreshQuotes()` (`js/watchlist.js:21-22`) menembak `Promise.all` atas **semua** `WATCH_SYMS`
  (±95 simbol, `/api/candles?…&granularity=D&count=2` satu per simbol), saat boot **dan tiap 60
  detik** (`js/boot.js:7`).
- nginx produksi masih **HTTP/1.1** (`listen 443 ssl;` di `deploy/nginx-lunatrade.conf`, terkonfirmasi
  `curl --http2` → `HTTP/1.1 200`) → browser hanya 6 koneksi per host.

**Risiko:** `POST /api/order` / `/close` / `/position/sltp` yg kebetulan ditekan saat lonjakan
ikut antre beberapa detik — buruk utk app trading.

**Opsi perbaikan (pisah PR):**
1. **Murah:** `listen 443 ssl http2;` (atau `http2 on;` di nginx ≥1.25; prod = 1.24.0) di
   `deploy/nginx-lunatrade.conf` **+ terapkan manual di EC2** (`nginx -t && systemctl reload nginx`
   — config nginx tak ikut auto-deploy).
2. **Tuntas:** endpoint batch (mis. `GET /api/quotes?instruments=…`) → satu request per refresh;
   atau batasi konkurensi / hanya refresh simbol yg terlihat di watchlist.

## B3 — Teks overlay login masih bahasa Indonesia

**Status (2026-12-03):** diperbaiki — overlay + semua pesan error auth/OAuth server (auth.go,
oauth_google.go) kini Inggris.

**Ditemukan:** 2026-12-01, validasi produksi (layar pertama pengunjung baru).

`js/auth-overlay.js:10-36`: "Masuk", "Daftar", "atau", "Lanjutkan dengan Google" (+ label submit
yg berganti `Daftar`/`Masuk`). Melanggar aturan "Teks UI" CLAUDE.md (wajib Inggris) →
"Sign in", "Sign up", "or", "Continue with Google". Cek juga pesan error dari server yg tampil di
`#authErr` (mis. `?auth_error=…` dari callback Google, body `{"error":…}` login/register) — saat ini
masih Indonesia (`"belum login"`, `"perlu login"`).

## B4 — `/api/drawing-templates` dipanggil sebelum login → 401 di console

**Status (2026-12-03):** diperbaiki — `drawTplLoad()` dipanggil dari `bootApp()`; auth-gate.spec
melarang permintaan ini di jalur tak-authed.

**Ditemukan:** 2026-12-01, validasi produksi (Playwright headless, tanpa sesi).

`js/draw-templates.js:117` memanggil `drawTplLoad()` saat modul dimuat, sebelum gerbang auth
(`js/auth-overlay.js` `authGate`). Pengunjung belum-login dapat error merah 401 di console.
Fungsional aman — login me-`location.reload()` (`auth-overlay.js:18`) sehingga template termuat
sesudahnya. Perbaikan: pindahkan pemanggilan ke `bootApp()` (jalur sesudah authed).
