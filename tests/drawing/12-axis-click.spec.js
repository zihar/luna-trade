// T3 — klik/gerak di sumbu harga & sumbu waktu saat menggambar diabaikan (ala TradingView).
//
// klinecharts mentah meneruskan event widget sumbu sbg event pane dgn koordinat RELATIF SUMBU →
// titik tertanam di tepi kiri/atas chart. Penawarnya di js/draw-pointer.js (guard capture #chart).
// Diuji: (1) klik di kedua sumbu tak menambah titik & tool tetap armed, lalu gambar tetap bisa
// diselesaikan di pane; (2) titik karet berhenti di posisi terakhir dalam pane.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect } = require('../helpers/chart');
const { armTool, overlays, inProgress, defaultTargets, commitTextEditor, CLICK_GAP_MS } = require('../helpers/draw');
const { TOOL_SPEC } = require('../helpers/spec');

// Titik di tengah sumbu harga & sumbu waktu (px relatif #chart), dari ukuran pane klinecharts.
async function axisPoints(page) {
  return page.evaluate(() => {
    const m = chart.getSize('candle_pane', 'main'), y = chart.getSize('candle_pane', 'yAxis'), x = chart.getSize('x_axis_pane', 'root');
    return {
      price: { x: Math.round(m.width + y.width / 2), y: Math.round(m.height * 0.45) },
      time: { x: Math.round(m.width * 0.5), y: Math.round(x.top + x.height / 2) },
    };
  });
}

async function clickAt(page, rect, p) {
  await page.mouse.move(rect.x + p.x, rect.y + p.y, { steps: 6 });
  await page.mouse.down();
  await page.mouse.up();
}

test.describe('sumbu harga/waktu saat menggambar', () => {
  for (const spec of TOOL_SPEC) {
    test(`${spec.name}: klik di sumbu diabaikan, tool tetap armed`, async ({ page }) => {
      await gotoApp(page);
      const rect = await chartRect(page);
      const ax = await axisPoints(page);
      await armTool(page, spec.name);
      const T = defaultTargets(rect, spec.clicks);
      for (let i = 0; i < T.length; i++) {
        // sebelum tiap klik sah: klik di kedua sumbu → tak boleh menanam apa pun
        for (const a of [ax.price, ax.time]) {
          await clickAt(page, rect, a);
          await page.waitForTimeout(CLICK_GAP_MS);
          expect(await page.evaluate(() => inProgressId != null), `tool tetap armed (klik ${i + 1})`).toBe(true);
          expect(await page.evaluate(() => pendingClicks.length), `klik sumbu bukan titik (klik ${i + 1})`).toBe(i);
        }
        await clickAt(page, rect, T[i]);
        if (i < T.length - 1) await page.waitForTimeout(CLICK_GAP_MS);
      }
      await page.waitForFunction(() => inProgressId == null, null, { timeout: 3000 });
      if (spec.autoEditor) await commitTextEditor(page);
      if (!spec.ephemeral) {
        const objs = (await overlays(page)).filter((o) => o.name === spec.name);
        expect(objs, 'objek terbentuk dari klik di pane saja').toHaveLength(1);
        expect(objs[0].points).toHaveLength(spec.pointsAfter);
      }
      assertNoPageErrors(page);
    });
  }

  for (const name of ['trendline', 'rayLine', 'circle', 'rect']) {
    test(`${name}: titik karet berhenti di posisi terakhir dalam pane`, async ({ page }) => {
      await gotoApp(page);
      const rect = await chartRect(page);
      const ax = await axisPoints(page);
      await armTool(page, name);
      const T = defaultTargets(rect, 2);
      await clickAt(page, rect, T[0]);
      await page.waitForTimeout(CLICK_GAP_MS);
      await page.mouse.move(rect.x + T[1].x, rect.y + T[1].y, { steps: 8 });
      const before = await inProgress(page);
      for (const a of [ax.price, ax.time]) {
        await page.mouse.move(rect.x + a.x, rect.y + a.y, { steps: 1 });   // lompat langsung: tanpa melintasi pane
        const now = await inProgress(page);
        expect(now.points, `karet tak bergerak saat kursor di sumbu`).toEqual(before.points);
      }
      assertNoPageErrors(page);
    });
  }
});
