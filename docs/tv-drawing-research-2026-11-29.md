# Riset TradingView — alert tool, Shift saat menyeret, tab awal dialog (2026-11-29)

Diukur langsung di TradingView (chart XAUUSD 5m, akun login) lewat `TradingViewApi.activeChart()`,
`TVSettings`, dan event mouse/pointer. Ini fakta terverifikasi, bukan tebakan — rujukan sebelum
mengubah perilaku dialog/alert/Shift di Luna.

## Metode

- Shift selama gerak mouse: event `pointer*`/`mouse*` **sintetis** (`dispatchEvent` ke canvas chart dengan
  `shiftKey`) diterima TV. Drag dari alat browser dengan modifier, maupun `keydown` Shift sintetis, **tidak**
  membawa Shift ke `mousemove` — itulah sebab riset R1 sebelumnya tak bisa diverifikasi.
- Kontrol: Shift-klik titik ke-2 Trend (perilaku yang sudah diketahui mengunci sudut) lewat event sintetis →
  hasilnya terkunci 0°, jadi metode ini sah.

## 1. Tab awal dialog Settings

Mengoreksi temuan lama "dblclick garis membuka tab Text" — itu kebetulan (klik mengenai label "+ Add text").

- **Satu kunci global** untuk semua drawing: `TVSettings` `properties_dialog.active_tab.drawing`, tersimpan di
  akun (bertahan lintas reload; tak ada di localStorage/sessionStorage).
- Nilainya = tab terakhir yang **diklik** pengguna di dialog drawing mana pun. Tetap tersimpan walau dialog ditutup
  dengan Cancel, X, atau Esc.
- Saat dialog dibuka (dblclick objek **atau** menu "Settings…"): pakai tab tersimpan bila dialog itu punya tab
  tersebut; kalau tidak → **tab pertama** dialog itu.
  - kunci = `coordinates` → Long buka **Inputs** (Long tak punya Coordinates).
  - kunci = `visibility` → Channel, Trend, Long semuanya buka **Visibility**.
- Pengecualian: dblclick tepat di label **"+ Add text"** (muncul di tengah garis saat hover) → tab **Text**, dan
  kunci tidak berubah.
- Urutan tab: Long/Short = Inputs · Style · Visibility. Parallel Channel / Trendline = Style · Text · Coordinates ·
  Visibility.

Dampak ke Luna: `js/draw-tools.js` (dblclick) dan `js/draw-obj-menu.js` (Settings…) saat ini memakai tab tetap
per jenis tool. Asumsi di T13 / #267 / #268 perlu ditinjau terhadap aturan di atas.

## 2. Alert pada Vertical, Fib, Fib Extension, Long/Short

Dialog "Create alert on <simbol, TF>": Condition, [Trigger], Expiration, Message, Notifications.

| Tool | Operator | Operand | Trigger |
|---|---|---|---|
| Vertical Line | hanya **Crossing** (dropdown nonaktif) | "Vertical line" | **tidak ada** baris Trigger |
| Fib Retracement | 9 pilihan (lihat bawah) | level Fib | Once only · Once per bar · Once per bar close · Once per minute |
| Trend-based Fib Extension | 9 pilihan (sama) | level Fib Ext | sama dengan Fib |
| Long position | hanya **Hits entry, stop, or target level** | "Long position" | hanya **Once only** |

- Operator Fib / Fib Ext: Crossing, Crossing Up, Crossing Down, Greater Than, Less Than, Entering Channel,
  Exiting Channel, Inside Channel, Outside Channel.
  - Operator garis: satu dropdown level (label sumber "Fib level" / "Trend-based fib e…" hanya teks).
  - Operator Channel: **Upper bound** dan **Lower bound**, masing-masing dropdown level.
  - Isi dropdown = hanya level **aktif**, urut harga menurun. Format Fib `50.000% (3,605.000)`, Fib Ext
    `0.5 (3,600.000)`.
  - Default: Fib 50% (channel: upper 50%, lower 61.8%); Fib Ext 0.5.
- Vertical: message default `XAUUSD, 5 Crossing vertical line`.
- Long position: "Add condition" nonaktif. Tooltip Trigger: tiap level memicu alert sekali; alert berhenti setelah
  stop atau target kena. Message default:
  `XAUUSD, 5 long position, price hits {{position.level}} at {{position.price}}. Qty: 9. PnL: {{position.pnl}}`.
- Short position tidak dibuka; diasumsikan simetris dengan Long.

## 3. Shift saat menggambar / menyeret (R1)

| Situasi | Efek Shift |
|---|---|
| Karet Trend saat menggambar | pratinjau terkunci real-time (crosshair ikut posisi terkunci); hasil ditentukan Shift **saat klik** — gerak ber-Shift lalu klik tanpa Shift = tidak terkunci |
| Seret ujung garis (Trend, Parallel Channel P2) | kunci 0° / 45° / 90° relatif ujung lain; ditentukan Shift **saat mousemove** (Shift hanya saat mousedown tak berefek) |
| Seret badan (Trend, Long) | gerak dikunci ke satu sumbu, horizontal atau vertikal, mana yang dominan |
| Rectangle — handle sudut | bujur sangkar (sisi = dimensi terbesar, sudut seberang diam) |
| Rectangle — handle sisi | sumbu lain ikut melebar simetris thd pusat; posisi kursor di sumbu lain diabaikan (lihat catatan) |
| Circle — titik radius | sudut kelipatan 45°, jarak dipertahankan |
| Ellipse — P1/P2 | sumbu kelipatan 45° **dan** langsung jadi lingkaran (sama dengan Shift-klik ke-2) |
| Ellipse — handle atas/bawah | tanpa efek |
| Fib handle, titik Path, entry Long | tanpa efek |

Catatan Rectangle handle sisi (diukur visual): kanan +40 px → tinggi +39 (atas/bawah ±19,5); bawah +30 px →
lebar +58 (kiri/kanan ±29). Tidak simetris antar sumbu — kemungkinan quirk TV; bila ditiru, cukup versi
"sumbu lain bertambah sebesar Δ, simetris thd pusat".

Sampingan: menyeret entry Long memindah entry saja — TP/SL tetap di harga absolutnya (jumlah tick berubah), tepi
kanan diam.

## Yang belum diverifikasi

- Alert Short position (diasumsikan sama dengan Long).
- Isi panel order dari "Create limit order…" (R7) — perlu menyambungkan Paper Trading.
