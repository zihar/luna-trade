// T5 — Klik kanan objek gambar yang sudah jadi → menu konteks ala TradingView (js/draw-obj-menu.js).
// Urutan TV: [Add alert on …] · Visual order › · Object tree · Clone · Copy · Lock · Hide · Remove · Settings….
// Item TV tanpa fitur pendukung di Luna (Template, Create limit order,
// Reverse, Anchor) sengaja TIDAK ada — test ini juga menjaga supaya item palsu tak muncul.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, overlays, hoverableSpot } = require('../helpers/draw');

const item = (page, text) => page.locator('.ctxmenu .ctxitem', { hasText: text }).first();

/** Hover objek sampai hoverId = objek itu, lalu klik kanan. Balikan label item tingkat atas. */
async function rightClickObj(page, obj, rect) {
  const px = await hoverableSpot(page, obj, rect);
  expect(px, 'objek harus bisa di-hover').not.toBeNull();
  await page.mouse.click(rect.x + px.x, rect.y + px.y, { button: 'right' });
  await expect(page.locator('.ctxmenu')).toBeVisible();
  return page.$$eval('.ctxmenu > .ctxitem', (els) =>
    els.map((el) => (el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild.textContent : el.textContent).trim())
  );
}

test('trendline: menu berisi item ala TV dlm urutan TV, tanpa item palsu; objek jadi terpilih', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  const labels = await rightClickObj(page, obj, rect);
  expect(labels).toEqual(['Add alert on Trend Line…', 'Visual order', 'Visibility on intervals', 'Object tree', 'Clone', 'Copy', 'Lock', 'Hide', 'Remove', 'Settings…']);
  for (const t of ['Template', 'Reverse', 'Create limit order', 'Anchor', 'Paste drawing', 'Reset chart view'])
    await expect(page.locator('.ctxmenu .ctxitem', { hasText: t }), `item "${t}" tak boleh ada`).toHaveCount(0);
  await expect(page.locator('.dmodal-scrim.show'), 'klik kanan tak lagi langsung membuka modal').toHaveCount(0);
  expect(await page.evaluate(() => selectedId)).toBe(obj.id);
  assertNoPageErrors(page);
});

test('Add alert hanya utk tool yang ada di daftar TV DAN didukung alert Luna', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'circle');
  const labels = await rightClickObj(page, obj, rect);
  expect(labels[0]).toBe('Visual order');
  expect(labels.some((l) => /alert/i.test(l))).toBe(false);
  assertNoPageErrors(page);
});

test('Add alert on … membuka modal di tab Alert', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'horizontalStraightLine');
  await rightClickObj(page, obj, rect);
  await item(page, 'Add alert on Horizontal Line…').click();
  await expect(page.locator('.dmodal-scrim.show')).toHaveCount(1);
  await expect(page.locator('.dm-tab.on')).toHaveText('Alert');
  assertNoPageErrors(page);
});

test('Remove menghapus objek; objek terkunci ditolak (sama dgn tombol Delete)', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  await rightClickObj(page, obj, rect);
  await item(page, 'Lock').click();
  expect((await overlays(page))[0].lock).toBe(true);

  await rightClickObj(page, obj, rect);
  await expect(item(page, 'Unlock')).toBeVisible();
  await item(page, 'Remove').click();
  expect(await overlays(page), 'objek terkunci tak boleh terhapus').toHaveLength(1);

  await rightClickObj(page, obj, rect);
  await item(page, 'Unlock').click();
  expect((await overlays(page))[0].lock).toBe(false);
  await rightClickObj(page, obj, rect);
  await item(page, 'Remove').click();
  expect(await overlays(page)).toHaveLength(0);
  assertNoPageErrors(page);
});

test('Hide menyembunyikan objek (per objek, spt Object Tree)', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'rect');
  await rightClickObj(page, obj, rect);
  await item(page, 'Hide').click();
  const o = (await overlays(page))[0];
  expect(o.visible).toBe(false);
  expect(await page.evaluate((id) => isDrawHidden(id) && selectedId !== id, obj.id)).toBe(true);
  assertNoPageErrors(page);
});

test('Clone: salinan di posisi sama, salinannya terpilih, ikut tersimpan', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  await rightClickObj(page, obj, rect);
  await item(page, 'Clone').click();
  const all = await overlays(page);
  expect(all).toHaveLength(2);
  const copy = all.find((o) => o.id !== obj.id);
  expect(copy.name).toBe('trendline');
  expect(copy.points.map((p) => p.value)).toEqual(all.find((o) => o.id === obj.id).points.map((p) => p.value));
  expect(await page.evaluate(() => selectedId)).toBe(copy.id);
  await page.waitForTimeout(700);   // scheduleSaveDraws debounce
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem(drawsKey()) || '[]').length)).toBe(2);
  assertNoPageErrors(page);
});

test('Copy mengisi clipboard aplikasi (sama dgn Ctrl/⌘+C)', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  await rightClickObj(page, obj, rect);
  expect(await page.evaluate(() => drawClip)).toBeNull();
  await item(page, 'Copy').click();
  expect(await page.evaluate(() => drawClip && drawClip.items.length)).toBe(1);
  assertNoPageErrors(page);
});

