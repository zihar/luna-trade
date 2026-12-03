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
    return { result: ind.result, bars: dl.map((k) => ({ t: k.timestamp, o: k.open, h: k.high, l: k.low, c: k.close, v: k.volume })) };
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

test('MACD = TradingView: EMA 12/26, signal 9, histogram = MACD − Signal (bukan 2×)', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'MACD');
  const m = ref.macd(bars.map((b) => b.c), 12, 26, 9);
  expectSeries(result, 'macd', m.macd, 9);
  expectSeries(result, 'signal', m.signal, 9);
  expectSeries(result, 'hist', m.hist, 9);
  // warna histogram 4 kondisi ala TV
  expect(await page.evaluate(() => [tviHistColor(1, 0.5), tviHistColor(0.5, 1), tviHistColor(-0.5, -1), tviHistColor(-1, -0.5)]))
    .toEqual(['#26A69A', '#B2DFDB', '#FFCDD2', '#FF5252']);
  // legend: nilai bersatuan harga → presisi instrumen (bukan 2 desimal → "0.00")
  await expect(page.locator('.ind-leg[data-leg="MACD"] .ind-leg-vals span').first()).not.toHaveText(/^-?0\.00$/);
  assertNoPageErrors(page);
});

test('sumbu osilator tak melipat nol (TV menulis 0.00024, bukan "0.0(3)24")', async ({ page }) => {
  await gotoApp(page);
  // ambang hanya ada di store internal (tak ada getter publik di 9.8.10) → cari lewat properti chart.
  const th = await page.evaluate(() => {
    for (const k of Object.keys(chart)) { const v = chart[k]; if (v && typeof v.getDecimalFoldThreshold === 'function') return v.getDecimalFoldThreshold(); }
    return null;
  });
  expect(th).toBeGreaterThan(8);
});

test('VWAP = TradingView: anchor Session (17:00 NY), hlc3, Band #1 ×1 aktif', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'VWAP');
  const want = ref.vwapSession(bars, ref.fxTradingDay, 1);
  expectSeries(result, 'vwap', want.map((w) => w && w.vwap), 8);
  expectSeries(result, 'up1', want.map((w) => w && w.up), 8);
  expectSeries(result, 'dn1', want.map((w) => w && w.dn), 8);
  // reset tepat di batas sesi: bar pertama hari dagang baru → VWAP = hlc3 bar itu sendiri.
  const i = bars.findIndex((b, j) => j > 0 && ref.fxTradingDay(b.t) !== ref.fxTradingDay(bars[j - 1].t));
  expect(i, 'fixture melintasi 17:00 NY').toBeGreaterThan(0);
  expect(result[i].vwap).toBeCloseTo((bars[i].h + bars[i].l + bars[i].c) / 3, 9);
  // band #2/#3 mati default → tak ada nilai
  expect(result[result.length - 1].up2).toBeUndefined();
  // VWAP overlay di pane candle
  expect(await page.evaluate(() => activeInd.VWAP)).toBe('candle_pane');
  assertNoPageErrors(page);
});

test('Stochastic = TradingView: %K 14 smoothing 1, %D 3, band 80/50/20', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'STOCH');
  const k = ref.sma(ref.stoch(bars, 14), 1);
  expectSeries(result, 'k', k);
  expectSeries(result, 'd', ref.sma(k, 3));
  expect(result[result.length - 1]._up).toBe(80);
  expect(result[result.length - 1]._dn).toBe(20);
  // muncul di picker dgn pencarian "stoch"
  await page.locator('#indBtn').click();
  await page.locator('#indSearch').fill('stoch');
  await expect(page.locator('#indList .ind-row[data-ind="STOCH"]')).toHaveCount(1);
  assertNoPageErrors(page);
});

test('Stochastic RSI = TradingView: K 3, D 3, RSI 14, Stochastic 14, band 80/50/20', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'STOCHRSI');
  const k = ref.sma(ref.stochOf(ref.rsi(bars.map((b) => b.c), 14), 14), 3);
  expectSeries(result, 'k', k);
  expectSeries(result, 'd', ref.sma(k, 3));
  expect(result[result.length - 1]._up).toBe(80);
  expect(result[result.length - 1]._dn).toBe(20);
  await expect(page.locator('.ind-leg[data-leg="STOCHRSI"]')).toContainText('Stoch RSI');
  await page.locator('#indBtn').click();
  await page.locator('#indSearch').fill('stoch');
  await expect(page.locator('#indList .ind-row[data-ind="STOCHRSI"]')).toHaveCount(1);
  assertNoPageErrors(page);
});

