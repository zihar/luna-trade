// Tab Style editor indikator (ala TradingView): per plot tampil/sembunyi + warna + tebal, per fill
// tampil + warna. Override dibawa ke chart lewat extendData (js/ind-tv.js tviRegister) & tersimpan.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const ref = require('../helpers/tv-ref');

async function addReady(page, name) {
  await page.evaluate((n) => addInd(n), name);
  await page.waitForFunction((n) => {
    const ind = chart.getIndicatorByPaneId(activeInd[n], n);
    return ind && ind.result && ind.result.length === chart.getDataList().length;
  }, name);
}
const lastRow = (page, name) =>
  page.evaluate((n) => { const r = chart.getIndicatorByPaneId(activeInd[n], n).result; return r[r.length - 1]; }, name);

test('Style RSI: uncheck MA → garis & nilai legend hilang; warna RSI ikut ke legend; tersimpan', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'RSI');
  await page.evaluate(() => openIndEditor('RSI', 'style'));
  const m = page.locator('.dmodal-scrim.show .ind-editor');
  await expect(m.locator('.dm-tab.on')).toHaveText('Style');
  // plot RSI, MA, 3 band + Background
  await expect(m.locator('.ie-sty-row')).toHaveCount(6);
  await m.locator('.ie-sty-row', { hasText: 'MA' }).locator('input[type=checkbox]').uncheck();
  await expect.poll(async () => (await lastRow(page, 'RSI')).rsiMa).toBeUndefined();
  await expect(page.locator('.ind-leg[data-leg="RSI"] .ind-leg-vals span')).toHaveCount(1);
  await page.evaluate(() => setIndStyle('RSI', 'rsi', { color: '#ff0000', width: 3 }));
  await expect(page.locator('.ind-leg[data-leg="RSI"] .ind-leg-vals span').first()).toHaveCSS('color', 'rgb(255, 0, 0)');
  // figure styles callback: warna & tebal override
  const sty = await page.evaluate(() => {
    const ind = chart.getIndicatorByPaneId(activeInd.RSI, 'RSI');
    const f = ind.figures.find((x) => x.key === 'rsi');
    return f.styles({ prev: {}, current: {}, next: {} }, ind, {});
  });
  expect(sty).toMatchObject({ color: '#ff0000', size: 3 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('br_indicators')).find((x) => x.name === 'RSI').opts);
  expect(saved.style.rsiMa.hidden).toBe(true);
  expect(saved.style.rsi.color).toBe('#ff0000');
  // Reset → semua kembali ke bawaan
  await m.locator('.ie-reset').click();
  await expect.poll(async () => typeof (await lastRow(page, 'RSI')).rsiMa).toBe('number');
  expect(await page.evaluate(() => indOpts.RSI)).toBeUndefined();
  assertNoPageErrors(page);
});

test('Style tersimpan dipulihkan saat reload (extendData terpasang)', async ({ page }) => {
  await gotoApp(page, {
    beforeGoto: (p) =>
      p.addInitScript(() => localStorage.setItem('br_indicators', JSON.stringify([
        { name: 'STOCH', ver: 1, calcParams: null, opts: { style: { d: { hidden: true }, '~bg': { hidden: true } } } },
      ]))),
  });
  await page.waitForFunction(() => {
    const ind = chart.getIndicatorByPaneId(activeInd.STOCH, 'STOCH');
    return ind && ind.result && ind.result.length === chart.getDataList().length;
  });
  const r = await lastRow(page, 'STOCH');
  expect(r.d).toBeUndefined();
  expect(typeof r.k).toBe('number');
  expect(await page.evaluate(() => tviFill(chart.getIndicatorByPaneId(activeInd.STOCH, 'STOCH'), '~bg'))).toBeNull();
  assertNoPageErrors(page);
});

test('Style bar multi-warna: histogram MACD & Volume pakai warna override', async ({ page }) => {
  await gotoApp(page);
  const ext = { extendData: { style: { hist: { colors: { upGrow: '#000001' } }, volume: { colors: { dn: '#102030' } } } } };
  expect(await page.evaluate((i) => [tviHistColor(1, 0.5, i), tviHistColor(-1, -0.5, i)], ext)).toEqual(['#000001', '#FF5252']);
  await addReady(page, 'VOL');
  await page.evaluate(() => setIndStyle('VOL', 'volume', { colors: { dn: '#102030' } }));
  const cols = await page.evaluate(() => {
    const ind = chart.getIndicatorByPaneId(activeInd.VOL, 'VOL');
    const f = ind.figures.find((x) => x.key === 'volume');
    const k = (o, c) => f.styles({ prev: {}, current: { kLineData: { open: o, close: c } }, next: {} }, ind, {}).color;
    return [k(1, 2), k(2, 1)];
  });
  expect(cols).toEqual(['rgba(38,166,154,0.5)', 'rgba(16,32,48,0.5)']);
  // editor: Volume punya 2 color picker (Growing/Falling) + MA
  await page.evaluate(() => openIndEditor('VOL', 'style'));
  await expect(page.locator('.ind-editor .ie-sty-row').first().locator('input[type=color]')).toHaveCount(2);
  assertNoPageErrors(page);
});

test('OBV (tanpa param) punya gear → editor langsung tab Style', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'OBV');
  await page.locator('.ind-leg[data-leg="OBV"] .leg-gear').dispatchEvent('click');   // tombol legend tampil saat hover
  const m = page.locator('.dmodal-scrim.show .ind-editor');
  await expect(m.locator('.dm-tab')).toHaveText(['Style', 'Visibility']);
  await expect(m.locator('.dm-tab.on')).toHaveText('Style');
  await expect(m.locator('.ie-sty-row')).toHaveCount(1);
  assertNoPageErrors(page);
});

test('MA/EMA didaftarkan ulang: nilai = ta.sma/ta.ema, multi-periode tetap, warna per garis', async ({ page }) => {
  await gotoApp(page);
  await addReady(page, 'MA');
  await page.evaluate(() => setIndParams('MA', [9, 21]));
  await addReady(page, 'EMA');
  await page.waitForFunction(() => {
    const r = chart.getIndicatorByPaneId('candle_pane', 'MA').result; return r.length && r[r.length - 1].ma2 != null;
  });
  const d = await page.evaluate(() => {
    const ma = chart.getIndicatorByPaneId('candle_pane', 'MA'), ema = chart.getIndicatorByPaneId('candle_pane', 'EMA');
    return { close: chart.getDataList().map((k) => k.close), ma: ma.result, ema: ema.result,
      figs: ma.figures.map((f) => [f.key, f.legColor, !!f.tviWrapped]) };
  });
  const n = d.close.length - 1;
  expect(d.ma[n].ma1).toBeCloseTo(ref.sma(d.close, 9)[n], 8);
  expect(d.ma[n].ma2).toBeCloseTo(ref.sma(d.close, 21)[n], 8);
  expect(d.ema[n].ema1).toBeCloseTo(ref.ema(d.close, 9)[n], 8);
  expect(d.figs).toEqual([['ma1', '#2962FF', true], ['ma2', '#FF6D00', true]]);
  assertNoPageErrors(page);
});
