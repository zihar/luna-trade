// Alert pada Long/Short Position (js/draw-alert.js), ala TradingView — riset Ronde 4:
// kondisi tetap "Hits entry, stop, or target level", Trigger "Once only" tetap; tiap level memicu
// sekali, alert berhenti setelah stop/target kena. Luna: tiga baris server pos_entry/pos_tp/pos_sl
// ber-drawId sama (server mematikan saudaranya saat target/stop kena — store_position_alerts_test.go).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, hoverableSpot } = require('../helpers/draw');

const pane = '.dm-pane[data-pane="alert"]';
const postsTo = (page, suffix) => {
  const out = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith(suffix)) out.push(r.postDataJSON()); });
  return out;
};

test('Long: tab Alert — kondisi & trigger tetap (nonaktif), operand Long position', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'longPosition');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await expect(page.locator('.dm-tab.on')).toHaveText('Alert');
  await expect(page.locator(`${pane} .da-cond`)).toBeDisabled();
  await expect(page.locator(`${pane} .da-cond option`)).toHaveText(['Hits entry, stop, or target level']);
  await expect(page.locator(`${pane} .da-operand`)).toHaveText('Long position');
  await expect(page.locator(`${pane} .da-trig`)).toBeDisabled();
  await expect(page.locator(`${pane} .da-trig option`)).toHaveText(['Once only']);
  assertNoPageErrors(page);
});

test('Long: Create → tiga alert (entry, target, stop) di harga levelnya; geser ikut tersinkron', async ({ page }) => {
  const { state } = await gotoApp(page);
  const { obj } = await drawTool(page, 'longPosition');
  const lv = await page.evaluate((id) => { const p = chart.getOverlayById(id).points; return { entry: p[0].value, tp: p[1].value, sl: p[2].value }; }, obj.id);
  const posts = postsTo(page, '/api/alerts');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.click(`${pane} .da-create`);
  await expect.poll(() => posts.length, { timeout: 8000 }).toBe(3);
  const by = Object.fromEntries(posts.map((p) => [p.cond, p]));
  expect(Object.keys(by).sort()).toEqual(['pos_entry', 'pos_sl', 'pos_tp']);
  expect(by.pos_entry.p1).toBeCloseTo(lv.entry, 9);
  expect(by.pos_tp.p1).toBeCloseTo(lv.tp, 9);
  expect(by.pos_sl.p1).toBeCloseTo(lv.sl, 9);
  for (const p of posts) {
    expect(p.p2).toBe(p.p1);
    expect(p.t2).toBe(p.t1 + 1);
    expect(p.drawId).toBe(by.pos_entry.drawId);
  }
  await expect(page.locator(`${pane} .da-has`)).toContainText('Hits entry, stop, or target level');

  // Target digeser (programatik, lewat jalur simpan biasa) → anchor alert target ikut
  const newTp = lv.tp + (lv.tp - lv.entry);
  const anchors = postsTo(page, '/api/alerts/anchors');
  await page.evaluate(({ id, v }) => {
    const pts = chart.getOverlayById(id).points.map((p) => Object.assign({}, p));
    pts[1].value = v; pts[3].value = v;
    chart.overrideOverlay({ id, points: pts }); saveDraws();
  }, { id: obj.id, v: newTp });
  await expect.poll(() => anchors.length, { timeout: 5000 }).toBe(1);
  const tpRow = state.alerts.find((a) => a.cond === 'pos_tp');
  expect(anchors[0].id).toBe(tpRow.id);
  expect(anchors[0].p1).toBeCloseTo(newTp, 9);
  assertNoPageErrors(page);
});

test('Alert posisi triggered → popup "price hits target at …"', async ({ page }) => {
  const { state } = await gotoApp(page);
  const { obj } = await drawTool(page, 'longPosition');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.click(`${pane} .da-create`);
  await expect.poll(() => state.alerts.length, { timeout: 8000 }).toBe(3);
  const tp = state.alerts.find((a) => a.cond === 'pos_tp');
  tp.triggeredAt = Date.now(); tp.active = false;
  await page.evaluate(() => alertPoll());
  await expect(page.locator('#alertPopStack .alert-pop', { hasText: 'Long Position: price hits target at' }).first()).toBeVisible();
  assertNoPageErrors(page);
});

