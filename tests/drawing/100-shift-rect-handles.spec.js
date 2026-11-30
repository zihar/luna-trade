// Rectangle: Shift saat menyeret handle (TradingView, riset Ronde 4).
//   - sudut + Shift → bujur sangkar, sudut seberang diam;
//   - sisi + Shift  → sumbu lain ikut berubah simetris thd pusat (rasio awal dipertahankan).
// Implementasi: dragLockAnchorIdx (js/draw-constrain.js) & rectSideShift (js/box-resize.js).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, toPixels } = require('../helpers/chart');
const { drawTool, overlays } = require('../helpers/draw');

// toleransi sumbu X: tepi kotak snap ke pusat candle (± setengah bar)
const TOL_X = 8, TOL_Y = 1.5;

async function shiftDrag(page, rect, from, to) {
  await page.mouse.move(rect.x + from.x, rect.y + from.y, { steps: 6 });
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(rect.x + (from.x + to.x) / 2, rect.y + (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(rect.x + to.x, rect.y + to.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

function bbox(px) {
  const P = px.filter(Boolean), xs = P.map((p) => p.x), ys = P.map((p) => p.y);
  const L = Math.min(...xs), R = Math.max(...xs), T = Math.min(...ys), B = Math.max(...ys);
  return { L, R, T, B, w: R - L, h: B - T, cx: (L + R) / 2, cy: (T + B) / 2 };
}

async function setup(page) {
  await gotoApp(page);
  const rect = await chartRect(page);
  const targets = [
    { x: Math.round(rect.width * 0.3), y: Math.round(rect.height * 0.35) },
    { x: Math.round(rect.width * 0.3) + 200, y: Math.round(rect.height * 0.35) + 100 },
  ];
  const { obj } = await drawTool(page, 'rect', { rect, targets });
  expect(obj && obj.points.length, 'rect 8 handle').toBe(8);
  return { rect, px: await toPixels(page, obj.points) };
}

test.describe('Rectangle + Shift saat menyeret handle', () => {
  test('sudut BR + Shift → bujur sangkar, sudut TL diam', async ({ page }) => {
    const { rect, px } = await setup(page);
    const b0 = bbox(px);
    await shiftDrag(page, rect, px[4], { x: px[4].x + 60, y: px[4].y + 10 }); // jelas bukan 1:1
    const b1 = bbox(await toPixels(page, (await overlays(page))[0].points));
    expect(Math.abs(b1.w - b1.h), `lebar ${b1.w} ≠ tinggi ${b1.h}`).toBeLessThanOrEqual(TOL_Y + 1);
    expect(Math.abs(b1.L - b0.L), 'sisi kiri bergeser').toBeLessThanOrEqual(TOL_Y);
    expect(Math.abs(b1.T - b0.T), 'sisi atas bergeser').toBeLessThanOrEqual(TOL_Y);
    expect(Math.abs(b1.w - 260), 'sisi = dimensi terbesar').toBeLessThanOrEqual(TOL_X * 2);
    assertNoPageErrors(page);
  });

  test('sisi kanan + Shift → tinggi ikut berubah simetris thd pusat', async ({ page }) => {
    const { rect, px } = await setup(page);
    const b0 = bbox(px);
    await shiftDrag(page, rect, px[3], { x: px[3].x + 80, y: px[3].y + 30 }); // y kursor harus diabaikan
    const b1 = bbox(await toPixels(page, (await overlays(page))[0].points));
    expect(Math.abs(b1.L - b0.L), 'sisi kiri bergeser').toBeLessThanOrEqual(TOL_Y);
    expect(b1.w - b0.w, 'lebar tak bertambah').toBeGreaterThan(60);
    expect(Math.abs(b1.cy - b0.cy), 'pusat vertikal bergeser (harus simetris)').toBeLessThanOrEqual(TOL_Y);
    expect(Math.abs(b1.h / b1.w - b0.h / b0.w), 'rasio tak dipertahankan').toBeLessThanOrEqual(0.03);
    assertNoPageErrors(page);
  });

  test('sisi bawah + Shift → lebar ikut berubah simetris thd pusat', async ({ page }) => {
    const { rect, px } = await setup(page);
    const b0 = bbox(px);
    await shiftDrag(page, rect, px[5], { x: px[5].x - 50, y: px[5].y + 40 }); // x kursor harus diabaikan
    const b1 = bbox(await toPixels(page, (await overlays(page))[0].points));
    expect(Math.abs(b1.T - b0.T), 'sisi atas bergeser').toBeLessThanOrEqual(TOL_Y);
    expect(Math.abs(b1.h - b0.h - 40), 'tinggi tak mengikuti kursor').toBeLessThanOrEqual(TOL_Y);
    expect(Math.abs(b1.cx - b0.cx), 'pusat horizontal bergeser (harus simetris)').toBeLessThanOrEqual(TOL_X);
    expect(b1.w - b0.w, 'lebar tak ikut melebar').toBeGreaterThan(50);
    assertNoPageErrors(page);
  });
});
