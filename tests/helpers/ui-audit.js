// Audit tata letak — menangkap UI "berantakan" yang lolos dari tes perilaku: tombol Template tanpa CSS
// (PR #272) membungkus 2 baris & mendorong Close keluar dialog, padahal semua tes fungsional hijau.
// Mengukur hasil render nyata di dalam `selector`, mengembalikan daftar temuan (kosong = rapi):
//   clipped   — elemen daun (kontrol/teks) melewati tepi leluhur overflow:hidden|clip  (> 1px)
//   wrapped   — teks tombol pecah ke >1 baris
//   ua-font   — kontrol form masih berfont bawaan browser (tak tersentuh CSS)
//   hscroll   — kontainer scroll punya scroll horizontal
//   offscreen — root keluar viewport
// Dijalankan di halaman lewat page.evaluate(auditLayout, selector).
function auditLayout(selector) {
  const roots = [...document.querySelectorAll(selector)];
  const out = [];
  if (!roots.length) return [{ kind: 'missing', el: selector }];
  // font bawaan browser per jenis kontrol: elemen di shadow root tanpa stylesheet = gaya UA saja
  const host = document.createElement('div'); document.body.appendChild(host);
  const sr = host.attachShadow({ mode: 'open' }), uaFont = {};
  for (const t of ['button', 'input', 'select', 'textarea']) { const e = document.createElement(t); sr.appendChild(e); uaFont[t] = getComputedStyle(e).fontFamily; }
  host.remove();
  const desc = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')
    + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '')
    + (!el.children.length && (el.innerText || el.placeholder || '').trim() ? ` "${(el.innerText || el.placeholder).trim().replace(/\s+/g, ' ').slice(0, 24)}"` : '');
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  for (const root of roots) {
    if (!shown(root)) continue;
    const rr = root.getBoundingClientRect();
    if (rr.right > innerWidth + 1 || rr.bottom > innerHeight + 1 || rr.left < -1 || rr.top < -1) out.push({ kind: 'offscreen', el: desc(root) });
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!shown(el) || el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      const leaf = !el.matches('input[type=color]') && (el.matches('button,input,select,textarea,label,svg') || (!el.children.length && el.textContent.trim()));
      if (el !== root && leaf) for (let a = el.parentElement; a; a = a.parentElement) {
        const ac = getComputedStyle(a);
        if (ac.overflowX !== 'visible' || ac.overflowY !== 'visible') {
          if (['hidden', 'clip'].includes(ac.overflowX)) {
            const ar = a.getBoundingClientRect(), px = Math.max(r.right - ar.right, ar.left - r.left);
            if (px > 1) out.push({ kind: 'clipped', el: desc(el), by: desc(a).replace(/ ".*/, ''), px: Math.round(px) });
          }
          break;
        }
        if (a === root) break;
      }
      if (['auto', 'scroll'].includes(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) out.push({ kind: 'hscroll', el: desc(el), px: el.scrollWidth - el.clientWidth });
      if (el.matches('button, select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range])')) {
        if (cs.fontFamily === uaFont[el.tagName.toLowerCase()]) out.push({ kind: 'ua-font', el: desc(el) });
        if (el.matches('button') && !/^(nowrap|pre)$/.test(cs.whiteSpace)) {
          const rg = document.createRange(); rg.selectNodeContents(el);
          const tops = new Set([...rg.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 4)));
          if (tops.size > 1) out.push({ kind: 'wrapped', el: desc(el), lines: tops.size });
        }
      }
    }
  }
  return out;
}

module.exports = { auditLayout };
