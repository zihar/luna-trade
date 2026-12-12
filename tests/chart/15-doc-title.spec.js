// Judul tab browser = simbol aktif + harga terbaru (ala TradingView): "EURUSD 1.08234 ▲ +0.12% · Luna Trade".
// Ikut tiap tick simbol aktif, abaikan tick simbol lain, dan pindah saat ganti pair.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

test('judul tab mengikuti tick simbol aktif & ganti pair', async ({ page }) => {
  await gotoApp(page);
  const now = new Date().toISOString();

  await page.evaluate((time) => {
    quoteCache.EUR_USD = { ...(quoteCache.EUR_USD || {}), last: 1.1, chg: 0.12 };
    window.__e2e.pushTick({ instrument: 'EUR_USD', bid: 1.08230, ask: 1.08238, time });
  }, now);
  await expect(page).toHaveTitle('EURUSD 1.08234 ▲ +0.12% · Luna Trade');

  // tick simbol lain tak mengubah judul
  await page.evaluate((time) => window.__e2e.pushTick({ instrument: 'GBP_USD', bid: 1.3, ask: 1.3002, time }), now);
  await expect(page).toHaveTitle('EURUSD 1.08234 ▲ +0.12% · Luna Trade');

  // tick baru simbol aktif → harga baru; %change negatif → ▼
  await page.evaluate((time) => {
    quoteCache.EUR_USD.chg = -0.5;
    window.__e2e.pushTick({ instrument: 'EUR_USD', bid: 1.08300, ask: 1.08310, time });
  }, now);
  await expect(page).toHaveTitle('EURUSD 1.08305 ▼ -0.50% · Luna Trade');

  // ganti pair tanpa tick (pasar tutup) → judul tetap pindah lewat interval, pakai quote terakhir
  await page.evaluate(() => {
    delete liveTicks.XAU_USD;
    quoteCache.XAU_USD = { last: 2654.321, chg: 0.45 };
    selectSymbol('XAU_USD');
  });
  await expect(page).toHaveTitle(/^XAUUSD 2,654\.3\d* ▲ \+0\.45% · Luna Trade$/);
  assertNoPageErrors(page);
});

// SEO: tanpa harga (belum login / Googlebot → bootApp tak jalan, tak ada quote & SSE) judul ASLI
// index.html dipertahankan — bukan "EURUSD · Luna Trade" yang membuang kata kunci deskriptif.
test('tanpa harga → judul asli halaman dipertahankan', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(() => {
    delete liveTicks[inst]; delete quoteCache[inst];
    return { text: docTitleText(), base: DOC_TITLE_BASE };
  });
  expect(r.base).toBe('Luna Trade — Forex Charting, Replay & Paper Trading');
  expect(r.text).toBe(r.base);
  assertNoPageErrors(page);
});

// Regresi (2026-12-12): harga header/judul tab beda 1 digit dari label harga chart.
//  1. Pembulatan: chart (klinecharts) memakai toFixed; header dulu toLocaleString (half-expand desimal).
//     Mid XAU 3732.0085 (biner 3732.00849…) → chart 3732.008, header dulu 3,732.009.
//  2. Pasar tutup: header dulu mid tick beku terakhir, chart = close candle mid OANDA (dibulatkan OANDA).
test('harga header & judul = label harga chart (pembulatan sama)', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => { delete liveTicks.XAU_USD; quoteCache.XAU_USD = { last: 3732, chg: 0.1 }; selectSymbol('XAU_USD'); });
  await page.waitForFunction(() => inst === 'XAU_USD' && priceDecimals() === 3);
  const r = await page.evaluate(() => {
    window.__e2e.pushTick({ instrument: 'XAU_USD', bid: 3732.002, ask: 3732.015, time: new Date().toISOString() });
    renderHeaderPrice();
    const mid = (3732.002 + 3732.015) / 2;
    return { chartLabel: mid.toFixed(3), hdr: $('#hdrLast').textContent, title: docTitleText() };
  });
  // formatter label harga klinecharts = toFixed → 3732.008; dulu header 3,732.009
  expect(r.chartLabel).toBe('3732.008');
  expect(r.hdr).toBe('3,732.008');
  expect(r.title).toMatch(/^XAUUSD 3,732\.008 /);
  assertNoPageErrors(page);
});

test('pasar tutup → header & judul pakai close bar chart, bukan mid tick beku', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(() => {
    const c = currentCandle(), dec = priceDecimals(), step = Math.pow(10, -dec);
    // tick beku 1 jam lalu, mid-nya beda 1 digit dari close chart (spt pembulatan OANDA)
    const m = c.close + step / 2;
    liveTicks[inst] = { bid: m - step, ask: m + step, time: new Date(Date.now() - 3600e3).toISOString() };
    renderHeaderPrice();
    const d = chart.getDataList(), bar = d[d.length - 1];
    return { closed: marketClosed(), chart: fmtPx(bar.close), hdr: $('#hdrLast').textContent, title: docTitleText(),
      tickMid: fmtPx(m) };
  });
  expect(r.closed).toBe(true);
  expect(r.hdr).toBe(r.chart);
  expect(r.title).toContain(' ' + r.chart + ' ');
  assertNoPageErrors(page);
});

test('fmtPx: pemisah ribuan & negatif', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(() => { selectSymbol('XAU_USD'); return [fmtPx(1234567.8916), fmtPx(-1234.5), fmtPx(12.3), fmtPx(null)]; });
  expect(r).toEqual(['1,234,567.892', '-1,234.500', '12.300', '—']);
  assertNoPageErrors(page);
});
