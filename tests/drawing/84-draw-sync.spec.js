// Sync drawings ke server — memuat, fallback, dan adopsi localStorage.
// Spec: docs/superpowers/specs/2026-08-08-sync-drawings-server-design.md

const { test, expect } = require('@playwright/test');
const { gotoApp, assertNoPageErrors } = require('../helpers/app');
const { overlays } = require('../helpers/draw');

/** Satu objek tersimpan, dalam format serializeDraws (vt = wall-clock ms). */
function seedObject(ts) {
  return [{ name: 'trendline', points: [{ vt: ts - 3600000, value: 1.1 }, { vt: ts, value: 1.12 }], lock: 0, extendData: null, style: null }];
}

test.describe('draw-sync: memuat', () => {
  test('gambar dimuat DARI SERVER, bukan dari localStorage', async ({ page }) => {
    const { state } = await gotoApp(page, {
      beforeGoto: async (p) => {
        await p.addInitScript(() => { try { localStorage.clear(); } catch (_) {} });
      },
    });
    // state.drawings di-seed lewat stub: lihat helper di bawah
    expect(state.drawings, 'stub harus punya wadah drawings').toBeTruthy();

    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);
    await page.evaluate((rows) => { window.__seedDrawings('EUR_USD', rows, 3); }, seedObject(ts));
    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    expect(await page.evaluate(() => drawVer[inst]), 'versi server harus tercatat').toBe(3);
    assertNoPageErrors(page);
  });

  test('GET gagal → pakai localStorage, dan versi ditandai TIDAK diketahui', async ({ page }) => {
    await gotoApp(page);
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);

    await page.evaluate((rows) => { localStorage.setItem(drawsKey(), JSON.stringify(rows)); }, seedObject(ts));
    await page.evaluate(() => __setFailDrawings(true));   // stub membalas 500 selama flag ini menyala
    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    // null = "tak tahu baseVersion" → Task 4 menolak mendorong dalam keadaan ini.
    expect(await page.evaluate(() => drawVer[inst]), 'versi harus null saat GET gagal').toBeNull();
    assertNoPageErrors(page);
  });

  test('adopsi: server kosong + localStorage berisi → lokal diunggah sekali', async ({ page }) => {
    await gotoApp(page);
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);

    await page.evaluate((rows) => { localStorage.setItem(drawsKey(), JSON.stringify(rows)); }, seedObject(ts));
    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    // Terunggah → server kini punya versi 1 untuk simbol ini.
    await expect.poll(async () => page.evaluate(() => window.__drawingsVersion(inst)), { timeout: 8000 }).toBe(1);
    assertNoPageErrors(page);
  });

  // Ronde review 1: 200 dgn bodi tak terbaca (mis. null) HARUS diperlakukan sbg gagal, bukan
  // "server kosong utk simbol ini" — kalau tidak, adopsi keliru menganggap belum ada apa2 di
  // server lalu menimpa/mengunggah tanpa dasar yang benar.
  test('GET 200 tapi bodi bukan objek → diperlakukan gagal: pakai localStorage, versi null, TANPA POST adopsi', async ({ page }) => {
    await gotoApp(page);
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);

    const posts = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.pathname === '/api/drawings' && r.method() === 'POST') posts.push(r.url());
    });

    await page.evaluate((rows) => { localStorage.setItem(drawsKey(), JSON.stringify(rows)); }, seedObject(ts));
    await page.evaluate(() => __setMalformedDrawings(true));   // stub membalas 200 dgn bodi `null`
    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    expect(await page.evaluate(() => drawVer[inst]), 'versi harus null saat bodi 200 tak terduga').toBeNull();
    expect(posts, 'tak boleh ada POST adopsi saat bentuk respons tak diketahui').toHaveLength(0);
    assertNoPageErrors(page);
  });

  // Bug yang ditemukan review: restoreDraws() melempar (mis. TypeError akses properti d.version)
  // → suppressDrawSave nyangkut true selamanya krn baris resetnya tak pernah tercapai. Sejak fix,
  // js/load-chart.js membungkus restoreDraws() dgn try/finally.
  test('setelah bodi 200 tak terduga, suppressDrawSave tetap dilepas → simpan lokal tetap jalan', async ({ page }) => {
    await gotoApp(page);
    await page.evaluate(() => __setMalformedDrawings(true));
    await page.evaluate(() => loadInit(true));

    expect(await page.evaluate(() => suppressDrawSave), 'suppressDrawSave harus lepas walau load gagal-bentuk').toBe(false);
    assertNoPageErrors(page);
  });
});

const { chartRect } = require('../helpers/chart');
const { armTool, clickAt, CLICK_GAP_MS } = require('../helpers/draw');

/** Dorong kanvas sbg editan lokal yang BELUM tersinkron. Kanvas yang sama persis dgn isi server
 *  terakhir sengaja tak didorong (drawSynced, js/draw-sync.js); tes bentrok di sini mensimulasikan
 *  "perangkat lain menyimpan, lalu perangkat ini punya editan", jadi penanda itu dilupakan dulu. */
