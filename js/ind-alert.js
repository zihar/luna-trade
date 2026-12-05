// ===================== Alert pada indikator (ala TradingView) =====================
// Klik kanan di pane indikator → "Add alert on RSI (14, close) at 55.23…" → dialog: sumber (indikator +
// garisnya), operator (Crossing / Crossing Up / Crossing Down), nilai, interval (= TF chart), trigger
// (sekali / berulang). Dipantau SERVER (indicator_alert.go) — tetap menyala walau Luna ditutup, sama dgn alert harga.
// Riset TV: docs/tv-gap-research-2026-12-03.md ("Alert pada indikator").
//
// Indikator yang bisa dijadikan alert harus punya padanan rumus di server (indDefs, indicator_alert.go);
// daftarnya IND_ALERTABLE di bawah. Menambah indikator = rumus Go + golden test + satu entri di sini.
const IND_ALERTABLE={
  // lines: [key figure, label TV] — yang pertama = default dialog (TV); spec(): calcParams & input yang
  // dibutuhkan server; dec(): desimal nilai; title(sp): judul gaya TV (default "NAMA (p0, src)").
  RSI:{ lines:[['rsi','RSI'],['rsiMa','RSI-based MA']], dec:()=>2,
    spec:(name)=>({ params:effParams(name)||[14,14], src:IND_SRC[indInput(name,'src')]||'close',
      maType:TVI_RSI_MA_TYPES[indInput(name,'maType')]||'SMA' }) },
  // TV: dropdown kedua Histogram (default) / MACD / Signal; judul "MACD (12, 26, close, 9)". Nilainya
  // bersatuan harga → desimal instrumen (TV: "Crossing −0.946" di XAUUSD).
  MACD:{ lines:[['hist','Histogram'],['macd','MACD'],['signal','Signal']], dec:()=>priceDecimals(),
    title:(sp)=>{ const p=sp.params||[]; return `MACD (${p[0]}, ${p[1]}, ${sp.src||'close'}, ${p[2]})`; },
    spec:(name)=>({ params:effParams(name)||[12,26,9], src:IND_SRC[indInput(name,'src')]||'close',
      maType:TVI_MACD_MA_TYPES[indInput(name,'oscType')]||'EMA', sigType:TVI_MACD_MA_TYPES[indInput(name,'sigType')]||'EMA' }) },
  // Stochastic: TV "Stoch (14, 1, 3)", dropdown kedua %K (default) / %D; tanpa input Source (high/low/close).
  STOCH:{ lines:[['k','%K'],['d','%D']], dec:()=>2,
    title:(sp)=>`Stoch (${(sp.params||[]).join(', ')})`,
    spec:(name)=>({ params:effParams(name)||[14,1,3], src:'close' }) },
  // CCI: TV "CCI (20, hlc3)" (judul default), satu garis; Source default hlc3.
  CCI:{ lines:[['cci','CCI']], dec:()=>2,
    spec:(name)=>({ params:effParams(name)||[20], src:IND_SRC[indInput(name,'src')]||'hlc3' }) },
};
const IND_ALERT_CONDS=[['cross','Crossing'],['up','Crossing Up'],['down','Crossing Down']];
const IND_ALERT_COND_LABEL=Object.fromEntries(IND_ALERT_CONDS);

// Judul indikator gaya TV: "RSI (14, close)". Dipakai dialog, daftar alert, dan notifikasi.
function indAlertTitle(sp){
  if(!sp) return 'Indicator';
  const d=IND_ALERTABLE[sp.name]; if(d&&d.title) return d.title(sp);
  const p=(sp.params||[])[0];
  return `${sp.name}${p!=null?` (${p}, ${sp.src||'close'})`:''}`;
}
function indAlertLineLabel(sp){
  const d=sp&&IND_ALERTABLE[sp.name]; const l=d&&d.lines.find(x=>x[0]===sp.line);
  return l&&l[0]!==d.lines[0][0] ? ` · ${l[1]}` : '';   // garis utama tak perlu disebut
}
function indAlertFmt(sp, v){ const d=sp&&IND_ALERTABLE[sp.name]; return (+v).toFixed(d?d.dec():2); }
// "RSI (14, close) Crossing 30.00" — dipakai daftar alert (alertTitle, js/forming-candle.js)
function indAlertText(a){
  return `${indAlertTitle(a.ind)}${indAlertLineLabel(a.ind)} ${IND_ALERT_COND_LABEL[a.cond]||'Crossing'} ${indAlertFmt(a.ind, a.value)}`;
}
// pesan notifikasi TV: "RSI (14, close) Crossing 30.00 on XAUUSD, M5"
function indAlertMsg(a){ return `${indAlertText(a)} on ${dispSym(a.sym)}, ${a.gran}`; }

