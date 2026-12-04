// ===================== setting objek gambar: modal Style/Text (double-click / klik-kanan) =====================
const PALETTE=['#ffffff','#4a71ff','#54c88c','#ff6f6f','#f5a623','#a78bfa','#22d3ee','#89898b'];
// objek yang mendukung teks (tab Text) & subset yang menghormati alignment saat render
const DM_LINE_TEXT=Object.keys(LINE_TEXT);   // garis bertekst (js/draw-text-style.js)
const DM_BOX_TEXT=Object.keys(BOX_TEXT);     // bentuk bertekst di dalam kotak pembatas (rect/circle/ellipse)
const DM_AUX_TEXT=Object.keys(AUX_TEXT);     // teks pelengkap (Fib, penanda panah)
const DM_TEXT_OBJS=new Set(['text','callout','trendline',...DM_BOX_TEXT,...DM_LINE_TEXT,...DM_AUX_TEXT]);
// callout selalu kiri-atas & penanda panah selalu di tengah ekornya → tanpa chip align
const DM_ALIGN_OBJS=new Set(['text','trendline',...DM_BOX_TEXT,...DM_LINE_TEXT,'fib3','fibonacciLine']);
const ADDTEXT_CLICK=new Set(['rect','trendline','callout','horizontalStraightLine','verticalStraightLine','rayLine','straightLine','arrow','circle','ellipse']);   // klik saat kosong → langsung tambah teks (undangan "+ Add text" di canvas)
// judul objek utk header modal (diambil dari daftar tool; definisi belakang menang → arrow=shape)
const OBJ_TITLE=(()=>{ const m={}; try{ DRAW_GROUPS.forEach(g=>g.tools.forEach(t=>{ m[t.name]=t.title; })); }catch(e){} return m; })();
// ikon tipe objek utk header modal (SVG dari daftar tool → header memberi tahu objek apa yg diedit)
const OBJ_ICON=(()=>{ const m={}; try{ DRAW_GROUPS.forEach(g=>g.tools.forEach(t=>{ if(t.svg) m[t.name]=t.svg; })); }catch(e){} return m; })();
function dmEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
// modal terpusat: satu instance, isi dibangun ulang per objek
const drawModal=document.createElement('div'); drawModal.className='dmodal-scrim';
drawModal.innerHTML='<div class="dmodal" role="dialog" aria-modal="true"></div>';
document.body.appendChild(drawModal);
let dmTarget=null;
// Snapshot gambar (serializeDraws) saat dialog dibuka → Cancel/✕/Esc memulihkannya (TV: Cancel membatalkan
// semua perubahan di dialog; Ok menyimpan). Perubahan tetap diterapkan live supaya terlihat di canvas.
let dmSnap=null;
drawModal.addEventListener('mousedown',e=>{ if(e.target===drawModal) closeDrawModal(); });   // klik scrim = tutup (simpan, spt Ok)
function cancelDrawModal(){
  if(!drawModal.classList.contains('show')) return;
  const snap=dmSnap; dmSnap=null;
  if(snap!=null && dmTarget && snap!==JSON.stringify(serializeDraws())){
    // pulihkan: objek dibangun ulang (id baru) → cari lagi target lewat did-nya supaya pembersihan
    // 'text' kosong di closeDrawModal tetap kena objek yang benar.
    const did=objDid[dmTarget.id], name=dmTarget.name;
    applyDrawsSnapshot(JSON.parse(snap)); recordDrawHistory(snap);
    const nid=drawIds.find(id=>objDid[id]===did);
    dmTarget = nid!=null ? {id:nid, name} : null;
  }
  closeDrawModal();
}
function closeDrawModal(){
  if(!drawModal.classList.contains('show')) return;
  const o=dmTarget; dmTarget=null;
  drawModal.classList.remove('show'); dmSnap=null;
  // 'text' kosong = tak bermakna → hapus objeknya (mirror perilaku editor lama)
  if(o){ try{ const ov=chart.getOverlayById(o.id);
    if(ov && o.name==='text' && (ov.extendData==null||String(ov.extendData).trim()==='')) chart.removeOverlay(o.id); }catch(e){} }
  scheduleSaveDraws();
}
// dispatcher: semua objek (termasuk long/short) kini memakai modal yang sama; isi tab-nya yang beda
// Tab awal dialog ala TradingView: SATU kunci global utk semua drawing = tab terakhir yang DIKLIK
// pengguna (tersimpan juga bila dialog lalu di-Cancel). Buka tanpa tab eksplisit ('auto': dblclick,
// menu Settings…) → tab tersimpan bila dialog itu punya, kalau tidak → tab PERTAMA dialog.
// TV menyimpannya per akun di server; Luna di localStorage, sama dgn pengaturan chart (br_chartcfg).
const DM_TAB_KEY='br_drawdlgtab';
function dmSavedTab(){ try{ return localStorage.getItem(DM_TAB_KEY)||''; }catch(_){ return ''; } }
function dmRememberTab(t){ try{ localStorage.setItem(DM_TAB_KEY, t); }catch(_){} }
function openObjSettings(o, cx, cy, tab){
  if(!o||DRAW_DEFAULT[o.name]===undefined) return;
  openDrawModal(o, tab);
}
const POS_OBJS=new Set(['longPosition','shortPosition']);
// bentuk tertutup ber-fill (shapeFill, js/overlays-custom.js): bagian Background di tab Style
const FILL_OBJS=new Set(['rect','circle','ellipse','callout','parallelStraightLine','priceChannelLine','dateRange','xabcd']);
// Path (ala TV): pilihan ujung garis "Line start" / "Line end" = Normal | Arrow (dstyle lineStart/lineEnd)
const PATH_END_OBJS=new Set(['path']);
function pathEndsHTML(st){
  const row=(key,label)=>`<div class="pp-lbl">${label}</div><div class="pp-row">`
    +[['normal','Normal'],['arrow','Arrow']].map(p=>`<button class="pp-chip ${st[key]===p[0]?'on':''}" data-pend="${key}" data-pv="${p[0]}" aria-pressed="${st[key]===p[0]}">${p[1]}</button>`).join('')+`</div>`;
  return row('lineStart','Line start')+row('lineEnd','Line end');
}
function wirePathEnds(panel, o){
  panel.querySelectorAll('[data-pend]').forEach(b=>b.onclick=()=>{ const k=b.dataset.pend;
    setObjStyle(o.id,{[k]:b.dataset.pv});
    panel.querySelectorAll(`[data-pend="${k}"]`).forEach(x=>{ const on=(x===b); x.classList.toggle('on',on); x.setAttribute('aria-pressed',on); }); });
}
function fillHTML(st){
  const cur=(st.fillColor||'#4a71ff').toLowerCase(), alpha=st.fillAlpha!=null?st.fillAlpha:10, inList=PALETTE.includes(cur);
  const sw=PALETTE.map(c=>`<button class="sw ${cur===c?'on':''}" data-fcol="${c}" style="background:${c}" aria-label="${c}"></button>`).join('');
  return `<div class="pp-lbl">Background</div>`
    +`<div class="pp-row">${sw}<label class="sw sw-custom ${inList?'':'on'}" title="Custom color"><input type="color" data-fcol-in value="${cur}" aria-label="Custom background color"></label></div>`
    +`<div class="dm-slider"><span>Opacity</span><input type="range" data-falpha min="0" max="100" value="${alpha}" aria-label="Background opacity"><span class="dm-sval">${alpha}%</span></div>`;
}
function wireFill(panel, o){
  const off=()=>panel.querySelectorAll('[data-fcol], [data-fcol-in]').forEach(x=>(x.closest('.sw')||x).classList.remove('on'));
  const r=panel.querySelector('[data-falpha]');
  // channel default tanpa isi (alpha 0): memilih warna pada alpha 0 = jelas ingin tampak → naikkan ke 20%
  const setCol=c=>{ const p={fillColor:c}; if(!(+dstyle(o).fillAlpha>0)){ p.fillAlpha=20; if(r){ r.value=20; r.parentElement.querySelector('.dm-sval').textContent='20%'; } } setObjStyle(o.id,p); };
  panel.querySelectorAll('[data-fcol]').forEach(b=>b.onclick=()=>{ setCol(b.dataset.fcol); off(); b.classList.add('on'); });
  const ci=panel.querySelector('[data-fcol-in]');
  if(ci) ci.oninput=()=>{ setCol(ci.value); off(); ci.closest('.sw').classList.add('on'); };
  if(r) r.oninput=()=>{ r.parentElement.querySelector('.dm-sval').textContent=r.value+'%'; setObjStyle(o.id,{fillAlpha:+r.value}); };
}
// swatch zona Profit & Stop: default TradingView-ish di urutan pertama, sisanya turunan palet Luna
const POS_TGT_COLORS=['#089981','#54c88c','#22d3ee','#4a71ff','#a78bfa','#f5a623'];
const POS_STOP_COLORS=['#f23645','#ff6f6f','#f5a623','#a78bfa','#89898b','#ffffff'];
// satu zona (Profit/Stop): swatch warna + slider transparansi. kind: 'tgt' | 'stop'
function posZoneHTML(st, kind){
  const tgt=kind==='tgt', key=tgt?'tgtColor':'stopColor', akey=tgt?'tgtAlpha':'stopAlpha';
  const cur=(st[key]||(tgt?'#089981':'#f23645')).toLowerCase();
  const alpha=st[akey]!=null?st[akey]:12;
  const list=tgt?POS_TGT_COLORS:POS_STOP_COLORS, inList=list.includes(cur);
  const sw=list.map(c=>`<button class="sw ${cur===c?'on':''}" data-pcol="${kind}" data-pc="${c}" style="background:${c}" aria-label="${c}"></button>`).join('');
  return `<div class="pp-lbl">${tgt?'Profit zone':'Stop zone'}</div>`
    +`<div class="pp-row">${sw}<label class="sw sw-custom ${inList?'':'on'}" title="Custom color"><input type="color" data-pcol-in="${kind}" value="${cur}" aria-label="Custom color"></label></div>`
    +`<div class="dm-slider"><span>Opacity</span><input type="range" data-palpha="${kind}" min="0" max="100" value="${alpha}" aria-label="${tgt?'Profit':'Stop'} zone opacity"><span class="dm-sval">${alpha}%</span></div>`;
}
// tab Style Long/Short ala TradingView: Lines · zona Profit/Stop · Text · Stats (per objek, objStyle)
const POS_FONT_SIZES=[8,10,11,12,14,16,20];
function posStylePaneHTML(o){
  const st=dstyle(o), lw=+st.posLineWidth||1, fs=+st.posFontSize||10;
  const sizes=POS_FONT_SIZES.includes(fs)?POS_FONT_SIZES:[...POS_FONT_SIZES,fs].sort((a,b)=>a-b);
  return `<div class="dm-pane dm-pos-st" data-pane="style">`
    +`<div class="pp-lbl">Lines</div><div class="pp-row"><label class="sw sw-custom on" title="Line color"><input type="color" data-pslcol value="${st.posLineColor||'#9aa4b2'}" aria-label="Line color"></label>`
    +[1,2,3,4].map(w=>fibChip(`data-pslw="${w}"`,lw===w,w+'px')).join('')+`</div>`
    +posZoneHTML(st,'tgt')+`<div class="dm-gap"></div>`+posZoneHTML(st,'stop')+`<div class="dm-gap"></div>`
    +`<div class="pp-lbl">Text</div><div class="dm-co-row dm-font-row"><label class="sw sw-custom on" title="Text color"><input type="color" data-pstcol value="${st.posTextColor||'#ffffff'}" aria-label="Text color"></label>`
    +`<select class="dm-co dm-co-sel" data-psfs aria-label="Font size">${sizes.map(s=>`<option value="${s}"${s===fs?' selected':''}>${s}</option>`).join('')}</select></div>`
    +`<div class="pp-lbl">Stats</div><div class="pp-row">${fibChip('data-psflag="posCompact"',!!st.posCompact,'Compact')}`
    +`${fibChip('data-psflag="posAlwaysStats"',!!st.posAlwaysStats,'Always show')}${fibChip('data-psflag="posPriceLabels"',st.posPriceLabels!==false,'Price labels')}</div>`
    +`</div>`;
}
// tab Inputs (key internal 'levels'): akun/risiko per objek + Entry/TP/SL ala TradingView
// (js/draw-position-inputs.js). Semua field type=text (jebakan locale input number, lihat draw-coords.js).
function posInputsPaneHTML(o){
  if(!posLevels(o)) return '';
  const inp=(id,label,w)=>`<span class="dm-co-f"${w?` style="flex:0 0 ${w}px"`:''}><input class="dm-co" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" id="${id}" aria-label="${label}"></span>`;
  const row=(label,body)=>`<div class="pp-lbl">${label}</div><div class="dm-co-row">${body}</div>`;
  const tp2=(k,label)=>row(label,`<span class="dm-co-x">Ticks</span>${inp('pp'+k+'Ticks',label+' ticks')}<span class="dm-co-x">Price</span>${inp('pp'+k,label+' price')}`);
  return `<div class="dm-pane dm-pos-in" data-pane="levels">`
    +row('Account size',inp('ppAcc','Account size'))
    +row('Lot size',inp('ppLot','Lot size'))
    +row('Risk',inp('ppRisk','Risk')+`<select class="dm-co dm-co-sel" id="ppRiskUnit" aria-label="Risk unit"><option value="%">%</option><option value="USD">USD</option></select>`)
    +row('Entry price',inp('ppEntry','Entry price'))
    +tp2('Tp','Profit level')+tp2('Sl','Stop level')
    +row('Qty precision',inp('ppQtyPrec','Qty precision'))
    +`<div class="dm-co-qty" id="ppQty"></div></div>`;
}
function wirePosPanes(panel, o){
  const kinds={tgt:['tgtColor','tgtAlpha'],stop:['stopColor','stopAlpha']};
  panel.querySelectorAll('[data-pcol]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.pcol; setObjStyle(o.id,{[kinds[k][0]]:b.dataset.pc});
    panel.querySelectorAll(`[data-pcol="${k}"], [data-pcol-in="${k}"]`).forEach(x=>(x.closest('.sw')||x).classList.remove('on')); b.classList.add('on'); });
  panel.querySelectorAll('[data-pcol-in]').forEach(i=>i.oninput=()=>{
    const k=i.dataset.pcolIn; setObjStyle(o.id,{[kinds[k][0]]:i.value});
    panel.querySelectorAll(`[data-pcol="${k}"]`).forEach(x=>x.classList.remove('on')); i.closest('.sw').classList.add('on'); });
  panel.querySelectorAll('[data-palpha]').forEach(r=>r.oninput=()=>{
    r.parentElement.querySelector('.dm-sval').textContent=r.value+'%'; setObjStyle(o.id,{[kinds[r.dataset.palpha][1]]:+r.value}); });
  const pane=panel.querySelector('.dm-pos-st');
  if(pane){
    const set=p=>setObjStyle(o.id,p);
    const press=(b,on)=>{ b.classList.toggle('on',on); b.setAttribute('aria-pressed',on); };
    const lc=pane.querySelector('[data-pslcol]'); lc.oninput=()=>set({posLineColor:lc.value});
    pane.querySelectorAll('[data-pslw]').forEach(b=>b.onclick=()=>{ set({posLineWidth:+b.dataset.pslw}); pane.querySelectorAll('[data-pslw]').forEach(x=>press(x,x===b)); });
    const tc=pane.querySelector('[data-pstcol]'); tc.oninput=()=>set({posTextColor:tc.value});
    const fs=pane.querySelector('[data-psfs]'); fs.onchange=()=>set({posFontSize:+fs.value});
    fs.onkeydown=e=>{ if(e.key!=='Escape') e.stopPropagation(); };
    pane.querySelectorAll('[data-psflag]').forEach(b=>b.onclick=()=>{ const on=!b.classList.contains('on'); press(b,on); set({[b.dataset.psflag]:on}); });
  }
  wirePosInputs(panel, o);
}
// Enter / blur = tulis. Tak valid → field merah & kembali ke nilai objek; objek tak bergerak.
// Sukses → SEMUA field disegarkan (ticks↔price, Qty ikut berubah).
function wirePosInputs(panel, o){
  if(!panel.querySelector('#ppAcc')) return;
  const num=v=>String(+(+v).toFixed(8));
  const int=t=>{ const n=parseCoordNum(t); return Number.isInteger(n)?n:NaN; };
  const F={
    '#ppAcc':    [()=>num(posSettings(o).account), t=>setPosSettings(o,{account:parseCoordNum(t)})],
    '#ppLot':    [()=>num(posSettings(o).lot),     t=>setPosSettings(o,{lot:parseCoordNum(t)})],
    '#ppRisk':   [()=>num(posSettings(o).risk),    t=>setPosSettings(o,{risk:parseCoordNum(t)})],
    '#ppEntry':  [()=>coordPriceText(posLevels(o).entry), t=>applyPosEntry(o,parseCoordNum(t))],
    '#ppTpTicks':[()=>String(posCalc(o).tpTicks),  t=>applyPosTicks(o,'tp',int(t))],
    '#ppTp':     [()=>coordPriceText(posLevels(o).tp), t=>applyPosLevel(o,'tp',parseCoordNum(t))],
    '#ppSlTicks':[()=>String(posCalc(o).slTicks),  t=>applyPosTicks(o,'sl',int(t))],
    '#ppSl':     [()=>coordPriceText(posLevels(o).sl), t=>applyPosLevel(o,'sl',parseCoordNum(t))],
    '#ppQtyPrec':[()=>String(posSettings(o).qtyPrec), t=>setPosSettings(o,{qtyPrec:int(t)})],
  };
  const unit=panel.querySelector('#ppRiskUnit'), qty=panel.querySelector('#ppQty');
  const refresh=()=>{
    if(!posLevels(o)) return;
    Object.keys(F).forEach(sel=>{ const i=panel.querySelector(sel); if(i){ const t=F[sel][0](); i.value=t; i.dataset.base=t; } });
    const s=posSettings(o), c=posCalc(o);
    unit.value=s.riskUnit;
    if(c) qty.textContent=`Qty ${c.qtyLots.toFixed(s.qtyPrec)} ${s.lot===1?'units':'lot'}`;
  };
  Object.keys(F).forEach(sel=>{
    const inp=panel.querySelector(sel); if(!inp) return;
    const commit=()=>{
      if(inp.value===inp.dataset.base) return;
      const ok=F[sel][1](inp.value);
      if(ok){ inp.classList.remove('bad'); scheduleSaveDraws(); } else inp.classList.add('bad');
      refresh();
    };
    inp.oninput=()=>inp.classList.remove('bad');
    inp.onkeydown=e=>{ if(e.key!=='Escape') e.stopPropagation();   // hotkey chart (digit→interval, Delete) tak boleh ikut; Esc tetap menutup modal
      if(e.key==='Enter'){ e.preventDefault(); commit(); } };
    inp.onblur=commit;
  });
  // ganti satuan risk → angka dikonversi supaya nominal USD-nya tetap
  unit.onchange=()=>{
    const s=posSettings(o), to=unit.value;
    setPosSettings(o,{risk:convertRisk(s.risk,s.riskUnit,to,s.account), riskUnit:to});
    refresh();
  };
  unit.onkeydown=e=>{ if(e.key!=='Escape') e.stopPropagation(); };
  refresh();
}
function openDrawModal(o, tab){
  if(!o||DRAW_DEFAULT[o.name]===undefined) return;
  const name=o.name, st=dstyle(o), isFib=!!FIB_TOOLS[name];
  const hasText=DM_TEXT_OBJS.has(name), hasAlign=DM_ALIGN_OBJS.has(name);
  const hasAlert=ALERTABLE.has(name), isPos=POS_OBJS.has(name);
  // objek 'text': teks ADALAH objeknya → tak ada garis utk di-style; warna/ukuran ada di tab Text
  // (dulu chip Thickness 1–4px di tab Style menulis `size` = ukuran font → teks mikroskopis)
  const hasStyle=(name!=='text');
  const coordsPane=isPos?posInputsPaneHTML(o):coordsPaneHTML(o), hasCoords=!!coordsPane;   // js/draw-coords.js (posisi: tab Inputs)
  const coordsTab=isPos?'levels':'coords', coordsLabel=isPos?'Inputs':'Coordinates';
  // urutan tab = urutan tombol di .dm-tabs di bawah
  const tabs=[...(isPos&&hasCoords?[coordsTab]:[]), ...(hasStyle?['style']:[]), ...(hasText?['text']:[]),
    ...(!isPos&&hasCoords?[coordsTab]:[]), 'vis', ...(hasAlert?['alert']:[])];
  // eksplisit (alert, Template dibuka ulang, kode lain): 'coords'/'levels' saling memetakan; 'auto' = tab tersimpan, cocok persis
  const want=(!tab||tab==='auto')?dmSavedTab():((tab==='coords'||tab==='levels')&&hasCoords)?coordsTab:tab;
  const active=tabs.includes(want)?want:tabs[0];
  const cols=PALETTE.map(c=>`<button class="sw ${st.color===c?'on':''}" data-col="${c}" style="background:${c}"></button>`).join('');
  const ws=[1,2,3,4].map(w=>`<button class="pp-chip ${(+st.size)===w?'on':''}" data-w="${w}">${w}px</button>`).join('');
  const ss=[['solid','Solid'],['dashed','Dash'],['dotted','Dot']].map(p=>`<button class="pp-chip ${st.style===p[0]?'on':''}" data-st="${p[0]}">${p[1]}</button>`).join('');
  const stylePane=!hasStyle?'':isPos?posStylePaneHTML(o):isFib?fibStylePaneHTML(o):`<div class="dm-pane" data-pane="style">`
    +`<div class="pp-lbl">Color</div><div class="pp-row">${cols}</div>`
    +`<div class="pp-lbl">Thickness</div><div class="pp-row">${ws}</div>`
    +`<div class="pp-lbl">Line style</div><div class="pp-row">${ss}</div>`
    +(FILL_OBJS.has(name)?fillHTML(st):'')
    +(PATH_END_OBJS.has(name)?pathEndsHTML(st):'')
    +`</div>`;
  let textPane='';
  if(hasText){
    const talign=st.textAlign||(DRAW_DEFAULT[name]&&DRAW_DEFAULT[name].textAlign)||'center';
    const tvalign=st.textValign||(DRAW_DEFAULT[name]&&DRAW_DEFAULT[name].textValign)||'middle';
    const has=[['left','Left'],['center','Center'],['right','Right']].map(p=>`<button class="pp-chip ${talign===p[0]?'on':''}" data-ha="${p[0]}">${p[1]}</button>`).join('');
    const vas=[['top','Top'],['middle','Middle'],['bottom','Bottom']].map(p=>`<button class="pp-chip ${tvalign===p[0]?'on':''}" data-va="${p[0]}">${p[1]}</button>`).join('');
    textPane=`<div class="dm-pane" data-pane="text"><textarea class="dm-ta" placeholder="Add text">${dmEsc(objText(o))}</textarea>`
      +textStylePaneHTML(o)
      +(hasAlign?`<div class="pp-lbl">Horizontal</div><div class="pp-row">${has}</div><div class="pp-lbl">Vertical</div><div class="pp-row">${vas}</div>`:'')
      +`</div>`;
  }
  const alertPane=hasAlert?alertPaneHTML(o):'';
  const visPane=tfVisPaneHTML(o);   // tab Visibility (TV) — Visibility on intervals per objek
  const panel=drawModal.querySelector('.dmodal');
  panel.innerHTML=`<div class="dm-head">${OBJ_ICON[name]?`<span class="dm-ico">${OBJ_ICON[name]}</span>`:''}<span class="dm-title">${dmEsc(OBJ_TITLE[name]||name)}</span><button class="dm-x" title="Close" aria-label="Close">✕</button></div>`
    // Urutan tab = TradingView; Long/Short: Inputs · Style · Visibility.
    +`<div class="dm-tabs">${isPos&&hasCoords?`<button class="dm-tab" data-tab="${coordsTab}">${coordsLabel}</button>`:''}${hasStyle?`<button class="dm-tab" data-tab="style">Style</button>`:''}${hasText?`<button class="dm-tab" data-tab="text">Text</button>`:''}${!isPos&&hasCoords?`<button class="dm-tab" data-tab="${coordsTab}">${coordsLabel}</button>`:''}<button class="dm-tab" data-tab="vis">Visibility</button>${hasAlert?`<button class="dm-tab" data-tab="alert">Alert</button>`:''}</div>`
    +`<div class="dm-body">${stylePane}${textPane}${coordsPane}${visPane}${alertPane}</div>`
    +`<div class="dm-foot"><button class="dm-tpl" title="Template">Template ▾</button><button class="dm-ghost dm-cancel">Cancel</button><button class="dm-close dm-ok">Ok</button></div>`;
  const mark=(sel,el)=>{ panel.querySelectorAll(sel).forEach(x=>x.classList.remove('on')); el.classList.add('on'); };
  const dmSwitch=(t)=>{ panel.querySelectorAll('.dm-tab').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));
    panel.querySelectorAll('.dm-pane').forEach(p=>{ p.hidden=(p.dataset.pane!==t); }); };
  panel.querySelectorAll('.dm-tab').forEach(b=>b.onclick=()=>{ dmSwitch(b.dataset.tab); dmRememberTab(b.dataset.tab); });
  if(hasAlert) wireAlertPane(panel, o);
  wireTfVisPane(panel, o);
  if(isPos) wirePosPanes(panel, o); else if(hasCoords) wireCoordsPane(panel, o);
  panel.querySelectorAll('[data-col]').forEach(b=>b.onclick=()=>{ setObjStyle(o.id,{color:b.dataset.col}); mark('[data-col]',b); });
  panel.querySelectorAll('[data-w]').forEach(b=>b.onclick=()=>{ setObjStyle(o.id,{size:+b.dataset.w}); mark('[data-w]',b); });
  panel.querySelectorAll('[data-st]').forEach(b=>b.onclick=()=>{ setObjStyle(o.id,{style:b.dataset.st}); mark('[data-st]',b); });
  panel.querySelectorAll('[data-ha]').forEach(b=>b.onclick=()=>{ setObjStyle(o.id,{textAlign:b.dataset.ha}); mark('[data-ha]',b); });
  panel.querySelectorAll('[data-va]').forEach(b=>b.onclick=()=>{ setObjStyle(o.id,{textValign:b.dataset.va}); mark('[data-va]',b); });
  if(hasText) wireTextStylePane(panel, o);
  if(FILL_OBJS.has(name)) wireFill(panel, o);
  if(PATH_END_OBJS.has(name)) wirePathEnds(panel, o);
  const ta=panel.querySelector('.dm-ta');
  if(ta) ta.addEventListener('input',()=>setObjText(o, ta.value));   // live update di canvas (fib3: objStyle.textBody)
  if(isFib) wireFibPane(panel, o);
  // Dropdown "Template" (TV: kiri bawah dialog Settings). Sesudah diterapkan, dialog digambar ulang di
  // tab yang sama supaya kontrolnya menampilkan gaya baru.
  panel.querySelector('.dm-tpl').onclick=(e)=>{ e.stopPropagation(); const r=e.currentTarget.getBoundingClientRect();
    const tab=(panel.querySelector('.dm-tab.on')||{}).dataset||{}; const c=chart.getOverlayById(o.id)||o;
    showCtx(r.left, r.bottom+4, drawTplItems(c, {plural:true, after:()=>{ const n=chart.getOverlayById(o.id); if(n) openObjSettings(n, 0, 0, tab.tab); }})); };
  // Lock/Remove ada di menu klik kanan (TV: footer dialog hanya Template · Cancel · Ok). Objek terkunci:
  // koordinat dimatikan — menggeser objek lewat angka sama saja dengan menyeretnya.
  if(isLocked(o.id)) panel.querySelectorAll('.dm-pane[data-pane="coords"] input.dm-co, .dm-pane[data-pane="coords"] button.dm-co-st, .dm-pane[data-pane="levels"] .dm-co')
    .forEach(el=>{ el.disabled=true; });
  panel.querySelector('.dm-ok').onclick=closeDrawModal;
  panel.querySelector('.dm-cancel').onclick=cancelDrawModal;
  panel.querySelector('.dm-x').onclick=cancelDrawModal;
  // dibuka ulang di tempat (mis. sesudah Template diterapkan) → snapshot awal dipertahankan
  if(!drawModal.classList.contains('show')) dmSnap=JSON.stringify(serializeDraws());
  dmTarget=o;
  drawModal.classList.add('show');
  // tinggi konsisten antar-tab: samakan min-height tiap pane ke pane tertinggi
  // (di-set per-pane, bukan body, agar tak terpengaruh padding body saat box-sizing:border-box)
  try{ const panes=[...panel.querySelectorAll('.dm-pane')]; let maxH=0;
    panes.forEach(p=>{ const h0=p.hidden; p.hidden=false; p.style.minHeight=''; maxH=Math.max(maxH,p.offsetHeight); p.hidden=h0; });
    if(maxH) panes.forEach(p=>{ p.style.minHeight=maxH+'px'; }); }catch(e){}
  dmSwitch(active);
  if(active==='text'&&ta){ ta.focus(); const L=ta.value.length; try{ta.setSelectionRange(L,L);}catch(e){} }
}
// ===================== tab Style Fibonacci Retracement (per objek, ala TradingView) =====================
// Semua setelan menulis ke objStyle objek ini (setObjStyle). Level & background juga menulis DEFAULT
// global (setFibLevels/setFibBg, js/overlays-custom.js) → Fib berikutnya mewarisi setelan terakhir.
// Nilai level = input type=text + parseCoordNum (jebakan input number ter-lokal, lihat draw-coords.js).
const FIB_FONT_SIZES=[8,10,11,12,14,16,20];
function fibChip(attr, on, label){ return `<button class="pp-chip ${on?'on':''}" ${attr} aria-pressed="${!!on}">${label}</button>`; }
function fibLevelRowsHTML(levels){
  return levels.map((lv,i)=>`<div class="fp-row" data-li="${i}">`
    +`<input type="checkbox" class="fp-on" data-lon="${i}"${lv.on!==false?' checked':''} title="Show level" aria-label="Show level ${dmEsc(lv.value)}">`
    +`<input type="text" class="dm-co fp-val" inputmode="decimal" autocomplete="off" spellcheck="false" data-lval="${i}" value="${dmEsc(lv.value)}" aria-label="Level value">`
    +`<input type="color" class="fp-color" data-lcol="${i}" value="${lv.color||fibColor(lv.value,i)}" title="Level color" aria-label="Level color">`
    +`<button class="fp-x" data-ldel="${i}" title="Delete level" aria-label="Delete level">✕</button></div>`).join('');
}
function fibStylePaneHTML(o){
  const st=dstyle(o), bg=fibBgOf(o);
  const ws=[1,2,3,4].map(w=>`<button class="pp-chip ${(+st.size)===w?'on':''}" data-w="${w}">${w}px</button>`).join('');
  const ss=[['solid','Solid'],['dashed','Dash'],['dotted','Dot']].map(p=>`<button class="pp-chip ${st.style===p[0]?'on':''}" data-st="${p[0]}">${p[1]}</button>`).join('');
  const ts=[['solid','Solid'],['dashed','Dash'],['dotted','Dot']].map(p=>`<button class="pp-chip ${(st.fibTrendStyle||'dashed')===p[0]?'on':''}" data-fts="${p[0]}">${p[1]}</button>`).join('');
  const H=st.fibLabelH||'left', V=st.fibLabelV||'middle', fs=+st.fibFontSize||10;
  const sizes=FIB_FONT_SIZES.includes(fs)?FIB_FONT_SIZES:[...FIB_FONT_SIZES,fs].sort((a,b)=>a-b);
  return `<div class="dm-pane dm-fib" data-pane="style">`
    +`<div class="pp-lbl">Trend line</div><div class="pp-row">${fibChip('data-ftrend',st.fibTrend,'Show')}`
    +`<label class="sw sw-custom on" title="Trend line color"><input type="color" data-ftcol value="${st.fibTrendColor||'#787b86'}" aria-label="Trend line color"></label>${ts}</div>`
    +`<div class="pp-lbl">Levels line</div><div class="pp-row">${ws}</div><div class="pp-row">${ss}</div>`
    +`<div class="pp-lbl">Extend</div><div class="pp-row">${fibChip('data-fext="fibExtendLeft"',st.fibExtendLeft,'Left')}${fibChip('data-fext="fibExtendRight"',st.fibExtendRight,'Right')}</div>`
    +`<div class="pp-lbl">Levels</div><div class="fp-list">${fibLevelRowsHTML(fibLevelsOf(o))}</div>`
    +`<div class="pp-row"><button class="pp-chip" id="fpAdd">+ Add level</button><button class="pp-chip" id="fpReset">Reset</button></div>`
    +`<div class="pp-lbl">Use one color</div><div class="pp-row">${fibChip('data-fone',!!st.fibOneColor,'On')}`
    +`<label class="sw sw-custom on" title="Color for all levels"><input type="color" data-fonecol value="${st.fibOneColor||'#4a71ff'}" aria-label="One color for all levels"></label></div>`
    +`<div class="pp-lbl">Background</div><div class="pp-row">${fibChip('data-fbg',bg.on,'Fill')}</div>`
    +`<div class="dm-slider"><span>Opacity</span><input type="range" data-fbgop min="0" max="100" value="${bg.opacity}" aria-label="Background opacity"><span class="dm-sval">${bg.opacity}%</span></div><div class="dm-gap"></div>`
    +`<div class="pp-lbl">Labels</div><div class="pp-row">${fibChip('data-fflag="fibShowLevels"',st.fibShowLevels!==false,'Levels')}${fibChip('data-fflag="fibShowPrices"',st.fibShowPrices,'Prices')}${o.name==='fib3'?fibChip('data-fflag="fibReverse"',st.fibReverse,'Reverse'):''}</div>`
    +`<div class="pp-row">${fibChip('data-fmode="pct"',st.fibLevelsMode!=='value','Percents')}${fibChip('data-fmode="value"',st.fibLevelsMode==='value','Values')}</div>`
    +`<div class="pp-row">${['left','center','right'].map(k=>fibChip(`data-flh="${k}"`,H===k,k[0].toUpperCase()+k.slice(1))).join('')}</div>`
    +`<div class="pp-row">${['top','middle','bottom'].map(k=>fibChip(`data-flv="${k}"`,V===k,k[0].toUpperCase()+k.slice(1))).join('')}</div>`
    +`<div class="pp-lbl">Font size</div><div class="dm-co-row dm-font-row"><select class="dm-co dm-co-sel" data-ffs aria-label="Font size">`
    +sizes.map(s=>`<option value="${s}"${s===fs?' selected':''}>${s}</option>`).join('')+`</select></div>`
    +`</div>`;
}
function wireFibPane(panel, o){
  const pane=panel.querySelector('.dm-fib'); if(!pane) return;
  const set=p=>setObjStyle(o.id,p);
  const press=(b,on)=>{ b.classList.toggle('on',on); b.setAttribute('aria-pressed',on); };
  const group=(sel,key,val)=>pane.querySelectorAll(sel).forEach(b=>b.onclick=()=>{ set({[key]:val(b)}); pane.querySelectorAll(sel).forEach(x=>press(x,x===b)); });
  pane.querySelectorAll('[data-fts]').forEach(b=>b.onclick=()=>{ set({fibTrendStyle:b.dataset.fts}); pane.querySelectorAll('[data-fts]').forEach(x=>x.classList.toggle('on',x===b)); });
  const tog=(b,key)=>{ if(b) b.onclick=()=>{ const on=!b.classList.contains('on'); press(b,on); set({[key]:on}); }; };
  tog(pane.querySelector('[data-ftrend]'),'fibTrend');
  pane.querySelectorAll('[data-fext]').forEach(b=>tog(b,b.dataset.fext));
  pane.querySelectorAll('[data-fflag]').forEach(b=>tog(b,b.dataset.fflag));
  const tc=pane.querySelector('[data-ftcol]'); tc.oninput=()=>{ const b=pane.querySelector('[data-ftrend]'); press(b,true); set({fibTrendColor:tc.value, fibTrend:true}); };
  // Use one color: fibOneColor '' = mati; warna dipilih = langsung aktif
  const one=pane.querySelector('[data-fone]'), oc=pane.querySelector('[data-fonecol]');
  one.onclick=()=>{ const on=!one.classList.contains('on'); press(one,on); set({fibOneColor:on?oc.value:''}); };
  oc.oninput=()=>{ press(one,true); set({fibOneColor:oc.value}); };
  const bgb=pane.querySelector('[data-fbg]'), op=pane.querySelector('[data-fbgop]');
  bgb.onclick=()=>{ const on=!bgb.classList.contains('on'); press(bgb,on); setFibBg(o,{on}); };
  op.oninput=()=>{ op.parentElement.querySelector('.dm-sval').textContent=op.value+'%';
    // geser opacity saat background mati = jelas ingin tampak → nyalakan
    if(!bgb.classList.contains('on')) press(bgb,true);
    setFibBg(o,{on:true, opacity:+op.value}); };
  group('[data-fmode]','fibLevelsMode',b=>b.dataset.fmode);
  group('[data-flh]','fibLabelH',b=>b.dataset.flh);
  group('[data-flv]','fibLabelV',b=>b.dataset.flv);
  const fs=pane.querySelector('[data-ffs]'); fs.onchange=()=>set({fibFontSize:+fs.value});
  fs.onkeydown=e=>{ if(e.key!=='Escape') e.stopPropagation(); };
  // daftar level: setiap perubahan menulis array BARU (lihat catatan fibLevelsOf)
  const list=pane.querySelector('.fp-list');
  const cur=()=>fibLevelsOf(o).map(l=>Object.assign({},l));
  const rerender=()=>{ list.innerHTML=fibLevelRowsHTML(fibLevelsOf(o)); wireRows(); };
  function wireRows(){
    list.querySelectorAll('[data-lon]').forEach(c=>c.onchange=()=>{ const L=cur(); L[+c.dataset.lon].on=c.checked; setFibLevels(o,L); });
    list.querySelectorAll('[data-lcol]').forEach(c=>c.oninput=()=>{ const L=cur(); L[+c.dataset.lcol].color=c.value; setFibLevels(o,L); });
    list.querySelectorAll('[data-lval]').forEach(inp=>{
      inp.onkeydown=e=>{ if(e.key==='Enter') inp.blur(); if(e.key!=='Escape') e.stopPropagation(); };
      inp.oninput=()=>inp.classList.toggle('bad', isNaN(parseCoordNum(inp.value)));
      inp.onchange=()=>{ const v=parseCoordNum(inp.value);
        if(isNaN(v)){ inp.value=fibLevelsOf(o)[+inp.dataset.lval].value; inp.classList.remove('bad'); return; }
        const L=cur(); L[+inp.dataset.lval].value=v; setFibLevels(o,L); };
    });
    list.querySelectorAll('[data-ldel]').forEach(b=>b.onclick=()=>{ const L=cur(); L.splice(+b.dataset.ldel,1);
      setFibLevels(o, L.length?L:[{value:0,color:fibColor(0,0),on:true}]); rerender(); });
  }
  wireRows();
  pane.querySelector('#fpAdd').onclick=()=>{ const L=cur(); L.push({value:0.618,color:fibColor(0.618,L.length),on:true}); setFibLevels(o,L); rerender();
    const last=list.querySelector('.fp-row:last-child .fp-val'); if(last){ last.focus(); last.select(); } };
  pane.querySelector('#fpReset').onclick=()=>{ setFibLevels(o,keepFibTexts(o,defaultFibLevels(o))); rerender(); };
}
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ cancelDrawModal(); chartSet.classList.remove('show'); } });


