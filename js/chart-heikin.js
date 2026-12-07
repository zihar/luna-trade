// ===================== tipe chart Heikin Ashi (ala TradingView) =====================
// Rumus TV (diukur 2026-12-03, docs/tv-gap-research-2026-12-03.md — cocok 7 bar berurutan):
//   C = (o+h+l+c)/4 · O = (O_sebelum + C_sebelum)/2 · H = max(h,O,C) · L = min(l,O,C)
//   bar pertama: O = (o+c)/2.
// Legend/Data Window/label harga menampilkan nilai HA (seperti TV) karena mereka membaca data chart.
//
// Hanya lapisan TAMPILAN: tfData tetap mentah → order, SL/TP, alert, & engine replay memakai harga asli.
// Diterapkan dgn membungkus applyNewData/updateData tiap instance chart (chart utama + panel sekunder):
// semua jalur data (render, live, forming bar, replay) lewat dua pintu itu. HA rekursif (tiap bar butuh HA
// bar sebelumnya), jadi OHLC masukan disimpan di `haRaw` supaya deret bisa dihitung ulang saat history lama
// ditempel di depan (js/history-load.js → haPrepend) atau saat tipe chart diganti (haReapplyAll).
const HA_TYPE = 'heikin_ashi';
function haOn(){ try{ return chartType === HA_TYPE; }catch(_){ return false; } }   // chartType: js/chart-settings.js
// tipe candle yang dipahami klinecharts (HA digambar sebagai candle biasa; Line = area tanpa isi, js/chart-settings.js)
function klcCandleType(){ return haOn() ? 'candle_solid' : chartType === 'line' ? 'area' : chartType; }

const haRawOf = (b) => b && b.haRaw ? {...b, ...b.haRaw, haRaw:undefined} : b;
function haBar(b, prev){
  const r = b.haRaw || b;
  const c = (r.open + r.high + r.low + r.close) / 4;
  const o = prev ? (prev.open + prev.close) / 2 : (r.open + r.close) / 2;
  return {...b, open:o, close:c, high:Math.max(r.high, o, c), low:Math.min(r.low, o, c),
    haRaw:{open:r.open, high:r.high, low:r.low, close:r.close}};
}
function haSeries(list, prev){
  if(!list) return list;
  const out = new Array(list.length);
  for(let i = 0; i < list.length; i++){ prev = haBar(list[i], prev || null); out[i] = prev; }
  return out;
}

function haWrap(c){
  if(!c || c.__haWrapped) return c;
  c.__haWrapped = true;
  const apply = c.applyNewData.bind(c), upd = c.updateData.bind(c);
  c.applyNewData = (list, ...rest) => apply(haOn() ? haSeries(list) : list, ...rest);
  c.updateData = (bar, ...rest) => {
    if(!bar || !haOn()) return upd(bar, ...rest);
    const dl = c.getDataList(), n = dl.length, last = dl[n-1];
    let prev = null;
    if(last){
      if(bar.timestamp === last.timestamp) prev = dl[n-2] || null;      // menimpa bar terakhir (forming)
      else if(bar.timestamp > last.timestamp) prev = last;               // bar baru
      else return upd(bar, ...rest);                                     // klinecharts toh membuangnya
    }
    return upd(haBar(bar, prev), ...rest);
  };
  return c;
}

// History lama ditempel di depan (`cl` = daftar internal chart, bar pertamanya sudah disambung).
// Mengembalikan potongan yang harus diserahkan ke callback loader; bila HA aktif, seluruh deret
// lama dihitung ulang di tempat karena O bar pertama lama kini punya pendahulu.
function haPrepend(cl, chunk){
  if(!haOn() || !chunk || !chunk.length) return chunk;
  const head = haSeries(chunk);
  let prev = head[head.length-1];
  for(let i = 0; i < cl.length; i++){ cl[i] = haBar(cl[i], prev); prev = cl[i]; }
  return head;
}

// Tipe chart berganti dari/ke HA → muat ulang data yang sedang tampil, viewport (zoom & scroll) tetap.
function haReapply(c){
  if(!c) return;
  const dl = c.getDataList(); if(!dl || !dl.length) return;
  let space = null, off = null;
  try{ space = c.getBarSpace(); off = c.getOffsetRightDistance(); }catch(_){}
  c.applyNewData(dl.map(haRawOf));
  try{ if(space != null) c.setBarSpace(space); if(off != null) c.setOffsetRightDistance(off); }catch(_){}
}
function haReapplyAll(){
  try{ haReapply(chart); }catch(_){}
  try{ secondaries.forEach(sc => haReapply(sc.chart)); }catch(_){}
}

haWrap(chart);
