// Halaman publik (pages.go): landing `/` & kebijakan privasi `/privacy`. Syarat brand verification
// Google OAuth: homepage publik yang menjelaskan aplikasi (bukan cuma login) + tautan privacy policy.

const { test, expect } = require('@playwright/test');

const collectErrors = (page) => { const e = []; page.on('pageerror', (x) => e.push(String(x))); return e; };

test('landing: judul, CTA ke /chart, tautan privacy, tak ada error JS', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Practice the markets, one bar at a time.');
  await expect(page.locator('#lpOpen')).toHaveAttribute('href', '/chart');
  await expect(page.locator('.lp-signin')).toHaveAttribute('href', '/chart');
  await expect(page.locator('footer a[href="/privacy"]')).toBeVisible();
  // landing tak memuat aplikasi chart (tak ada panggilan /api)
  expect(errors).toEqual([]);
});

test('landing: demo replay berhenti di kursor dengan tirai masa depan', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });   // langsung keadaan akhir
  await page.goto('/');
  const st = await page.evaluate(() => {
    const bars = document.querySelectorAll('#lpChart .bar'), on = document.querySelectorAll('#lpChart .bar.on');
    const c = document.querySelector('#lpChart .curtain');
    return { total: bars.length, on: on.length, curtainW: Number(c.getAttribute('width')),
      pos: document.querySelector('#lpChart .pos').classList.contains('on') };
  });
  expect(st.total).toBeGreaterThan(30);
  expect(st.on).toBeLessThan(st.total);          // sebagian candle masih tersembunyi
  expect(st.on).toBeGreaterThan(st.total * 0.5);
  expect(st.curtainW).toBeGreaterThan(0);
  expect(st.pos).toBe(true);
});

test('landing: tanpa permintaan /api (data demo sintetis, bukan data broker)', async ({ page }) => {
  const api = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) api.push(r.url()); });
  await page.goto('/');
  await page.waitForTimeout(500);
  expect(api).toEqual([]);
});

test('landing ponsel: tanpa scroll horizontal, fitur jadi satu kolom', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const xs = await page.locator('.lp-feat').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)));
  expect(new Set(xs).size).toBe(1);
});

test('privacy: bagian wajib ada & ditautkan balik ke landing', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/privacy');
  await expect(page.locator('h1')).toHaveText('Privacy policy');
  for (const h of ['Data we receive from Google', 'How we share data', 'How long we keep data', 'Your choices', 'Contact']) {
    await expect(page.locator('h2', { hasText: h })).toBeVisible();
  }
  await expect(page.locator('a[href="https://myaccount.google.com/permissions"]')).toBeVisible();
  await expect(page.locator('footer a[href="/"]')).toBeVisible();
  expect(errors).toEqual([]);
});
