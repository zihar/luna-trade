// Endpoint HTTP. Harga realtime (SSE) di handlePrices; akun/posisi/order/close/
// journal dilayani paper engine per-user (paper.go). Semua di balik requireUser
// (sesi cookie). Eksekusi OANDA nyata per-user menyusul (Fase 2c, via CredStore).
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// cfg, conn & hub = state server. Di-set di main.go saat startup.
var (
	cfg  Config
	conn Connector
	hub  *Hub
)

// registerAPI mendaftarkan handler ke mux. Dipanggil dari main().
func registerAPI(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/account", requireUser(handlePaperAccount))
	mux.HandleFunc("GET /api/positions", requireUser(handlePaperPositions))
	mux.HandleFunc("POST /api/order", requireUser(handlePaperOrder))
	mux.HandleFunc("POST /api/close", requireUser(handlePaperClose))
	mux.HandleFunc("POST /api/position/sltp", requireUser(handlePaperModify))
	mux.HandleFunc("GET /api/journal", requireUser(handlePaperJournal))
	mux.HandleFunc("GET /api/news/calendar", requireUser(handleNewsCalendar))   // Fase 1: economic calendar + bias
	mux.HandleFunc("GET /api/news/headlines", requireUser(handleNewsHeadlines)) // headline feed (agregasi multi-sumber)
	mux.HandleFunc("GET /api/prices", requireUser(handlePrices))
	mux.HandleFunc("POST /api/track", requireUser(handleTrack))        // analytics: catat event fitur
	mux.HandleFunc("GET /api/analytics", requireUser(handleAnalytics)) // analytics: laporan (admin)
	mux.HandleFunc("GET /api/alerts", requireUser(handleAlertsList))
	mux.HandleFunc("POST /api/alerts", requireUser(handleAlertCreate))
	mux.HandleFunc("POST /api/alerts/delete", requireUser(handleAlertDelete))
	mux.HandleFunc("POST /api/alerts/anchors", requireUser(handleAlertAnchors))
	mux.HandleFunc("POST /api/alerts/by-drawing/delete", requireUser(handleAlertDeleteByDrawing))
	mux.HandleFunc("GET /api/drawings", requireUser(handleDrawingsGet))
	mux.HandleFunc("POST /api/drawings", requireUser(handleDrawingsSave))
	mux.HandleFunc("GET /api/drawings/summary", requireUser(handleDrawingsSummary))
	mux.HandleFunc("GET /api/drawing-templates", requireUser(handleDrawingTemplatesList))
	mux.HandleFunc("POST /api/drawing-templates", requireUser(handleDrawingTemplateSave))
	mux.HandleFunc("POST /api/drawing-templates/delete", requireUser(handleDrawingTemplateDelete))
}

