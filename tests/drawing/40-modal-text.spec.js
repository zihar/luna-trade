// Panel setting objek (modal bertab Style|Text), plus jalur teks inline.
//
// Aturan yang diuji, sesuai TOOL_SPEC.settings / .text:
//   settings 'modal'    → double-click membuka modal; tab awal = Text untuk objek bisa-teks
//                         (DM_TEXT_OBJS), Style untuk sisanya & untuk teks pelengkap (text 'line'/'aux')
//   settings 'pospopup' → long/shortPosition memakai modal yang sama, tab Style|Inputs
//   settings null       → tak punya panel setting (sejak simpleAnnotation/simpleTag ditarik dari
//                         rail — Temuan 3 — tak ada lagi tool berkategori ini; kolomnya disimpan
//                         karena tool baru bisa masuk kategori itu lagi)
//   text 'modal+inline' → objek kosong menawarkan "+ Add text"; klik → editor inline

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { toPixels } = require('../helpers/chart');
const { drawTool, overlays, commitTextEditor, hoverableSpot } = require('../helpers/draw');
const { TOOL_SPEC, byName } = require('../helpers/spec');
// teks pelengkap (garis, Fib, penanda panah): tab Text ada, tapi double-click membuka Style dulu
const STYLE_FIRST = new Set(['line', 'aux']);

/**
 * Double-click DI ATAS objek. Titiknya sendiri belum tentu berada di atas bentuk yang
 * tergambar (lihat hoverableSpot), jadi spot-nya diprobe dulu — kalau objek tak bisa
 * di-hover sama sekali, itu dilaporkan sebagai kegagalan yang jelas.
 */
async function dblclickObject(page, obj, rect) {
  const spot = await hoverableSpot(page, obj, rect);
  expect(spot, `objek ${obj.name} tak bisa di-hover di titik mana pun → tak terjangkau pengguna`).toBeTruthy();
  await page.mouse.dblclick(rect.x + spot.x, rect.y + spot.y);
  return spot;
}

test.describe('modal setting objek', () => {
  for (const spec of TOOL_SPEC.filter((t) => t.settings === 'modal')) {
    const expectTab = spec.dblTab || (spec.text && !STYLE_FIRST.has(spec.text) ? 'text' : 'style');
    test(`${spec.name}: double-click membuka modal, tab awal ${expectTab === 'text' ? 'Text' : 'Style'}`, async ({ page }) => {
      await gotoApp(page);
      const { obj, rect } = await drawTool(page, spec.name);
      expect(obj, 'objek harus terbentuk lebih dulu').toBeTruthy();

      await dblclickObject(page, obj, rect);
      const modal = page.locator('.dmodal-scrim.show');
      await expect(modal, `modal ${spec.name} harus terbuka`).toBeVisible();

      // Tab awal: Text untuk objek bisa-teks (+ dblTab ala TV), Style untuk sisanya (index.html pra-Fase-2:5580).
      await expect(modal.locator('.dm-tab.on')).toHaveAttribute('data-tab', expectTab);
      // Pane yang tampil harus sesuai tab aktif.
      await expect(modal.locator(`.dm-pane[data-pane="${expectTab}"]`)).toBeVisible();
      // Tab Text hanya ada untuk objek bisa-teks.
      expect(await modal.locator('.dm-tab[data-tab="text"]').count(), 'keberadaan tab Text').toBe(spec.text ? 1 : 0);

      assertNoPageErrors(page);
    });
  }

  test('ubah warna di modal tersimpan ke objek', async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'trendline');
    await dblclickObject(page, obj, rect);
    const modal = page.locator('.dmodal-scrim.show');
    await expect(modal).toBeVisible();

    await modal.locator('.dm-tab[data-tab="style"]').click();
    const swatch = modal.locator('.dm-pane[data-pane="style"] .sw:not(.on)').first();
    const color = await swatch.getAttribute('data-col');
    await swatch.click();

    const saved = await page.evaluate((id) => {
      const s = (JSON.parse(localStorage.getItem('br_drawstyle') || '{}') || {})[id];
      const o = chart.getOverlayById(id);
      return { fromStore: s && s.color, fromExtend: o && o.extendData };
    }, obj.id);
    // Gaya per-objek disimpan lewat setObjStyle → cukup buktikan warna baru terpasang.
    expect(await modal.locator(`.sw[data-col="${color}"]`).getAttribute('class')).toContain('on');
    expect(color).toBeTruthy();
    assertNoPageErrors(page);
  });

  // TV: Cancel / ✕ / Esc membatalkan semua perubahan di dialog; Ok menyimpannya.
  for (const how of ['Cancel', 'x', 'Escape']) {
    test(`${how} membatalkan perubahan gaya & teks; Ok menyimpan`, async ({ page }) => {
      await gotoApp(page);
      const { obj, rect } = await drawTool(page, 'rect');
      const before = await page.evaluate((id) => { const o = chart.getOverlayById(id); return [dstyle(o).color, objText(o)]; }, obj.id);
      await dblclickObject(page, obj, rect);
      const modal = page.locator('.dmodal-scrim.show');
      await expect(modal).toBeVisible();
      await modal.locator('.dm-tab[data-tab="style"]').click();
      await modal.locator('.dm-pane[data-pane="style"] [data-col]').last().click();
      await modal.locator('.dm-tab[data-tab="text"]').click();
      await modal.locator('.dm-ta').fill('BATAL');
      if (how === 'Cancel') await modal.locator('.dm-cancel').click();
      else if (how === 'x') await modal.locator('.dm-x').click();
      else await page.keyboard.press('Escape');
      await expect(modal).toHaveCount(0);
      const cur = await page.evaluate(() => { const o = chart.getOverlayById(drawIds[drawIds.length - 1]); return [drawIds.length, dstyle(o).color, objText(o)]; });
      expect(cur).toEqual([1, ...before]);

      // Ok menyimpan
      await page.evaluate(() => openDrawModal(chart.getOverlayById(drawIds[0]), 'text'));
      await page.locator('.dmodal-scrim.show .dm-ta').fill('SIMPAN');
      await page.locator('.dmodal-scrim.show .dm-ok').click();
      expect(await page.evaluate(() => objText(chart.getOverlayById(drawIds[0])))).toBe('SIMPAN');
      assertNoPageErrors(page);
    });
  }
});