test('Visual order: Bring to front / Send to back mengubah urutan tumpukan (drawIds)', async ({ page }) => {
  await gotoApp(page);
  const r0 = await (await page.locator('#chart')).boundingBox();
  const a = (await drawTool(page, 'trendline', { targets: [{ x: Math.round(r0.width * 0.2), y: Math.round(r0.height * 0.3) }, { x: Math.round(r0.width * 0.4), y: Math.round(r0.height * 0.6) }] })).obj;
  const { obj: b, rect } = await drawTool(page, 'trendline', { targets: [{ x: Math.round(r0.width * 0.55), y: Math.round(r0.height * 0.3) }, { x: Math.round(r0.width * 0.75), y: Math.round(r0.height * 0.6) }] });
  expect(await page.evaluate(() => drawIds.slice())).toEqual([a.id, b.id]);   // b = paling depan

  // a sudah paling belakang → Send to back / Send backward redup
  await rightClickObj(page, a, rect);
  await item(page, 'Visual order').hover();
  await expect(page.locator('.ctxsub .ctxitem', { hasText: 'Send to back' })).toHaveClass(/disabled/);
  await expect(page.locator('.ctxsub .ctxitem', { hasText: 'Send backward' })).toHaveClass(/disabled/);
  await page.locator('.ctxsub .ctxitem', { hasText: 'Bring to front' }).click();
  await expect(page.locator('.ctxmenu')).toBeHidden();
  expect(await page.evaluate(() => drawIds.slice())).toEqual([b.id, a.id]);
  // zLevel klinecharts ikut: a kini di atas b
  expect(await page.evaluate(([x, y]) => chart.getOverlayById(x).zLevel > chart.getOverlayById(y).zLevel, [a.id, b.id])).toBe(true);

  await rightClickObj(page, a, rect);
  await item(page, 'Visual order').hover();
  await page.locator('.ctxsub .ctxitem', { hasText: 'Send backward' }).click();
  expect(await page.evaluate(() => drawIds.slice())).toEqual([a.id, b.id]);
  assertNoPageErrors(page);
});

test('Object tree membuka panel dgn baris objek terpilih', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'rect');
  await rightClickObj(page, obj, rect);
  await item(page, 'Object tree').click();
  await expect(page.locator('#objTreePane')).toHaveClass(/open/);
  await expect(page.locator(`#objTreeList .ot-row.sel[data-id="${obj.id}"]`)).toHaveCount(1);
  assertNoPageErrors(page);
});

test('Visibility on intervals: objek hanya tampak di TF pilihannya; tersimpan & ikut clone', async ({ page }) => {
  await gotoApp(page);
  const tf0 = await page.evaluate(() => currentTF);
  const { obj, rect } = await drawTool(page, 'trendline');
  const vis = () => page.evaluate((id) => chart.getOverlayById(id).visible, obj.id);
  const go = (tf) => page.evaluate((t) => switchTF(t), tf);
  const tfs = await page.evaluate(() => TF_LIST);
  const i = tfs.indexOf(tf0), lower = tfs[i - 1], higher = tfs[i + 1];

  await rightClickObj(page, obj, rect);
  await item(page, 'Visibility on intervals').hover();
  // TV: tanpa tanda centang
  expect(await page.locator('.ctxsub .ctxitem', { hasText: 'interval' }).allTextContents()).toEqual(
    ['Current interval and above', 'Current interval and below', 'Current interval only', 'All intervals']);
  await page.locator('.ctxsub .ctxitem', { hasText: 'Current interval only' }).click();
  expect(await vis()).toBe(true);
  expect(await page.evaluate(() => selectedId)).toBe(obj.id);

  await go(higher);
  expect(await vis(), `tak tampak di ${higher}`).toBe(false);
  expect(await page.evaluate(() => selectedId), 'objek tak tampak tak boleh tetap terpilih').toBeNull();
  await go(lower);
  expect(await vis(), `tak tampak di ${lower}`).toBe(false);
  await go(tf0);
  expect(await vis()).toBe(true);

  // "and above": tampak di TF lebih tinggi, tidak di yang lebih rendah
  await page.evaluate((id) => setDrawTfVis(id, 'above'), obj.id);
  await go(higher); expect(await vis()).toBe(true);
  await go(lower);  expect(await vis()).toBe(false);
  await go(tf0);

  // tersimpan (payload `tfv`) & pulih dari payload; clone membawa aturannya
  await page.waitForTimeout(500);
  const ser = await page.evaluate(() => serializeDraws());
  expect(ser[0].tfv).toEqual(tfs.slice(i));
  const nid = await page.evaluate((id) => cloneOverlay(id), obj.id);
  expect(await page.evaluate((n) => objTfVis[n], nid)).toEqual(tfs.slice(i));
  await page.evaluate(() => { const a = serializeDraws(); applyDrawsSnapshot(a); });
  const restored = await page.evaluate(() => drawIds.map((d) => objTfVis[d]));
  expect(restored).toEqual([tfs.slice(i), tfs.slice(i)]);
  await go(lower);
  expect(await page.evaluate(() => drawIds.map((d) => chart.getOverlayById(d).visible))).toEqual([false, false]);

  // All intervals → kembali tampak di mana pun
  await go(tf0);
  await page.evaluate(() => drawIds.forEach((d) => setDrawTfVis(d, 'all')));
  await go(lower);
  expect(await page.evaluate(() => drawIds.map((d) => chart.getOverlayById(d).visible))).toEqual([true, true]);
  assertNoPageErrors(page);
});
