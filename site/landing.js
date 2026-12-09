// Demo Bar Replay di landing (landing.html): candle muncul satu per satu, sisi kanan = "masa depan"
// yang ditutup tirai — persis konsep replay. Data SINTETIS (random walk ber-seed), bukan data
// OANDA: lisensi API OANDA tak mengizinkan redistribusi ke pengunjung anonim.
// Satu momen gerak saja: ungkap cepat → beberapa langkah replay → garis tren & posisi muncul → diam.
// prefers-reduced-motion → langsung keadaan akhir.
(function () {
  const svg = document.getElementById('lpChart');
  if (!svg) return;
  const NS = 'http://www.w3.org/2000/svg';
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // mulberry32 — seed tetap supaya bentuk chart sama tiap kunjungan
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const rand = rng(20261209);
  const BASE = [];
  let p = 1.0842, drift = 0;
  for (let i = 0; i < 220; i++) {
    drift = drift * 0.86 + (rand() - 0.5) * 0.0009;
    const o = p, c = o + drift + (rand() - 0.5) * 0.0012;
    const h = Math.max(o, c) + rand() * 0.0007, l = Math.min(o, c) - rand() * 0.0007;
    BASE.push({ o, h, l, c }); p = c;
  }

  const el = (name, attrs, parent) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    (parent || svg).appendChild(n); return n;
  };

  let shown = 0, layout = null, timers = [];

  function render() {
    const W = Math.max(320, svg.clientWidth), H = Math.max(200, svg.clientHeight);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const AXIS = 62, plotW = W - AXIS, pad = 18;
    const space = W < 600 ? 7 : 10;
    const n = Math.min(BASE.length, Math.floor(plotW / space) - 1);
    const data = BASE.slice(BASE.length - n);
    const cursorIdx = Math.round(n * 0.7);
    let lo = Infinity, hi = -Infinity;
    data.forEach((d) => { lo = Math.min(lo, d.l); hi = Math.max(hi, d.h); });
    const y = (v) => pad + (hi - v) / (hi - lo) * (H - pad * 2);
    const x = (i) => space / 2 + i * space + 4;

    const defs = el('defs', {});
    const pat = el('pattern', { id: 'lpHatch', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('rect', { width: 8, height: 8, fill: '#0e0f14' }, pat);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 8, stroke: '#1d1e25', 'stroke-width': 3 }, pat);

    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * k / 4, yy = y(v);
      el('line', { class: 'grid', x1: 0, x2: plotW, y1: yy, y2: yy });
      el('text', { class: 'axis', x: plotW + 10, y: yy + 4 }).textContent = v.toFixed(4);
    }

    const bars = data.map((d, i) => {
      const g = el('g', { class: 'bar ' + (d.c >= d.o ? 'up' : 'down') });
      el('line', { class: 'wick', x1: x(i), x2: x(i), y1: y(d.h), y2: y(d.l) }, g);
      const top = y(Math.max(d.o, d.c)), bh = Math.max(1, Math.abs(y(d.o) - y(d.c)));
      el('rect', { x: x(i) - space * 0.32, y: top, width: space * 0.64, height: bh, rx: 1 }, g);
      return g;
    });

    // Tirai SEBELUM gambar: garis tren & posisi tampil di atas "masa depan" (seperti di aplikasi).
    const curtain = el('rect', { class: 'curtain', y: 0, height: H, width: 0, x: 0 });
    // garis tren: dua low terendah di paruh pertama & kedua sebelum kursor
    const lowIdx = (a, b) => { let m = a; for (let i = a; i < b; i++) if (data[i].l < data[m].l) m = i; return m; };
    const a = lowIdx(4, Math.floor(cursorIdx * 0.5)), b = lowIdx(Math.floor(cursorIdx * 0.55), cursorIdx - 3);
    const slope = (y(data[b].l) - y(data[a].l)) / (x(b) - x(a));
    const trend = el('line', { class: 'trend', x1: x(a), y1: y(data[a].l), x2: plotW, y2: y(data[a].l) + slope * (plotW - x(a)) });

    // posisi long di kursor: entry = close bar kursor, SL di bawah, TP 2R
    const cx = x(cursorIdx) + space / 2, ent = data[cursorIdx].c, risk = (hi - lo) * 0.09;
    const pos = el('g', { class: 'pos' });
    const pw = Math.min(plotW - cx - 6, space * 16);
    el('rect', { class: 'tp', x: cx, y: y(ent + risk * 2), width: pw, height: y(ent) - y(ent + risk * 2) }, pos);
    el('rect', { class: 'sl', x: cx, y: y(ent), width: pw, height: y(ent - risk) - y(ent) }, pos);
    el('line', { class: 'entry', x1: cx, x2: cx + pw, y1: y(ent), y2: y(ent) }, pos);

    const cursor = el('line', { class: 'cursor', y1: 0, y2: H });
    const future = el('text', { class: 'future', y: 28 });
    future.textContent = 'Hidden until you get there';

    layout = { bars, trend, pos, curtain, cursor, future, x, space, plotW, cursorIdx, n };
    paint();
  }

  function paint() {
    const L = layout; if (!L) return;
    L.bars.forEach((g, i) => g.classList.toggle('on', i < shown));
    const edge = shown > 0 ? L.x(shown - 1) + L.space / 2 : 0;
    L.curtain.setAttribute('x', edge); L.curtain.setAttribute('width', Math.max(0, L.plotW - edge));
    L.cursor.setAttribute('x1', edge); L.cursor.setAttribute('x2', edge);
    L.future.setAttribute('x', edge + 14);
    L.future.style.display = L.plotW - edge > 190 ? '' : 'none';
    L.trend.classList.toggle('on', shown >= L.cursorIdx - 2);
    L.pos.classList.toggle('on', shown >= L.cursorIdx + 1);
  }

  function play() {
    timers.forEach(clearTimeout); timers = [];
    const L = layout, stop = L.cursorIdx + 1;
    if (reduce) { shown = stop; paint(); return; }
    shown = 0;
    const fast = L.cursorIdx - 6;
    for (let i = 1; i <= stop; i++) {
      const t = i <= fast ? i * 14 : fast * 14 + 400 + (i - fast) * 520;
      timers.push(setTimeout(() => { shown = i; paint(); }, t));
    }
  }

  render(); play();
  let rz = null;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      const done = shown >= layout.cursorIdx + 1;
      render();
      if (done) { shown = layout.cursorIdx + 1; paint(); } else play();
    }, 150);
  });
})();
