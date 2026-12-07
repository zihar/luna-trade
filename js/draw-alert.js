// [alert-garis] Alert yang terikat objek gambar: levelnya mengikuti garisnya, bukan satu harga
// tetap. Rancangan & keputusannya: docs/superpowers/specs/2026-08-09-alert-dari-garis-design.md

// Tool yang bisa dijadikan alert. Dua keluarga, dan pembedaannya BUKAN kosmetik: anchor keduanya
// dibaca dengan aturan yang berbeda (lihat lineAnchorsOf).
//
// Garis MIRING dibuka di spec kedua (docs/superpowers/specs/2026-08-09-alert-garis-miring-design.md)
// sesudah basis waktunya diperbaiki: monitor kini menginterpolasi level dalam JAM DAGANG
// (session.go), bukan waktu kalender, sehingga level yang diawasi sama dengan garis yang digambar
// di sumbu indeks-bar. Sebelum itu — dan inilah sebab v1 (#180) sengaja horizontal saja — garis
// miring yang diekstrapolasi berlari 28,6% mendahului garisnya sendiri di forex, karena pasar
// kehilangan 48 dari 168 jam tiap pekan sementara wall-clock terus berjalan.
//
// Zona (rect, parallelStraightLine, priceChannelLine) menyusul di spec ketiga
// (2026-08-10-alert-zona-design.md): ia menumpang basis waktu yang sama, dan yang ditambahkannya
// cuma batas KEDUA (pOff) serta kondisi transisi keadaan (enter/exit).
// arrow = garis miring 2 titik (pangkal → ujung), geometri sama dgn trendline; TV menawarkan alert-nya.
const SLOPED_LINE=new Set(['trendline','rayLine','straightLine','arrow']);
const ALERTABLE_LINE=new Set(['horizontalStraightLine','horizontalRayLine','priceLine',...SLOPED_LINE]);

// Zona = pita antara DUA batas. Ketiganya dinormalkan ke bentuk yang sama sebelum dikirim — garis
// batas pertama + jarak harga ke batas kedua — supaya server tak perlu tahu tool apa yang membuatnya.
const ZONE_TOOL=new Set(['rect','parallelStraightLine','priceChannelLine']);

// Fib Retracement & Trend-Based Fib Extension (TV: "Add alert on Fib…"). Level Fib = garis HORIZONTAL,
// jadi tak butuh apa pun yang baru di server: operator garis (Crossing/Up/Down) mengawasi SATU level,
// operator channel (Entering/Exiting) mengawasi pita antara DUA level — bentuk zona yang sudah ada.
// Greater/Less/Inside/Outside TV sengaja tak ditawarkan, alasannya sama dgn zona (lihat COND_OPTS).
//
// Level yang dipilih disimpan sebagai NILAI level (0.618, bukan indeks baris) di objStyle.fibAlert —
// {lv} untuk garis, {up,lo} untuk channel — karena server tak menyimpan asal alert, padahal anchor
// harus dihitung ulang tiap kali Fib digeser (syncAlertAnchors). Nilai, bukan indeks: daftar level
// boleh diubah/dimatikan sesudahnya tanpa membuat alert diam-diam pindah ke level lain. Template &
// "Apply default" mempertahankan kunci ini (js/draw-templates.js).
const FIB_ALERT=new Set(['fib3','fibExtension']);
// Vertical Line (TV "Crossing vertical line"): kondisi `time` — menyala begitu waktu mencapai
// garis, tanpa melihat harga. Operatornya cuma satu & tanpa Trigger (TV: dropdown nonaktif).
const VLINE_ALERT='verticalStraightLine';
// Long/Short Position (TV "Hits entry, stop, or target level", Trigger "Once only" tetap): satu alert TV =
// TIGA baris server ber-drawId sama, satu per level (pos_entry/pos_tp/pos_sl), masing-masing garis
// horizontal biasa. Tiap level menyala sekali; begitu target/stop kena server mematikan saudaranya
// (EndPositionAlerts, store.go). Titik posisi: 0 Entry · 1 TP · 2 SL (js/draw-position-tool.js).
const POS_ALERT=new Set(['longPosition','shortPosition']);
const POS_CONDS=['pos_entry','pos_tp','pos_sl'];
const POS_LEVEL_IDX={pos_entry:0, pos_tp:1, pos_sl:2};
const POS_LEVEL_NAME={pos_entry:'entry', pos_tp:'target', pos_sl:'stop'};
const ALERTABLE=new Set([...ALERTABLE_LINE, ...ZONE_TOOL, ...FIB_ALERT, VLINE_ALERT, ...POS_ALERT]);

