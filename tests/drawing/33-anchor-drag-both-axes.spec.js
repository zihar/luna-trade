// T6 — menyeret JANGKAR mengubah waktu DAN harga, seperti TradingView (terverifikasi 2026-11-27:
// "Drag jangkar Long/Short entry & Horizontal Ray: waktu DAN harga berubah").
//
//   - Horizontal Ray: jangkar (titik #0) ikut kursor di KEDUA sumbu; garis tetap horizontal
//     (semua titik ber-value sama).
//   - Long/Short: handle Entry-kiri (indeks 0) menggeser sisi kiri DAN harga Entry (kembar di
//     indeks 5 ikut). Level TP/SL tetap di harganya (yang berubah R:R), dan Entry tak boleh
//     menyeberangi TP/SL (di-clamp di antara keduanya).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { toPixels, barSpace } = require('../helpers/chart');
const { drawTool, overlays, hoverableSpot, clickAt } = require('../helpers/draw');

async function drag(page, rect, from, to) {
  await page.mouse.move(rect.x + from.x, rect.y + from.y, { steps: 6 });
  await page.mouse.down();
  await page.mouse.move(rect.x + (from.x + to.x) / 2, rect.y + (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(rect.x + to.x, rect.y + to.y, { steps: 8 });
  await page.mouse.up();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function selectObj(page, obj, rect) {
  const spot = await hoverableSpot(page, obj, rect);
  expect(spot, `${obj.name} tak bisa di-hover`).toBeTruthy();
  await clickAt(page, rect, spot);
  await expect.poll(async () => page.evaluate((id) => selectedId === id, obj.id), { timeout: 3000 }).toBe(true);
}

// Posisi X tiap titik dalam satuan bar (fidx), supaya "waktu berubah" diukur tanpa bergantung
// pada bentuk anchor (timestamp vs dataIndex).
const fidxs = (page, id) => page.evaluate((id) => chart.getOverlayById(id).points.map((p) => fidxOf(p)), id);

test('horizontalRayLine: menyeret jangkar mengubah waktu DAN harga, garis tetap horizontal', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'horizontalRayLine');
  expect(obj).toBeTruthy();
  await selectObj(page, obj, rect);
  const bs = await barSpace(page);
  const px = await toPixels(page, obj.points);
  const f0 = await fidxs(page, obj.id);
  const v0 = obj.points.map((p) => p.value);

  await drag(page, rect, px[0], { x: px[0].x - 6 * bs, y: px[0].y + 48 });

  const after = (await overlays(page))[0];
  const f = await fidxs(page, obj.id);
  expect(Math.abs(f[0] - f0[0]), 'waktu jangkar tak berubah').toBeGreaterThan(3);
  expect(after.points[0].value, 'harga jangkar terkunci — tak ikut kursor').toBeLessThan(v0[0]);
  for (const p of after.points) expect(p.value, 'garis tak lagi horizontal').toBeCloseTo(after.points[0].value, 8);
  assertNoPageErrors(page);
});

for (const name of ['longPosition', 'shortPosition']) {
  test(`${name}: menyeret Entry mengubah waktu DAN harga Entry; TP/SL tetap`, async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, name);
    expect(obj.points.length).toBe(6);
    await selectObj(page, obj, rect);
    const bs = await barSpace(page);
    const px = await toPixels(page, obj.points);
    const v0 = obj.points.map((p) => p.value);
    const f0 = await fidxs(page, obj.id);
    // Geser ke kiri 4 bar & sepertiga jalan menuju level atas (masih di antara TP & SL).
    const upper = v0[1] > v0[0] ? 1 : 2;
    const dy = (px[upper].y - px[0].y) / 3;

    await drag(page, rect, px[0], { x: px[0].x - 4 * bs, y: px[0].y + dy });

    const v = (await overlays(page))[0].points.map((p) => p.value);
    const f = await fidxs(page, obj.id);
    expect(v[0], `${name}: harga Entry terkunci — tak ikut kursor`).toBeGreaterThan(v0[0]);
    expect(v[5], `${name}: Entry-kanan tak ikut harga Entry baru`).toBeCloseTo(v[0], 8);
    expect(f0[0] - f[0], `${name}: sisi kiri (waktu Entry) tak bergeser`).toBeGreaterThan(2);
    expect(f[5], `${name}: sisi kanan ikut bergeser padahal yang diseret Entry-kiri`).toBeCloseTo(f0[5], 3);
    for (const i of [1, 2, 3, 4]) expect(v[i], `${name}: level indeks ${i} ikut berubah`).toBeCloseTo(v0[i], 8);
    assertNoPageErrors(page);
  });

  test(`${name}: Entry tak bisa menyeberangi level TP/SL (di-clamp)`, async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, name);
    await selectObj(page, obj, rect);
    const px = await toPixels(page, obj.points);
    const v0 = obj.points.map((p) => p.value);
    const upper = v0[1] > v0[0] ? 1 : 2;

    await drag(page, rect, px[0], { x: px[0].x, y: px[upper].y - 60 });

    const v = (await overlays(page))[0].points.map((p) => p.value);
    expect(v[0], `${name}: Entry menyeberangi level atas`).toBeLessThan(v0[upper]);
    expect(v[0], `${name}: Entry tak bergerak sama sekali`).toBeGreaterThan(v0[0]);
    expect(v[upper], `${name}: level atas ikut terdorong`).toBeCloseTo(v0[upper], 8);
    expect(v[5]).toBeCloseTo(v[0], 8);
    assertNoPageErrors(page);
  });
}
