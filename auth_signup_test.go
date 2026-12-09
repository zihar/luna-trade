package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Sign up email ditutup bila Google aktif (default produksi); flag ALLOW_PASSWORD_SIGNUP menimpanya.
func TestPasswordSignupEnabled(t *testing.T) {
	g := Config{GoogleClientID: "id", GoogleClientSecret: "s", GoogleRedirectURL: "u"}
	cases := []struct {
		nama string
		c    Config
		flag string
		want bool
	}{
		{"Google aktif, flag kosong → tutup", g, "", false},
		{"Google aktif, flag 1 → buka", g, "1", true},
		{"tanpa Google, flag kosong → buka (dev/tes)", Config{}, "", true},
		{"tanpa Google, flag 0 → tutup", Config{}, "0", false},
	}
	for _, k := range cases {
		k.c.PasswordSignup = k.flag
		if got := k.c.PasswordSignupEnabled(); got != k.want {
			t.Errorf("%s: dapat %v, mau %v", k.nama, got, k.want)
		}
	}
}

func TestRegisterDitolakSaatSignupTutup(t *testing.T) {
	old := cfg
	defer func() { cfg = old }()
	cfg = Config{GoogleClientID: "id", GoogleClientSecret: "s", GoogleRedirectURL: "u"}

	w := httptest.NewRecorder()
	r := httptest.NewRequest("POST", "/api/auth/register", strings.NewReader(`{"email":"a@b.co","password":"12345678"}`))
	r.RemoteAddr = "203.0.113.9:1"
	handleRegister(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatalf("status %d, mau 403 (body %s)", w.Code, w.Body.String())
	}

	w = httptest.NewRecorder()
	handleAuthConfig(w, httptest.NewRequest("GET", "/api/auth/config", nil))
	var got map[string]bool
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if !got["google"] || got["signup"] {
		t.Fatalf("auth/config = %v, mau google:true signup:false", got)
	}
}
