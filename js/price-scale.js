// ===================== skala harga (sumbu Y) =====================
//
// Wheel di atas SUMBU harga = skala harga (meregang/memampatkan), persis hasil klik-drag di
// sumbu. Wheel di area plot tetap zoom-waktu bawaan KLineCharts. Shift+wheel di mana pun juga
// men-skala harga (jalan pintas untuk yang tak mau menggeser kursor ke sumbu).
//
// KLineCharts 9.8.10 tak punya API zoom-harga di permukaan publiknya, tapi komponen sumbunya
// terjangkau: `chart.getAllDrawPanes()` → `pane.getAxisComponent()` → `getRange()/setRange()`.
// Itu persis yang dipakai jalur drag sumbu miliknya sendiri, jadi rumus di bawah cuma menyalin
// rumus internal itu (rentang di-skala mengelilingi TENGAHNYA), lalu `adjustPaneViewport`.
//
// KENAPA BUKAN MENSINTESIS DRAG (jalur lama, dicabut):
//   Versi sebelumnya mengirim mousedown→mousemove→mouseup palsu per notch wheel. KLineCharts
//   MEMBUANG `pressedMouseMoveEvent` yang jarak manhattan-nya < 5px dari mousedown-nya, jadi
//   langkah trackpad (deltaY 2–15, bukan 100) harus DITAHAN sampai geseran implisitnya ≥ 6px
//   baru boleh dilepas. Akibatnya terukur: cuma 5–20% event wheel yang mengubah skala, tiap
//   perubahan meloncat 1,6–5,4% — sementara zoom-waktu di area plot menerapkan 100% event
//   dengan langkah 0,6%. Itulah "bergetar/tersendat" yang cuma terasa di sumbu harga.
//   Lebih buruk: ambang 6px itu dihitung dari pageY, jadi kekasarannya ikut ketinggian kursor
//   (dekat tepi atas ~5,4% per loncatan, dekat bawah ~0,9%), dan sisa notch yang belum sampai
//   ambang dibuang — total skalanya meleset dari niat pengguna.
//
//   Menyetel rentang langsung membuat semua itu hilang sekaligus: tak ada ambang, tak ada notch
//   yang ditahan atau dibuang, tak ada click/double-click palsu yang bisa mengembalikan
//   auto-scale, dan tak ada mousedown palsu yang bisa berubah jadi drag SL/TP (dulu butuh
//   penjaga `elementFromPoint` sendiri).

const AXIS_ZONE = 70;          // fallback lebar sumbu (px) bila getSize gagal
const SCALE_PER_NOTCH = 1.05;  // satu notch wheel mouse (deltaY≈100) = 5%

// Wheel → jumlah "notch" ternormalkan (mengikuti normalisasi deltaMode KLineCharts sendiri).
// Trackpad mengirim banyak delta kecil → langkahnya halus; fling di-clamp supaya tak meloncat.
function wheelNotches(e){
  let n = e.deltaY/100;
  if(e.deltaMode===1) n *= 32;        // DOM_DELTA_LINE
  else if(e.deltaMode===2) n *= 120;  // DOM_DELTA_PAGE
  return Math.sign(n)*Math.min(1, Math.abs(n));
}

// Batas kanan area plot (px, relatif kontainer). Di kanannya = sumbu harga.
function plotRightEdge(c, rect){
  try{ const sz=c.getSize('candle_pane','main'); if(sz && sz.width>0) return sz.width; }catch(e){}
  return rect.width - AXIS_ZONE;
}

// Pane yang menaungi ketinggian y (relatif kontainer) — begitulah wheel di sumbu osilator
// men-skala osilatornya, bukan pane candle. Pane sumbu-X dilewati: "axis component"-nya sumbu
// waktu, bukan harga.
function paneAtY(c, y){
  let xId = null;
  try{ xId = c.getXAxisPane().getId(); }catch(e){}
  const panes = c.getAllDrawPanes();
  for(let i=0;i<panes.length;i++){
    const p = panes[i];
    if(p.getId() === xId) continue;
    const b = p.getBounding();
    if(y >= b.top && y < b.top + b.height) return p;
  }
  return null;
}