// Dua anchor objek sebagai {t1,p1,t2,p2} waktu wall-clock — bentuk yang dipahami server.
//
// SELALU MENAIK (t1 < t2). Garis boleh digambar kanan ke kiri, dan server memakai selisih waktu
// dagang antar anchor sebagai penyebut. Menormalkan di sini menutup jalur create maupun
// syncAlertAnchors sekaligus, jadi satu bentuk geometris punya satu representasi — kalau tidak,
// pembandingan "anchor berubah?" di syncAlertAnchors bisa melihat perubahan yang tak pernah terjadi.
//
// Garis MIRING: kedua titik dibaca sungguhan. Kalau titik kedua hilang atau waktunya kembar,
// objeknya DITOLAK — sengaja tidak jatuh ke fallback t1+1 milik tool 1-klik, sebab untuk garis
// miring fallback itu akan mengarang kemiringan yang praktis tak hingga.
//
// Garis HORIZONTAL: HARGA diambil dari points[0] untuk KEDUA anchor, bukan dibaca dari titik kedua,
// jadi `p1===p2` benar SECARA KONSTRUKSI. `horizontalRayLine` punya dua titik dan nilai titik
// keduanya tak selalu ikut tersinkron (muatan lama terutama) — "garis horizontal" yang anchornya
// berselisih adalah alert MIRING berkostum horizontal, dan sekarang levelnya betul-betul berjalan.
// WAKTU: `horizontalStraightLine` & `priceLine` cuma punya 1 TITIK (TOOL_SPEC: clicks:1), jadi t2
// dibuat t1+1. Interval itu sendiri tak bermakna — p1===p2 membuat level(t) konstan untuk interval
// APA PUN; yang penting hanya t1!==t2 karena server menolak "garis vertikal". Titik kedua yang
// waktunya hilang/kembar jatuh ke fallback yang sama, bukan ditolak: menolaknya cuma akan membuat
// ray horizontal yang sah gagal jadi alert padahal levelnya jelas dan konstan.
function lineAnchorsOf(overlayId){
  const o=chart.getOverlayById(overlayId); if(!o||!o.points||!o.points.length) return null;
  const a=o.points[0];
  const t1=tsOf(a); if(t1==null||a.value==null) return null;
  if(SLOPED_LINE.has(o.name)){
    const b=o.points[1]; if(!b||b.value==null) return null;
    const t2=tsOf(b); if(t2==null||t2===t1) return null;
    return t1<t2 ? {t1, p1:a.value, t2, p2:b.value} : {t1:t2, p1:b.value, t2:t1, p2:a.value};
  }
  let t2=t1+1;
  if(o.points.length>1){ const tb=tsOf(o.points[1]); if(tb!=null && tb!==t1) t2=tb; }
  return (t1<t2) ? {t1, p1:a.value, t2, p2:a.value} : {t1:t2, p1:a.value, t2:t1, p2:a.value};
}

// Anchor zona: garis batas pertama + `pOff` (jarak HARGA ke batas kedua, boleh negatif).
//
// Offset dihitung dalam INDEKS BAR lewat fidxOf(), bukan piksel dan bukan wall-clock. Sumbu-x chart
// linear terhadap indeks bar (lihat komentar fidxOf di js/util.js), jadi inilah satu-satunya basis
// yang memberi offset persis seperti yang tergambar: piksel akan ikut berubah saat chart digeser
// (titik di luar layar → nilai ekstrapolasi/NaN), sedang wall-clock adalah cacat yang baru
// diperbaiki PR #181. Karena sumbu harga Luna linear (tak ada skala log), offset harga konstan
// sepanjang zona — jadi satu angka memang cukup, dan server tak perlu tahu tool asalnya.
function zoneAnchorsOf(overlayId){
  const o=chart.getOverlayById(overlayId); if(!o||!o.points||o.points.length<2) return null;
  const P=o.points;
  if(o.name==='rect'){
    // Kotak sudah mekar jadi 8 handle (js/box-resize.js). Batas dibaca dari SEMUA titik, bukan dari
    // indeks tertentu, supaya tak ikut pecah kalau tata letak handle berubah.
    const vs=P.map(p=>p&&p.value).filter(v=>v!=null); if(vs.length<2) return null;
    const lo=Math.min(...vs), hi=Math.max(...vs); if(hi===lo) return null;
    const fs=P.map(fidxOf).filter(v=>v!=null&&isFinite(v)); if(fs.length<2) return null;
    const t1=fidxToTs(Math.min(...fs)), t2=fidxToTs(Math.max(...fs));
    if(t1==null||t2==null||t1===t2) return null;
    // Batas pertama = sisi BAWAH kotak (horizontal, p1===p2 → level konstan apa pun basis waktunya).
    return {t1, p1:lo, t2, p2:lo, pOff:hi-lo};
  }
  if(P.length<3||P[0].value==null||P[1].value==null||P[2].value==null) return null;
  const i1=fidxOf(P[0]), i2=fidxOf(P[1]), i3=fidxOf(P[2]);
  if(i1==null||i2==null||i3==null||i2===i1) return null;
  const off=P[2].value-(P[0].value+(P[1].value-P[0].value)*((i3-i1)/(i2-i1)));
  if(!isFinite(off)||off===0) return null;
  const ta=tsOf(P[0]), tb=tsOf(P[1]); if(ta==null||tb==null||ta===tb) return null;
  // Dinormalkan menaik, alasan sama dgn lineAnchorsOf.
  const naik=ta<tb;
  const t1=naik?ta:tb, p1=naik?P[0].value:P[1].value;
  const t2=naik?tb:ta, p2=naik?P[1].value:P[0].value;
  // priceChannelLine: yang digambar pengguna adalah SUMBU TENGAH — klinecharts menggambar garis
  // lewat titik ke-3 DAN cerminnya (fungsi re() di sumbernya), jadi kedua batas simetris terhadap
  // garis itu. Geser garisnya ke batas bawah lalu lipatgandakan offsetnya. Penggeseran murni di
  // sumbu HARGA, tak menyentuh waktu, jadi tak butuh jam-dagang di sini.
  if(o.name==='priceChannelLine') return {t1, p1:p1-off, t2, p2:p2-off, pOff:off*2};
  return {t1, p1, t2, p2, pOff:off};
}

