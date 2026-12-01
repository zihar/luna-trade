// ===================== load awal =====================
$('#instrument').value = localStorage.getItem('br_inst')||'EUR_USD';
// Sinkron `inst` ke instrumen tersimpan SEKARANG (bukan nanti di loadInit yg await font ~700ms):
// refreshNewsData boot (initPriceTimer) berjalan sebelum loadInit set inst → tanpa ini fetch
// calendar boot memakai default 'EUR_USD' lalu di-drop stale-guard saat inst berubah → marker
// news baru muncul di poll 60s / saat buka panel. Set awal = fetch boot pakai instrumen benar.
inst = $('#instrument').value;
$('#date').value = new Date().toISOString().slice(0,10);   // default: hari ini
// tampilan tanggal ala "Senin, 13 May 2026" (hari Indonesia, bulan Inggris)
function fmtBacktestDate(v){
  if(!v) return 'Pick a date';
  const d=new Date(v+'T00:00:00');
  const hari=new Intl.DateTimeFormat('id-ID',{weekday:'long'}).format(d);
  const bulan=new Intl.DateTimeFormat('en-US',{month:'short'}).format(d);
  return `${hari}, ${d.getDate()} ${bulan} ${d.getFullYear()}`;
}
function syncDateDisplay(){ $('#dateDisplay').textContent = fmtBacktestDate($('#date').value); }
$('#dateDisplay').onclick = ()=>{ const i=$('#date'); if(i.showPicker) i.showPicker(); else { i.focus(); i.click(); } };
$('#date').onchange = syncDateDisplay;
syncDateDisplay();
currentTF = localStorage.getItem('br_tf')||'M15';
guessPip(); highlightTF();
// ganti pair → langsung load data terkini (tombol Load khusus backtest by tanggal)
$('#instrument').onchange = ()=>{ guessPip(); renderWatch(); syncIpickTrigger(); updateChartWM(); renderHeaderPrice(); loadInit(true); };
function guessPip(){
  const s=$('#instrument').value;
  // tabel di dalam fungsi: guessPip dipanggil saat init sebelum const global lain siap → hindari TDZ
  const PIP={ SPX500_USD:1, NAS100_USD:1, US30_USD:1, DE30_EUR:1, UK100_GBP:1, FR40_EUR:1, EU50_EUR:1,
    JP225_USD:1, AU200_AUD:1, HK33_HKD:1, US2000_USD:0.01, ETH_USD:0.1, LTC_USD:0.1, BCH_USD:0.1,
    WTICO_USD:0.01, BCO_USD:0.01, NATGAS_USD:0.01 };
  $('#pipSize').value = PIP[s]!=null ? PIP[s]
    : s.includes('BTC')?1 : s.includes('DXY')?0.01 : s.includes('JPY')?0.01 : s.includes('XAU')?0.1 : s.includes('XAG')?0.001 : 0.0001;
  lotsManual=false;   // saran lot otomatis menyesuaikan instrumen baru
}

// loadBtn → backtest dari tanggal terpilih; latest=true → langsung data terkini (saat ganti pair)
$('#loadBtn').onclick = ()=>loadInit(false);

// Moon loader: overlay lunar di area chart saat menarik candle. Guard token → hanya
// panggilan terbaru yg boleh menutup (klik cepat antar pair tak saling tutup). Delay
// 160ms → load cepat/cache tak berkedip.
const chartLoad = (()=>{
  let el, symEl, gen=0;
  const fmt = s => (s||'').replace(/_/g,'/');
  function ensure(){
    if(el) return;
    el=document.createElement('div'); el.className='chart-loading'; el.setAttribute('aria-hidden','true');
    el.innerHTML='<div class="cl-moon"><div class="cl-glow"></div>'
      +'<svg viewBox="0 0 24 24" aria-hidden="true">'
      +'<mask id="lunaLoadCut"><rect width="24" height="24" fill="#fff"/>'
      +'<circle class="cl-cut" cx="15.6" cy="9.4" r="8.4" fill="#000"/></mask>'
      +'<circle class="cl-disc" cx="11.6" cy="12" r="8.4" mask="url(#lunaLoadCut)"/></svg></div>'
      +'<div class="cl-label">Loading&nbsp;<span class="cl-sym"></span><span class="cl-dots"></span></div>';
    symEl=el.querySelector('.cl-sym');
    ($('#chart')||document.body).appendChild(el);
  }
  return {
    show(sym){ ensure(); const t=++gen; symEl.textContent=fmt(sym);
      el.classList.add('is-on'); return t; },
    hide(token){ if(!el) return; if(token!=null && token!==gen) return;
      el.classList.remove('is-on'); }
  };
})();

