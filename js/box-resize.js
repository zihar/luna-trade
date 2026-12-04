// ===================== resize 8-titik (box) untuk rect & fib =====================
// 8 titik: 0 TL · 1 TC · 2 TR · 3 MR · 4 BR · 5 BC · 6 BL · 7 ML
// Lxa/Rxa = anchor x (objek {timestamp}|{dataIndex}) sisi kiri/kanan → kotak bisa melebar ke future.
function writeBox(pts,Lxa,Rxa,T,B){
  const mV=(T+B)/2, mxa=midAnchor(Lxa,Rxa);
  const xa=[Lxa,mxa,Rxa,Rxa,Rxa,mxa,Lxa,Lxa], vy=[T,T,T,mV,B,B,B,mV];
  for(let i=0;i<8;i++) pts[i]=Object.assign({value:vy[i]}, xa[i]);
}
// Tool berbentuk kotak: 2 titik saat digambar → mekar jadi 8 handle, dan setiap drag handle harus
// menulis ulang SISI (bukan satu titik lepas) supaya kotaknya tetap kotak. Dipakai expandBox dan
// lapis drag presisi di delHooks() — satu daftar, bukan dua yang bisa melenceng.
const BOX_TOOLS={rect:1, fib3:1};
// dipanggil saat salah satu handle di-drag → recompute jadi kotak rapi (tetap axis-aligned)
function boxPressedMove(t){
  const pts=t.points, k=t.performPointIndex, pp=t.performPoint;
  if(!pts||pts.length<8||pp==null) return;
  let Lxa=keyOf(pts[0]), Rxa=keyOf(pts[2]), T=pts[0].value, B=pts[6].value;
  if(k===0||k===6||k===7) Lxa=keyOf(pp);      // sisi kiri
  if(k===2||k===3||k===4) Rxa=keyOf(pp);      // sisi kanan
  if(k===0||k===1||k===2) T=pp.value;         // sisi atas
  if(k===4||k===5||k===6) B=pp.value;         // sisi bawah
  if(fidxOf(Lxa)>fidxOf(Rxa)){ const tmp=Lxa; Lxa=Rxa; Rxa=tmp; }   // jaga kiri<kanan saat lewat sisi seberang
  writeBox(pts,Lxa,Rxa,T,B);
  scheduleSaveDraws();
}
// Rectangle: seret handle SISI + Shift (TV, riset Ronde 4) → sumbu lain ikut berubah SIMETRIS terhadap
// pusat; posisi kursor di sumbu lain diabaikan. Besarnya: rasio lebar:tinggi (piksel) kotak saat gestur
// DIMULAI dipertahankan. base = titik saat mousedown (dragBase.pts), k = handle sisi (1 TC·3 MR·5 BC·7 ML).
// Balik false bila tak bisa dihitung → pemanggil jatuh ke boxPressedMove biasa.
function rectSideShift(pts, base, k, x, y){
  if(!base || base.length<8) return false;
  const p=[0,2,6].map(i=>anchorPx(base[i])); if(p.some(q=>!q)) return false;
  const L=Math.min(p[0].x,p[1].x), R=Math.max(p[0].x,p[1].x), T=Math.min(p[0].y,p[2].y), B=Math.max(p[0].y,p[2].y);
  const W0=R-L, H0=B-T; if(W0<1 || H0<1) return false;
  let nL=L, nR=R, nT=T, nB=B;
  if(k===3||k===7){ if(k===3) nR=x; else nL=x;
    const H=H0*Math.abs(nR-nL)/W0, cy=(T+B)/2; nT=cy-H/2; nB=cy+H/2; }
  else if(k===1||k===5){ if(k===1) nT=y; else nB=y;
    const W=W0*Math.abs(nB-nT)/H0, cx=(L+R)/2; nL=cx-W/2; nR=cx+W/2; }
  else return false;
  const la=barAnchorFromPx(Math.min(nL,nR)), ra=barAnchorFromPx(Math.max(nL,nR));
  const tv=pxToValue(Math.min(nT,nB)), bv=pxToValue(Math.max(nT,nB));
  if(!la || !ra || tv==null || bv==null) return false;
  writeBox(pts, {dataIndex:la.dataIndex}, {dataIndex:ra.dataIndex}, tv, bv);
  scheduleSaveDraws();
  return true;
}
// setelah 2 klik (2 titik) → mekarkan jadi 8 titik handle
function expandBox(o){
  if(!o || !BOX_TOOLS[o.name]) return;
  if(!o.points || o.points.length>=8) return;
  const p0=o.points[0], p1=o.points[1];
  if(!p0||!p1||p0.value==null||p1.value==null) return;
  const a0=keyOf(p0), a1=keyOf(p1), left=fidxOf(p0)<=fidxOf(p1);
  let Lxa=left?a0:a1, Rxa=left?a1:a0;
  // 2 titik di candle yg sama (drag lurus ke atas) → lebar ~0 → box jadi garis vertikal
  // & handle bertumpuk (tak bisa di-resize). Beri lebar minimum 1 bar ke kanan.
  if(Math.abs(fidxOf(Rxa)-fidxOf(Lxa)) < 0.5){ Rxa={dataIndex: fidxOf(Lxa)+1}; }
  const T=Math.max(p0.value,p1.value), B=Math.min(p0.value,p1.value);
  const ext = o.name==='fib3' ? {zeroTop:p1.value>=p0.value, startLeft:left} : o.extendData;  // fib: 100% di titik start, 0% di titik akhir (arah tarik) → tarik ke atas 0% di atas, ke bawah 0% di bawah; startLeft = arah X tarikan (utk trend line)
  const pts=new Array(8); writeBox(pts,Lxa,Rxa,T,B);
  try{ chart.overrideOverlay({id:o.id, points:pts, extendData:ext}); }catch(e){}
}

