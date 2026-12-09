// ===================== Input sentuh (ponsel/tablet) =====================
// Tiga celah yang membuat objek gambar nyaris tak bisa dikelola dengan jari:
//
// 1. TOLERANSI KENA 2px. Hit-test figure klinecharts (garis: jarak² < 4) dirancang untuk mouse.
//    Jari meleset 5–10px itu normal → tap tak memilih objek, seret titik malah menggeser chart.
//    Selama SENTUHAN berlangsung (bukan mouse), checkEventOnImp tiap figure juga mencoba titik di
//    sekitar jari sampai TOUCH_SLOP px. Mouse desktop tetap presisi 2px — flag hanya hidup dari
//    touchstart sampai sesaat setelah touchend (tap klinecharts diproses di touchend).
//
// 2. TAK ADA KLIK KANAN. Menu objek (Remove, Settings…, Lock, Clone, …) hanya terbuka lewat
//    contextmenu; iOS Safari tak pernah memicunya dari sentuhan, dan tombol Delete tak ada.
//    Akibatnya gambar di iPhone tak bisa dihapus sama sekali. Tekan lama (LONG_PRESS_MS, diam)
//    di atas objek → menu objek, persis jalur klik kanan desktop. Di area kosong tekan lama
//    dibiarkan ke klinecharts = crosshair yang mengikuti jari (ikut TradingView mobile).
//    contextmenu ASLI dari sentuhan (Android) diredam supaya menu tak terbuka dua kali.
//
// 3. TAP TAK MENGHASILKAN click. klinecharts memanggil preventDefault di touchend setiap tap, jadi
//    browser tak pernah mengirim click emulasi. Semua listener click Luna di/atas chart mati di
//    sentuhan: memilih bar awal Bar Replay (js/replay-ui.js), dan "klik di luar" yang menutup menu
//    konteks, flyout tool, instrument picker, menu TF, menu akun. Tap pendek yang diam → satu click
//    sintetis di target sentuhan (klinecharts sendiri tak mendengar click DOM, jadi tak dobel).
//    Bila browser ternyata mengirim click asli (mis. double-tap), sintetisnya dilewati.
//
// 4. iOS: tekan lama di canvas memunculkan callout/seleksi teks → dimatikan di css/drawing.css.
//
// 5. SERET-UNTUK-GAMBAR. klinecharts hanya menanam titik lewat tap; seretan satu jari selama tool
//    armed diperlakukan sebagai pan → chart bergeser, tak ada titik, dan objek tertinggal setengah
//    jadi dengan karet di posisi tap terakhir. TradingView mobile: tekan → seret → angkat = garis.
//    Selama menggambar, touchmove satu jari TAK diteruskan ke klinecharts (tak ada pan); begitu
//    jari bergeser > LONG_PRESS_MOVE, titik yang belum ditanam dipasang di posisi awal sentuhan,
//    karet mengikuti jari, dan saat jari diangkat titik berikutnya ditanam di sana. Tool 3+ titik
//    tetap in-progress → seret/tap lagi untuk titik berikutnya. Goyangan kecil tetap tap biasa
//    (klinecharts sendiri yang menanam). Di luar area plot karet berhenti (aturan T3, draw-pointer.js).
//
// 6. TAP CEPAT TERTELAN. Kembaran klik cepat desktop (js/click-guard.js): _touchEndHandler klinecharts
//    memperlakukan SETIAP tap ke-2 dalam 500ms sejak tap ke-1 sebagai calon double-tap. Bila jaraknya
//    ≥ DBLTAP_SLOP_PX, cabang double-tap gugur karena jarak dan cabang tap biasa tak kesampaian → tap
//    itu hilang tanpa event. Menggambar dgn tap cepat kehilangan titik ke-2, dst. Di touchstart (sebelum
//    handler klinecharts) jendela tap ditutup bila sentuhan baru jelas BUKAN calon double-tap; double-tap
//    asli (< ambang, menyelesaikan Path / membuka modal) tak tersentuh.

const TOUCH_SLOP = 10;          // px — radius toleransi kena untuk jari
const LONG_PRESS_MS = 500;      // = ambang longTap klinecharts
const DBLTAP_SLOP_PX = 30;       // = ambang manhattan double-tap klinecharts (ManhattanDistance.DoubleTap)
const LONG_PRESS_MOVE = 8;      // px — gerak lebih dari ini = seret, bukan tekan lama

let touchActive = false, touchIdleTimer = null;
let touchPressId = null;        // objek yang ditekan jari (diisi onPressedMoveStart, js/draw-tools.js)

// Titik uji di sekitar jari: cincin 4/7/10px × 8 arah, dari yang terdekat.
const TOUCH_PROBES = (() => {
  const out = [];
  for (const d of [4, 7, TOUCH_SLOP]) for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    out.push([Math.round(Math.cos(a) * d), Math.round(Math.sin(a) * d)]);
  }
  return out;
})();

