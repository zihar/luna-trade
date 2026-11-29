// Date Range (T17) — tampilan ala TradingView: kotak berarsir selebar rentang waktu, panah
// horizontal di tengah, label "N bars, durasi" di bawah. Interior kotak WAJIB bisa di-hover/klik
// (TV: interior Date Range adalah area hit) — dulu tool ini hanya garis diagonal sehingga interior
// tak terjangkau. Label diuji lewat fungsi page (dateRangeLabel), bukan OCR canvas.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool } = require('../helpers/draw');
const { chartRect, toPixels } = require('../helpers/chart');

test('label Date Range: jamak benar + durasi Inggris', async ({ page }) => {
  await gotoApp(page);
  const out = await page.evaluate(() => [dateRangeLabel(1, 15 * 6e4), dateRangeLabel(12, 3 * 36e5)]);
  expect(out).toEqual(['1 bar, 15m', '12 bars, 3h']);
  assertNoPageErrors(page);
});

test('interior kotak Date Range bisa di-hover & dipilih (bukan cuma garis diagonal)', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  const { obj } = await drawTool(page, 'dateRange', {
    rect,
    targets: [{ x: rect.width * 0.35, y: rect.height * 0.3 }, { x: rect.width * 0.6, y: rect.height * 0.65 }],
  });
  expect(obj && obj.name).toBe('dateRange');
  const [a, b] = await toPixels(page, obj.points);
  // titik di dalam kotak yang JAUH dari diagonal a→b, panah tengah, & garis tepi:
  // seperempat lebar dari kanan, seperlima tinggi dari atas.
  const p = { x: a.x + (b.x - a.x) * 0.75, y: Math.min(a.y, b.y) + Math.abs(b.y - a.y) * 0.2 };
  await page.mouse.move(rect.x + p.x, rect.y + p.y, { steps: 4 });
  await expect.poll(() => page.evaluate(() => hoverId)).toBe(obj.id);
  await page.mouse.click(rect.x + p.x, rect.y + p.y);
  await expect.poll(() => page.evaluate(() => selectedId)).toBe(obj.id);
  assertNoPageErrors(page);
});

test('Date Range punya Background di tab Style (default arsir aktif)', async ({ page }) => {
  await gotoApp(page);
  const st = await page.evaluate(() => ({ fill: FILL_OBJS.has('dateRange'), d: DRAW_DEFAULT.dateRange }));
  expect(st.fill).toBe(true);
  expect(st.d.fillAlpha).toBeGreaterThan(0);
});
