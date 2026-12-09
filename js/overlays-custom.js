// fill bentuk tertutup (rect/circle/ellipse/callout): warna + opacity per objek (tab Style → Background).
// Default #4a71ff @10% = nilai hardcode lama → objek tersimpan tak berubah rupa.
function shapeFill(st){ const c=(st&&st.fillColor)||'#4a71ff', a=(st&&st.fillAlpha!=null)?st.fillAlpha:10; return c+alphaHex(a); }
// Area hit ala TradingView: bentuk tertutup (rect/circle/ellipse) hanya bisa dipilih lewat TEPI-nya —
// isinya tembus ke chart (klik = pan/klik chart). Figur isi diberi ignoreEvent, lalu satu polyline
// transparan menyusuri tepi menjadi area hit (toleransi garis klinecharts, sama dgn trendline).
function edgeHitFig(pts){ return {type:'line', attrs:{coordinates:pts}, styles:{color:'rgba(0,0,0,0)', size:1, style:'solid'}}; }
// ===================== custom overlay: rectangle/zona =====================
klinecharts.registerOverlay({
  name:'rect', totalStep:3, needDefaultPointFigure:true,
  performEventPressedMove:boxPressedMove,
  createPointFigures:({overlay,coordinates})=>{
    if(coordinates.length<2) return [];
    const C=subBarCoords(overlay,coordinates);
    const xs=C.map(c=>c.x), ys=C.map(c=>c.y);
    const x=Math.min(...xs), y=Math.min(...ys), w=Math.max(...xs)-x, h=Math.max(...ys)-y;
    const st=dstyle(overlay);
    const rl=lsLine(st);
    const figs=[{ type:'rect', ignoreEvent:true, attrs:{x,y,width:w,height:h},
      styles:{ style:'stroke_fill', color:shapeFill(st), borderColor:st.color, borderSize:st.size, borderStyle:rl.style, borderDashedValue:rl.dashedValue||[2,2] } },
      edgeHitFig([{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h},{x,y}])];
    const t=overlay&&overlay.extendData!=null?String(overlay.extendData):'';    // teks opsional → posisi via textAlign/textValign
    if(t!=='') figs.push(...boxTextFigs(overlay,{x,y,w,h}));
    else if(showAddTextHint(overlay) && w>=ADDTEXT_MIN_W && h>=ADDTEXT_MIN_H)    // kosong + hover/terpilih & kotak sanggup memuat label → undangan "+ Add text" menyatu di tengah (ala TradingView); kotak kecil dibiarkan bersih
      figs.push({type:'text',attrs:{x:x+w/2,y:y+h/2,text:'+ Add text',align:'center',baseline:'middle'},
        styles:{color:drawTextMuted,size:12,family:AXIS_FONT,backgroundColor:'transparent',borderColor:'transparent',paddingLeft:0,paddingRight:0,paddingTop:0,paddingBottom:0}});
    return figs;
  }
});

