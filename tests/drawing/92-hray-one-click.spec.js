// T7 (TradingView): Horizontal Ray selesai dgn SATU klik dan selalu mengarah ke KANAN.
// Model data tetap 2 titik (titik ke-2 = penentu arah, harga sama) supaya alert, tab Coordinates,
// dan gambar tersimpan lama tetap bekerja.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, toPixels } = require('../helpers/chart');
const { armTool, clickAt, overlays, CLICK_GAP_MS } = require('../helpers/draw');

test('horizontalRayLine: satu klik → objek jadi, 2 titik berharga sama, arah ke kanan', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  await armTool(page, 'horizontalRayLine');
  await clickAt(page, rect, { x: Math.round(rect.width * 0.5), y: Math.round(rect.height * 0.45) });
  await page.waitForTimeout(CLICK_GAP_MS);

  await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
  const objs = await overlays(page);
  expect(objs.length).toBe(1);
  const o = objs[0];
  expect(o.points.length, 'model 2 titik dipertahankan').toBe(2);
  expect(o.points[1].value).toBeCloseTo(o.points[0].value, 9);
  const px = await toPixels(page, o.points);
  expect(px[1].x, 'titik penentu arah harus di kanan jangkar').toBeGreaterThan(px[0].x);

  // Garis yang dirender memanjang ke tepi kanan pane
  const reach = await page.evaluate((id) => {
    const ov = chart.getOverlayById(id), C = klinecharts.getOverlayClass(ov.name);
    const figs = new C({}).createPointFigures({ overlay: ov, coordinates: [{ x: 100, y: 50 }, { x: 160, y: 50 }], bounding: { width: 800, height: 400 } });
    const ln = figs.find((f) => f.type === 'line');
    return ln.attrs.coordinates.map((c) => c.x);
  }, o.id);
  expect(reach).toEqual([100, 800]);
  assertNoPageErrors(page);
});

test('horizontalRayLine tersimpan lama yg mengarah ke KIRI tetap ke kiri', async ({ page }) => {
  await gotoApp(page);
  const reach = await page.evaluate(() => {
    const C = klinecharts.getOverlayClass('horizontalRayLine');
    const figs = new C({}).createPointFigures({ overlay: { id: 'x', name: 'horizontalRayLine', points: [] }, coordinates: [{ x: 300, y: 50 }, { x: 200, y: 50 }], bounding: { width: 800, height: 400 } });
    return figs.find((f) => f.type === 'line').attrs.coordinates.map((c) => c.x);
  });
  expect(reach).toEqual([300, 0]);
  assertNoPageErrors(page);
});
