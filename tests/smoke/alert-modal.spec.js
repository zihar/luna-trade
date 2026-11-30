// Create alert: dialog gaya .dmodal (bukan .alert-modal lama); buka/tutup & validasi harga.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { canvasRow } = require('../helpers/chart');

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
// Posisi badge DICARI dari piksel yang tergambar (bukan dihitung ulang dgn rumus aplikasi), supaya
// gambar & hit-area yang berselisih pasti tertangkap — lihat tests/README.md jebakan 7.
test('Garis alert: klik badge ✕ menghapus alert, klik garis di luar badge tidak', async ({ page }) => {
  await gotoApp(page);
  // Harga alert = close candle terakhir; baris piksel dipindai 5px DI ATAS garis — garis putus-
  // putusnya cuma 1px, jadi yang berubah di baris itu sesudah alert dibuat hanyalah kotak badge.
  const line = await page.evaluate(() => {
    const rect = document.querySelector('#chart').getBoundingClientRect();
    const px = chart.convertToPixel({ value: currentCandle().close }, { paneId: 'candle_pane' });
    return { left: rect.left, x0: Math.floor(rect.right) - 200, x1: Math.floor(rect.right) - 1, y: Math.round(rect.top + px.y) };
  });
  const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await frame();
  const before = await canvasRow(page, line.y - 5, line.x0, line.x1);
  await page.evaluate(() => createServerAlert(currentCandle().close));
  await expect.poll(() => page.evaluate(() => alerts.length)).toBe(1);
  await frame();
  const after = await canvasRow(page, line.y - 5, line.x0, line.x1);
  const hits = after.map((v, i) => (v !== before[i] ? line.x0 + i : null)).filter((x) => x != null);
  expect(hits.length, 'badge ✕ tak tergambar di dekat tepi kanan chart').toBeGreaterThan(8);
  const badgeX = (Math.min(...hits) + Math.max(...hits)) / 2;

  // klik di garis jauh dari badge → alert tetap ada
  const midX = Math.round((line.left + badgeX) / 2);
  await page.mouse.move(midX, line.y);
  await page.mouse.click(midX, line.y);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => alerts.length)).toBe(1);

  await page.mouse.move(badgeX, line.y);
  await page.mouse.click(badgeX, line.y);
  await expect.poll(() => page.evaluate(() => alerts.length)).toBe(0);
  assertNoPageErrors(page);
});
