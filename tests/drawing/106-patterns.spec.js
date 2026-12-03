// Pola XABCD & ABCD — js/draw-patterns.js. Riset TV: docs/tv-gap-research-2026-12-03.md.
//   XABCD: 5 klik, label rasio AB/XA, BC/AB, CD/BC, AD/XA; dua segitiga terisi; #2962FF.
//   ABCD : 4 klik, label rasio BC/AB, CD/BC; tanpa isi; #089981.
// Perilaku generik (rail, parity, persist, coords, drag, hit) ikut tergarap lewat baris TOOL_SPEC.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool } = require('../helpers/draw');

/** Geometri objek + rasio yang dihitung ulang di sini dari harga titik (rujukan independen). */
async function geomOf(page, id) {
  return page.evaluate((id) => {
    const o = chart.getOverlayById(id);
    const C = o.points.map((p) => {
      const q = chart.convertToPixel({ timestamp: p.timestamp, dataIndex: p.dataIndex, value: p.value }, { paneId: 'candle_pane' });
      return Array.isArray(q) ? q[0] : q;
    });
    const v = o.points.map((p) => p.value);
    return { st: dstyle(o), C, v, G: patternGeom(o.name, C, v) };
  }, id);
}
const leg = (v, i, j) => Math.abs(v[j] - v[i]);
const near = (a, b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);

test('XABCD: kaki X→A→B→C→D, dua segitiga, rasio AB/XA BC/AB CD/BC AD/XA', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'xabcd');
  expect(obj.points.length).toBe(5);
  const { st, C, v, G } = await geomOf(page, obj.id);
  expect(st.color).toBe('#2962ff');
  expect(st.fillAlpha).toBe(20);
  expect(G.legs.length).toBe(4);
  G.legs.forEach((l, i) => { near(l[0], C[i]); near(l[1], C[i + 1]); });
  expect(G.tris.length).toBe(2);
  [[0, 1, 2], [2, 3, 4]].forEach((t, k) => t.forEach((i, j) => near(G.tris[k][j], C[i])));
  const want = [
    [0, 2, leg(v, 1, 2) / leg(v, 0, 1)],   // X–B : AB/XA
    [1, 3, leg(v, 2, 3) / leg(v, 1, 2)],   // A–C : BC/AB
    [2, 4, leg(v, 3, 4) / leg(v, 2, 3)],   // B–D : CD/BC
    [0, 4, leg(v, 1, 4) / leg(v, 0, 1)],   // X–D : AD/XA
  ];
  expect(G.ratios.length).toBe(4);
  want.forEach(([a, b, r], k) => {
    near(G.ratios[k].pts[0], C[a]); near(G.ratios[k].pts[1], C[b]);
    expect(G.ratios[k].value).toBeCloseTo(r, 9);
  });
  expect(G.labels.map((l) => l.text)).toEqual(['X', 'A', 'B', 'C', 'D']);
  // label di atas puncak, di bawah lembah
  G.labels.forEach((l, i) => {
    const nb = [i - 1, i + 1].filter((j) => j >= 0 && j < 5);
    const peak = v[i] >= nb.reduce((s, j) => s + v[j], 0) / nb.length;
    expect(l.up).toBe(peak);
    expect(l.y < C[i].y).toBe(peak);
  });
  assertNoPageErrors(page);
});

test('ABCD: kaki A→B→C→D tanpa isi, rasio BC/AB & CD/BC, #089981', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'abcd');
  expect(obj.points.length).toBe(4);
  const { st, C, v, G } = await geomOf(page, obj.id);
  expect(st.color).toBe('#089981');
  expect(G.legs.length).toBe(3);
  expect(G.tris).toEqual([]);
  expect(G.ratios.length).toBe(2);
  near(G.ratios[0].pts[0], C[0]); near(G.ratios[0].pts[1], C[2]);
  near(G.ratios[1].pts[0], C[1]); near(G.ratios[1].pts[1], C[3]);
  expect(G.ratios[0].value).toBeCloseTo(leg(v, 1, 2) / leg(v, 0, 1), 9);
  expect(G.ratios[1].value).toBeCloseTo(leg(v, 2, 3) / leg(v, 1, 2), 9);
  expect(G.labels.map((l) => l.text)).toEqual(['A', 'B', 'C', 'D']);
  assertNoPageErrors(page);
});

test('rasio: penyebut nol / titik belum ada → tanpa label; format 3 desimal', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(() => {
    const C = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 5 }];
    const flat = patternGeom('xabcd', C, [1, 1, 1.5]);            // XA = 0 → AB/XA tak terdefinisi
    const part = patternGeom('xabcd', C, [1, 2, 1.5]);            // baru 3 titik: hanya X–B
    return { flat: flat.ratios.map((x) => x.value), part: part.ratios.length, tris: part.tris.length,
      legs: part.legs.length, f: fmtPatternRatio(0.61803), f2: fmtPatternRatio(1.2715) };
  });
  expect(r.flat).toEqual([null]);
  expect(r.part).toBe(1);
  expect(r.tris).toBe(1);
  expect(r.legs).toBe(2);
  expect(r.f).toBe('0.618');
  expect(r.f2).toBe('1.272');
  assertNoPageErrors(page);
});

test('dialog XABCD: Style (dgn Background) · Coordinates · Visibility; ABCD tanpa Background', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'xabcd');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300), obj.id);
  const tabs = await page.$$eval('.dm-tab', (els) => els.map((e) => e.textContent.trim()));
  expect(tabs).toEqual(['Style', 'Coordinates', 'Visibility']);
  expect(await page.locator('.dmodal [data-pane="coords"] input').count()).toBe(10);   // 5 titik × Price + Bar
  const hasFill = await page.evaluate(() => FILL_OBJS.has('xabcd') && !FILL_OBJS.has('abcd'));
  expect(hasFill).toBe(true);
  assertNoPageErrors(page);
});
