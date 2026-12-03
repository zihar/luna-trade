// Rumus indikator sisi server untuk alert indikator (indicator_alert.go). Port 1:1 dari js/ind-tv.js —
// alert harus menyala pada nilai yang SAMA dengan garis yang dilihat pengguna di chart, jadi tiap fungsi
// di sini mengikuti padanan JS-nya (nama di komentar), termasuk perlakuan nilai kosong (NaN = null JS).
// Paritasnya dijaga golden test (indmath_test.go, testdata/ind_golden.json dibangkitkan dari JS).
package main

import "math"

// indBar = satu candle untuk perhitungan indikator.
type indBar struct {
	T          int64 // ms
	O, H, L, C float64
	Complete   bool
}

var nan = math.NaN()

func nanSeries(n int) []float64 {
	out := make([]float64, n)
	for i := range out {
		out[i] = nan
	}
	return out
}

// srcAt = tviSrcAt.
func srcAt(b indBar, src string) float64 {
	switch src {
	case "open":
		return b.O
	case "high":
		return b.H
	case "low":
		return b.L
	case "hl2":
		return (b.H + b.L) / 2
	case "hlc3":
		return (b.H + b.L + b.C) / 3
	case "ohlc4":
		return (b.O + b.H + b.L + b.C) / 4
	case "hlcc4":
		return (b.H + b.L + 2*b.C) / 4
	}
	return b.C
}

func srcSeries(bars []indBar, src string) []float64 {
	out := make([]float64, len(bars))
	for i, b := range bars {
		out[i] = srcAt(b, src)
	}
	return out
}

// smaSeries = tviSma: nilai kosong mereset jendela.
func smaSeries(src []float64, n int) []float64 {
	out := nanSeries(len(src))
	sum, cnt := 0.0, 0
	for i, v := range src {
		if math.IsNaN(v) {
			sum, cnt = 0, 0
			continue
		}
		sum += v
		cnt++
		if cnt > n {
			sum -= src[i-n]
			cnt = n
		}
		if cnt == n {
			out[i] = sum / float64(n)
		}
	}
	return out
}

// smoothSeries = tviSmooth (rma/ema): seed = SMA n nilai valid pertama, nilai kosong dilewati.
func smoothSeries(src []float64, n int, alpha float64) []float64 {
	out := nanSeries(len(src))
	prev, sum, cnt, seeded := 0.0, 0.0, 0, false
	for i, v := range src {
		if math.IsNaN(v) {
			continue
		}
		if !seeded {
			sum += v
			cnt++
			if cnt == n {
				prev, seeded = sum/float64(n), true
				out[i] = prev
			}
			continue
		}
		prev = alpha*v + (1-alpha)*prev
		out[i] = prev
	}
	return out
}

func rmaSeries(src []float64, n int) []float64 { return smoothSeries(src, n, 1/float64(n)) }
func emaSeries(src []float64, n int) []float64 { return smoothSeries(src, n, 2/float64(n+1)) }

// wmaSeries = tviWma.
func wmaSeries(src []float64, n int) []float64 {
	out := nanSeries(len(src))
	den := float64(n*(n+1)) / 2
	for i := n - 1; i < len(src); i++ {
		s := 0.0
		ok := true
		for j := 0; j < n; j++ {
			v := src[i-j]
			if math.IsNaN(v) {
				ok = false
				break
			}
			s += v * float64(n-j)
		}
		if ok {
			out[i] = s / den
		}
	}
	return out
}

// maSeries = tviMa: tipe tak dikenal → RMA (sama dengan JS).
func maSeries(typ string, src []float64, n int) []float64 {
	switch typ {
	case "SMA":
		return smaSeries(src, n)
	case "EMA":
		return emaSeries(src, n)
	case "WMA":
		return wmaSeries(src, n)
	}
	return rmaSeries(src, n)
}

// rsiSeries = tviRsi.
func rsiSeries(src []float64, n int) []float64 {
	up, dn := nanSeries(len(src)), nanSeries(len(src))
	for i := 1; i < len(src); i++ {
		if math.IsNaN(src[i]) || math.IsNaN(src[i-1]) {
			continue
		}
		d := src[i] - src[i-1]
		up[i], dn[i] = math.Max(d, 0), math.Max(-d, 0)
	}
	ru, rd := rmaSeries(up, n), rmaSeries(dn, n)
	out := nanSeries(len(src))
	for i := range out {
		u, d := ru[i], rd[i]
		if math.IsNaN(u) || math.IsNaN(d) {
			continue
		}
		switch {
		case d == 0:
			out[i] = 100
		case u == 0:
			out[i] = 0
		default:
			out[i] = 100 - 100/(1+u/d)
		}
	}
	return out
}

// macdSeries = tviMacd: MACD = MA(fast) − MA(slow), Signal = MA(sig) atas MACD, Histogram = MACD − Signal.
func macdSeries(src []float64, fast, slow, sig int, oscType, sigType string) (macd, signal, hist []float64) {
	f, s := maSeries(oscType, src, fast), maSeries(oscType, src, slow)
	macd = nanSeries(len(src))
	for i := range macd {
		if !math.IsNaN(f[i]) && !math.IsNaN(s[i]) {
			macd[i] = f[i] - s[i]
		}
	}
	signal = maSeries(sigType, macd, sig)
	hist = nanSeries(len(src))
	for i := range hist {
		if !math.IsNaN(macd[i]) && !math.IsNaN(signal[i]) {
			hist[i] = macd[i] - signal[i]
		}
	}
	return
}

// stochSeries = tviStoch: 100·(close − lowest(low,n)) / (highest(high,n) − lowest(low,n));
// sebelum n bar atau rentang nol → kosong (NaN).
func stochSeries(bars []indBar, n int) []float64 {
	out := nanSeries(len(bars))
	for i := n - 1; i < len(bars); i++ {
		hh, ll := math.Inf(-1), math.Inf(1)
		for j := i - n + 1; j <= i; j++ {
			hh = math.Max(hh, bars[j].H)
			ll = math.Min(ll, bars[j].L)
		}
		if hh != ll {
			out[i] = 100 * (bars[i].C - ll) / (hh - ll)
		}
	}
	return out
}

// cciSeries = tviCci: (src − SMA(src,n)) / (0.015 · mean|src − SMA|); deviasi nol → kosong (NaN).
func cciSeries(src []float64, n int) []float64 {
	ma := smaSeries(src, n)
	out := nanSeries(len(src))
	for i, m := range ma {
		if math.IsNaN(m) {
			continue
		}
		dev := 0.0
		for j := i - n + 1; j <= i; j++ {
			dev += math.Abs(src[j] - m)
		}
		dev /= float64(n)
		if dev != 0 {
			out[i] = (src[i] - m) / (0.015 * dev)
		}
	}
	return out
}
