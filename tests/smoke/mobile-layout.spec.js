// Layout ponsel (css/mobile.css): chart memakai lebar penuh, toolbar satu baris, dan setiap
// panel/dropdown muat di layar. Sebelum ini: header pecah 3 baris, Markets (kolom 400px)
// menggencet chart ke 0px, order panel mengambang keluar layar.

const { test, expect, devices } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const iphone = devices['iPhone 13'];   // 390×664 (viewport Playwright), touch, isMobile

async function box(page, sel) {
  return page.locator(sel).first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
  });
}

async function expectInViewport(page, sel) {
  const b = await box(page, sel);
  const vw = await page.evaluate(() => innerWidth);
  const vh = await page.evaluate(() => innerHeight);
  expect(b.w, `${sel} tampil`).toBeGreaterThan(0);
  expect(b.x, `${sel} kiri`).toBeGreaterThanOrEqual(-1);
  expect(b.right, `${sel} kanan`).toBeLessThanOrEqual(vw + 1);
  expect(b.bottom, `${sel} bawah`).toBeLessThanOrEqual(vh + 1);
}

test.describe('ponsel potret', () => {
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

  test('toolbar satu baris & chart selebar layar', async ({ page }) => {
    await gotoApp(page);
    const tb = await box(page, '.toolbar');
    expect(tb.h, 'toolbar tak wrap jadi beberapa baris').toBeLessThan(60);
    const ch = await box(page, '#chart');
    expect(ch.w, 'chart = lebar layar − rail').toBeGreaterThan(390 - 44 - 4);
    expect(ch.h).toBeGreaterThan(300);
    // tak ada gulir horizontal di level halaman
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // multi-chart disembunyikan
    await expect(page.locator('#layoutbtns')).toBeHidden();
    assertNoPageErrors(page);
  });

  test('Markets = lembar di atas chart, chart tak menyusut', async ({ page }) => {
    await gotoApp(page);
    const before = (await box(page, '#chart')).w;
    await page.locator('#toggleMarkets').click();
    await expect(page.locator('#watchlist')).toBeVisible();
    await expectInViewport(page, '#watchlist');
    expect((await box(page, '#watchlist')).w).toBeGreaterThan(300);
    expect((await box(page, '#chart')).w, 'lebar chart tak berubah').toBeCloseTo(before, 0);
  });

  test('order panel mengambang = lembar bawah di dalam layar', async ({ page }) => {
    await gotoApp(page);
    await page.locator('#toggleOrder').click();
    await expect(page.locator('#orderpanel')).toBeVisible();
    await expectInViewport(page, '#orderpanel');
    const b = await box(page, '#orderpanel');
    expect(b.x).toBeLessThanOrEqual(1);
    expect(b.w).toBeGreaterThan(385);
  });

  test('instrument picker & panel Alerts muat di layar', async ({ page }) => {
    await gotoApp(page);
    await page.locator('#ipickTrg').click();
    await expect(page.locator('#ipickPanel')).toBeVisible();
    await expectInViewport(page, '#ipickPanel');
    await page.keyboard.press('Escape');
    await page.locator('#railAlerts').click();
    await expect(page.locator('#alertsPane')).toHaveClass(/open/);
    await page.waitForTimeout(250);   // transisi slide-in .18s
    await expectInViewport(page, '#alertsPane');
    await expectInViewport(page, '#alertsClose');
  });

  test('rail kiri bisa digulir sampai tombol terakhir', async ({ page }) => {
    await gotoApp(page);
    const ov = await page.evaluate(() => getComputedStyle(document.querySelector('#rail')).overflowY);
    expect(ov).toBe('auto');
  });
});

