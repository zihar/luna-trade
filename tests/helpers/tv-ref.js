// Implementasi RUJUKAN rumus indikator TradingView (Pine built-in), ditulis naif & terpisah
// dari js/ind-tv.js — supaya test membandingkan dua implementasi independen, bukan kode
// produksi dengan dirinya sendiri. Semua fungsi: array angka → array (null = na).

/** ta.rma: seed = SMA n nilai pertama, lalu (prev*(n-1)+x)/n. */
function rma(src, n) {
  const out = src.map(() => null);
  let start = -1;
  for (let i = 0; i < src.length; i++) if (src[i] != null) { start = i; break; }
  if (start < 0 || start + n - 1 >= src.length) return out;
  let seed = 0;
  for (let i = start; i < start + n; i++) seed += src[i];
  let prev = seed / n;
  out[start + n - 1] = prev;
  for (let i = start + n; i < src.length; i++) { prev = (prev * (n - 1) + src[i]) / n; out[i] = prev; }
  return out;
}

/** ta.sma naif: jendela n, na bila ada na di jendela. */
function sma(src, n) {
  return src.map((_, i) => {
    if (i < n - 1) return null;
    const w = src.slice(i - n + 1, i + 1);
    return w.some((v) => v == null) ? null : w.reduce((a, b) => a + b, 0) / n;
  });
}

/** ta.ema naif: seed SMA n nilai valid pertama, alpha 2/(n+1). */
function ema(src, n) {
  const out = src.map(() => null);
  const a = 2 / (n + 1);
  let prev = null, seen = [];
  for (let i = 0; i < src.length; i++) {
    if (src[i] == null) continue;
    if (prev == null) {
      seen.push(src[i]);
      if (seen.length === n) { prev = seen.reduce((x, y) => x + y, 0) / n; out[i] = prev; }
    } else { prev = a * src[i] + (1 - a) * prev; out[i] = prev; }
  }
  return out;
}

/** ta.rsi(close, n) — Wilder. */
function rsi(close, n) {
  const up = close.map((c, i) => (i === 0 ? null : Math.max(c - close[i - 1], 0)));
  const dn = close.map((c, i) => (i === 0 ? null : Math.max(close[i - 1] - c, 0)));
  const u = rma(up, n), d = rma(dn, n);
  return u.map((x, i) => (x == null ? null : d[i] === 0 ? 100 : x === 0 ? 0 : 100 - 100 / (1 + x / d[i])));
}

/** MACD TV: ema(fast)−ema(slow), signal ema, hist = macd − signal (tanpa ×2). */
function macd(close, fast, slow, sig) {
  const f = ema(close, fast), s = ema(close, slow);
  const m = f.map((v, i) => (v == null || s[i] == null ? null : v - s[i]));
  const sg = ema(m, sig);
  return { macd: m, signal: sg, hist: m.map((v, i) => (v == null || sg[i] == null ? null : v - sg[i])) };
}

/**
 * VWAP anchor Session (hari dagang FX mulai 17:00 New York), source hlc3, stdev band.
 * `dayKey(ts)` diberikan pemanggil (pakai Intl di Node) supaya rujukan tak memakai kode produksi.
 */
function vwapSession(bars, dayKey, mult) {
  let key = null, sv = 0, sx = 0, sx2 = 0;
  return bars.map((b) => {
    const k = dayKey(b.t);
    if (k !== key) { key = k; sv = sx = sx2 = 0; }
    const x = (b.h + b.l + b.c) / 3;
    sv += b.v; sx += b.v * x; sx2 += b.v * x * x;
    if (!sv) return null;
    const m = sx / sv, sd = Math.sqrt(Math.max(sx2 / sv - m * m, 0));
    return { vwap: m, up: m + mult * sd, dn: m - mult * sd };
  });
}

/** Tanggal hari dagang FX: tanggal New York dari (t + 7 jam). */
function fxTradingDay(ts) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ts + 7 * 3600000));
}

