// Semua stub jaringan untuk E2E, di satu tempat.
//
// Frontend luna-trade hanya punya SATU gerbang: /api/auth/me (`authGate`,
// js/auth-overlay.js:65). Distub jadi 200 → bootApp() jalan dan layar login dilewati.
// Endpoint lain distub dengan bentuk
// yang meniru handler Go aslinya (api.go / auth.go / main.go) supaya test tak perlu
// server Go, .env, token OANDA, atau luna.db.
//
// Bentuk respons yang ditiru:
//   /api/auth/me      → handleMe (auth.go:171)
//   /api/auth/config  → handleAuthConfig (auth.go:56)
//   /api/candles      → passthrough OANDA (main.go:246) = {candles:[{time,mid,volume,complete}]}
//   /api/alerts       → []alertView (api.go:131)
//   /api/news/calendar→ calResponse (news.go:57)
//   /api/positions    → {positions:[…]}, /api/journal → {trades:[…]} (index.html pra-Fase-2:2803-2810)

const fs = require('fs');
const path = require('path');

const CANDLES = JSON.parse(fs.readFileSync(path.join(__dirname, 'candles-eurusd-m15.json'), 'utf8'));
const KLINECHARTS = fs.readFileSync(path.join(__dirname, 'klinecharts-9.8.10.min.js'), 'utf8');

const FIXTURE_LAST_TS = Date.parse(CANDLES.candles[CANDLES.candles.length - 1].time);
const FIXTURE_LAST_CLOSE = +CANDLES.candles[CANDLES.candles.length - 1].mid.c;

// State server palsu, per-page. Dikembalikan ke test supaya bisa diperiksa/dimanipulasi.
function newState() {
  return {
    // `id` ditiru dari handleMe (auth.go): frontend memakainya untuk menskopkan cermin gambar
    // per akun (`br_draws_<uid>_<INST>`). Tanpa id di stub, semua test akan memakai skop fallback
    // dan justru melewatkan bug yang skop itu cegah.
    user: { id: 1, email: 'e2e@luna.local', name: 'Luna E2E', picture: '', is_admin: false },
    account: { balance: 10000, equity: 10000, unrealizedPl: 0, marginUsed: 0, marginAvailable: 10000 },
    positions: [],
    trades: [],
    alerts: [],
    tracked: [], // event analytics yang dikirim FE (POST /api/track)
    nextId: 1,
    drawings: {},   // instrument → {payload, version}; bertahan lewat page.reload() krn dipegang closure route
    templates: [],  // [{tool, name, style}] — cermin tabel drawing_templates (api.go); bertahan lewat reload
  };
}

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) });

// Kalender news: satu event High USD yang SUDAH rilis + satu yang akan datang, cukup untuk
// smoke (kartu bias, marker on-chart) tanpa bergantung tanggal berjalan.
function calendarFixture(instrument) {
  const at = (offsetMin) => new Date(FIXTURE_LAST_TS + offsetMin * 60000).toISOString();
  return {
    stale: false,
    fetchedAt: at(0),
    instrument: instrument || 'EUR_USD',
    regime: 'risk-on',
    nextRelease: { name: 'Nonfarm Payrolls', currency: 'USD', time: at(90), minsToGo: 90 },
    releases: [
      {
        name: 'CPI y/y',
        time: at(-120),
        currency: 'USD',
        impact: 'High',
        released: true,
        forecast: '3.1%',
        previous: '3.0%',
        actual: '3.4%',
        verdict: {
          surprise: 'hotter',
          usdLean: 'bullish',
          bias: 'bearish',
          label: 'USD bullish',
          playbook: 'Hotter CPI → USD strength.',
        },
      },
      {
        name: 'Nonfarm Payrolls',
        time: at(90),
        currency: 'USD',
        impact: 'High',
        released: false,
        forecast: '180K',
        previous: '175K',
        actual: '',
        verdict: { surprise: '', usdLean: '', bias: '', label: '', playbook: '' },
      },
    ],
  };
}

/**
 * Pasang semua stub pada satu page. Kembalikan state server palsu.
 * @param {import('@playwright/test').Page} page
 */
