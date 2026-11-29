// ===================== Brush & Highlighter (goresan tangan bebas ala TradingView) =====================
// Perilaku TV (diverifikasi 2026-11-27, memory drawing-tools-gap-backlog):
//   - tekan-geser-lepas = SATU objek goresan (polyline mengikuti kursor);
//   - klik tunggal       = objek SATU titik (titik bulat);
//   - tool TETAP armed setelah goresan selesai — beda dari tool lain yang kembali ke cursor.
//     Keluar lewat Esc, klik kanan, memilih cursor, atau meng-arm tool lain — semuanya sudah
//     lewat cancelInProgressDraw() (js/draw-tools.js), yang juga memanggil disarmBrush().
//
// Kenapa TIDAK lewat mesin gambar klinecharts (createDraw → inProgressId → klik per titik):
// klinecharts menambah titik per KLIK, bukan per gerak mouse, dan menyelesaikan objek setelah
// totalStep klik. Goresan butuh ratusan titik dari satu gestur drag. Jadi gesturnya dicegat di
// fase CAPTURE (trik yang sama dgn Shift+drag penggaris di js/measure.js): mousedown di-
// stopPropagation → klinecharts tak melihatnya, jadi chart tak nge-pan dan objek di bawah kursor
// tak terpilih. Objeknya dibuat dgn titik LENGKAP (spt restore/paste), sehingga ia langsung jadi.
//
// Konsekuensi untuk test: brush tak punya overlay in-progress (inProgressId tetap null selama
// armed) dan tak pernah "selesai lalu kembali ke cursor" — dua asumsi inti suite generik
// TOOL_SPEC. Karena itu ia tercatat di VARIADIC_TOOLS (tests/helpers/spec.js) dgn spec sendiri.
let brushArmed=null;          // nama tool yang sedang armed ('brush'|'highlighter') atau null
let brushStroke=null;         // goresan yang sedang ditarik: {id, pts:[{dataIndex,value}], last:{x,y}}
const BRUSH_TOOLS={brush:1, highlighter:1};
const BRUSH_STEP_PX=2;        // titik baru hanya bila kursor bergeser ≥2px → goresan halus tanpa ribuan titik kembar
// Highlighter = goresan lebar & tembus pandang. Opasitasnya tetap (bukan bagian warna pilihan
// pengguna) supaya warna apa pun yang dipilih di tab Style tetap terbaca sebagai stabilo.
const HIGHLIGHTER_ALPHA=40;

function brushFigures(hl){
  return ({overlay,coordinates})=>{
    const C=(coordinates||[]).filter(c=>c&&isFinite(c.x)&&isFinite(c.y));
    if(!C.length) return [];
    const st=dstyle(overlay), size=Math.max(1, +st.size||1);
    const col=hl && /^#[0-9a-f]{6}$/i.test(st.color||'') ? st.color+alphaHex(HIGHLIGHTER_ALPHA) : st.color;
    if(C.length===1){
      // Klik tunggal = titik. Lingkaran transparan yang lebih besar di bawahnya hanya memperluas
      // area hit — titik 2px nyaris mustahil di-hover/dipilih tanpa itu.
      const r=Math.max(1.5, size/2);
      return [
        {type:'circle', attrs:{x:C[0].x, y:C[0].y, r:Math.max(6, r)}, styles:{style:'fill', color:'rgba(0,0,0,0)'}},
        {type:'circle', attrs:{x:C[0].x, y:C[0].y, r}, styles:{style:'fill', color:col}},
      ];
    }
    return [{type:'line', attrs:{coordinates:C}, styles:{color:col, size, style:'solid'}}];
  };
}
// needDefaultPointFigure:false — goresan berisi puluhan-ratusan titik; handle bulat di tiap titik
// akan menutupi goresannya sendiri. Objek tetap bisa di-hover/dipilih/diseret lewat figure garisnya.
klinecharts.registerOverlay({ name:'brush', totalStep:2, needDefaultPointFigure:false, createPointFigures:brushFigures(false) });
klinecharts.registerOverlay({ name:'highlighter', totalStep:2, needDefaultPointFigure:false, createPointFigures:brushFigures(true) });

function armBrush(name, btn){
  brushArmed=name;
  disarmIcons(); if(btn) btn.classList.add('armed');
  if(drawsHidden){ drawsHidden=false; applyDrawsVisibility(); syncHideDrawBtn(); }   // spt createDraw: gambar baru → tampilkan lagi
  try{ deselectOverlay(); }catch(_){}
}
// Balikan true bila memang ada brush yang di-disarm (pemanggil: cancelInProgressDraw).
function disarmBrush(){
  if(!brushArmed) return false;
  brushArmed=null; endBrushStroke();
  return true;
}

(function attachBrush(){
  const el=$('#chart'); if(!el) return;
  // X pecahan (bukan pusat candle): goresan tangan bebas harus mengikuti kursor apa adanya —
  // men-snap X ke candle membuat goresan bertangga. Begitu juga saat badannya diseret (js/draw-tools.js FREEHAND).
  function ptAt(x,y){ const fa=fracAnchorFromPx(x), v=pxToValue(y);
    return (fa && isFinite(fa.dataIndex) && v!=null && isFinite(v)) ? {dataIndex:fa.dataIndex, value:v} : null; }
  el.addEventListener('mousedown',(e)=>{
    if(!brushArmed || e.button!==0) return;
    const tgt=e.target; if(!tgt || tgt.tagName!=='CANVAS') return;
    const r=el.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top;
    // sumbu harga (di DALAM #chart) & sumbu waktu/pane bawah tetap milik klinecharts
    const pw=plotWidth(), pb=plotBottom(); if((pw && x>pw) || (pb && y>pb)) return;
    const p=ptAt(x,y); if(!p) return;
    e.preventDefault(); e.stopPropagation();
    let id=null;
    try{ id=chart.createOverlay(Object.assign({name:brushArmed, points:[p]}, delHooks())); }catch(_){}
    if(!id) return;
    drawIds.push(id); didOf(id);
    try{ applyXDateFlag(chart.getOverlayById(id)); }catch(_){}
    brushStroke={id, pts:[p], last:{x,y}};
  },{capture:true});
  window.addEventListener('mousemove',(e)=>{
    if(!brushStroke) return;
    const r=el.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top;
    if(Math.hypot(x-brushStroke.last.x, y-brushStroke.last.y)<BRUSH_STEP_PX) return;
    const p=ptAt(x,y); if(!p) return;
    brushStroke.pts.push(p); brushStroke.last={x,y};
    try{ chart.overrideOverlay({id:brushStroke.id, points:brushStroke.pts.slice()}); }catch(_){}
  },{capture:true});
  window.addEventListener('mouseup', endBrushStroke, {capture:true});
  window.addEventListener('blur', endBrushStroke);
})();
// Goresan selesai → simpan (persist + history undo). Tool tetap armed (TV).
function endBrushStroke(){
  if(!brushStroke) return;
  brushStroke=null;
  try{ scheduleSaveDraws(); syncLockAllBtn(); }catch(_){}
}
