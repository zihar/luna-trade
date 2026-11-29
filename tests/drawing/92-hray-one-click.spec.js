// T7 (TradingView): Horizontal Ray = SATU klik, SATU jangkar, sinar selalu ke KANAN.
// Gambar tersimpan lama (2 titik; titik ke-2 = penentu arah, bisa ke kiri) sengaja TIDAK dimigrasi:
// tetap 2 titik, arah & baris "Bar 2" di Coordinates seperti dulu.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, toPixels } = require('../helpers/chart');
const { armTool, clickAt, overlays, dragPoint, CLICK_GAP_MS } = require('../helpers/draw');

async function drawHRay(page, rect) {
  await armTool(page, 'horizontalRayLine');
  await clickAt(page, rect, { x: Math.round(rect.width * 0.5), y: Math.round(rect.height * 0.45) });
  await page.waitForTimeout(CLICK_GAP_MS);
  await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
  const objs = await overlays(page);
  expect(objs.length).toBe(1);
  return objs[0];
}

test('horizontalRayLine: satu klik → objek jadi dgn SATU jangkar, sinar ke kanan', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const o = await drawHRay(page, rect);
  expect(o.points.length, 'satu jangkar, tanpa titik penentu arah').toBe(1);

  // Garis yang dirender (1 koordinat) memanjang dari jangkar ke tepi kanan pane
  const reach = await page.evaluate((id) => {
    const ov = chart.getOverlayById(id), C = klinecharts.getOverlayClass(ov.name);
    const figs = new C({}).createPointFigures({ overlay: ov, coordinates: [{ x: 100, y: 50 }], bounding: { width: 800, height: 400 } });
    return figs.find((f) => f.type === 'line').attrs.coordinates.map((c) => c.x);
  }, o.id);
  expect(reach).toEqual([100, 800]);

  // Alert tetap bisa: level konstan di harga jangkar
  const anc = await page.evaluate((id) => lineAnchorsOf(id), o.id);
  expect(anc).not.toBeNull();
  expect(anc.p1).toBeCloseTo(o.points[0].value, 9);
  expect(anc.p2).toBeCloseTo(o.points[0].value, 9);
  expect(anc.t2).toBeGreaterThan(anc.t1);

  // Coordinates: Price + Bar saja
  const labels = await page.evaluate((id) => coordRows(chart.getOverlayById(id)).map((r) => r.label), o.id);
  expect(labels).toEqual(['Price', 'Bar']);
  assertNoPageErrors(page);
});

test('horizontalRayLine: seret jangkar menggeser harga & waktu, tetap 1 titik', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const o = await drawHRay(page, rect);
  const [p0] = await toPixels(page, o.points);
  await dragPoint(page, rect, p0, { x: p0.x - 80, y: p0.y + 40 });
  const after = (await overlays(page))[0];
  expect(after.points.length).toBe(1);
  expect(after.points[0].value).not.toBeCloseTo(o.points[0].value, 6);
  const [q0] = await toPixels(page, after.points);
  expect(q0.x).toBeLessThan(p0.x - 40);
  assertNoPageErrors(page);
});

test('horizontalRayLine tersimpan lama 2 titik ke KIRI tetap ke kiri, Coordinates punya Bar 2', async ({ page }) => {
  await gotoApp(page);
  const reach = await page.evaluate(() => {
    const C = klinecharts.getOverlayClass('horizontalRayLine');
    const figs = new C({}).createPointFigures({ overlay: { id: 'x', name: 'horizontalRayLine', points: [] }, coordinates: [{ x: 300, y: 50 }, { x: 200, y: 50 }], bounding: { width: 800, height: 400 } });
    return figs.find((f) => f.type === 'line').attrs.coordinates.map((c) => c.x);
  });
  expect(reach).toEqual([300, 0]);
  const labels = await page.evaluate(() => {
    const d = chart.getDataList(), n = d.length;
    const id = chart.createOverlay({ name: 'horizontalRayLine', points: [
      { timestamp: d[n - 10].timestamp, value: d[n - 10].close }, { timestamp: d[n - 20].timestamp, value: d[n - 10].close }] });
    const o = chart.getOverlayById(id);
    return { n: o.points.length, rows: coordRows(o).map((r) => r.label) };
  });
  expect(labels).toEqual({ n: 2, rows: ['Price', 'Bar 1', 'Bar 2'] });
  assertNoPageErrors(page);
});