test.describe('ponsel potret — modal Indicators', () => {
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

  test('Indicators = lembar bawah: kategori chip mendatar, daftar selebar layar, tanpa auto-fokus', async ({ page }) => {
    await gotoApp(page);
    await page.locator('#indBtn').tap();
    await expect(page.locator('#indModal')).toBeVisible();
    // .dmodal punya animasi muncul (transform): ukur setelah selesai, dan kategori+daftar dalam
    // satu frame — dulu diukur terpisah di tengah animasi → selisih ±1px, flaky di beban paralel.
    await page.locator('.ind-modal-box').evaluate((e) =>
      Promise.all(e.getAnimations({ subtree: true }).map((a) => a.finished)));
    const sheet = await box(page, '.ind-modal-box');
    expect(sheet.w, 'selebar layar').toBeGreaterThan(385);
    expect(sheet.bottom, 'menempel di bawah').toBeGreaterThan(iphone.viewport.height - 2);
    const [cats, list] = await page.evaluate(() => ['#indCats', '#indList'].map((sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { y: r.y, w: r.width, bottom: r.bottom };
    }));
    expect(list.y, 'kategori di atas daftar, bukan kolom kiri').toBeGreaterThanOrEqual(cats.bottom - 1);
    expect(list.w, 'daftar tak berbagi lebar dengan kategori').toBeGreaterThan(370);
    const row = await box(page, '#indList .ind-row');
    expect(row.h, 'target sentuh baris ≥ 44px').toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('indSearch')).fontSize),
      'input ≥16px supaya iOS tak men-zoom').toBe('16px');
    // pilih kategori lewat chip
    await page.locator('#indCats .ind-cat', { hasText: 'Oscillators' }).tap();
    await expect(page.locator('#indCats .ind-cat.on')).toHaveText('Oscillators');
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => document.activeElement && document.activeElement.id),
      'keyboard tak muncul sendiri').not.toBe('indSearch');
    assertNoPageErrors(page);
  });
});

test.describe('desktop tak berubah', () => {
  test('toolbar & kolom Markets seperti semula', async ({ page }) => {
    await gotoApp(page);
    await expect(page.locator('#layoutbtns')).toBeVisible();
    const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.app')).gridTemplateColumns);
    expect(cols.split(' ')[0]).toBe('56px');
  });
});

test.describe('ponsel potret — target sentuh', () => {
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

  test('tombol toolbar, rail & tab bawah ≥ 36px; input tak memicu zoom iOS', async ({ page }) => {
    await gotoApp(page);
    const small = await page.evaluate(() => {
      const sel = '.toolbar button, #ipickTrg, #rail .dtool, #rail .railbtn, .tp-tabs button, #bottomToggle';
      return [...document.querySelectorAll(sel)].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
      }).map((e) => { const r = e.getBoundingClientRect();
        return { el: e.id || e.className, w: Math.round(r.width), h: Math.round(r.height) }; })
        .filter((x) => Math.min(x.w, x.h) < 35.5);
    });
    expect(small, 'target sentuh < 36px').toEqual([]);
    const tb = await box(page, '.toolbar');
    expect(tb.h, 'toolbar tetap satu baris').toBeLessThan(60);
    expect(await page.locator('meta[name=viewport]').getAttribute('content'),
      'maximum-scale=1 mencegah zoom otomatis iOS saat input <16px difokus').toContain('maximum-scale=1');
    assertNoPageErrors(page);
  });
});

// Rail drawing di layar sentuh: caret ▸ hanya muncul saat hover → tanpa ini tool lain dalam grup
// (Fib Extension, Path, ...) tak terjangkau di ponsel. Tekan lama ikon grup = buka flyout.
test.describe('ponsel potret — flyout rail drawing', () => {
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });
  const touch = (cdp, type, pts) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });

  test('tekan lama ikon grup membuka flyout; pilih tool dari sana', async ({ page }) => {
    await gotoApp(page);
    const cdp = await page.context().newCDPSession(page);
    const cat = page.locator('.dt-cat[data-cat="fib"]');
    const b = await cat.boundingBox(); const p = [b.x + b.width / 2, b.y + b.height / 2];
    await touch(cdp, 'touchStart', [p]); await page.waitForTimeout(650); await touch(cdp, 'touchEnd', []);
    await page.waitForTimeout(300);
    await expect(page.locator('#dtFlyout')).toBeVisible();          // klik sintetis tak menutupnya
    await expect(cat).not.toHaveClass(/armed/);                      // dan tak meng-arm tool grup
    await expectInViewport(page, '#dtFlyout');
    const item = page.locator('#dtFlyout .dt-item', { hasText: 'Trend-Based Fib Extension' });
    expect((await item.boundingBox()).height, 'baris tool cukup tinggi untuk jari').toBeGreaterThanOrEqual(39.5);
    await item.tap();
    await expect(page.locator('#dtFlyout')).toBeHidden();
    await expect(cat).toHaveClass(/armed/);
    expect(await cat.getAttribute('data-tool')).toBe('fibExtension');
    assertNoPageErrors(page);
  });

  test('tap singkat tetap arm 1-klik; flyout panjang muat & bisa digulir', async ({ page }) => {
    await gotoApp(page);
    await page.locator('.dt-cat[data-cat="trend"]').tap();
    await expect(page.locator('.dt-cat[data-cat="trend"]')).toHaveClass(/armed/);
    await expect(page.locator('#dtFlyout')).toBeHidden();
    expect(await page.locator('.dt-caret').first().evaluate((e) => +getComputedStyle(e).opacity)).toBeGreaterThan(0.3);
    await page.setViewportSize({ width: 844, height: 390 });         // landscape: daftar Trend > tinggi layar
    await page.waitForTimeout(200);
    await page.evaluate(() => openFlyout(DRAW_GROUPS.find((g) => g.key === 'trend'),
      document.querySelector('.dt-cat[data-cat="trend"]')));
    await expectInViewport(page, '#dtFlyout');
    expect(await page.locator('#dtFlyout').evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
    assertNoPageErrors(page);
  });
});

