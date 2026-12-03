// ===================== Anchored VWAP (ala TradingView) =====================
// Riset TV (docs/tv-gap-research-2026-12-03.md, demo Advanced Charts): 1 klik. Jangkar HANYA memakai waktu —
// handle menempel ke garis VWAP (nilai di bar jangkar = hlc3 bar itu), bukan ke harga yang diklik.
// Sumber hlc3, VWAP kumulatif dari bar jangkar sampai bar terakhir. Band mode "Standard Deviation":
// ±1 aktif, ±2 & ±3 mati. VWAP #1e88e5, band #4caf50, garis 1px.
//
//   VWAP_i = Σ(v·p) / Σv          (p = hlc3, Σ dari bar jangkar s.d. i)
//   σ_i    = √max(Σ(v·p²)/Σv − VWAP_i², 0)
//   band k = VWAP_i ± k·σ_i
// Volume nol semua (mis. data tanpa volume) → bobot rata 1 per bar, supaya garis tetap ada.
//
// Gaya per objek (tab Style generik): color/size/style = garis VWAP. Band belum bisa disunting dari UI
// (PR lanjutan) — `objStyle[id].avwapBands` sudah dibaca bila ada.
const AVWAP_BANDS_DEFAULT=[
  {mult:1, color:'#4caf50', on:true},
  {mult:2, color:'#808000', on:false},
  {mult:3, color:'#00897b', on:false},
];
const AVWAP_FILL_ALPHA=5;
function avwapBandsOf(o){ const s=(o&&objStyle[o.id])||{}; return Array.isArray(s.avwapBands)?s.avwapBands:AVWAP_BANDS_DEFAULT; }

// indeks bar jangkar di `dl` dari titik overlay (timestamp → bar terdekat; dataIndex → dibulatkan)
function avwapAnchorIdx(dl, p){
  if(!dl||!dl.length||!p) return -1;
  if(p.timestamp!=null){
    const t=p.timestamp; if(t<=dl[0].timestamp) return 0;
    let lo=0, hi=dl.length-1; if(t>=dl[hi].timestamp) return hi;
    while(lo<hi){ const m=(lo+hi)>>1; if(dl[m].timestamp<t) lo=m+1; else hi=m; }
    return (t-dl[lo-1].timestamp < dl[lo].timestamp-t) ? lo-1 : lo;
  }
  if(p.dataIndex==null||!isFinite(p.dataIndex)) return -1;
  return Math.max(0, Math.min(dl.length-1, Math.round(p.dataIndex)));
}

// Deret VWAP + σ dari bar i0 s.d. akhir `dl`. Hasil: {i0, vwap:[], sd:[]} (indeks relatif ke i0).
function avwapSeries(dl, i0){
  const vwap=[], sd=[];
  if(!dl||i0<0||i0>=dl.length) return {i0, vwap, sd};
  let anyVol=false;
  for(let i=i0;i<dl.length;i++) if(+dl[i].volume>0){ anyVol=true; break; }
  let sv=0, spv=0, sp2v=0;
  for(let i=i0;i<dl.length;i++){
    const b=dl[i], p=(b.high+b.low+b.close)/3, v=anyVol?Math.max(0,+b.volume||0):1;
    sv+=v; spv+=v*p; sp2v+=v*p*p;
    const m=sv>0?spv/sv:p;
    vwap.push(m); sd.push(sv>0?Math.sqrt(Math.max(sp2v/sv-m*m, 0)):0);
  }
  return {i0, vwap, sd};
}

// Nilai VWAP di bar jangkar (= hlc3 bar itu) → value titik supaya handle menempel di garis.
function avwapAnchorValue(p){
  let dl=[]; try{ dl=chart.getDataList(); }catch(_){}
  const i=avwapAnchorIdx(dl, p); if(i<0) return null;
  const b=dl[i]; return (b.high+b.low+b.close)/3;
}
function avwapSnapPoints(pts){
  if(!pts) return pts;
  pts.forEach(p=>{ if(!p) return; const v=avwapAnchorValue(p); if(v!=null) p.value=v; });
  return pts;
}
// Dipanggil setelah gambar selesai / drag: tulis ulang value titik ke VWAP jangkar.
function avwapSnapOverlay(id){
  try{ const o=chart.getOverlayById(id); if(!o||o.name!=='anchoredVwap'||!o.points) return;
    const pts=avwapSnapPoints(o.points.map(p=>p&&Object.assign({},p)));
    chart.overrideOverlay({id, points:pts}); }catch(_){}
}

