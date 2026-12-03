package main

import (
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

// Paritas rumus Go ↔ JS: testdata/ind_golden.json dibangkitkan dari fungsi ASLI js/ind-tv.js
// (testdata/gen-ind-golden.js) atas fixture candle yang sama dengan e2e.
func TestIndMathMatchesJS(t *testing.T) {
	var golden []struct {
		Spec  IndSpec               `json:"spec"`
		Lines map[string][]*float64 `json:"lines"`
	}
	raw, err := os.ReadFile("testdata/ind_golden.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	fxRaw, err := os.ReadFile("tests/fixtures/candles-eurusd-m15.json")
	if err != nil {
		t.Fatal(err)
	}
	var fx oandaCandles
	if err := json.Unmarshal(fxRaw, &fx); err != nil {
		t.Fatal(err)
	}
	bars := oandaToIndBars(fx.Candles)
	if len(bars) != len(fx.Candles) {
		t.Fatalf("bar terbaca %d dari %d", len(bars), len(fx.Candles))
	}
	for _, g := range golden {
		got := indDefs[g.Spec.Name].calc(bars, g.Spec)
		for line, want := range g.Lines {
			s := got[line]
			if len(s) != len(want) {
				t.Fatalf("%+v %s: panjang %d ≠ %d", g.Spec, line, len(s), len(want))
			}
			for i, w := range want {
				if w == nil {
					if !math.IsNaN(s[i]) {
						t.Fatalf("%+v %s[%d]: JS null, Go %v", g.Spec, line, i, s[i])
					}
					continue
				}
				if math.Abs(s[i]-*w) > 1e-9 {
					t.Fatalf("%+v %s[%d]: JS %v, Go %v", g.Spec, line, i, *w, s[i])
				}
			}
		}
	}
}

func rsiRow(id int64, cond string, v float64) IndAlertRow {
	sp := IndSpec{Name: "RSI", Line: "rsi"}
	sp.normalize()
	return IndAlertRow{UserID: 1, ID: id, Instrument: "EUR_USD", Cond: cond, Ind: IndAlert{Spec: sp, Gran: "M5", Value: v}}
}

// Putaran pertama = baseline saja; lalu persilangan antarputaran, arahnya dihormati.
func TestEvalIndAlertCrossing(t *testing.T) {
	tr := indTracker{}
	r := rsiRow(1, "cross", 50)
	if evalIndAlert(r, 55, tr) {
		t.Fatal("putaran pertama tak boleh menyala (tanpa baseline)")
	}
	if evalIndAlert(r, 52, tr) {
		t.Fatal("tetap di atas ambang: tak menyala")
	}
	if !evalIndAlert(r, 49, tr) {
		t.Fatal("turun melintasi 50: crossing harus menyala")
	}
	up := rsiRow(2, "up", 50)
	evalIndAlert(up, 55, tr)
	if evalIndAlert(up, 45, tr) {
		t.Fatal("crossing up tak boleh menyala saat turun")
	}
	if !evalIndAlert(up, 50, tr) {
		t.Fatal("crossing up: naik menyentuh ambang = menyala")
	}
	dn := rsiRow(3, "down", 50)
	evalIndAlert(dn, 45, tr)
	if evalIndAlert(dn, 55, tr) {
		t.Fatal("crossing down tak boleh menyala saat naik")
	}
}

// Spec/TF berubah → baseline lama tak sah (nilai dari indikator lain bukan "sebelumnya").
func TestEvalIndAlertSpecChangeResetsBaseline(t *testing.T) {
	tr := indTracker{}
	r := rsiRow(1, "cross", 50)
	evalIndAlert(r, 40, tr)
	r.Ind.Gran = "H1"
	if evalIndAlert(r, 60, tr) {
		t.Fatal("TF berubah: baseline lama tak boleh dipakai")
	}
}

// Satu fetch per (instrumen, TF), jumlah bar = kebutuhan terbesar; alert hilang → baseline dibuang.
func TestIndAlertTickGroupsAndPrunes(t *testing.T) {
	calls := map[string]int{}
	closes := []float64{}
	for i := 0; i < 400; i++ {
		closes = append(closes, 1+0.001*math.Sin(float64(i)/5))
	}
	fetch := func(inst, tf string, n int) ([]indBar, error) {
		calls[inst+"|"+tf] = n
		out := make([]indBar, len(closes))
		for i, c := range closes {
			out[i] = indBar{T: int64(i), O: c, H: c, L: c, C: c}
		}
		return out, nil
	}
	a, b := rsiRow(1, "cross", 50), rsiRow(2, "cross", 50)
	b.Ind.Spec.Params = []float64{50, 14}
	tr := indTracker{}
	var marked []int64
	mark := func(id, at int64) error { marked = append(marked, id); return nil }
	indAlertTick([]IndAlertRow{a, b}, fetch, tr, 0, mark)
	if len(calls) != 1 || calls["EUR_USD|M5"] != 500 {
		t.Fatalf("fetch: %v (mau 1 grup, 500 bar utk RSI 50)", calls)
	}
	if len(tr) != 2 || len(marked) != 0 {
		t.Fatalf("baseline: tr=%v marked=%v", tr, marked)
	}
	indAlertTick([]IndAlertRow{a}, fetch, tr, 0, mark)
	if _, ok := tr[2]; ok {
		t.Fatal("alert #2 sudah tak aktif: baseline-nya harus dibuang")
	}
	// nilai melompat melintasi ambang → menyala
	tr[1] = indPrev{tr[1].key, 0}
	a.Ind.Value = tr[1].v + 1e-12
	hits := indAlertTick([]IndAlertRow{a}, fetch, tr, 0, mark)
	if len(hits) != 1 || hits[0] != 1 {
		t.Fatalf("hits=%v", hits)
	}
}

func TestIndSpecValidate(t *testing.T) {
	ok := IndSpec{Name: "RSI", Line: "rsiMa"}
	ok.normalize()
	if err := ok.validate(); err != nil || ok.Src != "close" || ok.MaType != "SMA" || len(ok.Params) != 2 {
		t.Fatalf("normalize/validate: %+v %v", ok, err)
	}
	bad := []IndSpec{
		{Name: "FOO", Params: []float64{14, 14}, Src: "close", MaType: "SMA", Line: "rsi"},
		{Name: "RSI", Params: []float64{14, 14}, Src: "close", MaType: "SMA", Line: "macd"},
		{Name: "RSI", Params: []float64{0, 14}, Src: "close", MaType: "SMA", Line: "rsi"},
		{Name: "RSI", Params: []float64{14.5, 14}, Src: "close", MaType: "SMA", Line: "rsi"},
		{Name: "RSI", Params: []float64{14, 14}, Src: "vwap", MaType: "SMA", Line: "rsi"},
		{Name: "RSI", Params: []float64{14, 14}, Src: "close", MaType: "HMA", Line: "rsi"},
	}
	for _, b := range bad {
		if b.validate() == nil {
			t.Fatalf("harus ditolak: %+v", b)
		}
	}
}

// Store: alert indikator tak boleh terlihat monitor harga (nilainya bukan harga) dan sebaliknya.
func TestIndicatorAlertStoreSeparation(t *testing.T) {
	s := mustTestStore(t)
	r := rsiRow(0, "up", 70)
	id, err := s.CreateIndicatorAlert(1, "XAU_USD", 1000, "up", r.Ind)
	if err != nil {
		t.Fatal(err)
	}
	pid, _ := s.CreateAlert(1, "XAU_USD", 2000, 1000, "", "", nil)
	price, _ := s.AllActiveAlerts()
	if len(price) != 1 || price[0].ID != pid {
		t.Fatalf("monitor harga melihat: %+v", price)
	}
	ind, _ := s.AllActiveIndicatorAlerts()
	if len(ind) != 1 || ind[0].ID != id || ind[0].Ind.Value != 70 || ind[0].Ind.Spec.Name != "RSI" || ind[0].Cond != "up" {
		t.Fatalf("monitor indikator melihat: %+v", ind)
	}
	list, _ := s.ListAlerts(1)
	var found bool
	for _, a := range list {
		if a.ID == id {
			found = a.Ind != nil && a.Ind.Gran == "M5" && a.Price == 0
		}
	}
	if !found {
		t.Fatalf("ListAlerts tak membawa bagian indikator: %+v", list)
	}
	if err := s.MarkAlertTriggered(id, 3000); err != nil {
		t.Fatal(err)
	}
	if ind, _ := s.AllActiveIndicatorAlerts(); len(ind) != 0 {
		t.Fatalf("one-shot: %+v", ind)
	}
	if _, err := s.CreateIndicatorAlert(1, "XAU_USD", 1000, "gt", r.Ind); err == nil {
		t.Fatal("operator tak dikenal harus ditolak")
	}
}

func TestCreateIndicatorAlertViaAPI(t *testing.T) {
	storeForLineAlertAPI(t)
	w := httptest.NewRecorder()
	handleAlertCreate(w, reqUser("POST", "/api/alerts",
		`{"instrument":"XAU_USD","cond":"down","ind":{"name":"RSI","params":[14,14],"line":"rsi"},"gran":"M5","value":30}`, 1))
	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}
	var got alertView
	json.Unmarshal(w.Body.Bytes(), &got)
	if got.Ind == nil || got.Ind.Src != "close" || got.Ind.MaType != "SMA" || got.Gran != "M5" || got.Value == nil || *got.Value != 30 || got.Cond != "down" {
		t.Fatalf("respons: %s", w.Body.String())
	}
	// nilai 0 & negatif sah (MACD dst.), tak seperti harga
	w = httptest.NewRecorder()
	handleAlertCreate(w, reqUser("POST", "/api/alerts",
		`{"instrument":"XAU_USD","ind":{"name":"RSI","params":[14,14],"line":"rsi"},"gran":"MN","value":0}`, 1))
	if w.Code != http.StatusOK {
		t.Fatalf("nilai 0: status=%d body=%s", w.Code, w.Body.String())
	}
	for _, body := range []string{
		`{"instrument":"XAU_USD","ind":{"name":"RSI","params":[14,14],"line":"rsi"},"gran":"M5"}`,
		`{"instrument":"XAU_USD","ind":{"name":"RSI","params":[14,14],"line":"rsi"},"gran":"M7","value":30}`,
		`{"instrument":"XAU_USD","ind":{"name":"STOCH","params":[14,1,3],"line":"j"},"gran":"M5","value":20}`,
		`{"instrument":"XAU_USD","ind":{"name":"STOCH","params":[14,1,3],"src":"hl2","line":"k"},"gran":"M5","value":20}`,
		`{"instrument":"XAU_USD","ind":{"name":"STOCH","params":[14,1,3],"maType":"SMA","line":"k"},"gran":"M5","value":20}`,
		`{"instrument":"XAU_USD","ind":{"name":"STOCH","params":[14,1,3,9],"line":"k"},"gran":"M5","value":20}`,
		`{"instrument":"XAU_USD","ind":{"name":"CCI","params":[20],"line":"k"},"gran":"M5","value":100}`,
		`{"instrument":"XAU_USD","ind":{"name":"CCI","params":[20],"maType":"SMA","line":"cci"},"gran":"M5","value":100}`,
		`{"instrument":"XAU_USD","ind":{"name":"RSI","params":[14,14],"sigType":"EMA","line":"rsi"},"gran":"M5","value":20}`,
		`{"instrument":"XAU_USD","ind":{"name":"MACD","params":[12,26,9],"sigType":"WMA","line":"hist"},"gran":"M5","value":0}`,
		`{"instrument":"XAU_USD","cond":"enter","ind":{"name":"RSI","params":[14,14],"line":"rsi"},"gran":"M5","value":30}`,
	} {
		w = httptest.NewRecorder()
		handleAlertCreate(w, reqUser("POST", "/api/alerts", body, 1))
		if w.Code != http.StatusBadRequest {
			t.Fatalf("harus 400: %s → %d %s", body, w.Code, w.Body.String())
		}
	}
}

// handlerCandleFetch membaca respons berbentuk OANDA dari handler /api/candles & memetakan MN → "M".
func TestHandlerCandleFetch(t *testing.T) {
	var gotGran, gotCount string
	h := func(w http.ResponseWriter, r *http.Request) {
		gotGran, gotCount = r.URL.Query().Get("granularity"), r.URL.Query().Get("count")
		w.Write([]byte(`{"candles":[{"time":"2026-07-10T16:00:00.000000000Z","mid":{"o":"1","h":"2","l":"0.5","c":"1.5"},"complete":false}]}`))
	}
	bars, err := handlerCandleFetch(h)("EUR_USD", "MN", 300)
	if err != nil || len(bars) != 1 || bars[0].C != 1.5 || bars[0].Complete || gotGran != "M" || gotCount != "300" {
		t.Fatalf("bars=%+v err=%v gran=%s count=%s", bars, err, gotGran, gotCount)
	}
}

// MACD: default TV (EMA/EMA, close) diisi server; nilai negatif sah; tiga garis bisa dipilih.
func TestCreateMacdAlertViaAPI(t *testing.T) {
	storeForLineAlertAPI(t)
	for _, line := range []string{"hist", "macd", "signal"} {
		w := httptest.NewRecorder()
		handleAlertCreate(w, reqUser("POST", "/api/alerts",
			`{"instrument":"XAU_USD","cond":"cross","ind":{"name":"MACD","params":[12,26,9],"line":"`+line+`"},"gran":"M5","value":-0.946}`, 1))
		if w.Code != http.StatusOK {
			t.Fatalf("%s: status=%d body=%s", line, w.Code, w.Body.String())
		}
		var got alertView
		json.Unmarshal(w.Body.Bytes(), &got)
		if got.Ind == nil || got.Ind.MaType != "EMA" || got.Ind.SigType != "EMA" || got.Ind.Src != "close" || *got.Value != -0.946 {
			t.Fatalf("%s: respons %s", line, w.Body.String())
		}
	}
	rows, _ := store.AllActiveIndicatorAlerts()
	if len(rows) != 3 || rows[0].Ind.Spec.SigType != "EMA" {
		t.Fatalf("tersimpan: %+v", rows)
	}
}

// Stoch: default TV [14,1,3] & src close diisi server; garis %K / %D.
func TestCreateStochAlertViaAPI(t *testing.T) {
	storeForLineAlertAPI(t)
	for _, line := range []string{"k", "d"} {
		w := httptest.NewRecorder()
		handleAlertCreate(w, reqUser("POST", "/api/alerts",
			`{"instrument":"XAU_USD","cond":"up","ind":{"name":"STOCH","params":[],"line":"`+line+`"},"gran":"M5","value":20}`, 1))
		if w.Code != http.StatusOK {
			t.Fatalf("%s: status=%d body=%s", line, w.Code, w.Body.String())
		}
		var got alertView
		json.Unmarshal(w.Body.Bytes(), &got)
		if got.Ind == nil || got.Ind.Src != "close" || got.Ind.MaType != "" || len(got.Ind.Params) != 3 || got.Ind.Params[0] != 14 || *got.Value != 20 {
			t.Fatalf("%s: respons %s", line, w.Body.String())
		}
	}
}

// CCI: Source default hlc3 (TV) diisi server; Source lain sah; nilai negatif sah.
func TestCreateCciAlertViaAPI(t *testing.T) {
	storeForLineAlertAPI(t)
	for _, c := range []struct{ body, src string }{
		{`{"instrument":"XAU_USD","cond":"down","ind":{"name":"CCI","params":[20],"line":"cci"},"gran":"M5","value":-100}`, "hlc3"},
		{`{"instrument":"XAU_USD","cond":"up","ind":{"name":"CCI","params":[14],"src":"close","line":"cci"},"gran":"M5","value":100}`, "close"},
	} {
		w := httptest.NewRecorder()
		handleAlertCreate(w, reqUser("POST", "/api/alerts", c.body, 1))
		if w.Code != http.StatusOK {
			t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
		}
		var got alertView
		json.Unmarshal(w.Body.Bytes(), &got)
		if got.Ind == nil || got.Ind.Src != c.src {
			t.Fatalf("src mau %s: %s", c.src, w.Body.String())
		}
	}
}
