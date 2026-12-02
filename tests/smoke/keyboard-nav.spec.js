// Panah & Space ala TradingView (js/keyboard.js).
//
// Kenapa file ini ada. Dulu ←/→ memanggil step() tanpa syarat, dan step() otomatis MASUK Bar
// Replay → sekali tekan panah, chart live berhenti. Di TV (diverifikasi langsung 2026-12-01):
// ←/→ = geser chart 1 bar; Shift+→ / Shift+↓ = step / play-pause replay dan di luar replay TIDAK
// berbuat apa-apa; tak ada hotkey untuk masuk replay. Space / Shift+Space = simbol berikut / sebelumnya
// di watchlist (TV); di DALAM replay Space = play/pause (tambahan Luna, begitu juga Shift+← = mundur).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const firstVisible = (page) => page.evaluate(() => chart.getVisibleRange().realFrom);

test('←/→ menggeser chart 1 bar tanpa masuk Bar Replay', async ({ page }) => {
  await gotoApp(page);
  const awal = await firstVisible(page);

  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => replayMode), '← tak boleh masuk replay').toBe(false);
  const kiri = await firstVisible(page);
  expect(kiri, '← = lihat 1 bar lebih lama').toBe(awal - 1);

  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  expect(await firstVisible(page), '→ = kembali 1 bar lebih baru').toBe(awal);
  expect(await page.evaluate(() => replayMode)).toBe(false);

  assertNoPageErrors(page);
});

test('Shift+→ / Shift+← / Shift+↓ di luar replay tak berbuat apa-apa', async ({ page }) => {
  await gotoApp(page);
  const T0 = await page.evaluate(() => T);
  for (const k of ['Shift+ArrowRight', 'Shift+ArrowLeft', 'Shift+ArrowDown']) {
    await page.keyboard.press(k);
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => ({ replayMode, playing })), k).toEqual({ replayMode: false, playing: false });
  }
  expect(await page.evaluate(() => T), 'cursor live tak boleh bergeser').toBe(T0);
  assertNoPageErrors(page);
});

test('di dalam replay: Shift+↓ & Space = play/pause, ← menggeser chart tanpa step', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => step(1));
  await page.waitForFunction(() => replayMode === true);
  // mundur dulu supaya Play tak langsung pause karena kehabisan bar
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.waitForTimeout(200);

  await page.keyboard.press('Shift+ArrowDown');
  expect(await page.evaluate(() => playing), 'Shift+↓ = play').toBe(true);
  await page.keyboard.press('Shift+ArrowDown');
  expect(await page.evaluate(() => playing), 'Shift+↓ lagi = pause').toBe(false);
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => playing), 'Space = play').toBe(true);
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => playing), 'Space lagi = pause').toBe(false);

  const T1 = await page.evaluate(() => T);
  const awal = await firstVisible(page);
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => T), '← di replay tak boleh step').toBe(T1);
  expect(await firstVisible(page), '← di replay tetap menggeser chart').toBe(awal - 1);

  assertNoPageErrors(page);
});

test('Space / Shift+Space di luar replay = simbol berikut / sebelumnya di watchlist (TV), berputar di ujung', async ({ page }) => {
  await gotoApp(page);
  const order = await page.evaluate(() => wlSymbolOrder());
  expect(order.length).toBeGreaterThan(2);
  const i0 = order.indexOf(await page.evaluate(() => inst));
  const at = (k) => order[((k % order.length) + order.length) % order.length];
  const p1 = i0 < 0 ? 0 : i0 + 1;   // simbol aktif tak ada di daftar → mulai dari baris pertama
  await page.keyboard.press('Space');
  await page.waitForFunction((s) => inst === s, at(p1));
  expect(await page.evaluate(() => replayMode), 'Space tak boleh masuk replay').toBe(false);
  await page.keyboard.press('Shift+Space');
  await page.waitForFunction((s) => inst === s, at(p1 - 1));
  // ujung: dari simbol terakhir, Space → simbol pertama
  await page.evaluate((s) => selectSymbol(s), order[order.length - 1]);
  await page.keyboard.press('Space');
  await page.waitForFunction((s) => inst === s, order[0]);
  assertNoPageErrors(page);
});

test('Shift+F = fullscreen on/off (TV); f biasa tetap membuka symbol search', async ({ page }) => {
  await gotoApp(page);
  // headless tak selalu mengizinkan fullscreen → catat panggilannya saja
  await page.evaluate(() => {
    window.__fs = [];
    document.documentElement.requestFullscreen = () => { window.__fs.push('req'); return Promise.resolve(); };
  });
  await page.keyboard.press('Shift+F');
  expect(await page.evaluate(() => window.__fs)).toEqual(['req']);
  expect(await page.evaluate(() => ipickOpen), 'Shift+F bukan symbol search').toBe(false);
  await page.keyboard.press('f');
  await expect.poll(() => page.evaluate(() => ipickOpen)).toBe(true);
  await expect(page.locator('#ipickQ')).toHaveValue('f');
  assertNoPageErrors(page);
});
