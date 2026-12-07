package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeOanda = RoundTripper pengganti OANDA: hitung request per instrumen, bisa dibuat gagal.
type fakeOanda struct {
	mu    sync.Mutex
	calls map[string]int
	fail  func(inst string, n int) int // status utk panggilan ke-n (1-based); 0 = sukses
}

func (f *fakeOanda) RoundTrip(r *http.Request) (*http.Response, error) {
	// /v3/instruments/<INST>/candles
	parts := strings.Split(r.URL.Path, "/")
	inst := parts[len(parts)-2]
	f.mu.Lock()
	f.calls[inst]++
	n := f.calls[inst]
	f.mu.Unlock()
	status, body := 200, `{"instrument":"`+inst+`","granularity":"H1","candles":[`+
		`{"time":"2026-12-07T08:00:00Z","mid":{"o":"1.1","h":"1.2","l":"1.0","c":"1.15"},"volume":1,"complete":true},`+
		`{"time":"2026-12-07T09:00:00Z","mid":{"o":"1.15","h":"1.25","l":"1.1","c":"1.2"},"volume":1,"complete":false}]}`
	if f.fail != nil {
		if s := f.fail(inst, n); s != 0 {
			status, body = s, `{"errorMessage":"boom"}`
		}
	}
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)),
		Header: http.Header{"Content-Type": {"application/json"}}, Request: r}, nil
}

func (f *fakeOanda) count(inst string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.calls[inst]
}

// withFakeOanda memasang fakeOanda + cache candle baru untuk satu tes.
func withFakeOanda(t *testing.T, fail func(string, int) int) *fakeOanda {
	t.Helper()
	f := &fakeOanda{calls: map[string]int{}, fail: fail}
	oldTr, oldCache, oldDelay := oandaHTTP.Transport, candles, dxyRetryDelay
	oandaHTTP.Transport, candles, dxyRetryDelay = f, newCandleCache(80), time.Millisecond
	t.Cleanup(func() { oandaHTTP.Transport, candles, dxyRetryDelay = oldTr, oldCache, oldDelay })
	return f
}

func getDXY(t *testing.T, query string) (*httptest.ResponseRecorder, oandaCandles) {
	t.Helper()
	w := httptest.NewRecorder()
	withM3(candlesHandler("tok"))(w, httptest.NewRequest("GET", "/api/candles?instrument=DXY&"+query, nil))
	var out oandaCandles
	if w.Code == 200 {
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatalf("body bukan JSON: %v", err)
		}
	}
	return w, out
}

// Poll seed 5 dtk / ganti TF bolak-balik di DXY tak lagi menembak 6 request OANDA tiap kali:
// komponen "terbaru" lewat cache candle (TTL 5 dtk + singleflight).
func TestDXYComponentsCached(t *testing.T) {
	f := withFakeOanda(t, nil)
	for i := 0; i < 3; i++ {
		w, out := getDXY(t, "granularity=H1&count=2")
		if w.Code != 200 || len(out.Candles) != 2 {
			t.Fatalf("panggilan %d: status %d, %d candle", i, w.Code, len(out.Candles))
		}
	}
	for _, c := range dxyComps {
		if n := f.count(c.inst); n != 1 {
			t.Fatalf("%s di-fetch %d× (harus 1× berkat cache)", c.inst, n)
		}
	}
}

// Cache dipakai bersama: EUR_USD yang sudah dimuat langsung tak di-fetch ulang oleh DXY.
func TestDXYSharesCacheWithPlainInstrument(t *testing.T) {
	f := withFakeOanda(t, nil)
	w := httptest.NewRecorder()
	candlesHandler("tok")(w, httptest.NewRequest("GET", "/api/candles?instrument=EUR_USD&granularity=H1&count=2", nil))
	if w.Code != 200 {
		t.Fatalf("EUR_USD status %d", w.Code)
	}
	if w, _ := getDXY(t, "granularity=H1&count=2"); w.Code != 200 {
		t.Fatalf("DXY status %d", w.Code)
	}
	if n := f.count("EUR_USD"); n != 1 {
		t.Fatalf("EUR_USD di-fetch %d× (harus 1×)", n)
	}
}

// Satu komponen gagal sementara (5xx / 429 / sekali) → dicoba ulang, DXY tetap tampil.
func TestDXYRetriesTransientComponentFailure(t *testing.T) {
	for _, code := range []int{502, 429} {
		f := withFakeOanda(t, func(inst string, n int) int {
			if inst == "USD_SEK" && n == 1 {
				return code
			}
			return 0
		})
		if w, out := getDXY(t, "granularity=H1&count=2&to=2026-12-07T10:00:00Z"); w.Code != 200 || len(out.Candles) != 2 {
			t.Fatalf("HTTP %d sekali di USD_SEK: DXY status %d (%s)", code, w.Code, w.Body.String())
		}
		if n := f.count("USD_SEK"); n != 2 {
			t.Fatalf("USD_SEK dicoba %d× (harus 2×)", n)
		}
	}
}

// Komponen gagal terus tapi ada respons bagus ≤ staleMax → sajikan itu (stale-if-error).
func TestDXYStaleIfComponentDown(t *testing.T) {
	down := false
	withFakeOanda(t, func(inst string, n int) int {
		if down && inst == "USD_JPY" {
			return 503
		}
		return 0
	})
	if w, _ := getDXY(t, "granularity=H1&count=2"); w.Code != 200 {
		t.Fatalf("muat awal status %d", w.Code)
	}
	// TTL habis → paksa ke upstream lagi.
	candles.mu.Lock()
	for k, e := range candles.m {
		e.expires = time.Now().Add(-time.Second)
		candles.m[k] = e
	}
	candles.mu.Unlock()
	down = true
	if w, out := getDXY(t, "granularity=H1&count=2"); w.Code != 200 || len(out.Candles) != 2 {
		t.Fatalf("USD_JPY mati: DXY harus dari stale, status %d (%s)", w.Code, w.Body.String())
	}
}

// Gagal permanen (4xx) tak dicoba ulang dan tetap jadi 502 yang jelas.
func TestDXYPermanentErrorNoRetry(t *testing.T) {
	f := withFakeOanda(t, func(inst string, n int) int {
		if inst == "USD_CHF" {
			return 400
		}
		return 0
	})
	if w, _ := getDXY(t, "granularity=H1&count=2"); w.Code != http.StatusBadGateway {
		t.Fatalf("status %d, harus 502", w.Code)
	}
	if n := f.count("USD_CHF"); n != 1 {
		t.Fatalf("4xx dicoba %d× (harus 1×)", n)
	}
}

// Pool koneksi OANDA harus lebih lebar dari burst paralel (DXY 6, /api/quotes 8) supaya koneksi
// dipakai ulang, bukan dibuka ulang tiap lonjakan.
func TestOandaTransportKeepsEnoughIdleConns(t *testing.T) {
	if tr := oandaTransport(); tr.MaxIdleConnsPerHost < quotesConcurrency+len(dxyComps) {
		t.Fatalf("MaxIdleConnsPerHost=%d terlalu kecil", tr.MaxIdleConnsPerHost)
	}
}