async function pushUnsynced(page) {
  await page.evaluate(() => { delete drawSynced[inst]; scheduleSyncDraws(inst, serializeDraws()); });
}

/** Gambar satu trendline (dua klik) di posisi yang bisa diprediksi. `off` menggeser vertikal
 *  (pecahan tinggi chart) supaya garis kedua tak menimpa yang pertama. */
async function drawLine(page, rect, off) {
  const dy = off || 0;
  const p1 = { x: Math.round(rect.width * 0.36), y: Math.round(rect.height * (0.4 + dy)) };
  const p2 = { x: Math.round(rect.width * 0.58), y: Math.round(rect.height * (0.6 + dy)) };
  await armTool(page, 'trendline');
  await clickAt(page, rect, p1);
  await page.waitForTimeout(CLICK_GAP_MS);
  await clickAt(page, rect, p2);
  await page.waitForTimeout(CLICK_GAP_MS);
  await page.waitForFunction(() => inProgressId == null, null, { timeout: 5000 });
}

test.describe('draw-sync: mendorong', () => {
  test('menggambar → terdorong ke server dengan baseVersion yang benar', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);

    await expect.poll(async () => page.evaluate(() => __drawingsVersion(inst)), { timeout: 8000 }).toBe(1);
    expect(await page.evaluate(() => drawVer[inst]), 'versi lokal harus ikut naik').toBe(1);
    assertNoPageErrors(page);
  });

  test('reload CEPAT (<1,5 dtk) tetap menyimpan — flush beforeunload mem-POST sungguhan', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);

    // Ronde review 1, temuan 3: dgn versi server dibiarkan 0 (bawaan stub kosong), jalur "adopsi"
    // (Task 3 — server kosong & versi 0 → unggah localStorage) DIAM-DIAM bisa meloloskan test ini
    // walau flush beforeunload dihapus total, sebab beforeunload LAMA di draw-persist.js (yang
    // mendahului task ini) tetap menulis localStorage & adopsi mengunggahnya sendiri sesudah
    // reload. Memaksa versi awal jadi 1 (bukan 0) mematikan jalur pintas itu — adopsi cuma jalan
    // saat versi PERSIS 0 — sehingga satu2nya cara objek ini bisa selamat lewat reload cepat
    // adalah POST sungguhan sebelum unload (flush keepalive).
    await page.evaluate(() => window.__seedDrawings(inst, [], 1));
    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(0);

    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/drawings')) posts.push(r.url()); });
    await drawLine(page, rect);
    // sengaja TIDAK menunggu debounce 1500ms: inilah yang diuji
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => typeof chart !== 'undefined' && chart.getDataList && chart.getDataList().length > 0 && typeof drawIds !== 'undefined',
      null, { timeout: 20000 }
    );
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);
    expect(await page.evaluate(() => __drawingsVersion(inst)), 'versi server harus naik dari basis 1 lewat SATU dorongan sungguhan').toBe(2);
    expect(posts, 'flush beforeunload harus benar2 mem-POST, bukan cuma bertahan lewat adopsi localStorage').toHaveLength(1);
    assertNoPageErrors(page);
  });

  test('GET gagal → TIDAK ada POST sama sekali', async ({ page }) => {
    await gotoApp(page);
    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/drawings')) posts.push(r.url()); });

    await page.evaluate(() => __setFailDrawings(true));
    await page.evaluate(() => loadInit(true));
    await page.waitForTimeout(500);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await page.waitForTimeout(2500);   // lewati debounce 1500ms dgn margin

    expect(posts, 'tanpa baseVersion yang diketahui, mendorong = menimpa perangkat lain').toHaveLength(0);
    assertNoPageErrors(page);
  });

  test('ganti instrumen saat dorongan tertunda: muatan lama tak nyasar ke simbol baru', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    // Simbol awal dibaca, bukan diasumsikan EUR_USD — kalau default harness berubah, test ini
    // harus tetap menguji hal yang sama, bukan gagal karena alasan yang salah.
    const asal = await page.evaluate(() => inst);
    await drawLine(page, rect);
    await page.evaluate(() => selectSymbol('XAU_USD'));   // < 1,5 dtk sesudah menggambar
    await page.waitForFunction(() => inst === 'XAU_USD', null, { timeout: 15000 });
    await page.waitForTimeout(2500);

    expect(await page.evaluate((s) => __drawingsVersion(s), asal), `gambar harus mendarat di ${asal}`).toBe(1);
    expect(await page.evaluate(() => __drawingsVersion('XAU_USD')), 'XAU_USD tak boleh menerima gambar simbol asal').toBe(0);
    assertNoPageErrors(page);
  });

  // Ronde review 1, temuan 1: reload INSTRUMEN YANG SAMA (mis. tombol Load, boot ulang) saat
  // dorongan lokal masih antre. restoreDraws() menimpa kanvas dgn state server segar & menyegarkan
  // drawVer — kalau dorongan lama tak dibatalkan, ia terkirim belakangan dgn baseVersion yg
  // (kebetulan) sudah cocok, sehingga server MENERIMANYA & diam2 menimpa hasil restore yg benar
  // dgn payload pra-reload yg sudah basi. Version protection tak menangkap ini krn base-nya
  // memang benar — yg basi justru payload-nya.
  test('reload instrumen SAMA saat dorongan tertunda: payload basi tak boleh menimpa state server segar', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const asal = await page.evaluate(() => inst);
    await drawLine(page, rect);   // menjadwalkan dorongan lokal (payload lama), belum terkirim

    // Server berubah SEBELUM dorongan lama sempat terkirim (device lain, atau siapa pun) — versi
    // & payload sengaja beda dari yg lokal supaya "basi menang" vs "segar menang" bisa dibedakan.
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);
    await page.evaluate(({ rows, instr }) => window.__seedDrawings(instr, rows, 5), { rows: seedObject(ts), instr: asal });

    await page.evaluate(() => loadInit(true));   // reload INSTRUMEN SAMA saat dorongan lama msh antre
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    // Lewati window debounce 1,5 dtk penuh dgn margin. Kalau dorongan lama tak dibatalkan, ia akan
    // terkirim sesudah loadInit selesai, dgn baseVersion yg sudah disegarkan (5) — cocok, diterima
    // server, & menaikkan versi jadi 6 sambil menimpa payload segar dgn payload basi.
    await page.waitForTimeout(2500);

    expect(await page.evaluate((s) => __drawingsVersion(s), asal), 'dorongan basi harus dibatalkan, bukan menimpa versi segar').toBe(5);
    assertNoPageErrors(page);
  });
});