// Undangan "+ Add text" (ala TradingView) hanya muncul saat objek SUDAH JADI & sedang
// di-hover atau terpilih — bukan saat digambar. Dipakai objek ADDTEXT_CLICK saat teks kosong.
function showAddTextHint(overlay){ return overlay && overlay.id!==inProgressId && overlay.id!==editingTextId && (overlay.id===hoverId || overlay.id===selectedId); }
// Undangan hanya muat di kotak yg cukup besar: label "+ Add text" ~66px lebar pada
// 12px/AXIS_FONT, plus ~12px napas per sisi. Di bawah ambang ini kotak dibiarkan BERSIH,
// dan label + hit-area mati BERSAMAAN: kalau cuma labelnya yg disembunyikan, tersisa area
// hantu — klik di tengah kotak kecil tetap membuka editor tanpa sebab yg terlihat.
// Rancangan: docs/superpowers/specs/2026-07-27-rect-addtext-small-box-design.md
const ADDTEXT_MIN_W=90, ADDTEXT_MIN_H=28;
const ADDTEXT_PAD=8;    // jarak aman hit-area label dari tepi/handle kotak
// apakah kursor terakhir berada di atas area undangan "+ Add text" objek (utk membedakan klik
// "tambah teks" dari klik "pilih objek"). Toleransi kira-kira selebar label — utk rect juga
// dibatasi ukuran kotaknya (ADDTEXT_MIN_*), sejalan dgn gerbang visual di createPointFigures.
function overPlaceholder(o){ try{ const a=overlayTextAnchor(o); if(!a) return false;
  let hw=55, hh=16;
  if(o.name==='rect'){ const b=rectBoxPx(o); if(!b) return false;
    if(b.w<ADDTEXT_MIN_W || b.h<ADDTEXT_MIN_H) return false;   // kotak kecil: tak ada undangan → tak ada hit-area
    // potong ke DALAM kotak: kotak lebar-tapi-tipis (mis. 300×30) memuat labelnya, tapi
    // toleransi ±16 melampaui tingginya → klik persis di handle tepi atas/bawah salah
    // terbaca "tambah teks". Gerbang ukuran di atas menjamin sisanya positif.
    hw=Math.min(hw, b.w/2-ADDTEXT_PAD); hh=Math.min(hh, b.h/2-ADDTEXT_PAD); }
  if(BOX_TEXT[o.name] && o.name!=='rect'){ if(!addTextAt[o.id]) return false; hw=36; hh=10; }
  // garis: selebar label "Add text" 10px (~40px) saja, dan handle ujung selalu menang — di garis
  // pendek labelnya menutupi kedua ujung.
  if(o.name==='trendline' || LINE_TEXT[o.name]){ hw=24; hh=10;
    if(o.name!=='trendline' && !addTextAt[o.id]) return false;
    if(o.points.some(p=>{ const c=ptToClientPx(p); return c && Math.hypot(lastPtr.x-c.x,lastPtr.y-c.y)<=ADDTEXT_PAD; })) return false; }
  return Math.abs(lastPtr.x-a.x)<=hw && Math.abs(lastPtr.y-a.y)<=hh;
}catch(e){ return false; } }
