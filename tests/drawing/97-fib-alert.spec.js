// Alert pada Fib Retracement & Trend-Based Fib Extension (js/draw-alert.js), ala TradingView —
// riset docs/tv-drawing-research-2026-11-29.md §2.
//
// TV: operator garis (Crossing/Up/Down) memilih SATU level; operator channel (Entering/Exiting)
// memilih Upper bound & Lower bound. Dropdown = level AKTIF saja, urut harga menurun; default 50% /
// 0.5 (channel: atas 50%, bawah 61.8%). Luna memetakan level ke bentuk alert yang sudah ada: garis
// horizontal (p1===p2) dan zona (pOff), jadi server tak berubah.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool, hoverableSpot } = require('../helpers/draw');

const FIBS = [
  { name: 'fib3', title: 'Fib Retracement', fmt: /^\d+\.\d{3}% \(/ },
  { name: 'fibExtension', title: 'Trend-Based Fib Extension', fmt: /^-?\d+(\.\d+)? \(/ },
];
const pane = '.dm-pane[data-pane="alert"]';
const postsTo = (page, suffix) => {
  const out = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith(suffix)) out.push(r.postDataJSON()); });
  return out;
};

for (const f of FIBS) {
  test(`${f.name}: tab Alert — operator TV, level aktif urut harga menurun, default 0.5`, async ({ page }) => {
    await gotoApp(page);
    const { obj } = await drawTool(page, f.name);
    await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
    await expect(page.locator('.dm-tab.on')).toHaveText('Alert');
    const conds = await page.$$eval(`${pane} .da-cond option`, (os) => os.map((o) => o.textContent));
    expect(conds).toEqual(['Crossing', 'Crossing up', 'Crossing down', 'Entering channel', 'Exiting channel']);

    const exp = await page.evaluate((id) => {
      const o = chart.getOverlayById(id);
      return fibLevelsOf(o).filter((l) => l.on !== false).map((l) => ({ lv: l.value, p: fibPriceAt(o, l.value) }))
        .sort((a, b) => b.p - a.p).map((r) => String(r.lv));
    }, obj.id);
    const opts = await page.$$eval(`${pane} .da-lv option`, (os) => os.map((o) => ({ v: o.value, t: o.textContent })));
    expect(opts.map((o) => o.v)).toEqual(exp);
    for (const o of opts) expect(o.t).toMatch(f.fmt);
    expect(await page.inputValue(`${pane} .da-lv`)).toBe('0.5');
    // baris channel tersembunyi sampai operator channel dipilih
    await expect(page.locator(`${pane} .da-fib-ch`).first()).toBeHidden();
    await page.selectOption(`${pane} .da-cond`, 'enter');
    await expect(page.locator(`${pane} .da-fib-line`)).toBeHidden();
    await expect(page.locator(`${pane} .da-fib-ch`).first()).toBeVisible();
    assertNoPageErrors(page);
  });
}

test('fib3: level ditarik dari titik & arah yang sama dengan gambarnya (0/1 di ujung, 0.5 di tengah)', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'fib3');
  const r = await page.evaluate((id) => {
    const o = chart.getOverlayById(id), vs = o.points.map((p) => p.value);
    const hi = Math.max(...vs), lo = Math.min(...vs);
    const p0 = fibPriceAt(o, 0), p1 = fibPriceAt(o, 1), mid = fibPriceAt(o, 0.5);
    setObjStyle(id, { fibReverse: true });
    return { hi, lo, p0, p1, mid, p0rev: fibPriceAt(o, 0) };
  }, obj.id);
  expect([r.hi, r.lo]).toContain(r.p0);
  expect([r.hi, r.lo]).toContain(r.p1);
  expect(r.p0).not.toBe(r.p1);
  expect(r.mid).toBeCloseTo((r.hi + r.lo) / 2, 9);
  expect(r.p0rev, 'Reverse menukar ujung 0%').toBe(r.p1);
  assertNoPageErrors(page);
});

test('fib3 Crossing up: POST garis horizontal di harga level terpilih', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'fib3');
  const posts = postsTo(page, '/api/alerts');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.selectOption(`${pane} .da-cond`, 'up');
  await page.selectOption(`${pane} .da-lv`, '0.618');
  await page.click(`${pane} .da-create`);
  await expect.poll(() => posts.length, { timeout: 5000 }).toBe(1);
  const want = await page.evaluate((id) => fibPriceAt(chart.getOverlayById(id), 0.618), obj.id);
  expect(posts[0].cond).toBe('up');
  expect(posts[0].p1).toBe(want);
  expect(posts[0].p2).toBe(want);
  expect(posts[0].t1).not.toBe(posts[0].t2);
  expect(posts[0].pOff || 0).toBe(0);
  await expect(page.locator(`${pane} .da-has`)).toContainText('Crossing up');
  assertNoPageErrors(page);
});