test.describe('draw-sync: bentrok antar perangkat', () => {
  /** Buat server berjalan lebih dulu, sehingga dorongan berikutnya pasti 409. */
  async function makeServerAhead(page) {
    await page.evaluate(() => __seedDrawings(inst, [{ name: 'rect', points: [], lock: 0, extendData: null, style: null }], 9));
  }

  test('409 → notice MENETAP, objek lokal tak tergantikan, dorongan berhenti', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);

    await makeServerAhead(page);
    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/drawings')) posts.push(1); });

    // chart.createOverlay() langsung TAK masuk drawIds (yg mendaftarkannya cuma delHooks() di
    // createDraw/clone/restore — lihat tests/helpers/draw.js) — didorong manual di sini supaya
    // overlays()/serializeDraws() ikut melihatnya sbg objek lokal KEDUA yg harus tetap utuh.
    await page.evaluate(() => { const id = chart.createOverlay({ name: 'rect', points: [] }); drawIds.push(id); scheduleSyncDraws(inst, serializeDraws()); });
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });

    // Menetap: toast biasa hilang 3,8 dtk — ini tidak boleh.
    await page.waitForTimeout(4500);
    await expect(page.locator('#syncConflict')).toBeVisible();

    expect(await overlays(page), 'objek lokal tak boleh diganti tanpa persetujuan').toHaveLength(2);
    const n = posts.length;
    await pushUnsynced(page);
    await page.waitForTimeout(2500);
    expect(posts.length, 'tak boleh menembak 409 berulang selama menunggu keputusan').toBe(n);
    assertNoPageErrors(page);
  });

  test('Reload → isi server yang dipakai', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);

    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);
    await page.evaluate((t) => __seedDrawings(inst, [
      { name: 'trendline', points: [{ vt: t - 7200000, value: 1.05 }, { vt: t, value: 1.06 }], lock: 0, extendData: null, style: null },
      { name: 'trendline', points: [{ vt: t - 3600000, value: 1.07 }, { vt: t, value: 1.08 }], lock: 0, extendData: null, style: null },
    ], 9), ts);

    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });
    await page.locator('#syncConflict [data-act="reload"]').click();

    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(2);
    await expect(page.locator('#syncConflict')).toBeHidden();
    assertNoPageErrors(page);
  });

  test('Keep mine → punya perangkat ini yang menang', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);

    await makeServerAhead(page);
    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });
    await page.locator('#syncConflict [data-act="keep"]').click();

    // Server menerima muatan lokal di atas versi 9 → jadi 10.
    await expect.poll(async () => page.evaluate(() => __drawingsVersion(inst)), { timeout: 8000 }).toBe(10);
    expect(await overlays(page), 'objek lokal tetap seperti apa adanya').toHaveLength(1);
    assertNoPageErrors(page);
  });

  // Fix round 1: banner adalah SATU elemen DOM tapi drawConflict per-instrumen bisa punya lebih
  // dari satu entri. Bug lama merebind innerHTML+onclick ke instrumen TERAKHIR yang bentrok, jadi
  // instrumen pertama kehilangan satu-satunya jalur ke hideDrawConflict() → dorongannya mati diam2
  // selamanya (gate drawConflict[instrument] di pushDrawsNow tak pernah lepas).
  test('bentrok KEDUA di instrumen lain tak boleh menghilangkan bentrok PERTAMA (orphaning)', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const asal = await page.evaluate(() => inst);

    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);
    await makeServerAhead(page);
    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });

    // Pindah simbol & bikin bentrok KEDUA di sana — instrumen asal masih menunggu keputusan.
    await page.evaluate(() => selectSymbol('XAU_USD'));
    await page.waitForFunction(() => inst === 'XAU_USD', null, { timeout: 15000 });
    await expect(page.locator('#syncConflict')).toBeHidden();   // belum ada bentrok di XAU_USD

    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);
    await makeServerAhead(page);   // bergantung ke `inst` SAAT DIPANGGIL → menyasar XAU_USD
    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('#syncConflict .sc-msg')).toContainText('XAU_USD');

    // Balik ke instrumen ASAL: kalau banner cuma di-rebind (bug lama), yang pertama tak pernah
    // tampil lagi & tombolnya sudah tak tersambung ke apa pun.
    await page.evaluate((s) => selectSymbol(s), asal);
    await page.waitForFunction((s) => inst === s, asal, { timeout: 15000 });
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('#syncConflict .sc-msg')).toContainText(asal);

    await page.locator('#syncConflict [data-act="keep"]').click();
    // Bukti hidup, bukan cuma elemen tampak: server harus benar2 menerima muatan instrumen asal
    // di atas versi 9 (dari makeServerAhead pertama) → 10.
    await expect.poll(async () => page.evaluate((s) => __drawingsVersion(s), asal), { timeout: 8000 }).toBe(10);
    assertNoPageErrors(page);
  });

  test('pindah simbol saat bentrok belum diputuskan: banner sembunyi, konflik tetap tertunda & muncul lagi saat balik', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const asal = await page.evaluate(() => inst);

    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);
    await makeServerAhead(page);
    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });

    await page.evaluate(() => selectSymbol('XAU_USD'));
    await page.waitForFunction(() => inst === 'XAU_USD', null, { timeout: 15000 });
    await expect(page.locator('#syncConflict')).toBeHidden();

    // Pindah simbol HANYA menyembunyikan tampilan — entri drawConflict instrumen asal tak dibuang.
    const stillPending = await page.evaluate((s) => !!drawConflict[s], asal);
    expect(stillPending, 'konflik instrumen asal tak boleh terhapus cuma krn ganti simbol').toBe(true);

    await page.evaluate((s) => selectSymbol(s), asal);
    await page.waitForFunction((s) => inst === s, asal, { timeout: 15000 });
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });
    assertNoPageErrors(page);
  });

  test('pesan notice menyebut instrumen yang bentrok, bukan generik', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const asal = await page.evaluate(() => inst);

    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);
    await makeServerAhead(page);
    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });

    await expect(page.locator('#syncConflict .sc-msg')).toHaveText(`Your ${asal} drawings were changed in another tab or device`);
    assertNoPageErrors(page);
  });
});

