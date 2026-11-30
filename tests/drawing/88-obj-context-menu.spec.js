// T5 — Klik kanan objek gambar yang sudah jadi → menu konteks ala TradingView (js/draw-obj-menu.js).
// Urutan TV: [Add alert on …] · Visual order › · Object tree · Clone · Copy · Lock · Hide · Remove · Settings….
// Item TV tanpa fitur pendukung di Luna (Create limit order,
// Anchor) sengaja TIDAK ada — test ini juga menjaga supaya item palsu tak muncul.
// Long/Short: "Reverse" (Long ⇄ Short, level tetap di harganya, peran TP/SL bertukar).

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
  expect(labels).toEqual(['Add alert on Trend Line…', 'Template', 'Visual order', 'Visibility on intervals', 'Object tree', 'Clone', 'Copy', 'Lock', 'Hide', 'Remove', 'Settings…']);
  for (const t of ['Reverse', 'Create limit order', 'Anchor', 'Paste drawing', 'Reset chart view'])
    await expect(page.locator('.ctxmenu .ctxitem', { hasText: t }), `item "${t}" tak boleh ada`).toHaveCount(0);
  await expect(page.locator('.dmodal-scrim.show'), 'klik kanan tak lagi langsung membuka modal').toHaveCount(0);
  expect(await page.evaluate(() => selectedId)).toBe(obj.id);
  assertNoPageErrors(page);
});

test('Add alert hanya utk tool yang ada di daftar TV DAN didukung alert Luna', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'circle');
  const labels = await rightClickObj(page, obj, rect);
  expect(labels[0]).toBe('Template');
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

  // tersimpan (payload `tfv` = rentang per satuan, spt tab Visibility TV) & pulih dari payload; clone membawa aturannya
  await page.waitForTimeout(500);
  const want = await page.evaluate(() => tfVisForMode('above'));
  const ser = await page.evaluate(() => serializeDraws());
  expect(ser[0].tfv).toEqual(want);
  const nid = await page.evaluate((id) => cloneOverlay(id), obj.id);
  expect(await page.evaluate((n) => objTfVis[n], nid)).toEqual(want);
  await page.evaluate(() => { const a = serializeDraws(); applyDrawsSnapshot(a); });
  const restored = await page.evaluate(() => drawIds.map((d) => objTfVis[d]));
  expect(restored).toEqual([want, want]);
  await go(lower);
  expect(await page.evaluate(() => drawIds.map((d) => chart.getOverlayById(d).visible))).toEqual([false, false]);

  // All intervals → kembali tampak di mana pun
  await go(tf0);
  await page.evaluate(() => drawIds.forEach((d) => setDrawTfVis(d, 'all')));
  await go(lower);
  expect(await page.evaluate(() => drawIds.map((d) => chart.getOverlayById(d).visible))).toEqual([true, true]);
  assertNoPageErrors(page);
});

test('tab Visibility (Settings): baris per satuan TF; mematikan Hours menyembunyikan objek di H1; submenu menimpa aturan', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'trendline');
  const tf0 = await page.evaluate(() => currentTF);
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 0, 0, 'style'), obj.id);
  const modal = page.locator('.dmodal-scrim.show');
  await modal.locator('.dm-tab[data-tab="vis"]').click();
  const pane = modal.locator('.dm-pane[data-pane="vis"]');
  await expect(pane.locator('.tv-lbl')).toHaveText(['Minutes', 'Hours', 'Days', 'Weeks', 'Months']);
  await expect(pane.locator('.tv-row[data-u="m"] .tv-from')).toHaveValue('1');
  await expect(pane.locator('.tv-row[data-u="m"] .tv-to')).toHaveValue('59');

  // Hours off → tak tampak di H1, tampak di M15
  await pane.locator('.tv-row[data-u="h"] .tv-on').uncheck();
  expect(await page.evaluate((id) => objTfVis[id].h, obj.id)).toBeNull();
  // Minutes 10–30
  await pane.locator('.tv-row[data-u="m"] .tv-from').fill('10');
  await pane.locator('.tv-row[data-u="m"] .tv-from').press('Tab');
  await pane.locator('.tv-row[data-u="m"] .tv-to').fill('30');
  await pane.locator('.tv-row[data-u="m"] .tv-to').press('Tab');
  expect(await page.evaluate((id) => objTfVis[id].m, obj.id)).toEqual([10, 30]);
  await modal.locator('.dm-ok').click();   // Ok menyimpan (Esc = Cancel, membatalkan — ala TV)
  const vis = (tf) => page.evaluate(([id, t]) => tfVisible(id, t), [obj.id, tf]);
  expect([await vis('M5'), await vis('M15'), await vis('M30'), await vis('H1'), await vis('D')]).toEqual([false, true, true, false, true]);

  // submenu "Current interval only" menimpa seluruh aturan
  await page.evaluate((id) => setDrawTfVis(id, 'only'), obj.id);
  const only = await page.evaluate((id) => objTfVis[id], obj.id);
  expect(Object.values(only).filter(Boolean).length).toBe(1);
  expect(await vis(tf0)).toBe(true);
  // semua baris penuh lagi → aturan hilang (= All intervals)
  await page.evaluate((id) => setDrawTfVisRanges(id, tfVisFull()), obj.id);
  expect(await page.evaluate((id) => objTfVis[id], obj.id)).toBeUndefined();
  assertNoPageErrors(page);
});

