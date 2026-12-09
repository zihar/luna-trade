// ===================== gaya teks bersama objek gambar (tab Text) =====================
// SATU sumber gaya teks utk semua objek bertekst (text/callout/rect/trendline, dan garis di PR berikut):
// render canvas (overlays-custom.js), editor inline (draw-text-editor.js) & tab Text modal
// (draw-style-modal.js) membaca textStyle() yang sama → WYSIWYG, tak ada "loncatan" gaya saat commit.
//
// Kunci di objStyle: objek 'text' memakai `size`/`color` (teks ADALAH objeknya; data tersimpan lama
// tetap terbaca tanpa migrasi). Objek lain memakai `fontSize`/`textColor` karena `size`/`color` di
// sana milik garis/border. textColor kosong = Auto (ikut tema, drawTextColor).
const TEXT_DEF_SIZE={text:13,rect:12,callout:12,trendline:10,circle:12,ellipse:12,arrow:12,parallelStraightLine:12,priceChannelLine:12,dateRange:12,
  horizontalStraightLine:12,verticalStraightLine:12,horizontalRayLine:12,rayLine:12,straightLine:12,priceLine:12,
  fib3:12,fibExtension:12,fibonacciLine:12,arrowMarkUp:12,arrowMarkDown:12};
// garis yang bisa diberi teks (tab Text + lineTextFigs). Tab awal dialog: lihat DM_TAB_KEY (js/draw-style-modal.js).
const LINE_TEXT={horizontalStraightLine:1,verticalStraightLine:1,horizontalRayLine:1,rayLine:1,straightLine:1,priceLine:1,arrow:1,
  parallelStraightLine:1,priceChannelLine:1,dateRange:1};   // channel/Date Range: teks di ruas p0–p1 yang digambar