// ===================== ronde review akhir (temuan C1, C2, I1, I3, I5, I6, I7) =====================
const { FIXTURE_LAST_TS } = require('../fixtures/api');

test.describe('draw-sync: undo/redo ikut naik ke server', () => {
  // C1: applyDrawsSnapshot dulu hanya menulis localStorage — benar saat localStorage masih sumber
  // kebenaran, mematikan sesudah pindah ke server: cermin cuma DIBACA saat request gagal, jadi
  // undo mendarat di tempat yang tak pernah dibaca. Layar 1 objek, server tetap 2, reload
  // menghidupkan lagi objek yang barusan di-undo.
  test('undo mendorong snapshot ke SERVER, bukan cuma ke cermin lokal', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await drawLine(page, rect, 0.14);
    await expect
      .poll(async () => (await page.evaluate((s) => __drawingsPayload(s), await page.evaluate(() => inst))).length, { timeout: 10000 })
      .toBe(2);
    const vSebelum = await page.evaluate(() => __drawingsVersion(inst));

    await page.evaluate(() => undoDraw());
    await expect(page.evaluate(() => drawIds.length)).resolves.toBe(1);   // kanvas sudah 1 objek seketika

    await expect
      .poll(async () => (await page.evaluate(() => __drawingsPayload(inst))).length, { timeout: 10000 })
      .toBe(1);
    expect(await page.evaluate(() => __drawingsVersion(inst)), 'undo harus jadi versi baru di server').toBeGreaterThan(vSebelum);
    assertNoPageErrors(page);
  });
});

test.describe('draw-sync: editan selama bentrok tertunda', () => {
  // C2: selama bentrok menunggu keputusan, pushDrawsNow dulu MEMBUANG muatan (flushSyncDraws sudah
  // mengosongkan slot pending) sementara `mine` beku di snapshot saat bentrok terjadi. Akibatnya
  // "Keep mine" mendorong keadaan PRA-bentrok → objek yang digambar sesudahnya terhapus di server
  // padahal masih terpampang di layar.
  test('Keep mine mengirim keadaan SEKARANG, bukan snapshot saat bentrok terjadi', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);

    await page.evaluate(() => __seedDrawings(inst, [{ name: 'rect', points: [], lock: 0, extendData: null, style: null }], 9));
    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });

    // Objek KEDUA digambar selagi banner terpampang — persis kebiasaan pengguna yang menunda
    // keputusan dan terus bekerja.
    await drawLine(page, rect, 0.14);
    await expect
      .poll(async () => page.evaluate(() => ((drawConflict[inst] || {}).mine || []).length), { timeout: 8000 })
      .toBe(2);

    await page.locator('#syncConflict [data-act="keep"]').click();
    await expect.poll(async () => page.evaluate(() => __drawingsVersion(inst)), { timeout: 8000 }).toBe(10);
    expect(
      (await page.evaluate(() => __drawingsPayload(inst))).length,
      'Keep mine tak boleh menghapus objek yang digambar selagi banner terpampang'
    ).toBe(2);
    expect(await overlays(page), 'layar & server harus sepakat').toHaveLength(2);
    assertNoPageErrors(page);
  });
});

