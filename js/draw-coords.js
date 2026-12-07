// ===================== tab Coordinates: harga + nomor bar per titik =====================
// Acuan TradingView, terverifikasi dari dokumentasinya (jangan riset ulang): "Allows for the
// precise placement of the trendline's first point (Price 1) using a BAR NUMBER and price"
// (tradingview.com/support/solutions/43000518095-trend-line/). Jadi sumbu X di tab ini adalah
// nomor bar, bukan tanggal — horizontal line hanya punya harga (.../43000518124-horizontal-line/).
//
// Nomor bar = `dataIndex` apa adanya (0 = bar tertua yang dimuat), PECAHAN 2 desimal. Pecahan
// sengaja dipertahankan: membulatkan ke integer saat modal dibuka akan menggeser objek sub-bar
// hingga setengah lebar bar — persis regresi yang diperbaiki di PR #24.
//
// Rancangan: docs/superpowers/specs/2026-08-10-coordinates-tab-design.md

// Bentuk baris per tool. Satu tabel, bukan rantai if — tool baru = satu entri di sini
// (+ satu kolom `coords` di tests/helpers/spec.js).
const COORD_SPEC={
  trendline:'points', rayLine:'points', straightLine:'points', arrow:'points',
  circle:'points', fibonacciLine:'points', fibExtension:'points', fibTimeZone:'points', dateRange:'points',
  parallelStraightLine:'points', priceChannelLine:'points', pitchfork:'points',
  schiffPitchfork:'points', modifiedSchiffPitchfork:'points', insidePitchfork:'points',
  xabcd:'points', abcd:'points',
  callout:'points', arrowMarkUp:'points', arrowMarkDown:'points',
  // ellipse, path, text sengaja TIDAK ada: dialog TradingView-nya tanpa tab Coordinates (riset 2026-11-27:
  // Ellipse & Path; Text = Text/Visibility).
  horizontalStraightLine:'price', priceLine:'price',   // sumbu X tak bermakna
  verticalStraightLine:'bar', anchoredVwap:'bar',      // sumbu Y tak bermakna (AVWAP: harga = VWAP)
  horizontalRayLine:'hray',                            // satu harga + nomor bar (lama: dua)
  crossLine:'hray',                                    // satu titik: Price + Bar (bar dibulatkan, BAR_ANCHOR)
  rect:'box', fib3:'box',                              // 2 sudut, turunan dari 8 titik (writeBox)
};
// longPosition/shortPosition sengaja TIDAK di sini: tab-nya sendiri ("Levels": TP & SL saja,
// Entry tak boleh digeser lewat angka) — lihat posLevelsPaneHTML di js/draw-style-modal.js.

const coordPriceText=(v)=>(v==null||!isFinite(v))?'':(+v).toFixed(priceDecimals());
const coordBarText=(v)=>(v==null||!isFinite(v))?'':String(+(+v).toFixed(2));
// Field-nya `type=text`, BUKAN `type=number`: Chrome menampilkan & mem-parse number-input menurut
// locale browser, jadi di locale koma-desimal (id-ID, de-DE, …) nilai kita tampil "1,08900" dan
// mengetik "1.09" ditolak diam-diam. Parser sendiri menerima keduanya — pemisah ribuan tidak,
// karena "1,090" ambigu (seribu sembilan puluh vs 1,09).
function parseCoordNum(s){
  const t=String(s==null?'':s).trim().replace(/\s+/g,'');
  const u=(t.indexOf(',')>=0 && t.indexOf('.')<0) ? t.replace(',','.') : t;
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(u) ? parseFloat(u) : NaN;
}

/**
 * Baris tab Coordinates untuk sebuah objek → [{label, fields:[{cf,kind,text,aria}]}].
 * `cf` = kunci field: 'p<i>' harga, 'b<i>' nomor bar. Untuk 'box' indeksnya SUDUT (0=kiri-atas,
 * 1=kanan-bawah), bukan indeks titik mentah.
 */
