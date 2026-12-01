# Riset indikator TradingView vs Luna (2026-12-01)

Tujuan: indikator yang paling sering dipakai di TradingView (TV) tersedia di Luna dan **nilainya
sama** dengan TV (rumus, default, tampilan). Luna meniru TV; bila ambigu → ikut TV.

## Kondisi Luna saat ini

`js/indicators.js` memakai indikator **bawaan KLineCharts 9.8.10**. Bawaan KLineCharts mengikuti
konvensi charting Tiongkok, bukan TV — sehingga angka beda walau nama sama:

| Luna (bawaan KLC) | Perilaku KLC | Perilaku TV | Status |
|---|---|---|---|
| MA `[5,10,30,60]` | SMA, 4 garis | "Moving Average Simple": 1 garis, length **9**, source close | rumus sama; default beda |
| EMA `[6,12,20]` | EMA seed SMA | "Moving Average Exponential": length **9** | rumus sama; default beda |
| BOLL `20,2` | SMA ± k·σ populasi | Basis SMA 20, StdDev 2 (σ populasi), **fill** antar band | rumus sama; TV ada fill |
| VOL `[5,10,20]` | batang + 3 MA | "Volume": batang warna naik/turun candle, MA opsional (mati) | tampilan beda |
| MACD `12,26,9` | DIF/DEA, histogram **= 2×(DIF−DEA)** | MACD/Signal, histogram **= MACD−Signal**, 4 warna (naik/turun × menguat/melemah) | **angka histogram salah** |
| RSI `[6,12,24]` | **Cutler** (rata-rata sederhana gain/loss), 3 garis | **Wilder (RMA)**, length **14**, garis 70/50/30 + fill, "RSI-based MA" SMA 14 | **angka salah** |

## Indikator TV terpopuler yang belum ada di Luna

Urutan kira-kira menurut pemakaian di TV (built-in "Technicals"):

| Indikator | Default TV | Rumus kunci | Pane |
|---|---|---|---|
| VWAP | anchor **Session**, source hlc3, band off | Σ(hlc3·vol)/Σvol, reset tiap sesi (FX: 17:00 NY) | overlay |
| Stochastic | %K 14, smoothing 1, %D 3; band 80/20 | %K = SMA(100·(C−LL)/(HH−LL), s), %D = SMA(%K, 3) | sub |
| ATR | length 14, smoothing **RMA** | RMA(TrueRange, 14) | sub |
| Supertrend | ATR 10, factor 3 | band hl2 ± f·ATR (RMA), flip saat close tembus | overlay |
| Ichimoku | 9 / 26 / 52, displacement 26 | Tenkan, Kijun, Senkou A/B digeser +25 bar, Chikou −25, cloud fill | overlay |
| Parabolic SAR | 0.02 / 0.02 / 0.2 | Wilder SAR, titik | overlay (KLC punya, rumus sama) |
| DMI / ADX | DI 14, ADX smoothing 14 | RMA (Wilder) atas +DM/−DM/TR | sub (KLC punya, tapi SMA/MA — beda) |
| CCI | 20, source hlc3; band +100/−100 | (tp−SMA)/(0.015·MeanDev) | sub (KLC punya, rumus sama) |
| Williams %R | 14; band −20/−80 | −100·(HH−C)/(HH−LL) | sub (KLC: 3 garis, tanda positif) |
| OBV | — | kumulatif ±volume | sub |
| Stoch RSI | 3,3,14,14 | Stochastic atas RSI | sub |
| Donchian / Keltner / Pivot / MFI | — | — | belakangan |

Catatan sumber volume: OANDA FX hanya punya *tick volume*; TV pada FX juga memakai tick volume
dari feed-nya. VWAP/OBV/MFI tetap "benar" relatif terhadap volume yang ada.

## Pendekatan

- Modul baru `js/ind-tv.js`: helper matematika TV (`sma`, `ema`, `rma`, `stdev`, `highest`,
  `lowest`, `trueRange`) + `registerIndicator` versi TV. Untuk RSI/MACD, **daftarkan ulang
  dengan nama yang sama** (menimpa bawaan KLC) supaya legend/persist tetap jalan.
- Parameter tersimpan lama (mis. RSI `[6,12,24]`) tak cocok skema baru → `IND_DEFS` dapat
  `ver`; entri tersimpan dengan ver lain dibuang ke default (migrasi diam).
- Band horizontal (70/30, 80/20, ±100) digambar via figure konstan (ikut autoscale, seperti
  `hline` TV) + fill di `draw`, dan tak ditampilkan di legend.

## Backlog (satu baris = satu PR, urut prioritas)

1. **RSI → TV**: Wilder 14, satu garis + RSI-based MA, band 70/50/30 + fill. Fondasi `ind-tv.js`.
2. **MACD → TV**: histogram = MACD−Signal, 4 warna, label MACD/Signal/Histogram.
3. **VWAP** (anchor Session, hlc3; band opsional ×1/×2/×3).
4. **Stochastic** (14,1,3; band 80/20 + fill).
5. **ATR** (14, RMA).
6. **Supertrend** (10, 3; hijau/merah + fill tipis ke hl2).
7. **Ichimoku** (9/26/52/26 + cloud).
8. **Paket oscillator TV**: Parabolic SAR, CCI (band ±100), Williams %R (14, band), OBV, DMI/ADX
   (Wilder) — ekspos/ganti bawaan KLC.
9. **MA/EMA/BOLL/VOL default & tampilan TV**: MA/EMA default 9, fill BOLL, VOL warna naik/turun.