// ===================== custom overlay: circle (pusat → tepi) =====================
klinecharts.registerOverlay({
  name:'circle', totalStep:3, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates})=>{
    if(coordinates.length<2) return [];
    const C=subBarCoords(overlay,coordinates), a=C[0], b=C[1];
    const r=Math.sqrt((b.x-a.x)**2+(b.y-a.y)**2); const st=dstyle(overlay); const rl=lsLine(st);
    const ring=[]; for(let i=0;i<=48;i++){ const t=i/48*2*Math.PI; ring.push({x:a.x+r*Math.cos(t), y:a.y+r*Math.sin(t)}); }
    return [{type:'circle', ignoreEvent:true, attrs:{x:a.x,y:a.y,r},
      styles:{style:'stroke_fill', color:shapeFill(st), borderColor:st.color, borderSize:st.size, borderStyle:rl.style, borderDashedValue:rl.dashedValue||[2,2]}},
      edgeHitFig(ring),
      ...boxTextFigs(overlay,{x:a.x-r,y:a.y-r,w:2*r,h:2*r})];
  }
});
// ===================== custom overlay: ellipse (3 klik ala TradingView) =====================
// Klik 1–2 = ujung sumbu (boleh miring), klik 3 = tinggi (jarak TEGAK LURUS ke sumbu). Selama 2 titik
// hanya garis sumbu yang tampak. Setelah jadi (expandEllipse, onDrawEnd) objek punya 4 TITIK = 4 handle
// DI KURVA, persis TV: P0 & P1 ujung sumbu, P2 & P3 ujung sumbu yang lain (P2 di sisi klik ke-3).
// Render 4 titik memakai DIAMETER SEKAWAN (c + u·cos t + v·sin t, u=P1−c, v=P2−c): bentuk itu tetap
// ellipse yang melewati keempat handle walau skala sumbu harga/waktu berubah (zoom = transformasi afin).
// Ellipse TERSIMPAN LAMA (2 titik = sudut kotak pembatas) tak dimigrasi: tetap kotak pembatas.
function ellipseFigs(overlay, c, u, v){
  const st=dstyle(overlay), rl=lsLine(st);
  const pts=[]; const N=64; for(let i=0;i<=N;i++){ const t=i/N*2*Math.PI, k=Math.cos(t), m=Math.sin(t);
    pts.push({x:c.x+u.x*k+v.x*m, y:c.y+u.y*k+v.y*m}); }
  const ex=Math.hypot(u.x,v.x), ey=Math.hypot(u.y,v.y);   // kotak pembatas
  return [{type:'polygon', ignoreEvent:true, attrs:{coordinates:pts},
    styles:{style:'stroke_fill', color:shapeFill(st), borderColor:st.color, borderSize:st.size, borderStyle:rl.style, borderDashedValue:rl.dashedValue||[2,2]}},
    edgeHitFig(pts),
    ...boxTextFigs(overlay,{x:c.x-ex,y:c.y-ey,w:2*ex,h:2*ey})];
}
// Ujung sumbu kedua (piksel) dari sumbu p→q dan titik tinggi r: [di sisi r, seberangnya].
function ellipseMinorPx(p, q, r){
  const L=Math.hypot(q.x-p.x, q.y-p.y); if(L<1e-6) return null;
  const c={x:(p.x+q.x)/2, y:(p.y+q.y)/2}, nx=-(q.y-p.y)/L, ny=(q.x-p.x)/L;
  const d=(r.x-c.x)*nx+(r.y-c.y)*ny;
  return [{x:c.x+nx*d, y:c.y+ny*d}, {x:c.x-nx*d, y:c.y-ny*d}];
}
function ellipsePxAnchor(c){ const fa=fracAnchorFromPx(c.x), v=pxToValue(c.y); return (fa && v!=null) ? {dataIndex:fa.dataIndex, value:v} : null; }
// 3 titik (hasil klik) → 4 titik di kurva. Dipanggil di onDrawEnd.
function expandEllipse(o){
  if(!o || o.name!=='ellipse' || !o.points || o.points.length!==3) return;
  const px=o.points.map(anchorPx); if(px.some(c=>!c)) return;
  const m=ellipseMinorPx(px[0], px[1], px[2]); if(!m) return;
  const a2=ellipsePxAnchor(m[0]), a3=ellipsePxAnchor(m[1]); if(!a2||!a3) return;
  try{ chart.overrideOverlay({id:o.id, points:[o.points[0], o.points[1], a2, a3]}); }catch(_){}
}
// Seret handle ellipse 4 titik (TV): P0/P1 = ujung itu bebas, ujung lain diam, sumbu boleh berputar,
// panjang sumbu tegak lurus dipertahankan. P2/P3 = hanya panjang sumbu tegak lurus, simetris (posisi
// kursor diproyeksikan ke garis tegak lurus; geser sejajar sumbu diabaikan). Balikan 4 titik / null.
// circle=true (Shift saat seret P0/P1, TV): sumbu pendek = setengah sumbu → lingkaran.
function ellipseDragPoints(pts, i, ex, ey, circle){
  const px=pts.map(anchorPx); if(px.some(c=>!c)) return null;
  // Ujung sumbu (P0/P1) = titik klik → X di tengah candle, sama dgn saat menggambar & tool lain.
  // Ujung sumbu pendek (P2/P3) turunan → posisi pecahan (tepat di kurva).
  const snapX=(i===0||i===1) ? snapPxToBar(ex) : ex, cur={x:snapX, y:ey};
  const barA=(c)=>{ const fa=barAnchorFromPx(c.x), v=pxToValue(c.y); return (fa && v!=null) ? {dataIndex:fa.dataIndex, value:v} : null; };
  let p=px[0], q=px[1], r=px[2];
  if(i===0||i===1){
    const L0=Math.hypot(q.x-p.x, q.y-p.y); if(L0<1e-6) return null;
    const c0={x:(p.x+q.x)/2, y:(p.y+q.y)/2}, n0x=-(q.y-p.y)/L0, n0y=(q.x-p.x)/L0;
    let d=(r.x-c0.x)*n0x+(r.y-c0.y)*n0y;                       // panjang sumbu tegak lurus (bertanda)
    if(i===0) p=cur; else q=cur;
    const L=Math.hypot(q.x-p.x, q.y-p.y); if(L<1e-6) return null;
    if(circle) d=(d<0?-1:1)*L/2;
    const c={x:(p.x+q.x)/2, y:(p.y+q.y)/2}, nx=-(q.y-p.y)/L, ny=(q.x-p.x)/L;
    r={x:c.x+nx*d, y:c.y+ny*d};
  } else if(i===2||i===3){
    r=cur;
  } else return null;
  const m=ellipseMinorPx(p, q, r); if(!m) return null;
  // titik yang diseret tetap di bawah kursor: P3 diseret → ia sisi "r"
  const a0=(i===0)?barA(p):pts[0], a1=(i===1)?barA(q):pts[1];
  const s2=ellipsePxAnchor(i===3?m[1]:m[0]), s3=ellipsePxAnchor(i===3?m[0]:m[1]);
  if(!a0||!a1||!s2||!s3) return null;
  return [a0, a1, s2, s3];
}
klinecharts.registerOverlay({
  name:'ellipse', totalStep:4, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates})=>{
    if(coordinates.length<2) return [];
    const C=subBarCoords(overlay,coordinates);
    if(C.length===2 && overlay && overlay.id===inProgressId){   // sedang menarik sumbu
      const st=dstyle(overlay);
      return [{type:'line', attrs:{coordinates:[C[0],C[1]]}, styles:Object.assign({color:st.color,size:st.size},lsLine(st))}];
    }
    if(C.length===2){                                           // muatan lama: kotak pembatas 2 sudut
      const xs=C.map(c=>c.x), ys=C.map(c=>c.y);
      return ellipseFigs(overlay, {x:(xs[0]+xs[1])/2, y:(ys[0]+ys[1])/2}, {x:Math.abs(xs[1]-xs[0])/2, y:0}, {x:0, y:Math.abs(ys[1]-ys[0])/2});
    }
    const p=C[0], q=C[1], c={x:(p.x+q.x)/2, y:(p.y+q.y)/2}, u={x:q.x-c.x, y:q.y-c.y};
    const r = C.length>=4 ? C[2] : (ellipseMinorPx(p, q, C[2])||[c])[0];   // 3 titik (klik ke-3 berjalan) → proyeksi tegak lurus
    return ellipseFigs(overlay, c, u, {x:r.x-c.x, y:r.y-c.y});
  }
});
// ===================== custom overlay: arrow (pangkal → ujung, dgn kepala) =====================
klinecharts.registerOverlay({
  name:'arrow', totalStep:3, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates})=>{
    if(coordinates.length<2) return [];
    const C=subBarCoords(overlay,coordinates), a=C[0], b=C[1]; const st=dstyle(overlay); const ls=lsLine(st);
    const ang=Math.atan2(b.y-a.y,b.x-a.x), hl=Math.max(10,st.size*6), spread=Math.PI/7;
    const h1={x:b.x-hl*Math.cos(ang-spread), y:b.y-hl*Math.sin(ang-spread)};
    const h2={x:b.x-hl*Math.cos(ang+spread), y:b.y-hl*Math.sin(ang+spread)};
    const line=Object.assign({color:st.color,size:st.size},ls);
    return [
      {type:'line', attrs:{coordinates:[a,b]}, styles:line},
      {type:'line', attrs:{coordinates:[h1,b]}, styles:line},
      {type:'line', attrs:{coordinates:[h2,b]}, styles:line},
      ...lineTextFigs(overlay,[a,b]),
    ];
  }
});
// ===================== custom overlay: path (polyline multi-titik, ala TradingView Path) =====================
// totalStep SENGAJA tak diisi → klinecharts menjadikannya 1 = titik tak terbatas (nextStep tak pernah
// "selesai"). Objek selesai lewat double-click (forceComplete bawaan klinecharts) atau Esc
// (finishInProgressPath, js/draw-tools.js); titik ganda dari double-click dibuang trimPathPoints.
// Kepala panah: lineEnd default 'arrow', lineStart default 'normal' — sama dgn default TV.
// Kepala SELALU garis solid (dash pada kepala sepanjang 10px cuma jadi bintik).
function pathHeadFigs(C, atEnd, st){
  // ujung + titik pembanding pertama yang BERBEDA (saat menggambar, rubber-band bisa menumpuk di titik terakhir)
  const tip=atEnd?C[C.length-1]:C[0];
  let from=null;
  for(let k=1;k<C.length;k++){ const q=atEnd?C[C.length-1-k]:C[k]; if(Math.hypot(q.x-tip.x,q.y-tip.y)>0.5){ from=q; break; } }
  if(!from) return [];
  const ang=Math.atan2(tip.y-from.y,tip.x-from.x), hl=Math.max(10,st.size*6), spread=Math.PI/7;
  const h1={x:tip.x-hl*Math.cos(ang-spread), y:tip.y-hl*Math.sin(ang-spread)};
  const h2={x:tip.x-hl*Math.cos(ang+spread), y:tip.y-hl*Math.sin(ang+spread)};
  return [{type:'line', attrs:{coordinates:[h1,tip,h2]}, styles:{color:st.color,size:st.size,style:'solid'}}];
}
klinecharts.registerOverlay({
  name:'path', needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates})=>{
    const C=subBarCoords(overlay,coordinates).filter(c=>c&&isFinite(c.x)&&isFinite(c.y));
    if(C.length<2) return [];
    const st=dstyle(overlay);
    const figs=[{type:'line', attrs:{coordinates:C}, styles:Object.assign({color:st.color,size:st.size},lsLine(st))}];
    if(st.lineEnd==='arrow') figs.push(...pathHeadFigs(C,true,st));
    if(st.lineStart==='arrow') figs.push(...pathHeadFigs(C,false,st));
    return figs;
  }
});
// ===================== custom overlay: callout (anchor → kotak teks + penunjuk) =====================
klinecharts.registerOverlay({
  name:'callout', totalStep:3, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates})=>{
    if(coordinates.length<2) return [];
    const C=subBarCoords(overlay,coordinates), a=C[0], b=C[1]; const st=dstyle(overlay); const ls=lsLine(st);
    const raw=(overlay&&overlay.extendData)? String(overlay.extendData):'';
    const empty=(raw===''), t = empty ? 'Add text' : raw;   // kosong → placeholder muted, bukan teks literal
    const ts=textStyle(overlay), lines=t.split('\n'), lh=ts.lh, pad=6, cw=Math.max(...lines.map(l=>l.length))*textCharW(ts)+pad*2, ch=lines.length*lh+pad*2;
    const bx=b.x-cw/2, by=b.y-ch/2;
    const figs=[
      {type:'line', ignoreEvent:true, attrs:{coordinates:[a,{x:b.x,y:b.y}]}, styles:Object.assign({color:st.color,size:st.size},ls)},   // TV: penunjuk bukan area hit, hanya kotak label
      {type:'rect', attrs:{x:bx,y:by,width:cw,height:ch}, styles:{style:'stroke_fill', color:shapeFill(st), borderColor:st.color, borderSize:st.size, borderStyle:ls.style}},
    ];
    if(overlay.id===editingTextId) return figs;   // sedang diedit → teks dirender oleh editor (kotak+penunjuk tetap tampil)
    lines.forEach((ln,i)=>figs.push({type:'text', attrs:{x:bx+pad,y:by+pad+i*lh, text:ln, align:'left', baseline:'top'},
      styles:textFigStyles(ts, empty?drawTextMuted:null)}));
    return figs;
  }
});

// ===================== custom overlay: arrow mark up / down (marker 1-klik, ukuran tetap) =====================
// Silhouette panah berukuran pixel-tetap di titik klik (anchor = ujung/tip panah).
function arrowMarkFigures(dir){ // dir: -1 = up (tip di atas), +1 = down (tip di bawah)
  return ({overlay,coordinates})=>{
    if(!coordinates.length) return [];
    const p=subBarCoords(overlay,coordinates)[0]; const st=dstyle(overlay);
    const H=22, hh=10, hw=7, sw=3;          // tinggi total, tinggi kepala, ½ lebar kepala, ½ lebar batang
    const x=p.x, y=p.y, d=dir;               // tip di (x,y); tumbuh ke arah -d
    const pts=[
      {x:x,      y:y},                        // tip
      {x:x+hw,   y:y-d*hh},                   // bahu kanan
      {x:x+sw,   y:y-d*hh},                   // dalam kanan
      {x:x+sw,   y:y-d*H},                    // bawah kanan
      {x:x-sw,   y:y-d*H},                    // bawah kiri
      {x:x-sw,   y:y-d*hh},                   // dalam kiri
      {x:x-hw,   y:y-d*hh},                   // bahu kiri
    ];
    return [{type:'polygon', attrs:{coordinates:pts}, styles:{style:'fill', color:st.color}},
      ...markTextFigs(overlay, {x, y:y-d*H}, d)];   // teks opsional (tab Text) di ujung ekor
  };
}
klinecharts.registerOverlay({ name:'arrowMarkUp',   totalStep:2, needDefaultPointFigure:true, createPointFigures:arrowMarkFigures(-1) });
klinecharts.registerOverlay({ name:'arrowMarkDown', totalStep:2, needDefaultPointFigure:true, createPointFigures:arrowMarkFigures(+1) });

