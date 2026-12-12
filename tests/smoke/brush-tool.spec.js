// Brush & Highlighter (T18) — goresan tangan bebas ala TradingView (js/draw-brush.js):
//   drag = satu objek goresan; klik tunggal = objek 1 titik; tool TETAP armed sesudahnya;
//   Esc keluar. Di luar TOOL_SPEC (lihat VARIADIC_TOOLS di tests/helpers/spec.js): tak ada overlay
//   in-progress saat armed, jadi helper armTool/drawTool generik tak berlaku.

const { test, expect, devices } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { overlays, openFlyout } = require('../helpers/draw');
const { chartRect, toPixels } = require('../helpers/chart');

async function arm(page, title) {
  await openFlyout(page, 'shapes');
  await page.locator('#dtFlyout .dt-item', { has: page.locator('.dt-nm', { hasText: new RegExp(`^${title}$`) }) }).click();
  await page.waitForFunction(() => brushArmed != null, null, { timeout: 3000 });
}

/** Tekan-geser-lepas melewati beberapa titik (pixel container-relative). */
async function stroke(page, rect, pts) {
  await page.mouse.move(rect.x + pts[0].x, rect.y + pts[0].y, { steps: 3 });
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(rect.x + p.x, rect.y + p.y, { steps: 8 });
  await page.mouse.up();
}


test.describe('brush', () => {
  test('drag = satu goresan multi-titik mengikuti kursor; tool tetap armed; Esc keluar', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await arm(page, 'Brush');
    await expect(page.locator('#drawtools .dt-cat[data-cat="shapes"]')).toHaveClass(/armed/);
    expect(await page.evaluate(() => inProgressId), 'brush tak memakai overlay in-progress').toBeNull();

    const path = [
      { x: rect.width * 0.3, y: rect.height * 0.5 },
      { x: rect.width * 0.4, y: rect.height * 0.35 },
      { x: rect.width * 0.5, y: rect.height * 0.55 },
    ];
    const vr0 = await page.evaluate(() => chart.getVisibleRange().from);
    await stroke(page, rect, path);
    let objs = (await overlays(page)).filter((o) => o.name === 'brush');
    expect(objs.length, 'satu gestur = satu objek').toBe(1);
    expect(objs[0].points.length, 'goresan berisi banyak titik').toBeGreaterThan(5);
    expect(await page.evaluate(() => chart.getVisibleRange().from), 'drag brush tak boleh nge-pan chart').toBe(vr0);

    // titik pertama & terakhir mendarat di kursor (X pecahan, tak di-snap ke candle)
    const px = await toPixels(page, objs[0].points);
    expect(Math.abs(px[0].x - path[0].x)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(px[0].y - path[0].y)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(px[px.length - 1].x - path[2].x)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(px[px.length - 1].y - path[2].y)).toBeLessThanOrEqual(1.5);

    // tetap armed → goresan kedua langsung jadi objek kedua
    expect(await page.evaluate(() => brushArmed)).toBe('brush');
    await stroke(page, rect, [{ x: rect.width * 0.6, y: rect.height * 0.3 }, { x: rect.width * 0.7, y: rect.height * 0.4 }]);
    objs = (await overlays(page)).filter((o) => o.name === 'brush');
    expect(objs.length).toBe(2);

    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => brushArmed)).toBeNull();
    await expect(page.locator('#drawtools .dt-cat[data-cat="shapes"]')).not.toHaveClass(/armed/);
    // setelah keluar, drag di chart kembali nge-pan & tak membuat goresan
    await stroke(page, rect, [{ x: rect.width * 0.4, y: rect.height * 0.7 }, { x: rect.width * 0.55, y: rect.height * 0.7 }]);
    expect((await overlays(page)).filter((o) => o.name === 'brush').length).toBe(2);
    assertNoPageErrors(page);
  });

  test('klik tunggal = objek 1 titik; goresan bisa dipilih & tersimpan', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await arm(page, 'Brush');
    const p = { x: rect.width * 0.45, y: rect.height * 0.45 };
    await page.mouse.move(rect.x + p.x, rect.y + p.y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.up();
    const objs = (await overlays(page)).filter((o) => o.name === 'brush');
    expect(objs.length).toBe(1);
    expect(objs[0].points.length).toBe(1);
    await page.keyboard.press('Escape');

    // titik bisa di-hover lalu dipilih lewat klik (area hit diperluas)
    await page.mouse.move(rect.x + p.x + 2, rect.y + p.y + 2, { steps: 4 });
    await expect.poll(() => page.evaluate(() => hoverId)).toBe(objs[0].id);
    await page.mouse.click(rect.x + p.x + 2, rect.y + p.y + 2);
    await expect.poll(() => page.evaluate(() => selectedId)).toBe(objs[0].id);

    // persist: masuk serialisasi (localStorage/server)
    const ser = await page.evaluate(() => serializeDraws().filter((d) => d.name === 'brush'));
    expect(ser.length).toBe(1);
    assertNoPageErrors(page);
  });

  test('menyeret badan goresan menggeser semua titik tanpa membulatkan X ke candle', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await arm(page, 'Brush');
    const a = { x: rect.width * 0.3, y: rect.height * 0.5 }, b = { x: rect.width * 0.45, y: rect.height * 0.5 };
    await stroke(page, rect, [a, b]);
    await page.keyboard.press('Escape');
    const before = (await overlays(page)).find((o) => o.name === 'brush');
    const fracs = before.points.filter((q) => Math.abs(q.dataIndex - Math.round(q.dataIndex)) > 0.05).length;
    expect(fracs, 'goresan memakai X pecahan').toBeGreaterThan(0);
    const mid = { x: (a.x + b.x) / 2, y: a.y };
    await page.mouse.move(rect.x + mid.x, rect.y + mid.y, { steps: 4 });
    await expect.poll(() => page.evaluate(() => hoverId)).toBe(before.id);
    await page.mouse.down();
    await page.mouse.move(rect.x + mid.x + 40, rect.y + mid.y + 30, { steps: 8 });
    await page.mouse.up();
    const after = (await overlays(page)).find((o) => o.id === before.id);
    const fracsAfter = after.points.filter((q) => Math.abs(q.dataIndex - Math.round(q.dataIndex)) > 0.05).length;
    expect(fracsAfter, 'X pecahan tetap pecahan setelah digeser (tak bertangga)').toBe(fracs);
    expect(after.points[0].value).not.toBeCloseTo(before.points[0].value, 6);
    assertNoPageErrors(page);
  });
});

