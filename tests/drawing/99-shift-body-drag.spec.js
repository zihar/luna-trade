// Shift + seret BADAN objek → gerak dikunci ke SATU sumbu (horizontal/vertikal, mana yang dominan).
// Perilaku TradingView, terverifikasi riset Ronde 4 (Trend & Long; diagonal → horizontal).
// Implementasi: bodyAxisLock (js/draw-constrain.js), dipakai onPressedMoving (js/draw-tools.js)
// dan msDragMove (js/draw-multi-select.js).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, toPixels } = require('../helpers/chart');
const { drawTool, overlays, hoverableSpot } = require('../helpers/draw');

const TOL_PX = 1.5;

async function dragBody(page, rect, from, to, shift) {
  await page.mouse.move(rect.x + from.x, rect.y + from.y, { steps: 6 });
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(rect.x + (from.x + to.x) / 2, rect.y + (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(rect.x + to.x, rect.y + to.y, { steps: 8 });
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Titik tengah dua titik → badan garis, jauh dari handle. */
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

async function setup(page, tool, targets) {
  await gotoApp(page);
  const rect = await chartRect(page);
  const { obj } = await drawTool(page, tool, targets ? { rect, targets: targets(rect) } : { rect });
  expect(obj, `${tool} harus terbentuk`).toBeTruthy();
  return { rect, obj };
}

const trendTargets = (r) => [
  { x: Math.round(r.width * 0.3), y: Math.round(r.height * 0.4) },
  { x: Math.round(r.width * 0.5), y: Math.round(r.height * 0.6) },
];

test.describe('Shift + seret badan: kunci satu sumbu', () => {
  test('trendline: dominan horizontal → harga tak berubah', async ({ page }) => {
    const { rect, obj } = await setup(page, 'trendline', trendTargets);
    const before = await toPixels(page, obj.points);
    const grab = mid(before[0], before[1]);
    await dragBody(page, rect, grab, { x: grab.x + 160, y: grab.y + 45 }, true);
    const after = await toPixels(page, (await overlays(page))[0].points);
    for (let i = 0; i < 2; i++) {
      expect(Math.abs(after[i].y - before[i].y), `titik #${i} ikut bergeser vertikal`).toBeLessThanOrEqual(TOL_PX);
      expect(Math.abs(after[i].x - before[i].x - 160), `titik #${i} tak bergeser horizontal`).toBeLessThanOrEqual(12);
    }
    assertNoPageErrors(page);
  });

  test('trendline: dominan vertikal → waktu tak berubah', async ({ page }) => {
    const { rect, obj } = await setup(page, 'trendline', trendTargets);
    const before = (await overlays(page))[0].points;
    const bpx = await toPixels(page, before);
    const grab = mid(bpx[0], bpx[1]);
    await dragBody(page, rect, grab, { x: grab.x + 30, y: grab.y - 120 }, true);
    const after = (await overlays(page))[0].points;
    const apx = await toPixels(page, after);
    for (let i = 0; i < 2; i++) {
      expect(after[i].timestamp, `titik #${i} pindah bar`).toBe(before[i].timestamp);
      expect(Math.abs(apx[i].y - bpx[i].y + 120), `titik #${i} tak bergeser vertikal`).toBeLessThanOrEqual(TOL_PX);
    }
    assertNoPageErrors(page);
  });

  test('kontrol: tanpa Shift badan bergeser di kedua sumbu', async ({ page }) => {
    const { rect, obj } = await setup(page, 'trendline', trendTargets);
    const before = await toPixels(page, obj.points);
    const grab = mid(before[0], before[1]);
    await dragBody(page, rect, grab, { x: grab.x + 160, y: grab.y + 45 }, false);
    const after = await toPixels(page, (await overlays(page))[0].points);
    expect(Math.abs(after[0].y - before[0].y - 45)).toBeLessThanOrEqual(TOL_PX);
    assertNoPageErrors(page);
  });

  test('longPosition: dominan horizontal → entry/TP/SL tetap di harganya', async ({ page }) => {
    const { rect, obj } = await setup(page, 'longPosition');
    const before = (await overlays(page))[0].points;
    const bpx = await toPixels(page, before);
    // badan: tengah garis Entry (antara handle Entry-kiri #0 & Entry-kanan #5), jatuh ke spot hoverable lain bila sempit
    let grab = mid(bpx[0], bpx[5]);
    if (Math.abs(bpx[5].x - bpx[0].x) < 40) grab = await hoverableSpot(page, obj, rect, bpx);
    await dragBody(page, rect, grab, { x: grab.x + 150, y: grab.y + 50 }, true);
    const after = (await overlays(page))[0].points;
    const apx = await toPixels(page, after);
    before.forEach((p, i) => {
      expect(after[i].value, `titik #${i} pindah harga`).toBeCloseTo(p.value, 6);
    });
    expect(apx[0].x - bpx[0].x, 'posisi tak bergeser horizontal').toBeGreaterThan(100);
    assertNoPageErrors(page);
  });

  test('verticalStraightLine: dominan vertikal → bar tetap', async ({ page }) => {
    const { rect, obj } = await setup(page, 'verticalStraightLine');
    const before = (await overlays(page))[0].points;
    const bpx = await toPixels(page, before);
    const grab = { x: bpx[0].x, y: Math.round(rect.height * 0.3) };
    await dragBody(page, rect, grab, { x: grab.x + 40, y: grab.y + 150 }, true);
    const after = (await overlays(page))[0].points;
    expect(after[0].timestamp, 'vertical pindah bar padahal gerak dominan vertikal').toBe(before[0].timestamp);
    assertNoPageErrors(page);
  });
});
