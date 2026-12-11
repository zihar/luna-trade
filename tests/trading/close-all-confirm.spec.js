// Close All menutup SEMUA posisi (akun live ikut) & tak bisa dibatalkan → wajib konfirmasi, seperti
// Reset. Dulu langsung eksekusi; di ponsel tombolnya kini bersebelahan dengan Reset (#385).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

// akun Live dengan 2 posisi; spCloseAll diganti penanda agar tak memanggil server
async function stubLive(page, n) {
  await page.evaluate((n) => {
    window.__closed = 0;
    spActive = () => true;
    SP.positions = Array.from({ length: n }, (_, i) => ({ id: 'p' + i }));
    spCloseAll = () => { window.__closed++; };
  }, n);
}

test('Close All minta konfirmasi: batal = tak menutup, OK = menutup', async ({ page }) => {
  await gotoApp(page);
  await stubLive(page, 2);
  const msgs = [];
  page.once('dialog', (d) => { msgs.push(d.message()); d.dismiss(); });
  await page.evaluate(() => document.querySelector('#closeAllBtn').click());
  expect(msgs).toEqual(['Close 2 open positions?']);
  expect(await page.evaluate(() => window.__closed)).toBe(0);

  page.once('dialog', (d) => d.accept());
  await page.evaluate(() => document.querySelector('#closeAllBtn').click());
  expect(await page.evaluate(() => window.__closed)).toBe(1);
  assertNoPageErrors(page);
});

test('Close All tanpa posisi: tak ada dialog', async ({ page }) => {
  await gotoApp(page);
  await stubLive(page, 0);
  let asked = false;
  page.on('dialog', (d) => { asked = true; d.dismiss(); });
  await page.evaluate(() => document.querySelector('#closeAllBtn').click());
  await page.waitForTimeout(200);
  expect(asked).toBe(false);
  expect(await page.evaluate(() => window.__closed)).toBe(0);
});

test('Close All di replay menyebut order pending', async ({ page }) => {
  await gotoApp(page);
  const msg = await page.evaluate(() => {
    spActive = () => false;
    trades = [{ id: 1 }]; pending = { side: 'buy' };
    let m = null; const orig = window.confirm; window.confirm = (x) => { m = x; return false; };
    document.querySelector('#closeAllBtn').click(); window.confirm = orig;
    const r = { m, left: trades.length, pend: !!pending }; trades = []; pending = null; return r;
  });
  expect(msg).toEqual({ m: 'Close 1 open position and cancel the pending order?', left: 1, pend: true });
  assertNoPageErrors(page);
});
