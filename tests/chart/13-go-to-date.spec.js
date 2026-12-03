// ⌥G Go to date (js/go-to-date.js), ala TV: dialog tanggal + jam → bar itu di tengah tampilan;
// tanggal lebih lama dari data termuat → history lama dimuat dulu (jalur js/history-load.js).
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const STEP = 900e3, CHUNK = 300;
// history M15 sintetis tepat sebelum `to` (pola tests/chart/12-history-load.spec.js), `depth` kali.
function historyRoute(depth) {
  const st = { served: 0 };
  const install = async (page) => {
    await page.route('**/api/candles**', async (route) => {
      const u = new URL(route.request().url()); const to = u.searchParams.get('to');
      if (!to || u.searchParams.get('instrument') !== 'EUR_USD' || u.searchParams.get('granularity') !== 'M15') return route.fallback();
      const out = [];
      if (st.served < depth) {
        const end = Date.parse(to);
        for (let k = CHUNK; k >= 1; k--) {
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
// jarak (dalam bar) antara bar ber-timestamp t dan tengah area plot.
const offCenter = (page, t) => page.evaluate((ts) => {
  const dl = chart.getDataList(); const idx = dl.findIndex((k) => k.timestamp === ts);
  const x = chart.convertToPixel({ dataIndex: idx }, { paneId: 'candle_pane' }).x;
  const w = chart.getSize('candle_pane', 'main').width; const bs = chart.getBarSpace();
  return Math.abs(x - w / 2) / ((bs && typeof bs === 'object') ? bs.bar : bs);
}, t);
const fmt = (t) => { const d = new Date(t).toISOString(); return { date: d.slice(0, 10), time: d.slice(11, 16) }; };

test('⌥G membuka dialog Go to; tanggal di data termuat → bar itu di tengah tampilan', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => applyTimezone('UTC'));
  const target = await page.evaluate(() => { const dl = chart.getDataList(); return dl[Math.floor(dl.length * 0.25)].timestamp; });
  await page.keyboard.press('Alt+G');
  const dlg = page.locator('#gotoDate');
  await expect(dlg).toHaveClass(/show/);
  // isi awal = tanggal yang sedang tampak
  await expect(dlg.locator('.gtd-date')).not.toHaveValue('');
  const f = fmt(target);
  await dlg.locator('.gtd-date').fill(f.date);
  await dlg.locator('.gtd-time').fill(f.time);
  await dlg.locator('.gtd-date').press('Enter');
  await expect(dlg).not.toHaveClass(/show/);
  await expect.poll(() => offCenter(page, target), 'bar target di tengah (±1 bar)').toBeLessThanOrEqual(1);
  assertNoPageErrors(page);
});

test('tanggal lebih lama dari data termuat → history dimuat lalu digeser ke sana; masa depan → bar terbaru', async ({ page }) => {
  const h = historyRoute(3);
  await gotoApp(page, { beforeGoto: h.install });
  const first0 = await page.evaluate(() => chart.getDataList()[0].timestamp);
  const target = first0 - 450 * STEP;   // butuh 2 putaran history (300 bar/putaran); sintetis = kelipatan STEP
  await page.evaluate((t) => goToDate(t), target);
  expect(h.st.served).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => chart.getDataList()[0].timestamp)).toBeLessThanOrEqual(target);
  expect(await offCenter(page, target)).toBeLessThanOrEqual(1);

  await page.evaluate((t) => goToDate(t), Date.now() + 365 * 864e5);
  await expect.poll(() => page.evaluate(() => {
    const r = chart.getVisibleRange(); return r.realTo >= chart.getDataList().length - 1;
  }), 'masa depan → tepi kanan').toBe(true);
  // Esc menutup dialog tanpa bergerak
  await page.keyboard.press('Alt+G');
  await page.locator('#gotoDate .gtd-date').press('Escape');
  await expect(page.locator('#gotoDate')).not.toHaveClass(/show/);
  assertNoPageErrors(page);
});

// Tab Custom range (riset TV): terisi bar pertama & terakhir yang tampak; rentang diterapkan persis,
// interval tetap; terlalu lebar → ujung akhir dipertahankan; tanggal mendatang mati.
const visBars = (page) => page.evaluate(() => gtdVisibleBars());

test('Custom range: isi awal = bar tampak; rentang diterapkan persis & interval tetap', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => applyTimezone('UTC'));
  const tf0 = await page.evaluate(() => currentTF);
  const v0 = await visBars(page);
  const ts = await page.evaluate((v) => [chart.getDataList()[v.from].timestamp, chart.getDataList()[v.to].timestamp], v0);
  await page.keyboard.press('Alt+G');
  const dlg = page.locator('#gotoDate');
  await dlg.locator('.gtd-tab[data-tab="range"]').click();
  await expect(dlg.locator('[data-pane="range"]')).toBeVisible();
  await expect(dlg.locator('[data-pane="date"]')).toBeHidden();
  const a = fmt(ts[0]), b = fmt(ts[1]);
  await expect(dlg.locator('.gtd-from-date')).toHaveValue(a.date);
  await expect(dlg.locator('.gtd-from-time')).toHaveValue(a.time);
  await expect(dlg.locator('.gtd-to-date')).toHaveValue(b.date);
  await expect(dlg.locator('.gtd-to-time')).toHaveValue(b.time);
  const today = new Date().toISOString().slice(0, 10);
  expect(await dlg.locator('.gtd-to-date').getAttribute('max')).toBe(today);

  // rentang 48 bar di tengah data → tepat 48 bar tampak, kiri = from, kanan = to
  const want = await page.evaluate(() => { const dl = chart.getDataList(), i = Math.floor(dl.length * 0.4); return { i0: i, i1: i + 47, from: dl[i].timestamp, to: dl[i + 47].timestamp }; });
  const f = fmt(want.from), t = fmt(want.to);
  await dlg.locator('.gtd-from-date').fill(f.date); await dlg.locator('.gtd-from-time').fill(f.time);
  await dlg.locator('.gtd-to-date').fill(t.date); await dlg.locator('.gtd-to-time').fill(t.time);
  await dlg.locator('.gtd-go').click();
  await expect(dlg).not.toHaveClass(/show/);
  await expect.poll(() => visBars(page)).toEqual({ from: want.i0, to: want.i1 });
  expect(await page.evaluate(() => currentTF)).toBe(tf0);
  assertNoPageErrors(page);
});

test('Custom range terlalu lebar untuk zoom → ujung akhir dipertahankan, awal terpotong', async ({ page }) => {
  const h = historyRoute(10);
  await gotoApp(page, { beforeGoto: h.install });
  const first0 = await page.evaluate(() => chart.getDataList()[0].timestamp);
  const from = first0 - 3000 * STEP;   // butuh 10 putaran history → ±3500 bar, > lebar plot pada zoom minimum
  const r = await page.evaluate(async (f) => {
    const dl0 = chart.getDataList(), toTs = dl0[dl0.length - 20].timestamp;
    await goToRange(f, toTs);
    const dl = chart.getDataList();
    return { i1: dl.findIndex((k) => k.timestamp === toTs), i0: dl.findIndex((k) => k.timestamp === f), vis: gtdVisibleBars() };
  }, from);
  expect(r.i0).toBeGreaterThanOrEqual(0);              // history termuat sampai `from`
  expect(r.vis.to).toBe(r.i1);                         // ujung akhir dipertahankan
  expect(r.vis.from).toBeGreaterThan(r.i0);            // awal terpotong
  assertNoPageErrors(page);
});
