// Presisi posisi X objek gambar LINTAS timeframe.
//
// Kenapa file ini ada. Keluhan 2026-11-19: rectangle digambar di Monthly tepat di kiri candle
// bulan B (tak menyentuh candle mana pun), tapi di Daily/Weekly sisi kirinya mundur ke tengah
// bulan A sehingga "nempel" ke candle-candle bulan A. Trendline mengalami hal serupa.
//
// Akar masalahnya pemetaan piksel → waktu. Dulu titik pecahan dipetakan LINEAR antar waktu-BUKA
// dua bar tetangga (pusat bar k = open_k). Akibatnya separuh-KIRI slot candle B berwaktu < open_B,
// yaitu periode bulan A — padahal di layar titik itu jelas "milik" candle B. Di TF kecil waktu itu
// jatuh di tengah bulan A.
//
// Pemetaan SLOT: bar k menempati indeks [k-½, k+½) ↔ waktu [open_k, open_{k+1}). Apa yang tampak di
// bawah kursor pada TF mana pun = periode waktu yang sama di TF lain.

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');

const ms = (iso) => Date.parse(iso);
// Jangkar bar bulanan OANDA nyata (lihat tests/smoke/monthly-bars.spec.js).
const MN = [
  '2025-07-31T21:00:00Z', '2025-08-31T21:00:00Z', '2025-09-30T21:00:00Z', '2025-10-31T21:00:00Z',
  '2025-11-30T22:00:00Z', '2025-12-31T22:00:00Z', '2026-01-31T22:00:00Z', '2026-02-28T22:00:00Z',
  '2026-03-31T21:00:00Z', '2026-04-30T21:00:00Z', '2026-05-31T21:00:00Z', '2026-06-30T21:00:00Z',
].map((iso) => ({ timestamp: ms(iso) }));
// Bar harian sintetis 22:00Z tiap hari, menutupi seluruh rentang bulanan di atas.
const DAILY = [];
for (let t = ms('2025-07-31T22:00:00Z'); t < ms('2026-07-31T22:00:00Z'); t += 864e5) DAILY.push({ timestamp: t });

test('lintas TF: titik di kiri candle bulan B tetap di bulan B saat dibuka di Daily', async ({ page }) => {
  await gotoApp(page);
  // Kasus screenshot: titik sedikit di kiri pusat candle B (indeks 7 = bar Maret, buka 28 Feb 22:00Z).
  const r = await page.evaluate(
    ([mn, d]) => {
      const vt = slotTs(mn, 'MN', 6.6);
      const fiD = slotIdx(d, 'D', vt);
      return { vt, barOpenD: d[Math.round(fiD)].timestamp };
    },
    [MN, DAILY]
  );
  expect(r.vt, 'waktu titik harus sudah masuk periode bar B').toBeGreaterThanOrEqual(MN[7].timestamp);
  expect(r.vt).toBeLessThan(MN[8].timestamp);
  expect(r.barOpenD, 'di Daily titik harus jatuh di hari-hari awal bulan B, bukan bulan A').toBeGreaterThanOrEqual(
    MN[7].timestamp - 864e5
  );
  assertNoPageErrors(page);
});

test('lintas TF: pusat candle kasar = tengah periodenya di TF halus', async ({ page }) => {
  await gotoApp(page);
  const vt = await page.evaluate((mn) => slotTs(mn, 'MN', 7), MN);
  const mid = (MN[7].timestamp + MN[8].timestamp) / 2;
  expect(Math.abs(vt - mid)).toBeLessThan(1000);
  assertNoPageErrors(page);
});

test('slotTs ↔ slotIdx saling invers: in-data, bar terakhir, area future', async ({ page }) => {
  await gotoApp(page);
  const xs = [0, 0.3, 3.49, 3.5, 3.51, 7, 10.2, 11, 11.4, 11.5, 12, 14.75];
  const back = await page.evaluate(([mn, xs]) => xs.map((x) => slotIdx(mn, 'MN', slotTs(mn, 'MN', x))), [MN, xs]);
  back.forEach((b, i) => expect(b, `indeks ${xs[i]}`).toBeCloseTo(xs[i], 6));
  // Monoton: indeks lebih kanan → waktu lebih akhir.
  const ts = await page.evaluate(([mn, xs]) => xs.map((x) => slotTs(mn, 'MN', x)), [MN, xs]);
  for (let i = 1; i < ts.length; i++) expect(ts[i]).toBeGreaterThan(ts[i - 1]);
  assertNoPageErrors(page);
});

