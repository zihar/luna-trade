// ===================== indikator versi TradingView =====================
// Bawaan KLineCharts mengikuti konvensi charting Tiongkok (RSI rata-rata Cutler, histogram
// MACD ×2, dst) → angkanya beda dari TradingView. Di sini rumus ditulis ulang mengikuti
// built-in Pine (ta.sma/ta.ema/ta.rma/ta.rsi) lalu didaftarkan dengan NAMA YANG SAMA
// (menimpa bawaan) supaya legend/persist/editor di indicators.js tetap jalan apa adanya.
// Riset & backlog: docs/tv-indicator-research-2026-12-01.md.
//
// Konvensi figure:
//  - key berawalan '_' = garis bantu (band 70/30 dst) → digambar & ikut autoscale (seperti
//    `hline` TV) tapi TIDAK ditampilkan nilainya di legend.
//  - `legColor` = warna nilai di legend (indicators.js) — sama dgn warna garisnya.

// --- helper matematika (array angka, null = na) -------------------------------------------
// ta.sma: rata-rata `n` nilai terakhir; na sampai ada n nilai valid berturut-turut.
function tviSma(src, n){
  const out = new Array(src.length).fill(null); let sum = 0, cnt = 0;
  for(let i=0;i<src.length;i++){
    const v = src[i];
    if(v==null){ sum = 0; cnt = 0; continue; }
    sum += v; cnt++;
    if(cnt > n){ sum -= src[i-n]; cnt = n; }
    if(cnt === n) out[i] = sum / n;
  }
  return out;
}
// ta.rma (Wilder, alpha=1/n) & ta.ema (alpha=2/(n+1)): seed = SMA n nilai valid pertama.
function tviSmooth(src, n, alpha){
  const out = new Array(src.length).fill(null); let prev = null, sum = 0, cnt = 0;
  for(let i=0;i<src.length;i++){
    const v = src[i]; if(v==null) continue;
    if(prev==null){ sum += v; cnt++; if(cnt === n){ prev = sum / n; out[i] = prev; } continue; }
    prev = alpha * v + (1 - alpha) * prev; out[i] = prev;
  }
  return out;
}
function tviRma(src, n){ return tviSmooth(src, n, 1 / n); }
function tviEma(src, n){ return tviSmooth(src, n, 2 / (n + 1)); }
// ta.rsi(close, n): rma kenaikan / rma penurunan; perubahan bar pertama = na.
function tviRsi(close, n){
  const up = close.map((c,i)=> i===0||c==null||close[i-1]==null ? null : Math.max(c - close[i-1], 0));
  const dn = close.map((c,i)=> i===0||c==null||close[i-1]==null ? null : Math.max(close[i-1] - c, 0));
  const ru = tviRma(up, n), rd = tviRma(dn, n);
  return ru.map((u,i)=>{ const d = rd[i]; if(u==null||d==null) return null;
    return d === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / d); });
}

