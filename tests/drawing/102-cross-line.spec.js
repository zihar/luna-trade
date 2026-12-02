// Cross Line (TV, ⌥C) — js/overlays-custom.js `crossLine`. Satu klik = garis horizontal + vertikal
// lewat titik itu; waktu di-snap ke candle (BAR_ANCHOR, sama dgn Vertical Line), harga bebas.
// Dialog TV: Style · Coordinates · Visibility (tanpa Text); menu klik kanan tanpa "Add alert".
// Perilaku generik (rail, parity, persist, coords, drag, hit) ikut tergarap lewat baris TOOL_SPEC.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect } = require('../helpers/chart');
const { drawTool } = require('../helpers/draw');

test('⌥C menaruh Cross Line di kursor: waktu = candle terdekat, harga = kursor', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const px = rect.width * 0.4, py = rect.height * 0.4;
  await page.mouse.move(rect.x + px, rect.y + py, { steps: 4 });
  await page.keyboard.press('Alt+C');
  await expect.poll(() => page.evaluate(() => drawIds.length)).toBe(1);
  const r = await page.evaluate(({ px, py }) => {
    const o = chart.getOverlayById(drawIds[0]), p = o.points[0];
    const want = chart.convertFromPixel([{ x: px, y: py }], { paneId: 'candle_pane' })[0];
    const dl = chart.getDataList();
    return { name: o.name, isBar: dl.some((k) => k.timestamp === p.timestamp), dv: Math.abs(p.value - want.value),
      tick: Math.abs(chart.convertFromPixel([{ y: py + 1 }], { paneId: 'candle_pane' })[0].value - want.value) };
  }, { px, py });
  expect(r.name).toBe('crossLine');
  expect(r.isBar, 'waktu = timestamp sebuah candle').toBe(true);
  expect(r.dv, 'harga ≈ posisi kursor (≤1px)').toBeLessThanOrEqual(r.tick * 1.01);
  expect(await page.evaluate(() => inProgressId)).toBeNull();
  assertNoPageErrors(page);
});

test('dialog Cross Line: Style · Coordinates · Visibility (tanpa Text/Alert); menu tanpa Add alert', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'crossLine');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300), obj.id);
  const tabs = await page.$$eval('.dm-tab', (els) => els.map((e) => e.textContent.trim()));
  expect(tabs).toEqual(['Style', 'Coordinates', 'Visibility']);
  await page.keyboard.press('Escape');
  await page.evaluate((id) => openObjMenu(chart.getOverlayById(id), 300, 300), obj.id);
  await expect(page.locator('.ctxmenu')).toBeVisible();
  await expect(page.locator('.ctxmenu .ctxitem', { hasText: 'Add alert' })).toHaveCount(0);
  await expect(page.locator('.ctxmenu .ctxitem', { hasText: 'Settings' })).toHaveCount(1);
  assertNoPageErrors(page);
});
