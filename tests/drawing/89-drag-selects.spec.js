// T9 — menyeret badan ATAU titik objek yang belum terpilih membuat objek itu TERPILIH, sama
// seperti TradingView (terverifikasi 2026-11-27, lihat memory drawing-tools-gap-backlog).
//
// Sebelumnya seret = klik dibatalkan (klinecharts tak memancarkan click setelah gerak), jadi
// objek yang baru diseret tetap tak terpilih: handle hilang begitu kursor pergi, dan Delete /
// Ctrl+C sesudahnya tak mengenai objek yang baru saja dipindahkan.
//
// Diperiksa di dua lapis: `selectedId` Luna DAN seleksi klinecharts (getClickInstanceInfo) —
// yang kedua yang menggambar handle.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { toPixels } = require('../helpers/chart');
const { drawTool, dragPoint, hoverableSpot, overlays } = require('../helpers/draw');

const kcSelected = (page) => page.evaluate(() => {
  const i = chart.getChartStore().getOverlayStore().getClickInstanceInfo();
  return (i && i.instance && i.instance.id) || null;
});

test('seret badan garis yang tak terpilih → objek terpilih', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  expect(await page.evaluate(() => selectedId), 'prasyarat: drawTool menekan Esc → tak terpilih').toBeNull();
  const px = await toPixels(page, obj.points);
  const mid = { x: (px[0].x + px[1].x) / 2, y: (px[0].y + px[1].y) / 2 };
  await dragPoint(page, rect, mid, { x: mid.x + 60, y: mid.y + 40 });

  const after = await toPixels(page, (await overlays(page))[0].points);
  expect(Math.abs(after[0].x - px[0].x), 'badan harus benar-benar terseret').toBeGreaterThan(20);
  await expect.poll(() => page.evaluate(() => selectedId)).toBe(obj.id);
  expect(await kcSelected(page)).toBe(obj.id);
  assertNoPageErrors(page);
});

test('seret titik ujung garis yang tak terpilih → objek terpilih', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  const px = await toPixels(page, obj.points);
  await dragPoint(page, rect, px[1], { x: px[1].x + 50, y: px[1].y + 50 });
  await expect.poll(() => page.evaluate(() => selectedId)).toBe(obj.id);
  expect(await kcSelected(page)).toBe(obj.id);
  assertNoPageErrors(page);
});

test('seret objek B saat A terpilih → seleksi pindah ke B', async ({ page }) => {
  await gotoApp(page);
  const r0 = await page.evaluate(() => { const r = document.querySelector('#chart').getBoundingClientRect(); return { width: r.width, height: r.height }; });
  const { obj: a, rect } = await drawTool(page, 'trendline', { targets: [{ x: r0.width * 0.3, y: r0.height * 0.3 }, { x: r0.width * 0.45, y: r0.height * 0.2 }] });
  const { obj: b } = await drawTool(page, 'rect', { targets: [{ x: r0.width * 0.3, y: r0.height * 0.6 }, { x: r0.width * 0.45, y: r0.height * 0.75 }] });
  // pilih A dengan klik
  expect(await hoverableSpot(page, a, rect)).not.toBeNull();
  await page.mouse.down(); await page.mouse.up();
  await expect.poll(() => page.evaluate(() => selectedId)).toBe(a.id);
  // seret B lewat titik sudutnya
  const pb = await toPixels(page, b.points);
  await dragPoint(page, rect, pb[0], { x: pb[0].x - 30, y: pb[0].y - 30 });
  await expect.poll(() => page.evaluate(() => selectedId)).toBe(b.id);
  expect(await kcSelected(page)).toBe(b.id);
  assertNoPageErrors(page);
});
