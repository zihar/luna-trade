// T11 — kursor hover ala TradingView: di atas objek gambar yang sudah jadi = pointer; di atas
// handle sisi/sudut kotak = kursor resize sesuai arah; lepas dari objek = crosshair lagi; selama
// tool armed tetap crosshair (js/draw-hover-cursor.js).
//
// Kursor dibaca dari computed style elemen TEPAT di bawah pointer (elementFromPoint) — itulah
// yang ditampilkan browser, apa pun elemen yang memegang style-nya.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { toPixels } = require('../helpers/chart');
const { drawTool, armTool, hoverableSpot } = require('../helpers/draw');

const cursorAt = (page, rect, p) => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [rect.x + p.x, rect.y + p.y]);

test('hover badan garis = pointer; lepas = crosshair; tool armed = crosshair', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'trendline');
  const px = await toPixels(page, obj.points);
  const mid = { x: (px[0].x + px[1].x) / 2, y: (px[0].y + px[1].y) / 2 };
  const empty = { x: 40, y: rect.height * 0.9 };

  await page.mouse.move(rect.x + empty.x, rect.y + empty.y, { steps: 4 });
  expect(await cursorAt(page, rect, empty)).toBe('crosshair');

  await page.mouse.move(rect.x + mid.x, rect.y + mid.y, { steps: 6 });
  await expect.poll(() => page.evaluate(() => hoverId)).toBe(obj.id);
  expect(await cursorAt(page, rect, mid), 'hover objek jadi → pointer').toBe('pointer');

  await page.mouse.move(rect.x + empty.x, rect.y + empty.y, { steps: 6 });
  expect(await cursorAt(page, rect, empty), 'lepas hover → crosshair lagi').toBe('crosshair');

  await armTool(page, 'rect');
  await page.mouse.move(rect.x + mid.x, rect.y + mid.y, { steps: 6 });
  expect(await cursorAt(page, rect, mid), 'tool armed → tetap crosshair walau di atas objek').toBe('crosshair');
  assertNoPageErrors(page);
});

test('handle kotak: sisi = ns/ew-resize, sudut = diagonal', async ({ page }) => {
  await gotoApp(page);
  const { obj, rect } = await drawTool(page, 'rect');
  expect(obj.points).toHaveLength(8);
  const px = await toPixels(page, obj.points);
  // PILIH objek dulu supaya handle selalu tergambar. Hover saja tak cukup sejak isi rect bukan
  // area hit (T12): perjalanan kursor antar-handle melintasi isi kotak → hover lepas di tengah jalan.
  const spot = await hoverableSpot(page, obj, rect);
  expect(spot).not.toBeNull();
  await page.mouse.click(rect.x + spot.x, rect.y + spot.y);
  await expect.poll(() => page.evaluate(() => selectedId)).toBe(obj.id);
  const expectAt = async (i, want) => {
    await page.mouse.move(rect.x + px[i].x, rect.y + px[i].y, { steps: 4 });
    await expect.poll(() => page.evaluate(() => {
      const h = chart.getChartStore().getOverlayStore().getHoverInstanceInfo();
      return h && h.figureType === 1 ? h.figureIndex : -1;
    })).toBe(i);
    expect(await cursorAt(page, rect, px[i]), `handle #${i}`).toBe(want);
  };
  // urutan writeBox: TL,TC,TR,RC,BR,BC,BL,LC. drawTool menggambar dari kiri-bawah ke kanan-atas,
  // jadi sudut dibaca dari posisi pixel sebenarnya, bukan dari indeks.
  const cx = (px[0].x + px[4].x) / 2, cy = (px[0].y + px[4].y) / 2;
  const diag = (i) => ((px[i].x - cx > 0) === (px[i].y - cy > 0) ? 'nwse-resize' : 'nesw-resize');
  await expectAt(1, 'ns-resize');
  await expectAt(3, 'ew-resize');
  await expectAt(0, diag(0));
  await expectAt(2, diag(2));
  assertNoPageErrors(page);
});