// state drag presisi (intercept onPressedMoving di delHooks; klinecharts default meng-snap ke bar).
// Berlaku untuk SEMUA tool sub-bar, bukan cuma trendline — karena itu namanya bukan tlDrag lagi.
let dragBase=null;
// custom overlay: Trendline (2 titik) dengan teks opsional — klik 2× utk edit
klinecharts.registerOverlay({
  name:'trendline', totalStep:3, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates})=>{
    if(coordinates.length<2) return [];
    const C=subBarCoords(overlay,coordinates);    // render via interpolasi sub-bar
    const a=C[0], b=C[1];
    const st=dstyle(overlay);
    const figs=[{type:'line',attrs:{coordinates:[a,b]},styles:Object.assign({color:st.color,size:st.size},lsLine(st))}];
    const raw=overlay&&overlay.extendData, t=(raw!=null?String(raw):'');
    if(t!==''){ const ts=textStyle(overlay), ha=st.textAlign||'center', va=st.textValign||'top', off=4;
      const px = ha==='left' ? a.x : ha==='right' ? b.x : (a.x+b.x)/2;
      const py = ha==='left' ? a.y : ha==='right' ? b.y : (a.y+b.y)/2;
      const ty = va==='top' ? py-off : va==='bottom' ? py+off : py;
      const bl = va==='top' ? 'bottom' : va==='bottom' ? 'top' : 'middle';
      figs.push({type:'text',attrs:{x:px,y:ty,text:t,align:ha,baseline:bl},
        styles:textFigStyles(ts)}); }
    else if(showAddTextHint(overlay))    // kosong + hover/terpilih → "Add text" muted DI GARIS (bisa diklik utk input inline)
      figs.push({type:'text',attrs:{x:(a.x+b.x)/2,y:(a.y+b.y)/2,text:'Add text',align:'center',baseline:'middle'},
        styles:{color:drawTextMuted,size:10,family:AXIS_FONT,backgroundColor:'transparent',borderColor:'transparent',paddingLeft:0,paddingRight:0,paddingTop:0,paddingBottom:0}});
    // Selama MENGGAMBAR tak ada buletan handle sama sekali (default disembunyikan via HIDDEN_POINT).
    // Buletan hanya muncul saat objek yg SUDAH JADI di-hover/pilih (handle default dikembalikan di onDrawEnd).
    return figs;
  },
});

// garis horizontal/vertikal: override bawaan klinecharts agar penanda harga (axis Y) &
// penanda waktu (axis X) SELALU tampil — bukan cuma saat garis terpilih. Bawaan klinecharts
// meng-gate "default axis figure" ke overlay yang sedang aktif; di sini kita render lewat
// createY/XAxisFigures yang TIDAK ter-gate, jadi tag selalu nempel di axis.
function axisTagColor(o){ return (o&&o.styles&&o.styles.line&&o.styles.line.color)||'#4a71ff'; }
// pill tanggal di sumbu X — desain seragam persis label hover crosshair (crosshairDate +
// chTextStyle: Inter 10px bold, radius 4, padding 6/3). Background ikut warna objek (axisTagColor),
// bukan biru fixed spt hover. Dipakai semua overlay berbasis waktu (vertical line, date range).
function xDateFig(x, ts, overlay){ return {type:'text', ignoreEvent:true,
  attrs:{x, y:0, text:crosshairDate(ts), align:'center'},
  styles:{color:'#fff', backgroundColor:axisTagColor(overlay), borderColor:'rgba(0,0,0,0)',
    size:10, family:AXIS_FONT, weight:'bold', borderRadius:4,
    paddingLeft:6, paddingRight:6, paddingTop:3, paddingBottom:3}}; }
klinecharts.registerOverlay({
  name:'horizontalStraightLine', totalStep:2, needDefaultPointFigure:true,
  needDefaultXAxisFigure:false, needDefaultYAxisFigure:false,  // tag harga (Y) kita render sendiri; tanggal (X) tak perlu utk garis horizontal
  createPointFigures:({overlay,coordinates,bounding})=>{ const cy=coordinates[0].y, seg=[{x:0,y:cy},{x:bounding.width,y:cy}]; return [
    // grab-zone transparan ±6px (hit-test garis bawaan cuma ±2px → nyaris tak bisa diklik/dihapus)
    {type:'rect', attrs:{x:0,y:cy-6,width:bounding.width,height:12}, styles:{style:'fill',color:'rgba(0,0,0,0)',borderColor:'rgba(0,0,0,0)'}},
    {type:'line', attrs:{coordinates:seg}}, ...lineTextFigs(overlay,seg) ]; },
  createYAxisFigures:({overlay,coordinates,bounding,yAxis})=>{
    const c=coordinates[0], p=overlay.points[0]; if(!c||!p||p.value==null) return [];
    const fromZero = yAxis&&yAxis.isFromZero&&yAxis.isFromZero();
    // tag harga disamakan dgn gaya halus label hover crosshair: styling chTextStyle
    // (Inter 10px bold, radius 4, padding 6/3). Background tetap ikut warna garis
    // (axisTagColor), bukan biru fixed spt hover — mirror fix garis vertikal.
    return [{type:'text', ignoreEvent:true,
      attrs:{x:fromZero?0:bounding.width, y:c.y, text:fmtPx(p.value), align:fromZero?'left':'right', baseline:'middle'},
      styles:{color:'#fff', backgroundColor:axisTagColor(overlay), borderColor:'rgba(0,0,0,0)',
        size:10, family:AXIS_FONT, weight:'bold', borderRadius:4,
        paddingLeft:6, paddingRight:6, paddingTop:3, paddingBottom:3}}];
  }
});
klinecharts.registerOverlay({
  name:'verticalStraightLine', totalStep:2, needDefaultPointFigure:true,
  needDefaultXAxisFigure:false, needDefaultYAxisFigure:false,  // tag waktu (X) kita render sendiri & selalu; price (Y) tak perlu utk garis vertikal
  createPointFigures:({overlay,coordinates,bounding})=>{ const cx=coordinates[0].x, seg=[{x:cx,y:0},{x:cx,y:bounding.height}]; return [
    // grab-zone transparan ±6px (hit-test garis bawaan cuma ±2px → nyaris tak bisa diklik/dihapus)
    {type:'rect', attrs:{x:cx-6,y:0,width:12,height:bounding.height}, styles:{style:'fill',color:'rgba(0,0,0,0)',borderColor:'rgba(0,0,0,0)'}},
    {type:'line', attrs:{coordinates:seg}}, ...lineTextFigs(overlay,seg) ]; },
  createXAxisFigures:({overlay,coordinates})=>{
    const c=coordinates[0], p=overlay.points[0], ts=tsOf(p); if(!c||!p||ts==null) return [];
    return [xDateFig(c.x, ts, overlay)];   // pill tanggal seragam ala hover crosshair
  }
});

// Cross Line (TV, ⌥C): garis horizontal + vertikal selebar pane lewat SATU titik. Waktu di-snap ke
// candle (BAR_ANCHOR, spt Vertical Line), harga bebas. Tag harga di sumbu Y + pill tanggal di sumbu X.
// Tanpa teks & tanpa alert (TV: dialog Style/Coordinates/Visibility, menu tanpa "Add alert").
klinecharts.registerOverlay({
  name:'crossLine', totalStep:2, needDefaultPointFigure:true,
  needDefaultXAxisFigure:false, needDefaultYAxisFigure:false,
  createPointFigures:({coordinates,bounding})=>{ const c=coordinates[0]; if(!c) return [];
    const clear={style:'fill',color:'rgba(0,0,0,0)',borderColor:'rgba(0,0,0,0)'};
    return [
      // grab-zone transparan ±6px di kedua garis (hit-test garis bawaan cuma ±2px)
      {type:'rect', attrs:{x:0,y:c.y-6,width:bounding.width,height:12}, styles:clear},
      {type:'rect', attrs:{x:c.x-6,y:0,width:12,height:bounding.height}, styles:clear},
      {type:'line', attrs:{coordinates:[{x:0,y:c.y},{x:bounding.width,y:c.y}]}},
      {type:'line', attrs:{coordinates:[{x:c.x,y:0},{x:c.x,y:bounding.height}]}} ]; },
  createXAxisFigures:({overlay,coordinates})=>{
    const c=coordinates[0], p=overlay.points[0], ts=tsOf(p); if(!c||!p||ts==null) return [];
    return [xDateFig(c.x, ts, overlay)];
  },
  createYAxisFigures:({overlay,coordinates,bounding,yAxis})=>{
    const c=coordinates[0], p=overlay.points[0]; if(!c||!p||p.value==null) return [];
    const fromZero = yAxis&&yAxis.isFromZero&&yAxis.isFromZero();
    return [{type:'text', ignoreEvent:true,
      attrs:{x:fromZero?0:bounding.width, y:c.y, text:fmtPx(p.value), align:fromZero?'left':'right', baseline:'middle'},
      styles:{color:'#fff', backgroundColor:axisTagColor(overlay), borderColor:'rgba(0,0,0,0)',
        size:10, family:AXIS_FONT, weight:'bold', borderRadius:4,
        paddingLeft:6, paddingRight:6, paddingTop:3, paddingBottom:3}}];
  }
});

