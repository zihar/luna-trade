// Alert pada indikator (TV "Add alert on RSI…"): dipantau server, jadi tetap menyala walau Luna ditutup —
// sama dengan alert harga (alert_monitor.go). Riset TV: docs/tv-gap-research-2026-12-03.md.
//
// Monitor ini tak memakai tick: tiap indPollEvery ia mengambil candle (jalur yang sama dengan
// /api/candles, termasuk M3/DXY/saham) untuk tiap pasangan (instrumen, timeframe) yang diawasi,
// menghitung indikatornya sampai bar yang sedang terbentuk, lalu membandingkan nilai TERAKHIR itu dengan
// nilai pada putaran sebelumnya — persilangan "tick ke tick" yang sama dengan alert harga. Putaran
// pertama sebuah alert hanya mencatat baseline: tanpa itu, alert yang dibuat tepat di nilai sekarang
// (default dialog = nilai di kursor) bisa menyala detik itu juga.
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"sync"
	"time"
)

// IndSpec = indikator yang diawasi, dalam istilah chart (lihat IND_DEFS & js/ind-tv.js).
type IndSpec struct {
	Name    string    `json:"name"`              // nama indikator, mis. "RSI"
	Params  []float64 `json:"params"`            // calcParams
	Src     string    `json:"src,omitempty"`     // sumber harga (input "Source")
	MaType  string    `json:"maType,omitempty"`  // input "MA type" bila ada (MACD: Oscillator MA Type)
	SigType string    `json:"sigType,omitempty"` // MACD: Signal Line MA Type
	Line    string    `json:"line"`              // key figure yang diawasi, mis. "rsi" / "rsiMa"
}

var ErrIndSpec = errors.New("indikator alert tak sah")

// indDef = satu indikator yang bisa dijadikan alert.
type indDef struct {
	defParams []float64
	lines     []string
	maTypes   []string // nil = indikator tanpa input MA type
	sigTypes  []string // nil = indikator tanpa input MA type kedua (signal)
	fixedSrc  bool     // true = tak punya input Source (Stoch: high/low/close) → src wajib "close"
	defSrc    string   // Source default bila kosong ("" = close); CCI: hlc3 (TV)
	// bars = jumlah candle yang diminta agar nilai terakhir sudah konvergen (RMA/EMA butuh pemanasan).
	bars func(p []float64) int
	calc func(bars []indBar, sp IndSpec) map[string][]float64
}

var indSrcs = map[string]bool{"open": true, "high": true, "low": true, "close": true, "hl2": true, "hlc3": true, "ohlc4": true, "hlcc4": true}

// warmBars: 10× periode terpanjang (bobot sisa RMA (1−1/n)^(10n) ≈ e^-10), minimal 300, maksimal 5000
// (batas OANDA per request).
func warmBars(p []float64) int {
	m := 0.0
	for _, v := range p {
		m = math.Max(m, v)
	}
	n := int(m) * 10
	if n < 300 {
		n = 300
	}
	if n > 5000 {
		n = 5000
	}
	return n
}

