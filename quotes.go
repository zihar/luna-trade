// GET /api/quotes?instruments=EUR_USD,XAU_USD,… — quote watchlist dalam SATU request.
//
// Dulu watchlist menembak /api/candles?granularity=D&count=2 per simbol (±95 sekaligus, saat boot &
// tiap 60 dtk). Lewat HTTP/1.1 browser cuma membuka 6 koneksi per host, jadi lonjakan itu membuat
// SEMUA request lain (order/close, seed candle berjalan, alert) antre ±3,4 dtk (docs/bug-backlog.md B2).
//
// Endpoint ini memanggil handler candle yang SAMA per instrumen di dalam proses — cache 5 dtk,
// singleflight, dan sumber non-OANDA (DXY sintetis, saham) tetap berlaku — dengan konkurensi
// terbatas ke upstream. Respons: {"candles":{"EUR_USD":[…candle OANDA apa adanya…], …}}.
// Instrumen yang gagal/kosong cukup tak dicantumkan; frontend mempertahankan quote lamanya.
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
)

const (
	quotesMaxInstruments = 200 // ±95 simbol di daftar sekarang; batas atas anti penyalahgunaan
	quotesConcurrency    = 8   // fetch paralel ke upstream per request /api/quotes
)

// quotesHandler membungkus handler candle (`candles` = candlesHandler(token) di produksi).
func quotesHandler(candles http.Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		insts := parseQuoteInstruments(r.URL.Query().Get("instruments"))
		if len(insts) == 0 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "instruments wajib"})
			return
		}
		if len(insts) > quotesMaxInstruments {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "terlalu banyak instrumen"})
			return
		}

		out := make(map[string]json.RawMessage, len(insts))
		var mu sync.Mutex
		var wg sync.WaitGroup
		sem := make(chan struct{}, quotesConcurrency)
		for _, inst := range insts {
			wg.Add(1)
			sem <- struct{}{}
			go func(inst string) {
				defer wg.Done()
				defer func() { <-sem }()
				if cs, ok := fetchQuoteCandles(r, candles, inst); ok {
					mu.Lock()
					out[inst] = cs
					mu.Unlock()
				}
			}(inst)
		}
		wg.Wait()
		writeJSON(w, http.StatusOK, map[string]any{"candles": out})
	}
}

// fetchQuoteCandles menjalankan handler candle utk D/count=2 satu instrumen; ok=false bila gagal.
func fetchQuoteCandles(parent *http.Request, candles http.Handler, inst string) (json.RawMessage, bool) {
	q := url.Values{}
	q.Set("instrument", inst)
	q.Set("granularity", "D")
	q.Set("count", "2")
	req := httptest.NewRequest(http.MethodGet, "/api/candles?"+q.Encode(), nil).WithContext(parent.Context())
	rec := httptest.NewRecorder()
	candles.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		return nil, false
	}
	var body struct {
		Candles []json.RawMessage `json:"candles"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || len(body.Candles) == 0 {
		return nil, false
	}
	cs, err := json.Marshal(body.Candles)
	if err != nil {
		return nil, false
	}
	return cs, true
}

// parseQuoteInstruments: pisah koma, buang kosong & duplikat, tolak karakter di luar nama instrumen
// (OANDA `EUR_USD`, DXY, saham `STOCK:BBCA.JK`) supaya tak ada yang aneh diteruskan ke upstream.
func parseQuoteInstruments(raw string) []string {
	seen := map[string]bool{}
	var out []string
	for _, s := range strings.Split(raw, ",") {
		s = strings.TrimSpace(s)
		if s == "" || seen[s] || !validQuoteInstrument(s) {
			continue
		}
		seen[s] = true
		out = append(out, s)
	}
	return out
}

func validQuoteInstrument(s string) bool {
	if len(s) > 40 {
		return false
	}
	for _, c := range s {
		switch {
		case c >= 'A' && c <= 'Z', c >= 'a' && c <= 'z', c >= '0' && c <= '9', c == '_', c == ':', c == '.', c == '-', c == '^', c == '=':
		default:
			return false
		}
	}
	return true
}