test('ATR = TradingView: RMA(TrueRange, 14), smoothing bisa SMA', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'ATR');
  const tr = ref.trueRange(bars);
  expectSeries(result, 'atr', ref.rma(tr, 14), 10);
  await expect(page.locator('.ind-leg[data-leg="ATR"] .ind-leg-params')).toHaveText('14 RMA');
  // ganti smoothing → SMA
  await page.evaluate(() => setIndParams('ATR', [14, 1]));
  await expect.poll(() => page.evaluate(() => {
    const ind = chart.getIndicatorByPaneId(activeInd.ATR, 'ATR');
    return ind.calcParams[1] === 1 && ind.result.length === chart.getDataList().length;
  })).toBe(true);
  const r2 = await page.evaluate(() => chart.getIndicatorByPaneId(activeInd.ATR, 'ATR').result);
  expectSeries(r2, 'atr', ref.sma(tr, 14), 10);
  assertNoPageErrors(page);
});

test('Supertrend = TradingView: ATR 10 (RMA), factor 3, hijau saat naik / merah saat turun', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'SUPERTREND');
  const w = ref.supertrend(bars, 3, 10);
  expectSeries(result, 'up', w.st.map((v, i) => (w.dir[i] === -1 ? v : null)), 9);
  expectSeries(result, 'dn', w.st.map((v, i) => (w.dir[i] === 1 ? v : null)), 9);
  // tiap bar hanya satu sisi (linebr) & arah sama dgn rujukan
  result.forEach((r, i) => { if (w.dir[i] != null) expect(r.dir, `dir[${i}]`).toBe(w.dir[i]); });
  expect(new Set(w.dir.filter((d) => d != null)).size, 'fixture punya dua arah tren').toBe(2);
  assertNoPageErrors(page);
});

test('Ichimoku = TradingView: 9/26/52/26, lead +25 bar, lagging −25, cloud diproyeksikan', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'ICHIMOKU');
  const w = ref.ichimoku(bars, 9, 26, 52, 26);
  for (const k of ['conv', 'base', 'lag', 'spanA', 'spanB']) expectSeries(result, k, w[k], 9);
  // proyeksi 25 bar ke depan = lead mentah 25 bar terakhir
  const lead = await page.evaluate(() => chart.getIndicatorByPaneId(activeInd.ICHIMOKU, 'ICHIMOKU').tviLead);
  expect(lead.off).toBe(25);
  expect(lead.a.length).toBe(25);
  lead.a.forEach((v, j) => expect(v).toBeCloseTo(w.futA[j], 9));
  lead.b.forEach((v, j) => expect(v).toBeCloseTo(w.futB[j], 9));
  assertNoPageErrors(page);
});

test('Parabolic SAR / CCI / Williams %R / OBV = TradingView', async ({ page }) => {
  await gotoApp(page);
  let r = await addAndRead(page, 'SAR');
  expectSeries(r.result, 'sar', ref.sar(r.bars, 0.02, 0.02, 0.2), 9);
  expect(await page.evaluate(() => activeInd.SAR)).toBe('candle_pane');
  r = await addAndRead(page, 'CCI');
  expectSeries(r.result, 'cci', ref.cci(r.bars, 20), 6);
  r = await addAndRead(page, 'WR');
  expectSeries(r.result, 'wr', ref.wr(r.bars, 14), 6);
  expect(r.result.every((x) => x.wr == null || (x.wr <= 0 && x.wr >= -100)), '%R di −100..0').toBe(true);
  r = await addAndRead(page, 'OBV');
  expectSeries(r.result, 'obv', ref.obv(r.bars), 6);
  // OBV tanpa param tetap punya gear (tab Style); nilai legend tanpa desimal
  await expect(page.locator('.ind-leg[data-leg="OBV"] .leg-gear')).toHaveCount(1);
  await expect(page.locator('.ind-leg[data-leg="OBV"] .ind-leg-vals span').first()).not.toHaveText(/\./);
  assertNoPageErrors(page);
});

test('DMI/ADX = TradingView: Wilder 14/14', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'DMI');
  const w = ref.dmi(bars, 14, 14);
  expectSeries(result, 'plus', w.plus, 6);
  expectSeries(result, 'minus', w.minus, 6);
  expectSeries(result, 'adx', w.adx, 6);
  await expect(page.locator('.ind-leg[data-leg="DMI"] .ind-leg-vals span')).toHaveCount(3);
  assertNoPageErrors(page);
});

