// T7 (TradingView): Ellipse = 3 klik — klik 1 & 2 ujung sumbu (boleh miring), klik 3 tinggi
// (jarak tegak lurus ke sumbu). Selama 2 titik hanya garis sumbu yang tampak. Ellipse tersimpan
// lama (2 titik = sudut kotak pembatas) sengaja tidak dimigrasi dan tetap dirender seperti dulu.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, toPixels } = require('../helpers/chart');
const { armTool, clickAt, overlays, hoverableSpot, CLICK_GAP_MS } = require('../helpers/draw');

const figsOf = (page, ov, coords) => page.evaluate(({ ov, coords }) => {
  const C = klinecharts.getOverlayClass('ellipse');
  return new C({}).createPointFigures({ overlay: ov, coordinates: coords, bounding: { width: 800, height: 400 } })
    .map((f) => ({ type: f.type, ignore: !!f.ignoreEvent, pts: f.attrs.coordinates }));
}, { ov, coords });

test('ellipse: 3 klik → 3 titik; klik ke-2 belum menyelesaikan', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const P = [{ x: 0.35, y: 0.5 }, { x: 0.6, y: 0.4 }, { x: 0.5, y: 0.3 }].map((f) => ({ x: Math.round(rect.width * f.x), y: Math.round(rect.height * f.y) }));
  await armTool(page, 'ellipse');
  await clickAt(page, rect, P[0]); await page.waitForTimeout(CLICK_GAP_MS);
  await clickAt(page, rect, P[1]); await page.waitForTimeout(CLICK_GAP_MS);
  expect(await page.evaluate(() => inProgressId != null), 'klik ke-2 tak boleh menyelesaikan').toBe(true);
  await clickAt(page, rect, P[2]); await page.waitForTimeout(CLICK_GAP_MS);
  await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
  const objs = await overlays(page);
  expect(objs.length).toBe(1);
  expect(objs[0].points.length).toBe(3);

  // Ujung sumbu berada DI kurva → objek bisa di-hover di sana; interior bukan area hit (#258)
  const px = await toPixels(page, objs[0].points);
  await page.mouse.move(rect.x + px[0].x, rect.y + px[0].y, { steps: 4 });
  expect(await page.evaluate((id) => hoverId === id, objs[0].id)).toBe(true);
  const c = { x: (px[0].x + px[1].x) / 2, y: (px[0].y + px[1].y) / 2 };
  await page.mouse.move(rect.x + 5, rect.y + 5, { steps: 2 });
  await page.mouse.move(rect.x + c.x, rect.y + c.y, { steps: 4 });
  expect(await page.evaluate((id) => hoverId === id, objs[0].id), 'pusat ellipse bukan area hit').toBe(false);
  assertNoPageErrors(page);
});

test('ellipse: Esc dgn 2 titik membatalkan (TV)', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  await armTool(page, 'ellipse');
  await clickAt(page, rect, { x: Math.round(rect.width * 0.35), y: Math.round(rect.height * 0.5) }); await page.waitForTimeout(CLICK_GAP_MS);
  await clickAt(page, rect, { x: Math.round(rect.width * 0.6), y: Math.round(rect.height * 0.4) }); await page.waitForTimeout(CLICK_GAP_MS);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
  expect((await overlays(page)).length).toBe(0);
  assertNoPageErrors(page);
});

test('ellipse renderer: sumbu miring + tinggi tegak lurus; 2 titik saat menggambar = garis sumbu', async ({ page }) => {
  await gotoApp(page);
  // Sumbu (100,100)→(300,200), P3 berjarak tegak lurus 50px dari sumbu
  const L = Math.hypot(200, 100), nx = -100 / L, ny = 200 / L;
  const r = { x: 200 + nx * 50 + 30, y: 150 + ny * 50 + 15 };   // + geser SEJAJAR sumbu: tak mengubah tinggi
  const figs = await figsOf(page, { id: 'e1', name: 'ellipse', points: [] }, [{ x: 100, y: 100 }, { x: 300, y: 200 }, r]);
  const poly = figs.find((f) => f.type === 'polygon');
  expect(poly.ignore, 'isi bukan area hit').toBe(true);
  expect(figs.some((f) => f.type === 'line' && !f.ignore), 'tepi = area hit').toBe(true);
  // Setiap titik kurva memenuhi persamaan ellipse a=L/2, b=50 di sistem sumbu miring
  const ux = 200 / L, uy = 100 / L;
  for (const p of poly.pts) {
    const dx = p.x - 200, dy = p.y - 150, u = dx * ux + dy * uy, v = dx * nx + dy * ny;
    expect((u / (L / 2)) ** 2 + (v / 50) ** 2).toBeCloseTo(1, 3);
  }
  // Sedang digambar (id = inProgressId) dgn 2 titik → hanya garis sumbu
  const drawing = await page.evaluate(() => { inProgressId = 'e2'; return true; });
  expect(drawing).toBe(true);
  const f2 = await figsOf(page, { id: 'e2', name: 'ellipse', points: [] }, [{ x: 100, y: 100 }, { x: 300, y: 200 }]);
  await page.evaluate(() => { inProgressId = null; });
  expect(f2.map((f) => f.type)).toEqual(['line']);
  expect(f2[0].pts).toEqual([{ x: 100, y: 100 }, { x: 300, y: 200 }]);
  assertNoPageErrors(page);
});

test('ellipse tersimpan lama 2 titik tetap kotak pembatas', async ({ page }) => {
  await gotoApp(page);
  const figs = await figsOf(page, { id: 'old', name: 'ellipse', points: [] }, [{ x: 100, y: 100 }, { x: 300, y: 200 }]);
  const poly = figs.find((f) => f.type === 'polygon');
  const xs = poly.pts.map((p) => p.x), ys = poly.pts.map((p) => p.y);
  expect(Math.min(...xs)).toBeCloseTo(100, 0); expect(Math.max(...xs)).toBeCloseTo(300, 0);
  expect(Math.min(...ys)).toBeCloseTo(100, 0); expect(Math.max(...ys)).toBeCloseTo(200, 0);
  // Pulih dari penyimpanan dgn 2 titik → tetap 2 titik, bisa di-hover
  const rect = await chartRect(page);
  const id = await page.evaluate(() => {
    const d = chart.getDataList(), n = d.length, v = d[n - 30].close;
    buildDrawsFromArray([{ name: 'ellipse', points: [{ vt: d[n - 40].timestamp, value: v * 1.0005 }, { vt: d[n - 15].timestamp, value: v * 0.9995 }] }]);
    return drawIds[drawIds.length - 1];
  });
  const o = (await overlays(page)).find((x) => x.id === id);
  expect(o.points.length).toBe(2);
  expect(await hoverableSpot(page, o, rect), 'ellipse lama harus bisa di-hover').not.toBeNull();
  assertNoPageErrors(page);
});