function coordRows(o){
  const shape=o&&COORD_SPEC[o.name]; if(!shape) return [];
  let pts=null; try{ const ov=chart.getOverlayById(o.id); pts=ov&&ov.points; }catch(e){}
  if(!pts||!pts.length) return [];
  const price=(cf,label,v)=>({cf, kind:'price', text:coordPriceText(v), aria:label});
  const bar=(cf,label,p)=>({cf, kind:'bar', text:coordBarText(p!=null?fidxOf(p):null), aria:label});
  if(shape==='price') return [{label:'Price', fields:[price('p0','Price',pts[0].value)]}];
  if(shape==='bar')   return [{label:'Bar',   fields:[bar('b0','Bar',pts[0])]}];
  // H-Ray baru = 1 jangkar (Price + Bar); H-Ray lama 2 titik masih punya Bar 2 (penentu arah)
  if(shape==='hray'&&pts.length<2) return [
    {label:'Price',  fields:[price('p0','Price',pts[0].value)]},
    {label:'Bar',    fields:[bar('b0','Bar',pts[0])]}];
  if(shape==='hray')  return [
    {label:'Price',  fields:[price('p0','Price',pts[0].value)]},
    {label:'Bar 1',  fields:[bar('b0','Bar 1',pts[0])]},
    {label:'Bar 2',  fields:[bar('b1','Bar 2',pts[1])]}];
  if(shape==='box'&&pts.length>=8) return [
    // urutan 8 titik = writeBox(): 0 kiri-atas, 2 kanan-atas, 6 kiri-bawah
    {label:'Price 1', fields:[price('p0','Price 1',pts[0].value), bar('b0','Bar 1',pts[0])]},
    {label:'Price 2', fields:[price('p1','Price 2',pts[6].value), bar('b1','Bar 2',pts[2])]}];
  // 'points' (dan 'box' yang belum sempat mekar jadi 8 titik): satu baris per titik
  return pts.map((p,i)=>({
    label: pts.length>1?('Price '+(i+1)):'Price',
    fields:[price('p'+i, pts.length>1?('Price '+(i+1)):'Price', p&&p.value),
            bar('b'+i, pts.length>1?('Bar '+(i+1)):'Bar', p)],
  }));
}

// Panah stepper digambar sebagai SVG (bukan karakter ▲▼) supaya ukuran & ketajamannya tak
// bergantung font yang kebetulan terpasang.
const CO_UP_SVG='<svg viewBox="0 0 8 5" aria-hidden="true"><path d="M4 0 8 5H0z" fill="currentColor"/></svg>';
const CO_DN_SVG='<svg viewBox="0 0 8 5" aria-hidden="true"><path d="M4 5 0 0h8z" fill="currentColor"/></svg>';

function coordsPaneHTML(o){
  const rows=coordRows(o); if(!rows.length) return '';
  const field=(f)=>`<span class="dm-co-f">`
    +`<input class="dm-co" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" data-cf="${f.cf}"`
    +` value="${f.text}" data-base="${f.text}" aria-label="${dmEsc(f.aria)}">`
    // tabindex=-1: Tab tetap melompat antar FIELD, bukan tersendat di enam tombol panah.
    +`<span class="dm-co-sp">`
    +`<button type="button" class="dm-co-st" data-cf="${f.cf}" data-dir="1" tabindex="-1" aria-label="${dmEsc(f.aria)} up">${CO_UP_SVG}</button>`
    +`<button type="button" class="dm-co-st" data-cf="${f.cf}" data-dir="-1" tabindex="-1" aria-label="${dmEsc(f.aria)} down">${CO_DN_SVG}</button>`
    +`</span></span>`;
  const body=rows.map(r=>`<div class="pp-lbl">${dmEsc(r.label)}</div><div class="dm-co-row">`
    +r.fields.map(f=>(f.kind==='bar'&&r.fields.length>1?`<span class="dm-co-x">Bar</span>`:'')+field(f)).join('')
    +`</div>`).join('');
  return `<div class="dm-pane" data-pane="coords">${body}</div>`;
}

// Nomor bar → anchor titik. Aturannya SAMA dengan buildDrawsFromArray (js/draw-persist.js) supaya
// hanya ada satu tempat yang memutuskan timestamp vs dataIndex.
function coordBarAnchor(name, fidx){
  if(subBar(name)) return {dataIndex:fidx};
  // BAR_ANCHOR (verticalStraightLine, crossLine): penanda waktu harus = waktu SEBUAH candle, jadi
  // dibulatkan ke bar terdekat seperti snapTimeToBar di jalur gambar. Di area future (dan kiri data)
  // tak ada candle-nya → indeks BULAT candle virtual, bukan pecahan: pecahan = garis di antara dua
  // candle yang tak bisa diklik/digeser (keluhan 2026-12-07, sama dgn PR #362).
  const a=revealed(currentTF), li=a.length-1, r=Math.round(fidx);
  return (li>=0 && r>=0 && r<=li) ? {timestamp:a[r].timestamp} : {dataIndex:r};
}

