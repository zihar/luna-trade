package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// fakeCandles meniru handler candle: EUR_USD & XAU_USD sukses, BAD → 502, EMPTY → candles kosong.
func fakeCandles(t *testing.T, inflight, peak *int32, seen *sync.Map) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := atomic.AddInt32(inflight, 1)
		for {
			p := atomic.LoadInt32(peak)
			if n <= p || atomic.CompareAndSwapInt32(peak, p, n) {
				break
			}
		}
		defer atomic.AddInt32(inflight, -1)
		time.Sleep(5 * time.Millisecond)
		q := r.URL.Query()
		inst := q.Get("instrument")
		seen.Store(inst, q.Get("granularity")+"/"+q.Get("count"))
		switch inst {
		case "BAD":
			http.Error(w, "upstream", http.StatusBadGateway)
		case "EMPTY":
			w.Write([]byte(`{"candles":[]}`))
		default:
			w.Write([]byte(`{"instrument":"` + inst + `","candles":[{"time":"t0","mid":{"o":"1","h":"2","l":"0.5","c":"1.5"},"complete":true},{"time":"t1","mid":{"o":"1.5","h":"2.5","l":"1","c":"2"},"complete":false}]}`))
		}
	})
}

func TestQuotesBatch(t *testing.T) {
	var inflight, peak int32
	var seen sync.Map
	h := quotesHandler(fakeCandles(t, &inflight, &peak, &seen))

	insts := []string{"EUR_USD", "XAU_USD", "BAD", "EMPTY", "EUR_USD", "", "x%20y", "a%26b", "STOCK:BBCA.JK"}
	for i := 0; i < 30; i++ {
		insts = append(insts, "S"+string(rune('A'+i%26))+string(rune('A'+i/26)))
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/quotes?instruments="+strings.Join(insts, ","), nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Candles map[string][]map[string]any `json:"candles"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Candles["EUR_USD"]) != 2 || len(resp.Candles["STOCK:BBCA.JK"]) != 2 {
		t.Fatalf("EUR_USD/STOCK harus berisi 2 candle: %v", resp.Candles)
	}
	if _, ok := resp.Candles["BAD"]; ok {
		t.Error("instrumen gagal tak boleh dicantumkan")
	}
	if _, ok := resp.Candles["EMPTY"]; ok {
		t.Error("instrumen tanpa candle tak boleh dicantumkan")
	}
	if _, ok := seen.Load("x y"); ok || func() bool { _, b := seen.Load("a&b"); return b }() {
		t.Error("nama instrumen tak sah diteruskan ke upstream")
	}
	if v, _ := seen.Load("EUR_USD"); v != "D/2" {
		t.Errorf("granularity/count = %v, mau D/2", v)
	}
	if peak > quotesConcurrency {
		t.Errorf("konkurensi puncak %d > batas %d", peak, quotesConcurrency)
	}
}

func TestQuotesValidation(t *testing.T) {
	var inflight, peak int32
	var seen sync.Map
	h := quotesHandler(fakeCandles(t, &inflight, &peak, &seen))
	for _, q := range []string{"", "instruments=", "instruments=,,"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/quotes?"+q, nil))
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%q: status %d, mau 400", q, rec.Code)
		}
	}
	many := make([]string, quotesMaxInstruments+1)
	for i := range many {
		many[i] = "I" + strings.Repeat("A", i%30) + string(rune('A'+i%26)) + string(rune('A'+i/26%26))
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/quotes?instruments="+strings.Join(many, ","), nil))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("> batas instrumen: status %d, mau 400", rec.Code)
	}
}
