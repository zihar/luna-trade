// Alert pada indikator (js/ind-alert.js; server: indicator_alert.go). Riset TV:
// docs/tv-gap-research-2026-12-03.md — klik kanan garis indikator → "Add alert on RSI (14, close) at <nilai>…",
// dialog sumber + garis + operator + nilai, interval "Same as chart", trigger Once only.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

// titik di tengah pane RSI (koordinat halaman) + nilai RSI di titik itu menurut mesin chart
async function rsiPanePoint(page, value) {
  return page.evaluate((v) => {
    const pid = activeInd.RSI, rect = document.querySelector('#chart').getBoundingClientRect();
    let p = chart.convertToPixel({ dataIndex: chart.getDataList().length - 20, value: v }, { paneId: pid, absolute: true });
    if (Array.isArray(p)) p = p[0];
    return { x: rect.left + p.x, y: rect.top + p.y };
  }, value);
}

test('klik kanan pane RSI → Add alert on RSI…; dialog mengirim spec indikator; daftar & garis ambang', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => addInd('RSI'));
  await expect.poll(() => page.evaluate(() => activeInd.RSI || null)).not.toBeNull();
  const pt = await rsiPanePoint(page, 55);
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.click(pt.x, pt.y, { button: 'right' });
  const items = page.locator('.ctxmenu .ctxitem');
  await expect(items.first()).toContainText(/Add alert on RSI \(14, close\) at 5[45]\.\d\d…/);
  await expect(page.locator('.ctxmenu')).not.toContainText('Create alert at');   // bukan alert harga
  await items.first().click();

  const m = page.locator('#indAlertModal.show .dmodal');
  await expect(m.locator('.ia-src option')).toHaveText(['RSI (14, close)']);
  await expect(m.locator('.ia-line option')).toHaveText(['RSI', 'RSI-based MA']);
  await expect(m.locator('.ia-cond option')).toHaveText(['Crossing', 'Crossing Up', 'Crossing Down']);
  await expect(m.locator('.ia-tf')).toHaveText('Same as chart (15 minutes)');
  expect(Math.abs(+(await m.locator('.ia-val').inputValue()) - 55)).toBeLessThan(1);

  const posted = page.waitForRequest((r) => r.url().endsWith('/api/alerts') && r.method() === 'POST');
  await m.locator('.ia-cond').selectOption('down');
  await m.locator('.ia-val').fill('30');
  await m.locator('.ia-create').click();
  const body = JSON.parse((await posted).postData());
  expect(body).toEqual({ instrument: 'EUR_USD', cond: 'down', gran: 'M15', value: 30, trig: 'once',
    ind: { name: 'RSI', line: 'rsi', params: [14, 14], src: 'close', maType: 'SMA' } });
  await expect(page.locator('#indAlertModal.show')).toHaveCount(0);

  await page.evaluate(() => setAlertsPane(true));
  await expect(page.locator('#alertList .al-main')).toHaveText('EURUSD · RSI (14, close) Crossing Down 30.00 · M15');
  // garis ambang tergambar di pane RSI, bukan di pane candle
  const ov = await page.evaluate(() => { const o = chart.getOverlayById(alerts[0].oid); return o && { pane: o.paneId, v: o.points[0].value }; });
  expect(ov).toEqual({ pane: await page.evaluate(() => activeInd.RSI), v: 30 });
  assertNoPageErrors(page);
});

test('input indikator ikut ke spec (source, MA type) & garis kedua bisa dipilih', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => { addInd('RSI'); setIndParams('RSI', [7, 9]); setIndInput('RSI', 'src', 4); setIndInput('RSI', 'maType', 1); });
  await page.evaluate(() => openIndAlertDialog('RSI', 60));
  const m = page.locator('#indAlertModal.show .dmodal');
  await expect(m.locator('.ia-src option')).toHaveText(['RSI (7, hl2)']);
  const posted = page.waitForRequest((r) => r.url().endsWith('/api/alerts') && r.method() === 'POST');
  await m.locator('.ia-line').selectOption('rsiMa');
  await m.locator('.ia-create').click();
  const body = JSON.parse((await posted).postData());
  expect(body.ind).toEqual({ name: 'RSI', line: 'rsiMa', params: [7, 9], src: 'hl2', maType: 'EMA' });
  expect(body.value).toBe(60);
  assertNoPageErrors(page);
});

