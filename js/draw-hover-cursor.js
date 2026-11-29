// ===== kursor hover di atas objek gambar (T11) =====
// TradingView: kursor di atas objek gambar yang SUDAH jadi = pointer (tangan) — tanda objek bisa
// diklik/diseret; di atas handle sisi/sudut kotak = kursor resize sesuai arahnya. klinecharts
// mentah tak pernah mengubah kursor pane (selalu 'crosshair'), jadi objek tak terasa "bisa dipegang".
//
// Sumber kebenaran = hover milik klinecharts sendiri (OverlayStore.getHoverInstanceInfo), yang
// di-update di handler mousemove klinecharts. Listener ini didaftarkan di #chart fase BUBBLE →
// berjalan SETELAH klinecharts memproses mousemove yang sama, jadi hover-nya sudah mutakhir.
// figureType klinecharts: 1 = handle titik, 2 = figure badan.
//
// Kursor ditulis ke elemen yang memang memegang kursor pane (container widget klinecharts dgn
// style.cursor inline 'crosshair'), lalu dikembalikan ke nilai aslinya begitu hover lepas. Selama
// menggambar / mode eraser kursor tak disentuh (crosshair adalah alat bidik di sana).
//
// Handle non-kotak (ujung garis, titik Path, dst.) memakai pointer: TV tak terverifikasi memakai
// kursor resize di sana, dan "resize" tak bermakna untuk satu titik bebas.
let _hcEl=null, _hcOrig='';
// 8 handle kotak (urutan writeBox, js/box-resize.js): TL,TC,TR,RC,BR,BC,BL,LC.
const HC_BOX_CURSOR=['nwse-resize','ns-resize','nesw-resize','ew-resize','nwse-resize','ns-resize','nesw-resize','ew-resize'];
function hoverCursorFor(info){
  const o=info&&info.instance;
  if(!o || !drawIds.includes(o.id) || o.id===inProgressId) return null;
  if(info.figureType===1 && BOX_TOOLS[o.name] && o.points && o.points.length===8){
    const i=info.figureIndex;
    if(i>=0 && i<8){
      // Kotak bisa "terbalik" (titik TL ternyata di bawah/kanan) bila digambar dari kanan-bawah;
      // arah diagonal dibaca dari posisi pixel handle terhadap pusat, bukan dari indeks saja.
      try{
        const h=anchorPx(o.points[i]), a=anchorPx(o.points[0]), b=anchorPx(o.points[4]);
        if(h && a && b && isFinite(h.x) && isFinite(a.x) && isFinite(b.x)){
          const cx=(a.x+b.x)/2, cy=(a.y+b.y)/2, dx=h.x-cx, dy=h.y-cy;
          if(i%2===1) return HC_BOX_CURSOR[i];                       // tengah sisi: arah sisinya tetap
          return (dx>0)===(dy>0) ? 'nwse-resize' : 'nesw-resize';   // sudut
        }
      }catch(_){}
      return HC_BOX_CURSOR[i];
    }
  }
  return 'pointer';
}
function hcRestore(){ if(_hcEl){ _hcEl.style.cursor=_hcOrig; _hcEl=null; } }
// Elemen pemegang kursor: leluhur terdekat target (di dalam #chart) yg punya style.cursor inline.
function hcHost(t){
  const root=$('#chart');
  for(let el=t; el && el!==root; el=el.parentElement){ if(el.style && el.style.cursor) return el; }
  return null;
}
$('#chart').addEventListener('mousemove', (ev)=>{
  let cur=null;
  if(!inProgressId && !eraserOn){
    try{ cur=hoverCursorFor(chart.getChartStore().getOverlayStore().getHoverInstanceInfo()); }catch(_){ cur=null; }
  }
  if(!cur){ hcRestore(); return; }
  const el=(_hcEl && _hcEl.contains(ev.target)) ? _hcEl : hcHost(ev.target);
  if(!el){ hcRestore(); return; }
  if(el!==_hcEl){ hcRestore(); _hcEl=el; _hcOrig=el.style.cursor; }
  el.style.cursor=cur;
});
$('#chart').addEventListener('mouseleave', hcRestore);