test.describe('draw-sync: cermin lokal berskop pengguna', () => {
  // I1: kunci cermin dulu `br_draws_<INST>` tanpa uid dan tak pernah dibersihkan saat logout.
  // Sebelum sync itu cuma artefak tampilan; sesudahnya, jalur adopsi MENGUNGGAH sisa milik user A
  // ke akun user B yang kebetulan login di browser yang sama.
  test('sisa gambar akun LAIN tak dibaca dan tak pernah diunggah', async ({ page }) => {
    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/drawings')) posts.push(1); });

    await gotoApp(page, {
      beforeGoto: async (p) => {
        // Tinggalan user id 1 di browser ini, dalam KEDUA bentuk yang bisa ada: kunci berskop
        // (ditulis sesudah fix) dan kunci lama TANPA skop (ditulis sebelum fix — dan justru itu
        // yang kode tanpa skop akan baca lalu adopsi sebagai milik siapa pun yang login).
        await p.addInitScript((rows) => {
          try {
            localStorage.setItem('br_draws_1_EUR_USD', JSON.stringify(rows));
            localStorage.setItem('br_draws_EUR_USD', JSON.stringify(rows));
          } catch (_) {}
        }, seedObject(FIXTURE_LAST_TS));
        // … lalu user id 2 yang login. Route ini didaftarkan sesudah stub default → ia yang menang.
        await p.route('**/api/auth/me', (route) =>
          route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ id: 2, email: 'b@luna.local', name: 'B', picture: '', is_admin: false }),
          })
        );
      },
    });

    expect(await page.evaluate(() => authUid), 'sesi harus dikenali sbg user id 2').toBe('2');
    expect(await overlays(page), 'gambar user lain tak boleh muncul').toHaveLength(0);
    await page.waitForTimeout(2500);   // lewati debounce 1,5 dtk dgn margin
    expect(posts, 'adopsi tak boleh mengunggah gambar milik akun lain').toHaveLength(0);
    expect(await page.evaluate(() => __drawingsVersion('EUR_USD')), 'baris server user 2 harus tetap kosong').toBe(0);
    assertNoPageErrors(page);
  });
});