test('Long/Short: Reverse membalik arah, level tetap di harganya, satu langkah undo', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'longPosition');
  const before = (await overlays(page))[0];
  const lv = (o) => ({ entry: o.points[0].value, tp: o.points[1].value, sl: o.points[2].value });
  const b = lv(before);
  expect(b.tp).toBeGreaterThan(b.entry);
  const did = await page.evaluate((id) => objDid[id], obj.id);

  const labels = await rightClickObj(page, obj, rect);
  const ri = labels.indexOf('Reverse');
  expect(labels.slice(ri - 2, ri + 2), 'urutan TV: Clone · Copy | Reverse | Lock').toEqual(['Clone', 'Copy', 'Reverse', 'Lock']);
  await item(page, 'Reverse').click();

  const objs = await overlays(page);
  expect(objs).toHaveLength(1);
  const r = objs[0];
  expect(r.name).toBe('shortPosition');
  const a = lv(r);
  expect(a.entry).toBeCloseTo(b.entry, 9);
  expect(a.tp, 'target Short = level stop Long').toBeCloseTo(b.sl, 9);
  expect(a.sl, 'stop Short = level target Long').toBeCloseTo(b.tp, 9);
  expect(r.points[3].value).toBeCloseTo(b.sl, 9);
  expect(r.points[4].value).toBeCloseTo(b.tp, 9);
  expect(await page.evaluate((id) => objDid[id], r.id), 'identitas objek (did) tetap').toBe(did);
  expect(await page.evaluate(() => selectedId)).toBe(r.id);

  // Bertahan reload-dari-penyimpanan & bisa di-undo dlm satu langkah
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => serializeDraws()[0].name)).toBe('shortPosition');
  await page.evaluate(() => undoDraw());
  const u = (await overlays(page))[0];
  expect(u.name).toBe('longPosition');
  expect(lv(u).tp).toBeCloseTo(b.tp, 9);

  // Short → Long juga
  await page.evaluate(() => redoDraw());
  const s2 = (await overlays(page))[0];
  await page.evaluate((id) => reversePosition(id), s2.id);
  expect((await overlays(page))[0].name).toBe('longPosition');
  assertNoPageErrors(page);
});

test('Reverse tak ada utk tool selain Long/Short; objek terkunci → Reverse nonaktif', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'shortPosition');
  await page.evaluate((id) => toggleDrawLock(id), obj.id);
  await rightClickObj(page, obj, rect);
  await expect(item(page, 'Reverse')).toHaveClass(/disabled/);
  await page.keyboard.press('Escape');
  expect(await page.evaluate((id) => reversePosition(id), obj.id)).toBeNull();
  expect((await overlays(page))[0].name).toBe('shortPosition');
  assertNoPageErrors(page);
});

test('Arrow: menu punya "Add alert on Arrow…" (TradingView) dan membuka tab Alert', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'arrow');
  const labels = await rightClickObj(page, obj, rect);
  expect(labels[0]).toBe('Add alert on Arrow…');
  await item(page, 'Add alert on Arrow…').click();
  await expect(page.locator('.dm-tab.on')).toHaveText('Alert');
  assertNoPageErrors(page);
});
