// ===================== muat history saat chart di-scroll ke kiri =====================
// Tiap TF dimuat 5000 bar (batas OANDA per request), jadi M5 cuma ~17 hari. Begitu bar paling kiri
// tampak, klinecharts memanggil loadDataCallback({type:'forward'}) — "forward" di klinecharts 9 =
// data LEBIH LAMA (addData Forward = e.concat(dataList)). Kita ambil 5000 bar sebelum bar pertama
// (`to` = open bar pertama) dan menempelkannya lewat callback-nya (= applyMoreData):
//   - viewport TIDAK tersentak: posisi diukur dari tepi kanan, dan menempel di kiri tak mengubahnya
//     (beda dgn applyNewData/render(true) yang melempar ke bar terbaru);
//   - klinecharts sendiri menggeser titik overlay ber-dataIndex sebanyak n (updatePointPosition).
// Yang tetap jadi urusan kita:
//   - tfData[tf] (sumber kebenaran) ikut ditempel di depan, di tempat (identitas array dipertahankan);
//   - lastLen += n, supaya render() berikutnya tetap incremental dan tak mengira data menyusut/rusak;
//   - titik di luar data (indeks negatif hasil ekstrapolasi, js/util.js) dipetakan ulang dari WAKTU
//     aslinya, bukan sekadar +n: ekstrapolasi mengabaikan gap akhir pekan, bar nyata tidak;
//   - candle sambungan (js/bar-gapless.js): bar pertama lama dulu tampil tanpa pendahulu.
// Batas HISTORY_MAX_BARS menahan memori & beban OANDA; setelahnya chart berhenti meminta.
const HISTORY_MAX_BARS = 50000;
const HISTORY_CHUNK = 5000;
let historyBusy = false;

function historyPill(on){
  let el = document.querySelector('.history-loading');
  if(!el){
    if(!on) return;
    el = document.createElement('div'); el.className = 'history-loading'; el.setAttribute('role','status');
    el.textContent = 'Loading history…';
    ($('#chart')||document.body).appendChild(el);
  }
  el.classList.toggle('is-on', !!on);
}

async function loadOlderHistory(done){
  const tf = currentTF, sym = inst, arr = tfData[tf];
  // Tak ada yang bisa ditempel → matikan loader utk dataset ini (render penuh berikutnya menyalakannya lagi).
  if(!arr || !arr.length || T == null || arr.length >= HISTORY_MAX_BARS){ done([], false); return; }
  // Satu permintaan sekaligus. Dataset baru (ganti TF lalu kembali) bisa memicu lagi selagi yang lama
  // masih jalan; jawab kosong-tapi-masih-ada supaya loader klinecharts tak terkunci, tanpa fetch ganda.
  if(historyBusy){ done([], true); return; }
  historyBusy = true;
  const first = arr[0].timestamp;
  historyPill(true);
  let older;
  try{ older = await fetchCandles(tf, {count: HISTORY_CHUNK, to: new Date(first).toISOString()}); }
  catch(e){
    historyBusy = false; historyPill(false);
    if(sym === inst && tf === currentTF){ setStatus('Failed to load older '+tf+' history: '+e.message, true); done([], false); }
    return;
  }
  historyBusy = false; historyPill(false);
  // Chart sudah berganti dataset (instrumen/TF lain, atau muat ulang) → applyNewData sudah me-reset
  // loader klinecharts; menempel sekarang akan menyisipkan bar ke dataset yang salah.
  const cl = chart.getDataList();
  if(sym !== inst || tf !== currentTF || tfData[tf] !== arr || !cl.length || cl[0].timestamp !== first) return;
  const fresh = older.filter(c => c.timestamp < first);
  if(!fresh.length){ done([], false); return; }   // awal history instrumen ini

  const snap = snapshotFuturePoints();            // WAJIB sebelum tfData berubah: indeks → waktu (data lama)
  const oldFirst = arr[0];
  arr.unshift(...fresh);
  lastLen += fresh.length;                        // semua bar baru < T → seluruhnya ikut terungkap
  cl[0] = sealBar(fresh[fresh.length-1], oldFirst);   // sambungan: bar pertama lama kini punya pendahulu
  done(haPrepend(cl, sealBars(fresh)), arr.length < HISTORY_MAX_BARS);   // HA: deret lama dihitung ulang (js/chart-heikin.js)
  reanchorFuturePoints(snap);                     // titik indeks (termasuk negatif) → posisi bar nyata
  drawIds.forEach(id=>{ try{ parkOutOfRangeTs(id); }catch(_){} });
  try{ repositionNewsMarkers(); }catch(_){}
}

chart.setLoadDataCallback(({type, callback})=>{
  // 'backward' (tepi kanan tampak) tak dipakai: bar terbaru datang lewat live / autoExtend.
  if(type !== 'forward'){ callback([], false); return; }
  loadOlderHistory(callback);
});
