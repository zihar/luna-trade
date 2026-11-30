// [Shift = kunci sudut] Menahan Shift saat menggambar / menyeret ujung garis mengunci arahnya ke
// kelipatan 45° — horizontal, vertikal, dan diagonal rapi. Perilaku TradingView.
// Rancangan & keputusannya: docs/superpowers/specs/2026-08-07-shift-angle-lock-design.md
//
// Sudut dihitung di RUANG PIKSEL, bukan ruang harga/waktu: "lurus" adalah properti visual, dan
// satuan kedua sumbu chart tak sebanding. Konsekuensi yang diterima (TV sama): ubah zoom → sudut
// garis yang sudah jadi ikut berubah.

// Tool yang kena. Fib, position, dan text sengaja di luar (TV juga tak mengunci).
// Circle: titik radius terkunci ke kelipatan 45° dari pusat (TV).
const ANGLE_LOCK={trendline:1, rayLine:1, straightLine:1, arrow:1, parallelStraightLine:1, priceChannelLine:1, path:1, circle:1};
// Rectangle: Shift = rasio 1:1 di ruang piksel → bujur sangkar. Perilaku TradingView.
const SQUARE_LOCK={rect:1};
// Ellipse (P0–P1 sumbu, P2 tinggi), TV: Shift saat klik ke-2 → sudut sumbu terkunci 45° DAN objek langsung
// jadi lingkaran (js/draw-pointer.js ellipseShiftCircle). Shift saat klik ke-3 → tinggi = setengah sumbu.
// Klik ke-3 berjangkar DUA titik (P0 & P1): pemanggil lockPx menyertakan piksel P1 sbg argumen `b`.
const ELLIPSE_LOCK={ellipse:1};

// Jangkar penguncian = indeks titik yang jadi pangkal sinar 45°, atau -1 (tak dikunci).
// Path (polyline N titik): TIAP segmen terkunci terhadap titik SEBELUMNYA, seperti TradingView.
// Tool lain: hanya titik ke-2 terhadap titik ke-1 (titik #3 channel cuma jarak paralel).
function lockAnchorIdx(name, m){        // m = indeks titik yang sedang digambar
  if(squareLockOn(name)) return m===1 ? 0 : -1;
  if(ellipseLockOn(name)) return (m===1||m===2) ? 0 : -1;
  if(!angleLockOn(name) || m<1) return -1;
  return name==='path' ? m-1 : (m===1 ? 0 : -1);
}
function dragLockAnchorIdx(name, i, n){ // i = indeks ujung yang diseret, n = jumlah titik
  // Rect 8 titik (0 TL·2 TR·4 BR·6 BL = sudut): sudut + Shift → bujur sangkar berjangkar sudut SEBERANG
  // (TV, riset Ronde 4). Handle sisi + Shift ditangani rectSideShift (js/box-resize.js), bukan di sini.
  if(squareLockOn(name)) return (n>=8 && i>=0 && i%2===0) ? (i+4)%8 : -1;
  // Ellipse 4 titik: seret P0/P1 + Shift → sumbu terkunci 45° thd ujung seberang (dan jadi lingkaran,
  // ellipseDragPoints). Handle P2/P3 (sumbu pendek): Shift tak berefek (TV, riset Ronde 4).
  if(ellipseLockOn(name)) return (i===0||i===1) ? 1-i : -1;
  if(!angleLockOn(name) || n<2 || i==null || i<0) return -1;
  if(name==='path') return i>0 ? i-1 : 1;
  return i<2 ? (i===0?1:0) : -1;
}

// Status Shift dilacak dari DUA sumber. keydown/keyup saja tak cukup: bila Shift dilepas ketika
// window kehilangan fokus (mis. pindah aplikasi di tengah gestur), `keyup` tak pernah datang dan
// garis akan nyangkut terkunci selamanya. Tiap event mouse membawa `shiftKey` yang selalu benar,
// jadi ia dipakai untuk menyegarkan — dipasang di fase CAPTURE pada window supaya sudah tersegar
// sebelum handler #chart mana pun (draw-pointer, measure) membacanya.
let shiftHeld=false;
addEventListener('keydown',(e)=>{ if(e.key==='Shift') shiftHeld=true; });
addEventListener('keyup',(e)=>{ if(e.key==='Shift') shiftHeld=false; });
addEventListener('blur',()=>{ shiftHeld=false; });
addEventListener('mousemove',(e)=>{ shiftHeld=e.shiftKey; },{capture:true});
addEventListener('mousedown',(e)=>{ shiftHeld=e.shiftKey; },{capture:true});

