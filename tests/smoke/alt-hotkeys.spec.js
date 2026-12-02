// Alt-hotkey ala TV (diverifikasi 2026-12-01): ⌥R = reset chart view (Rectangle pindah ke ⌥⇧R),
// ⌥A = add alert, ⌥P tak lagi Price Line (TV: percent scale), ⌥J = Horizontal Ray langsung di kursor.
const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect } = require('../helpers/chart');

test('⌥R reset view (bukan Rectangle), ⌥⇧R meng-arm Rectangle', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  await page.mouse.move(rect.x + rect.width * 0.5, rect.y + rect.height * 0.5, { steps: 3 });
  const a = await page.evaluate(() => chart.getVisibleRange().realFrom);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  expect(await page.evaluate(() => chart.getVisibleRange().realFrom)).toBe(a - 2);

  await page.keyboard.press('Alt+R');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => inProgressId), '⌥R tak boleh meng-arm Rectangle').toBeNull();
  expect(await page.evaluate(() => chart.getVisibleRange().realFrom), '⌥R = kembali ke tampilan default').toBe(a);

  await page.keyboard.press('Shift+Alt+R');
  await page.waitForFunction(() => inProgressId != null);
  expect(await page.evaluate(() => chart.getOverlayById(inProgressId).name)).toBe('rect');
  assertNoPageErrors(page);
});

test('⌥A membuka dialog alert harga; ⌥P tak lagi meng-arm Price Line', async ({ page }) => {
  await gotoApp(page);
  const rect = await chartRect(page);
  await page.mouse.move(rect.x + rect.width * 0.5, rect.y + rect.height * 0.5, { steps: 3 });
  await page.keyboard.press('Alt+P');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => inProgressId), '⌥P bukan Price Line lagi').toBeNull();

  await page.keyboard.press('Alt+A');
  await expect(page.locator('#alertModal')).toHaveClass(/show/);
  expect(await page.evaluate(() => inProgressId), '⌥A bukan Arrow lagi').toBeNull();
  assertNoPageErrors(page);
});

test('⌥A pada trend line terpilih membuka tab Alert objek itu', async ({ page }) => {
  const { drawTool, hoverableSpot } = require('../helpers/draw');
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  const px = await hoverableSpot(page, obj, rect);
  await page.mouse.click(rect.x + px.x, rect.y + px.y);
  await page.waitForFunction((id) => selectedId === id, obj.id);
  await page.keyboard.press('Alt+A');
  await expect(page.locator('.dm-pane[data-pane="alert"]')).toBeVisible();
  await expect(page.locator('#alertModal')).not.toHaveClass(/show/);
  assertNoPageErrors(page);
});

test('⌘⌥H (Ctrl+Alt+H) menyembunyikan & menampilkan lagi semua drawing', async ({ page }) => {
  const { drawTool } = require('../helpers/draw');
  await gotoApp(page);
  const { obj } = await drawTool(page, 'trendline');
  const vis = () => page.evaluate((id) => chart.getOverlayById(id).visible, obj.id);
  expect(await vis()).toBe(true);
  await page.keyboard.press('ControlOrMeta+Alt+H');
  await expect(page.locator('#hideDrawBtn')).toHaveClass(/armed/);
  expect(await page.evaluate(() => drawsHidden)).toBe(true);
  expect(await vis()).toBe(false);
  await page.keyboard.press('ControlOrMeta+Alt+H');
  await expect(page.locator('#hideDrawBtn')).not.toHaveClass(/armed/);
  expect(await vis()).toBe(true);
  assertNoPageErrors(page);
});