// Garis BAWAAN klinecharts (ray/extended/horizontal ray/price line) didaftarkan ulang dgn nama
// yang sama: template aslinya dibungkus, ditambah teks (lineTextFigs) di ruas yang tampak = figure
// 'line' pertama hasil template asli. Geometri, drag (performEvent*) & label harga priceLine tetap
// persis bawaan — kita hanya menambah figure, tak menulis ulang.
['rayLine','straightLine','horizontalRayLine','priceLine'].forEach(name=>{
  const C=klinecharts.getOverlayClass(name); if(!C) return;
  const base=new C({}), tpl={name};
  ['totalStep','needDefaultPointFigure','needDefaultXAxisFigure','needDefaultYAxisFigure',
   'createXAxisFigures','createYAxisFigures','performEventPressedMove','performEventMoveForDrawing']
    .forEach(k=>{ if(base[k]!=null) tpl[k]=base[k]; });
  // Horizontal Ray = 1 klik, SATU jangkar, selalu ke KANAN (TradingView). totalStep 2 → selesai di
  // klik pertama. Gambar tersimpan lama (2 titik, bisa mengarah kiri) tetap dirender oleh bawaan
  // dgn titik ke-2 sebagai penentu arah — sengaja tak dimigrasi.
  if(name==='horizontalRayLine') tpl.totalStep=2;
  tpl.createPointFigures=(args)=>{
    if(name==='horizontalRayLine' && args.coordinates && args.coordinates.length===1){
      const c=args.coordinates[0]; args=Object.assign({}, args, {coordinates:[c, {x:c.x+1, y:c.y}]});
    }
    const figs=base.createPointFigures(args)||[], ln=figs.find(f=>f&&f.type==='line');
    const seg=ln&&ln.attrs&&ln.attrs.coordinates;
    return ln ? figs.concat(lineTextFigs(args.overlay, (name==='rayLine'||name==='straightLine')&&args.bounding ? clipSegY(seg,args.bounding.height) : seg)) : figs;
  };
  if(name==='horizontalRayLine' && tpl.performEventPressedMove){   // bawaan menyentuh points[1] tanpa cek
    const pm=tpl.performEventPressedMove; tpl.performEventPressedMove=(a)=>{ if(a&&a.points&&a.points.length>=2) pm(a); };
  }
  klinecharts.registerOverlay(tpl);
});

// Channel bawaan (parallel/price) dibungkus dgn cara sama: + isi (polygon) di antara dua garis TERLUAR
// hasil template asli + teks di ruas p0–p1 yang digambar pengguna (bukan garis selebar layar).
// priceChannelLine: garis [0] = sumbu tengah, [1]/[2] = tepi → isi antara [1] & [2].
['parallelStraightLine','priceChannelLine'].forEach(name=>{
  const C=klinecharts.getOverlayClass(name); if(!C) return;
  const base=new C({}), tpl={name};
  ['totalStep','needDefaultPointFigure','needDefaultXAxisFigure','needDefaultYAxisFigure',
   'createXAxisFigures','createYAxisFigures','performEventPressedMove','performEventMoveForDrawing']
    .forEach(k=>{ if(base[k]!=null) tpl[k]=base[k]; });
  tpl.createPointFigures=(args)=>{
    const figs=base.createPointFigures(args)||[], ln=figs.find(f=>f&&f.type==='line'), L=ln&&ln.attrs;
    const st=dstyle(args.overlay), pre=[];
    if(Array.isArray(L)&&L.length>=2){
      const [p,q]=L.length>2?[L[1],L[2]]:[L[0],L[1]];
      // TV: isi channel ADALAH area hit (klik di dalam memilih / menyeret channel). Tanpa fill
      // poligonnya tetap ada, transparan, khusus utk hit-test.
      pre.push({type:'polygon',
        attrs:{coordinates:[p.coordinates[0],p.coordinates[1],q.coordinates[1],q.coordinates[0]]},
        styles:{style:'fill', color:+st.fillAlpha>0 ? shapeFill(st) : 'rgba(0,0,0,0)'}});
    }
    const c=args.coordinates;
    return pre.concat(figs, c&&c.length>=2 ? lineTextFigs(args.overlay,[c[0],c[1]]) : []);
  };
  klinecharts.registerOverlay(tpl);
});

// Fib Line bawaan dibungkus dgn cara sama: + teks pengguna di dalam kotak kedua titik tarikan
// (level 1 & 0 jatuh tepat di y kedua titik itu). Level, label & drag tetap persis bawaan.
(function(){
  const C=klinecharts.getOverlayClass('fibonacciLine'); if(!C) return;
  const base=new C({}), tpl={name:'fibonacciLine'};
  ['totalStep','needDefaultPointFigure','needDefaultXAxisFigure','needDefaultYAxisFigure',
   'createXAxisFigures','createYAxisFigures','performEventPressedMove','performEventMoveForDrawing']
    .forEach(k=>{ if(base[k]!=null) tpl[k]=base[k]; });
  tpl.createPointFigures=(args)=>{
    const figs=base.createPointFigures(args)||[], c=args.coordinates;
    if(!c||c.length<2) return figs;
    const x=Math.min(c[0].x,c[1].x), y=Math.min(c[0].y,c[1].y);
    return figs.concat(boxTextFigs(args.overlay,{x, y, w:Math.abs(c[1].x-c[0].x), h:Math.abs(c[1].y-c[0].y)}));
  };
  klinecharts.registerOverlay(tpl);
})();

// custom overlay: Fibonacci Retracement (lebar = selebar tarikan, arah ikut tarik)
// Setelan per objek di objStyle[id] (tab Style, js/draw-style-modal.js) → ikut persist, sync server,
// copy/paste & clone. Level & background punya DEFAULT global (localStorage br_fibLevels/br_fibBg):
// Fib baru men-snapshot default saat dibuat (snapshotFibSettings), Fib lama tanpa snapshot tetap
// mengikuti default — pola yang sama dgn setelan posisi (js/draw-position-inputs.js).
// fibLevels di objStyle SELALU diganti array baru (tak pernah dimutasi): clone menyalin objStyle
// secara dangkal, jadi mutasi di tempat akan ikut mengubah salinannya.
// default Fib Retracement ala TradingView (diverifikasi 2026-11-27). Dulu [0,0.5,1]: Fib LAMA tanpa
// snapshot level (dibuat sebelum snapshotFibSettings ada) tetap memakai default lama itu selama
// pengguna belum pernah menyetel default sendiri → objek tersimpan tak berubah tampilan.
const FIB_DEFAULT=[0,0.5,0.618,0.786,1];
const FIB_DEFAULT_LEGACY=[0,0.5,1];
// warna per-level ala TradingView (level umum di-map; lainnya pakai palet berputar) — dipakai sbg warna default
const FIB_COLORS={0:'#787b86',0.236:'#f23645',0.382:'#ff9800',0.5:'#4caf50',0.618:'#089981',0.786:'#00bcd4',1:'#787b86',1.272:'#f23645',1.414:'#ff9800',1.618:'#4caf50',2:'#787b86',2.618:'#089981'};
const FIB_PALETTE=['#787b86','#f23645','#ff9800','#4caf50','#089981','#00bcd4','#2962ff','#9c27b0'];
function fibColor(Lv,i){ return FIB_COLORS[Lv]!=null?FIB_COLORS[Lv]:FIB_PALETTE[i%FIB_PALETTE.length]; }
// tiap level: {value, color, on, text?} (text: js/fib-level-text.js). on=false = level disimpan tapi tak digambar (checkbox ala TV)
// Trend-Based Fib Extension: default level ala TradingView (proyeksi C + (B−A)·Lv)
const FIB_EXT_DEFAULT=[0,0.236,0.382,0.5,0.618,0.786,1,1.618,2.618,3.618,4.236];
const isFibExt=(o)=>!!o&&o.name==='fibExtension';
function defaultFibLevels(o){ return (isFibExt(o)?FIB_EXT_DEFAULT:FIB_DEFAULT).map((v,i)=>({value:v,color:fibColor(v,i),on:true})); }
function normFibLevels(raw){
  if(!Array.isArray(raw)||!raw.length) return null;
  // migrasi skema lama (array angka) → array objek {value,color,on}
  const out=raw.map((it,i)=> (typeof it==='number') ? {value:it,color:fibColor(it,i),on:true}
    : Object.assign({value:+it.value, color:it.color||fibColor(+it.value,i), on:it.on!==false},
        it.text?{text:String(it.text)}:null)).filter(l=>isFinite(l.value));
  return out.length?out:null;
}
let fibLevels;   // DEFAULT level utk Fib baru (& Fib lama tanpa snapshot)
try{ fibLevels=normFibLevels(JSON.parse(localStorage.getItem('br_fibLevels'))); }catch(e){ fibLevels=null; }
// referensi default bawaan: selama fibLevels masih objek INI (pengguna belum menyetel default),
// Fib lama tanpa snapshot memakai FIB_DEFAULT_LEGACY, bukan FIB_DEFAULT yang baru
const FIB_BUILTIN=fibLevels?null:defaultFibLevels();
if(!fibLevels) fibLevels=FIB_BUILTIN;
const FIB_LEGACY_LEVELS=FIB_DEFAULT_LEGACY.map((v,i)=>({value:v,color:fibColor(v,i),on:true}));
// default terpisah utk Fib Extension (level-nya beda total: 1.618/2.618/… tak lazim di Retracement)
let fibExtLevels;
try{ fibExtLevels=normFibLevels(JSON.parse(localStorage.getItem('br_fibExtLevels')))||defaultFibLevels({name:'fibExtension'}); }
catch(e){ fibExtLevels=defaultFibLevels({name:'fibExtension'}); }
const FIB_TOOLS={fib3:1, fibExtension:1};
function redrawFibs(){ drawIds.forEach(id=>{ try{ const o=chart.getOverlayById(id); if(o&&FIB_TOOLS[o.name]) chart.overrideOverlay({id,points:o.points}); }catch(e){} }); }
function saveFibLevels(){ try{localStorage.setItem('br_fibLevels',JSON.stringify(fibLevels));}catch(e){} redrawFibs(); }
// background isian antar level (default global): default MATI; opacity %
let fibBg;
try{ const raw=JSON.parse(localStorage.getItem('br_fibBg')); fibBg=(raw&&typeof raw==='object')?{on:!!raw.on,opacity:Math.max(0,Math.min(100,(+raw.opacity||12)))}:{on:false,opacity:12}; }
catch(e){ fibBg={on:false,opacity:12}; }
let fibExtBg;
try{ const raw=JSON.parse(localStorage.getItem('br_fibExtBg')); fibExtBg=(raw&&typeof raw==='object')?{on:!!raw.on,opacity:Math.max(0,Math.min(100,(+raw.opacity||12)))}:{on:false,opacity:12}; }
catch(e){ fibExtBg={on:false,opacity:12}; }
function saveFibBg(){ try{localStorage.setItem('br_fibBg',JSON.stringify(fibBg));}catch(e){} redrawFibs(); }
function alphaHex(pct){ const a=Math.max(0,Math.min(255,Math.round(pct/100*255))); return a.toString(16).padStart(2,'0'); }
// level & background efektif sebuah Fib: snapshot objek, fallback ke default global
// default yang dipakai objek TANPA snapshot: Fib Retracement yang sedang digambar (inProgressId) ikut
// default baru; Fib lama tanpa snapshot ikut default lama selama default global belum disetel pengguna
function fibDefaultFor(o){
  if(isFibExt(o)) return fibExtLevels;
  let ip=null; try{ ip=inProgressId; }catch(_){}   // js/draw-tools.js (dimuat belakangan)
  if(fibLevels===FIB_BUILTIN && o && o.id!==ip) return FIB_LEGACY_LEVELS;
  return fibLevels;
}
function fibLevelsOf(o){ const s=(o&&objStyle[o.id])||{}; return normFibLevels(s.fibLevels)||fibDefaultFor(o); }
function fibBgOf(o){ const s=(o&&objStyle[o.id])||{}, d=isFibExt(o)?fibExtBg:fibBg;
  return {on: s.fibBg!=null?!!s.fibBg:d.on, opacity: s.fibBgAlpha!=null?Math.max(0,Math.min(100,+s.fibBgAlpha||0)):d.opacity}; }
