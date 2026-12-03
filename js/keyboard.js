// ===================== keyboard =====================
// Hotkey timeframe ala TradingView: ketik DIGIT di chart → buka dialog "Change interval"
// (konfirmasi eksplisit, TIDAK langsung ganti TF). Enter apply, Esc/klik-luar batal.
const MIN_TO_TF={}; for(const k in DUR){ const mn=DUR[k]/6e4; if(Number.isInteger(mn)) MIN_TO_TF[mn]=k; }
const TF_HUMAN={M1:'1 minute',M2:'2 minutes',M3:'3 minutes',M4:'4 minutes',M5:'5 minutes',M10:'10 minutes',M15:'15 minutes',M30:'30 minutes',H1:'1 hour',H2:'2 hours',H3:'3 hours',H4:'4 hours',H6:'6 hours',H8:'8 hours',H12:'12 hours',D:'1 day',W:'1 week',MN:'1 month'};
// string interval → kode TF (atau null bila tak tersedia). menit / Nm = menit, Nh = jam, Nd/Nw = day/week, NM (kapital) = month.
function parseInterval(s){
  s=(s||'').trim(); let m;
  if(/^\d*M$/.test(s)) return 'MN';
  if(m=s.match(/^(\d+)m?$/)) return MIN_TO_TF[+m[1]]||null;
  if(m=s.match(/^(\d+)h$/i)) return MIN_TO_TF[+m[1]*60]||null;
  if(/^\d*d$/i.test(s)) return 'D';
  if(/^\d*w$/i.test(s)) return 'W';
  return null;
}
const openIntervalDialog=(function(){
  const ov=document.createElement('div'); ov.className='ivl-overlay';
  ov.innerHTML=`<div class="ivl-card" role="dialog" aria-modal="true" aria-label="Change interval">`
    +`<div class="ivl-head"><span class="ivl-title">Change interval</span>`
    +`<svg class="ivl-info" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.4v.01"/><title>Type minutes (60 = 1 hour), or 4h · 1D · 1W · 1M. Enter to apply, Esc to cancel.</title></svg></div>`
    +`<input class="ivl-input" inputmode="text" autocomplete="off" spellcheck="false" maxlength="6" aria-label="Interval">`
    +`<div class="ivl-sub"></div></div>`;
  document.body.appendChild(ov);
  const card=ov.querySelector('.ivl-card'), input=ov.querySelector('.ivl-input'), sub=ov.querySelector('.ivl-sub');
  let curTf=null;
  function update(){
    input.value=input.value.replace(/[^0-9dwhmDWM]/g,'');
    curTf=parseInterval(input.value);
    if(curTf){ sub.textContent=TF_HUMAN[curTf]||curTf; input.classList.remove('invalid'); sub.classList.remove('invalid'); }
    else if(!input.value){ sub.textContent='Type an interval'; input.classList.remove('invalid'); sub.classList.remove('invalid'); }
    else { sub.textContent='Not available'; input.classList.add('invalid'); sub.classList.add('invalid'); }
  }
  function close(){ ov.classList.remove('show'); }
  function apply(){ if(curTf){ if(curTf!==currentTF) try{ switchTF(curTf); }catch(_){} close(); } }
  input.addEventListener('input',update);
  input.addEventListener('keydown',e=>{ e.stopPropagation();
    if(e.key==='Enter'){ e.preventDefault(); apply(); }
    else if(e.key==='Escape'){ e.preventDefault(); close(); } });
  ov.addEventListener('mousedown',e=>{ if(!card.contains(e.target)) close(); });
  return function(seed){ input.value=seed||''; ov.classList.add('show'); update();
    input.focus(); const n=input.value.length; try{ input.setSelectionRange(n,n); }catch(_){} };
})();
// Geser chart n bar (n>0 = ke kanan/bar lebih baru, n<0 = ke kiri/lebih lama) — ←/→ ala TV.
function panChartBars(n){
  try{ const bs=chart.getBarSpace(); const w=(bs&&typeof bs==='object')?bs.bar:bs;
    if(w>0) chart.scrollByDistance(-n*w); }catch(_){}
}
function visibleBarCount(){ try{ const r=chart.getVisibleRange(); return Math.max(1, r.realTo-r.realFrom); }catch(_){ return 1; } }
// dir<0 → bar pertama yang termuat di tepi kiri; dir>0 → kembali ke bar terbaru (tepi kanan).
function jumpChartEdge(dir){
  try{
    if(dir>0){ chart.scrollToRealTime(); return; }
    const r=chart.getVisibleRange(); if(r && r.realFrom>0) panChartBars(-r.realFrom);
  }catch(_){}
}
function toggleFullscreen(){
  try{
    if(document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  }catch(_){}
}
function altAddAlert(){
  const o=selectedId!=null ? chart.getOverlayById(selectedId) : null;
  if(o && OBJ_MENU_ALERT.has(o.name) && ALERTABLE.has(o.name)){ openObjSettings(o, innerWidth/2, innerHeight/3, 'alert'); return; }
  if(indAlertHotkey()) return;   // kursor di pane indikator → alert indikator (js/ind-alert.js)
  openAlertDialog();
}
window.addEventListener('keydown',e=>{
  if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)) return;
  // ⌘⌥H (Ctrl+Alt+H) = Hide/Show all drawings, ala TV — sama dgn tombol mata di rail (js/draw-rail.js).
  if((e.ctrlKey||e.metaKey) && e.altKey && !e.shiftKey && e.code==='KeyH'){ e.preventDefault(); _hd.click(); return; }
  // shortcut drawing ala TradingView — Alt+huruf (Mac ⌥). Pakai e.code (fisik) agar OS/layout-independent.
  if(e.altKey && !e.ctrlKey && !e.metaKey){ const hit=SC_BY_CODE[e.code+(e.shiftKey?'+S':'')]; if(hit){ e.preventDefault(); activateShortcut(hit); return; }
    // ⌥R = reset chart view, ⌥A = add alert (objek terpilih yang punya alert → tab Alert-nya; selain itu
    // alert harga simbol) — sama dgn TV. Rectangle pindah ke ⌥⇧R (TV).
    if(!e.shiftKey && e.code==='KeyR'){ e.preventDefault(); resetChartView(); return; }
    if(!e.shiftKey && e.code==='KeyA'){ e.preventDefault(); altAddAlert(); return; }
    // ⌥P percent · ⌥L logarithmic · ⌥I invert — mode skala harga (js/price-scale.js), ala TV.
    if(!e.shiftKey && e.code==='KeyP'){ e.preventDefault(); togglePriceScaleType('percentage'); return; }
    if(!e.shiftKey && e.code==='KeyL'){ e.preventDefault(); togglePriceScaleType('log'); return; }
    if(!e.shiftKey && e.code==='KeyI'){ e.preventDefault(); togglePriceScaleInvert(); return; }
    if(!e.shiftKey && e.code==='KeyG'){ e.preventDefault(); openGoToDate(); return; }   // ⌥G Go to date (js/go-to-date.js)
    if(!e.shiftKey && e.code==='KeyD'){ e.preventDefault(); toggleDataWin(); return; } }   // ⌥D Data Window (js/data-window.js)
  // Navigasi ala TV (diukur 2026-12-01): ⌥←/⌥→ geser ~30% lebar tampak; ⌥⇧←/⌥⇧→ ke bar pertama
  // yang termuat / bar terbaru.
  if(e.altKey && !e.ctrlKey && !e.metaKey && (e.key==='ArrowLeft'||e.key==='ArrowRight')){
    e.preventDefault(); const dir=e.key==='ArrowRight'?1:-1;
    if(e.shiftKey) jumpChartEdge(dir); else panChartBars(dir*Math.max(1, Math.round(visibleBarCount()*0.3)));
    return;
  }
  // ⌘↑/⌘↓ (Ctrl di Windows) = zoom in/out ~×1,25 per tekan, ala TV.
  if((e.ctrlKey||e.metaKey) && !e.altKey && !e.shiftKey && (e.key==='ArrowUp'||e.key==='ArrowDown')){
    e.preventDefault(); try{ chart.zoomAtCoordinate(e.key==='ArrowUp'?1.25:0.8); }catch(_){} return;
  }
  // undo/redo objek gambar — Ctrl/⌘+Z, redo = Ctrl/⌘+Shift+Z atau Ctrl/⌘+Y
  if(e.ctrlKey||e.metaKey){
    const k=e.key.toLowerCase();
    if(k==='z'){ e.preventDefault(); e.shiftKey?redoDraw():undoDraw(); return; }
    if(k==='y'){ e.preventDefault(); redoDraw(); return; }
    // cheat-sheet shortcut (js/shortcuts-help.js)
    if(e.key==='/'){ e.preventDefault(); toggleShortcutsHelp(); return; }
    // copy/paste objek gambar (js/draw-copy-paste.js). Teks yang sedang terseleksi menang:
    // menyalin harga dari panel trades tak boleh berubah jadi menyalin objek gambar.
    if(k==='c'){ let sel=''; try{ sel=String(getSelection()||''); }catch(_){}
      if(sel.trim()) return;
      if(copyOverlay()) e.preventDefault(); return; }
    if(k==='v'){ const p=pastePoint(); if(p && pasteOverlayAt(p.x,p.y)) e.preventDefault(); return; }
    // Group / Ungroup (js/draw-groups.js). Hanya dicegat bila berlaku — selain itu tetap
    // "find next/previous" milik browser.
    if(k==='g'){ if(grpHotkey(e.shiftKey)) e.preventDefault(); return; }
  }
  // Ketik DIGIT → buka dialog "Change interval" (konfirmasi, bukan ganti TF langsung).
  // Ketik HURUF / '/' → symbol search. Digit vs huruf → tak ada tabrakan namespace.
  // Ctrl/⌘ + huruf/digit = shortcut browser (⌘R refresh, ⌘L address bar, dst) → jangan intersepsi.
  if(!e.ctrlKey && !e.metaKey){
    if(e.key==='?'){ e.preventDefault(); openShortcutsHelp(); return; }   // cheat-sheet (js/shortcuts-help.js)
    // Shift+F = fullscreen on/off, ala TV (huruf lain tetap symbol search).
    if(e.shiftKey && !e.altKey && e.code==='KeyF'){ e.preventDefault(); toggleFullscreen(); return; }
    if(e.key>='0' && e.key<='9'){ e.preventDefault(); openIntervalDialog(e.key); return; }
    if(!e.altKey && (e.key==='/' || /^[a-zA-Z]$/.test(e.key))){
      e.preventDefault();
      const seed = e.key==='/' ? '' : e.key;
      try{ openIpick(); const q=$('#ipickQ'); if(q){ q.value=seed; renderIpick(seed); } }catch(_){}
      return;
    }
  }
  // Panah ala TradingView (diverifikasi di TV 2026-12-01): ←/→ = GESER chart 1 bar, bukan replay.
  // Replay dikendalikan Shift+→ (maju) / Shift+↓ (play/pause) — HANYA saat sudah di mode Replay;
  // di luar replay keduanya tak berbuat apa-apa (TV tak punya hotkey MASUK replay, cuma tombol).
  // Tambahan Luna (TV tak punya): Shift+← mundur 1 bar, Space = play/pause di dalam replay (di luar replay
  // Space = simbol berikutnya, seperti TV).
  const plainNav = !e.ctrlKey && !e.metaKey && !e.altKey;
  // Drawing terpilih + panah = geser drawing (1 bar / 1 tick), chart diam — ala TV. Pengecualian:
  // Shift+→/←/↓ di dalam replay tetap milik replay (step / play).
  const ARROW={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
  if(plainNav && ARROW && !(e.shiftKey && replayMode && e.key!=='ArrowUp')
     && nudgeSelectedDrawings(ARROW[0], ARROW[1])){ e.preventDefault(); return; }
  if(plainNav && e.shiftKey && (e.key==='ArrowRight'||e.key==='ArrowLeft'||e.key==='ArrowDown')){
    if(!replayMode) return;
    e.preventDefault();
    if(e.key==='ArrowRight') step(1); else if(e.key==='ArrowLeft') step(-1); else togglePlay();
  }
  else if(plainNav && (e.key==='ArrowRight'||e.key==='ArrowLeft')){ e.preventDefault(); panChartBars(e.key==='ArrowRight'?1:-1); }
  // Space / Shift+Space = simbol berikut / sebelumnya di watchlist (diuji di TV 2026-12-01).
  // Di dalam Bar Replay Space tetap play/pause (tambahan Luna): ganti simbol di tengah replay merusak sesi.
  else if(e.key===' ' && plainNav){ e.preventDefault(); if(replayMode) togglePlay(); else wlStepSymbol(e.shiftKey?-1:1); }
  else if((e.key==='Delete'||e.key==='Backspace') && msCount()>1){ e.preventDefault(); msDeleteSelected(); }   // js/draw-multi-select.js
  else if(e.key==='Delete'||e.key==='Backspace'){ const id=selectedId||hoverId; if(id){ e.preventDefault(); if(blockedByLock(id)) return; try{chart.removeOverlay(id);}catch(_){} } }
  else if(e.key==='Escape'){ clearMeasure();
    if(finishInProgressPath()) deselectOverlay();   // TV: Path selesai via Esc → tak terpilih (klik kanan: tetap terpilih)
    else if(!cancelInProgressDraw()){ msClear(); if(selectedId) deselectOverlay(); } }
  // ('b'/'s' telanjang → submit order dihapus: huruf kini memicu symbol search, bukan eksekusi order)
});

