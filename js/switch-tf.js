// ===================== ganti TF (chart tetap 1) =====================
// Titik overlay di area future dibawa via dataIndex (relatif dataset TF saat ini). Saat ganti TF
// dataset berubah → simpan waktu wall-clock (virtual ts) sebelum pindah, lalu petakan ulang ke
// dataIndex TF baru supaya posisi future tetap di waktu yang sama.
function snapshotFuturePoints(){
  const snap=[];
  drawIds.forEach(id=>{ try{ const o=chart.getOverlayById(id); if(!o||!o.points) return;
    // Tool sub-bar lewat pemetaan SLOT (js/util.js slotTs) — titik di kiri candle B tetap di periode
    // B pada TF baru.
    const slot=subBar(o.name), snapT=!slot;   // BAR_ANCHOR
    // Pusat candle (indeks bulat) lewat WAKTU-BUKA bar (js/util.js barOpenTs): H1 10:00 → M5 10:00.
    // BAR_ANCHOR (garis vertikal/silang, posisi) selalu lewat jalur pusat candle: waktu M15 08:30 di area future H1 →
    // candle 08:00, bukan dataIndex pecahan di antara dua candle (tak bisa diklik/digeser).
    o.points.forEach((p,i)=>{ if(p&&p.timestamp==null&&p.dataIndex!=null){
      const bc=(slot&&isCenterIdx(p.dataIndex))||snapT;
      const vt=snapT?snapTimeOf(id,i,p):bc?centerTsOf(id,i,p.dataIndex):fidxToSlotTs(p.dataIndex); if(vt!=null) snap.push({id,i,vt,slot,bc}); } });
  }catch(e){} });
  return snap;
}
function reanchorFuturePoints(snap){
  if(!snap||!snap.length) return;
  const a=drawBars(); if(!a.length) return;
  const li=a.length-1, lt=a[li].timestamp, byId={};
  snap.forEach(s=>{ (byId[s.id]||(byId[s.id]=[])).push(s); });
  Object.keys(byId).forEach(id=>{ try{ const o=chart.getOverlayById(id); if(!o||!o.points) return;
    const pts=o.points.map(p=>Object.assign({},p));
    // vt → dataIndex: pusat candle (bc) lewat candle yang MEMUAT waktunya, sisanya pemetaan slot.
    // Keduanya GAP-AWARE (bisection ke bar nyata; area future = ekstrapolasi kalender).
    let moved=false;
    byId[id].forEach(s=>{ if(pts[s.i]){ const fi=s.bc?barOpenTsToIdx(s.vt):slotTsToFidx(s.vt);
      const ni=(fi!=null)?fi:(li+barStepsFrom(currentTF,lt,s.vt));
      if(pts[s.i].dataIndex!==ni || pts[s.i].timestamp!=null) moved=true;
      pts[s.i].dataIndex = ni; delete pts[s.i].timestamp;
      if(s.bc) rememberCenterTs(id, s.i, s.vt); } });   // M5 10:10 → H1 10:00 → M5 10:10 lagi
    if(moved) chart.overrideOverlay({id, points:pts});   // tiap bar baru (Replay Play) → hanya yang bergeser
  }catch(e){} });
}
// ---- cache TF lain basi di mode Live ----
// liveRefresh hanya menyegarkan TF AKTIF, jadi tfData TF lain membeku sejak terakhir dibuka. Pindah
// W → H1 dulu langsung menggambar cache H1 yang ketinggalan beberapa jam, lalu candle terbaru baru
// menyusul lewat jalur lambat: tunggu tick → pushFormingCandle melihat prevTs > bar terakhir →
// scheduleRollRefresh (jeda 800ms) → fetch → render. Terasa "delay beberapa detik" tiap ganti TF.
// Sekarang ekor yang hilang ditarik SEBELUM render pertama (satu request kecil, paralel dgn seed).
const tfFreshAt = {};   // `${inst}|${tf}` → Date.now() saat data TF itu terakhir tersambung ke tepi live
function markTfFresh(tf){ tfFreshAt[inst+'|'+tf]=Date.now(); }
// Mungkinkah ada bar TUTUP yang belum di-cache? Bar forming saat cache dimuat tutup di
// stepBarTs(last,2); lewat dari itu = ada kemungkinan bar baru. Kalau kita sudah mengecek SESUDAH
// batas itu (mis. akhir pekan: memang tak ada bar baru) anggap segar selama satu periode TF.
function tfCacheStale(tf, a){
  if(!a || !a.length) return false;
  const now=Date.now(), nextClose=stepBarTs(tf, a[a.length-1].timestamp, 2);
  if(now < nextClose) return false;
  const fa=tfFreshAt[inst+'|'+tf];
  return !(fa!=null && fa>=nextClose && now-fa < DUR[tf]);
}
// Tarik bar tutup setelah bar terakhir cache. true = sudah tersambung ke tepi live; false = celahnya
// lebih dari satu halaman (cache sangat tua) → pemanggil memuat ulang penuh.
async function topUpTail(tf){
  const arr=tfData[tf], sym=inst; if(!arr || !arr.length) return true;
  const from=new Date(arr[arr.length-1].timestamp+1000).toISOString();
  const more=await fetchCandles(tf,{count:FWD_CHUNK,from});
  if(sym!==inst || tfData[tf]!==arr) return true;            // instrumen/data keburu diganti
  const last=arr[arr.length-1].timestamp, fresh=more.filter(c=>c.timestamp>last);
  if(fresh.length) arr.push(...fresh);                       // di tempat: identitas array dipertahankan
  if(more.length >= FWD_CHUNK) return false;
  markTfFresh(tf); return true;
}
async function switchTF(tf){
  track('timeframe',{tf});
  try{ clearMeasure(); }catch(_){}   // titik ukur ber-anchor indeks TF lama → tak bermakna di TF baru
  if(T==null){ currentTF=tf; localStorage.setItem('br_tf',tf); highlightTF(); setStatus('Load first.'); return; }
  // (re)fetch bila belum ada ATAU cache tak mencakup kursor T: T sebelum bar pertama →
  // revealed() kosong (chart blank); T melewati bar terakhir → cache basi, bar depan hilang.
  const dur=DUR[tf], a=tfData[tf];
  // cache mentok di tepi live → wilayah setelah bar complete terakhir = bar forming
  // (memang tak pernah ter-cache karna filter c.complete), bukan data hilang → jangan refetch.
  // Tanpa ini, cursor M15 (halus) selalu "melewati" batas TF kasar (D/W/MN) → refetch sia-sia tiap switch.
  // Batas bar lewat cursorAtNewest/barEndAt; `dur` tinggal dipakai sebagai TOLERANSI slack "dekat
  // tepi live". Untuk MN, DUR salah s/d 58 jam — cukup untuk memicu refetch sia-sia tiap ganti TF
  // atau, sebaliknya, melewatkan refetch yang memang perlu.
  const lastEnd = (a && a.length) ? cursorAtNewest(tf, a) : null;
  const atLiveEdge = lastEnd != null && (lastEnd > Date.now() - dur);
  const needFetch = !a || !a.length
      || T < barEndAt(tf, 0, a)
      || (T > lastEnd && !atLiveEdge);
  const liveMode = live && !replayMode;
  const gen = switchTF._gen = (switchTF._gen||0)+1;
  // Live: T akan disetel ke bar terbaru TF baru, jadi pembanding dgn T warisan TF lama tak relevan —
  // yang penting cuma "ada cache?" lalu "ekornya basi?" (ditambal murah, bukan muat ulang 5000 bar).
  let loadTok=null, full = liveMode ? (!a || !a.length) : needFetch;
  // Seed bar forming TF baru dimulai SEKARANG (paralel dgn fetch candle), bukan sesudah render.
  // TIDAK di-await: switch dari cache segar tetap instan; begitu seed tiba, bar berjalan digambar.
  if(liveMode) fetchFormingSeed(tf).then(sd=>{
    if(!sd || gen!==switchTF._gen || currentTF!==tf || !live) return;
    formingSeed=sd;              // poll 5 dtk TF lama yg mendarat belakangan bisa menimpanya → pasang lagi
    pushFormingCandle();
  }).catch(()=>{});
  if(!full && liveMode && tfCacheStale(tf, a)){
    try{ full = !(await topUpTail(tf)); }catch(e){}           // gagal → tetap pakai cache; jalur roll lama yg menyusul
  }
  if(full){
    loadTok=chartLoad.show(inst);                // overlay lunar — hanya bila benar-benar menarik data (switch dari cache tetap instan)
    setStatus('Fetching '+tf+' …');
    // Live: kursor akan diset ke bar terbaru → muat dari tepi live, bukan to=T warisan TF lama
    // (dari W, T = tutup minggu lalu → data H1 yang dimuat berhenti di minggu lalu).
    const opt = liveMode ? {count:5000} : {count:5000,to:new Date(T).toISOString()};
    try{ tfData[tf]=await fetchCandles(tf,opt); if(liveMode) markTfFresh(tf); }
    catch(e){ chartLoad.hide(loadTok); setStatus('Failed TF '+tf+': '+e.message,true); return; }
  }
  // Bar parsial Replay disiapkan SEBELUM apa pun ditukar. Dulu di-await di antara snapshot titik gambar
  // dan pemetaan ulangnya: selama fetch itu currentTF sudah TF baru tapi titik masih berindeks TF lama,
  // jadi ganti TF cepat (H1 → M15 → M5) atau autosave di sela itu menggeser gambar secara permanen.
  let partial=null; const sym=inst;
  if(replayMode){ try{ partial=await buildReplayPartial(tf); }catch(e){} }
  if(sym!==inst){ if(loadTok!=null) chartLoad.hide(loadTok); return; }   // pair keburu diganti → data TF ini milik pair lama
  // TF diganti lagi selama menunggu fetch → panggilan yang lebih baru yang menggambar.
  if(gen!==switchTF._gen){ if(loadTok!=null) chartLoad.hide(loadTok); return; }
  // Dari sini sampai reanchorFuturePoints TIDAK boleh ada await.
  const futSnap=snapshotFuturePoints();         // rekam waktu wall-clock titik future (TF lama)
  drawTailHold=true;                            // titik masih berindeks TF lama s/d reanchor di bawah
  try{
  // Live: kursor ikut bar terbaru TF BARU. T warisan TF lama bisa tertinggal (H1→M15: s/d 1 jam)
  // atau jatuh SEBELUM tutup bar TF kasar (M15→W saat weekend: Jumat 17:00 NY < tutup W 18:00 NY)
  // → bar terakhir tak tampil. Replay tidak disentuh: di sana T adalah posisi putar user.
  if(live && !replayMode && tfData[tf] && tfData[tf].length) T=cursorAtNewest(tf, tfData[tf]);
  currentTF=tf; localStorage.setItem('br_tf',tf); highlightTF();
  const prevForming=formingBar;                  // bar berjalan TF lama: sumber wick seed rakitan di bawah
  clearFormingBar();                             // candle berjalan TF lama tak berlaku
  // Seed TF baru: yang barusan tiba dipertahankan; kalau belum, pakai seed tersimpan TF itu (periode
  // masih sama) supaya wick bar berjalan langsung tampil — tak menunggu request count=2 (js/live-refresh.js).
  if(!(formingSeed && formingSeed.tf===tf && formingSeed.inst===inst)) formingSeed=liveMode ? cachedFormingSeed(tf) : null;
  replayPartial=(replayMode && partial) ? {tf,candle:partial} : null;
  lastLen=-1; render(true);
  // TF yang belum pernah punya seed (pertama kali dibuka): rakit dari data TF lain di memori.
  if(liveMode && !formingSeed){ try{ formingSeed=synthFormingSeed(tf, [prevForming]); }catch(_){} }
  if(liveMode) pushFormingCandle();              // bar berjalan langsung tampil, tak menunggu tick berikutnya
  if(loadTok!=null) chartLoad.hide(loadTok);     // candle TF baru sudah tergambar → baru tutup overlay
  }finally{ drawTailHold=false; }
  reanchorFuturePoints(futSnap);                 // petakan ulang ke dataIndex TF baru
  drawIds.forEach(id=>{ try{ parkOutOfRangeTs(id); }catch(_){} });   // titik timestamp di luar 5000 bar TF ini
  try{ applyDrawsVisibility(); objTreeDirty(); }catch(_){}           // Visibility on intervals (js/draw-object-tree.js)
  try{ applyIndsVisibility(); }catch(_){}                            // … juga per indikator (tab Visibility, js/indicators.js)
  try{ anchorSyncAll(); }catch(_){}                                  // Text ber-anchor tetap di posisi layar
}

