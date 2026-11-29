// T5 bagian 2 — Template gaya objek (menu klik kanan › Template), ala TradingView (js/draw-templates.js).
// Simpan gaya objek sbg template bernama per tool, terapkan ke objek lain, kembali ke default.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, overlays, hoverableSpot } = require('../helpers/draw');

const item = (page, text) => page.locator('.ctxmenu .ctxitem', { hasText: text }).first();
const tplSub = (page) => page.locator('.ctxmenu > .ctxitem.has-sub', { hasText: 'Template' }).locator('.ctxsub');
const subItem = (page, text) => tplSub(page).locator('.ctxitem', { hasText: text }).first();

async function openTemplateSub(page, obj, rect) {
  const px = await hoverableSpot(page, obj, rect);
  expect(px, 'objek harus bisa di-hover').not.toBeNull();
  await page.mouse.click(rect.x + px.x, rect.y + px.y, { button: 'right' });
  await expect(page.locator('.ctxmenu')).toBeVisible();
  await item(page, 'Template').hover();
}

test('Template: simpan gaya → terapkan ke objek lain → Apply Default', async ({ page }) => {
  await gotoApp(page);
  const r0 = await (await page.locator('#chart')).boundingBox();
  const a = (await drawTool(page, 'trendline', { targets: [{ x: Math.round(r0.width * 0.2), y: Math.round(r0.height * 0.3) }, { x: Math.round(r0.width * 0.4), y: Math.round(r0.height * 0.6) }] })).obj;
  const { obj: b, rect } = await drawTool(page, 'trendline', { targets: [{ x: Math.round(r0.width * 0.55), y: Math.round(r0.height * 0.3) }, { x: Math.round(r0.width * 0.75), y: Math.round(r0.height * 0.6) }] });
  await page.evaluate((id) => setObjStyle(id, { color: '#ff9800', size: 3, style: 'dashed' }), a.id);

  // Simpan template dari a lewat dialog nama
  await openTemplateSub(page, a, rect);
  await expect(tplSub(page).locator('.ctxitem')).toHaveText(['Save Drawing Template As…', 'Apply Default Drawing Template']);
  await subItem(page, 'Save Drawing Template As…').click();
  const dlg = page.locator('.tpl-dlg.show');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.tpl-yes')).toBeDisabled();
  await dlg.locator('#tplName').fill('Orange <b>dash</b>');
  await dlg.locator('#tplName').press('Enter');
  await expect(dlg).toHaveCount(0);
  expect(await page.evaluate(() => drawTplList('trendline').map((t) => t.name))).toEqual(['Orange <b>dash</b>']);

  // Terapkan ke b; nama tampil sbg teks (bukan HTML)
  await openTemplateSub(page, b, rect);
  const t = subItem(page, 'Orange <b>dash</b>');
  await expect(t).toBeVisible();
  expect(await tplSub(page).locator('b').count(), 'nama template tak boleh dirender sbg HTML').toBe(0);
  await t.click();
  const sb = await page.evaluate((id) => dstyle(chart.getOverlayById(id)), b.id);
  expect([sb.color, sb.size, sb.style]).toEqual(['#ff9800', 3, 'dashed']);

  // Tersimpan & bisa di-undo
  await page.waitForTimeout(500);
  expect(await page.evaluate((id) => serializeDraws().find((d) => d.did === objDid[id]).style.color, b.id)).toBe('#ff9800');

  // Apply Default → kembali ke gaya bawaan tool
  await openTemplateSub(page, b, rect);
  await subItem(page, 'Apply Default Drawing Template').click();
  const def = await page.evaluate(() => DRAW_DEFAULT.trendline);
  const sd = await page.evaluate((id) => dstyle(chart.getOverlayById(id)), b.id);
  expect([sd.color, sd.size, sd.style]).toEqual([def.color, def.size, def.style]);

  // Template per tool: tak ditawarkan ke rect
  expect(await page.evaluate(() => drawTplList('rect').length)).toBe(0);
  assertNoPageErrors(page);
});

test('Template: nama sama menimpa; objek terkunci tak bisa diterapkan; Esc membatalkan dialog', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  await page.evaluate(() => { drawTplSave('trendline', 'X', { color: '#111111' }); drawTplSave('trendline', 'X', { color: '#222222' }); });
  expect(await page.evaluate(() => drawTplList('trendline'))).toEqual([{ name: 'X', style: { color: '#222222' } }]);

  await openTemplateSub(page, obj, rect);
  await subItem(page, 'Save Drawing Template As…').click();
  await page.locator('.tpl-dlg.show #tplName').fill('Y');
  await page.locator('.tpl-dlg.show #tplName').press('Escape');
  await expect(page.locator('.tpl-dlg.show')).toHaveCount(0);
  expect(await page.evaluate(() => drawTplList('trendline').map((t) => t.name))).toEqual(['X']);
  expect((await overlays(page)).length, 'Esc di dialog tak boleh menghapus/membatalkan objek').toBe(1);

  await page.evaluate((id) => toggleDrawLock(id), obj.id);
  await openTemplateSub(page, obj, rect);
  await expect(subItem(page, 'X')).toHaveClass(/disabled/);
  await expect(subItem(page, 'Apply Default Drawing Template')).toHaveClass(/disabled/);
  expect(await page.evaluate((id) => drawTplApply(id, { color: '#333333' }), obj.id)).toBe(false);
  assertNoPageErrors(page);
});