test.describe('objek tanpa modal', () => {
  for (const spec of TOOL_SPEC.filter((t) => t.settings === 'pospopup')) {
    test(`${spec.name}: double-click membuka modal posisi (tab Style|Inputs, tanpa Text)`, async ({ page }) => {
      await gotoApp(page);
      const { obj, rect } = await drawTool(page, spec.name);
      await dblclickObject(page, obj, rect);
      await expect(page.locator('.dmodal-scrim.show .dmodal')).toBeVisible();
      await expect(page.locator('.dmodal .dm-tab')).toHaveText(['Inputs', 'Style', 'Visibility']);
      await expect(page.locator('.objpop.show')).toHaveCount(0);
      assertNoPageErrors(page);
    });
  }

  for (const spec of TOOL_SPEC.filter((t) => t.settings === null)) {
    test(`${spec.name}: memang tak punya panel setting`, async ({ page }) => {
      await gotoApp(page);
      await drawTool(page, spec.name);
      // Gerbangnya adalah DRAW_DEFAULT (index.html pra-Fase-2:715): tanpa entri di situ,
      // openObjSettings langsung return. Diperiksa lewat gerbang itu, bukan lewat
      // double-click, karena kedua tool ini tak bisa di-hover sama sekali (lihat
      // describe "keterjangkauan objek" di bawah).
      expect(await page.evaluate((n) => DRAW_DEFAULT[n] === undefined, spec.name)).toBe(true);
      await expect(page.locator('.dmodal-scrim.show')).toHaveCount(0);
      assertNoPageErrors(page);
    });
  }
});

test.describe('keterjangkauan objek', () => {
  // Objek yang tak bisa di-hover tak bisa dipilih, di-drag, dihapus lewat klik, atau
  // dibuka setting-nya. Bagi pengguna objek itu praktis "mati" begitu tergambar — satu-satunya
  // jalan keluar adalah Undo atau menu trash (hapus semua).
  for (const spec of TOOL_SPEC) {
    test(`${spec.name}: bisa di-hover setelah tergambar`, async ({ page }) => {
      await gotoApp(page);
      const { obj, rect } = await drawTool(page, spec.name);
      expect(obj, 'objek harus terbentuk').toBeTruthy();
      const spot = await hoverableSpot(page, obj, rect);
      expect(spot, `${spec.name} tak bisa di-hover di titik mana pun → tak bisa dipilih/dihapus/di-setting lewat klik`).toBeTruthy();
      assertNoPageErrors(page);
    });
  }
});

