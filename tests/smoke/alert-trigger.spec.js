// Pemicu alert (sekali / berulang) ala TradingView. Aturan server: alert_trigger.go.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool } = require('../helpers/draw');

const SERIES = ['Once only', 'Once per bar', 'Once per bar close', 'Once per minute'];
const postedAlert = async (page, act) => {
  const req = page.waitForRequest((r) => r.url().endsWith('/api/alerts') && r.method() === 'POST');
  await act();
  return JSON.parse((await req).postData());
};

test('alert harga: Only once / Every time, tampil di daftar, kembali ke Only once saat dibuka lagi', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => { setAlertsPane(true); openAlertDialog(); });
  const trig = page.locator('#amTrig');
  await expect(trig.locator('option')).toHaveText(['Only once', 'Every time']);
  await expect(trig).toHaveValue('once');
  await page.locator('#amPrice').fill('1.2');
  await trig.selectOption('every');
  const body = await postedAlert(page, () => page.locator('#amCreate').click());
  expect(body).toMatchObject({ price: 1.2, trig: 'every' });
  await expect(page.locator('#alertList .al-sub')).toContainText('Every time');
  await page.evaluate(() => alertPoll());   // daftar ditulis ulang dari server
  await expect(page.locator('#alertList .al-sub')).toContainText('Every time');
  await page.evaluate(() => openAlertDialog());
  await expect(trig).toHaveValue('once');
  assertNoPageErrors(page);
});

for (const tool of ['trendline', 'fib3']) {
  test(`alert gambar ${tool}: empat pilihan; per bar membawa TF chart`, async ({ page }) => {
    await gotoApp(page);
    const { obj } = await drawTool(page, tool);
    await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
    const pane = page.locator('.dm-pane[data-pane="alert"]');
    await expect(pane.locator('.da-trig option')).toHaveText(SERIES);
    await expect(pane.locator('.da-trig')).toHaveValue('once');
    await pane.locator('.da-trig').selectOption('bar_close');
    const body = await postedAlert(page, () => pane.locator('.da-create').click());
    expect(body).toMatchObject({ trig: 'bar_close', gran: 'M15' });
    await expect(pane.locator('.da-has')).toContainText('Once per bar close');
    await page.evaluate(() => setAlertsPane(true));
    await expect(page.locator('#alertList .al-sub')).toContainText('Once per bar close, M15');
    assertNoPageErrors(page);
  });
}

test('alert indikator: pilihan pemicu ikut terkirim', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => { addInd('RSI'); openIndAlertDialog('RSI', 60); });
  const m = page.locator('#indAlertModal.show .dmodal');
  await expect(m.locator('.ia-trig option')).toHaveText(SERIES);
  await m.locator('.ia-trig').selectOption('bar');
  const body = await postedAlert(page, () => m.locator('.ia-create').click());
  expect(body).toMatchObject({ trig: 'bar', gran: 'M15' });
  await page.evaluate(() => openIndAlertDialog('RSI', 60));
  await expect(m.locator('.ia-trig')).toHaveValue('once');
  assertNoPageErrors(page);
});

test('alert berulang: kartu tiap kali menyala, tak dihapus, tak terulang sesudah reload', async ({ page }) => {
  const t0 = Date.now();
  const row = { id: 77, instrument: 'EUR_USD', price: 1.1, triggeredAt: null, cond: 'cross', trig: 'every', firedAt: t0 };
  const acked = [];
  const stub = async () => {
    await page.route('**/api/alerts', (r) => r.fulfill({ json: [row] }));
    await page.route('**/api/alerts/delete', (r) => { acked.push(1); r.fulfill({ json: {} }); });
  };
  await gotoApp(page);
  await stub();
  const card = page.locator('#alertPopStack .alert-pop');
  await page.evaluate(() => alertPoll());
  await expect(card).toHaveCount(1);
  await expect(card.locator('.apop-msg')).toContainText('EURUSD crossed 1.1');
  await page.evaluate(() => alertPoll());
  await expect(card).toHaveCount(1);
  row.firedAt = t0 + 60000;
  await page.evaluate(() => alertPoll());
  await expect(card).toHaveCount(2);
  expect(acked).toEqual([]);
  expect(await page.evaluate(() => alerts.map((a) => a.id))).toEqual([77]);
  await page.reload();
  await page.waitForFunction(() => typeof alerts !== 'undefined' && alerts.some((a) => a.id === 77));
  await page.evaluate(() => alertPoll());
  await expect(card).toHaveCount(0);
  assertNoPageErrors(page);
});

test('replay: Every time bunyi lagi di candle berikutnya, Only once tidak', async ({ page }) => {
  await gotoApp(page);
  const n = await page.evaluate(() => {
    stopAlertPoll(); replayMode = true;
    const c = (timestamp) => ({ timestamp, low: 1, high: 2 });
    const run = (trig) => {
      alerts = [{ id: trig, sym: inst, price: 1.5, trig }];
      const before = document.querySelectorAll('.alert-pop').length;
      checkAlerts(c(1)); checkAlerts(c(1)); checkAlerts(c(2));
      return document.querySelectorAll('.alert-pop').length - before;
    };
    const out = [run('once'), run('every')];
    replayMode = false; return out;
  });
  expect(n).toEqual([1, 2]);
  assertNoPageErrors(page);
});
