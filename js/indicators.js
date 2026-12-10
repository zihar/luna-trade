// ===================== indikator teknikal (ƒx) =====================
// Indikator bawaan KLineCharts di chart UTAMA. Overlay (MA/EMA/BOLL) numpang di pane
// candle; osilator (VOL/MACD/RSI) di sub-pane sendiri. Parameter (calcParams) bisa diedit
// per-indikator via skema `params` di IND_DEFS + editor gear ⚙ (default = default library).
// `params.extra`: input tambahan ala TV (Source, tipe MA, offset, …) — TIDAK masuk calcParams (param
// tersimpan lama tetap sah), disimpan di indOpts[name].inputs {id: nilai} & dibawa ke chart sebagai
// extendData.inputs (dibaca tviIn di js/ind-tv.js). `leg:true` = tampil di legend bila bukan default.
const IND_SRC=['open','high','low','close','hl2','hlc3','ohlc4','hlcc4'];   // = TVI_SRC_ALL
const indSrcIn=(def)=>({id:'src', type:'select', label:'Source', options:IND_SRC, def, leg:true});
const indOffIn={id:'offset', type:'number', label:'Offset', def:0, min:-500, max:500, step:1};
const IND_DEFS=[
  // default length 9 = TV "Moving Average Simple/Exponential" (list tetap bisa banyak periode).
  {name:'MA',   label:'MA — Moving Average',       desc:'Trend-following average', overlay:true,
    params:{kind:'list', label:'Period', def:[9], min:1, max:400, step:1, extra:[indSrcIn(3), indOffIn]}},
  {name:'EMA',  label:'EMA — Exp. Moving Average', desc:'Weighted recent-price average', overlay:true,
    params:{kind:'list', label:'Period', def:[9], min:1, max:400, step:1, extra:[indSrcIn(3), indOffIn]}},
  // BOLL & VOL versi TradingView (js/ind-tv.js): warna/fill TV; VOL ver 2 = skema [MA on, MA Length].
  {name:'BOLL', short:'BB', label:'BB — Bollinger Bands', desc:'Volatility bands ±σ', overlay:true,
    params:{kind:'fixed', fields:[
      {label:'Period', def:20, min:1, max:400, step:1},
      {label:'StdDev', def:2,  min:0.1, max:10, step:0.1}],
      extra:[{id:'maType', type:'select', label:'Basis MA Type', options:['SMA','EMA','SMMA (RMA)','WMA'], def:0, leg:true}, indSrcIn(3), indOffIn]}},
  // Keltner Channels versi TradingView (js/ind-tv.js).
  {name:'KC', short:'KC', label:'KC — Keltner Channels', desc:'EMA ± ATR envelope', overlay:true,
    params:{kind:'fixed', fields:[
      {label:'Length',     def:20, min:1, max:400, step:1},
      {label:'Multiplier', def:2,  min:0.1, max:50, step:0.1}],
      extra:[indSrcIn(3),
        {id:'useEma', type:'bool', label:'Use Exponential MA', def:1},
        {id:'bandStyle', type:'select', label:'Bands Style', options:['Average True Range','True Range','Range'], def:0},
        {id:'atrLen', type:'number', label:'ATR Length', def:10, min:1, max:400, step:1}]}},
  // Pivot Points Standard versi TradingView (js/ind-tv.js).
  {name:'PIVOT', short:'Pivots', label:'Pivot Points Standard', desc:'Support/resistance from prior period H/L/C', overlay:true,
    params:{kind:'fixed', fields:[{label:'Number of Pivots Back', def:15, min:1, max:200, step:1}],
      // options = indeks tersimpan (Woodie & DM di belakang, pilihan lama tak bergeser); order = urutan tampil TV.
      extra:[{id:'type', type:'select', label:'Type', options:['Traditional','Fibonacci','Classic','Camarilla','Woodie','DM'],
          order:[0,1,4,2,5,3], def:0, leg:true},
        {id:'tf', type:'select', label:'Pivots Timeframe', options:['Auto','Daily','Weekly','Monthly','Yearly'], def:0, leg:true}]}},
  // Donchian Channels versi TradingView (js/ind-tv.js).
  {name:'DC', short:'DC', label:'DC — Donchian Channels', desc:'Highest high / lowest low channel', overlay:true,
    params:{kind:'fixed', fields:[{label:'Length', def:20, min:1, max:400, step:1}], extra:[indOffIn]}},
  // VWAP versi TradingView (js/ind-tv.js): anchor Session = hari dagang FX 17:00 NY.
  {name:'VWAP', label:'VWAP — Volume Weighted Average Price', desc:'Anchored VWAP + std-dev bands', overlay:true,
    params:{kind:'controls', controls:[
      {type:'select', label:'Anchor Period', options:['Session','Week','Month','Quarter','Year'], def:0},
      {type:'select', label:'Source', options:['close','hl2','hlc3','ohlc4'], def:2},
      {type:'bool',   label:'Band #1', def:1}, {type:'number', label:'Band #1 Multiplier', def:1, min:0.1, max:10, step:0.1},
      {type:'bool',   label:'Band #2', def:0}, {type:'number', label:'Band #2 Multiplier', def:2, min:0.1, max:10, step:0.1},
      {type:'bool',   label:'Band #3', def:0}, {type:'number', label:'Band #3 Multiplier', def:3, min:0.1, max:10, step:0.1},
    ], extra:[
      {id:'bandMode', type:'select', label:'Bands Calculation Mode', options:['Standard Deviation','Percentage'], def:0},
      {id:'hide1d', type:'bool', label:'Hide VWAP on 1D or Above', def:1}]}},
  // Supertrend versi TradingView (js/ind-tv.js).
  {name:'SUPERTREND', short:'Supertrend', label:'Supertrend', desc:'ATR trend-following stop', overlay:true,
    params:{kind:'fixed', fields:[
      {label:'ATR Length', def:10, min:1, max:400, step:1},
      {label:'Factor',     def:3,  min:0.1, max:50, step:0.1}]}},
  // Ichimoku Cloud versi TradingView (js/ind-tv.js).
  {name:'ICHIMOKU', short:'Ichimoku', label:'Ichimoku Cloud', desc:'Conversion/Base, cloud projected ahead', overlay:true,
    params:{kind:'fixed', fields:[
      {label:'Conversion Line Length', def:9,  min:1, max:400, step:1},
      {label:'Base Line Length',       def:26, min:1, max:400, step:1},
      {label:'Leading Span B Length',  def:52, min:1, max:400, step:1},
      {label:'Lagging Span',           def:26, min:1, max:400, step:1}]}},
  // Parabolic SAR versi TradingView (js/ind-tv.js) — tanda silang.
  {name:'SAR', short:'ParabolicSAR', label:'Parabolic SAR', desc:'Stop and reverse trailing points', overlay:true,
    params:{kind:'fixed', fields:[
      {label:'Start',     def:0.02, min:0.001, max:1, step:0.01},
      {label:'Increment', def:0.02, min:0.001, max:1, step:0.01},
      {label:'Max Value', def:0.2,  min:0.01,  max:1, step:0.01}]}},
  {name:'VOL',  short:'Vol', label:'VOL — Volume', desc:'Tick volume per bar', overlay:false, ver:2, dec:0,
    params:{kind:'controls', controls:[
      {type:'bool',   label:'Volume MA', def:0},
      {type:'number', label:'MA Length', def:20, min:1, max:400, step:1}],
      extra:[{id:'prevClose', type:'bool', label:'Color based on previous close', def:0}]}},
  // MACD versi TradingView (js/ind-tv.js): histogram = MACD − Signal, 4 warna.
  {name:'MACD', label:'MACD — Moving Average Convergence Divergence', desc:'Momentum: EMA 12/26, signal 9', overlay:false, priceUnits:true,
    params:{kind:'fixed', fields:[
      {label:'Fast Length',      def:12, min:1, max:400, step:1},
      {label:'Slow Length',      def:26, min:1, max:400, step:1},
      {label:'Signal Smoothing', def:9,  min:1, max:400, step:1}],
      extra:[indSrcIn(3),
        {id:'oscType', type:'select', label:'Oscillator MA Type', options:['EMA','SMA'], def:0, leg:true},
        {id:'sigType', type:'select', label:'Signal Line MA Type', options:['EMA','SMA'], def:0, leg:true}]}},
  // ver 2: RSI versi TradingView (js/ind-tv.js) — param [Length, MA Length], bukan list 3 periode.
  {name:'RSI',  label:'RSI — Relative Strength Index', desc:'Momentum oscillator 0–100 (Wilder)', overlay:false, ver:2,
    params:{kind:'fixed', fields:[
      {label:'Length',    def:14, min:1, max:400, step:1},
      {label:'MA Length', def:14, min:1, max:400, step:1}],
      extra:[indSrcIn(3), {id:'maType', type:'select', label:'MA Type', options:['SMA','EMA','SMMA (RMA)','WMA'], def:0, leg:true}]}},
  // Stochastic versi TradingView (js/ind-tv.js).
  {name:'STOCH', short:'Stoch', label:'Stochastic', desc:'Momentum %K/%D, bands 80/20', overlay:false,
    params:{kind:'fixed', fields:[
      {label:'%K Length',    def:14, min:1, max:400, step:1},
      {label:'%K Smoothing', def:1,  min:1, max:400, step:1},
      {label:'%D Smoothing', def:3,  min:1, max:400, step:1}]}},
  // Stochastic RSI versi TradingView (js/ind-tv.js).
  {name:'STOCHRSI', short:'Stoch RSI', label:'Stochastic RSI', desc:'Stochastic of RSI, bands 80/20', overlay:false,
    params:{kind:'fixed', fields:[
      {label:'K',                 def:3,  min:1, max:400, step:1},
      {label:'D',                 def:3,  min:1, max:400, step:1},
      {label:'RSI Length',        def:14, min:1, max:400, step:1},
      {label:'Stochastic Length', def:14, min:1, max:400, step:1}],
      extra:[indSrcIn(3)]}},
  // Money Flow Index versi TradingView (js/ind-tv.js) — volume = tick volume OANDA.
  {name:'MFI', label:'MFI — Money Flow Index', desc:'Volume-weighted RSI, bands 80/20', overlay:false,
    params:{kind:'fixed', fields:[{label:'Length', def:14, min:1, max:400, step:1}], extra:[indSrcIn(5)]}},
  // ATR versi TradingView (js/ind-tv.js).
  {name:'ATR', label:'ATR — Average True Range', desc:'Volatility: smoothed true range', overlay:false, priceUnits:true, legParams:true,
    params:{kind:'controls', controls:[
      {type:'number', label:'Length', def:14, min:1, max:400, step:1},
      {type:'select', label:'Smoothing', options:['RMA','SMA','EMA','WMA'], def:0}]}},
  // CCI / Williams %R / OBV versi TradingView (js/ind-tv.js) — menimpa bawaan KLineCharts.
  {name:'CCI', label:'CCI — Commodity Channel Index', desc:'Deviation from mean, bands ±100', overlay:false,
    params:{kind:'fixed', fields:[{label:'Length', def:20, min:1, max:400, step:1}], extra:[indSrcIn(5)]}},
  {name:'WR', short:'%R', label:'Williams %R', desc:'Williams Percent Range, bands −20/−80', overlay:false,
    params:{kind:'fixed', fields:[{label:'Length', def:14, min:1, max:400, step:1}]}},
  {name:'OBV', label:'OBV — On Balance Volume', desc:'Cumulative signed volume', overlay:false, dec:0},
  // DMI/ADX versi TradingView (js/ind-tv.js) — menimpa bawaan KLineCharts.
  {name:'DMI', label:'DMI — Directional Movement Index (ADX)', desc:'Trend strength: ADX, +DI, −DI', overlay:false,
    params:{kind:'fixed', fields:[
      {label:'DI Length',     def:14, min:1, max:400, step:1},
      {label:'ADX Smoothing', def:14, min:1, max:400, step:1}]}},
  {name:'QT', label:'QT Fractal — Quarterly Theory', desc:'Quarterly Theory fractal', overlay:true,
    params:{kind:'controls', controls:[
      {type:'select', label:'Level', options:['Auto (by TF)','Session','Daily','Weekly','Monthly'], def:0},
      {type:'number', label:'Cycles', def:4, min:1, max:20, step:1},
      {type:'bool',   label:'Fill',   def:0},
      {type:'bool',   label:'Label',  def:1},
    ]}},
];
const activeInd={};   // name -> paneId ('candle_pane' utk overlay, id sub-pane utk osilator)
const indParams={};   // name -> calcParams[] efektif (kosong/absen = pakai default skema)
// name -> {style:{<figureKey|~fill>:{hidden,color,width,colors}}} — tab Style editor (ala TV).
// Dibawa ke chart sebagai extendData (dibaca lapisan Style di js/ind-tv.js).
const indOpts={};
function indExt(name){ const o=indOpts[name]||{}; return { style: Object.assign({}, o.style||{}), inputs: Object.assign({}, o.inputs||{}) }; }   // objek BARU → KLC anggap berubah
function indExtraDefs(name){ const d=indDef(name); return (d&&d.params&&d.params.extra)||[]; }
function indInput(name,id){ const o=indOpts[name]; const v=o&&o.inputs&&o.inputs[id]; if(v!=null) return v;
  const c=indExtraDefs(name).find(x=>x.id===id); return c?c.def:null; }
