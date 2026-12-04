// T7 (TradingView): Ellipse = 3 klik — klik 1 & 2 ujung sumbu (boleh miring), klik 3 tinggi (jarak
// tegak lurus ke sumbu). Selama 2 titik hanya garis sumbu. Setelah jadi: 4 handle DI KURVA (ujung kedua
// sumbu). Seret P0/P1 memutar sumbu (tinggi tetap); seret P2/P3 mengubah tinggi saja, simetris.
// Shift saat klik ke-2: sumbu terkunci 45° dan objek langsung jadi lingkaran.
// Ellipse tersimpan lama (2 titik = sudut kotak pembatas) tak dimigrasi.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, toPixels } = require('../helpers/chart');
const { armTool, clickAt, overlays, hoverableSpot, dragPoint, CLICK_GAP_MS } = require('../helpers/draw');

const figsOf = (page, ov, coords) => page.evaluate(({ ov, coords }) => {
  const C = klinecharts.getOverlayClass('ellipse');
  return new C({}).createPointFigures({ overlay: ov, coordinates: coords, bounding: { width: 800, height: 400 } })
    .map((f) => ({ type: f.type, ignore: !!f.ignoreEvent, pts: f.attrs.coordinates }));
}, { ov, coords });

/** Geometri piksel dari 4 titik: pusat, setengah sumbu a (P0–P1) & b (P2–P3), sudut. */
function geo(px) {
  const c = { x: (px[0].x + px[1].x) / 2, y: (px[0].y + px[1].y) / 2 };
  const a = Math.hypot(px[1].x - px[0].x, px[1].y - px[0].y) / 2;
  const b = Math.hypot(px[3].x - px[2].x, px[3].y - px[2].y) / 2;
  const ang = Math.atan2(px[1].y - px[0].y, px[1].x - px[0].x);
  const ux = Math.cos(ang), uy = Math.sin(ang);
  const perp = Math.abs((px[2].x - c.x) * ux + (px[2].y - c.y) * uy);   // P2 harus tegak lurus di pusat
  return { c, a, b, ang, perp };
}

async function draw3(page, rect, P) {
  await armTool(page, 'ellipse');
  for (const p of P) { await clickAt(page, rect, p); await page.waitForTimeout(CLICK_GAP_MS); }
  await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
  return (await overlays(page))[0];
}
const at = (rect, fx, fy) => ({ x: Math.round(rect.width * fx), y: Math.round(rect.height * fy) });

test('ellipse: 3 klik → 4 handle DI KURVA (ujung kedua sumbu); klik ke-2 belum menyelesaikan', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const P = [at(rect, 0.35, 0.5), at(rect, 0.6, 0.4), at(rect, 0.52, 0.28)];
  await armTool(page, 'ellipse');
  await clickAt(page, rect, P[0]); await page.waitForTimeout(CLICK_GAP_MS);
  await clickAt(page, rect, P[1]); await page.waitForTimeout(CLICK_GAP_MS);
  expect(await page.evaluate(() => inProgressId != null), 'klik ke-2 tak boleh menyelesaikan').toBe(true);
  await clickAt(page, rect, P[2]); await page.waitForTimeout(CLICK_GAP_MS);
  await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
  const o = (await overlays(page))[0];
  expect(o.points.length).toBe(4);
  const px = await toPixels(page, o.points);
  const g = geo(px);
  expect(g.perp, 'P2 di garis tegak lurus lewat pusat').toBeLessThanOrEqual(1.5);
  expect(Math.hypot(px[2].x + px[3].x - 2 * g.c.x, px[2].y + px[3].y - 2 * g.c.y), 'P2/P3 simetris').toBeLessThanOrEqual(1.5);
  // tinggi = jarak tegak lurus klik ke-3 ke sumbu
  const L = 2 * g.a, h = Math.abs((P[1].x - P[0].x) * (P[2].y - P[0].y) - (P[1].y - P[0].y) * (P[2].x - P[0].x)) / L;
  expect(Math.abs(g.b - h)).toBeLessThanOrEqual(3);

  // ujung sumbu di kurva → bisa di-hover; pusat bukan area hit (#258)
  await page.mouse.move(rect.x + px[2].x, rect.y + px[2].y, { steps: 4 });
  expect(await page.evaluate((id) => hoverId === id, o.id)).toBe(true);
  // terpilih: hanya label "+ Add text" di pusat yang bisa diklik, isi ellipse di luarnya tidak
  await page.mouse.move(rect.x + 5, rect.y + 5, { steps: 2 });
  await page.mouse.move(rect.x + g.c.x, rect.y + g.c.y + 30);
  expect(await page.evaluate((id) => [selectedId === id, hoverId === id], o.id), 'isi ellipse di luar label bukan area hit').toEqual([true, false]);
  await page.mouse.move(rect.x + 5, rect.y + 5, { steps: 2 });
  await page.evaluate(() => deselectOverlay());
  await page.waitForTimeout(100);
  await page.mouse.move(rect.x + g.c.x, rect.y + g.c.y);
  expect(await page.evaluate((id) => hoverId === id, o.id), 'pusat ellipse bukan area hit').toBe(false);
  assertNoPageErrors(page);
});