async function loadInit(latest){
  // Generasi muat: klik cepat antar-instrumen → hanya panggilan TERBARU yg boleh menulis data/cursor.
  // Tanpa ini, respons muat lama yg datang belakangan menimpa chart instrumen baru.
  const gen = loadInit._gen = (loadInit._gen||0) + 1;
  // Render pertama tunggu font sumbu (Inter Tight) siap — cegah "tremor": kalau chart menggambar
  // dgn metrik font fallback lalu Inter Tight swap-in, lebar y-axis berubah → sumbu bergeser (hanya cold load).
  if(!loadInit._fontReady){ loadInit._fontReady=true;
    try{ if(document.fonts&&document.fonts.load) await Promise.race([
      Promise.all([document.fonts.load("10px 'Inter Tight'"), document.fonts.load("bold 10px 'Inter Tight'")]),
      new Promise(r=>setTimeout(r,700)) ]); }catch(e){} }
  inst = $('#instrument').value;
  applyTradeGating();
  const date = $('#date').value;
  if(!latest && !date){ setStatus('Pick a date first.',true); return; }
  localStorage.setItem('br_inst',inst); if(date) localStorage.setItem('br_date',date);
  if(live) stopLive();
  for(const k in tfData) delete tfData[k];
  // Cursor milik instrumen LAMA tak berlaku lagi. Dibiarkan, switchTF selama muat me-refetch TF baru
  // dgn to=T lama (bisa di masa depan → OANDA "Time is in the future"; produksi 2026-11-25 XAU_USD).
  // T==null → switchTF hanya mencatat TF pilihan; loop fetch di bawah yang memuatnya.
  T = null;
  suppressDrawSave=true; clearTimeout(drawSaveTimer);   // clear+reload jangan timpa storage (restore di akhir)
  // Dorongan yg masih antre utk instrumen ini DIKIRIM DULU (bukan dibuang) dan ditunggu sebelum
  // restoreDraws() melakukan GET-nya — lihat flushPendingPushFor (js/draw-sync.js). Janjinya
  // dimulai di sini supaya berjalan berbarengan dgn fetch candles, dan baru di-await tepat sebelum
  // restore: yang penting urutannya terhadap GET, bukan terhadap candle.
  let pendingPush=null;
  try{ pendingPush=flushPendingPushFor(inst); }catch(_){}
  try{ renderDrawConflict(); }catch(_){}   // banner bentrok ikut `inst`: sembunyikan/tampilkan sesuai simbol baru (js/draw-sync.js)
  clearDrawings(); resetTrade();
  chart.setPriceVolumePrecision(priceDecimals(),0);
  setStatus('Fetching '+inst+' '+currentTF+' …');
  const loadTok = chartLoad.show(inst);
  try{
    const todayStr=new Date().toISOString().slice(0,10);
    const opt = (latest || !date || date>=todayStr) ? {count:5000} : {count:5000,to:date+'T00:00:00Z'};
    // Muat TF yg AKTIF saat fetch selesai: TF diganti selama muat → ambil juga TF baru itu.
    while(!tfData[currentTF]){
      const tf=currentTF;
      const c = await fetchCandles(tf,opt);
      if(gen!==loadInit._gen) return;   // sudah ada muat yg lebih baru → biarkan ia yg menyelesaikan
      if(!c.length) throw new Error('data kosong');
      tfData[tf]=c;
    }
  }catch(e){ if(gen!==loadInit._gen) return; suppressDrawSave=false; chartLoad.hide(loadTok); setStatus('Failed to load: '+e.message,true); return; }
  const a=tfData[currentTF];
  T = cursorAtNewest(currentTF, a);
  lastLen=-1;
  // Sumbu harga grow-only (js/price-scale.js): lupakan lebar instrumen lama TEPAT sebelum data
  // baru di-render — kalau lebih awal, layout selama fetch mengunci lagi lebar simbol lama.
  resetPriceAxisWidth(chart);
  setStatus(`Loaded ${currentTF}. Next/Play to advance (auto-extend forward). Change TF above the chart.`);
  render(true);
  chartLoad.hide(loadTok);   // data ter-render → tutup overlay lunar (hanya bila panggilan terbaru)
  setReplayUI(false);   // Load → kembali ke realtime (keluar mode replay bila aktif)
  startLive();          // live = default
  try{ clearMeasure(); }catch(_){}   // ganti instrumen → hasil ukur instrumen lama dibuang (js/measure.js)
  // Ekor ini `await` (dorongan + GET gambar) → muat yang LEBIH BARU bisa mulai di tengahnya (pindah
  // pair lalu balik sebelum gambar pair tujuan tiba; di produksi jendelanya detik krn request API
  // bisa antre ±3,4 dtk, docs/bug-backlog.md B2). Muat basi itu tak boleh menyentuh apa pun lagi:
  // dulu ia membangun gambar EUR di kanvas XAU, melepas suppressDrawSave selagi muat XAU belum
  // selesai (simpan apa pun di jendela itu menimpa baris XAU di server dgn gambar EUR), dan menyapu
  // alert XAU thd kanvas yg salah. Kanvas, suppressDrawSave & sapuan alert MILIK muat terbaru.
  const current=()=>gen===loadInit._gen;
  try{
    try{ await pendingPush; }catch(_){}   // dorongan lokal mendarat DULU → GET di bawah ikut memuatnya
    if(current()) await restoreDraws(current);   // sumbernya server → async; menunggunya sebelum melepas suppressDrawSave
  }finally{
    // WAJIB jalan walau restoreDraws melempar: suppressDrawSave tak boleh nyangkut true —
    // itu berarti penyimpanan gambar mati diam2 utk sisa sesi (lihat review Task 3, ronde 1).
    // Muat basi TIDAK melepasnya: muat terbaru yg menahannya & pasti melepasnya sendiri (di sini
    // atau di cabang gagal-muat di atas), jadi ia tak bisa nyangkut.
    if(current()){ suppressDrawSave=false; clearTimeout(drawSaveTimer); }
  }
  if(!current()) return;
  try{ resetDrawHistory(); }catch(e){}   // history undo/redo bersifat per-instrumen → reset
  try{ sweepAlertsForMissingDrawings(); }catch(_){}   // objek yang hilang di tempat lain → alertnya ikut
}

