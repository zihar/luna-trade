// Gestur sentuh di sumbu harga & waktu (js/price-scale.js, attachAxisTouch).
//
// klinecharts 9.8.10 hanya men-skala lewat seret sumbu di jalur MOUSE; di ponsel seret sumbu harga
// tak mengubah apa pun (temuan audit mobile 2026-12-10). Yang dipatok:
//   1. seret sumbu harga ke bawah = rentang membesar (memampatkan), ke atas = mengecil (meregang).
//   2. ketuk 2× di sumbu harga = kembali auto-scale.
//   3. seret sumbu waktu mengubah jarak bar, dua arah (kiri = melebar).
//   4. seret di area plot tetap scroll klinecharts, rentang harga tak tersentuh.
//   5. seret VERTIKAL di area plot = geser harga ala TradingView mobile (attachTouchPan): auto-scale
//      mati, rentang bergeser searah jari, lebarnya tetap; tombol Auto muncul & mengembalikan auto.
//   6. seret diagonal ke ATAS tetap menggeser waktu (klinecharts sendiri melewatinya).
//   7. seret objek gambar tak menggeser harga.

const { test, expect, devices } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, plotWidth, barSpaceApi } = require('../helpers/chart');

const iphone = devices['iPhone 13'];
test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

const touch = (cdp, type, pts) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });

async function drag(cdp, page, from, to, steps = 8) {
  await touch(cdp, 'touchStart', [from]);
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, 'touchMove', [[from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]]);
  }
  await touch(cdp, 'touchEnd', []);
  await page.waitForTimeout(100);
}

const candleRange = (page) => page.evaluate(() => {
  const ax = chart.getAllDrawPanes().find((p) => p.getId() === 'candle_pane').getAxisComponent();
  const r = ax.getRange();
  return { range: r.range, auto: ax.getAutoCalcTickFlag() };
});

async function setup(page) {
  await gotoApp(page);
  const r = await chartRect(page);
  const pw = await plotWidth(page);
  const xb = await page.evaluate(() => chart.getXAxisPane().getBounding());
  return {
    r,
    axisX: r.x + (pw + r.width) / 2,               // tengah sumbu harga
    midY: r.y + xb.top * 0.5,                      // tengah tinggi pane candle
    timeY: r.y + xb.top + xb.height / 2,           // tengah sumbu waktu
    plotX: r.x + pw * 0.5,
    cdp: await page.context().newCDPSession(page),
  };
}

test('seret sumbu harga: bawah memampatkan, atas meregang; ketuk 2× = auto lagi', async ({ page }) => {
  const s = await setup(page);
  const r0 = await candleRange(page);
  expect(r0.auto).toBe(true);

  await drag(s.cdp, page, [s.axisX, s.midY - 60], [s.axisX, s.midY + 60]);
  const r1 = await candleRange(page);
  expect(r1.auto).toBe(false);
  expect(r1.range / r0.range).toBeGreaterThan(1.4);

  await drag(s.cdp, page, [s.axisX, s.midY + 60], [s.axisX, s.midY - 100]);
  const r2 = await candleRange(page);
  expect(r2.range).toBeLessThan(r0.range);

  await touch(s.cdp, 'touchStart', [[s.axisX, s.midY]]); await touch(s.cdp, 'touchEnd', []);
  await page.waitForTimeout(80);
  await touch(s.cdp, 'touchStart', [[s.axisX, s.midY]]); await touch(s.cdp, 'touchEnd', []);
  await expect.poll(async () => (await candleRange(page)).auto).toBe(true);
  expect((await candleRange(page)).range).toBeCloseTo(r0.range, 6);
  assertNoPageErrors(page);
});

test('seret sumbu waktu mengubah jarak bar dua arah', async ({ page }) => {
  const s = await setup(page);
  const b0 = await barSpaceApi(page);
  await drag(s.cdp, page, [s.plotX + 60, s.timeY], [s.plotX - 60, s.timeY]);
  const b1 = await barSpaceApi(page);
  expect(b1).toBeGreaterThan(b0 * 1.3);
  await drag(s.cdp, page, [s.plotX - 60, s.timeY], [s.plotX + 120, s.timeY]);
  expect(await barSpaceApi(page)).toBeLessThan(b1 * 0.6);
  assertNoPageErrors(page);
});