test('persist: format baru (xm) round-trip presisi; gambar lama tanpa xm tetap di posisinya', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(() => {
    const a = revealed(currentTF);
    const clear = () => { drawIds.slice().forEach((id) => chart.removeOverlay(id)); drawIds.length = 0; };
    clear();
    // Gambar LAMA (sebelum pemetaan slot): vt = waktu-buka bar → dulu tampil di pusat bar 10 & 20.
    buildDrawsFromArray([{ name: 'rect', points: [{ vt: a[10].timestamp, value: 1.1 }, { vt: a[20].timestamp, value: 1.2 }] }]);
    const legacy = chart.getOverlayById(drawIds[0]).points.map((p) => p.dataIndex);
    const saved = serializeDraws();
    clear();
    buildDrawsFromArray(saved);
    const again = chart.getOverlayById(drawIds[0]).points.map((p) => p.dataIndex);
    return { legacy, again, xm: saved[0].xm, bc: saved[0].points[0].bc, vt0: saved[0].points[0].vt, open10: a[10].timestamp };
  });
  expect(r.legacy[0]).toBeCloseTo(10, 6);
  expect(r.legacy[1]).toBeCloseTo(20, 6);
  expect(r.xm, 'serialize menandai format slot').toBe(1);
  expect(r.bc, 'pusat candle ditandai bc').toBe(1);
  expect(r.vt0, 'pusat bar 10 disimpan sbg WAKTU-BUKA bar itu').toBe(r.open10);
  expect(r.again[0]).toBeCloseTo(10, 6);
  expect(r.again[1]).toBeCloseTo(20, 6);
  assertNoPageErrors(page);
});

test('persist: titik magnet (timestamp) tetap terkunci di candle setelah reload', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(() => {
    const a = revealed(currentTF);
    drawIds.slice().forEach((id) => chart.removeOverlay(id)); drawIds.length = 0;
    const id = chart.createOverlay({ name: 'rect', points: [{ timestamp: a[5].timestamp, value: 1.1 }, { dataIndex: 12.3, value: 1.2 }] });
    drawIds.push(id);
    const saved = serializeDraws();
    drawIds.slice().forEach((i) => chart.removeOverlay(i)); drawIds.length = 0;
    buildDrawsFromArray(saved);
    const p = chart.getOverlayById(drawIds[0]).points;
    return { ts: saved[0].points[0].ts, p0: p[0].timestamp, open5: a[5].timestamp, i1: p[1].dataIndex };
  });
  expect(r.ts).toBe(1);
  expect(r.p0, 'titik magnet pulih sbg timestamp candle yg sama').toBe(r.open5);
  expect(r.i1).toBeCloseTo(12.3, 6);
  assertNoPageErrors(page);
});

// Keluhan 2026-11-20: "di H1 aku bikin di candle jam 10:00, saat ke M5 harus presisi di jam 10:00".
// Pusat candle dibawa lewat WAKTU-BUKA bar (barOpenTs), bukan tengah periodenya (slotTs → 10:30, yang
// di M5 malah jatuh di batas dua candle).
const H = 36e5;
const T0 = ms('2026-03-02T00:00:00Z');
const H1 = Array.from({ length: 48 }, (_, i) => ({ timestamp: T0 + i * H }));
const M5 = Array.from({ length: 48 * 12 }, (_, i) => ({ timestamp: T0 + i * 3e5 }));

test('lintas TF: pusat candle H1 10:00 → pusat candle M5 10:00, dan sebaliknya', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(([h1, m5]) => {
    const vt = barOpenTs(h1, 'H1', 10);
    const iM5 = barIdxAt(m5, 'M5', vt);
    // M5 10:35 (indeks 127) kembali ke candle H1 10:00.
    const back = barIdxAt(h1, 'H1', barOpenTs(m5, 'M5', 127));
    // Area future (bar 50 > bar terakhir 47): round-trip tetap bulat di indeks yang sama.
    const fut = barIdxAt(h1, 'H1', barOpenTs(h1, 'H1', 50));
    return { vt, iM5, m5Open: m5[iM5].timestamp, back, fut };
  }, [H1, M5]);
  expect(r.vt).toBe(T0 + 10 * H);
  expect(Number.isInteger(r.iM5), 'di M5 harus tepat di tengah candle (indeks bulat)').toBe(true);
  expect(r.m5Open, 'candle M5 yang dituju = 10:00').toBe(T0 + 10 * H);
  expect(r.back).toBe(10);
  expect(r.fut).toBe(50);
  assertNoPageErrors(page);
});