/** Tulis SATU field ke objek. true bila berhasil. */
function applyCoord(o, cf, v){
  const shape=o&&COORD_SPEC[o.name]; if(!shape||!cf) return false;
  let ov=null; try{ ov=chart.getOverlayById(o.id); }catch(e){}
  if(!ov||!ov.points||!ov.points.length) return false;
  const pts=ov.points.map(p=>Object.assign({},p));
  const kind=cf[0], i=+cf.slice(1);
  if(shape==='box'&&pts.length>=8){
    let Lxa=keyOf(pts[0]), Rxa=keyOf(pts[2]), T=pts[0].value, B=pts[6].value;
    if(cf==='p0') T=v; else if(cf==='p1') B=v;
    else if(cf==='b0') Lxa=coordBarAnchor(o.name,v); else if(cf==='b1') Rxa=coordBarAnchor(o.name,v);
    else return false;
    if(fidxOf(Lxa)>fidxOf(Rxa)){ const t=Lxa; Lxa=Rxa; Rxa=t; }   // sisi kiri<kanan, spt boxPressedMove
    writeBox(pts, Lxa, Rxa, Math.max(T,B), Math.min(T,B));
  }else if(shape==='hray'&&kind==='p'){
    // Ray horizontal: klik ke-2 hanya menentukan panjang, Y-nya diabaikan → satu harga menggerakkan
    // KEDUA titik, kalau tidak garisnya berhenti horizontal.
    pts.forEach(p=>{ if(p) p.value=v; });
  }else{
    if(!pts[i]) return false;
    if(kind==='p') pts[i]=Object.assign({}, keyOf(pts[i]), {value:v});
    else if(kind==='b') pts[i]=Object.assign({value:pts[i].value}, coordBarAnchor(o.name,v));
    else return false;
  }
  try{ chart.overrideOverlay({id:o.id, points:pts}); }catch(e){ return false; }
  return true;
}

// Nilai dihitung ULANG dari titik objek yang sebenarnya — bukan dari apa yang diketik. Dengan
// begitu normalisasi (writeBox menukar sisi, BAR_ANCHOR membulatkan ke bar) terlihat apa adanya.
function refreshCoordsPane(panel, o){
  const pane=panel&&panel.querySelector('.dm-pane[data-pane="coords"]'); if(!pane) return;
  const text={}; coordRows(o).forEach(r=>r.fields.forEach(f=>{ text[f.cf]=f.text; }));
  pane.querySelectorAll('input.dm-co').forEach(inp=>{ const t=text[inp.dataset.cf];
    if(t==null||t==='') return; inp.value=t; inp.dataset.base=t; });
}

function markCoordBad(inp){ inp.classList.add('bad'); }

// `panel` adalah SATU node modal yang dipakai ulang untuk objek apa pun (alasan yang sama dengan
// penjaga di refreshAlertPane): blur / repeat tombol bisa datang setelah modal berpindah ke objek
// lain, dan menulis di situ akan memindahkan objek yang salah.
function coordLive(o){ return drawModal.classList.contains('show') && !!dmTarget && !!o && dmTarget.id===o.id; }

// Langkah ▲▼ / ↑↓ = satuan digit paling KANAN yang ditampilkan, jadi tiap instrumen otomatis benar
// (0.00001 di EUR/USD, 0.001 di USD/JPY, 0.01 di XAU/USD) tanpa daftar khusus. Shift = 10×
// (di pasangan 5 desimal itu persis 1 pip). Nomor bar: 1 bar, pecahan sub-bar ikut terbawa.
const coordKindOf=(cf)=>(cf&&cf[0]==='b')?'bar':'price';
const coordDecimals=(kind)=>kind==='bar'?2:priceDecimals();
const coordStep=(kind,shift)=>(kind==='bar'?1:Math.pow(10,-priceDecimals()))*(shift?10:1);

