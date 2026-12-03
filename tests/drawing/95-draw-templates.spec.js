// T5 bagian 2 — Template gaya objek (menu klik kanan › Template), ala TradingView (js/draw-templates.js).
// TV (riset R5): "Save as…" · "Apply default" | daftar; per tool; disimpan di server per akun; isi = gaya
// + teks; hapus lewat ikon tempat sampah + konfirmasi; "Apply default" = gaya pabrik, teks dibiarkan.
// Dialog Settings: dropdown "Template" — "Save as…" · "Apply defaults" | daftar.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, overlays, hoverableSpot, commitTextEditor } = require('../helpers/draw');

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
const twoLines = async (page) => {
  const r0 = await (await page.locator('#chart')).boundingBox();
  const a = (await drawTool(page, 'trendline', { targets: [{ x: Math.round(r0.width * 0.2), y: Math.round(r0.height * 0.3) }, { x: Math.round(r0.width * 0.4), y: Math.round(r0.height * 0.6) }] })).obj;
  const { obj: b, rect } = await drawTool(page, 'trendline', { targets: [{ x: Math.round(r0.width * 0.55), y: Math.round(r0.height * 0.3) }, { x: Math.round(r0.width * 0.75), y: Math.round(r0.height * 0.6) }] });
  return { a, b, rect };
};

test('Template: Save as… → server; terapkan gaya + teks ke objek lain; Apply default = pabrik, teks tetap', async ({ page }) => {
  await gotoApp(page);
  const { a, b, rect } = await twoLines(page);
  await page.evaluate((id) => { setObjStyle(id, { color: '#ff9800', size: 3, style: 'dashed' }); setObjText(chart.getOverlayById(id), 'TPL'); }, a.id);

  await openTemplateSub(page, a, rect);
  await expect(tplSub(page).locator('.ctxitem')).toHaveText(['Save as…', 'Apply default']);
  await subItem(page, 'Save as…').click();
  const dlg = page.locator('.tpl-dlg.show');
  await expect(dlg.locator('.dm-title')).toHaveText('Save drawing template');
  await expect(dlg.locator('label')).toHaveText('New template name');
  await expect(dlg.locator('.tpl-yes')).toBeDisabled();
  await dlg.locator('#tplName').fill('Orange <b>dash</b>');
  await dlg.locator('#tplName').press('Enter');
  await expect(dlg).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => __templates())).toEqual([
    { tool: 'trendline', name: 'Orange <b>dash</b>', style: { style: { color: '#ff9800', size: 3, style: 'dashed' }, text: 'TPL' } }]);

  // Terapkan ke b: urutan TV, nama sbg teks (bukan HTML), gaya + teks ikut
  await openTemplateSub(page, b, rect);
  await expect(tplSub(page).locator('.ctxitem')).toHaveText(['Save as…', 'Apply default', 'Orange <b>dash</b>']);
  expect(await tplSub(page).locator('b').count(), 'nama template tak boleh dirender sbg HTML').toBe(0);
  await subItem(page, 'Orange <b>dash</b>').click();
  const sb = await page.evaluate((id) => { const o = chart.getOverlayById(id), s = dstyle(o); return [s.color, s.size, s.style, objText(o)]; }, b.id);
  expect(sb).toEqual(['#ff9800', 3, 'dashed', 'TPL']);

  // Apply default → gaya pabrik, teks dibiarkan
  await openTemplateSub(page, b, rect);
  await subItem(page, 'Apply default').click();
  const def = await page.evaluate(() => DRAW_DEFAULT.trendline);
  const sd = await page.evaluate((id) => { const o = chart.getOverlayById(id), s = dstyle(o); return [s.color, s.size, s.style, objText(o)]; }, b.id);
  expect(sd).toEqual([def.color, def.size, def.style, 'TPL']);

  // Dimuat ulang dari server sesudah reload (ikut akun, bukan localStorage)
  await page.evaluate(() => { drawTplCache = null; });
  await page.evaluate(() => drawTplLoad());
  expect(await page.evaluate(() => drawTplList('trendline').map((t) => t.name))).toEqual(['Orange <b>dash</b>']);
  expect(await page.evaluate(() => drawTplList('rect').length), 'template per tool').toBe(0);
  assertNoPageErrors(page);
});