// Panel Trades bawah di ponsel: kepala panel lipat dulu terpotong ±9px (tinggi lipat dipatok 36px,
// kepala ponsel 45px sejak target sentuh 36px), baris akun disembunyikan → Close All & Reset tak
// terjangkau, dan grid Statistics 4 kolom terpotong di potret.
for (const [name, vp] of [['potret', iphone.viewport], ['landscape', { width: 844, height: 390 }]]) {
  test.describe(`ponsel ${name} — panel Trades bawah`, () => {
    test.use({ viewport: vp, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

    test('kepala panel lipat utuh; dibuka: Close All & Reset terjangkau, Statistics muat', async ({ page }) => {
      await gotoApp(page);
      await expect(page.locator('#bottompanel')).toHaveClass(/collapsed/);
      for (const sel of ['.bottomhead', '#bottomToggle', '#tpTabs button[data-tab="positions"]']) await expectInViewport(page, sel);
      await expect(page.locator('#closeAllBtn')).toBeHidden();         // lipat: hanya tab

      await page.locator('#bottomToggle').tap();
      await expect(page.locator('#bottompanel')).not.toHaveClass(/collapsed/);
      for (const sel of ['#closeAllBtn', '#resetBtn']) {
        await page.locator(sel).scrollIntoViewIfNeeded();
        await expectInViewport(page, sel);
        expect((await box(page, sel)).h, `${sel} target sentuh`).toBeGreaterThanOrEqual(35.5);
      }
      await expect(page.locator('#acEq')).toBeVisible();

      await page.locator('#tpTabs button[data-tab="stats"]').tap();
      const over = await page.locator('#paneStats .stat').evaluateAll((els) =>
        els.map((e) => e.getBoundingClientRect()).filter((r) => r.right > innerWidth + 1).length);
      expect(over, 'kartu Statistics keluar layar kanan').toBe(0);
      assertNoPageErrors(page);
    });

    // Panel dibuka dengan tinggi tersimpan 210px dulu menelan chart di landscape (chart ±120px dari
    // layar 390px). Batasnya 45% tinggi .app; lembar Markets ikut berhenti di tepi panel.
    test('panel dibuka tak menelan chart: tinggi ≤ 45% area, chart ≥ separuh', async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('br_tradesH', '400'));
      await gotoApp(page);
      await page.locator('#bottomToggle').tap();
      await expect(page.locator('#bottompanel')).not.toHaveClass(/collapsed/);
      const app = await box(page, '.app');
      const panel = await box(page, '#bottompanel');
      expect(panel.h, 'tinggi panel Trades').toBeLessThanOrEqual(app.h * 0.45 + 1);
      expect(panel.h, 'panel tetap berguna').toBeGreaterThan(100);
      const chart = await box(page, '#chart');
      expect(chart.h, 'tinggi chart').toBeGreaterThanOrEqual(app.h * 0.5);
      await page.locator('#toggleMarkets').click();
      await expect(page.locator('#watchlist')).toBeVisible();
      expect(Math.abs((await box(page, '#watchlist')).bottom - panel.y), 'Markets berhenti di tepi panel').toBeLessThanOrEqual(2);
      assertNoPageErrors(page);
    });
  });
}

test.describe('desktop — tinggi panel Trades tak dibatasi', () => {
  test('tinggi tersimpan dipakai apa adanya', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('br_tradesH', '400'));
    await gotoApp(page);
    if (await page.locator('#bottompanel').evaluate((e) => e.classList.contains('collapsed'))) await page.locator('#bottomToggle').click();
    await expect.poll(async () => Math.round((await box(page, '#bottompanel')).h)).toBe(400);
  });
});