// ===================== tab Visibility (Visibility on intervals, TradingView riset R6) =====================
// Satu baris per satuan TF Luna: checkbox · "dari" · slider dua ujung · "sampai". Baris TV Ticks/Seconds/
// Ranges tak ada (Luna tak punya TF itu). Tiap perubahan menulis aturan UTUH (setDrawTfVisRanges).
function tfVisPaneHTML(o){ return `<div class="dm-pane" data-pane="vis">${tfVisRowsHTML(objTfVis[o.id])}</div>`; }
// baris-baris Visibility (dipakai juga editor indikator, js/indicators.js). v null = semua TF.
function tfVisRowsHTML(v){
  v=v||tfVisFull();
  return TF_VIS_ROWS.map(([k,label,lo,hi])=>{ const r=v[k], on=!!r, a=on?r[0]:lo, b=on?r[1]:hi;
    return `<div class="tv-row${on?'':' off'}" data-u="${k}" data-lo="${lo}" data-hi="${hi}">`
      +`<label class="tv-lbl"><input type="checkbox" class="tv-on"${on?' checked':''}> ${label}</label>`
      +`<input type="number" class="tv-from" min="${lo}" max="${hi}" value="${a}" aria-label="${label} from">`
      +`<div class="tv-slider"><input type="range" class="tv-a" min="${lo}" max="${hi}" value="${a}" aria-label="${label} from"><input type="range" class="tv-b" min="${lo}" max="${hi}" value="${b}" aria-label="${label} to"></div>`
      +`<input type="number" class="tv-to" min="${lo}" max="${hi}" value="${b}" aria-label="${label} to"></div>`; }).join('');
}
function wireTfVisPane(panel, o){
  const pane=panel.querySelector('.dm-pane[data-pane="vis"]'); if(!pane) return;
  wireTfVisRows(pane, v=>setDrawTfVisRanges(o.id, v));
}
// onWrite(v) menerima aturan UTUH {m:[a,b]|null, …} tiap kali baris berubah.
function wireTfVisRows(pane, onWrite){
  const write=()=>{ const v={};
    pane.querySelectorAll('.tv-row').forEach(row=>{ const k=row.dataset.u;
      v[k]=row.querySelector('.tv-on').checked ? [+row.querySelector('.tv-from').value, +row.querySelector('.tv-to').value] : null; });
    onWrite(v); };
  pane.querySelectorAll('.tv-row').forEach(row=>{
    const lo=+row.dataset.lo, hi=+row.dataset.hi, on=row.querySelector('.tv-on');
    const f=row.querySelector('.tv-from'), t=row.querySelector('.tv-to'), a=row.querySelector('.tv-a'), b=row.querySelector('.tv-b');
    const clamp=(x)=>Math.max(lo,Math.min(hi,Math.round(+x||lo)));
    const set=(x,y)=>{ x=clamp(x); y=clamp(y); if(x>y){ const z=x; x=y; y=z; } f.value=a.value=x; t.value=b.value=y; };
    on.onchange=()=>{ row.classList.toggle('off',!on.checked); write(); };
    f.onchange=()=>{ set(f.value, t.value); write(); }; t.onchange=()=>{ set(f.value, t.value); write(); };
    a.oninput=()=>{ if(+a.value>+b.value) a.value=b.value; f.value=a.value; }; a.onchange=write;
    b.oninput=()=>{ if(+b.value<+a.value) b.value=a.value; t.value=b.value; }; b.onchange=write;
  });
}
