// Alert pada Vertical Line (js/draw-alert.js), ala TradingView — riset
// docs/tv-drawing-research-2026-11-29.md §2: operator hanya "Crossing" (dropdown nonaktif), operand
// "Vertical line", tanpa baris Trigger. Luna: kondisi `time` — server menyalakannya begitu waktu
// mencapai garis (alert_monitor.go). Anchor T2=T1+1, P1=P2 (trik garis horizontal 1-klik).
//
// Fixture candle hermetik adalah data LAMA, jadi garis yang digambar lewat kanvas selalu di masa
// lalu; jalur sukses memindahkan titiknya ke masa depan secara programatik.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, hoverableSpot } = require('../helpers/draw');

const pane = '.dm-pane[data-pane="alert"]';
const postsTo = (page, suffix) => {
  const out = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith(suffix)) out.push(r.postDataJSON()); });
  return out;
};

test('Vertical: tab Alert — Crossing (nonaktif) + operand Vertical line', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'verticalStraightLine');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await expect(page.locator('.dm-tab.on')).toHaveText('Alert');
  const opts = await page.$$eval(`${pane} .da-cond option`, (os) => os.map((o) => o.textContent));
  expect(opts).toEqual(['Crossing']);
  await expect(page.locator(`${pane} .da-cond`)).toBeDisabled();
  await expect(page.locator(`${pane} .da-operand`)).toHaveText('Vertical line');
  assertNoPageErrors(page);
});

test('Vertical di masa lalu: Create ditolak tanpa POST', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'verticalStraightLine');
  const posts = postsTo(page, '/api/alerts');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.click(`${pane} .da-create`);
  await expect(page.locator('.toast', { hasText: 'in the past' }).first()).toBeVisible();
  expect(posts.length).toBe(0);
  assertNoPageErrors(page);
});

test('Vertical di masa depan: POST cond time, t1 = waktu garis, t2 = t1+1, p1 === p2', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'verticalStraightLine');
  const ts = await page.evaluate((id) => {
    const o = chart.getOverlayById(id), t = Date.now() + 3600e3;
    chart.overrideOverlay({ id, points: [{ timestamp: t, value: o.points[0].value }] });
    return t;
  }, obj.id);
  const posts = postsTo(page, '/api/alerts');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.click(`${pane} .da-create`);
  await expect.poll(() => posts.length, { timeout: 5000 }).toBe(1);
  expect(posts[0].cond).toBe('time');
  expect(posts[0].t1).toBe(ts);
  expect(posts[0].t2).toBe(ts + 1);
  expect(posts[0].p1).toBe(posts[0].p2);
  await expect(page.locator(`${pane} .da-has`)).toContainText('Crossing');
  await expect(page.locator('#alertList .al-item').first()).toContainText('Vertical Line');
  assertNoPageErrors(page);
});

test('Vertical: menu klik kanan punya "Add alert on Vertical Line…" yang membuka tab Alert', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'verticalStraightLine');
  const px = await hoverableSpot(page, obj, rect);
  expect(px, 'objek harus bisa di-hover').not.toBeNull();
  await page.mouse.click(rect.x + px.x, rect.y + px.y, { button: 'right' });
  const first = page.locator('.ctxmenu > .ctxitem').first();
  await expect(first).toHaveText('Add alert on Vertical Line…');
  await first.click();
  await expect(page.locator('.dm-tab.on')).toHaveText('Alert');
  assertNoPageErrors(page);
});