test.describe('draw-sync: kegagalan permanen & cermin', () => {
  // I3: `if(!r.ok) return;` menyamakan 413 (muatan di atas batas server) dgn kedipan jaringan —
  // tanpa tanda apa pun ke pengguna, dan tiap editan berikutnya menembakkan ulang request yang
  // sudah pasti gagal.
  test('413 → satu peringatan, lalu berhenti mendorong simbol itu', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/drawings')) posts.push(1); });

    await page.evaluate(async () => { await window.__setTooBigDrawings(true); });
    await drawLine(page, rect);

    await expect(page.locator('#toast.show')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('#toast .toast-msg')).toHaveText('Too many drawings on this symbol to sync');
    await expect.poll(() => posts.length, { timeout: 8000 }).toBe(1);

    await page.evaluate(() => { const id = chart.createOverlay({ name: 'rect', points: [] }); drawIds.push(id); saveDraws(); });
    await page.waitForTimeout(2500);
    expect(posts.length, 'sesudah 413, editan berikutnya tak boleh menembak ulang').toBe(1);
    assertNoPageErrors(page);
  });

  // I5: cermin dulu hanya ditulis oleh editan lokal, tak pernah oleh hasil GET. Pengguna lama di
  // browser baru yang GET-nya gagal karena itu melihat chart KOSONG walau server penuh.
  test('cermin lokal disegarkan dari server tiap GET sukses', async ({ page }) => {
    await gotoApp(page);
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);
    await page.evaluate(async (rows) => {
      await window.__seedDrawings('EUR_USD', rows, 4);
      try { localStorage.removeItem(drawsKey('EUR_USD')); } catch (_) {}
    }, seedObject(ts));

    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    const mirror = await page.evaluate(() => JSON.parse(localStorage.getItem(drawsKey('EUR_USD')) || 'null'));
    expect(Array.isArray(mirror) && mirror.length, 'cermin harus berisi salinan payload server').toBe(1);
    assertNoPageErrors(page);
  });

  // I6: beforeunload memanggil saveDraws() dulu, visibilitychange tidak — padahal di mobile
  // visibilitychange justru sinyal terminasi yang ANDAL. Gestur yang belum melewati debounce lokal
  // 350 ms karena itu hilang seluruhnya.
  test('tab disembunyikan sebelum debounce lokal: gestur terakhir tetap terkirim', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => __drawingsVersion(inst)), { timeout: 8000 }).toBe(1);

    await page.evaluate(() => {
      const id = chart.createOverlay({ name: 'rect', points: [] }); drawIds.push(id);
      scheduleSaveDraws();                    // timer lokal 350 ms — belum ada apa pun di antrean sync
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      // bubbles:true — handler-nya terpasang di window (addEventListener top-level), dan
      // visibilitychange sungguhan memang menggelembung dari document. Tanpa flag ini event-nya
      // berhenti di document dan test jadi merah karena alasan yang salah.
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      // Halaman sungguhan yang dimatikan OS tak menjalankan timer apa pun sesudah ini; tanpa
      // mematikannya di sini, jalur debounce biasa akan menyelamatkan test walau handler-nya salah.
      clearTimeout(drawSaveTimer); clearTimeout(drawPushTimer);
    });

    await expect
      .poll(async () => (await page.evaluate(() => __drawingsPayload(inst))).length, { timeout: 8000 })
      .toBe(2);
    assertNoPageErrors(page);
  });

  // I7: membatalkan dorongan yang antre memang menutup bahaya "payload basi menimpa state segar",
  // tapi menutupnya dgn kehilangan — garis yang baru digambar lenyap dari layar DAN server.
  // Sejak fix: dorongan DIKIRIM dulu & ditunggu, baru GET.
  test('Load simbol yang SAMA dalam <1,5 dtk: gambar terakhir selamat di server & di layar', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    const asal = await page.evaluate(() => inst);

    // Versi awal dipaksa 1 (bukan 0) supaya jalur ADOPSI mati: dgn server versi 0, gambar yang
    // dorongannya dibuang tetap "selamat" karena cermin lokal diunggah sebagai versi pertama —
    // test akan hijau walau fixnya dipatahkan total. Persis jebakan yang sudah pernah menipu
    // test flush beforeunload di ronde sebelumnya.
    await page.evaluate(async () => { await window.__seedDrawings(inst, [], 1); });
    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(0);

    await drawLine(page, rect);                 // dorongan antre, belum terkirim

    await page.evaluate(() => loadInit(true));  // reload instrumen yang sama, di dalam jendela debounce
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    expect((await page.evaluate((s) => __drawingsPayload(s), asal)).length, 'gambar harus mendarat di server').toBe(1);
    expect(await page.evaluate((s) => __drawingsVersion(s), asal), 'naik dari basis 1 lewat SATU dorongan sungguhan').toBe(2);
    assertNoPageErrors(page);
  });
});

test.describe('draw-sync: unload dgn dorongan simbol lain menggantung', () => {
  // N1: `beforeunload`/`visibilitychange` memanggil saveDraws(), yang memanggil scheduleSyncDraws();
  // kalau yang antre milik simbol LAIN, cabang rekonsiliasi di sana ikut jalan — dan sebelum fix ia
  // mengirimnya sebagai fetch POLOS di tengah unload, yang rutin dibatalkan browser. Urutannya:
  // gambar di EUR_USD → pindah ke XAU_USD dalam <1,5 dtk (flush jalur muat hanya menyentuh simbol
  // yang sedang dimuat) → tutup tab sebelum timer 1,5 dtk jalan → editan EUR hilang dari server,
  // lalu hilang juga dari cermin begitu GET sukses berikutnya menimpanya.
  //
  // Yang diperiksa bukan cuma "muatannya sampai" (di test, fetch polos memang sampai — tak ada
  // proses yang benar-benar dimatikan), tapi juga BENDERA keepalive-nya. Mengandalkan browser
  // sungguhan membatalkan fetch polos saat unload akan jadi test yang menang-kalah acak.
  test('dorongan simbol LAIN saat unload dikirim dengan keepalive, dan benar-benar mendarat', async ({ page }) => {
    await gotoApp(page);
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);

    await page.evaluate(() => selectSymbol('XAU_USD'));
    await page.waitForFunction(() => inst === 'XAU_USD', null, { timeout: 15000 });

    // Perekam bendera keepalive per POST. Modul memanggil `fetch(...)` polos → resolve ke
    // window.fetch saat dipanggil, jadi pembungkus ini terlihat olehnya.
    await page.evaluate(() => {
      window.__pushLog = [];
      const orig = window.fetch;
      window.fetch = function (u, init) {
        try {
          if (String(u).includes('/api/drawings') && init && init.method === 'POST')
            window.__pushLog.push({ body: String(init.body), keepalive: !!init.keepalive });
        } catch (_) {}
        return orig.apply(this, arguments);
      };
    });

    await page.evaluate((rows) => {
      scheduleSyncDraws('EUR_USD', rows);          // dorongan EUR_USD menggantung sementara `inst` = XAU_USD
      window.dispatchEvent(new Event('beforeunload'));
      // Halaman yang benar-benar ditutup tak menjalankan timer apa pun sesudah ini; tanpa
      // mematikannya, debounce biasa akan menyelamatkan test walau handler exit-nya salah.
      clearTimeout(drawSaveTimer); clearTimeout(drawPushTimer);
    }, seedObject(ts));

    await expect
      .poll(async () => (await page.evaluate(() => __drawingsPayload('EUR_USD'))).length, { timeout: 8000 })
      .toBe(1);

    const eur = (await page.evaluate(() => window.__pushLog)).filter((e) => {
      try { return JSON.parse(e.body).instrument === 'EUR_USD'; } catch (_) { return false; }
    });
    expect(eur, 'tepat satu dorongan EUR_USD saat unload').toHaveLength(1);
    expect(eur[0].keepalive, 'dorongan simbol lain saat unload harus keepalive, bukan fetch polos').toBe(true);
    assertNoPageErrors(page);
  });
});

