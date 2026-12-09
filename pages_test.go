package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func pagesMux() *http.ServeMux {
	mux := http.NewServeMux()
	mux.Handle("/", noCache(http.FileServer(http.Dir("."))))
	registerPages(mux)
	return mux
}

func TestLandingTanpaSesi(t *testing.T) {
	storeForAPI(t)
	w := httptest.NewRecorder()
	pagesMux().ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `id="landing"`) {
		t.Fatalf("status %d; mau 200 + landing.html", w.Code)
	}
	if !strings.Contains(w.Body.String(), `href="/privacy"`) {
		t.Fatal("landing wajib menautkan /privacy (syarat brand verification Google)")
	}
}

func TestLandingDenganSesiKeChart(t *testing.T) {
	storeForAPI(t)
	uid, err := store.CreateUser("a@b.co", "", "A", 1000)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.CreateSession("tok123", uid, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("GET", "/?auth_error=x", nil)
	r.AddCookie(&http.Cookie{Name: sessionCookie, Value: "tok123"})
	w := httptest.NewRecorder()
	pagesMux().ServeHTTP(w, r)
	if w.Code != http.StatusFound || w.Header().Get("Location") != "/chart?auth_error=x" {
		t.Fatalf("status %d Location %q; mau 302 /chart?auth_error=x", w.Code, w.Header().Get("Location"))
	}
}

func TestChartDanPrivacy(t *testing.T) {
	storeForAPI(t)
	for path, marker := range map[string]string{"/chart": `id="chart"`, "/privacy": `id="privacy"`} {
		w := httptest.NewRecorder()
		pagesMux().ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), marker) {
			t.Errorf("%s: status %d / penanda %s tak ada", path, w.Code, marker)
		}
		if !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
			t.Errorf("%s: harus no-store", path)
		}
	}
}
