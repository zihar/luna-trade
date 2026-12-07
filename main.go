// Luna Trade — proxy tipis untuk OANDA v20.
//
// Serve index.html (same-origin → tak ada masalah CORS) dan relay /api/candles
// ke OANDA dengan token disisipkan dari env (aman, tak pernah sampai ke browser).
//
// Jalankan:
//
//	export OANDA_TOKEN=xxxxxxxx     # personal access token v20
//	export OANDA_ENV=practice       # practice | live (default practice)
//	go run .                        # → http://localhost:8765
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

// loadDotEnv membaca file .env (jika ada) dan menyetel var yang belum di-set di
// environment. Tanpa dependency eksternal; cukup KEY=VALUE per baris.
func loadDotEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return // .env opsional — abaikan kalau tak ada
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k, v = strings.TrimSpace(k), strings.Trim(strings.TrimSpace(v), `"'`)
		if _, exists := os.LookupEnv(k); !exists {
			os.Setenv(k, v)
		}
	}
}

func host() string {
	if os.Getenv("OANDA_ENV") == "live" {
		return "https://api-fxtrade.oanda.com"
	}
	return "https://api-fxpractice.oanda.com"
}

// store = persistensi server-side (journal/fills/snapshot/audit live trading).
// Package-level supaya handler API (api.go) bisa mengaksesnya. Boleh nil saat
// belum ada DB_PATH yang valid — handler live yang akan menjaga nil-nya.
var store *Store

// candles = cache in-memory response /api/candles "terbaru" (lihat candlecache.go
// & docs/candle-cache-plan.md). Meredam thundering-herd ke OANDA saat banyak user
// membuka instrumen+TF sama berbarengan. ~(instrumen × TF) key → cap 80 aman.
var candles = newCandleCache(80)

// oandaHTTP = client untuk ambil candle OANDA. http.DefaultClient tak punya timeout sama sekali:
// saat OANDA tersendat, request menggantung sampai upstream memutus sendiri — handler, singleflight,
// dan browser ikut menunggu. 30 dtk cukup lapang untuk count=5000.
//
// Transport sendiri, bukan DefaultTransport: default-nya hanya menyimpan 2 koneksi idle per host,
// padahal kita menembak OANDA berbarengan (DXY = 6 seri paralel, /api/quotes = 8 paralel tiap
// menit). Sisa koneksi dibuang lalu dibuka ulang (TLS handshake baru) di lonjakan berikutnya —
// OANDA membatasi pembukaan koneksi baru per detik, dan lonjakan inilah yang membuat satu komponen
// DXY gagal → seluruh DXY 502 (produksi 2026-12-07, ganti TF di DXY). Simpan cukup koneksi.
var oandaHTTP = &http.Client{Timeout: 30 * time.Second, Transport: oandaTransport()}

func oandaTransport() *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.MaxIdleConns = 64
	t.MaxIdleConnsPerHost = 32
	t.IdleConnTimeout = 90 * time.Second
	return t
}

// candleCacheKey = key cache respons /api/candles "terbaru". Dipakai jalur OANDA biasa DAN komponen
// DXY, jadi DXY berbagi entri dengan EUR_USD/USD_JPY/… yang dibuka pengguna lain.
func candleCacheKey(inst, gran, count, from string) string {
	return inst + "|" + gran + "|" + count + "||" + from
}

