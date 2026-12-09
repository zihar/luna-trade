// ===================== drawing tools (ikon, ala TV) =====================
let selectedId=null, hoverId=null, hoverName=null, inProgressId=null, addTextTimer=null;
// seleksi SEBELUM mousedown diproses klinecharts (capture phase) → onClick bisa membedakan
// "klik yang memilih" dari "klik kedua pada objek yang sudah terpilih" (Text: buka editor inline).
let selDownId=null;
// touchstart juga: di sentuhan klinecharts memproses tap SEBELUM mousedown emulasi browser, jadi tanpa
// ini selDownId basi dan "tap kedua pada objek terpilih" (edit teks inline) tak pernah terpicu.
try{ ['mousedown','touchstart'].forEach(t=>$('#chart').addEventListener(t,()=>{ selDownId=selectedId; },{capture:true,passive:true})); }catch(_){}
// State gestur clone (Ctrl/⌘ + seret badan). Hidup berdampingan dgn dragBase karena ia bagian
// dari daur hidup drag yang sama, dan direset bersamanya di onPressedMoveEnd.
let cloneArmed=false, cloneDone=false;
// Seret objek = objek itu jadi TERPILIH (TV, terverifikasi 2026-11-27). Ditandai per gestur supaya
// seleksi dipasang sekali, di GERAKAN PERTAMA (lihat dragSelect di onPressedMoving).
let dragSelDone=false;
// Keep drawing mode ("Stay in Drawing Mode" ala TradingView): tool tetap aktif setelah objek jadi.
// State-nya hidup di sini (bukan di draw-rail.js) karena yang memakainya createDraw/onDrawEnd;
// tombolnya cuma UI. Default MATI, sama seperti TV.
let keepDrawOn = !!localStorage.getItem('br_keepdraw');
let lastDrawTool = null;      // {name, btn} — siapa yang di-rearm setelah objek selesai
function disarmIcons(){ document.querySelectorAll('.dtool:not(#magBtn)').forEach(x=>x.classList.remove('armed')); }
// Batalkan gambar yang belum jadi — satu-satunya jalur batal (Esc, klik kanan, ganti cursor).
// Membuang overlay saja tak cukup: pendingClicks, tombol rail yang 'armed', dan reticle titik
// ikut nyangkut. drawIds dibersihkan oleh onRemoved. Balikan: true bila memang ada yg dibatalkan.
function cancelInProgressDraw(){
  if(disarmBrush()){ disarmIcons(); return true; }   // Brush/Highlighter armed (js/draw-brush.js) → keluar
  if(!inProgressId) return false;
  try{chart.removeOverlay(inProgressId);}catch(_){}
  inProgressId=null; pendingClicks=[]; disarmIcons(); try{hideMagDot();}catch(_){}
  return true;
}
// Path (polyline N-titik ala TV) tak punya jumlah klik tetap: ia selesai lewat double-click
// (jalur bawaan klinecharts) atau Esc (js/keyboard.js). Menyelesaikan = jalur yang SAMA dgn double-click
// klinecharts (forceComplete → progressInstanceComplete → onDrawEnd), jadi efek-samping onDrawEnd
// (refine, simpan, rearm) tak perlu digandakan. Balikan true = sudah diselesaikan (Esc tak membatalkan).
// Path dgn < 2 titik yang sudah diklik tak bisa jadi garis → false, pemanggil membatalkannya.
function finishInProgressPath(){
  if(!inProgressId) return false;
  const o=chart.getOverlayById(inProgressId);
  if(!o||o.name!=='path'||pendingClicks.length<2) return false;
  try{ const os=chart.getChartStore().getOverlayStore(), info=os.getProgressInstanceInfo(), inst=info&&info.instance;
    if(!inst||inst.id!==inProgressId) return false;
    inst.forceComplete(); os.progressInstanceComplete();
    if(typeof inst.onDrawEnd==='function') inst.onDrawEnd({overlay:inst, figureKey:'', figureIndex:-1});
    try{ chart.overrideOverlay({id:inst.id, points:inst.points}); }catch(_){}   // render ulang tanpa titik karet
  }catch(_){ return false; }
  return true;
}
// Rapikan titik Path saat selesai: buang titik "karet" (mengikuti kursor, belum diklik) dan titik
// kembar beruntun — double-click menambah DUA mousedown (pendingClicks) + satu klik (titik) di
// tempat yang sama. Ambang 5px = DBLCLICK_SLOP_PX (js/click-guard.js). Dijalankan SEBELUM refine
// supaya jumlah klik ↔ titik kembali selaras. Balikan false bila sisa < 2 titik (objek dibuang).
function trimPathPoints(o){
  const px=(p)=>{ if(!p) return null; try{ let c=chart.convertToPixel(p.timestamp!=null?{timestamp:p.timestamp,value:p.value}:{dataIndex:(p.dataIndex!=null?p.dataIndex:p.fidx),value:p.value},{paneId:'candle_pane',absolute:true}); if(Array.isArray(c))c=c[0]; return (c&&isFinite(c.x)&&isFinite(c.y))?c:null; }catch(_){ return null; } };
  const dedupe=(arr)=>{ const out=[]; let prev=null;
    arr.forEach(p=>{ const c=px(p); if(prev&&c&&Math.abs(c.x-prev.x)+Math.abs(c.y-prev.y)<DBLCLICK_SLOP_PX) return; out.push(p); if(c) prev=c; });
    return out; };
  if(pendingClicks.length && o.points.length>pendingClicks.length) o.points=o.points.slice(0,pendingClicks.length);
  o.points=dedupe(o.points); pendingClicks=dedupe(pendingClicks);
  return o.points.length>=2;
}
// Lepas seleksi objek gambar yang sudah jadi (Esc). selectedId=null saja TAK cukup: klinecharts
// menyimpan state seleksi di OverlayStore._clickInstanceInfo (inilah yang menggambar handle). Bersihkan
// lewat setClickInstanceInfo(instance:null) → memicu onDeselected (yang mereset selectedId) + re-render pane.
// Jalur internal ini valid utk klinecharts@9.8.10 yang di-pin; try/catch + fallback jaga-jaga bila berubah.
function deselectOverlay(){
  try{
    chart.getChartStore().getOverlayStore().setClickInstanceInfo(
      {paneId:'', instance:null, figureType:0, figureKey:'', figureIndex:-1, attrsIndex:-1}, {}
    );
  }catch(_){}
  selectedId=null;
}
// paksa render ulang overlay posisi saat select/hover → handle & teks muncul/hilang seketika.
// HANYA utk posisi yg sudah lengkap (6 titik) & tidak sedang digambar — jangan ganggu proses draw.
function posRerender(o){ try{
  if(!o||o.id===inProgressId||!o.points) return;
  if((o.name==='longPosition'||o.name==='shortPosition')&&o.points.length>=6) chart.overrideOverlay({id:o.id,points:o.points});
  else if(FIB_TOOLS[o.name]&&o.points.length>=2) chart.overrideOverlay({id:o.id,points:o.points});  // toggle penanda harga Y saat aktif
  // objek ADDTEXT_CLICK kosong: paksa redraw saat hover/select → undangan "+ Add text" muncul/hilang seketika
  else if(ADDTEXT_CLICK.has(o.name)&&o.name!=='callout'&&o.points.length&&!(o.extendData&&String(o.extendData).trim())) chart.overrideOverlay({id:o.id,points:o.points});
}catch(_){} }
// Keep drawing mode: setelah objek SELESAI, arm ulang tool yang sama.
//
// ASYNC (setTimeout 0), bukan panggilan langsung: onDrawEnd masih berada di dalam dispatch event
// klinecharts untuk overlay yang baru selesai — membuat overlay baru di detik itu mengacak state
// internalnya. Dua guard di dalam callback bukan hiasan: dalam jeda satu tick itu pengguna bisa
// mematikan toggle atau meng-arm tool lain.
//
// `instant` TAK PERNAH diteruskan: untuk H/V, rearm ber-instant akan menjatuhkan garis lagi di
// posisi kursor yang sama, seketika, berantai. Yang benar = tool kembali armed, garis berikutnya
// jatuh saat pengguna mengklik.
function rearmDraw(){
  if(!keepDrawOn || !lastDrawTool) return;
  const t=lastDrawTool;
  if(t.name==='measure') return;   // ephemeral: objeknya dibuang mousedown berikutnya (js/measure.js)
  setTimeout(()=>{ if(keepDrawOn && !inProgressId) createDraw(t.name, t.btn, null, false, true); }, 0);
}
function delHooks(){ return {
  // Preview PRESISI untuk SEMUA tool sub-bar. klinecharts men-snap titik in-progress ke pusat
  // bar (integer dataIndex + timestamp) → rubber-band tak mengikuti kursor & final "loncat".
  // Nilai balik onDrawing DIABAIKAN klinecharts (beda dari onPressedMoving yg di-gate), jadi
  // titik in-progress ditulis ulang LANGSUNG di sini: dataIndex PECAHAN tanpa timestamp (supaya
  // render tak re-snap), identik dgn jalur commit di onDrawEnd → preview == final.
  // Hook ini per-INSTANCE lewat createOverlay, jadi berlaku juga untuk 9 overlay BUILT-IN
  // klinecharts yang tak kita daftarkan sendiri.
  // Magnet menyetel KEDUA sumbu: titik mendarat di titik OHLC candle (anchor timestamp → render
  // meng-snap ke bar itu), bukan menempel harga saja sementara X ikut kursor. Tanpa itu, geser
  // kursor 3px = titik geser 3px walau magnet menyala — "nempel"-nya cuma di sumbu harga.
  // Presisi lintas-TF tetap: timestamp yang disimpan adalah menit sub-bar yang mencetak nilai itu.
  // X/Y dari drawPtrPx (js/draw-pointer.js), BUKAN e.x/e.y: event dari widget sumbu harga membawa
  // x relatif sumbu → titik karet loncat ke kiri. Fallback e.x/e.y bila pointer belum tercatat.
  onDrawing:(e)=>{ const o=e&&e.overlay; if(!o||!o.points||!o.points.length||!subBar(o.name)) return false;
    const m=o.points.length-1;                        // titik yg sedang ditarik = indeks terakhir
    for(let k=0;k<m;k++){ const pc=pendingClicks[k];  // titik yg sudah diklik → re-anchor ke fidx presisi
      if(!pc || pc.value==null) continue;
      if(pc.mag && pc.timestamp!=null) o.points[k]={timestamp:pc.timestamp, value:pc.value};   // magnet: terkunci di candle
      else if(isFinite(pc.fidx)) o.points[k]={dataIndex:pc.fidx, value:pc.value}; }
    // Shift = kunci sudut ke kelipatan 45° dari titik SEBELUMNYA (js/draw-constrain.js). Hanya saat
    // menarik titik ke-2 (m===1): pada channel 3 titik, titik #3 cuma mengatur jarak paralel dan
    // tak punya makna sudut. Saat terkunci, magnet dilewati untuk titik ini — "auto lurus" hanya
    // bermakna kalau sudutnya persis, dan magnet yang ikut menarik membuatnya miring lagi.
    const pp=drawPtrPx||{x:e.x, y:e.y};
    let ex=pp.x, ey=pp.y, locked=false;
    const ai=lockAnchorIdx(o.name, m);   // Path: tiap segmen terhadap titik sebelumnya
    if(ai>=0){ const a=anchorPx(o.points[ai]);
      if(a){ const c=lockPx(a.x, a.y, pp.x, pp.y, o.name, lockAnchor2(o.name, i=>o.points[i], m)); ex=c.x; ey=c.y; locked=true; } }
    const fa=barAnchorFromPx(ex); let v=pxToValue(ey);
    if(magnetActive() && !locked && v!=null){ const xa=xAnchorFromPx(ex);
      if(xa && xa.timestamp!=null){ const s=magnetSnap(tsOf(xa), v, ex, ey);
        if(s){ o.points[m]={timestamp:s.timestamp, value:s.value}; return false; } } }
    if(fa && v!=null) o.points[m]={dataIndex:fa.dataIndex, value:v};
    return false;
  },
  // Drag PRESISI untuk tool sub-bar — pasangan onDrawing di atas, untuk objek yang SUDAH jadi
  // (dan untuk titik terakhir yang ditaruh lewat tekan-geser-lepas saat menggambar).
  // klinecharts default mengubah kursor→titik via _coordinateToPoint yg meng-snap ke indeks
  // INTEGER; dengan `return true` di onPressedMoving, default itu dilewati dan kita tulis
  // dataIndex PECAHAN sendiri (satu ujung) / translasi semua titik (badan objek). e.x/e.y
  // klinecharts = clientX-target.left (container-relative) → sama ruang dgn
  // fracAnchorFromPx/pxToValue (OX=OY=0).
  //
  // Sampai 2026-07-26 hook ini hanya terdaftar di registrasi `trendline`, jadi 18 tool lain
  // meleset ½ barSpace saat titiknya digeser dan 15 tool saat badannya digeser — terukur di
  // tests/drawing/31-drag-precision.spec.js (Temuan 6), sama besar di fixture maupun server asli.
  //
  // Guard subBar(): tool BAR_ANCHOR dilewati dengan sengaja. verticalStraightLine memang harus
  // snap ke bar, dan long/shortPosition punya jalur pressed-move sendiri (panel posisi + handle
  // SL/TP) yang tak boleh ditimpa.
  onPressedMoveStart:(e)=>{ const o=e&&e.overlay; if(o) touchPressId=o.id;   // tekan lama → menu objek (js/touch-input.js)
    if(o) dragBase={pts:(o.points||[]).map(p=>Object.assign({},p)), x:e.x, y:e.y};
    // Ctrl/⌘ ditahan saat gestur DIMULAI → drag ini meninggalkan salinan (js/draw-clone.js).
    //
    // Objek WAJIB terpilih dulu, sesuai TradingView: "To make a copy of drawing, select the item
    // that should be cloned, hold Ctrl/Command and then drag the figure to the place you need."
    // (https://www.tradingview.com/support/solutions/43000537251). Syaratnya bukan formalitas —
    // Ctrl juga dipakai magnet sementara (js/magnet-temp.js), jadi tanpa ini menahan Ctrl lalu tak
    // sengaja menyentuh badan objek meninggalkan salinan yang tak diminta. Objek yang baru
    // digambar sudah terpilih otomatis, jadi alur "gambar lalu gandakan" tak berubah.
    //
    // `!o.lock` cuma sabuk pengaman: klinecharts sendiri tak memanggil pressed-move untuk objek
    // terkunci, jadi jalur ini tak pernah tercapai — tapi mengandalkan itu diam-diam mahal.
    // Anggota seleksi ganda juga sah (selectedId = primer, belum tentu objek yang diseret).
    cloneArmed = !!(cloneModHeld && o && !o.lock && (selectedId===o.id || (multiSel.size>=2 && multiSel.has(o.id)))); cloneDone=false;
    dragSelDone=false;
    try{ msDragStart(o,e); }catch(_){}   // seleksi ganda → anggota lain ikut (js/draw-multi-select.js)
    return false; },
  onPressedMoving:(e)=>{ try{ msDragMove(e); }catch(_){}   // SEBELUM guard subBar: vertical line pun boleh memimpin
    // TV: menyeret badan/titik objek membuatnya TERPILIH. klinecharts membatalkan klik begitu ada
    // gerak, jadi tanpa ini objek yang baru diseret tetap tak terpilih (handle hilang saat kursor
    // pergi; Delete/Ctrl+C sesudahnya tak mengenainya). Dipasang di gerakan PERTAMA, bukan di
    // onPressedMoveStart: mousedown tanpa gerak berakhir sebagai klik biasa (onClick memilih), dan
    // memilih di mousedown akan merusak Ctrl/⌘+klik seleksi ganda (js/draw-multi-select.js).
    // Anggota seleksi ganda yang diseret tak mengubah himpunan (semua anggota ikut bergeser).
    if(!dragSelDone){ dragSelDone=true; try{ const d=e&&e.overlay;
      if(d && d.id!==inProgressId && selectedId!==d.id && !(multiSel.size>=2 && multiSel.has(d.id))) selectPastedOverlay(d.id);
    }catch(_){} }
    const o=e&&e.overlay; if(!o||!o.points) return false;
    const fk0=e.figureKey||'', isBody=fk0.indexOf('overlay_figure_point_')!==0;
    // Tool BAR_ANCHOR (Vertical, Long/Short) biasanya diserahkan ke klinecharts — KECUALI seret badan
    // + Shift: kunci satu sumbu butuh translasi sendiri (klinecharts memakai kursor asli, salinan
    // event yg kita terima tak bisa diubah). Translasi di bawah membulatkan bar → tetap snap ke bar.
    if(!subBar(o.name) && !(isBody && shiftHeld && dragBase)) return false;
    const OX=0, OY=0;
    // Shift = kunci sudut, jangkar = ujung SEBERANG. Dihitung sebelum anchor supaya jalur
    // magnet & penulisan titik di bawah memakai koordinat yang sama. Hanya cabang "seret satu
    // ujung" yang kena — menggeser BADAN objek adalah translasi, sudutnya memang tak berubah.
    let ex=e.x-OX, ey=e.y-OY, locked=false;
    if(isBody && dragBase){ const c=bodyAxisLock(dragBase.x-OX, dragBase.y-OY, ex, ey); ex=c.x; ey=c.y; }
    const fk=e.figureKey||'';
    const dai=fk.indexOf('overlay_figure_point_')===0 ? dragLockAnchorIdx(o.name, e.figureIndex, o.points.length) : -1;
    if(dai>=0){
      const a=anchorPx(o.points[dai]);
      if(a){ const c=lockPx(a.x, a.y, ex, ey, o.name); ex=c.x; ey=c.y; locked=true; } }
    const xa=barAnchorFromPx(ex), v=pxToValue(ey);
    if(!xa || v==null) return false;
    const pts=o.points.map(p=>Object.assign({},p));
    const key=e.figureKey||'';
    if(key.indexOf('overlay_figure_point_')===0){       // seret SATU ujung
      const i=e.figureIndex;
      if(o.name==='ellipse' && pts.length===4){
        // 4 handle di kurva (TV): geometri ellipse dijaga, bukan satu titik lepas (js/overlays-custom.js)
        // Hitung dari geometri AWAL seret (dragBase), bukan titik saat ini: anchorPx membulatkan ke
        // piksel, jadi menghitung ulang tinggi tiap mousemove menumpuk error (terukur 96→98,4px
        // di macOS, >3px di runner Linux → Release merah 2026-12-01).
        const base=(dragBase && dragBase.pts && dragBase.pts.length===4) ? dragBase.pts : o.points;
        const np=ellipseDragPoints(base, i, ex, ey, ellipseLockOn(o.name) && (i===0||i===1)); if(!np) return true;
        for(let k=0;k<4;k++) pts[k]=np[k];
      } else if(BOX_TOOLS[o.name]){
        // rect/fib3 mendaftarkan performEventPressedMove (boxPressedMove) yg menulis ulang 8 titik
        // supaya kotaknya tetap kotak — dan `return true` di bawah melewati jalur klinecharts yg
        // biasanya memanggilnya. Jadi panggil sendiri, dengan performPoint PRESISI (dataIndex
        // pecahan) yang justru inti perbaikan ini; writeBox/keyOf sudah menerima anchor pecahan.
        // Tanpa ini, menarik satu handle menulis satu titik lepas → kotaknya rusak (terukur:
        // titik mendarat 202px dari kursor), bukan cuma kurang presisi.
        const sideShift=o.name==='rect' && shiftHeld && i%2===1 && dragBase && rectSideShift(pts, dragBase.pts, i, ex, ey);
        if(!sideShift) boxPressedMove({points:pts, performPointIndex:i, performPoint:{dataIndex:xa.dataIndex, value:v}});
      } else if(pts[i]){
        // Magnet berlaku saat MENYERET ujung juga, bukan cuma saat menggambar. Sebelumnya drag
        // sama sekali tak lewat magnetSnap: titik mengikuti kursor bebas, lalu refineMagnetPoints
        // menggesernya diam-diam saat tombol dilepas — persis gejala "geser dikit, garisnya ikut
        // geser, tak presisi". BOX_TOOLS sengaja di luar cabang ini (rect/fib3 juga ada di
        // MAGNET_REFINE_SKIP — kotaknya punya invariant 8 titik sendiri).
        // xAnchorFromPx (bukan fidxToTs) yang menentukan "masih di dalam data": di area future ia
        // balik {dataIndex}, dan magnet di sana akan menarik titik ke bar TERAKHIR → garis
        // kelempar ke kiri. Gate yang sama dipakai jalur klik (js/draw-pointer.js).
        let snapped=null;
        if(magnetActive() && !locked){ const ax=xAnchorFromPx(ex);
          if(ax && ax.timestamp!=null){ const s=magnetSnap(ax.timestamp, v, ex, ey); if(s) snapped={timestamp:s.timestamp, value:s.value}; } }
        pts[i]= snapped || {dataIndex:xa.dataIndex, value:v};
        // Horizontal Ray: harga jangkar WAJIB ikut kursor (TV: drag jangkar mengubah waktu DAN
        // harga). Overlay bawaan klinecharts menyeragamkan value semua titik ke titik TERAKHIR saat
        // overrideOverlay → kalau hanya titik yg diseret yg diubah, harganya terpental balik ke
        // level lama (terkunci). Samakan semua titik ke value baru supaya garis tetap horizontal.
        if(o.name==='horizontalRayLine') for(let k=0;k<pts.length;k++) if(pts[k]) pts[k].value=pts[i].value;
      }
    } else {                                            // seret BADAN objek → translasi semua titik
      if(!dragBase) return false;
      // Salinan dibuat di GERAKAN PERTAMA, bukan di onPressedMoveStart: bila move-start ikut
      // menyala pada mousedown tanpa gerak, tekan-lepas biasa akan meninggalkan salinan hantu
      // persis menimpa aslinya. Titiknya diambil dari dragBase (posisi AWAL gestur) — itu yang
      // memang harus ditinggalkan, dan ia tak bergantung pada apakah drag sudah sempat menulis
      // titik baru. Clone hanya di cabang BADAN: menyeret handle titik tetap mengedit titik,
      // sesuai TV yang memperlakukan clone sebagai operasi seluruh objek.
      if(cloneArmed && !cloneDone){ cloneDone=true; try{ cloneSet(o.id, dragBase.pts, msDrag && msDrag.others); }catch(_){} }
      const sx=barAnchorFromPx(dragBase.x-OX), sv=pxToValue(dragBase.y-OY);
      if(!sx || sv==null) return false;
      const dIdx=xa.dataIndex-sx.dataIndex, dV=v-sv;
      for(let i=0;i<pts.length;i++){ const sp=dragBase.pts[i]; if(!sp) continue;
        // Callout (TV): badannya = kotak label → seret hanya memindah LABEL (titik #1); ujung penunjuk diam.
        if(o.name==='callout' && i===0){ pts[i]=Object.assign({}, sp); continue; }
        const bi=(sp.dataIndex!=null)?sp.dataIndex:fidxOf(sp);
        // Math.round: objek lama (anchor pecahan, sebelum X=pusat candle) ikut ter-snap begitu digeser.
        // goresan bebas (js/draw-brush.js) & ujung sumbu pendek ellipse (titik di kurva) tetap pecahan:
        // dIdx sudah bar bulat, jadi titik yang di tengah candle tetap di tengah candle.
        const frac=BRUSH_TOOLS[o.name] || (o.name==='ellipse' && i>=2);
        const ni=frac ? bi+dIdx : Math.round(bi+dIdx), nv=(sp.value!=null?sp.value:v)+dV;
        // Tool BAR_ANCHOR (hanya sampai sini lewat Shift) menyimpan TIMESTAMP bar, bukan dataIndex.
        const ts=subBar(o.name) ? null : fidxToTs(ni);
        pts[i]= ts!=null ? {timestamp:ts, value:nv} : {dataIndex:ni, value:nv}; }
    }
    if(o.name==='anchoredVwap') avwapSnapPoints(pts);   // harga = VWAP jangkar, bukan kursor (js/draw-avwap.js)
    try{ chart.overrideOverlay({id:o.id, points:pts}); }catch(_){}
    return true;                                        // lewati snap bawaan klinecharts
  },
  // scheduleSaveDraws() WAJIB ikut: tanpa itu hasil drag tak tersimpan & tak masuk history undo.
  onPressedMoveEnd:(e)=>{ dragBase=null; cloneArmed=false; cloneDone=false; dragSelDone=false; try{ msDragEnd(); }catch(_){}
    try{ if(e&&e.overlay) anchorAfterDrag(e.overlay.id); }catch(_){}
    try{ if(e&&e.overlay&&e.overlay.name==='anchoredVwap') avwapSnapOverlay(e.overlay.id); }catch(_){}   // js/draw-avwap.js   // Text ber-anchor: posisi layar baru (js/draw-anchor.js)
    try{ if(magnetActive()&&e&&e.overlay) refineMagnetPoints(e.overlay.id); }catch(_){}
    try{scheduleSaveDraws();}catch(_){} return false; },
  onDrawStart:(e)=>{ pendingClicks=[]; return false; },   // buang sisa klik dari gambar yg batal
  onDrawEnd:(e)=>{ const o=e&&e.overlay;
    applyXDateFlag(o);   // buang tanggal sumbu X utk draw non-waktu (built-in klinecharts set flag ini true)
    if(suppressDrawSave) return false;   // restore programatik: jangan expand/buka editor/simpan
    if(o && o.name==='path' && !trimPathPoints(o)){   // Path < 2 titik (mis. double-click di titik pertama) → buang
      const id=o.id; inProgressId=null; pendingClicks=[]; disarmIcons(); try{hideMagDot();}catch(_){}
      setTimeout(()=>{ try{chart.removeOverlay(id);}catch(_){} },0); return false; }
    // kembalikan handle titik yg disembunyikan saat menggambar → buletan hover/drag normal lagi (muncul saat objek di-hover/pilih)
    try{ if(o) chart.overrideOverlay({id:o.id, styles:{point:OVERLAY_POINT}}); }catch(_){}
    // Tempelkan klik presisi ke titik final by-index (klik & titik urut sama), lalu JARING
    // PENGAMAN: klinecharts kadang menaruh titik di area future TANPA anchor (timestamp &
    // dataIndex null) → tergambar ke tepi kiri chart (x=0) = "kelempar". Titik anchorless
    // apa pun diberi anchor dari posisi klik terakhir (lastPtr) via xAnchorFromPx.
    try{ if(o&&o.points){
      const rect=$('#chart').getBoundingClientRect();
      const toPt=(pc)=>{ const np = pc.timestamp!=null?{timestamp:pc.timestamp,value:pc.value}:{dataIndex:pc.dataIndex,value:pc.value};
        if(SNAP_TIME_TOOLS[o.name] && np.timestamp!=null) np.timestamp=snapTimeToBar(np.timestamp); return np; };
      // Refine ke presisi sub-bar HANYA bila klik ↔ titik klinecharts SELARAS: jumlah sama &
      // tiap titik berdekatan secara pixel di X. Saat klik cepat, pendingClicks bisa desync (klik
      // ekstra dianggap noise / push ter-skip) → pemetaan by-index memasang klik yg salah &
      // kotak "mengecil". Bila desync, pakai titik klinecharts apa adanya (ukuran benar, x snap-ke-bar).
      // Y HANYA dicek di titik TERAKHIR, bukan semua titik: beberapa overlay built-in (mis.
      // horizontalRayLine) menghomogenkan VALUE titik #0 mengikuti performPoint selama menggambar
      // (klinecharts performEventMoveForDrawing) — itu justru value yg mau kita timpa balik ke
      // klik asli, jadi mensyaratkan Y titik #0 sudah dekat malah menolak koreksi yg dicari.
      // Titik TERAKHIR aman dicek di kedua sumbu karena ia SENDIRI adalah performPoint (klinecharts
      // menyalin value performPoint ke titik lain, bukan sebaliknya) → pendingClicks[last].value
      // tetap ≈ o.points[last].value walau utk tool ber-invariant sekalipun. Sinyal desync klik
      // cepat (klik nyasar/tertelan bikin titik jatuh di Y yg jauh) tetap tertangkap lewat titik ini.
      const pxOf=(p)=>{ if(!p) return null; let c=chart.convertToPixel(p.timestamp!=null?{timestamp:p.timestamp,value:p.value}:{dataIndex:p.dataIndex,value:p.value},{paneId:'candle_pane',absolute:true}); if(Array.isArray(c))c=c[0]; return c||null; };
      let refine = pendingClicks.length===o.points.length;
      // Y dilewati HANYA utk titik yg memang sudah dihomogenkan overlay ke value titik terakhir
      // (lihat komentar di atas) — dideteksi dari BENTUK (value titik k ≈ value titik terakhir),
      // bukan dari nama tool, supaya tak melawan tujuan generik BAR_ANCHOR/subBar. Titik lain yg
      // TIDAK dihomogenkan (value-nya masih beda dari titik terakhir) tetap dicek Y spt sebelum
      // Temuan #penyempitan ini — jaring desync klik-cepat tak lagi bolong utk titik non-terakhir.
      if(refine){ const tolX=1.5*barSpacePx(), lastIdx=o.points.length-1;
        for(let k=0;k<o.points.length;k++){ const a=pxOf(toPt(pendingClicks[k])), b=pxOf(o.points[k]);
          if(!a||!b||Math.abs(a.x-b.x)>tolX||
             ((k===lastIdx || Math.abs(o.points[k].value-o.points[lastIdx].value)>1e-9) && Math.abs(a.y-b.y)>6)){ refine=false; break; } } }
      if(refine){ for(let k=0;k<o.points.length;k++) o.points[k]=toPt(pendingClicks[k]); }
      // Tool sub-bar: pindahkan anchor ke dataIndex PECAHAN (bukan timestamp) supaya bentuk &
      // handle dirender presisi di titik klik. Fraksi presisi diambil dari fidx klik
      // (pendingClicks) saat refine berhasil; fallback ke dataIndex titik / fidxOf (snap ke bar)
      // bila desync. Tool di BAR_ANCHOR sengaja dilewati — snap per-bar-nya memang diinginkan.
      if(subBar(o.name)){ o.points=o.points.map((p,k)=>{ if(!p||p.value==null) return p;
        const pc = refine ? pendingClicks[k] : null;
        // Titik magnet DIKECUALIKAN: anchor timestamp-nya justru yang mengunci titik di candle
        // (magnet menyetel kedua sumbu). Menimpanya dgn fidx kursor mengembalikan "geser 3px →
        // titik geser 3px" yang jadi keluhan aslinya.
        if(pc && pc.mag && p.timestamp!=null) return p;
        const idx = (pc && isFinite(pc.fidx)) ? pc.fidx
                  : (p.dataIndex!=null && isFinite(p.dataIndex)) ? p.dataIndex
                  : fidxOf(p);
        return {dataIndex: Math.round(idx), value: p.value}; }); }   // X = pusat candle (util.js barAnchorFromPx)
      o.points.forEach((pt,i)=>{ if(pt && pt.timestamp==null && (pt.dataIndex==null || !isFinite(pt.dataIndex))){
        const a=xAnchorFromPx(lastPtr.x-rect.left); const val=(pt.value!=null)?pt.value:pxToValue(lastPtr.y-rect.top);
        if(a && val!=null) o.points[i]=Object.assign({value:val}, a); }});
      // Snapshot VALUE yg kita niatkan sbg angka lepas (bukan referensi) SEBELUM override: array
      // `o.points` yg dikirim ke overrideOverlay bisa jadi array yg sama dgn milik klinecharts
      // (dimutasi in-place oleh override-nya sendiri), jadi membandingkannya lagi SESUDAH
      // override cuma membandingkan sesuatu dgn dirinya sendiri.
      const intendedValues=o.points.map(p=>p&&p.value!=null?p.value:null);
      chart.overrideOverlay({id:o.id, points:o.points});
      // JARING PENGAMAN #2: beberapa overlay built-in (mis. horizontalRayLine) menegakkan
      // invariant "semua titik sama VALUE" di DALAM overrideOverlay sendiri (klinecharts
      // performEventPressedMove), memakai titik TERAKHIR sbg rujukan → menimpa balik value
      // titik #0 yg barusan kita perbaiki ke level presisi klik pertama. Kalau override
      // ternyata mengubah value dari yg kita niatkan, timpa ulang SEMUA titik pakai value titik
      // #0 (sumber presisi kita, sesuai createPointFigures yg memang cuma pakai titik #0)
      // supaya invariant klinecharts tetap terjaga TANPA kehilangan level yg benar-benar diklik.
      const afterOverride=chart.getOverlayById(o.id);
      if(afterOverride && afterOverride.points && afterOverride.points.length===intendedValues.length){
        const drifted=afterOverride.points.some((p,i)=>{ const v=intendedValues[i];
          return p&&p.value!=null&&v!=null&&Math.abs(p.value-v)>1e-9; });
        // Timpa ulang HANYA bila drift-nya memang pola HOMOGENISASI klinecharts (semua titik
        // berakhir di value yg SAMA satu sama lain) — itu tanda tangan performEventPressedMove
        // (lihat komentar di atas), bukan sekadar value yg berbeda dari niat kita krn sebab lain
        // yg tak kita kenali. Tanpa syarat ini, collapse bisa salah tembak diam-diam (ketutup
        // catch(_){} di luar) pada overlay lain di masa depan yg juga mengubah value saat override
        // tapi TIDAK dgn cara menyeragamkan semua titik.
        const homogenized = afterOverride.points.length>1 &&
          afterOverride.points.every(p=>p&&p.value!=null) &&
          afterOverride.points.every(p=>Math.abs(p.value-afterOverride.points[0].value)<1e-9);
        if(drifted && homogenized && intendedValues[0]!=null){ const lvl=intendedValues[0];
          chart.overrideOverlay({id:o.id, points:afterOverride.points.map(p=>p?Object.assign({}, p, {value:lvl}):p)}); }
      }
    } }catch(_){}
    pendingClicks=[];
    if(o && o.name==='anchoredVwap') avwapSnapOverlay(o.id);   // handle menempel ke garis VWAP (TV)
    try{expandPosition(o); expandBox(o); expandEllipse(o); snapshotFibSettings(o); applyTextInput(o);}catch(_){}
    if(magnetActive() && o) refineMagnetPoints(o.id);   // magnet: geser titik ke OHLC M5 presisi (async, on-demand)
    // measure (ephemeral): id-nya dipegang di sini, BUKAN saat di-arm — supaya Esc selama menggambar
    // tetap jatuh ke cancelInProgressDraw() seperti tool lain (lihat js/measure.js).
    if(o && o.name==='measure') measureId=o.id;
    inProgressId=null; disarmIcons(); try{hideMagDot();}catch(_){} scheduleSaveDraws();
    try{syncLockAllBtn();}catch(_){}   // objek baru (tak terkunci) → tombol Lock all tak lagi "semua"
    rearmDraw(); return false; },
  onClick:(e)=>{ if(eraserOn){ if(!blockedByLock(e.overlay.id)) try{chart.removeOverlay(e.overlay.id);}catch(_){} return false; }
    const o=e.overlay, wasSel=!!o && selDownId===o.id; selectedId=o&&o.id;
    try{ msOnClick(o&&o.id); }catch(_){}
    // Ctrl/⌘+klik = menambah ke seleksi ganda, bukan mengisi teks.
    if(msModClick()) return false;
    // klik pada undangan "+ Add text" objek KOSONG → editor INLINE (bukan modal). Timer 220ms:
    // double-click (buka modal) akan membatalkannya lewat clearTimeout di onDoubleClick.
    // wasSel WAJIB (ala TV): klik PENUTUP gambar juga memicu onClick ini — di garis pendek ia jatuh di
    // area undangan, editor langsung terbuka & menutupi garis yang mau digeser.
    if(o && wasSel && ADDTEXT_CLICK.has(o.name) && !(o.extendData&&String(o.extendData).trim()) && overPlaceholder(o)){
      clearTimeout(addTextTimer);
      addTextTimer=setTimeout(()=>{ const c=chart.getOverlayById(o.id); if(c && !(c.extendData&&String(c.extendData).trim())) openOverlayTextEditor(c,false); }, 220);
    }
    // TV: klik KEDUA pada Text yang sudah terpilih → edit inline (klik pertama hanya memilih).
    // Timer sama dgn di atas: double-click (modal) membatalkannya.
    else if(o && o.name==='text' && wasSel && !o.lock){
      clearTimeout(addTextTimer);
      addTextTimer=setTimeout(()=>{ const c=chart.getOverlayById(o.id); if(c && selectedId===c.id) openOverlayTextEditor(c,true); }, 220);
    }
    // teks per level Fibonacci (js/fib-level-text.js): aturan klik kedua yang sama
    else if(o && wasSel && FIB_TOOLS[o.name] && !o.lock){
      const t=fibTextHit(o);
      if(t){ clearTimeout(addTextTimer);
        addTextTimer=setTimeout(()=>{ const c=chart.getOverlayById(o.id); if(c && selectedId===c.id) openFibLevelText(c,t); }, 220); }
    }
    return false; },
  // return true → cegah hapus default klinecharts; popup setting tetap via handler contextmenu DOM.
  // Objek yang MASIH digambar sengaja tak di-select: klik kanan di atasnya = batal (diurus handler
  // contextmenu), jadi ia tak boleh meninggalkan selectedId ke objek yang sebentar lagi dibuang.
  onRightClick:(e)=>{ if(e.overlay.id!==inProgressId) selectedId=e.overlay.id; return true; },
  onDoubleClick:(e)=>{ clearTimeout(addTextTimer); try{ const o=e.overlay, n=o&&o.name;   // batalkan editor inline → double-click = modal
    // TV: tab terakhir yang dipakai (js/draw-style-modal.js DM_TAB_KEY); dblclick tepat di undangan
    // "+ Add text" objek kosong → tab Text tanpa mengubah kunci tsb.
    const onInvite=ADDTEXT_CLICK.has(n) && !(o.extendData&&String(o.extendData).trim()) && overPlaceholder(o);
    if(DRAW_DEFAULT[n]!==undefined) openObjSettings(o, lastPtr.x, lastPtr.y, onInvite?'text':'auto'); }catch(_){} return false; },
  onSelected:(e)=>{ selectedId=e.overlay.id; posRerender(e.overlay); try{objTreeDirty(); msOnSelChange();}catch(_){} return false; },
  onDeselected:(e)=>{ if(selectedId===e.overlay.id) selectedId=null; posRerender(e.overlay); try{objTreeDirty(); msOnSelChange();}catch(_){} return false; },
  onMouseEnter:(e)=>{ hoverId=e.overlay.id; hoverName=e.overlay.name; try{ zApply(); }catch(_){} posRerender(e.overlay); return false; },   // zApply: hover klinecharts menaikkan zLevel ke MAX selamanya (js/draw-zorder.js)
  onMouseLeave:(e)=>{ if(hoverId===e.overlay.id){ hoverId=null; hoverName=null; posRerender(e.overlay); } return false; },
  onRemoved:(e)=>{ drawIds=drawIds.filter(x=>x!==e.overlay.id); if(selectedId===e.overlay.id) selectedId=null; if(hoverId===e.overlay.id) hoverId=null;
    try{ delete objHidden[e.overlay.id]; delete objName[e.overlay.id]; delete objTfVis[e.overlay.id]; delete objAnchor[e.overlay.id]; }catch(_){}   // js/draw-object-tree.js
    try{ msForget(e.overlay.id); }catch(_){}           // js/draw-multi-select.js
    try{ grpForget(e.overlay.id); }catch(_){}          // js/draw-groups.js
    // Objek dihapus di sesi ini → alertnya seketika, tanpa menunggu penyapuan saat muat berikutnya.
    // Gerbang suppressDrawSave WAJIB: clearDrawings() saat reload (js/load-chart.js) dan tiap
    // langkah undo/redo (js/draw-undo.js) juga lewat chart.removeOverlay → onRemoved ini, dgn
    // suppressDrawSave=true persis supaya churn programatik itu tak disalahartikan sbg hapus
    // pengguna. Tanpa gerbang ini, reload/undo/redo akan menghapus alert yg objeknya masih ada.
    if(!suppressDrawSave) try{ const d=objDid[e.overlay.id]; if(d) deleteAlertsForDid(d); }catch(_){}
    scheduleSaveDraws(); try{syncLockAllBtn();}catch(_){} return false; },
};}
// Instant-drop ala TradingView: shortcut H/V → garis langsung terpasang di posisi cursor
// tanpa klik. Titik diambil dari cursor terakhir (lastPtr); null bila cursor di LUAR chart
// (mis. shortcut ditekan saat pointer tak di atas chart) → fallback ke mode gambar biasa.
//
// Gerbang "di luar chart" WAJIB memakai ptrOverChart, bukan membandingkan lastPtr dgn rect
// (Temuan 4 E2E): lastPtr hanya di-update mousemove pada #chart, jadi ia TAK PERNAH berisi
// koordinat di luar chart dan cek rect di bawah tak akan pernah gugur — fallback yg ditulis di
// sini dulu jadi kode mati, dan Alt+H yg ditekan sambil kursor di watchlist/header tetap
// menjatuhkan garis di posisi terakhir di dalam chart, tanpa diminta & di tempat yg tak dilihat
// user. Cek rect tetap dipertahankan sebagai lapis kedua (mis. chart menyusut setelah pointer
// terakhir tercatat, sehingga koordinat lama jatuh di luar area plot yg baru).
const INSTANT_DROP={horizontalStraightLine:1, horizontalRayLine:1, verticalStraightLine:1, crossLine:1};   // ⌥H/⌥J/⌥V/⌥C: TV menaruh langsung di kursor
function instantDropPoint(name){
  if(!ptrOverChart) return null;
  const el=$('#chart'), r=el.getBoundingClientRect();
  const px=lastPtr.x-r.left, py=lastPtr.y-r.top;
  if(px<0||py<0||px>r.width||py>r.height) return null;
  const v=pxToValue(py); if(v==null) return null;
  // anchor X WAJIB ada utk kedua garis: walau x tak relevan visual utk horizontal,
  // serializeDraws melewati titik tanpa `vt` → tanpa anchor X garis tak ter-persist & tak
  // masuk history undo (sama spt garis yg digambar manual: klik memberi anchor dari posisi-x).
  // Bentuknya sendiri: js/util.js:anchorFromPx() — supaya jalur instant-drop (dropped=true,
  // onDrawEnd/subBar() tak pernah jalan) mendarat presisi juga, bukan snap ke pusat bar spt
  // sebelumnya.
  return anchorFromPx(name, px, v);
}
// rearm=true → dipanggil rearmDraw (keep drawing), bukan pengguna meng-arm tool: seleksi objek yang
// baru selesai dibiarkan.
function createDraw(name,btn,extra,instant,rearm){
  track('draw',{tool:name});
  // TV: meng-arm tool gambar baru MENGOSONGKAN seleksi lama (terverifikasi 2026-11-27). Tanpa ini
  // handle objek lama tetap tampil & Delete/Ctrl+C selama menggambar masih mengenai objek itu.
  // deselectOverlay() membersihkan state seleksi klinecharts juga (bukan cuma selectedId);
  // msClear() membuang seleksi ganda (js/draw-multi-select.js).
  if(!rearm){ try{ if(selectedId!=null) deselectOverlay(); msClear(); }catch(_){} }
  lastDrawTool={name,btn};             // siapa yang di-rearm bila keep drawing nyala
  // Buang gambar in-progress yang telantar sebelum memulai yang baru. Sebelum keep-drawing ini
  // jarang terjadi (arm tool A lalu B tanpa menggambar); dengan keep-drawing "tool selalu armed"
  // membuatnya jalur biasa — mis. Alt+H lalu Alt+H lagi.
  if(inProgressId) try{ cancelInProgressDraw(); }catch(_){}
  try{ disarmBrush(); }catch(_){}   // Brush/Highlighter armed tanpa inProgressId → tool baru menggantikannya
  try{ clearMeasure(); }catch(_){}   // gestur baru → hasil ukur sebelumnya tak relevan (js/measure.js)
  if(BRUSH_TOOLS[name]){ armBrush(name, btn); return; }   // goresan bebas: tanpa overlay in-progress (js/draw-brush.js)
  try{
    pendingClicks=[];
    if(drawsHidden){ drawsHidden=false; applyDrawsVisibility(); syncHideDrawBtn(); }   // mau gambar baru → tampilkan lagi
    const base={name};
    if(BUILTIN_LINE[name]) base.styles=klineLineStyles(dstyle({name}));   // garis h/v: default dotted + warna
    // magnet ON → mode 'strong_magnet' bawaan klinecharts: garis preview (rubber-band) LANGSUNG
    // nempel ke OHLC candle terdekat saat ditarik, bukan cuma titik yg sudah diklik. Presisi
    // sub-bar (timestamp M5) tetap disempurnakan oleh pendingClicks + refineMagnetPoints di onDrawEnd.
    if(magnetActive()) base.mode='strong_magnet';
    // instant-drop (H/V via shortcut): pre-fill 1 titik → overlay langsung jadi (tak masuk mode gambar)
    let dropped=false;
    if(instant && INSTANT_DROP[name]){ const pt=instantDropPoint(name); if(pt){ base.points=[pt]; dropped=true; } }
    const id=chart.createOverlay(Object.assign(base,delHooks(),extra||{}));
    if(id){ drawIds.push(id);
      // did didaftarkan DI SINI, bukan ditunda ke debounce simpan (js/draw-persist.js): jalur ini
      // melayani DUA dari empat cara objek lahir (finish-drawing non-instant & instant-drop H/V),
      // dan objek yang baru jadi bisa langsung dipilih/dipakai (mis. diikat ke alert) sebelum
      // 350ms debounce sempat jalan. didOf() tetap jadi jaring pengaman, bukan jalur utama.
      didOf(id);
      if(dropped){   // sudah jadi (bukan mode gambar): onDrawEnd TAK terpanggil → tangani manual
        inProgressId=null; disarmIcons();
        try{ applyXDateFlag(chart.getOverlayById(id)); }catch(_){}   // spt jalur restore
        selectedId=id; scheduleSaveDraws();                          // pilih + persist + catat history utk undo
        rearmDraw();                                                 // keep drawing: tool siap lagi (non-instant)
      } else { inProgressId=id; disarmIcons(); if(btn) btn.classList.add('armed');
        // sembunyikan buletan handle titik SELAMA menggambar (titik-bergerak di kursor + titik yg sudah
        // ditaruh) — dikembalikan di onDrawEnd. Kursor jadi bersih (crosshair saja) sesuai preferensi.
        try{ chart.overrideOverlay({id, styles:{point:HIDDEN_POINT}}); }catch(_){}
      }
    }
    else setStatus('Failed to activate '+name,true);
  }catch(e){ setStatus('Drawing error: '+e.message,true); }
}
function clearDrawings(){ drawIds.slice().forEach(id=>{ try{chart.removeOverlay(id);}catch(e){} }); drawIds=[]; selectedId=hoverId=null; }