/** ta.stoch naif atas bar {h,l,c}. */
function stoch(bars, n) {
  return bars.map((b, i) => {
    if (i < n - 1) return null;
    const w = bars.slice(i - n + 1, i + 1);
    const hh = Math.max(...w.map((x) => x.h)), ll = Math.min(...w.map((x) => x.l));
    return hh === ll ? null : (100 * (b.c - ll)) / (hh - ll);
  });
}

/** ta.stoch(x, x, x, n) atas satu seri (Stoch RSI): na bila ada na di jendela. */
function stochOf(src, n) {
  return src.map((v, i) => {
    if (i < n - 1 || v == null) return null;
    const w = src.slice(i - n + 1, i + 1);
    if (w.some((x) => x == null)) return null;
    const hh = Math.max(...w), ll = Math.min(...w);
    return hh === ll ? null : (100 * (v - ll)) / (hh - ll);
  });
}

/** Donchian: highest(high, n) / lowest(low, n) / rata-rata. */
function donchian(bars, n) {
  return bars.map((_, i) => {
    if (i < n - 1) return null;
    const w = bars.slice(i - n + 1, i + 1);
    const up = Math.max(...w.map((x) => x.h)), dn = Math.min(...w.map((x) => x.l));
    return { up, dn, mid: (up + dn) / 2 };
  });
}

/** ta.mfi(hlc3, n): Σ vol·src naik / Σ vol·src turun atas n bar; bar pertama (tanpa change) = na. */
function mfi(bars, n) {
  const src = bars.map((b) => (b.h + b.l + b.c) / 3);
  return bars.map((_, i) => {
    if (i < n) return null;
    let u = 0, d = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const ch = src[j] - src[j - 1];
      if (ch > 0) u += bars[j].v * src[j]; else if (ch < 0) d += bars[j].v * src[j];
    }
    if (d === 0) return u === 0 ? null : 100;
    return 100 - 100 / (1 + u / d);
  });
}

/**
 * Pivot Points Standard "Traditional" per hari dagang FX (fxTradingDay): level hari d dari H/L/C
 * hari sebelumnya. Mengembalikan Map hari → level.
 */
function pivotsTraditionalDaily(bars) {
  const days = [];
  for (const b of bars) {
    const d = fxTradingDay(b.t), last = days[days.length - 1];
    if (!last || last.d !== d) days.push({ d, H: b.h, L: b.l, C: b.c });
    else { last.H = Math.max(last.H, b.h); last.L = Math.min(last.L, b.l); last.C = b.c; }
  }
  const out = new Map();
  for (let i = 1; i < days.length; i++) {
    const { H, L, C } = days[i - 1], P = (H + L + C) / 3;
    out.set(days[i].d, { P, R1: 2 * P - L, S1: 2 * P - H, R2: P + (H - L), S2: P - (H - L),
      R3: H + 2 * (P - L), S3: L - 2 * (H - P), R4: P * 3 + (H - 3 * L), S4: P * 3 - (3 * H - L),
      R5: P * 4 + (H - 4 * L), S5: P * 4 - (4 * H - L) });
  }
  return out;
}

/**
 * Pivot Woodie & DM per hari dagang FX — rumus dokumentasi TV (support 43000521824), ditulis ulang
 * independen dari js/ind-tv.js. Woodie memakai OPEN hari ini; DM memakai open/close hari sebelumnya.
 */