// dipanggil saat Fib selesai digambar: bekukan default saat ini ke objek
function snapshotFibSettings(o){
  if(!o||!FIB_TOOLS[o.name]) return;
  const s=objStyle[o.id]||{};
  if(Array.isArray(s.fibLevels)) return;   // sudah punya (paste/clone/restore)
  const bg=fibBgOf(o);
  setObjStyle(o.id,{fibLevels:(isFibExt(o)?fibExtLevels:fibLevels).map(l=>Object.assign({},l)), fibBg:bg.on, fibBgAlpha:bg.opacity});   // Fib BARU → default saat ini (bukan fallback lama)
}
// tulis level/background ke objek DAN default (Fib berikutnya mewarisi setelan terakhir)
function setFibLevels(o, levels){
  const L=normFibLevels(levels)||defaultFibLevels(o), copy=L.map(({value,color,on})=>({value,color,on}));   // default global tanpa teks level
  if(isFibExt(o)){ fibExtLevels=copy; try{localStorage.setItem('br_fibExtLevels',JSON.stringify(copy));}catch(e){} }
  else { fibLevels=copy; try{localStorage.setItem('br_fibLevels',JSON.stringify(copy));}catch(e){} }
  if(o) setObjStyle(o.id,{fibLevels:L.map(l=>Object.assign({},l))});
}
function setFibBg(o, patch){
  const cur=fibBgOf(o), nx={on:patch.on!=null?!!patch.on:cur.on, opacity:patch.opacity!=null?Math.max(0,Math.min(100,+patch.opacity||0)):cur.opacity};
  if(isFibExt(o)){ fibExtBg=Object.assign({},nx); try{localStorage.setItem('br_fibExtBg',JSON.stringify(nx));}catch(e){} }
  else { fibBg=Object.assign({},nx); try{localStorage.setItem('br_fibBg',JSON.stringify(nx));}catch(e){} }
  if(o) setObjStyle(o.id,{fibBg:nx.on, fibBgAlpha:nx.opacity});
}
// teks label sebuah level: "61.80%" / "0.618", + " (harga)" bila Prices aktif
function fibLabel(r, st){
  const lv = st.fibLevelsMode==='value' ? String(+r.Lv.toFixed(4)) : (r.Lv*100).toFixed(2)+'%';
  const showLv = st.fibShowLevels!==false, showPx = !!st.fibShowPrices;
  if(showLv&&showPx) return lv+' ('+fmtPx(r.price)+')';
  if(showPx) return fmtPx(r.price);
  return showLv ? lv : '';
}

// Arah ujung 0% Fib Retracement: dari extendData bila sudah final (box 8-titik); saat preview (2 titik,
// extendData belum ada) diturunkan dari tarikan → 0% di titik akhir, sama spt hasil final (anti-flip).
function fibZeroTop(overlay){
  const ed=overlay.extendData;
  if(ed && typeof ed==='object' && ed.zeroTop!=null) return ed.zeroTop!==false;
  const p0=overlay.points[0], p1=overlay.points[1];
  return (p0&&p1&&p0.value!=null&&p1.value!=null) ? (p1.value>=p0.value) : true;
}
// Harga satu level (nilai Lv, aktif atau tidak) — murni dari titik & gaya objek, tanpa koordinat layar.
// Dipakai alert Fib (js/draw-alert.js): rumusnya HARUS sama dgn fibRowsOf/fibExtRowsOf supaya level
// yang diawasi server persis level yang tergambar.
function fibPriceAt(o, Lv){
  const P=(o&&o.points)||[];
  if(isFibExt(o)){
    if(P.length<3||[0,1,2].some(i=>!P[i]||P[i].value==null)) return null;
    return P[2].value+(P[1].value-P[0].value)*Lv;
  }
  const vals=P.map(p=>p&&p.value).filter(v=>v!=null); if(vals.length<2) return null;
  const vTop=Math.max(...vals), vBot=Math.min(...vals);
  const z0=dstyle(o).fibReverse ? !fibZeroTop(o) : fibZeroTop(o);
  return vTop+(vBot-vTop)*(z0 ? Lv : 1-Lv);
}

