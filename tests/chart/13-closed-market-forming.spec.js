// Regresi: bar periode berjalan hilang saat pasar tutup (akhir pekan/libur).
//
// Gejala (dilaporkan 2026-11-30): di akhir pekan bar terakhir Monthly (dan W/D yang belum tutup)
// tak tampil, padahal ada di TradingView/MT5.
//
// Akar: muatan awal hanya memuat candle `complete`; bar berjalan digambar pushFormingCandle dari
// seed OANDA (fetchFormingSeed). Keduanya dulu langsung keluar bila marketClosed() (tick > 5 mnt
// basi) — jadi sepanjang akhir pekan bar bulan/minggu berjalan tak pernah tergambar.
//
// Yang dipatok:
//   1. pasar tutup + server punya bar incomplete → bar itu tetap tampil (OHLC dari seed);
//   2. pasar tutup + server TAK punya bar incomplete → tak ada bar karangan (jalur grid dilarang).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { installLaggingCandles } = require('../fixtures/lagging-candles');

async function bootClosed(page) {
  await gotoApp(page, {
    beforeGoto: async (p) => {
      await installLaggingCandles(p, { lagBars: 0 });
    },
  });
  await page.waitForFunction(() => typeof formingSeed !== 'undefined' && formingSeed !== null, null, {
    timeout: 10000,
  });
  // Tick terakhir 1 jam lalu = pasar tutup (marketClosed: tick > 5 mnt basi). Lalu buang bar
  // berjalan & seed yang terbentuk saat boot → keadaan "buka chart di akhir pekan".
  await page.evaluate(() => {
    const a = tfData[currentTF];
    const m = a[a.length - 1].close;
    liveTicks[inst] = { bid: m - 0.00008, ask: m + 0.00008, time: new Date(Date.now() - 3600e3).toISOString() };
    formingSeed = null;
    clearFormingBar();
    lastLen = -1;
    render(true);
  });
  expect(await page.evaluate(() => marketClosed()), 'prasyarat: pasar dianggap tutup').toBe(true);
}

const counts = (page) =>
  page.evaluate(() => ({ shown: revealed(currentTF).length, chart: chart.getDataList().length }));

test.describe('bar berjalan saat pasar tutup', () => {
  test('bar incomplete dari server tetap tampil', async ({ page }) => {
    await bootClosed(page);
    expect((await counts(page)).chart, 'prasyarat: bar berjalan memang sudah dibuang').toBe((await counts(page)).shown);

    await page.evaluate(() => {
      fetchFormingSeed();
    });
    await page.waitForFunction(() => chart.getDataList().length === revealed(currentTF).length + 1, null, {
      timeout: 10000,
    });
    const bar = await page.evaluate(() => ({ forming: formingBar, seed: formingSeed.candle }));
    expect(bar.forming.timestamp, 'bar berjalan harus di periode seed').toBe(bar.seed.timestamp);
    expect(bar.forming.close, 'close = close seed (tak ada tick)').toBe(bar.seed.close);
    assertNoPageErrors(page);
  });

  test('tanpa bar incomplete di server → tak ada bar karangan', async ({ page }) => {
    await bootClosed(page);
    // Seed berisi dua candle complete saja (D/W sesudah tutup Jumat, sebelum buka Minggu).
    const done = await page.evaluate(() =>
      tfData[currentTF].slice(-2).map((c) => ({
        time: new Date(c.timestamp).toISOString(),
        mid: { o: String(c.open), h: String(c.high), l: String(c.low), c: String(c.close) },
        volume: c.volume,
        complete: true,
      }))
    );
    await page.route('**/api/candles*count=2*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candles: done }) })
    );
    await page.evaluate(() => {
      fetchFormingSeed();
    });
    await page.waitForFunction(() => formingSeed !== null, null, { timeout: 10000 });
    await page.evaluate(() => pushFormingCandle());
    const c = await counts(page);
    expect(c.chart, 'bar karangan muncul padahal pasar tutup & server tak punya bar berjalan').toBe(c.shown);
    assertNoPageErrors(page);
  });
});
