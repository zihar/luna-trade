package main

import "net/http"

// Halaman publik (2026-12-09): `/` = landing untuk pengunjung baru, aplikasi chart pindah ke
// `/chart`, `/privacy` = kebijakan privasi (syarat brand verification Google OAuth: homepage publik
// yang bukan sekadar halaman login + privacy policy di domain yang sama). Pengguna yang sudah punya
// sesi tak pernah melihat landing: `/` langsung diarahkan ke `/chart`.
func registerPages(mux *http.ServeMux) {
	mux.HandleFunc("GET /{$}", handleLanding)
	mux.HandleFunc("GET /chart", servePage("index.html"))
	mux.HandleFunc("GET /privacy", servePage("privacy.html"))
}

func handleLanding(w http.ResponseWriter, r *http.Request) {
	if _, ok := sessionUserID(r); ok {
		target := "/chart"
		if q := r.URL.RawQuery; q != "" {
			target += "?" + q // mis. ?auth_error=… dari bookmark lama tetap sampai ke overlay
		}
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, r, target, http.StatusFound)
		return
	}
	servePage("landing.html")(w, r)
}

// servePage menyajikan satu file HTML dari disk, no-store seperti shell lain (main.go noCache).
func servePage(file string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store, must-revalidate")
		http.ServeFile(w, r, file)
	}
}