// Skala rentang harga satu pane dengan faktor f (>1 = memampatkan), mengelilingi tengah rentang.
// Salinan rumus drag sumbu KLineCharts; `setRange` sekaligus mematikan auto-calc, sama seperti
// drag — jadi "Reset chart view" & double-click di sumbu tetap satu-satunya jalan pulang ke auto.
function scaleRange(c, pane, f){
  const ax = pane.getAxisComponent();
  if(!ax || !ax.getScrollZoomEnabled || !ax.getScrollZoomEnabled()) return false;
  return setScaledRange(c, ax, ax.getRange(), f);
}
// Terapkan rentang `base` yang diskalakan f. Dipisah supaya seret jari menghitung dari rentang
// AWAL sentuhan (bukan inkremental per touchmove) → tak ada galat yang menumpuk.
function setScaledRange(c, ax, base, f){
  const r = base;
  if(!r || !isFinite(r.range)) return false;
  const w = (r.range*f - r.range)/2;
  const from = r.from - w, to = r.to + w;
  if(!(to > from) || !isFinite(from) || !isFinite(to)) return false;
  const realFrom = ax.convertToRealValue(from), realTo = ax.convertToRealValue(to);
  ax.setRange({from, to, range: to-from, realFrom, realTo, realRange: realTo-realFrom});
  c.adjustPaneViewport(false, true, true, true);
  return true;
}

// Pasang skala-harga ke satu elemen chart (panel utama & panel multi-chart).
function attachPriceScale(el, c){
  el.addEventListener('wheel',(e)=>{
    const rect = el.getBoundingClientRect();
    const onAxis = (e.clientX-rect.left) >= plotRightEdge(c, rect);
    if(!onAxis && !e.shiftKey) return;              // area plot tanpa Shift → zoom-waktu default
    const notches = wheelNotches(e);
    if(!notches) return;
    const pane = paneAtY(c, e.clientY - rect.top);
    if(!pane) return;
    // scroll bawah (deltaY>0) → faktor>1 → rentang harga membesar = memampatkan; atas = meregang.
    let ok = false;
    try{ ok = scaleRange(c, pane, Math.pow(SCALE_PER_NOTCH, notches)); }catch(err){ ok = false; }
    if(ok){ e.preventDefault(); e.stopPropagation(); }
  },{passive:false,capture:true});
  attachAxisTouch(el, c);
}