// Anchor alert Fib dari pilihan level tersimpan (objStyle.fibAlert). Waktu: 1 titik + t1+1, sama dgn
// garis horizontal 1-klik — level konstan, interval tak bermakna selain t1!==t2.
function fibAnchorsOf(overlayId){
  const o=chart.getOverlayById(overlayId); if(!o||!o.points||!o.points.length) return null;
  const sel=(objStyle[overlayId]||{}).fibAlert; if(!sel||typeof sel!=='object') return null;
  const t1=tsOf(o.points[0]); if(t1==null) return null;
  if(sel.lv!=null){ const p=fibPriceAt(o, +sel.lv); if(p==null||!isFinite(p)) return null;
    return {t1, p1:p, t2:t1+1, p2:p}; }
  const a=fibPriceAt(o, +sel.up), b=fibPriceAt(o, +sel.lo);
  if(a==null||b==null||!isFinite(a)||!isFinite(b)||a===b) return null;
  const lo=Math.min(a,b), hi=Math.max(a,b);
  return {t1, p1:lo, t2:t1+1, p2:lo, pOff:hi-lo};
}

// Anchor Vertical Line: waktu garis di T1, T2=T1+1 & P1=P2 — trik garis horizontal 1-klik, supaya
// semua validasi garis di server (tolak T1===T2, span dagang) tetap berlaku tanpa pengecualian.
// Harga tak dipakai monitor utk kondisi `time`; diisi harga titiknya sekadar informatif.
function vlineAnchorsOf(overlayId){
  const o=chart.getOverlayById(overlayId); if(!o||!o.points||!o.points.length) return null;
  const t=snapTimeOf(overlayId, 0, o.points[0]); if(t==null||!isFinite(t)) return null;   // menit asli, bukan waktu-buka candle TF kasar
  const p=o.points[0].value!=null ? o.points[0].value : 0;
  return {t1:t, p1:p, t2:t+1, p2:p};
}

// Anchor satu level posisi: garis horizontal di harga level itu, waktu = Entry-kiri, t2=t1+1.
function posAnchorsOf(overlayId, cond){
  const o=chart.getOverlayById(overlayId); if(!o||!o.points||o.points.length<6) return null;
  const k=POS_LEVEL_IDX[cond]; if(k==null) return null;
  const t1=snapTimeOf(overlayId, 0, o.points[0]), v=o.points[k]&&o.points[k].value;   // waktu asli entry
  if(t1==null||v==null||!isFinite(v)) return null;
  return {t1, p1:v, t2:t1+1, p2:v};
}

// Satu pintu untuk kedua keluarga — dipakai createLineAlert & syncAlertAnchors, supaya zona ikut
// mengikuti objeknya (geser, undo, hapus) tanpa satu pun jalur baru.
function anchorsOf(overlayId, cond){
  const o=chart.getOverlayById(overlayId); if(!o) return null;
  const an=POS_ALERT.has(o.name) ? posAnchorsOf(overlayId, cond)
    : o.name===VLINE_ALERT ? vlineAnchorsOf(overlayId)
    : FIB_ALERT.has(o.name) ? fibAnchorsOf(overlayId)
    : ZONE_TOOL.has(o.name) ? zoneAnchorsOf(overlayId) : lineAnchorsOf(overlayId);
  if(an && an.pOff==null) an.pOff=0;
  return an;
}

