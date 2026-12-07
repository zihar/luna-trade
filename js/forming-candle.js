// ===================== forming candle (live, gerak tiap tick) =====================
function liveMid(){ const t=liveTicks[inst]; return (t && isFinite(t.bid) && isFinite(t.ask))?(t.bid+t.ask)/2:null; }
// fetch candle complete yg baru tutup, agar periode forming berikutnya bisa mulai (debounce).
function scheduleRollRefresh(){
  if(rollRefreshPending || !live) return;
  rollRefreshPending=true;
  setTimeout(async()=>{ rollRefreshPending=false; if(live){ try{ await liveRefresh(); }catch(e){} } }, 800);
}
// Update/append candle berjalan dari harga stream. Hanya saat Live & pasar buka.
// Periode forming = tepat setelah candle complete terakhir (grid = DUR). Begitu periode
// lewat, biarkan liveRefresh menarik candle complete (OHLC otoritatif) lalu mulai periode baru.
function pushFormingCandle(){
  if(!live) return;
  const last=currentCandle(); if(!last) return;   // candle terakhir yg DITAMPILKAN (sinkron dgn render → anti-gap)
  const closed=marketClosed();
  const now=Date.now();
  // Timestamp periode berjalan: utamakan candle incomplete OANDA (formingSeed) — OTORITATIF
  // utk boundary non-grid (D/W/H4 align 18:00 NY + gap akhir pekan). Grid tetap
  // last.timestamp+dur cuma benar utk TF ≤ H1 (kontinu tiap jam) → dipakai sbg fallback.
  // Seed diterima bila lebih baru dari candle complete terakhir (bukan lagi cocok-persis
  // dgn grid, yg dulu bikin seed benar terbuang saat openTs grid meleset).
  const seed = (formingSeed && formingSeed.tf===currentTF && formingSeed.inst===inst && formingSeed.candle
                && formingSeed.candle.timestamp>last.timestamp
                // seed rakitan (synthFormingSeed) tak punya prevTs server → tak boleh dipakai lewat periodenya
                && !(formingSeed.synthetic && now>=stepBarTs(currentTF, formingSeed.candle.timestamp, 1)))
               ? formingSeed.candle : null;
  // Pasar tutup (akhir pekan/libur): tak ada tick, jadi bar berjalan HANYA boleh berasal dari seed
  // OANDA apa adanya — mis. bar MN bulan ini / W minggu ini yang belum `complete`. Jalur grid
  // (sintesis last+DUR dari tick) dilarang: ia akan mengarang bar Sabtu dari harga beku Jumat.
  // Dulu seluruh fungsi keluar saat pasar tutup → bar MN/W berjalan hilang tiap akhir pekan.
  if(closed && !seed) return;
  const mid = closed ? seed.close : liveMid(); if(mid==null) return;
  // open = close candle sebelumnya di KEDUA jalur (grid & seed) — candle menyambung, lihat
  // js/bar-gapless.js. Dari seed hanya high/low (ekstrem yg sudah terjadi) yang dipakai.
  const openTs = seed ? seed.timestamp : stepBarTs(currentTF, last.timestamp, 1);
  if(now<openTs) return;                            // periode forming belum mulai
  // Periode forming sudah lewat sepenuhnya = data ketinggalan (mis. sesudah exit Bar Replay:
  // last=candle basi, harga live sudah jauh). JANGAN sintesis forming di openTs lama — open=last.close
  // (basi) → close=mid (kini) akan jadi SATU bar raksasa. Jadwalkan roll (tarik candle complete)
  // lalu keluar; forming digambar normal setelah data catch-up. Hanya jalur grid: dgn seed
  // otoritatif, openTs pasti = periode kini (risiko bar-raksasa tak ada).
  if(!seed && now>=stepBarTs(currentTF, openTs, 1)){ scheduleRollRefresh(); return; }
  // Jalur seed: server punya candle TUTUP yang belum kita muat (mis. sesudah tab lama idle —
  // timer di-throttle/freeze → tfData ketinggalan, sementara seed sudah di periode kini).
  // Menggambar forming di openTs itu MELOMPATI periode di antaranya, dan klinecharts
  // MEMBUANG candle tutup yang menyusul (timestamp < bar terakhir di chart, tanpa error) →
  // gap permanen. Jadi tarik candle tutup dulu; forming digambar setelah data catch-up.
  // Cek pakai prevTs (bukan openTs>last+dur) supaya boundary sah tetap lolos: H4/D align
  // 18:00 NY & gap akhir pekan memang membuat openTs > last+dur tanpa ada bar yang terlewat.
  if(seed && formingSeed.prevTs!=null && formingSeed.prevTs>last.timestamp){ scheduleRollRefresh(); return; }
  const fresh = !formingBar || formingBar.timestamp!==openTs;
  if(fresh){
    const o = last.close;
    const hi = seed ? Math.max(seed.high, o) : o;
    const lo = seed ? Math.min(seed.low,  o) : o;
    formingBar={timestamp:openTs, open:o, high:Math.max(hi,mid), low:Math.min(lo,mid), close:mid, volume:seed?seed.volume:0};
  } else {
    formingBar.close=mid;
    // gabungkan ekstrem OANDA (otoritatif) + tick live — high/low monotonik dlm periode
    const hi = seed ? Math.max(seed.high, formingBar.high) : formingBar.high;
    const lo = seed ? Math.min(seed.low,  formingBar.low)  : formingBar.low;
    formingBar.high = Math.max(hi, mid);
    formingBar.low  = Math.min(lo, mid);
  }
  if(fresh) remapDrawTail(()=>{ try{ chart.updateData(formingBar); }catch(e){} });
  else{ try{ chart.updateData(formingBar); }catch(e){} }
}
function clearFormingBar(){ formingBar=null; }
// Data chart berubah (bar berjalan muncul/hilang, bar tutup baru masuk, Replay maju/mundur) →
// indeks di kanan bar terakhir berganti arti: dulu ekstrapolasi linear (weekend ikut dihitung),
// kini bar nyata. Titik gambar ber-dataIndex dipetakan ulang lewat WAKTU-nya (js/util.js drawBars)
// supaya tetap di candle yang memuatnya. Snapshot membaca data chart SEBELUM `fn` (drawBarsAt).
// Tanpa ini: titik future Senin 05:00 (H1, digambar Jumat) jadi Rabu 05:00 begitu bar Senin masuk,
// dan saat Replay mundur penyimpanan menulis waktu ekstrapolasi (Sabtu) ke server (audit 2026-12-07).
// Ditahan selama switchTF: di sana titik masih berindeks TF lama sampai reanchorFuturePoints-nya sendiri.
let drawTailHold=false;
function remapDrawTail(fn){
  if(drawTailHold || typeof drawIds==='undefined' || !drawIds.length){ fn(); return; }
  let snap=null;
  try{ drawBarsAt=chart.getDataList(); snap=snapshotFuturePoints(); }catch(_){}
  finally{ drawBarsAt=null; }
  fn();
  // Daftar bar dihitung SEKALI (revealed() = salinan s/d 5000 bar) — bukan per titik; Replay Play memanggil ini tiap bar.
  if(!snap || !snap.length) return;
  try{ drawBarsAt=drawBars(); reanchorFuturePoints(snap); }catch(_){}
  finally{ drawBarsAt=null; }
}
// Seed RAKITAN utk TF yang belum punya seed sama sekali (pertama kali dibuka sejak halaman dimuat):
// high/low periode berjalan disusun dari data yang sudah ada di memori — candle TF lain yang open-nya
// jatuh di periode ini (tfData & seed tersimpan), plus `extra` (bar berjalan TF lama). Tanpa ini bar
// berjalan tampil tanpa wick sampai request count=2 tiba (beberapa detik).
// Sah sebagai BATAS BAWAH ekstrem: bar apa pun yang open-nya ≥ awal periode & datanya ≤ sekarang
// (< akhir periode) seluruhnya berada di dalam periode ini — tak bergantung TF sumbernya selaras.
// Seed OANDA yang tiba kemudian menggantikannya; high/low bar berjalan monotonik jadi tak menyusut.
function synthFormingSeed(tf, extra){
  if(marketClosed()) return null;                 // tanpa tick: bar berjalan hanya boleh dari seed OANDA
  const a=revealed(tf), last=a.length ? a[a.length-1] : null; if(!last) return null;
  const now=Date.now(), openTs=stepBarTs(tf, last.timestamp, 1), end=stepBarTs(tf, openTs, 1);
  // Periode grid harus benar-benar periode kini. Tidak (data ketinggalan, gap akhir pekan, boundary
  // non-grid D/H4 sesudah weekend) → jangan merakit; jalur lama (roll / tunggu seed) yang menangani.
  if(now<openTs || now>=end) return null;
  let hi=-Infinity, lo=Infinity, close=null, closeTs=-Infinity;
  const take=c=>{
    if(!c || !(c.timestamp>=openTs && c.timestamp<end) || !isFinite(c.high) || !isFinite(c.low)) return;
    hi=Math.max(hi,c.high); lo=Math.min(lo,c.low);
    if(c.timestamp>=closeTs){ closeTs=c.timestamp; close=c.close; }
  };
  for(const y in tfData){
    if(y===tf) continue;
    const b=tfData[y]; if(!b) continue;
    for(let i=b.length-1; i>=0 && b[i].timestamp>=openTs; i--) take(b[i]);
    const s=cachedFormingSeed(y); if(s) take(s.candle);
  }
  (extra||[]).forEach(take);
  if(!(hi>=lo)) return null;                      // tak ada sumber di periode ini
  return {tf, inst, prevTs:null, synthetic:true,
    candle:{timestamp:openTs, open:last.close, high:hi, low:lo, close, volume:0}};
}

