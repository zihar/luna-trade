// Label bar PEKANAN (TF `W`) = Senin pekan dagangnya, seperti TradingView.
//
// OANDA (weeklyAlignment default Friday + dailyAlignment=18 di main.go) membuka bar pekanan
// Jumat 18:00 NY dan memberi timestamp waktu buka itu. Tanpa penawar, bar pekan 7–11 Dec 2026
// tampil "Fri 04 Dec" sehingga pengguna mengira bar berjalan belum muncul. Batas bar tak diubah —
// hanya label (crosshair, tooltip, sumbu-X lewat labelTs).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const ms = (iso) => Date.parse(iso);

const labelW = (page, ts, tz) =>
  page.evaluate(([t, z]) => {
    const tf = currentTF, oldTz = chartTZ;
    try {
      currentTF = 'W';
      if (z) chartTZ = z;
      return { cross: crosshairDate(t), axis: axisTickDate(t, 'YYYY-MM-DD') };
    } finally {
      currentTF = tf; chartTZ = oldTz;
    }
  }, [ts, tz || null]);

test('pekanan: bar buka Jumat 18:00 NY dilabeli Senin pekan dagangnya', async ({ page }) => {
  await gotoApp(page);

  // Fri 4 Dec 2026 18:00 EST = 23:00Z → pekan 7–11 Dec.
  for (const tz of ['America/New_York', 'Asia/Jakarta', 'Europe/London', 'Asia/Tokyo']) {
    const l = await labelW(page, ms('2026-12-04T23:00:00Z'), tz);
    expect(l.cross, `crosshair (${tz})`).toBe("Mon 07 Dec '26");
    expect(l.axis, `sumbu-X (${tz})`).toBe('2026-12-07');
  }

  // Saat EDT: Fri 3 Jul 2026 18:00 EDT = 22:00Z → Mon 06 Jul.
  expect((await labelW(page, ms('2026-07-03T22:00:00Z'), 'Asia/Jakarta')).cross).toBe("Mon 06 Jul '26");

  // Pekan transisi DST (DST berakhir Minggu 1 Nov 2026): Fri 30 Oct 18:00 EDT = 22:00Z → Mon 02 Nov.
  expect((await labelW(page, ms('2026-10-30T22:00:00Z'), 'America/New_York')).cross).toBe("Mon 02 Nov '26");

  // Lintas tahun: Fri 1 Jan 2027 18:00 EST → Mon 04 Jan '27.
  expect((await labelW(page, ms('2027-01-01T23:00:00Z'), 'Asia/Jakarta')).cross).toBe("Mon 04 Jan '27");

  assertNoPageErrors(page);
});

test('pekanan: TF lain tak terpengaruh penawar label W', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate((t) => {
    const tf = currentTF;
    try { currentTF = 'H4'; return labelTs(t) === t; } finally { currentTF = tf; }
  }, ms('2026-12-04T23:00:00Z'));
  expect(r, 'H4 tetap label = waktu buka').toBe(true);
  assertNoPageErrors(page);
});