// Label kondisi alert — SATU tempat. Sebelumnya ditulis ulang tiga kali di dua berkas (di sini,
// alertTitle & alertPoll di js/forming-candle.js) dan sudah sempat berbeda isinya.
const COND_LABEL={cross:'Crossing', up:'Crossing up', down:'Crossing down',
  enter:'Entering zone', exit:'Exiting zone', time:'Crossing',
  pos_entry:'Hits entry', pos_tp:'Hits target', pos_sl:'Hits stop'};

// Pemicu alert ala TradingView (aturan server: alert_trigger.go). Alert gambar & indikator memakai
// empat pilihan ini; alert harga hanya Only once / Every time (#amTrig, index.html).
const ALERT_TRIGS=[['once','Once only'],['bar','Once per bar'],['bar_close','Once per bar close'],['minute','Once per minute']];
const ALERT_TRIG_LABEL=Object.assign({every:'Every time'}, Object.fromEntries(ALERT_TRIGS));
const ALERT_TRIG_OPTIONS=ALERT_TRIGS.map(([v,l])=>`<option value="${v}">${l}</option>`).join('');
const ALERT_TRIG_ROW=`<label class="da-row"><span>Trigger</span><select class="da-trig">${ALERT_TRIG_OPTIONS}</select></label>`;
function alertRepeats(a){ return !!a.trig && a.trig!=='once'; }
// "Once per bar, M15"; '' untuk alert sekali. TF alert indikator sudah ada di judulnya.
function alertTrigText(a){
  if(!alertRepeats(a)) return '';
  const perBar=a.trig==='bar'||a.trig==='bar_close';
  return ALERT_TRIG_LABEL[a.trig]+(perBar && !a.ind ? `, ${a.gran}` : '');
}
const POS_COND_TEXT='Hits entry, stop, or target level';

// Kondisi yang ditawarkan per keluarga objek. Zona memakai TRANSISI keadaan (masuk/keluar pita),
// bukan persilangan satu level — dan namanya mengikuti TradingView. TV juga punya Inside/Outside;
// keduanya menilai keadaan, bukan transisi, dan belum didukung server: dengan pemicu sekali,
// "Outside" menyala beberapa detik sesudah dibuat karena harga hampir selalu di luar zona.
const COND_OPTS={line:['cross','up','down'], zone:['enter','exit'], fib:['cross','up','down','enter','exit']};
// Fib memakai istilah TV "channel" utk pita antar level; kode kondisinya tetap enter/exit.
const FIB_COND_LABEL=Object.assign({}, COND_LABEL, {enter:'Entering channel', exit:'Exiting channel'});

// Pilihan level dropdown alert Fib: hanya level AKTIF, urut harga menurun (TV). Label TV:
// Retracement "50.000% (3,605.000)", Extension "0.5 (3,600.000)".
function fibAlertLevelOpts(o){
  return fibLevelsOf(o).filter(l=>l.on!==false).map(l=>({lv:l.value, price:fibPriceAt(o, l.value)}))
    .filter(r=>r.price!=null&&isFinite(r.price)).sort((a,b)=>b.price-a.price)
    .map(r=>Object.assign(r, {label:(isFibExt(o) ? String(+r.lv.toFixed(4)) : (r.lv*100).toFixed(3)+'%')+' ('+fmtPx(r.price)+')'}));
}
// Default TV: Retracement & Extension 0.5; channel atas 0.5, bawah 0.618. Bila level itu tak aktif →
// opsi pertama (atas) / berikutnya (bawah).
function fibAlertDefault(opts, want, fallbackIdx){
  const hit=opts.find(r=>Math.abs(r.lv-want)<1e-9);
  return hit ? hit.lv : (opts[Math.min(fallbackIdx, opts.length-1)]||{}).lv;
}
function fibLvSelect(cls, opts, cur){
  return `<select class="${cls}">`+opts.map(r=>`<option value="${r.lv}"${Math.abs(r.lv-cur)<1e-9?' selected':''}>${r.label}</option>`).join('')+`</select>`;
}
function fibAlertPaneHTML(o){
  const opts=fibAlertLevelOpts(o);
  const conds=COND_OPTS.fib.map(c=>`<option value="${c}">${FIB_COND_LABEL[c]}</option>`).join('');
  return `<div class="dm-pane" data-pane="alert">`
    +`<label class="da-row"><span>Condition</span><select class="da-cond">${conds}</select></label>`
    +`<label class="da-row da-fib-line"><span>Level</span>${fibLvSelect('da-lv', opts, fibAlertDefault(opts, 0.5, 0))}</label>`
    +`<label class="da-row da-fib-ch" hidden><span>Upper bound</span>${fibLvSelect('da-up', opts, fibAlertDefault(opts, 0.5, 0))}</label>`
    +`<label class="da-row da-fib-ch" hidden><span>Lower bound</span>${fibLvSelect('da-lo', opts, fibAlertDefault(opts, 0.618, 1))}</label>`
    +ALERT_TRIG_ROW
    +`<button class="da-create" type="button">Create alert</button></div>`;
}

