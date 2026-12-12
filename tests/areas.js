// Peta KATEGORI tes: file sumber → spec yang perlu dijalankan saat file itu berubah.
// Dipakai scripts/test-affected.js (lokal sebelum PR — PR tak menjalankan CI). Suite PENUH dijalankan workflow
// Release sebelum go-live — jaring pengaman bila peta ini meleset (lihat CLAUDE.md "Verifikasi").
//
// Aturan pemilihan:
//  - file inti (util.js, state.js, index.html, …) → area `coreEngine`/`corePage`: wakil tiap area, BUKAN
//    suite penuh. Suite penuh cukup sekali, di workflow Release (dulu jalan 2x: laptop ±30 mnt + Release).
//  - file yang cocok `SKIP` (Go, docs, deploy) → tak memicu e2e apa pun.
//  - file sumber lain → union `specs` semua area yang `src`-nya cocok. Satu file boleh masuk
//    beberapa area (mis. modal bersama di css/order-panel.css).
//  - file spec yang berubah → ikut dijalankan sendiri.
//  - file yang TAK cocok di mana pun → suite penuh (arah aman: file baru tak diam-diam dilewati).
//    tests/smoke/test-areas.spec.js menjaga setiap js/*.js, css/*.css & spec terpetakan.
//  - `ALWAYS` selalu ikut (penjaga integritas pemuatan modul, murah).
//  - tests/areas.js & scripts/test-affected.js → tests/smoke/test-areas.spec.js (penjaga peta).
//  - Go & mekanisme rilis tak memicu e2e, tapi memicu go test / uji penjaga rilis (CHECKS di skrip).
//
// Glob: `*` = apa pun kecuali '/', `**` = apa pun termasuk '/'.

const ALWAYS = ['tests/smoke/boot-integrity.spec.js', 'tests/smoke/module-hygiene.spec.js',
  'tests/smoke/test-areas.spec.js'];   // penjaga peta ini sendiri — tanpa browser, ~1 dtk

// testdata/** = data tes Go (indmath_test.go); node_modules = symlink di git worktree (untracked → dulu memicu suite penuh).
const SKIP = ['**/*.go', 'go.mod', 'go.sum', 'vendor/**', 'internal/**', 'testdata/**', 'node_modules', 'docs/**', '**/*.md',
  'deploy/**', 'deploy.sh', 'Dockerfile', 'assets/**', 'scripts/**', '.github/**', '.gitignore',
  'tests/areas.js', 'tests/build-gallery.js', 'tests/helpers/gallery.js', 'tests/integration/**'];

const DRAW_SMOKE = [
  'aux-text', 'brush-tool', 'chart-draw-guard', 'coords-tab', 'date-range', 'draw-cross-tf', 'draw-tf-switch-h1-m5', 'draw-groups',
  'fib-extension', 'fib-level-text', 'fib-levels-modal', 'group-hotkey', 'groups', 'keep-drawing', 'line-text', 'lock-drawing',
  'marquee', 'measure', 'multi-copy', 'multi-select', 'nested-groups', 'object-tree-dnd', 'object-tree',
  'objtree-other-symbols', 'objtree-search', 'path-tool', 'position-inputs', 'position-sltp-input',
  'position-style', 'shape-fill-text', 'text-pane', 'alert-modal', 'keyboard-nav', 'arrow-nudge',
  'nav-hotkeys', 'alt-hotkeys', 'touch-draw', 'mobile-chart-menu',
].map((n) => `tests/smoke/${n}.spec.js`);

