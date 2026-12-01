// Panah menggeser drawing TERPILIH (nudgeSelectedDrawings, js/draw-multi-select.js) — ala TV.
//
// Diverifikasi di TV 2026-12-01: drawing terpilih + ←/→ = geser 1 bar, ↑/↓ = 1 tick harga, Shift tak
// memperbesar langkah, chart TIDAK ikut ter-pan. Tanpa seleksi, ←/→ kembali menggeser chart.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, hoverableSpot } = require('../helpers/draw');

const geom = (page, id) => page.evaluate((i) => {
  const o = chart.getOverlayById(i);
  return { idx: o.points.map((p) => Math.round(fidxOf(p) * 1000) / 1000), val: o.points.map((p) => p.value),
           from: chart.getVisibleRange().realFrom, tick: Math.pow(10, -symDecimals(inst)) };
}, id);

async function drawAndSelect(page) {
  const { obj, rect } = await drawTool(page, 'trendline');
  const px = await hoverableSpot(page, obj, rect);
  await page.mouse.click(rect.x + px.x, rect.y + px.y);
  await page.waitForFunction((id) => selectedId === id, obj.id);
  return obj.id;
}

test('drawing terpilih: ←/→ geser 1 bar, ↑/↓ 1 tick, chart diam; Ctrl+Z membatalkan', async ({ page }) => {
  await gotoApp(page);
  const id = await drawAndSelect(page);
  const a = await geom(page, id);

  await page.keyboard.press('ArrowLeft');
  const b = await geom(page, id);
  expect(b.idx, '← = semua titik mundur 1 bar').toEqual(a.idx.map((x) => Math.round((x - 1) * 1000) / 1000));
  expect(b.val).toEqual(a.val);
  expect(b.from, 'chart tak boleh ikut ter-pan').toBe(a.from);

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');   // Shift tak memperbesar langkah (TV)
  const c = await geom(page, id);
  c.val.forEach((v, i) => expect(v).toBeCloseTo(a.val[i] + 2 * a.tick, 8));

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const d = await geom(page, id);
  expect(d.idx).toEqual(a.idx);
  d.val.forEach((v, i) => expect(v).toBeCloseTo(a.val[i], 8));
  expect(await page.evaluate(() => replayMode)).toBe(false);

  // tersimpan → bisa di-undo (satu snapshot, debounce saveDraws)
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  const eId = await page.evaluate(() => drawIds[0]);
  expect((await geom(page, eId)).idx, 'Ctrl+Z mengembalikan posisi sebelum geser').toEqual(d.idx);

  assertNoPageErrors(page);
});

test('drawing terkunci tak bergeser & chart tetap diam; tanpa seleksi ← kembali pan', async ({ page }) => {
  await gotoApp(page);
  const id = await drawAndSelect(page);
  await page.evaluate((i) => setDrawLock(i, true), id);
  const a = await geom(page, id);
  await page.keyboard.press('ArrowLeft');
  const b = await geom(page, id);
  expect(b.idx, 'objek terkunci tak boleh bergeser').toEqual(a.idx);
  expect(b.from, 'panah milik drawing terpilih → chart diam').toBe(a.from);

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => selectedId == null);
  await page.keyboard.press('ArrowLeft');
  expect((await geom(page, id)).from, 'tanpa seleksi ← = pan 1 bar').toBe(a.from - 1);

  assertNoPageErrors(page);
});

test('Long Position terpilih: ← & ↑ menggeser semua titik sejajar (bentuk utuh)', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'longPosition');
  const px = await hoverableSpot(page, obj, rect);
  await page.mouse.click(rect.x + px.x, rect.y + px.y);
  await page.waitForFunction((id) => selectedId === id, obj.id);
  const a = await geom(page, obj.id);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  const b = await geom(page, obj.id);
  expect(b.idx).toEqual(a.idx.map((x) => Math.round((x - 1) * 1000) / 1000));
  b.val.forEach((v, i) => expect(v).toBeCloseTo(a.val[i] + a.tick, 8));
  assertNoPageErrors(page);
});
