// Gerbang auth, cabang TAK-AUTHED — satu-satunya jalur boot yang tak pernah dieksekusi suite
// lain. Semua test menstub `/api/auth/me` → 200 (`tests/fixtures/api.js`), jadi
// `showAuthOverlay()` tak pernah dipanggil sekali pun; `tests/drawing/00-harness.spec.js`
// justru memastikan overlaynya ABSEN. Artinya seluruh isi `js/auth-overlay.js` bisa rusak dan
// suite tetap hijau.
//
// Kenapa baru sekarang: sebelum JS dipecah, throw di wilayah ini membatalkan sisa script → gagal
// keras dan tertangkap guard `pageerror` di test mana pun. Setelah dipecah jadi `<script src>`
// terpisah, kegagalan satu file TIDAK menghentikan file berikutnya — jalurnya jadi bisa mati
// senyap, jadi ia butuh testnya sendiri.
//
// `gotoApp()` tak bisa dipakai di sini: 401 berarti `bootApp()` tak dipanggil → chart tak pernah
// punya data → `waitForFunction` di `tests/helpers/app.js` timeout. Stub + navigasi dipasang manual.

const { test, expect } = require('@playwright/test');
const { installStubs } = require('../fixtures/api');
const { harnessInit } = require('../helpers/app');

const UNAUTHORIZED = {
  status: 401,
  contentType: 'application/json; charset=utf-8',
  body: JSON.stringify({ error: 'unauthorized' }),
};

/**
 * Buka aplikasi dalam keadaan tak-authed. Mengembalikan pengait untuk membalik keadaan itu
 * (`authed()`), daftar error JS, dan daftar path `/api` yang benar-benar diminta halaman.
 */
async function gotoUnauthed(page, authCfg) {
  const errors = [];
  const apiCalls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    const p = new URL(r.url()).pathname;
    if (p.startsWith('/api/')) apiCalls.push(p);
  });

  await page.addInitScript(harnessInit);
  await installStubs(page);

  // Didaftarkan SESUDAH installStubs supaya MENANG: Playwright memeriksa handler dalam urutan
  // terbalik pendaftaran, jadi `**/api/**` dari installStubs kalah di sini (lihat catatan
  // `opts.beforeGoto` di tests/helpers/app.js).
  let isAuthed = false;
  await page.route('**/api/auth/me', (route) =>
    isAuthed ? route.fallback() : route.fulfill(UNAUTHORIZED)
  );
  // Login sukses: stub sendiri karena installStubs membalas 501 untuk path tak dikenal.
  await page.route('**/api/auth/login', (route) => {
    isAuthed = true;
    return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: '{"ok":true}' });
  });

  // Kapabilitas auth (handleAuthConfig): default stub = {google:false} (dev tanpa Google).
  if (authCfg) {
    await page.route('**/api/auth/config', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(authCfg) }));
  }

  await page.goto('/chart', { waitUntil: 'domcontentloaded' });
  return { errors, apiCalls, authed: () => isAuthed };
}

test('auth gate: /api/auth/me 401 → overlay login tampil & tak ada error JS', async ({ page }) => {
  // Produksi: Google aktif, sign up email ditutup (sejak 2026-12-09 akun baru hanya lewat Google).
  const { errors } = await gotoUnauthed(page, { google: true, signup: false });

  const ov = page.locator('#authOverlay');
  await expect(ov, 'overlay login tak dibuat padahal sesi 401').toHaveCount(1);
  await expect(ov).toBeVisible();

  // Jalur utama = Google, di ATAS form email.
  await expect(page.locator('#googleBtn')).toBeVisible();
  await expect(page.locator('#googleBtn')).toContainText('Continue with Google');
  const gY = (await page.locator('#googleBtn').boundingBox()).y;
  expect(gY, 'tombol Google harus di atas form email').toBeLessThan((await page.locator('#authEmail').boundingBox()).y);
  // Teks UI wajib Inggris (CLAUDE.md "Teks UI"; docs/bug-backlog.md B3).
  await expect(page.locator('.auth-or span')).toHaveText('or sign in with email', { useInnerText: false });
  // Tak ada jalan daftar email; akun lama tetap bisa Sign in.
  await expect(page.locator('.auth-tabs')).toBeHidden();
  await expect(page.locator('#authForm .auth-name')).toBeHidden();
  await expect(page.locator('#authForm #authEmail')).toBeVisible();
  await expect(page.locator('#authForm #authPass')).toBeVisible();
  await expect(page.locator('#authSubmit')).toHaveText('Sign in');
  await expect(page.locator('#authHint')).toBeVisible();
  await expect(page.locator('#authSubmit'), 'Sign in email = aksi sekunder').toHaveClass(/secondary/);
  await expect(page.locator('#authHint')).toContainText('Continue with Google');

  expect(errors, 'error JS di halaman pada jalur tak-authed').toEqual([]);
});

