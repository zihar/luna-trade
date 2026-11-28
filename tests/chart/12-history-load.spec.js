// Muat history saat chart di-scroll ke kiri (js/history-load.js).
//
// Stub default /api/candles selalu mengembalikan fixture yang sama (tak menghormati `to`), jadi di
// sini permintaan ber-`to` dilayani route sendiri: bar M15 sintetis TEPAT sebelum `to`, dengan
// CELAH di tengahnya (meniru akhir pekan) — celah itulah yang membuat "geser +n" berbeda dari
// "petakan ulang dari waktu" untuk titik gambar yang tadinya di luar data.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const STEP = 900e3; // M15
const CHUNK = 300;
const GAP = [120, 150]; // k di rentang ini dilompati → 31 bar "akhir pekan" hilang

/**
 * Pasang route history. `opts.depth` = berapa kali server masih punya data lebih lama (sesudahnya
 * kosong = awal history). `opts.hold` = Promise yang ditunggu sebelum menjawab (uji balapan).
 */
function historyRoute(opts = {}) {
  const st = { requests: [], served: 0 };
  const install = async (page) => {
    await page.route('**/api/candles**', async (route) => {
      const u = new URL(route.request().url());
      const to = u.searchParams.get('to');
      // hanya history M15 — fetch TF lain (mis. switchTF ber-`to`) tetap ke stub default
      if (!to || u.searchParams.get('instrument') !== 'EUR_USD' || u.searchParams.get('granularity') !== 'M15') return route.fallback();
      st.requests.push({ to, tf: u.searchParams.get('granularity') });
      if (opts.hold) await opts.hold;
      const out = [];
      if (st.served < (opts.depth ?? 1)) {
        const end = Date.parse(to);
        for (let k = CHUNK; k >= 1; k--) {
          if (k >= GAP[0] && k <= GAP[1]) continue;
          const t = end - k * STEP, o = 1.08 + k * 1e-5;
          out.push({ time: new Date(t).toISOString(), mid: { o: String(o), h: String(o + 5e-4), l: String(o - 5e-4), c: String(o + 1e-4) }, volume: 1, complete: true });
        }
        st.served++;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candles: out }) });
    });
  };
  return { st, install };
}

const scrollLeftEdge = (page) => page.evaluate(() => chart.scrollToDataIndex(0));
const loadedBars = (page) => page.evaluate(() => tfData[currentTF].length);

test('scroll ke tepi kiri memuat bar lebih lama di depan data, tampilan tak melompat ke kanan', async ({ page }) => {
  let release;
  const h = historyRoute({ hold: new Promise((r) => (release = r)) });
  await gotoApp(page, { beforeGoto: h.install });
  const n0 = await loadedBars(page);
  const first0 = await page.evaluate(() => tfData[currentTF][0].timestamp);

  await scrollLeftEdge(page);
  await expect.poll(() => h.st.requests.length).toBe(1);
  // jawaban ditahan → ukur tampilan SEBELUM bar ditempel
  const before = await page.evaluate(() => chart.getVisibleRange());
  expect(await page.evaluate(() => !!document.querySelector('.history-loading.is-on')), 'pil "Loading history…" tak tampil').toBe(true);
  release();
  await expect.poll(() => loadedBars(page)).toBeGreaterThan(n0);

  const r = await page.evaluate(() => {
    const a = tfData[currentTF], cl = chart.getDataList(), vr = chart.getVisibleRange();
    let asc = true;
    for (let i = 1; i < a.length; i++) if (!(a[i].timestamp > a[i - 1].timestamp)) asc = false;
    return { n: a.length, chartN: cl.length, revealedN: revealed(currentTF).length, lastLen, asc, vr,
      firstTs: a[0].timestamp, hasPill: !!document.querySelector('.history-loading.is-on') };
  });
  const added = r.n - n0;
  expect(added, 'jumlah bar yang ditempel').toBe(CHUNK - (GAP[1] - GAP[0] + 1));
  expect(r.asc, 'tfData harus urut naik tanpa duplikat').toBe(true);
  expect(r.firstTs).toBeLessThan(first0);
  expect(r.chartN, 'chart & tfData tak sinkron').toBe(r.revealedN);
  expect(r.lastLen, 'lastLen tak ikut bertambah → render berikutnya salah jalur').toBe(r.revealedN);
  // Bar yang tadi tampak tetap tampak: rentang bergeser tepat sebanyak bar yang ditempel.
  expect(r.vr.realTo - before.realTo, 'tampilan melompat').toBe(added);
  expect(r.hasPill, 'pil "Loading history…" tertinggal').toBe(false);
  assertNoPageErrors(page);
});

test('bar sambungan: bar pertama lama kini menyambung ke close bar sebelumnya', async ({ page }) => {
  const h = historyRoute();
  await gotoApp(page, { beforeGoto: h.install });
  const n0 = await loadedBars(page);
  await scrollLeftEdge(page);
  await expect.poll(() => loadedBars(page)).toBeGreaterThan(n0);
  const r = await page.evaluate((n0) => {
    const a = tfData[currentTF], k = a.length - n0, cl = chart.getDataList();
    return { open: cl[k].open, prevClose: a[k - 1].close, ts: cl[k].timestamp, rawTs: a[k].timestamp };
  }, n0);
  expect(r.ts).toBe(r.rawTs);
  expect(r.open).toBeCloseTo(r.prevClose, 10);
  assertNoPageErrors(page);
});

