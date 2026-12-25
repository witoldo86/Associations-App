/* js/nav.js — Navigation de l'élève réglée par le prof
   Quatre boutons : Tableau précédent (prev), Tableau suivant (next), Enregistrer mes réponses (save),
   Recommencer (reset). Réglage du PARCOURS (course.nav : seuls les boutons refusés sont notés)
   et réglage par ACTIVITÉ (config.nav : 'on' | 'off' par bouton ; absent = suit le parcours).
   Un bouton non autorisé reste visible mais grisé ; « Suivant » garde en plus sa règle habituelle
   (accessible quand l'activité est terminée ou que son temps est écoulé). */
(function () {
  const App = (window.App = window.App || {});
  (App.__v = App.__v || {}).nav = 151;
  const esc = (x) => App.utils.escapeHtml(x);
  const NAV = (App.nav = {});
  const KEYS = [['prev', 'Tableau précédent'], ['next', 'Tableau suivant'],
                ['save', 'Enregistrer mes réponses'], ['reset', 'Recommencer']];
  const IDS = {
    prev: ['s-nav-prev', 'qz-nav-prev', 'pz-nav-prev'],
    next: ['s-nav-next', 'qz-nav-next', 'pz-nav-next'],
    save: ['s-save', 'tri-save', 'quizz-save', 'puzzle-save'],
    reset: ['s-reset', 'tri-reset', 'quizz-reset', 'puzzle-reset', 'mem-reset']
  };
  const keyOfId = {};
  Object.keys(IDS).forEach((k) => IDS[k].forEach((id) => { keyOfId[id] = k; }));

  NAV.courseAllows = (key) => { const n = App.state.course().nav; return !(n && n[key] === false); };
  NAV.tableMode = (i, key) => {
    const t = App.state.tables()[i];
    const n = t && t.config && t.config.nav;
    const v = n && n[key];
    return (v === 'on' || v === 'off') ? v : 'inherit';
  };
  NAV.allowed = (key, i) => {
    const idx = (i == null) ? App.state.tableIndex() : i;
    const m = NAV.tableMode(idx, key);
    if (m === 'on') return true;
    if (m === 'off') return false;
    return NAV.courseAllows(key);
  };

  /* Applique le réglage aux boutons présents dans la vue élève. */
  function apply() {
    if (!App.state || !App.state.tables) return;
    const up = !!(App.student && App.student.isTimeUp && App.student.isTimeUp());
    Object.keys(IDS).forEach((k) => {
      const ok = NAV.allowed(k);
      IDS[k].forEach((id) => {
        const b = document.getElementById(id);
        if (!b) return;
        if (!ok) {
          if (!b.disabled) b.disabled = true;
          if (!b.dataset.navDenied) {
            b.dataset.navDenied = '1';
            b.dataset.navTitle = b.getAttribute('title') || '';
            b.title = 'D\u00e9sactiv\u00e9 par l\u2019enseignant';
            b.classList.add('s-nav-denied');
          }
          return;
        }
        if (b.dataset.navDenied) {
          delete b.dataset.navDenied;
          b.classList.remove('s-nav-denied');
          if (b.dataset.navTitle) b.title = b.dataset.navTitle; else b.removeAttribute('title');
          delete b.dataset.navTitle;
          if (k === 'reset') b.disabled = false;
        }
        /* Temps \u00e9coul\u00e9 : « Suivant » devient accessible m\u00eame si l'activit\u00e9 n'est pas finie. */
        if (k === 'next' && up && b.disabled) b.disabled = false;
      });
    });
  }
  NAV.apply = apply;

  /* Garde-fou : un clic sur un bouton refus\u00e9 ne fait jamais rien. */
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[id]');
    if (!b || !keyOfId[b.id] || !b.closest('#view-student')) return;
    if (!NAV.allowed(keyOfId[b.id])) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  function start() {
    const v = document.getElementById('view-student');
    if (!v || typeof MutationObserver !== 'function') return;
    new MutationObserver(apply).observe(v, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    if (App.state && App.state.onChange) App.state.onChange(() => setTimeout(apply, 0));
    setInterval(apply, 1000);          // filet de s\u00e9curit\u00e9 (fin de temps, changements de tableau)
    apply();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0));
  else setTimeout(start, 0);

  /* ----- Fen\u00eatres de r\u00e9glage ----- */
  NAV.openCourseDialog = function () {
    App.modal.open({
      title: 'Configurer la navigation \u2014 tout le parcours',
      html: '<form id="nav-form" novalidate onsubmit="return false">' +
        '<p class="hint">Cochez les boutons que l\u2019\u00e9l\u00e8ve peut utiliser. Un bouton d\u00e9coch\u00e9 reste visible mais gris\u00e9. ' +
        'Chaque activit\u00e9 peut ensuite d\u00e9cider autrement (bouton \u00ab Navigation \u00bb en haut de sa maquette).</p>' +
        KEYS.map((x) => '<label class="inline" style="display:flex;gap:.5rem;margin:.4rem 0"><input type="checkbox" data-nav-k="' + x[0] + '"' +
          (NAV.courseAllows(x[0]) ? ' checked' : '') + '> ' + esc(x[1]) + '</label>').join('') +
        '<p class="hint">\u00ab Tableau suivant \u00bb n\u2019est de toute fa\u00e7on accessible que lorsque l\u2019activit\u00e9 est termin\u00e9e ou que son temps est \u00e9coul\u00e9.</p>' +
        '<div class="form-actions"><button type="button" class="btn primary" id="nav-save">Enregistrer</button>' +
        '<button type="button" class="btn" data-close>Annuler</button></div></form>'
    });
    document.getElementById('nav-save').addEventListener('click', () => {
      const n = {};
      document.querySelectorAll('#nav-form [data-nav-k]').forEach((c) => { n[c.getAttribute('data-nav-k')] = c.checked; });
      App.state.course().nav = n;
      App.state.saveCourse();
      App.modal.close();
    });
  };

  NAV.openTableDialog = function () {
    const i = App.state.tableIndex();
    const label = App.state.tableLabel ? App.state.tableLabel(i) : 'cette activit\u00e9';
    const opt = (v, t, cur) => '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + t + '</option>';
    App.modal.open({
      title: 'Navigation de l\u2019\u00e9l\u00e8ve \u2014 ' + label,
      html: '<form id="nav-form" novalidate onsubmit="return false">' +
        '<p class="hint">Pour cette activit\u00e9 seulement. \u00ab Suivre le parcours \u00bb applique le r\u00e9glage g\u00e9n\u00e9ral (bouton \u00ab Configurer la navigation \u00bb du parcours).</p>' +
        KEYS.map((x) => {
          const cur = NAV.tableMode(i, x[0]);
          return '<div class="field" style="display:flex;gap:.6rem;align-items:center;margin:.4rem 0"><label style="min-width:12rem">' + esc(x[1]) + '</label>' +
            '<select data-nav-t="' + x[0] + '">' +
            opt('inherit', 'Suivre le parcours (' + (NAV.courseAllows(x[0]) ? 'accessible' : 'gris\u00e9') + ')', cur) +
            opt('on', 'Accessible', cur) + opt('off', 'Gris\u00e9', cur) + '</select></div>';
        }).join('') +
        '<div class="form-actions"><button type="button" class="btn primary" id="nav-save">Enregistrer</button>' +
        '<button type="button" class="btn" data-close>Annuler</button></div></form>'
    });
    document.getElementById('nav-save').addEventListener('click', () => {
      const cfg = App.state.config();
      const n = {};
      document.querySelectorAll('#nav-form [data-nav-t]').forEach((sel) => {
        if (sel.value === 'on' || sel.value === 'off') n[sel.getAttribute('data-nav-t')] = sel.value;
      });
      if (Object.keys(n).length) cfg.nav = n; else delete cfg.nav;
      App.state.persist();
      App.modal.close();
    });
  };

  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-act-nav]');
    if (!b) return;
    e.preventDefault();
    NAV.openTableDialog();
  });
})();