test.describe('draw-sync: keputusan bentrok vs antrean debounce', () => {
  /** Server berjalan lebih dulu → dorongan berikutnya pasti 409. */
  async function serverAhead(page) {
    await page.evaluate(() => __seedDrawings(inst, [{ name: 'rect', points: [], lock: 0, extendData: null, style: null }], 9));
  }
  async function bikinBentrok(page, rect) {
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);
    await serverAhead(page);
    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });
  }

  // Ditemukan verifikasi manual lintas-perangkat, bukan oleh suite: `mine` cuma disegarkan DI DALAM
  // pushDrawsNow, yang baru jalan sesudah debounce 1,5 dtk. Gestur yang lahir <1,5 dtk sebelum klik
  // masih di drawPushPending → "Keep mine" mendorong muatan yang kehilangan gestur itu, menghapusnya
  // di server padahal masih di layar. Test ini SENGAJA mengklik di dalam jendela debounce.
  test('Keep mine di dalam jendela debounce: objek terakhir tetap ikut terkirim', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await bikinBentrok(page, rect);

    await drawLine(page, rect, 0.14);      // objek kedua, digambar selagi banner terpampang
    await page.waitForTimeout(300);        // jauh di bawah 1500 ms: dorongannya PASTI masih di antrean
    expect(
      await page.evaluate(() => ((drawConflict[inst] || {}).mine || []).length),
      'prasyarat test: `mine` memang belum sempat menyusul (kalau sudah 2, jendela debounce terlewat & test ini tak menguji apa pun)'
    ).toBe(1);

    await page.locator('#syncConflict [data-act="keep"]').click();
    await expect.poll(async () => page.evaluate(() => __drawingsVersion(inst)), { timeout: 8000 }).toBe(10);

    const diKanvas = (await overlays(page)).length;
    expect((await page.evaluate(() => __drawingsPayload(inst))).length, 'server harus memuat SEMUA objek yang ada di kanvas').toBe(diKanvas);

    // Antrean yang tersisa tak boleh menyusul & memundurkan keadaan sesudah keputusan.
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => __drawingsVersion(inst)), 'tak ada dorongan susulan sesudah Keep mine').toBe(10);
    expect((await page.evaluate(() => __drawingsPayload(inst))).length).toBe(diKanvas);
    assertNoPageErrors(page);
  });

  // Cerminan masalah yang sama di tombol sebelahnya: dorongan yang masih antre saat Reload diklik
  // akan jalan SESUDAH banner ditutup, dgn baseVersion yang sudah disegarkan ke versi server →
  // diterima server & menimpa salinan yang barusan dipilih pengguna.
  test('Reload di dalam jendela debounce: antrean lokal tak boleh menimpa salinan server', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);

    // Salinan server berisi objek SUNGGUHAN (bertitik): objek berpoint-kosong difilter
    // buildDrawsFromArray, jadi ia tak bisa dipakai untuk membuktikan apa yang mendarat di kanvas.
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);
    await page.evaluate((t) => __seedDrawings(inst, [
      { name: 'trendline', points: [{ vt: t - 7200000, value: 1.05 }, { vt: t, value: 1.06 }], lock: 0, extendData: null, style: null },
      { name: 'trendline', points: [{ vt: t - 3600000, value: 1.07 }, { vt: t, value: 1.08 }], lock: 0, extendData: null, style: null },
    ], 9), ts);
    await pushUnsynced(page);
    await expect(page.locator('#syncConflict')).toBeVisible({ timeout: 8000 });

    await drawLine(page, rect, 0.14);      // menjadwalkan dorongan lokal yang belum terkirim
    await page.waitForTimeout(300);
    await page.locator('#syncConflict [data-act="reload"]').click();

    // Kanvas jadi salinan server: dua trendline, dan yang lokal (2 objek) dibuang.
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(2);

    await page.waitForTimeout(2500);       // lewati sisa debounce dgn margin
    expect(await page.evaluate(() => __drawingsVersion(inst)), 'versi server harus tetap 9 — tak ada dorongan lokal yang lolos').toBe(9);
    assertNoPageErrors(page);
  });
});