test('render incremental sesudah history dimuat tetap menambah bar di kanan', async ({ page }) => {
  const h = historyRoute();
  await gotoApp(page, { beforeGoto: h.install });
  const n0 = await loadedBars(page);
  await scrollLeftEdge(page);
  await expect.poll(() => loadedBars(page)).toBeGreaterThan(n0);
  const r = await page.evaluate(() => {
    stopLive();
    const a = tfData[currentTF], last = a[a.length - 1];
    const nb = { ...last, timestamp: last.timestamp + 900e3 };
    a.push(nb);
    T = cursorAtNewest(currentTF, a);
    render();
    const cl = chart.getDataList();
    return { chartN: cl.length, n: a.length, lastTs: cl[cl.length - 1].timestamp, want: nb.timestamp };
  });
  expect(r.chartN).toBe(r.n);
  expect(r.lastTs).toBe(r.want);
  assertNoPageErrors(page);
});

test('titik gambar: yang di dalam data tetap di waktunya, yang tadinya di luar data mendarat di bar nyata', async ({ page }) => {
  const h = historyRoute();
  await gotoApp(page, { beforeGoto: h.install });
  const setup = await page.evaluate(() => {
    const a = tfData[currentTF], li = a.length - 1, first = a[0].timestamp;
    // titik kiri jauh di luar data, MELEWATI celah sintetis → ekstrapolasi (+n) akan meleset
    const outVt = first - 200 * 900e3;
    const inVt = a[li - 20].timestamp;
    const id = chart.createOverlay({ name: 'trendline', points: [{ dataIndex: tsToFracIndex(outVt), value: 1.08 }, { dataIndex: li - 20, value: 1.09 }] });
    drawIds.push(id);
    render(true);
    return { id, outVt, inVt, saved: serializeDraws()[0].points.map((p) => p.vt) };
  });
  expect(setup.saved).toEqual([setup.outVt, setup.inVt]);

  const n0 = await loadedBars(page);
  await scrollLeftEdge(page);
  await expect.poll(() => loadedBars(page)).toBeGreaterThan(n0);

  const r = await page.evaluate(({ id, outVt }) => {
    const a = tfData[currentTF], o = chart.getOverlayById(id);
    const want = a.findIndex((b) => b.timestamp === outVt);
    const p0 = o.points[0];
    const idx0 = p0.timestamp != null ? a.findIndex((b) => b.timestamp === p0.timestamp) : p0.dataIndex;
    return { want, idx0, saved: serializeDraws()[0].points.map((p) => p.vt) };
  }, setup);
  expect(r.want, 'waktu titik harus ada di bar sintetis').toBeGreaterThanOrEqual(0);
  expect(r.idx0, 'titik yang tadinya di luar data tak mendarat di bar waktunya').toBe(r.want);
  expect(r.saved, 'waktu titik berubah setelah history dimuat').toEqual(setup.saved);
  assertNoPageErrors(page);
});

test('awal history (server kosong) → berhenti meminta', async ({ page }) => {
  const h = historyRoute({ depth: 1 });
  await gotoApp(page, { beforeGoto: h.install });
  const n0 = await loadedBars(page);
  await scrollLeftEdge(page);
  await expect.poll(() => loadedBars(page)).toBeGreaterThan(n0);
  await scrollLeftEdge(page);
  await expect.poll(() => h.st.requests.length).toBe(2); // permintaan ke-2 dijawab kosong
  const n1 = await loadedBars(page);
  // scroll lagi berkali-kali: tak ada permintaan baru
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => chart.scrollToDataIndex(50));
    await scrollLeftEdge(page);
    await page.waitForTimeout(150);
  }
  expect(h.st.requests.length).toBe(2);
  expect(await loadedBars(page)).toBe(n1);
  assertNoPageErrors(page);
});

test('ganti TF selagi history dimuat: bar tak tersisip ke dataset yang salah', async ({ page }) => {
  let release;
  const hold = new Promise((r) => (release = r));
  const h = historyRoute({ hold });
  await gotoApp(page, { beforeGoto: h.install });
  const m15 = await loadedBars(page);
  await scrollLeftEdge(page);
  await expect.poll(() => h.st.requests.length).toBe(1);
  await page.evaluate(() => switchTF('H1'));
  const h1 = await page.evaluate(() => tfData.H1.length);
  release();
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({
    m15: tfData.M15.length, h1: tfData.H1.length, tf: currentTF,
    chartN: chart.getDataList().length, revealedN: revealed(currentTF).length,
    pill: !!document.querySelector('.history-loading.is-on'),
  }));
  expect(r.tf).toBe('H1');
  expect(r.m15, 'dataset M15 berubah padahal sudah ditinggal').toBe(m15);
  expect(r.h1, 'bar M15 tersisip ke H1').toBe(h1);
  expect(r.chartN).toBe(r.revealedN);
  expect(r.pill).toBe(false);
  assertNoPageErrors(page);
});
