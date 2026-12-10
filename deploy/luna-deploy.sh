#!/usr/bin/env bash
# Auto-deploy pull-based untuk Luna Trade.
# Dipanggil luna-deploy.timer tiap 1 menit (sebagai root) via /opt/bar-replay/luna-deploy.sh.
# Idempotent: hanya build + restart kalau ada commit baru di origin/<BRANCH>.
# Build native arm64 di EC2 (deps di-vendor → tetap offline, tak perlu module fetch).
# TIDAK menyentuh /etc/bar-replay.env (OANDA_TOKEN + basic-auth tetap aman).
set -euo pipefail

RUNTIME=/opt/bar-replay
REPO="$RUNTIME/repo"
# Ref yang di-deploy = `release`, BUKAN `main` (2026-07-29). Merge ke main tak lagi berarti go-live;
# yang memindahkan `release` hanyalah workflow Release (tombol manual) atau rollback manual.
# Rancangan: docs/superpowers/specs/2026-07-29-release-gate-manual-deploy-design.md
BRANCH=release
GO=/usr/local/go/bin/go

export HOME=/root   # GOCACHE/GOMODCACHE default (build cache persisten antar-run)
# Repo PRIVATE → fetch lewat SSH deploy key read-only di /root/.ssh/luna_deploy.
# github.com dialihkan ke ssh.github.com:443 lewat /root/.ssh/config (2026-07-28): SSH port 22 dari
# instance ini intermiten — terukur 4 tick gagal/24 jam dengan "connect to host github.com port 22:
# Connection timed out". Tiap kegagalan menunda go-live ~2 menit (menunggu timeout TCP), dan kalau
# egress:22 mati total, deploy berhenti SENYAP (binary lama tetap jalan, site membeku diam-diam).
# Kalau fetch tiba-tiba gagal lagi: cek `sudo ssh -T git@github.com` di instance, dan rollback ada
# di /root/.ssh/config.bak-* (HostName github.com, tanpa Port).

cd "$REPO"

ts() { date -u +%FT%TZ; }

# PENJAGA (a): ref `release` belum ada — jendela transisi 2026-07-29, atau instance baru sebelum
# rilis pertama. Keluar 0, JANGAN gagal: `git fetch` pada ref yang tak ada keluar dengan kode 128,
# dan di bawah `set -euo pipefail` itu membuat luna-deploy.service gagal tiap menit.
#
# ls-remote dipakai karena ia MEMBEDAKAN dua hal yang wajib dibedakan: "ref tak ada" (rc=2) vs
# "jaringan/SSH bermasalah" (rc lain). Yang kedua tak boleh diam-diam dianggap normal — deploy yang
# berhenti SENYAP adalah mode kegagalan terburuk di sini (lihat catatan SSH port 22 di atas).
set +e
git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1
rc=$?
set -e
if [ "$rc" -eq 2 ]; then
	echo "[$(ts)] origin/$BRANCH belum ada — tak ada yang di-deploy (tunggu workflow Release)."
	exit 0
fi
[ "$rc" -eq 0 ] || { echo "[$(ts)] ls-remote origin/$BRANCH gagal (rc=$rc) — jaringan/SSH?"; exit "$rc"; }

git fetch --quiet origin "$BRANCH"
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse "origin/$BRANCH")

# Tidak ada commit baru → diam (tick murah, sub-detik).
[ "$LOCAL" = "$REMOTE" ] && exit 0

# PENJAGA (b): tolak MUNDUR ke commit yang skrip deploy-nya tak menunjuk "$BRANCH".
#
# Skrip ini men-self-update di AKHIR run (baris terakhir), jadi yang jalan pada satu tick selalu
# salinan dari run SEBELUMNYA. Kalau `release` tertinggal dari commit yang sedang jalan DAN commit
# tujuan itu masih `BRANCH=main`, urutannya jadi: deploy kode lama + pasang skrip lama → tick
# berikutnya skrip lama men-deploy `main` lagi + pasang skrip baru → BOLAK-BALIK tanpa henti.
#
# Perhatikan apa yang TIDAK ditolak: mundur ke commit yang skripnya sudah `BRANCH=release`. Itu
# jalur rollback resmi (`git push -f origin <sha>:release`) dan ia tidak berosilasi. Menolak semua
# langkah mundur akan ikut memblokir rollback.
#
# TANPA pipe ke grep, disengaja. `git show … | grep -qx` akan BENAR hari ini tapi hanya karena
# kebetulan ukuran: grep -q keluar begitu ketemu (baris `BRANCH=` ada di awal file), dan di bawah
# `set -o pipefail` penulis yang kena SIGPIPE membuat pipeline mengembalikan 141 — yaitu "tidak
# cocok" → rollback yang sah TERTOLAK. Itu tak terjadi selama file masih masuk buffer pipe 64KB
# (terukur: 0/200 percobaan pada 6KB, 200/200 pada 227KB). Skrip ini 7KB. Jadi bentuk berpipe adalah
# bom waktu yang meledak ke arah yang salah kalau file tumbuh, dan gagalnya SENYAP. Cocokkan di
# dalam bash saja supaya tak bergantung pada kebetulan itu.
if git merge-base --is-ancestor "$REMOTE" "$LOCAL"; then
	skrip_tujuan=$(git show "$REMOTE:deploy/luna-deploy.sh" 2>/dev/null || true)
	if case $'\n'"$skrip_tujuan"$'\n' in *$'\n'"BRANCH=$BRANCH"$'\n'*) true ;; *) false ;; esac; then
		echo "[$(ts)] rollback disengaja: ${LOCAL:0:8} -> ${REMOTE:0:8} (mundur)"
	else
		echo "[$(ts)] TOLAK mundur ke ${REMOTE:0:8}: skrip deploy di commit itu tak menunjuk '$BRANCH'," \
			"jadi men-deploy-nya akan bolak-balik. Perbaiki origin/$BRANCH, atau jalankan ulang" \
			"deploy/setup-luna-autodeploy.sh di instance."
		exit 1
	fi
