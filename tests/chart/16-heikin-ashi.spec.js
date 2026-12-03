// Tipe chart Heikin Ashi (js/chart-heikin.js) — rumus TV (docs/tv-gap-research-2026-12-03.md):
//   C = (o+h+l+c)/4 · O = (O_sebelum + C_sebelum)/2 · H = max(h,O,C) · L = min(l,O,C); bar pertama O = (o+c)/2.
// Lapisan tampilan saja: tfData tetap mentah. Ganti tipe tak menggeser viewport.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

/**
 * Cek data chart terhadap rumus HA, dihitung ulang dari OHLC sumbernya: bar yang dibangun dari
 * tfData (versi menyambung, js/bar-gapless.js) — kecuali bar terakhir yang mungkin forming bar live.
 */
const haCheck = (page) =>
  page.evaluate(() => {
    const dl = chart.getDataList();
    const src = sealBars(tfData[currentTF]);
    const byTs = new Map(src.map((b) => [b.timestamp, b]));
    const bad = [];
    let prev = null, matched = 0;
    for (let i = 0; i < dl.length; i++) {
      const d = dl[i], r = byTs.get(d.timestamp) || d.haRaw;
      if (byTs.has(d.timestamp)) matched++;
      const c = (r.open + r.high + r.low + r.close) / 4;
      const o = prev ? (prev.open + prev.close) / 2 : (r.open + r.close) / 2;
      const h = Math.max(r.high, o, c), l = Math.min(r.low, o, c);
      const off = (a, b) => Math.abs(a - b) > 1e-9;
      if (off(d.open, o) || off(d.close, c) || off(d.high, h) || off(d.low, l)) bad.push({ i, d, want: { o, h, l, c } });
      prev = d;
    }
    return { n: dl.length, matched, count: bad.length, bad: bad.slice(0, 3) };
  });

const pickType = async (page, label) => {
  await page.locator('#ctBtn').click();
  await page.locator('#ctMenu .ind-item', { hasText: new RegExp(`^.?${label}$`) }).click();
};
const viewport = (page) => page.evaluate(() => ({ space: chart.getBarSpace(), off: chart.getOffsetRightDistance(), vr: chart.getVisibleRange() }));

test('pilih Heikin Ashi: bar = rumus TV, viewport tetap; balik ke Candles = data asli', async ({ page }) => {
  await gotoApp(page);
  // geser & zoom dulu supaya "viewport tetap" teruji, bukan kebetulan di tepi kanan
  await page.evaluate(() => { chart.setBarSpace(11); chart.scrollByDistance(-300); });
  const v0 = await viewport(page);
  const raw0 = await page.evaluate(() => chart.getDataList().map((b) => [b.timestamp, b.open, b.high, b.low, b.close]));

  await pickType(page, 'Heikin Ashi');
  const r = await haCheck(page);
  expect(r.count, JSON.stringify(r.bad)).toBe(0);
  expect(r.n).toBe(raw0.length);
  expect(r.matched).toBeGreaterThan(r.n - 2);   // praktis semua bar bersumber dari tfData
  expect(await page.evaluate(() => chart.getStyles().candle.type)).toBe('candle_solid');
  expect(await page.evaluate(() => localStorage.getItem('br_charttype'))).toBe('heikin_ashi');
  expect(await viewport(page)).toEqual(v0);
  // tfData tetap mentah (order/alert/replay memakai harga asli)
  expect(await page.evaluate(() => tfData[currentTF].some((b) => b.haRaw))).toBe(false);

  await pickType(page, 'Candles');
  const raw1 = await page.evaluate(() => chart.getDataList().map((b) => [b.timestamp, b.open, b.high, b.low, b.close]));
  expect(raw1).toEqual(raw0);
  expect(await page.evaluate(() => chart.getDataList().some((b) => b.haRaw))).toBe(false);
  expect(await viewport(page)).toEqual(v0);
  assertNoPageErrors(page);
});

test('tersimpan: reload dgn Heikin Ashi langsung tampil HA; bar baru & update bar terakhir ikut rumus', async ({ page }) => {
  await gotoApp(page, { beforeGoto: (p) => p.addInitScript(() => localStorage.setItem('br_charttype', 'heikin_ashi')) });
  expect((await haCheck(page)).count).toBe(0);
  await page.locator('#ctBtn').click();
  await expect(page.locator('#ctMenu .ind-item.on')).toHaveText(/Heikin Ashi/);
  await page.keyboard.press('Escape');

  // jalur updateData (live/forming/replay): bar baru lalu timpa bar yang sama
  const r = await page.evaluate(() => {
    const dl = chart.getDataList(), last = dl[dl.length - 1], step = dl[1].timestamp - dl[0].timestamp;
    const rawClose = last.haRaw.close;
    const bar = { timestamp: last.timestamp + step, open: rawClose, high: rawClose + 0.002, low: rawClose - 0.001, close: rawClose + 0.001, volume: 1 };
    chart.updateData({ ...bar });
    const a = chart.getDataList().slice(-1)[0];
    chart.updateData({ ...bar, high: bar.high + 0.003, close: bar.close + 0.002 });
    const b = chart.getDataList();
    return { prev: last, a, b: b[b.length - 1], n0: dl.length, n1: b.length, bar };
  });
  const want = (bar, prev) => {
    const c = (bar.open + bar.high + bar.low + bar.close) / 4, o = (prev.open + prev.close) / 2;
    return { open: o, close: c, high: Math.max(bar.high, o, c), low: Math.min(bar.low, o, c) };
  };
  const close = (got, w) => Object.keys(w).forEach((k) => expect(got[k]).toBeCloseTo(w[k], 9));
  close(r.a, want(r.bar, r.prev));
  close(r.b, want({ ...r.bar, high: r.bar.high + 0.003, close: r.bar.close + 0.002 }, r.prev));   // pendahulu tetap bar sebelumnya
  assertNoPageErrors(page);
});

test('history lama ditempel saat HA aktif → seluruh deret dihitung ulang dari bar paling awal', async ({ page }) => {
  const STEP = 900e3;
  let served = 0;
  await gotoApp(page, {
    beforeGoto: async (p) => {
      await p.addInitScript(() => localStorage.setItem('br_charttype', 'heikin_ashi'));
      await p.route('**/api/candles**', async (route) => {
        const u = new URL(route.request().url());
        const to = u.searchParams.get('to');
        if (!to || u.searchParams.get('instrument') !== 'EUR_USD' || u.searchParams.get('granularity') !== 'M15') return route.fallback();
        const out = [];
        if (served++ < 1) {
          const end = Date.parse(to);
          for (let k = 200; k >= 1; k--) {
            const o = 1.07 + k * 2e-5;
            out.push({ time: new Date(end - k * STEP).toISOString(), mid: { o: String(o), h: String(o + 6e-4), l: String(o - 4e-4), c: String(o + 3e-4) }, volume: 1, complete: true });
          }
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candles: out }) });
      });
    },
  });
  const n0 = await page.evaluate(() => tfData[currentTF].length);
  await page.evaluate(() => chart.scrollToDataIndex(0));
  await expect.poll(() => page.evaluate(() => chart.getDataList().length)).toBeGreaterThan(n0);
  const r = await haCheck(page);
  expect(r.count, JSON.stringify(r.bad)).toBe(0);
  assertNoPageErrors(page);
});