// Keluhan 2026-11-21: M5 10:10→10:40 dibuka di H1 (keduanya candle 10:00) lalu balik ke M5 tak boleh
// jadi 10:00→10:00. Waktu asli titik diingat (rememberCenterTs) selama candle yang tampak masih
// memuatnya; digeser ke candle lain → ingatan gugur, waktu-buka candle baru yang berlaku.
test('waktu asli titik pusat candle tak hilang saat disimpan dari TF kasar', async ({ page }) => {
  await gotoApp(page);
  const r = await page.evaluate(() => {
    const a = revealed(currentTF);
    const clear = () => { drawIds.slice().forEach((id) => chart.removeOverlay(id)); drawIds.length = 0; };
    clear();
    const inside = (k) => a[k].timestamp + Math.floor((a[k + 1].timestamp - a[k].timestamp) / 3);   // "10:10" di dalam candle k
    // Muatan dari TF halus: kedua titik jatuh DI DALAM candle 10 dan 20, bukan di waktu-bukanya.
    buildDrawsFromArray([{ name: 'rect', xm: 1, points: [{ vt: inside(10), value: 1.1, bc: 1 }, { vt: inside(20), value: 1.2, bc: 1 }] }]);
    const id = drawIds[0];
    const shown = chart.getOverlayById(id).points.map((p) => p.dataIndex);
    const saved = serializeDraws()[0].points.map((p) => p.vt);
    // Geser titik-1 ke candle 12 → ingatannya gugur, yang tersimpan waktu-buka candle 12.
    const pts = chart.getOverlayById(id).points.map((p) => ({ ...p }));
    pts[0].dataIndex = 12;
    chart.overrideOverlay({ id, points: pts });
    const moved = serializeDraws()[0].points.map((p) => p.vt);
    return { shown, saved, moved, want: [inside(10), inside(20)], open12: a[12].timestamp };
  });
  expect(r.shown, 'tampil di tengah candle yang memuat waktunya').toEqual([10, 20]);
  expect(r.saved, 'tersimpan dgn waktu ASLI, bukan waktu-buka candle').toEqual(r.want);
  expect(r.moved[0], 'digeser ke candle lain → waktu-buka candle itu').toBe(r.open12);
  expect(r.moved[1], 'titik yg tak disentuh tetap waktu aslinya').toBe(r.want[1]);
  assertNoPageErrors(page);
});

// Keluhan 2026-11-30: "drawing di Daily, pindah ke 15m, balik ke Daily/TF lain jadi berantakan; ada
// rectangle yang hilang-muncul di TF tertentu". Akar: klinecharts (OverlayStore.updatePointPosition)
// menempelkan timestamp bar TF yang sedang tampil ke tiap titik ber-dataIndex pada SETIAP render
// (applyNewData, bar baru, forming bar). Luna lalu memperlakukannya sbg titik "terkunci waktu" dan
// memakainya lintas TF → waktu asli tertimpa waktu-buka candle TF kasar. js/chart-init.js mematikan
// penempelan itu; yang dipertahankan hanya geser indeks saat history ditempel di kiri.
// Data sintetis dipasang langsung (harness hermetik menyajikan fixture M15 untuk semua granularity),
// fetchCandles distub supaya switchTF memakai jendela ini apa adanya.
async function setupTfWindows(page) {
  await page.evaluate(async () => {
    const H = 3600e3, END = Date.parse('2026-11-27T21:00:00Z');   // Jumat tutup pasar
    const open = (t) => { const d = new Date(t), wd = d.getUTCDay(), h = d.getUTCHours();
      return !(wd === 6 || (wd === 0 && h < 23) || (wd === 5 && h >= 21)); };
    const intra = (s, n) => { const o = []; for (let t = END - s; o.length < n; t -= s) if (open(t)) o.unshift(t); return o; };
    // D buka 18:00 NY (23:00Z musim dingin) Minggu–Kamis; W buka Jumat 18:00 NY — spt OANDA.
    const daily = (n) => { const o = []; for (let d = Date.parse('2026-11-26T00:00:00Z'); o.length < n; d -= 24 * H) if (new Date(d).getUTCDay() <= 4) o.unshift(d + 23 * H); return o; };
    const weekly = (n) => { const o = []; for (let t = Date.parse('2026-11-20T23:00:00Z'); o.length < n; t -= 7 * 24 * H) o.unshift(t); return o; };
    const bars = (ts) => ts.map((t) => ({ timestamp: t, open: 1.1, high: 1.102, low: 1.098, close: 1.1005, volume: 1 }));
    tfData.M15 = bars(intra(900e3, 3000)); tfData.D = bars(daily(1000)); tfData.W = bars(weekly(300));
    T = END;
    fetchCandles = async (tf) => tfData[tf];
  });
}
const cornerVts = 'serializeDraws()[0].points.filter((_, i) => i === 0 || i === 2).map((p) => p.vt)';

