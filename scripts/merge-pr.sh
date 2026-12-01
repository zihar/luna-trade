#!/usr/bin/env bash
# Merge PR lewat jalur yang aman: tak ada check merah/pending, tak konflik, tak ketinggalan main.
#
# Kenapa ini ada: branch protection GitHub (dan rulesets) menolak dipasang di repo PRIVATE tanpa
# GitHub Pro — `PUT /branches/main/protection` dan `POST /rulesets` sama-sama balas HTTP 403.
# Skrip ini bukan penegakan (tombol Merge di github.com tetap ada); ia membuat jalur yang biasa
# dipakai (CLI, termasuk oleh agent) tak bisa meloloskan PR bermasalah secara tak sengaja.
#
# Sejak 2026-12-01 PR TAK menjalankan CI sama sekali (hemat menit Actions — akun GitHub Free):
# tes PR dijalankan di laptop (`npm run test:affected`, hasilnya ditulis di deskripsi PR), dan
# suite PENUH + go test dijalankan workflow Release sebelum go-live. Karena itu skrip ini tak lagi
# MEWAJIBKAN check tertentu (scripts/required-checks.txt kini hanya dibaca Release). Yang diperiksa:
#
#   1. Tak ada check yang merah atau masih pending — kalau suatu saat ada workflow PR lagi, ia tetap
#      bergigi ("belum tahu" bukan "aman").
#   2. Branch tidak BEHIND main (padanan "Require branches to be up to date"). Ini bukan formalitas:
#      PR #151 & #152 masing-masing hijau di basis berbeda, dan gabungannya belum pernah dijalankan
#      siapa pun. Setelah `gh pr update-branch`, jalankan lagi tes terdampak di lokal.
#   3. PR bertumpuk: PR lain yang base-nya branch PR ini di-retarget ke main DULU. Kalau tidak,
#      `--delete-branch` menghapus base mereka dan GitHub menutup PR itu (dan PR tertutup yang
#      head-nya lalu di-force-push tak bisa dibuka lagi — terjadi pada #303, 2026-12-01).
#
# Pakai:  scripts/merge-pr.sh <nomor-PR>
set -euo pipefail

pr="${1:-}"
if [ -z "$pr" ]; then echo "pakai: $0 <nomor-PR>" >&2; exit 2; fi

info=$(gh pr view "$pr" --json state,mergeStateStatus,isDraft,headRefName,baseRefName \
  --jq '"\(.state) \(.mergeStateStatus) \(.isDraft) \(.headRefName) \(.baseRefName)"')
read -r pr_state merge_state is_draft head base <<<"$info"

[ "$pr_state" = "OPEN" ] || { echo "PR #$pr statusnya $pr_state — tak ada yang di-merge." >&2; exit 1; }
[ "$is_draft" = "false" ] || { echo "PR #$pr masih draft." >&2; exit 1; }
[ "$base" = "main" ] || { echo "PR #$pr base-nya '$base', bukan main — merge induknya dulu." >&2; exit 1; }

echo "== check PR #$pr"
checks=$(gh pr checks "$pr" --json name,state,bucket 2>/dev/null || echo '[]')
printf '%s' "$checks" | jq -r '.[] | "  \(.name): \(.state)"' 2>/dev/null || true
buruk=$(printf '%s' "$checks" | jq -r '[.[] | select(.bucket=="fail" or .bucket=="pending")] | map("\(.name) (\(.bucket))") | join(", ")')
if [ -n "$buruk" ]; then echo "DITOLAK: check belum hijau: $buruk" >&2; exit 1; fi

if [ "$merge_state" = "BEHIND" ]; then
  echo
  echo "DITOLAK: branch ketinggalan dari main — gabungannya dengan main belum pernah diuji." >&2
  echo "         Jalankan:  gh pr update-branch $pr  (atau rebase), tes terdampak lagi, lalu ulangi." >&2
  exit 1
fi
if [ "$merge_state" = "DIRTY" ]; then
  echo; echo "DITOLAK: ada konflik yang harus diselesaikan lebih dulu." >&2; exit 1
fi

anak=$(gh pr list --state open --base "$head" --json number --jq '.[].number')
for n in $anak; do
  echo "PR bertumpuk #$n (base $head) → di-retarget ke main sebelum branch dihapus"
  gh pr edit "$n" --base main >/dev/null
done

echo
echo "== tak ada check merah & branch tidak ketinggalan → merge"
gh pr merge "$pr" --merge --delete-branch
