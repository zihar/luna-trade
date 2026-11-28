// Gambar yang lebih tua dari bar pertama yang dimuat TF lain.
//
// Tiap TF hanya memuat 5000 bar (js/switch-tf.js), jadi trendline H1 yang jauh di belakang berada
// di KIRI seluruh data M5. Keluhan 2026-11-28: di M5 trendline "hilang" (menyusut ke tepi kiri),
// lalu kembali ke H1 posisinya sudah pindah. Akar: pemetaan waktu→indeks menjepit ke bar 0, dan
// titik timestamp digambar klinecharts di bar terdekat. Kontraknya kini: titik di luar data
// diekstrapolasi (indeks negatif), tergambar di tempat benar dari luar layar, waktu asli utuh.
//
// Harness hermetik menyajikan fixture yang sama untuk semua granularity, jadi jendela H1 (panjang)
// dan M5 (pendek, ~41 jam) dipasang langsung ke tfData.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, toPixels } = require('../helpers/chart');
const { overlays } = require('../helpers/draw');

async function setupWindows(page) {
  await page.evaluate(async () => {
    const H = 3600e3, M5 = 300e3;
    const end = Math.floor(T / H) * H - H; // open bar H1 terakhir yang sudah tutup
    const mk = (n, step, shift) =>
      Array.from({ length: n }, (_, k) => {
        const t = end - (n - 1 - k) * step + shift, o = 1.1 + Math.sin(t / 7e6) * 0.01;
        return { timestamp: t, open: o, high: o + 0.001, low: o - 0.001, close: o + 0.0002, volume: 1 };
      });
    tfData.H1 = mk(1000, H, 0);
    tfData.M5 = mk(500, M5, H - M5); // berakhir di bar M5 terakhir dalam bar H1 terakhir
    await switchTF('H1');
  });
}

// Bentuk titik → fungsi pembuat (dievaluasi di halaman dgn a=revealed('H1'), li=indeks terakhir).
const SHAPES = {
  'pusat candle': 'li=>[{dataIndex:li-300,value:1.10},{dataIndex:li-200,value:1.12}]',
  pecahan: 'li=>[{dataIndex:li-300.3,value:1.10},{dataIndex:li-200.4,value:1.12}]',
  'satu ujung di jangkauan M5': 'li=>[{dataIndex:li-300,value:1.10},{dataIndex:li-10,value:1.12}]',
  'timestamp (magnet)': '(li,a)=>[{timestamp:a[li-300].timestamp,value:1.10},{timestamp:a[li-200].timestamp,value:1.12}]',
};

// Yang terjadi selama berada di M5 — tiap langkah pernah (atau bisa) membuang waktu asli titik.
const STEPS = {
  'bolak-balik saja': '',
  // applyNewData menempelkan timestamp ke titik indeks (terjadi tiap render penuh, mis. mode Live)
  'render ulang di M5': 'render(true)',
  // tersimpan lalu dibangun ulang dari muatan (sync server / reload) saat sedang di M5
  'simpan + restore di M5':
    'const arr=serializeDraws(); drawIds.forEach(i=>chart.removeOverlay({id:i})); drawIds.length=0; buildDrawsFromArray(arr)',
};

for (const [shape, mkPts] of Object.entries(SHAPES)) {
  for (const [step, code] of Object.entries(STEPS)) {
    test(`H1→M5→H1 (${shape}, ${step}): waktu titik utuh`, async ({ page }) => {
      await gotoApp(page);
      await setupWindows(page);
      const r = await page.evaluate(
        async ({ mkPts, code }) => {
          const a = revealed('H1'), li = a.length - 1;
          const id = chart.createOverlay({ name: 'trendline', points: eval(mkPts)(li, a) });
          drawIds.push(id);
          render(true); // titik indeks ditempeli timestamp — kondisi normal objek yang sudah tampil
          const saved = () => serializeDraws()[0].points.map((p) => p.vt);
          const before = saved();
          await switchTF('M5');
          eval(code);
          const onM5 = saved();
          await switchTF('H1');
          render(true);
          return { before, onM5, after: saved() };
        },
        { mkPts, code }
      );
      expect(r.onM5, 'waktu titik berubah selama di M5').toEqual(r.before);
      expect(r.after, 'kembali ke H1, trendline pindah tempat').toEqual(r.before);
      assertNoPageErrors(page);
    });
  }
}