// ---- pane di bawah kursor: dicatat dari crosshair (mesin chart sendiri yang tahu batas pane) ----
let iaCrossPane=null;
try{ chart.subscribeAction('onCrosshairChange', (c)=>{ iaCrossPane=(c&&c.paneId)||null; }); }catch(_){}
// Indikator alertable di pane yang diklik + nilainya di posisi kursor. null = bukan pane indikator alertable.
function indAlertAt(clientX, clientY){
  const pid=iaCrossPane; if(!pid || pid==='candle_pane') return null;
  const name=Object.keys(activeInd).find(n=>activeInd[n]===pid && IND_ALERTABLE[n]); if(!name) return null;
  const rect=$('#chart').getBoundingClientRect();
  let c=null; try{ c=chart.convertFromPixel({x:clientX-rect.left, y:clientY-rect.top}, {paneId:pid, absolute:true}); }catch(_){}
  if(Array.isArray(c)) c=c[0];
  const v=c&&c.value; if(v==null||!isFinite(v)) return null;
  return {name, value:v};
}
function indAlertSpec(name, line){ const d=IND_ALERTABLE[name]; return Object.assign({name, line:line||d.lines[0][0]}, d.spec(name)); }
// item menu klik kanan (js/context-menu.js)
function indAlertMenuItem(hit){
  const sp=indAlertSpec(hit.name);
  return {label:`🔔 Add alert on ${indAlertTitle(sp)} at ${indAlertFmt(sp, hit.value)}…`, kbd:'⌥A', fn:()=>openIndAlertDialog(hit.name, hit.value)};
}

