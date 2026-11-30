// Audit tata letak (tests/helpers/ui-audit.js): tiap dialog/menu harus rapi — tak ada yang terpotong,
// teks tombol tak membungkus, kontrol tak berfont bawaan browser, tak ada scroll horizontal/keluar layar.
// Lahir dari PR #272: tombol Template tanpa CSS mendorong Close keluar dialog & tak ada tes yang merah.
// Menambah dialog baru → tambahkan satu entri GLOBAL_DIALOGS (atau otomatis bila ia tool di TOOL_SPEC).

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { drawTool } = require('../helpers/draw');
const { TOOL_SPEC } = require('../helpers/spec');
const { auditLayout } = require('../helpers/ui-audit');

const fmt = (list) => list.map((f) => `${f.where}: ${f.kind} ${f.el}${f.by ? ' ⟂ ' + f.by : ''}${f.px != null ? ` (${f.px}px)` : ''}${f.lines ? ` (${f.lines} lines)` : ''}`).join('\n');

test('dialog Settings (semua tab) & menu klik kanan tiap tool drawing rapi', async ({ page }) => {
  test.setTimeout(180_000);
  await gotoApp(page);
  const found = [];
  for (const spec of TOOL_SPEC) {
    const { obj } = await drawTool(page, spec.name);
    await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 0, 0, 'style'), obj.id);
    const tabs = page.locator('.dmodal-scrim.show .dm-tab');
    const names = await tabs.allInnerTexts();
    for (let i = 0; i < names.length; i++) {
      await tabs.nth(i).click();
      for (const f of await page.evaluate(auditLayout, '.dmodal-scrim.show .dmodal')) found.push({ where: `${spec.name} › ${names[i]}`, ...f });
    }
    await page.evaluate(() => closeDrawModal());
    await page.evaluate((id) => showCtx(600, 200, objMenuItems(chart.getOverlayById(id))), obj.id);
    for (const f of await page.evaluate(auditLayout, '.ctxmenu')) found.push({ where: `${spec.name} › right-click menu`, ...f });
    await page.keyboard.press('Escape');
    await page.evaluate((id) => { try { chart.removeOverlay(id); } catch (_) {} }, obj.id);   // objek berikut tak bertumpuk
  }
  expect(found, fmt(found)).toEqual([]);
  assertNoPageErrors(page);
});

const GLOBAL_DIALOGS = [
  ['Chart settings', () => showChartSet(), '.dmodal-scrim.show .dmodal'],
  ['Indicators', () => document.querySelector('#indBtn').click(), '#indModal .dmodal'],
  ['Indicator editor', () => openIndEditor('MA'), '.dmodal-scrim.show .ind-editor'],
  ['Create alert', () => openAlertDialog(), '#alertModal.show .dmodal'],
  ['Analytics', () => openAnalyticsDashboard(30), '#anModal .dmodal'],
  ['Confirm', () => miniConfirm('Close position #1?', 'Close', () => {}, () => {}), '.pos-confirm .dmodal'],
];
for (const [name, open, sel] of GLOBAL_DIALOGS) {
  test(`dialog ${name} rapi`, async ({ page }) => {
    await gotoApp(page);
    await page.evaluate(open);
    await expect(page.locator(sel).first()).toBeVisible();
    const found = (await page.evaluate(auditLayout, sel)).map((f) => ({ where: name, ...f }));
    expect(found, fmt(found)).toEqual([]);
    assertNoPageErrors(page);
  });
}

// Penjaga audit itu sendiri: replika bug #272 (tombol tanpa CSS di footer) HARUS tertangkap — kalau
// tidak, audit diam-diam jadi tes yang selalu hijau.
test('audit menangkap replika bug #272: tombol tanpa CSS membungkus & mendorong tombol lain terpotong', async ({ page }) => {
  await gotoApp(page);
  const { obj } = await drawTool(page, 'trendline');
  await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 0, 0, 'style'), obj.id);
  await page.evaluate(() => {
    const foot = document.querySelector('.dmodal-scrim.show .dm-foot');
    const b = document.createElement('button'); b.className = 'zz-unstyled'; b.textContent = 'Template ▾';
    b.style.cssText = 'all:revert; font-size:20px; padding:12px 20px; width:110px';   // gaya bawaan browser, spt #272
    foot.prepend(b);
    for (const t of ['Lock', 'Delete']) { const x = document.createElement('button'); x.className = 'dm-ghost'; x.textContent = t; foot.insertBefore(x, foot.querySelector('.dm-ok')); }
  });
  const kinds = new Set((await page.evaluate(auditLayout, '.dmodal-scrim.show .dmodal')).map((f) => f.kind));
  expect([...kinds].sort()).toEqual(expect.arrayContaining(['clipped', 'ua-font', 'wrapped']));
});