// nilai = default → key dihapus (yang tersimpan hanya yang diubah).
function setIndInput(name,id,v){
  const c=indExtraDefs(name).find(x=>x.id===id); if(!c) return;
  const o=indOpts[name]||(indOpts[name]={}); const inp=o.inputs||(o.inputs={});
  if(v===c.def) delete inp[id]; else inp[id]=v;
  if(!Object.keys(inp).length) delete o.inputs;
  applyIndOpts(name);
  try{ renderIndLegends(); }catch(e){}   // teks param legend (Source/tipe MA) ikut berubah
}
// tampil = tak di-hide (mata legend) DAN TF aktif lolos aturan Visibility on intervals (tab Visibility).
function indVisible(name){ return !hiddenInd[name] && tfVisRuleOk(indOpts[name]&&indOpts[name].tfv); }
function applyIndVisible(name){
  if(activeInd[name]==null) return;
  try{ chart.overrideIndicator({name, visible:indVisible(name)}, activeInd[name]); }catch(e){}
  const el=indLegendWrap && indLegendWrap.querySelector('.ind-leg[data-leg="'+name+'"]');
  if(el){ el.classList.toggle('hidden', !indVisible(name)); el.classList.toggle('tf-off', !hiddenInd[name] && !indVisible(name)); }
}
function applyIndsVisibility(){ Object.keys(activeInd).forEach(applyIndVisible); try{ updateIndLegendValues(null); }catch(e){} }
function setIndTfVis(name, v){
  const n=normTfVis(v); const o=indOpts[name]||(indOpts[name]={});
  if(n) o.tfv=n; else delete o.tfv;
  applyIndVisible(name); persistInd(); try{ updateIndLegendValues(null); }catch(e){}
}
function indStyleOf(name,key){ const o=indOpts[name]; return (o&&o.style&&o.style[key])||null; }
function indDef(name){ return IND_DEFS.find(d=>d.name===name); }
function defParams(name){ const d=indDef(name); if(!d||!d.params) return null;
  if(d.params.kind==='controls') return d.params.controls.map(c=>c.def);
  return d.params.kind==='list' ? d.params.def.slice() : d.params.fields.map(f=>f.def); }
