// ===================== Go to date (⌥G) — ala TradingView =====================
// Dialog "Go to": tanggal + jam (zona waktu chart, js/timezone.js). Enter / "Go to" → chart
// digeser sehingga bar pada waktu itu berada di TENGAH tampilan. Bila tanggalnya lebih lama dari
// bar pertama yang termuat, history lama dimuat dulu lewat jalur scroll-kiri biasa
// (js/history-load.js: scrollToDataIndex(0) → loadDataCallback 'forward'), diulang sampai
// tanggalnya terjangkau, server kehabisan data, atau batas percobaan. Tanggal di masa depan
// / sesudah bar terakhir → bar terbaru. Tab "Custom range" milik TV belum ada.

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
async function goToDate(ts){
  if(gtdBusy) return false;
  gtdBusy = true;
  try{
    // muat history lama sampai tanggalnya terjangkau (maks 20 putaran = 100k bar > HISTORY_MAX_BARS)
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
    const dl = chart.getDataList(); if(!dl.length) return false;
    if(ts >= dl[dl.length - 1].timestamp){ chart.scrollToRealTime(); return true; }
    const idx = gtdIndexAt(dl, ts);
    // bawa ke tampilan, lalu koreksi per piksel supaya bar itu tepat di tengah lebar plot
    chart.scrollToDataIndex(idx);
    gtdCenterIndex(idx);
    return true;
  } finally { gtdBusy = false; }
}

const openGoToDate = (function(){
  const scrim = document.createElement('div'); scrim.className = 'dmodal-scrim'; scrim.id = 'gotoDate';
  scrim.innerHTML = '<div class="dmodal gtd-box" role="dialog" aria-modal="true" aria-label="Go to">'
    + '<div class="dm-head"><span class="dm-title">Go to</span><button class="dm-x" title="Close" aria-label="Close">✕</button></div>'
    + '<div class="dm-body"><div class="pp-lbl">Date</div><div class="gtd-row">'
    + '<input type="date" class="gtd-date" aria-label="Date"><input type="time" class="gtd-time" aria-label="Time">'
    + '</div></div>'
    + '<div class="dm-foot"><button class="dm-ghost gtd-cancel">Cancel</button><button class="dm-close gtd-go">Go to</button></div></div>';
  document.body.appendChild(scrim);
  const box = scrim.querySelector('.dmodal'), dIn = scrim.querySelector('.gtd-date'), tIn = scrim.querySelector('.gtd-time');
  const close = () => scrim.classList.remove('show');
  const go = () => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dIn.value || ''); if(!m){ dIn.focus(); return; }
    const tm = /^(\d{2}):(\d{2})/.exec(tIn.value || '') || [0, '00', '00'];
    const ts = gtdWallToUtc(+m[1], +m[2] - 1, +m[3], +tm[1], +tm[2], (typeof chartTZ !== 'undefined' && chartTZ) || 'UTC');
    close(); goToDate(ts);
  };
  scrim.querySelector('.dm-x').onclick = scrim.querySelector('.gtd-cancel').onclick = close;
  scrim.querySelector('.gtd-go').onclick = go;
  scrim.addEventListener('mousedown', e => { if(e.target === scrim) close(); });
  box.addEventListener('keydown', e => { e.stopPropagation();
    if(e.key === 'Enter'){ e.preventDefault(); go(); } else if(e.key === 'Escape'){ e.preventDefault(); close(); } });
  return function(){
    // isi awal = bar di tengah tampilan (TV: tanggal yang sedang dilihat)
    try{ const dl = chart.getDataList(), r = chart.getVisibleRange();
      const k = dl[Math.min(dl.length - 1, Math.max(0, Math.round((r.realFrom + r.realTo) / 2)))];
      if(k){ const p = gtdParts(k.timestamp, (typeof chartTZ !== 'undefined' && chartTZ) || 'UTC'); dIn.value = p.date; tIn.value = p.time; } }catch(e){}
    scrim.classList.add('show'); dIn.focus();
  };
})();
