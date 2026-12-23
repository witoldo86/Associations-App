/* js/file-menu.js — menu « Fichier » de l'en-tête (espace prof)
   Regroupe : sauvegarder, publier pour la classe, ouvrir une séquence, résultats des
   élèves, libérer de l'espace, mode « dossier ressources » — et, à l'écart, « Tout effacer ».
   Les boutons gardent leurs identifiants : js/teacher.js continue de les piloter. */
(function () {
  function init() {
    const btn = document.getElementById('file-menu-btn');
    const panel = document.getElementById('file-menu-panel');
    if (!btn || !panel) return;
    const setOpen = (open) => {
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    btn.addEventListener('click', (e) => { e.stopPropagation(); setOpen(panel.hidden); });
    document.addEventListener('click', (e) => { if (!panel.hidden && !e.target.closest('#file-menu')) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { setOpen(false); btn.focus(); } });
    panel.addEventListener('click', (e) => {
      if (e.target.closest('.file-menu-item')) setTimeout(() => setOpen(false), 0);
    });
    const chk = document.getElementById('res-mode');
    if (chk && window.App && App.resources) {
      chk.checked = App.resources.enabled();
      chk.addEventListener('change', () => { App.resources.set(chk.checked); });
    }
    const sub = document.getElementById('res-sub');
    if (sub && window.App && App.resources) {
      sub.value = App.resources.subdir();
      sub.addEventListener('change', () => { sub.value = App.resources.setSubdir(sub.value); });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
