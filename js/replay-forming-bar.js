// ===== Bar Replay: forming bar TF aktif @ cursor T (agregasi sub-bar TF halus, anti-lookahead) =====
function pickFineTF(coarseTF, spanMs){
  for(const f of ['M1','M5','M15','M30','H1','H4']){
    if(DUR[f]>=DUR[coarseTF]) break;
    if(spanMs/DUR[f] <= 1000) return f;
  }
  return null;   // coarseTF sudah cukup halus → forming bar tak perlu
}
// Hybrid: pakai data ter-load bila menutupi [open,end); kalau tidak fetch on-demand (di-cache).
// Versi SINKRON: jendela yang sudah siap (cache / data ter-load), atau null bila harus di-fetch dulu.
// Dipakai loop frame Play untuk memutuskan tanpa menunggu jaringan.
function fineWindowNow(fineTF, open, end){
  const key=inst+'|'+fineTF+'|'+open+'|'+end; if(fineWinCache[key]) return fineWinCache[key];
  const loaded=tfData[fineTF];
  if(loaded && loaded.length && loaded[0].timestamp<=open && loaded[loaded.length-1].timestamp+DUR[fineTF]>=end){
    const slice=loaded.filter(b=>b.timestamp>=open && b.timestamp<end);
    if(slice.length){ fineWinCache[key]=slice; return slice; }
  }
  return null;
}
async function ensureFineWindow(fineTF, open, end){
  const now=fineWindowNow(fineTF, open, end); if(now) return now;
  const key=inst+'|'+fineTF+'|'+open+'|'+end;
  // Dedup in-flight: buildReplayPartial, evalFills & prefetch bisa meminta jendela yang sama
  // bersamaan → satu fetch, bukan tiga.
  if(fineWinInflight[key]) return fineWinInflight[key];
  const count=Math.min(5000, Math.ceil((end-open)/DUR[fineTF])+3);
  const p=(async()=>{
    try{ const data=await fetchCandles(fineTF,{from:new Date(open).toISOString(), count});
         const slice=data.filter(b=>b.timestamp>=open && b.timestamp<end); fineWinCache[key]=slice; return slice; }
    catch(e){ return null; }
    finally{ delete fineWinInflight[key]; }
  })();
  fineWinInflight[key]=p;
  return p;
}
const fineWinInflight={};   // key sama dgn fineWinCache → Promise fetch yang sedang berjalan
// Saat Play, tiap pergantian bar kasar dulu menunggu satu round-trip /api/candles DI DALAM loop frame
// → chart diam sejenak tiap bar = "stuck". Ambil jendela sub-bar beberapa bar ke depan selagi bar
// sekarang masih tumbuh; fire-and-forget, hasilnya masuk cache.
// Jangkauan IKUT speed, diukur dalam WAKTU: Play maju `speed`×DUR per detik, jadi jangkauan tetap
// 2 bar habis dalam 0,2 dtk di 10× — kurang dari satu round-trip, dan TIAP frame jadi cache-miss
// (terukur ±2 fps). Dalam waktu, bukan jumlah bar: bar bisa lebih rapat dari DUR (data tak rata,
// fixture hermetic M15 di semua TF) dan T bisa meloncati gap. FINE_PREFETCH_SEC = latensi terburuk
// yang masih ditutup prefetch; FINE_PREFETCH_MAX = batas jendela per panggilan (anti banjir fetch).
const FINE_PREFETCH_BARS=2, FINE_PREFETCH_SEC=1, FINE_PREFETCH_MAX=24;
function prefetchFineWindows(tf, fromIdx, untilTs=-Infinity){
  const arr=tfData[tf]; if(!arr) return;
  for(let i=fromIdx;i<arr.length && i<fromIdx+FINE_PREFETCH_MAX && (i<fromIdx+FINE_PREFETCH_BARS || arr[i].timestamp<untilTs);i++){
    const open=arr[i].timestamp, end=barEndAt(tf,i,arr);
    const f=pickFineTF(tf, end-open); if(!f) continue;
    ensureFineWindow(f, open, end).catch(()=>{});
  }
}
// Susun candle partial TF `tf` @ cursor T. Return {timestamp,open,high,low,close} atau null.
// {wait:false} (loop frame Play): jendela sub-bar belum siap → fetch jalan di latar & return null
// SEKETIKA, bukan menunggu round-trip; frame berikutnya mengambilnya dari cache.
async function buildReplayPartial(tf, {wait=true}={}){
  if(!replayMode || T==null) return null;
  const arr=tfData[tf]; if(!arr||!arr.length) return null;
  const rev=revealed(tf);                       // bar tutup penuh ≤ T
  const forming=arr[rev.length];                // bar pertama yg BELUM tutup (pemuat T)
  if(!forming) return null;
  const open=forming.timestamp;                  // HANYA open (waktu) dipakai; OHLC bar kasar diabaikan
  if(open>=T) return null;                        // T di boundary/gap → tak ada partial
  const end=barEndAt(tf, rev.length, arr);
  const fineTF=pickFineTF(tf, end-open); if(!fineTF) return null;
  // window sub-bar = rentang PENUH bar kasar [open,end) → kunci cache STABIL antar-frame saat Play
  // (fetch sekali per bar, bukan tiap frame). Anti-lookahead tetap dijaga loop di bawah (b.timestamp+fdur>T).
  let fine;
  if(wait) fine=await ensureFineWindow(fineTF, open, end);
  else { fine=fineWindowNow(fineTF, open, end); if(!fine){ ensureFineWindow(fineTF, open, end).catch(()=>{}); return null; } }
  if(!fine||!fine.length) return null;
  let o=null,h=-Infinity,l=Infinity,c=null, fdur=DUR[fineTF];
  for(const b of fine){
    if(b.timestamp<open) continue;
    if(b.timestamp>=end) break;
    if(b.timestamp+fdur>T) break;                 // sub-bar belum tutup pada T → stop (anti-lookahead)
    if(o==null) o=b.open;
    if(b.high>h) h=b.high; if(b.low<l) l=b.low; c=b.close;
  }
  if(o==null) return null;
  return {timestamp:open, open:o, high:h, low:l, close:c};
}
const MAGNET_REFINE_SKIP={rect:1, fib3:1, verticalStraightLine:1, anchoredVwap:1, horizontalStraightLine:1,
  priceLine:1, callout:1}; // box & penanda axis & teks: dilewati