function initPriceTimer(){
  chartWmEl=document.createElement('div');
  chartWmEl.className='chart-wm'; chartWmEl.id='chartWm';
  chartWmEl.innerHTML='<svg class="wm-glyph" viewBox="0 0 24 24" aria-hidden="true"><mask id="lunaCutWm"><rect width="24" height="24" fill="#fff"/><circle cx="15.6" cy="9.4" r="8.4" fill="#000"/></mask><circle cx="11.6" cy="12" r="8.4" fill="currentColor" mask="url(#lunaCutWm)"/></svg><span class="wm-t"></span>';
  $('#chart').appendChild(chartWmEl);
  updateChartWM();
  priceTimerEl=document.createElement('div');
  priceTimerEl.className='price-timer'; priceTimerEl.id='priceTimer';
  $('#chart').appendChild(priceTimerEl);
  axisTimeEl=document.createElement('div');
  axisTimeEl.className='axis-time'; axisTimeEl.id='axisTime';
  $('#chart').appendChild(axisTimeEl);
  $('#chart').addEventListener('mousemove', updateAxisTime);
  $('#chart').addEventListener('mouseleave', ()=>{ if(axisTimeEl) axisTimeEl.style.display='none'; });
  setInterval(updatePriceTimer, 1000);                       // detak tiap detik
  setInterval(streamWatchdog, WATCHDOG_MS);                  // auto-recover live-stream saat idle lama / mati diam
  try{ chart.subscribeAction('onScroll', updatePriceTimer); }catch(e){}
  try{ chart.subscribeAction('onZoom',   updatePriceTimer); }catch(e){}
  // News: fetch data saat chart ready + poll 60s (marker tampil walau panel tertutup).
  try{ refreshNewsData(); }catch(e){}
  clearInterval(_newsTimer); _newsTimer=setInterval(()=>{ try{ refreshNewsData(); }catch(e){} }, 60000);
  // Scheduler notif high-impact: cek reminder (T-5mnt) tiap 30s meski panel tertutup (data dari newsState).
  clearInterval(_newsNotifyTimer); _newsNotifyTimer=setInterval(()=>{ try{ checkNewsNotify(); }catch(e){} }, 30000);
  // Reposisi marker saat pan/zoom (reposition & popup didefinisikan di Task 3/4; try/catch aman bila belum ada).
  try{ chart.subscribeAction('onScroll', ()=>{ try{ repositionNewsMarkers(); }catch(e){} }); }catch(e){}
  try{ chart.subscribeAction('onZoom',   ()=>{ try{ repositionNewsMarkers(); }catch(e){} }); }catch(e){}
  updatePriceTimer();
}

