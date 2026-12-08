// ===================== context menu: reset chart view =====================
const ctxMenu=document.createElement('div');
ctxMenu.className='ctxmenu'; ctxMenu.style.display='none';
document.body.appendChild(ctxMenu);
function hideCtx(){ ctxMenu.style.display='none'; }
// Item: {label, fn, disabled?, kbd?, del?} | {sep:true} | {label, sub:[item…]} (submenu ›, buka saat hover).
// del = aksi hapus item (mis. template, js/draw-templates.js): ikon tempat sampah di kanan, tampak saat hover.
// `label` & `kbd` = HTML tepercaya (teks statis / judul katalog tool), bukan input pengguna.
function showCtx(x,y,items){
  const one=(it,ci)=> it.sep ? '<div class="ctxsep"></div>'
      : it.sub ? `<div class="ctxitem has-sub" data-ci="${ci}">${it.label}<span class="ctxarrow">›</span>`
                 +`<div class="ctxsub">${it.sub.map((s,j)=>one(s,ci+'.'+j)).join('')}</div></div>`
      : `<div class="ctxitem${it.disabled?' disabled':''}${it.del?' has-del':''}" data-ci="${ci}">${it.label}${it.kbd?`<span class="ctxkbd">${it.kbd}</span>`:''}${it.del?`<span class="ctxdel" title="Delete" aria-label="Delete">${TRASH_SVG}</span>`:''}</div>`;
  ctxMenu.innerHTML=items.map((it,i)=>one(it,String(i))).join(''); ctxMenu.dataset.src='';
  ctxMenu.style.display='block';
  const mw=ctxMenu.offsetWidth||190, mh=ctxMenu.offsetHeight||44;
  const left=Math.min(x,window.innerWidth-mw-6);
  ctxMenu.style.left=left+'px';
  ctxMenu.style.top =Math.min(y,window.innerHeight-mh-6)+'px';
  // submenu membuka ke kiri bila ruang kanan tak cukup (lebar submenu ≈ lebar menu)
  ctxMenu.classList.toggle('flip', left+mw*2+6>window.innerWidth);
  const pick=(ci)=>ci.split('.').reduce((arr,k,d,a)=>d<a.length-1 ? arr[+k].sub : arr[+k], items);
  // Item nonaktif yang punya ikon hapus tetap mendengar klik — khusus ikonnya (hapus template tetap
  // boleh walau objeknya terkunci); klik di labelnya diabaikan di bawah.
  ctxMenu.querySelectorAll('.ctxitem:not(.disabled), .ctxitem.disabled.has-del').forEach(el=>el.onclick=(e)=>{
    // Item induk submenu: jangan sampai klik-nya menutup menu lewat window click. Item submenu
    // juga berhenti di sini, supaya klik-nya tak menggelembung ke induknya (DOM-nya bersarang).
    if(el.classList.contains('has-sub') || el.dataset.ci.includes('.')) e.stopPropagation();
    if(el.classList.contains('has-sub')) return;
    const it=pick(el.dataset.ci);
    if(it.del && e.target.closest && e.target.closest('.ctxdel')){ hideCtx(); it.del(); return; }
    if(el.classList.contains('disabled')) return;
    hideCtx(); it.fn();
  });
}
// menu hapus ala TradingView: hapus SEMUA drawing / SEMUA indikator / dua-duanya, dgn hitungan live.
function removeMenuItems(){
  const nd=drawIds.length, ni=Object.keys(activeInd).length;
  const dL=`drawing${nd===1?'':'s'}`, iL=`indicator${ni===1?'':'s'}`;
  return [
    {label:`Remove ${nd} ${dL}`,               disabled:nd===0,       fn:removeAllDrawings},
    {label:`Remove ${ni} ${iL}`,               disabled:ni===0,       fn:removeAllInd},
    {label:`Remove ${nd} ${dL} & ${ni} ${iL}`, disabled:(nd+ni)===0,  fn:()=>{ removeAllDrawings(); removeAllInd(); }},
  ];
}
function openRemoveMenu(x,y){ showCtx(x,y,removeMenuItems()); }
$('#chart').addEventListener('contextmenu',e=>{
  e.preventDefault();
  // macOS MEMETAKAN Ctrl+klik ke contextmenu di tingkat sistem, dan Ctrl kini punya dua tugas
  // sendiri: clone (Ctrl+seret badan objek, js/draw-clone.js) dan magnet sementara (Ctrl ditahan
  // saat menggambar, js/magnet-temp.js). Tanpa gerbang ini, keduanya rusak di Mac — gestur clone
  // memunculkan modal Style di tengah jalan, dan Ctrl+klik saat menggambar MEMBATALKAN gambarnya
  // (terukur: objek tak pernah terbentuk).
  //
  // Karena itu event contextmenu ber-ctrlKey diabaikan seluruhnya. Konsekuensi yang diterima:
  // klik-kanan sambil SENGAJA menahan Ctrl tak lagi membuka menu/modal. Klik kanan biasa tak
  // tersentuh sama sekali, dan di Mac ⌘ adalah jalur yang dianjurkan justru karena bebas dari ini.
  if(e.ctrlKey){ hideCtx(); return; }
  // Sedang menggambar → klik kanan bukan menu. Wajib sebelum cek hoverId: saat menggambar hoverId
  // sering menunjuk objek in-progress itu sendiri, dan itu akan membuka modal Style-nya.
  // Path dgn ≥2 titik = SELESAI (spt TV, sama dgn Esc); selain itu = BATAL.
  if(finishInProgressPath() || cancelInProgressDraw()){ hideCtx(); return; }
  // Klik kanan objek jadi → menu konteks objek ala TV (js/draw-obj-menu.js); modal setelan kini
  // lewat item "Settings…" atau double-click.
  if(hoverId){ const o=chart.getOverlayById(hoverId); if(o&&DRAW_DEFAULT[o.name]!==undefined){ openObjMenu(o, e.clientX, e.clientY); return; } }
  // Klik kanan di SUMBU harga pane candle → menu skala (Regular/Percent/Log, Invert), ala TV.
  if(onCandlePriceAxis(e.clientX, e.clientY)){ showCtx(e.clientX, e.clientY, priceScaleMenuItems()); return; }
  const rect=$('#chart').getBoundingClientRect();
  const yIn=e.clientY-rect.top;
  // Pane indikator (RSI dst.) → alert pada indikator itu (js/ind-alert.js), bukan alert harga: harga dari
  // koordinat pane candle di titik ini tak bermakna.
  const indHit=indAlertAt(e.clientX, e.clientY);
  const price=indHit ? null : pxToValue(yIn);
  const items=[];
  if(indHit) items.push(indAlertMenuItem(indHit));
  if(price!=null && !isNaN(price)){
    // deteksi alert dekat kursor (pita ±6px) → tawarkan hapus
    const pa=pxToValue(yIn-6), pb=pxToValue(yIn+6);
    let nearIdx=-1;
    if(pa!=null && pb!=null){ const lo=Math.min(pa,pb), hi=Math.max(pa,pb);
      nearIdx=alerts.findIndex(a=>a.sym===inst && !a.ind && a.price>=lo && a.price<=hi); }
    if(nearIdx>=0) items.push({label:`✕ Delete alert @ ${alerts[nearIdx].price}`, fn:()=>removeAlert(nearIdx)});
  }
  // Paste di titik yang diklik: pakai `rect` yang sudah dihitung di atas (saat klik-kanan), BUKAN
  // dihitung ulang saat item diklik — e.clientX/clientY dicatat saat klik-kanan, jadi mencocokkannya
  // dgn rect yang dihitung belakangan (mis. chart sempat resize selagi menu terbuka) bisa mismatch.
  items.push(...chartMenuItems(price, ()=>pasteOverlayAt(e.clientX-rect.left, e.clientY-rect.top)));
  showCtx(e.clientX, e.clientY, items);
});
// Item menu chart bersama: klik kanan area kosong (desktop, di atas) & tombol ⋯ toolbar (ponsel,
// di bawah). price null/NaN → tanpa item alert. pasteAt = di mana objek salinan diletakkan.
function chartMenuItems(price, pasteAt){
  const items=[];
  if(price!=null && !isNaN(price)) items.push({label:`🔔 Create alert at ${(+price).toFixed(priceDecimals())}`, fn:()=>createAlertAt(price)});
  // Paste objek gambar — pintu masuk kedua selain Ctrl/⌘+V, sekaligus penanda satu-satunya bahwa
  // clipboard berisi (Ctrl+C sengaja tak memberi toast, ikut TV).
  items.push({label:'📋 Paste drawing', disabled:!drawClip, fn:pasteAt});
  // Grup objek (js/draw-groups.js). Klik kanan BADAN objek membuka menu objek (js/draw-obj-menu.js),
  // jadi Group/Ungroup hadir di menu area kosong + tombol di header Object Tree.
  { const n=[...multiSel].filter(id=>drawIds.includes(id)).length, gs=grpSelectedGroups();
    const kbd=(u)=>`<span class="ctxkbd">${grpKeyLabel(u)}</span>`;
    if(n>=2 && grpCanCreate()) items.push({label:`⧉ Group ${n} drawings${kbd(false)}`, fn:()=>grpCreate()});
    if(gs.length) items.push({label:(gs.length===1?'⧈ Ungroup':`⧈ Ungroup ${gs.length} groups`)+kbd(true), fn:()=>gs.forEach(grpUngroup)}); }
  // Aksi PENGGUNA → removeAllDrawings (menghormati kunci). clearDrawings() sengaja tak dipakai di
  // sini: ia jalur internal tanpa syarat utk undo snapshot & ganti instrumen (js/draw-lock.js).
  if(drawIds.length){ const nd=drawIds.length; items.push({label:`🗑 Remove all drawings (${nd})`, fn:removeAllDrawings}); }
  items.push({label:'↺ Reset chart view', fn:resetChartView});
  items.push({label:'⚙ Chart settings', fn:()=>{ track('chart_settings'); showChartSet(); }});   // paling bawah
  return items;
}

