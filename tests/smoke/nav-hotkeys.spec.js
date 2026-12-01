// Navigasi chart ala TV (js/keyboard.js), diukur di TV 2026-12-01: ⌥←/⌥→ geser ~30% lebar tampak,
// ⌥⇧←/⌥⇧→ ke bar pertama yang termuat / terbaru, ⌘↑/⌘↓ (Ctrl di Windows) zoom ~×1,25.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const vr = (page) => page.evaluate(() => { const r = chart.getVisibleRange(); return { from: r.realFrom, to: r.realTo, n: r.realTo - r.realFrom, last: chart.getDataList().length - 1 }; });

test('⌥←/⌥→ geser ~30% layar; ⌥⇧← ke bar pertama, ⌥⇧→ ke bar terbaru', async ({ page }) => {
  await gotoApp(page);
  const a = await vr(page);
  const step = Math.max(1, Math.round(a.n * 0.3));

  await page.keyboard.press('Alt+ArrowLeft');
  const b = await vr(page);
  // ±1: posisi gulir klinecharts pecahan, realFrom dibulatkan
  expect(Math.abs(b.from - (a.from - step))).toBeLessThanOrEqual(1);
  await page.keyboard.press('Alt+ArrowRight');
  expect(Math.abs((await vr(page)).from - a.from)).toBeLessThanOrEqual(1);

  // Tepi kiri memicu history-load (bar lama di-prepend, indeks bergeser) → ukur lewat TIMESTAMP bar
  // pertama sebelum menekan: ia harus tampak di tepi kiri layar.
  const ts0 = await page.evaluate(() => chart.getDataList()[0].timestamp);
  await page.keyboard.press('Alt+Shift+ArrowLeft');
  await page.waitForTimeout(300);
  const at = await page.evaluate((t) => { const r = chart.getVisibleRange(); const i = chart.getDataList().findIndex((b) => b.timestamp === t); return { i, from: r.realFrom, to: r.realTo }; }, ts0);
  expect(at.i - at.from, 'bar pertama (sebelum tekan) ada di tepi kiri').toBeLessThanOrEqual(1);
  expect(at.i).toBeGreaterThanOrEqual(at.from - 1);
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await page.waitForTimeout(150);
  const e = await vr(page);
  expect(e.to - 1, 'kembali ke bar terbaru').toBeGreaterThanOrEqual(e.last);
  expect(await page.evaluate(() => replayMode)).toBe(false);
  assertNoPageErrors(page);
});

test('Ctrl/⌘+↑ zoom in, Ctrl/⌘+↓ zoom out', async ({ page }) => {
  await gotoApp(page);
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  const a = await vr(page);
  await page.keyboard.press(`${mod}+ArrowUp`);
  const b = await vr(page);
  expect(b.n, 'zoom in = lebih sedikit bar tampak').toBeLessThan(a.n);
  expect(b.n).toBeGreaterThan(a.n * 0.7);
  await page.keyboard.press(`${mod}+ArrowDown`);
  const c = await vr(page);
  expect(Math.abs(c.n - a.n), 'zoom out mengembalikan lebar').toBeLessThanOrEqual(2);
  assertNoPageErrors(page);
});
