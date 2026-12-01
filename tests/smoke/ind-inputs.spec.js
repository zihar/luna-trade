// Input tambahan ala TradingView (params.extra → extendData.inputs): Source, tipe MA, offset,
// mode band VWAP, warna Volume per close sebelumnya; level band (hline) bisa diubah di tab Style.
// Rujukan dihitung independen di Node (tests/helpers/tv-ref.js) atas candle fixture yang sama.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const ref = require('../helpers/tv-ref');

async function addReady(page, name) {
  await page.evaluate((n) => addInd(n), name);
  await waitCalc(page, name);
}
const waitCalc = (page, name) =>
  page.waitForFunction((n) => {
    const ind = chart.getIndicatorByPaneId(activeInd[n], n);
    return ind && ind.result && ind.result.length === chart.getDataList().length;
  }, name);
/** set input, tunggu calc ulang (result baru ≠ referensi lama), lalu baca result + candle. */
async function setAndRead(page, name, id, v) {
  await page.evaluate(([n, i, val]) => { window.__oldRes = chart.getIndicatorByPaneId(activeInd[n], n).result; setIndInput(n, i, val); }, [name, id, v]);
  await page.waitForFunction((n) => { const ind = chart.getIndicatorByPaneId(activeInd[n], n);
    return ind.result !== window.__oldRes && ind.result.length === chart.getDataList().length; }, name);
  return page.evaluate((n) => ({ result: chart.getIndicatorByPaneId(activeInd[n], n).result,
    bars: chart.getDataList().map((k) => ({ o: k.open, h: k.high, l: k.low, c: k.close, v: k.volume })) }), name);
}
function expectSeries(result, key, want, digits = 6) {
  let checked = 0;
  for (let i = want.length - 1; i >= 0 && checked < 50; i--) {
    if (want[i] == null) continue;
    expect(result[i][key], `${key}[${i}]`).toBeCloseTo(want[i], digits);
    checked++;
  }
  expect(checked).toBeGreaterThan(10);
}

test('RSI: Source hl2 + MA Type EMA; legend menampilkan input non-default', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'RSI');
  await setAndRead(page, 'RSI', 'src', 4);
  const { result, bars } = await setAndRead(page, 'RSI', 'maType', 1);
  const r = ref.rsi(bars.map((b) => (b.h + b.l) / 2), 14);
  expectSeries(result, 'rsi', r);
  expectSeries(result, 'rsiMa', ref.ema(r, 14));
  await expect(page.locator('.ind-leg[data-leg="RSI"] .ind-leg-params')).toHaveText('14 14 hl2 EMA');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('br_indicators')).find((x) => x.name === 'RSI').opts.inputs);
  expect(saved).toEqual({ src: 4, maType: 1 });
  assertNoPageErrors(page);
});

test('MACD: Oscillator & Signal MA Type SMA', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'MACD');
  await setAndRead(page, 'MACD', 'oscType', 1);
  const { result, bars } = await setAndRead(page, 'MACD', 'sigType', 1);
  const c = bars.map((b) => b.c);
  const f = ref.sma(c, 12), s = ref.sma(c, 26);
  const m = f.map((v, i) => (v == null || s[i] == null ? null : v - s[i]));
  expectSeries(result, 'macd', m, 9);
  expectSeries(result, 'signal', ref.sma(m, 9), 9);
  assertNoPageErrors(page);
});

test('MA: Source open + Offset 3 menggeser garis ke kanan', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'MA');
  await setAndRead(page, 'MA', 'src', 0);
  const { result, bars } = await setAndRead(page, 'MA', 'offset', 3);
  const want = ref.sma(bars.map((b) => b.o), 9);
  const n = bars.length - 1;
  expect(result[n].ma1).toBeCloseTo(want[n - 3], 8);
  expect(result[n - 10].ma1).toBeCloseTo(want[n - 13], 8);
  assertNoPageErrors(page);
});

test('BB: Basis MA Type EMA — basis EMA, deviasi tetap stdev terhadap SMA', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'BOLL');
  const { result, bars } = await setAndRead(page, 'BOLL', 'maType', 1);
  const c = bars.map((b) => b.c);
  const e = ref.ema(c, 20), b = ref.boll(c, 20, 2);
  const n = c.length - 1;
  expect(result[n].mid).toBeCloseTo(e[n], 8);
  expect(result[n].up - result[n].mid).toBeCloseTo(b[n].up - b[n].mid, 8);
  assertNoPageErrors(page);
});

test('VWAP: mode band Percentage = vwap ± vwap·mult%', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'VWAP');
  const { result } = await setAndRead(page, 'VWAP', 'bandMode', 1);
  const r = result[result.length - 1];
  expect(r.up1).toBeCloseTo(r.vwap * 1.01, 8);
  expect(r.dn1).toBeCloseTo(r.vwap * 0.99, 8);
  assertNoPageErrors(page);
});

test('Volume: Color based on previous close', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'VOL');
  await page.evaluate(() => setIndInput('VOL', 'prevClose', 1));
  const col = await page.evaluate(() => {
    const ind = chart.getIndicatorByPaneId(activeInd.VOL, 'VOL');
    const f = ind.figures.find((x) => x.key === 'volume');
    // bar merah (close < open) tapi close > close sebelumnya → hijau
    return f.styles({ prev: { kLineData: { close: 1 } }, current: { kLineData: { open: 3, close: 2 } }, next: {} }, ind, {}).color;
  });
  expect(col).toBe('rgba(38,166,154,0.5)');
  assertNoPageErrors(page);
});

test('Band RSI bisa diubah di tab Style (80/20) & editor Inputs menampilkan Source/MA Type', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'RSI');
  await page.evaluate(() => openIndEditor('RSI'));
  const m = page.locator('.dmodal-scrim.show .ind-editor');
  await expect(m.locator('select.ie-extra')).toHaveCount(2);
  await m.locator('.dm-tab', { hasText: 'Style' }).click();
  await m.locator('.ie-sty-row', { hasText: 'Upper Band' }).locator('.ie-sty-v').fill('80');
  await expect.poll(async () => page.evaluate(() => { const r = chart.getIndicatorByPaneId(activeInd.RSI, 'RSI').result; return r[r.length - 1]._up; })).toBe(80);
  expect(await page.evaluate(() => indOpts.RSI.style._up.value)).toBe(80);
  assertNoPageErrors(page);
});
