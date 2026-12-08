// Input sentuh pada objek gambar (js/touch-input.js). Tanpa modul itu: tap 6px dari garis tak memilih
// (toleransi klinecharts 2px), dan tak ada jalan ke menu objek (Remove/Settings) di iOS — tak ada
// klik kanan maupun tombol Delete.

const { test, expect, devices } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { armTool } = require('../helpers/draw');
const { chartRect, toPixels } = require('../helpers/chart');

const iphone = devices['iPhone 13'];
test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

// klinecharts menghitung tap kedua dalam 500ms sebagai double-tap → jeda antar tap di atas itu.
const TAP_GAP = 600;
const touch = (cdp, type, pts) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });

async function setup(page) {
  await gotoApp(page);
  const r = await chartRect(page);
  const cx = r.x + r.width * 0.45, cy = r.y + r.height * 0.5;
  await armTool(page, 'rect');
  await page.touchscreen.tap(cx - 60, cy + 40); await page.waitForTimeout(TAP_GAP);
  await page.touchscreen.tap(cx + 40, cy - 40); await page.waitForTimeout(TAP_GAP);
  expect(await page.evaluate(() => drawIds.length)).toBe(1);
  const pts = async () => toPixels(page, await page.evaluate(() =>
    chart.getOverlayById(drawIds[0]).points.map((p) => ({ dataIndex: p.dataIndex, value: p.value }))));
  const P = await pts();
  // tepi kiri, di tengah tinggi; titik kosong = pojok kiri-bawah plot (jauh dari legend & objek)
  const edge = [r.x + P[0].x, r.y + (P[0].y + P[6].y) / 2];
  const empty = [r.x + 30, r.y + r.height - 60];
  await page.touchscreen.tap(...empty); await page.waitForTimeout(TAP_GAP);
  expect(await page.evaluate(() => selectedId)).toBeNull();
  return { r, P, edge, empty, pts };
}

test('tap 7px dari tepi memilih objek', async ({ page }) => {
  const { edge } = await setup(page);
  await page.touchscreen.tap(edge[0] - 7, edge[1]); await page.waitForTimeout(TAP_GAP);
  expect(await page.evaluate(() => selectedId)).not.toBeNull();
  assertNoPageErrors(page);
});

test('tap jauh (25px) dari objek tetap tak memilih', async ({ page }) => {
  const { edge } = await setup(page);
  await page.touchscreen.tap(edge[0] - 25, edge[1]); await page.waitForTimeout(TAP_GAP);
  expect(await page.evaluate(() => selectedId)).toBeNull();
});

test('tekan lama di objek → menu objek, Remove menghapusnya', async ({ page }) => {
  const { edge } = await setup(page);
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', [[edge[0] - 5, edge[1]]]);
  await page.waitForTimeout(800);
  await touch(cdp, 'touchEnd', []);
  const menu = page.locator('.ctxmenu');
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('Remove');
  await expect(menu).toContainText('Settings');
  await page.waitForTimeout(300);
  await expect(menu, 'menu tak tertutup click emulasi').toBeVisible();
  await menu.locator('.ctxitem', { hasText: /^Remove/ }).first().click();
  await expect.poll(() => page.evaluate(() => drawIds.length)).toBe(0);
});

test('tekan lama di area kosong → tak ada menu (crosshair klinecharts)', async ({ page }) => {
  const { empty } = await setup(page);
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', [empty]);
  await page.waitForTimeout(800);
  await touch(cdp, 'touchEnd', []);
  await page.waitForTimeout(200);
  await expect(page.locator('.ctxmenu')).toBeHidden();
});

test('seret dengan jari tak membuka menu walau lama', async ({ page }) => {
  const { edge } = await setup(page);
  // TouchEvent dibuat di halaman: emulasi CDP baru mengirim touchmove pertama ±500ms setelah
  // touchstart (artefak headless), yang sudah melewati ambang tekan lama. Di perangkat nyata
  // gerakan datang dalam hitungan ms.
  await page.evaluate(async ([x, y]) => {
    const el = document.elementFromPoint(x, y);
    const mk = (type, cx) => {
      const t = new Touch({ identifier: 1, target: el, clientX: cx, clientY: y });
      return new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] });
    };
    el.dispatchEvent(mk('touchstart', x));
    for (let i = 1; i <= 12; i++) { await new Promise((r) => setTimeout(r, 60)); el.dispatchEvent(mk('touchmove', x + i * 3)); }
    el.dispatchEvent(mk('touchend', x + 36));
  }, edge);
  await page.waitForTimeout(200);
  await expect(page.locator('.ctxmenu')).toBeHidden();
});

test('mouse desktop tetap presisi (toleransi melebar hanya saat sentuhan)', async ({ page }) => {
  await setup(page);
  const hit = await page.evaluate(() => {
    const C = klinecharts.getFigureClass('line');
    const f = Object.create(C.prototype);
    const attrs = { coordinates: [{ x: 0, y: 0 }, { x: 0, y: 100 }] };
    return { on: f.checkEventOnImp({ x: 1, y: 50 }, attrs, {}), off6: f.checkEventOnImp({ x: 6, y: 50 }, attrs, {}) };
  });
  // touchActive sudah padam (>600ms sejak sentuhan terakhir di setup)
  expect(hit).toEqual({ on: true, off6: false });
});

// Tap tak menghasilkan click (klinecharts preventDefault di touchend) → click sintetis dari js/touch-input.js.
test('tap di chart memilih bar awal Bar Replay', async ({ page }) => {
  await gotoApp(page);
  const r = await chartRect(page);
  await page.locator('#replayPick').click();
  await expect.poll(() => page.evaluate(() => pickMode)).toBe(true);
  await page.touchscreen.tap(r.x + r.width * 0.35, r.y + r.height * 0.6);
  await expect.poll(() => page.evaluate(() => replayMode)).toBe(true);
  assertNoPageErrors(page);
});

test('tap di chart menutup menu objek yang terbuka', async ({ page }) => {
  const { edge, empty } = await setup(page);
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', [edge]);
  await page.waitForTimeout(800);
  await touch(cdp, 'touchEnd', []);
  await expect(page.locator('.ctxmenu')).toBeVisible();
  await page.waitForTimeout(TAP_GAP);
  await page.touchscreen.tap(...empty);
  await expect(page.locator('.ctxmenu')).toBeHidden();
});
