// Penjaga peta kategori tes (tests/areas.js, dipakai scripts/test-affected.js).
// Tak membuka browser: hanya memeriksa peta tetap lengkap saat file/spec baru ditambah.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { ALWAYS, SKIP, AREAS } = require('../areas');
const { select, allSpecs, globRe, checksFor } = require('../../scripts/test-affected');

const ROOT = path.resolve(__dirname, '../..');
const m = (f, globs) => globs.some((g) => globRe(g).test(f));
const srcFiles = () => ['js', 'css', 'site'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((n) => /\.(js|css)$/.test(n)).map((n) => `${d}/${n}`));
const testFiles = () => fs.readdirSync(path.join(ROOT, 'tests'), { recursive: true }).map((n) => `tests/${n}`);

test('setiap js/*.js & css/*.css terpetakan (minimal satu area)', () => {
  const lost = srcFiles().filter((f) => !Object.values(AREAS).some((a) => m(f, a.src)));
  expect(lost, 'tambahkan ke tests/areas.js').toEqual([]);
});

test('setiap spec hermetik masuk minimal satu area', () => {
  const lost = allSpecs().filter((s) => !s.startsWith('tests/integration/') && !ALWAYS.includes(s)
    && s !== 'tests/smoke/test-areas.spec.js' && !Object.values(AREAS).some((a) => m(s, a.specs)));
  expect(lost, 'tambahkan ke specs salah satu area di tests/areas.js').toEqual([]);
});

test('setiap glob specs/src area cocok dengan minimal satu file (tak ada yang basi)', () => {
  const specs = allSpecs(), src = srcFiles().concat(['index.html', 'landing.html', 'privacy.html', 'manifest.json', 'sw.js', 'playwright.config.js', 'package.json', 'package-lock.json']
    .filter((f) => fs.existsSync(path.join(ROOT, f))), testFiles());
  const stale = [];
  Object.entries(AREAS).forEach(([a, d]) => {
    d.specs.forEach((g) => { if (!specs.some((s) => globRe(g).test(s))) stale.push(`${a}.specs ${g}`); });
    d.src.forEach((g) => { if (!src.some((s) => globRe(g).test(s))) stale.push(`${a}.src ${g}`); });
  });
  ALWAYS.forEach((s) => { if (!fs.existsSync(path.join(ROOT, s))) stale.push(`ALWAYS ${s}`); });
  expect(stale).toEqual([]);
});

test('pemilihan: indikator → spec indikator + penjaga; inti → wakil tiap area, bukan penuh; Go/docs → none; tak terpetakan → penuh', () => {
  const ind = select(['js/ind-tv.js']);
  expect(ind.mode).toBe('some');
  expect(ind.specs).toEqual(expect.arrayContaining(['tests/smoke/ind-tv.spec.js', ...ALWAYS]));
  expect(ind.specs.some((s) => s.startsWith('tests/drawing/'))).toBe(false);
  const total = allSpecs().length;
  ['js/util.js', 'js/state.js', 'index.html', 'package.json', 'tests/helpers/app.js'].forEach((f) => {
    const r = select([f]);
    expect(r.mode, f).toBe('some');
    expect(r.specs.length, `${f}: suite penuh hanya di workflow Release`).toBeLessThan(total / 2);
  });
  expect(select(['js/util.js']).specs).toEqual(expect.arrayContaining(
    ['tests/drawing/87-beyond-loaded-range.spec.js', 'tests/smoke/draw-cross-tf.spec.js']));
  expect(select(['api.go', 'docs/x.md']).mode).toBe('none');
  expect(select(['js/fitur-baru-belum-dipetakan.js']).mode).toBe('all');
  expect(select(['tests/smoke/toast.spec.js']).specs).toContain('tests/smoke/toast.spec.js');
  expect(SKIP.length).toBeGreaterThan(0);
});

test('peta tes berubah → penjaga peta jalan; Go/rilis → pemeriksaan non-e2e', () => {
  expect(select(['tests/areas.js']).specs).toContain('tests/smoke/test-areas.spec.js');
  expect(select(['scripts/test-affected.js']).specs).toContain('tests/smoke/test-areas.spec.js');
  expect(checksFor(['api.go']).map((c) => c[0])).toEqual(['go']);
  expect(checksFor(['.github/workflows/release.yml']).map((c) => c[0])).toEqual(['penjaga rilis']);
  expect(checksFor(['js/ind-tv.js'])).toEqual([]);
});
