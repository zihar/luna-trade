// Indikator versi TradingView (js/ind-tv.js): nilai harus sama dengan rumus Pine built-in.
// Rujukan dihitung di Node oleh tests/helpers/tv-ref.js (implementasi independen) atas candle
// fixture yang sama dengan yang dimuat chart.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const ref = require('../helpers/tv-ref');

/** Tambah indikator via jalur UI-logic (addInd) & ambil hasil calc + candle. */
async function addAndRead(page, name) {
  await page.evaluate((n) => addInd(n), name);
  // calc KLineCharts tak sinkron → tunggu result sepanjang data.
  await page.waitForFunction((n) => {
    const ind = chart.getIndicatorByPaneId(activeInd[n], n);
    return ind && ind.result && ind.result.length === chart.getDataList().length;
  }, name);
  return page.evaluate((n) => {
    const ind = chart.getIndicatorByPaneId(activeInd[n], n);
    const dl = chart.getDataList();
    return { result: ind.result, bars: dl.map((k) => ({ o: k.open, h: k.high, l: k.low, c: k.close, v: k.volume })) };
  }, name);
}

/** Bandingkan seri hasil chart (key) dengan rujukan pada 50 bar terakhir yang terdefinisi. */
function expectSeries(result, key, want, digits = 6) {
  let checked = 0;
  for (let i = want.length - 1; i >= 0 && checked < 50; i--) {
    if (want[i] == null) continue;
    expect(result[i][key], `${key}[${i}]`).toBeCloseTo(want[i], digits);
    checked++;
  }
  expect(checked, `${key}: ada nilai yang dibandingkan`).toBeGreaterThan(10);
}

test('RSI = TradingView: Wilder 14 + RSI-based MA 14, band 70/50/30', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'RSI');
  const close = bars.map((b) => b.c);
  const r = ref.rsi(close, 14);
  expectSeries(result, 'rsi', r);
  expectSeries(result, 'rsiMa', ref.sma(r, 14));
  expect(result[result.length - 1]._up).toBe(70);
  expect(result[result.length - 1]._dn).toBe(30);
  // legend: hanya RSI & MA (garis band '_' tak ditampilkan nilainya)
  await expect(page.locator('.ind-leg[data-leg="RSI"] .ind-leg-vals span')).toHaveCount(2);
  assertNoPageErrors(page);
});

test('RSI: param tersimpan skema lama [6,12,24] dibuang ke default TV [14,14]', async ({ page }) => {
  await gotoApp(page, {
    beforeGoto: (p) =>
      p.addInitScript(() => localStorage.setItem('br_indicators', JSON.stringify([{ name: 'RSI', calcParams: [6, 12, 24] }]))),
  });
  expect(await page.evaluate(() => effParams('RSI'))).toEqual([14, 14]);
  expect(await page.evaluate(() => !!activeInd.RSI)).toBe(true);
  assertNoPageErrors(page);
});