var indDefs = map[string]indDef{
	// RSI = tviRegisterRsi: [RSI length, MA length], MA type SMA/EMA/RMA/WMA (default SMA), source close.
	"RSI": {
		defParams: []float64{14, 14},
		lines:     []string{"rsi", "rsiMa"},
		maTypes:   []string{"SMA", "EMA", "RMA", "WMA"},
		bars:      warmBars,
		calc: func(bars []indBar, sp IndSpec) map[string][]float64 {
			rsi := rsiSeries(srcSeries(bars, sp.Src), int(sp.Params[0]))
			return map[string][]float64{"rsi": rsi, "rsiMa": maSeries(sp.MaType, rsi, int(sp.Params[1]))}
		},
	},
	// MACD = tviRegisterMacd/tviMacd: [Fast 12, Slow 26, Signal 9], Oscillator & Signal MA type EMA/SMA,
	// source close. Garis TV: Histogram (default alert TV), MACD, Signal.
	"MACD": {
		defParams: []float64{12, 26, 9},
		lines:     []string{"hist", "macd", "signal"},
		maTypes:   []string{"EMA", "SMA"},
		sigTypes:  []string{"EMA", "SMA"},
		bars:      warmBars,
		calc: func(bars []indBar, sp IndSpec) map[string][]float64 {
			m, s, h := macdSeries(srcSeries(bars, sp.Src), int(sp.Params[0]), int(sp.Params[1]), int(sp.Params[2]), sp.MaType, sp.SigType)
			return map[string][]float64{"macd": m, "signal": s, "hist": h}
		},
	},
	// STOCH = tviRegisterStoch: [%K Length 14, %K Smoothing 1, %D Smoothing 3]; %K = SMA(stoch, sk),
	// %D = SMA(%K, sd). Memakai high/low/close langsung — tanpa input Source (src selalu "close").
	"STOCH": {
		defParams: []float64{14, 1, 3},
		lines:     []string{"k", "d"},
		fixedSrc:  true,
		bars:      warmBars,
		calc: func(bars []indBar, sp IndSpec) map[string][]float64 {
			k := smaSeries(stochSeries(bars, int(sp.Params[0])), int(sp.Params[1]))
			return map[string][]float64{"k": k, "d": smaSeries(k, int(sp.Params[2]))}
		},
	},
	// CCI = tviRegisterCci: [Length 20], Source default hlc3 (TV), satu garis.
	"CCI": {
		defParams: []float64{20},
		lines:     []string{"cci"},
		defSrc:    "hlc3",
		bars:      warmBars,
		calc: func(bars []indBar, sp IndSpec) map[string][]float64 {
			return map[string][]float64{"cci": cciSeries(srcSeries(bars, sp.Src), int(sp.Params[0]))}
		},
	},
}

// normalize mengisi default (params kurang, src/maType kosong) supaya baris tersimpan selalu lengkap.
func (sp *IndSpec) normalize() {
	d, ok := indDefs[sp.Name]
	if !ok {
		return
	}
	for len(sp.Params) < len(d.defParams) {
		sp.Params = append(sp.Params, d.defParams[len(sp.Params)])
	}
	if sp.Src == "" {
		sp.Src = "close"
		if d.defSrc != "" {
			sp.Src = d.defSrc
		}
	}
	if d.maTypes != nil && sp.MaType == "" {
		sp.MaType = d.maTypes[0]
	}
	if d.sigTypes != nil && sp.SigType == "" {
		sp.SigType = d.sigTypes[0]
	}
}

func (sp IndSpec) validate() error {
	d, ok := indDefs[sp.Name]
	if !ok {
		return fmt.Errorf("%w: indikator %q", ErrIndSpec, sp.Name)
	}
	if len(sp.Params) != len(d.defParams) {
		return fmt.Errorf("%w: jumlah param", ErrIndSpec)
	}
	for _, p := range sp.Params {
		if p != math.Trunc(p) || p < 1 || p > 1000 {
			return fmt.Errorf("%w: param %v", ErrIndSpec, p)
		}
	}
	if !indSrcs[sp.Src] || (d.fixedSrc && sp.Src != "close") {
		return fmt.Errorf("%w: source %q", ErrIndSpec, sp.Src)
	}
	if d.maTypes != nil && !contains(d.maTypes, sp.MaType) {
		return fmt.Errorf("%w: MA type %q", ErrIndSpec, sp.MaType)
	}
	if d.maTypes == nil && sp.MaType != "" {
		return fmt.Errorf("%w: MA type tak berlaku", ErrIndSpec)
	}
	if d.sigTypes != nil && !contains(d.sigTypes, sp.SigType) {
		return fmt.Errorf("%w: signal MA type %q", ErrIndSpec, sp.SigType)
	}
	if d.sigTypes == nil && sp.SigType != "" {
		return fmt.Errorf("%w: signal MA type tak berlaku", ErrIndSpec)
	}
	if !contains(d.lines, sp.Line) {
		return fmt.Errorf("%w: garis %q", ErrIndSpec, sp.Line)
	}
	return nil
}

