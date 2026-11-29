// Shift = kunci sudut ke kelipatan 45° saat menggambar / menyeret ujung garis.
// Spec: docs/superpowers/specs/2026-08-07-shift-angle-lock-design.md
//
// Sudut dihitung di RUANG PIKSEL (lihat spec), jadi assertion-nya juga pixel: jarak tegak lurus
// titik yang mendarat dari sinar 45° ideal. Itu ukuran yang langsung berarti bagi mata pengguna,
// dan sejalan dgn kebijakan toleransi ≤1px suite ini — beda dgn toleransi sudut, yang di garis
// pendek longgar dan di garis panjang ketat untuk penyimpangan piksel yang sama.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { chartRect, toPixels } = require('../helpers/chart');
const { armTool, clickAt, overlays, dragPoint, CLICK_GAP_MS } = require('../helpers/draw');

const TOL_PX = 1.5;

/** Jarak tegak lurus titik p dari sinar bersudut `deg` yang berpangkal di a. */
function distFromRay(a, p, deg) {
  const r = (deg * Math.PI) / 180;
  const ux = Math.cos(r), uy = Math.sin(r);
  const vx = p.x - a.x, vy = p.y - a.y;
  return Math.abs(vx * uy - vy * ux); // |v × u|
}

/** Kelipatan 45° terdekat dari arah a→p. */
function nearest45(a, p) {
  const deg = (Math.atan2(p.y - a.y, p.x - a.x) * 180) / Math.PI;
  return Math.round(deg / 45) * 45;
}