test('di M5 trendline H1 yang lebih tua dari data tergambar dari luar layar, tidak menyusut ke bar pertama', async ({ page }) => {
  await gotoApp(page);
  await setupWindows(page);
  const r = await page.evaluate(async () => {
    const a = revealed('H1'), li = a.length - 1;
    const id = chart.createOverlay({ name: 'trendline', points: [{ dataIndex: li - 300, value: 1.1 }, { dataIndex: li - 200, value: 1.12 }] });
    drawIds.push(id);
    render(true);
    const t0 = a[li - 300].timestamp, t1 = a[li - 200].timestamp;
    await switchTF('M5');
    render(true);
    const o = chart.getOverlayById(id);
    const px = o.points.map((p) => (p.timestamp != null ? tsToPx(p.timestamp) : idxToPx(p.dataIndex)));
    const m0 = revealed('M5')[0].timestamp;
    return {
      px, x0: idxToPx(0),
      // jarak piksel antar-titik harus sebanding waktu (bar M5 berjarak seragam di data sintetis)
      wantGapBars: (t1 - t0) / 300e3, gotGapBars: (px[1] - px[0]) / (idxToPx(1) - idxToPx(0)),
      wantLeftBars: (m0 - t1) / 300e3, gotLeftBars: (idxToPx(0) - px[1]) / (idxToPx(1) - idxToPx(0)),
    };
  });
  expect(r.px[0], 'titik kiri tergambar di bar pertama (menyusut)').toBeLessThan(r.x0);
  expect(r.px[1], 'titik kanan tergambar di bar pertama (menyusut)').toBeLessThan(r.x0);
  expect(Math.abs(r.gotGapBars - r.wantGapBars), 'jarak antar-titik tak sebanding waktu').toBeLessThan(1);
  expect(Math.abs(r.gotLeftBars - r.wantLeftBars), 'jarak ke bar pertama tak sebanding waktu').toBeLessThan(1);
  assertNoPageErrors(page);
});

// Drag SUNGGUHAN (mouse), bukan overrideOverlay: drag badan klinecharts menghitung ulang tiap titik
// timestamp lewat timestampToDataIndex (→ bar terdekat) lalu menulis timestamp bar itu kembali —
// di situlah waktu asli titik yang di luar data dulu hilang permanen.
test('drag badan trendline di M5 tidak membuang waktu ujung yang di luar data', async ({ page }) => {
  await gotoApp(page);
  await setupWindows(page);
  const info = await page.evaluate(async () => {
    const a = revealed('H1'), li = a.length - 1;
    // delHooks(): hook hover/drag aplikasi, sama seperti objek hasil restore (js/draw-persist.js)
    const id = chart.createOverlay(Object.assign({ name: 'trendline', points: [{ dataIndex: li - 300, value: 1.095 }, { dataIndex: li - 3, value: 1.1 }] }, delHooks()));
    drawIds.push(id);
    render(true);
    const before = serializeDraws()[0].points.map((p) => p.vt);
    await switchTF('M5');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { id, before };
  });
  const rect = await chartRect(page);
  const obj = (await overlays(page)).find((o) => o.id === info.id);
  const px = await toPixels(page, obj.points);
  expect(px[1].x, 'ujung kanan harus tampak di layar M5').toBeGreaterThan(rect.width * 0.2);
  // badan garis di bagian yang tampak, cukup jauh dari handle ujung kanan
  const t = 1 - 60 / (px[1].x - px[0].x);
  const spot = { x: px[0].x + (px[1].x - px[0].x) * t, y: px[0].y + (px[1].y - px[0].y) * t };
  await page.mouse.move(rect.x + spot.x, rect.y + spot.y, { steps: 4 });
  expect(await page.evaluate((id) => hoverId === id, info.id), 'titik badan tak meng-hover objek').toBe(true);
  await page.mouse.down();
  await page.mouse.move(rect.x + spot.x, rect.y + spot.y - 40, { steps: 10 });
  await page.mouse.up();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const r = await page.evaluate(async (id) => {
    const values = chart.getOverlayById(id).points.map((p) => p.value);
    const onM5 = serializeDraws()[0].points.map((p) => p.vt);
    await switchTF('H1');
    return { values, onM5, after: serializeDraws()[0].points.map((p) => p.vt) };
  }, info.id);
  expect(r.values[0], 'drag tak terjadi (harga tak berubah) — test tak menguji apa-apa').not.toBe(1.095);
  expect(r.onM5[0], 'ujung kiri (di luar data M5) kehilangan waktunya saat drag').toBe(info.before[0]);
  expect(r.after[0]).toBe(info.before[0]);
  assertNoPageErrors(page);
});
