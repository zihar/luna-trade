// Data Window (js/data-window.js), ala TV: ⌥D / tombol rail membuka panel kanan berisi OHLC +
// nilai indikator di bar crosshair; kursor keluar chart → bar terakhir. Slot kanan bersama Alerts
// & Object Tree (membuka satu menutup yang lain).
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect } = require('../helpers/chart');

const val = (page, label) => page.locator('#dataWinBody .dw-row', { has: page.locator('.dw-lbl', { hasText: new RegExp(`^${label}$`) }) }).locator('.dw-val');

test('⌥D membuka Data Window: OHLC bar terakhir, ikut crosshair, kembali ke bar terakhir saat keluar', async ({ page }) => {
  await gotoApp(page);
  await page.keyboard.press('Alt+D');
  await expect(page.locator('#dataWinPane')).toHaveClass(/open/);
  await expect(page.locator('#railDataWin')).toHaveAttribute('aria-pressed', 'true');
  const last = await page.evaluate(() => { const dl = chart.getDataList(), k = dl[dl.length - 1], d = priceDecimals();
    return { c: k.close.toFixed(d), o: k.open.toFixed(d) }; });
  await expect(val(page, 'Close')).toHaveText(last.c);
  await expect(val(page, 'Open')).toHaveText(last.o);

  // hover bar di tengah chart → nilai bar itu
  const rect = await chartRect(page);
  const x = rect.width * 0.3;
  await page.mouse.move(rect.x + x, rect.y + rect.height * 0.5, { steps: 3 });
  const hov = await page.evaluate((px) => {
    const c = chart.convertFromPixel([{ x: px, y: 10 }], { paneId: 'candle_pane' })[0];
    const k = chart.getDataList()[Math.round(c.dataIndex)]; return k.close.toFixed(priceDecimals());
  }, x);
  await expect(val(page, 'Close')).toHaveText(hov);

  await page.mouse.move(2, rect.y + rect.height + 200);
  await expect(val(page, 'Close')).toHaveText(last.c);
  assertNoPageErrors(page);
});

test('Data Window menampilkan nilai indikator aktif; Object Tree / Alerts menutupnya', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => addInd('RSI'));
  await page.click('#railDataWin');
  await expect(page.locator('#dataWinBody .dw-sec', { hasText: 'RSI' })).toHaveCount(1);
  const rsi = await page.evaluate(() => { const r = chart.getIndicatorByPaneId(activeInd.RSI, 'RSI').result; return r[r.length - 1].rsi.toFixed(2); });
  await expect(val(page, 'RSI')).toHaveText(rsi);

  await page.click('#railObjTree');
  await expect(page.locator('#dataWinPane')).not.toHaveClass(/open/);
  await page.keyboard.press('Alt+D');
  await expect(page.locator('#objTreePane')).not.toHaveClass(/open/);
  await page.click('#railAlerts');
  await expect(page.locator('#dataWinPane')).not.toHaveClass(/open/);
  assertNoPageErrors(page);
});