// Bungkus hit-test SEMUA figure terdaftar (line, circle = titik pegangan, polygon, rect, text, arc,
// + figure kustom). Dipanggil malas di sentuhan pertama supaya figure yang didaftarkan modul lain
// saat boot ikut terbungkus. Idempoten per kelas.
function widenFigureHits() {
  let names = [];
  try { names = klinecharts.getSupportedFigures(); } catch (_) { return; }
  names.forEach((name) => {
    const C = klinecharts.getFigureClass(name), p = C && C.prototype;
    if (!p || typeof p.checkEventOnImp !== 'function' || p.__touchWide) return;
    const orig = p.checkEventOnImp;
    p.checkEventOnImp = function (c, attrs, styles) {
      if (orig.call(this, c, attrs, styles)) return true;
      if (!touchActive || !c) return false;
      for (const [dx, dy] of TOUCH_PROBES) {
        if (orig.call(this, { x: c.x + dx, y: c.y + dy }, attrs, styles)) return true;
      }
      return false;
    };
    p.__touchWide = true;
  });
}

(function initTouchInput() {
  const host = $('#chart'); if (!host) return;
  let lpTimer = null, lpStart = null, lpFired = false;
  let tap = null, nativeClick = false;   // kandidat tap → click sintetis (butir 3)
  const cancelLp = () => { clearTimeout(lpTimer); lpTimer = null; };

  // CAPTURE di window: jalan SEBELUM listener klinecharts di dalam #chart, jadi flag toleransi &
  // touchPressId sudah siap saat klinecharts menguji figure di touchstart-nya sendiri.
  window.addEventListener('touchstart', (e) => {
    if (!host.contains(e.target)) return;
    widenFigureHits();
    touchActive = true; clearTimeout(touchIdleTimer);
    touchPressId = null; lpFired = false; cancelLp();
    tap = null; nativeClick = false;
    if (e.touches.length !== 1) return;          // pinch → bukan tekan lama / tap
    const t = e.touches[0];
    lpStart = { x: t.clientX, y: t.clientY };
    tap = { x: t.clientX, y: t.clientY, t: performance.now(), target: e.target };
    lpTimer = setTimeout(() => {
      lpTimer = null;
      // Sedang menggambar: tekan lama bukan menu (desktop: klik kanan membatalkan gambar — terlalu
      // mudah terpicu tak sengaja dengan jari).
      if (inProgressId != null || touchPressId == null) return;
      const o = chart.getOverlayById(touchPressId);
      if (!o || DRAW_DEFAULT[o.name] === undefined) return;
      lpFired = true;
      openObjMenu(o, lpStart.x, lpStart.y);
    }, LONG_PRESS_MS);
  }, { capture: true, passive: true });

  window.addEventListener('touchmove', (e) => {
    if (!lpStart) return;
    const t = e.touches[0];
    if (!t || e.touches.length !== 1) { cancelLp(); tap = null; return; }
    if (Math.hypot(t.clientX - lpStart.x, t.clientY - lpStart.y) > LONG_PRESS_MOVE) { cancelLp(); tap = null; }
  }, { capture: true, passive: true });

  const end = (e) => {
    cancelLp();
    if (e.touches && e.touches.length) { tap = null; return; }
    const tp = tap; tap = null;
    if (e.type === 'touchend' && tp && !lpFired && performance.now() - tp.t < LONG_PRESS_MS) {
      // setTimeout: click asli (bila ada) menyusul touchend secara sinkron di event loop yang sama
      setTimeout(() => {
        if (nativeClick || !tp.target.isConnected) return;
        tp.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window,
          clientX: tp.x, clientY: tp.y, button: 0, detail: 1 }));
      }, 0);
    }
    // Menu baru terbuka: telan click/mouse emulasi yang menyusul touchend — window 'click' menutup menu.
    if (lpFired && e.cancelable) e.preventDefault();
    clearTimeout(touchIdleTimer);
    // tap/double-tap klinecharts diproses DI touchend (setelah listener capture ini) → beri jeda.
    touchIdleTimer = setTimeout(() => { touchActive = false; touchPressId = null; }, 600);
  };
  window.addEventListener('touchend', end, { capture: true, passive: false });
  window.addEventListener('touchcancel', end, { capture: true, passive: false });

  window.addEventListener('click', (e) => { if (e.isTrusted && touchActive) nativeClick = true; }, true);

  // ---- butir 6: tap cepat ----
  window.addEventListener('touchstart', (e) => {
    try {
      if (!host.contains(e.target) || e.touches.length !== 1) return;
      const se = chart._chartEvent._event;
      if (!se || se._tapTimeoutId == null || !se._tapCoordinate || typeof se._resetTapTimeout !== 'function') return;
      const t = e.touches[0];
      if (Math.abs(t.pageX - se._tapCoordinate.x) + Math.abs(t.pageY - se._tapCoordinate.y) >= DBLTAP_SLOP_PX) se._resetTapTimeout();
    } catch (_) {}
  }, { capture: true, passive: true });

  // ---- butir 5: seret-untuk-gambar ----
  // Didaftarkan SETELAH listener tekan-lama/tap di atas (capture window, urutan pendaftaran) → state
  // tap sudah diperbarui, lalu stopImmediatePropagation di sini menahan klinecharts (listener-nya di
  // documentElement) tanpa memotong listener di atas.
  let dd = null;   // {x0,y0: client awal, lx,ly: posisi terakhir di plot, active}
  const kcEvents = () => {
    try { const ce = chart._chartEvent; return ce && ce._event && typeof ce.mouseClickEvent === 'function' && typeof ce.mouseMoveEvent === 'function' ? ce : null; }
    catch (_) { return null; }
  };
  const ddPx = (cx, cy) => { const r = host.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top }; };
  // Setara _makeCompatEvent SyntheticEvent klinecharts: x/y relatif kontainer chart.
  const ddEvent = (ce, cx, cy) => {
    const r = (ce._event._target || host).getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top, pageX: cx + window.scrollX, pageY: cy + window.scrollY, isTouch: true, preventDefault() {} };
  };
  // Posisi karet untuk onDrawing (js/draw-tools.js) — pointermove tak selalu ada (mis. TouchEvent sintetis).
  const ddPtr = (cx, cy) => { const p = ddPx(cx, cy); if (!inPlot(p.x, p.y)) return false; drawPtrPx = p; return true; };
  const progressInst = () => { try { const i = chart.getChartStore().getOverlayStore().getProgressInstanceInfo(); return i && i.instance; } catch (_) { return null; } };

  window.addEventListener('touchstart', (e) => {
    dd = null;
    if (!host.contains(e.target) || e.touches.length !== 1 || inProgressId == null || !kcEvents()) return;
    const t = e.touches[0], p = ddPx(t.clientX, t.clientY);
    if (!inPlot(p.x, p.y)) return;     // sumbu harga/waktu: biarkan klinecharts
    dd = { x0: t.clientX, y0: t.clientY, lx: t.clientX, ly: t.clientY, active: false };
    // Tekan lama klinecharts (500ms) = crosshair + batal tap → jari yang diam lama lalu diangkat tak
    // menanam titik. Selama menggambar matikan; timernya dipasang touchstart klinecharts (sesudah ini).
    setTimeout(() => { try { const se = chart._chartEvent._event; if (dd && se._clearLongTapTimeout) se._clearLongTapTimeout(); } catch (_) {} }, 0);
  }, { capture: true, passive: true });

  window.addEventListener('touchmove', (e) => {
    if (!dd) return;
    if (e.touches.length !== 1 || inProgressId == null) { dd = null; return; }   // pinch → klinecharts
    const ce = kcEvents(); if (!ce) { dd = null; return; }
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();          // jangan gulir halaman
    const t = e.touches[0];
    if (!dd.active) {
      if (Math.hypot(t.clientX - dd.x0, t.clientY - dd.y0) <= LONG_PRESS_MOVE) return;
      dd.active = true;
      const o = progressInst();
      if (o && typeof o.isStart === 'function' && o.isStart()) {   // belum ada titik → titik pertama di posisi awal
        ddPtr(dd.x0, dd.y0);
        ce.mouseClickEvent(ddEvent(ce, dd.x0, dd.y0));
      }
    }
    if (ddPtr(t.clientX, t.clientY)) { dd.lx = t.clientX; dd.ly = t.clientY; }
    if (inProgressId == null) return;               // tool 1 titik: sudah jadi oleh titik pertama
    ce.mouseMoveEvent(ddEvent(ce, dd.lx, dd.ly));
  }, { capture: true, passive: false });

  const ddEnd = (e) => {
    const d = dd; dd = null;
    if (!d || !d.active) return;                    // tap/goyang kecil → jalur tap klinecharts
    // klinecharts tak ikut menanam (tap) dan tak melempar chart (fling: touchend < 200ms sejak
    // touchstart dgn jarak dari _startScrollCoordinate ≠ 0 → scroll beruntun).
    try { const ce = chart._chartEvent; ce._event._cancelTap = true; ce._startScrollCoordinate = null; } catch (_) {}
    if (e.type !== 'touchend' || inProgressId == null) return;
    const ce = kcEvents(); if (!ce) return;
    ddPtr(d.lx, d.ly);
    ce.mouseClickEvent(ddEvent(ce, d.lx, d.ly));
  };
  window.addEventListener('touchend', ddEnd, { capture: true, passive: false });
  window.addEventListener('touchcancel', ddEnd, { capture: true, passive: false });

  // Android memicu contextmenu ASLI dari tekan lama → handler desktop (js/context-menu.js) akan
  // membuka menu chart di atas menu objek kita. Sentuhan diurus di atas; redam yang asli.
  window.addEventListener('contextmenu', (e) => {
    if (touchActive && e.isTrusted && host.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
})();