// ===================== gestur sentuh di sumbu (ponsel/tablet) =====================
// klinecharts 9.8.10 hanya men-skala lewat seret sumbu di jalur MOUSE (mouseDown menyimpan
// _prevYAxisRange); di sentuhan touchmove pada widget sumbu cuma diteruskan tanpa skala, dan pinch
// hanya zoom-waktu. Akibatnya di ponsel rentang harga tak bisa diubah sama sekali. Ala TradingView
// mobile & sama arahnya dengan seret mouse desktop:
//  - seret vertikal di SUMBU HARGA: ke bawah = memampatkan (rentang membesar), ke atas = meregang.
//    Pane yang disentuh yang diskalakan (osilator juga). Mematikan auto-scale, sama seperti desktop.
//  - ketuk 2× di sumbu harga: kembali auto-scale (desktop: double-click sumbu).
//  - seret horizontal di SUMBU WAKTU: ke kiri = bar melebar, ke kanan = memampatkan (arah desktop).
// Listener capture di window: jalan sebelum klinecharts (listener-nya di documentElement/kontainer)
// & sebelum js/touch-input.js; gestur yang diambil di sini tak diteruskan sama sekali (start/move/end)
// supaya klinecharts tak menyisakan sentuhan setengah jalan (mis. timer tekan-lama → crosshair).
const AXIS_TOUCH_PX_PER_DOUBLE = 160;   // seret 160px = rentang ×2 (atau ÷2)
const AXIS_DBLTAP_MS = 350, AXIS_DBLTAP_SLOP = 30;
function axisTouchZone(c, el, cx, cy){
  const rect = el.getBoundingClientRect();
  const x = cx - rect.left, y = cy - rect.top;
  if(x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
  const right = plotRightEdge(c, rect);
  try{
    const b = c.getXAxisPane().getBounding();
    if(y >= b.top && y < b.top + b.height) return x < right ? {kind:'time'} : null;
  }catch(e){}
  if(x < right) return null;
  const pane = paneAtY(c, y);
  return pane ? {kind:'price', pane} : null;
}
function attachAxisTouch(el, c){
  let g = null, lastTap = null;
  const swallow = (e) => { e.stopImmediatePropagation(); };
  window.addEventListener('touchstart', (e) => {
    g = null;
    if(!el.contains(e.target) || e.touches.length !== 1) return;
    const t = e.touches[0];
    const z = axisTouchZone(c, el, t.clientX, t.clientY);
    if(!z) return;
    g = {kind:z.kind, pane:z.pane, x0:t.clientX, y0:t.clientY, t0:performance.now(), moved:false};
    if(z.kind === 'price'){
      const ax = z.pane.getAxisComponent();
      if(!ax || !ax.getScrollZoomEnabled || !ax.getScrollZoomEnabled()){ g = null; return; }
      const r = ax.getRange();
      g.ax = ax; g.base = r && {from:r.from, to:r.to, range:r.range};
    }else{
      try{ g.base = c.getBarSpace(); }catch(err){ g = null; return; }
      if(typeof g.base === 'object' && g.base) g.base = g.base.bar;   // jaga-jaga bentuk lain
      if(!(g.base > 0)){ g = null; return; }
    }
    swallow(e);
  }, {capture:true, passive:true});

  window.addEventListener('touchmove', (e) => {
    if(!g) return;
    if(e.touches.length !== 1){ g = null; return; }   // jari ke-2 → biarkan pinch klinecharts
    swallow(e);
    if(e.cancelable) e.preventDefault();               // jangan gulir/zoom halaman
    const t = e.touches[0];
    const dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    if(!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    try{
      if(g.kind === 'price') setScaledRange(c, g.ax, g.base, Math.pow(2, dy / AXIS_TOUCH_PX_PER_DOUBLE));
      else c.setBarSpace(g.base * Math.pow(2, -dx / AXIS_TOUCH_PX_PER_DOUBLE));
    }catch(err){}
  }, {capture:true, passive:false});

  const end = (e) => {
    if(!g) return;
    const cur = g; g = null;
    swallow(e);
    if(e.type !== 'touchend' || cur.moved || cur.kind !== 'price') { lastTap = null; return; }
    const now = performance.now();
    if(lastTap && now - lastTap.t < AXIS_DBLTAP_MS &&
       Math.abs(cur.x0 - lastTap.x) + Math.abs(cur.y0 - lastTap.y) < AXIS_DBLTAP_SLOP){
      lastTap = null;
      if(e.cancelable) e.preventDefault();             // jangan zoom halaman (double-tap browser)
      try{ cur.pane.getAxisComponent().setAutoCalcTickFlag(true); c.adjustPaneViewport(false, true, true, true); }catch(err){}
    }else{
      lastTap = {t: now, x: cur.x0, y: cur.y0};
    }
  };
  window.addEventListener('touchend', end, {capture:true, passive:false});
  window.addEventListener('touchcancel', end, {capture:true, passive:false});
}
attachPriceScale($('#chart'), chart);

// ===================== geser harga vertikal dengan jari (ala TradingView mobile) =====================
// klinecharts 9.8.10 di sentuhan hanya menggeser WAKTU: touchMoveEvent cabang 'main' memanggil
// timeScale.scroll(dx) — itu pun hanya bila |dx| > (y0 − y), jadi seret ke ATAS yang lebih vertikal
// dari horizontal tak menggeser apa pun. Geser harga vertikal hanya ada di jalur MOUSE dan hanya
// saat auto-scale sudah mati. TradingView mobile: seret satu jari = geser bebas dua arah; begitu
// jari bergerak vertikal, auto-scale mati dan harga ikut jari ("Auto" menyala lagi lewat tombol
// Auto / ketuk 2× sumbu harga).
// Caranya: bungkus touchStartEvent/touchMoveEvent instance ChartEvent (dipanggil dinamis oleh event
// handler klinecharts) — tak ada event palsu. Yang TIDAK digeser: seret objek gambar/garis (overlay
// kena di touchstart), crosshair (tekan lama/tap), menggambar (js/touch-input.js menahan touchmove),
// sumbu (attachAxisTouch menelannya), pinch (dua jari).
const PAN_V_ENGAGE_PX = 12;   // selama auto-scale hidup: getaran vertikal < ini tak mematikannya
function attachTouchPan(c){
  const ce = c._chartEvent;
  if(!ce || typeof ce.touchStartEvent !== 'function' || typeof ce.touchMoveEvent !== 'function' ||
     typeof ce._findWidgetByEvent !== 'function' || typeof ce._makeWidgetEvent !== 'function') return;
  let pan = null;
  const origStart = ce.touchStartEvent, origMove = ce.touchMoveEvent;
  ce.touchStartEvent = function(t){
    pan = null;
    // Cabang "kena overlay" klinecharts keluar SEBELUM menyetel _startScrollCoordinate → nilai sisa
    // sentuhan sebelumnya tertinggal. Dikosongkan dulu supaya "masih null" = objek yang ditekan.
    this._startScrollCoordinate = null;
    const r = origStart.call(this, t);
    try{
      const w = this._findWidgetByEvent(t);
      if(w.widget && w.widget.getName() === 'main' && this._startScrollCoordinate && this._touchCoordinate === null){
        const ax = w.pane.getAxisComponent();
        const rg = ax && ax.getScrollZoomEnabled && ax.getScrollZoomEnabled() ? ax.getRange() : null;
        if(rg && isFinite(rg.range)) pan = {ax, h: w.pane.getBounding().height, y0: t.pageY,
          base: {from: rg.from, to: rg.to, range: rg.range}, engaged: !ax.getAutoCalcTickFlag()};
      }
    }catch(err){ pan = null; }
    return r;
  };
  ce.touchMoveEvent = function(t){
    const r = origMove.call(this, t);
    if(!pan || this._touchCoordinate !== null || !this._startScrollCoordinate) return r;   // crosshair
    try{
      const w = this._findWidgetByEvent(t), st = this._startScrollCoordinate;
      if(w.widget && w.widget.getName() === 'main'){
        // horizontal yang dilewati klinecharts (seret ke atas) — scroll() absolut dari startScroll
        const s = this._makeWidgetEvent(t, w.widget);
        if(!(Math.abs(st.x - s.x) > st.y - s.y)) this._chart.getChartStore().getTimeScaleStore().scroll(s.x - st.x);
      }
      const dy = t.pageY - pan.y0;
      if(!pan.engaged){ if(Math.abs(dy) < PAN_V_ENGAGE_PX) return r; pan.engaged = true; }
      const ax = pan.ax, b = pan.base;
      const d = b.range * (ax.isReverse && ax.isReverse() ? -dy : dy) / pan.h;   // = rumus drag mouse klinecharts
      const from = b.from + d, to = b.to + d;
      const realFrom = ax.convertToRealValue(from), realTo = ax.convertToRealValue(to);
      ax.setRange({from, to, range: to-from, realFrom, realTo, realRange: realTo-realFrom});
      c.adjustPaneViewport(false, true, true, true);
    }catch(err){}
    return r;
  };
  window.addEventListener('touchstart', (e) => { if(e.touches.length > 1) pan = null; }, {capture:true, passive:true});
}
try{ attachTouchPan(chart); }catch(e){}

// Tombol "Auto" (ponsel): muncul di pojok kanan-bawah area plot selama skala harga pane candle
// manual — satu-satunya petunjuk bahwa geser vertikal tadi membekukan skala. Tap = auto-scale lagi.
// Status dibaca ulang setiap kali sumbu mana pun memanggil setRange/setAutoCalcTickFlag (prototipe
// dibungkus sekali; dijadwalkan per frame).
function candleAxis(){
  try{ const p = chart.getAllDrawPanes().find(p => p.getId() === 'candle_pane'); return p ? p.getAxisComponent() : null; }catch(e){ return null; }
}
let autoBtnRaf = 0;
function refreshAutoScaleBtn(){
  autoBtnRaf = 0;
  const btn = $('#autoScaleBtn'), ax = candleAxis();
  if(!btn || !ax) return;
  const manual = !ax.getAutoCalcTickFlag();
  btn.classList.toggle('on', manual);
  if(!manual) return;
  try{
    const host = $('#chart'), rect = host.getBoundingClientRect();
    btn.style.right = Math.round(rect.width - plotRightEdge(chart, rect) + 6) + 'px';
    btn.style.bottom = Math.round(chart.getXAxisPane().getBounding().height + 6) + 'px';
  }catch(e){}
}
function scheduleAutoScaleBtn(){ if(!autoBtnRaf) autoBtnRaf = requestAnimationFrame(refreshAutoScaleBtn); }
function restoreAutoScale(){
  const ax = candleAxis(); if(!ax) return;
  try{ ax.setAutoCalcTickFlag(true); chart.adjustPaneViewport(false, true, true, true); }catch(e){}
  scheduleAutoScaleBtn();
}
(function watchAutoScale(){
  const ax = candleAxis(), proto = ax && Object.getPrototypeOf(ax);
  if(!proto || proto.__lunaAutoWatch) return;
  ['setRange', 'setAutoCalcTickFlag'].forEach(k => {
    const orig = proto[k]; if(typeof orig !== 'function') return;
    proto[k] = function(){ const r = orig.apply(this, arguments); scheduleAutoScaleBtn(); return r; };
  });
  proto.__lunaAutoWatch = true;
  const btn = $('#autoScaleBtn');
  if(btn) btn.addEventListener('click', restoreAutoScale);
  scheduleAutoScaleBtn();
})();

// ===================== mode skala harga: Regular / Percent / Logarithmic + Invert =====================
//
// Ala TV: menu klik-kanan SUMBU harga pane candle (js/context-menu.js) + hotkey ⌥P / ⌥L / ⌥I
// (js/keyboard.js). Percent & Logarithmic saling meniadakan (toggle: aktifkan yang satu
// mematikan yang lain; tekan lagi → Regular). Invert = terpisah, bisa digabung.
// KLineCharts 9.8.10 mendukungnya lewat `styles.yAxis.type` ('normal'|'percentage'|'log') &
// `styles.yAxis.reverse` — keduanya HANYA berlaku di pane candle (YAxis.getType/isReverse
// memeriksa isInCandle), jadi pane osilator tetap regular, sama dgn TV.
// Disimpan per browser (localStorage br_pricescale); "Reset chart view" mempertahankan mode.
const PRICE_SCALE_TYPES=['normal','percentage','log'];
let priceScale={type:'normal', reverse:false};
try{ const o=JSON.parse(localStorage.getItem('br_pricescale'));
  if(o && PRICE_SCALE_TYPES.includes(o.type)) priceScale={type:o.type, reverse:!!o.reverse}; }catch(e){}
function applyPriceScale(){ try{ chart.setStyles({yAxis:{type:priceScale.type, reverse:priceScale.reverse}}); }catch(e){} }
function setPriceScale(patch){
  Object.assign(priceScale, patch);
  try{ localStorage.setItem('br_pricescale', JSON.stringify(priceScale)); }catch(e){}
  applyPriceScale();
}
// toggle ala TV: Percent/Log aktif → kembali Regular
function togglePriceScaleType(t){ setPriceScale({type: priceScale.type===t ? 'normal' : t}); }
function togglePriceScaleInvert(){ setPriceScale({reverse: !priceScale.reverse}); }
// item menu sumbu harga (dipakai js/context-menu.js). `kbd` = label hotkey sesuai OS.
function priceScaleMenuItems(){
  const alt=(k)=>(typeof IS_MAC!=='undefined' && IS_MAC) ? '⌥'+k : 'Alt+'+k;
  const tick=(on)=>`<span class="ctxcheck">${on?'✓':''}</span>`;
  return [
    {label:'<span class="ctxcheck">↺</span>Reset price scale', fn:()=>{ try{ chart.setStyles({yAxis:{type:priceScale.type}}); }catch(e){} }},
    {sep:true},
    {label:tick(priceScale.reverse)+'Invert scale', kbd:alt('I'), fn:togglePriceScaleInvert},
    {sep:true},
    {label:tick(priceScale.type==='normal')+'Regular', fn:()=>setPriceScale({type:'normal'})},
    {label:tick(priceScale.type==='percentage')+'Percent', kbd:alt('P'), fn:()=>togglePriceScaleType('percentage')},
    {label:tick(priceScale.type==='log')+'Logarithmic', kbd:alt('L'), fn:()=>togglePriceScaleType('log')},
  ];
}
// klik-kanan di sumbu harga pane CANDLE? (sumbu osilator: menu biasa)
function onCandlePriceAxis(clientX, clientY){
  const el=$('#chart'), rect=el.getBoundingClientRect();
  if(clientX-rect.left < plotRightEdge(chart, rect)) return false;
  const p=paneAtY(chart, clientY-rect.top);
  return !!(p && p.getId()==='candle_pane');
}
applyPriceScale();

// ===================== lebar sumbu harga stabil (grow-only) =====================
//
// KLineCharts menghitung ulang lebar sumbu-Y di SETIAP layout (`YAxis.getAutoSize`) dari label
// tick terlebar yang sedang tampak + label crosshair `range.to`. Dua hal membuatnya goyang:
// font sumbu proporsional (Inter Tight: "1.1111" lebih sempit dari "1.0800") dan jumlah desimal
// tick yang ikut interval zoom. Hasilnya terukur 47↔53px, ~80 loncatan per 30 dtk zoom/geser —
// dan tiap loncatan menggeser SELURUH area plot (candle + gambar) ke samping = "layar bergetar".
//
// Penawarnya meniru TradingView: dalam satu instrumen sumbu hanya boleh MEMBESAR. Memo disimpan
// per instance sumbu (pane indikator punya sumbunya sendiri; lebar akhir = maks semua pane, jadi
// tetap grow-only). Prototipe dipatch sekali → berlaku juga untuk panel multi-chart.
// `resetPriceAxisWidth` dipanggil saat ganti instrumen/presisi supaya simbol berdigit lebih
// sedikit tak mewarisi sumbu lebar simbol sebelumnya.
function stabilizePriceAxisWidth(c){
  const pane = c.getAllDrawPanes().find(p => p.getId() === 'candle_pane');
  const proto = pane && Object.getPrototypeOf(pane.getAxisComponent());
  if(!proto || typeof proto.getAutoSize !== 'function' || proto.__lunaGrowOnly) return;
  const orig = proto.getAutoSize;
  proto.getAutoSize = function(){
    const w = orig.call(this);
    if(typeof w !== 'number' || !isFinite(w)) return w;
    if(this.__lunaMaxW == null || w > this.__lunaMaxW) this.__lunaMaxW = w;
    return this.__lunaMaxW;
  };
  proto.__lunaGrowOnly = true;
}
function resetPriceAxisWidth(c){
  try{
    let xId = null; try{ xId = c.getXAxisPane().getId(); }catch(e){}
    c.getAllDrawPanes().forEach(p => { if(p.getId() !== xId){ const ax = p.getAxisComponent(); if(ax) ax.__lunaMaxW = null; } });
  }catch(e){}
}
try{ stabilizePriceAxisWidth(chart); }catch(e){}
