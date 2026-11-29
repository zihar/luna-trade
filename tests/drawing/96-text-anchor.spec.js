// T5 bagian 2 — "Anchor" di menu klik kanan Text (TradingView, riset R3; js/draw-anchor.js).
// Aktif: teks terkunci ke posisi LAYAR — pan, zoom, ganti TF tak memindahkannya. Masih bisa diseret.
// Lepas: teks diam di posisi layar saat itu, lalu kembali ikut harga/waktu.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { toPixels } = require('../helpers/chart');
const { drawTool, overlays, hoverableSpot, dragPoint } = require('../helpers/draw');

async function menuLabels(page, obj, rect) {
  const px = await hoverableSpot(page, obj, rect);
  expect(px, 'teks harus bisa di-hover').not.toBeNull();
  await page.mouse.click(rect.x + px.x, rect.y + px.y, { button: 'right' });
  await expect(page.locator('.ctxmenu')).toBeVisible();
  return page.$$eval('.ctxmenu > .ctxitem', (els) =>
    els.map((el) => (el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild.textContent : el.textContent).trim()));
}
const pxOf = async (page) => (await toPixels(page, (await overlays(page))[0].points))[0];
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const near = (a, b, tol = 1.5) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;

test('Text: Anchor mengunci teks ke posisi layar (pan, zoom, ganti TF); lepas = diam lalu ikut chart', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'text');
  let labels = await menuLabels(page, obj, rect);
  const ai = labels.indexOf('Anchor');
  expect(labels.slice(ai - 2, ai + 2), 'urutan TV: Clone · Copy | Anchor | Lock').toEqual(['Clone', 'Copy', 'Anchor', 'Lock']);
  expect(labels).not.toContain('Add alert on Text…');
  await page.locator('.ctxmenu > .ctxitem', { hasText: 'Anchor' }).click();
  expect(await page.evaluate((id) => isAnchored(id), obj.id)).toBe(true);
  const p0 = await pxOf(page);

  await page.evaluate(() => chart.scrollByDistance(-180));  await settle(page);
  expect(near(await pxOf(page), p0), 'pan tak memindahkan teks ber-anchor').toBe(true);
  await page.evaluate(() => chart.zoomAtCoordinate(1.6));   await settle(page);
  expect(near(await pxOf(page), p0), 'zoom tak memindahkan teks ber-anchor').toBe(true);
  const tfs = await page.evaluate(() => TF_LIST), tf0 = await page.evaluate(() => currentTF);
  await page.evaluate((t) => switchTF(t), tfs[tfs.indexOf(tf0) + 1]); await settle(page);
  expect(near(await pxOf(page), p0), 'ganti TF tak memindahkan teks ber-anchor').toBe(true);

  // tersimpan (payload `anc`)
  await page.waitForTimeout(500);
  const anc = await page.evaluate(() => serializeDraws()[0].anc);
  expect(anc.x).toBeGreaterThan(0); expect(anc.x).toBeLessThan(1);

  // menu menampilkan centang; lepas → diam di tempat, lalu ikut pan
  labels = await menuLabels(page, (await overlays(page))[0], rect);
  expect(labels).toContain('✓ Anchor');
  await page.locator('.ctxmenu > .ctxitem', { hasText: 'Anchor' }).click();
  expect(await page.evaluate((id) => isAnchored(id), obj.id)).toBe(false);
  expect(near(await pxOf(page), p0), 'lepas Anchor: teks diam di posisi layar saat itu').toBe(true);
  await page.evaluate(() => chart.scrollByDistance(-120)); await settle(page);
  expect(Math.abs((await pxOf(page)).x - p0.x), 'sesudah lepas, teks ikut pan lagi').toBeGreaterThan(60);
  assertNoPageErrors(page);
});

test('Text ber-anchor bisa diseret; posisi layar baru dipertahankan saat pan; ikut undo & pulih dari payload', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'text');
  await page.evaluate((id) => setAnchored(id, true), obj.id);
  const p0 = await pxOf(page);
  await page.evaluate((id) => selectPastedOverlay(id), obj.id);
  await dragPoint(page, rect, p0, { x: p0.x - 90, y: p0.y + 50 });
  const p1 = await pxOf(page);
  expect(Math.abs(p1.y - (p0.y + 50))).toBeLessThanOrEqual(2);
  await page.evaluate(() => chart.scrollByDistance(-150)); await settle(page);
  expect(near(await pxOf(page), p1, 2), 'posisi hasil seret dipertahankan').toBe(true);

  // pulih dari snapshot (jalur undo/restore) tetap ber-anchor
  await page.evaluate(() => applyDrawsSnapshot(serializeDraws())); await settle(page);
  const id2 = await page.evaluate(() => drawIds[0]);
  expect(await page.evaluate((id) => isAnchored(id), id2)).toBe(true);
  await page.evaluate(() => chart.scrollByDistance(-150)); await settle(page);
  expect(near(await pxOf(page), p1, 2)).toBe(true);
  assertNoPageErrors(page);
});
