// Bangkitkan testdata/ind_golden.json dari fungsi JS ASLI (js/ind-tv.js) — rujukan paritas rumus Go
// (indmath_test.go). Jalankan ulang bila rumus indikator di js/ind-tv.js berubah:
//   node testdata/gen-ind-golden.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'js/ind-tv.js'), 'utf8');
// ambil definisi fungsi top-level tertentu apa adanya (bukan salinan) lalu evaluasi
const pick = (name) => {
  const i = src.indexOf(`function ${name}(`); if (i < 0) throw new Error('tak ketemu: ' + name);
  let depth = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) break; }
  return src.slice(i, j + 1);
};
const names = ['tviSma', 'tviSmooth', 'tviRma', 'tviEma', 'tviWma', 'tviMa', 'tviRsi', 'tviSrcAt'];
const lib = new Function(names.map(pick).join('\n') + `\nreturn {${names.join(',')}};`)();
const fx = require(path.join(root, 'tests/fixtures/candles-eurusd-m15.json')).candles
  .map((c) => ({ open: +c.mid.o, high: +c.mid.h, low: +c.mid.l, close: +c.mid.c }));
const cases = [
  { name: 'RSI', params: [14, 14], src: 'close', maType: 'SMA' },
  { name: 'RSI', params: [14, 14], src: 'close', maType: 'RMA' },
  { name: 'RSI', params: [7, 9], src: 'hl2', maType: 'EMA' },
  { name: 'RSI', params: [21, 5], src: 'ohlc4', maType: 'WMA' },
];
const out = cases.map((c) => {
  const rsi = lib.tviRsi(fx.map((k) => lib.tviSrcAt(k, c.src)), c.params[0]);
  const ma = lib.tviMa(c.maType, rsi, c.params[1]);
  return { spec: c, lines: { rsi, rsiMa: ma } };
});
fs.writeFileSync(path.join(__dirname, 'ind_golden.json'), JSON.stringify(out));
console.log('ind_golden.json:', out.length, 'kasus');
