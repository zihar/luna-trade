// Marker news on-chart di candle yang memuat waktunya — termasuk candle BERJALAN (forming).
// Audit 2026-12-07: di Daily, event Senin diproyeksi linear dari bar tutup Jumat melintasi weekend
// (bar berjalan tak masuk revealed()) → marker 2 bar di kanan candle hari ini.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

test('news marker Daily: event Senin duduk di candle berjalan Senin, bukan 2 bar di kanannya', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(async () => {
    const D = 864e5;
    const bars = (ts) => ts.map((t) => ({ timestamp: t, open: 1.1, high: 1.102, low: 1.098, close: 1.1005, volume: 1 }));
    // D: open 22:00Z Minggu–Kamis, terakhir Kamis 2026-12-03 (bar Jumat). Senin 12-07 = bar berjalan.
    const d = []; for (let t = Date.parse('2026-06-01T22:00:00Z'); t <= Date.parse('2026-12-03T22:00:00Z'); t += D) {
      const w = new Date(t).getUTCDay(); if (w !== 5 && w !== 6) d.push(t); }
    tfData.D = bars(d); T = Date.parse('2026-12-04T22:00:00Z');
    fetchCandles = async (tf) => tfData[tf];
    await switchTF('D');
    formingBar = { timestamp: Date.parse('2026-12-06T22:00:00Z'), open: 1.1, high: 1.103, low: 1.097, close: 1.1, volume: 0 };
    chart.updateData(formingBar);
    localStorage.setItem('br_newsMarkers', '1');
    newsState = { releases: [{ time: '2026-12-07T13:30:00Z', currency: 'USD', name: 'Test CPI', impact: 'high' }] };
    renderNewsMarkers();
    const el = document.querySelector('.nmk');
    return { left: el && parseFloat(el.style.left), want: tsToPx(formingBar.timestamp), bs: barSpacePx() };
  });
  expect(r.left).not.toBeNull();
  expect(Math.abs(r.left - r.want), `marker di x=${r.left}, candle berjalan x=${r.want}`).toBeLessThan(r.bs / 2);
  assertNoPageErrors(page);
});