test('auth gate: tanpa Google (dev/tes lokal) → tab Sign up email tersedia', async ({ page }) => {
  const { errors } = await gotoUnauthed(page, { google: false, signup: true });
  await expect(page.locator('#authOverlay')).toHaveCount(1);
  await expect(page.locator('#googleWrap')).toBeHidden();
  await expect(page.locator('#authHint')).toBeHidden();
  await expect(page.locator('.auth-tab')).toHaveText(['Sign in', 'Sign up']);
  await expect(page.locator('#authEmail')).toBeFocused();
  await page.locator('.auth-tab[data-mode="register"]').click();
  await expect(page.locator('#authForm .auth-name')).toBeVisible();
  await expect(page.locator('#authForm .auth-name')).toContainText('Name');
  await expect(page.locator('#authSubmit')).toHaveText('Sign up');
  expect(errors).toEqual([]);
});

test('auth gate: 401 tak menjalankan bootApp — nol permintaan data server', async ({ page }) => {
  const { apiCalls, errors } = await gotoUnauthed(page);
  await expect(page.locator('#authOverlay')).toHaveCount(1);

  // Inti gerbangnya: tanpa sesi valid, TAK ADA satu pun panggilan data. Kalau salah satu muncul,
  // berarti bootApp() (atau bagiannya) lolos ke halaman tak-authed.
  // /api/drawing-templates: dulu dipanggil saat modul dimuat → 401 merah di console pengunjung baru
  // (docs/bug-backlog.md B4); kini lewat bootApp.
  const forbidden = ['/api/candles', '/api/account', '/api/positions', '/api/journal', '/api/alerts',
    '/api/drawing-templates'];
  expect(
    apiCalls.filter((p) => forbidden.includes(p)),
    'ada permintaan data server padahal sesi 401 → gerbang authGate tak menahan bootApp'
  ).toEqual([]);

  expect(errors).toEqual([]);
});

test('auth gate: login sukses → reload → bootApp jalan & overlay hilang', async ({ page }) => {
  const { errors } = await gotoUnauthed(page);
  await expect(page.locator('#authOverlay')).toHaveCount(1);

  await page.locator('#authEmail').fill('e2e@luna.local');
  await page.locator('#authPass').fill('LunaTest123!');
  // Submit → POST /api/auth/login → location.reload() (js/auth-overlay.js), dan `/api/auth/me`
  // kini membalas 200 lewat stub default → cabang authed: onAuthed() + bootApp().
  await Promise.all([page.waitForLoadState('domcontentloaded'), page.locator('#authSubmit').click()]);

  // Chart benar-benar boot = data termuat (identifier polos: classic script, bukan properti window).
  await page.waitForFunction(
    () => typeof chart !== 'undefined' && chart.getDataList && chart.getDataList().length > 0,
    null,
    { timeout: 20000 }
  );
  await expect(page.locator('#authOverlay'), 'overlay masih ada setelah login sukses').toHaveCount(0);

  expect(errors, 'error JS saat transisi tak-authed → authed').toEqual([]);
});