test('fibExtension Entering channel: POST zona antara Upper & Lower bound', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'fibExtension');
  const posts = postsTo(page, '/api/alerts');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.selectOption(`${pane} .da-cond`, 'enter');
  await page.selectOption(`${pane} .da-up`, '1');
  await page.selectOption(`${pane} .da-lo`, '0.618');
  await page.click(`${pane} .da-create`);
  await expect.poll(() => posts.length, { timeout: 5000 }).toBe(1);
  const [a, b] = await page.evaluate((id) => { const o = chart.getOverlayById(id); return [fibPriceAt(o, 1), fibPriceAt(o, 0.618)]; }, obj.id);
  expect(posts[0].cond).toBe('enter');
  expect(posts[0].p1).toBeCloseTo(Math.min(a, b), 9);
  expect(posts[0].pOff).toBeCloseTo(Math.abs(a - b), 9);
  await expect(page.locator(`${pane} .da-has`)).toContainText('Entering channel');
  assertNoPageErrors(page);
});

test('channel dgn batas atas = bawah ditolak tanpa POST', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'fib3');
  const posts = postsTo(page, '/api/alerts');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 300, 300, 'alert'), obj.id);
  await page.selectOption(`${pane} .da-cond`, 'exit');
  await page.selectOption(`${pane} .da-up`, '0.5');
  await page.selectOption(`${pane} .da-lo`, '0.5');
  await page.click(`${pane} .da-create`);
  await page.waitForTimeout(600);
  expect(posts.length).toBe(0);
  assertNoPageErrors(page);
});

test('Fib digeser → anchor alert ikut level yang sama; template & Apply default tak membuang pilihan level', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'fib3');
  const anchors = postsTo(page, '/api/alerts/anchors');
  await page.evaluate((id) => { setObjStyle(id, { fibAlert: { lv: 0.618 } }); return createLineAlert(id, 'cross'); }, obj.id);
  await expect.poll(() => page.evaluate(() => alerts.length), { timeout: 5000 }).toBe(1);

  const want = await page.evaluate((id) => {
    const o = chart.getOverlayById(id), d = (Math.max(...o.points.map((p) => p.value)) - Math.min(...o.points.map((p) => p.value))) / 3;
    chart.overrideOverlay({ id, points: o.points.map((p) => Object.assign({}, p, { value: p.value + d })) });
    saveDraws();
    return fibPriceAt(chart.getOverlayById(id), 0.618);
  }, obj.id);
  await expect.poll(() => anchors.length, { timeout: 5000 }).toBeGreaterThan(0);
  expect(anchors[anchors.length - 1].p1).toBeCloseTo(want, 9);

  const kept = await page.evaluate((id) => {
    const o = chart.getOverlayById(id), data = drawTplDataOf(o);
    drawTplApply(id, { style: { color: '#ff0000' } });
    const afterTpl = objStyle[id].fibAlert;
    drawTplApplyDefault(id);
    return { inTpl: 'fibAlert' in data.style, afterTpl, afterDef: objStyle[id].fibAlert };
  }, obj.id);
  expect(kept.inTpl, 'template tak membawa pilihan level alert').toBe(false);
  expect(kept.afterTpl).toEqual({ lv: 0.618 });
  expect(kept.afterDef).toEqual({ lv: 0.618 });
  assertNoPageErrors(page);
});

for (const f of FIBS) {
  test(`${f.name}: menu klik kanan punya "Add alert on ${f.title}…" yang membuka tab Alert`, async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, f.name);
    const px = await hoverableSpot(page, obj, rect);
    expect(px, 'objek harus bisa di-hover').not.toBeNull();
    await page.mouse.click(rect.x + px.x, rect.y + px.y, { button: 'right' });
    const first = page.locator('.ctxmenu > .ctxitem').first();
    await expect(first).toHaveText(`Add alert on ${f.title}…`);
    await first.click();
    await expect(page.locator('.dm-tab.on')).toHaveText('Alert');
    assertNoPageErrors(page);
  });
}