// hitung posisi y, harga & warna tiap level fib yg AKTIF (urut atas→bawah) + batas x
function fibRowsOf(overlay,coordinates){
  const C=subBarCoords(overlay,coordinates);
  const xs=C.map(c=>c.x), ys=C.map(c=>c.y);
  const xL=Math.min(...xs), xR=Math.max(...xs), yTop=Math.min(...ys), yBot=Math.max(...ys);
  const vals=overlay.points.map(p=>p.value).filter(v=>v!=null);
  if(vals.length<2) return null;
  const vTop=Math.max(...vals), vBot=Math.min(...vals);
  // arah: dari extendData bila sudah final (box 8-titik); saat preview (2 titik, extendData belum ada)
  // turunkan langsung dari tarikan → 0% di titik akhir, sama spt hasil final (anti-flip saat klik).
  let startLeft=true;
  const zeroTop=fibZeroTop(overlay), ed=overlay.extendData;
  if(ed && typeof ed==='object' && ed.zeroTop!=null){ if(ed.startLeft!=null) startLeft=ed.startLeft!==false; }
  else if(C.length>=2&&C[0].x!=null&&C[1].x!=null) startLeft = C[0].x<=C[1].x;
  const st=dstyle(overlay);
  const z0 = st.fibReverse ? !zeroTop : zeroTop;      // Reverse: tukar ujung 0% ↔ 100%
  const rows=fibLevelsOf(overlay).map((lv,i)=>{
    if(lv.on===false) return null;
    const Lv=lv.value;
    const f = z0 ? Lv : (1-Lv);                 // 0 di atas / di bawah sesuai arah tarik
    return { i, Lv, y: yTop+(yBot-yTop)*f, price: vTop+(vBot-vTop)*f, color: st.fibOneColor || lv.color || fibColor(Lv,i) };
  }).filter(Boolean).sort((a,b)=>a.y-b.y);
  // trend line: dari titik awal tarikan (100%) ke titik akhir (0%) — tak terpengaruh Reverse
  const trend={x0:startLeft?xL:xR, y0:zeroTop?yBot:yTop, x1:startLeft?xR:xL, y1:zeroTop?yTop:yBot};
  return {rows,xL,xR,trend,st};
}
klinecharts.registerOverlay({
  name:'fib3', totalStep:3, needDefaultPointFigure:true,
  needDefaultYAxisFigure:false,   // penanda harga (Y) kita render sendiri, hanya saat aktif
  performEventPressedMove:boxPressedMove,
  createPointFigures:({overlay,coordinates,bounding})=>{
    if(coordinates.length<2) return [];
    const R=fibRowsOf(overlay,coordinates); if(!R) return [];
    const {rows,xL,xR,trend,st}=R;
    // Extend Left/Right: garis level (dan background) memanjang ke tepi pane
    const W=bounding&&bounding.width||0;
    const lx = st.fibExtendLeft ? 0 : xL, rx = st.fibExtendRight && W ? W : xR;
    const figs=[];
    // background terisi antar level (warna = level batas atasnya) — default mati
    const bg=fibBgOf(overlay);
    if(bg.on){ const ah=alphaHex(bg.opacity);
      for(let i=0;i<rows.length-1;i++){
        figs.push({type:'rect',attrs:{x:lx,y:rows[i].y,width:rx-lx,height:rows[i+1].y-rows[i].y},styles:{style:'fill',color:rows[i].color+ah,borderColor:'transparent'}});
      }
    }
    if(st.fibTrend){ const tc=st.fibTrendColor||'#787b86', ts=st.fibTrendStyle||'dashed';
      figs.push({type:'line',attrs:{coordinates:[{x:trend.x0,y:trend.y0},{x:trend.x1,y:trend.y1}]},
        styles:Object.assign({color:tc,size:st.fibTrendSize||1},lsLine({style:ts,size:st.fibTrendSize||1}))}); }
    // posisi label: horizontal Left = di LUAR kiri kotak (rata-kanan, tak bertumpuk dgn handle),
    // Right = di luar kanan, Center = tengah kotak; vertikal = di atas / sejajar / di bawah garis.
    const H=st.fibLabelH||'left', V=st.fibLabelV||'middle', fs=+st.fibFontSize||10;
    const tx = H==='right' ? xR+5 : H==='center' ? (xL+xR)/2 : xL-5;
    const ta = H==='right' ? 'left' : H==='center' ? 'center' : 'right';
    const bl = V==='top' ? 'bottom' : V==='bottom' ? 'top' : 'middle', dy = V==='top' ? -2 : V==='bottom' ? 2 : 0;
    rows.forEach(r=>{
      figs.push({type:'line',attrs:{coordinates:[{x:lx,y:r.y},{x:rx,y:r.y}]},styles:Object.assign({color:r.color,size:st.size},lsLine(st))});
      const t=fibLabel(r,st);
      if(t) figs.push({type:'text',attrs:{x:tx,y:r.y+dy,text:t,align:ta,baseline:bl},styles:{color:r.color,size:fs,backgroundColor:'transparent',borderColor:'transparent',paddingLeft:0,paddingRight:0,paddingTop:0,paddingBottom:0}});
    });
    // teks pengguna (tab Text) di dalam kotak antar level terluar
    const ys=rows.map(r=>r.y), yT=Math.min(...ys), yB=Math.max(...ys);
    figs.push(...boxTextFigs(overlay,clipBoxY({x:Math.min(xL,xR), y:yT, w:Math.abs(xR-xL), h:yB-yT},bounding)));
    figs.push(...fibLevelTextFigs(overlay,rows,xL,xR));
    return figs;
  },
  // penanda harga di sumbu Y untuk tiap level — hanya saat fib aktif (terpilih/hover)
  createYAxisFigures:({overlay,coordinates,bounding,yAxis})=>{
    if(coordinates.length<2) return [];
    if(overlay.id!==selectedId && overlay.id!==hoverId) return [];
    const R=fibRowsOf(overlay,coordinates); if(!R) return [];
    const fromZero = yAxis&&yAxis.isFromZero&&yAxis.isFromZero();
    return R.rows.map(r=>({type:'text', ignoreEvent:true,
      attrs:{x:fromZero?0:bounding.width, y:r.y, text:fmtPx(r.price), align:fromZero?'left':'right', baseline:'middle'},
      styles:{color:'#fff', backgroundColor:r.color, borderColor:'rgba(0,0,0,0)'}}));
  }
});

// custom overlay: Trend-Based Fib Extension (ala TradingView) — 3 titik bebas: A = awal gerak,
// B = akhir gerak, C = akhir koreksi. Level = C + (B−A)·Lv (proyeksi panjang AB dari C), garis level
// selebar rentang X antara B dan C (+ extend kiri/kanan), trend line putus-putus A→B→C.
// Setelan per objek memakai skema yang sama dgn fib3 (fibLevels/fibBg/fibLabel…, tab Style yang sama),
// tapi default global-nya terpisah (br_fibExtLevels/br_fibExtBg).
function fibExtRowsOf(overlay, coordinates, yAxis){
  const P=overlay.points, C=subBarCoords(overlay,coordinates);
  if(C.length<3||P.length<3||[0,1,2].some(i=>P[i].value==null||C[i].x==null)) return null;
  const d=P[1].value-P[0].value, st=dstyle(overlay);
  const linY=(v)=>C[2].y+(C[1].y-C[0].y)*((v-P[2].value)/(d||1));   // fallback sumbu linear
  const toY=(v)=>{ try{ if(yAxis&&yAxis.convertToPixel){ const y=yAxis.convertToPixel(v); if(isFinite(y)) return y; } }catch(_){}
    return d ? linY(v) : C[2].y; };
  const rows=fibLevelsOf(overlay).map((lv,i)=>{
    if(lv.on===false) return null;
    const price=P[2].value+d*lv.value;
    return { i, Lv:lv.value, y:toY(price), price, color: st.fibOneColor || lv.color || fibColor(lv.value,i) };
  }).filter(Boolean).sort((a,b)=>a.y-b.y);
  return {rows, xL:Math.min(C[1].x,C[2].x), xR:Math.max(C[1].x,C[2].x), C, st};
}
klinecharts.registerOverlay({
  name:'fibExtension', totalStep:4, needDefaultPointFigure:true,
  needDefaultYAxisFigure:false,   // penanda harga (Y) per level dirender sendiri, hanya saat aktif
  createPointFigures:({overlay,coordinates,bounding,yAxis})=>{
    if(coordinates.length<2) return [];
    const st=dstyle(overlay), figs=[];
    const trendFig=(pts)=>{ const tc=st.fibTrendColor||'#787b86', ts=st.fibTrendStyle||'dashed';
      return {type:'line',attrs:{coordinates:pts},styles:Object.assign({color:tc,size:st.fibTrendSize||1},lsLine({style:ts,size:st.fibTrendSize||1}))}; };
    const C0=subBarCoords(overlay,coordinates);
    // preview 2 titik (C belum ditaruh): cukup ruas A→B supaya arah gerak terlihat
    if(coordinates.length<3){ if(st.fibTrend) figs.push(trendFig(C0.slice(0,2).map(c=>({x:c.x,y:c.y})))); return figs; }
    const R=fibExtRowsOf(overlay,coordinates,yAxis); if(!R) return [];
    const {rows,xL,xR,C}=R;
    const W=bounding&&bounding.width||0;
    const lx = st.fibExtendLeft ? 0 : xL, rx = st.fibExtendRight && W ? W : xR;
    const bg=fibBgOf(overlay);
    if(bg.on){ const ah=alphaHex(bg.opacity);
      for(let i=0;i<rows.length-1;i++)
        figs.push({type:'rect',attrs:{x:lx,y:rows[i].y,width:rx-lx,height:rows[i+1].y-rows[i].y},styles:{style:'fill',color:rows[i].color+ah,borderColor:'transparent'}});
    }
    if(st.fibTrend) figs.push(trendFig(C.slice(0,3).map(c=>({x:c.x,y:c.y}))));
    const H=st.fibLabelH||'left', V=st.fibLabelV||'middle', fs=+st.fibFontSize||10;
    const tx = H==='right' ? rx+5 : H==='center' ? (lx+rx)/2 : lx-5;
    const ta = H==='right' ? 'left' : H==='center' ? 'center' : 'right';
    const bl = V==='top' ? 'bottom' : V==='bottom' ? 'top' : 'middle', dy = V==='top' ? -2 : V==='bottom' ? 2 : 0;
    rows.forEach(r=>{
      figs.push({type:'line',attrs:{coordinates:[{x:lx,y:r.y},{x:rx,y:r.y}]},styles:Object.assign({color:r.color,size:st.size},lsLine(st))});
      const t=fibLabel(r,st);
      if(t) figs.push({type:'text',attrs:{x:tx,y:r.y+dy,text:t,align:ta,baseline:bl},styles:{color:r.color,size:fs,backgroundColor:'transparent',borderColor:'transparent',paddingLeft:0,paddingRight:0,paddingTop:0,paddingBottom:0}});
    });
    // teks pengguna (tab Text, extendData) di dalam kotak antar level terluar, selebar rentang B..C
    const ys=rows.map(r=>r.y), yT=Math.min(...ys), yB=Math.max(...ys);
    figs.push(...boxTextFigs(overlay,clipBoxY({x:Math.min(xL,xR), y:yT, w:Math.abs(xR-xL), h:yB-yT},bounding)));
    figs.push(...fibLevelTextFigs(overlay,rows,xL,xR));
    return figs;
  },
  createYAxisFigures:({overlay,coordinates,bounding,yAxis})=>{
    if(coordinates.length<3) return [];
    if(overlay.id!==selectedId && overlay.id!==hoverId) return [];
    const R=fibExtRowsOf(overlay,coordinates,yAxis); if(!R) return [];
    const fromZero = yAxis&&yAxis.isFromZero&&yAxis.isFromZero();
    return R.rows.map(r=>({type:'text', ignoreEvent:true,
      attrs:{x:fromZero?0:bounding.width, y:r.y, text:fmtPx(r.price), align:fromZero?'left':'right', baseline:'middle'},
      styles:{color:'#fff', backgroundColor:r.color, borderColor:'rgba(0,0,0,0)'}}));
  }
});