test('rect M15 di dalam satu candle D tak kolaps setelah render di Daily (lalu "hilang" di M15)', async ({ page }) => {
  await gotoApp(page);
  await setupTfWindows(page);
  const r = await page.evaluate(async (cornerVts) => {
    await switchTF('M15');
    drawIds.slice().forEach((id) => chart.removeOverlay(id)); drawIds.length = 0;
    const a = revealed('M15'), k = a.findIndex((b) => b.timestamp === Date.parse('2026-11-24T10:00:00Z'));
    buildDrawsFromArray([{ name: 'rect', xm: 1, points: [{ vt: a[k].timestamp, value: 1.099, bc: 1 }, { vt: a[k + 16].timestamp, value: 1.101, bc: 1 }] }]);
    expandBox(chart.getOverlayById(drawIds[0]));
    const before = eval(cornerVts);
    await switchTF('D');
    render(true);   // mode Live: render penuh/bar baru terjadi terus
    const onD = eval(cornerVts);
    await switchTF('M15');
    return { before, onD, after: eval(cornerVts) };
  }, cornerVts);
  expect(r.onD, 'di Daily waktu sudut rect tertimpa waktu-buka candle D').toEqual(r.before);
  expect(r.after, 'kembali ke M15 rect berpindah/kolaps').toEqual(r.before);
  assertNoPageErrors(page);
});

test('rect Daily lewat M15 → Weekly → Daily tak mundur ke minggu sebelumnya', async ({ page }) => {
  await gotoApp(page);
  await setupTfWindows(page);
  const r = await page.evaluate(async (cornerVts) => {
    await switchTF('D');
    drawIds.slice().forEach((id) => chart.removeOverlay(id)); drawIds.length = 0;
    const a = revealed('D'), li = a.length - 1;
    // Lebih tua dari jendela M15 (~3000 bar ≈ 6 minggu) → di M15 diparkir, di W jatuh di tengah minggu.
    buildDrawsFromArray([{ name: 'rect', xm: 1, points: [{ vt: a[li - 200].timestamp, value: 1.099, bc: 1 }, { vt: a[li - 150].timestamp, value: 1.101, bc: 1 }] }]);
    expandBox(chart.getOverlayById(drawIds[0]));
    render(true);
    const before = eval(cornerVts);
    for (const tf of ['M15', 'W', 'D']) { await switchTF(tf); render(true); }
    return { before, after: eval(cornerVts) };
  }, cornerVts);
  expect(r.after, 'titik Daily tertimpa waktu-buka candle Weekly').toEqual(r.before);
  assertNoPageErrors(page);
});

// Keluhan 2026-12-07: "vertical line jam 8.30, di TF 1H jadi di tengah antara candle 8 dan 9, tak bisa
// diklik/dipindah; di TV masuk ke candle jam 8". Akar: garis di dekat tepi live — di M15 candle 08:30
// sudah ada, di H1 candle 08:00 masih forming (di luar data) → dipetakan ke dataIndex PECAHAN li+1.5.
// Kini garis vertikal/silang selalu duduk di candle yang MEMUAT waktunya; menit aslinya diingat.
async function setupEdgeWindows(page) {
  await page.evaluate(async () => {
    const H = 3600e3, END = Date.parse('2026-11-25T08:45:00Z');
    const intra = (s, n, end) => { const o = []; for (let t = end - s; o.length < n; t -= s) o.unshift(t); return o; };
    const bars = (ts) => ts.map((t) => ({ timestamp: t, open: 1.1, high: 1.102, low: 1.098, close: 1.1005, volume: 1 }));
    // H1 berhenti di 07:00 (candle 08:00 masih forming); M15 sudah punya 08:30.
    tfData.M15 = bars(intra(900e3, 1500, END)); tfData.H1 = bars(intra(H, 800, Date.parse('2026-11-25T08:00:00Z')));
    T = END;
    fetchCandles = async (tf) => tfData[tf];
    await switchTF('M15');
    drawIds.slice().forEach((id) => chart.removeOverlay(id)); drawIds.length = 0;
  });
}
const H1_0800 = Date.parse('2026-11-25T08:00:00Z');

