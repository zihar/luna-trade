// Teks per LEVEL Fibonacci ala TradingView (js/fib-level-text.js): hover sebuah level → "+ Add text" di level
// itu; klik pertama hanya memilih, klik kedua tepat di undangan baru mengetik; satu baris, maks. 50 karakter.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool } = require('../helpers/draw');

// titik klien tengah garis level (nilai lv)
const levelPt = (page, id, lv) => page.evaluate(([i, v]) => {
  const o = chart.getOverlayById(i), r = document.querySelector('#chart').getBoundingClientRect();
  const px = chart.convertToPixel(o.points, { paneId: 'candle_pane', absolute: true });
  const P = o.name === 'fibExtension' ? px.slice(1, 3) : px, xs = P.map((p) => p.x);
  const y = chart.convertToPixel({ value: fibPriceAt(o, v), dataIndex: 0 }, { paneId: 'candle_pane', absolute: true }).y;
  return { x: r.left + (Math.min(...xs) + Math.max(...xs)) / 2, y: r.top + y };
}, [id, lv]);
const texts = (page, id) => page.evaluate((i) => fibLevelsOf(chart.getOverlayById(i)).filter((l) => l.text).map((l) => [l.value, l.text]), id);
const deselect = (page) => page.evaluate(() => deselectOverlay());
const editor = (page) => page.locator('.text-editor');
// klik label undangan yang sedang tampak di level itu
async function clickHint(page, id, lv) {
  const p = await levelPt(page, id, lv);
  await page.mouse.move(p.x + 3, p.y); await page.mouse.move(p.x, p.y);
  await expect.poll(() => page.evaluate((i) => (fibTextAt[i] || []).filter((t) => t.hint).length, id), 'undangan hanya di level yang di-hover').toBe(1);
  const h = await page.evaluate((i) => { const t = fibTextAt[i].find((q) => q.hint), r = document.querySelector('#chart').getBoundingClientRect();
    return { x: r.left + t.x, y: r.top + t.y, lv: t.lv }; }, id);
  expect(h.lv).toBe(lv);
  await page.mouse.move(h.x, h.y); await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(450);
}

for (const name of ['fib3', 'fibExtension']) {
  test(`${name}: klik pertama memilih, klik kedua di "+ Add text" mengetik di level itu saja`, async ({ page }) => {
    await gotoApp(page);
    const { obj } = await drawTool(page, name);
    const before = await page.evaluate((i) => JSON.stringify(chart.getOverlayById(i).extendData ?? null), obj.id);
    await deselect(page);
    await clickHint(page, obj.id, 0.5);
    await expect(editor(page), 'klik pertama hanya memilih').toHaveCount(0);
    expect(await page.evaluate(() => selectedId)).toBe(obj.id);

    await clickHint(page, obj.id, 0.5);
    await expect(editor(page)).toBeVisible();
    await page.keyboard.type('Entry zone ' + 'x'.repeat(60));
    await page.keyboard.press('Enter');
    await expect(editor(page), 'Enter = selesai (satu baris)').toHaveCount(0);
    expect(await texts(page, obj.id)).toEqual([[0.5, ('Entry zone ' + 'x'.repeat(60)).slice(0, 50)]]);

    // arah tarikan (extendData) utuh, default global tak ikut membawa teks, ikut tersimpan
    expect(await page.evaluate((i) => JSON.stringify(chart.getOverlayById(i).extendData ?? null), obj.id)).toBe(before);
    expect(await page.evaluate(() => JSON.stringify([fibLevels, fibExtLevels]).includes('Entry'))).toBe(false);
    expect(await page.evaluate(() => JSON.stringify(serializeDraws()).includes('Entry zone'))).toBe(true);
    assertNoPageErrors(page);
  });
}

test('teks level: klik teksnya lagi mengedit, dikosongkan = terhapus, tab Style & Reset mempertahankannya', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'fib3');
  await page.evaluate((i) => { const o = chart.getOverlayById(i); setFibLevelText(o, fibLevelsOf(o).findIndex((l) => l.value === 0.618), 'Golden'); }, obj.id);
  // ubah setelan level lewat jalur modal: teks ikut, default global tidak
  await page.evaluate((i) => { const o = chart.getOverlayById(i), L = fibLevelsOf(o).map((l) => Object.assign({}, l)); L[0].on = false; setFibLevels(o, L); }, obj.id);
  expect(await texts(page, obj.id)).toEqual([[0.618, 'Golden']]);
  expect(await page.evaluate(() => JSON.stringify(fibLevels).includes('Golden') || localStorage.getItem('br_fibLevels').includes('Golden'))).toBe(false);
  await page.evaluate((i) => openObjSettings(chart.getOverlayById(i), 10, 10, 'style'), obj.id);
  await page.locator('.dmodal-scrim.show #fpReset').click();
  await page.locator('.dmodal-scrim.show .dm-ok').click();
  expect(await texts(page, obj.id)).toEqual([[0.618, 'Golden']]);
  await page.evaluate((i) => drawTplApplyDefault(i), obj.id);
  expect(await texts(page, obj.id), 'Apply default membiarkan teks (TV)').toEqual([[0.618, 'Golden']]);
  await page.evaluate((i) => drawTplApply(i, { style: { fibLevels: defaultFibLevels(chart.getOverlayById(i)) } }), obj.id);
  expect(await texts(page, obj.id), 'template tanpa teks level tak menghapus teks').toEqual([[0.618, 'Golden']]);

  const at = () => page.evaluate((i) => { const t = fibTextAt[i].find((q) => q.lv === 0.618), r = document.querySelector('#chart').getBoundingClientRect(); return { x: r.left + t.x, y: r.top + t.y }; }, obj.id);
  await page.evaluate((i) => selectPastedOverlay(i), obj.id);
  await page.waitForTimeout(450);
  const p = await at();
  await page.mouse.click(p.x, p.y);
  await expect(editor(page)).toHaveValue('Golden');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  expect(await texts(page, obj.id)).toEqual([]);
  assertNoPageErrors(page);
});