function pivotsDaily(bars, type) {
  const days = [];
  for (const b of bars) {
    const d = fxTradingDay(b.t), last = days[days.length - 1];
    if (!last || last.d !== d) days.push({ d, O: b.o, H: b.h, L: b.l, C: b.c });
    else { last.H = Math.max(last.H, b.h); last.L = Math.min(last.L, b.l); last.C = b.c; }
  }
  const out = new Map();
  for (let i = 1; i < days.length; i++) {
    const { O: pO, H: pH, L: pL, C: pC } = days[i - 1], rng = pH - pL;
    if (type === 'Woodie') {
      const P = (pH + pL + 2 * days[i].O) / 4, R3 = pH + 2 * (P - pL), S3 = pL - 2 * (pH - P);
      out.set(days[i].d, { P, R1: 2 * P - pL, S1: 2 * P - pH, R2: P + rng, S2: P - rng, R3, S3, R4: R3 + rng, S4: S3 - rng });
    } else {
      let X = pH + pL + 2 * pC;
      if (pC > pO) X = 2 * pH + pL + pC; else if (pC < pO) X = 2 * pL + pH + pC;
      out.set(days[i].d, { P: X / 4, R1: X / 2 - pL, S1: X / 2 - pH });
    }
  }
  return out;
}

/** True range ta.tr(true): bar pertama high − low. */
function trueRange(bars) {
  return bars.map((b, i) => (i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c))));
}

/**
 * ta.supertrend(factor, atrLen) — terjemahan baris-per-baris dari referensi Pine v5:
 *   lowerBand := lowerBand > prevLower or close[1] < prevLower ? lowerBand : prevLower
 *   upperBand := upperBand < prevUpper or close[1] > prevUpper ? upperBand : prevUpper
 *   direction := na(atr[1]) ? 1 : prevST == prevUpper ? (close > upper ? -1 : 1) : (close < lower ? 1 : -1)
 */
function supertrend(bars, factor, n) {
  const atr = rma(trueRange(bars), n);
  const lower = [], upper = [], st = [], dir = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (atr[i] == null) { lower.push(null); upper.push(null); st.push(null); dir.push(null); continue; }
    const src = (b.h + b.l) / 2;
    const pL = lower[i - 1] == null ? 0 : lower[i - 1], pU = upper[i - 1] == null ? 0 : upper[i - 1];
    const c1 = i > 0 ? bars[i - 1].c : null;
    let lo = src - factor * atr[i], up = src + factor * atr[i];
    lo = lo > pL || c1 < pL ? lo : pL;
    up = up < pU || c1 > pU ? up : pU;
    let d;
    if (i === 0 || atr[i - 1] == null) d = 1;
    else if (st[i - 1] === pU) d = b.c > up ? -1 : 1;
    else d = b.c < lo ? 1 : -1;
    lower.push(lo); upper.push(up); dir.push(d); st.push(d === -1 ? lo : up);
  }
  return { st, dir };
}

/** Ichimoku TV: donchian = avg(highest, lowest); lead digeser +(disp−1), lagging −(disp−1). */
function ichimoku(bars, c, b, s, disp) {
  const don = (n) => bars.map((_, i) => {
    if (i < n - 1) return null;
    const w = bars.slice(i - n + 1, i + 1);
    return (Math.max(...w.map((x) => x.h)) + Math.min(...w.map((x) => x.l))) / 2;
  });
  const conv = don(c), base = don(b), lb = don(s);
  const la = conv.map((v, i) => (v == null || base[i] == null ? null : (v + base[i]) / 2));
  const off = disp - 1;
  return {
    conv, base,
    lag: bars.map((_, i) => (i + off < bars.length ? bars[i + off].c : null)),
    spanA: bars.map((_, i) => (i - off >= 0 ? la[i - off] : null)),
    spanB: bars.map((_, i) => (i - off >= 0 ? lb[i - off] : null)),
    futA: la.slice(-off), futB: lb.slice(-off),
  };
}