func contains(xs []string, s string) bool {
	for _, x := range xs {
		if x == s {
			return true
		}
	}
	return false
}

// TF chart (TF_LIST, js/constants.js) yang boleh diawasi. MN dipetakan ke granularity OANDA "M".
var indGrans = map[string]string{"M1": "M1", "M2": "M2", "M3": "M3", "M4": "M4", "M5": "M5", "M10": "M10", "M15": "M15",
	"M30": "M30", "H1": "H1", "H2": "H2", "H3": "H3", "H4": "H4", "H6": "H6", "H8": "H8", "H12": "H12", "D": "D", "W": "W", "MN": "M"}

func validGran(g string) bool { _, ok := indGrans[g]; return ok }

// Operator TV yang didukung: Crossing, Crossing Up, Crossing Down.
func validIndCond(c string) bool { return c == "cross" || c == "up" || c == "down" }

// indLastValue = nilai garis yang diawasi pada bar TERAKHIR (bar yang sedang terbentuk).
func indLastValue(bars []indBar, sp IndSpec) (float64, bool) {
	d, ok := indDefs[sp.Name]
	if !ok || len(bars) == 0 {
		return 0, false
	}
	s := d.calc(bars, sp)[sp.Line]
	if len(s) == 0 || math.IsNaN(s[len(s)-1]) {
		return 0, false
	}
	return s[len(s)-1], true
}

// indTracker = nilai putaran sebelumnya per alert, berikut spec+TF yang menghasilkannya (baseline dari
// spec lain tak sah — pelajaran yang sama dengan levelTracker).
type indPrev struct {
	key string
	v   float64
}
type indTracker map[int64]indPrev

// evalIndAlert: true bila garis berpindah sisi ambang antara putaran sebelumnya dan sekarang.
func evalIndAlert(r IndAlertRow, cur float64, tr indTracker) bool {
	js, _ := json.Marshal(r.Ind.Spec)
	key := r.Ind.Gran + "|" + string(js)
	p, ok := tr[r.ID]
	tr[r.ID] = indPrev{key, cur}
	if !ok || p.key != key {
		return false
	}
	return sideHit(r.Cond, p.v-r.Ind.Value, cur-r.Ind.Value)
}

// indFetchFunc mengambil `count` candle terbaru (termasuk yang sedang terbentuk) untuk instrumen & TF chart.
type indFetchFunc func(inst, tf string, count int) ([]indBar, error)

const indPollEvery = 5 * time.Second

// indAlertTick = satu putaran monitor (dipisah dari goroutine supaya bisa diuji tanpa jam/jaringan).
// Candle diambil sekali per (instrumen, TF) dengan jumlah terbesar yang dibutuhkan alert di grup itu.
func indAlertTick(rows []IndAlertRow, fetch indFetchFunc, tr indTracker, now int64, mark func(id, at int64) error) []int64 {
	active := map[int64]bool{}
	type grp struct {
		inst, tf string
		n        int
		rows     []IndAlertRow
	}
	groups := map[string]*grp{}
	var order []string
	for _, r := range rows {
		active[r.ID] = true
		if r.Ind.Spec.validate() != nil || !validGran(r.Ind.Gran) {
			continue
		}
		k := r.Instrument + "|" + r.Ind.Gran
		g := groups[k]
		if g == nil {
			g = &grp{inst: r.Instrument, tf: r.Ind.Gran}
			groups[k] = g
			order = append(order, k)
		}
		if n := indDefs[r.Ind.Spec.Name].bars(r.Ind.Spec.Params); n > g.n {
			g.n = n
		}
		g.rows = append(g.rows, r)
	}
	for id := range tr {
		if !active[id] {
			delete(tr, id)
		}
	}
	var hits []int64
	for _, k := range order {
		g := groups[k]
		bars, err := fetch(g.inst, g.tf, g.n)
		if err != nil {
			log.Printf("indicator alert: candle %s %s: %v", g.inst, g.tf, err)
			continue
		}
		for _, r := range g.rows {
			in := bars
			if r.Ind.Trig == trigBarClose {
				in = closedBars(bars)
			}
			v, ok := indLastValue(in, r.Ind.Spec)
			if !ok {
				continue
			}
			// evalIndAlert selalu dijalankan: baseline-nya harus ikut maju walau alert sedang dibatasi.
			if evalIndAlert(r, v, tr) && canFire(r.Ind.Trig, r.FiredAt, now, in[len(in)-1].T) {
				if err := mark(r.ID, now); err == nil {
					log.Printf("indicator alert: triggered #%d %s %s %s=%.4f (ambang %.4f, cond %s)",
						r.ID, r.Instrument, r.Ind.Gran, r.Ind.Spec.Name, v, r.Ind.Value, r.Cond)
					hits = append(hits, r.ID)
				}
			}
		}
	}
	return hits
}