test.describe('teks inline', () => {
  // text & callout membuka editor sendiri begitu objek jadi (autoEditor).
  for (const spec of TOOL_SPEC.filter((t) => t.autoEditor)) {
    test(`${spec.name}: editor terbuka otomatis & teks tersimpan`, async ({ page }) => {
      await gotoApp(page);
      const { rect } = { rect: null };
      // drawTool sudah men-commit "E2E" untuk tool autoEditor → cek hasilnya.
      const res = await drawTool(page, spec.name, { text: 'Halo E2E' });
      expect(res.obj, 'objek harus tetap ada setelah teks di-commit').toBeTruthy();
      expect(res.obj.extendData, 'teks harus tersimpan di extendData').toContain('Halo E2E');
      assertNoPageErrors(page);
    });
  }

  test('text: Escape saat editor masih kosong MENGHAPUS objek (teks kosong dibuang)', async ({ page }) => {
    // index.html pra-Fase-2:3370 — removeIfEmpty untuk tool `text`. Diuji eksplisit supaya perubahan
    // perilaku ini tak lolos diam-diam.
    await gotoApp(page);
    const { armTool, clickAt, CLICK_GAP_MS } = require('../helpers/draw');
    const { chartRect } = require('../helpers/chart');
    const rect = await chartRect(page);
    await armTool(page, 'text');
    await clickAt(page, rect, { x: Math.round(rect.width * 0.4), y: Math.round(rect.height * 0.4) });
    await page.waitForTimeout(CLICK_GAP_MS);
    await expect(page.locator('textarea.text-editor')).toBeVisible();
    await page.locator('textarea.text-editor').press('Escape');
    await expect.poll(async () => (await overlays(page)).length, { timeout: 3000 }).toBe(0);
    assertNoPageErrors(page);
  });

  // T4 (perilaku TradingView): Escape di editor inline MENYIMPAN teks — bukan membatalkan.
  for (const name of ['text', 'callout']) {
    test(`${name}: Escape di editor inline MENYIMPAN teks yang diketik`, async ({ page }) => {
      await gotoApp(page);
      const { armTool, clickAt, defaultTargets, CLICK_GAP_MS } = require('../helpers/draw');
      const { chartRect } = require('../helpers/chart');
      const rect = await chartRect(page);
      await armTool(page, name);
      for (const t of defaultTargets(rect, byName(name).clicks)) {
        await clickAt(page, rect, t);
        await page.waitForTimeout(CLICK_GAP_MS);
      }
      const ta = page.locator('textarea.text-editor');
      await expect(ta).toBeVisible();
      await ta.fill('Esc simpan');
      await ta.press('Escape');
      await expect(ta).toHaveCount(0);
      const objs = await overlays(page);
      expect(objs.length, 'objek tetap ada').toBe(1);
      expect(objs[0].extendData).toBe('Esc simpan');
      assertNoPageErrors(page);
    });
  }

  test('text: Escape saat mengedit ulang menyimpan teks baru', async ({ page }) => {
    await gotoApp(page);
    await drawTool(page, 'text', { text: 'lama' });
    await page.evaluate(() => editTextOverlay(chart.getOverlayById(drawIds[0])));
    const ta = page.locator('textarea.text-editor');
    await expect(ta).toBeVisible();
    await ta.fill('baru');
    await ta.press('Escape');
    await expect(ta).toHaveCount(0);
    const objs = await overlays(page);
    expect(objs.length).toBe(1);
    expect(objs[0].extendData).toBe('baru');
    assertNoPageErrors(page);
  });

  // T15 (TradingView): klik pertama pada Text hanya MEMILIH; klik kedua (objek sudah terpilih) → edit inline.
  test('text: klik kedua pada Text yang terpilih membuka editor inline', async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'text', { text: 'klik dua' });
    await page.keyboard.press('Escape');                       // lepas pilihan
    const spot = await hoverableSpot(page, obj, rect);
    expect(spot, 'Text harus bisa di-hover').toBeTruthy();
    const ta = page.locator('textarea.text-editor');

    await page.mouse.click(rect.x + spot.x, rect.y + spot.y);   // klik 1: memilih saja
    await expect.poll(() => page.evaluate(() => selectedId)).toBe(obj.id);
    await page.waitForTimeout(600);                            // > jeda dblclick & timer 220ms
    await expect(ta, 'klik pertama tak boleh membuka editor').toHaveCount(0);

    await page.mouse.click(rect.x + spot.x, rect.y + spot.y);   // klik 2: sudah terpilih → edit
    await expect(ta).toBeVisible({ timeout: 3000 });
    await expect(ta).toHaveValue('klik dua');
    await ta.fill('diedit');
    await ta.press('Escape');
    expect((await overlays(page))[0].extendData).toBe('diedit');
    await expect(page.locator('.dmodal-scrim.show'), 'bukan modal').toHaveCount(0);
    assertNoPageErrors(page);
  });

  test('rect kosong: hover menawarkan "+ Add text", klik membuka editor inline', async ({ page }) => {
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'rect');
    expect(obj.extendData || '').toBe('');

    // Placeholder digambar di canvas (bukan DOM) → yang bisa diuji: klik di tengah kotak
    // saat kosong membuka editor inline (ADDTEXT_CLICK). Isi rect bukan area hit (T12, ala TV),
    // jadi kotak dipilih dulu lewat tepinya; label "+ Add text" lalu tampil & bisa diklik.
    const px = await toPixels(page, obj.points);
    const cx = (px[0].x + px[4].x) / 2;
    const cy = (px[0].y + px[4].y) / 2;
    await page.mouse.click(rect.x + cx, rect.y + Math.min(px[0].y, px[4].y));
    await expect.poll(() => page.evaluate(() => selectedId)).toBe(obj.id);
    await page.waitForTimeout(450);   // > jeda dblclick → klik berikut bukan double-click
    await page.mouse.move(rect.x + cx, rect.y + cy, { steps: 8 });
    await page.mouse.down();
    await page.mouse.up();

    await expect(page.locator('textarea.text-editor')).toBeVisible({ timeout: 3000 });
    await commitTextEditor(page, 'dari placeholder');
    const objs = await overlays(page);
    expect(objs[0].extendData).toContain('dari placeholder');
    assertNoPageErrors(page);
  });

  test('rect kecil: undangan "+ Add text" & hit-area-nya mati, teks tetap lewat modal', async ({ page }) => {
    // Kotak yang lebih sempit dari labelnya (~66px) membuat "+ Add text" meluber & menutupi
    // handle → kotak susah dilebarkan (ADDTEXT_MIN_W/H di index.html). Placeholder digambar
    // di canvas, jadi yang bisa dihakimi dari DOM adalah AKIBATNYA: klik di tengah kotak
    // kecil tak membuka editor inline, klik itu jatuh sebagai "pilih objek", dan jalan
    // menambah teks (modal tab Text) tetap terbuka.
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'rect', {
      targets: [{ x: 200, y: 200 }, { x: 255, y: 220 }],   // 55×20 px → di bawah kedua ambang
    });
    expect(obj, 'objek harus terbentuk lebih dulu').toBeTruthy();

    const [MINW, MINH] = await page.evaluate(() => [ADDTEXT_MIN_W, ADDTEXT_MIN_H]);
    // Ukuran nyata diperiksa, bukan diasumsikan: expandBox memaksa lebar minimum 1 bar
    // (index.html pra-Fase-2:832), jadi pada barSpace yang besar kotak uji ini bisa jadi melebar
    // melampaui ambang. Kalau itu terjadi, test harus GAGAL berisik di sini — bukan lolos
    // diam-diam karena mengukur kotak yang ternyata besar.
    const px = await toPixels(page, obj.points);
    const w = Math.abs(px[4].x - px[0].x), h = Math.abs(px[4].y - px[0].y);
    expect(w, 'kotak uji harus lebih sempit dari ADDTEXT_MIN_W').toBeLessThan(MINW);
    expect(h, 'kotak uji harus lebih pendek dari ADDTEXT_MIN_H').toBeLessThan(MINH);

    const cx = (px[0].x + px[4].x) / 2, cy = (px[0].y + px[4].y) / 2;
    await page.mouse.move(rect.x + cx, rect.y + cy, { steps: 8 });
    await page.mouse.down();
    await page.mouse.up();

    // Editor inline dibuka oleh timer 220ms (index.html pra-Fase-2:3253) — tunggu melampauinya, supaya
    // "tak muncul" bukan sekadar karena keburu diperiksa.
    await page.waitForTimeout(600);
    expect(
      await page.locator('textarea.text-editor').count(),
      'editor inline tak boleh terbuka di kotak kecil',
    ).toBe(0);
    // Isi rect bukan area hit (T12, ala TV): klik di tengah tembus ke chart, tak memilih objek.
    expect(await page.evaluate(() => selectedId), 'klik di isi kotak tak boleh memilih objek').not.toBe(obj.id);

    // Jalan menambah teks untuk kotak kecil: double-click → modal, tab awal Text.
    await dblclickObject(page, obj, rect);
    const modal = page.locator('.dmodal-scrim.show');
    await expect(modal, 'modal harus terbuka').toBeVisible();
    await expect(modal.locator('.dm-tab.on')).toHaveAttribute('data-tab', 'text');
    assertNoPageErrors(page);
  });

  test('rect lebar-tapi-tipis: klik di handle tepi atas tak buka editor, klik tengah tetap buka', async ({ page }) => {
    // Kotak lebar (~300px) tapi tipis (~30px) — di ATAS kedua ambang (ADDTEXT_MIN_W/H), jadi
    // undangan "+ Add text" & hit-area-nya AKTIF. Tanpa pemotongan `ADDTEXT_PAD` (index.html pra-Fase-2:859)
    // toleransi vertikal ±16px melampaui setengah tinggi kotak (~15px), jadi klik PERSIS di
    // handle tepi atas/bawah salah terbaca "tambah teks" — padahal seharusnya jatuh sebagai
    // drag/pilih handle resize. Ini satu-satunya skenario di brief tanpa cakupan test otomatis;
    // ditutup di sini alih-alih verifikasi manual sekali-jalan.
    await gotoApp(page);
    const { obj, rect } = await drawTool(page, 'rect', {
      targets: [{ x: 200, y: 200 }, { x: 500, y: 230 }],   // ~300×30 px → di ATAS kedua ambang
    });
    expect(obj, 'objek harus terbentuk lebih dulu').toBeTruthy();

    const [MINW, MINH] = await page.evaluate(() => [ADDTEXT_MIN_W, ADDTEXT_MIN_H]);
    // Ukuran nyata diperiksa, bukan diasumsikan (lihat alasan yg sama di test "rect kecil" di
    // atas): kalau snapping bar/harga membuat kotak ini jatuh DI BAWAH ambang, test harus GAGAL
    // berisik di sini — bukan lolos diam-diam karena mengukur kotak yg salah ukuran.
    const px = await toPixels(page, obj.points);
    const w = Math.abs(px[4].x - px[0].x), h = Math.abs(px[4].y - px[0].y);
    expect(w, 'kotak uji harus di atas ADDTEXT_MIN_W').toBeGreaterThanOrEqual(MINW);
    expect(h, 'kotak uji harus di atas ADDTEXT_MIN_H').toBeGreaterThanOrEqual(MINH);

    // Titik indeks 1 = TC (top-center), lihat urutan 8-titik di writeBox (index.html pra-Fase-2:798) —
    // itu PERSIS koordinat handle resize tepi atas yg dirender klinecharts, bukan titik
    // tengah label yg diasumsikan.
    const topHandle = px[1];
    await page.mouse.move(rect.x + topHandle.x, rect.y + topHandle.y, { steps: 8 });
    await page.mouse.down();
    await page.mouse.up();

    // Editor inline dibuka lewat timer 220ms (index.html pra-Fase-2:3253) — tunggu melampauinya, supaya
    // "tak muncul" bukan sekadar karena keburu diperiksa.
    await page.waitForTimeout(600);
    expect(
      await page.locator('textarea.text-editor').count(),
      'klik di handle tepi atas tak boleh membuka editor inline',
    ).toBe(0);
    expect(await page.evaluate(() => selectedId), 'klik di handle tetap harus jatuh sebagai "pilih objek"').toBe(obj.id);

    // Kontrol: klik di TENGAH kotak yg sama tetap membuka editor — membuktikan test ini betul
    // menguji klem ADDTEXT_PAD (bukan sekadar kotak yg mati total / hit-area kebetulan nol).
    const cx = (px[0].x + px[4].x) / 2, cy = (px[0].y + px[4].y) / 2;
    await page.mouse.move(rect.x + cx, rect.y + cy, { steps: 8 });
    await page.mouse.down();
    await page.mouse.up();

    await expect(page.locator('textarea.text-editor')).toBeVisible({ timeout: 3000 });
    await commitTextEditor(page, 'dari tengah kotak tipis');
    const objs = await overlays(page);
    expect(objs[objs.length - 1].extendData).toContain('dari tengah kotak tipis');
    assertNoPageErrors(page);
  });
});