test('MA/EMA default 9, BB warna TV + nilai, Volume TV (MA mati, warna close≥open)', async ({ page }) => {
  await gotoApp(page, {
    beforeGoto: (p) =>
      p.addInitScript(() => localStorage.setItem('br_indicators', JSON.stringify([{ name: 'VOL', calcParams: [5, 10, 20] }]))),
  });
  expect(await page.evaluate(() => [defParams('MA'), defParams('EMA')])).toEqual([[9], [9]]);
  // VOL skema lama [5,10,20] → default TV [MA off, 20]
  expect(await page.evaluate(() => effParams('VOL'))).toEqual([0, 20]);
  let r = await addAndRead(page, 'VOL');
  expect(r.result.every((x) => x.ma === undefined), 'MA volume mati default').toBe(true);
  expect(r.result[r.result.length - 1].volume).toBe(r.bars[r.bars.length - 1].v);
  await page.evaluate(() => setIndParams('VOL', [1, 20]));
  await expect.poll(() => page.evaluate(() => chart.getIndicatorByPaneId(activeInd.VOL, 'VOL').result.some((x) => x.ma != null))).toBe(true);
  r = await addAndRead(page, 'BOLL');
  const b = ref.boll(r.bars.map((x) => x.c), 20, 2);
  for (const k of ['mid', 'up', 'dn']) expectSeries(r.result, k, b.map((x) => x && x[k]), 9);
  expect(await page.evaluate(() => chart.getIndicatorByPaneId('candle_pane', 'BOLL').figures.map((f) => f.legColor)))
    .toEqual(['#2962FF', '#F23645', '#089981']);
  assertNoPageErrors(page);
});

test('Keltner Channels = TradingView: EMA 20 ± 2×ATR 10, Bands Style bisa True Range / Range', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'KC');
  const ma = ref.ema(bars.map((b) => b.c), 20);
  const tr = ref.trueRange(bars), atr = ref.rma(tr, 10);
  const band = (rng, sign) => ma.map((m, i) => (m == null || rng[i] == null ? null : m + sign * 2 * rng[i]));
  expectSeries(result, 'mid', ma, 8);
  expectSeries(result, 'up', band(atr, 1), 8);
  expectSeries(result, 'dn', band(atr, -1), 8);
  await expect(page.locator('.ind-leg[data-leg="KC"]')).toBeVisible();

  const readAfter = async (inputs) => {
    await page.evaluate((o) => { for (const k in o) setIndInput('KC', k, o[k]); }, inputs);
    await expect.poll(() => page.evaluate((o) => {
      const ind = chart.getIndicatorByPaneId(activeInd.KC, 'KC'); const i = ind.extendData && ind.extendData.inputs || {};
      return Object.keys(o).every((k) => i[k] === o[k]) && ind.result.length === chart.getDataList().length;
    }, inputs)).toBe(true);
    return page.evaluate(() => chart.getIndicatorByPaneId(activeInd.KC, 'KC').result);
  };
  // True Range, lalu Range (rma(high−low, length)) + SMA
  let r = await readAfter({ bandStyle: 1 });
  expectSeries(r, 'up', band(tr, 1), 8);
  r = await readAfter({ bandStyle: 2, useEma: 0 });
  const sma = ref.sma(bars.map((b) => b.c), 20), hl = ref.rma(bars.map((b) => b.h - b.l), 20);
  expectSeries(r, 'dn', sma.map((m, i) => (m == null || hl[i] == null ? null : m - 2 * hl[i])), 8);
  assertNoPageErrors(page);
});

test('Donchian Channels = TradingView: highest/lowest 20, basis = rata-rata, offset', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'DC');
  const dc = ref.donchian(bars, 20);
  for (const key of ['up', 'dn', 'mid']) expectSeries(result, key, dc.map((v) => (v ? v[key] : null)), 10);
  await expect(page.locator('.ind-leg[data-leg="DC"]')).toBeVisible();
  // offset +2 → nilai digeser 2 bar ke kanan
  await page.evaluate(() => setIndInput('DC', 'offset', 2));
  await expect.poll(() => page.evaluate(() => {
    const ind = chart.getIndicatorByPaneId(activeInd.DC, 'DC'); return !!(ind.extendData && ind.extendData.inputs && ind.extendData.inputs.offset === 2);
  })).toBe(true);
  const r2 = await page.evaluate(() => chart.getIndicatorByPaneId(activeInd.DC, 'DC').result);
  expectSeries(r2, 'up', bars.map((_, i) => (i >= 2 && dc[i - 2] ? dc[i - 2].up : null)), 10);
  assertNoPageErrors(page);
});