// startIndicatorAlertMonitor menjalankan goroutine tunggal pemantau alert berbasis candle: indikator,
// dan alert gambar "Once per bar close".
func startIndicatorAlertMonitor(fetch indFetchFunc) {
	if store == nil {
		return
	}
	go func() {
		tr := indTracker{}
		seen := map[int64]int64{}
		t := time.NewTicker(indPollEvery)
		defer t.Stop()
		log.Printf("indicator alert monitor: aktif (tiap %s)", indPollEvery)
		for range t.C {
			if rows, err := store.AllActiveIndicatorAlerts(); err != nil {
				log.Printf("indicator alert monitor: reload gagal: %v", err)
			} else {
				indAlertTick(rows, fetch, tr, time.Now().UnixMilli(), store.MarkAlertTriggered)
			}
			// Alert gambar "Once per bar close" juga butuh candle, jadi menumpang di sini.
			if rows, err := store.AllActiveAlerts(); err != nil {
				log.Printf("bar close alert monitor: reload gagal: %v", err)
			} else {
				barCloseTick(rows, fetch, seen, time.Now().UnixMilli(), store.MarkAlertTriggered)
			}
		}
	}()
}

// handlerCandleFetch membungkus handler /api/candles (sudah termasuk M3, DXY, saham) jadi indFetchFunc,
// supaya monitor melihat candle yang PERSIS sama dengan chart — termasuk cache 5 detiknya.
func handlerCandleFetch(h http.HandlerFunc) indFetchFunc {
	var mu sync.Mutex // satu request sekaligus: monitor tunggal, dan ini menjaga beban ke OANDA tetap kecil
	return func(inst, tf string, count int) ([]indBar, error) {
		mu.Lock()
		defer mu.Unlock()
		q := url.Values{}
		q.Set("instrument", inst)
		q.Set("granularity", indGrans[tf]) // M3 diteruskan apa adanya: withM3 yang merakitnya dari M1
		q.Set("count", strconv.Itoa(count))
		req := httptest.NewRequest(http.MethodGet, "/api/candles?"+q.Encode(), nil)
		rec := httptest.NewRecorder()
		h(rec, req)
		if rec.Code != http.StatusOK {
			return nil, fmt.Errorf("HTTP %d", rec.Code)
		}
		var oc oandaCandles
		if err := json.Unmarshal(rec.Body.Bytes(), &oc); err != nil {
			return nil, err
		}
		return oandaToIndBars(oc.Candles), nil
	}
}

func oandaToIndBars(cs []oandaCandle) []indBar {
	out := make([]indBar, 0, len(cs))
	for _, c := range cs {
		t, err := time.Parse(time.RFC3339Nano, c.Time)
		if err != nil {
			if sec, e2 := strconv.ParseFloat(c.Time, 64); e2 == nil {
				t = time.UnixMilli(int64(sec * 1000))
			} else {
				continue
			}
		}
		out = append(out, indBar{T: t.UnixMilli(), O: parseF(c.Mid.O), H: parseF(c.Mid.H), L: parseF(c.Mid.L), C: parseF(c.Mid.C), Complete: c.Complete})
	}
	return out
}