// --- gaya garis + override Style (tab Style editor, indicators.js) ------------------------
// Override per-indikator dibawa lewat `indicator.extendData.style` (KLC: ganti extendData = hitung
// ulang + gambar ulang). Bentuk: { <figureKey>: {hidden, color, width, colors:{..}}, '~fill': {hidden, color} }.
//  - figure garis: color/width menimpa styles callback; hidden → nilai dibuang dari result (tak
//    digambar, tak ikut autoscale, tak tampil di legend — seperti plot yg di-uncheck di TV).
//  - figure bar multi-warna (hist MACD, Volume): `tviColors` [{k,label,color}] → style.colors[k].
//  - fill/background (key berawalan '~'): didaftarkan di TVI_FILLS, dibaca tviFill() di draw.
const TVI_BAND = '#787B86';
const tviSolid = color => Object.assign(() => ({ color, style:'solid', size:1 }), { tviColor: color });
const tviDash  = color => Object.assign(() => ({ color, style:'dashed', dashedValue:[4,4], size:1 }), { tviColor: color });
function tviSty(ind, key){ const e = ind && ind.extendData, s = e && e.style; return (s && s[key]) || null; }
function tviCol(ind, key, def){ const s = tviSty(ind, key); return (s && s.color) || def; }
function tviShown(ind, key){ const s = tviSty(ind, key); return !(s && s.hidden); }
function tviBarCol(ind, key, k, def){ const s = tviSty(ind, key); return (s && s.colors && s.colors[k]) || def; }
// '#RRGGBB' + alpha → rgba(); warna lain dikembalikan apa adanya.
function tviRgba(hex, a){
  const m = /^#([0-9a-f]{6})$/i.exec(hex||''); if(!m) return hex;
  const n = parseInt(m[1], 16); return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`;
}
// fill/background per indikator: key '~…' → {title, color (hex), alpha}. Dipakai draw & tab Style.
const TVI_FILLS = {
  RSI:   [{ key:'~bg', title:'Background', color:'#7E57C2', alpha:0.08 }],
  STOCH: [{ key:'~bg', title:'Background', color:'#2196F3', alpha:0.08 }],
  STOCHRSI: [{ key:'~bg', title:'Background', color:'#2196F3', alpha:0.08 }],
  MFI:   [{ key:'~bg', title:'Background', color:'#7E57C2', alpha:0.10 }],
  CCI:   [{ key:'~bg', title:'Background', color:'#2196F3', alpha:0.08 }],
  WR:    [{ key:'~bg', title:'Background', color:'#7E57C2', alpha:0.08 }],
  BOLL:  [{ key:'~bg', title:'Background', color:'#2196F3', alpha:0.05 }],
  KC:    [{ key:'~bg', title:'Background', color:'#2196F3', alpha:0.05 }],
  DC:    [{ key:'~bg', title:'Background', color:'#2196F3', alpha:0.05 }],
  PIVOT: [{ key:'~lines', title:'Levels', color:'#FB8C00', alpha:1 }],
  VWAP:  [{ key:'~b1', title:'Bands Fill #1', color:'#4CAF50', alpha:0.06 },
          { key:'~b2', title:'Bands Fill #2', color:'#808000', alpha:0.06 },
          { key:'~b3', title:'Bands Fill #3', color:'#00897B', alpha:0.06 }],
  SUPERTREND: [{ key:'~up', title:'Uptrend Fill',   color:'#4CAF50', alpha:0.10 },
               { key:'~dn', title:'Downtrend Fill', color:'#FF5252', alpha:0.10 }],
  ICHIMOKU:   [{ key:'~up', title:'Cloud (A > B)', color:'#43A047', alpha:0.10 },
               { key:'~dn', title:'Cloud (A < B)', color:'#F44336', alpha:0.10 }],
};
// warna fill efektif (rgba) atau null bila di-hide.
function tviFill(ind, key){
  const f = (TVI_FILLS[ind && ind.name] || []).find(x=>x.key===key);
  if(!f || !tviShown(ind, key)) return null;
  return tviRgba(tviCol(ind, key, f.color), f.alpha);
}
// --- input tambahan (tab Inputs, js/indicators.js IND_DEFS[].params.extra) ---------------
// Dibawa lewat extendData.inputs {id: nilai}; absen = default TV (didefinisikan di pemanggil).
function tviIn(ind, id, def){ const e = ind && ind.extendData, i = e && e.inputs; return (i && i[id] != null) ? i[id] : def; }
// sumber harga TV (urutan = opsi select "Source" di IND_DEFS).
const TVI_SRC_ALL = ['open','high','low','close','hl2','hlc3','ohlc4','hlcc4'];
function tviSrcAt(k, src){
  switch(src){
    case 'open': return k.open; case 'high': return k.high; case 'low': return k.low;
    case 'hl2': return (k.high+k.low)/2; case 'hlc3': return (k.high+k.low+k.close)/3;
    case 'ohlc4': return (k.open+k.high+k.low+k.close)/4; case 'hlcc4': return (k.high+k.low+2*k.close)/4;
    default: return k.close;
  }
}
function tviSrcSeries(dataList, ind, defIdx){ const src = TVI_SRC_ALL[tviIn(ind, 'src', defIdx)] || 'close'; return dataList.map(k=>tviSrcAt(k, src)); }
// offset plot ke kanan (+n) / kiri (−n) bar, seperti `offset` di plot() Pine.
function tviShift(arr, n){ n = n|0; if(!n) return arr; return arr.map((_,i)=>{ const j = i - n; return j>=0 && j<arr.length ? arr[j] : null; }); }
// garis band (hline TV): nilai bisa diubah di tab Style (style[key].value).
function tviLvl(ind, key, def){ const s = tviSty(ind, key); return (s && s.value != null && isFinite(+s.value)) ? +s.value : def; }
function tviBands(up, mid, dn){
  return [
    { key:'_up',  title:'Upper Band',  type:'line', styles: tviDash(TVI_BAND), tviLevel: up },
    { key:'_mid', title:'Middle Band', type:'line', styles: tviDash('rgba(120,123,134,0.5)'), tviLevel: mid },
    { key:'_dn',  title:'Lower Band',  type:'line', styles: tviDash(TVI_BAND), tviLevel: dn },
  ];
}
function tviBandRow(ind, up, mid, dn){ return { _up: tviLvl(ind,'_up',up), _mid: tviLvl(ind,'_mid',mid), _dn: tviLvl(ind,'_dn',dn) }; }
function tviWrapFig(fig){
  if(!fig || fig.tviWrapped) return fig;
  const orig = fig.styles;
  fig.tviWrapped = true;
  if(!fig.tviColor) fig.tviColor = (orig && orig.tviColor) || fig.legColor || null;
  fig.styles = function(data, ind, defs){
    const base = (orig ? orig.call(this, data, ind, defs) : null) || {};
    const s = tviSty(ind, fig.key); if(!s) return base;
    const o = Object.assign({}, base);
    if(s.color && fig.type === 'line') o.color = s.color;
    if(s.width) o.size = +s.width;
    return o;
  };
  return fig;
}
// registerIndicator + lapisan Style: bungkus figure (juga hasil regenerateFigures) & buang nilai
// plot yang di-hide dari result.
function tviRegister(def){
  (def.figures || []).forEach(tviWrapFig);
  if(def.regenerateFigures){ const rg = def.regenerateFigures; def.regenerateFigures = cp => (rg(cp) || []).map(tviWrapFig); }
  const calc = def.calc;
  def.calc = (dataList, ind) => {
    const r = calc(dataList, ind);
    const st = ind && ind.extendData && ind.extendData.style; if(!st || !Array.isArray(r)) return r;
    const hid = Object.keys(st).filter(k => k[0] !== '~' && st[k] && st[k].hidden);
    if(hid.length) r.forEach(row => { if(row) hid.forEach(k => { delete row[k]; }); });
    return r;
  };
  klinecharts.registerIndicator(def);
}
// isi area antara dua level horizontal selebar pane (background band RSI/Stoch ala TV).
function tviFillBand(ctx, bounding, yAxis, hi, lo, color){
  if(!color) return;
  const y1 = yAxis.convertToPixel(hi), y2 = yAxis.convertToPixel(lo);
  if(!isFinite(y1) || !isFinite(y2)) return;
  ctx.save(); ctx.fillStyle = color;
  ctx.fillRect(0, Math.min(y1,y2), bounding.width, Math.abs(y2-y1)); ctx.restore();
}

// --- RSI (TV "Relative Strength Index") ---------------------------------------------------
// calcParams: [RSI length, MA length]. TV: Wilder 14, "RSI-based MA" SMA 14, hline 70/50/30
// + background 30..70.
const TVI_RSI_COLOR = '#7E57C2', TVI_RSI_MA_COLOR = '#F7C51B';
const TVI_RSI_MA_TYPES = ['SMA','EMA','RMA','WMA'];   // TV: SMA, EMA, SMMA (RMA), WMA
function tviRegisterRsi(){
  tviRegister({
    name: 'RSI', shortName: 'RSI', precision: 2,
    calcParams: [14, 14],
    figures: [
      { key:'rsi',   title:'RSI: ', type:'line', styles: tviSolid(TVI_RSI_COLOR),    legColor: TVI_RSI_COLOR },
      { key:'rsiMa', title:'MA: ',  type:'line', styles: tviSolid(TVI_RSI_MA_COLOR), legColor: TVI_RSI_MA_COLOR },
      ...tviBands(70, 50, 30),
    ],
    calc: (dataList, indicator) => {
      const [len, maLen] = indicator.calcParams;
      const rsi = tviRsi(tviSrcSeries(dataList, indicator, 3), Math.max(1, len|0));
      const ma  = tviMa(TVI_RSI_MA_TYPES[tviIn(indicator, 'maType', 0)] || 'SMA', rsi, Math.max(1, maLen|0));
      const b = tviBandRow(indicator, 70, 50, 30);
      return dataList.map((_,i)=>({ rsi: rsi[i]==null?undefined:rsi[i], rsiMa: ma[i]==null?undefined:ma[i], ...b }));
    },
    draw: ({ ctx, bounding, yAxis, indicator }) => {
      tviFillBand(ctx, bounding, yAxis, tviLvl(indicator,'_up',70), tviLvl(indicator,'_dn',30), tviFill(indicator, '~bg'));
      return false;   // false → figure bawaan (garis) tetap digambar di atas fill
    },
  });
}
tviRegisterRsi();

// --- MACD (TV "Moving Average Convergence Divergence") ------------------------------------
// calcParams: [Fast 12, Slow 26, Signal 9], EMA semua. Histogram = MACD − Signal (bawaan KLC
// memakai 2×), 4 warna ala TV: di atas nol menguat/melemah, di bawah nol melemah/menguat.
const TVI_MACD_COLOR = '#2962FF', TVI_SIGNAL_COLOR = '#FF6D00';
const TVI_MACD_MA_TYPES = ['EMA','SMA'];
const TVI_HIST = { upGrow:'#26A69A', upFall:'#B2DFDB', dnGrow:'#FFCDD2', dnFall:'#FF5252' };
const TVI_HIST_LABELS = { upGrow:'Above zero, rising', upFall:'Above zero, falling', dnGrow:'Below zero, rising', dnFall:'Below zero, falling' };
// ind (opsional) → warna override tab Style (style.hist.colors).
function tviHistColor(cur, prev, ind){
  const k = cur==null ? 'upGrow' : (()=>{ const rising = prev!=null && prev < cur;
    return cur >= 0 ? (rising ? 'upGrow' : 'upFall') : (rising ? 'dnGrow' : 'dnFall'); })();
  return ind ? tviBarCol(ind, 'hist', k, TVI_HIST[k]) : TVI_HIST[k];
}
function tviMacd(close, fast, slow, sig, oscType, sigType){
  const f = tviMa(oscType||'EMA', close, fast), s = tviMa(oscType||'EMA', close, slow);
  const macd = f.map((v,i)=> v==null||s[i]==null ? null : v - s[i]);
  const signal = tviMa(sigType||'EMA', macd, sig);
  const hist = macd.map((v,i)=> v==null||signal[i]==null ? null : v - signal[i]);
  return { macd, signal, hist };
}
function tviRegisterMacd(){
  tviRegister({
    name: 'MACD', shortName: 'MACD', precision: 5,
    calcParams: [12, 26, 9],
    figures: [
      { key:'hist', title:'Histogram: ', type:'bar', baseValue:0,
        tviColors: Object.keys(TVI_HIST).map(k=>({ k, label:TVI_HIST_LABELS[k], color:TVI_HIST[k] })),
        styles: ({ prev, current }, ind) => {
          const c = tviHistColor(current.indicatorData && current.indicatorData.hist, prev.indicatorData && prev.indicatorData.hist, ind);
          return { style:'fill', color:c, borderColor:c };
        } },
      { key:'macd',   title:'MACD: ',   type:'line', styles: tviSolid(TVI_MACD_COLOR),   legColor: TVI_MACD_COLOR },
      { key:'signal', title:'Signal: ', type:'line', styles: tviSolid(TVI_SIGNAL_COLOR), legColor: TVI_SIGNAL_COLOR },
    ],
    calc: (dataList, indicator) => {
      const [fast, slow, sig] = indicator.calcParams.map(v=>Math.max(1, v|0));
      const m = tviMacd(tviSrcSeries(dataList, indicator, 3), fast, slow, sig,
        TVI_MACD_MA_TYPES[tviIn(indicator, 'oscType', 0)], TVI_MACD_MA_TYPES[tviIn(indicator, 'sigType', 0)]);
      const u = v => v==null ? undefined : v;
      return dataList.map((_,i)=>({ macd:u(m.macd[i]), signal:u(m.signal[i]), hist:u(m.hist[i]) }));
    },
  });
}
tviRegisterMacd();

// --- VWAP (TV "Volume Weighted Average Price") --------------------------------------------
// calcParams: [anchor, source, band1 on, mult1, band2 on, mult2, band3 on, mult3].
// TV default: anchor Session, source hlc3, Band #1 ×1 aktif (#2 ×2, #3 ×3 mati), "Hide VWAP on
// 1D or Above". Sesi FX (OANDA di TV) = 17:00 New York → hari dagang = tanggal NY dari t+7 jam.
const TVI_VWAP_ANCHORS = ['Session','Week','Month','Quarter','Year'];
const TVI_SOURCES = ['close','hl2','hlc3','ohlc4'];
const TVI_VWAP_COLOR = '#2962FF';
const TVI_VWAP_BANDS = [
  { line:'#4CAF50', fill:'rgba(76,175,80,0.06)' },
  { line:'#808000', fill:'rgba(128,128,0,0.06)' },
  { line:'#00897B', fill:'rgba(0,137,123,0.06)' },
];
function tviSrc(k, src){
  return src==='close' ? k.close : src==='hl2' ? (k.high+k.low)/2
    : src==='ohlc4' ? (k.open+k.high+k.low+k.close)/4 : (k.high+k.low+k.close)/3;
}
// kunci periode anchor: berubah = VWAP di-reset.
function tviAnchorKey(ts, anchor){
  const p = nyParts(ts + 7*3600000);           // 17:00 NY → 00:00 hari dagang berikutnya
  if(anchor==='Week'){                          // minggu dagang mulai Senin (sesi Minggu 17:00)
    const back = (p.dow + 5) % 7;               // dow 1=Min..7=Sab → jarak ke Senin
    const mon = nyParts(Date.UTC(p.y, p.mo-1, p.d) - back*MS_DAY + 12*3600000);
    return mon.y*10000 + mon.mo*100 + mon.d;
  }
  if(anchor==='Month') return p.y*100 + p.mo;
  if(anchor==='Quarter') return p.y*10 + Math.ceil(p.mo/3);
  if(anchor==='Year') return p.y;
  return p.y*10000 + p.mo*100 + p.d;            // Session = hari dagang
}
// ta.vwap(src, anchor, 1): vwap & stdev = √(Σv·x²/Σv − vwap²).
function tviVwap(dataList, anchor, src){
  const vwap = [], sd = []; let key = null, sv = 0, svx = 0, svx2 = 0;
  for(const k of dataList){
    const kk = tviAnchorKey(k.timestamp, anchor);
    if(kk !== key){ key = kk; sv = svx = svx2 = 0; }
    const x = tviSrc(k, src), v = +k.volume || 0;
    sv += v; svx += v*x; svx2 += v*x*x;
    if(sv > 0){ const m = svx/sv; vwap.push(m); sd.push(Math.sqrt(Math.max(svx2/sv - m*m, 0))); }
    else { vwap.push(null); sd.push(null); }
  }
  return { vwap, sd };
}
function tviRegisterVwap(){
  const band = (i, side) => ({ key:(side>0?'up':'dn')+(i+1), title:(side>0?'Upper':'Lower')+' #'+(i+1)+': ', type:'line',
    styles: tviSolid(TVI_VWAP_BANDS[i].line), legColor: TVI_VWAP_BANDS[i].line });
  tviRegister({
    name: 'VWAP', shortName: 'VWAP', series: 'price', shouldOhlc: true,
    calcParams: [0, 2, 1, 1, 0, 2, 0, 3],
    figures: [
      { key:'vwap', title:'VWAP: ', type:'line', styles: tviSolid(TVI_VWAP_COLOR), legColor: TVI_VWAP_COLOR },
      band(0,1), band(0,-1), band(1,1), band(1,-1), band(2,1), band(2,-1),
    ],
    calc: (dataList, indicator) => {
      const cp = indicator.calcParams;
      const anchor = TVI_VWAP_ANCHORS[cp[0]] || 'Session', src = TVI_SOURCES[cp[1]] || 'hlc3';
      // TV "Hide VWAP on 1D or Above" (default aktif) — VWAP intraday tak bermakna di TF harian+.
      if(tviIn(indicator, 'hide1d', 1) && tfSeconds(currentTF) >= 86400) return dataList.map(()=>({}));
      const pct = tviIn(indicator, 'bandMode', 0) === 1;   // TV "Bands Calculation Mode": Standard Deviation | Percentage
      const { vwap, sd } = tviVwap(dataList, anchor, src);
      return dataList.map((_,i)=>{
        const m = vwap[i]; if(m==null) return {};
        const r = { vwap: m };
        for(let b=0;b<3;b++){ if(!cp[2+b*2]) continue; const k = cp[3+b*2] * (pct ? m * 0.01 : sd[i]); r['up'+(b+1)] = m + k; r['dn'+(b+1)] = m - k; }
        return r;
      });
    },
    draw: ({ ctx, indicator, visibleRange, xAxis, yAxis }) => {
      const res = indicator.result || [];
      for(let b=0;b<3;b++){
        const up = 'up'+(b+1), dn = 'dn'+(b+1);
        const fc = tviFill(indicator, '~b'+(b+1)); if(!fc) continue;
        ctx.save(); ctx.fillStyle = fc;
        let seg = [];
        const flush = () => {
          if(seg.length > 1){
            ctx.beginPath();
            seg.forEach((p,j)=> j ? ctx.lineTo(p.x, p.yu) : ctx.moveTo(p.x, p.yu));
            for(let j=seg.length-1;j>=0;j--) ctx.lineTo(seg[j].x, seg[j].yd);
            ctx.closePath(); ctx.fill();
          }
          seg = [];
        };
        for(let i=visibleRange.from;i<visibleRange.to;i++){
          const r = res[i];
          if(!r || r[up]==null || r[dn]==null){ flush(); continue; }
          seg.push({ x:xAxis.convertToPixel(i), yu:yAxis.convertToPixel(r[up]), yd:yAxis.convertToPixel(r[dn]) });
        }
        flush(); ctx.restore();
      }
      return false;
    },
  });
}
tviRegisterVwap();

// --- Stochastic (TV "Stochastic") ---------------------------------------------------------
// calcParams: [%K Length 14, %K Smoothing 1, %D Smoothing 3]. hline 80/50/20 + background.
// ta.stoch = 100·(close − lowest(low,n)) / (highest(high,n) − lowest(low,n)); range 0 → na.
const TVI_STOCH_K = '#2962FF', TVI_STOCH_D = '#FF6D00';
function tviStoch(dataList, n){
  return dataList.map((k,i)=>{
    if(i < n-1) return null;
    let hh = -Infinity, ll = Infinity;
    for(let j=i-n+1;j<=i;j++){ const b = dataList[j]; if(b.high>hh) hh=b.high; if(b.low<ll) ll=b.low; }
    return hh===ll ? null : 100 * (k.close - ll) / (hh - ll);
  });
}
function tviRegisterStoch(){
  tviRegister({
    name: 'STOCH', shortName: 'Stoch', precision: 2,
    calcParams: [14, 1, 3],
    figures: [
      { key:'k', title:'%K: ', type:'line', styles: tviSolid(TVI_STOCH_K), legColor: TVI_STOCH_K },
      { key:'d', title:'%D: ', type:'line', styles: tviSolid(TVI_STOCH_D), legColor: TVI_STOCH_D },
      ...tviBands(80, 50, 20),
    ],
    calc: (dataList, indicator) => {
      const [n, sk, sd] = indicator.calcParams.map(v=>Math.max(1, v|0));
      const k = tviSma(tviStoch(dataList, n), sk), d = tviSma(k, sd), b = tviBandRow(indicator, 80, 50, 20);
      return dataList.map((_,i)=>({ k: k[i]==null?undefined:k[i], d: d[i]==null?undefined:d[i], ...b }));
    },
    draw: ({ ctx, bounding, yAxis, indicator }) => {
      tviFillBand(ctx, bounding, yAxis, tviLvl(indicator,'_up',80), tviLvl(indicator,'_dn',20), tviFill(indicator, '~bg'));
      return false;
    },
  });
}
tviRegisterStoch();

// --- Stochastic RSI (TV "Stochastic RSI") -------------------------------------------------
// calcParams: [K 3, D 3, RSI Length 14, Stochastic Length 14]; source close (bisa diganti).
// Pine: rsi1 = ta.rsi(src, lenRsi); k = ta.sma(ta.stoch(rsi1, rsi1, rsi1, lenStoch), smoothK);
// d = ta.sma(k, smoothD). hline 80/50/20 + background, warna sama dgn Stochastic.
function tviStochOf(src, n){
  return src.map((v,i)=>{
    if(i < n-1 || v==null) return null;
    let hh = -Infinity, ll = Infinity;
    for(let j=i-n+1;j<=i;j++){ const x = src[j]; if(x==null) return null; if(x>hh) hh=x; if(x<ll) ll=x; }
    return hh===ll ? null : 100 * (v - ll) / (hh - ll);
  });
}
function tviRegisterStochRsi(){
  tviRegister({
    name: 'STOCHRSI', shortName: 'Stoch RSI', precision: 2,
    calcParams: [3, 3, 14, 14],
    figures: [
      { key:'k', title:'K: ', type:'line', styles: tviSolid(TVI_STOCH_K), legColor: TVI_STOCH_K },
      { key:'d', title:'D: ', type:'line', styles: tviSolid(TVI_STOCH_D), legColor: TVI_STOCH_D },
      ...tviBands(80, 50, 20),
    ],
    calc: (dataList, indicator) => {
      const [sk, sd, lr, ls] = indicator.calcParams.map(v=>Math.max(1, v|0));
      const rsi = tviRsi(tviSrcSeries(dataList, indicator, 3), lr);
      const k = tviSma(tviStochOf(rsi, ls), sk), d = tviSma(k, sd), b = tviBandRow(indicator, 80, 50, 20);
      return dataList.map((_,i)=>({ k: k[i]==null?undefined:k[i], d: d[i]==null?undefined:d[i], ...b }));
    },
    draw: ({ ctx, bounding, yAxis, indicator }) => {
      tviFillBand(ctx, bounding, yAxis, tviLvl(indicator,'_up',80), tviLvl(indicator,'_dn',20), tviFill(indicator, '~bg'));
      return false;
    },
  });
}
tviRegisterStochRsi();

// --- Money Flow Index (TV "Money Flow Index") ---------------------------------------------
// calcParams: [Length 14]; source hlc3 (bisa diganti). ta.mfi: upper = Σ vol·src saat src naik,
// lower = Σ vol·src saat src turun (n bar); mfi = 100 − 100/(1 + upper/lower). Perubahan bar
// pertama = na → nilai pertama di bar ke-n. hline 80/50/20 + background ungu.
const TVI_MFI_COLOR = '#7E57C2';
function tviMfi(src, vol, n){
  const up = src.map((v,i)=> i===0||v==null||src[i-1]==null ? null : (v > src[i-1] ? (vol[i]||0)*v : 0));
  const dn = src.map((v,i)=> i===0||v==null||src[i-1]==null ? null : (v < src[i-1] ? (vol[i]||0)*v : 0));
  return src.map((_,i)=>{ if(i < n) return null; let u = 0, d = 0;
    for(let j=i-n+1;j<=i;j++){ if(up[j]==null) return null; u += up[j]; d += dn[j]; }
    if(d === 0) return u === 0 ? null : 100;
    return 100 - 100 / (1 + u / d); });
}
function tviRegisterMfi(){
  tviRegister({
    name: 'MFI', shortName: 'MFI', precision: 2,
    calcParams: [14],
    figures: [
      { key:'mfi', title:'MF: ', type:'line', styles: tviSolid(TVI_MFI_COLOR), legColor: TVI_MFI_COLOR },
      ...tviBands(80, 50, 20),
    ],
    calc: (dataList, indicator) => {
      const n = Math.max(1, indicator.calcParams[0]|0);
      const m = tviMfi(tviSrcSeries(dataList, indicator, 5), dataList.map(k=> +k.volume || 0), n), b = tviBandRow(indicator, 80, 50, 20);
      return dataList.map((_,i)=>({ mfi: m[i]==null?undefined:m[i], ...b }));
    },
    draw: ({ ctx, bounding, yAxis, indicator }) => {
      tviFillBand(ctx, bounding, yAxis, tviLvl(indicator,'_up',80), tviLvl(indicator,'_dn',20), tviFill(indicator, '~bg'));
      return false;
    },
  });
}
tviRegisterMfi();

// --- ATR (TV "Average True Range") --------------------------------------------------------
// calcParams: [Length 14, Smoothing 0=RMA 1=SMA 2=EMA 3=WMA]. TR bar pertama = high − low
// (ta.tr(true)), selanjutnya max(H−L, |H−C₋₁|, |L−C₋₁|).
const TVI_ATR_COLOR = '#B71C1C';
const TVI_MA_TYPES = ['RMA','SMA','EMA','WMA'];
function tviWma(src, n){
  const den = n*(n+1)/2;
  return src.map((_,i)=>{ if(i < n-1) return null; let s = 0;
    for(let j=0;j<n;j++){ const v = src[i-j]; if(v==null) return null; s += v*(n-j); } return s/den; });
}
function tviMa(type, src, n){
  return type==='SMA' ? tviSma(src,n) : type==='EMA' ? tviEma(src,n) : type==='WMA' ? tviWma(src,n) : tviRma(src,n);
}
function tviTrueRange(dataList){
  return dataList.map((k,i)=>{ if(i===0) return k.high - k.low; const pc = dataList[i-1].close;
    return Math.max(k.high - k.low, Math.abs(k.high - pc), Math.abs(k.low - pc)); });
}
function tviAtr(dataList, n, type){ return tviMa(type||'RMA', tviTrueRange(dataList), n); }
function tviRegisterAtr(){
  tviRegister({
    name: 'ATR', shortName: 'ATR', precision: 5,
    calcParams: [14, 0],
    figures: [ { key:'atr', title:'ATR: ', type:'line', styles: tviSolid(TVI_ATR_COLOR), legColor: TVI_ATR_COLOR } ],
    calc: (dataList, indicator) => {
      const [n, t] = indicator.calcParams;
      const a = tviAtr(dataList, Math.max(1, n|0), TVI_MA_TYPES[t] || 'RMA');
      return dataList.map((_,i)=>({ atr: a[i]==null?undefined:a[i] }));
    },
  });
}
tviRegisterAtr();

// --- Supertrend (TV "Supertrend") ---------------------------------------------------------
// calcParams: [ATR Length 10, Factor 3]. Port langsung ta.supertrend (src hl2, ATR = RMA TR).
// direction −1 = naik (garis hijau di bawah harga), +1 = turun (merah di atas). Garis putus di
// titik balik (plot.style_linebr) + fill tipis ke tengah body candle ((open+close)/2).
const TVI_ST_UP = '#4CAF50', TVI_ST_DN = '#FF5252';
function tviSupertrend(dataList, n, factor){
  const atr = tviAtr(dataList, n, 'RMA');
  const st = [], dir = []; let pLo = 0, pUp = 0;
  for(let i=0;i<dataList.length;i++){
    const k = dataList[i], a = atr[i];
    if(a==null){ st.push(null); dir.push(null); pLo = pUp = 0; continue; }
    const src = (k.high + k.low) / 2, pc = i ? dataList[i-1].close : k.close;
    let lo = src - factor*a, up = src + factor*a;
    lo = (lo > pLo || pc < pLo) ? lo : pLo;
    up = (up < pUp || pc > pUp) ? up : pUp;
    let d;
    if(i===0 || atr[i-1]==null) d = 1;
    else if(st[i-1] === pUp) d = k.close > up ? -1 : 1;
    else d = k.close < lo ? 1 : -1;
    st.push(d === -1 ? lo : up); dir.push(d); pLo = lo; pUp = up;
  }
  return { st, dir };
}
function tviRegisterSupertrend(){
  const fillSide = (ctx, res, dl, key, from, to, xAxis, yAxis, color) => {
    ctx.fillStyle = color; let seg = [];
    const flush = () => { if(seg.length > 1){ ctx.beginPath();
      seg.forEach((p,j)=> j ? ctx.lineTo(p.x,p.y1) : ctx.moveTo(p.x,p.y1));
      for(let j=seg.length-1;j>=0;j--) ctx.lineTo(seg[j].x, seg[j].y2);
      ctx.closePath(); ctx.fill(); } seg = []; };
    for(let i=from;i<to;i++){ const r = res[i], k = dl[i];
      if(!r || r[key]==null || !k){ flush(); continue; }
      seg.push({ x:xAxis.convertToPixel(i), y1:yAxis.convertToPixel(r[key]), y2:yAxis.convertToPixel((k.open+k.close)/2) }); }
    flush();
  };
  tviRegister({
    name: 'SUPERTREND', shortName: 'Supertrend', series: 'price', shouldOhlc: true,
    calcParams: [10, 3],
    figures: [
      { key:'up', title:'Up Trend: ',   type:'line', styles: tviSolid(TVI_ST_UP), legColor: TVI_ST_UP },
      { key:'dn', title:'Down Trend: ', type:'line', styles: tviSolid(TVI_ST_DN), legColor: TVI_ST_DN },
    ],
    calc: (dataList, indicator) => {
      const [n, f] = indicator.calcParams;
      const { st, dir } = tviSupertrend(dataList, Math.max(1, n|0), +f || 3);
      return dataList.map((_,i)=> st[i]==null ? {} : dir[i] < 0 ? { up: st[i], dir: -1 } : { dn: st[i], dir: 1 });
    },
    draw: ({ ctx, kLineDataList, indicator, visibleRange, xAxis, yAxis }) => {
      const res = indicator.result || [];
      ctx.save();
      const fu = tviFill(indicator, '~up'), fd = tviFill(indicator, '~dn');
      if(fu) fillSide(ctx, res, kLineDataList, 'up', visibleRange.from, visibleRange.to, xAxis, yAxis, fu);
      if(fd) fillSide(ctx, res, kLineDataList, 'dn', visibleRange.from, visibleRange.to, xAxis, yAxis, fd);
      ctx.restore();
      return false;
    },
  });
}
tviRegisterSupertrend();

// --- Ichimoku Cloud (TV "Ichimoku Cloud") -------------------------------------------------
// calcParams: [Conversion 9, Base 26, Lagging Span 2 52, Displacement 26].
// donchian(n) = rata-rata highest/lowest n. Leading Span A/B digeser +(disp−1) bar ke depan
// (proyeksi melewati bar terakhir digambar manual di draw), Lagging Span = close digeser
// −(disp−1). Cloud hijau bila A > B, merah bila sebaliknya (fill 10% seperti TV).
const TVI_ICHI = { conv:'#2962FF', base:'#B71C1C', lag:'#43A047', a:'#A5D6A7', b:'#EF9A9A',
  upFill:'rgba(67,160,71,0.10)', dnFill:'rgba(244,67,54,0.10)' };
function tviDonchian(dataList, n){
  return dataList.map((_,i)=>{ if(i < n-1) return null; let hh=-Infinity, ll=Infinity;
    for(let j=i-n+1;j<=i;j++){ const b=dataList[j]; if(b.high>hh) hh=b.high; if(b.low<ll) ll=b.low; }
    return (hh+ll)/2; });
}
function tviIchimoku(dataList, c, b, s){
  const conv = tviDonchian(dataList, c), base = tviDonchian(dataList, b), spanB = tviDonchian(dataList, s);
  const spanA = conv.map((v,i)=> v==null||base[i]==null ? null : (v+base[i])/2);
  return { conv, base, spanA, spanB };
}
function tviRegisterIchimoku(){
  const u = v => v==null ? undefined : v;
  tviRegister({
    name: 'ICHIMOKU', shortName: 'Ichimoku', series: 'price', shouldOhlc: true,
    calcParams: [9, 26, 52, 26],
    figures: [
      { key:'conv',  title:'Conversion: ',     type:'line', styles: tviSolid(TVI_ICHI.conv), legColor: TVI_ICHI.conv },
      { key:'base',  title:'Base: ',           type:'line', styles: tviSolid(TVI_ICHI.base), legColor: TVI_ICHI.base },
      { key:'lag',   title:'Lagging Span: ',   type:'line', styles: tviSolid(TVI_ICHI.lag),  legColor: TVI_ICHI.lag },
      { key:'spanA', title:'Leading Span A: ', type:'line', styles: tviSolid(TVI_ICHI.a),    legColor: TVI_ICHI.a },
      { key:'spanB', title:'Leading Span B: ', type:'line', styles: tviSolid(TVI_ICHI.b),    legColor: TVI_ICHI.b },
    ],
    calc: (dataList, indicator) => {
      const [c, b, s, d] = indicator.calcParams.map(v=>Math.max(1, v|0));
      const r = tviIchimoku(dataList, c, b, s), off = d - 1, N = dataList.length;
      // nilai lead mentah utk proyeksi masa depan (index N..N+off-1) dipakai draw.
      indicator.tviLead = { off, a: r.spanA.slice(Math.max(0, N-off)), b: r.spanB.slice(Math.max(0, N-off)) };
      return dataList.map((_,i)=>({
        conv: u(r.conv[i]), base: u(r.base[i]),
        lag: i+off < N ? dataList[i+off].close : undefined,
        spanA: i-off >= 0 ? u(r.spanA[i-off]) : undefined,
        spanB: i-off >= 0 ? u(r.spanB[i-off]) : undefined,
      }));
    },
    draw: ({ ctx, indicator, visibleRange, xAxis, yAxis }) => {
      const res = indicator.result || [], N = res.length, lead = indicator.tviLead;
      // gabung seri A/B: bagian dalam data (result) + proyeksi masa depan.
      const pts = [];
      for(let i=visibleRange.from;i<Math.min(visibleRange.to, N);i++){ const r=res[i]; pts.push({ i, a:r&&r.spanA, b:r&&r.spanB }); }
      if(lead && visibleRange.to >= N - 1) for(let j=0;j<lead.a.length;j++) pts.push({ i:N+j, a:lead.a[j], b:lead.b[j], fut:true });
      const P = pts.filter(p=>p.a!=null && p.b!=null).map(p=>({ ...p, x:xAxis.convertToPixel(p.i), ya:yAxis.convertToPixel(p.a), yb:yAxis.convertToPixel(p.b) }));
      const fUp = tviFill(indicator, '~up'), fDn = tviFill(indicator, '~dn');
      ctx.save();
      // cloud: per pasangan bar berurutan, warna menurut A>B di titik kiri (fill TV per-bar).
      for(let k=1;k<P.length;k++){
        const p=P[k-1], q=P[k]; if(q.i !== p.i+1) continue;
        const fc = p.a > p.b ? fUp : fDn; if(!fc) continue;
        ctx.fillStyle = fc;
        ctx.beginPath(); ctx.moveTo(p.x,p.ya); ctx.lineTo(q.x,q.ya); ctx.lineTo(q.x,q.yb); ctx.lineTo(p.x,p.yb); ctx.closePath(); ctx.fill();
      }
      // garis A/B di area proyeksi (bagian dalam data sudah digambar figure bawaan).
      const line = (key, color, w) => { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash([]); ctx.beginPath(); let on=false;
        for(let k=0;k<P.length;k++){ const p=P[k]; if(!p.fut && !(P[k+1] && P[k+1].fut)) continue;
          const y = key==='a' ? p.ya : p.yb; if(on) ctx.lineTo(p.x,y); else { ctx.moveTo(p.x,y); on=true; } }
        ctx.stroke(); };
      const sw = k => { const s = tviSty(indicator, k); return (s && +s.width) || 1; };
      if(tviShown(indicator,'spanA')) line('a', tviCol(indicator,'spanA',TVI_ICHI.a), sw('spanA'));
      if(tviShown(indicator,'spanB')) line('b', tviCol(indicator,'spanB',TVI_ICHI.b), sw('spanB'));
      ctx.restore();
      return false;
    },
  });
}
tviRegisterIchimoku();

// --- Parabolic SAR (TV "Parabolic SAR") ---------------------------------------------------
// calcParams: [start 0.02, increment 0.02, max 0.2]. Port pine_sar (referensi ta.sar di manual
// Pine). Tampil sebagai tanda silang (plot.style_cross) biru — figure bertipe 'cross' tak
// dikenal KLineCharts sehingga tak digambar bawaan; silang digambar di draw.
const TVI_SAR_COLOR = '#2962FF';
function tviSar(dl, start, inc, max){
  const out = new Array(dl.length).fill(null);
  let res = null, mm = null, acc = null, below = null;
  for(let i=1;i<dl.length;i++){
    const k = dl[i]; let first = false;
    if(i === 1){
      if(k.close > dl[0].close){ below = true; mm = k.high; res = dl[0].low; }
      else { below = false; mm = k.low; res = dl[0].high; }
      first = true; acc = start;
    }
    res = res + acc * (mm - res);
    if(below){ if(res > k.low){ first = true; below = false; res = Math.max(k.high, mm); mm = k.low; acc = start; } }
    else if(res < k.high){ first = true; below = true; res = Math.min(k.low, mm); mm = k.high; acc = start; }
    if(!first){
      if(below){ if(k.high > mm){ mm = k.high; acc = Math.min(acc + inc, max); } }
      else if(k.low < mm){ mm = k.low; acc = Math.min(acc + inc, max); }
    }
    if(below){ res = Math.min(res, dl[i-1].low); if(i > 1) res = Math.min(res, dl[i-2].low); }
    else { res = Math.max(res, dl[i-1].high); if(i > 1) res = Math.max(res, dl[i-2].high); }
    out[i] = res;
  }
  return out;
}
function tviRegisterSar(){
  tviRegister({
    name: 'SAR', shortName: 'ParabolicSAR', series: 'price', shouldOhlc: true,
    calcParams: [0.02, 0.02, 0.2],
    figures: [ { key:'sar', title:'SAR: ', type:'cross', legColor: TVI_SAR_COLOR } ],
    calc: (dataList, indicator) => {
      const [a, b, c] = indicator.calcParams.map(Number);
      const s = tviSar(dataList, a, b, c);
      return dataList.map((_,i)=>({ sar: s[i]==null?undefined:s[i] }));
    },
    draw: ({ ctx, indicator, visibleRange, barSpace, xAxis, yAxis }) => {
      const res = indicator.result || [];
      const h = Math.max(2, Math.min(4, (barSpace && barSpace.halfGapBar) || 3));
      const ss = tviSty(indicator, 'sar');
      ctx.save(); ctx.strokeStyle = tviCol(indicator, 'sar', TVI_SAR_COLOR); ctx.lineWidth = (ss && +ss.width) || 1; ctx.setLineDash([]); ctx.beginPath();
      for(let i=visibleRange.from;i<visibleRange.to;i++){ const r = res[i]; if(!r || r.sar==null) continue;
        const x = xAxis.convertToPixel(i), y = yAxis.convertToPixel(r.sar);
        ctx.moveTo(x-h, y); ctx.lineTo(x+h, y); ctx.moveTo(x, y-h); ctx.lineTo(x, y+h); }
      ctx.stroke(); ctx.restore();
      return false;
    },
  });
}
tviRegisterSar();

// --- CCI (TV "Commodity Channel Index") ---------------------------------------------------
// calcParams: [Length 20]. src hlc3, (src − sma)/(0.015·ta.dev). hline +100/0/−100 + background.
const TVI_CCI_COLOR = '#2962FF';
function tviCci(dl, n, srcArr){
  const src = srcArr || dl.map(k=>(k.high+k.low+k.close)/3), ma = tviSma(src, n);
  return src.map((v,i)=>{ const m = ma[i]; if(m==null) return null; let dev = 0;
    for(let j=i-n+1;j<=i;j++) dev += Math.abs(src[j] - m); dev /= n;
    return dev === 0 ? null : (v - m) / (0.015 * dev); });
}
function tviRegisterCci(){
  tviRegister({
    name: 'CCI', shortName: 'CCI', precision: 2,
    calcParams: [20],
    figures: [
      { key:'cci', title:'CCI: ', type:'line', styles: tviSolid(TVI_CCI_COLOR), legColor: TVI_CCI_COLOR },
      ...tviBands(100, 0, -100),
    ],
    calc: (dataList, indicator) => {
      const c = tviCci(dataList, Math.max(1, indicator.calcParams[0]|0), tviSrcSeries(dataList, indicator, 5)), b = tviBandRow(indicator, 100, 0, -100);
      return dataList.map((_,i)=>({ cci: c[i]==null?undefined:c[i], ...b }));
    },
    draw: ({ ctx, bounding, yAxis, indicator }) => { tviFillBand(ctx, bounding, yAxis, tviLvl(indicator,'_up',100), tviLvl(indicator,'_dn',-100), tviFill(indicator, '~bg')); return false; },
  });
}
tviRegisterCci();

// --- Williams %R (TV "Williams Percent Range") ---------------------------------------------
// calcParams: [Length 14]. 100·(close − highest)/(highest − lowest) → −100..0; hline −20/−50/−80.
const TVI_WR_COLOR = '#7E57C2';
function tviWr(dl, n){
  return dl.map((k,i)=>{ if(i < n-1) return null; let hh=-Infinity, ll=Infinity;
    for(let j=i-n+1;j<=i;j++){ const b=dl[j]; if(b.high>hh) hh=b.high; if(b.low<ll) ll=b.low; }
    return hh===ll ? null : 100 * (k.close - hh) / (hh - ll); });
}
function tviRegisterWr(){
  tviRegister({
    name: 'WR', shortName: '%R', precision: 2,
    calcParams: [14],
    figures: [
      { key:'wr', title:'%R: ', type:'line', styles: tviSolid(TVI_WR_COLOR), legColor: TVI_WR_COLOR },
      ...tviBands(-20, -50, -80),
    ],
    calc: (dataList, indicator) => {
      const w = tviWr(dataList, Math.max(1, indicator.calcParams[0]|0));
      const b = tviBandRow(indicator, -20, -50, -80);
      return dataList.map((_,i)=>({ wr: w[i]==null?undefined:w[i], ...b }));
    },
    draw: ({ ctx, bounding, yAxis, indicator }) => { tviFillBand(ctx, bounding, yAxis, tviLvl(indicator,'_up',-20), tviLvl(indicator,'_dn',-80), tviFill(indicator, '~bg')); return false; },
  });
}
tviRegisterWr();

// --- OBV (TV "On Balance Volume") ---------------------------------------------------------
// ta.obv = ta.cum(sign(change(close))·volume); bar pertama (change na) = 0.
const TVI_OBV_COLOR = '#2962FF';
function tviObv(dl){
  let acc = 0;
  return dl.map((k,i)=>{ if(i > 0) acc += Math.sign(k.close - dl[i-1].close) * (+k.volume || 0); return acc; });
}
function tviRegisterObv(){
  tviRegister({
    name: 'OBV', shortName: 'OBV', precision: 0, shouldFormatBigNumber: true,
    calcParams: [],
    figures: [ { key:'obv', title:'OBV: ', type:'line', styles: tviSolid(TVI_OBV_COLOR), legColor: TVI_OBV_COLOR } ],
    calc: (dataList) => tviObv(dataList).map(v=>({ obv: v })),
  });
}
tviRegisterObv();

// --- DMI / ADX (TV "Directional Movement Index") ------------------------------------------
// calcParams: [DI Length 14, ADX Smoothing 14]. Wilder (rma) atas +DM/−DM/TR; TR bar pertama na
// (ta.tr tanpa handle_na). Bawaan KLC memakai MA sederhana + ADXR → angka beda dari TV.
const TVI_DMI = { adx:'#F50057', plus:'#2962FF', minus:'#FF6D00' };
function tviDmi(dl, len, lensig){
  const up = dl.map((k,i)=> i ? k.high - dl[i-1].high : null);
  const dn = dl.map((k,i)=> i ? dl[i-1].low - k.low : null);
  const pdm = up.map((u,i)=> u==null ? null : (u > dn[i] && u > 0 ? u : 0));
  const mdm = dn.map((d,i)=> d==null ? null : (d > up[i] && d > 0 ? d : 0));
  const tr = dl.map((k,i)=> i ? Math.max(k.high-k.low, Math.abs(k.high-dl[i-1].close), Math.abs(k.low-dl[i-1].close)) : null);
  const trur = tviRma(tr, len), rp = tviRma(pdm, len), rm = tviRma(mdm, len);
  const fixnan = arr => { let last = null; return arr.map(v=> v==null || !isFinite(v) ? last : (last = v)); };
  const plus  = fixnan(rp.map((v,i)=> v==null||trur[i]==null||trur[i]===0 ? null : 100*v/trur[i]));
  const minus = fixnan(rm.map((v,i)=> v==null||trur[i]==null||trur[i]===0 ? null : 100*v/trur[i]));
  const dx = plus.map((p,i)=>{ const m = minus[i]; if(p==null||m==null) return null; const s = p+m; return Math.abs(p-m)/(s===0?1:s); });
  const adx = tviRma(dx, lensig).map(v=> v==null ? null : 100*v);
  return { plus, minus, adx };
}
function tviRegisterDmi(){
  tviRegister({
    name: 'DMI', shortName: 'DMI', precision: 2,
    calcParams: [14, 14],
    figures: [
      { key:'adx',   title:'ADX: ', type:'line', styles: tviSolid(TVI_DMI.adx),   legColor: TVI_DMI.adx },
      { key:'plus',  title:'+DI: ', type:'line', styles: tviSolid(TVI_DMI.plus),  legColor: TVI_DMI.plus },
      { key:'minus', title:'−DI: ', type:'line', styles: tviSolid(TVI_DMI.minus), legColor: TVI_DMI.minus },
    ],
    calc: (dataList, indicator) => {
      const [len, sig] = indicator.calcParams.map(v=>Math.max(1, v|0));
      const r = tviDmi(dataList, len, sig), u = v => v==null ? undefined : v;
      return dataList.map((_,i)=>({ adx:u(r.adx[i]), plus:u(r.plus[i]), minus:u(r.minus[i]) }));
    },
  });
}
tviRegisterDmi();

// --- Bollinger Bands (TV "Bollinger Bands") -----------------------------------------------
// calcParams: [Length 20, StdDev 2]. Rumus sama dgn bawaan KLC (SMA ± k·σ populasi), yang
// beda tampilan: Basis biru, Upper merah, Lower hijau, background antar band (TV).
const TVI_BB = { basis:'#2962FF', up:'#F23645', dn:'#089981', fill:'rgba(33,150,243,0.05)' };
// basis = MA pilihan (TV "Basis MA Type"), deviasi = ta.stdev(src, n) (selalu terhadap SMA).
function tviBoll(close, n, k, type){
  const sma = tviSma(close, n), ma = (type && type!=='SMA') ? tviMa(type, close, n) : sma;
  return ma.map((m,i)=>{ const a = sma[i]; if(m==null || a==null) return null; let s = 0;
    for(let j=i-n+1;j<=i;j++){ const d = close[j]-a; s += d*d; }
    const sd = Math.sqrt(s/n); return { mid:m, up:m+k*sd, dn:m-k*sd }; });
}
const TVI_BB_MA_TYPES = ['SMA','EMA','RMA','WMA'];
function tviRegisterBoll(){
  tviRegister({
    name: 'BOLL', shortName: 'BB', series: 'price', shouldOhlc: true,
    calcParams: [20, 2],
    figures: [
      { key:'mid', title:'Basis: ', type:'line', styles: tviSolid(TVI_BB.basis), legColor: TVI_BB.basis },
      { key:'up',  title:'Upper: ', type:'line', styles: tviSolid(TVI_BB.up),    legColor: TVI_BB.up },
      { key:'dn',  title:'Lower: ', type:'line', styles: tviSolid(TVI_BB.dn),    legColor: TVI_BB.dn },
    ],
    calc: (dataList, indicator) => {
      const [n, k] = indicator.calcParams;
      const b = tviBoll(tviSrcSeries(dataList, indicator, 3), Math.max(1, n|0), +k, TVI_BB_MA_TYPES[tviIn(indicator, 'maType', 0)]);
      const off = tviIn(indicator, 'offset', 0)|0;
      return tviShift(b, off).map(v=> v || {});
    },
    draw: ({ ctx, indicator, visibleRange, xAxis, yAxis }) => {
      const res = indicator.result || []; const pts = [];
      for(let i=visibleRange.from;i<visibleRange.to;i++){ const r = res[i]; if(r && r.up!=null) pts.push({ x:xAxis.convertToPixel(i), yu:yAxis.convertToPixel(r.up), yd:yAxis.convertToPixel(r.dn) }); }
      const fc = tviFill(indicator, '~bg');
      if(fc && pts.length > 1){ ctx.save(); ctx.fillStyle = fc; ctx.beginPath();
        pts.forEach((p,j)=> j ? ctx.lineTo(p.x,p.yu) : ctx.moveTo(p.x,p.yu));
        for(let j=pts.length-1;j>=0;j--) ctx.lineTo(pts[j].x, pts[j].yd);
        ctx.closePath(); ctx.fill(); ctx.restore(); }
      return false;
    },
  });
}
tviRegisterBoll();

// --- Keltner Channels (TV "Keltner Channels") ---------------------------------------------
// calcParams: [Length 20, Multiplier 2]. Input: Source close, Use Exponential MA (on),
// Bands Style (Average True Range | True Range | Range), ATR Length 10. Pine:
// ma = useEMA ? ema(src,len) : sma(src,len); range = ATR(atrLen) | tr(true) | rma(high−low, len);
// upper/lower = ma ± range·mult. Tiga garis biru + background antar band.
const TVI_KC = '#2962FF';
const TVI_KC_STYLES = ['Average True Range','True Range','Range'];
function tviKeltner(dataList, src, n, mult, useEma, style, atrLen){
  const ma = useEma ? tviEma(src, n) : tviSma(src, n);
  const rng = style===1 ? tviTrueRange(dataList)
            : style===2 ? tviRma(dataList.map(k=>k.high - k.low), n)
            : tviAtr(dataList, atrLen, 'RMA');
  return ma.map((m,i)=>{ const r = rng[i]; return (m==null || r==null) ? null : { mid:m, up:m + r*mult, dn:m - r*mult }; });
}
function tviRegisterKeltner(){
  tviRegister({
    name: 'KC', shortName: 'KC', series: 'price', shouldOhlc: true,
    calcParams: [20, 2],
    figures: [
      { key:'up',  title:'Upper: ', type:'line', styles: tviSolid(TVI_KC), legColor: TVI_KC },
      { key:'mid', title:'Basis: ', type:'line', styles: tviSolid(TVI_KC), legColor: TVI_KC },
      { key:'dn',  title:'Lower: ', type:'line', styles: tviSolid(TVI_KC), legColor: TVI_KC },
    ],
    calc: (dataList, indicator) => {
      const [n, m] = indicator.calcParams;
      const r = tviKeltner(dataList, tviSrcSeries(dataList, indicator, 3), Math.max(1, n|0), +m || 2,
        !!tviIn(indicator, 'useEma', 1), tviIn(indicator, 'bandStyle', 0)|0, Math.max(1, tviIn(indicator, 'atrLen', 10)|0));
      return r.map(v=> v || {});
    },
    draw: ({ ctx, indicator, visibleRange, xAxis, yAxis }) => {
      const res = indicator.result || []; const pts = [];
      for(let i=visibleRange.from;i<visibleRange.to;i++){ const r = res[i]; if(r && r.up!=null && r.dn!=null) pts.push({ x:xAxis.convertToPixel(i), yu:yAxis.convertToPixel(r.up), yd:yAxis.convertToPixel(r.dn) }); }
      const fc = tviFill(indicator, '~bg');
      if(fc && pts.length > 1){ ctx.save(); ctx.fillStyle = fc; ctx.beginPath();
        pts.forEach((p,j)=> j ? ctx.lineTo(p.x,p.yu) : ctx.moveTo(p.x,p.yu));
        for(let j=pts.length-1;j>=0;j--) ctx.lineTo(pts[j].x, pts[j].yd);
        ctx.closePath(); ctx.fill(); ctx.restore(); }
      return false;
    },
  });
}
tviRegisterKeltner();

// --- Donchian Channels (TV "Donchian Channels") -------------------------------------------
// calcParams: [Length 20]; input Offset. lower = lowest(low, n), upper = highest(high, n),
// basis = rata-rata keduanya. Upper/Lower biru, Basis oranye, background antar band.
const TVI_DC = { band:'#2962FF', basis:'#FF6D00' };
function tviRegisterDonchian(){
  tviRegister({
    name: 'DC', shortName: 'DC', series: 'price', shouldOhlc: true,
    calcParams: [20],
    figures: [
      { key:'mid', title:'Basis: ', type:'line', styles: tviSolid(TVI_DC.basis), legColor: TVI_DC.basis },
      { key:'up',  title:'Upper: ', type:'line', styles: tviSolid(TVI_DC.band),  legColor: TVI_DC.band },
      { key:'dn',  title:'Lower: ', type:'line', styles: tviSolid(TVI_DC.band),  legColor: TVI_DC.band },
    ],
    calc: (dataList, indicator) => {
      const n = Math.max(1, indicator.calcParams[0]|0);
      const r = dataList.map((_,i)=>{ if(i < n-1) return null; let hh=-Infinity, ll=Infinity;
        for(let j=i-n+1;j<=i;j++){ const b=dataList[j]; if(b.high>hh) hh=b.high; if(b.low<ll) ll=b.low; }
        return { up:hh, dn:ll, mid:(hh+ll)/2 }; });
      return tviShift(r, tviIn(indicator, 'offset', 0)|0).map(v=> v || {});
    },
    draw: ({ ctx, indicator, visibleRange, xAxis, yAxis }) => {
      const res = indicator.result || []; const pts = [];
      for(let i=visibleRange.from;i<visibleRange.to;i++){ const r = res[i]; if(r && r.up!=null && r.dn!=null) pts.push({ x:xAxis.convertToPixel(i), yu:yAxis.convertToPixel(r.up), yd:yAxis.convertToPixel(r.dn) }); }
      const fc = tviFill(indicator, '~bg');
      if(fc && pts.length > 1){ ctx.save(); ctx.fillStyle = fc; ctx.beginPath();
        pts.forEach((p,j)=> j ? ctx.lineTo(p.x,p.yu) : ctx.moveTo(p.x,p.yu));
        for(let j=pts.length-1;j>=0;j--) ctx.lineTo(pts[j].x, pts[j].yd);
        ctx.closePath(); ctx.fill(); ctx.restore(); }
      return false;
    },
  });
}
tviRegisterDonchian();

// --- Pivot Points Standard (TV "Pivot Points Standard") -----------------------------------
// calcParams: [Number of Pivots Back 15]. Input: Type (Traditional | Fibonacci | Woodie | Classic |
// DM | Camarilla — urutan TV; indeks tersimpan = urutan TVI_PIVOT_TYPES, Woodie & DM ditambah di
// belakang supaya pilihan lama tak bergeser), Pivots Timeframe (Auto | Daily | Weekly | Monthly | Yearly). Level tiap periode
// dihitung dari H/L/C periode SEBELUMNYA (bar chart sendiri, dikelompokkan per periode dagang FX
// 17:00 NY — tviAnchorKey) lalu digambar sbg segmen horizontal selebar periode + label kiri.
// Auto ala Pine: intraday ≤15m → 1D, intraday lain → 1W, harian → 1M, mingguan/bulanan → 12M.
const TVI_PIVOT_COLOR = '#FB8C00';
const TVI_PIVOT_TYPES = ['Traditional','Fibonacci','Classic','Camarilla','Woodie','DM'];
const TVI_PIVOT_TFS = ['Auto','Daily','Weekly','Monthly','Yearly'];
const TVI_PIVOT_KEYS = ['P','R1','S1','R2','S2','R3','S3','R4','S4','R5','S5'];
function tviPivotAnchor(sel){
  if(sel !== 'Auto') return { Daily:'Session', Weekly:'Week', Monthly:'Month', Yearly:'Year' }[sel] || 'Session';
  const d = (typeof DUR !== 'undefined' && typeof currentTF !== 'undefined') ? DUR[currentTF] : 0;
  if(!d || d < DUR.D) return d && d > DUR.M15 ? 'Week' : 'Session';
  return d >= DUR.W ? 'Year' : 'Month';
}
// level satu periode dari H/L/C(/O) periode sebelumnya → {P, R1.., S1..} (level tak terdefinisi = absen).
// O = open periode sebelumnya (DM), curO = open periode ini (Woodie). Rumus: dokumentasi TV
// (docs/tv-gap-research-2026-12-03.md "Pivot Points Standard").
function tviPivotLevels(type, H, L, C, O, curO){
  if(type === 'Woodie'){
    const P = (H + L + 2*curO) / 4, R = H - L, o = { P, R1: 2*P - L, S1: 2*P - H, R2: P + R, S2: P - R };
    o.R3 = H + 2*(P - L); o.S3 = L - 2*(H - P); o.R4 = o.R3 + R; o.S4 = o.S3 - R;
    return o;
  }
  if(type === 'DM'){   // hanya P, R1, S1
    const X = C === O ? H + L + 2*C : C > O ? 2*H + L + C : 2*L + H + C;
    return { P: X/4, R1: X/2 - L, S1: X/2 - H };
  }
  const P = (H + L + C) / 3, R = H - L, o = { P };
  if(type === 'Fibonacci'){
    [0.382, 0.618, 1].forEach((f,i)=>{ o['R'+(i+1)] = P + f*R; o['S'+(i+1)] = P - f*R; });
  } else if(type === 'Classic'){
    o.R1 = 2*P - L; o.S1 = 2*P - H;
    for(let i=2;i<=4;i++){ o['R'+i] = P + (i-1)*R; o['S'+i] = P - (i-1)*R; }
  } else if(type === 'Camarilla'){
    [12, 6, 4, 2].forEach((d,i)=>{ o['R'+(i+1)] = C + 1.1*R/d; o['S'+(i+1)] = C - 1.1*R/d; });
    o.R5 = o.R4 + 1.168*(o.R4 - o.R3); o.S5 = o.S4 - 1.168*(o.S3 - o.S4);
  } else {   // Traditional
    o.R1 = 2*P - L; o.S1 = 2*P - H; o.R2 = P + R; o.S2 = P - R;
    o.R3 = H + 2*(P - L); o.S3 = L - 2*(H - P);
    o.R4 = P*3 + (H - 3*L); o.S4 = P*3 - (3*H - L);
    o.R5 = P*4 + (H - 4*L); o.S5 = P*4 - (4*H - L);
  }
  return o;
}
// per bar: {pk: nomor periode, lv: level periode itu} — hanya `back` periode terakhir yang punya level.
function tviPivots(dataList, type, anchor, back){
  const per = [];   // [{start, end, H, L, C}]
  let key = null;
  dataList.forEach((k,i)=>{ const kk = tviAnchorKey(k.timestamp, anchor);
    if(kk !== key){ key = kk; per.push({ start:i, end:i, O:k.open, H:k.high, L:k.low, C:k.close }); }
    else { const p = per[per.length-1]; p.end = i; if(k.high > p.H) p.H = k.high; if(k.low < p.L) p.L = k.low; p.C = k.close; } });
  const out = dataList.map(()=>null);
  for(let j = Math.max(1, per.length - back); j < per.length; j++){
    const prev = per[j-1], lv = tviPivotLevels(type, prev.H, prev.L, prev.C, prev.O, per[j].O);
    for(let i = per[j].start; i <= per[j].end; i++) out[i] = { pk:j, lv };
  }
  return out;
}
function tviRegisterPivots(){
  tviRegister({
    name: 'PIVOT', shortName: 'Pivots', series: 'price', shouldOhlc: true,
    calcParams: [15],
    figures: [],
    calc: (dataList, indicator) => {
      const type = TVI_PIVOT_TYPES[tviIn(indicator, 'type', 0)] || 'Traditional';
      const anchor = tviPivotAnchor(TVI_PIVOT_TFS[tviIn(indicator, 'tf', 0)] || 'Auto');
      return tviPivots(dataList, type, anchor, Math.max(1, indicator.calcParams[0]|0)).map(v=> v || {});
    },
    draw: ({ ctx, indicator, visibleRange, xAxis, yAxis, bounding, barSpace }) => {
      const res = indicator.result || []; if(!res.length || !tviShown(indicator, '~lines')) return false;
      const col = tviCol(indicator, '~lines', TVI_PIVOT_COLOR);
      const half = ((barSpace && barSpace.halfGapBar) || 3);
      ctx.save(); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1; ctx.setLineDash([]);   // solid (state dash kanvas bisa bocor)
      ctx.font = '10px ' + (typeof AXIS_FONT !== 'undefined' ? AXIS_FONT : 'sans-serif'); ctx.textBaseline = 'bottom';
      const dec = (typeof priceDecimals === 'function') ? priceDecimals() : 5;
      // kelompokkan bar tampak per periode; periode terakhir memanjang sampai tepi kanan pane
      let i = Math.max(0, visibleRange.from - 1);
      while(i < Math.min(res.length, visibleRange.to + 1)){
        const r = res[i]; if(!r || r.pk == null){ i++; continue; }
        let j = i; while(j + 1 < res.length && res[j+1] && res[j+1].pk === r.pk) j++;
        const x1 = xAxis.convertToPixel(i) - half;
        const x2 = j === res.length - 1 ? bounding.width : xAxis.convertToPixel(j) + half;
        TVI_PIVOT_KEYS.forEach(k=>{ const v = r.lv[k]; if(v == null || !isFinite(v)) return;
          const y = Math.round(yAxis.convertToPixel(v)) + 0.5;
          ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
          ctx.fillText(k + ' (' + v.toFixed(dec) + ')', x1 + 2, y - 2); });
        i = j + 1;
      }
      ctx.restore();
      return false;
    },
  });
}
tviRegisterPivots();

// --- Volume (TV "Volume") -----------------------------------------------------------------
// calcParams: [MA on 0|1, MA Length 20]. Batang hijau/merah 50% menurut close ≥ open (TV), MA
// volume biru MATI secara default (bawaan KLC: 3 MA 5/10/20 selalu tampil).
const TVI_VOL = { up:'#26A69A', dn:'#EF5350', ma:'#2962FF' };   // batang digambar 50% (TV)
function tviRegisterVol(){
  tviRegister({
    name: 'VOL', shortName: 'Vol', series: 'volume', precision: 0, shouldFormatBigNumber: true, minValue: 0,
    calcParams: [0, 20],
    figures: [
      { key:'volume', title:'Volume: ', type:'bar', baseValue:0,
        tviColors: [{ k:'up', label:'Growing', color:TVI_VOL.up }, { k:'dn', label:'Falling', color:TVI_VOL.dn }],
        styles: ({ prev, current }, ind) => { const k = current.kLineData, pk = prev && prev.kLineData;
          // TV "Color based on previous close": naik bila close ≥ close bar sebelumnya (default: close ≥ open).
          const up = k && (tviIn(ind, 'prevClose', 0) && pk ? k.close >= pk.close : k.close >= k.open);
          const c = tviRgba(tviBarCol(ind, 'volume', up?'up':'dn', up?TVI_VOL.up:TVI_VOL.dn), 0.5);
          return { style:'fill', color:c, borderColor:c }; } },
      { key:'ma', title:'MA: ', type:'line', styles: tviSolid(TVI_VOL.ma), legColor: TVI_VOL.ma },
    ],
    calc: (dataList, indicator) => {
      const [on, n] = indicator.calcParams;
      const v = dataList.map(k=> +k.volume || 0);
      const ma = on ? tviSma(v, Math.max(1, n|0)) : [];
      return dataList.map((_,i)=> ma[i]==null ? { volume:v[i] } : { volume:v[i], ma:ma[i] });
    },
  });
}
tviRegisterVol();

// --- MA / EMA (TV "Moving Average Simple/Exponential") -----------------------------------
// Rumus = bawaan KLC (ta.sma / ta.ema berbenih SMA) — didaftarkan ulang supaya tiap garis punya
// warna sendiri & ikut lapisan Style. Luna tetap boleh banyak periode dalam satu indikator
// (TV: satu garis per instance); garis pertama biru TV.
const TVI_MA_PAL = ['#2962FF','#FF6D00','#E91E63','#00BCD4','#9C27B0','#4CAF50'];
function tviRegisterMaLike(name, fn){
  const pre = name.toLowerCase();
  const figs = cp => cp.map((n,i)=>{ const c = TVI_MA_PAL[i % TVI_MA_PAL.length];
    return { key:pre+(i+1), title:name+n+': ', type:'line', styles: tviSolid(c), legColor: c }; });
  tviRegister({
    name, shortName: name, series: 'price', shouldOhlc: true,
    calcParams: [9],
    figures: figs([9]),
    regenerateFigures: cp => figs(cp),
    calc: (dataList, indicator) => {
      const src = tviSrcSeries(dataList, indicator, 3), off = tviIn(indicator, 'offset', 0)|0;
      const lines = indicator.calcParams.map(n=>tviShift(fn(src, Math.max(1, n|0)), off));
      return dataList.map((_,i)=>{ const r = {}; lines.forEach((a,j)=>{ if(a[i]!=null) r[pre+(j+1)] = a[i]; }); return r; });
    },
  });
}
tviRegisterMaLike('MA', tviSma);
tviRegisterMaLike('EMA', tviEma);
