// TOOL_SPEC — tabel EKSPEKTASI untuk semua tool drawing. Satu sumber kebenaran; test
// mengiterasi tabel ini, bukan menuliskan ulang daftar tool di tiap spec.
//
// Ini spec, bukan cerminan kode: kolom `anchor` menyatakan bagaimana tool SEHARUSNYA
// menambatkan sumbu X. Keputusan desain (docs/superpowers/specs/2026-07-25-e2e-ui-drawing-design.md):
// semua tool wajib presisi sub-bar (preview == final, mendarat di titik klik), KECUALI tool
// yang penambatan-per-bar-nya memang disengaja dan beralasan di kode:
//   - verticalStraightLine — penanda waktu harus = waktu candle yang diklik (index.html pra-Fase-2:590)
//   - longPosition / shortPosition — entry harus mendarat di center candle terpilih,
//     snapTimeToBar eksplisit dengan alasan tertulis (index.html pra-Fase-2:3408-3412)
//
// clicks      = jumlah klik untuk menyelesaikan objek (TERVERIFIKASI lewat penemuan otomatis
//               atas ke-24 tool, termasuk 9 overlay built-in klinecharts).
// pointsAfter = jumlah titik SETELAH onDrawEnd. Sebagian tool mengembang: rect & fib3 → 8
//               titik (expandBox, index.html pra-Fase-2:796), posisi → 6 titik (expandPosition,
//               index.html pra-Fase-2:3397). Karena itu parity/landing dibandingkan lewat pencocokan
//               titik TERDEKAT, bukan per-indeks.
// anchor      = 'center' (X WAJIB tepat di tengah candle terdekat dari titik klik, ≤1px; Y bebas ≤1px)
//               | 'bar' (boleh snap ke bar terdekat, toleransi longgar ½ bar)
//               | 'subbar' (≤1px dari titik klik — kontrak lama, kini tak dipakai tool mana pun)
//               PEMBALIKAN KEBIJAKAN 2026-11-20: atas permintaan pengguna (perilaku ala TradingView),
//               semua tool yang dulu 'subbar' kini men-snap X ke tengah candle — saat menggambar,
//               menyeret ujung, maupun menggeser badan (barAnchorFromPx/lockPx, js/util.js &
//               js/draw-constrain.js). Y tetap bebas.
// text        = null | 'modal' | 'modal+inline' (DM_TEXT_OBJS / ADDTEXT_CLICK, js/draw-style-modal.js)
//               'line' = teks pada garis (LINE_TEXT, js/draw-text-style.js). Tab awal dialog = tab terakhir
//                        yang dipakai, global (DM_TAB_KEY, js/draw-style-modal.js), bukan per tool
//               'aux'  = sama dgn 'line' utk objek yang intinya bukan garis: Fib & penanda panah (AUX_TEXT)
// inline      = true → undangan "Add text" di canvas; klik kedua di situ = editor inline (ADDTEXT_CLICK)
// fill        = true → tab Style punya Background (warna + opacity) (FILL_OBJS, js/draw-style-modal.js)
// autoEditor  = true bila editor teks inline terbuka sendiri setelah objek jadi
//               (applyTextInput → editTextOverlay, index.html pra-Fase-2:3306) → test wajib menutupnya.
// persist     = ada di PERSIST_DRAW (index.html pra-Fase-2:3158) → wajib bertahan setelah reload.
// coords      = bentuk tab Coordinates (COORD_SPEC, js/draw-coords.js): 'points' (Price+Bar per
//               titik) | 'price' (harga saja — sumbu X tak bermakna) | 'bar' (nomor bar saja) |
//               'hray' (satu harga + dua nomor bar) | 'box' (2 sudut turunan dari 8 titik) |
//               null (tak punya tab Coordinates). Acuan TradingView: sumbu X di tab ini adalah
//               NOMOR BAR, bukan tanggal (tradingview.com/support/solutions/43000518095-trend-line).
// settings    = 'modal' (double-click → modal Style|Text) | 'pospopup' (long/shortPosition
//               dialihkan ke showPosPopup, index.html pra-Fase-2:5573) | null (tak ada di DRAW_DEFAULT
//               index.html pra-Fase-2:715 → memang tak punya panel setting).