// Label asal alert untuk daftar alert. Diambil dari objek yang HIDUP di chart lewat `did`, bukan
// dari field yang dititipkan saat alert dibuat: alertPoll() menulis ulang `alerts` tiap ~2 detik
// dari respons server, dan server TAK menyimpan tipe objeknya — apa pun yang cuma dititipkan lokal
// akan lenyap dalam 2 detik dan selalu hilang sesudah reload. OBJ_TITLE (js/draw-style-modal.js)
// dipakai ulang supaya judul di daftar alert & di header modal objek tak bisa berselisih.
// Alert yang objeknya tak ada di chart ini (mis. milik instrumen lain) jatuh ke 'Drawing'.
function drawAlertLabel(did){
  if(!did) return 'Drawing';
  const oid=drawIds.find(id=>objDid[id]===did);
  if(oid==null) return 'Drawing';
  try{ const o=chart.getOverlayById(oid); if(o&&OBJ_TITLE[o.name]) return OBJ_TITLE[o.name]; }catch(_){}
  return 'Drawing';
}

// Ekor pesan alert posisi ala TV: "Qty: <n>. PnL: <p&l di level itu>". Dihitung saat alert memicu dari
// objeknya (anchor alert selalu disinkron ke objek, jadi levelnya sama). Objek tak ada di chart (simbol
// lain dimuat / sudah dihapus) → '' — pesan tetap utuh tanpa ekor, lebih baik daripada angka tebakan.
function posAlertTail(did, cond){
  const oid=did ? drawIds.find(id=>objDid[id]===did) : null;
  if(oid==null || POS_LEVEL_IDX[cond]==null) return '';
  let o=null; try{ o=chart.getOverlayById(oid); }catch(_){}
  if(!o || !POS_ALERT.has(o.name)) return '';
  const c=posCalc(o); if(!c || !(c.qtyLots>0)) return '';
  const s=posSettings(o), pnl=cond==='pos_tp' ? c.pnlTp : cond==='pos_sl' ? c.pnlSl : 0;
  return `. Qty: ${c.qtyLots.toFixed(s.qtyPrec)} ${s.lot===1?'units':'lot'}. PnL: ${pnl ? posUsd(pnl) : '$0.00'}`;
}

// Alert milik objek ini (dari daftar alert yang sudah disinkron alertPoll).
function alertForDid(did){ return did ? alerts.find(a=>a.drawId===did) : null; }

// Isi tab Alert. Teks UI bahasa Inggris.
function alertPaneHTML(o){
  const did=objDid[o.id], ex=alertForDid(did);
  if(ex) return `<div class="dm-pane" data-pane="alert"><div class="da-has">Alert active — ${POS_ALERT.has(o.name)?POS_COND_TEXT:(FIB_ALERT.has(o.name)?FIB_COND_LABEL:COND_LABEL)[ex.cond]||'Crossing'}${alertRepeats(ex)?' · '+alertTrigText(ex):''}</div>`
    +`<button class="da-del" type="button">Delete alert</button></div>`;
  if(FIB_ALERT.has(o.name)) return fibAlertPaneHTML(o);
  // TV: kondisi & trigger tetap (dropdown nonaktif), tiap level memicu sekali.
  if(POS_ALERT.has(o.name)) return `<div class="dm-pane" data-pane="alert">`
    +`<label class="da-row"><span>Condition</span><select class="da-cond" disabled><option value="pos">${POS_COND_TEXT}</option></select></label>`
    +`<label class="da-row"><span>Operand</span><span class="da-operand">${o.name==='longPosition'?'Long':'Short'} position</span></label>`
    +`<label class="da-row" title="Each level triggers the alert once. The alert stops after the stop or target level is hit."><span>Trigger</span><select class="da-trig" disabled><option>Once only</option></select></label>`
    +`<button class="da-create" type="button">Create alert</button></div>`;
  if(o.name===VLINE_ALERT) return `<div class="dm-pane" data-pane="alert">`
    +`<label class="da-row"><span>Condition</span><select class="da-cond" disabled><option value="time">${COND_LABEL.time}</option></select></label>`
    +`<label class="da-row"><span>Operand</span><span class="da-operand">Vertical line</span></label>`
    +`<button class="da-create" type="button">Create alert</button></div>`;
  const opts=COND_OPTS[ZONE_TOOL.has(o.name)?'zone':'line']
    .map(c=>`<option value="${c}">${COND_LABEL[c]}</option>`).join('');
  return `<div class="dm-pane" data-pane="alert">`
    +`<label class="da-row"><span>Condition</span><select class="da-cond">${opts}</select></label>`
    +ALERT_TRIG_ROW
    +`<button class="da-create" type="button">Create alert</button></div>`;
}

