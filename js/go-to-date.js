// ===================== Go to date (⌥G) — ala TradingView =====================
// Dialog "Go to": tanggal + jam (zona waktu chart, js/timezone.js). Enter / "Go to" → chart
// digeser sehingga bar pada waktu itu berada di TENGAH tampilan. Bila tanggalnya lebih lama dari
// bar pertama yang termuat, history lama dimuat dulu lewat jalur scroll-kiri biasa
// (js/history-load.js: scrollToDataIndex(0) → loadDataCallback 'forward'), diulang sampai
// tanggalnya terjangkau, server kehabisan data, atau batas percobaan. Tanggal di masa depan
// / sesudah bar terakhir → bar terbaru.
//
// Tab "Custom range" (riset TV, docs/tv-gap-research-2026-12-03.md): dua baris tanggal + jam, terisi dari
// bar pertama & terakhir yang tampak; tanggal mendatang mati. Rentang diterapkan persis (bar `from` di tepi
// kiri, bar `to` di tepi kanan) dan INTERVAL TIDAK BERUBAH — hanya zoom (barSpace) & scroll. Rentang terlalu
// lebar untuk zoom minimum → ujung AKHIR dipertahankan, awalnya terpotong (TV).

// wall-clock (y,m,d,h,mi) di zona tz → epoch ms (dua iterasi cukup utk lompatan DST).
function gtdWallToUtc(y, mo, d, h, mi, tz){
  const guess = Date.UTC(y, mo, d, h, mi);
  const off = (t) => { try{
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' })
      .formatToParts(new Date(t)).reduce((o, x) => (o[x.type] = x.value, o), {});
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  }catch(e){ return 0; } };
  let t = guess - off(guess);
  t = guess - off(t);
  return t;
}
// epoch ms → {date:'YYYY-MM-DD', time:'HH:MM'} di zona tz (isi awal dialog).
function gtdParts(t, tz){
  try{
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' })
      .formatToParts(new Date(t)).reduce((o, x) => (o[x.type] = x.value, o), {});
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  }catch(e){ const d = new Date(t).toISOString(); return { date: d.slice(0,10), time: d.slice(11,16) }; }
}

