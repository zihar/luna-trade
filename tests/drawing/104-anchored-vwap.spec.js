// Anchored VWAP — js/draw-avwap.js. Riset TV: docs/tv-gap-research-2026-12-03.md.
// 1 klik; jangkar hanya waktu (handle menempel ke VWAP, bukan harga klik); sumber hlc3; band σ ±1 aktif,
// ±2/±3 mati; VWAP #1e88e5, band #4caf50, 1px. Dialog: Style · Coordinates · Visibility.
// Perilaku generik (rail, parity X, persist, coords, drag, hit) ikut tergarap lewat baris TOOL_SPEC.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool } = require('../helpers/draw');

test('rumus: VWAP kumulatif hlc3 berbobot volume + σ band dari bar jangkar', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(() => {
    const dl = chart.getDataList(), i0 = dl.length - 40;
    const S = avwapSeries(dl, i0);
    // hitung ulang mandiri (dua-lintas: mean dulu, lalu varians) untuk bar ke-k
    const ref = (k) => {
      let sv = 0, spv = 0;
      for (let i = i0; i <= i0 + k; i++) { const p = (dl[i].high + dl[i].low + dl[i].close) / 3; sv += dl[i].volume; spv += dl[i].volume * p; }
      const m = spv / sv;
      let var_ = 0;
      for (let i = i0; i <= i0 + k; i++) { const p = (dl[i].high + dl[i].low + dl[i].close) / 3; var_ += dl[i].volume * (p - m) ** 2; }
      return { m, sd: Math.sqrt(var_ / sv) };
    };
    const ks = [0, 1, 10, 39];
    return {
      n: S.vwap.length,
      first: S.vwap[0], hlc3: (dl[i0].high + dl[i0].low + dl[i0].close) / 3, sd0: S.sd[0],
      errM: Math.max(...ks.map((k) => Math.abs(S.vwap[k] - ref(k).m))),
      errS: Math.max(...ks.map((k) => Math.abs(S.sd[k] - ref(k).sd))),
      flat: avwapSeries(dl.map((b) => ({ ...b, volume: 0 })), i0).vwap[1],
      flatRef: ((dl[i0].high + dl[i0].low + dl[i0].close) / 3 + (dl[i0 + 1].high + dl[i0 + 1].low + dl[i0 + 1].close) / 3) / 2,
    };
  });
  expect(r.n).toBe(40);
  expect(r.first).toBeCloseTo(r.hlc3, 10);
  expect(r.sd0).toBe(0);
  expect(r.errM).toBeLessThan(1e-9);
  expect(r.errS).toBeLessThan(1e-7);
  expect(r.flat).toBeCloseTo(r.flatRef, 10);   // volume nol → bobot rata
  assertNoPageErrors(page);
});

test('jangkar: waktu candle, harga titik = hlc3 bar jangkar (bukan harga klik); default TV', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'anchoredVwap');
  const r = await page.evaluate((id) => {
    const o = chart.getOverlayById(id), dl = chart.getDataList();
    const i = avwapAnchorIdx(dl, o.points[0]), b = dl[i];
    return { st: dstyle(o), value: o.points[0].value, hlc3: (b.high + b.low + b.close) / 3,
      snapped: o.points[0].timestamp == null || dl.some((x) => x.timestamp === o.points[0].timestamp),
      bands: avwapBandsOf(o).map((x) => [x.mult, x.color, x.on]) };
  }, obj.id);
  expect(r.st.color).toBe('#1e88e5');
  expect(r.st.size).toBe(1);
  expect(r.value).toBeCloseTo(r.hlc3, 8);
  expect(r.snapped).toBe(true);
  expect(r.bands).toEqual([[1, '#4caf50', true], [2, '#808000', false], [3, '#00897b', false]]);
  assertNoPageErrors(page);
});

test('geometri: garis VWAP + band ±1σ di bar yang tampak; label nilai terakhir', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'anchoredVwap');
  const r = await page.evaluate((id) => {
    const o = chart.getOverlayById(id), dl = chart.getDataList();
    const xAxis = { convertToPixel: (i) => i }, yAxis = { convertToPixel: (v) => v };
    const G = avwapGeom(o, xAxis, yAxis, 1000);
    const S = avwapSeries(dl, G.i0);
    const k = G.vwap.length - 1, i = G.vwap[k].x;
    return { nb: G.bands.length, mult: G.bands[0].mult, x0: G.vwap[0].x, i0: G.i0,
      last: G.last, lastRef: S.vwap[S.vwap.length - 1],
      up: G.bands[0].up[k].y - G.vwap[k].y, dn: G.vwap[k].y - G.bands[0].dn[k].y, sd: S.sd[i - G.i0] };
  }, obj.id);
  expect(r.nb).toBe(1);
  expect(r.mult).toBe(1);
  expect(r.x0).toBeGreaterThanOrEqual(r.i0);          // tak ada garis sebelum jangkar
  expect(r.last).toBe(r.lastRef);
  expect(r.up).toBeCloseTo(r.sd, 9);
  expect(r.dn).toBeCloseTo(r.sd, 9);
  assertNoPageErrors(page);
});

test('dialog Anchored VWAP: Style · Coordinates (Bar saja) · Visibility; rail di seksi Volume-based', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'anchoredVwap');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300), obj.id);
  const tabs = await page.$$eval('.dm-tab', (els) => els.map((e) => e.textContent.trim()));
  expect(tabs).toEqual(['Style', 'Coordinates', 'Visibility']);
  expect(await page.locator('.dmodal [data-pane="coords"] input').count()).toBe(1);
  assertNoPageErrors(page);
});

test('seret handle: jangkar pindah ke candle lain, harga tetap menempel ke VWAP (bukan kursor)', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'anchoredVwap');
  const info = () => page.evaluate((id) => {
    const o = chart.getOverlayById(id), dl = chart.getDataList();
    const i = avwapAnchorIdx(dl, o.points[0]), b = dl[i];
    let c = chart.convertToPixel(o.points[0], { paneId: 'candle_pane' }); if (Array.isArray(c)) c = c[0];
    return { i, value: o.points[0].value, hlc3: (b.high + b.low + b.close) / 3, px: c };
  }, obj.id);
  const a = await info();
  await page.mouse.click(rect.x + a.px.x, rect.y + a.px.y); await page.waitForTimeout(400);
  await page.mouse.move(rect.x + a.px.x, rect.y + a.px.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.move(rect.x + a.px.x + 60, rect.y + a.px.y + 50, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const b = await info();
  expect(b.i).toBeGreaterThan(a.i);
  expect(b.value).toBeCloseTo(b.hlc3, 8);
  assertNoPageErrors(page);
});