test('ellipse: seret P1 memutar sumbu (tinggi tetap); seret P2 hanya mengubah tinggi, simetris', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const o = await draw3(page, rect, [at(rect, 0.35, 0.5), at(rect, 0.6, 0.5), at(rect, 0.47, 0.35)]);
  let px = await toPixels(page, o.points);
  const g0 = geo(px);
  await page.evaluate((id) => selectPastedOverlay(id), o.id);

  // P1 → naik 80px: sumbu berputar, P0 diam, tinggi tetap
  await dragPoint(page, rect, px[1], { x: px[1].x, y: px[1].y - 80 });
  px = await toPixels(page, (await overlays(page))[0].points);
  const g1 = geo(px);
  expect(Math.hypot(px[0].x - (await toPixels(page, o.points))[0].x, 0), 'P0 diam').toBeLessThanOrEqual(1.5);
  expect(Math.abs(g1.ang - g0.ang), 'sumbu berputar').toBeGreaterThan(0.2);
  expect(Math.abs(g1.b - g0.b), 'tinggi dipertahankan (dihitung dari geometri awal seret, tak menumpuk)').toBeLessThanOrEqual(1.5);
  expect(g1.perp).toBeLessThanOrEqual(1.5);

  // P2 → ditarik menjauh + digeser sejajar sumbu: hanya tinggi berubah, P0/P1 diam
  const ux = Math.cos(g1.ang), uy = Math.sin(g1.ang), nx = -uy, ny = ux;
  const side = Math.sign((px[2].x - g1.c.x) * nx + (px[2].y - g1.c.y) * ny) || 1;
  const to = { x: px[2].x + side * nx * 40 + ux * 30, y: px[2].y + side * ny * 40 + uy * 30 };
  await dragPoint(page, rect, px[2], to);
  const px2 = await toPixels(page, (await overlays(page))[0].points);
  const g2 = geo(px2);
  expect(Math.abs(g2.b - (g1.b + 40)), 'tinggi bertambah sejauh proyeksi tegak lurus').toBeLessThanOrEqual(4);
  expect(Math.hypot(px2[0].x - px[0].x, px2[0].y - px[0].y) + Math.hypot(px2[1].x - px[1].x, px2[1].y - px[1].y), 'sumbu diam').toBeLessThanOrEqual(3);
  expect(g2.perp, 'P2 tetap di garis tegak lurus (geser sejajar diabaikan)').toBeLessThanOrEqual(1.5);
  assertNoPageErrors(page);
});

test('ellipse: Shift-klik ke-2 → sumbu terkunci 45° dan langsung jadi lingkaran', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const p1 = at(rect, 0.35, 0.5), p2 = { x: p1.x + 200, y: p1.y - 22 };   // ≈ -6°, harus jadi 0°
  await armTool(page, 'ellipse');
  await clickAt(page, rect, p1); await page.waitForTimeout(CLICK_GAP_MS);
  await page.keyboard.down('Shift');
  await page.mouse.move(rect.x + p2.x, rect.y + p2.y, { steps: 6 });
  await page.waitForTimeout(80);
  await clickAt(page, rect, p2);
  await page.waitForTimeout(CLICK_GAP_MS);
  await page.keyboard.up('Shift');
  await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
  const o = (await overlays(page))[0];
  expect(o.points.length).toBe(4);
  const g = geo(await toPixels(page, o.points));
  expect(Math.abs(g.ang) * 180 / Math.PI, 'sumbu horizontal (kelipatan 45°)').toBeLessThanOrEqual(1);
  expect(Math.abs(g.b - g.a), 'lingkaran: kedua sumbu sama').toBeLessThanOrEqual(3);
  assertNoPageErrors(page);
});

test('ellipse: Esc dgn 2 titik membatalkan (TV)', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  await armTool(page, 'ellipse');
  await clickAt(page, rect, at(rect, 0.35, 0.5)); await page.waitForTimeout(CLICK_GAP_MS);
  await clickAt(page, rect, at(rect, 0.6, 0.4)); await page.waitForTimeout(CLICK_GAP_MS);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
  expect((await overlays(page)).length).toBe(0);
  assertNoPageErrors(page);
});