// bentuk tertutup yang menampung teks DI DALAM kotak pembatasnya (boxTextFigs) — pola rect
const BOX_TEXT={rect:1,circle:1,ellipse:1};
// teks PELENGKAP pada objek yang intinya bukan teks → tab Text ada di semua tool gambar yang bisa di-setting
// (kecuali Long/Short: teksnya = pill statistik, diatur di tab Style). Fib: teks di dalam kotak tarikan (boxTextFigs); penanda panah: di ujung ekor (markTextFigs).
const AUX_TEXT={fib3:1,fibExtension:1,fibonacciLine:1,arrowMarkUp:1,arrowMarkDown:1};
// teks pengguna sebuah objek: umumnya extendData (string). fib3 sudah memakai extendData utk arah
// tarikan ({zeroTop,startLeft}, js/box-resize.js) → teksnya disimpan di objStyle.textBody
// (ikut persist, sync server, clone & copy/paste seperti setelan per-objek lain).
function objText(o){
  if(!o) return '';
  if(o.name==='fib3'){ const s=objStyle[o.id]; return (s&&s.textBody!=null) ? String(s.textBody) : ''; }
  return typeof o.extendData==='string' ? o.extendData : '';
}
function setObjText(o, v){
  if(o.name==='fib3') setObjStyle(o.id,{textBody:v});
  else try{ chart.overrideOverlay({id:o.id, extendData:v}); }catch(e){}
}
const TEXT_SIZES=[10,11,12,13,14,16,18,20,24,28,32,40];
function textKeys(name){ return name==='text' ? {size:'size',color:'color'} : {size:'fontSize',color:'textColor'}; }
function textStyle(o){
  const name=o&&o.name, st=dstyle(o), k=textKeys(name), def=TEXT_DEF_SIZE[name]||13;
  let size=+st[k.size];
  // objek 'text' lama: chip Thickness 1–4px dulu menulis `size` (= ukuran font) → teks mikroskopis.
  // Nilai < 8 dianggap sisa bug itu, bukan pilihan sadar.
  if(!(size>=8)) size=def;
  const bold=!!st.textBold, italic=!!st.textItalic;
  return { size, color:st[k.color]||drawTextColor, bold, italic, lh:Math.round(size*1.25),
    weight:(italic?'italic ':'')+(bold?'bold':'normal') };   // klinecharts merakit font = `${weight} ${size}px ${family}`
}
// lebar karakter rata-rata (dipakai callout utk lebar kotak; dulu 7px @12px)
function textCharW(ts){ return ts.size*0.58*(ts.bold?1.06:1); }
// styles figure 'text' klinecharts; color opsional (mis. placeholder muted)
function textFigStyles(ts, color){
  return { color:color||ts.color, size:ts.size, weight:ts.weight, family:AXIS_FONT, backgroundColor:'transparent', borderColor:'transparent',
    paddingLeft:0, paddingRight:0, paddingTop:0, paddingBottom:0 };
}
// isi tab Text di bawah textarea: Font (ukuran + B/I) & Text color (Auto + palet + custom)
function textStylePaneHTML(o){
  const ts=textStyle(o), raw=(dstyle(o)[textKeys(o.name).color]||'').toLowerCase();
  const sizes=TEXT_SIZES.includes(ts.size)?TEXT_SIZES:[...TEXT_SIZES,ts.size].sort((a,b)=>a-b);
  const opt=sizes.map(s=>`<option value="${s}"${s===ts.size?' selected':''}>${s}</option>`).join('');
  const inList=raw===''||PALETTE.includes(raw);
  const sw=PALETTE.map(c=>`<button class="sw ${raw===c?'on':''}" data-tcol="${c}" style="background:${c}" aria-label="${c}"></button>`).join('');
  return `<div class="pp-lbl">Font</div><div class="dm-co-row dm-font-row">`
    +`<select class="dm-co dm-co-sel" data-tsize aria-label="Font size">${opt}</select>`
    +`<button class="pp-chip dm-tb ${ts.bold?'on':''}" data-tb title="Bold" aria-label="Bold" aria-pressed="${ts.bold}"><b>B</b></button>`
    +`<button class="pp-chip dm-ti ${ts.italic?'on':''}" data-ti title="Italic" aria-label="Italic" aria-pressed="${ts.italic}"><i>I</i></button></div>`
    +`<div class="pp-lbl">Text color</div><div class="pp-row">`
    +`<button class="sw sw-auto ${raw===''?'on':''}" data-tcol="" title="Auto (follows theme)" aria-label="Auto color"></button>${sw}`
    +`<label class="sw sw-custom ${inList?'':'on'}" title="Custom color"><input type="color" data-tcol-in value="${raw||'#e8edf2'}" aria-label="Custom text color"></label></div>`;
}
function wireTextStylePane(panel, o){
  const k=textKeys(o.name);
  const sel=panel.querySelector('[data-tsize]'); if(!sel) return;
  sel.onchange=()=>setObjStyle(o.id,{[k.size]:+sel.value});
  sel.onkeydown=e=>{ if(e.key!=='Escape') e.stopPropagation(); };
  const tog=(b,key)=>b.onclick=()=>{ const on=!b.classList.contains('on'); b.classList.toggle('on',on); b.setAttribute('aria-pressed',on); setObjStyle(o.id,{[key]:on}); };
  tog(panel.querySelector('[data-tb]'),'textBold');
  tog(panel.querySelector('[data-ti]'),'textItalic');
  const offAll=()=>panel.querySelectorAll('[data-tcol], .sw-custom').forEach(x=>{ if(x.closest('[data-pane="text"]')) x.classList.remove('on'); });
  panel.querySelectorAll('[data-tcol]').forEach(b=>b.onclick=()=>{ setObjStyle(o.id,{[k.color]:b.dataset.tcol}); offAll(); b.classList.add('on'); });
  const ci=panel.querySelector('[data-tcol-in]');
  if(ci) ci.oninput=()=>{ setObjStyle(o.id,{[k.color]:ci.value}); offAll(); ci.closest('.sw').classList.add('on'); };
}
// Undangan "Add text" objek KOSONG (ala TV) untuk semua pemakai lineTextFigs/boxTextFigs yang terdaftar di
// ADDTEXT_CLICK. Posisinya (pixel pane) dicatat di addTextAt: area klik (overPlaceholder) & letak editor
// (overlayTextAnchor) = persis label yang sedang tampak; tak ada label → tak ada area klik.
const addTextAt={};
function addTextHintFigs(overlay, x, y, box){
  if(!ADDTEXT_CLICK.has(overlay.name) || !showAddTextHint(overlay) || (box && (box.w<ADDTEXT_MIN_W || box.h<ADDTEXT_MIN_H))){ delete addTextAt[overlay.id]; return []; }
  addTextAt[overlay.id]={x,y};
  return [{type:'text', attrs:{x, y, text:box?'+ Add text':'Add text', align:'center', baseline:'middle'},
    styles:{color:drawTextMuted,size:box?12:10,family:AXIS_FONT,backgroundColor:'transparent',borderColor:'transparent',paddingLeft:0,paddingRight:0,paddingTop:0,paddingBottom:0}}];
}
// Potong ruas ke tinggi pane: ray/extended bawaan hanya dibatasi lebar pane, jadi pada garis curam titik
// tengahnya (= letak teks & undangan) bisa di luar layar.
function clipSegY(seg, h){
  if(!seg||seg.length<2) return seg;
  const [a,b]=seg, at=(p)=>{ const y=Math.max(0,Math.min(h,p.y)); return (y===p.y||a.y===b.y) ? p : {x:a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y), y}; };
  return Math.max(a.y,b.y)<0 || Math.min(a.y,b.y)>h ? seg : [at(a),at(b)];
}
// Teks pada GARIS: seg = 2 ujung ruas yang TAMPAK (pixel pane) — utk ray/extended itu ujung di tepi pane,
// bukan titik objek, jadi Left/Right menempel di tepi yang kelihatan. Teks tak diputar (sama dgn trendline):
//   garis non-vertikal → Horizontal = posisi sepanjang garis (ujung kiri/tengah/ujung kanan),
//                        Vertical   = di atas / menumpang / di bawah garis
//   garis vertikal     → Horizontal = sisi garis (kiri/tengah/kanan),
//                        Vertical   = posisi sepanjang garis (atas/tengah/bawah pane)
// Multi-baris ditumpuk per lh (figure text klinecharts tak mengenal \n).
function lineTextFigs(overlay, seg){
  if(!overlay||!seg||seg.length<2||!seg[0]||!seg[1]) return [];
  const t=objText(overlay);
  if(t.trim()==='') return addTextHintFigs(overlay, (seg[0].x+seg[1].x)/2, (seg[0].y+seg[1].y)/2);
  delete addTextAt[overlay.id];
  const st=dstyle(overlay), ts=textStyle(overlay), ha=st.textAlign||'center', va=st.textValign||'top';
  const lines=t.split('\n'), lh=ts.lh, H=lines.length*lh, off=4, pad=6;
  const [a,b]=seg[0].x<=seg[1].x?[seg[0],seg[1]]:[seg[1],seg[0]];
  let x, y, align;   // y = sisi ATAS blok teks
  if(Math.abs(b.x-a.x)<0.5){
    const top=Math.min(a.y,b.y), bot=Math.max(a.y,b.y);
    x = ha==='left' ? a.x-off : ha==='right' ? a.x+off : a.x;
    align = ha==='left' ? 'right' : ha==='right' ? 'left' : 'center';
    y = va==='top' ? top+pad : va==='bottom' ? bot-pad-H : (top+bot)/2-H/2;
  } else {
    x = ha==='left' ? a.x+pad : ha==='right' ? b.x-pad : (a.x+b.x)/2;
    const py=a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x);
    align = ha;
    y = va==='top' ? py-off-H : va==='bottom' ? py+off : py-H/2;
  }
  return lines.map((ln,i)=>({type:'text', attrs:{x, y:y+i*lh, text:ln, align, baseline:'top'}, styles:textFigStyles(ts)}));
}
// Kotak teks dipangkas ke tinggi pane yang tampak: level Fib bisa membentang jauh di luar layar
// (ext 4.236) → tanpa ini teks yang rata tengah ikut terlempar ke luar dan tak terlihat sama sekali.
// Kotak yang seluruhnya di luar pane dibiarkan apa adanya.
function clipBoxY(box, bounding){
  const H=bounding&&bounding.height; if(!H) return box;
  const y0=Math.max(box.y,0), y1=Math.min(box.y+box.h,H);
  return y1>y0 ? {x:box.x, y:y0, w:box.w, h:y1-y0} : box;
}
// Teks DI DALAM bentuk (rect/circle/ellipse): box = kotak pembatas pixel {x,y,w,h}.
// Horizontal/Vertical = posisi di dalam kotak; multi-baris ditumpuk per lh.
function boxTextFigs(overlay, box){
  const t=objText(overlay);
  if(t==='') return addTextHintFigs(overlay, box.x+box.w/2, box.y+box.h/2, box);
  delete addTextAt[overlay.id];
  const st=dstyle(overlay), ts=textStyle(overlay), ha=st.textAlign||'center', va=st.textValign||'middle';
  const {x,y,w,h}=box, pad=4, lines=t.split('\n'), lh=ts.lh;
  const cx = ha==='left' ? x+pad : ha==='right' ? x+w-pad : x+w/2;
  const cyTop = va==='top' ? y+pad : va==='bottom' ? y+h-pad-(lines.length-1)*lh : (y+h/2)-(lines.length-1)*lh/2;
  return lines.map((ln,i)=>({type:'text',attrs:{x:cx,y:cyTop+i*lh,text:ln,align:ha,baseline:va},styles:textFigStyles(ts)}));
}
// Teks pada penanda panah (arrowMarkUp/Down): tail = ujung ekor (pixel), dir -1 = panah naik (ekor di bawah
// → teks di bawahnya), +1 = panah turun (ekor di atas → teks di atasnya). Selalu rata tengah pada sumbu panah.
function markTextFigs(overlay, tail, dir){
  const t=objText(overlay);
  if(!tail||t.trim()==='') return [];
  const ts=textStyle(overlay), lines=t.split('\n'), lh=ts.lh, off=4;
  const top = dir<0 ? tail.y+off : tail.y-off-lines.length*lh;
  return lines.map((ln,i)=>({type:'text', attrs:{x:tail.x, y:top+i*lh, text:ln, align:'center', baseline:'top'}, styles:textFigStyles(ts)}));
}
