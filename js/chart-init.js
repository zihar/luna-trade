// decimalFoldThreshold: KLineCharts melipat nol beruntun (0.00024 → "0.0(3)24"); TV tak melipat → matikan efektif.
const chart = klinecharts.init('chart', {styles:darkStyles, decimalFoldThreshold:12, timezone:chartTZ, customApi:{formatDate:chartFormatDate}});
new ResizeObserver(()=>{ chart.resize(); try{updatePriceTimer();}catch(e){} try{repositionNewsMarkers();}catch(e){} }).observe($('#chart'));
// Jaring pengaman: setelah web-font siap, satu re-measure bersih (sumbu klinecharts diukur ulang dgn Inter final)
try{ if(document.fonts&&document.fonts.ready) document.fonts.ready.then(()=>{ try{ chart.resize(); }catch(e){} }); }catch(e){}

// klinecharts (OverlayStore.updatePointPosition) menempelkan `timestamp` bar TF yang sedang tampil ke
// setiap titik overlay ber-dataIndex tiap kali data ditambah (applyNewData, bar baru, forming bar).
// Bagi Luna itu merusak: titik ber-timestamp dianggap "terkunci waktu" (magnet) dan dipakai apa adanya
// lintas TF, sehingga waktu asli titik tertimpa waktu-buka candle TF kasar. Rect M15 10:00→14:00 jadi
// 23:00→23:00 setelah satu render di Daily (lebar nol → "hilang" di M15), dan titik Daily yang lewat
// Weekly mundur ke Jumat minggu sebelumnya (keluhan 2026-11-30). Anchor X titik indeks sudah diurus
// Luna sendiri (js/switch-tf.js, js/util.js), jadi yang dipertahankan dari klinecharts hanya
// pergeseran indeks saat history ditempel di kiri (load 'forward', js/history-load.js).
try{
  const os=chart.getChartStore().getOverlayStore();
  os.updatePointPosition=function(n, type){
    if(!(n>0) || type!=='forward') return;
    this._instances.forEach(list=>list.forEach(o=>o.points.forEach(p=>{
      if(p.timestamp==null && p.dataIndex!=null) p.dataIndex+=n;
    })));
  };
}catch(e){}
