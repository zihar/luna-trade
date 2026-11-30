// Create alert: dialog gaya .dmodal (bukan .alert-modal lama); buka/tutup & validasi harga.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

test('Create alert: modal .dmodal terbuka, Esc & Cancel menutup, harga tak valid ditolak', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => openAlertDialog());
  const m = page.locator('#alertModal.show .dmodal');
  await expect(m.locator('.dm-title')).toContainText('Create alert on');
  await expect(page.locator('.alert-modal')).toHaveCount(0);
  await m.locator('#amPrice').fill('');
  await m.locator('#amCreate').click();
  await expect(page.locator('#alertModal.show')).toHaveCount(1);   // harga kosong → tetap terbuka
  await m.locator('#amPrice').press('Escape');
  await expect(page.locator('#alertModal.show')).toHaveCount(0);
  await page.evaluate(() => openAlertDialog());
  await page.locator('#amCancel').click();
  await expect(page.locator('#alertModal.show')).toHaveCount(0);
  assertNoPageErrors(page);
});

// Badge ✕ di ujung kanan garis alert harus benar-benar menghapus alert. Dulu batas kliknya diukur
// dari lebar #chart (termasuk sumbu harga) → jatuh di kanan badge, klik pada ✕ tak pernah lolos.
test('Garis alert: klik badge ✕ menghapus alert', async ({ page }) => {
  await gotoApp(page);
  const pos = await page.evaluate(async () => {
    await createServerAlert(currentCandle().close);
    const a = alerts[0];
    const rect = document.querySelector('#chart').getBoundingClientRect();
    const b = chart.getSize('candle_pane', 'main');
    const px = chart.convertToPixel({ value: a.price }, { paneId: 'candle_pane' });
    return { x: rect.left + b.width - 16, y: rect.top + px.y };
  });
  await expect.poll(() => page.evaluate(() => alerts.length)).toBe(1);
  await page.mouse.move(pos.x, pos.y);
  await page.mouse.click(pos.x, pos.y);
  await expect.poll(() => page.evaluate(() => alerts.length)).toBe(0);
  assertNoPageErrors(page);
});
