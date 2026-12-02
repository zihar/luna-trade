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