test('Money Flow Index = TradingView: hlc3, length 14, band 80/50/20', async ({ page }) => {
  await gotoApp(page);
  const { result, bars } = await addAndRead(page, 'MFI');
  expectSeries(result, 'mfi', ref.mfi(bars, 14), 8);
  expect(result[result.length - 1]._up).toBe(80);
  expect(result[result.length - 1]._dn).toBe(20);
  await expect(page.locator('.ind-leg[data-leg="MFI"]')).toBeVisible();
  assertNoPageErrors(page);
});

test('Pivot Points Standard = TradingView: Traditional, Auto (≤15m → harian, sesi 17:00 NY)', async ({ page }) => {
  await gotoApp(page);
  expect(await page.evaluate(() => DUR[currentTF] <= DUR.M15), 'fixture intraday ≤15m').toBe(true);
  const { result, bars } = await addAndRead(page, 'PIVOT');
  const want = ref.pivotsTraditionalDaily(bars);
  let checked = 0;
  for (let i = bars.length - 1; i >= 0 && checked < 50; i--) {
    const w = want.get(ref.fxTradingDay(bars[i].t));
    if (!w) { expect(result[i].lv, `bar ${i}: hari pertama tanpa level`).toBeUndefined(); continue; }
    for (const k of Object.keys(w)) expect(result[i].lv[k], `${k}[${i}]`).toBeCloseTo(w[k], 8);
    checked++;
  }
  expect(checked).toBeGreaterThan(10);
  // ganti Type → Fibonacci: R1 = P + 0.382·(H−L)
  await page.evaluate(() => setIndInput('PIVOT', 'type', 1));
  await expect.poll(() => page.evaluate(() => {
    const r = chart.getIndicatorByPaneId(activeInd.PIVOT, 'PIVOT').result; const lv = r[r.length - 1].lv;
    return !!lv && lv.R4 === undefined && lv.R3 != null;
  })).toBe(true);
  await expect(page.locator('.ind-leg[data-leg="PIVOT"]')).toBeVisible();
  assertNoPageErrors(page);
});

// Woodie & DM (TV): indeks tersimpan 4 & 5 (pilihan lama tak bergeser), tampil di urutan TV.
for (const [type, idx] of [['Woodie', 4], ['DM', 5]]) {
  test(`Pivot Points Standard = TradingView: ${type}`, async ({ page }) => {
    await gotoApp(page);
    const { bars } = await addAndRead(page, 'PIVOT');
    await page.evaluate((i) => setIndInput('PIVOT', 'type', i), idx);
    const result = await page.evaluate(() => chart.getIndicatorByPaneId(activeInd.PIVOT, 'PIVOT').result);
    const want = ref.pivotsDaily(bars, type);
    let checked = 0;
    for (let i = bars.length - 1; i >= 0 && checked < 50; i--) {
      const w = want.get(ref.fxTradingDay(bars[i].t));
      if (!w) continue;
      expect(Object.keys(result[i].lv).sort(), `level ${type}`).toEqual(Object.keys(w).sort());
      for (const k of Object.keys(w)) expect(result[i].lv[k], `${k}[${i}]`).toBeCloseTo(w[k], 8);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
    await expect(page.locator('.ind-leg[data-leg="PIVOT"]')).toContainText(type);
    assertNoPageErrors(page);
  });
}

test('Pivot Type: urutan tampil TV, nilai = indeks tersimpan lama', async ({ page }) => {
  await gotoApp(page);
  await addAndRead(page, 'PIVOT');
  const opts = await page.evaluate(() => {
    const d = document.createElement('div'); d.innerHTML = ieExtraHtml('PIVOT');
    return [...d.querySelectorAll('select[data-id="type"] option')].map((o) => o.textContent + '=' + o.value);
  });
  expect(opts).toEqual(['Traditional=0', 'Fibonacci=1', 'Woodie=4', 'Classic=2', 'DM=5', 'Camarilla=3']);
  assertNoPageErrors(page);
});
