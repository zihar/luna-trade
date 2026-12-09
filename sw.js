// Service worker Luna Trade — syarat "Install app" (PWA) di Chrome Android, plus cadangan offline.
//
// Strategi: NETWORK-FIRST untuk aset same-origin (index.html, css/, js/, assets/). Server menyajikan
// semuanya no-cache (main.go noCache) dan deploy tak meng-hash nama file — cache-first akan menahan
// versi lama sampai SW berganti. Jadi selalu ambil dari jaringan; cache hanya dipakai saat offline.
//
// TIDAK disentuh (lewat ke jaringan apa adanya):
//  - /api/** — harga, posisi, auth, SSE /api/prices: harus selalu live & tak boleh tersimpan.
//  - lintas-origin (klinecharts dari unpkg, gambar avatar Google) — juga supaya stub route
//    Playwright (tests/fixtures/api.js) tetap mencegatnya; request SW tak lewat page.route.
//  - selain GET.
const CACHE = 'luna-shell-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await caches.match('/chart');   // aplikasi (pages.go); `/` = landing
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