// handleTrack mencatat satu event pemakaian fitur (analytics DIY, lihat store.LogEvent).
// Body: {"name":"draw","props":{...}}. Fire-and-forget dari FE.
func handleTrack(w http.ResponseWriter, r *http.Request) {
	uid, ok := userIDFromCtx(r)
	if !ok {
		writeErr(w, http.StatusUnauthorized, "perlu login")
		return
	}
	var body struct {
		Name  string          `json:"name"`
		Props json.RawMessage `json:"props"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeErr(w, http.StatusBadRequest, "body tak valid")
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" || len(name) > 64 {
		writeErr(w, http.StatusBadRequest, "name wajib (<=64 char)")
		return
	}
	props := string(body.Props)
	if len(props) > 4096 {
		props = "" // buang props kebesaran; event tetap dicatat
	}
	if store != nil {
		_ = store.LogEvent(uid, name, props) // best-effort; jangan ganggu UX bila gagal
	}
	w.WriteHeader(http.StatusNoContent)
}

// isAnalyticsAdmin true bila email ada di env ANALYTICS_ADMIN (daftar dipisah koma).
func isAnalyticsAdmin(email string) bool {
	admins := os.Getenv("ANALYTICS_ADMIN")
	if strings.TrimSpace(admins) == "" || email == "" {
		return false
	}
	for _, e := range strings.Split(admins, ",") {
		if strings.EqualFold(strings.TrimSpace(e), email) {
			return true
		}
	}
	return false
}

// handleAnalytics mengembalikan ringkasan pemakaian fitur. Hanya utk admin: email user
// login harus ada di env ANALYTICS_ADMIN (dipisah koma). Kalau env kosong → 403.
func handleAnalytics(w http.ResponseWriter, r *http.Request) {
	uid, ok := userIDFromCtx(r)
	if !ok {
		writeErr(w, http.StatusUnauthorized, "perlu login")
		return
	}
	if store == nil || strings.TrimSpace(os.Getenv("ANALYTICS_ADMIN")) == "" {
		writeErr(w, http.StatusForbidden, "analytics tidak diaktifkan (set ANALYTICS_ADMIN)")
		return
	}
	u, err := store.GetUserByID(uid)
	if err != nil || u == nil || !isAnalyticsAdmin(u.Email) {
		writeErr(w, http.StatusForbidden, "akses ditolak")
		return
	}
	days := 30
	if v := r.URL.Query().Get("days"); v != "" {
		if n, e := strconv.Atoi(v); e == nil && n > 0 && n <= 365 {
			days = n
		}
	}
	since := func(d int) string {
		return time.Now().UTC().AddDate(0, 0, -d).Format("2006-01-02T15:04:05.000Z")
	}
	feats, err := store.FeatureUsage(since(days))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	a1, _ := store.ActiveUsers(since(1))
	a7, _ := store.ActiveUsers(since(7))
	a30, _ := store.ActiveUsers(since(30))
	users, _ := store.UserActivities(since(days))
	writeJSON(w, http.StatusOK, map[string]any{
		"days":         days,
		"features":     feats,
		"users":        users,
		"active_users": map[string]int{"d1": a1, "d7": a7, "d30": a30},
	})
}

// alertView = tampilan JSON satu price alert untuk FE.
type alertView struct {
	ID          int64    `json:"id"`
	Instrument  string   `json:"instrument"`
	Price       float64  `json:"price"`
	Active      bool     `json:"active"`
	CreatedAt   int64    `json:"createdAt"`
	TriggeredAt *int64   `json:"triggeredAt"`
	Cond        string   `json:"cond"`
	DrawID      string   `json:"drawId"`
	T1          *int64   `json:"t1"`
	P1          *float64 `json:"p1"`
	T2          *int64   `json:"t2"`
	P2          *float64 `json:"p2"`
	POff        *float64 `json:"pOff"`            // zona: jarak harga ke batas kedua; 0/absen = bukan zona
	Ind         *IndSpec `json:"ind,omitempty"`   // alert indikator: apa yang diawasi
	Gran        string   `json:"gran,omitempty"`  // TF yang diawasi (alert indikator & alert gambar per bar)
	Value       *float64 `json:"value,omitempty"` // alert indikator: ambang
	Trig        string   `json:"trig"`            // pemicu: lihat alert_trigger.go
	FiredAt     int64    `json:"firedAt,omitempty"`
}

// toAlertView mengubah baris Alert (store) jadi alertView (JSON FE). Anchor garis
// (t1/p1/t2/p2) hanya terisi kalau alert-nya terikat garis (An != nil).
func toAlertView(a Alert) alertView {
	v := alertView{
		ID:          a.ID,
		Instrument:  a.Instrument,
		Price:       a.Price,
		Active:      a.Active,
		CreatedAt:   a.CreatedAt,
		TriggeredAt: a.TriggeredAt,
		Cond:        a.Cond,
		DrawID:      a.DrawID,
		Trig:        a.Trig,
		Gran:        a.Gran,
		FiredAt:     a.FiredAt,
	}
	if a.An != nil {
		v.T1, v.P1, v.T2, v.P2 = &a.An.T1, &a.An.P1, &a.An.T2, &a.An.P2
		v.POff = &a.An.POff
	}
	if a.Ind != nil {
		sp, val := a.Ind.Spec, a.Ind.Value
		v.Ind, v.Gran, v.Value = &sp, a.Ind.Gran, &val
	}
	return v
}

// handleAlertsList mengembalikan price alert milik user (aktif atau sudah
// triggered tapi belum di-ack).
func handleAlertsList(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	rows, err := store.ListAlerts(uid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	out := make([]alertView, 0, len(rows))
	for _, a := range rows {
		out = append(out, toAlertView(a))
	}
	writeJSON(w, http.StatusOK, out)
}

// handleAlertCreate membuat price alert baru: alert biasa (instrument+price) atau alert
// garis (drawId+anchor). Validasi harga hanya berlaku untuk alert biasa — alert garis tak
// memakai kolom price, levelnya dihitung dari anchor tiap tick.
func handleAlertCreate(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	var req struct {
		Instrument string   `json:"instrument"`
		Price      float64  `json:"price"`
		Cond       string   `json:"cond"`
		DrawID     string   `json:"drawId"`
		T1         *int64   `json:"t1"`
		P1         *float64 `json:"p1"`
		T2         *int64   `json:"t2"`
		P2         *float64 `json:"p2"`
		POff       *float64 `json:"pOff"`
		Ind        *IndSpec `json:"ind"`
		Gran       string   `json:"gran"`
		Value      *float64 `json:"value"`
		Trig       string   `json:"trig"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Instrument == "" {
		writeErr(w, http.StatusBadRequest, "instrument required")
		return
	}
	if req.Trig == "" {
		req.Trig = trigOnce
	}
	if req.Ind != nil {
		createIndicatorAlert(w, uid, req.Instrument, req.Cond, *req.Ind, req.Gran, req.Value, req.Trig)
		return
	}
	var an *LineAnchors
	if req.DrawID != "" {
		if req.T1 == nil || req.P1 == nil || req.T2 == nil || req.P2 == nil {
			writeErr(w, http.StatusBadRequest, "line alert needs t1,p1,t2,p2")
			return
		}
		// Cek vertikal di sini (bukan cuma andalkan penolakan store) supaya pesannya bahasa
		// Inggris — pesan store ("garis vertikal…") berbahasa Indonesia & tak boleh sampai ke body HTTP.
		if *req.T1 == *req.T2 {
			writeErr(w, http.StatusBadRequest, "line cannot be vertical")
			return
		}
		// Garis MIRING yang kedua ujungnya di jendela pasar-tutup yang sama tak punya waktu dagang
		// untuk diinterpolasi. Alasan yang sama seperti di atas: pesan store berbahasa Indonesia.
		// Hanya berlaku bila p1 != p2 — garis horizontal levelnya konstan dan span tak relevan
		// untuknya (alert horizontal memakai t2 = t1+1, jadi menolaknya akan meregresi #180).
		if *req.P1 != *req.P2 && tradingElapsed(req.Instrument, *req.T1, *req.T2) == 0 {
			writeErr(w, http.StatusBadRequest, "line has no market time between its two points")
			return
		}
		an = &LineAnchors{T1: *req.T1, P1: *req.P1, T2: *req.T2, P2: *req.P2}
		if req.POff != nil {
			an.POff = *req.POff
		}
	} else if req.Price <= 0 {
		writeErr(w, http.StatusBadRequest, "instrument & price required")
		return
	}
	cond := req.Cond
	if cond == "" {
		cond = "cross"
	}
	if !validAlertCond(cond) || (condNeedsAnchors(cond) && an == nil) {
		// Sama alasan: pesan store ("kondisi tak dikenal…") berbahasa Indonesia.
		writeErr(w, http.StatusBadRequest, "unknown alert condition")
		return
	}
	if !trigPerBar(req.Trig) {
		req.Gran = "" // TF hanya bermakna untuk pemicu per bar
	}
	if !validTrig(req.Trig, req.Gran, cond, an != nil) {
		writeErr(w, http.StatusBadRequest, "unsupported alert trigger")
		return
	}
	// Kondisi & bentuk harus sepadan. Dicek di sini (bukan cuma diandalkan ke store) supaya
	// pesannya bahasa Inggris — alasan yang sama dengan penolakan vertikal & tanpa-waktu-dagang.
	// `cond` yang dipakai, bukan req.Cond mentah, karena "" sudah dinormalkan jadi "cross" di atas.
	if an != nil && (cond == "enter" || cond == "exit") != (an.POff != 0) {
		writeErr(w, http.StatusBadRequest, "zone alerts need a zone; line alerts need a line")
		return
	}
	now := time.Now().UnixMilli()
	// Vertical Line yang sudah lewat akan menyala di tick berikutnya — tak ada yang ditunggu.
	// Ditolak di sini, tempat pengguna hadir & mendapat pesan (UI juga mencegahnya lebih dulu).
	if cond == "time" && an.T1 <= now {
		writeErr(w, http.StatusBadRequest, "vertical line is in the past")
		return
	}
	// `cond` (bukan req.Cond mentah) — store menormalkan "" jadi "cross" juga, jadi hasilnya
	// sama, tapi memakai satu variabel yang sudah tervalidasi menghindari kesan ada dua sumber
	// kebenaran (baris tersimpan vs respons) di satu titik panggil.
	id, err := store.CreateAlertTrig(uid, req.Instrument, req.Price, now, cond, req.DrawID, an, req.Trig, req.Gran)
	if err != nil {
		// Jaring pengaman: KETIGA penolakan VALIDASI store sudah dicegah di atas, tapi kalau ia
		// tetap terjadi, itu memang salah pemanggil → 400. Kegagalan LAIN (mis. database mati)
		// bukan salah pemanggil dan tak boleh dijawab 400 "invalid alert parameters" — itu
		// menyuruh klien memperbaiki permintaan yang sebenarnya sudah benar. Dua-duanya tetap
		// menyembunyikan err.Error() (berbahasa Indonesia / bisa berisi SQL mentah) dari klien.
		if errors.Is(err, ErrAlertCond) || errors.Is(err, ErrAlertVertical) ||
			errors.Is(err, ErrAlertNoTradingSpan) || errors.Is(err, ErrAlertZonePair) {
			writeErr(w, http.StatusBadRequest, "invalid alert parameters")
			return
		}
		log.Printf("alert create: %v", err)
		writeErr(w, http.StatusInternalServerError, "could not create alert")
		return
	}
	writeJSON(w, http.StatusOK, toAlertView(Alert{
		ID:         id,
		Instrument: req.Instrument,
		Price:      req.Price,
		Active:     true,
		CreatedAt:  now,
		Cond:       cond,
		DrawID:     req.DrawID,
		An:         an,
		Trig:       req.Trig,
		Gran:       req.Gran,
	}))
}

// createIndicatorAlert = cabang alert indikator dari POST /api/alerts. Pesan galat berbahasa Inggris
// dibuat di sini (pesan store berbahasa Indonesia tak boleh sampai ke body HTTP).
func createIndicatorAlert(w http.ResponseWriter, uid int64, inst, cond string, sp IndSpec, gran string, value *float64, trig string) {
	if cond == "" {
		cond = "cross"
	}
	if !validIndCond(cond) {
		writeErr(w, http.StatusBadRequest, "unknown alert condition")
		return
	}
	if value == nil || math.IsNaN(*value) || math.IsInf(*value, 0) {
		writeErr(w, http.StatusBadRequest, "indicator alert needs a value")
		return
	}
	if !validGran(gran) {
		writeErr(w, http.StatusBadRequest, "unknown interval")
		return
	}
	if !validTrig(trig, gran, cond, true) {
		writeErr(w, http.StatusBadRequest, "unsupported alert trigger")
		return
	}
	sp.normalize()
	if err := sp.validate(); err != nil {
		writeErr(w, http.StatusBadRequest, "indicator not supported for alerts")
		return
	}
	now := time.Now().UnixMilli()
	ia := IndAlert{Spec: sp, Gran: gran, Value: *value, Trig: trig}
	id, err := store.CreateIndicatorAlert(uid, inst, now, cond, ia)
	if err != nil {
		log.Printf("alert create (indikator): %v", err)
		writeErr(w, http.StatusInternalServerError, "could not create alert")
		return
	}
	writeJSON(w, http.StatusOK, toAlertView(Alert{ID: id, Instrument: inst, Active: true, CreatedAt: now, Cond: cond, Ind: &ia, Trig: trig}))
}

// handleAlertDelete menghapus (ack) satu price alert milik user.
func handleAlertDelete(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	var req struct {
		ID int64 `json:"id"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if err := store.DeleteAlert(uid, req.ID); err != nil {
		writeErr(w, http.StatusNotFound, "alert not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/alerts/anchors — pengguna menggeser garisnya, alertnya ikut pindah.
func handleAlertAnchors(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	var req struct {
		ID   int64   `json:"id"`
		T1   int64   `json:"t1"`
		P1   float64 `json:"p1"`
		T2   int64   `json:"t2"`
		P2   float64 `json:"p2"`
		POff float64 `json:"pOff"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.T1 == req.T2 {
		// Sama alasan seperti di handleAlertCreate: pesan store berbahasa Indonesia,
		// jangan sampai ke body HTTP.
		writeErr(w, http.StatusBadRequest, "line cannot be vertical")
		return
	}
	if err := store.UpdateAlertAnchors(uid, req.ID, LineAnchors{T1: req.T1, P1: req.P1, T2: req.T2, P2: req.P2, POff: req.POff}); err != nil {
		writeErr(w, http.StatusBadRequest, "alert not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /api/alerts/by-drawing/delete — objek gambarnya dihapus, alertnya ikut.
func handleAlertDeleteByDrawing(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	var req struct {
		Instrument string `json:"instrument"`
		DrawID     string `json:"drawId"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Instrument == "" || req.DrawID == "" {
		writeErr(w, http.StatusBadRequest, "instrument & drawId required")
		return
	}
	n, err := store.DeleteAlertsByDrawing(uid, req.Instrument, req.DrawID)
	if err != nil {
		// Jangan forward err.Error(): itu satu-satunya tempat tersisa di jalur ini yang bisa
		// membocorkan pesan store (Indonesia) atau SQL mentah ke klien. Detailnya ke log.
		log.Printf("alert delete-by-drawing: %v", err)
		writeErr(w, http.StatusInternalServerError, "could not delete alerts")
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"deleted": n})
}

// GET /api/drawings?instrument=EUR_USD → {payload:[…], version:N}
func handleDrawingsGet(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	instrument := r.URL.Query().Get("instrument")
	if instrument == "" {
		writeErr(w, http.StatusBadRequest, "instrument required")
		return
	}
	payload, version, err := store.GetDrawings(uid, instrument)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	// payload sudah berupa teks JSON di DB → tulis mentah, jangan di-encode dua kali.
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"payload":` + payload + `,"version":` + strconv.FormatInt(version, 10) + `}`))
}

// GET /api/drawings/summary → {instruments:[{instrument, count}]} — instrumen lain yang punya
// objek gambar, untuk bagian "Other symbols" di Object Tree (js/draw-object-tree.js).
func handleDrawingsSummary(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	rows, err := store.DrawingCounts(uid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"instruments": rows})
}

// POST /api/drawings {instrument, payload, baseVersion}
//
//	versi cocok → 200 {version}
//	versi basi  → 409 {version, payload} MILIK SERVER, keduanya dari SATU pembacaan store yang
//	               sama — klien memakai pasangan ini apa adanya untuk menawarkan Reload, jadi
//	               version yang basi berpasangan dengan payload yang baru (TOCTOU) tak boleh terjadi
//	kebesaran   → 413
func handleDrawingsSave(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	// ContentLength diperiksa lebih dulu: badan yang JAUH melebihi batas (mis. 3× lipat) akan
	// dipotong oleh LimitReader di bawah sebelum JSON-nya lengkap, sehingga decoder gagal dengan
	// "unexpected EOF" — itu salah dibaca sebagai JSON rusak (400) padahal sebenarnya kebesaran
	// (413). Cek ini menangkap kasus itu lebih awal. Body kecil yang memang rusak tetap lolos ke
	// decoder dan dijawab 400 seperti biasa.
	if r.ContentLength > maxDrawingsBytes+4096 {
		writeErr(w, http.StatusRequestEntityTooLarge, "drawings too large")
		return
	}
	var req struct {
		Instrument  string          `json:"instrument"`
		Payload     json.RawMessage `json:"payload"`
		BaseVersion int64           `json:"baseVersion"`
	}
	// LimitReader tetap jadi jaring pengaman untuk badan tanpa Content-Length yang diketahui
	// (mis. chunked) — sedikit di atas batas payload supaya badan yang kebesaran tetap TERBACA
	// dan bisa dijawab 413 yang jelas oleh pemeriksaan len(req.Payload) di bawah.
	if err := json.NewDecoder(io.LimitReader(r.Body, maxDrawingsBytes+4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Instrument == "" || len(req.Payload) == 0 {
		writeErr(w, http.StatusBadRequest, "instrument & payload required")
		return
	}
	if len(req.Payload) > maxDrawingsBytes {
		writeErr(w, http.StatusRequestEntityTooLarge, "drawings too large")
		return
	}
	version, ok, err := store.SaveDrawings(uid, req.Instrument, string(req.Payload), req.BaseVersion, time.Now().UnixMilli())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !ok {
		// srvVersion (BUKAN `version` dari SaveDrawings) — antara kegagalan simpan di atas dan
		// baris ini, device lain bisa saja berhasil menyimpan versi baru; ambil version DARI
		// pembacaan yang sama dengan payload supaya 409 tak memasangkan version basi dengan
		// payload yang lebih baru.
		srv, srvVersion, err := store.GetDrawings(uid, req.Instrument)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusConflict)
		_, _ = w.Write([]byte(`{"payload":` + srv + `,"version":` + strconv.FormatInt(srvVersion, 10) + `}`))
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"version": version})
}

// handlePrices = SSE harga realtime. Butuh OANDA_ACCOUNT_ID (stream upstream).
// Semua klien berbagi SATU upstream lewat hub.
func handlePrices(w http.ResponseWriter, r *http.Request) {
	if hub == nil {
		writeErr(w, http.StatusServiceUnavailable, "stream tidak aktif")
		return
	}
	if cfg.Creds.AccountID == "" {
		writeErr(w, http.StatusServiceUnavailable, "OANDA_ACCOUNT_ID kosong — stream tak tersedia")
		return
	}
	fl, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, http.StatusInternalServerError, "streaming tak didukung")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no") // matikan buffering nginx utk SSE
	w.WriteHeader(http.StatusOK)
	fl.Flush()

	ch := hub.Subscribe()
	defer hub.Unsubscribe(ch)

	keepalive := time.NewTicker(15 * time.Second)
	defer keepalive.Stop()
	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case t, ok := <-ch:
			if !ok {
				return
			}
			b, _ := json.Marshal(t)
			if _, err := fmt.Fprintf(w, "data: %s\n\n", b); err != nil {
				return
			}
			fl.Flush()
		case <-keepalive.C:
			// event bernama (bukan komentar :ka) agar client bisa mendeteksi
			// koneksi hidup lewat addEventListener('ping') — independen dari tick
			// harga (mis. saat market tutup). Tak masuk onmessage → tak jadi tick.
			if _, err := io.WriteString(w, "event: ping\ndata: 1\n\n"); err != nil {
				return
			}
			fl.Flush()
		}
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

// GET /api/drawing-templates → {templates:[{tool,name,style}]} — template gaya objek gambar milik user.
func handleDrawingTemplatesList(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	list, err := store.ListDrawingTemplates(uid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"templates": list})
}

// templateKey memvalidasi pasangan tool+name dari body (nama dipangkas spasi tepi).
func templateKey(tool, name string) (string, string, string) {
	name = strings.TrimSpace(name)
	if tool == "" || len(tool) > maxTemplateToolBytes {
		return "", "", "invalid tool"
	}
	if name == "" || utf8.RuneCountInString(name) > maxTemplateNameRunes {
		return "", "", "Template name must be 1–40 characters."
	}
	return tool, name, ""
}

// POST /api/drawing-templates {tool, name, style} → 200 {ok:true}; nama sama = timpa.
func handleDrawingTemplateSave(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	var req struct {
		Tool  string          `json:"tool"`
		Name  string          `json:"name"`
		Style json.RawMessage `json:"style"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxTemplateStyleBytes+1024)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	tool, name, bad := templateKey(req.Tool, req.Name)
	if bad != "" {
		writeErr(w, http.StatusBadRequest, bad)
		return
	}
	if len(req.Style) == 0 || req.Style[0] != '{' {
		writeErr(w, http.StatusBadRequest, "style must be an object")
		return
	}
	if len(req.Style) > maxTemplateStyleBytes {
		writeErr(w, http.StatusRequestEntityTooLarge, "template too large")
		return
	}
	err := store.SaveDrawingTemplate(uid, tool, name, string(req.Style), time.Now().UnixMilli())
	if errors.Is(err, errTooManyTemplates) {
		writeErr(w, http.StatusConflict, "You've reached the template limit — delete one first.")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// POST /api/drawing-templates/delete {tool, name} → 200 {ok:true}.
func handleDrawingTemplateDelete(w http.ResponseWriter, r *http.Request) {
	uid, _ := userIDFromCtx(r)
	var req struct {
		Tool string `json:"tool"`
		Name string `json:"name"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	tool, name, bad := templateKey(req.Tool, req.Name)
	if bad != "" {
		writeErr(w, http.StatusBadRequest, bad)
		return
	}
	if err := store.DeleteDrawingTemplate(uid, tool, name); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
