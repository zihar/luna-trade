// ===================== Anchor (menu klik kanan Text) — ala TradingView =====================
// TV (riset 2026-11-29, drawing-tools-gap-backlog "Ronde 3" R3):
//   - item "Anchor" (bukan submenu) di menu Text, di grup sendiri antara Clone·Copy dan Lock·Hide·Remove;
//     aktif = tanda centang. Klik lagi = lepas. Hanya Text (TV: Text & Note; Luna tak punya Note).
//   - aktif: teks terkunci ke POSISI LAYAR (pecahan lebar/tinggi pane). Pan, zoom, skala sumbu harga,
//     ganti TF → teks tetap di piksel yang sama. Masih bisa diseret (pindah di layar).
//   - lepas: teks DIAM di posisi layar saat itu, lalu kembali ikut harga/waktu dari situ.
//
// objAnchor[id] = {x, y} pecahan area utama pane candle (positionPercents TV). Ikut payload (field `anc`,
// js/draw-persist.js), undo, clone. Titik objek (time/price) DISINKRONKAN ke posisi layar itu setiap
// tampilan berubah (scroll/zoom/resize/ganti TF/selesai seret) — dengan begitu handle, area hit, dan
// seret bawaan tetap bekerja apa adanya; posisi layar (`anc`) adalah sumber kebenarannya.
let objAnchor={};
const ANCHOR_TOOLS={text:1};
function isAnchored(id){ return !!objAnchor[id]; }
function anchorPaneRect(){
  try{ const m=chart.getSize('candle_pane','main'); if(m && m.width>0 && m.height>0) return {left:m.left||0, top:m.top||0, w:m.width, h:m.height}; }catch(_){}
  return null;
}
// posisi layar → titik objek (time/price) di piksel itu
function anchorPointAt(p){
  const r=anchorPaneRect(); if(!r) return null;
  const x=r.left+p.x*r.w, y=r.top+p.y*r.h;
  const fa=fracAnchorFromPx(x), v=pxToValue(y);
  return (fa && v!=null) ? {dataIndex:fa.dataIndex, value:v} : null;
}
function anchorSync(id){
  const p=objAnchor[id]; if(!p) return;
  const o=chart.getOverlayById(id); if(!o) return;
  const pt=anchorPointAt(p); if(!pt) return;
  try{ chart.overrideOverlay({id, points:[pt]}); }catch(_){}
}
let _ancRaf=0;
function anchorSyncAll(){
  if(_ancRaf) return;
  _ancRaf=requestAnimationFrame(()=>{ _ancRaf=0; Object.keys(objAnchor).forEach(id=>{ if(drawIds.includes(id)) anchorSync(id); }); });
}
// titik objek sekarang → posisi layar (pecahan)
function anchorPctOf(o){
  const r=anchorPaneRect(), c=o&&o.points&&anchorPx(o.points[0]); if(!r||!c) return null;
  return {x:(c.x-r.left)/r.w, y:(c.y-r.top)/r.h};
}
function setAnchored(id, on){
  const o=chart.getOverlayById(id); if(!o || !ANCHOR_TOOLS[o.name] || blockedByLock(id)) return false;
  if(on){ const p=anchorPctOf(o); if(!p) return false; objAnchor[id]=p; }
  else delete objAnchor[id];   // titik sudah tersinkron ke posisi layar saat ini → teks diam di situ
  try{ scheduleSaveDraws(); }catch(_){}
  try{ objTreeDirty(); }catch(_){}
  return true;
}
// Seret objek ber-anchor: posisi layar baru dibaca dari titiknya sesudah seret (js/draw-tools.js).
function anchorAfterDrag(id){ const o=chart.getOverlayById(id); if(!o || !objAnchor[id]) return; const p=anchorPctOf(o); if(p) objAnchor[id]=p; }

try{ ['onScroll','onZoom','onVisibleRangeChange','onPaneDrag'].forEach(a=>chart.subscribeAction(a, anchorSyncAll)); }catch(_){}
addEventListener('resize', anchorSyncAll);
// seret sumbu harga (skala) tak memancarkan action → sinkron sesudah gestur apa pun di chart
try{ $('#chart').addEventListener('mouseup', anchorSyncAll); $('#chart').addEventListener('wheel', anchorSyncAll, {passive:true}); }catch(_){}
