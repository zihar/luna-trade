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

module.exports = { rma, sma, ema, rsi, macd };
