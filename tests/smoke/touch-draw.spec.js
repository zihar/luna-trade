// Input sentuh pada objek gambar (js/touch-input.js). Tanpa modul itu: tap 6px dari garis tak memilih
// (toleransi klinecharts 2px), dan tak ada jalan ke menu objek (Remove/Settings) di iOS — tak ada
// klik kanan maupun tombol Delete.

const { test, expect, devices } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { armTool, openFlyout } = require('../helpers/draw');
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

// ===== seret-untuk-gambar (butir 5 js/touch-input.js) =====
// klinecharts mentah: seretan saat tool armed = pan → tak ada titik, objek setengah jadi tertinggal.
// TouchEvent dibuat di halaman (lihat catatan tes 'seret dengan jari…': CDP menunda touchmove ±500ms).
async function dragInPage(page, a, b, steps = 10, gap = 16) {
  await page.evaluate(async ([a, b, steps, gap]) => {
    const el = document.elementFromPoint(a[0], a[1]);
    const mk = (type, x, y) => {
      const t = new Touch({ identifier: 7, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
      return new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] });
    };
    el.dispatchEvent(mk('touchstart', a[0], a[1]));
    for (let i = 1; i <= steps; i++) {
      await new Promise((r) => setTimeout(r, gap));
      el.dispatchEvent(mk('touchmove', a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps));
    }
    el.dispatchEvent(mk('touchend', b[0], b[1]));
  }, [a, b, steps, gap]);
}
const objPts = async (page, r) => (await toPixels(page, await page.evaluate(() => {
  const o = chart.getOverlayById(drawIds[drawIds.length - 1]);
  return o.points.map((p) => ({ dataIndex: p.dataIndex, value: p.value }));
}))).map((p) => [r.x + p.x, r.y + p.y]);
const visRange = (page) => page.evaluate(() => { const v = chart.getVisibleRange(); return [v.from, v.to]; });

test('seret saat Trend Line armed → garis dari titik sentuh ke titik angkat, chart tak bergeser', async ({ page }) => {
  await gotoApp(page);
  const r = await chartRect(page);
  const A = [r.x + r.width * 0.3, r.y + r.height * 0.6], B = [r.x + r.width * 0.6, r.y + r.height * 0.35];
  await armTool(page, 'trendline');
  const before = await visRange(page);
  await dragInPage(page, A, B);
  await expect.poll(() => page.evaluate(() => inProgressId)).toBeNull();
  expect(await page.evaluate(() => drawIds.length)).toBe(1);
  const P = await objPts(page, r);
  expect(P).toHaveLength(2);
  // x jatuh ke pusat bar (tanpa fidx klik presisi) → toleransi ½ bar; y = harga persis
  expect(Math.abs(P[0][0] - A[0])).toBeLessThan(8); expect(Math.abs(P[0][1] - A[1])).toBeLessThan(3);
  expect(Math.abs(P[1][0] - B[0])).toBeLessThan(8); expect(Math.abs(P[1][1] - B[1])).toBeLessThan(3);
  expect(await visRange(page), 'seret menggambar ≠ pan').toEqual(before);
  assertNoPageErrors(page);
});

test('tool 3 titik: seret = 2 titik, tap = titik ke-3', async ({ page }) => {
  await gotoApp(page);
  const r = await chartRect(page);
  await armTool(page, 'parallelStraightLine');
  await dragInPage(page, [r.x + r.width * 0.25, r.y + r.height * 0.6], [r.x + r.width * 0.55, r.y + r.height * 0.45]);
  await page.waitForTimeout(TAP_GAP);
  expect(await page.evaluate(() => inProgressId), 'masih menunggu titik ke-3').not.toBeNull();
  await page.touchscreen.tap(r.x + r.width * 0.4, r.y + r.height * 0.3);
  await expect.poll(() => page.evaluate(() => inProgressId)).toBeNull();
  expect(await page.evaluate(() => chart.getOverlayById(drawIds[0]).points.length)).toBe(3);
  assertNoPageErrors(page);
});

test('seret pelan (> ambang tekan lama) tetap menggambar', async ({ page }) => {
  await gotoApp(page);
  const r = await chartRect(page);
  const A = [r.x + r.width * 0.3, r.y + r.height * 0.55], B = [r.x + r.width * 0.55, r.y + r.height * 0.4];
  await armTool(page, 'trendline');
  const cdp = await page.context().newCDPSession(page);
  await touch(cdp, 'touchStart', [A]);
  for (let i = 1; i <= 5; i++) {
    await touch(cdp, 'touchMove', [[A[0] + (B[0] - A[0]) * i / 5, A[1] + (B[1] - A[1]) * i / 5]]);
    await page.waitForTimeout(150);
  }
  await touch(cdp, 'touchEnd', []);
  await expect.poll(() => page.evaluate(() => inProgressId)).toBeNull();
  const P = await objPts(page, r);
  expect(Math.abs(P[1][1] - B[1])).toBeLessThan(3);
  await expect(page.locator('.ctxmenu')).toBeHidden();
});

