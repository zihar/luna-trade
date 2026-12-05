package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Batas bar harus sama dengan candle di chart. Waktu harapan M30 dan H2 ke atas = waktu buka candle
// EUR_USD nyata dari /api/candles (diambil 2026-12-05); M1–M15 dan H1 diasumsikan sejajar jam biasa.
func TestBarStart(t *testing.T) {
	at := nyMs(t, 2026, time.December, 4, 15, 47) // Jumat 15:47 NY
	cases := []struct {
		gran string
		want int64
	}{
		{"M1", nyMs(t, 2026, time.December, 4, 15, 47)},
		{"M2", nyMs(t, 2026, time.December, 4, 15, 46)},
		{"M3", nyMs(t, 2026, time.December, 4, 15, 45)},
		{"M4", nyMs(t, 2026, time.December, 4, 15, 44)},
		{"M5", nyMs(t, 2026, time.December, 4, 15, 45)},
		{"M10", nyMs(t, 2026, time.December, 4, 15, 40)},
		{"M15", nyMs(t, 2026, time.December, 4, 15, 45)},
		{"M30", nyMs(t, 2026, time.December, 4, 15, 30)},
		{"H1", nyMs(t, 2026, time.December, 4, 15, 0)},
		{"H2", nyMs(t, 2026, time.December, 4, 15, 0)},
		{"H3", nyMs(t, 2026, time.December, 4, 14, 0)},
		{"H4", nyMs(t, 2026, time.December, 4, 14, 0)},
		{"H6", nyMs(t, 2026, time.December, 4, 11, 0)},
		{"H8", nyMs(t, 2026, time.December, 4, 9, 0)},
		{"H12", nyMs(t, 2026, time.December, 4, 5, 0)},
		{"D", nyMs(t, 2026, time.December, 3, 18, 0)},
		{"W", nyMs(t, 2026, time.November, 27, 18, 0)},
		{"MN", nyMs(t, 2026, time.November, 30, 17, 0)},
	}
	for _, c := range cases {
		if got := barStart(c.gran, at); got != c.want {
			t.Errorf("barStart(%s) = %s, mau %s", c.gran, time.UnixMilli(got).In(nyLoc), time.UnixMilli(c.want).In(nyLoc))
		}
	}
	// Tepat di batas = bar baru; semilidetik sebelumnya masih bar lama.
	fri18 := nyMs(t, 2026, time.December, 4, 18, 0)
	if barStart("W", fri18) != fri18 || barStart("W", fri18-1) != nyMs(t, 2026, time.November, 27, 18, 0) {
		t.Error("W: batas Jumat 18:00 NY meleset")
	}
	end := nyMs(t, 2026, time.December, 31, 17, 0)
	if barStart("MN", end) != end || barStart("MN", end-1) != nyMs(t, 2026, time.November, 30, 17, 0) {
		t.Error("MN: batas 17:00 NY hari terakhir bulan meleset")
	}
}

func hline(p float64) *LineAnchors { return &LineAnchors{T1: 1000, P1: p, T2: 1001, P2: p} }

// fireAt menjalankan satu tick dan, seperti monitor, mencatat waktu menyala bila kena.
func fireAt(a *AlertRow, prev, cur float64, now int64, st levelTracker) bool {
	_, hit := evalTrigger(*a, prev, cur, now, st)
	if hit {
		a.FiredAt = now
	}
	return hit
}

func TestTriggerEveryTimeOncePerMinute(t *testing.T) {
	a := AlertRow{ID: 1, Instrument: "EUR_USD", Price: 1.15, Cond: "cross", Trig: "every"}
	st := levelTracker{}
	t0 := nyMs(t, 2026, time.December, 2, 10, 0)
	if !fireAt(&a, 1.14, 1.16, t0, st) {
		t.Fatal("persilangan pertama harus menyala")
	}
	if fireAt(&a, 1.16, 1.14, t0+59_999, st) {
		t.Fatal("belum semenit: tak boleh menyala lagi")
	}
	if !fireAt(&a, 1.14, 1.16, t0+60_000, st) {
		t.Fatal("sesudah semenit, persilangan baru harus menyala lagi")
	}
	if fireAt(&a, 1.16, 1.17, t0+180_000, st) {
		t.Fatal("tanpa persilangan baru tak boleh menyala")
	}
}

func TestTriggerOncePerBar(t *testing.T) {
	a := AlertRow{ID: 1, Instrument: "EUR_USD", Cond: "cross", DrawID: "d", An: hline(1.15), Trig: "bar", Gran: "M15"}
	st := levelTracker{}
	t0 := nyMs(t, 2026, time.December, 2, 10, 0)
	fireAt(&a, 1.14, 1.14, t0, st) // baseline
	if !fireAt(&a, 1.14, 1.16, t0+1000, st) {
		t.Fatal("persilangan pertama di bar harus menyala")
	}
	if fireAt(&a, 1.16, 1.14, t0+14*60_000, st) {
		t.Fatal("bar yang sama: tak boleh menyala lagi")
	}
	if !fireAt(&a, 1.14, 1.16, t0+15*60_000, st) {
		t.Fatal("bar berikutnya harus bisa menyala lagi")
	}
}