// Re-render pane DI TEMPAT (bukan reopen modal): tanpa ini, pane yg masih terbuka sesudah Create
// terus menampilkan form Create — klik kedua mengirim POST /api/alerts KEDUA utk drawId yg sama.
// outerHTML diganti dgn markup terbaru (alertPaneHTML membaca ulang `alerts`), lalu di-wire ulang
// karena tombolnya adalah node DOM baru.
//
// Gerbang di baris pertama: `panel` adalah SATU node modal yang dipakai ulang untuk objek apa pun,
// sedangkan `o` ditangkap saat klik Create — dan jalur create bisa makan beberapa detik (flush
// gambar + POST). Tutup modal, buka setelan garis LAIN di jendela itu, lalu refresh yang tertunda
// mendarat: pane objek BARU ditimpa keadaan objek LAMA, dan tombol Delete-nya terikat ke objek lama
// — "hapus alert garis ini" menghapus alert garis lain. Jadi: batalkan kalau modal sudah tak
// menampilkan objek yang refresh ini dibuat untuknya.
function refreshAlertPane(panel, o){
  if(!drawModal.classList.contains('show') || !dmTarget || !o || dmTarget.id!==o.id) return;
  const cur=panel.querySelector('.dm-pane[data-pane="alert"]'); if(!cur) return;
  const hidden=cur.hidden, minH=cur.style.minHeight;
  cur.outerHTML=alertPaneHTML(o);
  const next=panel.querySelector('.dm-pane[data-pane="alert"]');
  if(next){ next.hidden=hidden; next.style.minHeight=minH; }
  wireAlertPane(panel, o);
}

function wireAlertPane(panel, o){
  const pane=panel.querySelector('.dm-pane[data-pane="alert"]'); if(!pane) return;
  const btn=pane.querySelector('.da-create');
  const fib=FIB_ALERT.has(o.name), condSel=pane.querySelector('.da-cond'), trigSel=pane.querySelector('.da-trig');
  // Fib: baris Level utk operator garis, Upper/Lower bound utk operator channel (TV).
  const isCh=()=>condSel&&(condSel.value==='enter'||condSel.value==='exit');
  const syncRows=()=>{ pane.querySelectorAll('.da-fib-line').forEach(r=>{ r.hidden=isCh(); });
    pane.querySelectorAll('.da-fib-ch').forEach(r=>{ r.hidden=!isCh(); }); };
  if(fib&&condSel){ condSel.onchange=syncRows; syncRows(); }
  if(btn && POS_ALERT.has(o.name)){ btn.onclick=async ()=>{ if(await createPositionAlert(o.id)) refreshAlertPane(panel, o); }; }
  else if(btn) btn.onclick=async ()=>{
    if(fib){
      const v=(c)=>{ const el=pane.querySelector(c); return el&&el.value!=='' ? +el.value : null; };
      const sel=isCh() ? {up:v('.da-up'), lo:v('.da-lo')} : {lv:v('.da-lv')};
      if(isCh() && sel.up===sel.lo){ toast('Upper and lower bound must be different levels','warn'); return; }
      if(Object.values(sel).some(x=>x==null||!isFinite(x))){ toast('This drawing cannot be used for an alert','warn'); return; }
      setObjStyle(o.id, {fibAlert:sel});
    }
    const a=await createLineAlert(o.id, (condSel&&condSel.value)||'cross', trigSel?trigSel.value:'once'); if(a) refreshAlertPane(panel, o); };
  const del=pane.querySelector('.da-del');
  if(del) del.onclick=async ()=>{ await deleteAlertsForDid(objDid[o.id]); refreshAlertPane(panel, o); };
}

