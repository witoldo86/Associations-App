/* js/wallpaper.js — papier peint de la vue élève (v143)
   Une image de fond fixe, à l'opacité réglée par le prof, qui se prolonge
   « derrière » les zones à compléter (plateau, réserves, bacs, zones de
   puzzle, cartes de quizz) avec une opacité encore plus atténuée.
   Réglages : onglet « Style général » (papier peint commun du parcours ou
   propre à chaque activité) — voir App.state.wallpaper(). */
(function () {
  const App = (window.App = window.App || {});
  (App.__v = App.__v || {}).wallpaper = 143;

  const ZONES = 'body.student-mode.has-wallpaper :is(.board,.pool,.tri-zone,.tri-bin,.quizz-qcard,.quizz-start-card,.pz-zone)';
  const CSS =
    '#app-wallpaper{display:none;position:fixed;inset:0;z-index:-1;pointer-events:none;' +
    'opacity:var(--wp-op,.2);' +
    'background-image:var(--wp-url);background-position:var(--wp-pos,center);' +
    'background-size:var(--wp-size,cover);background-repeat:var(--wp-repeat,no-repeat);background-attachment:fixed}' +
    'body.has-wallpaper #app-wallpaper{display:block}' +
    'body.has-wallpaper main,body.has-wallpaper #view-student,body.has-wallpaper .student,' +
    'body.has-wallpaper .student-body,body.has-wallpaper .student-center{background:transparent}' +
    'body.has-wallpaper .wp-rel{position:relative}' +
    'body.student-mode.has-wallpaper :is(.board,.pool,.tri-zone,.tri-bin,.quizz-qcard,.quizz-start-card){position:relative}' +
    ZONES + '::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;' +
    'opacity:var(--wp-zone-op,.07);' +
    'background-image:var(--wp-url);background-position:var(--wp-pos,center);' +
    'background-size:var(--wp-size,cover);background-repeat:var(--wp-repeat,no-repeat);background-attachment:fixed}';

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  let layer = null;
  let retries = 0;
  /* Les zones qui ne sont PAS déjà positionnées reçoivent position:relative
     (nécessaire à la couche atténuée) ; celles qui le sont déjà (ex. zones
     du puzzle, placées en absolu) ne sont surtout pas modifiées — sinon leur
     mise en page était déplacée. */
  const ZONE_SEL = '.pz-zone';   // seules les zones du puzzle (placées en absolu) sont vérifiées une à une
  let markTimer = 0;
  function markZones() {
    markTimer = 0;
    if (!document.body.classList.contains('has-wallpaper')) return;
    document.querySelectorAll(ZONE_SEL).forEach((el) => {
      if (el.classList.contains('wp-rel')) return;
      if (window.getComputedStyle(el).position === 'static') el.classList.add('wp-rel');
    });
  }
  function scheduleMark() { if (!markTimer) markTimer = setTimeout(markZones, 50); }

  function ensureLayer() {
    if (layer && document.body.contains(layer)) return layer;
    layer = document.createElement('div');
    layer.id = 'app-wallpaper';
    layer.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(layer, document.body.firstChild);
    return layer;
  }
  /* Ne modifier la classe QUE si nécessaire : l'observateur de <body> se
     redéclencherait sinon à chaque écriture (boucle sans fin). */
  function off() { if (document.body.classList.contains('has-wallpaper')) document.body.classList.remove('has-wallpaper'); }

  function apply() {
    const body = document.body;
    if (!body) return;
    const w = (App.state && typeof App.state.wallpaper === 'function') ? App.state.wallpaper() : null;
    if (!w || !body.classList.contains('student-mode')) { off(); return; }
    const url = (App.media && typeof App.media.resolve === 'function') ? App.media.resolve(w.img) : w.img;
    if (!url) {
      /* Image du magasin de médias pas encore prête (rechargement de la page). */
      off();
      if (retries++ < 40) setTimeout(apply, 250);
      return;
    }
    retries = 0;
    ensureLayer();
    const root = document.documentElement.style;
    const base = Math.max(0, Math.min(100, Number(w.opacity))) / 100;
    const zone = Math.max(0, Math.min(100, Number(w.zone))) / 100;
    root.setProperty('--wp-url', 'url("' + String(url).replace(/"/g, '%22') + '")');
    root.setProperty('--wp-op', String(base));
    root.setProperty('--wp-zone-op', String(base * zone));
    if (w.mode === 'stretch') {
      root.setProperty('--wp-size', '100% 100%');
      root.setProperty('--wp-repeat', 'no-repeat');
      root.setProperty('--wp-pos', 'center');
    } else if (w.mode === 'tile') {
      root.setProperty('--wp-size', (Number(w.tile) || 200) + 'px auto');
      root.setProperty('--wp-repeat', 'repeat');
      root.setProperty('--wp-pos', 'top left');
    } else {
      root.setProperty('--wp-size', 'cover');
      root.setProperty('--wp-repeat', 'no-repeat');
      root.setProperty('--wp-pos', 'center');
    }
    if (!body.classList.contains('has-wallpaper')) body.classList.add('has-wallpaper');
    scheduleMark();
  }

  function init() {
    if (App.state && typeof App.state.onChange === 'function') App.state.onChange(apply);
    if (typeof MutationObserver === 'function') {
      new MutationObserver(apply).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    const view = document.getElementById('view-student');
    if (view && typeof MutationObserver === 'function') {
      /* Marquage SYNCHRONE (avant l'affichage) : un délai laissait la couche
         atténuée déborder un instant à chaque re-rendu (« éclair »). */
      new MutationObserver(markZones).observe(view, { childList: true, subtree: true });
    }
    apply();
    setTimeout(apply, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  App.wallpaper = { apply: apply };
})();