// "Once per bar close" memakai candle TERTUTUP yang sama dgn chart, bukan tick.
func TestTriggerOncePerBarClose(t *testing.T) {
	const m15 = int64(15 * 60_000)
	a := AlertRow{ID: 1, Instrument: "EUR_USD", Cond: "cross", DrawID: "d", An: hline(1.15), Trig: "bar_close", Gran: "M15"}
	t0 := nyMs(t, 2026, time.December, 2, 10, 0)
	if _, hit := evalTrigger(a, 1.14, 1.16, t0, levelTracker{}); hit {
		t.Fatal("tick di tengah bar tak boleh menyalakan")
	}
	seen := map[int64]int64{}
	// tick: close bar-bar berurutan; yang terakhir masih terbentuk.
	tick := func(closes ...float64) bool {
		fetch := func(string, string, int) ([]indBar, error) {
			var out []indBar
			for i, c := range closes {
				out = append(out, indBar{T: t0 + int64(i)*m15, C: c, Complete: i < len(closes)-1})
			}
			return out, nil
		}
		now := t0 + int64(len(closes)-1)*m15 + 1000
		return len(barCloseTick([]AlertRow{a}, fetch, seen, now, func(int64, int64) error { return nil })) > 0
	}
	if tick(1.14, 1.16, 1.16) {
		t.Fatal("bar yang tutup sebelum alert diawasi tak boleh menyalakan")
	}
	if tick(1.14, 1.16, 1.14) {
		t.Fatal("bar yang masih terbentuk tak boleh menyalakan")
	}
	if !tick(1.14, 1.16, 1.14, 1.14) {
		t.Fatal("bar tutup di seberang garis: harus menyala")
	}
	if tick(1.14, 1.16, 1.14, 1.14) {
		t.Fatal("bar yang sama dinilai dua kali")
	}
	if tick(1.14, 1.16, 1.14, 1.14, 1.16) {
		t.Fatal("tutup di sisi yang sama: tak boleh menyala")
	}
	// Garis digeser melewati harga: kedua close dibandingkan dgn garis yang sama, jadi bukan persilangan.
	a.An = hline(1.10)
	if tick(1.14, 1.16, 1.14, 1.14, 1.14, 1.14) {
		t.Fatal("menggeser garis bukan persilangan")
	}
	// Zona: luar → dalam.
	a.An, a.Cond = &LineAnchors{T1: 1000, P1: 1.20, T2: 1001, P2: 1.20, POff: 0.05}, "enter"
	if !tick(1.14, 1.16, 1.14, 1.14, 1.14, 1.14, 1.22, 1.22) {
		t.Fatal("tutup di dalam zona: harus menyala")
	}
}