for (const [name, at] of [['verticalStraightLine', '08:30'], ['crossLine', '08:30'], ['verticalStraightLine', '06:45']]) {
  test(`${name} M15 ${at} → H1: di candle yang memuatnya (bukan di antara dua candle), balik M15 tetap ${at}`, async ({ page }) => {
    await gotoApp(page);
    await setupEdgeWindows(page);
    const r = await page.evaluate(async ({ name, vt }) => {
      const id = chart.createOverlay({ name, points: [{ timestamp: vt, value: 1.1 }] }); drawIds.push(id);
      await switchTF('H1');
      const a = revealed('H1'), p = chart.getOverlayById(id).points[0];
      const want = a.findIndex((b) => b.timestamp === Math.floor(vt / 3600e3) * 3600e3);
      const wantIdx = want >= 0 ? want : a.length;   // 08:00 = candle forming → indeks virtual li+1
      const onH1 = { idx: p.dataIndex, wantIdx, saved: serializeDraws()[0].points[0].vt, alert: snapTimeOf(id, 0, p) };
      await switchTF('M15');
      const q = chart.getOverlayById(id).points[0], m = revealed('M15');
      return { onH1, backTs: q.timestamp != null ? q.timestamp : m[q.dataIndex] && m[q.dataIndex].timestamp };
    }, { name, vt: Date.parse(`2026-11-25T${at}:00Z`) });
    const vt = Date.parse(`2026-11-25T${at}:00Z`);
    expect(r.onH1.idx, 'H1: harus indeks bulat candle yang memuat waktunya').toBe(r.onH1.wantIdx);
    expect(r.onH1.saved, 'simpan di H1 tak boleh membuang menitnya').toBe(vt);
    expect(r.onH1.alert, 'anchor alert tetap waktu asli').toBe(vt);
    expect(r.backTs, 'kembali ke M15 di candle aslinya').toBe(vt);
    assertNoPageErrors(page);
  });
}

test('verticalStraightLine tersimpan 08:30 dibuka langsung di H1 → candle 08:00 (forming), indeks bulat', async ({ page }) => {
  await gotoApp(page);
  await setupEdgeWindows(page);
  const r = await page.evaluate(async () => {
    await switchTF('H1');
    const vt = Date.parse('2026-11-25T08:30:00Z');
    buildDrawsFromArray([{ name: 'verticalStraightLine', points: [{ vt, value: 1.1 }] }]);
    const p = chart.getOverlayById(drawIds[0]).points[0];
    return { idx: p.dataIndex, li: revealed('H1').length - 1, saved: serializeDraws()[0].points[0].vt, vt };
  });
  expect(r.idx).toBe(r.li + 1);
  expect(r.saved).toBe(r.vt);
  expect(H1_0800).toBeLessThan(r.vt);
  assertNoPageErrors(page);
});