// custom overlay: Long / Short position (ala TV) — 3 titik independen: Entry, TP, SL.
// TP & SL bisa di-drag sendiri-sendiri; RR dihitung live dari jaraknya.
// Warna ala TradingView untuk position tool
const POS_GREEN='#089981', POS_RED='#f23645', POS_GBG='rgba(8,153,129,0.12)', POS_RBG='rgba(242,54,69,0.12)';
function posFigures(dir){
  return ({overlay,coordinates,bounding})=>{
    const pts=overlay.points;
    if(!coordinates.length||pts[0].value==null) return [];
    const dec=priceDecimals();
    const pip=parseFloat(document.getElementById('pipSize').value)||0.0001;
    // mintick (emas 0.01 spt TV, lainnya 10^-desimal) — js/draw-position-inputs.js; dipanggil saat render
    const tkSize = posTickSize();
    const tickN=d=>Math.round(d/tkSize);
    const C=subBarCoords(overlay,coordinates);
    const xs=C.map(c=>c.x).filter(x=>x!=null&&isFinite(x));
    if(!xs.length) return [];   // semua koordinat-X invalid (transient klinecharts) → skip frame, jangan gambar sampah
    let xL=Math.min(...xs), xR=Math.max(...xs);
    // Koordinat-X kolaps ke 1 titik (fase 1-titik / transient anchor rusak) → lebar default KECIL.
    // Dulu memakai bounding.width → box/garis "kelempar" membentang sampai tepi kanan chart (bug intermittent draw long).
    if(xR<=xL) xR=xL+160;
    // warna & transparansi zona per objek (default = konstanta global lama)
    const st=dstyle(overlay);
    const tgtColor=st.tgtColor||POS_GREEN, stopColor=st.stopColor||POS_RED;
    const tgtFill=tgtColor+alphaHex(st.tgtAlpha!=null?st.tgtAlpha:12);
    const stopFill=stopColor+alphaHex(st.stopAlpha!=null?st.stopAlpha:12);
    // tab Style (js/draw-style-modal.js): garis Entry, teks pill, compact/always-show stats
    const lineCol=st.posLineColor||'#9aa4b2', lineW=+st.posLineWidth||1;
    const txtCol=st.posTextColor||'#ffffff', txtSize=+st.posFontSize||10, compact=!!st.posCompact;
    const F=[];
    const line=(y,c)=>F.push({type:'line',attrs:{coordinates:[{x:xL,y},{x:xR,y}]},styles:{color:c,size:lineW}});
    const box =(y1,y2,c)=>F.push({type:'rect',attrs:{x:xL,y:Math.min(y1,y2),width:xR-xL,height:Math.abs(y2-y1)},styles:{style:'fill',color:c}});
    // Teks pill & handle hanya tampil saat posisi DIPILIH (klik) atau di-HOVER; selain itu hilang
    // (cuma body + garis Entry yang tersisa). posRerender() di hook select/hover memaksa toggle.
    const showH = (overlay.id===selectedId || overlay.id===hoverId);
    const showS = showH || !!st.posAlwaysStats;   // "Always show stats": pill tetap tampil; handle tetap hanya saat pilih/hover
    // pill ala TV: teks (default putih) + background berwarna + sudut membulat
    const pill=(x,y,text,bg,align,baseline)=>{ if(showS) F.push({type:'text',attrs:{x,y,text,align:align||'left',baseline:baseline||'middle'},
      styles:{color:txtCol,size:txtSize,family:AXIS_FONT,paddingLeft:6,paddingRight:6,paddingTop:3,paddingBottom:3,borderRadius:3,backgroundColor:bg,borderColor:'transparent'}}); };
    const handle=(x,y)=>{ if(showH) F.push({type:'rect',attrs:{x:x-5,y:y-5,width:10,height:10},styles:{style:'stroke_fill',color:'#ffffff',borderColor:'rgba(0,0,0,0.35)',borderSize:1.5,borderRadius:3}}); };

    const entry=pts[0].value, yE=C[0].y;
    const haveTP = pts.length>1 && pts[1] && pts[1].value!=null && coordinates.length>1;
    const haveSL = pts.length>2 && pts[2] && pts[2].value!=null && coordinates.length>2;
    if(!haveTP){ line(yE,lineCol); pill(xL,yE,'Entry '+entry.toFixed(dec),'rgba(20,28,40,0.92)'); handle(C[0].x,yE); return F; }

    const tp=pts[1].value, yT=C[1].y;
    const tpPips=Math.round(Math.abs(tp-entry)/pip), tpPct=(Math.abs(tp-entry)/entry*100);
    box(yE,yT,tgtFill); line(yE,lineCol);   // body target + garis Entry (garis TP atas dihapus)
    const tBase=yT<=yE?'bottom':'top', tY=yT<=yE?yT-2:yT+2;
    // Qty & P&L nominal dari setelan akun/risiko per objek (js/draw-position-inputs.js); butuh SL (Qty = risk/jarak SL)
    const T=haveSL ? posPillTexts(overlay, compact) : null;
    pill(xL, tY, T ? T.target : compact ? 'Target  '+tp.toFixed(dec) : 'Target  '+tp.toFixed(dec)+'   '+tpPips+'p · '+tickN(Math.abs(tp-entry))+'t ('+tpPct.toFixed(3)+'%)', tgtColor, 'left', tBase);

    if(haveSL){
      const sl=pts[2].value, yS=C[2].y;
      box(yE,yS,stopFill);   // body stop (garis SL bawah dihapus)
      const sBase=yS<=yE?'bottom':'top', sY=yS<=yE?yS-2:yS+2;
      if(T){ pill(xL, sY, T.stop, stopColor, 'left', sBase); pill((xL+xR)/2, yE, T.center, 'rgba(20,28,40,0.92)', 'center', 'middle'); }
    } else {
      pill(xL, yE, 'Entry '+entry.toFixed(dec)+'  ['+dir.toUpperCase()+']', 'rgba(20,28,40,0.92)', 'left', 'middle');
    }
    C.forEach(c=>handle(c.x,c.y));   // handle di tiap titik draggable
    return F;
  };
}
// totalStep:2 → cukup 1 klik untuk menaruh entry; TP & SL ditambah otomatis (lihat expandPosition)
// posPressedMove DIBUNGKUS, jangan diserahkan sebagai nilai: deklarasinya ~2.400 baris di bawah
// sini, jadi hari ini hanya tertahan hoisting satu blok inline. Begitu wilayah drawing pindah ke
// <script src> sendiri, nilainya jadi `undefined` saat registrasi & drag posisi mati TANPA error.
// Pembungkus ini memindahkan resolusi ke saat DIPANGGIL (user men-drag), ketika semua script
// sudah termuat — lihat docs/superpowers/plans/2026-07-28-split-index-js-chunks-800.md.
// Dijaga tests/drawing/32-position-handles.spec.js (tanpa handler terpasang: 6/6 merah).
// "Price labels" (tab Style): label harga Entry/Target/Stop di sumbu harga saat objek dipilih/di-hover (pola Fib)
function posYAxisFigures({overlay,coordinates,bounding,yAxis}){
  const st=dstyle(overlay), pts=overlay.points;
  if(st.posPriceLabels===false || (overlay.id!==selectedId && overlay.id!==hoverId)) return [];
  const fromZero=yAxis&&yAxis.isFromZero&&yAxis.isFromZero(), dec=priceDecimals();
  const cols=[st.posLineColor||'#9aa4b2', st.tgtColor||POS_GREEN, st.stopColor||POS_RED];
  const F=[];
  for(let i=0;i<3;i++){
    const p=pts[i], c=coordinates[i]; if(!p||p.value==null||!c||!isFinite(c.y)) continue;
    F.push({type:'text', ignoreEvent:true,
      attrs:{x:fromZero?0:bounding.width, y:c.y, text:p.value.toFixed(dec), align:fromZero?'left':'right', baseline:'middle'},
      styles:{color:'#fff', backgroundColor:cols[i], borderColor:'rgba(0,0,0,0)'}});
  }
  return F;
}
klinecharts.registerOverlay({name:'longPosition', totalStep:2, needDefaultPointFigure:true, performEventPressedMove:(...a)=>posPressedMove(...a), createPointFigures:posFigures('long'), createYAxisFigures:posYAxisFigures});
klinecharts.registerOverlay({name:'shortPosition',totalStep:2, needDefaultPointFigure:true, performEventPressedMove:(...a)=>posPressedMove(...a), createPointFigures:posFigures('short'), createYAxisFigures:posYAxisFigures});