test('⌥A: kursor di pane RSI → dialog indikator; di pane candle → dialog harga', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => addInd('RSI'));
  await expect.poll(() => page.evaluate(() => activeInd.RSI || null)).not.toBeNull();
  const pt = await rsiPanePoint(page, 50);
  await page.mouse.move(pt.x, pt.y);
  await page.keyboard.press('Alt+KeyA');
  await expect(page.locator('#indAlertModal.show')).toHaveCount(1);
  await expect(page.locator('#alertModal.show')).toHaveCount(0);
  await page.locator('#indAlertModal .ia-val').press('Escape');
  await expect(page.locator('#indAlertModal.show')).toHaveCount(0);
  const box = await page.locator('#chart').boundingBox();
  await page.mouse.move(box.x + box.width / 3, box.y + 60);
  await page.keyboard.press('Alt+KeyA');
  await expect(page.locator('#alertModal.show')).toHaveCount(1);
  await expect(page.locator('#indAlertModal.show')).toHaveCount(0);
  assertNoPageErrors(page);
});

test('alert indikator menyala di server → kartu popup berteks TV, lalu di-ack', async ({ page }) => {
  const rows = [{ id: 902, instrument: 'EUR_USD', price: 0, triggeredAt: Date.now(), cond: 'up', gran: 'M5', value: 70,
    ind: { name: 'RSI', params: [14, 14], src: 'close', maType: 'SMA', line: 'rsi' } }];
  await gotoApp(page);
  await page.route('**/api/alerts', (r) => r.fulfill({ json: rows }));
  await page.route('**/api/alerts/delete', (r) => { rows.length = 0; r.fulfill({ json: {} }); });
  await page.evaluate(() => alertPoll());
  await expect(page.locator('#alertPopStack .alert-pop .apop-msg')).toContainText('RSI (14, close) Crossing Up 70.00 on EURUSD, M5');
  assertNoPageErrors(page);
});

// MACD (riset TV): dropdown kedua Histogram (default) / MACD / Signal; judul "MACD (12, 26, close, 9)";
// nilai bersatuan harga; ganti sumber → nilai = nilai garis itu saat ini.
test('MACD: klik kanan pane MACD → dialog Histogram/MACD/Signal; spec dgn sigType; ganti sumber mengisi nilai terkini', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => { addInd('RSI'); addInd('MACD'); });
  await expect.poll(() => page.evaluate(() => activeInd.MACD || null)).not.toBeNull();
  const pt = await page.evaluate(() => {
    const pid = activeInd.MACD, rect = document.querySelector('#chart').getBoundingClientRect();
    const v = indAlertCurrent('MACD', 'hist');
    let p = chart.convertToPixel({ dataIndex: chart.getDataList().length - 20, value: v }, { paneId: pid, absolute: true });
    if (Array.isArray(p)) p = p[0];
    return { x: rect.left + p.x, y: rect.top + p.y };
  });
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.click(pt.x, pt.y, { button: 'right' });
  const first = page.locator('.ctxmenu .ctxitem').first();
  await expect(first).toContainText(/^🔔 Add alert on MACD \(12, 26, close, 9\) at -?\d+\.\d{5}…/);
  await first.click();
  const m = page.locator('#indAlertModal.show .dmodal');
  await expect(m.locator('.ia-src option')).toHaveText(['RSI (14, close)', 'MACD (12, 26, close, 9)']);
  await expect(m.locator('.ia-src')).toHaveValue('MACD');
  await expect(m.locator('.ia-line option')).toHaveText(['Histogram', 'MACD', 'Signal']);
  await expect(m.locator('.ia-line')).toHaveValue('hist');

  // ganti ke RSI lalu kembali ke MACD → nilai = histogram terkini (TV)
  await m.locator('.ia-src').selectOption('RSI');
  const rsiNow = await page.evaluate(() => indAlertCurrent('RSI', 'rsi').toFixed(2));
  await expect(m.locator('.ia-val')).toHaveValue(rsiNow);
  await m.locator('.ia-src').selectOption('MACD');
  const histNow = await page.evaluate(() => indAlertCurrent('MACD', 'hist').toFixed(priceDecimals()));
  await expect(m.locator('.ia-val')).toHaveValue(histNow);

  const posted = page.waitForRequest((r) => r.url().endsWith('/api/alerts') && r.method() === 'POST');
  await m.locator('.ia-line').selectOption('signal');
  await m.locator('.ia-val').fill('-0.0005');
  await m.locator('.ia-create').click();
  const body = JSON.parse((await posted).postData());
  expect(body.ind).toEqual({ name: 'MACD', line: 'signal', params: [12, 26, 9], src: 'close', maType: 'EMA', sigType: 'EMA' });
  expect(body.value).toBe(-0.0005);
  await page.evaluate(() => setAlertsPane(true));
  await expect(page.locator('#alertList .al-main')).toHaveText('EURUSD · MACD (12, 26, close, 9) · Signal Crossing -0.00050 · M15');
  assertNoPageErrors(page);
});