// indeks bar terakhir dgn timestamp ≤ ts (bar yang memuat waktu itu).
function gtdIndexAt(dl, ts){
  let lo = 0, hi = dl.length - 1, ans = 0;
  while(lo <= hi){ const m = (lo + hi) >> 1; if(dl[m].timestamp <= ts){ ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}

// geser chart (piksel) supaya bar idx berada di tengah area plot. scrollByDistance(d>0) = lihat
// bar lebih lama → bar bergeser ke KANAN sejauh d.
function gtdCenterIndex(idx){
  try{
    const x = chart.convertToPixel({ dataIndex: idx }, { paneId: 'candle_pane' }).x;
    const w = chart.getSize('candle_pane', 'main').width;
    if(isFinite(x) && w > 0) chart.scrollByDistance(w / 2 - x);
  }catch(e){}
}
let gtdBusy = false;
// muat history lama sampai ts terjangkau (maks 20 putaran = 100k bar > HISTORY_MAX_BARS)
async function gtdLoadUntil(ts){
    for(let i = 0; i < 20; i++){
      const dl = chart.getDataList();
      if(!dl.length || ts >= dl[0].timestamp) break;
      const n0 = dl.length;
      try{ chart.scrollToDataIndex(0); }catch(e){ break; }
      const t0 = Date.now();
      // tunggu bar baru menempel; tak bertambah dalam 6 dtk (awal history / gagal) → berhenti
      while(chart.getDataList().length === n0 && Date.now() - t0 < 6000) await new Promise(r => setTimeout(r, 60));
      if(chart.getDataList().length === n0) break;
    }
}
async function goToDate(ts){
  if(gtdBusy) return false;
  gtdBusy = true;
  try{
    await gtdLoadUntil(ts);
    const dl = chart.getDataList(); if(!dl.length) return false;
    if(ts >= dl[dl.length - 1].timestamp){ chart.scrollToRealTime(); return true; }
    const idx = gtdIndexAt(dl, ts);
    // bawa ke tampilan, lalu koreksi per piksel supaya bar itu tepat di tengah lebar plot
    chart.scrollToDataIndex(idx);
    gtdCenterIndex(idx);
    return true;
  } finally { gtdBusy = false; }
}

// indeks bar pertama & terakhir yang PUSATNYA di dalam area plot → {from, to} | null
function gtdVisibleBars(){
  const dl = chart.getDataList(), r = chart.getVisibleRange(), w = chart.getSize('candle_pane', 'main').width;
  const xOf = (i) => chart.convertToPixel({ dataIndex: i }, { paneId: 'candle_pane' }).x;
  let from = null, to = null;
  for(let i = Math.max(0, Math.floor(r.realFrom) - 1); i <= Math.min(dl.length - 1, Math.ceil(r.realTo) + 1); i++){
    const x = xOf(i); if(!(x >= 0 && x <= w)) continue;
    if(from == null) from = i; to = i;
  }
  return from == null ? null : { from, to };
}
const gtdBarSpace = () => { const b = chart.getBarSpace(); return (b && typeof b === 'object') ? b.bar : b; };
// Custom range: bar pertama ≥ fromTs di tepi kiri, bar terakhir ≤ toTs di tepi kanan, interval tetap.
async function goToRange(fromTs, toTs){
  if(gtdBusy) return false;
  if(toTs < fromTs){ const t = fromTs; fromTs = toTs; toTs = t; }
  gtdBusy = true;
  try{
    await gtdLoadUntil(fromTs);
    const dl = chart.getDataList(); if(!dl.length) return false;
    const i1 = gtdIndexAt(dl, toTs);
    let i0 = gtdIndexAt(dl, fromTs);
    if(dl[i0].timestamp < fromTs && i0 < i1) i0++;   // bar yang dimulai SEBELUM from tak ikut
    const w = chart.getSize('candle_pane', 'main').width; if(!(w > 0)) return false;
    chart.setBarSpace(w / (i1 - i0 + 1));             // diklem klinecharts → rentang lebar: awal terpotong
    chart.scrollToDataIndex(i1);
    // koreksi per piksel: pusat bar i1 = ½ bar dari tepi kanan plot (ujung akhir selalu dipertahankan)
    const bs = gtdBarSpace(), x = chart.convertToPixel({ dataIndex: i1 }, { paneId: 'candle_pane' }).x;
    if(isFinite(x) && bs > 0) chart.scrollByDistance(w - bs / 2 - x);
    return true;
  } finally { gtdBusy = false; }
}

const openGoToDate = (function(){
  const scrim = document.createElement('div'); scrim.className = 'dmodal-scrim'; scrim.id = 'gotoDate';
  scrim.innerHTML = '<div class="dmodal gtd-box" role="dialog" aria-modal="true" aria-label="Go to">'
    + '<div class="dm-head"><span class="dm-title">Go to</span><button class="dm-x" title="Close" aria-label="Close">✕</button></div>'
    + '<div class="dm-tabs"><button class="gtd-tab on" data-tab="date">Date</button><button class="gtd-tab" data-tab="range">Custom range</button></div>'
    + '<div class="dm-body"><div class="gtd-pane" data-pane="date"><div class="pp-lbl">Date</div><div class="gtd-row">'
    + '<input type="date" class="gtd-date" aria-label="Date"><input type="time" class="gtd-time" aria-label="Time">'
    + '</div></div>'
    + '<div class="gtd-pane" data-pane="range" hidden><div class="pp-lbl">From</div><div class="gtd-row">'
    + '<input type="date" class="gtd-from-date" aria-label="From date"><input type="time" class="gtd-from-time" aria-label="From time">'
    + '</div><div class="pp-lbl gtd-lbl2">To</div><div class="gtd-row">'
    + '<input type="date" class="gtd-to-date" aria-label="To date"><input type="time" class="gtd-to-time" aria-label="To time">'
    + '</div></div></div>'
    + '<div class="dm-foot"><button class="dm-ghost gtd-cancel">Cancel</button><button class="dm-close gtd-go">Go to</button></div></div>';
  document.body.appendChild(scrim);
  const box = scrim.querySelector('.dmodal'), dIn = scrim.querySelector('.gtd-date'), tIn = scrim.querySelector('.gtd-time');
  const q = (c) => scrim.querySelector(c);
  const fD = q('.gtd-from-date'), fT = q('.gtd-from-time'), tD = q('.gtd-to-date'), tT = q('.gtd-to-time');
  const tz = () => (typeof chartTZ !== 'undefined' && chartTZ) || 'UTC';
  let tab = 'date';
  // kelas gtd-* (bukan dm-tab/dm-pane): dialog ini selalu ada di DOM, jadi selector generik modal objek tak boleh ikut menemukannya
  const setTab = (t) => { tab = t;
    scrim.querySelectorAll('.gtd-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    scrim.querySelectorAll('.gtd-pane').forEach(p => { p.hidden = p.dataset.pane !== t; });
    (t === 'range' ? fD : dIn).focus(); };
  scrim.querySelectorAll('.gtd-tab').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  const close = () => scrim.classList.remove('show');
  // input tanggal+jam → epoch ms (zona chart); null bila tanggal kosong/tak valid
  const readTs = (d, t) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.value || ''); if(!m) return null;
    const tm = /^(\d{2}):(\d{2})/.exec(t.value || '') || [0, '00', '00'];
    return gtdWallToUtc(+m[1], +m[2] - 1, +m[3], +tm[1], +tm[2], tz());
  };
  const go = () => {
    if(tab === 'range'){
      const a = readTs(fD, fT); if(a == null){ fD.focus(); return; }
      const b = readTs(tD, tT); if(b == null){ tD.focus(); return; }
      close(); goToRange(a, b); return;
    }
    const ts = readTs(dIn, tIn); if(ts == null){ dIn.focus(); return; }
    close(); goToDate(ts);
  };
  scrim.querySelector('.dm-x').onclick = scrim.querySelector('.gtd-cancel').onclick = close;
  scrim.querySelector('.gtd-go').onclick = go;
  scrim.addEventListener('mousedown', e => { if(e.target === scrim) close(); });
  box.addEventListener('keydown', e => { e.stopPropagation();
    if(e.key === 'Enter'){ e.preventDefault(); go(); } else if(e.key === 'Escape'){ e.preventDefault(); close(); } });
  const fill = (d, t, ts) => { const p = gtdParts(ts, tz()); d.value = p.date; t.value = p.time; };
  return function(){
    // isi awal: Date = bar di tengah tampilan; Custom range = bar pertama & terakhir yang tampak (TV)
    try{ const dl = chart.getDataList(), r = chart.getVisibleRange(), last = dl.length - 1;
      const at = (i) => dl[Math.min(last, Math.max(0, i))];
      const k = at(Math.round((r.realFrom + r.realTo) / 2));
      if(k) fill(dIn, tIn, k.timestamp);
      const vis = gtdVisibleBars();
      if(vis){ fill(fD, fT, dl[vis.from].timestamp); fill(tD, tT, dl[vis.to].timestamp); }
      const today = gtdParts(Date.now(), tz()).date;   // tanggal mendatang mati
      fD.max = tD.max = today; }catch(e){}
    scrim.classList.add('show'); setTab(tab);
  };
})();
