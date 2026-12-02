// Ganti TF di mode Live dgn cache TF tujuan yang BASI. Keluhan 2026-12-02: W → 1H, candle terbaru baru
// muncul beberapa detik kemudian. Sebab: liveRefresh cuma menyegarkan TF aktif, jadi cache H1 membeku
// sejak terakhir dibuka; switchTF menggambarnya apa adanya dan bar yang hilang baru menyusul lewat
// tick → scheduleRollRefresh (800ms) → fetch. Sekarang ekornya ditambal SEBELUM render pertama.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

test('cache TF basi → bar terbaru sudah tergambar begitu switchTF selesai', async ({ page }) => {
  await gotoApp(page);
  const urls = [];
  page.on('request', (r) => { if (r.url().includes('/api/candles')) urls.push(r.url()); });
  const r = await page.evaluate(async () => {
    const home = currentTF, other = home === 'H1' ? 'M15' : 'H1';
    await switchTF(other);                      // muat cache TF tujuan
    const fullLast = tfData[other][tfData[other].length - 1].timestamp;
    await switchTF(home);
    // Simulasikan cache yg membeku: 5 bar terakhir belum pernah dimuat, dan belum dicek sejak itu.
    tfData[other].splice(-5);
    if (typeof tfFreshAt !== 'undefined') delete tfFreshAt[inst + '|' + other];
    // Dari TF kasar (W), T = tutup bar W terakhir — jauh SEBELUM ujung cache H1 → jalur lama tak
    // me-refetch sama sekali dan menggambar cache basi. Fixture memakai data sama utk semua TF, jadi
    // kondisi itu ditiru langsung lewat T.
    T = tfData[other][tfData[other].length - 50].timestamp;
    await switchTF(other);
    const shown = chart.getDataList();
    const lastShown = shown.filter((c) => !formingBar || c.timestamp !== formingBar.timestamp).pop();
    return { fullLast, lastShown: lastShown.timestamp, cached: tfData[other].length, live };
  });
  expect(r.live).toBe(true);
  expect(r.lastShown, 'bar tutup terbaru tampil tanpa menunggu tick/roll').toBe(r.fullLast);
  // Ditambal lewat `from` (request kecil), bukan muat ulang 5000 bar.
  expect(urls.some((u) => new URL(u).searchParams.get('from')), 'ekor ditarik dgn from').toBe(true);
  assertNoPageErrors(page);
});

test('cache TF segar → switch tetap dari cache, tanpa fetch candle penuh', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(async () => {
    const home = currentTF, other = home === 'H1' ? 'M15' : 'H1';
    await switchTF(other);
    await switchTF(home);
  });
  const urls = [];
  page.on('request', (r) => { if (r.url().includes('/api/candles')) urls.push(r.url()); });
  await page.evaluate(async () => { await switchTF(currentTF === 'H1' ? 'M15' : 'H1'); });
  // Yang boleh hanya seed bar forming (count=2); tak ada tambal ekor maupun muat ulang.
  expect(urls.filter((u) => new URL(u).searchParams.get('count') !== '2')).toEqual([]);
  assertNoPageErrors(page);
});