test.describe('Shift: kunci sudut 45°', () => {
  // Empat arah kursor yang sengaja MELESET dari kelipatan 45 — tanpa penguncian, titiknya
  // mendarat persis di kursor dan assertion di bawah gagal.
  const ARAH = [
    { nama: 'hampir horizontal', dx: 260, dy: 40, want: 0 },
    { nama: 'hampir diagonal turun', dx: 220, dy: 160, want: 45 },
    { nama: 'hampir vertikal', dx: 30, dy: -200, want: -90 },
    { nama: 'hampir diagonal naik', dx: -210, dy: -150, want: -135 },
  ];

  for (const a of ARAH) {
    test(`menggambar trendline dgn Shift → ${a.nama} dikunci ke ${a.want}°`, async ({ page }) => {
      await gotoApp(page);
      const rect = await chartRect(page);
      const p1 = { x: Math.round(rect.width * 0.42), y: Math.round(rect.height * 0.5) };

      await armTool(page, 'trendline');
      await clickAt(page, rect, p1);
      await page.waitForTimeout(CLICK_GAP_MS);

      await page.keyboard.down('Shift');
      const p2 = { x: p1.x + a.dx, y: p1.y + a.dy };
      await page.mouse.move(rect.x + p2.x, rect.y + p2.y, { steps: 8 });
      await page.waitForTimeout(80);
      await clickAt(page, rect, p2);
      await page.waitForTimeout(CLICK_GAP_MS);
      await page.keyboard.up('Shift');

      await page.waitForFunction(() => inProgressId == null, null, { timeout: 5000 });
      const obj = (await overlays(page))[0];
      expect(obj, 'objek harus terbentuk').toBeTruthy();
      const px = await toPixels(page, obj.points);

      expect(nearest45(px[0], px[1]), `arah garis tak dikunci ke ${a.want}°`).toBe(a.want);
      expect(
        distFromRay(px[0], px[1], a.want),
        `titik #2 melenceng dari sinar ${a.want}° (kursor sengaja meleset ${a.dx},${a.dy})`
      ).toBeLessThanOrEqual(TOL_PX);
      assertNoPageErrors(page);
    });
  }

  test('Shift dilepas di tengah gerakan → titik kembali mengikuti kursor', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const p1 = { x: Math.round(rect.width * 0.42), y: Math.round(rect.height * 0.5) };
    const p2 = { x: p1.x + 260, y: p1.y + 40 }; // ~9°, jauh dari kelipatan 45

    await armTool(page, 'trendline');
    await clickAt(page, rect, p1);
    await page.waitForTimeout(CLICK_GAP_MS);

    await page.keyboard.down('Shift');
    await page.mouse.move(rect.x + p2.x, rect.y + p2.y, { steps: 6 });
    await page.waitForTimeout(80);
    await page.keyboard.up('Shift');
    await page.mouse.move(rect.x + p2.x, rect.y + p2.y - 1, { steps: 2 }); // gerak kecil setelah dilepas
    await page.mouse.move(rect.x + p2.x, rect.y + p2.y, { steps: 2 });
    await page.waitForTimeout(80);
    await clickAt(page, rect, p2);
    await page.waitForTimeout(CLICK_GAP_MS);

    await page.waitForFunction(() => inProgressId == null, null, { timeout: 5000 });
    const px = await toPixels(page, (await overlays(page))[0].points);
    expect(Math.abs(px[1].y - (rect.y + p2.y - rect.y)), 'titik tak kembali ke kursor setelah Shift dilepas').toBeLessThanOrEqual(TOL_PX);
    expect(Math.abs(px[1].y - p2.y), 'titik masih terkunci horizontal padahal Shift sudah dilepas').toBeLessThanOrEqual(TOL_PX);
    assertNoPageErrors(page);
  });

  test('menyeret ujung objek jadi dgn Shift → sudut terkunci (measure tak merebut)', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const p1 = { x: Math.round(rect.width * 0.4), y: Math.round(rect.height * 0.42) };
    const p2 = { x: Math.round(rect.width * 0.62), y: Math.round(rect.height * 0.62) };

    await armTool(page, 'trendline');
    await clickAt(page, rect, p1);
    await page.waitForTimeout(CLICK_GAP_MS);
    await clickAt(page, rect, p2);
    await page.waitForTimeout(CLICK_GAP_MS);
    await page.waitForFunction(() => inProgressId == null, null, { timeout: 5000 });

    const before = await toPixels(page, (await overlays(page))[0].points);
    const target = { x: before[0].x + 250, y: before[0].y + 35 }; // ~8° → harus dikunci ke 0°

    await page.keyboard.down('Shift');
    await dragPoint(page, rect, before[1], target);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(150);

    const after = await toPixels(page, (await overlays(page))[0].points);
    expect(await page.evaluate(() => measureId), 'measure merebut drag di atas objek').toBeNull();
    expect(nearest45(after[0], after[1]), 'ujung yang diseret tak dikunci ke 0°').toBe(0);
    expect(distFromRay(after[0], after[1], 0), 'ujung yang diseret melenceng dari sinar 0°').toBeLessThanOrEqual(TOL_PX);
    assertNoPageErrors(page);
  });

  test('magnet ON + Shift: sudut persis, titik #1 tetap nempel OHLC', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await page.locator('#magBtn').click();

    const p1 = { x: Math.round(rect.width * 0.42), y: Math.round(rect.height * 0.5) };
    const p2 = { x: p1.x + 240, y: p1.y + 175 }; // ~36° → dikunci ke 45°

    await armTool(page, 'trendline');
    await clickAt(page, rect, p1);
    await page.waitForTimeout(CLICK_GAP_MS);
    await page.keyboard.down('Shift');
    await page.mouse.move(rect.x + p2.x, rect.y + p2.y, { steps: 8 });
    await page.waitForTimeout(80);
    await clickAt(page, rect, p2);
    await page.waitForTimeout(CLICK_GAP_MS);
    await page.keyboard.up('Shift');
    await page.waitForFunction(() => inProgressId == null, null, { timeout: 5000 });

    const obj = (await overlays(page))[0];
    const px = await toPixels(page, obj.points);
    expect(distFromRay(px[0], px[1], 45), 'sudut tak persis 45° saat magnet ON').toBeLessThanOrEqual(TOL_PX);

    const p1OnOhlc = await page.evaluate((p) => {
      const list = chart.getDataList();
      return list.some((d) => [d.open, d.high, d.low, d.close].some((v) => Math.abs(v - p.value) < 1e-9));
    }, obj.points[0]);
    expect(p1OnOhlc, 'titik #1 harus tetap hasil magnet (nempel OHLC)').toBe(true);
    assertNoPageErrors(page);
  });

  test('regresi: Shift+drag di ruang KOSONG tetap memunculkan measure', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const from = { x: Math.round(rect.width * 0.3), y: Math.round(rect.height * 0.4) };

    await page.keyboard.down('Shift');
    await page.mouse.move(rect.x + from.x, rect.y + from.y);
    await page.mouse.down();
    await page.mouse.move(rect.x + from.x + 140, rect.y + from.y + 90, { steps: 8 });
    const idSaatDrag = await page.evaluate(() => measureId);
    await page.mouse.up();
    await page.keyboard.up('Shift');

    expect(idSaatDrag, 'Shift+drag di ruang kosong tak lagi memunculkan penggaris').not.toBeNull();
    assertNoPageErrors(page);
  });

  /** Gambar 2 klik dgn Shift ditahan saat klik ke-2; balikan piksel titik-titiknya. */
  async function drawShift(page, rect, tool, p1, p2) {
    await armTool(page, tool);
    await clickAt(page, rect, p1);
    await page.waitForTimeout(CLICK_GAP_MS);
    await page.keyboard.down('Shift');
    await page.mouse.move(rect.x + p2.x, rect.y + p2.y, { steps: 6 });
    await page.waitForTimeout(80);
    await clickAt(page, rect, p2);
    await page.waitForTimeout(CLICK_GAP_MS);
    await page.keyboard.up('Shift');
    await page.waitForFunction(() => inProgressId == null, null, { timeout: 5000 });
    return (await toPixels(page, (await overlays(page))[0].points)).filter(Boolean);
  }
  const box = (px) => {
    const xs = px.map((p) => p.x), ys = px.map((p) => p.y);
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };

  // TV: Shift pada Rectangle = rasio 1:1 (bujur sangkar). Ellipse: lihat test P3 di bawah.
  for (const tool of ['rect']) {
    test(`${tool} dgn Shift → kotak 1:1 (sisi = sumbu terpanjang kursor)`, async ({ page }) => {
      await gotoApp(page);
      const rect = await chartRect(page);
      const p1 = { x: Math.round(rect.width * 0.4), y: Math.round(rect.height * 0.35) };
      const p2 = { x: p1.x + 200, y: p1.y + 60 }; // rasio sengaja bukan 1:1
      const { w, h } = box(await drawShift(page, rect, tool, p1, p2));
      expect(Math.abs(w - h), `${tool}: lebar ${w} ≠ tinggi ${h}`).toBeLessThanOrEqual(TOL_PX);
      expect(Math.abs(w - 200), 'sisi mengikuti sumbu kursor terpanjang (± setengah bar)').toBeLessThanOrEqual(12);
      assertNoPageErrors(page);
    });
  }

  test('ellipse: Shift pada klik ke-3 → tinggi = setengah sumbu (lingkaran)', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const p1 = { x: Math.round(rect.width * 0.35), y: Math.round(rect.height * 0.5) };
    const p2 = { x: p1.x + 200, y: p1.y - 40 };   // sumbu sengaja miring
    const p3 = { x: p1.x + 130, y: p1.y - 60 };   // tinggi kursor jauh dari setengah sumbu
    await armTool(page, 'ellipse');
    await clickAt(page, rect, p1);
    await page.waitForTimeout(CLICK_GAP_MS);
    await clickAt(page, rect, p2);
    await page.waitForTimeout(CLICK_GAP_MS);
    await page.keyboard.down('Shift');
    await page.mouse.move(rect.x + p3.x, rect.y + p3.y, { steps: 6 });
    await page.waitForTimeout(80);
    await clickAt(page, rect, p3);
    await page.waitForTimeout(CLICK_GAP_MS);
    await page.keyboard.up('Shift');
    await page.waitForFunction(() => inProgressId == null, null, { timeout: 5000 });
    const px = await toPixels(page, (await overlays(page))[0].points);
    expect(px.length, '4 handle di kurva (TV)').toBe(4);
    const L = Math.hypot(px[1].x - px[0].x, px[1].y - px[0].y);
    const h = Math.abs((px[1].x - px[0].x) * (px[2].y - px[0].y) - (px[1].y - px[0].y) * (px[2].x - px[0].x)) / L;
    expect(Math.abs(h - L / 2), `tinggi ${h} ≠ setengah sumbu ${L / 2}`).toBeLessThanOrEqual(3);
    assertNoPageErrors(page);
  });

  test('circle dgn Shift → titik radius dikunci ke kelipatan 45° dari pusat', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const p1 = { x: Math.round(rect.width * 0.45), y: Math.round(rect.height * 0.5) };
    const p2 = { x: p1.x + 150, y: p1.y + 110 };   // ~36°, bukan kelipatan 45
    const px = await drawShift(page, rect, 'circle', p1, p2);
    expect(distFromRay(px[0], px[1], 45), 'radius tak di sinar 45°').toBeLessThanOrEqual(TOL_PX);
    assertNoPageErrors(page);
  });

  test('tool di luar daftar (fibonacciLine) tak terpengaruh Shift', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const p1 = { x: Math.round(rect.width * 0.4), y: Math.round(rect.height * 0.35) };
    const p2 = { x: p1.x + 200, y: p1.y + 60 };
    const px = await drawShift(page, rect, 'fibonacciLine', p1, p2);
    expect(Math.abs(px[1].y - px[0].y - 60), 'fib terkunci padahal tak boleh').toBeLessThanOrEqual(3);
    assertNoPageErrors(page);
  });
});