test('Template: hapus lewat ikon tempat sampah + konfirmasi; objek terkunci → terapkan nonaktif, hapus tetap bisa', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  await page.evaluate(async () => { await drawTplSave('trendline', 'X', { style: { color: '#111111' } }); await drawTplSave('trendline', 'Y', { style: {} }); });
  await page.evaluate((id) => toggleDrawLock(id), obj.id);

  await openTemplateSub(page, obj, rect);
  await expect(subItem(page, 'Apply default')).toHaveClass(/disabled/);
  const x = subItem(page, 'X');
  await expect(x).toHaveClass(/disabled/);
  await x.hover();
  await x.locator('.ctxdel').click();
  const dlg = page.locator('.tpl-dlg.show');
  await expect(dlg.locator('.dm-title')).toHaveText('Delete this template?');
  await expect(dlg.locator('.pc-msg')).toContainText('permanently delete your "X" drawing template');
  await dlg.locator('.tpl-yes').click();
  await expect.poll(() => page.evaluate(async () => (await __templates()).map((t) => t.name))).toEqual(['Y']);
  // cache klien baru diperbarui setelah fetch hapus selesai DI HALAMAN — bisa tertinggal dari stub server
  await expect.poll(() => page.evaluate(() => drawTplList('trendline').map((t) => t.name))).toEqual(['Y']);
  expect(await page.evaluate((id) => drawTplApply(id, { style: { color: '#333333' } }), obj.id)).toBe(false);

  // Esc di dialog nama: tak menyimpan, objek tetap
  await page.evaluate((id) => toggleDrawLock(id), obj.id);
  await openTemplateSub(page, obj, rect);
  await subItem(page, 'Save as…').click();
  await page.locator('.tpl-dlg.show #tplName').fill('Z');
  await page.locator('.tpl-dlg.show #tplName').press('Escape');
  await expect(page.locator('.tpl-dlg.show')).toHaveCount(0);
  expect(await page.evaluate(async () => (await __templates()).map((t) => t.name))).toEqual(['Y']);
  expect((await overlays(page)).length).toBe(1);
  assertNoPageErrors(page);
});

test('dialog Settings: dropdown Template — Save as… · Apply defaults | daftar; terapkan memperbarui dialog', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'trendline');
  await page.evaluate(async () => { await drawTplSave('trendline', 'Red', { style: { color: '#f23645' } }); });
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 0, 0, 'style'), obj.id);
  await page.locator('.dmodal-scrim.show .dm-tpl').click();
  await expect(page.locator('.ctxmenu > .ctxitem')).toHaveText(['Save as…', 'Apply defaults', 'Red']);
  await page.locator('.ctxmenu > .ctxitem', { hasText: 'Red' }).click();
  expect(await page.evaluate((id) => dstyle(chart.getOverlayById(id)).color, obj.id)).toBe('#f23645');
  await expect(page.locator('.dmodal-scrim.show'), 'dialog tetap terbuka').toHaveCount(1);
  assertNoPageErrors(page);
});

test('dialog Settings: footer ala TV Template · Cancel · Ok muat satu baris, tak terpotong', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'trendline');
  for (const tab of ['style', 'text']) {
    await page.evaluate(([id, t]) => openObjSettings(chart.getOverlayById(id), 0, 0, t), [obj.id, tab]);
    const geo = await page.evaluate(() => {
      const p = document.querySelector('.dmodal-scrim.show .dmodal').getBoundingClientRect();
      return [...document.querySelectorAll('.dmodal-scrim.show .dm-foot > button')].map(b => {
        const r = b.getBoundingClientRect();
        return { cls: b.className, l: r.left - p.left, r: p.right - r.right, h: r.height, mid: r.top + r.height / 2 };
      });
    });
    expect(geo.map(g => g.cls)).toEqual(['dm-tpl', 'dm-ghost dm-cancel', 'dm-close dm-ok']);
    for (const g of geo) {
      expect(g.l, `${g.cls} di dalam tepi kiri (${tab})`).toBeGreaterThanOrEqual(0);
      expect(g.r, `${g.cls} di dalam tepi kanan (${tab})`).toBeGreaterThanOrEqual(0);
      expect(g.h, `${g.cls} satu baris (${tab})`).toBeLessThan(40);
    }
    const mids = geo.map(g => g.mid);
    expect(Math.max(...mids) - Math.min(...mids), 'semua tombol sebaris').toBeLessThan(3);
    await page.locator('.dmodal-scrim.show .dm-ok').click();
  }
  assertNoPageErrors(page);
});
