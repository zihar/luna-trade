// Persistensi server-side untuk live trading: journal, fills, snapshot akun, dan
// audit order. Sumber kebenaran live = server (bukan localStorage browser).
//
// Driver: modernc.org/sqlite (pure-Go, tanpa CGO) supaya cross-compile arm64 +
// single-binary tetap jalan seperti sebelumnya. Skema sudah menyertakan kolom
// user_id (default 'local') agar multi-user bisa menyusul tanpa migrasi besar.
package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strconv"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// Store membungkus koneksi SQLite + helper query.
type Store struct {
	db *sql.DB
}

// openStore membuka (atau membuat) database di path dan menjalankan migrasi.
func openStore(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	// SQLite: serialkan akses lewat satu koneksi → tak ada SQLITE_BUSY saat snapshot
	// poll & tulis audit/journal bertabrakan. Sekaligus menjamin PRAGMA per-koneksi
	// (foreign_keys) benar-benar berlaku. Beban app ini kecil → biaya serial nol.
	db.SetMaxOpenConns(1)
	// WAL: writer tak memblok reader; cocok untuk polling akun + tulis audit barengan.
	if _, err := db.Exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;`); err != nil {
		db.Close()
		return nil, err
	}
	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error { return s.db.Close() }

// migrate membuat semua tabel bila belum ada (idempotent).
func (s *Store) migrate() error {
	if _, err := s.db.Exec(schema); err != nil {
		return err
	}
	if _, err := s.db.Exec(authSchema); err != nil {
		return err
	}
	if _, err := s.db.Exec(analyticsSchema); err != nil {
		return err
	}
	if _, err := s.db.Exec(alertsSchema); err != nil {
		return err
	}
	if _, err := s.db.Exec(drawingTemplatesSchema); err != nil {
		return err
	}
	if _, err := s.db.Exec(drawingsSchema); err != nil {
		return err
	}
	if _, err := s.db.Exec(newsSnapshotSchema); err != nil {
		return err
	}
	// Kolom tambahan (idempotent) — utk DB lama yg tabelnya sudah ada.
	s.addColumnIfMissing("users", "picture", "TEXT")
	s.addColumnIfMissing("journal", "sl", "REAL") // SL/TP paper (server-side)
	s.addColumnIfMissing("journal", "tp", "REAL")
	// Alert yang terikat objek gambar: level-nya bukan satu harga tetap melainkan garis antara dua
	// anchor. Kolom nullable + addColumnIfMissing supaya baris alert lama tetap sah tanpa migrasi.
	s.addColumnIfMissing("price_alerts", "cond", "TEXT")    // '' / 'cross' | 'up' | 'down'
	s.addColumnIfMissing("price_alerts", "draw_id", "TEXT") // did objek gambar; NULL = alert harga biasa
	s.addColumnIfMissing("price_alerts", "t1", "INTEGER")
	s.addColumnIfMissing("price_alerts", "p1", "REAL")
	s.addColumnIfMissing("price_alerts", "t2", "INTEGER")
	s.addColumnIfMissing("price_alerts", "p2", "REAL")
	// Zona: jarak harga dari garis anchor ke batas kedua. NULL/0 = bukan zona, jadi baris alert
	// garis yang sudah ada tetap sah tanpa disentuh.
	s.addColumnIfMissing("price_alerts", "p_off", "REAL")
	// Alert indikator (indicator_alert.go): ind = IndSpec JSON, gran = timeframe yang diawasi, ind_value =
	// ambang. `price` baris ini 0 — sengaja: kalau rilis di-rollback, monitor harga versi lama (yang belum
	// mengenal `ind`) tak mungkin melihat harga positif "melintasi 0", jadi ia tak salah menyalakannya.
	s.addColumnIfMissing("price_alerts", "ind", "TEXT")
	s.addColumnIfMissing("price_alerts", "gran", "TEXT")
	s.addColumnIfMissing("price_alerts", "ind_value", "REAL")
	// Pemicu alert (alert_trigger.go): trig NULL = "once"; fired_at = terakhir menyala. Untuk alert gambar
	// yang dihitung per bar, `gran` di atas menyimpan TF-nya.
	s.addColumnIfMissing("price_alerts", "trig", "TEXT")
	s.addColumnIfMissing("price_alerts", "fired_at", "INTEGER")
	return nil
}

// addColumnIfMissing menjalankan ALTER TABLE ADD COLUMN; abaikan jika kolom sudah ada.
func (s *Store) addColumnIfMissing(table, col, typ string) {
	if _, err := s.db.Exec("ALTER TABLE " + table + " ADD COLUMN " + col + " " + typ); err != nil &&
		!strings.Contains(err.Error(), "duplicate column") {
		log.Printf("migrate: add %s.%s: %v", table, col, err)
	}
}

const schema = `
CREATE TABLE IF NOT EXISTS journal (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT NOT NULL DEFAULT 'local',
  broker          TEXT NOT NULL,            -- oanda | tradelocker | replay
  mode            TEXT NOT NULL,            -- live | replay
  instrument      TEXT NOT NULL,
  dir             TEXT NOT NULL,            -- long | short
  entry           REAL NOT NULL,
  exit            REAL,
  units           REAL NOT NULL,
  r               REAL,
  pnl_ccy         REAL,                     -- realized, mata uang akun (USD)
  balance_after   REAL,
  partial         INTEGER NOT NULL DEFAULT 0,
  open_time       TEXT NOT NULL,
  exit_time       TEXT,
  broker_trade_id TEXT,
  sl              REAL,                     -- stop loss price (paper); NULL = tak ada
  tp              REAL                      -- take profit price (paper); NULL = tak ada
);
CREATE INDEX IF NOT EXISTS idx_journal_user ON journal(user_id, exit_time);

CREATE TABLE IF NOT EXISTS fills (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT NOT NULL DEFAULT 'local',
  broker          TEXT NOT NULL,
  broker_order_id TEXT,
  broker_trade_id TEXT,
  instrument      TEXT NOT NULL,
  side            TEXT NOT NULL,            -- buy | sell
  units           REAL NOT NULL,
  price           REAL NOT NULL,
  ts              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS account_snapshots (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT NOT NULL DEFAULT 'local',
  broker        TEXT NOT NULL,
  balance       REAL,
  equity        REAL,
  unrealized_pl REAL,
  margin_used   REAL,
  margin_avail  REAL,
  ts            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS order_audit (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     TEXT NOT NULL DEFAULT 'local',
  broker      TEXT NOT NULL,
  client_tag  TEXT,
  endpoint    TEXT NOT NULL,               -- /api/order, /api/positions/close, ...
  req_json    TEXT NOT NULL,               -- body tervalidasi yang dikirim ke broker
  resp_status INTEGER,
  resp_json   TEXT,                        -- raw response broker
  ts          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- Idempotency: client_tag unik (kecuali kosong/NULL → boleh banyak utk order
-- tanpa tag). Klaim kedua dgn tag sama gagal di INSERT → ditolak sbg duplikat.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_order_audit_tag
  ON order_audit(client_tag) WHERE client_tag IS NOT NULL AND client_tag <> '';
`

// authSchema = tabel multi-user (Fase 2a-i). Terpisah dari `schema` agar jelas
// ini lapisan auth/akun, bukan jurnal trading.
const authSchema = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT,                      -- NULL/'' untuk user Google-only (2a-ii)
  google_sub    TEXT UNIQUE,               -- NULL untuk user password-only
  display_name  TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,             -- 32-byte acak (hex)
  user_id    INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS paper_accounts (
  user_id  INTEGER PRIMARY KEY,
  currency TEXT NOT NULL DEFAULT 'USD',
  balance  REAL NOT NULL                   -- cash/realized; init 10000 saat register
);
`

// alertsSchema = tabel price alert per-user (server-side, one-shot: trigger → active=0).
const alertsSchema = `
CREATE TABLE IF NOT EXISTS price_alerts(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  instrument TEXT NOT NULL,
  price REAL NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  triggered_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_alerts_user ON price_alerts(user_id);
CREATE INDEX IF NOT EXISTS idx_alerts_active ON price_alerts(active);`

// Gambar pengguna: SATU baris per (user, instrumen) berisi blob JSON yang formatnya persis
// keluaran serializeDraws() di frontend. Sengaja tidak dinormalisasi per objek — itu butuh id
// objek yang STABIL lintas sesi, yang belum ada (id overlay dibuat ulang tiap restore).
// `version` naik tiap tulis yang diterima; klien mengirim versi yang jadi dasar editnya sehingga
// perangkat kedua yang memegang versi lama tak bisa menimpa diam-diam.
// Primary key gabungan sudah jadi indeksnya — tak ada query yang memindai.
const drawingsSchema = `
CREATE TABLE IF NOT EXISTS drawings(
  user_id    INTEGER NOT NULL,
  instrument TEXT    NOT NULL,
  payload    TEXT    NOT NULL,
  version    INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, instrument)
);`

// Batas ukuran satu baris. 256 KB ≈ 1.400 objek dalam satu simbol (objek ≈ 180 byte), jauh di
// atas pemakaian nyata — gerbangnya supaya satu akun tak bisa menumbuhkan baris tanpa batas.
const maxDrawingsBytes = 256 * 1024

// User = baris tabel users (subset yang dipakai auth).
type User struct {
	ID           int64
	Email        string
	PasswordHash string
	DisplayName  string
	Picture      string // URL foto profil (Google); kosong utk user password
}

// CreateUser membuat user + paper_account(initBalance) dalam satu transaksi.
// Gagal di salah satu → keduanya batal. Email duplikat → error UNIQUE (dideteksi pemanggil).
func (s *Store) CreateUser(email, passwordHash, displayName string, initBalance float64) (int64, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	res, err := tx.Exec(
		`INSERT INTO users (email,password_hash,display_name) VALUES (?,?,?)`,
		email, passwordHash, displayName,
	)
	if err != nil {
		return 0, err
	}
	id, _ := res.LastInsertId()
	if _, err := tx.Exec(`INSERT INTO paper_accounts (user_id,balance) VALUES (?,?)`, id, initBalance); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return id, nil
}

// GetUserByEmail → user (nil bila tak ada).
func (s *Store) GetUserByEmail(email string) (*User, error) {
	return s.scanUser(`SELECT id,email,password_hash,display_name,picture FROM users WHERE email=?`, email)
}

// GetUserByID → user (nil bila tak ada).
func (s *Store) GetUserByID(id int64) (*User, error) {
	return s.scanUser(`SELECT id,email,password_hash,display_name,picture FROM users WHERE id=?`, id)
}

func (s *Store) scanUser(query string, arg any) (*User, error) {
	var u User
	var pw, dn, pic sql.NullString
	err := s.db.QueryRow(query, arg).Scan(&u.ID, &u.Email, &pw, &dn, &pic)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	u.PasswordHash, u.DisplayName, u.Picture = pw.String, dn.String, pic.String
	return &u, nil
}

// GetUserByGoogleSub → user via subject Google (nil bila tak ada).
func (s *Store) GetUserByGoogleSub(sub string) (*User, error) {
	return s.scanUser(`SELECT id,email,password_hash,display_name,picture FROM users WHERE google_sub=?`, sub)
}

// UpsertGoogleUser = find-or-create utk login Google:
//  1. cocok google_sub → pakai user itu.
//  2. cocok email (user password lama) → tautkan google_sub ke user itu.
//  3. tak ada → buat user baru (password_hash NULL) + paper_account(initBalance).
//
// Aman dari ras karena seluruh akses store di-serialkan SetMaxOpenConns(1).
func (s *Store) UpsertGoogleUser(sub, email, name, picture string, initBalance float64) (int64, error) {
	if u, err := s.GetUserByGoogleSub(sub); err != nil {
		return 0, err
	} else if u != nil {
		// Segarkan foto (& isi nama bila kosong) tiap login Google.
		_, _ = s.db.Exec(`UPDATE users SET display_name=COALESCE(NULLIF(display_name,''),?), picture=? WHERE id=?`, name, picture, u.ID)
		return u.ID, nil
	}
	if u, err := s.GetUserByEmail(email); err != nil {
		return 0, err
	} else if u != nil {
		// Tautkan akun email lama ke Google; isi display_name bila kosong + foto.
		if _, err := s.db.Exec(
			`UPDATE users SET google_sub=?, display_name=COALESCE(NULLIF(display_name,''),?), picture=? WHERE id=?`,
			sub, name, picture, u.ID,
		); err != nil {
			return 0, err
		}
		return u.ID, nil
	}
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	res, err := tx.Exec(`INSERT INTO users (email,google_sub,display_name,picture) VALUES (?,?,?,?)`, email, sub, name, picture)
	if err != nil {
		return 0, err
	}
	id, _ := res.LastInsertId()
	if _, err := tx.Exec(`INSERT INTO paper_accounts (user_id,balance) VALUES (?,?)`, id, initBalance); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return id, nil
}

// CreateSession menyimpan satu sesi (token unik, dgn expiry).
func (s *Store) CreateSession(token string, userID int64, expiresAt time.Time) error {
	_, err := s.db.Exec(
		`INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)`,
		token, userID, expiresAt.UTC().Format(time.RFC3339),
	)
	return err
}

// SessionUser melihat user dari token sesi; ok=false bila tak ada / kedaluwarsa.
// Expiry dicek di Go (parse RFC3339) agar tak bergantung format string SQLite.
func (s *Store) SessionUser(token string) (userID int64, ok bool, err error) {
	var exp string
	err = s.db.QueryRow(`SELECT user_id,expires_at FROM sessions WHERE token=?`, token).Scan(&userID, &exp)
	if err == sql.ErrNoRows {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	t, perr := time.Parse(time.RFC3339, exp)
	if perr != nil || time.Now().After(t) {
		return 0, false, nil
	}
	return userID, true, nil
}

// DeleteSession menghapus sesi (logout / revoke).
func (s *Store) DeleteSession(token string) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE token=?`, token)
	return err
}

// ===================== Paper engine per-user (Fase 2b) =====================
// Posisi paper memakai tabel `journal` dgn mode='paper', broker='paper',
// user_id = id user. Posisi terbuka = exit IS NULL. Saldo cash di paper_accounts;
// equity/margin dihitung on-the-fly di paper.go (tak ditulis per tick).

// PaperTrade = posisi paper terbuka (subset journal).
type PaperTrade struct {
	ID         int64    `json:"id"`
	Instrument string   `json:"instrument"`
	Dir        string   `json:"dir"` // long | short
	Entry      float64  `json:"entry"`
	Units      float64  `json:"units"`
	OpenTime   string   `json:"openTime"`
	SL         *float64 `json:"sl,omitempty"` // stop loss price (nil = tak ada)
	TP         *float64 `json:"tp,omitempty"` // take profit price (nil = tak ada)
}

// ClosedPaperTrade = baris journal paper yang sudah ditutup (utk riwayat).
type ClosedPaperTrade struct {
	PaperTrade
	Exit         float64 `json:"exit"`
	PnLCcy       float64 `json:"pnlCcy"`
	BalanceAfter float64 `json:"balanceAfter"`
	ExitTime     string  `json:"exitTime"`
}

func uidStr(userID int64) string { return strconv.FormatInt(userID, 10) }

// PaperBalance mengembalikan saldo cash (realized) paper user.
func (s *Store) PaperBalance(userID int64) (float64, error) {
	var bal float64
	err := s.db.QueryRow(`SELECT balance FROM paper_accounts WHERE user_id=?`, userID).Scan(&bal)
	return bal, err
}

// OpenPaperTrade menyisipkan posisi paper terbuka (exit NULL) → balikan id-nya.
func (s *Store) OpenPaperTrade(userID int64, instrument, dir string, entry, units float64, openTime string, sl, tp *float64) (int64, error) {
	res, err := s.db.Exec(
		`INSERT INTO journal (user_id,broker,mode,instrument,dir,entry,units,open_time,sl,tp)
		 VALUES (?, 'paper', 'paper', ?, ?, ?, ?, ?, ?, ?)`,
		uidStr(userID), instrument, dir, entry, units, openTime, sl, tp,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// OpenPaperTrades = semua posisi paper terbuka milik user.
func (s *Store) OpenPaperTrades(userID int64) ([]PaperTrade, error) {
	rows, err := s.db.Query(
		`SELECT id,instrument,dir,entry,units,open_time,sl,tp FROM journal
		 WHERE user_id=? AND mode='paper' AND exit IS NULL ORDER BY id`,
		uidStr(userID),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []PaperTrade
	for rows.Next() {
		var t PaperTrade
		if err := rows.Scan(&t.ID, &t.Instrument, &t.Dir, &t.Entry, &t.Units, &t.OpenTime, &t.SL, &t.TP); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// GetPaperTrade mengambil satu posisi paper TERBUKA milik user (nil bila tak ada).
func (s *Store) GetPaperTrade(userID, id int64) (*PaperTrade, error) {
	var t PaperTrade
	err := s.db.QueryRow(
		`SELECT id,instrument,dir,entry,units,open_time,sl,tp FROM journal
		 WHERE id=? AND user_id=? AND mode='paper' AND exit IS NULL`,
		id, uidStr(userID),
	).Scan(&t.ID, &t.Instrument, &t.Dir, &t.Entry, &t.Units, &t.OpenTime, &t.SL, &t.TP)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// UpdatePaperSLTP memperbarui SL/TP posisi paper TERBUKA milik user (nil = hapus level).
func (s *Store) UpdatePaperSLTP(userID, id int64, sl, tp *float64) error {
	res, err := s.db.Exec(
		`UPDATE journal SET sl=?, tp=? WHERE id=? AND user_id=? AND mode='paper' AND exit IS NULL`,
		sl, tp, id, uidStr(userID),
	)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("Position not found or already closed.")
	}
	return nil
}

// PaperOpenSLTP = posisi paper terbuka (lintas user) yg punya SL atau TP — utk monitor.
type PaperOpenSLTP struct {
	UserID int64
	PaperTrade
}

// AllOpenPaperSLTP mengembalikan semua posisi paper terbuka milik SEMUA user yang
// memiliki SL dan/atau TP. Dipakai goroutine monitor utk auto-close server-side.
func (s *Store) AllOpenPaperSLTP() ([]PaperOpenSLTP, error) {
	rows, err := s.db.Query(
		`SELECT user_id,id,instrument,dir,entry,units,open_time,sl,tp FROM journal
		 WHERE mode='paper' AND exit IS NULL AND (sl IS NOT NULL OR tp IS NOT NULL)`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []PaperOpenSLTP
	for rows.Next() {
		var p PaperOpenSLTP
		var uid string
		if err := rows.Scan(&uid, &p.ID, &p.Instrument, &p.Dir, &p.Entry, &p.Units, &p.OpenTime, &p.SL, &p.TP); err != nil {
			return nil, err
		}
		p.UserID, _ = strconv.ParseInt(uid, 10, 64)
		out = append(out, p)
	}
	return out, rows.Err()
}

// ClosePaperTrade merealisasikan P&L: update saldo (sekali) + tutup baris journal,
// dalam satu transaksi. Balikan saldo baru. Gagal bila posisi bukan milik user / sudah tutup.
func (s *Store) ClosePaperTrade(userID, id int64, exit, pnlCcy float64, exitTime string) (newBalance float64, err error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	// Guard + tutup baris journal (atomik dgn update saldo).
	res, err := tx.Exec(
		`UPDATE journal SET exit=?, pnl_ccy=?, exit_time=?
		 WHERE id=? AND user_id=? AND mode='paper' AND exit IS NULL`,
		exit, pnlCcy, exitTime, id, uidStr(userID),
	)
	if err != nil {
		return 0, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return 0, errors.New("Position not found or already closed.")
	}
	if _, err = tx.Exec(`UPDATE paper_accounts SET balance=balance+? WHERE user_id=?`, pnlCcy, userID); err != nil {
		return 0, err
	}
	if err = tx.QueryRow(`SELECT balance FROM paper_accounts WHERE user_id=?`, userID).Scan(&newBalance); err != nil {
		return 0, err
	}
	if _, err = tx.Exec(`UPDATE journal SET balance_after=? WHERE id=?`, newBalance, id); err != nil {
		return 0, err
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return newBalance, nil
}

// ClosedPaperTrades = riwayat posisi paper tertutup milik user (terbaru dulu).
func (s *Store) ClosedPaperTrades(userID int64) ([]ClosedPaperTrade, error) {
	rows, err := s.db.Query(
		`SELECT id,instrument,dir,entry,units,open_time,exit,pnl_ccy,balance_after,exit_time
		 FROM journal WHERE user_id=? AND mode='paper' AND exit IS NOT NULL
		 ORDER BY exit_time DESC, id DESC`,
		uidStr(userID),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ClosedPaperTrade
	for rows.Next() {
		var t ClosedPaperTrade
		var exit, pnl, balAfter sql.NullFloat64
		var exitTime sql.NullString
		if err := rows.Scan(&t.ID, &t.Instrument, &t.Dir, &t.Entry, &t.Units, &t.OpenTime,
			&exit, &pnl, &balAfter, &exitTime); err != nil {
			return nil, err
		}
		t.Exit, t.PnLCcy, t.BalanceAfter, t.ExitTime = exit.Float64, pnl.Float64, balAfter.Float64, exitTime.String
		out = append(out, t)
	}
	return out, rows.Err()
}

// logf util kecil supaya pemanggil store bisa lapor sekali di startup.
func (s *Store) logReady(path string) {
	log.Printf("Store SQLite siap → %s", path)
}

// SaveAccountSnapshot menyimpan snapshot ringkasan akun (dipanggil saat /api/account).
func (s *Store) SaveAccountSnapshot(broker string, a Account) error {
	_, err := s.db.Exec(
		`INSERT INTO account_snapshots (broker,balance,equity,unrealized_pl,margin_used,margin_avail)
		 VALUES (?,?,?,?,?,?)`,
		broker, a.Balance, a.Equity, a.UnrealizedPL, a.MarginUsed, a.MarginAvailable,
	)
	return err
}

// SaveOrderAudit mencatat satu percakapan order ke broker (request tervalidasi + respons).
func (s *Store) SaveOrderAudit(broker, clientTag, endpoint, reqJSON string, respStatus int, respJSON string) error {
	_, err := s.db.Exec(
		`INSERT INTO order_audit (broker,client_tag,endpoint,req_json,resp_status,resp_json)
		 VALUES (?,?,?,?,?,?)`,
		broker, clientTag, endpoint, reqJSON, respStatus, respJSON,
	)
	return err
}

// ClaimOrder mengklaim client_tag dengan menyisipkan baris audit 'pending'
// (resp_status=0). UNIQUE index pada client_tag membuat klaim kedua gagal di
// INSERT → balikan claimed=false = duplikat; pemanggil WAJIB menolak order agar
// tak dobel. Tag yang sama tidak akan pernah mengeksekusi order dua kali, bahkan
// jika request datang bersamaan (klaim di-serialkan oleh SetMaxOpenConns(1) dan
// dijamin atomik oleh UNIQUE constraint).
func (s *Store) ClaimOrder(broker, clientTag, endpoint, reqJSON string) (id int64, claimed bool, err error) {
	res, err := s.db.Exec(
		`INSERT INTO order_audit (broker,client_tag,endpoint,req_json,resp_status,resp_json)
		 VALUES (?,?,?,?,0,'')`,
		broker, clientTag, endpoint, reqJSON,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE constraint failed") {
			return 0, false, nil
		}
		return 0, false, err
	}
	id, _ = res.LastInsertId()
	return id, true, nil
}

// CompleteOrderAudit melengkapi baris audit yang sudah diklaim (ClaimOrder)
// dengan status & respons broker setelah order dieksekusi.
func (s *Store) CompleteOrderAudit(id int64, respStatus int, respJSON string) error {
	_, err := s.db.Exec(
		`UPDATE order_audit SET resp_status=?, resp_json=? WHERE id=?`,
		respStatus, respJSON, id,
	)
	return err
}

// SaveFill mencatat satu fill (eksekusi terisi) dari broker.
func (s *Store) SaveFill(broker, brokerOrderID, brokerTradeID, instrument, side string, units, price float64) error {
	_, err := s.db.Exec(
		`INSERT INTO fills (broker,broker_order_id,broker_trade_id,instrument,side,units,price)
		 VALUES (?,?,?,?,?,?,?)`,
		broker, brokerOrderID, brokerTradeID, instrument, side, units, price,
	)
	return err
}

// OpenJournal membuat baris journal saat posisi dibuka (exit/pnl masih kosong).
func (s *Store) OpenJournal(broker, instrument, dir string, entry, units float64, openTime, brokerTradeID string) error {
	_, err := s.db.Exec(
		`INSERT INTO journal (broker,mode,instrument,dir,entry,units,open_time,broker_trade_id)
		 VALUES (?,'live',?,?,?,?,?,?)`,
		broker, instrument, dir, entry, units, openTime, brokerTradeID,
	)
	return err
}

// CloseJournal melengkapi baris journal saat posisi ditutup (by broker_trade_id).
func (s *Store) CloseJournal(brokerTradeID string, exit, pnlCcy, balanceAfter float64, exitTime string) error {
	_, err := s.db.Exec(
		`UPDATE journal SET exit=?, pnl_ccy=?, balance_after=?, exit_time=?
		 WHERE broker_trade_id=? AND exit IS NULL`,
		exit, pnlCcy, balanceAfter, exitTime, brokerTradeID,
	)
	return err
}

// ===================== analytics (event usage fitur per user) =====================

const analyticsSchema = `
CREATE TABLE IF NOT EXISTS events (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name    TEXT    NOT NULL,            -- nama event/fitur, mis. 'draw','order','layout'
  props   TEXT,                        -- JSON properti opsional (instrument, tool, dst)
  ts      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_events_name_ts ON events(name, ts);
CREATE INDEX IF NOT EXISTS idx_events_user_ts ON events(user_id, ts);
`

// LogEvent menyimpan satu event pemakaian fitur. propsJSON boleh "" / "{}".
func (s *Store) LogEvent(userID int64, name, propsJSON string) error {
	_, err := s.db.Exec(`INSERT INTO events (user_id,name,props) VALUES (?,?,?)`, userID, name, propsJSON)
	return err
}

// FeatureStat = ringkasan pemakaian satu fitur.
type FeatureStat struct {
	Name   string `json:"name"`
	Count  int    `json:"count"`  // total event
	Users  int    `json:"users"`  // user unik yang memakai
}

// FeatureUsage = pemakaian per fitur sejak `sinceISO` (RFC3339), urut terpopuler.
func (s *Store) FeatureUsage(sinceISO string) ([]FeatureStat, error) {
	rows, err := s.db.Query(
		`SELECT name, COUNT(*) c, COUNT(DISTINCT user_id) u
		 FROM events WHERE ts>=? GROUP BY name ORDER BY c DESC`, sinceISO)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []FeatureStat
	for rows.Next() {
		var f FeatureStat
		if err := rows.Scan(&f.Name, &f.Count, &f.Users); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// ActiveUsers = jumlah user unik yang punya event sejak `sinceISO`.
func (s *Store) ActiveUsers(sinceISO string) (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(DISTINCT user_id) FROM events WHERE ts>=?`, sinceISO).Scan(&n)
	return n, err
}

// NameCount = pasangan nama-fitur + jumlah (rincian per user).
type NameCount struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// UserActivity = aktivitas satu user (total event, terakhir aktif, rincian fitur).
type UserActivity struct {
	Email    string      `json:"email"`
	Events   int         `json:"events"`
	LastSeen string      `json:"last_seen"`
	Features []NameCount `json:"features"`
}

// UserActivities = per-user (siapa pakai fitur apa) sejak `sinceISO`, urut paling aktif.
func (s *Store) UserActivities(sinceISO string) ([]UserActivity, error) {
	rows, err := s.db.Query(
		`SELECT u.email, e.name, COUNT(*) c, MAX(e.ts) last
		 FROM events e JOIN users u ON u.id=e.user_id
		 WHERE e.ts>=? GROUP BY u.email, e.name ORDER BY c DESC`, sinceISO)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	idx := map[string]*UserActivity{}
	var order []*UserActivity
	for rows.Next() {
		var email, name, last string
		var c int
		if err := rows.Scan(&email, &name, &c, &last); err != nil {
			return nil, err
		}
		ua := idx[email]
		if ua == nil {
			ua = &UserActivity{Email: email}
			idx[email] = ua
			order = append(order, ua)
		}
		ua.Events += c
		ua.Features = append(ua.Features, NameCount{Name: name, Count: c})
		if last > ua.LastSeen {
			ua.LastSeen = last
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// urut user paling aktif dulu (simple insertion sort — jumlah user kecil)
	out := make([]UserActivity, 0, len(order))
	for _, ua := range order {
		out = append(out, *ua)
	}
	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && out[j].Events > out[j-1].Events; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}
	return out, nil
}

// LineAnchors = dua ujung garis yang jadi acuan alert: waktu wall-clock ms + harga.
// Disimpan apa adanya (bukan dataIndex) supaya monitor tak perlu tahu timeframe atau data candle.
//
// POff mengubah garis jadi ZONA: jarak HARGA dari garis ini ke batas kedua (boleh negatif;
// 0 = bukan zona). Ketiga tool zona (rect, parallel channel, price channel) dinormalkan ke bentuk
// ini di frontend, jadi monitor tak perlu tahu tool apa yang membuatnya.
//
// POff sengaja float64 BERNILAI, bukan pointer: levelTracker.prevLevel menentukan kesegaran
// baseline dengan membandingkan struct ini langsung (`e.an != an`), jadi mengubah lebar zona
// otomatis membatalkan baseline — yang memang harus terjadi. Pointer akan membandingkan ALAMAT dan
// diam-diam melewatkan perubahan itu, sehingga menyeret sisi zona bisa terbaca sebagai harga
// masuk/keluar pita.
type LineAnchors struct {
	T1, T2 int64
	P1, P2 float64
	POff   float64
}

// Alert = baris tabel price_alerts yang ditampilkan ke user pemiliknya.
type Alert struct {
	ID          int64
	Instrument  string
	Price       float64
	Active      bool
	CreatedAt   int64
	TriggeredAt *int64
	Cond        string       // 'cross' | 'up' | 'down'
	DrawID      string       // did objek gambar; "" untuk alert harga biasa
	An          *LineAnchors // nil untuk alert harga biasa
	Ind         *IndAlert    // nil kecuali alert indikator
	Trig        string       // lihat alert_trigger.go
	Gran        string       // TF alert gambar ber-trig "bar"/"bar_close"; alert indikator memakai Ind.Gran
	FiredAt     int64        // terakhir menyala; 0 = belum
}

// AlertRow = baris alert aktif lintas-user, dipakai monitor harga.
type AlertRow struct {
	UserID     int64
	ID         int64
	Instrument string
	Price      float64
	Cond       string       // 'cross' | 'up' | 'down'
	DrawID     string       // did objek gambar; "" untuk alert harga biasa
	An         *LineAnchors // nil untuk alert harga biasa
	Trig       string
	Gran       string
	FiredAt    int64
}

// Dua penolakan VALIDASI dari CreateAlert, dijadikan sentinel supaya pemanggil HTTP bisa
// membedakannya dari kegagalan lain (mis. database mati). Tanpa pembeda ini, kegagalan DB
// terjawab 400 "invalid alert parameters" — menyalahkan pemanggil atas kesalahan server.
var (
	ErrAlertCond     = errors.New("kondisi alert tak dikenal")
	ErrAlertVertical = errors.New("garis vertikal tak bisa dijadikan alert")
	// Garis MIRING yang kedua ujungnya jatuh di jendela pasar-tutup yang sama tak punya
	// waktu dagang untuk diinterpolasi. Hanya berlaku bila P1 != P2: garis horizontal
	// levelnya konstan, dan miliknya memang boleh berspan nol (lihat #180, t2 = t1+1).
	ErrAlertNoTradingSpan = errors.New("garis tak punya waktu dagang di antara kedua ujungnya")
	// Kondisi & bentuk harus sepadan: enter/exit butuh pita (POff != 0), cross/up/down butuh garis
	// (POff == 0). Dijaga di store, bukan cuma di UI, supaya baris yang mustahil dievaluasi tak
	// pernah bisa masuk DB lewat klien mana pun.
	ErrAlertZonePair = errors.New("kondisi zona & lebar zona tak sepadan")
)

// validAlertCond: kondisi yang dikenal. "time" = Vertical Line (TradingView "Crossing vertical
// line"): menyala begitu waktu melewati T1, tanpa melihat harga. Anchornya dikirim T2=T1+1 & P1=P2
// (trik yang sama dgn garis horizontal 1-klik), jadi seluruh validasi garis lain tetap berlaku utuh.
func validAlertCond(cond string) bool {
	switch cond {
	case "cross", "up", "down", "enter", "exit", "time", "pos_entry", "pos_tp", "pos_sl":
		return true
	}
	return false
}

// Alert Long/Short Position (TV "Hits entry, stop, or target level"): SATU alert TV = tiga baris di sini,
// satu per level, ber-draw_id sama. Tiap baris garis horizontal biasa yang dievaluasi sbg "cross" — jadi
// tiap level menyala sekali (one-shot). Begitu target ATAU stop kena, posisinya selesai: baris saudara
// yang masih aktif dimatikan (EndPositionAlerts), persis "alert berhenti setelah stop atau target kena".
func isPosCond(cond string) bool { return strings.HasPrefix(cond, "pos_") }

// isPosExit: level yang mengakhiri posisi (target/stop), bukan entry.
func isPosExit(cond string) bool { return cond == "pos_tp" || cond == "pos_sl" }

// condNeedsAnchors: kondisi yang hanya bermakna utk alert terikat objek gambar.
func condNeedsAnchors(cond string) bool { return cond == "time" || isPosCond(cond) }

// validAnchors menolak dua bentuk anchor yang tak layak dipakai saat alert DIBUAT: vertikal (tak
// punya "harga pada waktu t" sama sekali) dan garis miring yang kedua ujungnya jatuh di jendela
// pasar-tutup yang sama.
//
// Hanya CreateAlert yang memakainya. UpdateAlertAnchors sengaja lebih longgar — alasannya ada di
// sana, dan bukan kelalaian.
func validAnchors(instrument, cond string, an LineAnchors) error {
	if an.T1 == an.T2 {
		return ErrAlertVertical
	}
	if (cond == "enter" || cond == "exit") != (an.POff != 0) {
		return ErrAlertZonePair
	}
	if an.P1 != an.P2 && tradingElapsed(instrument, an.T1, an.T2) == 0 {
		return ErrAlertNoTradingSpan
	}
	return nil
}

// CreateAlert membuat alert baru untuk user, aktif sejak dibuat.
// `an` nil → alert harga biasa (level tetap = price). `an` terisi → alert terikat garis:
// level-nya dihitung dari dua anchor, dan `price` tak dipakai.
// cond kosong dinormalkan jadi "cross" supaya pemanggil lama tak perlu tahu soal kondisi.
func (s *Store) CreateAlert(uid int64, instrument string, price float64, createdAt int64,
	cond, drawID string, an *LineAnchors) (int64, error) {
	return s.CreateAlertTrig(uid, instrument, price, createdAt, cond, drawID, an, trigOnce, "")
}

// CreateAlertTrig = CreateAlert dengan pemicu pilihan pengguna (alert_trigger.go).
func (s *Store) CreateAlertTrig(uid int64, instrument string, price float64, createdAt int64,
	cond, drawID string, an *LineAnchors, trig, gran string) (int64, error) {
	if cond == "" {
		cond = "cross"
	}
	if !validAlertCond(cond) {
		return 0, fmt.Errorf("%w: %s", ErrAlertCond, cond)
	}
	// "time" (Vertical Line) & pos_* (Long/Short) hanya bermakna utk alert terikat objek gambar.
	if condNeedsAnchors(cond) && an == nil {
		return 0, fmt.Errorf("%w: %s butuh anchor", ErrAlertCond, cond)
	}
	if !validTrig(trig, gran, cond, an != nil) {
		return 0, fmt.Errorf("%w: pemicu %s", ErrAlertCond, trig)
	}
	var t1, t2 any
	var p1, p2, pOff any
	if an != nil {
		// Anchor yang tak punya "harga pada waktu t" yang bermakna ditolak di pintu masuk,
		// bukan dijaga diam-diam saat evaluasi.
		if err := validAnchors(instrument, cond, *an); err != nil {
			return 0, err
		}
		t1, p1, t2, p2, pOff = an.T1, an.P1, an.T2, an.P2, an.POff
	}
	res, err := s.db.Exec(`INSERT INTO price_alerts(user_id,instrument,price,active,created_at,cond,draw_id,t1,p1,t2,p2,p_off,trig,gran)
		VALUES(?,?,?,1,?,?,?,?,?,?,?,?,?,?)`,
		uid, instrument, price, createdAt, cond, nullIfEmpty(drawID), t1, p1, t2, p2, pOff, trig, nullIfEmpty(gran))
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// nullIfEmpty menyimpan string kosong sebagai NULL supaya "bukan alert garis" punya SATU
// representasi di DB, bukan dua ('' dan NULL) yang harus dicek dua-duanya di setiap query.
func nullIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// UpdateAlertAnchors memindahkan acuan garis sebuah alert (dipakai saat pengguna menggeser
// objeknya). Alert-nya tetap alert yang sama — id, kondisi, dan status triggered tak tersentuh.
func (s *Store) UpdateAlertAnchors(uid, id int64, an LineAnchors) error {
	// Di sini SENGAJA cuma vertikal yang ditolak, bukan validAnchors() lengkap seperti di
	// CreateAlert. Menolak "tak ada waktu dagang" pada jalur GESER justru merugikan: pemanggilnya
	// (syncAlertAnchors, js/draw-alert.js) menulis state lokalnya SEBELUM fetch dan menelan
	// kegagalan tanpa retry — penolakan di sini membuat garis di layar bergerak sementara alert
	// diam-diam tetap mengawasi posisi LAMA, tanpa apa pun yang memberi tahu pengguna.
	//
	// Dan yang dicegah itu tak berbahaya: levelAt() membekukan level di P1 saat span dagang nol,
	// jadi anchor seperti itu punya perilaku yang terdefinisi. Penolakan tetap ada di CreateAlert,
	// tempat pengguna hadir, mendapat pesan, dan bisa memperbaiki garisnya.
	if an.T1 == an.T2 {
		return ErrAlertVertical
	}
	res, err := s.db.Exec(`UPDATE price_alerts SET t1=?,p1=?,t2=?,p2=?,p_off=? WHERE id=? AND user_id=? AND draw_id IS NOT NULL`,
		an.T1, an.P1, an.T2, an.P2, an.POff, id, uid)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return fmt.Errorf("alert not found")
	}
	return nil
}

// DeleteAlertsByDrawing menghapus semua alert milik uid yang terikat objek gambar tertentu.
// Berkunci (instrument, draw_id): `did` unik per objek, tapi menyertakan instrumen membuat
// penyapuan saat memuat satu instrumen tak mungkin menyentuh alert instrumen lain.
func (s *Store) DeleteAlertsByDrawing(uid int64, instrument, drawID string) (int, error) {
	if drawID == "" {
		return 0, fmt.Errorf("drawID kosong")
	}
	res, err := s.db.Exec(`DELETE FROM price_alerts WHERE user_id=? AND instrument=? AND draw_id=?`,
		uid, instrument, drawID)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return int(n), nil
}

// ListAlerts mengembalikan alert milik user: yang masih aktif, atau yang sudah
// triggered tapi belum di-ack (di-delete) oleh user.
func (s *Store) ListAlerts(uid int64) ([]Alert, error) {
	rows, err := s.db.Query(`SELECT id,instrument,price,active,created_at,triggered_at,
		COALESCE(cond,'cross'),COALESCE(draw_id,''),t1,p1,t2,p2,COALESCE(p_off,0),
		COALESCE(ind,''),COALESCE(gran,''),COALESCE(ind_value,0),COALESCE(trig,'once'),COALESCE(fired_at,0)
		FROM price_alerts WHERE user_id=? AND (active=1 OR triggered_at IS NOT NULL)
		ORDER BY created_at DESC`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Alert
	for rows.Next() {
		var a Alert
		var act int
		var trig *int64
		var t1, t2 *int64
		var p1, p2 *float64
		var pOff, indVal float64
		var ind, gran string
		if err := rows.Scan(&a.ID, &a.Instrument, &a.Price, &act, &a.CreatedAt, &trig,
			&a.Cond, &a.DrawID, &t1, &p1, &t2, &p2, &pOff, &ind, &gran, &indVal, &a.Trig, &a.FiredAt); err != nil {
			return nil, err
		}
		if ind != "" {
			a.Ind = parseIndAlert(ind, gran, indVal)
		} else {
			a.Gran = gran
		}
		a.Active = act == 1
		a.TriggeredAt = trig
		if t1 != nil && t2 != nil && p1 != nil && p2 != nil {
			a.An = &LineAnchors{T1: *t1, T2: *t2, P1: *p1, P2: *p2, POff: pOff}
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// DeleteAlert menghapus alert milik uid; error bila bukan pemilik atau tak ada.
func (s *Store) DeleteAlert(uid, id int64) error {
	res, err := s.db.Exec(`DELETE FROM price_alerts WHERE id=? AND user_id=?`, id, uid)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("alert not found")
	}
	return nil
}

// AllActiveAlerts mengembalikan semua alert aktif lintas-user, dipakai monitor harga.
func (s *Store) AllActiveAlerts() ([]AlertRow, error) {
	rows, err := s.db.Query(`SELECT user_id,id,instrument,price,
		COALESCE(cond,'cross'),COALESCE(draw_id,''),t1,p1,t2,p2,COALESCE(p_off,0),
		COALESCE(trig,'once'),COALESCE(gran,''),COALESCE(fired_at,0) FROM price_alerts WHERE active=1 AND ind IS NULL`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AlertRow
	for rows.Next() {
		var r AlertRow
		var t1, t2 *int64
		var p1, p2 *float64
		var pOff float64
		if err := rows.Scan(&r.UserID, &r.ID, &r.Instrument, &r.Price, &r.Cond, &r.DrawID, &t1, &p1, &t2, &p2, &pOff,
			&r.Trig, &r.Gran, &r.FiredAt); err != nil {
			return nil, err
		}
		if t1 != nil && t2 != nil && p1 != nil && p2 != nil {
			r.An = &LineAnchors{T1: *t1, T2: *t2, P1: *p1, P2: *p2, POff: pOff}
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// IndAlert = bagian alert indikator: apa yang dihitung (Spec), di timeframe mana, dan ambangnya.
type IndAlert struct {
	Spec  IndSpec
	Gran  string
	Value float64
	Trig  string // "" = "once"
}

// parseIndAlert membaca kolom ind/gran/ind_value. Spec yang tak terbaca tetap dikembalikan (kosong)
// supaya barisnya masih tampil & bisa dihapus pengguna, bukan hilang diam-diam dari daftar.
func parseIndAlert(ind, gran string, v float64) *IndAlert {
	var sp IndSpec
	_ = json.Unmarshal([]byte(ind), &sp)
	return &IndAlert{Spec: sp, Gran: gran, Value: v}
}

// IndAlertRow = alert indikator aktif lintas-user, dipakai monitor indikator.
type IndAlertRow struct {
	UserID     int64
	ID         int64
	Instrument string
	Cond       string
	Ind        IndAlert
	FiredAt    int64
}

// CreateIndicatorAlert membuat alert indikator (aktif sejak dibuat). Spec harus lolos
// validasi (indicator_alert.go) — dijaga di sini juga, bukan cuma di HTTP, supaya baris yang tak bisa
// dihitung monitor tak pernah masuk DB.
func (s *Store) CreateIndicatorAlert(uid int64, instrument string, createdAt int64, cond string, ia IndAlert) (int64, error) {
	if cond == "" {
		cond = "cross"
	}
	if !validIndCond(cond) {
		return 0, fmt.Errorf("%w: %s", ErrAlertCond, cond)
	}
	if err := ia.Spec.validate(); err != nil {
		return 0, err
	}
	if !validGran(ia.Gran) {
		return 0, fmt.Errorf("%w: %s", ErrIndSpec, ia.Gran)
	}
	if ia.Trig == "" {
		ia.Trig = trigOnce
	}
	if !validTrig(ia.Trig, ia.Gran, cond, true) {
		return 0, fmt.Errorf("%w: pemicu %s", ErrAlertCond, ia.Trig)
	}
	js, err := json.Marshal(ia.Spec)
	if err != nil {
		return 0, err
	}
	res, err := s.db.Exec(`INSERT INTO price_alerts(user_id,instrument,price,active,created_at,cond,ind,gran,ind_value,trig)
		VALUES(?,?,0,1,?,?,?,?,?,?)`, uid, instrument, createdAt, cond, string(js), ia.Gran, ia.Value, ia.Trig)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// AllActiveIndicatorAlerts mengembalikan semua alert indikator aktif lintas-user.
func (s *Store) AllActiveIndicatorAlerts() ([]IndAlertRow, error) {
	rows, err := s.db.Query(`SELECT user_id,id,instrument,COALESCE(cond,'cross'),ind,COALESCE(gran,''),COALESCE(ind_value,0),
		COALESCE(trig,'once'),COALESCE(fired_at,0) FROM price_alerts WHERE active=1 AND ind IS NOT NULL`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []IndAlertRow
	for rows.Next() {
		var r IndAlertRow
		var ind, gran, trig string
		var v float64
		if err := rows.Scan(&r.UserID, &r.ID, &r.Instrument, &r.Cond, &ind, &gran, &v, &trig, &r.FiredAt); err != nil {
			return nil, err
		}
		r.Ind = *parseIndAlert(ind, gran, v)
		r.Ind.Trig = trig
		out = append(out, r)
	}
	return out, rows.Err()
}

// EndPositionAlerts mematikan baris alert posisi (pos_*) lain yang masih aktif milik objek yang sama —
// dipanggil monitor sesudah target/stop kena. Dimatikan TANPA triggered_at, jadi tak muncul sbg
// "Triggered" (ListAlerts hanya menampilkan aktif atau triggered): level itu memang tak pernah kena.
func (s *Store) EndPositionAlerts(uid int64, drawID string, exceptID int64) error {
	if drawID == "" {
		return nil
	}
	_, err := s.db.Exec(`UPDATE price_alerts SET active=0 WHERE user_id=? AND draw_id=? AND id<>? AND active=1
		AND cond IN ('pos_entry','pos_tp','pos_sl')`, uid, drawID, exceptID)
	return err
}

// MarkAlertTriggered mencatat alert menyala. Alert "once" dinonaktifkan; yang berulang tetap aktif dan
// triggered_at-nya SENGAJA tetap kosong: browser menghapus alert begitu melihat triggeredAt terisi.
func (s *Store) MarkAlertTriggered(id, triggeredAt int64) error {
	_, err := s.db.Exec(`UPDATE price_alerts SET fired_at=?1,
		active=CASE WHEN COALESCE(trig,'once')='once' THEN 0 ELSE 1 END,
		triggered_at=CASE WHEN COALESCE(trig,'once')='once' THEN ?1 END
		WHERE id=?2 AND active=1`, triggeredAt, id)
	return err
}

// GetDrawings mengembalikan payload JSON + versi utk (user, instrumen).
// Belum ada barisnya → ("[]", 0, nil): "belum pernah menggambar" bukan kondisi error, dan
// memaksa pemanggil membedakannya dari kegagalan hanya akan menyebar cabang yang tak berguna.
func (s *Store) GetDrawings(userID int64, instrument string) (string, int64, error) {
	var payload string
	var version int64
	err := s.db.QueryRow(`SELECT payload, version FROM drawings WHERE user_id=? AND instrument=?`,
		userID, instrument).Scan(&payload, &version)
	if err == sql.ErrNoRows {
		return "[]", 0, nil
	}
	if err != nil {
		return "", 0, err
	}
	return payload, version, nil
}

// DrawingCount = jumlah objek gambar satu instrumen (ringkasan lintas instrumen Object Tree).
type DrawingCount struct {
	Instrument string `json:"instrument"`
	Count      int    `json:"count"`
}

// DrawingCounts menghitung objek per instrumen milik user langsung di SQLite (json_array_length),
// tanpa memuat payload utuh ke Go. Instrumen dgn payload kosong / tak valid dilewati. Selalu
// slice non-nil supaya JSON-nya `[]`, bukan `null`.
func (s *Store) DrawingCounts(userID int64) ([]DrawingCount, error) {
	rows, err := s.db.Query(`SELECT instrument, json_array_length(payload) FROM drawings
WHERE user_id=? AND json_valid(payload) AND json_type(payload)='array' AND json_array_length(payload)>0
ORDER BY instrument`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DrawingCount{}
	for rows.Next() {
		var d DrawingCount
		if err := rows.Scan(&d.Instrument, &d.Count); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// SaveDrawings menyimpan payload HANYA bila baseVersion masih cocok dengan versi server.
// ok=false berarti versi basi — itu keadaan normal (perangkat lain menyimpan duluan), bukan error
// teknis, jadi ia tidak dikembalikan sebagai err. Versi yang dikembalikan SELALU versi server
// terkini supaya pemanggil bisa mengirimkannya ke klien tanpa query kedua.
//
// Satu pernyataan, bukan SELECT-lalu-UPDATE: seluruh akses DB diserialkan lewat
// SetMaxOpenConns(1) (lihat openStore), jadi transaksi baca-lalu-tulis akan menahan SEMUA fitur
// lain (alert monitor, paper monitor, analitik) selama ia berjalan.
//
// Bentuk `SELECT … WHERE ?=0 OR EXISTS(…)` bukan gaya-gayaan, dan `INSERT … VALUES … ON CONFLICT`
// yang lebih ringkas TIDAK cukup:
//   - baris belum ada + baseVersion=0  → SELECT menghasilkan baris → INSERT (versi 1);
//   - baris ada                        → SELECT menghasilkan baris → konflik → DO UPDATE yang
//     dijaga `WHERE drawings.version=?`;
//   - baris BELUM ada + baseVersion>0  → SELECT kosong → tak ada apa pun yang terjadi → ditolak.
// Tanpa cabang ketiga, klien yang memegang versi hantu akan membuat baris baru diam-diam.
func (s *Store) SaveDrawings(userID int64, instrument, payload string, baseVersion, now int64) (int64, bool, error) {
	if len(payload) > maxDrawingsBytes {
		return 0, false, fmt.Errorf("payload %d byte melebihi batas %d", len(payload), maxDrawingsBytes)
	}
	res, err := s.db.Exec(`
INSERT INTO drawings(user_id,instrument,payload,version,updated_at)
SELECT ?,?,?,1,?
  WHERE ?=0 OR EXISTS(SELECT 1 FROM drawings WHERE user_id=? AND instrument=?)
ON CONFLICT(user_id,instrument) DO UPDATE SET
  payload=excluded.payload, version=drawings.version+1, updated_at=excluded.updated_at
  WHERE drawings.version=? AND drawings.payload<>excluded.payload`,
		userID, instrument, payload, now, baseVersion, userID, instrument, baseVersion)
	if err != nil {
		return 0, false, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return 0, false, err
	}
	srv, cur, err := s.GetDrawings(userID, instrument)
	if err != nil {
		return 0, false, err
	}
	// Payload IDENTIK dgn isi server = tak ada yang berubah → diterima TANPA menaikkan versi, apa
	// pun baseVersion-nya. Klien yang mengirim ulang kanvas tak berubah (tab disembunyikan, reload,
	// tab kedua yang basi) tak boleh menggeser versi — pergeseran itulah yang membuat perangkat/tab
	// lain kena 409 palsu — dan tak ada yang perlu dibentrokkan bila isinya sudah sama.
	if n == 0 && cur > 0 && srv == payload {
		return cur, true, nil
	}
	return cur, n > 0, nil
}

// ===================== template gaya objek gambar (menu klik kanan › Template) =====================
// Satu baris = satu template bernama milik user untuk SATU jenis tool (TradingView: template per tool,
// disimpan di akun). `style` = JSON opaque dari FE (gaya + teks objek); server hanya menjaga ukuran.
const drawingTemplatesSchema = `
CREATE TABLE IF NOT EXISTS drawing_templates(
  user_id    INTEGER NOT NULL,
  tool       TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  style      TEXT    NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, tool, name)
);`

const (
	maxTemplateStyleBytes = 16 * 1024 // gaya + teks satu objek; level Fib terbanyak pun jauh di bawah ini
	maxTemplatesPerUser   = 200
	maxTemplateNameRunes  = 40
	maxTemplateToolBytes  = 40
)

// DrawingTemplate = satu template; Style adalah JSON mentah (tak di-encode ulang).
type DrawingTemplate struct {
	Tool  string          `json:"tool"`
	Name  string          `json:"name"`
	Style json.RawMessage `json:"style"`
}

// ListDrawingTemplates: semua template user, urut tool lalu nama. Selalu slice non-nil.
func (s *Store) ListDrawingTemplates(userID int64) ([]DrawingTemplate, error) {
	rows, err := s.db.Query(`SELECT tool, name, style FROM drawing_templates WHERE user_id=? ORDER BY tool, name`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DrawingTemplate{}
	for rows.Next() {
		var t DrawingTemplate
		var st string
		if err := rows.Scan(&t.Tool, &t.Name, &st); err != nil {
			return nil, err
		}
		t.Style = json.RawMessage(st)
		out = append(out, t)
	}
	return out, rows.Err()
}

var errTooManyTemplates = errors.New("too many templates")

// SaveDrawingTemplate menyimpan/menimpa template (nama sama di tool yang sama = timpa, spt TV).
// Template BARU ditolak bila user sudah punya maxTemplatesPerUser.
func (s *Store) SaveDrawingTemplate(userID int64, tool, name, style string, now int64) error {
	var exists, n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM drawing_templates WHERE user_id=? AND tool=? AND name=?`, userID, tool, name).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		if err := s.db.QueryRow(`SELECT COUNT(*) FROM drawing_templates WHERE user_id=?`, userID).Scan(&n); err != nil {
			return err
		}
		if n >= maxTemplatesPerUser {
			return errTooManyTemplates
		}
	}
	_, err := s.db.Exec(`INSERT INTO drawing_templates(user_id,tool,name,style,updated_at) VALUES(?,?,?,?,?)
ON CONFLICT(user_id,tool,name) DO UPDATE SET style=excluded.style, updated_at=excluded.updated_at`,
		userID, tool, name, style, now)
	return err
}

// DeleteDrawingTemplate menghapus satu template; menghapus yang tak ada bukan galat.
func (s *Store) DeleteDrawingTemplate(userID int64, tool, name string) error {
	_, err := s.db.Exec(`DELETE FROM drawing_templates WHERE user_id=? AND tool=? AND name=?`, userID, tool, name)
	return err
}
