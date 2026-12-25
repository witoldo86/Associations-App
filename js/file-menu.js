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
    const folders = document.getElementById('res-folders');
    const list = document.getElementById('res-sub-list');
    const subInput = document.getElementById('res-sub');
    const refreshFolders = () => {
      if (!window.App || !App.resources || !folders) return;
      const used = App.resources.usedFolders();
      const cur = App.resources.subdir();
      const names = Array.from(used.keys()).sort((a, b) => a.localeCompare(b, 'fr'));
      folders.innerHTML = names.length
        ? '<span class="file-menu-folders-t">Dossiers utilisés dans la séquence :</span>' +
          names.map((n) => '<button type="button" class="res-chip' + (n === cur ? ' is-on' : '') + '" data-sub="' + encodeURIComponent(n) + '">' +
            (n ? n.replace(/[&<>"]/g, '') : '(racine)') + ' <b>' + used.get(n) + '</b></button>').join('')
        : '<span class="file-menu-folders-t">Aucun chemin « ressources/… » dans la séquence pour l\u2019instant.</span>';
      if (list) list.innerHTML = names.filter(Boolean).map((n) => '<option value="' + n.replace(/[&<>"]/g, '') + '"></option>').join('');
    };
    if (folders) folders.addEventListener('click', (e) => {
      const c = e.target.closest('[data-sub]');
      if (!c || !App.resources) return;
      const v = App.resources.setSubdir(decodeURIComponent(c.dataset.sub));
      if (subInput) subInput.value = v;
      refreshFolders();
    });
    document.addEventListener('resources:subdir', refreshFolders);
    const browse = document.getElementById('res-browse');
    if (browse && window.App && App.resources && App.resources.canBrowse()) {
      browse.hidden = false;
      browse.addEventListener('click', () => App.resources.browse({}));
    }
    btn.addEventListener('click', (e) => { e.stopPropagation(); if (panel.hidden) refreshFolders(); setOpen(panel.hidden); });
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
      sub.addEventListener('change', () => { sub.value = App.resources.setSubdir(sub.value); document.dispatchEvent(new CustomEvent('resources:subdir')); });
    }
  }
  /* Essai de layout : enchaînement à gauche (réglage mémorisé, activé par défaut). */
  function initSeqLeft() {
    const KEY = 'assoc3:seqLeft';
    const on = () => { try { return localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } };
    const apply = () => document.body.classList.toggle('seq-left', on());
    apply();
    /* Repli de la colonne « Parcours d'activités » (réglage mémorisé). */
    const COL_KEY = 'assoc3:seqCollapsed';
    try { document.body.classList.toggle('seq-collapsed', localStorage.getItem(COL_KEY) === '1'); } catch (e) { /* ignoré */ }
    document.addEventListener('click', (e) => {
      if (!e.target.closest || !e.target.closest('[data-seq-toggle]')) return;
      const on = !document.body.classList.contains('seq-collapsed');
      document.body.classList.toggle('seq-collapsed', on);
      try { localStorage.setItem(COL_KEY, on ? '1' : '0'); } catch (err) { /* ignoré */ }
    });
    const chk = document.getElementById('seq-left-mode');
    if (chk) {
      chk.checked = on();
      chk.addEventListener('change', () => { try { localStorage.setItem(KEY, chk.checked ? '1' : '0'); } catch (e) { /* ignoré */ } apply(); });
    }
    /* Hauteur de l'en-tête (la colonne de gauche se cale dessous, même après défilement). */
    const hdr = document.querySelector('.app-header');
    const setH = () => {
      const b = hdr ? Math.max(0, Math.ceil(hdr.getBoundingClientRect().bottom)) : 0;
      document.documentElement.style.setProperty('--app-header-h', b + 'px');
    };
    setH();
    window.addEventListener('scroll', setH, { passive: true });
    window.addEventListener('resize', setH);
    if (hdr && typeof ResizeObserver !== 'undefined') new ResizeObserver(setH).observe(hdr);
  }
  function initAll() { init(); initSeqLeft(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAll); else initAll();
})();