// custom overlay: Text bebas — 1 klik taruh titik, lalu modal Style/Text tab Text (lihat applyTextInput)
let drawTextColor='#e8edf2';   // diperbarui oleh applyTheme agar kontras di light/dark
let drawTextMuted='#89898b';   // warna placeholder (callout kosong) — ikut tema (= --muted)
let editingTextId=null;        // id overlay teks yg sedang diedit → jangan dirender (cegah dobel dgn editor)
klinecharts.registerOverlay({
  name:'text', totalStep:2, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates})=>{
    if(!coordinates.length) return [];
    if(overlay.id===editingTextId) return [];   // sedang diedit → teks dirender oleh editor, jangan dobel
    const t=overlay.extendData;
    if(t==null||t==='') return [];
    const ts=textStyle(overlay), C=subBarCoords(overlay,coordinates), x=C[0].x, y0=C[0].y, lh=ts.lh;
    const st=dstyle(overlay);
    const lines=String(t).split('\n');
    const ha=st.textAlign||'left', va=st.textValign||'top';
    const yTop = va==='top' ? y0 : va==='bottom' ? y0-(lines.length-1)*lh : y0-(lines.length-1)*lh/2;
    return lines.map((ln,i)=>({ type:'text',
      attrs:{x, y:yTop+i*lh, text:ln, align:ha, baseline:va},
      styles:textFigStyles(ts) }));
  }
});

// custom overlay: Date Range — 2 klik, kotak berarsir + panah horizontal + label bar & durasi (ala TV)
// Satuan Inggris (teks UI wajib Inggris — CLAUDE.md). Dipakai label dateRange & pill measure.
function fmtDur(ms){
  const m=Math.round(ms/6e4);
  if(m<60) return m+'m';
  const h=Math.floor(m/60), mm=m%60;
  if(h<24) return mm? h+'h '+mm+'m' : h+'h';
  const d=Math.floor(h/24), hh=h%24;
  return hh? d+'d '+hh+'h' : d+'d';
}
// jumlah bar antara 2 timestamp = selisih indeks candle di data (akurat thd gap weekend)
function barsBetween(t0,t1){
  const arr=tfData[currentTF];
  if(!arr||!arr.length) return Math.round(barStepsFrom(currentTF, Math.min(t0,t1), Math.max(t0,t1)));
  const bs=(t)=>{let a=0,b=arr.length;while(a<b){const m=(a+b)>>1; if(arr[m].timestamp<t) a=m+1; else b=m;} return a;};
  return Math.abs(bs(Math.max(t0,t1))-bs(Math.min(t0,t1)));
}
// label Date Range (TV: "12 bars, 3h"); teks Inggris, jamak benar
function dateRangeLabel(bars, ms){ return (bars===1?'1 bar':bars+' bars')+', '+fmtDur(ms); }
klinecharts.registerOverlay({
  name:'dateRange', totalStep:3, needDefaultPointFigure:true,
  // tanggal di sumbu X kita render sendiri (createXAxisFigures) dgn pill seragam ala hover crosshair,
  // bukan default figure klinecharts yg polos → needDefaultXAxisFigure tetap false.
  createXAxisFigures:({overlay,coordinates})=>{
    if(overlay.id!==selectedId && overlay.id!==hoverId) return [];   // tampil saat terpilih/hover (spt sebelumnya)
    const figs=[];
    coordinates.forEach((c,i)=>{ const ts=tsOf(overlay.points[i]); if(c&&ts!=null) figs.push(xDateFig(c.x, ts, overlay)); });
    return figs;
  },
  createPointFigures:({overlay,coordinates})=>{
    if(coordinates.length<2) return [];
    const C=subBarCoords(overlay,coordinates);
    const a=C[0], b=C[1];
    // Ala TradingView: kotak berarsir selebar rentang waktu (tinggi = selisih harga kedua titik),
    // garis tepi vertikal di kedua ujung, panah HORIZONTAL di tengah kotak menunjuk ke titik ke-2,
    // dan label "N bars, durasi" di bawah kotak. Interior kotak ikut area hit (TV: interior Date
    // Range bisa diklik), karena figure rect di-hit-test sebagai luasan.
    const st=dstyle(overlay), rl=lsLine(st);
    const xL=Math.min(a.x,b.x), xR=Math.max(a.x,b.x), yT=Math.min(a.y,b.y), yB=Math.max(a.y,b.y);
    const ym=(yT+yB)/2, dir=b.x>=a.x?1:-1, w=xR-xL;
    const ln=(p,q,extra)=>({type:'line',attrs:{coordinates:[p,q]},styles:Object.assign({color:st.color,size:st.size},extra||{})});
    const figs=[
      {type:'rect',attrs:{x:xL,y:yT,width:w,height:yB-yT},styles:{style:'fill',color:shapeFill(st)}},
      ln({x:xL,y:yT},{x:xL,y:yB},lsLine(st)),
      ln({x:xR,y:yT},{x:xR,y:yB},lsLine(st)),
      ln({x:a.x,y:ym},{x:b.x,y:ym},rl),
    ];
    // kepala panah hanya bila rentang cukup lebar (kalau tidak, kepala menutupi garis tepi)
    if(w>=8){ const s=Math.min(8,w/2); figs.push(ln({x:b.x,y:ym},{x:b.x-dir*s,y:ym-s*0.6}), ln({x:b.x,y:ym},{x:b.x-dir*s,y:ym+s*0.6})); }
    const t0=tsOf(overlay.points[0]), t1=tsOf(overlay.points[1]);
    if(t0!=null&&t1!=null){
      // Durasi = rentang NYATA antar kedua titik, bukan bars × DUR: untuk MN yang panjang barnya
      // 28–31 hari, mengalikan rata-rata 30,44 hari memberi angka yang tak pernah benar.
      const label=dateRangeLabel(barsBetween(t0,t1), Math.abs(t1-t0));
      const cx=(xL+xR)/2, cy=yB+16, lw=label.length*6.4+14;
      figs.push({type:'rect',attrs:{x:cx-lw/2,y:cy-9,width:lw,height:18},styles:{style:'fill',color:st.color||'#4a71ff',borderRadius:3}});
      figs.push({type:'text',attrs:{x:cx,y:cy,text:label,align:'center',baseline:'middle'},styles:{color:'#fff',size:11,backgroundColor:'transparent'}});
    }
    figs.push(...lineTextFigs(overlay,[{x:xL,y:yT},{x:xR,y:yT}]));   // teks pengguna (tab Text) menempel tepi atas kotak; pill bar·durasi di bawah
    return figs;
  }
});

// custom overlay: garis level trade (Entry/SL/TP) + label price & $/% (ala TradeLocker)
klinecharts.registerOverlay({
  name:'tradeLevel', totalStep:2, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates,bounding})=>{
    if(!coordinates.length) return [];
    const y=coordinates[0].y, d=overlay.extendData||{}, c=d.color||'#888', lc=d.lineColor||c;
    const xR=(bounding&&bounding.width)?bounding.width:600;
    const figs=[{type:'line',attrs:{coordinates:[{x:0,y},{x:xR,y}]},styles:{color:lc,size:1,style:'dashed'}}];
    // posisi paper: pill/label/tombol dirender sbg node DOM (#posLayer) → di sini cukup garis + sinkron posisi Y
    if(d.posId!=null){ if(d.kind) syncPosNodeY(d.posId,d.kind,y,bounding&&bounding.height); return figs; }
    // garis draft tiket order (SL/TP sebelum posisi): label = chip DOM (#posLayer), desain sama dgn posisi
    if(d.draftKind){ syncDraftNodeY(d.draftKind,y,bounding&&bounding.height); return figs; }
    // garis draft tiket order (entry/SL/TP): teks tetap digambar di canvas spt semula
    if(d.pill){   // pill terisi (kotak kecil ujung kiri)
      figs.push({type:'text',attrs:{x:4,y,text:d.label||'',align:'left',baseline:'middle'},
        styles:{color:'#0e0f14',backgroundColor:c,size:10,weight:'bold',borderRadius:4,
                paddingLeft:7,paddingRight:7,paddingTop:3,paddingBottom:3}});
    } else {
      figs.push({type:'text',attrs:{x:6,y:y-3,text:d.label||'',align:'left',baseline:'bottom'},styles:{color:c,size:10}});
    }
    return figs;
  },
});

