/* js/course-style.js — panneau « STYLE DU PARCOURS » (à droite de l'espace prof)
   Style commun à toutes les activités qui ne personnalisent pas le leur : palette, couleurs,
   police, taille du texte, coins, papier peint commun. Écrit dans App.state.course().theme /
   course().wallpaper (voir state.js : activeTheme, themeIsOwn). */
(function () {
  const App = (window.App = window.App || {});
  (App.__v = App.__v || {}).courseStyle = 151;
  const esc = (s) => (App.utils && App.utils.escapeHtml) ? App.utils.escapeHtml(s) : String(s);
  const COLLAPSE_KEY = 'assoc3:csCollapsed';
  let panel = null;
  let raf = 0;

  function optsHtml(map, sel) {
    return Object.keys(map).map((k) =>
      '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(map[k].label) + '</option>').join('');
  }
  function paletteHtml(th) {
    const T = App.theme;
    const cur = Object.keys(T.PALETTES).find((k) => {
      const p = T.PALETTES[k];
      return String(th.primary).toLowerCase() === p.primary && String(th.bg).toLowerCase() === p.bg &&
             String(th.ink).toLowerCase() === p.ink;
    }) || '';
    return '<option value=""' + (cur ? '' : ' selected') + '>Personnalisé (réglage libre)</option>' +
      Object.keys(T.PALETTES).map((k) =>
        '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + esc(T.PALETTES[k].label) + '</option>').join('');
  }

  function render() {
    raf = 0;
    if (!panel || !App.state || !App.theme) return;
    const view = document.getElementById('view-teacher');
    if (!view || view.hidden) return;
    const T = App.theme;
    const th = App.state.courseTheme();
    const collapsed = document.body.classList.contains('cs-collapsed');
    panel.innerHTML =
      '<div class="cs-head"><span class="cs-title">Style du parcours</span>' +
      '<button type="button" class="cs-toggle" data-cs-toggle aria-expanded="' + (collapsed ? 'false' : 'true') + '" ' +
      'title="' + (collapsed ? 'Déplier' : 'Replier') + ' ce panneau">' + (collapsed ? '‹' : '›') + '</button></div>' +
      '<div class="cs-body">' +
      '<p class="hint">Style commun à toutes les activités. Une activité peut avoir le sien : onglet « Style de l’activité » (case « Personnaliser »).</p>' +
      '<div class="field"><label>Style de layout</label><select data-cs="palette">' + paletteHtml(th) + '</select></div>' +
      '<div class="inline inline-colors">' +
      '<div class="field field-auto"><label>Principale</label><input type="color" data-cs="primary" value="' + esc(th.primary) + '"></div>' +
      '<div class="field field-auto"><label>Fond</label><input type="color" data-cs="bg" value="' + esc(th.bg) + '"></div>' +
      '<div class="field field-auto"><label>Texte</label><input type="color" data-cs="ink" value="' + esc(th.ink) + '"></div>' +
      '</div>' +
      '<div class="field"><label>Police</label><select data-cs="font">' + optsHtml(T.FONTS, th.font) + '</select></div>' +
      '<div class="field"><label>Taille du texte</label><select data-cs="scale">' + optsHtml(T.SCALES, th.scale) + '</select></div>' +
      '<div class="field"><label>Coins</label><select data-cs="radius">' + optsHtml(T.RADII, th.radius) + '</select></div>' +
      '<div data-cs-wp></div>' +
      '</div>';
    const wp = panel.querySelector('[data-cs-wp]');
    if (wp && App.maquette && App.maquette.renderWallpaper) App.maquette.renderWallpaper(wp, { common: true });
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(render); }

  function init() {
    const view = document.getElementById('view-teacher');
    if (!view) return;
    panel = document.createElement('aside');
    panel.id = 'course-style';
    panel.setAttribute('aria-label', 'Style du parcours');
    view.insertAdjacentElement('afterend', panel);
    try { document.body.classList.toggle('cs-collapsed', localStorage.getItem(COLLAPSE_KEY) === '1'); } catch (e) { /* ignoré */ }

    panel.addEventListener('click', (e) => {
      if (!e.target.closest('[data-cs-toggle]')) return;
      const on = !document.body.classList.contains('cs-collapsed');
      document.body.classList.toggle('cs-collapsed', on);
      try { localStorage.setItem(COLLAPSE_KEY, on ? '1' : '0'); } catch (err) { /* ignoré */ }
      render();
    });
    panel.addEventListener('change', (e) => {
      const el = e.target.closest && e.target.closest('[data-cs]');
      if (!el) return;
      const T = App.theme;
      const get = (k) => { const n = panel.querySelector('[data-cs="' + k + '"]'); return n ? n.value : undefined; };
      const patch = { primary: get('primary'), bg: get('bg'), ink: get('ink'), font: get('font'), scale: get('scale'), radius: get('radius') };
      /* La palette ne s'applique que si c'est SON menu qui vient de changer. */
      if (el.dataset.cs === 'palette') {
        const p = T.PALETTES[el.value];
        if (p) { patch.primary = p.primary; patch.bg = p.bg; patch.ink = p.ink; }
      }
      App.state.setCourseTheme(patch);
      schedule();
    });
    App.state.onChange(schedule);
    new MutationObserver(schedule).observe(view, { attributes: true, attributeFilter: ['hidden'] });
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));
  else setTimeout(init, 0);
})();