/** pine_sar — referensi ta.sar dari manual Pine v5 (bar_index 0 = na). */
function sar(bars, start, inc, max) {
  const out = bars.map(() => null);
  let result, maxMin, acc, isBelow;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    let first = false;
    if (i === 1) {
      if (b.c > bars[0].c) { isBelow = true; maxMin = b.h; result = bars[0].l; }
      else { isBelow = false; maxMin = b.l; result = bars[0].h; }
      first = true; acc = start;
    }
    result = result + acc * (maxMin - result);
    if (isBelow) {
      if (result > b.l) { first = true; isBelow = false; result = Math.max(b.h, maxMin); maxMin = b.l; acc = start; }
    } else if (result < b.h) { first = true; isBelow = true; result = Math.min(b.l, maxMin); maxMin = b.h; acc = start; }
    if (!first) {
      if (isBelow) { if (b.h > maxMin) { maxMin = b.h; acc = Math.min(acc + inc, max); } }
      else if (b.l < maxMin) { maxMin = b.l; acc = Math.min(acc + inc, max); }
    }
    if (isBelow) { result = Math.min(result, bars[i - 1].l); if (i > 1) result = Math.min(result, bars[i - 2].l); }
    else { result = Math.max(result, bars[i - 1].h); if (i > 1) result = Math.max(result, bars[i - 2].h); }
    out[i] = result;
  }
  return out;
}

/** CCI TV: hlc3, (src − sma)/(0.015·mean abs dev). */
function cci(bars, n) {
  const src = bars.map((b) => (b.h + b.l + b.c) / 3);
  return src.map((v, i) => {
    if (i < n - 1) return null;
    const w = src.slice(i - n + 1, i + 1), m = w.reduce((a, x) => a + x, 0) / n;
    const dev = w.reduce((a, x) => a + Math.abs(x - m), 0) / n;
    return dev === 0 ? null : (v - m) / (0.015 * dev);
  });
}

/** Williams %R TV: −100..0. */
function wr(bars, n) {
  return bars.map((b, i) => {
    if (i < n - 1) return null;
    const w = bars.slice(i - n + 1, i + 1), hh = Math.max(...w.map((x) => x.h)), ll = Math.min(...w.map((x) => x.l));
    return hh === ll ? null : (100 * (b.c - hh)) / (hh - ll);
  });
}

/** OBV TV: kumulatif sign(Δclose)·volume, bar pertama 0. */
function obv(bars) {
  let s = 0;
  return bars.map((b, i) => (i === 0 ? 0 : (s += Math.sign(b.c - bars[i - 1].c) * b.v)));
}

/** DMI TV (skrip built-in "Directional Movement Index"). */
function dmi(bars, len, lensig) {
  const n = bars.length, plusDM = [], minusDM = [], tr = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) { plusDM.push(null); minusDM.push(null); tr.push(null); continue; }
    const up = bars[i].h - bars[i - 1].h, down = bars[i - 1].l - bars[i].l;
    plusDM.push(up > down && up > 0 ? up : 0);
    minusDM.push(down > up && down > 0 ? down : 0);
    const b = bars[i], pc = bars[i - 1].c;
    tr.push(Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc)));
  }
  const trur = rma(tr, len), p = rma(plusDM, len), m = rma(minusDM, len);
  const plus = p.map((v, i) => (v == null ? null : (100 * v) / trur[i]));
  const minus = m.map((v, i) => (v == null ? null : (100 * v) / trur[i]));
  const x = plus.map((v, i) => (v == null ? null : Math.abs(v - minus[i]) / (v + minus[i] === 0 ? 1 : v + minus[i])));
  return { plus, minus, adx: rma(x, lensig).map((v) => (v == null ? null : 100 * v)) };
}

/** BB TV: SMA ± k·σ populasi (ta.stdev biased). */
function boll(close, n, k) {
  return close.map((_, i) => {
    if (i < n - 1) return null;
    const w = close.slice(i - n + 1, i + 1), m = w.reduce((a, x) => a + x, 0) / n;
    const sd = Math.sqrt(w.reduce((a, x) => a + (x - m) ** 2, 0) / n);
    return { mid: m, up: m + k * sd, dn: m - k * sd };
  });
}

module.exports = { rma, sma, ema, rsi, macd, vwapSession, fxTradingDay, stoch, stochOf, donchian, mfi, pivotsTraditionalDaily, pivotsDaily, trueRange, supertrend, ichimoku, sar, cci, wr, obv, dmi, boll };