// Lanjutan PR #362: Long/Short Position (BAR_ANCHOR juga) mengalami hal yang sama — entry M15 08:30
// dibuka di H1 jatuh di dataIndex li+1.5 (antara candle 08:00 & 09:00), sisi kanan ikut pecahan.
// Urutan 6 titik posisi = expandPosition (js/draw-position-tool.js): Kiri, Kanan, Kanan, Kiri, Kiri, Kanan.
for (const name of ['longPosition', 'shortPosition']) {
  test(`${name} M15 entry 08:30 → H1: entry & sisi kanan di candle yang memuatnya, balik M15 utuh`, async ({ page }) => {
    await gotoApp(page);
    await setupEdgeWindows(page);
    const r = await page.evaluate(async (name) => {
      const L = Date.parse('2026-11-25T08:30:00Z'), R = L + 15 * 900e3;   // 12:15 (area future)
      const side = [L, R, R, L, L, R], val = [1.1, 1.103, 1.098, 1.103, 1.098, 1.1];
      buildDrawsFromArray([{ name, points: side.map((vt, i) => ({ vt, value: val[i] })) }]);
      const id = drawIds[drawIds.length - 1];
      const before = serializeDraws()[0].points.map((p) => p.vt);
      await switchTF('H1');
      const li = revealed('H1').length - 1;
      const idx = chart.getOverlayById(id).points.map((p) => p.dataIndex);
      const saved = serializeDraws()[0].points.map((p) => p.vt);
      const alert = snapTimeOf(id, 0, chart.getOverlayById(id).points[0]);
      await switchTF('M15');
      return { before, li, idx, saved, alert, back: serializeDraws()[0].points.map((p) => p.vt), L };
    }, name);
    // H1 terakhir 07:00 (li) → 08:00 = li+1, 12:00 = li+5
    const k = (s) => (s === 'L' ? r.li + 1 : r.li + 5);
    expect(r.idx, 'H1: semua titik di indeks bulat candle yang memuat waktunya').toEqual(['L', 'R', 'R', 'L', 'L', 'R'].map(k));
    expect(r.saved, 'simpan di H1 tak boleh membuang menitnya').toEqual(r.before);
    expect(r.alert, 'anchor alert = waktu entry asli').toBe(r.L);
    expect(r.back, 'kembali ke M15 posisi utuh').toEqual(r.before);
    assertNoPageErrors(page);
  });
}

test('longPosition in-data M15 06:45 → H1: entry di candle 06:00 (yang memuatnya), bukan 07:00 (terdekat)', async ({ page }) => {
  await gotoApp(page);
  await setupEdgeWindows(page);
  const r = await page.evaluate(async () => {
    const L = Date.parse('2026-11-25T06:45:00Z'), R = Date.parse('2026-11-25T08:15:00Z');
    const side = [L, R, R, L, L, R], val = [1.1, 1.103, 1.098, 1.103, 1.098, 1.1];
    buildDrawsFromArray([{ name: 'longPosition', points: side.map((vt, i) => ({ vt, value: val[i] })) }]);
    await switchTF('H1');
    const a = revealed('H1'), p = chart.getOverlayById(drawIds[drawIds.length - 1]).points;
    return { e: p[0].dataIndex, want: a.findIndex((b) => b.timestamp === Date.parse('2026-11-25T06:00:00Z')), r: p[1].dataIndex, li: a.length - 1 };
  });
  expect(r.e).toBe(r.want);
  expect(r.r, '08:15 = candle forming 08:00').toBe(r.li + 1);
  assertNoPageErrors(page);
});

// Keluhan 2026-12-07: trendline H1 hari Senin dibuka di Daily jatuh 2 bar di KANAN candle hari itu
// (bentuknya garis tegak di area future). Akar: candle D hari ini = bar BERJALAN (forming), tak masuk
// revealed() → waktu Senin diekstrapolasi linear dari bar tutup Jumat (open Kamis 22:00Z) melintasi
// weekend → li+2/li+3, padahal klinecharts menaruh bar berjalan (open Minggu 22:00Z) di li+1.
async function setupWeekendDaily(page) {
  await page.evaluate(async () => {
    const H = 3600e3, D = 864e5;
    const bars = (ts) => ts.map((t) => ({ timestamp: t, open: 1.1, high: 1.102, low: 1.098, close: 1.1005, volume: 1 }));
    // D: open 22:00Z Minggu–Kamis, terakhir Kamis 2026-12-03 (bar Jumat). Senin 12-07 = bar berjalan.
    const d = []; for (let t = Date.parse('2026-06-01T22:00:00Z'); t <= Date.parse('2026-12-03T22:00:00Z'); t += D) {
      const dow = new Date(t).getUTCDay(); if (dow !== 5 && dow !== 6) d.push(t); }
    // H1: tiap jam kecuali Jumat 22:00Z – Minggu 22:00Z, s/d Senin 2026-12-07 14:00Z.
    const h = []; for (let t = Date.parse('2026-11-20T00:00:00Z'); t <= Date.parse('2026-12-07T14:00:00Z'); t += H) {
      const x = new Date(t), dow = x.getUTCDay(), hr = x.getUTCHours();
      if ((dow === 5 && hr >= 22) || dow === 6 || (dow === 0 && hr < 22)) continue; h.push(t); }
    tfData.D = bars(d); tfData.H1 = bars(h);
    T = Date.parse('2026-12-07T15:00:00Z');
    fetchCandles = async (tf) => tfData[tf];
    await switchTF('H1');
    drawIds.slice().forEach((id) => chart.removeOverlay(id)); drawIds.length = 0;
    // bar berjalan D (open Minggu 22:00Z), dipasang seperti pushFormingCandle
    window.__pushFormingD = () => { formingBar = { timestamp: Date.parse('2026-12-06T22:00:00Z'), open: 1.1, high: 1.103, low: 1.097, close: 1.1, volume: 0 }; chart.updateData(formingBar); };
  });
}
const FORMING_D = Date.parse('2026-12-06T22:00:00Z');
const MON_PTS = ['2026-12-07T03:00:00Z', '2026-12-07T11:00:00Z'].map(ms);