// Geometri (pixel) untuk bar yang tampak: {vwap:[{x,y}], bands:[{mult,color,up:[],dn:[]}], last}
function avwapGeom(overlay, xAxis, yAxis, W){
  let dl=[]; try{ dl=chart.getDataList(); }catch(_){}
  const p=overlay&&overlay.points&&overlay.points[0];
  const i0=avwapAnchorIdx(dl, p); if(i0<0) return null;
  const S=avwapSeries(dl, i0);
  let from=i0, to=dl.length-1;
  try{ const r=chart.getVisibleRange(); from=Math.max(i0, Math.floor(r.from)-1); to=Math.min(to, Math.ceil(r.to)+1); }catch(_){}
  const bands=avwapBandsOf(overlay).filter(b=>b.on!==false && +b.mult>0)
    .map(b=>({mult:+b.mult, color:b.color, up:[], dn:[]}));
  const vw=[];
  for(let i=from;i<=to;i++){
    const k=i-i0, x=xAxis.convertToPixel(i), m=S.vwap[k], s=S.sd[k];
    if(m==null) continue;
    vw.push({x, y:yAxis.convertToPixel(m)});
    bands.forEach(b=>{ b.up.push({x, y:yAxis.convertToPixel(m+b.mult*s)}); b.dn.push({x, y:yAxis.convertToPixel(m-b.mult*s)}); });
  }
  const n=S.vwap.length;
  return {vwap:vw, bands, last:n?S.vwap[n-1]:null, i0};
}

klinecharts.registerOverlay({
  name:'anchoredVwap', totalStep:2, needDefaultPointFigure:true,
  needDefaultXAxisFigure:false, needDefaultYAxisFigure:false,
  // BAR_ANCHOR → drag & preview lewat jalur bawaan klinecharts: harga titik dipaksa ke VWAP jangkar di sini
  performEventPressedMove:({performPoint})=>{ const v=avwapAnchorValue(performPoint); if(v!=null) performPoint.value=v; },
  performEventMoveForDrawing:({performPoint})=>{ const v=avwapAnchorValue(performPoint); if(v!=null) performPoint.value=v; },
  createPointFigures:({overlay,coordinates,bounding,xAxis,yAxis})=>{
    if(!coordinates.length||!xAxis||!yAxis) return [];
    const st=dstyle(overlay), ls=lsLine(st);
    const G=avwapGeom(overlay, xAxis, yAxis, bounding&&bounding.width); if(!G||!G.vwap.length) return [];
    const figs=[], ah=alphaHex(AVWAP_FILL_ALPHA);
    // isi antar band (pita terluar → dalam), tembus klik
    G.bands.forEach(b=>{ if(b.up.length>1) figs.push({type:'polygon', ignoreEvent:true,
      attrs:{coordinates:b.up.concat(b.dn.slice().reverse())}, styles:{style:'fill', color:b.color+ah}}); });
    G.bands.forEach(b=>{ if(b.up.length>1){
      figs.push({type:'line', attrs:{coordinates:b.up}, styles:{color:b.color, size:1, style:'solid'}});
      figs.push({type:'line', attrs:{coordinates:b.dn}, styles:{color:b.color, size:1, style:'solid'}}); } });
    if(G.vwap.length>1) figs.push({type:'line', attrs:{coordinates:G.vwap}, styles:Object.assign({color:st.color, size:st.size}, ls)});
    return figs;
  },
  // label nilai VWAP terakhir di sumbu harga (TV menampilkan nilai plot terakhir)
  createYAxisFigures:({overlay,bounding,yAxis})=>{
    if(!yAxis) return [];
    let dl=[]; try{ dl=chart.getDataList(); }catch(_){}
    const i0=avwapAnchorIdx(dl, overlay.points&&overlay.points[0]); if(i0<0) return [];
    const S=avwapSeries(dl, i0), v=S.vwap[S.vwap.length-1]; if(v==null) return [];
    const fromZero=yAxis.isFromZero&&yAxis.isFromZero(), st=dstyle(overlay);
    return [{type:'text', ignoreEvent:true,
      attrs:{x:fromZero?0:bounding.width, y:yAxis.convertToPixel(v), text:fmtPx(v), align:fromZero?'left':'right', baseline:'middle'},
      styles:{color:'#fff', backgroundColor:st.color, borderColor:'rgba(0,0,0,0)',
        size:10, family:AXIS_FONT, weight:'bold', borderRadius:4,
        paddingLeft:6, paddingRight:6, paddingTop:3, paddingBottom:3}}];
  },
  createXAxisFigures:({overlay,coordinates})=>{
    const c=coordinates[0], p=overlay.points[0], ts=tsOf(p); if(!c||!p||ts==null) return [];
    return [xDateFig(c.x, ts, overlay)];
  }
});
