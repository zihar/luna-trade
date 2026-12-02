// ===================== Data Window (⌥D) — ala TradingView =====================
// Panel kanan (slot yang sama dgn Alerts & Object Tree — membuka satu menutup yang lain) berisi
// nilai bar di bawah crosshair: tanggal/jam (zona chart), OHLC, change, volume, lalu nilai tiap
// indikator aktif per plot (judul figure + warna legend). Kursor di luar chart → bar terakhir,
// sama dgn TV. Render dibatasi satu kali per frame.

let dwIdx = null, dwRaf = 0;
function dataWinOpen(){ const p=$('#dataWinPane'); return !!(p && p.classList.contains('open')); }
function dwEsc(s){ return String(s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]); }
function dwRow(label, val, color){
  return `<div class="dw-row"><span class="dw-lbl">${dwEsc(label)}</span><span class="dw-val"${color?` style="color:${dwEsc(color)}"`:''}>${dwEsc(val)}</span></div>`;
}
function dwNum(v, dec){ return (v==null || !isFinite(v)) ? 'n/a' : (+v).toFixed(dec); }
function dwFigColor(f){ return f.tviColor || f.legColor || ''; }

function renderDataWin(){
  dwRaf = 0;
  const body = $('#dataWinBody'); if(!body || !dataWinOpen()) return;
  let dl = []; try{ dl = chart.getDataList(); }catch(_){}
  if(!dl.length){ body.innerHTML = '<div class="dw-empty">No data</div>'; return; }
  const i = (dwIdx!=null && dwIdx>=0 && dwIdx<dl.length) ? dwIdx : dl.length-1;
  const k = dl[i], prev = i>0 ? dl[i-1] : null, dec = priceDecimals();
  let html = `<div class="dw-sec">${dwEsc(dispSym(inst))} · ${dwEsc(currentTF)}</div>`;
  let dt = ''; try{ dt = crosshairDate(k.timestamp); }catch(_){}
  html += dwRow('Date', dt);
  const up = k.close >= k.open, oc = up ? 'var(--up,#089981)' : 'var(--down,#f23645)';
  html += dwRow('Open', dwNum(k.open, dec), oc) + dwRow('High', dwNum(k.high, dec), oc)
        + dwRow('Low', dwNum(k.low, dec), oc) + dwRow('Close', dwNum(k.close, dec), oc);
  if(prev){ const ch = k.close - prev.close, pc = prev.close ? ch/prev.close*100 : 0;
    html += dwRow('Change', (ch>=0?'+':'')+ch.toFixed(dec)+' ('+(pc>=0?'+':'')+pc.toFixed(2)+'%)', ch>=0?'var(--up,#089981)':'var(--down,#f23645)'); }
  if(k.volume!=null) html += dwRow('Vol', String(Math.round(+k.volume)));
  // indikator aktif: satu seksi per indikator, satu baris per plot yang punya judul
  Object.keys(typeof activeInd!=='undefined' ? activeInd : {}).forEach(name=>{
    let ind = null; try{ ind = chart.getIndicatorByPaneId(activeInd[name], name); }catch(_){}
    if(!ind) return;
    const r = (ind.result || [])[i] || {}, p = ind.precision!=null ? ind.precision : dec;
    const rows = (ind.figures || []).filter(f=>f.title && f.key && f.key[0]!=='_')
      .map(f=>dwRow(String(f.title).replace(/:\s*$/,''), dwNum(r[f.key], p), dwFigColor(f))).join('');
    html += `<div class="dw-sec">${dwEsc(ind.shortName || name)}</div>` + (rows || '');
  });
  body.innerHTML = html;
}
function dataWinDirty(){ if(dataWinOpen() && !dwRaf) dwRaf = requestAnimationFrame(renderDataWin); }

function setDataWinPane(open){
  const p=$('#dataWinPane'), b=$('#railDataWin'); if(!p || !b) return;
  if(open){ try{ setAlertsPane(false); }catch(_){} try{ setObjTreePane(false); }catch(_){} }
  p.classList.toggle('open', open);
  b.classList.toggle('on', open);
  b.setAttribute('aria-pressed', open?'true':'false');
  try{ localStorage.setItem('br_dataWinPane', open?'1':'0'); }catch(_){}
  if(open) renderDataWin();
}
function toggleDataWin(){ setDataWinPane(!dataWinOpen()); }
$('#railDataWin').onclick = toggleDataWin;
$('#dataWinClose').onclick = () => setDataWinPane(false);
try{
  chart.subscribeAction('onCrosshairChange', (c)=>{
    const idx = c && (c.dataIndex!=null ? c.dataIndex : c.realDataIndex);
    dwIdx = (c && c.paneId && idx!=null && isFinite(idx)) ? Math.round(idx) : null;
    dataWinDirty();
  });
}catch(_){}
$('#chart').addEventListener('mouseleave', ()=>{ dwIdx = null; dataWinDirty(); });
// data berubah (tick, ganti simbol/TF, indikator) → segarkan tanpa menunggu crosshair
setInterval(dataWinDirty, 1000);
try{ if(localStorage.getItem('br_dataWinPane')==='1') setDataWinPane(true); }catch(_){}