test('trendline H1 Senin → Daily: bar berjalan muncul sesudah ganti TF → titik pindah ke candle hari itu, waktu utuh', async ({ page }) => {
  await gotoApp(page);
  await setupWeekendDaily(page);
  const r = await page.evaluate(async (vts) => {
    const h = revealed('H1'), [i1, i2] = vts.map((vt) => h.findIndex((b) => b.timestamp === vt));
    const id = chart.createOverlay({ name: 'trendline', points: [{ dataIndex: i1, value: 1.102 }, { dataIndex: i2, value: 1.1 }] }); drawIds.push(id);
    const before = serializeDraws()[0].points.map((p) => p.vt);
    await switchTF('D');
    remapDrawTail(window.__pushFormingD);   // seed D tiba async SESUDAH switchTF (fetchFormingSeed → pushFormingCandle)
    const li = revealed('D').length - 1, idx = chart.getOverlayById(id).points.map((p) => p.dataIndex);
    const onD = serializeDraws()[0].points.map((p) => p.vt), dl = chart.getDataList();
    // keluar Live (bar berjalan dibuang dari chart, spt stopLive) → waktu tetap utuh, tak jadi Sabtu
    remapDrawTail(() => { clearFormingBar(); lastLen = -1; render(true); });
    const afterStop = serializeDraws()[0].points.map((p) => p.vt);
    await switchTF('H1');
    return { before, li, idx, onD, tailTs: dl[dl.length - 1].timestamp, afterStop, back: serializeDraws()[0].points.map((p) => p.vt) };
  }, MON_PTS);
  expect(r.before).toEqual(MON_PTS);
  expect(r.tailTs).toBe(FORMING_D);
  expect(r.idx, 'Daily: kedua titik di candle hari Senin (bar berjalan, li+1)').toEqual([r.li + 1, r.li + 1]);
  expect(r.onD, 'simpan di Daily tak boleh menggeser jamnya').toEqual(MON_PTS);
  expect(r.afterStop).toEqual(MON_PTS);
  expect(r.back, 'kembali ke H1 di candle aslinya').toEqual(MON_PTS);
  assertNoPageErrors(page);
});

test('trendline tersimpan (Senin) dibuka di Daily yang sudah punya bar berjalan: langsung di candle hari itu', async ({ page }) => {
  await gotoApp(page);
  await setupWeekendDaily(page);
  const r = await page.evaluate(async (vts) => {
    await switchTF('D');
    window.__pushFormingD();
    buildDrawsFromArray([{ name: 'trendline', xm: 1, points: vts.map((vt, i) => ({ vt, value: 1.1 + i * 0.002, bc: 1 })) }]);
    return { li: revealed('D').length - 1, idx: chart.getOverlayById(drawIds[0]).points.map((p) => p.dataIndex), saved: serializeDraws()[0].points.map((p) => p.vt) };
  }, MON_PTS);
  expect(r.idx).toEqual([r.li + 1, r.li + 1]);
  expect(r.saved).toEqual(MON_PTS);
  assertNoPageErrors(page);
});

