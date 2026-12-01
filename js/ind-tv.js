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

// --- gaya garis ---------------------------------------------------------------------------
const TVI_BAND = '#787B86';
const tviSolid = color => () => ({ color, style:'solid', size:1 });
const tviDash  = color => () => ({ color, style:'dashed', dashedValue:[4,4], size:1 });
// isi area antara dua level horizontal selebar pane (background band RSI/Stoch ala TV).
function tviFillBand(ctx, bounding, yAxis, hi, lo, color){
  const y1 = yAxis.convertToPixel(hi), y2 = yAxis.convertToPixel(lo);
  if(!isFinite(y1) || !isFinite(y2)) return;
  ctx.save(); ctx.fillStyle = color;
  ctx.fillRect(0, Math.min(y1,y2), bounding.width, Math.abs(y2-y1)); ctx.restore();
}

// --- RSI (TV "Relative Strength Index") ---------------------------------------------------
// calcParams: [RSI length, MA length]. TV: Wilder 14, "RSI-based MA" SMA 14, hline 70/50/30
// + background 30..70.
const TVI_RSI_COLOR = '#7E57C2', TVI_RSI_MA_COLOR = '#F7C51B';
function tviRegisterRsi(){
  klinecharts.registerIndicator({
    name: 'RSI', shortName: 'RSI', precision: 2,
    calcParams: [14, 14],
    figures: [
      { key:'rsi',   title:'RSI: ', type:'line', styles: tviSolid(TVI_RSI_COLOR),    legColor: TVI_RSI_COLOR },
      { key:'rsiMa', title:'MA: ',  type:'line', styles: tviSolid(TVI_RSI_MA_COLOR), legColor: TVI_RSI_MA_COLOR },
      { key:'_up',  type:'line', styles: tviDash(TVI_BAND) },
      { key:'_mid', type:'line', styles: tviDash('rgba(120,123,134,0.5)') },
      { key:'_dn',  type:'line', styles: tviDash(TVI_BAND) },
    ],
    calc: (dataList, indicator) => {
      const [len, maLen] = indicator.calcParams;
      const rsi = tviRsi(dataList.map(k=>k.close), Math.max(1, len|0));
      const ma  = tviSma(rsi, Math.max(1, maLen|0));
      return dataList.map((_,i)=>({ rsi: rsi[i]==null?undefined:rsi[i], rsiMa: ma[i]==null?undefined:ma[i],
        _up:70, _mid:50, _dn:30 }));
    },
    draw: ({ ctx, bounding, yAxis }) => {
      tviFillBand(ctx, bounding, yAxis, 70, 30, 'rgba(126,87,194,0.08)');
      return false;   // false → figure bawaan (garis) tetap digambar di atas fill
    },
  });
}
tviRegisterRsi();

// --- MACD (TV "Moving Average Convergence Divergence") ------------------------------------
// calcParams: [Fast 12, Slow 26, Signal 9], EMA semua. Histogram = MACD − Signal (bawaan KLC
// memakai 2×), 4 warna ala TV: di atas nol menguat/melemah, di bawah nol melemah/menguat.
const TVI_MACD_COLOR = '#2962FF', TVI_SIGNAL_COLOR = '#FF6D00';
const TVI_HIST = { upGrow:'#26A69A', upFall:'#B2DFDB', dnGrow:'#FFCDD2', dnFall:'#FF5252' };
function tviHistColor(cur, prev){
  if(cur==null) return TVI_HIST.upGrow;
  const rising = prev!=null && prev < cur;
  return cur >= 0 ? (rising ? TVI_HIST.upGrow : TVI_HIST.upFall) : (rising ? TVI_HIST.dnGrow : TVI_HIST.dnFall);
}
function tviMacd(close, fast, slow, sig){
  const f = tviEma(close, fast), s = tviEma(close, slow);
  const macd = f.map((v,i)=> v==null||s[i]==null ? null : v - s[i]);
  const signal = tviEma(macd, sig);
  const hist = macd.map((v,i)=> v==null||signal[i]==null ? null : v - signal[i]);
  return { macd, signal, hist };
}
function tviRegisterMacd(){
  klinecharts.registerIndicator({
    name: 'MACD', shortName: 'MACD', precision: 5,
    calcParams: [12, 26, 9],
    figures: [
      { key:'hist', title:'Histogram: ', type:'bar', baseValue:0,
        styles: ({ prev, current }) => {
          const c = tviHistColor(current.indicatorData && current.indicatorData.hist, prev.indicatorData && prev.indicatorData.hist);
          return { style:'fill', color:c, borderColor:c };
        } },
      { key:'macd',   title:'MACD: ',   type:'line', styles: tviSolid(TVI_MACD_COLOR),   legColor: TVI_MACD_COLOR },
      { key:'signal', title:'Signal: ', type:'line', styles: tviSolid(TVI_SIGNAL_COLOR), legColor: TVI_SIGNAL_COLOR },
    ],
    calc: (dataList, indicator) => {
      const [fast, slow, sig] = indicator.calcParams.map(v=>Math.max(1, v|0));
      const m = tviMacd(dataList.map(k=>k.close), fast, slow, sig);
      const u = v => v==null ? undefined : v;
      return dataList.map((_,i)=>({ macd:u(m.macd[i]), signal:u(m.signal[i]), hist:u(m.hist[i]) }));
    },
  });
}
tviRegisterMacd();
