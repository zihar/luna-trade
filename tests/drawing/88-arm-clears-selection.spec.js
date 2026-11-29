// T10 — meng-arm tool gambar baru MENGOSONGKAN seleksi lama, sama seperti TradingView
// (terverifikasi 2026-11-27, lihat memory drawing-tools-gap-backlog).
//
// Diperiksa di dua lapis: `selectedId` Luna DAN state seleksi klinecharts
// (OverlayStore.getClickInstanceInfo) — yang kedua yang menggambar handle; mengosongkan
// selectedId saja meninggalkan handle objek lama tetap tampil.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, armTool, hoverableSpot } = require('../helpers/draw');
const { chartRect } = require('../helpers/chart');

const kcSelected = (page) => page.evaluate(() => {
  const i = chart.getChartStore().getOverlayStore().getClickInstanceInfo();
  return (i && i.instance && i.instance.id) || null;
});

async function selectByClick(page, obj, rect) {
  const spot = await hoverableSpot(page, obj, rect);
  expect(spot, 'objek harus bisa di-hover').not.toBeNull();
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => selectedId)).toBe(obj.id);
  return spot;
}

test('arm tool baru → seleksi objek lama kosong (Luna + klinecharts)', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  await selectByClick(page, obj, rect);
  expect(await kcSelected(page)).toBe(obj.id);

  await armTool(page, 'rect');
  expect(await page.evaluate(() => selectedId), 'selectedId harus kosong setelah arm').toBeNull();
  expect(await kcSelected(page), 'seleksi klinecharts (handle) harus kosong setelah arm').toBeNull();
  assertNoPageErrors(page);
});

test('arm tool baru → seleksi ganda ikut kosong', async ({ page }) => {
  await gotoApp(page);
  const rect0 = await chartRect(page);
  const a = (await drawTool(page, 'trendline', { targets: [{ x: rect0.width * 0.3, y: rect0.height * 0.3 }, { x: rect0.width * 0.45, y: rect0.height * 0.2 }] })).obj;
  const { obj: b, rect } = await drawTool(page, 'trendline', { targets: [{ x: rect0.width * 0.3, y: rect0.height * 0.7 }, { x: rect0.width * 0.45, y: rect0.height * 0.6 }] });
  await selectByClick(page, a, rect);
  const spotB = await hoverableSpot(page, b, rect);
  expect(spotB).not.toBeNull();
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.keyboard.down(mod);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up(mod);
  await expect.poll(() => page.evaluate(() => multiSel.size)).toBe(2);

  await armTool(page, 'rect');
  await expect.poll(() => page.evaluate(() => multiSel.size)).toBe(0);
  expect(await page.evaluate(() => selectedId)).toBeNull();
  assertNoPageErrors(page);
});