// writeCandleBody meneruskan respons upstream. Body non-JSON (mis. "error code: 504" berformat
// Cloudflare dari OANDA saat gangguan, 2026-11-18) dibungkus jadi {"errorMessage":…} — dulu body
// mentah itu dikirim dgn Content-Type JSON, dan browser menampilkan
// "Unexpected token 'e', "error code: 504" is not valid JSON" ke pengguna.
func writeCandleBody(w http.ResponseWriter, status int, body []byte) {
	if !json.Valid(body) {
		body, _ = json.Marshal(map[string]string{
			"errorMessage": fmt.Sprintf("market data provider error (HTTP %d)", status),
		})
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	w.Write(body)
}

// writeCandleErr = kegagalan yang lahir di server ini (jaringan/timeout/parse), format sama dgn
// error OANDA supaya klien cukup membaca satu kunci.
func writeCandleErr(w http.ResponseWriter, status int, msg string) {
	body, _ := json.Marshal(map[string]string{"errorMessage": msg})
	writeCandleBody(w, status, body)
}

func main() {
	loadDotEnv(".env")
	token := os.Getenv("OANDA_TOKEN")
	if token == "" {
		log.Fatal("OANDA_TOKEN belum di-set")
	}
	addr := ":8765"
	if p := os.Getenv("PORT"); p != "" {
		addr = ":" + p
	}

	// Buka SQLite (default ./luna.db lokal; di server di-set ke /opt/bar-replay/luna.db).
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = "luna.db"
	}
	st, err := openStore(dbPath)
	if err != nil {
		log.Fatalf("buka DB %s: %v", dbPath, err)
	}
	defer st.Close()
	st.logReady(dbPath)
	store = st

	// Warm cache News dari snapshot persist → request pertama pasca-restart langsung
	// serve (stale) + refresh async, tanpa cold-block/503.
	calCache.warm()
	headlineCache.warm()

	// Konfigurasi + connector broker aktif (single-user).
	cfg = loadConfig()
	conn = buildConnector(cfg)
	// Account ID wajib untuk endpoint akun/posisi/order. Live tanpa account ID = pasti
	// salah konfig → fail-fast. Tanpa live, chart + /api/candles tetap jalan (token saja),
	// jadi cukup warning supaya deployment charting murni tak ikut crash.
	if cfg.LiveEnabled && cfg.Creds.AccountID == "" {
		log.Fatal("LIVE_TRADING_ENABLED=1 tapi OANDA_ACCOUNT_ID kosong")
	}
	if cfg.Creds.AccountID == "" {
		log.Printf("PERINGATAN: OANDA_ACCOUNT_ID kosong — /api/account, /api/positions & /api/prices tak akan jalan")
	}
	// Hub harga realtime: satu upstream OANDA → fan-out ke semua klien SSE.
	streamInsts := make([]Instrument, len(cfg.StreamInstruments))
	for i, s := range cfg.StreamInstruments {
		streamInsts[i] = Instrument(s)
	}
	hub = newHub(conn, streamInsts)
	log.Printf("Connector aktif: %s (live trading: %v, stream: %d instrumen)", cfg.Broker, cfg.LiveEnabled, len(streamInsts))
	// Monitor SL/TP paper server-side (auto-close walau browser ditutup).
	// Butuh stream harga (OANDA_ACCOUNT_ID). Nonaktifkan via PAPER_SLTP_MONITOR=0.
	if cfg.Creds.AccountID != "" && os.Getenv("PAPER_SLTP_MONITOR") != "0" {
		startPaperMonitor()
	}
	// Monitor price alert server-side (jalan walau browser ditutup).
	// Butuh stream harga (OANDA_ACCOUNT_ID). Nonaktifkan via ALERT_MONITOR=0.
	if cfg.Creds.AccountID != "" && os.Getenv("ALERT_MONITOR") != "0" {
		startAlertMonitor()
	}

	// Monitor alert indikator (RSI dst.): cukup token — candle diambil lewat handler /api/candles yang
	// sama dgn chart. Nonaktifkan via INDICATOR_ALERT_MONITOR=0.
	if os.Getenv("INDICATOR_ALERT_MONITOR") != "0" {
		startIndicatorAlertMonitor(handlerCandleFetch(withM3(candlesHandler(token))))
	}

	mux := http.NewServeMux()
	// Shell statik (index.html, assets/) publik; data di balik sesi (requireUser).
	mux.Handle("/", noCache(http.FileServer(http.Dir("."))))
	// Font statik jarang berubah → cache lama (bukan no-store) supaya tak
	// re-download tiap reload. Prefix lebih panjang menang atas "/" di ServeMux.
	// Catatan: nama file tak di-hash — kalau MENGGANTI isi font, pakai nama file
	// baru (atau hard-refresh saat dev) agar klien tak pegang versi lama.
	mux.Handle("/assets/fonts/", cacheLong(http.FileServer(http.Dir("."))))
	// Endpoint auth publik (register/login/logout/me + Google OAuth).
	registerAuth(mux)
	registerGoogleOAuth(mux)
	// /api/candles butuh login (data harga historis di-gate sesi).
	mux.HandleFunc("/api/candles", requireUser(withM3(candlesHandler(token))))
	// Quote watchlist sekaligus (satu request, bukan ±95) — lihat quotes.go.
	mux.HandleFunc("GET /api/quotes", requireUser(quotesHandler(candlesHandler(token))))
	registerAPI(mux)

	log.Printf("Luna Trade (OANDA %s) → http://localhost%s", oandaEnv(), addr)
	log.Fatal(http.ListenAndServe(addr, mux))
}