// Audit 2026-12-07 (kelanjutan bar berjalan di atas): jumlah bar di chart berubah tanpa ganti TF —
// Replay mundur/maju, atau banyak bar tutup masuk sekaligus (tab tidur lewat weekend). Indeks di
// kanan bar terakhir = ekstrapolasi LINEAR yang menghitung jam weekend sebagai bar; begitu bar nyata
// masuk, dataIndex yang sama berarti waktu lain. Kini render() memetakan ulang titik lewat waktunya.
const iso = (t) => new Date(t).toISOString();
test('Replay mundur: simpan selagi replay tak menulis waktu ekstrapolasi (Senin → Sabtu), balik ke candle asli', async ({ page }) => {
  await gotoApp(page);
  await setupWeekendDaily(page);
  const r = await page.evaluate(async (vts) => {
    const h = revealed('H1'), [i1, i2] = [Date.parse('2026-12-04T10:00:00Z'), vts[0]].map((vt) => h.findIndex((b) => b.timestamp === vt));
    const id = chart.createOverlay({ name: 'trendline', points: [{ dataIndex: i1, value: 1.1 }, { dataIndex: i2, value: 1.101 }] }); drawIds.push(id);
    const before = serializeDraws()[0].points.map((p) => p.vt);
    replayMode = true; live = false; T = Date.parse('2026-12-02T12:00:00Z'); lastLen = -1; render(true);
    const inReplay = serializeDraws()[0].points.map((p) => p.vt);
    T = Date.parse('2026-12-07T15:00:00Z'); render();
    const back = chart.getOverlayById(id).points.map((p) => p.dataIndex);
    return { before, inReplay, back, want: [i1, i2] };
  }, MON_PTS);
  expect(r.inReplay.map(iso)).toEqual(r.before.map(iso));
  expect(r.back, 'replay sampai ujung → kembali di candle aslinya').toEqual(r.want);
  assertNoPageErrors(page);
});

test('Replay maju melewati weekend: titik future Senin 03:00 tetap Senin 03:00', async ({ page }) => {
  await gotoApp(page);
  await setupWeekendDaily(page);
  const r = await page.evaluate(async (vts) => {
    replayMode = true; live = false; T = Date.parse('2026-12-04T12:00:00Z'); lastLen = -1; render(true);
    const li = revealed('H1').length - 1, fi = barOpenTsToIdx(vts[0]);
    const id = chart.createOverlay({ name: 'trendline', points: [{ dataIndex: li, value: 1.1 }, { dataIndex: fi, value: 1.101 }] }); drawIds.push(id);
    const before = serializeDraws()[0].points.map((p) => p.vt);
    for (let t = T + 3600e3; t <= Date.parse('2026-12-07T15:00:00Z'); t += 3600e3) { T = t; render(); }   // Play per bar
    const b = revealed('H1'), p = chart.getOverlayById(id).points[1];
    return { before, after: serializeDraws()[0].points.map((p) => p.vt), barAt: b[p.dataIndex] && b[p.dataIndex].timestamp };
  }, MON_PTS);
  expect(r.after.map(iso)).toEqual(r.before.map(iso));
  expect(iso(r.barAt), 'titik duduk di candle Senin 03:00').toBe(iso(MON_PTS[0]));
  assertNoPageErrors(page);
});

test('Live: tab tidur lewat weekend lalu banyak bar masuk sekaligus → titik future tak bergeser', async ({ page }) => {
  await gotoApp(page);
  await setupWeekendDaily(page);
  const r = await page.evaluate(async (vts) => {
    const full = tfData.H1.slice(), cut = full.findIndex((b) => b.timestamp === Date.parse('2026-12-04T21:00:00Z'));
    tfData.H1 = full.slice(0, cut + 1); T = Date.parse('2026-12-04T22:00:00Z'); lastLen = -1; render(true);
    const li = revealed('H1').length - 1;
    const id = chart.createOverlay({ name: 'trendline', points: [{ dataIndex: li - 5, value: 1.1 }, { dataIndex: barOpenTsToIdx(vts[1]), value: 1.101 }] }); drawIds.push(id);
    const before = serializeDraws()[0].points.map((p) => p.vt);
    tfData.H1 = full; T = Date.parse('2026-12-07T15:00:00Z'); render();   // liveRefresh: bar tutup baru di-append
    const b = revealed('H1'), p = chart.getOverlayById(id).points[1];
    return { before, after: serializeDraws()[0].points.map((p) => p.vt), barAt: b[p.dataIndex].timestamp };
  }, MON_PTS);
  expect(r.after.map(iso)).toEqual(r.before.map(iso));
  expect(r.barAt).toBe(MON_PTS[1]);
  assertNoPageErrors(page);
});
