// ===================== Pitchfork (ala TradingView) =====================
// Riset TV (docs/tv-gap-research-2026-12-03.md, demo Advanced Charts): 3 klik (P1 gagang, P2 & P3 ujung
// garpu). Median dari P1 lewat M = titik tengah P2–P3. Level k digambar di KEDUA sisi median, sejajar
// median, mulai dari M ± k·(P2−M) → level 1 melewati P2 & P3. Default TV: level 0.5 (#089981) & 1 (#2962FF)
// aktif, 0.25/0.382/0.618/0.75/1.5/1.75/2 ada tapi mati; median #F23645, garis 2px, isi transparansi 80
// (= alpha 20%), extendLines mati (garis berupa sinar ke depan dari titik awalnya).
//
// Varian hanya beda titik awal & arah median → PF_VARIANT (riset TV [CL]):
//   Schiff          : awal = (waktu P1, harga tengah P1–P2), lewat M
//   Modified Schiff : awal = titik tengah P1–P2, lewat M
//   Inside          : median mulai di M, sejajar garis (titik tengah P1–P2) → P3
// Level selalu di M ± k·(P2−M), sejajar median.
//
// Gaya per objek (tab Style generik): color = warna median, size/style = semua garis. Level belum bisa
// disunting dari UI (PR lanjutan) — `objStyle[id].pfLevels` sudah dibaca bila ada.
const PF_LEVELS_DEFAULT=[
  {value:0.25, color:'#f7a600', on:false}, {value:0.382, color:'#2962ff', on:false},
  {value:0.5,  color:'#089981', on:true},  {value:0.618, color:'#089981', on:false},
  {value:0.75, color:'#00bcd4', on:false}, {value:1,     color:'#2962ff', on:true},
  {value:1.5,  color:'#9c27b0', on:false}, {value:1.75,  color:'#e91e63', on:false},
  {value:2,    color:'#f44336', on:false},
];
const PF_FILL_ALPHA=20;
const PF_VARIANT={
  // start = awal median, dir = arah median (vektor), base = titik tengah sisi garpu (M)
  pitchfork:(P1,P2,P3)=>{ const M=pfMid(P2,P3); return {start:P1, dir:{x:M.x-P1.x, y:M.y-P1.y}, M}; },
  schiffPitchfork:(P1,P2,P3)=>{ const M=pfMid(P2,P3), s={x:P1.x, y:(P1.y+P2.y)/2}; return {start:s, dir:{x:M.x-s.x, y:M.y-s.y}, M}; },
  modifiedSchiffPitchfork:(P1,P2,P3)=>{ const M=pfMid(P2,P3), s=pfMid(P1,P2); return {start:s, dir:{x:M.x-s.x, y:M.y-s.y}, M}; },
  insidePitchfork:(P1,P2,P3)=>{ const M=pfMid(P2,P3), q=pfMid(P1,P2); return {start:M, dir:{x:P3.x-q.x, y:P3.y-q.y}, M}; },
};
function pfMid(a,b){ return {x:(a.x+b.x)/2, y:(a.y+b.y)/2}; }
function pfLevelsOf(o){ const s=(o&&objStyle[o.id])||{}; return Array.isArray(s.pfLevels)?s.pfLevels:PF_LEVELS_DEFAULT; }
// ujung sinar p + t·d yang sudah pasti di luar pane (canvas memotongnya)
function pfRayEnd(p, d, W, H){
  const n=Math.hypot(d.x,d.y); if(!n) return {x:p.x, y:p.y};
  const reach=Math.hypot(W,H)+Math.hypot(p.x,p.y)+Math.hypot(p.x-W,p.y-H);
  return {x:p.x+d.x/n*reach, y:p.y+d.y/n*reach};
}
// Geometri lengkap (pixel): median + baris level aktif per sisi, urut dari median ke luar.
function pitchforkGeom(overlay, C, W, H){
  const f=PF_VARIANT[overlay.name]; if(!f||C.length<3) return null;
  const {start, dir, M}=f(C[0],C[1],C[2]);
  const v={x:C[1].x-M.x, y:C[1].y-M.y};   // M → P2
  const ray=(s)=>[s, pfRayEnd(s, dir, W, H)];
  const lv=pfLevelsOf(overlay).filter(l=>l.on!==false && +l.value>0).sort((a,b)=>a.value-b.value);
  const side=(sg)=>lv.map(l=>{ const s={x:M.x+sg*l.value*v.x, y:M.y+sg*l.value*v.y}; return {value:+l.value, color:l.color, pts:ray(s)}; });
  return {median:[start, pfRayEnd(M, dir, W, H)], M, up:side(1), dn:side(-1)};
}
Object.keys(PF_VARIANT).forEach(name=>klinecharts.registerOverlay({
  name, totalStep:4, needDefaultPointFigure:true,
  createPointFigures:({overlay,coordinates,bounding})=>{
    const C=subBarCoords(overlay,coordinates), st=dstyle(overlay), ls=lsLine(st);
    const line=(pts,color)=>({type:'line', attrs:{coordinates:pts}, styles:Object.assign({color, size:st.size}, ls)});
    if(C.length<2) return [];
    if(C.length===2) return [line([C[0],C[1]], st.color)];   // preview: gagang P1→P2
    const W=bounding&&bounding.width||0, H=bounding&&bounding.height||0;
    const G=pitchforkGeom(overlay, C, W, H); if(!G) return [];
    const figs=[], ah=alphaHex(PF_FILL_ALPHA);
    // isi antar garis bertetangga (median→level terdalam→…), warna = level sisi luarnya; tembus klik
    [G.up, G.dn].forEach(rows=>{
      let prev=[G.M, G.median[1]];
      rows.forEach(r=>{
        figs.push({type:'polygon', ignoreEvent:true, attrs:{coordinates:[prev[0], prev[1], r.pts[1], r.pts[0]]},
          styles:{style:'fill', color:r.color+ah}});
        prev=r.pts;
      });
    });
    // garis dasar: P2–P3, dilebarkan sampai level terluar (TV)
    const outer=(rows)=>rows.length?rows[rows.length-1].pts[0]:G.M;
    const oU=outer(G.up), oD=outer(G.dn);
    figs.push(line([oU, oD], G.up.length?G.up[G.up.length-1].color:st.color));
    G.up.concat(G.dn).forEach(r=>figs.push(line(r.pts, r.color)));
    figs.push(line(G.median, st.color));
    return figs;
  }
}));