// Batas tunggu flush gambar (fix round 2): fetch() di codebase ini TAK PERNAH punya timeout, jadi
// koneksi yang STALL (server diam, beda dari GAGAL cepat — itu sudah ditangani catch di bawah)
// akan menggantung `await` selamanya kalau tak dibatasi — tombol Create diam tanpa toast, tanpa
// alert, tanpa pemulihan selain reload. 2 dtk cukup longgar utk koneksi sehat (jauh di atas RTT
// wajar) tapi cukup pendek supaya stall tak menyandera pengguna.
const ALERT_FLUSH_TIMEOUT_MS=2000;
function timeoutAfter(ms){ return new Promise(res=>setTimeout(res, ms)); }

// Membuat alert SELALU menyimpan gambar dulu & MENUNGGU dorongannya sampai server, TAPI PALING
// LAMA `ALERT_FLUSH_TIMEOUT_MS`: did-nya idealnya sudah ada di server sebelum ada baris alert yang
// menunjuknya. saveDraws() sendiri cuma MENJADWALKAN dorongan (debounce jaringan 1,5dtk,
// js/draw-sync.js) — tanpa menunggu, POST alert di bawah bisa tiba duluan, dan kalau tab tertutup
// di jendela itu alert-nya menunjuk gambar yang tak pernah tersimpan. flushPendingPushFor mem-flush
// ANTREAN ITU JUGA (bukan sekadar menjadwalkannya lagi) & mengembalikan promise fetch-nya, yang
// di-race melawan timer di sini — bukan ditunggu telanjang, sebab fetch tanpa timeout + koneksi
// yang stall (bukan menolak) akan menggantung selamanya kalau tak dibatasi. Kegagalan jaringan
// ATAU timer yang menang keduanya tetap lanjut membuat alert (drawId sudah pasti diminta lewat
// didOf) drpd memblokir pengguna — jaring pengamannya (unload/visibilitychange) sudah ada di
// draw-sync.js.
async function createLineAlert(overlayId, cond, trig='once'){
  const an=anchorsOf(overlayId, cond); if(!an){ toast('This drawing cannot be used for an alert','warn'); return null; }
  // Vertical Line yang sudah lewat akan langsung menyala — tak ada yang ditunggu (server juga menolak).
  if(cond==='time' && an.t1<=Date.now()){ toast('This vertical line is in the past','warn'); return null; }
  const did=didOf(overlayId), gran=currentTF;   // TF saat Create diklik; dipakai server hanya utk pemicu per bar
  askAlertNotifPerm();
  try{ saveDraws(); await Promise.race([flushPendingPushFor(inst), timeoutAfter(ALERT_FLUSH_TIMEOUT_MS)]); }catch(_){}
  try{
    const r=await fetch('/api/alerts',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(Object.assign({instrument:inst, cond, drawId:did, trig, gran}, an))});
    if(!r.ok){ toast('Could not create alert','error'); return null; }
    const a=await r.json();
    alerts.push({id:a.id, sym:a.instrument, price:a.price, triggeredAt:null, oid:null,
      cond:a.cond, drawId:a.drawId, t1:a.t1, p1:a.p1, t2:a.t2, p2:a.p2, pOff:a.pOff||0, trig:a.trig, gran:a.gran||''});
    track('alert',{inst, cond, from:'drawing'});
    renderAlertList(); return a;
  // Kegagalan jaringan (fetch menolak) dulu balik diam-diam padahal cabang !r.ok bertoast:
  // tombol utama tampak tak melakukan apa-apa. Satu pesan yang sama untuk kedua kegagalan.
  }catch(e){ toast('Could not create alert','error'); return null; }
}

// Alert posisi = tiga baris (entry, target, stop). Gagal di tengah → buang yang sudah terbuat, supaya
// tak tersisa alert posisi setengah jadi yang diam-diam tak mengawasi salah satu levelnya.
async function createPositionAlert(overlayId){
  if(!POS_CONDS.every(c=>anchorsOf(overlayId, c))){ toast('This drawing cannot be used for an alert','warn'); return false; }
  for(const c of POS_CONDS){
    if(!await createLineAlert(overlayId, c)){ await deleteAlertsForDid(objDid[overlayId]); return false; }
  }
  return true;
}