// TV: "... price hits {{position.level}} at {{position.price}}. Qty: 9. PnL: {{position.pnl}}" (riset Ronde 4).
// Luna: Qty & P&L dari setelan Inputs objek (posCalc) — sama dengan angka di pill chart.
test('Alert posisi triggered → pesan memuat Qty & PnL level itu (target +, stop −, entry $0.00)', async ({ page }) => {
  const { state } = await gotoApp(page);
  const { obj } = await drawTool(page, 'longPosition');
  const exp = await page.evaluate((id) => {
    const o = chart.getOverlayById(id), c = posCalc(o), s = posSettings(o);
    return { qty: c.qtyLots.toFixed(s.qtyPrec) + ' ' + (s.lot === 1 ? 'units' : 'lot'), tp: posUsd(c.pnlTp), sl: posUsd(c.pnlSl) };
  }, obj.id);
  expect(exp.tp.startsWith('+')).toBe(true);
  expect(exp.sl.startsWith('-')).toBe(true);
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.click(`${pane} .da-create`);
  await expect.poll(() => state.alerts.length, { timeout: 8000 }).toBe(3);
  // popup alert menumpuk, terbaru di atas → periksa kartu teratas tiap level
  for (const [cond, lvl, pnl] of [['pos_entry', 'entry', '$0.00'], ['pos_tp', 'target', exp.tp], ['pos_sl', 'stop', exp.sl]]) {
    const a = state.alerts.find((x) => x.cond === cond);
    a.triggeredAt = Date.now(); a.active = false;
    await page.evaluate(() => alertPoll());
    await expect(page.locator('#alertPopStack .alert-pop').first().locator('.apop-msg')).toContainText(`price hits ${lvl} at`);
    await expect(page.locator('#alertPopStack .alert-pop').first().locator('.apop-msg')).toContainText(`. Qty: ${exp.qty}. PnL: ${pnl}`);
  }
  assertNoPageErrors(page);
});

test('Alert posisi triggered tanpa objeknya di chart → pesan tanpa Qty/PnL, tanpa error', async ({ page }) => {
  const { state } = await gotoApp(page);
  const { obj } = await drawTool(page, 'longPosition');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.click(`${pane} .da-create`);
  await expect.poll(() => state.alerts.length, { timeout: 8000 }).toBe(3);
  await page.keyboard.press('Escape');
  const tp = state.alerts.find((a) => a.cond === 'pos_tp');
  tp.triggeredAt = Date.now(); tp.active = false;
  await page.evaluate((id) => { const i = drawIds.indexOf(id); if (i >= 0) drawIds.splice(i, 1); }, obj.id);
  await page.evaluate(() => alertPoll());
  const t = page.locator('#alertPopStack .alert-pop', { hasText: 'price hits target at' }).first();
  await expect(t).toBeVisible();
  await expect(t).not.toContainText('Qty');
  assertNoPageErrors(page);
});

for (const [tool, label] of [['longPosition', 'Add alert on long position…'], ['shortPosition', 'Add alert on short position…']]) {
  test(`${tool}: menu klik kanan diawali "${label}" yang membuka tab Alert`, async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, tool);
    const px = await hoverableSpot(page, obj, rect);
    expect(px, 'objek harus bisa di-hover').not.toBeNull();
    await page.mouse.click(rect.x + px.x, rect.y + px.y, { button: 'right' });
    const first = page.locator('.ctxmenu > .ctxitem').first();
    await expect(first).toHaveText(label);
    await first.click();
    await expect(page.locator('.dm-tab.on')).toHaveText('Alert');
    assertNoPageErrors(page);
  });
}
