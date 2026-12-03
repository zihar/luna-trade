// Pitchfork (Andrew's) — js/draw-pitchfork.js. Riset TV: docs/tv-gap-research-2026-12-03.md.
// 3 klik; median dari P1 lewat titik tengah P2–P3; level k di kedua sisi, sejajar median, level 1 lewat
// P2 & P3; default aktif 0.5 & 1; median #F23645 2px. Dialog TV: Style · Coordinates · Visibility.
// Perilaku generik (rail, parity, persist, coords, drag, hit) ikut tergarap lewat baris TOOL_SPEC.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool } = require('../helpers/draw');

test('geometri: median P1→tengah(P2,P3), level 1 lewat P2 & P3, semua garis sejajar median', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'pitchfork');
  const r = await page.evaluate((id) => {
    const o = chart.getOverlayById(id);
    const C = o.points.map((p) => {
      const q = chart.convertToPixel({ timestamp: p.timestamp, dataIndex: p.dataIndex, value: p.value }, { paneId: 'candle_pane' });
      return Array.isArray(q) ? q[0] : q;
    });
    const G = pitchforkGeom(o, C, 1000, 600);
    const dir = (a, b) => ({ x: b.x - a.x, y: b.y - a.y });
    const cross = (u, v) => (u.x * v.y - u.y * v.x) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y));
    const md = dir(G.median[0], G.median[1]);
    const M = { x: (C[1].x + C[2].x) / 2, y: (C[1].y + C[2].y) / 2 };
    return {
      st: dstyle(o), C, M, G,
      medianThroughM: Math.abs(cross(md, dir(C[0], M))),
      parallel: Math.max(...G.up.concat(G.dn).map((r) => Math.abs(cross(md, dir(r.pts[0], r.pts[1]))))),
    };
  }, obj.id);
  const near = (a, b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);
  expect(r.st.color).toBe('#f23645');
  expect(r.st.size).toBe(2);
  near(r.G.median[0], r.C[0]);
  expect(r.medianThroughM).toBeLessThan(1e-6);
  expect(r.parallel).toBeLessThan(1e-6);
  expect(r.G.up.map((x) => x.value)).toEqual([0.5, 1]);
  expect(r.G.dn.map((x) => x.value)).toEqual([0.5, 1]);
  expect(r.G.up.map((x) => x.color)).toEqual(['#089981', '#2962ff']);
  near(r.G.up[1].pts[0], r.C[1]);                       // level 1 lewat P2
  near(r.G.dn[1].pts[0], r.C[2]);                       // … dan P3
  near(r.G.up[0].pts[0], { x: (r.M.x + r.C[1].x) / 2, y: (r.M.y + r.C[1].y) / 2 });   // 0.5 = separuh M→P2
  assertNoPageErrors(page);
});

test('dialog Pitchfork: Style · Coordinates · Visibility; rail di seksi Pitchforks', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'pitchfork');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300), obj.id);
  const tabs = await page.$$eval('.dm-tab', (els) => els.map((e) => e.textContent.trim()));
  expect(tabs).toEqual(['Style', 'Coordinates', 'Visibility']);
  expect(await page.locator('.dmodal [data-pane="coords"] input').count()).toBe(6);   // 3 titik × Price + Bar
  assertNoPageErrors(page);
});
