// [alert-notify] Saat alert menyala: bunyi + kartu popup yang TETAP tampil sampai ditutup (ala TV).
//
// Kenapa ada: dulu satu-satunya tanda alert menyala adalah toast 3,8 dtk + Notification OS (yang
// izinnya cuma diminta di jalur klik-kanan). Alert-nya lalu langsung di-ack (dihapus) oleh
// alertPoll — jadi bila pengguna sedang tak menatap layar / tab lain, alert terasa "tak pernah
// nyala" padahal server sudah memicunya. TV: popup bertahan sampai di-dismiss + suara.
//
// Suara disintesis Web Audio (tanpa aset): AudioContext butuh gesture pengguna (autoplay policy),
// jadi dibuat & di-resume pada pointerdown/keydown pertama — alert yang datang sesudahnya bisa bunyi
// walau tab sedang di belakang.

const ALERT_SOUND_KEY='br_alertSound';   // '0' = mute; default bunyi
let _alertAudio=null;
function alertSoundOn(){ try{ return localStorage.getItem(ALERT_SOUND_KEY)!=='0'; }catch(_){ return true; } }
function setAlertSound(on){
  try{ localStorage.setItem(ALERT_SOUND_KEY, on?'1':'0'); }catch(_){}
  syncAlertSoundBtn();
  if(on) playAlertSound();   // pratinjau — sekaligus memastikan audio sudah ter-unlock
}
function alertAudioCtx(){
  if(_alertAudio) return _alertAudio;
  const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return null;
  try{ _alertAudio=new AC(); }catch(_){ _alertAudio=null; }
  return _alertAudio;
}
// unlock sekali pada gesture pertama (Chrome/Safari menahan AudioContext yang dibuat tanpa gesture)
function unlockAlertAudio(){
  const ctx=alertAudioCtx(); if(ctx && ctx.state==='suspended'){ try{ ctx.resume(); }catch(_){} }
}
['pointerdown','keydown'].forEach(ev=>window.addEventListener(ev, unlockAlertAudio, {capture:true, passive:true}));

// Chime tiga nada naik (C6–E6–G6) dgn ekor lonceng: sinus + harmonik ke-2 tipis, envelope cepat-
// naik/pelan-turun. Diputar DUA kali berjeda supaya tak terlewat. Kembalikan true bila terjadwal.
let _alertSoundCount=0;   // dipakai tes (jumlah chime yang dijadwalkan)
function playAlertSound(){
  if(!alertSoundOn()) return false;
  const ctx=alertAudioCtx(); if(!ctx) return false;
  try{ if(ctx.state==='suspended') ctx.resume(); }catch(_){}
  try{
    const out=ctx.createGain(); out.gain.value=0.22; out.connect(ctx.destination);
    const t0=ctx.currentTime+0.02;
    [0, 0.9].forEach(rep=>{
      [1046.5, 1318.5, 1568].forEach((f,i)=>{
        const st=t0+rep+i*0.13;
        [[f,1],[f*2,0.18]].forEach(([fr,amp])=>{
          const o=ctx.createOscillator(), g=ctx.createGain();
          o.type='sine'; o.frequency.value=fr;
          g.gain.setValueAtTime(0.0001, st);
          g.gain.exponentialRampToValueAtTime(amp, st+0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, st+0.75);
          o.connect(g); g.connect(out); o.start(st); o.stop(st+0.8);
        });
      });
    });
    _alertSoundCount++;
    return true;
  }catch(_){ return false; }
}

// Minta izin Notification OS dari gesture pengguna (membuat alert = saat yang wajar untuk bertanya).
function askAlertNotifPerm(){
  if(typeof Notification!=='undefined' && Notification.permission==='default'){ try{ Notification.requestPermission(); }catch(_){} }
}

// Kartu popup alert: menumpuk di kanan-bawah, bertahan sampai ✕ / Dismiss all.
const ALERT_POP_MAX=5;
const ALERT_BELL_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
function showAlertPopup(msg, opts){
  opts=opts||{};
  let stack=$('#alertPopStack');
  if(!stack){ stack=document.createElement('div'); stack.id='alertPopStack'; stack.setAttribute('role','alert'); document.body.appendChild(stack); }
  const card=document.createElement('div'); card.className='alert-pop';
  const tm=new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit'});
  card.innerHTML='<div class="apop-ic">'+ALERT_BELL_SVG+'</div>'
    +'<div class="apop-body"><div class="apop-head"><span class="apop-title"></span><span class="apop-time"></span></div><div class="apop-msg"></div></div>'
    +'<button class="apop-x" type="button" aria-label="Dismiss" title="Dismiss">✕</button>';
  card.querySelector('.apop-title').textContent=opts.title||'Alert';
  card.querySelector('.apop-time').textContent=tm;
  card.querySelector('.apop-msg').textContent=msg;
  card.querySelector('.apop-x').onclick=()=>{ card.remove(); syncAlertPopStack(); };
  stack.prepend(card);
  const cards=stack.querySelectorAll('.alert-pop'); for(let i=ALERT_POP_MAX;i<cards.length;i++) cards[i].remove();   // terlama dibuang
  syncAlertPopStack();
  return card;
}
// tombol "Dismiss all" hanya saat ≥2 kartu; stack kosong → dibuang
function syncAlertPopStack(){
  const stack=$('#alertPopStack'); if(!stack) return;
  const n=stack.querySelectorAll('.alert-pop').length;
  let all=stack.querySelector('.apop-all');
  if(n<2){ if(all) all.remove(); }
  else if(!all){ all=document.createElement('button'); all.type='button'; all.className='apop-all'; all.textContent='Dismiss all';
    all.onclick=()=>stack.remove(); stack.appendChild(all); }
  if(!n) stack.remove();
}

// Satu pintu untuk alert yang menyala (live dari server maupun simulasi replay).
function notifyAlertFired(msg, opts){
  opts=opts||{};
  try{ if(typeof Notification!=='undefined' && Notification.permission==='granted') new Notification('Luna Trade — Alert', {body:msg}); }catch(_){}
  showAlertPopup(msg, opts);
  playAlertSound();
}

// Tombol lonceng di header panel Alerts: on/off suara.
function syncAlertSoundBtn(){
  const b=$('#alertSoundBtn'); if(!b) return;
  const on=alertSoundOn();
  b.classList.toggle('off', !on);
  b.setAttribute('aria-pressed', on?'true':'false');
  b.title=on?'Alert sound: on (click to mute)':'Alert sound: off (click to unmute)';
}
if($('#alertSoundBtn')){ $('#alertSoundBtn').onclick=()=>setAlertSound(!alertSoundOn()); syncAlertSoundBtn(); }
