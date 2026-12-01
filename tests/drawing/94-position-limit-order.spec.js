// T5 bagian 2 — "Create limit order…" di menu klik kanan Long/Short (TradingView).
// Item MENGISI panel order (arah, Pending Entry, SL & TP dari level posisi) — tak mengirim apa pun.
// Hanya ada saat pending order didukung (Bar Replay); akun live market-only → item disembunyikan.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, overlays, hoverableSpot } = require('../helpers/draw');

async function menuLabels(page, obj, rect) {
  const px = await hoverableSpot(page, obj, rect);
  expect(px, 'objek harus bisa di-hover').not.toBeNull();
  await page.mouse.click(rect.x + px.x, rect.y + px.y, { button: 'right' });
  await expect(page.locator('.ctxmenu')).toBeVisible();
  return page.$$eval('.ctxmenu > .ctxitem', (els) =>
    els.map((el) => (el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild.textContent : el.textContent).trim()));
}

for (const name of ['longPosition', 'shortPosition']) {
  test(`${name}: Create limit order… mengisi panel order (Bar Replay), tak mengirim`, async ({ page }) => {
    await gotoApp(page);
    await page.evaluate(() => step(1));   // masuk Bar Replay (tak ada hotkey masuk replay, ala TV)
    await page.waitForFunction(() => replayMode === true);
    const { obj, rect } = await drawTool(page, name);
    const o = (await overlays(page))[0];
    const L = { entry: o.points[0].value, tp: o.points[1].value, sl: o.points[2].value };

    const labels = await menuLabels(page, obj, rect);
    const ci = labels.indexOf('Create limit order…');
    expect(labels.slice(ci - 1, ci + 2), 'urutan TV: Object tree | Create limit order… | Clone').toEqual(['Object tree', 'Create limit order…', 'Clone']);
    await page.locator('.ctxmenu .ctxitem', { hasText: 'Create limit order…' }).click();

    const st = await page.evaluate(() => ({
      shown: getComputedStyle(document.getElementById('orderpanel')).display !== 'none',
      dir: orderDir, type: ordType(), entry: +document.getElementById('pendEntry').value,
      slOn: document.getElementById('slOn').checked, tpOn: document.getElementById('tpOn').checked,
      pending: pending, dec: priceDecimals(),
    }));
    expect(st.shown, 'panel order terbuka').toBe(true);
    expect(st.dir).toBe(name === 'longPosition' ? 'long' : 'short');
    expect(st.type).toBe('pending');
    expect(st.entry).toBeCloseTo(L.entry, st.dec - 1);
    expect(st.slOn && st.tpOn).toBe(true);
    expect(st.pending, 'tak ada order yang terkirim').toBeNull();

    // Pengguna menekan eksekusi → pending memakai level yang SAMA dgn posisi
    await page.evaluate(() => submitOrder(orderDir));
    const p = await page.evaluate(() => pending && { entry: pending.entry, sl: pending.sl, tp: pending.tp });
    expect(p).not.toBeNull();
    expect(p.sl).toBeCloseTo(L.sl, st.dec - 1);
    expect(p.tp).toBeCloseTo(L.tp, st.dec - 1);
    assertNoPageErrors(page);
  });
}

test('akun live (bukan replay): Create limit order… tak ditawarkan', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'longPosition');
  const labels = await menuLabels(page, obj, rect);
  expect(labels).not.toContain('Create limit order…');
  assertNoPageErrors(page);
});
