// Tombol ⋯ toolbar (ponsel) = menu chart, pengganti klik kanan area kosong yang tak ada di sentuhan
// (tekan lama di area kosong = crosshair, ikut TradingView mobile). Item dibagi dengan menu klik kanan
// desktop lewat chartMenuItems() di js/context-menu.js.

const { test, expect, devices } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect } = require('../helpers/chart');

const iphone = devices['iPhone 13'];

test.describe('ponsel', () => {
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

  test('⋯ membuka menu chart; item sama dengan klik kanan desktop', async ({ page }) => {
    await gotoApp(page);
    const btn = page.locator('#chartMoreBtn');
    await btn.scrollIntoViewIfNeeded();
    await expect(btn).toBeVisible();
    await btn.click();
    const menu = page.locator('.ctxmenu');
    await expect(menu).toBeVisible();
    const labels = await menu.locator(':scope > .ctxitem').allInnerTexts();
    expect(labels[0]).toMatch(/^🔔 Create alert at \d/);
    expect(labels.some((l) => l.startsWith('📋 Paste drawing'))).toBe(true);
    expect(labels).toContain('↺ Reset chart view');
    expect(labels[labels.length - 1]).toBe('⚙ Chart settings');
    // menu di dalam layar
    const b = await menu.boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390 + 1);
    // ketuk lagi → tutup (toggle)
    await btn.click();
    await expect(menu).toBeHidden();
    assertNoPageErrors(page);
  });

  test('tanpa crosshair: harga alert = close bar terakhir', async ({ page }) => {
    await gotoApp(page);
    const last = await page.evaluate(() => { const d = chart.getDataList(); return (+d[d.length - 1].close).toFixed(priceDecimals()); });
    await page.locator('#chartMoreBtn').click();
    await expect(page.locator('.ctxmenu .ctxitem').first()).toHaveText(`🔔 Create alert at ${last}`);
  });

  test('crosshair dari tap di chart → harga alert = harga di bawah jari', async ({ page }) => {
    await gotoApp(page);
    const r = await chartRect(page);
    const y = r.y + r.height * 0.3;
    await page.touchscreen.tap(r.x + r.width * 0.4, y);
    await page.waitForTimeout(200);
    const expected = await page.evaluate((yy) => (+pxToValue(yy)).toFixed(priceDecimals()), y - r.y);
    await page.locator('#chartMoreBtn').click();
    await expect(page.locator('.ctxmenu .ctxitem').first()).toHaveText(`🔔 Create alert at ${expected}`);
    // item alert langsung membuat alert di harga itu (sama dgn klik kanan desktop)
    const n0 = await page.evaluate(() => alerts.length);
    await page.locator('.ctxmenu .ctxitem').first().click();
    await expect.poll(() => page.evaluate(() => alerts.length)).toBe(n0 + 1);
    expect(await page.evaluate(() => (+alerts[alerts.length - 1].price).toFixed(priceDecimals()))).toBe(expected);
  });
});

test.describe('desktop', () => {
  test('⋯ tersembunyi; klik kanan area kosong tetap menu chart yang sama', async ({ page }) => {
    await gotoApp(page);
    await expect(page.locator('#chartMoreBtn')).toBeHidden();
    const r = await chartRect(page);
    await page.mouse.click(r.x + r.width * 0.3, r.y + r.height * 0.4, { button: 'right' });
    const labels = await page.locator('.ctxmenu > .ctxitem').allInnerTexts();
    expect(labels[0]).toMatch(/^🔔 Create alert at \d/);
    expect(labels).toContain('↺ Reset chart view');
    expect(labels[labels.length - 1]).toBe('⚙ Chart settings');
  });
});
