// ===================== live auto-refresh (interval menyesuaikan TF) =====================
const LIVE_MIN = 10000, LIVE_MAX = 300000;   // poll: min 10 dtk, maks 5 mnt
// interval ≈ seperempat periode TF, dibatasi [10dtk, 5mnt]
function liveInterval(tf){ return Math.min(LIVE_MAX, Math.max(LIVE_MIN, DUR[tf]/4)); }
function liveLabel(ms){ return ms>=60000 ? (ms/60000).toFixed(ms%60000?1:0)+'m' : (ms/1000)+'s'; }

// Live = default (realtime); tak ada tombol on/off. start/stop dipakai internal:
// start saat data dimuat / keluar replay, stop saat masuk replay.
function startLive(){
  if(T==null) return;
  live=true;
  scheduleLive();
  fetchFormingSeed();                                   // seed OHLC periode berjalan secepatnya
  clearInterval(formingTimer); formingTimer=setInterval(fetchFormingSeed, 5000);
  updatePriceTimer();
}
function stopLive(){
  live=false; clearTimeout(liveTimer); liveTimer=null;
  clearInterval(formingTimer); formingTimer=null; formingSeed=null;
  clearFormingBar();
  if(T!=null){ lastLen=-1; render(true); }   // buang candle berjalan dari chart
  updatePriceTimer();
}
// Ambil candle INCOMPLETE OANDA (count=2 → [complete terakhir, forming]) sbg basis OHLC
// periode berjalan. Ini memuat high/low yang sudah terjadi SEBELUM klien mulai streaming
// (mis. wick atas di awal jam) — yang tak bisa direkonstruksi dari tick mid saja.
// `forTF` (opsional) = switchTF yang mengambil seed TF TUJUAN sebelum currentTF diganti (paralel
// dgn fetch candle). Hasilnya tetap disimpan walau currentTF belum = forTF; pushFormingCandle
// sendiri menolak seed yang tf-nya bukan currentTF, jadi aman. Mengembalikan seed (atau undefined).
async function fetchFormingSeed(forTF){
  if(!live) return;
  const tf=(typeof forTF==='string')?forTF:currentTF, sym=inst;   // setInterval memanggil dgn argumen lain → abaikan non-string
  // Pasar tutup (akhir pekan/libur): seed tak berubah lagi → cukup SEKALI per TF/instrumen, jangan
  // poll tiap 5 dtk. Tapi sekali itu WAJIB: tanpa seed, bar periode berjalan (MN bulan ini, W/D yg
  // belum tutup) tak pernah tergambar — data awal hanya memuat candle `complete`.
  if(marketClosed() && formingSeed && formingSeed.tf===tf && formingSeed.inst===inst) return;
  try{
    const r=await fetch(`/api/candles?instrument=${encodeURIComponent(sym)}&granularity=${GRAN[tf]||tf}&count=2`);
    const j=await r.json();
    if(sym!==inst || !j.candles) return;                        // pair keburu ganti
    if(tf!==currentTF && tf!==forTF) return;                    // TF keburu ganti
    const inc=j.candles.find(c=>c.complete===false);
    // Candle TUTUP terakhir yang server punya. Dipakai pushFormingCandle utk tahu apakah data
    // lokal ketinggalan (server punya bar tutup yang belum kita muat) — satu-satunya cara
    // membedakan "boundary non-grid yang sah" (H4/D/akhir pekan) dari "kita yang tertinggal".
    const done=j.candles.filter(c=>c.complete!==false);
    const prevTs=done.length ? Date.parse(done[done.length-1].time) : null;
    // candle:null = server tak punya bar berjalan (mis. D/W sesudah tutup Jumat, sebelum buka Minggu).
    // Tetap dicatat supaya gerbang "pasar tutup" di atas tahu seed TF ini sudah diambil.
    const sd = {tf, inst:sym, prevTs, candle: inc ? {
      timestamp:Date.parse(inc.time), open:+inc.mid.o, high:+inc.mid.h, low:+inc.mid.l, close:+inc.mid.c, volume:+(inc.volume||0)
    } : null};
    formingSeed = sd;
    // Pasar tutup = tak ada tick yang memicu pushFormingCandle → gambar dari seed sekarang juga.
    if(marketClosed() && tf===currentTF) pushFormingCandle();
    return sd;
  }catch(e){}
}
// setTimeout (bukan setInterval) agar interval ikut berubah saat TF diganti
function scheduleLive(){
  clearTimeout(liveTimer);
  liveTimer=setTimeout(async()=>{
    if(!live) return;
    try{ await liveRefresh(); }catch(e){}
    if(live) scheduleLive();
  }, liveInterval(currentTF));
}
async function liveRefresh(){
  const tf=currentTF, arr=tfData[tf];
  if(!arr||!arr.length) return;
  await autoExtend(tf);
  if(tf!==currentTF || !live) return;        // TF keburu diganti / masuk replay saat fetch
  // Di mode Live kursor T SELALU = bar terbaru (T hanya digeser mundur oleh Bar Replay, yang
  // mematikan live). Dulu T hanya maju bila "atEdge" (T >= tutup bar terakhir SEBELUM fetch);
  // begitu T tertinggal sekali — mis. switchTF dari H1 ke M15 mewarisi T = tutup bar H1
  // (s/d 1 jam di belakang) — candle baru tersimpan diam-diam, forming bar tak pernah
  // digambar (pushFormingCandle melihat data "ketinggalan" → roll refresh → tetap macet),
  // dan chart beku sampai reload. Sekarang tiap refresh menyusulkan T ke bar terbaru.
  const a=tfData[tf], newest=cursorAtNewest(tf, a);
  if(T>=newest) return;                      // tak ada bar tutup yang belum tampil
  a.slice(revealed(tf).length).forEach(c=>onNewBar(c));   // cek pending + SL/TP pada bar yang BARU tampil
  T = newest;
  render();                                  // incremental (updateData): candle baru di-append TANPA applyNewData.
                                             //   applyNewData menyentak viewport ke bar terakhir → hilang posisi scroll/zoom
                                             //   user (mis. sedang lihat histori). updateData mempertahankannya.
}