const AREAS = {
  // inti mesin chart (waktu/anchor, state, render, muat data) + harness tes: dipakai semua area, jadi
  // yang dijalankan wakilnya. Jangan masukkan tests/drawing/** utuh: itu ±2/3 suite penuh.
  coreEngine: {
    src: ['js/util.js', 'js/state.js', 'js/constants.js', 'js/render.js', 'js/chart-init.js', 'js/load-chart.js',
      'playwright.config.js', 'package.json', 'package-lock.json',
      'tests/helpers/app.js', 'tests/fixtures/**', 'tests/static-server.js', 'tests/global-*.js'],
    specs: ['tests/chart/**', 'tests/trading/**', 'tests/smoke/areas.spec.js', 'tests/smoke/draw-*tf*.spec.js',
      'tests/smoke/monthly-bars.spec.js', 'tests/smoke/weekly-label.spec.js', 'tests/smoke/gapless-candles.spec.js', 'tests/smoke/load-race.spec.js',
      'tests/smoke/candles-upstream-error.spec.js', 'tests/smoke/price-axis-stable.spec.js',
      'tests/smoke/replay-*.spec.js', 'tests/smoke/measure.spec.js', 'tests/smoke/ind-tv.spec.js',
      'tests/drawing/00-harness.spec.js', 'tests/drawing/30-interaction.spec.js',
      'tests/drawing/33-anchor-drag-both-axes.spec.js', 'tests/drawing/60-magnet-tf.spec.js',
      'tests/drawing/85-draw-did.spec.js', 'tests/drawing/87-beyond-loaded-range.spec.js',
      'tests/drawing/98-vertical-alert.spec.js'],
  },
  // inti halaman (markup, boot, state bersama, token & tata letak CSS): panel, modal, rail.
  corePage: {
    src: ['index.html', 'js/boot.js', 'js/state.js', 'js/constants.js', 'css/tokens.css', 'css/layout.css', 'manifest.json', 'sw.js'],
    specs: ['tests/smoke/areas.spec.js', 'tests/smoke/ui-layout-audit.spec.js', 'tests/smoke/no-page-hscroll.spec.js',
      'tests/smoke/pwa.spec.js', 'tests/smoke/auth-gate.spec.js', 'tests/smoke/*-modal.spec.js', 'tests/smoke/toast.spec.js',
      'tests/smoke/shortcuts-help.spec.js', 'tests/smoke/data-window.spec.js', 'tests/smoke/object-tree.spec.js',
      'tests/smoke/watchlist-quotes.spec.js', 'tests/drawing/00-harness.spec.js', 'tests/drawing/50-rail.spec.js'],
  },
  // halaman publik: landing `/`, `/privacy` (pages.go). Aset di site/ (BUKAN js/ & css/: itu modul
  // aplikasi chart — boot-integrity mewajibkan tiap js/*.js termuat di /chart).
  landing: {
    src: ['landing.html', 'privacy.html', 'site/**'],
    specs: ['tests/smoke/landing.spec.js'],
  },
  indicator: {
    // draw-style-modal/draw-object-tree/switch-tf: helper Visibility on intervals dipakai bersama indikator.
    src: ['js/ind-tv.js', 'js/indicators.js', 'tests/helpers/tv-ref.js',
      'js/draw-style-modal.js', 'js/draw-object-tree.js', 'js/switch-tf.js'],
    specs: ['tests/smoke/ind-*.spec.js', 'tests/smoke/indicator-editor-modal.spec.js',
      'tests/chart/11-price-scale.spec.js', 'tests/smoke/ui-layout-audit.spec.js', 'tests/smoke/areas.spec.js'],
  },
  // inti drawing (tool, pointer, anchor, persist, undo, overlay): dipakai SEMUA tes gambar.
  // File draw-*.js baru sengaja tak di-glob: belum terpetakan → suite penuh sampai ditaruh di
  // sub-kategori yang tepat di bawah (dijaga test-areas.spec.js).
  drawing: {
    src: ['js/draw-tools.js', 'js/draw-pointer.js', 'js/draw-anchor.js', 'js/draw-persist.js', 'js/draw-sync.js',
      'js/draw-did.js', 'js/draw-undo.js', 'js/draw-catalog.js', 'js/draw-rail.js', 'js/draw-constrain.js',
      'js/draw-brush.js', 'js/draw-pitchfork.js', 'js/draw-patterns.js', 'js/draw-avwap.js', 'js/draw-fib-timezone.js', 'js/draw-hover-cursor.js', 'js/draw-obj-menu.js', 'js/overlays-custom.js',
      'js/box-resize.js', 'js/magnet-temp.js', 'js/measure.js', 'js/chart-draw-guard.js', 'js/click-guard.js',
      'js/context-menu.js', 'js/keyboard.js', 'js/touch-input.js', 'css/drawing.css', 'tests/helpers/draw.js', 'tests/helpers/spec.js'],
    specs: ['tests/drawing/**', ...DRAW_SMOKE],
  },
  // kelola objek: Object Tree, grup, urutan, seleksi ganda, kunci, salin/klon.
  drawObjects: {
    src: ['js/draw-object-tree.js', 'js/draw-groups.js', 'js/draw-zorder.js', 'js/draw-multi-select.js',
      'js/draw-marquee.js', 'js/draw-lock.js', 'js/draw-copy-paste.js', 'js/draw-clone.js'],
    specs: ['tests/smoke/object-tree*.spec.js', 'tests/smoke/objtree-*.spec.js', 'tests/smoke/*groups.spec.js',
      'tests/smoke/group-hotkey.spec.js', 'tests/smoke/multi-*.spec.js', 'tests/smoke/marquee.spec.js',
      'tests/smoke/lock-drawing.spec.js', 'tests/smoke/draw-cross-tf.spec.js', 'tests/drawing/81-clone-drag.spec.js',
      'tests/drawing/83-copy-paste.spec.js', 'tests/drawing/88-*.spec.js', 'tests/drawing/89-drag-selects.spec.js'],
  },
  // modal Settings objek gambar: tab Style/Text/Coordinates/Visibility, template.
  drawModal: {
    src: ['js/draw-style-modal.js', 'js/draw-style.js', 'js/draw-text-style.js', 'js/draw-text-editor.js', 'js/fib-level-text.js',
      'js/draw-coords.js', 'js/draw-templates.js'],
    specs: ['tests/smoke/text-pane.spec.js', 'tests/smoke/line-text.spec.js', 'tests/smoke/aux-text.spec.js',
      'tests/smoke/shape-fill-text.spec.js', 'tests/smoke/fib-level*.spec.js', 'tests/smoke/coords-tab.spec.js',
      'tests/smoke/position-*.spec.js', 'tests/smoke/path-tool.spec.js', 'tests/smoke/object-tree.spec.js',
      'tests/smoke/ui-layout-audit.spec.js', 'tests/drawing/4*.spec.js', 'tests/drawing/95-draw-templates.spec.js',
      'tests/drawing/96-text-anchor.spec.js', 'tests/drawing/88-obj-context-menu.spec.js'],
  },
  drawPosition: {
    src: ['js/draw-position-*.js'],
    specs: ['tests/smoke/position-*.spec.js', 'tests/smoke/pos-confirm-modal.spec.js', 'tests/drawing/32-position-handles.spec.js',
      'tests/drawing/94-position-limit-order.spec.js', 'tests/drawing/101-position-alert.spec.js', 'tests/trading/**'],
  },
  drawAlert: {
    src: ['js/draw-alert.js', 'js/alert-notify.js', 'js/ind-alert.js'],
    specs: ['tests/smoke/alert-modal.spec.js', 'tests/smoke/alert-notify.spec.js', 'tests/smoke/ind-alert.spec.js', 'tests/smoke/alert-trigger.spec.js', 'tests/drawing/86-alert-garis.spec.js', 'tests/drawing/97-fib-alert.spec.js',
      'tests/drawing/98-vertical-alert.spec.js', 'tests/drawing/101-position-alert.spec.js'],
  },
  chart: {
    src: ['js/chart-*.js', 'js/bar-*.js', 'js/forming-candle.js', 'js/history-load.js', 'js/price-scale.js',
      'js/price-stream.js', 'js/live-refresh.js', 'js/switch-tf.js', 'js/tf-bar.js', 'js/countdown.js',
      'js/timezone.js', 'js/go-to-date.js', 'js/ny-time.js', 'js/multi-chart.js', 'js/instrument-picker.js', 'css/chart.css',
      'tests/helpers/chart.js'],
    specs: ['tests/chart/**', 'tests/smoke/candle-tooltip.spec.js', 'tests/smoke/candles-upstream-error.spec.js',
      'tests/smoke/gapless-candles.spec.js', 'tests/smoke/load-race.spec.js', 'tests/smoke/monthly-bars.spec.js', 'tests/smoke/weekly-label.spec.js',
      'tests/smoke/price-axis-stable.spec.js', 'tests/smoke/chart-settings-modal.spec.js',
      'tests/smoke/draw-cross-tf.spec.js', 'tests/smoke/draw-tf-switch-h1-m5.spec.js', 'tests/smoke/chart-draw-guard.spec.js', 'tests/smoke/areas.spec.js'],
  },
  replay: {
    src: ['js/replay-*.js', 'css/replay.css'],
    specs: ['tests/smoke/replay-*.spec.js', 'tests/trading/**', 'tests/chart/13-*.spec.js'],
  },
  trading: {
    src: ['js/order-*.js', 'js/broker-paper.js', 'js/positions-onchart.js', 'js/sizing-pnl.js', 'js/sltp-draft.js',
      'js/trades-panel.js', 'js/stats-journal.js', 'js/analytics.js', 'css/order-panel.css', 'css/panel.css'],
    specs: ['tests/trading/**', 'tests/smoke/replay-order.spec.js', 'tests/smoke/pos-confirm-modal.spec.js',
      'tests/smoke/analytics-modal.spec.js', 'tests/smoke/toast.spec.js', 'tests/smoke/areas.spec.js',
      'tests/smoke/ui-layout-audit.spec.js'],
  },
  // modal .dmodal & panel dipakai bersama gambar/indikator → css-nya memicu area itu juga.
  sharedModal: {
    src: ['css/order-panel.css', 'css/panel.css', 'css/controls.css'],
    specs: ['tests/smoke/indicator-editor-modal.spec.js', 'tests/smoke/ind-*.spec.js',
      'tests/smoke/fib-levels-modal.spec.js', 'tests/smoke/text-pane.spec.js', 'tests/smoke/coords-tab.spec.js',
      'tests/drawing/40-modal-text.spec.js', 'tests/drawing/41-modal-coords.spec.js', 'tests/smoke/ui-layout-audit.spec.js'],
  },
  shell: {
    src: ['js/auth-*.js', 'js/theme.js', 'js/toast.js', 'js/shortcuts-help.js', 'js/data-window.js', 'js/rail-fold.js', 'js/watchlist.js', 'js/news-notify.js',
      'css/sidebar.css', 'css/news.css', 'css/controls.css', 'css/polish.css', 'css/mobile.css', 'tests/helpers/ui-audit.js'],
    specs: ['tests/smoke/auth-gate.spec.js', 'tests/smoke/toast.spec.js', 'tests/smoke/shortcuts-help.spec.js', 'tests/smoke/data-window.spec.js',
      'tests/smoke/mobile-layout.spec.js',
      'tests/smoke/ui-layout-audit.spec.js', 'tests/smoke/areas.spec.js', 'tests/smoke/no-page-hscroll.spec.js',
      'tests/smoke/analytics-modal.spec.js', 'tests/smoke/watchlist-quotes.spec.js'],
  },
};

module.exports = { ALWAYS, SKIP, AREAS };
