// ===================== Template gaya objek gambar (menu klik kanan › Template) — ala TradingView =====================
// Perilaku TV (riset 2026-11-29, drawing-tools-gap-backlog "Ronde 3" R5):
//   - submenu: "Save as…" · "Apply default" | daftar template (klik = terapkan). Template PER JENIS TOOL.
//   - "Save as…" → dialog "Save drawing template", label "New template name", Cancel / Save (Save mati saat
//     kosong). Nama sama = timpa.
//   - hapus: hover nama → ikon tempat sampah → konfirmasi "Delete this template?".
//   - isi template: gaya DAN teks objek. "Apply default" = gaya pabrik, teks DIBIARKAN.
//   - disimpan di SERVER per akun (/api/drawing-templates, api.go) → ikut pindah perangkat.
//   - dialog Settings: dropdown "Template" kiri bawah — "Save as…" · "Apply defaults" | daftar.
//
// Data template (opaque bagi server): {style:{…objStyle}, text?:string}. Teks hanya dibawa bila objeknya
// punya teks (objText). fib3 menyimpan teksnya di objStyle.textBody, jadi ia ikut lewat `style`.
let drawTplCache=null;   // {tool:[{name, data}]} sesudah dimuat; null = belum
function drawTplGroup(list){
  const out={}; (list||[]).forEach(t=>{ if(!t||typeof t.tool!=='string'||typeof t.name!=='string') return;
    (out[t.tool]=out[t.tool]||[]).push({name:t.name, data:(t.style&&typeof t.style==='object')?t.style:{}}); });
  Object.values(out).forEach(a=>a.sort((x,y)=>x.name.localeCompare(y.name)));
  return out;
}
async function drawTplLoad(){
  try{ const r=await fetch('/api/drawing-templates'); if(!r.ok) return false;
    const d=await r.json(); drawTplCache=drawTplGroup(d&&d.templates); return true; }catch(_){ return false; }
}
function drawTplList(tool){ return (drawTplCache&&drawTplCache[tool])||[]; }
function drawTplDataOf(o){
  const d={style:JSON.parse(JSON.stringify(objStyle[o.id]||{}))};
  delete d.style.fibAlert;   // pilihan level alert Fib milik objek ini, bukan gaya (js/draw-alert.js)
  const t=objText(o); if(o.name!=='fib3' && t) d.text=t;
  return d;
}
async function drawTplSave(tool, name, data){
  name=String(name||'').trim(); if(!name) return false;
  try{ const r=await fetch('/api/drawing-templates',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({tool, name, style:data})});
    if(!r.ok){ const e=await r.json().catch(()=>({})); toast(e.error||'Could not save the template.','error'); return false; }
  }catch(_){ toast('Could not connect to the server','error'); return false; }
  const all=drawTplCache||(drawTplCache={}), list=(all[tool]||[]).filter(t=>t.name!==name);
  list.push({name, data:JSON.parse(JSON.stringify(data))}); list.sort((a,b)=>a.name.localeCompare(b.name)); all[tool]=list;
  return true;
}
async function drawTplDelete(tool, name){
  try{ const r=await fetch('/api/drawing-templates/delete',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({tool, name})});
    if(!r.ok){ toast('Could not delete the template.','error'); return false; }
  }catch(_){ toast('Could not connect to the server','error'); return false; }
  if(drawTplCache&&drawTplCache[tool]) drawTplCache[tool]=drawTplCache[tool].filter(t=>t.name!==name);
  return true;
}
// Terapkan: gaya objek diganti UTUH (kunci yang tak ada di template kembali ke default tool); teks ikut
// bila template membawanya. Satu langkah undo, tersimpan (setObjStyle → scheduleSaveDraws).
function drawTplApply(id, data){
  const o=chart.getOverlayById(id); if(!o || blockedByLock(id)) return false;
  const st=(data&&data.style&&typeof data.style==='object')?data.style:{};
  const fa=objStyle[id]&&objStyle[id].fibAlert;   // level alert Fib bukan gaya → tak ikut diganti
  // teks level Fib hanya diganti bila template membawanya (js/fib-level-text.js)
  const hasTxt=(L)=>Array.isArray(L)&&L.some(l=>l&&l.text);
  const lv=FIB_TOOLS[o.name] && hasTxt(fibLevelsOf(o)) && !hasTxt(st.fibLevels)
    ? keepFibTexts(o, normFibLevels(st.fibLevels)||fibDefaultFor(o)) : null;
  Object.keys(objStyle[id]||{}).forEach(k=>delete objStyle[id][k]);
  if(data && typeof data.text==='string' && o.name!=='fib3') setObjText(o, data.text);
  const nx=JSON.parse(JSON.stringify(st)); delete nx.fibAlert; if(fa) nx.fibAlert=fa; if(lv) nx.fibLevels=lv;
  setObjStyle(id, nx);
  try{ objTreeDirty(); }catch(_){}
  return true;
}
// Default = gaya PABRIK tool; teks dibiarkan (TV). Fib → level pabrik; Long/Short men-snapshot setelan.
function drawTplApplyDefault(id){
  const o=chart.getOverlayById(id); if(!o || blockedByLock(id)) return false;
  const keep=(o.name==='fib3' && objStyle[id] && objStyle[id].textBody!=null) ? {textBody:objStyle[id].textBody} : {};
  if(objStyle[id] && objStyle[id].fibAlert) keep.fibAlert=objStyle[id].fibAlert;   // bukan gaya (js/draw-alert.js)
  if(FIB_TOOLS[o.name]) keep.fibLevels=keepFibTexts(o,defaultFibLevels(o));   // teks level = teks, bukan gaya
  objStyle[id]={};
  setObjStyle(id, keep);
  try{ snapshotFibSettings(o); }catch(_){}
  try{ snapshotPosSettings(o); }catch(_){}
  try{ objTreeDirty(); }catch(_){}
  return true;
}
function drawTplEsc(s){ return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// Dialog kecil (kerangka .dmodal spt miniConfirm, js/positions-onchart.js): input nama ATAU konfirmasi.
let drawTplDlg=null;
function drawTplDialog({title, body, input, okLabel, onOk}){
  if(!drawTplDlg){ drawTplDlg=document.createElement('div'); drawTplDlg.className='dmodal-scrim live tpl-dlg'; document.body.appendChild(drawTplDlg); }
  drawTplDlg.innerHTML=`<div class="dmodal pc-box" role="dialog" aria-modal="true" aria-label="${drawTplEsc(title)}">`
    +`<div class="dm-head"><span class="dm-title">${drawTplEsc(title)}</span><button class="dm-x tpl-x" title="Cancel" aria-label="Cancel">✕</button></div>`
    +`<div class="dm-body">${input?`<label class="pc-msg" for="tplName">${drawTplEsc(input)}</label>`
      +`<input id="tplName" class="tpl-name" type="text" maxlength="40" autocomplete="off" style="width:100%;margin-top:8px">`
      :`<div class="pc-msg">${drawTplEsc(body)}</div>`}</div>`
    +`<div class="dm-foot"><button class="tpl-no">Cancel</button><button class="tpl-yes pc-yes">${drawTplEsc(okLabel)}</button></div></div>`;
  const inp=drawTplDlg.querySelector('#tplName'), yes=drawTplDlg.querySelector('.tpl-yes');
  const hide=()=>drawTplDlg.classList.remove('show');
  const ok=()=>{ const v=inp?inp.value.trim():true; if(!v) return; hide(); onOk(v); };
  drawTplDlg.querySelector('.tpl-no').onclick=hide; drawTplDlg.querySelector('.tpl-x').onclick=hide;
  yes.onclick=ok;
  drawTplDlg.onkeydown=(e)=>{ e.stopPropagation(); if(e.key==='Enter') ok(); else if(e.key==='Escape') hide(); };
  drawTplDlg.onmousedown=e=>{ if(e.target===drawTplDlg) hide(); };
  if(inp){ const sync=()=>{ yes.disabled=!inp.value.trim(); }; inp.oninput=sync; sync(); }
  drawTplDlg.classList.add('show'); (inp||yes).focus();
}

// Item template untuk objek `o`. plural=true → label dialog Settings ("Apply defaults").
// after() dipanggil sesudah template diterapkan (dialog Settings menggambar ulang panelnya).
function drawTplItems(o, {plural=false, after=null}={}){
  const id=o.id, tool=o.name, locked=isLocked(id), done=()=>{ if(after) after(); };
  const items=[
    {label:'Save as…', fn:()=>drawTplDialog({title:'Save drawing template', input:'New template name', okLabel:'Save',
      onOk:async (name)=>{ const c=chart.getOverlayById(id)||o; if(await drawTplSave(tool, name, drawTplDataOf(c))) toast(`Template "${name}" saved.`,'success'); }})},
    {label:plural?'Apply defaults':'Apply default', disabled:locked, fn:()=>{ if(drawTplApplyDefault(id)) done(); }},
  ];
  const list=drawTplList(tool);
  if(list.length) items.push({sep:true});
  list.forEach(t=>items.push({label:drawTplEsc(t.name), disabled:locked, fn:()=>{ if(drawTplApply(id, t.data)) done(); },
    del:()=>drawTplDialog({title:'Delete this template?', body:`This will permanently delete your "${t.name}" drawing template.`, okLabel:'Delete',
      onOk:()=>drawTplDelete(tool, t.name)})}));
  return items;
}
// Submenu "Template" di menu klik kanan objek (js/draw-obj-menu.js).
function drawTplMenu(o){ return {label:'Template', sub:drawTplItems(o)}; }
// Dimuat dari bootApp (js/boot.js), BUKAN saat modul dimuat: sebelum gerbang auth pengunjung baru
// mendapat 401 merah di console (docs/bug-backlog.md B4).