const TOOL_SPEC = [
  // ---- Trend Lines ----
  { name: 'trendline', group: 'trend', groupTitle: 'Trend tools', title: 'Trend Line', clicks: 2, pointsAfter: 2, anchor: 'center', text: 'modal+inline', settings: 'modal', coords: 'points', persist: true, sc: 'T' },
  { name: 'rayLine', inline: true, group: 'trend', groupTitle: 'Trend tools', title: 'Ray', clicks: 2, pointsAfter: 2, anchor: 'center', text: 'line', settings: 'modal', coords: 'points', persist: true, sc: 'Y', builtin: true },
  { name: 'straightLine', inline: true, group: 'trend', groupTitle: 'Trend tools', title: 'Extended Line', clicks: 2, pointsAfter: 2, anchor: 'center', text: 'line', settings: 'modal', coords: 'points', persist: true, sc: 'E', builtin: true },
  { name: 'horizontalStraightLine', inline: true, group: 'trend', groupTitle: 'Trend tools', title: 'Horizontal Line', clicks: 1, pointsAfter: 1, anchor: 'center', text: 'line', settings: 'modal', coords: 'price', persist: true, sc: 'H' },
  // Horizontal Ray: 1 klik = 1 jangkar, sinar selalu ke kanan (TradingView). Muatan lama 2 titik
  // (klik ke-2 = penentu arah, Y diabaikan) tetap dirender — lihat tests/drawing/92-hray-one-click.
  { name: 'horizontalRayLine', group: 'trend', groupTitle: 'Trend tools', title: 'Horizontal Ray', sc: 'J', clicks: 1, pointsAfter: 1, anchor: 'center', text: 'line', settings: 'modal', coords: 'hray', persist: true, builtin: true },
  { name: 'verticalStraightLine', inline: true, group: 'trend', groupTitle: 'Trend tools', title: 'Vertical Line', clicks: 1, pointsAfter: 1, anchor: 'bar', anchorWhy: 'penanda waktu = waktu candle yang diklik (index.html pra-Fase-2:590)', text: 'line', settings: 'modal', coords: 'bar', persist: true, sc: 'V' },
  // Cross Line (TV ⌥C): 1 klik, waktu = candle (BAR_ANCHOR spt Vertical Line), tanpa teks & alert.
  { name: 'crossLine', group: 'trend', groupTitle: 'Trend tools', title: 'Cross Line', clicks: 1, pointsAfter: 1, anchor: 'bar', anchorWhy: 'garis vertikalnya = waktu candle yang diklik (sama dgn Vertical Line)', text: null, settings: 'modal', coords: 'hray', persist: true, sc: 'C' },
  { name: 'priceLine', group: 'trend', groupTitle: 'Trend tools', title: 'Price Line', clicks: 1, pointsAfter: 1, anchor: 'center', text: 'line', settings: 'modal', coords: 'price', persist: true, builtin: true },

  // ---- Channels ----
  { name: 'parallelStraightLine', group: 'trend', groupTitle: 'Trend tools', title: 'Parallel Channel', clicks: 3, pointsAfter: 3, anchor: 'center', text: 'line', settings: 'modal', coords: 'points', persist: true, builtin: true, fill: true },
  { name: 'priceChannelLine', group: 'trend', groupTitle: 'Trend tools', title: 'Price Channel', clicks: 3, pointsAfter: 3, anchor: 'center', text: 'line', settings: 'modal', coords: 'points', persist: true, builtin: true, fill: true },

  // ---- Pitchforks ---- (js/draw-pitchfork.js; dialog TV: Style/Coordinates/Visibility, tanpa Text)
  { name: 'pitchfork', group: 'trend', groupTitle: 'Trend tools', title: 'Pitchfork', clicks: 3, pointsAfter: 3, anchor: 'center', text: null, settings: 'modal', coords: 'points', persist: true },
  { name: 'schiffPitchfork', group: 'trend', groupTitle: 'Trend tools', title: 'Schiff Pitchfork', clicks: 3, pointsAfter: 3, anchor: 'center', text: null, settings: 'modal', coords: 'points', persist: true },
  { name: 'modifiedSchiffPitchfork', group: 'trend', groupTitle: 'Trend tools', title: 'Modified Schiff Pitchfork', clicks: 3, pointsAfter: 3, anchor: 'center', text: null, settings: 'modal', coords: 'points', persist: true },
  { name: 'insidePitchfork', group: 'trend', groupTitle: 'Trend tools', title: 'Inside Pitchfork', clicks: 3, pointsAfter: 3, anchor: 'center', text: null, settings: 'modal', coords: 'points', persist: true },

  // ---- Fibonacci ----
  { name: 'fib3', group: 'fib', groupTitle: 'Gann and Fibonacci tools', title: 'Fib Retracement', clicks: 2, pointsAfter: 8, anchor: 'center', text: 'aux', settings: 'modal', coords: 'box', persist: true, sc: 'F' },
  { name: 'fibExtension', group: 'fib', groupTitle: 'Gann and Fibonacci tools', title: 'Trend-Based Fib Extension', clicks: 3, pointsAfter: 3, anchor: 'center', text: 'aux', settings: 'modal', coords: 'points', persist: true },
  { name: 'fibTimeZone', group: 'fib', groupTitle: 'Gann and Fibonacci tools', title: 'Fib Time Zone', clicks: 2, pointsAfter: 2, anchor: 'center', text: null, settings: 'modal', coords: 'points', persist: true },
  { name: 'fibonacciLine', group: 'fib', groupTitle: 'Gann and Fibonacci tools', title: 'Fib Line', clicks: 2, pointsAfter: 2, anchor: 'center', text: 'aux', settings: 'modal', coords: 'points', persist: true, builtin: true },

  // ---- Shapes ----
  { name: 'arrow', inline: true, group: 'shapes', groupTitle: 'Geometric shapes', title: 'Arrow', clicks: 2, pointsAfter: 2, anchor: 'center', text: 'line', settings: 'modal', coords: 'points', persist: true },
  { name: 'arrowMarkUp', group: 'shapes', groupTitle: 'Geometric shapes', title: 'Arrow Mark Up', clicks: 1, pointsAfter: 1, anchor: 'center', text: 'aux', settings: 'modal', coords: 'points', persist: true },
  { name: 'arrowMarkDown', group: 'shapes', groupTitle: 'Geometric shapes', title: 'Arrow Mark Down', clicks: 1, pointsAfter: 1, anchor: 'center', text: 'aux', settings: 'modal', coords: 'points', persist: true },
  { name: 'rect', group: 'shapes', groupTitle: 'Geometric shapes', title: 'Rectangle', clicks: 2, pointsAfter: 8, anchor: 'center', text: 'modal+inline', fill: true, settings: 'modal', coords: 'box', persist: true, sc: 'R', scShift: true },
  { name: 'circle', inline: true, group: 'shapes', groupTitle: 'Geometric shapes', title: 'Circle', clicks: 2, pointsAfter: 2, anchor: 'center', text: 'modal', fill: true, settings: 'modal', coords: 'points', persist: true, sc: 'O' },
  { name: 'ellipse', inline: true, group: 'shapes', groupTitle: 'Geometric shapes', title: 'Ellipse', clicks: 3, pointsAfter: 4, clickAxes: ['xy', 'xy', 'none'], dragIdx: 1, anchor: 'center', text: 'modal', fill: true, settings: 'modal', coords: null, persist: true },

  // ---- Patterns ---- (js/draw-patterns.js; dialog TV: Style/Coordinates/Visibility, tanpa Text)
  { name: 'xabcd', group: 'patterns', groupTitle: 'Patterns', title: 'XABCD Pattern', clicks: 5, pointsAfter: 5, anchor: 'center', text: null, settings: 'modal', coords: 'points', persist: true, fill: true },
  { name: 'abcd', group: 'patterns', groupTitle: 'Patterns', title: 'ABCD Pattern', clicks: 4, pointsAfter: 4, anchor: 'center', text: null, settings: 'modal', coords: 'points', persist: true },

  // ---- Positions ----
  { name: 'longPosition', group: 'positions', groupTitle: 'Forecasting and measurement tools', title: 'Long Position', clicks: 1, pointsAfter: 6, anchor: 'bar', anchorWhy: 'entry mendarat di center candle terpilih (index.html pra-Fase-2:3408-3412)', text: null, settings: 'pospopup', coords: null, persist: true },
  { name: 'shortPosition', group: 'positions', groupTitle: 'Forecasting and measurement tools', title: 'Short Position', clicks: 1, pointsAfter: 6, anchor: 'bar', anchorWhy: 'entry mendarat di center candle terpilih (index.html pra-Fase-2:3408-3412)', text: null, settings: 'pospopup', coords: null, persist: true },
  // Anchored VWAP (js/draw-avwap.js): 1 klik, jangkar = waktu candle saja; harga titik = VWAP (bukan klik) → clickAxes x.
  { name: 'anchoredVwap', group: 'positions', groupTitle: 'Forecasting and measurement tools', title: 'Anchored VWAP', clicks: 1, pointsAfter: 1, clickAxes: ['x'], anchor: 'bar', anchorWhy: 'jangkar = waktu candle yang diklik (TV: hanya waktu)', text: null, settings: 'modal', coords: 'bar', persist: true },
  { name: 'dateRange', group: 'positions', groupTitle: 'Forecasting and measurement tools', title: 'Date Range', clicks: 2, pointsAfter: 2, anchor: 'center', text: 'line', fill: true, settings: 'modal', coords: 'points', persist: true },

  // ---- Measure ----
  // Ephemeral: tak tersimpan (persist:false), tak punya panel setting (tak ada di DRAW_DEFAULT),
  // dan dibuang oleh Esc / klik lain / arm tool lain / ganti TF-instrumen. Flag `ephemeral`
  // menandai itu untuk test yang mensyaratkan objek tetap hidup setelah gestur lain.
  { name: 'measure', group: 'measure', groupTitle: 'Measure', title: 'Measure', clicks: 2, pointsAfter: 2, anchor: 'center', text: null, settings: null, coords: null, persist: false, ephemeral: true, sc: 'M' },

  // ---- Text ----
  { name: 'text', group: 'text', groupTitle: 'Annotation tools', title: 'Text', clicks: 1, pointsAfter: 1, anchor: 'center', text: 'modal', autoEditor: true, settings: 'modal', coords: null, persist: true, sc: 'X' },
  { name: 'callout', group: 'text', groupTitle: 'Annotation tools', title: 'Callout', clicks: 2, pointsAfter: 2, anchor: 'center', text: 'modal+inline', fill: true, autoEditor: true, settings: 'modal', coords: 'points', persist: true },
  // simpleAnnotation ("Annotation") & simpleTag ("Tag") DITARIK dari rail 2026-07-27 (Temuan 3),
  // jadi keduanya keluar dari tabel ini — bukan karena testnya rewel, tapi karena tool-nya tak ada
  // lagi di UI. Keduanya overlay bawaan klinecharts yang menandai semua figure-nya
  // `ignoreEvent:true` → sekali tergambar tak bisa di-hover/dipilih/di-drag/dihapus lewat klik.
  // Tak diperbaiki karena redundan (simpleTag ≈ priceLine, simpleAnnotation ≈ callout/arrowMark).
  // Penjaga agar tak diam-diam kembali: tests/drawing/50-rail.spec.js describe "tool yang ditarik".
];
// Nama tool yang sengaja DITARIK dari UI. Dipakai penjaga di 50-rail.spec.js — ditaruh di sini
// supaya satu file tetap jadi sumber kebenaran soal "tool apa yang ada & tak ada".
const RETIRED_TOOLS = [
  { name: 'simpleAnnotation', title: 'Annotation', why: 'figure ber-ignoreEvent → tak bisa dijangkau; redundan dgn callout/arrowMark' },
  { name: 'simpleTag', title: 'Tag', why: 'figure ber-ignoreEvent → tak bisa dijangkau; redundan dgn priceLine' },
];

