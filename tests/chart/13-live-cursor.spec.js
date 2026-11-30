// Regresi: candle live berhenti update (s/d beberapa bar) sampai halaman di-reload.
//
// Gejala (dilaporkan 2026-11-30): dibanding MT5/TradingView, candle di Luna sering telat 1–2 bar
// dan baru muncul sesudah refresh; di akhir pekan bar terakhir W/D tak tampil.
//
// Akar: kursor global `T` (batas bar yang di-reveal) diwarisi apa adanya saat ganti TF. Dari TF
// halus ke TF kasar saat pasar tutup, T = Jumat 17:00 NY, padahal bar H4/D/W ditutup 18:00 NY →
// bar terakhir tersembunyi. liveRefresh dulu hanya memajukan T bila T sudah di tepi data, jadi
// sekali tertinggal ia tak pernah menyusul, dan pushFormingCandle tak menggambar forming bar (data "ketinggalan").
//
// Invarian yang dipatok: di mode Live, SEMUA bar tutup di tfData tampil.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const MS = { M15: 15 * 60e3, H1: 60 * 60e3 };

/** Stub /api/candles sadar-granularity: bar tutup sampai periode berjalan + 1 bar incomplete. */
async function installLiveCandles(page) {
  await page.route('**/api/candles*', (route) => {
    const url = new URL(route.request().url());
    const gran = url.searchParams.get('granularity');
    const tf = MS[gran] || MS.M15;
    const count = +url.searchParams.get('count') || 300;
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const formingOpen = Math.floor(Date.now() / tf) * tf;
    const bar = (ts, complete) => {
      const k = ts / tf;
      const o = 1.08 + Math.sin(k / 9) * 0.002;
      const c = 1.08 + Math.sin((k + 1) / 9) * 0.002;
      const d = (v) => v.toFixed(5);
      return {
        time: new Date(ts).toISOString().replace('.000Z', '.000000000Z'),
        mid: { o: d(o), h: d(Math.max(o, c) + 0.0003), l: d(Math.min(o, c) - 0.0003), c: d(c) },
        volume: 500,
        complete,
      };
    };
    let last = formingOpen - tf;
    if (to) last = Math.min(last, Math.floor(Date.parse(to) / tf) * tf - tf);
    const n = Math.min(count, 300);
    let candles = [];
    for (let i = n - 1; i >= 0; i--) candles.push(bar(last - i * tf, true));
    if (from) candles = candles.filter((c) => Date.parse(c.time) >= Date.parse(from));
    if (!to) candles.push(bar(formingOpen, false));
    if (count === 2) candles = candles.slice(-2);
    return route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ instrument: 'EUR_USD', granularity: gran, candles }),
    });
  });
}

async function boot(page) {
  await gotoApp(page, { beforeGoto: installLiveCandles });
  await page.waitForFunction(() => live === true && T != null && tfData[currentTF] && tfData[currentTF].length > 0);
}

const state = (page) =>
  page.evaluate(() => ({
    tf: currentTF,
    shown: revealed(currentTF).length,
    all: tfData[currentTF].length,
  }));

test.describe('kursor Live selalu di bar terbaru', () => {
  test('T yang tertinggal disusulkan oleh liveRefresh', async ({ page }) => {
    await boot(page);
    // Keadaan yang dulu ditinggal switchTF dari TF kasar: T beberapa bar di belakang data.
    await page.evaluate(() => {
      T = T - 3 * DUR[currentTF];
      lastLen = -1;
      render(true);
    });
    expect((await state(page)).shown, 'prasyarat: bar terakhir memang tersembunyi').toBeLessThan((await state(page)).all);

    await page.evaluate(() => {
      liveRefresh();
    });
    await page.waitForFunction(() => revealed(currentTF).length === tfData[currentTF].length, null, { timeout: 10000 });
    assertNoPageErrors(page);
  });

  // Kasus nyata akhir pekan: di M15 kursor berhenti di Jumat 17:00 NY (pasar tutup), padahal bar
  // H4/D/W ditutup 18:00 NY (dailyAlignment=18, main.go). Pindah ke TF kasar mewarisi T itu →
  // bar terakhir tersembunyi, dan liveRefresh tak pernah memajukannya (sampai minggu depan pun).
  // Di sini "kursor di belakang tutup bar kasar" ditiru dgn memundurkan T, lalu ganti TF.
  test('ganti TF dgn kursor di belakang tutup bar → semua bar tutup tampil', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      T = T - 3 * DUR[currentTF];
    });
    for (const tf of ['H1', 'M15']) {
      await page.evaluate((t) => switchTF(t), tf);
      await page.waitForFunction((t) => currentTF === t, tf);
      const st = await state(page);
      expect(st.shown, `${tf}: bar tutup tersembunyi di belakang kursor`).toBe(st.all);
    }
    assertNoPageErrors(page);
  });
});
