// ===================== Menu konteks objek gambar (klik kanan objek jadi) — ala TradingView =====================
// Urutan TV: [Add alert on …] · Visual order › · Object tree · Clone · Copy · Lock · Hide · Remove · Settings….
// Dipanggil handler contextmenu #chart (js/context-menu.js) bila kursor di atas objek yang sudah jadi.
// Item TV yang fiturnya BELUM ada di Luna sengaja tak ditampilkan (bukan item palsu/redup):
// Untuk Long/Short "Create limit order…" hanya saat pending order didukung (Bar Replay; akun live
// market-only — keputusan produk); Text "Anchor" ada (js/draw-anchor.js). Semua aksi di sini memakai jalur yang sudah ada (keyboard, Object Tree, modal),
// jadi perilakunya identik — termasuk gerbang lock, simpan, undo, dan sync.

// "Add alert on …" hanya untuk tool yang di TV punya item itu DAN di Luna punya alert objek
// (ALERTABLE, js/draw-alert.js). Irisan, bukan gabungan: Price Line & Price Channel didukung Luna tapi TV
// tak menawarkan item ini di menunya (alert-nya tetap ada di tab Alert modal Settings).
const OBJ_MENU_ALERT=new Set(['trendline','rayLine','straightLine','horizontalStraightLine',
  'horizontalRayLine','rect','parallelStraightLine','arrow','fib3','fibExtension','verticalStraightLine',
  'longPosition','shortPosition']);

// Objek yang diklik kanan jadi terpilih (TV sama) — kecuali ia sudah bagian seleksi ganda, supaya
// Copy tetap menyalin seluruh set. Jalur seleksi = selectPastedOverlay (js/draw-copy-paste.js) yang
// melepas onClick sementara (tak memicu eraser/editor teks inline).
function objMenuSelect(id){
  if(multiSel.size>=2 && multiSel.has(id)){ selectedId=id; return; }
  selectPastedOverlay(id);
  try{ msSelectOnly(id); }catch(_){}
}

function objMenuItems(o){
  const id=o.id, name=o.name, locked=isLocked(id), items=[];
  const mod=IS_MAC?'⌘':'Ctrl+';
  if(OBJ_MENU_ALERT.has(name) && ALERTABLE.has(name)){
    const has=!!alertForDid(objDid[id]);
    // TV: "Add alert on long position…" / "…short position…" (huruf kecil), bukan judul tool.
    const what=POS_ALERT.has(name) ? (name==='longPosition'?'long':'short')+' position' : drawToolTitle(name);
    items.push({label:`${has?'Edit':'Add'} alert on ${what}…`, fn:()=>openObjSettings(chart.getOverlayById(id)||o, 0, 0, 'alert')});
    items.push({sep:true});
  }
  items.push(drawTplMenu(o));   // Template › (js/draw-templates.js)
  items.push({label:'Visual order', sub:[
    {label:'Bring to front', disabled:!zCanMove(id,'front'),    fn:()=>zMove(id,'front')},
    {label:'Send to back',   disabled:!zCanMove(id,'back'),     fn:()=>zMove(id,'back')},
    {label:'Bring forward',  disabled:!zCanMove(id,'forward'),  fn:()=>zMove(id,'forward')},
    {label:'Send backward',  disabled:!zCanMove(id,'backward'), fn:()=>zMove(id,'backward')},
  ]});
  // TV: submenu tanpa tanda centang — tiap pilihan menimpa seluruh aturan TF objek.
  items.push({label:'Visibility on intervals', sub:TF_VIS_MODES.map(([m,l])=>({label:l, fn:()=>setDrawTfVis(id,m)}))});
  items.push({label:'Object tree', fn:()=>objMenuShowInTree(id)});
  // Long/Short: "Create limit order…" di grupnya sendiri setelah Object tree (urutan menu TradingView)
  if((name==='longPosition' || name==='shortPosition') && !spActive()){
    items.push({sep:true});
    items.push({label:'Create limit order…', fn:()=>{ const L=posLevels(o); if(L) prefillPendingOrder(name==='longPosition'?'long':'short', L.entry, L.sl, L.tp); }});
  }
  items.push({sep:true});
  items.push({label:'Clone', kbd:`${mod}${IS_MAC?' ':''}Drag`, fn:()=>objMenuClone(id)});
  items.push({label:'Copy',  kbd:`${mod}C`, fn:()=>{ objMenuSelect(id); copyOverlay(); }});
  // Long/Short: "Reverse" di grupnya sendiri setelah Clone·Copy (urutan menu TradingView)
  if(name==='longPosition' || name==='shortPosition'){
    items.push({sep:true});
    items.push({label:'Reverse', disabled:locked, fn:()=>reversePosition(id)});
  }
  // Text: "Anchor" di grupnya sendiri (TV), tanda centang saat aktif — js/draw-anchor.js
  if(ANCHOR_TOOLS[name]){
    items.push({sep:true});
    items.push({label:(isAnchored(id)?'✓ ':'')+'Anchor', disabled:locked, fn:()=>setAnchored(id, !isAnchored(id))});
  }
  items.push({sep:true});
  items.push({label:locked?'Unlock':'Lock', fn:()=>toggleDrawLock(id)});
  items.push({label:'Hide', fn:()=>setDrawHidden(id,true)});
  // Hapus lewat gerbang yang sama dgn tombol Delete (js/keyboard.js): objek terkunci → toast.
  items.push({label:'Remove', kbd:IS_MAC?'⌫':'Del', fn:()=>{ if(blockedByLock(id)) return; try{ chart.removeOverlay(id); }catch(_){} }});
  items.push({sep:true});
  items.push({label:'Settings…', fn:()=>{ const c=chart.getOverlayById(id); if(c) openObjSettings(c, 0, 0, 'auto'); }});
  return items;
}

function openObjMenu(o, x, y){
  objMenuSelect(o.id);
  showCtx(x, y, objMenuItems(o));
}

// Clone dari menu (TV): salinan persis di tempat yang sama, salinan yang terpilih. Grup asal tak
// diikuti — sama dgn clone Ctrl/⌘+seret satu objek (grpAdopt butuh ≥2 anggota).
function objMenuClone(id){
  const nid=cloneOverlay(id); if(!nid) return;
  zApply();
  scheduleSaveDraws();
  selectPastedOverlay(nid);
  try{ msSelectOnly(nid); }catch(_){}
}

// Object tree: buka panel, pilih objeknya, gulir barisnya ke pandangan.
function objMenuShowInTree(id){
  objMenuSelect(id);
  setObjTreePane(true);
  try{ const row=$('#objTreeList').querySelector(`.ot-row[data-id="${CSS.escape(String(id))}"]`); if(row) row.scrollIntoView({block:'nearest'}); }catch(_){}
}
