// Legend OHLC di chart sempit (ponsel potret). Nama instrumen + O/H/L/C + change tak muat satu
// baris di plot ~346px → dulu terbungkus jadi 5 baris bertumpuk & terpotong. Kini (js/chart-legend.js)
// OHLC pindah ke baris kedua dari kiri & change hanya persen; kembali sebaris saat chart lebar
// (rotasi ke landscape).
const { test, expect, devices } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const iphone = devices['iPhone 13'];

const legendState = (page) => page.evaluate(() => {
  const t = chart.getStyles().candle.tooltip;
  const row = t.custom({ current: { open: 1, high: 2, low: 0.5, close: 1.5 }, prev: { close: 1 } });
  return { stacked: chartLegendStacked, left: t.offsetLeft, top: t.offsetTop, chg: row[4].value.text };
});

test.describe('ponsel potret', () => {
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

  test('OHLC di baris kedua, change ringkas; kembali sebaris saat landscape', async ({ page }) => {
    await gotoApp(page);
    await expect.poll(() => page.evaluate(() => chartLegendStacked)).toBe(true);
    const s = await legendState(page);
    expect(s.left, 'OHLC mulai dari kiri, bukan di kanan nama').toBeLessThan(30);
    expect(s.top, 'OHLC di bawah baris nama').toBeGreaterThan(24);
    expect(s.chg, 'change hanya persen').toBe('+50.00%');

    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => page.evaluate(() => chartLegendStacked)).toBe(false);
    const l = await legendState(page);
    expect(l.left, 'landscape: OHLC sebaris di kanan nama').toBeGreaterThan(100);
    expect(l.top).toBe(11);
    expect(l.chg).toBe('+0.50000 (+50.00%)');
    assertNoPageErrors(page);
  });
});

test('desktop: legend tetap satu baris (tak berubah)', async ({ page }) => {
  await gotoApp(page);
  const s = await legendState(page);
  expect(s.stacked).toBe(false);
  expect(s.left).toBeGreaterThan(100);
  expect(s.top).toBe(11);
  assertNoPageErrors(page);
});