// Muatan awal + refresh alert kini lewat alertPoll() (server source of truth); loadAlerts lama dibuang (dead).
// saveAlerts dihapus — server jadi source of truth untuk data alert.
// custom overlay: garis alert (horizontal) + badge ✕ kecil di ujung kanan utk hapus
//
// Geometri badge = SATU fungsi, dipakai gambar (createPointFigures) DAN hit-area (onClick). Dulu
// keduanya menghitung sendiri dari basis berbeda — gambar dari lebar pane candle, klik dari lebar
// #chart yang ikut memuat sumbu harga — sehingga area kliknya jatuh di kanan badge dan ✕ terlihat
// tapi mati (PR #281). Lebar pane di jalur klik diambil dari plotRightEdge (js/price-scale.js), yang
// sama dengan `bounding.width` yang diterima createPointFigures.
const ALERT_BADGE_INSET=16, ALERT_BADGE_HALF=8, ALERT_BADGE_HIT_PAD=10;
function alertBadgeX(paneW){ return paneW-ALERT_BADGE_INSET; }   // pusat-x badge, relatif pane
klinecharts.registerOverlay({
  name:'alertLine', totalStep:1, needDefaultPointFigure:false, lock:true,
  createPointFigures:({coordinates,bounding})=>{
    const c=coordinates&&coordinates[0]; if(!c||c.y==null) return [];
    const y=c.y, W=(bounding&&bounding.width)?bounding.width:600, bx=alertBadgeX(W), h=ALERT_BADGE_HALF;
    return [
      {type:'line',attrs:{coordinates:[{x:0,y},{x:W,y}]},styles:{color:'#a855f7',style:'dashed',size:1,dashedValue:[6,5]}},
      {type:'rect',attrs:{x:bx-h,y:y-h,width:2*h,height:2*h},styles:{style:'fill',color:'#a855f7',borderColor:'transparent'}},
      {type:'text',attrs:{x:bx,y:y,text:'✕',align:'center',baseline:'middle'},styles:{color:'#fff',size:11}},
    ];
  },
  // klik di area badge (± ALERT_BADGE_HIT_PAD di sekitarnya) → hapus alert ybs
  onClick:(e)=>{ try{
    const idx=alerts.findIndex(a=>a.oid===e.overlay.id); if(idx<0) return false;
    const rect=$('#chart').getBoundingClientRect();
    const dx=Math.abs(lastPtr.x-rect.left-alertBadgeX(plotRightEdge(chart, rect)));
    if(dx<=ALERT_BADGE_HALF+ALERT_BADGE_HIT_PAD) removeAlert(idx);
  }catch(_){ } return false; },
});
function drawAlertLines(){
  alerts.forEach(a=>{ if(a.oid){ try{chart.removeOverlay(a.oid);}catch(e){} a.oid=null; } });
  alerts.filter(a=>a.sym===inst && !a.drawId && !a.ind).forEach(a=>{   // alert garis: objeknya SUDAH jadi garisnya
    try{ a.oid=chart.createOverlay({name:'alertLine', points:[{value:a.price}], lock:true}); }catch(e){}
  });
  // alert indikator: garis ambang di pane indikatornya (js/ind-alert.js)
  alerts.filter(a=>a.ind && !a.triggeredAt).forEach(a=>{ const pid=indAlertPane(a); if(!pid) return;
    try{ a.oid=chart.createOverlay({name:'alertLine', points:[{value:a.value}], lock:true}, pid); }catch(e){}
  });
}
// Judul satu baris alert. Alert biasa tetap "Crossing <harga>"; alert garis menyebut kondisi dan
// asal objeknya — tanpa ini tiga kondisi baru tak terbedakan di satu-satunya tempat pengguna
// melihat alertnya. Kedua peta (kondisi & judul objek) hidup di SATU tempat masing-masing:
// COND_LABEL & drawAlertLabel() di js/draw-alert.js. Peta judul yang dulu ditulis ulang di sini
// bahkan sudah berselisih isinya dgn OBJ_TITLE ("Line" vs "Extended Line").
function alertTitle(a){
  const cond=COND_LABEL[a.cond||'cross']||COND_LABEL.cross;
  if(a.ind) return `${dispSym(a.sym)} · ${indAlertText(a)} · ${a.gran}`;
  if(!a.drawId) return `${dispSym(a.sym)} ${cond} ${a.price}`;
  return `${dispSym(a.sym)} · ${drawAlertLabel(a.drawId)} · ${cond}`;
}
function renderAlertList(){
  const el=$('#alertList'); if(!el) return;
  el.innerHTML = alerts.length
    ? alerts.map((a,i)=>`<div class="al-item"><div class="al-main">${alertTitle(a)}</div>`
        +`<div class="al-sub">${dispSym(a.sym)} · <span class="al-st${a.triggeredAt?' trig':''}">${a.triggeredAt?'Triggered':'Active'}</span>${alertRepeats(a)?' · '+alertTrigText(a):''}</div>`
        +`<button class="al-x" data-i="${i}" title="Delete">✕</button></div>`).join('')
    : '<div class="al-empty">No alerts yet. Click + to add.</div>';
  el.querySelectorAll('.al-x').forEach(b=>b.onclick=()=>removeAlert(+b.dataset.i));
}
async function createServerAlert(price, trig='once'){
  askAlertNotifPerm();   // semua jalur pembuatan alert lewat sini (dialog, klik-kanan) — dulu cuma klik-kanan yg bertanya
  const p=+(+price).toFixed(priceDecimals()); if(!p||p<=0) return null;
  try{
    const r=await fetch('/api/alerts',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({instrument:inst, price:p, trig})});
    if(!r.ok) return null;
    const a=await r.json();
    alerts.push({id:a.id, sym:a.instrument, price:a.price, triggeredAt:null, oid:null, trig:a.trig});
    track('alert',{inst}); renderAlertList(); drawAlertLines(); return a;
  }catch(e){ return null; }
}
// dialog "Create alert on <INST>" — dipicu tombol + panel Alerts
function openAlertDialog(){
  $('#amInst').textContent=dispSym(inst);
  const m=liveMid?liveMid():null, cur=currentCandle();
  $('#amPrice').value=(m!=null?m:(cur?cur.close:'')) || '';
  $('#amTrig').value='once';
  $('#alertModal').classList.add('show'); setTimeout(()=>$('#amPrice').focus(),0);
}
function closeAlertDialog(){ $('#alertModal').classList.remove('show'); }
async function removeAlert(i){
  const a=alerts[i]; if(!a) return;
  try{ await fetch('/api/alerts/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:a.id})}); }catch(e){}
  if(a.oid!=null){ try{chart.removeOverlay(a.oid);}catch(e){} }
  // cari ulang by id (bukan index yg ditangkap sebelum await) — alertPoll bisa menulis ulang `alerts` selama menunggu
  const idx=alerts.findIndex(x=>x.id===a.id); if(idx>=0) alerts.splice(idx,1);
  renderAlertList(); drawAlertLines();
}
// buat alert di harga tertentu (dipakai klik-kanan chart)
function createAlertAt(price){
  if(price==null||isNaN(price)) return;
  createServerAlert(price).then(a=>{ if(a) toast('Alert set @ '+fmt(a.price),'success'); });
}
// alert berbunyi saat candle simbol aktif menembus level — REPLAY ONLY (live ditangani server monitor)
let replayFiredAlerts = new Set();   // alert yg sudah bunyi di run replay ini (dedup, non-destruktif)
// alert sekali = satu kali per run; alert berulang = satu kali per candle
function replayAlertKey(a, c){ return alertRepeats(a) ? a.id+':'+c.timestamp : a.id; }
function checkAlerts(c){
  if(!replayMode) return;            // LIVE ditangani server monitor → cegah dobel
  const fired=alerts.filter(a=>a.sym===inst && !a.ind && c.low<=a.price && a.price<=c.high && !replayFiredAlerts.has(replayAlertKey(a,c)));
  if(!fired.length) return;
  fired.forEach(a=>{
    replayFiredAlerts.add(replayAlertKey(a,c));     // JANGAN hapus alert server (simulasi)
    notifyAlertFired(dispSym(a.sym)+' touched '+a.price, {title:'Alert (replay)'});
  });
}
// Pesan notifikasi untuk satu baris alert dari server.
function alertFiredMsg(a){
  // Peta kondisi yang sama (COND_LABEL, js/draw-alert.js) — di kalimat ini bentuknya huruf
  // kecil, jadi diturunkan dari peta itu alih-alih ditulis ulang jadi salinan ketiga.
  //
  // Kondisi zona sudah memuat kata "zone" ("Entering zone"), jadi ia TAK boleh diakhiri
  // "your line" — kalimatnya akan jadi "entering zone your line". Objeknya pun bukan garis.
  const zonaCond = a.cond==='enter' || a.cond==='exit';
  const condTxt = (COND_LABEL[a.cond||'cross']||COND_LABEL.cross).toLowerCase();
  // Long/Short (TV): "<objek>: price hits <level> at <harga>. Qty: <n>. PnL: <p&l>".
  return a.ind ? indAlertMsg({ind:a.ind, cond:a.cond, value:a.value, sym:a.instrument, gran:a.gran})
            : POS_LEVEL_NAME[a.cond] ? `${dispSym(a.instrument)} — ${drawAlertLabel(a.drawId)}: price hits ${POS_LEVEL_NAME[a.cond]} at ${fmtPx(a.p1)}${posAlertTail(a.drawId, a.cond)}`
            : a.drawId ? `${dispSym(a.instrument)} — ${condTxt}${zonaCond?'':' your line'}`
                       : dispSym(a.instrument)+' crossed '+a.price;
}
// Alert berulang tak dihapus sesudah menyala, jadi "sudah ditampilkan" dicatat per waktu menyala. Di
// localStorage supaya reload (atau tab kedua) tak mengulang notifikasi yang sama.
let firedSeen={};
function notifyRepeats(rows){
  try{ firedSeen=JSON.parse(localStorage.getItem('br_alertFired'))||{}; }catch(e){}
  const next={};
  const fresh=rows.filter(a=>{
    if(!alertRepeats(a) || !a.firedAt) return false;
    next[a.id]=a.firedAt; return a.firedAt>(firedSeen[a.id]||0);
  });
  firedSeen=next;
  try{ localStorage.setItem('br_alertFired', JSON.stringify(next)); }catch(e){}
  fresh.forEach(a=>notifyAlertFired(alertFiredMsg(a)));
}
// poll ~2s: surface alert yg ditrigger server (LIVE) → toast + Web Notification, lalu ack (hapus). Alert berulang: notifyRepeats.
let alertPollTimer=null;
const shownTriggered=new Set();     // id alert triggered yg sudah ditampilkan (anti-dobel)
async function alertPoll(){
  try{
    const r=await fetch('/api/alerts'); if(!r.ok) return;
    const rows=await r.json();
    // sinkron list dasar (untuk panel) — pertahankan oid overlay bila id sama
    const byId={}; alerts.forEach(a=>byId[a.id]=a);
    // t1/p1/t2/p2 IKUT dibawa (bukan cuma diabaikan): syncAlertAnchors (js/draw-alert.js) membanding-
    // kan anchor CACHE di sini dgn anchor LIVE objeknya utk memutuskan perlu POST atau tidak. Kalau
    // field ini dijatuhkan di sini, cache-nya jadi undefined tiap ~2dtk (interval poll ini) dan
    // perbandingan itu SELALU dianggap "berubah" → tiap saveDraws() (termasuk yg dipicu gambar LAIN
    // yg tak ada hubungannya) mem-POST ulang anchor tiap alert garis di instrumen ini, sia-sia.
    const next=(rows||[]).map(a=>({id:a.id, sym:a.instrument, price:a.price, triggeredAt:a.triggeredAt,
      oid:(byId[a.id]&&byId[a.id].oid)||null, cond:a.cond||'cross', drawId:a.drawId||'',
      t1:a.t1, p1:a.p1, t2:a.t2, p2:a.p2, pOff:a.pOff||0, ind:a.ind||null, gran:a.gran||'', value:a.value, trig:a.trig||'once'}));
    notifyRepeats(rows||[]);
    // deteksi triggered baru → toast + Notification + ack (hapus)
    for(const a of rows){
      if(a.triggeredAt!=null && !shownTriggered.has(a.id)){
        shownTriggered.add(a.id);
        notifyAlertFired(alertFiredMsg(a));   // bunyi + kartu yg bertahan (js/alert-notify.js) — toast 3,8 dtk dulu mudah terlewat
        try{ await fetch('/api/alerts/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:a.id})}); }catch(e){}
      }
    }
    // hapus overlay milik alert triggered yg di-ack DULU (kalau tidak, garis nyangkut permanen —
    // drawAlertLines hanya membersihkan overlay untuk entry yg masih di `alerts`).
    next.forEach(a=>{ if(a.triggeredAt!=null && shownTriggered.has(a.id) && a.oid!=null){ try{chart.removeOverlay(a.oid);}catch(e){} } });
    // buang yg sudah di-ack dari list yg akan dirender
    alerts=next.filter(a=>!(a.triggeredAt!=null && shownTriggered.has(a.id)));
    renderAlertList(); drawAlertLines();
  }catch(e){}
}
function startAlertPoll(){ if(alertPollTimer) return; alertPoll(); alertPollTimer=setInterval(alertPoll, 2000); }
function stopAlertPoll(){ clearInterval(alertPollTimer); alertPollTimer=null; }
$('#alertAddBtn').onclick=openAlertDialog;
// rail kanan: buka/tutup panel Alerts (slide-in). Persist supaya tetap saat reload.
function setAlertsPane(open){
  if(open){ try{ setObjTreePane(false); }catch(_){} try{ setDataWinPane(false); }catch(_){} }   // slot kanan yang sama dgn Object Tree & Data Window
  $('#alertsPane').classList.toggle('open', open);
  $('#railAlerts').classList.toggle('on', open);
  $('#railAlerts').setAttribute('aria-pressed', open?'true':'false');
  try{ localStorage.setItem('br_alertsPane', open?'1':'0'); }catch(e){}
}
function toggleAlertsPane(){ setAlertsPane(!$('#alertsPane').classList.contains('open')); }
$('#railAlerts').onclick=toggleAlertsPane;
$('#alertsClose').onclick=()=>setAlertsPane(false);   // tombol ✕ di header panel
try{ if(localStorage.getItem('br_alertsPane')==='1') setAlertsPane(true); }catch(e){}
$('#amClose').onclick=closeAlertDialog; $('#amCancel').onclick=closeAlertDialog;
$('#amCreate').onclick=async()=>{ const p=+$('#amPrice').value; if(!(p>0)){ setStatus('Enter a valid price.',true); return; }
  const a=await createServerAlert(p, $('#amTrig').value);
  if(a){ closeAlertDialog(); toast('Alert created @ '+fmt(a.price),'success'); }
  else { setStatus('Could not create alert. Try again.',true); } };
$('#alertModal').addEventListener('mousedown',e=>{ if(e.target===$('#alertModal')) closeAlertDialog(); });
$('#amPrice').addEventListener('keydown',e=>{ if(e.key==='Enter') $('#amCreate').click(); else if(e.key==='Escape') closeAlertDialog(); });
