// Konfigurasi server + kredensial broker. Sekarang: single-user, kredensial
// dibaca dari env (BrokerCreds tunggal). Seam multi-user: CredStore.For(userID)
// nanti bisa di-back DB tanpa mengubah pemanggil.
package main

import (
	"os"
	"strconv"
	"strings"
)

// BrokerCreds = kantong kredensial per-broker (cukup untuk OANDA & TradeLocker).
type BrokerCreds struct {
	Kind string // "oanda" | "tradelocker"

	// OANDA
	Token     string
	AccountID string
	Env       string // practice | live

	// TradeLocker (Fase 8)
	Email    string
	Password string
	Server   string
	TLEnv    string // demo | live
}

// Config = setelan server runtime.
type Config struct {
	Broker            string   // connector aktif: oanda | tradelocker
	LiveEnabled       bool     // gate global endpoint order
	MaxOrderUnits     float64  // cap ukuran per order
	WhitelistInstr    []string // instrumen yang boleh ditradingkan
	StreamInstruments []string // instrumen yang di-stream harga realtime (SSE)
	BasicAuthUser     string
	BasicAuthPass     string
	Creds             BrokerCreds

	// Google OAuth (Fase 2a-ii) — kosong = fitur login Google nonaktif.
	GoogleClientID     string
	GoogleClientSecret string
	GoogleRedirectURL  string

	// Sign up email+password: "1" = buka, "0" = tutup, kosong = ikut kebalikan GoogleEnabled
	// (produksi ber-Google → tertutup; dev/tes lokal tanpa kredensial Google → terbuka).
	PasswordSignup string
}

// GoogleEnabled true bila ketiga kredensial Google terisi.
func (c Config) GoogleEnabled() bool {
	return c.GoogleClientID != "" && c.GoogleClientSecret != "" && c.GoogleRedirectURL != ""
}

// PasswordSignupEnabled: boleh daftar akun baru lewat email+password? Sejak 2026-12-09 akun baru
// hanya lewat Google (email terverifikasi, tanpa akun dummy). Login password akun lama TETAP jalan;
// login Google dgn email yang sama menautkan akun itu (Store.UpsertGoogleUser).
func (c Config) PasswordSignupEnabled() bool {
	switch c.PasswordSignup {
	case "1":
		return true
	case "0":
		return false
	}
	return !c.GoogleEnabled()
}

// loadConfig membaca semua env yang relevan (loadDotEnv sudah dipanggil di main).
func loadConfig() Config {
	c := Config{
		Broker:        envOr("BROKER", "oanda"),
		LiveEnabled:   os.Getenv("LIVE_TRADING_ENABLED") == "1",
		BasicAuthUser: os.Getenv("BASIC_AUTH_USER"),
		BasicAuthPass: os.Getenv("BASIC_AUTH_PASS"),
	}
	c.MaxOrderUnits = 100000
	if v := os.Getenv("MAX_ORDER_UNITS"); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil && f > 0 {
			c.MaxOrderUnits = f
		}
	}
	if w := os.Getenv("WHITELIST_INSTRUMENTS"); w != "" {
		for _, s := range strings.Split(w, ",") {
			if s = strings.TrimSpace(s); s != "" {
				c.WhitelistInstr = append(c.WhitelistInstr, s)
			}
		}
	}
	// Instrumen yang di-stream: STREAM_INSTRUMENTS > whitelist > default majors+XAU.
	// Set tetap (v1): ganti instrumen = restart. Klien SSE filter sendiri sisi FE.
	if s := os.Getenv("STREAM_INSTRUMENTS"); s != "" {
		for _, x := range strings.Split(s, ",") {
			if x = strings.TrimSpace(x); x != "" {
				c.StreamInstruments = append(c.StreamInstruments, x)
			}
		}
	} else if len(c.WhitelistInstr) > 0 {
		c.StreamInstruments = c.WhitelistInstr
	} else {
		// Cocokkan dgn watchlist FE (opsi #instrument di index.html) agar semua baris
		// Markets ter-update realtime, termasuk BTC_USD (crypto, trading 24/7).
		c.StreamInstruments = []string{
			// Forex
			"EUR_USD", "GBP_USD", "USD_JPY", "USD_CHF", "USD_CAD", "AUD_USD", "NZD_USD",
			"GBP_JPY", "EUR_JPY", "EUR_GBP", "AUD_JPY", "EUR_AUD", "GBP_AUD",
			// Metals
			"XAU_USD", "XAG_USD",
			// Energy (CFD)
			"WTICO_USD", "BCO_USD", "NATGAS_USD",
			// Indices (CFD)
			"SPX500_USD", "NAS100_USD", "US30_USD", "US2000_USD", "DE30_EUR",
			"UK100_GBP", "FR40_EUR", "EU50_EUR", "JP225_USD", "AU200_AUD", "HK33_HKD",
			// Crypto (CFD)
			"BTC_USD", "ETH_USD", "LTC_USD", "BCH_USD",
			// USD_SEK: bukan utk ditampilkan, tapi komponen DXY sintetis (lihat dxy.go)
			// — di-stream agar tick DXY bisa dihitung realtime. (USD_CHF sudah di atas.)
			"USD_SEK",
		}
	}
	c.Creds = BrokerCreds{
		Kind:      "oanda",
		Token:     os.Getenv("OANDA_TOKEN"),
		AccountID: os.Getenv("OANDA_ACCOUNT_ID"),
		Env:       envOr("OANDA_ENV", "practice"),
		Email:     os.Getenv("TRADELOCKER_EMAIL"),
		Password:  os.Getenv("TRADELOCKER_PASSWORD"),
		Server:    os.Getenv("TRADELOCKER_SERVER"),
		TLEnv:     envOr("TRADELOCKER_ENV", "demo"),
	}
	c.GoogleClientID = os.Getenv("GOOGLE_CLIENT_ID")
	c.GoogleClientSecret = os.Getenv("GOOGLE_CLIENT_SECRET")
	c.GoogleRedirectURL = os.Getenv("GOOGLE_REDIRECT_URL")
	c.PasswordSignup = strings.TrimSpace(os.Getenv("ALLOW_PASSWORD_SIGNUP"))
	return c
}

// CredStore = seam multi-user. Sekarang envCredStore mengembalikan satu set.
type CredStore interface {
	For(userID string) (BrokerCreds, error)
}

type envCredStore struct{ c BrokerCreds }

func (e envCredStore) For(string) (BrokerCreds, error) { return e.c, nil }

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
