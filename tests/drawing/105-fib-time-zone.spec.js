// Fib Time Zone — js/draw-fib-timezone.js. Riset TV: docs/tv-gap-research-2026-12-03.md.
// 2 klik; garis vertikal di t1 + n·(t2−t1), n = 0 1 2 3 5 8 13 21 34 55 89; level 0 abu-abu, sisanya #2962FF,
// label di bawah. Perilaku generik (rail, parity, persist, coords, drag, hit) lewat baris TOOL_SPEC.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool } = require('../helpers/draw');

test('geometri: garis di x1 + n·(x2−x1) untuk deret Fibonacci; warna level 0 abu-abu', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'fibTimeZone');
  const r = await page.evaluate((id) => {
    const o = chart.getOverlayById(id);
    const C = o.points.map((p) => {
      const q = chart.convertToPixel({ timestamp: p.timestamp, dataIndex: p.dataIndex, value: p.value }, { paneId: 'candle_pane' });
      return Array.isArray(q) ? q[0] : q;
    });
    return { st: dstyle(o), C, G: ftzGeom(o, C, null), Gw: ftzGeom(o, C, 1000).map((l) => l.value) };
  }, obj.id);
  expect(r.st.color).toBe('#2962ff');
  expect(r.G.map((l) => l.value)).toEqual([0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]);
  const dx = r.C[1].x - r.C[0].x;
  r.G.forEach((l) => expect(Math.abs(l.x - (r.C[0].x + l.value * dx))).toBeLessThan(1e-6));
  expect(Math.abs(r.G[1].x - r.C[1].x)).toBeLessThan(0.5);   // level 1 = titik kedua
  expect(r.G[0].color).toBe('#808080');
  expect(r.G.slice(1).every((l) => l.color === '#2962ff')).toBe(true);
  expect(r.Gw.every((v) => r.G.find((l) => l.value === v).x <= 1001)).toBe(true);   // di luar pane dibuang
  assertNoPageErrors(page);
});

test('dialog Fib Time Zone: Style · Coordinates · Visibility', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'fibTimeZone');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300), obj.id);
  const tabs = await page.$$eval('.dm-tab', (els) => els.map((e) => e.textContent.trim()));
  expect(tabs).toEqual(['Style', 'Coordinates', 'Visibility']);
  expect(await page.locator('.dmodal [data-pane="coords"] input').count()).toBe(4);
  assertNoPageErrors(page);
});