// noCache mencegah browser men-cache aset (terutama index.html) supaya
// perubahan langsung terlihat tanpa hard-refresh.
func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store, must-revalidate")
		h.ServeHTTP(w, r)
	})
}

// cacheLong memberi Cache-Control panjang utk aset statik yang jarang berubah
// (mis. font), menggantikan no-store dari catch-all "/".
func cacheLong(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=2592000") // 30 hari
		h.ServeHTTP(w, r)
	})
}

func oandaEnv() string {
	if e := os.Getenv("OANDA_ENV"); e != "" {
		return e
	}
	return "practice"
}

// GET /api/candles?instrument=EUR_USD&granularity=H1&count=5000&to=2025-06-15T00:00:00Z
//
//	atau ...&from=2025-06-15T00:00:00Z&count=500  (forward / auto-extend)
func candlesHandler(token string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		inst := q.Get("instrument")
		gran := q.Get("granularity")
		if inst == "" || gran == "" {
			writeCandleErr(w, http.StatusBadRequest, "instrument & granularity wajib")
			return
		}
		count := q.Get("count")
		if count == "" {
			count = "5000"
		}

		p := url.Values{}
		p.Set("granularity", gran)
		p.Set("price", "M") // midpoint
		p.Set("count", count)
		if v := q.Get("to"); v != "" {
			p.Set("to", v)
		}
		if v := q.Get("from"); v != "" {
			p.Set("from", v)
		}
		// Daily/Weekly + H4 disetel tutup 18:00 NY (samakan dengan engine ICT / FOREX.com).
		if gran == "D" || gran == "W" || gran == "H4" {
			p.Set("alignmentTimezone", "America/New_York")
			p.Set("dailyAlignment", "18")
		}
		// Sumber non-OANDA diintersep di sini (lihat stocks.go: resolveSource).
		switch resolveSource(inst) {
		case "dxy":
			handleDXYCandles(w, token, gran, p)
			return
		case "stock":
			handleStockCandles(w, inst, gran, count)
			return
		}
		target := host() + "/v3/instruments/" + url.PathEscape(inst) + "/candles?" + p.Encode()

		// loader mengambil byte JSON mentah dari OANDA (dipakai langsung / di-cache).
		loader := func() ([]byte, int, error) {
			req, _ := http.NewRequest(http.MethodGet, target, nil)
			req.Header.Set("Authorization", "Bearer "+token)
			req.Header.Set("Accept-Datetime-Format", "RFC3339")
			resp, err := oandaHTTP.Do(req)
			if err != nil {
				return nil, 0, err
			}
			defer resp.Body.Close()
			body, err := io.ReadAll(resp.Body)
			if err != nil {
				return nil, 0, err
			}
			return body, resp.StatusCode, nil
		}

		// Hanya cache request "terbaru" (tanpa `to`): di situ konsentrasi herd, dan
		// key terbatas ke ~(instrumen × TF). Scroll historis (`to` != "") tersebar
		// per-user → passthrough langsung. TTL 5s = CAP penyerap lonjakan; candle
		// terkini bisa telat ≤5s (tak masalah utk chart; harga live via SSE).
		cacheable := q.Get("to") == ""
		var body []byte
		var status int
		var err error
		if cacheable {
			key := candleCacheKey(inst, gran, count, q.Get("from"))
			body, status, err = candles.fetch(key, 5*time.Second, loader)
		} else {
			body, status, err = loader()
		}
		if err != nil {
			log.Printf("candles %s %s: %v", inst, gran, err)
			writeCandleErr(w, http.StatusBadGateway, "market data provider unreachable")
			return
		}
		if status >= 500 {
			log.Printf("candles %s %s: upstream HTTP %d", inst, gran, status)
		}
		writeCandleBody(w, status, body)
	}
}