fi

echo "[$(ts)] deploy: ${LOCAL:0:8} -> ${REMOTE:0:8}"

# FF hard ke remote (deploy target read-only → buang perubahan lokal liar).
git reset --hard "origin/$BRANCH"

# Build ke temp lalu install atomik (binary lama tetap jalan kalau build gagal: set -e).
"$GO" build -mod=vendor -ldflags="-s -w" -o /tmp/luna.new .
install -m 0755 /tmp/luna.new "$RUNTIME/bar-replay"
rm -f /tmp/luna.new

# Sync aset web (yang selama ini di-scp manual): WEB_DIRS + WEB_FILES (di bawah), LALU index.html.
#
# URUTANNYA MENGIKAT: index.html dipasang TERAKHIR. Ia satu-satunya file yang menunjuk ke semua
# yang lain (50 tag <script src> + 11 <link> setelah pemecahan Fase 1 & 2), jadi memasangnya
# duluan membuka jendela di mana halaman baru meminta aset yang belum ada → 404 senyap. Server
# ini serve dari disk dengan no-store, jadi jendela sekecil apa pun benar-benar bisa terkena
# request. Kebalikannya (aset baru + index.html lama) tak berbahaya: aset ekstra cuma tak dipakai.
#
# css/ (Fase 1) & js/ (Fase 2) WAJIB ikut — kalau tidak, /css/*.css & /js/*.js 404 dan aplikasi
# separuh mati. Guard [ -d ] pada js/ karena skrip ini pernah mendarat sebelum file js/ pertama
# lahir: skrip men-self-update di AKHIR run, jadi yang jalan pada satu tick adalah salinan dari run
# SEBELUMNYA — memperbaiki sync di commit yang sama dengan file barunya tidak menolong (rekaman:
# PR #113 → prod tanpa styling, docs/superpowers/specs/2026-07-27-split-index-js-phase2-design.md).
#
# sync_dir memakai tukar-nama, bukan hapus-lalu-salin: `rm -rf` + `cp -r` membuat foldernya HILANG
# selama penyalinan (untuk js/ = 50 file, itu jendela puluhan milidetik dengan seluruh aplikasi
# 404). Dengan menyalin ke .new lalu dua kali mv, jendelanya tinggal jeda antar-mv.
sync_dir() {
	local name="$1"
	[ -d "$REPO/$name" ] || return 0
	rm -rf "$RUNTIME/$name.new" "$RUNTIME/$name.old"
	cp -r "$REPO/$name" "$RUNTIME/$name.new"
	# `if`, bukan `[ ... ] && mv`: di bawah `set -e`, test yang gagal (folder belum pernah ada —
	# sinkron pertama di instance baru) membuat seluruh skrip keluar.
	if [ -d "$RUNTIME/$name" ]; then mv "$RUNTIME/$name" "$RUNTIME/$name.old"; fi
	mv "$RUNTIME/$name.new" "$RUNTIME/$name"
	rm -rf "$RUNTIME/$name.old"
}
# DAFTAR ASET WEB — satu-satunya sumber kebenaran apa yang sampai ke produksi. Server Go menyajikan
# dari disk RUNTIME, bukan dari repo, jadi file web baru yang tak tercantum di sini = 404 DI PRODUKSI
# SAJA (lokal & e2e tetap hijau karena serve dari working tree). Rekaman 2026-12-10: landing.html,
# privacy.html, site/, manifest.json & sw.js tak pernah ter-deploy → `/` 404 bagi pengunjung tanpa
# sesi (ponsel), PWA tak bisa di-install. Penjaga: scripts/tests/deploy-guards.rb mencocokkan daftar
# ini dengan file web yang dilacak git di akar repo.
WEB_DIRS=(assets css js site)
WEB_FILES=(landing.html privacy.html manifest.json sw.js)
for d in "${WEB_DIRS[@]}"; do sync_dir "$d"; done
for f in "${WEB_FILES[@]}"; do
	[ -f "$REPO/$f" ] || continue
	install -m 0644 "$REPO/$f" "$RUNTIME/$f.new" && mv "$RUNTIME/$f.new" "$RUNTIME/$f"
done
install -m 0644 "$REPO/index.html" "$RUNTIME/index.html"   # TERAKHIR — lihat catatan urutan di atas

# Sync unit bar-replay kalau berubah (mis. ExecStart/hardening baru) → daemon-reload.
if ! cmp -s "$REPO/deploy/bar-replay.service" /etc/systemd/system/bar-replay.service; then
	install -m 0644 "$REPO/deploy/bar-replay.service" /etc/systemd/system/bar-replay.service
	systemctl daemon-reload
	echo "[$(ts)] unit bar-replay.service diperbarui"
fi

systemctl restart bar-replay

# Self-update skrip ini untuk run berikutnya (mv = atomik → run saat ini aman).
install -m 0755 "$REPO/deploy/luna-deploy.sh" /tmp/luna-deploy.new
mv /tmp/luna-deploy.new "$RUNTIME/luna-deploy.sh"

echo "[$(ts)] deploy OK @ $(git rev-parse --short HEAD) — bar-replay: $(systemctl is-active bar-replay)"
