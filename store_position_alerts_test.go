package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Alert Long/Short = 3 baris pos_* ber-draw_id sama. Target/stop kena → saudara yang masih aktif mati
// tanpa triggered_at (tak muncul di daftar), baris yang kena tetap "Triggered".
func TestEndPositionAlerts(t *testing.T) {
	s := storeForLineAlerts(t)
	mk := func(cond, did string, p float64) int64 {
		an := LineAnchors{T1: 1_000_000, P1: p, T2: 1_000_001, P2: p}
		id, err := s.CreateAlert(1, "EUR_USD", 0, 1000, cond, did, &an)
		if err != nil {
			t.Fatalf("create %s: %v", cond, err)
		}
		return id
	}
	entry := mk("pos_entry", "pos-1", 1.10)
	tp := mk("pos_tp", "pos-1", 1.12)
	sl := mk("pos_sl", "pos-1", 1.08)
	lain := mk("pos_sl", "pos-2", 1.05) // posisi lain: tak boleh tersentuh
	garis := mk("cross", "pos-1", 1.11) // alert non-posisi ber-did sama (mustahil di UI) tetap aman

	if err := s.MarkAlertTriggered(tp, 2000); err != nil {
		t.Fatal(err)
	}
	if err := s.EndPositionAlerts(1, "pos-1", tp); err != nil {
		t.Fatal(err)
	}
	aktif := map[int64]bool{}
	rows, _ := s.AllActiveAlerts()
	for _, r := range rows {
		aktif[r.ID] = true
	}
	if aktif[entry] || aktif[sl] {
		t.Fatalf("entry/stop masih aktif sesudah target kena: %v", aktif)
	}
	if !aktif[lain] || !aktif[garis] {
		t.Fatalf("baris lain ikut mati: %v", aktif)
	}
	list, _ := s.ListAlerts(1)
	for _, a := range list {
		if a.ID == entry || a.ID == sl {
			t.Fatalf("level yang tak pernah kena muncul di daftar: %+v", a)
		}
	}
}

// Tiap level dievaluasi sbg persilangan garis horizontal biasa (dua arah).
func TestEvalAlertPositionLevelCross(t *testing.T) {
	now := nyMs(t, 2026, time.January, 6, 9, 0)
	a := AlertRow{ID: 7, Instrument: "EUR_USD", Cond: "pos_tp", An: &LineAnchors{T1: now - 1000, P1: 1.12, T2: now - 999, P2: 1.12}}
	lt := levelTracker{}
	evalAlert(a, 1.11, 1.11, now, lt) // baseline
	if _, hit := evalAlert(a, 1.11, 1.121, now, lt); !hit {
		t.Fatalf("target tak menyala saat harga menembusnya")
	}
	a.Cond = "pos_entry"
	a.ID = 8
	evalAlert(a, 1.13, 1.13, now, lt)
	if _, hit := evalAlert(a, 1.13, 1.119, now, lt); !hit {
		t.Fatalf("entry harus menyala dari arah mana pun")
	}
}

func TestPositionAlertNeedsDrawing(t *testing.T) {
	storeForLineAlertAPI(t)
	w := httptest.NewRecorder()
	handleAlertCreate(w, reqUser("POST", "/api/alerts", `{"instrument":"EUR_USD","price":1.1,"cond":"pos_tp"}`, 1))
	if w.Code != http.StatusBadRequest {
		t.Fatalf("pos_* tanpa objek gambar harus 400, dapat %d", w.Code)
	}
	w = httptest.NewRecorder()
	handleAlertCreate(w, reqUser("POST", "/api/alerts",
		`{"instrument":"EUR_USD","cond":"pos_sl","drawId":"p-1","t1":1000,"p1":1.08,"t2":1001,"p2":1.08}`, 1))
	if w.Code != http.StatusOK {
		t.Fatalf("pos_sl dgn objek harus diterima, dapat %d %s", w.Code, w.Body.String())
	}
}