// Tool di rail yang SENGAJA di luar TOOL_SPEC: jumlah kliknya tak tetap (selesai lewat double-click
// / Esc, atau goresan drag), sedangkan seluruh tes generik (parity, landing, drag, modal) mengandaikan N klik lalu objek
// selesai sendiri. Masing-masing punya spec sendiri. `after` = judul tool sebelumnya di flyout grupnya.
const VARIADIC_TOOLS = [
  { name: 'path', group: 'shapes', title: 'Path', after: 'Rectangle', spec: 'tests/smoke/path-tool.spec.js' },
  // Brush/Highlighter: bukan soal jumlah klik, tapi dua asumsi suite generik yang SENGAJA dilanggar
  // (perilaku TV): tak ada overlay in-progress saat armed (armTool menunggu inProgressId), dan tool
  // TETAP armed setelah objek jadi. `after: null` = paling depan (seksi Brushes di flyout TV).
  { name: 'brush', group: 'shapes', title: 'Brush', after: null, spec: 'tests/smoke/brush-tool.spec.js' },
  { name: 'highlighter', group: 'shapes', title: 'Highlighter', after: 'Brush', spec: 'tests/smoke/brush-tool.spec.js' },
];

// Mode cursor (bukan overlay — mengubah crosshair global, index.html pra-Fase-2:3509).
const CURSOR_MODES = [
  { name: 'cross', title: 'Cross', crosshair: true, line: true },
  { name: 'dot', title: 'Dot', crosshair: true, line: false },
  { name: 'arrow', title: 'Arrow (no crosshair)', crosshair: false, line: false },
  { name: 'eraser', title: 'Eraser (click object to delete)', crosshair: true, line: true },
];