function effParams(name){ const p=indParams[name]; return (p&&p.length) ? p.slice() : defParams(name); }
// `ver` = versi skema param per-indikator (absen = 1). Param tersimpan dari versi lain (mis. RSI
// lama [6,12,24] sebelum versi TV) tak bermakna di skema baru → dibuang ke default.
function indVer(name){ const d=indDef(name); return (d&&d.ver)||1; }
function persistInd(){ try{ localStorage.setItem('br_indicators',
  JSON.stringify(Object.keys(activeInd).map(n=>({name:n, ver:indVer(n), calcParams:indParams[n]||null, hidden:!!hiddenInd[n], opts:indOpts[n]||null})))); }catch(e){} }
function savedInd(){ try{ const a=JSON.parse(localStorage.getItem('br_indicators')||'[]'); if(!Array.isArray(a)) return [];
  return a.map(el=>{ if(typeof el==='string') return {name:el, calcParams:null, hidden:false, opts:null};
    const same=(el.ver||1)===indVer(el.name);   // skema lain → param & style (key figure bisa beda) ke default
    return {name:el.name, calcParams:(same && el.calcParams)||null, hidden:!!el.hidden, opts:(same && el.opts && typeof el.opts==='object') ? el.opts : null}; }).filter(x=>x&&x.name); }catch(e){ return []; } }
