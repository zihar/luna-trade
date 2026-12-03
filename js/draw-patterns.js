// ===================== Pola harmonik XABCD & ABCD (ala TradingView) =====================
// Riset TV (docs/tv-gap-research-2026-12-03.md, demo Advanced Charts):
//   XABCD — 5 klik (X A B C D). Kaki X→A→B→C→D, dua segitiga terisi (XAB & BCD), garis putus-putus
//           berlabel rasio: X–B "AB/XA", A–C "BC/AB", B–D "CD/BC", X–D "AD/XA". Default #2962FF.
//   ABCD  — 4 klik (A B C D). Kaki A→B→C→D tanpa isi, garis putus-putus A–C "BC/AB", B–D "CD/BC".
//           Default #089981.
// Rasio = panjang kaki dalam HARGA (|Δharga|), 3 desimal — rasio Fibonacci pola harmonik.
// Label huruf di tiap titik: di atas bila titiknya puncak lokal (harga ≥ rata-rata tetangga), di bawah
// bila lembah. Isi & label tembus klik (ignoreEvent) — yang bisa di-hit hanya garisnya (TV).
//
// Gaya per objek (tab Style generik + Background): color = garis & label, size/style = kaki pola,
// fillColor/fillAlpha = isi segitiga (XABCD saja).
const PATTERN_SPEC={
  xabcd:{
    names:['X','A','B','C','D'],
    tris:[[0,1,2],[2,3,4]],
    // dashed dari titik `a` ke `b`, label = |kaki num| / |kaki den| (kaki = pasangan indeks titik)
    ratios:[
      {a:0, b:2, num:[1,2], den:[0,1]},   // AB/XA
      {a:1, b:3, num:[2,3], den:[1,2]},   // BC/AB
      {a:2, b:4, num:[3,4], den:[2,3]},   // CD/BC
      {a:0, b:4, num:[1,4], den:[0,1]},   // AD/XA
    ],
  },
  abcd:{
    names:['A','B','C','D'],
    tris:[],
    ratios:[
      {a:0, b:2, num:[1,2], den:[0,1]},   // BC/AB
      {a:1, b:3, num:[2,3], den:[1,2]},   // CD/BC
    ],
  },
};
const PATTERN_LABEL_PAD=6;   // jarak label huruf dari titiknya (px)

// Rasio satu baris spesifikasi dari harga titik; null bila titiknya belum ada / penyebut nol.
function patternRatio(r, vals){
  const v=i=>vals[i];
  if([r.num[0],r.num[1],r.den[0],r.den[1]].some(i=>v(i)==null || !isFinite(v(i)))) return null;
  const den=Math.abs(v(r.den[1])-v(r.den[0])); if(!(den>0)) return null;
  return Math.abs(v(r.num[1])-v(r.num[0]))/den;
}
// Geometri pola (pixel) — dipakai render & tes. C = koordinat pixel titik (boleh < jumlah penuh saat
// menggambar), vals = harga titik (sejajar C).
function patternGeom(name, C, vals){
  const sp=PATTERN_SPEC[name]; if(!sp) return null;
  const n=Math.min(C.length, sp.names.length);
  const legs=[]; for(let i=0;i+1<n;i++) legs.push([C[i], C[i+1]]);
  const tris=sp.tris.filter(t=>t.every(i=>i<n)).map(t=>t.map(i=>C[i]));
  const ratios=sp.ratios.filter(r=>r.a<n && r.b<n).map(r=>{
    const val=patternRatio(r, vals);
    return {pts:[C[r.a], C[r.b]], value:val, mid:{x:(C[r.a].x+C[r.b].x)/2, y:(C[r.a].y+C[r.b].y)/2}};
  });
  const labels=[]; for(let i=0;i<n;i++){
    const nb=[i-1,i+1].filter(j=>j>=0 && j<n && vals[j]!=null);
    const avg=nb.length ? nb.reduce((s,j)=>s+vals[j],0)/nb.length : null;
    // puncak (harga ≥ tetangga) → di atas titik; lembah → di bawah. Titik tunggal: di atas.
    const up = avg==null || vals[i]==null || vals[i]>=avg;
    labels.push({text:sp.names[i], x:C[i].x, y:C[i].y+(up?-PATTERN_LABEL_PAD:PATTERN_LABEL_PAD), up});
  }
  return {legs, tris, ratios, labels};
}
const fmtPatternRatio=v=>(Math.round(v*1000)/1000).toFixed(3);

Object.keys(PATTERN_SPEC).forEach(name=>klinecharts.registerOverlay({
  name, totalStep:PATTERN_SPEC[name].names.length+1, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates})=>{
    const C=subBarCoords(overlay,coordinates); if(C.length<2) return [];
    const st=dstyle(overlay), ls=lsLine(st);
    const vals=(overlay.points||[]).map(p=>p&&p.value);
    const G=patternGeom(name, C, vals); if(!G) return [];
    const figs=[];
    const txt=(color)=>({color:'#fff', size:12, family:AXIS_FONT, weight:'bold', backgroundColor:color,
      borderColor:'rgba(0,0,0,0)', borderRadius:2, paddingLeft:4, paddingRight:4, paddingTop:2, paddingBottom:2});
    if(G.tris.length && +st.fillAlpha>0){
      const fc=(st.fillColor||st.color)+alphaHex(+st.fillAlpha);
      G.tris.forEach(t=>figs.push({type:'polygon', ignoreEvent:true, attrs:{coordinates:t}, styles:{style:'fill', color:fc}}));
    }
    G.ratios.forEach(r=>{
      figs.push({type:'line', attrs:{coordinates:r.pts}, styles:{color:st.color, size:1, style:'dashed', dashedValue:[4,4]}});
      if(r.value!=null) figs.push({type:'text', ignoreEvent:true,
        attrs:{x:r.mid.x, y:r.mid.y, text:fmtPatternRatio(r.value), align:'center', baseline:'middle'}, styles:txt(st.color)});
    });
    G.legs.forEach(l=>figs.push({type:'line', attrs:{coordinates:l}, styles:Object.assign({color:st.color, size:st.size}, ls)}));
    G.labels.forEach(l=>figs.push({type:'text', ignoreEvent:true,
      attrs:{x:l.x, y:l.y, text:l.text, align:'center', baseline:l.up?'bottom':'top'}, styles:txt(st.color)}));
    return figs;
  }
}));