// Produksi 2026-11-18: banner "changed on another device" muncul padahal hanya SATU perangkat. Saat
// server lambat (> debounce 1,5 dtk), dorongan kedua berangkat sebelum respons pertama tiba → memakai
// baseVersion yang sama → 409 dari dirinya sendiri. Dorongan per instrumen harus berurutan.
test.describe('draw-sync: dorongan berurutan per instrumen', () => {
  test('server lambat: dua dorongan beruntun dari satu perangkat TIDAK bentrok, isi terakhir yang tersimpan', async ({ page }) => {
    const { state } = await gotoApp(page);
    await page.route('**/api/drawings', async (route) => {
      if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 2500));
      await route.fallback();
    });
    const statuses = [];
    page.on('response', (r) => {
      if (new URL(r.url()).pathname === '/api/drawings' && r.request().method() === 'POST') statuses.push(r.status());
    });
    await page.evaluate(() => {
      const ts = chart.getDataList().at(-1).timestamp;
      const obj = (v) => [{ name: 'trendline', points: [{ vt: ts - 3600000, value: v }, { vt: ts, value: v + 0.01 }], lock: 0, extendData: null, style: null }];
      scheduleSyncDraws(inst, obj(1.1));
      setTimeout(() => scheduleSyncDraws(inst, obj(1.2)), 1800);
    });
    await expect.poll(() => statuses.length, { timeout: 12000 }).toBe(2);
    expect(statuses, 'dorongan kedua harus menunggu respons pertama').toEqual([200, 200]);
    await expect(page.locator('#syncConflict.show')).toHaveCount(0);
    const saved = state.drawings.EUR_USD;
    expect(saved && saved.payload[0].points[0].value, 'isi TERAKHIR yang harus menang').toBe(1.2);
    assertNoPageErrors(page);
  });
});

// Pasca #199 banner "another device" masih muncul dari SATU perangkat: tiap tab yang disembunyikan
// mem-POST ulang kanvas yang tak berubah, dan tiap POST menggeser versi server. Tab kedua yang cuma
// ditinggal pindah lalu mengirim kanvas lamanya dgn versi lama → 409.
test.describe('draw-sync: kanvas tak berubah tak didorong', () => {
  function hideTab(page) {
    return page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    });
  }

  test('tab disembunyikan tanpa editan → TIDAK ada POST', async ({ page }) => {
    await gotoApp(page);
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);
    await page.evaluate((rows) => { window.__seedDrawings(inst, rows, 4); }, seedObject(ts));
    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/drawings') posts.push(1); });
    await hideTab(page);
    await page.waitForTimeout(800);
    expect(posts, 'kanvas = isi server → tak ada yang perlu dikirim').toHaveLength(0);
    expect(await page.evaluate(() => __drawingsVersion(inst)), 'versi server tak boleh bergeser').toBe(4);
    assertNoPageErrors(page);
  });

  test('tab basi (tab lain sudah menyimpan) disembunyikan tanpa editan → tanpa banner bentrok', async ({ page }) => {
    await gotoApp(page);
    const ts = await page.evaluate(() => chart.getDataList().at(-1).timestamp);
    await page.evaluate((rows) => { window.__seedDrawings(inst, rows, 4); }, seedObject(ts));
    await page.evaluate(() => loadInit(true));
    await expect.poll(async () => (await overlays(page)).length, { timeout: 8000 }).toBe(1);

    // "tab lain" menyimpan versi baru
    await page.evaluate(() => __seedDrawings(inst, [{ name: 'rect', points: [], lock: 0, extendData: null, style: null }], 9));
    await hideTab(page);
    await page.waitForTimeout(800);
    await expect(page.locator('#syncConflict.show')).toHaveCount(0);
    assertNoPageErrors(page);
  });

  test('editan sungguhan tetap terdorong, dan dorongan ulang isi yang sama tidak', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => __drawingsVersion(inst)), { timeout: 8000 }).toBe(1);

    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/drawings') posts.push(1); });
    await page.evaluate(() => { scheduleSyncDraws(inst, serializeDraws()); flushSyncDraws(); });
    await page.waitForTimeout(500);
    expect(posts, 'isi sama dgn yang barusan tersimpan → tak dikirim').toHaveLength(0);
    assertNoPageErrors(page);
  });

  test('pemuatan menunggu dorongan yang MASIH DI JALAN sebelum GET', async ({ page }) => {
    await gotoApp(page);
    const rect = await chartRect(page);
    await drawLine(page, rect);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 8000 }).toBe(1);

    await page.route('**/api/drawings', async (route) => {
      if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
      await route.fallback();
    });
    await drawLine(page, rect, 0.15);
    // dorong sekarang (spt POST saat tab disembunyikan), lalu langsung muat ulang simbol yang sama
    await page.evaluate(() => { flushSyncDraws(); loadInit(true); });
    await expect.poll(async () => (await overlays(page)).length, { timeout: 10000 }).toBe(2);
    await expect.poll(async () => page.evaluate(() => drawVer[inst]), { timeout: 10000 }).toBe(2);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => drawVer[inst]), 'GET tak boleh membaca versi sebelum POST yang sedang jalan').toBe(2);
    assertNoPageErrors(page);
  });
});