function addInd(name){
  const def=indDef(name); if(!def||activeInd[name]) return;
  try{
    const cp=effParams(name);
    const val = cp ? {name, calcParams:cp, extendData:indExt(name)} : {name, extendData:indExt(name)};
    const pid = def.overlay ? chart.createIndicator(val, true, {id:'candle_pane'}) : chart.createIndicator(val);
    activeInd[name] = def.overlay ? 'candle_pane' : pid;   // overlay: paneId candle konstan; sub-pane: id dinamis
    if(cp) indParams[name]=cp.slice();
    try{ renderIndLegends(); }catch(e){}
  }catch(e){}
}
function setIndParams(name, calcParams){
  indParams[name]=calcParams.slice();
  try{ chart.overrideIndicator({name, calcParams}, activeInd[name]); }catch(e){}
  persistInd();
}
// patch Style satu figure/fill. Nilai null/'' = kembali ke default (key dihapus) supaya tersimpan
// hanya yang memang diubah.
function setIndStyle(name, key, patch){
  const o=indOpts[name]||(indOpts[name]={}); const st=o.style||(o.style={});
  const cur=Object.assign({}, st[key]||{});
  Object.keys(patch).forEach(k=>{ const v=patch[k];
    if(v==null || v===false || v==='') delete cur[k];
    else if(k==='colors'){ const c=Object.assign({}, cur.colors||{}, v); Object.keys(c).forEach(ck=>{ if(!c[ck]) delete c[ck]; }); if(Object.keys(c).length) cur.colors=c; else delete cur.colors; }
    else cur[k]=v; });
  if(Object.keys(cur).length) st[key]=cur; else delete st[key];
  applyIndOpts(name);
}
function applyIndOpts(name){
  if(activeInd[name]!=null){ try{ chart.overrideIndicator({name, extendData:indExt(name)}, activeInd[name]); }catch(e){} }
  applyIndVisible(name);   // Reset bisa menghapus aturan Visibility
  persistInd();
  [0,60,250].forEach(ms=>setTimeout(()=>{ try{ updateIndLegendValues(null); }catch(e){} }, ms));   // calc ulang async
}
function removeInd(name){
  const pid=activeInd[name]; if(pid==null) return;
  try{ chart.removeIndicator(pid, name); }catch(e){}
  delete activeInd[name];
  delete hiddenInd[name]; try{ renderIndLegends(); }catch(e){}
}
function removeAllInd(){
  Object.keys(activeInd).forEach(removeInd);
  persistInd(); updateIndBadge(); try{ renderIndModalState(); renderIndLegends(); }catch(e){}
}
function updateIndBadge(){
  const n=Object.keys(activeInd).length, b=$('#indBadge'), btn=$('#indBtn');
  if(b){ b.textContent=n; b.hidden=(n===0); }
  if(btn) btn.classList.toggle('on', n>0);
}
// ===== legend on-chart per-indikator (ala TradingView) =====
// Dibangun HTML overlay penuh (legend indikator native dimatikan via styles). Nilai live &
// posisi pane dibaca lewat API publik klinecharts 9.8.10 (getIndicatorByPaneId/getSize),
// semua try/catch → gagal = degradasi anggun (angka/posisi diabaikan, kontrol tetap jalan).
const hiddenInd={};   // name -> true bila plot di-hide (pane tetap ada)
let indLegendWrap=null;
function ensureIndLegendWrap(){
  if(indLegendWrap && indLegendWrap.isConnected) return indLegendWrap;
  const host=document.getElementById('chart'); if(!host) return null;
  indLegendWrap=document.createElement('div'); indLegendWrap.className='ind-legends';
  host.appendChild(indLegendWrap); return indLegendWrap;
}
function indLegPaneId(name){ return activeInd[name]; }   // 'candle_pane' utk overlay; id sub-pane utk osilator
function legParamsText(name){ const p=effParams(name); const d=indDef(name);
  if(!p||!p.length) return '';
  // input tambahan (leg:true) yang diubah dari default ikut tampil ("RSI 14 14 hlc3 EMA").
  const ex=indExtraDefs(name).filter(c=>c.leg).map(c=>{ const v=indInput(name,c.id); return v===c.def ? null : c.type==='select' ? c.options[v] : v; }).filter(x=>x!=null);
  if(d.params && d.params.kind==='controls'){
    // default: params non-numerik (QT) tak ditampilkan. legParams:true → tampil ala TV ("ATR 14 RMA").
    if(!d.legParams) return '';
    return d.params.controls.map((c,i)=> c.type==='select' ? c.options[p[i]] : c.type==='bool' ? null : p[i]).filter(x=>x!=null).concat(ex).join(' ');
  }
  return p.concat(ex).join(' '); }
function renderIndLegends(){
  const wrap=ensureIndLegendWrap(); if(!wrap) return;
  const names=Object.keys(activeInd);
  wrap.innerHTML=names.map(name=>{
    const d=indDef(name); const hid=!!hiddenInd[name], off=!hid && !indVisible(name);
    return `<div class="ind-leg${hid||off?' hidden':''}${off?' tf-off':''}" data-leg="${name}"${off?' title="Hidden on this interval (Visibility settings)"':''}>`+
      `<div class="ind-leg-head">`+
        `<span class="ind-leg-name">${d?(d.short||d.name):name}</span>`+   // short: nama legend ala TV (mis. Stoch)
        `<span class="ind-leg-params">${legParamsText(name)}</span>`+
        `<span class="ind-leg-vals"></span>`+
        `<span class="ind-leg-btns">`+
          `<button class="ind-leg-btn leg-eye" data-leg-act="eye" title="${hid?'Show':'Hide'}" aria-label="${hid?'Show':'Hide'}">${hid?EYEOFF_SVG:EYE_SVG}</button>`+
          `<button class="ind-leg-btn leg-gear" data-leg-act="gear" title="Settings" aria-label="Settings">${GEAR_SVG}</button>`+   // tanpa param (OBV) tetap ada: tab Style
          `<button class="ind-leg-btn leg-rm" data-leg-act="rm" title="Remove" aria-label="Remove">${XMARK_SVG}</button>`+
        `</span>`+
      `</div>`+
    `</div>`;
  }).join('');
  wrap.querySelectorAll('.ind-leg').forEach(el=>{
    const name=el.dataset.leg;
    el.querySelectorAll('[data-leg-act]').forEach(btn=>btn.onclick=(ev)=>{
      ev.stopPropagation();
      const act=btn.dataset.legAct;
      if(act==='gear') openIndEditor(name);
      else if(act==='eye') toggleIndVisible(name);
      else if(act==='rm'){ removeInd(name); persistInd(); updateIndBadge(); try{ renderIndModalState(); }catch(e){} }
    });
  });
  positionIndLegends();
  try{ updateIndLegendValues(null); }catch(e){}
  requestAnimationFrame(()=>{ try{ positionIndLegends(); }catch(e){} });
  // calc KLineCharts tak sinkron: tepat sesudah createIndicator result masih kosong → nilai legend
  // baru muncul saat crosshair bergerak. Isi ulang begitu hasil siap (TV: nilai langsung tampil).
  [60,250,800].forEach(ms=>setTimeout(()=>{ try{ updateIndLegendValues(null); }catch(e){} }, ms));
}
function positionIndLegends(){
  const wrap=indLegendWrap; if(!wrap) return;
  // overlay indikator (candle pane) di-stack di bawah baris info instrumen (top ~30px).
  // osilator: top = top pane-nya (getSize('root')). Fallback: sembunyikan bila getSize gagal.
  // ponsel: OHLC menempati baris kedua (chart-legend.js) → legend indikator turun satu baris
  let overlayTop=(typeof chartLegendStacked!=='undefined' && chartLegendStacked) ? 48 : 30;
  wrap.querySelectorAll('.ind-leg').forEach(el=>{
    const name=el.dataset.leg; const pid=indLegPaneId(name); const d=indDef(name);
    if(d && d.overlay){ el.style.top=overlayTop+'px'; el.style.display=''; overlayTop+=el.offsetHeight+2; return; }
    let top=null;
    try{ const b=chart.getSize(pid,'root'); if(b && isFinite(b.top)) top=b.top; }catch(e){}
    if(top==null){ el.style.display='none'; return; }
    el.style.display=''; el.style.top=(top+4)+'px';
  });
}
function lastBarIndex(){ try{ const dl=chart.getDataList(); return dl.length?dl.length-1:null; }catch(e){ return null; } }
function indLineColors(){ try{ const s=chart.getStyles(); const l=s&&s.indicator&&s.indicator.lines;
  return Array.isArray(l)? l.map(x=>x&&x.color).filter(Boolean) : []; }catch(e){ return []; } }