// ===================== tombol ⋯ toolbar (ponsel) =====================
// Di sentuhan tak ada klik kanan, dan tekan lama di area kosong = crosshair (ikut TradingView mobile,
// yang menaruh menu chart di tombol toolbar). Tombol hanya tampil di layout ponsel (css/controls.css).
// Harga alert = posisi crosshair terakhir di pane candle (tap/tekan lama di chart menaruhnya), bila
// tak ada → close bar terakhir. Alert langsung dibuat (sama dgn klik kanan desktop).
let chartMoreXhY=null;
chart.subscribeAction('onCrosshairChange', d=>{
  chartMoreXhY = (d && d.paneId==='candle_pane' && d.y!=null) ? d.y : null;
});
function chartMorePrice(){
  const v = chartMoreXhY!=null ? pxToValue(chartMoreXhY) : null;
  if(v!=null && !isNaN(v)) return v;
  const dl=chart.getDataList(), last=dl && dl[dl.length-1];
  return last ? last.close : null;
}
{ const btn=$('#chartMoreBtn');
  if(btn) btn.onclick=(e)=>{
    e.stopPropagation();   // window 'click' menutup menu (hideCtx) — jangan sampai menutup yang baru dibuka
    if(ctxMenu.style.display!=='none' && ctxMenu.dataset.src==='more'){ hideCtx(); return; }
    const r=btn.getBoundingClientRect(), cr=$('#chart').getBoundingClientRect();
    showCtx(r.left, r.bottom+6, chartMenuItems(chartMorePrice(), ()=>pasteOverlayAt(cr.width/2, cr.height/2)));
    ctxMenu.dataset.src='more';
  };
}

window.addEventListener('click',hideCtx);
window.addEventListener('blur',hideCtx);
// Kembalikan zoom/scroll/skala ke default utk instrument + TF yang sedang dibuka.
function resetChartView(){
  if(T==null){ setStatus('Load first.',true); return; }
  lastLen=-1; render(true);                 // re-apply data current → reset posisi
  try{ chart.setBarSpace(8); }catch(e){}     // reset level zoom waktu ke default
  // reset zoom/skala HARGA → auto-calc. Mode skala (percent/log/invert, js/price-scale.js) dipertahankan, spt TV.
  try{ chart.setStyles({yAxis:{type:priceScale.type, reverse:priceScale.reverse}}); }catch(e){}
  try{ chart.scrollToRealTime(); }catch(e){} // tempel ke bar terbaru yang terungkap
}