// Stochastic (TV): judul "Stoch (14, 1, 3)", dropdown kedua %K (default) / %D, tanpa Source.
test('Stoch: klik kanan pane Stoch → dialog %K/%D; spec tanpa MA type; daftar alert', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => addInd('STOCH'));
  await expect.poll(() => page.evaluate(() => activeInd.STOCH || null)).not.toBeNull();
  const pt = await page.evaluate(() => {
    const pid = activeInd.STOCH, rect = document.querySelector('#chart').getBoundingClientRect();
    let p = chart.convertToPixel({ dataIndex: chart.getDataList().length - 20, value: 50 }, { paneId: pid, absolute: true });
    if (Array.isArray(p)) p = p[0];
    return { x: rect.left + p.x, y: rect.top + p.y };
  });
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.click(pt.x, pt.y, { button: 'right' });
  const first = page.locator('.ctxmenu .ctxitem').first();
  await expect(first).toContainText(/^🔔 Add alert on Stoch \(14, 1, 3\) at \d+\.\d\d…/);
  await first.click();
  const m = page.locator('#indAlertModal.show .dmodal');
  await expect(m.locator('.ia-src option')).toHaveText(['Stoch (14, 1, 3)']);
  await expect(m.locator('.ia-line option')).toHaveText(['%K', '%D']);
  await expect(m.locator('.ia-line')).toHaveValue('k');

  const posted = page.waitForRequest((r) => r.url().endsWith('/api/alerts') && r.method() === 'POST');
  await m.locator('.ia-line').selectOption('d');
  await m.locator('.ia-cond').selectOption('up');
  await m.locator('.ia-val').fill('20');
  await m.locator('.ia-create').click();
  const body = JSON.parse((await posted).postData());
  expect(body.ind).toEqual({ name: 'STOCH', line: 'd', params: [14, 1, 3], src: 'close' });
  expect(body.value).toBe(20);
  await page.evaluate(() => setAlertsPane(true));
  await expect(page.locator('#alertList .al-main')).toHaveText('EURUSD · Stoch (14, 1, 3) · %D Crossing Up 20.00 · M15');
  assertNoPageErrors(page);
});

// CCI (TV): judul "CCI (20, hlc3)" — Source default hlc3; satu garis → dropdown kedua disembunyikan.
test('CCI: klik kanan pane CCI → dialog satu garis; spec dgn src hlc3', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => addInd('CCI'));
  await expect.poll(() => page.evaluate(() => activeInd.CCI || null)).not.toBeNull();
  const pt = await page.evaluate(() => {
    const pid = activeInd.CCI, rect = document.querySelector('#chart').getBoundingClientRect();
    let p = chart.convertToPixel({ dataIndex: chart.getDataList().length - 20, value: 0 }, { paneId: pid, absolute: true });
    if (Array.isArray(p)) p = p[0];
    return { x: rect.left + p.x, y: rect.top + p.y };
  });
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.click(pt.x, pt.y, { button: 'right' });
  const first = page.locator('.ctxmenu .ctxitem').first();
  await expect(first).toContainText(/^🔔 Add alert on CCI \(20, hlc3\) at -?\d+\.\d\d…/);
  await first.click();
  const m = page.locator('#indAlertModal.show .dmodal');
  await expect(m.locator('.ia-src option')).toHaveText(['CCI (20, hlc3)']);
  await expect(m.locator('.ia-line')).toBeHidden();

  const posted = page.waitForRequest((r) => r.url().endsWith('/api/alerts') && r.method() === 'POST');
  await m.locator('.ia-val').fill('-100');
  await m.locator('.ia-create').click();
  const body = JSON.parse((await posted).postData());
  expect(body.ind).toEqual({ name: 'CCI', line: 'cci', params: [20], src: 'hlc3' });
  expect(body.value).toBe(-100);
  assertNoPageErrors(page);
});
