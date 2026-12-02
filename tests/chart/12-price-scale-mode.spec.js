// Mode skala harga ala TV (js/price-scale.js): Regular / Percent / Logarithmic + Invert.
// Hotkey ⌥P / ⌥L / ⌥I (toggle; Percent & Log saling meniadakan), menu klik-kanan SUMBU harga
// pane candle, tersimpan di localStorage, dan "Reset chart view" (⌥R) tak mengembalikannya ke Regular.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, plotWidth } = require('../helpers/chart');

const mode = (page) => page.evaluate(() => { const y = chart.getStyles().yAxis; return { type: y.type, reverse: !!y.reverse }; });

test('⌥P / ⌥L / ⌥I mengganti mode skala, toggle & saling meniadakan, bertahan reload & ⌥R', async ({ page }) => {
  await gotoApp(page);
  expect(await mode(page)).toEqual({ type: 'normal', reverse: false });

  await page.keyboard.press('Alt+L');
  expect(await mode(page)).toEqual({ type: 'log', reverse: false });
  await page.keyboard.press('Alt+P');
  expect(await mode(page), 'Percent mematikan Log').toEqual({ type: 'percentage', reverse: false });
  await page.keyboard.press('Alt+P');
  expect(await mode(page), 'Percent lagi → Regular').toEqual({ type: 'normal', reverse: false });

  // Invert: harga lebih tinggi digambar LEBIH BAWAH
  const yHiBelow = () => page.evaluate(() => {
    const h = document.getElementById('chart').getBoundingClientRect().height;
    const v = chart.convertFromPixel([{ y: 30 }, { y: h * 0.6 }], { paneId: 'candle_pane' });
    return v[0].value < v[1].value;   // nilai di ATAS layar lebih kecil = terbalik
  });
  expect(await yHiBelow()).toBe(false);
  await page.keyboard.press('Alt+I');
  expect(await mode(page)).toEqual({ type: 'normal', reverse: true });
  expect(await yHiBelow(), 'invert: high di bawah low').toBe(true);

  await page.keyboard.press('Alt+L');
  await page.keyboard.press('Alt+R');   // reset view mempertahankan mode
  expect(await mode(page)).toEqual({ type: 'log', reverse: true });

  await page.reload();
  await page.waitForFunction(() => typeof chart !== 'undefined' && chart.getDataList().length > 0);
  expect(await mode(page), 'tersimpan lintas reload').toEqual({ type: 'log', reverse: true });
  assertNoPageErrors(page);
});

test('klik kanan sumbu harga candle = menu skala; klik kanan area plot = menu biasa', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const pw = await plotWidth(page);
  const y = rect.y + rect.height * 0.3;

  await page.mouse.click(rect.x + pw + 12, y, { button: 'right' });
  const menu = page.locator('.ctxmenu');
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('Logarithmic');
  await expect(menu.locator('.ctxitem', { hasText: 'Regular' })).toContainText('✓');
  await menu.locator('.ctxitem', { hasText: 'Percent' }).click();
  expect(await mode(page)).toEqual({ type: 'percentage', reverse: false });

  await page.mouse.click(rect.x + pw + 12, y, { button: 'right' });
  await expect(menu.locator('.ctxitem', { hasText: 'Percent' })).toContainText('✓');
  await menu.locator('.ctxitem', { hasText: 'Invert scale' }).click();
  expect(await mode(page)).toEqual({ type: 'percentage', reverse: true });

  await page.mouse.click(rect.x + pw * 0.5, y, { button: 'right' });
  await expect(menu).toContainText('Reset chart view');
  await expect(menu).not.toContainText('Logarithmic');
  assertNoPageErrors(page);
});
