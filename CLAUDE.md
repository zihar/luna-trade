# Luna Trade — Konvensi Kerja

Panduan ini mengikat untuk manusia & agent (mis. Claude Code). Tujuannya mencegah
masalah yang sudah terjadi: branch lama mengendap → main jalan → konflik menumpuk di
`index.html` yang monolitik (lihat PR #10 yang jadi 7 konflik & harus dipecah ulang).

## Aturan alur kerja (WAJIB)

1. **Satu fitur = satu PR.** Jangan bundel fitur + polish + fix dalam satu PR
   (PR #10 bundel ~8 hal → berat direview & berisiko konflik). Pisah per tujuan.
2. **PR kecil, merge cepat — target < 48 jam.** Makin lama branch hidup, makin jauh
   divergen dari `main`. Branch yang matang tapi ditahan = utang yang bunganya konflik.
3. **Jangan mengendapkan kerjaan "selesai tapi belum di-commit".** Begitu matang,
   commit + buka PR (boleh draft) supaya terlihat & bisa di-rebase, bukan diendapkan
   di working tree.
4. **Rebase ke main tiap hari** selama branch hidup, bukan nunggu akhir:
   ```
   git fetch origin && git rebase origin/main
   ```
   Konflik kecil harian ≫ satu tumpukan besar di akhir.
5. **`git rerere` aktif** (reuse recorded resolution) — sudah di-set global
   (`rerere.enabled=true`, `rerere.autoupdate=true`). Resolusi konflik berulang
   (mis. saat rebase harian) diingat & diterapkan otomatis.
6. **Branch dari & PR ke `main`.** Pola nama: `zihar/zihar/<tipe>/<slug>`
   (`feat` / `fix` / `chore` / `docs`). Commit conventional (Indonesian) + trailer
   `Co-Authored-By`. **Merge lewat `scripts/merge-pr.sh <n>`**, bukan `gh pr merge` langsung.
8. **PR tak menjalankan CI (sejak 2026-12-01, hemat menit Actions akun GitHub Free).** Jangan merge
   sebelum **tes lokal** (`npm run test:affected`, lihat Verifikasi) lulus & dilaporkan di PR.
   `scripts/merge-pr.sh` menolak PR yang **ketinggalan dari main** (PR #151 & #152 masing-masing
   hijau di basis berbeda dan gabungannya belum pernah diuji siapa pun — setelah update-branch,
   tes terdampak lagi), PR berkonflik, dan check merah/pending bila ada. PR bertumpuk: skrip
   me-retarget PR anak ke main sebelum menghapus branch induk. Branch protection tak bisa dipasang
   di repo private tanpa GitHub Pro (403), jadi skrip inilah jalurnya.
7. **Kalau sebuah branch terlanjur stale + konflik berat:** rebase ke main & selesaikan;
   bila terlalu jauh / tercampur, **port ulang hunk-nya secara selektif** ke main
   terkini (jangan merge buta — bisa menimpa perubahan baru main), lalu **pecah** jadi
   PR-PR kecil. Ini fallback mahal, bukan pencegahan.

## Rilis & deploy (go-live MANUAL sejak 2026-07-29)

**Merge ke `main` TIDAK lagi berarti sampai ke pengguna.** Yang di-deploy EC2 adalah ref
`release`; `main` adalah "sudah diterima, belum dirilis".

- **Go-live:** GitHub → Actions → **Release** → *Run workflow* (dari `main`). Ia **menjalankan
  sendiri** `go test` + **suite e2e penuh 3 shard** atas SHA `main` itu — satu-satunya workflow
  Actions repo ini (check wajib
  `scripts/required-checks.txt`), menolak kalau belum hijau (bisa dipaksa lewat input `force`,
  tercatat di summary), lalu `git push origin <sha>:release` **tanpa `-f`**. EC2 menariknya ≤1 menit.
  Rilis jadi makan ±10–15 mnt (suite penuh) — sengaja: suite penuh cukup sekali per go-live.
- **Karena itu verifikasi punya dua kedalaman:** PR = **spec terdampak di laptop**
  (`npm run test:affected`, ikut `go test`/uji penjaga rilis bila relevan); **Release = suite penuh
  di GitHub** — itulah gerbang rilis. Push ke `main`
  tak menjalankan apa pun. Konsekuensi yang diterima: regresi di luar peta kategori baru
  ketahuan saat Release; aman karena `main` tak sampai ke pengguna sebelum Release hijau.
- **Rollback:** `git push -f origin <sha>:release`.
- Rancangan + jebakan self-update skrip deploy:
  `docs/superpowers/specs/2026-07-29-release-gate-manual-deploy-design.md`.

## Akar masalah struktural: `index.html` monolitik

Semua UI + logika ada di satu `index.html` (~380KB). Akibatnya **dua branch apa pun
menyentuh file yang sama → hampir pasti konflik.** Ini pengganda utama semua masalah
di atas.

- **Arah jangka panjang:** pecah bertahap jadi modul per-fitur
  (`css/*.css`, `js/*.js` per domain: watchlist, drawing, toast, header, chart, …)
  sehingga fitur berbeda menyentuh file berbeda dan PR tak lagi bertabrakan.
- Lakukan bertahap, tiap langkah PR kecil sendiri. Sampai itu terjadi, disiplin
  aturan 1–5 di atas yang menahan konflik.

## Verifikasi

> **Sejak 2026-12-01 PR tak menjalankan CI.** Tes PR = `npm run test:affected` **di laptop**;
> **suite penuh 3 shard + go test dijalankan workflow Release** sebelum go-live (check wajibnya:
> `scripts/required-checks.txt`). Alasan: kuota menit Actions akun GitHub Free (~2.000/bln) —
> e2e per PR di CI terukur 10–16 mnt/run.

- **Tes sebelum push = spec terdampak saja:** `npm run test:affected` (= `node scripts/test-affected.js`).
  Skrip membaca `git diff origin/main` + perubahan lokal, lalu memilih spec lewat **peta kategori
  `tests/areas.js`** (indicator, drawing, drawObjects, drawModal, drawPosition, drawAlert, chart,
  replay, trading, sharedModal, shell). Penjaga integritas modul selalu ikut. File inti (`util.js`,
  `state.js`, `render.js`, `chart-init.js`, `index.html`, …) → **wakil tiap area** (`coreEngine`/`corePage`),
  bukan suite penuh. Hanya file yang tak terpetakan → suite penuh (petakan dulu, jangan jalankan).
  Go berubah → `go build/vet/test ./...`; `.github/`/`scripts/`/`deploy/` → uji penjaga rilis
  (`scripts/tests/*.rb`); `tests/areas.js` → penjaga peta. Semuanya otomatis oleh skrip yang sama.
  - PR bertumpuk: `node scripts/test-affected.js --base <branch-induk>`; `--list` = cetak daftar saja.
  - **Jangan** jalankan suite penuh lokal untuk PR biasa — itu tugas workflow Release.
    Kalau Release merah, perbaiki di PR baru lalu jalankan Release lagi.
  - Menambah file JS/CSS atau spec baru → daftarkan di `tests/areas.js`
    (`tests/smoke/test-areas.spec.js` gagal bila ada yang tak terpetakan).
  - Menambah **file web di akar repo** (`*.html`, `manifest.json`, `sw.js`, …) atau **folder aset baru**
    → daftarkan di `WEB_FILES`/`WEB_DIRS` `deploy/luna-deploy.sh`. Server menyajikan dari disk EC2, jadi
    yang lupa = 404 **hanya di produksi** (lokal & e2e tetap hijau; rekaman 2026-12-10: `/` 404 di ponsel).
    Penjaganya `scripts/tests/deploy-guards.rb`. Ingat: skrip deploy men-self-update di akhir run →
    perubahan daftar baru berlaku pada Release **berikutnya**.
  - Tambahkan tes baru untuk perilaku baru; Go: `go test -run <Nama> .`.
  - Laporkan di PR spec mana yang dijalankan & hasilnya.

- **E2E UI (Playwright)** — `npm test` (hermetik: stub semua `/api` + fixture candle, tak
  butuh `.env`/OANDA/binary Go). Drawing tergarap penuh atas `TOOL_SPEC`; menambah tool
  drawing = satu baris tabel di `tests/helpers/spec.js`. Baca `tests/README.md` sebelum
  menambah test — ada 4 jebakan canvas yang sudah ditangani helper (jeda klik ~400ms,
  sumbu harga di dalam `#chart`, titik overlay tak selalu di atas bentuknya, jumlah titik
  mengembang setelah objek jadi). Temuan yang masih merah: `docs/e2e-drawing-findings.md`.
- Sisanya verifikasi manual via browser. Server lokal:
  `PORT=8765 ./luna-trade` (butuh `.env`: `OANDA_TOKEN`, dll) — aplikasi di `/chart`; `/` = landing publik, `/privacy` (pages.go). Serve dari disk (no-cache),
  jadi edit `index.html` langsung tampil saat reload.
- Chart butuh login OANDA untuk memuat candle; tanpa login, verifikasi terbatas ke
  "tak ada error JS + fungsi/DOM benar" (cukup untuk kebanyakan perubahan UI).

## Teks UI

Semua teks yang tampil ke pengguna (label/tombol/chip/tooltip) **bahasa Inggris**.
Komentar kode & pesan commit boleh Indonesian.