// Teks baca di ponsel minimal 11px (audit 2026-12-10: 23 elemen <11px). Glif ikon dikecualikan.
test.describe('ponsel potret — ukuran teks minimum', () => {
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });
  // Glif ikon (caret, chip bendera, subskrip ƒx, chevron grup) bukan teks baca → dikecualikan.
  const scanSmall = () => {
    const ICON = '.ipick-chip, .dt-caret, .ind-fx sub, .wl-chev';
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.matches(ICON)) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const cs = getComputedStyle(el), b = el.getBoundingClientRect();
      if (!b.width || !b.height || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
      if (b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) continue;
      const fs = parseFloat(cs.fontSize);
      if (fs > 0 && fs < 11) out.push(`${el.id ? '#' + el.id : el.className} ${fs}px "${el.textContent.trim().slice(0, 15)}"`);
    }
    return out;
  };

  test('tak ada teks tampak < 11px', async ({ page }) => {
    await gotoApp(page);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#priceTimer')).display !== 'none');
    expect(await page.evaluate(scanSmall)).toEqual([]);
    assertNoPageErrors(page);
  });

  // Panel yang dibuka: order, akun + statistik, Markets, News (audit 2026-12-12: label 8–10px).
  for (const [name, open, tab] of [
    ['order', '#toggleOrder'], ['trades', '#toggleTrades'], ['stats', '#toggleTrades', '[data-tab=stats]'],
    ['markets', '#toggleMarkets'], ['news', '#toggleNews'],
  ]) {
    test(`panel ${name}: tak ada teks < 11px`, async ({ page }) => {
      await gotoApp(page);
      await page.locator(open).click();
      if (tab) await page.locator(tab).click();
      await page.waitForTimeout(400); // transisi buka panel
      expect(await page.evaluate(scanSmall)).toEqual([]);
      assertNoPageErrors(page);
    });
  }
});

// Rail kiri bisa dilipat ala TV mobile: « di dasar rail → chart selebar layar; » di tepi kiri
// chart membukanya lagi; pilihan diingat lintas muat-ulang. Desktop tak punya kedua tombol.
test.describe('ponsel potret — lipat rail', () => {
  test.use({ viewport: iphone.viewport, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

  test('« melipat rail → chart selebar layar; » membuka lagi; diingat setelah reload', async ({ page }) => {
    await gotoApp(page);
    await expect(page.locator('#railExpand')).toBeHidden();
    const fold = page.locator('#railCollapse');
    await expect(fold).toBeVisible();
    await expectInViewport(page, '#railCollapse');
    const before = (await box(page, '#chart')).w;

    await fold.tap();
    await expect(page.locator('#rail')).toBeHidden();
    await expect.poll(async () => (await box(page, '#chart')).w, 'chart melebar selebar rail').toBeGreaterThan(before + 40);
    expect((await box(page, '#chart')).x, 'chart mulai di tepi kiri').toBeLessThanOrEqual(1);
    const unfold = page.locator('#railExpand');
    await expect(unfold).toBeVisible();
    const ub = await box(page, '#railExpand');
    expect(Math.min(ub.w, ub.h), 'tab » target sentuh').toBeGreaterThanOrEqual(35.5);
    expect(ub.x).toBeLessThanOrEqual(1);
    // panel lembar (Markets) ikut mulai dari tepi kiri, bukan menyisakan celah 44px
    await page.evaluate(() => document.querySelector('#toggleMarkets').click());
    await expect(page.locator('#watchlist')).toBeVisible();
    expect((await box(page, '#watchlist')).x).toBeLessThanOrEqual(1);
    await page.evaluate(() => document.querySelector('#toggleMarkets').click());

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof chart !== 'undefined' && chart.getDataList().length > 0, null, { timeout: 20000 });
    await expect(page.locator('#rail'), 'pilihan lipat diingat').toBeHidden();

    await page.locator('#railExpand').tap();
    await expect(page.locator('#rail')).toBeVisible();
    await expect(page.locator('#railExpand')).toBeHidden();
    await expect.poll(async () => (await box(page, '#chart')).w).toBeLessThan(before + 4);
    await assertNoPageErrors(page);
  });
});

test('desktop: tombol lipat rail tak tampil', async ({ page }) => {
  await gotoApp(page);
  await expect(page.locator('#railCollapse')).toBeHidden();
  await expect(page.locator('#railExpand')).toBeHidden();
  await expect(page.locator('#rail')).toBeVisible();
});
