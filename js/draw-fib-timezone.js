// ===================== Fib Time Zone (ala TradingView) =====================
// Riset TV (docs/tv-gap-research-2026-12-03.md, demo Advanced Charts): 2 klik. Garis vertikal di
// t1 + n·(t2−t1), n = 0 1 2 3 5 8 13 21 34 55 89. Level 0 abu-abu, sisanya #2962FF, label n di bawah.
//
// Jarak diukur dalam BAR (pixel x linear thd indeks bar), jadi garis jatuh di pusat candle dan tetap
// benar di area future. Gaya per objek (tab Style generik): color/size/style = garis n ≥ 1. Level belum
// bisa disunting dari UI (PR lanjutan) — `objStyle[id].ftzLevels` sudah dibaca bila ada.
const FTZ_LEVELS_DEFAULT=[0,1,2,3,5,8,13,21,34,55,89].map(n=>({value:n, on:true, color:n===0?'#808080':null}));
function ftzLevelsOf(o){ const s=(o&&objStyle[o.id])||{}; return Array.isArray(s.ftzLevels)?s.ftzLevels:FTZ_LEVELS_DEFAULT; }

// Posisi x tiap level aktif (pixel) dari dua koordinat titik. Level di luar pane dibuang.
function ftzGeom(overlay, C, W){
  if(!C||C.length<2) return [];
  const st=dstyle(overlay), dx=C[1].x-C[0].x;
  return ftzLevelsOf(overlay).filter(l=>l.on!==false && isFinite(+l.value) && +l.value>=0)
    .map(l=>({value:+l.value, x:C[0].x+(+l.value)*dx, color:l.color||st.color}))
    .filter(l=>W==null || (l.x>=-1 && l.x<=W+1));
}

klinecharts.registerOverlay({
  name:'fibTimeZone', totalStep:3, needDefaultPointFigure:true,
  needDefaultXAxisFigure:false, needDefaultYAxisFigure:false,
  createPointFigures:({overlay,coordinates,bounding})=>{
    const C=subBarCoords(overlay,coordinates); if(!C.length) return [];
    const st=dstyle(overlay), ls=lsLine(st), H=bounding.height, W=bounding.width;
    const line=(pts,color,extra)=>({type:'line', attrs:{coordinates:pts}, styles:Object.assign({color, size:st.size}, ls, extra||{})});
    if(C.length<2) return [line([{x:C[0].x,y:0},{x:C[0].x,y:H}], '#808080')];   // preview klik pertama: level 0
    const figs=[];
    ftzGeom(overlay, C, W).forEach(l=>{
      figs.push(line([{x:l.x,y:0},{x:l.x,y:H}], l.color));
      figs.push({type:'text', ignoreEvent:true,
        attrs:{x:l.x+3, y:H-4, text:String(l.value), align:'left', baseline:'bottom'},
        styles:{color:l.color, size:11, family:AXIS_FONT, backgroundColor:'rgba(0,0,0,0)', borderColor:'rgba(0,0,0,0)', paddingLeft:0, paddingRight:0, paddingTop:0, paddingBottom:0}});
    });
    return figs;
  }
});
