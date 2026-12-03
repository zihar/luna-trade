// Alert menyala → bunyi + kartu popup yang BERTAHAN sampai ditutup (js/alert-notify.js).
// Dulu cuma toast 3,8 dtk lalu alert langsung di-ack — mudah terlewat sampai terasa "tak nyala".
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

test('alert triggered dari server: kartu popup bertahan, bunyi dijadwalkan, alert di-ack', async ({ page }) => {
  let rows = [{ id: 901, instrument: 'EUR_USD', price: 1.1, triggeredAt: Date.now(), cond: 'cross' }];
  const acked = [];
  await gotoApp(page);
  // Stub /api/alerts SESUDAH gotoApp (menimpa stub umum): satu alert sudah triggered di server.
  await page.route('**/api/alerts', (r) => r.fulfill({ json: rows }));
  await page.route('**/api/alerts/delete', (r) => { acked.push(JSON.parse(r.request().postData()).id); rows = []; r.fulfill({ json: {} }); });
  const before = await page.evaluate(() => _alertSoundCount);
  await page.evaluate(() => alertPoll());
  const card = page.locator('#alertPopStack .alert-pop');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.apop-msg')).toContainText('EURUSD crossed 1.1');
  expect(acked).toEqual([901]);
  expect(await page.evaluate(() => _alertSoundCount)).toBe(before + 1);
  // tetap tampil jauh melewati durasi toast (3,8 dtk)
  await page.waitForTimeout(4500);
  await expect(card).toHaveCount(1);
  // poll berikutnya tak memunculkan kartu ganda
  await page.evaluate(() => alertPoll());
  await expect(card).toHaveCount(1);
  await card.locator('.apop-x').click();
  await expect(page.locator('#alertPopStack')).toHaveCount(0);
  assertNoPageErrors(page);
});

test('tombol suara di panel Alerts: mute tersimpan & menghentikan bunyi; Dismiss all', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => setAlertsPane(true));
  const btn = page.locator('#alertSoundBtn');
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => localStorage.getItem('br_alertSound'))).toBe('0');
  expect(await page.evaluate(() => playAlertSound())).toBe(false);
  await page.evaluate(() => { notifyAlertFired('A'); notifyAlertFired('B'); });
  await expect(page.locator('#alertPopStack .alert-pop')).toHaveCount(2);
  await expect(page.locator('#alertPopStack .alert-pop').first().locator('.apop-msg')).toHaveText('B');   // terbaru di atas
  await page.locator('#alertPopStack .apop-all').click();
  await expect(page.locator('#alertPopStack')).toHaveCount(0);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  assertNoPageErrors(page);
});