function fmtIndNum(name,v){ if(v==null||!isFinite(v)) return null;
  const d=indDef(name); const dec=(d&&d.dec!=null)?d.dec:(d&&(d.overlay||d.priceUnits))?decimalsFor(inst):2; return (+v).toFixed(dec); }   // priceUnits: osilator bersatuan harga (MACD/ATR)
function updateIndLegendValues(di){
  const wrap=indLegendWrap; if(!wrap) return;
  if(di==null) di=lastBarIndex(); if(di==null) return;
  const colors=indLineColors();
  wrap.querySelectorAll('.ind-leg').forEach(el=>{
    const name=el.dataset.leg; const box=el.querySelector('.ind-leg-vals'); if(!box) return;
    if(!indVisible(name)){ box.innerHTML=''; box.style.display='none'; return; }   // hidden / di luar TF → tanpa nilai live
    let html=''; let li=0;
    try{
      const ind=chart.getIndicatorByPaneId(indLegPaneId(name), name);
      const row=ind && ind.result ? ind.result[di] : null;
      if(ind && row){
        (ind.figures||[]).forEach(fig=>{
          if(!fig || fig.key==null || String(fig.key)[0]==='_') return;   // '_' = garis bantu (band) → tanpa nilai
          const raw=row[fig.key]; const num=fmtIndNum(name, raw);
          const isLine=(fig.type==null || fig.type==='line');
          const ov=indStyleOf(name, fig.key);
          const col=(ov&&ov.color) || fig.legColor || (isLine ? (colors[li%Math.max(1,colors.length)]||'var(--muted)') : 'var(--muted)');
          if(isLine) li++;
          if(num!=null) html+=`<span style="color:${col}">${num}</span>`;
        });
      }
    }catch(e){}
    box.innerHTML=html;
    box.style.display = html ? '' : 'none';
  });
}
function toggleIndVisible(name){
  if(!activeInd[name]) return;
  hiddenInd[name] = !hiddenInd[name];
  try{ chart.overrideIndicator({name, visible: indVisible(name)}, indLegPaneId(name)); }catch(e){}
  persistInd();
  // update baris terkait DI TEMPAT (bukan rebuild innerHTML penuh) → tombol tak berkedip & state hover tak reset
  const el = indLegendWrap && indLegendWrap.querySelector('.ind-leg[data-leg="'+name+'"]');
  if(!el){ renderIndLegends(); return; }
  const hid=!!hiddenInd[name]; el.classList.toggle('hidden', !indVisible(name)); el.classList.toggle('tf-off', !hid && !indVisible(name));
  const eye=el.querySelector('.leg-eye');
  if(eye){ const lbl=hid?'Show':'Hide'; eye.innerHTML=hid?EYEOFF_SVG:EYE_SVG; eye.title=lbl; eye.setAttribute('aria-label',lbl); }
  if(!indVisible(name)){ const vb=el.querySelector('.ind-leg-vals'); if(vb){ vb.innerHTML=''; vb.style.display='none'; } }
  else updateIndLegendValues(null);
}
try{ chart.subscribeAction('onCrosshairChange', d=>{
  try{ const di=(d && typeof d.dataIndex==='number') ? d.dataIndex : null; updateIndLegendValues(di); }catch(e){}
}); }catch(e){}
// posisi sub-pane bergeser saat resize / tambah-hapus pane / scroll → reposisi legend.
try{ const host=document.getElementById('chart');
  if(host && window.ResizeObserver){ new ResizeObserver(()=>{ try{ positionIndLegends(); }catch(e){} }).observe(host); }
}catch(e){}
try{ chart.subscribeAction('onScroll', ()=>{ try{ positionIndLegends(); updateIndLegendValues(null); }catch(e){} }); }catch(e){}
try{ chart.subscribeAction('onZoom',   ()=>{ try{ positionIndLegends(); updateIndLegendValues(null); }catch(e){} }); }catch(e){}
// editor parameter per-indikator: modal gaya .dmodal (scrim "live" = tanpa blur/gelap supaya efek ke chart terlihat).
// Buka via gear ⚙ di legend on-chart. indEditorEl = panel .dmodal di dalam scrim indEditorScrim.
let indEditorEl=null, indEditorScrim=null, indEditorName=null, indEditorTab='inputs';
function openIndEditor(name, tab){
  const def=indDef(name); if(!def) return;
  indEditorTab = tab || (def.params ? 'inputs' : 'style');   // tanpa param (OBV) → langsung Style
  if(!activeInd[name]){ addInd(name); persistInd(); renderIndModalState(); updateIndBadge(); }
  if(!indEditorEl){
    indEditorScrim=document.createElement('div'); indEditorScrim.className='dmodal-scrim live';
    indEditorScrim.innerHTML='<div class="dmodal ind-editor" role="dialog" aria-modal="true"></div>';
    document.body.appendChild(indEditorScrim); indEditorEl=indEditorScrim.firstChild;
    indEditorScrim.addEventListener('mousedown',e=>{ if(e.target===indEditorScrim) closeIndEditor(); });
  }
  indEditorName=name; renderIndEditor();
  indEditorScrim.classList.add('show');
}
function closeIndEditor(){ if(indEditorScrim) indEditorScrim.classList.remove('show'); indEditorName=null; }
// kerangka modal: header (judul+✕) + tab (Inputs/Style, ala TV) + body + footer (Reset kiri, Close kanan);
// handler Reset/Close/tab dipasang di sini. Reset = "Defaults" TV: param + style kembali ke bawaan.
function ieShell(def,body){
  const name=indEditorName;
  indEditorEl.setAttribute('aria-label',def.label+' settings');
  const tabs=[def.params?['inputs','Inputs']:null, ['style','Style'], ['vis','Visibility']].filter(Boolean);
  indEditorEl.innerHTML=`<div class="dm-head"><span class="dm-title">${def.label}</span><button class="dm-x" title="Close" aria-label="Close">✕</button></div>`
    +`<div class="dm-tabs">${tabs.map(([k,l])=>`<button class="dm-tab${k===indEditorTab?' on':''}" data-ie-tab="${k}">${l}</button>`).join('')}</div>`
    +`<div class="dm-body">${body}</div><div class="dm-foot"><button class="dm-ghost ie-reset">Reset to default</button><button class="dm-close">Close</button></div>`;
  indEditorEl.querySelector('.dm-x').onclick=indEditorEl.querySelector('.dm-close').onclick=closeIndEditor;
  indEditorEl.querySelectorAll('[data-ie-tab]').forEach(b=>b.onclick=()=>{ indEditorTab=b.dataset.ieTab; renderIndEditor(); });
  indEditorEl.querySelector('.ie-reset').onclick=()=>{
    if(def.params) setIndParams(name, defParams(name));
    delete indOpts[name]; applyIndOpts(name); renderIndEditor();
  };
}
// ===== tab Style: per plot (figure) centang tampil + warna + tebal; per fill/background centang + warna =====
function ieHex(c){
  if(/^#[0-9a-f]{6}$/i.test(c||'')) return c;
  const m=/rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(c||''); if(!m) return '#787b86';
  return '#'+[m[1],m[2],m[3]].map(x=>(+x).toString(16).padStart(2,'0')).join('');
}
function ieFigures(name){ try{ const ind=chart.getIndicatorByPaneId(activeInd[name], name); return ((ind&&ind.figures)||[]).filter(f=>f&&f.key!=null); }catch(e){ return []; } }
function renderIndStyle(def){
  const name=indEditorName;
  const lbl=f=>String(f.title||f.key).replace(/:\s*$/,'');
  const chk=(key,on,label)=>`<label class="ie-sty-name"><input type="checkbox" class="ie-sty" data-k="${key}" data-p="hidden"${on?' checked':''}> ${label}</label>`;
  const col=(key,p,v,title)=>`<input type="color" class="fp-color ie-sty" data-k="${key}" data-p="${p}" value="${ieHex(v)}" title="${title}" aria-label="${title}">`;
  const wid=(key,v)=>`<select class="ie-sty ie-sty-w" data-k="${key}" data-p="width" aria-label="Line width">${[1,2,3,4].map(w=>`<option value="${w}"${w===(+v||1)?' selected':''}>${w}px</option>`).join('')}</select>`;
  const row=(a,b)=>`<div class="ie-sty-row">${a}<span class="ie-sty-ctl">${b}</span></div>`;
  const plots=ieFigures(name).map(f=>{
    const s=indStyleOf(name,f.key)||{}, L=lbl(f);
    let ctl='';
    if(f.tviColors) ctl=f.tviColors.map(c=>col(f.key,'colors.'+c.k,(s.colors&&s.colors[c.k])||c.color,L+': '+c.label)).join('');
    else if(f.tviColor) ctl=col(f.key,'color',s.color||f.tviColor,L+' color')+(f.type==='bar'?'':wid(f.key,s.width));
    if(f.tviLevel!=null) ctl=`<input type="number" class="ie-sty ie-sty-v" data-k="${f.key}" data-p="value" step="any" value="${s.value!=null?s.value:f.tviLevel}" aria-label="${L} value">`+ctl;   // hline TV: nilai di tab Style
    return row(chk(f.key,!s.hidden,L),ctl);
  }).join('');
  const fills=((typeof TVI_FILLS!=='undefined' && TVI_FILLS[name])||[]).map(f=>{
    const s=indStyleOf(name,f.key)||{};
    return row(chk(f.key,!s.hidden,f.title), col(f.key,'color',s.color||f.color,f.title+' color'));
  }).join('');
  ieShell(def, (plots||fills) ? `<div class="ie-sty-list">${plots}${fills}</div>` : `<div class="ind-empty">No style options</div>`);
  let raf=0, pend=null;
  indEditorEl.querySelectorAll('.ie-sty').forEach(el=>{
    const key=el.dataset.k, prop=el.dataset.p;
    if(prop==='hidden'){ el.onchange=()=>setIndStyle(name,key,{hidden:!el.checked}); return; }
    if(prop==='width'){ el.onchange=()=>setIndStyle(name,key,{width:+el.value>1?+el.value:null}); return; }
    if(prop==='value'){ let deb=null; el.oninput=()=>{ clearTimeout(deb); deb=setTimeout(()=>{
      if(name!==indEditorName) return; const v=parseFloat(el.value); if(!isFinite(v)) return;
      const f=ieFigures(name).find(x=>x.key===key); setIndStyle(name,key,{value: f && v===f.tviLevel ? null : v});
    },150); }; return; }
    // color picker memancarkan 'input' terus-menerus saat digeser → satukan per frame (calc ulang KLC).
    el.oninput=()=>{
      pend = prop.startsWith('colors.') ? {colors:{[prop.slice(7)]:el.value}} : {color:el.value};
      if(raf) return;
      raf=requestAnimationFrame(()=>{ raf=0; if(name===indEditorName && pend) setIndStyle(name,key,pend); pend=null; });
    };
  });
}
// input tambahan (params.extra) di bawah param utama tab Inputs.
function ieExtraHtml(name){
  return indExtraDefs(name).map(c=>{
    const v=indInput(name,c.id);
    // `order` (opsional) = urutan tampil; value tetap indeks ke `options` (yang tersimpan).
    if(c.type==='select') return `<div class="pp-lbl">${c.label}</div><div class="pp-row"><select class="ie-extra" data-id="${c.id}">${(c.order||c.options.map((_,i)=>i)).map(oi=>`<option value="${oi}"${oi===v?' selected':''}>${c.options[oi]}</option>`).join('')}</select></div>`;
    if(c.type==='bool') return `<div class="pp-row ie-boolrow"><label><input type="checkbox" class="ie-extra" data-id="${c.id}"${v?' checked':''}> ${c.label}</label></div>`;
    return `<div class="pp-lbl">${c.label}</div><div class="pp-row"><input type="number" class="ie-extra" data-id="${c.id}" min="${c.min}" max="${c.max}" step="${c.step||1}" value="${v}"></div>`;
  }).join('');
}
function ieWireExtras(name){
  indEditorEl.querySelectorAll('.ie-extra').forEach(el=>{
    const c=indExtraDefs(name).find(x=>x.id===el.dataset.id); if(!c) return;
    if(c.type==='select'){ el.onchange=()=>setIndInput(name,c.id,+el.value); return; }
    if(c.type==='bool'){ el.onchange=()=>setIndInput(name,c.id,el.checked?1:0); return; }
    let deb=null;
    el.oninput=()=>{ clearTimeout(deb); deb=setTimeout(()=>{
      if(name!==indEditorName) return;
      const val=parseFloat(el.value); if(!isFinite(val)) return;
      setIndInput(name,c.id,Math.min(c.max,Math.max(c.min,val)));
    },150); };
  });
}
function renderIndEditor(){
  const name=indEditorName, def=indDef(name), p=def.params; const cp=(effParams(name)||[]).slice();
  if(indEditorTab==='vis'){
    // tab Visibility (TV "Visibility on intervals") — UI & aturan sama dgn objek gambar (js/draw-style-modal.js).
    ieShell(def, `<div class="dm-pane" data-pane="vis">${tfVisRowsHTML(indOpts[name]&&indOpts[name].tfv)}</div>`);
    wireTfVisRows(indEditorEl.querySelector('.dm-pane[data-pane="vis"]'), v=>setIndTfVis(name, v));
    return;
  }
  if(indEditorTab==='style' || !p){ renderIndStyle(def); return; }
  if(p.kind==='controls'){
    // skema heterogen (select/number/bool) → kelas .ie-ctrl (BUKAN .ie-num) supaya tak kesedot
    // handler numerik generik di bawah (yg asumsikan array numerik homogen utk MA/EMA/dst).
    const rows=p.controls.map((c,i)=>{
      const v=cp[i]!=null?cp[i]:c.def;
      if(c.type==='select'){
        const opts=c.options.map((o,oi)=>`<option value="${oi}"${oi===v?' selected':''}>${o}</option>`).join('');
        return `<div class="pp-lbl">${c.label}</div><div class="pp-row"><select class="ie-ctrl" data-i="${i}">${opts}</select></div>`;
      }
      if(c.type==='bool'){
        return `<div class="pp-row ie-boolrow"><label><input type="checkbox" class="ie-ctrl" data-i="${i}"${v?' checked':''}> ${c.label}</label></div>`;
      }
      return `<div class="pp-lbl">${c.label}</div><div class="pp-row"><input type="number" class="ie-ctrl" data-i="${i}" min="${c.min}" max="${c.max}" step="${c.step||1}" value="${v}"></div>`;
    }).join('');
    ieShell(def,rows+ieExtraHtml(name)); ieWireExtras(name);
    indEditorEl.querySelectorAll('.ie-ctrl').forEach(el=>{
      const i=+el.dataset.i, c=p.controls[i];
      if(c.type==='select'){
        el.onchange=()=>{ const cur=(effParams(name)||[]).slice(); cur[i]=+el.value; setIndParams(name,cur); };
      } else if(c.type==='bool'){
        el.onchange=()=>{ const cur=(effParams(name)||[]).slice(); cur[i]=el.checked?1:0; setIndParams(name,cur); };
      } else {
        let deb=null;
        el.oninput=()=>{ clearTimeout(deb); deb=setTimeout(()=>{
          if(name!==indEditorName) return;   // editor sudah ganti indikator sebelum timer fire
          const val=parseFloat(el.value); if(!isFinite(val)) return;   // input kosong/NaN → jangan terapkan
          const cur=(effParams(name)||[]).slice(); cur[i]=Math.min(c.max,Math.max(c.min,val)); setIndParams(name,cur);
        },150); };
      }
    });
    return;
  }
  let body='';
  if(p.kind==='fixed'){
    body=p.fields.map((f,i)=>`<div class="pp-lbl">${f.label}</div><div class="pp-row"><input type="number" class="ie-num" data-i="${i}" min="${f.min}" max="${f.max}" step="${f.step||1}" value="${cp[i]!=null?cp[i]:f.def}"></div>`).join('');
  } else {
    const rows=cp.map((v,i)=>`<div class="pp-row ie-listrow"><input type="number" class="ie-num" data-i="${i}" min="${p.min}" max="${p.max}" step="${p.step||1}" value="${v}"><button class="ie-x" data-i="${i}" title="Remove"${cp.length<=1?' disabled':''}>×</button></div>`).join('');
    body=`<div class="pp-lbl">${p.label}</div>${rows}<div class="pp-row"><button class="ie-add">+ Add</button></div>`;
  }
  ieShell(def,body+ieExtraHtml(name)); ieWireExtras(name);
  const readNums=()=>[...indEditorEl.querySelectorAll('.ie-num')].map(inp=>parseFloat(inp.value));
  const clampField=(i,val)=>{ const f=(p.kind==='fixed')?p.fields[i]:p; return Math.min(f.max,Math.max(f.min,val)); };
  // basis array TERKINI dari input DOM (bukan closure cp yg basi setelah edit) → +Add/remove tak buang edit.
  // fallback ke nilai terakhir yg diterapkan bila ada input kosong/NaN.
  const curArr=()=>{ const a=readNums(); return a.some(v=>!isFinite(v)) ? (effParams(name)||[]).slice() : a.map((v,i)=>clampField(i,v)); };
  let deb=null;
  indEditorEl.querySelectorAll('.ie-num').forEach(inp=>inp.oninput=()=>{
    clearTimeout(deb); deb=setTimeout(()=>{
      if(name!==indEditorName) return;   // editor sudah ganti indikator sebelum timer fire → jangan tulis silang
      const arr=readNums(); if(arr.some(v=>!isFinite(v))) return;   // input kosong/NaN → jangan terapkan
      setIndParams(name, arr.map((v,i)=>clampField(i,v)));
    },150);
  });
  if(p.kind==='list'){
    indEditorEl.querySelectorAll('.ie-x').forEach(x=>x.onclick=()=>{ const arr=curArr(); if(arr.length<=1) return; arr.splice(+x.dataset.i,1); setIndParams(name,arr); renderIndEditor(); });
    const add=indEditorEl.querySelector('.ie-add'); if(add) add.onclick=()=>{ const arr=curArr(); arr.push(arr[arr.length-1]||p.def[0]||14); setIndParams(name,arr); renderIndEditor(); };
  }
}
document.addEventListener('keydown',e=>{ if(e.key==='Escape' && indEditorScrim&&indEditorScrim.classList.contains('show')) closeIndEditor(); });
// ===== modal Indicators (search + kategori) — pengganti dropdown ƒx lama =====
let indModalCat='All', indModalQ='';
function indCatOf(d){ return d.overlay?'Overlays':'Oscillators'; }
function openIndModal(){ const m=$('#indModal'); if(!m) return; m.hidden=false; renderIndModal();
  // layar sentuh: fokus otomatis memunculkan keyboard yang menutupi separuh daftar → jangan fokus
  const s=$('#indSearch'); if(s){ s.value=indModalQ;
    if(!matchMedia('(pointer:coarse)').matches) setTimeout(()=>s.focus(),0); } }
function closeIndModal(){ const m=$('#indModal'); if(m) m.hidden=true; }
function renderIndModal(){
  const cats=['All','Overlays','Oscillators'];
  const cbox=$('#indCats'); if(cbox) cbox.innerHTML=cats.map(c=>`<div class="ind-cat${c===indModalCat?' on':''}" data-cat="${c}">${c}</div>`).join('');
  renderIndModalState();
  const cb=$('#indCats'); if(cb) cb.querySelectorAll('.ind-cat').forEach(el=>el.onclick=()=>{ indModalCat=el.dataset.cat; renderIndModal(); });
}
function renderIndModalState(){
  const list=$('#indList'); if(!list) return;
  const q=indModalQ.trim().toLowerCase();
  const items=IND_DEFS.filter(d=>{
    if(indModalCat!=='All' && indCatOf(d)!==indModalCat) return false;
    if(!q) return true;
    return (d.name+' '+d.label+' '+(d.desc||'')).toLowerCase().includes(q);
  });
  const qEsc=indModalQ.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));   // echo aman (hindari self-XSS)
  list.innerHTML = items.length ? items.map(d=>
    `<div class="ind-row${activeInd[d.name]?' on':''}" data-ind="${d.name}">`+
      `<div class="ind-row-main"><div class="ind-row-name">${d.label}</div>`+
      `<div class="ind-row-desc">${d.desc||''}</div></div>`+
      `<span class="ind-row-badge">Added &#10003;</span>`+
    `</div>`).join('') : `<div class="ind-empty">No indicators match "${qEsc}"</div>`;
  list.querySelectorAll('.ind-row').forEach(el=>el.onclick=()=>{
    const name=el.dataset.ind;
    if(activeInd[name]) removeInd(name); else addInd(name);
    persistInd(); updateIndBadge(); renderIndModalState();
    track('indicator',{name, on: !!activeInd[name]});
  });
}
savedInd().forEach(s=>{ if(s.calcParams) indParams[s.name]=s.calcParams.slice(); if(s.opts) indOpts[s.name]=s.opts; addInd(s.name);
  if(s.hidden && activeInd[s.name]) hiddenInd[s.name]=true;
  if(activeInd[s.name] && !indVisible(s.name)){ try{ chart.overrideIndicator({name:s.name, visible:false}, activeInd[s.name]); }catch(e){} } });
updateIndBadge(); try{ renderIndLegends(); }catch(e){}   // pulihkan indikator tersimpan (termasuk status hidden)
(function(){
  const btn=$('#indBtn'), modal=$('#indModal'); if(!btn||!modal) return;
  btn.onclick=(e)=>{ e.stopPropagation(); openIndModal(); };
  const x=$('#indModalX'); if(x) x.onclick=closeIndModal;
  modal.addEventListener('mousedown',e=>{ if(e.target===modal) closeIndModal(); });   // klik backdrop
  const s=$('#indSearch'); if(s) s.oninput=()=>{ indModalQ=s.value; renderIndModalState(); };
  document.addEventListener('keydown',e=>{ if(e.key==='Escape' && !modal.hidden) closeIndModal(); });
})();