// Berlaku untuk titik ber-timestamp MAUPUN ber-dataIndex pecahan (lewat tsOf). Yang
// disempurnakan hanya VALUE; anchor X tak disentuh supaya presisi sub-bar tak hilang.
async function refineMagnetPoints(id){
  try{
    const o=chart.getOverlayById(id); if(!o||MAGNET_REFINE_SKIP[o.name]) return;
    if(DUR[currentTF]<=DUR.M5) return;                         // sudah ≤M5 → tak ada gunanya
    const cur=currentTF; if(!tfData[cur]||!tfData[cur].length) return;
    // clone PENUH (pertahankan dataIndex titik future!). Dulu map ke {timestamp,value} saja →
    // titik future kehilangan dataIndex saat override → anchorless → garis "kelempar ke kiri".
    const pts=(o.points||[]).map(p=>Object.assign({},p));
    let changed=false;
    for(const p of pts){
      if(p.value==null) continue;
      // HANYA titik ber-timestamp yang dilayani = titik yang memang dijatuhkan magnet (jalur
      // magnet meng-anchor timestamp; titik biasa meng-anchor dataIndex pecahan di kursor).
      // Titik biasa yang harganya KEBETULAN sama dgn sebuah OHLC tak boleh ikut dipindah.
      const t=p.timestamp; if(t==null) continue;
      // titik FUTURE (di kanan candle TERUNGKAP terakhir): tak ada candle nyata utk di-magnet.
      // Tanpa gate ini, barRangeContaining tak punya batas atas → utk ts apa pun setelah candle
      // terakhir ia balik ke rentang bar TERAKHIR, lalu magnet keras menarik value titik ke OHLC
      // bar itu diam2. Sumber batas WAJIB revealed(cur), bukan tfData[cur]: di mode Bar Replay
      // tfData memuat bar setelah kursor T yang belum terungkap (revealed memotongnya), tapi
      // menggambar tetap aktif di area itu — pakai tfData akan membocorkan OHLC candle yang
      // belum bisa dilihat pengguna ke titik yg dijatuhkan di area "kosong" kanan kursor replay.
      const arrC=revealed(cur); if(!arrC.length) continue;
      if(t>=stepBarTs(cur, arrC[arrC.length-1].timestamp, 1)) continue;
      const rng=barRangeContaining(cur,t); if(!rng) continue;
      // HARGA titik tak pernah disentuh di sini. magnetSnap sudah menetapkannya ke salah satu
      // O/H/L/C bar yang TAMPAK — nilai final, bukan aproksimasi yang perlu "disempurnakan".
      // Menggesernya ke OHLC M5 terdekat justru merusak: jendela M5 memuat puluhan harga lain
      // (di satu bar M15 saja terukur 45 nilai berbeda), jadi titik yang sudah tepat di ujung
      // wick bisa ditarik ke harga lain hanya karena kursor berhenti beberapa piksel di sebelahnya
      // — dan pada drag, pergeseran itu baru terjadi SAAT TOMBOL DILEPAS.
      //
      // Yang tersisa justru gunanya yang asli: menajamkan WAKTU. Di TF besar tanpa data halus
      // ter-load, magnetSnap hanya bisa menandai jam buka bar; M5 on-demand memberi tahu menit
      // mana yang benar-benar mencetak nilai itu → titik mendarat di tempat yang benar saat
      // pengguna pindah ke TF halus. Di TF sekarang X tak bergeser: render meng-snap timestamp ke
      // bar yang memuatnya.
      const barC=arrC.find(c=>c.timestamp===rng.open); if(!barC) continue;
      const kind=['high','low','open','close'].find(k=>barC[k]===p.value);
      if(!kind) continue;                       // bukan titik hasil magnet → jangan disentuh
      const m5=await ensureM5Window(rng.open,rng.end); if(!m5||!m5.length) continue;
      const t2=subBarTimeOf(m5, rng.open, rng.end, kind, p.value);
      if(t2!=null && t2!==p.timestamp){ p.timestamp=t2; changed=true; }
    }
    if(changed){ try{chart.overrideOverlay({id, points:pts});}catch(e){} }
  }catch(e){}
}
// klik presisi yang dikumpulkan selama menggambar (menggantikan snap-ke-bar klinecharts)
let pendingClicks=[];

// Penambatan sumbu X. Presisi sub-bar (dataIndex PECAHAN, tanpa timestamp) adalah DEFAULT —
// titik mendarat tepat di piksel klik. klinecharts merender titik ber-`timestamp` dgn men-snap
// ke pusat bar, jadi anchor timestamp = presisi hilang di layar (lihat
// docs/superpowers/specs/2026-07-10-trendline-precision-design.md).
// Snap per-bar disisakan HANYA untuk tool yang memang membutuhkannya:
//   verticalStraightLine — penanda waktu harus = waktu candle yg diklik (snapTimeToBar)
//   long/shortPosition   — entry harus mendarat di center candle terpilih (expandPosition)
// Pasangan tabel ini di sisi test: kolom `anchor` pada TOOL_SPEC (tests/helpers/spec.js).
const BAR_ANCHOR={verticalStraightLine:1, crossLine:1, longPosition:1, shortPosition:1, anchoredVwap:1};
// tool yang waktunya = waktu SEBUAH candle (snapTimeToBar) — garis vertikal & silang
const SNAP_TIME_TOOLS={verticalStraightLine:1, crossLine:1, anchoredVwap:1};
const subBar=(name)=>!BAR_ANCHOR[name];

