// ===================== teks per LEVEL Fibonacci (ala TradingView) =====================
// Hover sebuah level → undangan "+ Add text" di level itu; klik KEDUA tepat di undangan (atau di teksnya)
// membuka editor satu baris. Disimpan sebagai `text` di entri level objStyle[id].fibLevels → ikut persist,
// sync, clone & copy/paste; default global (setFibLevels) sengaja tak membawanya. Level dikenali lewat
// INDEKS di fibLevelsOf(): dua level boleh bernilai sama.
const FIB_TEXT_MAX=50;
const fibTextAt={};             // id → label yang sedang tampak (pixel pane, x/y = pusat): {i,lv,x,y,w,h,hint}
const fibLineAt={};             // id → garis level yang sedang tampak: {i,y}
let fibHoverLv=null, fibEditLv=null;   // {id,i}
const isFibLv=(q,id,i)=>!!q && q.id===id && q.i===i;

// levels baru (Reset / Apply default) mewarisi teks level bernilai sama dari objek
function keepFibTexts(o, levels){
  const old=fibLevelsOf(o);
  return levels.map(l=>{ const q=old.find(x=>x.text && x.value===l.value); return q ? Object.assign({},l,{text:q.text}) : l; });
}
function setFibLevelText(o, i, text){
  if(!o || !chart.getOverlayById(o.id)) return;
  const t=String(text).replace(/\s*\n\s*/g,' ').trim().slice(0,FIB_TEXT_MAX);
  setObjStyle(o.id,{fibLevels:fibLevelsOf(o).map((l,k)=>{ const n=Object.assign({},l); if(k===i){ if(t) n.text=t; else delete n.text; } return n; })});
}
// figure teks/undangan semua level; dipanggil createPointFigures fib3 & fibExtension
function fibLevelTextFigs(overlay, rows, xL, xR){
  const st=dstyle(overlay), ts=textStyle(overlay), id=overlay.id, L=fibLevelsOf(overlay), x=(xL+xR)/2, at=[], figs=[];
  // label level (61.80%) di tengah → teks menyingkir: di bawah garis bila labelnya di atas, atau di atas label
  const mid=st.fibLabelH==='center', V=st.fibLabelV||'middle', below=mid && V==='top';
  const off=mid && V==='middle' ? (+st.fibFontSize||10)/2+1 : 2;
  const canHint=hoverId===id && id!==inProgressId && id!==editingTextId && !overlay.lock && xR-xL>=ADDTEXT_MIN_W;
  rows.forEach(r=>{
    const text=L[r.i] && L[r.i].text, hint=!text && canHint && isFibLv(fibHoverLv,id,r.i);
    if((!text && !hint) || isFibLv(fibEditLv,id,r.i)) return;
    const size=hint?12:ts.size, y=r.y+(below?1:-1)*(off+size/2);
    at.push({i:r.i, lv:r.Lv, x, y, w:hint?72:text.length*textCharW(ts)+8, h:size+4, hint});
    figs.push({type:'text', attrs:{x, y, text:hint?'+ Add text':text, align:'center', baseline:'middle'},
      styles:hint ? textFigStyles({size,weight:'normal'}, drawTextMuted) : textFigStyles(ts, st.textColor||r.color)});
  });
  fibTextAt[id]=at; fibLineAt[id]=rows.map(r=>({i:r.i,y:r.y}));
  return figs;
}
const inFibLabel=(t,x,y)=>Math.abs(x-t.x)<=t.w/2 && Math.abs(y-t.y)<=t.h/2;
// label di bawah kursor terakhir, atau null. Handle selalu menang: di Retracement handle tengah-atas/bawah
// menempel pada level terluar.
function fibTextHit(o){
  const r=$('#chart').getBoundingClientRect(), x=lastPtr.x-r.left, y=lastPtr.y-r.top;
  const t=(fibTextAt[o.id]||[]).find(q=>inFibLabel(q,x,y)); if(!t) return null;
  if(o.points.some(p=>{ const c=ptToClientPx(p); return c && Math.hypot(lastPtr.x-c.x,lastPtr.y-c.y)<=ADDTEXT_PAD; })) return null;
  return t;
}
function openFibLevelText(o, t){
  const l=fibLevelsOf(o)[t.i]; if(!l) return;
  const r=$('#chart').getBoundingClientRect(), st=dstyle(o);
  fibEditLv={id:o.id,i:t.i};
  openOverlayTextEditor(o,false,{value:l.text||'', x:r.left+t.x, y:r.top+t.y, max:FIB_TEXT_MAX,
    color:st.textColor||st.fibOneColor||l.color, save:v=>{ fibEditLv=null; setFibLevelText(o,t.i,v); }});
}
// Level yang di-hover. Listener di #chart berjalan SETELAH klinecharts (kanvas di dalamnya) menyetel hoverId.
$('#chart').addEventListener('mousemove',ev=>{
  const id=hoverId, o=id && fibLineAt[id] && !ev.buttons ? chart.getOverlayById(id) : null; if(!o) return;
  const r=$('#chart').getBoundingClientRect(), x=ev.clientX-r.left, y=ev.clientY-r.top;
  const lab=(fibTextAt[id]||[]).find(t=>inFibLabel(t,x,y));   // di atas labelnya = tetap level itu
  const near=lab || fibLineAt[id].filter(q=>Math.abs(q.y-y)<=6).sort((a,b)=>Math.abs(a.y-y)-Math.abs(b.y-y))[0];
  const nx=near ? {id,i:near.i} : null;
  if(nx ? isFibLv(fibHoverLv,id,nx.i) : !fibHoverLv) return;
  fibHoverLv=nx; posRerender(o);
});