test('highlighter: goresan sendiri, default tebal & kuning', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  await arm(page, 'Highlighter');
  await stroke(page, rect, [{ x: rect.width * 0.3, y: rect.height * 0.4 }, { x: rect.width * 0.5, y: rect.height * 0.45 }]);
  const objs = (await overlays(page)).filter((o) => o.name === 'highlighter');
  expect(objs.length).toBe(1);
  expect(objs[0].points.length).toBeGreaterThan(3);
  const st = await page.evaluate((id) => dstyle(chart.getOverlayById(id)), objs[0].id);
  expect(st.size).toBeGreaterThanOrEqual(10);
  // memilih tool lain dari rail juga keluar dari highlighter
  await openFlyout(page, 'shapes');
  await page.locator('#dtFlyout .dt-item', { has: page.locator('.dt-nm', { hasText: /^Rectangle$/ }) }).click();
  await page.waitForFunction(() => inProgressId != null, null, { timeout: 3000 });
  expect(await page.evaluate(() => brushArmed)).toBeNull();
  assertNoPageErrors(page);
});

// Ponsel: tanpa jalur sentuh di js/draw-brush.js goresan jari diteruskan ke klinecharts = chart
// bergeser, tak ada objek (audit iPhone 2026-12-12).
test.describe('brush dengan jari (iPhone)', () => {
  const iphone = devices['iPhone 13'];
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });
  const touch = (cdp, type, pts) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });

  test('goresan jari = satu objek multi-titik, chart tak bergeser; tap = titik; pinch tak menggores', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const cdp = await page.context().newCDPSession(page);
    await arm(page, 'Brush');
    const vr0 = await page.evaluate(() => chart.getVisibleRange().from);
    const a = [rect.x + rect.width * 0.3, rect.y + rect.height * 0.5], b = [rect.x + rect.width * 0.6, rect.y + rect.height * 0.35];
    await touch(cdp, 'touchStart', [a]);
    for (let i = 1; i <= 12; i++) await touch(cdp, 'touchMove', [[a[0] + (b[0] - a[0]) * i / 12, a[1] + (b[1] - a[1]) * i / 12]]);
    await touch(cdp, 'touchEnd', []);
    await page.waitForTimeout(600);
    let objs = (await overlays(page)).filter((o) => o.name === 'brush');
    expect(objs.length, 'satu goresan jari = satu objek').toBe(1);
    expect(objs[0].points.length).toBeGreaterThan(5);
    expect(await page.evaluate(() => chart.getVisibleRange().from), 'goresan jari tak boleh nge-pan chart').toBe(vr0);
    const px = await toPixels(page, objs[0].points);
    expect(Math.abs(rect.x + px[0].x - a[0])).toBeLessThanOrEqual(1.5);
    expect(Math.abs(rect.y + px[px.length - 1].y - b[1])).toBeLessThanOrEqual(1.5);
    expect(await page.evaluate(() => brushArmed), 'tetap armed').toBe('brush');

    // tap = objek SATU titik (tanpa titik kembar dari mousedown emulasi)
    await page.touchscreen.tap(rect.x + rect.width * 0.5, rect.y + rect.height * 0.7);
    await page.waitForTimeout(600);
    objs = (await overlays(page)).filter((o) => o.name === 'brush');
    expect(objs.length).toBe(2);
    expect(objs[1].points.length).toBe(1);

    // pinch dua jari → bukan goresan
    await touch(cdp, 'touchStart', [[rect.x + 100, rect.y + 200], [rect.x + 200, rect.y + 300]]);
    await touch(cdp, 'touchMove', [[rect.x + 90, rect.y + 190], [rect.x + 210, rect.y + 310]]);
    await touch(cdp, 'touchEnd', []);
    await page.waitForTimeout(600);
    expect((await overlays(page)).filter((o) => o.name === 'brush').length).toBe(2);
    assertNoPageErrors(page);
  });
});