test('ellipse renderer: 4 titik = diameter sekawan; 2 titik saat menggambar = garis sumbu', async ({ page }) => {
  await gotoApp(page);
  // sumbu (100,100)→(300,200); ujung sumbu lain ±50px tegak lurus
  const L = Math.hypot(200, 100), nx = -100 / L, ny = 200 / L, c = { x: 200, y: 150 };
  const q2 = { x: c.x + nx * 50, y: c.y + ny * 50 }, q3 = { x: c.x - nx * 50, y: c.y - ny * 50 };
  const figs = await figsOf(page, { id: 'e1', name: 'ellipse', points: [] }, [{ x: 100, y: 100 }, { x: 300, y: 200 }, q2, q3]);
  const poly = figs.find((f) => f.type === 'polygon');
  expect(poly.ignore, 'isi bukan area hit').toBe(true);
  expect(figs.some((f) => f.type === 'line' && !f.ignore), 'tepi = area hit').toBe(true);
  const ux = 200 / L, uy = 100 / L;
  for (const p of poly.pts) {
    const dx = p.x - c.x, dy = p.y - c.y, u = dx * ux + dy * uy, v = dx * nx + dy * ny;
    expect((u / (L / 2)) ** 2 + (v / 50) ** 2).toBeCloseTo(1, 3);
  }
  await page.evaluate(() => { inProgressId = 'e2'; });
  const f2 = await figsOf(page, { id: 'e2', name: 'ellipse', points: [] }, [{ x: 100, y: 100 }, { x: 300, y: 200 }]);
  await page.evaluate(() => { inProgressId = null; });
  expect(f2.map((f) => f.type)).toEqual(['line']);
  assertNoPageErrors(page);
});

test('ellipse tersimpan lama 2 titik tetap kotak pembatas', async ({ page }) => {
  await gotoApp(page);
  const figs = await figsOf(page, { id: 'old', name: 'ellipse', points: [] }, [{ x: 100, y: 100 }, { x: 300, y: 200 }]);
  const poly = figs.find((f) => f.type === 'polygon');
  const xs = poly.pts.map((p) => p.x), ys = poly.pts.map((p) => p.y);
  expect(Math.min(...xs)).toBeCloseTo(100, 0); expect(Math.max(...xs)).toBeCloseTo(300, 0);
  expect(Math.min(...ys)).toBeCloseTo(100, 0); expect(Math.max(...ys)).toBeCloseTo(200, 0);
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

test('ellipse: seret P1 + Shift → sumbu terkunci 45° & jadi lingkaran; P2 + Shift tak berefek (TV R1)', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const o = await draw3(page, rect, [at(rect, 0.35, 0.5), at(rect, 0.6, 0.5), at(rect, 0.47, 0.42)]);
  let px = await toPixels(page, o.points);
  await page.evaluate((id) => selectPastedOverlay(id), o.id);

  // P1 ke arah ~-17° (bukan kelipatan 45) dgn Shift → 0°, b = a
  await page.keyboard.down('Shift');
  await dragPoint(page, rect, px[1], { x: px[1].x + 20, y: px[1].y - 70 });
  await page.keyboard.up('Shift');
  px = await toPixels(page, (await overlays(page))[0].points);
  const g1 = geo(px);
  const deg = (g1.ang * 180) / Math.PI;
  expect(Math.abs(deg - Math.round(deg / 45) * 45), `sudut sumbu ${deg}° tak terkunci 45°`).toBeLessThanOrEqual(1);
  expect(Math.abs(g1.b - g1.a), `bukan lingkaran: a=${g1.a} b=${g1.b}`).toBeLessThanOrEqual(3);

  // P2 + Shift: hanya tinggi berubah (sama seperti tanpa Shift) → tak lagi lingkaran
  const ux = Math.cos(g1.ang), uy = Math.sin(g1.ang), nx = -uy, ny = ux;
  const side = Math.sign((px[2].x - g1.c.x) * nx + (px[2].y - g1.c.y) * ny) || 1;
  await page.keyboard.down('Shift');
  await dragPoint(page, rect, px[2], { x: px[2].x + side * nx * 30, y: px[2].y + side * ny * 30 });
  await page.keyboard.up('Shift');
  const g2 = geo(await toPixels(page, (await overlays(page))[0].points));
  expect(Math.abs(g2.b - (g1.b + 30)), 'P2 + Shift harus tetap bebas').toBeLessThanOrEqual(4);
  assertNoPageErrors(page);
});