test('tanpa tool armed seret tetap menggeser chart', async ({ page }) => {
  await gotoApp(page);
  const r = await chartRect(page);
  const before = await visRange(page);
  await dragInPage(page, [r.x + r.width * 0.3, r.y + r.height * 0.5], [r.x + r.width * 0.6, r.y + r.height * 0.5]);
  await expect.poll(() => visRange(page)).not.toEqual(before);
  expect(await page.evaluate(() => drawIds.length)).toBe(0);
});

// ===== tap cepat (js/touch-input.js butir 6) =====
// klinecharts menganggap tap ke-2 dalam 500ms sebagai calon double-tap; bila jaraknya ≥30px, cabang
// double-tap gugur dan tap biasa pun tak dipancarkan → titik ke-2 hilang (kembaran klik desktop,
// js/click-guard.js).
test('tap cepat (jeda 200ms) dua titik → Trend Line jadi', async ({ page }) => {
  await gotoApp(page);
  const r = await chartRect(page);
  const A = [r.x + r.width * 0.3, r.y + r.height * 0.6], B = [r.x + r.width * 0.6, r.y + r.height * 0.35];
  await armTool(page, 'trendline');
  await page.touchscreen.tap(...A); await page.waitForTimeout(200); await page.touchscreen.tap(...B);
  await expect.poll(() => page.evaluate(() => inProgressId)).toBeNull();
  const P = await objPts(page, r);
  expect(Math.abs(P[1][1] - B[1])).toBeLessThan(3);
  assertNoPageErrors(page);
});

test('tap cepat beruntun Path (jeda 200ms) lalu double-tap → semua titik tertanam', async ({ page }) => {
  await gotoApp(page);
  const r = await chartRect(page);
  await openFlyout(page, 'shapes');
  await page.locator('#dtFlyout .dt-item', { has: page.locator('.dt-nm', { hasText: /^Path$/ }) }).click();
  await page.waitForFunction(() => inProgressId != null && chart.getOverlayById(inProgressId).name === 'path');
  const T = [[0.3, 0.55], [0.42, 0.3], [0.55, 0.5], [0.68, 0.25]].map(([fx, fy]) => [r.x + r.width * fx, r.y + r.height * fy]);
  for (const t of T) { await page.touchscreen.tap(...t); await page.waitForTimeout(200); }
  await page.touchscreen.tap(...T[3]);
  await expect.poll(() => page.evaluate(() => inProgressId)).toBeNull();
  const P = await objPts(page, r);
  expect(P).toHaveLength(4);
  P.forEach((p, i) => expect(Math.abs(p[1] - T[i][1]), `titik #${i} Y`).toBeLessThan(3));
});

test('Path: tap demi tap lalu double-tap → selesai, titik = jumlah posisi, tanpa kembar', async ({ page }) => {
  await gotoApp(page);
  const r = await chartRect(page);
  await openFlyout(page, 'shapes');
  await page.locator('#dtFlyout .dt-item', { has: page.locator('.dt-nm', { hasText: /^Path$/ }) }).click();
  await page.waitForFunction(() => inProgressId != null && chart.getOverlayById(inProgressId).name === 'path');
  const T = [[0.3, 0.55], [0.42, 0.3], [0.55, 0.5], [0.68, 0.25]].map(([fx, fy]) => [r.x + r.width * fx, r.y + r.height * fy]);
  for (const t of T.slice(0, 3)) { await page.touchscreen.tap(...t); await page.waitForTimeout(TAP_GAP); }
  expect(await page.evaluate(() => inProgressId)).not.toBeNull();
  await page.touchscreen.tap(...T[3]); await page.waitForTimeout(120); await page.touchscreen.tap(...T[3]);
  await expect.poll(() => page.evaluate(() => inProgressId)).toBeNull();
  const P = await objPts(page, r);
  expect(P).toHaveLength(4);
  P.forEach((p, i) => expect(Math.abs(p[1] - T[i][1]), `titik #${i} Y`).toBeLessThan(3));
  assertNoPageErrors(page);
});
