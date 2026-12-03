# Riset TradingView: sisa gap Luna (2026-12-03)

Fakta untuk fitur TV yang belum ada atau belum sesuai di Luna.

## Sumber

- **[TV]**: tradingview.com/chart tanpa login, XAUUSD 5m.
- **[CL]**: demo publik Advanced Charts (charting-library.tradingview-widget.com), AAPL 1h. Dipakai untuk drawing dan
  Compare, karena di [TV] sebagian drawing butuh login. Perilaku dan default-nya bisa sedikit berbeda dari
  tradingview.com.
- **[TV, login]**: akun paket Basic, hanya untuk alert indikator.
- **[Docs]**: artikel bantuan resmi TV.

Jumlah klik diukur dengan klik sungguhan sampai tool kembali ke cursor. Default dibaca lewat `getProperties()`.

## Tipe chart [TV]

Urutan menu: Bars, Candles, Hollow candles, Volume candles | Line, Line with markers, Step line | Area, HLC area,
Baseline | Columns, High-low | Volume footprint, Time price opportunity, Session volume profile | Heikin Ashi, Renko,
Line break, Kagi, Point & figure, Range.

**Heikin Ashi** (cocok di 7 bar berurutan, selisih ≤ 0,001):

- `C = (o+h+l+c)/4`
- `O = (O_sebelum + C_sebelum)/2`
- `H = max(h, O, C)`, `L = min(l, O, C)`
- Legend OHLC menampilkan nilai HA, bukan harga asli. Label harga di sumbu juga close HA.
- Di screenshot ada label kedua berisi harga pasar, padahal `showRealLastPrice` default-nya `false`. Asal label itu
  **belum dipastikan**.
- Warna naik `#089981`, turun `#F23645` (badan, border, wick).

Default tipe lain:

| Tipe | Default |
|---|---|
| Line / markers / step | 2px, sumber close, gradasi `#D500F9` → `#00BCE5` |
| Baseline | garis dasar 50%, atas `#089981`, bawah `#F23645`, garis 2px, isi gradasi 0,28 → 0,05 |
| Columns | sumber close, warna dibanding close sebelumnya, opasitas 0,5, dasar di bawah |
| High-low | badan, border, dan label `#2962FF`; label tampil |
| HLC area | high `#00bcd4`, low `#e91e63`, close `#2962FF`, garis 2px |

## Drawing [CL]

Tujuh tool di tabel prioritas (4 pitchfork, Fib time zone, XABCD, ABCD): objek terpilih setelah selesai, tool → cursor.

| Tool | Klik | Geometri dan default |
|---|---|---|
| Pitchfork | 3 | Median dari P1 lewat titik tengah P2–P3 |
| Schiff pitchfork | 3 | Awal median = (waktu P1, harga tengah P1–P2), lewat titik tengah P2–P3 |
| Modified Schiff | 3 | Awal median = titik tengah P1–P2, lewat titik tengah P2–P3 |
| Inside pitchfork | 3 | Median mulai di titik tengah P2–P3, sejajar garis (titik tengah P1–P2) → P3 |
| Fib time zone | 2 | Garis vertikal di `t1 + n·(t2−t1)`, n = 0 1 2 3 5 8 13 21 34 55 89. Level 0 abu-abu, sisanya `#2962FF`, label di bawah |
| XABCD | 5 | Label rasio: AB/XA, BC/AB, CD/BC, AD/XA. Dua segitiga terisi, `#2962FF` |
| ABCD | 4 | Label rasio: BC/AB, CD/BC. Tanpa isi, `#089981` |

**Pitchfork, level:** 0,5 (`#089981`) dan 1 (`#2962FF`) aktif. Level 0,25 0,382 0,618 0,75 1,5 1,75 2 ada tapi mati.
Level 1 melewati P2 dan P3. Median `#F23645`, garis 2px, isi transparansi 80, `extendLines` mati.

**Anchored VWAP:** 1 klik. Jangkar hanya memakai waktu; handle menempel ke garis VWAP, bukan ke harga yang diklik.
Sumber hlc3. Mode band "Standard Deviation": ±1 aktif, ±2 dan ±3 mati. VWAP `#1e88e5`, band `#4caf50`, 1px.

**Trend-based fib time:** 3 klik. Garis di `t3 + level·(t2−t1)`. Level aktif: 0 0,382 0,618 1 1,382 1,618 2 2,382 2,618 3
(0,5 mati).

**Price range:** 2 klik. Kotak, panah vertikal, label "Δharga (Δ%) tick" (contoh: `12.06 (3.60%) 1,206`).

**Info line:** 2 klik. Trend line dengan statistik selalu tampil: harga, %, pips, bar, waktu, jarak, sudut.

**Regression trend:** 2 klik. Sumber close, deviasi +2 dan −2.

Jumlah klik tool lain:

- **1:** Pin, Comment, Price label, Signpost, Flag mark.
- **2:** Trend angle, Fib speed resistance fan, Fib circles, Fib spiral, Fib speed resistance arcs, Gann box, Gann square,
  Gann square fixed, Gann fan, Cyclic lines, Time cycles, Sine line, Position forecast, Bars pattern, Fixed range volume
  profile, Date and price range, Note, Price note, Curve (3 titik tersimpan), Double curve (4 titik tersimpan).
- **3:** Flat top/bottom, Disjoint channel, Fib channel, Fib wedge, Pitchfan, Sector, Rotated rectangle, Triangle, Arc.
- **4:** Triangle pattern, Elliott correction.
- **5:** Cypher.
- **6:** Elliott impulse.
- **7:** Head and shoulders, Three drives.
- **Tanpa batas:** Ghost feed (belum selesai setelah 9 klik).

## Go to → Custom range [TV]

- Dua baris tanggal + jam, terisi dari bar pertama dan terakhir yang tampil. Kalender menandai kedua ujung; tanggal
  mendatang mati. Tombol Cancel / Go to.
- Rentang diterapkan persis (08:00–20:00 → tampak 08:00–20:00) dan **interval tidak berubah**.
- Rentang terlalu lebar untuk zoom (6 bulan di 5m): ujung **akhir** dipertahankan, awalnya terpotong.

## Compare [CL]

- Hover baris memunculkan tombol: Same % scale, New price scale, New pane. Di bawah ada "Allow extend time scale".
- Klik baris biasa (tanpa tombol): garis di pane yang sama dan sumbu harga pindah ke mode persen.
- Legend menampilkan simbol + persen; label sumbu menampilkan simbol + persen.

## Pivot Points Standard [TV] + [Docs]

Tipe: Traditional, Fibonacci, Woodie, Classic, DM, Camarilla. Yang belum ada di Luna (`p` = periode sebelumnya,
`rng = pH − pL`):

- **Woodie:** `P = (pH + pL + 2·open periode ini)/4`; `R1 = 2P − pL`; `S1 = 2P − pH`; `R2/S2 = P ± rng`;
  `R3 = pH + 2(P − pL)`; `S3 = pL − 2(pH − P)`; `R4 = R3 + rng`; `S4 = S3 − rng`.
- **DM:** X = `pH + pL + 2pC` bila pC = pO; `2pH + pL + pC` bila pC > pO; `2pL + pH + pC` bila pC < pO.
  `P = X/4`; `R1 = X/2 − pL`; `S1 = X/2 − pH`. Hanya P, R1, S1.

Sumber: <https://www.tradingview.com/support/solutions/43000521824-pivot-points-standard/>

## Volume [TV]

Volume default tampil **di pane candle** (overlay di bagian bawah), bukan pane sendiri.

## Alert pada indikator [TV, login paket Basic]

Dibuka lewat klik kanan garis indikator → "Add alert on RSI (14, close) at <nilai>…" (⌥A). RSI dan MACD, XAUUSD 5m.
Tidak ada alert yang dibuat, jadi perilaku saat alert terpicu tidak diuji.

- **Sumber:** Price + semua indikator di chart. Indikator dengan beberapa garis mendapat dropdown kedua (MACD: Histogram,
  MACD, Signal; default Histogram).
- **Operator:** Crossing, Crossing Up, Crossing Down | Show more: Greater Than, Less Than, Entering Channel, Exiting
  Channel, Inside Channel, Outside Channel, Moving Up, Moving Down, Moving Up %, Moving Down %.
- **Pembanding:** Value (angka), Price, atau indikator lain. MACD bisa dibandingkan dengan MACD sendiri; RSI tidak
  menawarkan dirinya sendiri.
- **Nilai awal:** dari RSI = nilai di posisi kursor saat klik kanan. Setelah sumber diganti ke MACD = nilai histogram saat itu.
- **Interval:** baris tambahan yang tidak ada di alert harga. Default "Same as chart", bisa dipilih interval lain.
- **Trigger:** Once only (default), Once per bar, Once per bar close, Once per minute.
- **Pesan default:** `MACD (12, 26, close, 9) Crossing −0.946 on XAUUSD, 5`.
- Lainnya sama dengan alert harga: Add condition, Expiration (default sekitar 1 bulan), Notifications.
- Bila dialog dibuka dari tombol Alert di toolbar → "Create manually", sumbernya terkunci di Price, juga saat RSI dan MACD
  ada di chart.

## Snapshot [TV]

Menu ikon kamera: Download image (⌥⌘S), Copy image (⇧⌘S), Copy link (⌥S), Open in new tab, Post image (X). Hanya isi menu
yang dibaca; hasil gambarnya tidak diuji.

## Belum terverifikasi

- Simpan/muat layout: hanya isi menu yang terbaca (Save layout ⌘S, Autosave, Share layout, Make a copy, Rename, Download
  chart data, Create new layout, Open layout).
- Menyeret handle, Shift, dan menu klik kanan pada tool baru di atas.
- Tak diuji: Polyline, Elliott triangle / double / triple combo, Anchored volume profile (tak ada di [CL]), Table, Image,
  Post, Idea, dan input Renko / Kagi / Point & figure / Line break / Range.