async function installStubs(page) {
  const state = newState();

  // klinecharts dari unpkg → salinan lokal. Tanpa ini, suite bergantung jaringan dan
  // versi di CDN; dengan ini versinya terkunci (kalau CDN berubah, test yang memberi tahu).
  await page.route('https://unpkg.com/klinecharts@**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: KLINECHARTS })
  );

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const method = req.method();
    let body = {};
    if (method === 'POST') {
      try {
        body = req.postDataJSON() || {};
      } catch (_) {
        body = {};
      }
    }

    switch (p) {
      case '/api/auth/me':
        return json(route, state.user);
      case '/api/auth/config':
        return json(route, { google: false });
      case '/api/auth/logout':
        return json(route, { ok: true });

      case '/api/candles':
        return json(route, CANDLES);
      case '/api/quotes': {
        // quotes.go: {candles:{INST:[2 candle D terakhir]}} — data fixture yang sama utk tiap simbol.
        const out = {};
        (url.searchParams.get('instruments') || '').split(',').filter(Boolean)
          .forEach((s) => { out[s] = CANDLES.candles.slice(-2); });
        return json(route, { candles: out });
      }

      case '/api/account':
        return json(route, state.account);
      case '/api/positions':
        return json(route, { positions: state.positions });
      case '/api/journal':
        return json(route, { trades: state.trades });

      case '/api/order': {
        const id = state.nextId++;
        const entry = body.price || FIXTURE_LAST_CLOSE;
        const pos = {
          id,
          instrument: body.instrument || 'EUR_USD',
          dir: body.dir || 'long',
          units: body.units || 1000,
          entry,
          sl: body.sl ?? null,
          tp: body.tp ?? null,
          pnlCcy: 0,
          openedAt: Date.now(),
        };
        state.positions.push(pos);
        return json(route, { ok: true, id, entry, position: pos });
      }
      case '/api/close': {
        const i = state.positions.findIndex((x) => x.id === body.id);
        if (i < 0) return json(route, { error: 'posisi tak ada' }, 404);
        const [p0] = state.positions.splice(i, 1);
        state.trades.push({ ...p0, closedAt: Date.now(), pnlCcy: 0 });
        return json(route, { ok: true, id: body.id, pnlCcy: 0 });
      }
      case '/api/position/sltp': {
        const pos = state.positions.find((x) => x.id === body.id);
        if (!pos) return json(route, { error: 'posisi tak ada' }, 404);
        if ('sl' in body) pos.sl = body.sl;
        if ('tp' in body) pos.tp = body.tp;
        return json(route, { ok: true, position: pos });
      }

      case '/api/alerts': {
        if (method === 'POST') {
          const a = {
            id: state.nextId++,
            instrument: body.instrument || 'EUR_USD',
            price: body.price || 0,
            active: true,
            createdAt: Date.now(),
            triggeredAt: null,
            cond: body.cond || 'cross',
            drawId: body.drawId || '',
            t1: body.t1 ?? null, p1: body.p1 ?? null, t2: body.t2 ?? null, p2: body.p2 ?? null,
            pOff: body.pOff || 0,
            trig: body.trig || 'once', gran: body.gran || '', firedAt: 0,
            ...(body.ind ? { ind: body.ind, value: body.value } : {}),   // alert indikator (api.go)
          };
          state.alerts.push(a);
          return json(route, a);
        }
        return json(route, state.alerts);
      }
      case '/api/alerts/delete': {
        state.alerts = state.alerts.filter((a) => a.id !== body.id);
        return json(route, { ok: true });
      }
      // Kedua rute di bawah SENGAJA meniru status HTTP handler Go asli (400 di jalur gagal),
      // bukan cuma bentuk body — FE membedakan sukses/gagal lewat response.ok (status), bukan
      // field body. Stub yang selalu 200 bikin setiap test jalur-gagal jadi green palsu: lolos
      // di stub, gagal di server sungguhan.
      case '/api/alerts/anchors': {
        const a = state.alerts.find((x) => x.id === body.id);
        if (body.t1 === body.t2) return json(route, { error: 'line cannot be vertical' }, 400);
        if (!a) return json(route, { error: 'alert not found' }, 400);
        Object.assign(a, { t1: body.t1, p1: body.p1, t2: body.t2, p2: body.p2 });
        return json(route, { ok: true });
      }
      case '/api/alerts/by-drawing/delete': {
        if (!body.instrument || !body.drawId) return json(route, { error: 'instrument & drawId required' }, 400);
        const before = state.alerts.length;
        state.alerts = state.alerts.filter((x) => !(x.instrument === body.instrument && x.drawId === body.drawId));
        return json(route, { deleted: before - state.alerts.length });
      }

      case '/api/news/calendar':
        return json(route, calendarFixture(url.searchParams.get('instrument')));
      case '/api/news/headlines':
        return json(route, {
          stale: false,
          fetchedAt: new Date(FIXTURE_LAST_TS).toISOString(),
          instrument: url.searchParams.get('instrument') || 'EUR_USD',
          articles: [
            {
              headline: 'Dollar steadies after hotter CPI print',
              source: 'E2E Wire',
              url: 'https://example.invalid/a',
              datetime: Math.floor(FIXTURE_LAST_TS / 1000) - 3600,
              summary: 'Fixture article.',
              currencies: ['USD'],
            },
          ],
        });

      case '/api/drawings/summary':
        // cermin store.DrawingCounts: instrumen ber-objek saja, urut nama
        return json(route, { instruments: Object.keys(state.drawings).sort()
          .map((k) => ({ instrument: k, count: (state.drawings[k].payload || []).length }))
          .filter((x) => x.count > 0) });

      case '/api/drawings': {
        // Stub INI menyimpan state sungguhan (bukan selalu balas kosong): seluruh test
        // persistensi bergantung pada isinya bertahan lewat reload.
        if (state.failDrawings) return json(route, { error: 'boom' }, 500);
        if (method === 'GET') {
          // 200 tapi bodi bukan objek — uji jalur pertahanan draw-sync.js (ronde review 1):
          // respons tak terbaca HARUS diperlakukan sbg gagal, bukan "server kosong".
          if (state.malformedDrawings) return json(route, null);
          const key = url.searchParams.get('instrument') || '';
          const row = state.drawings[key] || { payload: [], version: 0 };
          return json(route, { payload: row.payload, version: row.version });
        }
        // Simulasi koneksi STALL (server diam, beda dari menolak cepat): route SENGAJA tak
        // pernah di-fulfill, jadi fetch()-nya menggantung sampai pemanggil menyerah sendiri.
        // Dipakai utk menguji batas waktu flush gambar di createLineAlert (js/draw-alert.js).
        if (state.stallDrawings) return;
        // Muatan di atas batas server (256 KB) → 413. Diaktifkan lewat flag supaya test tak perlu
        // benar-benar menggambar ratusan objek untuk menguji jalur penolakan permanennya.
        if (state.tooBigDrawings) return json(route, { error: 'drawings too large' }, 413);
        const row = state.drawings[body.instrument] || { payload: [], version: 0 };
        if ((body.baseVersion | 0) !== row.version) {
          return json(route, { payload: row.payload, version: row.version }, 409);
        }
        state.drawings[body.instrument] = { payload: body.payload, version: row.version + 1 };
        return json(route, { version: row.version + 1 });
      }

      // Template gaya objek (js/draw-templates.js) — cermin handleDrawingTemplate* di api.go.
      case '/api/drawing-templates': {
        if (method === 'GET') return json(route, { templates: state.templates.slice()
          .sort((a, b) => (a.tool + '\u0000' + a.name).localeCompare(b.tool + '\u0000' + b.name)) });
        const name = String(body.name || '').trim();
        if (!body.tool || !name || name.length > 40) return json(route, { error: 'Template name must be 1–40 characters.' }, 400);
        state.templates = state.templates.filter((t) => !(t.tool === body.tool && t.name === name));
        state.templates.push({ tool: body.tool, name, style: body.style });
        return json(route, { ok: true });
      }
      case '/api/drawing-templates/delete':
        state.templates = state.templates.filter((t) => !(t.tool === body.tool && t.name === String(body.name || '').trim()));
        return json(route, { ok: true });

      case '/api/track':
        state.tracked.push(body);
        return json(route, { ok: true });
      case '/api/analytics':
        return json(route, { events: [] });

      // SSE harga: EventSource sudah di-stub di initScript (lihat installPageHarness),
      // jadi jalur ini praktis tak terpakai. Tetap dilayani supaya tak ada request menggantung.
      case '/api/prices':
        return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': stub\n\n' });

      default:
        return json(route, { error: 'stub tak dikenal: ' + p }, 501);
    }
  });

  // Jembatan test → stub. Test berjalan di Node, stub hidup di closure ini; tanpa jembatan,
  // test tak bisa menyemai isi server atau memaksa kegagalan.
  await page.exposeFunction('__seedDrawings', (instrument, payload, version) => {
    state.drawings[instrument] = { payload, version };
  });
  await page.exposeFunction('__drawingsVersion', (instrument) => (state.drawings[instrument] || { version: 0 }).version);
  await page.exposeFunction('__setFailDrawings', (on) => { state.failDrawings = !!on; });
  await page.exposeFunction('__setStallDrawings', (on) => { state.stallDrawings = !!on; });
  await page.exposeFunction('__setMalformedDrawings', (on) => { state.malformedDrawings = !!on; });
  await page.exposeFunction('__setTooBigDrawings', (on) => { state.tooBigDrawings = !!on; });
  await page.exposeFunction('__drawingsPayload', (instrument) => (state.drawings[instrument] || { payload: [] }).payload);
  await page.exposeFunction('__templates', () => state.templates);
  await page.exposeFunction('__alertCount', () => state.alerts.length);
  await page.exposeFunction('__alertRow', (i) => state.alerts[i] || null);

  return state;
}

module.exports = {
  installStubs,
  CANDLES,
  FIXTURE_LAST_TS,
  FIXTURE_LAST_CLOSE,
  calendarFixture,
};