function stepCoord(panel, o, inp, dir, shift){
  if(!coordLive(o)||inp.disabled) return;
  const kind=coordKindOf(inp.dataset.cf), dec=coordDecimals(kind);
  // Kalau field sedang berisi ketikan tak valid, melangkah dari nilai objek yang sekarang —
  // bukan diam — supaya tombol panah tak ikut mati gara-gara salah ketik.
  let cur=parseCoordNum(inp.value);
  if(!isFinite(cur)) cur=parseCoordNum(inp.dataset.base);
  if(!isFinite(cur)) return;
  const v=+((cur + dir*coordStep(kind,shift)).toFixed(dec));   // toFixed membuang debu float (0.1+0.2)
  inp.classList.remove('bad');
  if(!applyCoord(o, inp.dataset.cf, v)){ markCoordBad(inp); return; }
  refreshCoordsPane(panel, o);
  scheduleSaveDraws();
}

// Tahan tombol = melangkah berulang, seperti stepper mana pun. Timer dimatikan oleh pointerup di
// mana pun (bukan cuma di atas tombolnya) DAN oleh tick yang mendapati modal sudah pindah/tertutup
// — dua jalur, supaya tak ada interval yang hidup sesudah modalnya hilang.
const COORD_HOLD_DELAY=380, COORD_HOLD_MS=60;
function startCoordHold(panel, o, inp, dir, shift){
  let iv=null;
  const stop=()=>{ clearTimeout(to); if(iv){ clearInterval(iv); iv=null; }
    window.removeEventListener('pointerup', stop, true);
    window.removeEventListener('pointercancel', stop, true); };
  const tick=()=>{ if(!coordLive(o)||inp.disabled){ stop(); return; } stepCoord(panel,o,inp,dir,shift); };
  const to=setTimeout(()=>{ iv=setInterval(tick, COORD_HOLD_MS); }, COORD_HOLD_DELAY);
  window.addEventListener('pointerup', stop, true);
  window.addEventListener('pointercancel', stop, true);
}

function commitCoord(panel, o, inp){
  if(!coordLive(o)) return;
  if(inp.disabled) return;
  if(inp.value===inp.dataset.base) return;      // tak diedit → tak ditulis (lihat catatan di spec)
  const v=parseCoordNum(inp.value);
  if(!isFinite(v)||!applyCoord(o, inp.dataset.cf, v)){ markCoordBad(inp); refreshCoordsPane(panel,o); return; }
  inp.classList.remove('bad');
  refreshCoordsPane(panel, o);
  scheduleSaveDraws();   // ikut jalur simpan: riwayat undo, sync server, & anchor alert sekaligus
}

function wireCoordsPane(panel, o){
  const pane=panel&&panel.querySelector('.dm-pane[data-pane="coords"]'); if(!pane) return;
  const locked=(()=>{ try{ return isLocked(o.id); }catch(e){ return false; } })();
  pane.querySelectorAll('input.dm-co').forEach(inp=>{
    inp.disabled=locked;   // terkunci = tak bisa digeser, termasuk lewat angka
    inp.oninput=()=>inp.classList.remove('bad');
    inp.onkeydown=(e)=>{
      if(e.key==='Enter'){ e.preventDefault(); commitCoord(panel,o,inp); return; }
      // ↑/↓ melangkah seperti tombol ▲▼. preventDefault supaya kursor tak lompat ke ujung teks.
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){ e.preventDefault();
        stepCoord(panel,o,inp, e.key==='ArrowUp'?1:-1, e.shiftKey); }
    };
    inp.onblur=()=>commitCoord(panel,o,inp);
  });
  pane.querySelectorAll('button.dm-co-st').forEach(btn=>{
    const inp=pane.querySelector(`input.dm-co[data-cf="${btn.dataset.cf}"]`);
    btn.disabled=locked;
    if(!inp) return;
    // pointerdown, bukan click: langkah pertama terasa seketika & jadi awal auto-repeat. Fokus
    // dijaga tetap di field supaya blur-nya tak ikut men-commit teks setengah jadi.
    btn.onpointerdown=(e)=>{ e.preventDefault(); const dir=+btn.dataset.dir;
      stepCoord(panel,o,inp,dir,e.shiftKey);
      startCoordHold(panel,o,inp,dir,e.shiftKey); };
  });
}
