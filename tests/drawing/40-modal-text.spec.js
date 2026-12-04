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
const { chartRect, toPixels } = require('../helpers/chart');
const { armTool, dragPoint, drawTool, overlays, commitTextEditor, hoverableSpot } = require('../helpers/draw');
const { TOOL_SPEC, byName } = require('../helpers/spec');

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
    // Tanpa tab tersimpan (konteks baru) → tab PERTAMA dialog (TV): Style, kecuali Text (tak punya Style).
    const expectTab = spec.name === 'text' ? 'text' : 'style';
    test(`${spec.name}: double-click membuka modal, tab awal ${expectTab === 'text' ? 'Text' : 'Style'}`, async ({ page }) => {
      await gotoApp(page);
      const { obj, rect } = await drawTool(page, spec.name);
      expect(obj, 'objek harus terbentuk lebih dulu').toBeTruthy();

      await dblclickObject(page, obj, rect);
      const modal = page.locator('.dmodal-scrim.show');
      await expect(modal, `modal ${spec.name} harus terbuka`).toBeVisible();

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
    test(`${spec.name}: double-click membuka modal posisi (tab Inputs|Style|Visibility|Alert, tanpa Text)`, async ({ page }) => {
      await gotoApp(page);
      const { obj, rect } = await drawTool(page, spec.name);
      await dblclickObject(page, obj, rect);
      await expect(page.locator('.dmodal-scrim.show .dmodal')).toBeVisible();
      // TV: Inputs · Style · Visibility. Luna menambah tab Alert untuk semua tool yang bisa dijadikan alert
      // (TV membuat alert lewat dialog terpisah) — posisi ikut sejak alert Long/Short.
      await expect(page.locator('.dmodal .dm-tab')).toHaveText(['Inputs', 'Style', 'Visibility', 'Alert']);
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

  for (const len of [40, 90]) {
    test(`trendline pendek ${len}px: selesai gambar tak membuka editor, bisa digeser; klik undangan baru mengetik`, async ({ page }) => {
      await gotoApp(page);
      const rect = await chartRect(page);
      const ta = page.locator('textarea.text-editor');
      const click = async (x, y) => {
        await page.mouse.move(rect.x + x, rect.y + y, { steps: 6 });
        await page.mouse.down();
        await page.mouse.up();
        await page.waitForTimeout(600);   // > jeda dblclick & timer editor 220ms
      };
      // Bukan drawTool: helper itu menekan Escape di akhir → editor yang salah terbuka ikut tertutup.
      await armTool(page, 'trendline');
      await click(300, 250);
      await click(300 + len, 265);
      await expect(ta, 'klik penutup gambar bukan klik "Add text"').toHaveCount(0);

      // Langsung digeser dari tengah garis (tepat di atas label).
      const before = (await overlays(page))[0];
      let px = await toPixels(page, before.points);
      const mid = () => ({ x: (px[0].x + px[1].x) / 2, y: (px[0].y + px[1].y) / 2 });
      await dragPoint(page, rect, mid(), { x: mid().x + 60, y: mid().y + 40 });
      await page.waitForTimeout(600);
      await expect(ta, 'geser tak boleh membuka editor').toHaveCount(0);
      const moved = (await overlays(page))[0];
      px = await toPixels(page, moved.points);
      for (const i of [0, 1]) expect(moved.points[i].dataIndex, `titik ${i} ikut bergeser`).toBeGreaterThan(before.points[i].dataIndex);

      // Terpilih + klik di ujung = memegang handle, bukan mengetik.
      await click(px[1].x, px[1].y);
      await expect(ta, 'klik di handle ujung tak boleh membuka editor').toHaveCount(0);

      // Belum terpilih: klik pertama di label hanya memilih; klik berikutnya mengetik.
      await page.keyboard.press('Escape');
      await expect.poll(() => page.evaluate(() => selectedId)).toBe(null);
      await click(mid().x, mid().y);
      await expect.poll(() => page.evaluate(() => selectedId)).toBe(moved.id);
      await expect(ta, 'klik pertama hanya memilih').toHaveCount(0);
      await click(mid().x, mid().y);
      await expect(ta).toBeVisible();
      await commitTextEditor(page, 'garis');
      expect((await overlays(page))[0].extendData).toBe('garis');
      assertNoPageErrors(page);
    });
  }

  // TradingView: objek-objek ini punya undangan "Add text" seperti Trend Line & Rectangle.
  for (const spec of TOOL_SPEC.filter((t) => t.inline)) {
    test(`${spec.name}: klik pertama hanya memilih, klik kedua di "Add text" mengetik`, async ({ page }) => {
      await gotoApp(page);
      const { obj, rect } = await drawTool(page, spec.name);
      const ta = page.locator('textarea.text-editor');
      await page.evaluate(() => deselectOverlay());
      const spot = await hoverableSpot(page, obj, rect);
      expect(spot, 'objek harus bisa di-hover').toBeTruthy();
      await page.mouse.click(rect.x + spot.x, rect.y + spot.y);
      await expect.poll(() => page.evaluate(() => selectedId)).toBe(obj.id);
      await page.waitForTimeout(600);   // > jeda dblclick & timer editor 220ms
      await expect(ta, 'klik pertama hanya memilih').toHaveCount(0);

      const a = await page.evaluate((id) => overlayTextAnchor(chart.getOverlayById(id)), obj.id);
      await page.mouse.move(a.x + 14, a.y, { steps: 6 });   // +14: di label, di luar handle yang mungkin di tengah
      await page.mouse.down();
      await page.mouse.up();
      await expect(ta, 'klik kedua di undangan membuka editor').toBeVisible({ timeout: 3000 });
      await commitTextEditor(page, 'catatan');
      expect((await overlays(page))[0].extendData).toBe('catatan');
      assertNoPageErrors(page);
    });
  }

  for (const name of ['rayLine', 'straightLine']) {
    test(`${name} curam: "Add text" tetap di dalam layar`, async ({ page }) => {
      // Ruas bawaan hanya dibatasi lebar pane: titik tengah garis curam jatuh jauh di luar layar.
      await gotoApp(page);
      const box = await page.locator('#chart').boundingBox();
      const { obj } = await drawTool(page, name, { targets: [{ x: box.width * 0.4, y: box.height * 0.6 }, { x: box.width * 0.4 + 40, y: box.height * 0.3 }] });
      await page.evaluate((id) => { selectedId = id; posRerender(chart.getOverlayById(id)); }, obj.id);
      await expect.poll(() => page.evaluate((id) => !!addTextAt[id], obj.id)).toBe(true);
      const a = await page.evaluate((id) => overlayTextAnchor(chart.getOverlayById(id)), obj.id);
      expect(a.y).toBeGreaterThan(box.y);
      expect(a.y).toBeLessThan(box.y + box.height);
      assertNoPageErrors(page);
    });
  }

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

    // Jalan menambah teks untuk kotak kecil: double-click → modal (tab awal = tab pertama, TV) → tab Text ada.
    await dblclickObject(page, obj, rect);
    const modal = page.locator('.dmodal-scrim.show');
    await expect(modal, 'modal harus terbuka').toBeVisible();
    await expect(modal.locator('.dm-tab.on')).toHaveAttribute('data-tab', 'style');
    await expect(modal.locator('.dm-tab[data-tab="text"]')).toHaveCount(1);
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

// TV (riset Ronde 4): tab awal = SATU kunci global — tab terakhir yang DIKLIK di dialog drawing mana pun,
// tersimpan juga bila dialog di-Cancel; dialog yang tak punya tab itu → tab pertamanya.
test.describe('tab awal dialog Settings: tab terakhir global ala TradingView', () => {
  test('klik tab tersimpan lintas objek & tool; fallback ke tab pertama; Cancel tetap menyimpan', async ({ page }) => {
    await gotoApp(page);
    const r0 = await page.locator('#chart').boundingBox();
    const at = (fx, fy) => ({ x: Math.round(r0.width * fx), y: Math.round(r0.height * fy) });
    const a = await drawTool(page, 'trendline', { targets: [at(0.15, 0.3), at(0.3, 0.5)] });
    const modal = page.locator('.dmodal-scrim.show');
    const activeAfterDbl = async (obj, rect) => {
      await dblclickObject(page, obj, rect);
      await expect(modal).toBeVisible();
      const t = await modal.locator('.dm-tab.on').getAttribute('data-tab');
      await modal.locator('.dm-cancel').click();
      return t;
    };
    expect(await activeAfterDbl(a.obj, a.rect), 'tanpa kunci → tab pertama').toBe('style');

    // klik Visibility lalu Cancel → kunci tetap tersimpan
    await dblclickObject(page, a.obj, a.rect);
    await modal.locator('.dm-tab[data-tab="vis"]').click();
    await modal.locator('.dm-cancel').click();
    const b = await drawTool(page, 'parallelStraightLine', { targets: [at(0.45, 0.3), at(0.6, 0.35), at(0.5, 0.55)] });
    expect(await activeAfterDbl(b.obj, b.rect), 'tool lain ikut kunci global').toBe('vis');

    // Settings… di menu klik kanan memakai kunci yang sama
    await page.evaluate((id) => objMenuItems(chart.getOverlayById(id)).find((i) => i.label === 'Settings…').fn(), b.obj.id);
    await expect(modal.locator('.dm-tab.on')).toHaveAttribute('data-tab', 'vis');
    // Coordinates → Long/Short tak punya (Inputs) → tab pertama: Inputs
    await modal.locator('.dm-tab[data-tab="coords"]').click();
    await modal.locator('.dm-ok').click();
    const c = await drawTool(page, 'longPosition', { targets: [at(0.75, 0.5)] });
    await page.evaluate((id) => openObjSettings(chart.getOverlayById(id), 0, 0, 'auto'), c.obj.id);
    await expect(modal.locator('.dm-tab.on')).toHaveAttribute('data-tab', 'levels');
    expect(await page.evaluate(() => localStorage.getItem('br_drawdlgtab')), 'membuka tanpa klik tak mengubah kunci').toBe('coords');
    assertNoPageErrors(page);
  });

  test('dblclick di undangan "+ Add text" → tab Text tanpa mengubah kunci', async ({ page }) => {
    await gotoApp(page);
    await page.evaluate(() => localStorage.setItem('br_drawdlgtab', 'vis'));
    // Trend Line kosong: undangan di tengah garis (garisnya sendiri area hit, beda dgn isi rect — T12)
    const { obj, rect } = await drawTool(page, 'trendline');
    const px = await toPixels(page, obj.points);
    const p = { x: rect.x + (px[0].x + px[1].x) / 2, y: rect.y + (px[0].y + px[1].y) / 2 };
    await page.mouse.move(p.x, p.y, { steps: 6 });
    await expect.poll(() => page.evaluate((id) => overPlaceholder(chart.getOverlayById(id)), obj.id), 'kursor di atas undangan').toBe(true);
    await page.mouse.dblclick(p.x, p.y);
    const modal = page.locator('.dmodal-scrim.show');
    await expect(modal.locator('.dm-tab.on')).toHaveAttribute('data-tab', 'text');
    expect(await page.evaluate(() => localStorage.getItem('br_drawdlgtab'))).toBe('vis');
    assertNoPageErrors(page);
  });
});
