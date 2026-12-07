// Tipe chart Line (ala TV): garis close 2px tanpa isi. Di klinecharts = candle.type 'area' dgn
// backgroundColor transparan & tanpa titik berdenyut (candleAreaCfg, js/chart-settings.js).
// Area tetap memakai isi gradasi default. Data chart tak berubah (beda dgn Heikin Ashi).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const pickType = async (page, label) => {
  await page.locator('#ctBtn').click();
  await page.locator('#ctMenu .ind-item', { hasText: new RegExp(`^.?${label}$`) }).click();
};
const candle = (page) => page.evaluate(() => {
  const c = chart.getStyles().candle;
  return { type: c.type, bg: c.area.backgroundColor, point: c.area.point.show, line: c.area.lineColor, value: c.area.value };
});

test('pilih Line: area tanpa isi, sumber close; balik ke Area = isi gradasi lagi; data tak berubah', async ({ page }) => {
  await gotoApp(page);
  const raw0 = await page.evaluate(() => chart.getDataList().map((b) => [b.timestamp, b.open, b.high, b.low, b.close]));

  // urutan menu ala TV: ... Bars, Line, Area ...
  await page.locator('#ctBtn').click();
  const labels = await page.locator('#ctMenu .ind-item').allInnerTexts();
  const names = labels.map((t) => t.replace('✓', '').trim());
  expect(names.indexOf('Line')).toBe(names.indexOf('Area') - 1);
  await page.locator('#ctBtn').click();   // toggle tutup
  await expect(page.locator('#ctMenu')).not.toHaveClass(/open/);

  await pickType(page, 'Line');
  expect(await candle(page)).toEqual({ type: 'area', bg: 'transparent', point: false, line: '#2962FF', value: 'close' });
  expect(await page.evaluate(() => localStorage.getItem('br_charttype'))).toBe('line');
  expect(await page.locator('#ctBtn').getAttribute('title')).toBe('Chart type: Line');
  const raw1 = await page.evaluate(() => chart.getDataList().map((b) => [b.timestamp, b.open, b.high, b.low, b.close]));
  expect(raw1).toEqual(raw0);

  await pickType(page, 'Area');
  const a = await candle(page);
  expect(a.type).toBe('area');
  expect(Array.isArray(a.bg)).toBe(true);
  expect(a.point).toBe(true);

  await pickType(page, 'Candles');
  expect((await candle(page)).type).toBe('candle_solid');
  assertNoPageErrors(page);
});

test('tersimpan: reload dgn Line langsung tampil Line & ditandai di menu', async ({ page }) => {
  await gotoApp(page, { beforeGoto: (p) => p.addInitScript(() => localStorage.setItem('br_charttype', 'line')) });
  expect(await candle(page)).toMatchObject({ type: 'area', bg: 'transparent', point: false });
  await page.locator('#ctBtn').click();
  await expect(page.locator('#ctMenu .ind-item.on')).toHaveText(/Line/);
  assertNoPageErrors(page);
});