func TestMarkTriggeredKeepsRepeatingActive(t *testing.T) {
	s := mustTestStore(t)
	once, err := s.CreateAlert(1, "EUR_USD", 1.15, 1000, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	rep, err := s.CreateAlertTrig(1, "EUR_USD", 1.15, 1001, "", "", nil, "every", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []int64{once, rep} {
		if err := s.MarkAlertTriggered(id, 5000); err != nil {
			t.Fatal(err)
		}
	}
	rows, _ := s.AllActiveAlerts()
	if len(rows) != 1 || rows[0].ID != rep || rows[0].Trig != "every" || rows[0].FiredAt != 5000 {
		t.Fatalf("yang aktif harus tinggal alert berulang dgn FiredAt: %+v", rows)
	}
	list, _ := s.ListAlerts(1)
	for _, a := range list {
		if a.ID == rep && (!a.Active || a.TriggeredAt != nil || a.FiredAt != 5000) {
			t.Fatalf("alert berulang: %+v", a) // triggered_at kosong: tab versi lama menghapus alert yang terisi
		}
		if a.ID == once && (a.Active || a.TriggeredAt == nil || a.Trig != "once") {
			t.Fatalf("alert sekali: %+v", a)
		}
	}
}

func TestAlertTriggerViaAPI(t *testing.T) {
	storeForLineAlertAPI(t)
	line := `"drawId":"d1","t1":1000,"p1":1.1,"t2":1001,"p2":1.1`
	future := time.Now().Add(time.Hour).UnixMilli()
	vl, _ := json.Marshal(future)
	vl2, _ := json.Marshal(future + 1)
	ind := `"ind":{"name":"RSI","line":"rsi"},"value":50,"gran":"M5"`
	cases := []struct {
		name, body string
		code       int
		trig, gran string
	}{
		{"harga tanpa trig", `"price":1.1`, 200, "once", ""},
		{"harga every", `"price":1.1,"trig":"every"`, 200, "every", ""},
		{"harga bar", `"price":1.1,"trig":"bar","gran":"M5"`, 400, "", ""},
		{"garis bar", line + `,"trig":"bar","gran":"M5"`, 200, "bar", "M5"},
		{"garis bar_close", line + `,"trig":"bar_close","gran":"MN"`, 200, "bar_close", "MN"},
		{"garis minute", line + `,"trig":"minute"`, 200, "minute", ""},
		{"garis bar tanpa gran", line + `,"trig":"bar"`, 400, "", ""},
		{"garis every", line + `,"trig":"every"`, 400, "", ""},
		{"posisi berulang", line + `,"cond":"pos_tp","trig":"minute"`, 400, "", ""},
		{"vertical berulang", `"drawId":"v","t1":` + string(vl) + `,"p1":1,"t2":` + string(vl2) + `,"p2":1,"cond":"time","trig":"minute"`, 400, "", ""},
		{"indikator default", ind, 200, "once", "M5"},
		{"indikator bar_close", ind + `,"trig":"bar_close"`, 200, "bar_close", "M5"},
		{"indikator every", ind + `,"trig":"every"`, 400, "", ""},
	}
	for _, c := range cases {
		rec := httptest.NewRecorder()
		handleAlertCreate(rec, reqUser(http.MethodPost, "/api/alerts", `{"instrument":"EUR_USD",`+c.body+`}`, 1))
		if rec.Code != c.code {
			t.Errorf("%s: kode %d, mau %d (%s)", c.name, rec.Code, c.code, rec.Body)
			continue
		}
		if c.code != 200 {
			continue
		}
		var v struct {
			ID         int64
			Trig, Gran string
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &v)
		if v.Trig != c.trig || v.Gran != c.gran {
			t.Errorf("%s: jawaban trig=%q gran=%q", c.name, v.Trig, v.Gran)
		}
		list, _ := store.ListAlerts(1)
		for _, a := range list {
			if a.ID == v.ID {
				if av := toAlertView(a); av.Trig != c.trig || av.Gran != c.gran {
					t.Errorf("%s: tersimpan trig=%q gran=%q", c.name, av.Trig, av.Gran)
				}
			}
		}
	}
}

// rsiBars membangun candle M5 yang RSI(14)-nya naik/turun sesuai arah terakhir.
func rsiBars(closes ...float64) []indBar {
	out := make([]indBar, 0, 40)
	p := 1.0
	for i := 0; i < 30; i++ { // naik-turun rata → RSI sekitar 50
		p += []float64{0.01, -0.01}[i%2]
		out = append(out, indBar{C: p, Complete: true})
	}
	for _, c := range closes {
		out = append(out, indBar{C: c, Complete: true})
	}
	for i := range out {
		out[i].T = int64(i) * 300_000
	}
	out[len(out)-1].Complete = false
	return out
}

func TestIndicatorTriggerPerBar(t *testing.T) {
	r := rsiRow(1, "cross", 50)
	r.Ind.Trig = "bar"
	tr := indTracker{}
	var bars []indBar
	fetch := func(string, string, int) ([]indBar, error) { return bars, nil }
	tick := func(b []indBar, now int64) bool {
		bars = b
		hits := indAlertTick([]IndAlertRow{r}, fetch, tr, now, func(int64, int64) error { return nil })
		if len(hits) > 0 {
			r.FiredAt = now
		}
		return len(hits) > 0
	}
	open := int64(30) * 300_000 // waktu buka bar yang sedang terbentuk
	tick(rsiBars(0.5), open)    // RSI jauh di bawah 50
	if !tick(rsiBars(2), open+5000) {
		t.Fatal("melintas ke atas: menyala")
	}
	if tick(rsiBars(0.5), open+10_000) {
		t.Fatal("bar yang sama: tak boleh lagi")
	}
	if !tick(rsiBars(0.5, 3), open+300_000) {
		t.Fatal("bar baru: boleh menyala lagi")
	}
}

func TestIndicatorTriggerPerBarClose(t *testing.T) {
	r := rsiRow(1, "cross", 50)
	r.Ind.Trig = "bar_close"
	tr := indTracker{}
	var bars []indBar
	fetch := func(string, string, int) ([]indBar, error) { return bars, nil }
	tick := func(b []indBar) bool {
		bars = b
		return len(indAlertTick([]IndAlertRow{r}, fetch, tr, 1, func(int64, int64) error { return nil })) > 0
	}
	tick(rsiBars(0.5, 0.5)) // bar tertutup: RSI di bawah 50
	if tick(rsiBars(0.5, 3)) {
		t.Fatal("bar yang masih terbentuk tak boleh menyalakan")
	}
	if !tick(rsiBars(0.5, 3, 3)) {
		t.Fatal("bar tutup di atas 50: menyala")
	}
	if tick(rsiBars(0.5, 3, 3)) {
		t.Fatal("bar yang sama dinilai dua kali")
	}
}
