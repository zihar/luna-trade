// ===================== Lipat rail kiri (ponsel) — ala TradingView mobile =====================
// Di ponsel rail kiri (panel + tool drawing) memakan 44px ≈ 11% lebar layar sepanjang waktu.
// Tombol « di dasar rail menyembunyikannya → chart selebar layar; tab » di tepi kiri chart
// membukanya lagi. Pilihan diingat (localStorage). Desktop tak terpengaruh: kedua tombol &
// kelas body.rail-folded hanya berefek di dalam @media ponsel (css/mobile.css).

const RAIL_FOLD_KEY = 'luna_railFolded';
function setRailFolded(folded){
  document.body.classList.toggle('rail-folded', !!folded);
  try{ localStorage.setItem(RAIL_FOLD_KEY, folded ? '1' : '0'); }catch(_){}
}
(function initRailFold(){
  let saved = null; try{ saved = localStorage.getItem(RAIL_FOLD_KEY); }catch(_){}
  if(saved === '1') document.body.classList.add('rail-folded');
  const fold = $('#railCollapse'), unfold = $('#railExpand');
  if(fold) fold.onclick = () => setRailFolded(true);
  if(unfold) unfold.onclick = () => setRailFolded(false);
})();
