// Regresi: wick bar berjalan telat muncul tiap ganti TF.
//
// Keluhan 2026-12-03: pindah 5m → 1H, wick bawah candle terakhir hilang lalu muncul beberapa detik
// kemudian — berulang tiap bolak-balik TF. Sebab: `formingSeed` (high/low OANDA periode berjalan)
// cuma satu slot dan ditimpa poll TF aktif, jadi saat kembali ke 1H bar berjalan digambar dari
// open & harga kini saja (tanpa ekstrem yg sudah terjadi) sampai request count=2 tiba.
//
// Yang dipatok:
//   1. seed tersimpan TF tujuan dipakai LANGSUNG saat switchTF (request seed ditahan → tetap ada wick);
//   2. seed yang periodenya sudah lewat tidak dipakai (tak ada wick karangan dari periode lama);
//   3. respons request lama yang mendarat belakangan tak menimpa cache yang lebih baru;
//   4. cache per instrumen: seed pair lain tak dipakai.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const TF_MS = { M15: 15 * 60e3, H1: 3600e3 };
const BASE = 1.0865;
const PIP = 0.0001;
const WICK = 30 * PIP; // wick bawah bar berjalan — jauh di luar jangkauan open/harga kini

function bar(ts, tfMs, complete) {
  const k = Math.round(ts / tfMs);
  const closeOf = (n) => BASE + Math.sin(n / 37) * 5 * PIP;
  const o = closeOf(k - 1);
  const c = closeOf(k);
  const lo = Math.min(o, c) - (complete ? PIP : WICK);
  const d = (v) => v.toFixed(5);
  return {
    time: new Date(ts).toISOString(),
    mid: { o: d(o), h: d(Math.max(o, c) + PIP), l: d(lo), c: d(c) },
    volume: 100,
    complete,
  };
}

/** Stub /api/candles per granularity, data selalu sampai tepi live. Seed (count=2) bisa ditahan. */
async function installCandles(page) {
  const ctl = { hold: false, held: [] };
  await page.route('**/api/candles*', (route) => {
    const url = new URL(route.request().url());
    const tfMs = TF_MS[url.searchParams.get('granularity')] || TF_MS.M15;
    const count = +url.searchParams.get('count') || 0;
    const from = url.searchParams.get('from');
    const formingOpen = Math.floor(Date.now() / tfMs) * tfMs;
    let candles = [];
    if (count === 2) {
      if (ctl.hold) { ctl.held.push(route); return undefined; }
      candles = [bar(formingOpen - tfMs, tfMs, true), bar(formingOpen, tfMs, false)];
    } else {
      const start = from ? Date.parse(from) : formingOpen - 300 * tfMs;
      for (let ts = Math.ceil(start / tfMs) * tfMs; ts < formingOpen; ts += tfMs) candles.push(bar(ts, tfMs, true));
      candles.push(bar(formingOpen, tfMs, false));
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candles }) });
  });
  return ctl;
}

async function boot(page) {
  let ctl;
  await gotoApp(page, { beforeGoto: async (p) => { ctl = await installCandles(p); } });
  await page.evaluate(async () => { if (currentTF !== 'M15') await switchTF('M15'); });
  await page.waitForFunction(() => formingSeed && formingSeed.tf === 'M15', null, { timeout: 10000 });
  return ctl;
}

/** Tick live di harga close terakhir (pasar buka, liveMid tersedia). */
const tick = (page) =>
  page.evaluate(() => {
    const a = tfData[currentTF];
    const m = a[a.length - 1].close;
    window.__e2e.pushTick({ instrument: inst, bid: m - 0.00008, ask: m + 0.00008, time: new Date().toISOString() });
  });

/** M15 → H1 (seed H1 tersimpan) → M15, lalu tahan semua request seed berikutnya. */
async function primeH1(page, ctl) {
  await tick(page);
  await page.evaluate(() => switchTF('H1'));
  await page.waitForFunction(() => formingSeed && formingSeed.tf === 'H1', null, { timeout: 10000 });
  const h1Seed = await page.evaluate(() => formingSeed.candle);
  await page.evaluate(() => switchTF('M15'));
  ctl.hold = true;
  await tick(page);
  return h1Seed;
}

test.describe('cache seed bar berjalan per TF', () => {
  test('balik ke TF yg pernah dibuka → wick langsung tampil tanpa menunggu request seed', async ({ page }) => {
    const ctl = await boot(page);
    const cached = await primeH1(page, ctl);
    const r = await page.evaluate(async () => {
      await switchTF('H1');
      const last = chart.getDataList().slice(-1)[0];
      return { forming: formingBar, last, seedTf: formingSeed && formingSeed.tf };
    });
    r.cached = cached;
    expect(ctl.held.length, 'prasyarat: request seed H1 memang masih tertahan').toBeGreaterThan(0);
    expect(r.seedTf).toBe('H1');
    expect(r.forming.timestamp).toBe(r.cached.timestamp);
    expect(r.forming.low, 'wick bawah dari seed tersimpan').toBe(r.cached.low);
    expect(r.last.timestamp).toBe(r.forming.timestamp);
    expect(r.last.low, 'wick sudah tergambar di chart').toBe(r.cached.low);
    ctl.hold = false;
    ctl.held.splice(0).forEach((rt) => rt.fallback());
    assertNoPageErrors(page);
  });

  test('seed tersimpan dari periode yg sudah lewat tidak dipakai', async ({ page }) => {
    const ctl = await boot(page);
    await primeH1(page, ctl);
    const r = await page.evaluate(async () => {
      const c = formingSeedCache[inst + '|H1'].sd.candle;
      c.timestamp -= 2 * 3600e3; // periode seed sudah tutup
      await switchTF('H1');
      return { seed: formingSeed, forming: formingBar, wickLow: c.low };
    });
    expect(r.seed, 'seed basi tak boleh dipasang').toBeNull();
    expect(r.forming.low, 'tanpa seed: tak ada wick karangan').toBeGreaterThan(r.wickLow);
    ctl.hold = false;
    ctl.held.splice(0).forEach((rt) => rt.fallback());
    assertNoPageErrors(page);
  });

  test('respons lama yg mendarat belakangan tak menimpa cache; cache per instrumen', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const ts = Math.floor(Date.now() / 3600e3) * 3600e3;
      const mk = (low) => ({ tf: 'H1', inst: 'XAU_USD', prevTs: ts - 3600e3,
        candle: { timestamp: ts, open: 2, high: 3, low, close: 2.5, volume: 1 } });
      cacheFormingSeed(mk(1), 2000);
      cacheFormingSeed(mk(1.5), 1000); // request dimulai lebih dulu, tiba belakangan
      return { kept: formingSeedCache['XAU_USD|H1'].sd.candle.low, inst, other: cachedFormingSeed('H1') };
    });
    expect(r.kept).toBe(1);
    expect(r.inst).toBe('EUR_USD');
    expect(r.other, 'seed XAU tak boleh dipakai di EUR').toBeNull();
    assertNoPageErrors(page);
  });
});
