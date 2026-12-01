// Ganti TF / instrumen SELAGI loadInit masih memuat. Produksi 2026-11-25 (XAU_USD): switchTF di tengah
// muat memakai cursor T milik instrumen LAMA → TF baru diminta dgn `to` = cursor lama (bisa di masa
// depan → OANDA "Time is in the future"; kalau tidak, datanya terpotong di waktu instrumen lama), dan
// loadInit lalu menyimpan candle TF lama ke slot TF baru.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const delayCandles = async (page, ms, onReq) =>
  page.route('**/api/candles**', async (route) => {
    if (onReq) onReq(route.request().url());
    await new Promise((r) => setTimeout(r, ms));
    await route.fallback();
  });

test('ganti TF saat loadInit memuat → TF baru dimuat tanpa cursor lama', async ({ page }) => {
  await gotoApp(page);
  const urls = [];
  await delayCandles(page, 600, (u) => urls.push(u));
  const r = await page.evaluate(async () => {
    const tf2 = currentTF === 'H1' ? 'M15' : 'H1';
    const done = loadInit(true);
    await new Promise((res) => setTimeout(res, 100));   // fetch loadInit sedang berjalan
    await switchTF(tf2);
    await done;
    const a = tfData[tf2] || [];
    return { tf2, gran: GRAN[tf2] || tf2, cur: currentTF, n: a.length, tOk: T === cursorAtNewest(tf2, a) };
  });
  expect(urls.filter((u) => new URL(u).searchParams.get('to')), 'tak boleh ada `to` dari cursor lama').toEqual([]);
  expect(r.cur).toBe(r.tf2);
  expect(r.n).toBeGreaterThan(0);
  // Fixture hermetik = candle M15 utk semua TF → bukti TF baru dimuat = permintaannya, bukan jarak bar.
  expect(urls.some((u) => new URL(u).searchParams.get('granularity') === r.gran), 'TF baru diminta').toBe(true);
  expect(r.tOk).toBe(true);
  assertNoPageErrors(page);
});

test('dua loadInit beruntun → hasil yang lebih lama tak menimpa yang terbaru', async ({ page }) => {
  await gotoApp(page);
  const last = await page.evaluate(async () => {
    // muat PERTAMA dibuat lambat + bertanda (close=12345); muat kedua normal
    const of = window.fetch; let hit = 0;
    window.fetch = async (u, ...rest) => {
      const r = await of(u, ...rest);
      if (!String(u).includes('/api/candles') || ++hit !== 1) return r;
      const j = await r.json();
      j.candles.forEach((c) => { c.mid.c = '12345'; });
      await new Promise((res) => setTimeout(res, 900));
      return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const a = loadInit(true);
    await new Promise((r) => setTimeout(r, 100));
    const b = loadInit(true);
    await Promise.all([a, b]);
    window.fetch = of;
    const arr = tfData[currentTF];
    return arr[arr.length - 1].close;
  });
  expect(last).not.toBe(12345);
  assertNoPageErrors(page);
});

// Pindah pair lalu BALIK selagi gambar pair tujuan masih dimuat (keluhan 2026-12-01: "gambar XAU
// berantakan semua sesudah pindah pair & balik"). Generasi muat dulu hanya menjaga loop candle; ekor
// loadInit (await dorongan + GET /api/drawings) tak terjaga. Muat EUR yang basi lalu (1) membangun
// gambar EUR di kanvas XAU, (2) melepas suppressDrawSave selagi muat XAU masih jalan & kanvas berisi
// gambar EUR, (3) menyapu alert XAU terhadap kanvas itu. Satu pemicu simpan di jendela itu (tab
// disembunyikan → flushSyncDrawsOnExit) lalu MENIMPA baris XAU di server dgn gambar EUR. Di produksi
// jendelanya detik, bukan milidetik: lonjakan quote watchlist bikin request API antre ±3,4 dtk (B2).
test('pindah pair & balik saat gambar pair tujuan masih dimuat → gambar & alert pair asal utuh', async ({ page }) => {
  let slow = false;
  const alertDeletes = [];
  await gotoApp(page, {
    beforeGoto: async (p) => {
      await p.route('**/api/candles**', async (route) => {
        const i = new URL(route.request().url()).searchParams.get('instrument');
        if (slow && i === 'XAU_USD') await new Promise((r) => setTimeout(r, 1500));
        await route.fallback();
      });
      await p.route('**/api/drawings?instrument=EUR_USD', async (route) => {
        if (slow) await new Promise((r) => setTimeout(r, 700));
        await route.fallback();
      });
      await p.route('**/api/alerts/by-drawing/delete', async (route) => {
        alertDeletes.push(route.request().postDataJSON());
        await route.fallback();
      });
    },
  });
  const setInst = (s) => page.evaluate((s) => {
    const el = $('#instrument');
    if (![...el.options].some((o) => o.value === s)) { const o = document.createElement('option'); o.value = s; el.appendChild(o); }
    el.value = s; el.onchange();
  }, s);
  const settled = (s) => expect.poll(() => page.evaluate((s) => inst === s && T != null && !suppressDrawSave, s), { timeout: 15000 }).toBe(true);
  const canvas = () => page.evaluate(() => drawIds.map((id) => chart.getOverlayById(id).points[0].value).sort((a, b) => a - b));

  const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);
  const tl = (v, did) => ({ name: 'trendline', did, points: [{ vt: ts - 36e5, value: v }, { vt: ts, value: v + 1 }], lock: 0, extendData: null, style: null });
  await page.evaluate(([e, x1, x2]) => { window.__seedDrawings('EUR_USD', [e], 1); window.__seedDrawings('XAU_USD', [x1, x2], 1); },
    [tl(1.1, 'd-eur-1'), tl(2200, 'd-xau-1'), tl(2300, 'd-xau-2')]);
  await setInst('XAU_USD'); await settled('XAU_USD');
  expect(await canvas()).toEqual([2200, 2300]);
  // alert garis milik gambar XAU — di server stub (daftar klien dimuat ulang darinya) & di klien
  await page.evaluate(async () => {
    const a = await (await fetch('/api/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instrument: 'XAU_USD', price: 2200, drawId: 'd-xau-1' }) })).json();
    alerts.push({ id: a.id, sym: 'XAU_USD', price: 2200, drawId: 'd-xau-1', triggeredAt: null, oid: null });
  });

  slow = true;
  await setInst('EUR_USD');
  await expect.poll(() => page.evaluate(() => T != null && inst === 'EUR_USD')).toBe(true);   // candle EUR tampil, gambarnya masih antre
  await setInst('XAU_USD');                                    // balik; candle XAU antre 1,5 dtk
  await page.waitForTimeout(1000);                             // GET gambar EUR yang basi sudah mendarat
  expect(await page.evaluate(() => suppressDrawSave), 'muat XAU belum selesai → penyimpanan tetap ditahan').toBe(true);
  expect(await canvas(), 'gambar EUR tak boleh dibangun di kanvas XAU').toEqual([]);
  await page.evaluate(() => flushSyncDrawsOnExit());           // = tab disembunyikan di jendela itu
  await settled('XAU_USD');
  await page.waitForTimeout(400);

  expect(await canvas()).toEqual([2200, 2300]);
  const srv = await page.evaluate(() => window.__drawingsPayload('XAU_USD'));
  expect(srv.map((d) => d.points[0].value).sort((a, b) => a - b), 'baris XAU di server tak tertimpa').toEqual([2200, 2300]);
  expect(alertDeletes, 'alert gambar XAU tak boleh disapu').toEqual([]);
  assertNoPageErrors(page);
});
