// Tab Visibility editor indikator (TV "Visibility on intervals"): aturan rentang per satuan TF,
// UI & aturan sama dengan objek gambar; diterapkan ulang tiap ganti TF dan tersimpan.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const indVisibleOnChart = (page, name) =>
  page.evaluate((n) => chart.getIndicatorByPaneId(activeInd[n], n).visible, name);

test('Visibility: uncheck Minutes → RSI hilang di M15, tampil lagi di H1; tersimpan; Reset memulihkan', async ({ page }) => {
  await gotoApp(page);
  expect(await page.evaluate(() => currentTF)).toMatch(/^M\d+$/);
  await page.evaluate(() => addInd('RSI'));
  await page.evaluate(() => openIndEditor('RSI'));
  const m = page.locator('.dmodal-scrim.show .ind-editor');
  await expect(m.locator('.dm-tab')).toHaveText(['Inputs', 'Style', 'Visibility']);
  await m.locator('.dm-tab', { hasText: 'Visibility' }).click();
  await expect(m.locator('.tv-row')).toHaveCount(5);
  await m.locator('.tv-row[data-u="m"] .tv-on').uncheck();
  expect(await indVisibleOnChart(page, 'RSI')).toBe(false);
  await expect(page.locator('.ind-leg[data-leg="RSI"]')).toHaveClass(/tf-off/);
  await expect(page.locator('.ind-leg[data-leg="RSI"] .ind-leg-vals')).toBeHidden();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('br_indicators')).find((x) => x.name === 'RSI').opts.tfv);
  expect(saved.m).toBeNull();
  expect(saved.h).toEqual([1, 24]);

  await page.keyboard.press('Escape');
  await page.evaluate(async () => { await switchTF('H1'); });
  expect(await indVisibleOnChart(page, 'RSI')).toBe(true);
  await expect(page.locator('.ind-leg[data-leg="RSI"]')).not.toHaveClass(/hidden/);

  await page.evaluate(async () => { await switchTF('M15'); });
  expect(await indVisibleOnChart(page, 'RSI')).toBe(false);
  // mata legend tetap berstatus "tampil" (hide manual ≠ disembunyikan aturan interval)
  expect(await page.evaluate(() => !!hiddenInd.RSI)).toBe(false);

  await page.evaluate(() => openIndEditor('RSI', 'vis'));
  await m.locator('.ie-reset').click();
  expect(await indVisibleOnChart(page, 'RSI')).toBe(true);
  expect(await page.evaluate(() => indOpts.RSI)).toBeUndefined();
  assertNoPageErrors(page);
});

test('Visibility tersimpan diterapkan saat boot', async ({ page }) => {
  await gotoApp(page, {
    beforeGoto: (p) =>
      p.addInitScript(() => localStorage.setItem('br_indicators', JSON.stringify([
        { name: 'MACD', ver: 1, calcParams: null, opts: { tfv: { m: null, h: [1, 24], d: [1, 366], w: [1, 52], mo: [1, 12] } } },
      ]))),
  });
  expect(await page.evaluate(() => currentTF)).toMatch(/^M\d+$/);
  expect(await indVisibleOnChart(page, 'MACD')).toBe(false);
  await expect(page.locator('.ind-leg[data-leg="MACD"]')).toHaveClass(/tf-off/);
  assertNoPageErrors(page);
});