async function fetchCandles(tf,{count,to,from}){
  let u=`/api/candles?instrument=${encodeURIComponent(inst)}&granularity=${GRAN[tf]||tf}&count=${count||5000}`;
  // OANDA menolak `to` di masa depan ("Invalid value specified for 'to'. Time is in the future").
  // Cursor T bisa melewati sekarang lalu ganti TF meminta to=T: mis. ganti TF saat loadInit instrumen
  // baru masih memuat (T masih milik instrumen lama — bar saham Yahoo yg berjalan ditandai complete →
  // cursor-nya di masa depan), atau Play replay di TF kasar. `to` ≥ sekarang ≡ "data terbaru" → tak dikirim.
  if(to && !(Date.parse(to) >= Date.now())) u+=`&to=${encodeURIComponent(to)}`;
  if(from) u+=`&from=${encodeURIComponent(from)}`;
  // 5xx = gangguan SEMENTARA penyedia data (OANDA) → coba ulang sekali. Status dicek SEBELUM
  // parse: dulu body teks "error code: 504" langsung di-r.json() dan pengguna melihat
  // "Unexpected token 'e' … is not valid JSON" (produksi 2026-11-18).
  let r=await fetch(u);
  if(r.status>=500){ await new Promise(res=>setTimeout(res,1200)); r=await fetch(u); }
  const j=await r.json().catch(()=>null);
  if(r.status>=500) throw new Error('market data temporarily unavailable, please try again');
  if(!r.ok) throw new Error((j&&(j.errorMessage||j.error))||('HTTP '+r.status));
  if(!j) throw new Error('unexpected response from server');
  if(j.errorMessage) throw new Error(j.errorMessage);
  if(!j.candles) throw new Error('respons tak terduga');
  return j.candles.filter(c=>c.complete).map(c=>({
    timestamp:Date.parse(c.time), open:+c.mid.o, high:+c.mid.h, low:+c.mid.l, close:+c.mid.c, volume:+(c.volume||0),
  })).sort((a,b)=>a.timestamp-b.timestamp);
}
// setStatus(t,err) — dulu menulis ke #status di header (nempel ke profile). Kini HANYA error
// (err=true) yang dimunculkan sbg toast; pesan info/progres (Fetching/Loaded/instruksi/cancel)
// sengaja disenyapkan supaya toast hanya berisi yang penting. Konfirmasi aksi penting pakai
// toast(...,'success') langsung di call-site-nya.
function setStatus(t,err){
  if(!t || !err) return;
  toast(t, 'error');
}

