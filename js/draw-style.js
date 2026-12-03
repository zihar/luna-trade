// ===== style per-objek gambar (ala TradingView): id → {color,size,style} =====
const DRAW_DEFAULT = {
  trendline:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'top'},
  rect:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'middle',fillColor:'#4a71ff',fillAlpha:10},
  fib3:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'top'},
  dateRange:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'top',fillColor:'#4a71ff',fillAlpha:20},
  text:{color:'',size:13,style:'solid',textAlign:'left',textValign:'top'},
  horizontalStraightLine:{color:'#4a71ff',size:1,style:'dotted',textAlign:'right',textValign:'top'},  // default dotted, warna bisa diganti
  verticalStraightLine:{color:'#4a71ff',size:1,style:'dotted',textAlign:'right',textValign:'bottom'},   // bawah: atas pane ditempati legenda OHLC
  crossLine:{color:'#4a71ff',size:1,style:'solid'},   // TV: solid, tanpa teks
  // Long/Short Position: warna & transparansi zona Profit (tgt) & Stop terpisah, per objek.
  // + tab Style ala TV: Lines (garis Entry), Text (warna/ukuran pill), Compact stats, Always show stats, Price labels.
  longPosition:{tgtColor:'#089981',tgtAlpha:12,stopColor:'#f23645',stopAlpha:12,
    posLineColor:'#9aa4b2',posLineWidth:1,posTextColor:'#ffffff',posFontSize:10,posCompact:false,posAlwaysStats:false,posPriceLabels:true},
  shortPosition:{tgtColor:'#089981',tgtAlpha:12,stopColor:'#f23645',stopAlpha:12,
    posLineColor:'#9aa4b2',posLineWidth:1,posTextColor:'#ffffff',posFontSize:10,posCompact:false,posAlwaysStats:false,posPriceLabels:true},
  // --- garis bawaan klinecharts yang di-ekspos ---
  straightLine:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'top'},
  rayLine:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'top'},
  horizontalRayLine:{color:'#4a71ff',size:1,style:'solid',textAlign:'right',textValign:'top'},
  priceLine:{color:'#4a71ff',size:1,style:'dashed',textAlign:'right',textValign:'top'},   // kanan: label harga bawaan ada di kiri-atas
  parallelStraightLine:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'top',fillColor:'#4a71ff',fillAlpha:0},
  priceChannelLine:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'top',fillColor:'#4a71ff',fillAlpha:0},
  // channel: fillAlpha 0 = tampilan lama (tanpa isi); memilih warna Background menaikkannya (wireFill)
  fibonacciLine:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'top'},
  fibExtension:{color:'#4a71ff',size:1,style:'solid',fibTrend:true},
  fibTimeZone:{color:'#2962ff',size:1,style:'solid'},   // garis n≥1 (TV #2962FF); level 0 abu-abu: js/draw-fib-timezone.js
  pitchfork:{color:'#f23645',size:2,style:'solid'}, schiffPitchfork:{color:'#f23645',size:2,style:'solid'},
  modifiedSchiffPitchfork:{color:'#f23645',size:2,style:'solid'}, insidePitchfork:{color:'#f23645',size:2,style:'solid'},   // color = median (TV #F23645, 2px); level: js/draw-pitchfork.js   // trend A→B→C inti alatnya → default tampil
  anchoredVwap:{color:'#1e88e5',size:1,style:'solid'},
  xabcd:{color:'#2962ff',size:2,style:'solid',fillColor:'#2962ff',fillAlpha:20},   // TV: #2962FF, dua segitiga terisi (js/draw-patterns.js)
  abcd:{color:'#089981',size:2,style:'solid'},                                     // TV: #089981, tanpa isi   // garis VWAP (TV #1e88e5, 1px); band: js/draw-avwap.js
  // --- shape custom baru ---
  circle:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'middle',fillColor:'#4a71ff',fillAlpha:10},
  ellipse:{color:'#4a71ff',size:1,style:'solid',textAlign:'center',textValign:'middle',fillColor:'#4a71ff',fillAlpha:10},
  arrow:{color:'#4a71ff',size:2,style:'solid',textAlign:'center',textValign:'top'},
  path:{color:'#4a71ff',size:2,style:'solid',lineStart:'normal',lineEnd:'arrow'},
  brush:{color:'#4a71ff',size:2,style:'solid'},          // goresan bebas (js/draw-brush.js)
  highlighter:{color:'#ffd600',size:14,style:'solid'},   // stabilo: tebal; opasitas tetap HIGHLIGHTER_ALPHA   // Line start/end ala TV (tab Style)
  arrowMarkUp:{color:'#089981',size:2,style:'solid'},
  arrowMarkDown:{color:'#f23645',size:2,style:'solid'},
  callout:{color:'#4a71ff',size:1,style:'solid',textAlign:'left',textValign:'top',fillColor:'#4a71ff',fillAlpha:10},
};
// garis bawaan klinecharts (horizontal/vertical) — pakai styles.line, bukan createPointFigures
const BUILTIN_LINE={horizontalStraightLine:1, verticalStraightLine:1, crossLine:1,
  straightLine:1, rayLine:1, horizontalRayLine:1, priceLine:1,
  parallelStraightLine:1, priceChannelLine:1, fibonacciLine:1};
// Tag tanggal DEFAULT klinecharts di sumbu X (polos, tanpa pill) ditekan utk SEMUA overlay.
// Objek berbasis waktu (vertical line, date range) render tag-nya sendiri via createXAxisFigures
// dgn pill seragam ala hover crosshair (lihat xDateFig) → tak butuh default figure sama sekali.
// _overrideInstance klinecharts mengabaikan flag ini & template built-in (ray/channel/fib) yg
// default-nya true tak bisa di-edit → paksa false di instance saat draw selesai / restore.
function applyXDateFlag(o){ try{ if(o) o.needDefaultXAxisFigure=false; }catch(_){}}
function klineLineStyles(st){ const ls=lsLine(st); return {
  line:Object.assign({color:st.color,size:st.size},ls),
  // tag price (Y) default klinecharts saat terpilih → pill seragam ala hover crosshair (Inter 10px bold,
  // radius 4, padding 6/3), bg ikut warna objek. Juga menata label in-pane priceLine/fibonacciLine.
  text:{color:'#fff', backgroundColor:st.color, borderColor:'rgba(0,0,0,0)',
    size:10, family:AXIS_FONT, weight:'bold', borderRadius:4,
    paddingLeft:6, paddingRight:6, paddingTop:3, paddingBottom:3}
}; }
const objStyle = {};   // overlayId -> {color,size,style}
function dstyle(o){ return Object.assign({}, DRAW_DEFAULT[o&&o.name]||{color:'#4a71ff',size:1,style:'solid'}, objStyle[o&&o.id]||{}); }
function setObjStyle(id, patch){
  objStyle[id]=Object.assign({}, objStyle[id]||{}, patch);
  try{ const o=chart.getOverlayById(id); if(!o) return;
    if(BUILTIN_LINE[o.name]) chart.overrideOverlay({id, styles:klineLineStyles(dstyle(o))});
    else chart.overrideOverlay({id, points:o.points});
  }catch(e){}
  scheduleSaveDraws();
}
// klinecharts hanya kenal 'solid'/'dashed' → 'dotted' & 'dashed' dipetakan ke dashedValue [dash,gap]
const DASHV={ dashed:[10,8], dotted:[2,7] };
function lsLine(st){ const d=DASHV[st&&st.style]; return d?{style:'dashed',dashedValue:d}:{style:'solid'}; }

