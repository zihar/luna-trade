// PWA: manifest valid + service worker terdaftar (syarat "Install app" di Chrome Android), SW tak
// menyentuh /api, dan shell tetap terbuka saat offline.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

test('manifest tertaut, valid, dan ikonnya ada', async ({ page, request }) => {
  await gotoApp(page);
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('/manifest.json');
  const res = await request.get(href);
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.name).toBe('Luna Trade');
  expect(m.start_url, 'ikon di HP langsung membuka aplikasi, bukan landing').toBe('/chart');
  expect(m.id, 'id JANGAN diganti: id baru = aplikasi terpasang lain bagi browser').toBe('/');
  expect(m.display).toBe('standalone');
  const sizes = m.icons.map((i) => i.sizes);
  expect(sizes).toContain('192x192');
  expect(sizes).toContain('512x512');
  expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  for (const ic of m.icons) {
    const dim = await page.evaluate((src) => new Promise((ok, no) => {
      const im = new Image(); im.onload = () => ok(`${im.naturalWidth}x${im.naturalHeight}`); im.onerror = no; im.src = src;
    }), ic.src);
    expect(dim, ic.src).toBe(ic.sizes);
  }
});

test('service worker mengontrol halaman; /api tetap lewat stub, shell terbuka offline', async ({ page, context }) => {
  await gotoApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // reload → halaman kini dikontrol SW (clients.claim + muat ulang)
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // /api tak disentuh SW → masih dicegat stub Playwright (tanpa stub, server statis menjawab 404)
  const me = await page.evaluate(() => fetch('/api/auth/me').then((r) => r.status));
  expect(me).toBe(200);
  assertNoPageErrors(page);

  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveTitle(/Luna Trade/);
  await expect(page.locator('.toolbar')).toBeAttached();
  await context.setOffline(false);
});
