// Gambar H1 dibuka di M5 (keluhan 2026-12-04: "pindah ke 5m jadi berantakan").
// Dua akar: (1) titik lebih tua dari data M5 diekstrapolasi dengan akhir pekan dihitung sebagai bar;
// (2) di Replay, await di tengah switchTF membuat ganti TF cepat/autosave memetakan indeks TF lama
// dengan data TF baru.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

// Data H1/M15/M5 ber-gap akhir pekan, berakhir di waktu yang sama; `allM5` = M5 nyata yang lebih panjang.
async function setup(page) {
  await gotoApp(page);
  await page.evaluate(async () => {
    const END = Date.parse('2026-11-26T15:00:00Z');
    const isOpen = (t) => { const d = new Date(t), w = d.getUTCDay(), h = d.getUTCHours(); return !(w === 6 || (w === 0 && h < 22) || (w === 5 && h >= 22)); };
    const mk = (s, n) => { const o = []; for (let t = END - s; o.length < n; t -= s) if (isOpen(t)) o.push({ timestamp: t, open: 1.1, high: 1.102, low: 1.098, close: 1.1005, volume: 1 }); return o.reverse(); };
    live = false; replayMode = false;
    fetchCandles = async () => [];
    tfData.H1 = mk(36e5, 5000); tfData.M15 = mk(9e5, 5000);
    window.allM5 = mk(3e5, 20000); tfData.M5 = allM5.slice(-5000);
    T = END;
    await switchTF('H1');
    window.addLine = (b1, b2) => {
      const li = revealed('H1').length - 1;
      const id = chart.createOverlay({ name: 'trendline', points: [{ dataIndex: li - b1, value: 1.09 }, { dataIndex: li - b2, value: 1.1 }] });
      drawIds.push(id); return id;
    };
    window.times = (id) => chart.getOverlayById(id).points.map((p, i) => p.timestamp ?? centerTsOf(id, i, p.dataIndex));
  });
}

test('titik H1 lebih tua dari data M5 berjarak sebanyak bar nyata, dan waktunya utuh', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const id = addLine(700, 10), before = times(id);
    await switchTF('M5');
    const got = chart.getOverlayById(id).points[0].dataIndex;
    const want = allM5.findIndex((c) => c.timestamp === before[0]) - (allM5.length - 5000);
    const a = revealed('M5'), xs = [-1, -7.25, -1440, -3412, -9000.5];
    const inv = xs.map((x) => [tsToFracIndex(fidxToTs(x)), slotIdx(a, 'M5', slotTs(a, 'M5', x))]);
    await switchTF('H1');
    return { got, want, before, after: times(id), xs, inv };
  });
  expect(r.want).toBeLessThan(0);
  expect(r.got).toBe(r.want);
  expect(r.after).toEqual(r.before);
  r.inv.forEach((v, i) => v.forEach((x) => expect(x).toBeCloseTo(r.xs[i], 3)));
  assertNoPageErrors(page);
});

test('Replay: ganti TF cepat & autosave di sela pergantian tak menggeser gambar', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(async () => {
    const id = addLine(60, 10), before = times(id);
    replayMode = true;
    buildReplayPartial = () => new Promise((ok) => setTimeout(() => ok(null), 150));
    const nap = () => new Promise((ok) => setTimeout(ok, 40));
    const p = switchTF('M15'); await nap();
    const saved = serializeDraws().find((d) => d.did === didOf(id)).points.map((x) => x.vt);
    await Promise.all([p, switchTF('M5')]);
    return { before, saved, after: times(id), tf: currentTF };
  });
  expect(r.tf).toBe('M5');
  expect(r.saved).toEqual(r.before);
  expect(r.after).toEqual(r.before);
  assertNoPageErrors(page);
});

// M1 hanya memuat ±3,5 hari: tak ada satu minggu penuh untuk ditiru, jadi jam tutup diambil dari jadwal pasar.
for (const [sym, weekend] of [['EUR_USD', true], ['BTC_USD', false]]) {
  test(`M1 (data < 1 minggu): titik H1 lama jatuh di bar yang benar — ${sym}`, async ({ page }) => {
    await setup(page);
    const r = await page.evaluate(async ({ sym, weekend }) => {
      const END = T, isOpen = (t) => { const d = new Date(t), w = d.getUTCDay(), h = d.getUTCHours(); return !weekend || !(w === 6 || (w === 0 && h < 22) || (w === 5 && h >= 22)); };
      const mk = (s, n) => { const o = []; for (let t = END - s; o.length < n; t -= s) if (isOpen(t)) o.push({ timestamp: t, open: 1.1, high: 1.102, low: 1.098, close: 1.1005, volume: 1 }); return o.reverse(); };
      inst = sym;
      tfData.H1 = mk(36e5, 5000); delete tfData.M15; delete tfData.M5;
      const all = mk(6e4, 30000); tfData.M1 = all.slice(-5000);
      currentTF = 'M30'; tfData.M30 = mk(18e5, 1000);
      await switchTF('H1');
      const id = addLine(300, 10), before = times(id);
      await switchTF('M1');
      const got = chart.getOverlayById(id).points[0].dataIndex;
      const want = all.findIndex((c) => c.timestamp === before[0]) - (all.length - 5000);
      const xs = [-1, -700.25, -9000.5], inv = xs.map((x) => tsToFracIndex(fidxToTs(x)));
      await switchTF('H1');
      return { got, want, before, after: times(id), xs, inv };
    }, { sym, weekend });
    expect(r.want).toBeLessThan(0);
    expect(r.got).toBe(r.want);
    expect(r.after).toEqual(r.before);
    r.inv.forEach((x, i) => expect(x).toBeCloseTo(r.xs[i], 3));
    assertNoPageErrors(page);
  });
}