// Toleransi pixel. Y selalu ketat: tak ada tool yang boleh men-snap harga (kecuali magnet ON).
const TOL_SUBBAR_PX = 1.0;
const TOL_Y_PX = 1.0;

/** Toleransi X untuk satu tool, mengingat barSpace saat itu. */
function tolX(spec, barSpacePx) {
  return spec.anchor === 'bar' ? barSpacePx / 2 + 1 : TOL_SUBBAR_PX;
}

/** Tool yang X-nya wajib mendarat TEPAT di tengah candle (target ukur = center terdekat). */
const snapsCenter = (spec) => spec.anchor === 'center';

/** Sumbu klik ke-i yang bermakna: 'xy' (default), 'x', atau 'y'. */
// clickAxes[i] = sumbu klik ke-i yang dinilai: 'xy' (default) | 'x' | 'none'. 'none' = titik klik itu
// hanya menentukan besaran turunan, tak mendarat di titik klik — mis. klik ke-3 Ellipse (TradingView)
// diproyeksikan ke garis tegak lurus sumbu; ketepatannya dinilai di tests/drawing/93-ellipse-3click.
// dragIdx = indeks handle yang dipakai uji "titik yang diseret mendarat di kursor" (default: sudut).
function axisOf(spec, i) {
  return (spec.clickAxes && spec.clickAxes[i]) || 'xy';
}

const byName = (n) => TOOL_SPEC.find((t) => t.name === n);
const inGroup = (g) => TOOL_SPEC.filter((t) => t.group === g);
const withShortcut = () => TOOL_SPEC.filter((t) => t.sc);
const multiPoint = () => TOOL_SPEC.filter((t) => t.clicks > 1);

module.exports = { TOOL_SPEC, RETIRED_TOOLS, VARIADIC_TOOLS, CURSOR_MODES, TOL_SUBBAR_PX, TOL_Y_PX, tolX, snapsCenter, axisOf, byName, inGroup, withShortcut, multiPoint };
