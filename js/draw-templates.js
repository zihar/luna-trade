// ===================== Template gaya objek gambar (menu klik kanan › Template) — ala TradingView =====================
// Template = salinan objStyle (js/draw-style.js) sebuah objek, bernama, PER TOOL: Template Trend Line
// hanya ditawarkan ke Trend Line. Isinya gaya saja — warna/tebal/garis, isi, gaya teks, level Fib,
// setelan Long/Short — bukan geometri dan bukan teks objek (extendData).
//
// Disimpan di localStorage per PENGGUNA (pola kunci drawsKey, js/draw-persist.js), lintas instrumen.
// Belum disinkron ke server: template adalah preferensi perangkat, bukan data chart.
//
// Menu: daftar template tool itu (klik = terapkan) · "Save Drawing Template As…" · "Apply Default
// Drawing Template". Menyimpan dgn nama yang sudah ada = menimpa (TV sama). Menerapkan = satu langkah
// undo & tersimpan seperti ubah gaya lewat modal Settings.
const DRAW_TPL_MAX_NAME=40;
function drawTplKey(){ return 'br_drawTpl_'+(authUid||'anon'); }
function drawTplAll(){
  try{ const v=JSON.parse(localStorage.getItem(drawTplKey())||'{}'); return (v&&typeof v==='object'&&!Array.isArray(v))?v:{}; }
  catch(_){ return {}; }
}
function drawTplList(tool){ const a=drawTplAll()[tool]; return Array.isArray(a)?a.filter(t=>t&&typeof t.name==='string'&&t.style&&typeof t.style==='object'):[]; }
function drawTplSave(tool, name, style){
  name=String(name||'').trim().slice(0,DRAW_TPL_MAX_NAME); if(!name) return false;
  const all=drawTplAll(), list=drawTplList(tool).filter(t=>t.name!==name);
  list.push({name, style:JSON.parse(JSON.stringify(style||{}))});
  list.sort((a,b)=>a.name.localeCompare(b.name));
  all[tool]=list;
  try{ localStorage.setItem(drawTplKey(), JSON.stringify(all)); }catch(_){ return false; }
  return true;
}
// Gaya objek diganti UTUH (bukan digabung): kunci yang tak ada di template kembali ke default tool.
function drawTplApply(id, style){
  const o=chart.getOverlayById(id); if(!o || blockedByLock(id)) return false;
  Object.keys(objStyle[id]||{}).forEach(k=>delete objStyle[id][k]);
  setObjStyle(id, JSON.parse(JSON.stringify(style||{})));
  try{ objTreeDirty(); }catch(_){}
  return true;
}
// Default = gaya bawaan tool; Fib & Long/Short men-snapshot ulang default saat ini (spt objek baru).
function drawTplApplyDefault(id){
  const o=chart.getOverlayById(id); if(!o || blockedByLock(id)) return false;
  objStyle[id]={};
  setObjStyle(id, {});
  try{ snapshotFibSettings(o); }catch(_){}
  try{ snapshotPosSettings(o); }catch(_){}
  try{ objTreeDirty(); }catch(_){}
  return true;
}
function drawTplEsc(s){ return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// Dialog nama template (kerangka .dmodal spt miniConfirm, js/positions-onchart.js).
let drawTplDlg=null;
function drawTplPrompt(tool, onOk){
  if(!drawTplDlg){ drawTplDlg=document.createElement('div'); drawTplDlg.className='dmodal-scrim live tpl-dlg'; document.body.appendChild(drawTplDlg); }
  drawTplDlg.innerHTML=`<div class="dmodal pc-box" role="dialog" aria-modal="true" aria-label="Save drawing template">`
    +`<div class="dm-head"><span class="dm-title">Save drawing template</span><button class="dm-x tpl-x" title="Cancel" aria-label="Cancel">✕</button></div>`
    +`<div class="dm-body"><label class="pc-msg" for="tplName">Template name</label>`
    +`<input id="tplName" class="tpl-name" type="text" maxlength="${DRAW_TPL_MAX_NAME}" autocomplete="off" style="width:100%;margin-top:8px"></div>`
    +`<div class="dm-foot"><button class="tpl-no">Cancel</button><button class="tpl-yes pc-yes">Save</button></div></div>`;
  const inp=drawTplDlg.querySelector('#tplName'), yes=drawTplDlg.querySelector('.tpl-yes');
  const hide=()=>drawTplDlg.classList.remove('show');
  const ok=()=>{ const v=inp.value.trim(); if(!v) return; hide(); onOk(v); };
  const sync=()=>{ yes.disabled=!inp.value.trim(); };
  drawTplDlg.querySelector('.tpl-no').onclick=hide; drawTplDlg.querySelector('.tpl-x').onclick=hide;
  yes.onclick=ok;
  inp.oninput=sync;
  inp.onkeydown=(e)=>{ e.stopPropagation(); if(e.key==='Enter') ok(); else if(e.key==='Escape') hide(); };
  drawTplDlg.onmousedown=e=>{ if(e.target===drawTplDlg) hide(); };
  sync(); drawTplDlg.classList.add('show'); inp.focus();
}

// Submenu "Template" untuk objek `o` (js/draw-obj-menu.js).
function drawTplMenu(o){
  const id=o.id, tool=o.name, locked=isLocked(id);
  const sub=drawTplList(tool).map(t=>({label:drawTplEsc(t.name), disabled:locked, fn:()=>drawTplApply(id, t.style)}));
  if(sub.length) sub.push({sep:true});
  sub.push({label:'Save Drawing Template As…', fn:()=>drawTplPrompt(tool, name=>{
    const ok=drawTplSave(tool, name, objStyle[id]||{});
    toast(ok?`Template "${name}" saved.`:'Could not save the template.', ok?'success':'error'); })});
  sub.push({label:'Apply Default Drawing Template', disabled:locked, fn:()=>drawTplApplyDefault(id)});
  return {label:'Template', sub};
}