// Anchor alert diperbarui dari objeknya. Menumpang irama simpan gambar, BUKAN hook per-gestur:
// dengan begitu drag, kunci sudut Shift, dan magnet ikut benar tanpa masing-masing perlu diingat.
// Undo/redo TIDAK lewat saveDraws() (applyDrawsSnapshot memanggil lapisan sync langsung), jadi ia
// memanggil fungsi ini sendiri — lihat js/draw-undo.js. Tanpa itu, undo mengembalikan garisnya tapi
// alertnya tetap mengawasi posisi yang barusan di-undo.
async function syncAlertAnchors(){
  const byDid={}; drawIds.forEach(id=>{ const d=objDid[id]; if(d) byDid[d]=id; });
  for(const a of alerts.slice()){
    if(!a.drawId || a.sym!==inst) continue;
    const oid=byDid[a.drawId]; if(!oid) continue;          // objeknya tak ada di layar → urusan penyapuan
    const an=anchorsOf(oid, a.cond); if(!an) continue;
    if(a.t1===an.t1 && a.p1===an.p1 && a.t2===an.t2 && a.p2===an.p2 && (a.pOff||0)===an.pOff) continue;   // tak berubah → jangan kirim
                                             // pOff WAJIB ikut dibandingkan: menyeret SISI zona tak mengubah
                                             // keempat anchor lain, jadi tanpa ia zona yang dilebarkan tak pernah tersinkron.
    Object.assign(a, an);
    try{ await fetch('/api/alerts/anchors',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(Object.assign({id:a.id}, an))}); }catch(_){}
  }
}

// Objek gambarnya sudah tak ada → alertnya ikut dibuang. Jaring untuk penghapusan yang terjadi di
// tempat lain (perangkat lain, atau saat tab ini tertutup); penghapusan di sesi ini ditangani
// seketika oleh onRemoved.
//
// Proteksi thd chart yang kosong sesaat saat memuat BUKAN datang dari cek suppressDrawSave di bawah:
// di satu-satunya pemanggilnya (loadInit, js/load-chart.js), flag itu sudah direset ke false di
// `finally` TEPAT SEBELUM sweep ini dipanggil, jadi baris itu tak pernah bisa true di sini. Baris itu
// dibiarkan sbg defense-in-depth kalau kelak ada pemanggil lain — jangan andalkan ia utk proteksi.
//
// Proteksi sungguhan ada DUA:
//  (1) URUTAN — sweep baru dipanggil SESUDAH restoreDraws() selesai (drawIds sudah terisi ulang),
//      ditambah onRemoved yang menolak menghapus alert selama churn programatik (js/draw-tools.js);
//  (2) `drawVer[target]==null` → keadaan server TAK DIKETAHUI, jangan menyapu. "Pemuatan selesai"
//      tidak sama dengan "pemuatan OTORITATIF": kalau GET /api/drawings gagal, loadDrawsFor() jatuh
//      ke cermin localStorage — yang KOSONG di browser baru, jendela private, atau sesudah data situs
//      dibersihkan. drawIds lalu kosong, sweep menyimpulkan SEMUA alert kehilangan objeknya, dan
//      menghapusnya di server tanpa bisa dikembalikan. Predikat null ini persis yang sudah dipakai
//      jalur dorong untuk MENOLAK mendorong (js/draw-sync.js) — jadi ini konsisten dgn kontrak sync,
//      bukan konsep baru: kalau kita tak boleh MENULIS gambar saat versi tak diketahui, kita jelas
//      tak boleh MENGHAPUS alert atas dasar keadaan gambar yang sama-sama tak diketahui itu.
async function sweepAlertsForMissingDrawings(){
  if(suppressDrawSave) return;
  const target=inst;   // instrumen & daftar did di bawah HARUS sepasang: loop ini `await`, dan inst
                        // bisa berganti SINKRON di tengah jalan (user ganti instrumen via loadInit).
                        // Snapshot `ada` yang terpisah dari instrumen yang dibandingkannya adalah
                        // race: alert instrumen BARU bisa lolos filter sym (krn dibandingkan ke inst
                        // yg sudah berganti) tapi diperiksa thd daftar did instrumen LAMA lalu
                        // terhapus — alert yg sedang dilihat pengguna lenyap. Ikat keduanya ke `target`
                        // supaya salah-pasang itu MUSTAHIL secara struktural, bukan sekadar dipersempit.
  if(drawVer[target]==null) return;   // keadaan server tak diketahui → lihat (2) di komentar atas
  const ada=new Set(drawIds.map(id=>objDid[id]).filter(Boolean));
  for(const a of alerts.slice()){
    if(inst!==target) return;   // instrumen sudah berganti sejak sweep ini mulai → hentikan di sini,
                                 // jangan periksa alert instrumen baru thd data instrumen lama
    if(!a.drawId || a.sym!==target) continue;
    if(!ada.has(a.drawId)) await deleteAlertsForDid(a.drawId);
  }
}

async function deleteAlertsForDid(did){
  if(!did) return;
  try{ await fetch('/api/alerts/by-drawing/delete',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({instrument:inst, drawId:did})}); }catch(_){}
  alerts=alerts.filter(a=>a.drawId!==did);
  renderAlertList();
}
