// Pemicu alert: seberapa sering satu alert boleh menyala, mengikuti pilihan TradingView.
//
//	once       sekali, lalu alert nonaktif
//	every      tiap persilangan, paling sering sekali semenit (alert harga)
//	minute     tiap persilangan, paling sering sekali semenit (alert gambar & indikator)
//	bar        paling banyak sekali per bar
//	bar_close  dinilai hanya dari bar yang sudah tutup
package main

import (
	"log"
	"time"
)

const (
	trigOnce     = "once"
	trigEvery    = "every"
	trigMinute   = "minute"
	trigBar      = "bar"
	trigBarClose = "bar_close"
)

func trigPerBar(trig string) bool { return trig == trigBar || trig == trigBarClose }

// validTrig: bySeries = alert gambar atau indikator; selain itu alert harga biasa. Vertical Line dan
// Long/Short hanya bisa sekali: waktu yang sudah lewat dan posisi yang sudah selesai tak terulang.
func validTrig(trig, gran, cond string, bySeries bool) bool {
	switch {
	case trig == trigOnce:
		return true
	case condNeedsAnchors(cond):
		return false
	case !bySeries:
		return trig == trigEvery
	case trigPerBar(trig):
		return validGran(gran)
	}
	return trig == trigMinute
}

// canFire = pembatas alert berulang. barT = waktu buka bar yang sedang dinilai.
func canFire(trig string, firedAt, now, barT int64) bool {
	switch trig {
	case trigEvery, trigMinute:
		return now-firedAt >= 60_000
	case trigBar:
		return firedAt < barT
	}
	return true
}

// evalTrigger = evalAlert + pembatas pemicu. evalAlert selalu dijalankan lebih dulu supaya baseline
// levelnya tetap maju walau alert sedang dibatasi.
func evalTrigger(a AlertRow, prev, cur float64, now int64, lt levelTracker) (float64, bool) {
	if a.Trig == trigBarClose {
		return 0, false // dinilai dari candle: barCloseTick
	}
	lvl, hit := evalAlert(a, prev, cur, now, lt)
	if !hit {
		return lvl, false
	}
	var barT int64
	if a.Trig == trigBar {
		barT = barStart(a.Gran, now)
	}
	return lvl, canFire(a.Trig, a.FiredAt, now, barT)
}

// barStart = waktu buka bar `gran` yang memuat ms. Jangkarnya dicocokkan dengan candle OANDA yang
// dipakai chart: menit & H1 sejajar jam biasa, H4 & D dari 18:00 New York, TF jam lain dari 17:00,
// W dari Jumat 18:00, MN dari 17:00 hari terakhir bulan sebelumnya.
func barStart(gran string, ms int64) int64 {
	if m := map[string]int64{"M1": 1, "M2": 2, "M3": 3, "M4": 4, "M5": 5, "M10": 10, "M15": 15, "M30": 30, "H1": 60}[gran]; m > 0 {
		return ms - ms%(m*60_000)
	}
	t := time.UnixMilli(ms).In(nyLoc)
	y, mo, d := t.Date()
	if gran == "MN" {
		s := time.Date(y, mo+1, 0, 17, 0, 0, 0, nyLoc) // hari terakhir bulan ini
		if s.After(t) {
			s = time.Date(y, mo, 0, 17, 0, 0, 0, nyLoc)
		}
		return s.UnixMilli()
	}
	hour := 17
	if gran == "H4" || gran == "D" || gran == "W" {
		hour = 18
	}
	s := time.Date(y, mo, d, hour, 0, 0, 0, nyLoc)
	if s.After(t) {
		s = time.Date(y, mo, d-1, hour, 0, 0, 0, nyLoc)
	}
	if gran == "W" {
		return s.AddDate(0, 0, -int(s.Weekday()-time.Friday+7)%7).UnixMilli()
	}
	if h := map[string]int64{"H2": 2, "H3": 3, "H4": 4, "H6": 6, "H8": 8, "H12": 12}[gran]; h > 0 {
		step := h * 3_600_000
		return s.UnixMilli() + (ms-s.UnixMilli())/step*step
	}
	return s.UnixMilli()
}

// closedBars membuang bar yang masih terbentuk di ujung kanan.
func closedBars(bars []indBar) []indBar {
	n := len(bars)
	for n > 0 && !bars[n-1].Complete {
		n--
	}
	return bars[:n]
}

// barCloseHit membandingkan dua penutupan bar berurutan dengan garis/zona pada bar masing-masing.
func barCloseHit(a AlertRow, prev, cur indBar, now int64) bool {
	if now < a.An.T1 && now < a.An.T2 {
		return false // garis belum mulai, sama dgn evalAlert
	}
	if a.Cond == "enter" || a.Cond == "exit" {
		inside := func(b indBar) bool {
			lo, hi := zoneBounds(a, b.T)
			return b.C >= lo && b.C <= hi
		}
		was, is := inside(prev), inside(cur)
		return was != is && is == (a.Cond == "enter")
	}
	return sideHit(a.Cond, prev.C-levelAt(a, prev.T), cur.C-levelAt(a, cur.T))
}

// barCloseTick menilai alert gambar "Once per bar close", tiap bar tertutup satu kali. seen = bar
// terakhir yang sudah dilihat per alert; pertemuan pertama hanya mencatat, supaya bar yang tutup
// sebelum alert dibuat tak menyalakannya.
func barCloseTick(rows []AlertRow, fetch indFetchFunc, seen map[int64]int64, now int64, mark func(id, at int64) error) []int64 {
	active := map[int64]bool{}
	cache := map[string][]indBar{}
	var hits []int64
	for _, a := range rows {
		if a.Trig != trigBarClose || a.An == nil {
			continue
		}
		active[a.ID] = true
		k := a.Instrument + "|" + a.Gran
		bars, ok := cache[k]
		if !ok {
			b, err := fetch(a.Instrument, a.Gran, 5)
			if err != nil {
				log.Printf("bar close alert: candle %s %s: %v", a.Instrument, a.Gran, err)
			}
			bars = closedBars(b)
			cache[k] = bars
		}
		n := len(bars)
		if n < 2 {
			continue
		}
		last, known := seen[a.ID]
		seen[a.ID] = bars[n-1].T
		if !known || bars[n-1].T <= last || !barCloseHit(a, bars[n-2], bars[n-1], now) {
			continue
		}
		if err := mark(a.ID, now); err == nil {
			log.Printf("bar close alert: triggered #%d %s %s @ %.5f (cond %s)", a.ID, a.Instrument, a.Gran, bars[n-1].C, a.Cond)
			hits = append(hits, a.ID)
		}
	}
	for id := range seen {
		if !active[id] {
			delete(seen, id)
		}
	}
	return hits
}
