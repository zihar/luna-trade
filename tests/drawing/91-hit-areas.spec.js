// Area hit ala TradingView (T12):
//   - Rectangle / Circle / Ellipse: hanya TEPI yang bisa di-hover/klik; isinya tembus ke chart.
//   - Parallel Channel / Price Channel: isi di antara dua garis bisa di-hover/klik.
//   - Callout: hanya kotak label; garis penunjuknya bukan area hit.
// Diukur lewat `hoverId` (onMouseEnter overlay) — sumber yang sama dgn handle & kursor hover.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { toPixels } = require('../helpers/chart');
const { drawTool } = require('../helpers/draw');

/** Arahkan mouse ke (x,y) pane-relatif, lalu baca hoverId. Gerak lewat titik netral dulu supaya
 *  mouseenter/leave benar-benar terpicu. */
async function hoverAt(page, rect, p) {
  await page.mouse.move(rect.x + 5, rect.y + 5);
  await page.waitForTimeout(60);
  await page.mouse.move(rect.x + p.x, rect.y + p.y, { steps: 4 });
  await page.waitForTimeout(120);
  return page.evaluate(() => hoverId);
}
const mid = (a, b, t = 0.5) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

test.describe('area hit bentuk (T12)', () => {
  test('rect: tengah kotak tembus, tepi kena', async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'rect');
    const px = await toPixels(page, obj.points);
    const a = px[0], b = px[4];
    expect(await hoverAt(page, rect, mid(a, b)), 'isi rect tak boleh jadi area hit').toBeNull();
    expect(await hoverAt(page, rect, { x: (a.x + b.x) / 2, y: a.y }), 'tepi atas rect').toBe(obj.id);
    assertNoPageErrors(page);
  });

  test('circle: pusat tembus, keliling kena', async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'circle');
    const [c, e] = await toPixels(page, obj.points);
    const r = Math.hypot(e.x - c.x, e.y - c.y);
    expect(await hoverAt(page, rect, { x: c.x + r * 0.3, y: c.y }), 'isi circle').toBeNull();
    expect(await hoverAt(page, rect, { x: c.x + r, y: c.y }), 'keliling circle').toBe(obj.id);
    assertNoPageErrors(page);
  });

  test('ellipse: pusat tembus, keliling kena', async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'ellipse');
    // 3 titik: P0–P1 sumbu, P2 tinggi (jarak tegak lurus ke sumbu)
    const [a, b, h] = await toPixels(page, obj.points);
    const c = mid(a, b), L = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
    const d = (h.x - c.x) * nx + (h.y - c.y) * ny;   // bertanda: sisi P2
    expect(await hoverAt(page, rect, c), 'isi ellipse').toBeNull();
    // ujung sumbu pendek di sisi P2 — titik di keliling yang bukan handle
    expect(await hoverAt(page, rect, { x: c.x + nx * d, y: c.y + ny * d }), 'keliling ellipse').toBe(obj.id);
    assertNoPageErrors(page);
  });

  for (const name of ['parallelStraightLine', 'priceChannelLine']) {
    test(`${name}: isi channel kena`, async ({ page }) => {
      await gotoApp(page);
      const { obj, rect } = await drawTool(page, name);
      const [p0, p1, p2] = await toPixels(page, obj.points);
      const onL1 = { x: p2.x, y: p0.y + ((p1.y - p0.y) * (p2.x - p0.x)) / (p1.x - p0.x) };
      // tengah antara garis-1 dan garis paralel yang lewat p2, digeser sedikit agar tak menimpa handle p2
      const inside = mid(onL1, p2);
      inside.x -= 15;
      inside.y -= ((p1.y - p0.y) / (p1.x - p0.x)) * 15;
      expect(await hoverAt(page, rect, inside), 'isi channel harus area hit').toBe(obj.id);
      assertNoPageErrors(page);
    });
  }

  test('callout: garis penunjuk tembus, kotak label kena', async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'callout');
    const [anchor, label] = await toPixels(page, obj.points);
    expect(await hoverAt(page, rect, mid(anchor, label, 0.3)), 'penunjuk callout').toBeNull();
    expect(await hoverAt(page, rect, label), 'kotak label callout').toBe(obj.id);
    assertNoPageErrors(page);
  });
});