// Shift + seret BADAN objek (TV, terverifikasi riset Ronde 4): gerak dikunci ke SATU sumbu — mana
// yang dominan dari titik awal gestur; seri/diagonal → horizontal. Berlaku utk semua drawing
// (termasuk Long/Short & Vertical), dan anggota seleksi ganda ikut dengan delta yang sama.
function bodyAxisLock(x0, y0, x, y){
  if(!shiftHeld) return {x, y};
  return Math.abs(x-x0)>=Math.abs(y-y0) ? {x, y:y0} : {x:x0, y};
}
function angleLockOn(name){ return shiftHeld && !!ANGLE_LOCK[name]; }
function squareLockOn(name){ return shiftHeld && !!SQUARE_LOCK[name]; }
function ellipseLockOn(name){ return shiftHeld && !!ELLIPSE_LOCK[name]; }
// Jangkar KEDUA penguncian (piksel) — hanya Ellipse saat klik ke-3 (m===2): P1. pt(i) = titik ke-i
// dlm bentuk anchorPx. Klik ke-2 Ellipse = kunci sudut biasa (tanpa jangkar kedua).
function lockAnchor2(name, pt, m){ return (ELLIPSE_LOCK[name] && m===2) ? anchorPx(pt(1)) : null; }

// Titik overlay → pixel container-relative (ruang yang sama dgn e.x/e.y klinecharts &
// fracAnchorFromPx). null bila titiknya tak punya anchor yang bisa dikonversi.
function anchorPx(p){
  if(!p) return null;
  const q = p.timestamp!=null ? {timestamp:p.timestamp, value:p.value} : {dataIndex:p.dataIndex, value:p.value};
  if(q.value==null || (q.timestamp==null && q.dataIndex==null)) return null;
  let c=chart.convertToPixel(q,{paneId:'candle_pane',absolute:true}); if(Array.isArray(c)) c=c[0];
  return c ? {x:c.x, y:c.y} : null;
}

// Proyeksi TEGAK LURUS (x,y) ke sinar 45° terdekat yang berpangkal di (ax,ay). Bukan "salin |dx|
// ke dy": proyeksi ortogonal menjaga titik sedekat mungkin dgn kursor, jadi ia tak melompat jauh
// saat arah kursor melenceng. Sudut dibulatkan ke kelipatan terdekat, jadi simpangannya ≤22,5° dan
// panjang proyeksi selalu positif (titik tak pernah membalik ke sisi seberang jangkar).
function constrainPx(ax, ay, x, y){
  const dx=x-ax, dy=y-ay;
  if(dx===0 && dy===0) return {x, y};
  const step=Math.PI/4;
  const ang=Math.round(Math.atan2(dy,dx)/step)*step;
  const ux=Math.cos(ang), uy=Math.sin(ang);
  const t=dx*ux + dy*uy;
  return {x: ax+ux*t, y: ay+uy*t};
}

// constrainPx + X di pusat candle (js/util.js barAnchorFromPx). X dibulatkan ke pusat bar, lalu Y
// dihitung ulang di SINAR yang sama → sudut tetap persis kelipatan 45°. Sinar vertikal dibiarkan
// (X-nya = X jangkar, yang sudah di pusat candle).
// name: tool SQUARE_LOCK → kotak 1:1 (sisi = |dx|/|dy| terbesar; X ke pusat bar lalu tinggi = lebar).
// name ELLIPSE_LOCK (+ b = piksel P1): P2 diproyeksikan ke garis normal sumbu di pusatnya, sejauh
// setengah sumbu, di sisi kursor → lingkaran. Tanpa snap bar: tinggi Ellipse = jarak tegak lurus
// P2 ke sumbu, jadi snap X pada sumbu miring justru mengubah tinggi itu.
function lockPx(ax, ay, x, y, name, b){
  if(ELLIPSE_LOCK[name] && b){
    const cx=(ax+b.x)/2, cy=(ay+b.y)/2, L=Math.hypot(b.x-ax, b.y-ay);
    if(L<1e-6) return {x, y};
    const nx=-(b.y-ay)/L, ny=(b.x-ax)/L, side=((x-cx)*nx+(y-cy)*ny)<0?-1:1;
    return {x:cx+side*nx*L/2, y:cy+side*ny*L/2};
  }
  if(SQUARE_LOCK[name]){
    const dx=x-ax, dy=y-ay, s=Math.max(Math.abs(dx), Math.abs(dy)), sx=dx<0?-1:1, sy=dy<0?-1:1;
    if(s<1e-6) return {x, y};
    const xs=snapPxToBar(ax+sx*s);
    return {x:xs, y: ay + sy*Math.abs(xs-ax)};
  }
  const c=constrainPx(ax, ay, x, y), dx=c.x-ax;
  if(Math.abs(dx)<1e-6) return c;
  const xs=snapPxToBar(c.x);
  return {x:xs, y: ay + (c.y-ay)*(xs-ax)/dx};
}
