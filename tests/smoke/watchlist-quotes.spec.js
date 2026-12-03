// Regresi B2 (docs/bug-backlog.md): quote watchlist dulu = ±95 request /api/candles D/count=2 serentak
// tiap 60 dtk → lewat HTTP/1.1 (6 koneksi/host) semua request lain antre ±3,4 dtk. Kini SATU
// request /api/quotes (quotes.go). Yang dipatok:
//   1. boot: tepat satu /api/quotes berisi semua simbol watchlist, tanpa /api/candles D/count=2;
//   2. quoteCache terisi dari respons batch (harga = close candle terakhir);
//   3. /api/quotes gagal / simbol tak dicantumkan → quote lama dipertahankan, tanpa error halaman.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

test('watchlist memuat quote dlm satu request batch', async ({ page }) => {
  const urls = [];
  await gotoApp(page, {
    beforeGoto: async (p) => {
      p.on('request', (r) => { if (r.url().includes('/api/')) urls.push(new URL(r.url())); });
    },
  });
  await page.waitForFunction(() => quoteCache.EUR_USD && quoteCache.XAU_USD, null, { timeout: 10000 });

  const quotes = urls.filter((u) => u.pathname === '/api/quotes');
  expect(quotes.length, 'boot: satu request /api/quotes').toBe(1);
  const asked = quotes[0].searchParams.get('instruments').split(',');
  const syms = await page.evaluate(() => WATCH_SYMS);
  expect(asked.sort()).toEqual([...syms].sort());
  const perSym = urls.filter((u) => u.pathname === '/api/candles' && u.searchParams.get('granularity') === 'D'
    && u.searchParams.get('count') === '2');
  expect(perSym.map((u) => u.searchParams.get('instrument')), 'tak ada lagi request quote per simbol').toEqual([]);

  const q = await page.evaluate(() => quoteCache.EUR_USD);
  const lastClose = await page.evaluate(async () => {
    const j = await (await fetch('/api/quotes?instruments=EUR_USD')).json();
    return +j.candles.EUR_USD[j.candles.EUR_USD.length - 1].mid.c;
  });
  expect(q.last).toBe(lastClose);
  assertNoPageErrors(page);
});

test('batch gagal atau simbol hilang → quote lama dipertahankan', async ({ page }) => {
  await gotoApp(page);
  await page.waitForFunction(() => quoteCache.EUR_USD && quoteCache.XAU_USD, null, { timeout: 10000 });

  await page.route('**/api/quotes*', (route) => route.fulfill({ status: 502, body: 'error code: 502' }));
  const r1 = await page.evaluate(async () => {
    quoteCache.EUR_USD = { ...quoteCache.EUR_USD, last: 9.99 };
    await refreshQuotes();
    return quoteCache.EUR_USD.last;
  });
  expect(r1, '502 → quote lama tetap').toBe(9.99);

  await page.unroute('**/api/quotes*');
  await page.route('**/api/quotes*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ candles: { XAU_USD: [{ time: 't', mid: { o: '2600', h: '2700', l: '2500', c: '2650.5' }, complete: false }] } }),
  }));
  const r2 = await page.evaluate(async () => {
    await refreshQuotes();
    return { eur: quoteCache.EUR_USD.last, xau: quoteCache.XAU_USD.last };
  });
  expect(r2.eur, 'simbol tak dicantumkan → quote lama tetap').toBe(9.99);
  expect(r2.xau).toBe(2650.5);
  assertNoPageErrors(page);
});