test('seret di area plot tetap scroll, skala harga tak berubah jadi manual', async ({ page }) => {
  const s = await setup(page);
  const before = await page.evaluate(() => chart.getVisibleRange().from);
  await drag(s.cdp, page, [s.plotX - 80, s.midY], [s.plotX + 80, s.midY]);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => chart.getVisibleRange().from)).toBeLessThan(before);
  expect((await candleRange(page)).auto).toBe(true);
  assertNoPageErrors(page);
});

// getVisibleRange().from tak bergerak selama ruang kosong kanan masih menyusut → ukur jarak kanan
const offRight = (page) => page.evaluate(() => chart.getOffsetRightDistance());
const candleFrom = (page) => page.evaluate(() =>
  chart.getAllDrawPanes().find((p) => p.getId() === 'candle_pane').getAxisComponent().getRange().from);

test('seret vertikal di plot menggeser harga (auto mati); tombol Auto mengembalikan', async ({ page }) => {
  const s = await setup(page);
  const r0 = await candleRange(page), f0 = await candleFrom(page);
  await expect(page.locator('#autoScaleBtn')).toBeHidden();

  // jari turun 100px → harga ikut turun = rentang bergeser ke atas sebesar 100/tinggi pane
  await drag(s.cdp, page, [s.plotX, s.midY - 50], [s.plotX, s.midY + 50]);
  const r1 = await candleRange(page), f1 = await candleFrom(page);
  expect(r1.auto).toBe(false);
  expect(r1.range).toBeCloseTo(r0.range, 6);
  const paneH = await page.evaluate(() => chart.getAllDrawPanes().find((p) => p.getId() === 'candle_pane').getBounding().height);
  expect((f1 - f0) / r0.range).toBeCloseTo(100 / paneH, 2);

  // tanpa auto, seret berikutnya langsung ikut (tak ada ambang) — naik 30px
  await drag(s.cdp, page, [s.plotX, s.midY], [s.plotX, s.midY - 30]);
  expect(await candleFrom(page)).toBeLessThan(f1);

  const btn = page.locator('#autoScaleBtn');
  await expect(btn).toBeVisible();
  const bb = await btn.boundingBox();
  expect(bb.x + bb.width).toBeLessThanOrEqual(s.r.x + (await plotWidth(page)));   // tak menutupi sumbu harga
  await btn.tap();
  await expect.poll(async () => (await candleRange(page)).auto).toBe(true);
  expect((await candleRange(page)).range).toBeCloseTo(r0.range, 6);
  await expect(btn).toBeHidden();
  assertNoPageErrors(page);
});

test('getar vertikal kecil saat geser waktu tak mematikan auto-scale', async ({ page }) => {
  const s = await setup(page);
  await drag(s.cdp, page, [s.plotX - 80, s.midY], [s.plotX + 80, s.midY + 8]);
  expect((await candleRange(page)).auto).toBe(true);
  assertNoPageErrors(page);
});

test('seret diagonal ke atas tetap menggeser waktu', async ({ page }) => {
  const s = await setup(page);
  const before = await offRight(page);
  // |dx| 60 < naik 160: cabang scroll klinecharts tak jalan — attachTouchPan yang menggeser
  await drag(s.cdp, page, [s.plotX - 30, s.midY + 80], [s.plotX + 30, s.midY - 80], 12);
  await page.waitForTimeout(300);
  expect(before - (await offRight(page))).toBeGreaterThan(40);   // jari ke kanan 60px
  expect((await candleRange(page)).auto).toBe(false);
  assertNoPageErrors(page);
});

test('seret objek gambar memindah objek, bukan harga', async ({ page }) => {
  const s = await setup(page);
  const id = await page.evaluate(() => {
    const ax = chart.getAllDrawPanes().find((p) => p.getId() === 'candle_pane').getAxisComponent();
    const r = ax.getRange();
    return chart.createOverlay({ name: 'horizontalStraightLine', points: [{ value: (r.realFrom + r.realTo) / 2 }] });
  });
  const y0 = await page.evaluate((id) => chart.convertToPixel({ value: chart.getOverlayById(id).points[0].value }, { paneId: 'candle_pane' }).y, id);
  const v0 = await page.evaluate((id) => chart.getOverlayById(id).points[0].value, id);
  await drag(s.cdp, page, [s.plotX, s.r.y + y0], [s.plotX, s.r.y + y0 + 60]);
  expect(await page.evaluate((id) => chart.getOverlayById(id).points[0].value, id)).toBeLessThan(v0);
  expect((await candleRange(page)).auto).toBe(true);
  assertNoPageErrors(page);
});