// ---- dialog ----
let iaModal=null;
function iaBuild(){
  if(iaModal) return iaModal;
  iaModal=document.createElement('div'); iaModal.className='dmodal-scrim'; iaModal.id='indAlertModal';
  iaModal.innerHTML=`<div class="dmodal" role="dialog" aria-modal="true" aria-label="Create alert">
    <div class="dm-head"><span class="dm-title">Create alert on <b class="ia-inst">—</b></span><button class="dm-x ia-close" title="Close" aria-label="Close">✕</button></div>
    <div class="dm-body">
      <div class="pp-lbl">Condition</div>
      <div class="ia-row"><select class="ia-src" aria-label="Source"></select><select class="ia-line" aria-label="Plot"></select></div>
      <div class="ia-row"><select class="ia-cond" aria-label="Operator">${IND_ALERT_CONDS.map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></div>
      <div class="pp-lbl am-gap">Value</div>
      <input type="number" step="any" class="ia-val" aria-label="Alert value">
      <div class="pp-lbl am-gap">Interval</div>
      <div class="am-cond ia-tf">Same as chart</div>
      <div class="pp-lbl am-gap">Trigger</div>
      <div class="ia-row"><select class="ia-trig" aria-label="Trigger">${ALERT_TRIG_OPTIONS}</select></div>
    </div>
    <div class="dm-foot"><button class="dm-ghost ia-cancel">Cancel</button><button class="dm-close ia-create">Create</button></div>
  </div>`;
  document.body.appendChild(iaModal);
  const q=(s)=>iaModal.querySelector(s);
  q('.ia-close').onclick=closeIndAlertDialog; q('.ia-cancel').onclick=closeIndAlertDialog;
  iaModal.addEventListener('mousedown',e=>{ if(e.target===iaModal) closeIndAlertDialog(); });
  // TV: sesudah sumber diganti, nilai = nilai garis itu saat ini (riset: MACD → nilai histogram terkini)
  // (hanya sumber; ganti garis tak menimpa nilai yang mungkin sudah diketik — perilaku TV-nya belum diriset)
  q('.ia-src').onchange=()=>{ iaFillLines(); iaSetCurrent(); };
  q('.ia-val').addEventListener('keydown',e=>{ if(e.key==='Enter') q('.ia-create').click(); else if(e.key==='Escape') closeIndAlertDialog(); });
  q('.ia-create').onclick=iaSubmit;
  return iaModal;
}
function iaFillLines(){
  const q=(s)=>iaModal.querySelector(s), d=IND_ALERTABLE[q('.ia-src').value];
  q('.ia-line').innerHTML=d.lines.map(([k,l])=>`<option value="${k}">${l}</option>`).join('');
  q('.ia-line').style.display=d.lines.length>1?'':'none';   // TV: dropdown kedua hanya utk indikator multi-garis
}
// nilai terakhir (bar berjalan) garis `line` milik indikator `name` di chart; null bila belum terhitung
function indAlertCurrent(name, line){
  const pid=activeInd[name]; if(pid==null) return null;
  let ind=null; try{ ind=chart.getIndicatorByPaneId(pid, name); }catch(_){}
  const r=ind&&ind.result; if(!r) return null;
  for(let i=r.length-1;i>=0;i--){ const v=r[i]&&r[i][line]; if(v!=null&&isFinite(v)) return v; }
  return null;
}
function iaSetCurrent(){
  const q=(s)=>iaModal.querySelector(s), name=q('.ia-src').value;
  const v=indAlertCurrent(name, q('.ia-line').value); if(v!=null) q('.ia-val').value=indAlertFmt({name}, v);
}
function openIndAlertDialog(name, value){
  const m=iaBuild(), q=(s)=>m.querySelector(s);
  q('.ia-inst').textContent=dispSym(inst);
  const names=Object.keys(activeInd).filter(n=>IND_ALERTABLE[n]);
  if(!names.includes(name)) names.unshift(name);
  q('.ia-src').innerHTML=names.map(n=>`<option value="${n}">${indAlertTitle(indAlertSpec(n))}</option>`).join('');
  q('.ia-src').value=name; iaFillLines();
  q('.ia-cond').value='cross'; q('.ia-trig').value='once';
  q('.ia-val').value=indAlertFmt({name}, value);
  q('.ia-tf').textContent=`Same as chart (${(typeof TF_HUMAN!=='undefined'&&TF_HUMAN[currentTF])||currentTF})`;
  m.classList.add('show'); setTimeout(()=>q('.ia-val').focus(),0);
}
function closeIndAlertDialog(){ if(iaModal) iaModal.classList.remove('show'); }
async function iaSubmit(){
  const q=(s)=>iaModal.querySelector(s);
  const v=q('.ia-val').value.trim();
  if(v==='' || !isFinite(+v)){ setStatus('Enter a valid value.',true); return; }
  const a=await createIndAlert(indAlertSpec(q('.ia-src').value, q('.ia-line').value), q('.ia-cond').value, +v, q('.ia-trig').value);
  if(a){ closeIndAlertDialog(); toast('Alert created: '+indAlertText(a),'success'); }
  else setStatus('Could not create alert. Try again.',true);
}
async function createIndAlert(spec, cond, value, trig){
  askAlertNotifPerm();
  try{
    const r=await fetch('/api/alerts',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({instrument:inst, cond, ind:spec, gran:currentTF, value, trig})});
    if(!r.ok) return null;
    const a=await r.json();
    const row={id:a.id, sym:a.instrument, price:0, triggeredAt:null, oid:null, cond:a.cond, drawId:'',
      ind:a.ind, gran:a.gran, value:a.value, trig:a.trig};
    alerts.push(row);
    track('alert',{inst, ind:spec.name}); renderAlertList(); drawAlertLines(); return row;
  }catch(e){ return null; }
}

// Garis alert di pane indikatornya (TV menggambar ambang alert di pane yang sama). Hanya utk alert simbol
// & TF yang sedang tampil, dan bila indikatornya masih ada di chart.
function indAlertPane(a){
  if(!a.ind || a.sym!==inst || a.gran!==currentTF) return null;
  const pid=activeInd[a.ind.name]; return pid && pid!=='candle_pane' ? pid : null;
}

// ⌥A dgn kursor di pane indikator = alert pada indikator itu (TV) — dipanggil altAddAlert (js/keyboard.js).
let iaPtr=null;
$('#chart').addEventListener('mousemove',e=>{ iaPtr={x:e.clientX, y:e.clientY}; });
$('#chart').addEventListener('mouseleave',()=>{ iaPtr=null; });
function indAlertHotkey(){
  const hit=iaPtr && indAlertAt(iaPtr.x, iaPtr.y); if(!hit) return false;
  openIndAlertDialog(hit.name, hit.value); return true;
}
