/* js/modal-options.js — options d'ouverture des fenêtres (v149)
   Pour chaque contenu (module, panneau d'info, étape de transition), le prof
   peut décider : lecture automatique de la vidéo / du son à l'ouverture,
   fermeture automatique à la fin de la vidéo / du son, durée d'ouverture
   (sans limite par défaut, y compris pour une fenêtre sans média).
   Format : { autoplay: bool, autoClose: bool, sec: nombre de secondes (0 = illimité) }.
   Ce fichier enveloppe App.modal.open / openImage / close : aucun autre code
   de fenêtre n'a à être modifié. À charger APRÈS js/modal.js. */
(function () {
  const App = (window.App = window.App || {});
  (App.__v = App.__v || {}).modalOptions = 149;
  const base = App.modal;
  if (!base) return;

  let pending = null;      // options armées pour la PROCHAINE ouverture
  let seq = 0;             // identifie la fenêtre courante (annule les minuteurs périmés)
  let timers = [];
  let bar = null;

  function norm(o) {
    if (!o || typeof o !== 'object') return null;
    const sec = Math.max(0, Math.min(3600, Math.round(Number(o.sec) || 0)));
    const out = { autoplay: !!o.autoplay, autoClose: !!o.autoClose, sec };
    return (out.autoplay || out.autoClose || out.sec > 0) ? out : null;
  }
  function clearAll() {
    seq++;
    timers.forEach(clearTimeout);
    timers = [];
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
    bar = null;
  }

  function apply(o, opts) {
    const my = ++seq;
    const root = base.root;
    if (!root) return;
    const closeNow = () => {
      if (my !== seq) return;
      if (opts && typeof opts.onAutoClose === 'function') opts.onAutoClose();
      else base.close();
    };
    const media = root.querySelector('video, audio');
    if (media && o.autoplay) {
      const p = media.play();
      if (p && typeof p.catch === 'function') {
        /* Le navigateur peut refuser une lecture avec le son : repli en sourdine. */
        p.catch(() => {
          media.muted = true;
          const q = media.play();
          if (q && typeof q.catch === 'function') q.catch(() => {});
        });
      }
    }
    if (media && o.autoClose) media.addEventListener('ended', closeNow, { once: true });
    if (o.sec > 0) {
      timers.push(setTimeout(closeNow, o.sec * 1000));
      const box = root.querySelector('.modal, .modal-image');
      if (box) {
        if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
        bar = document.createElement('div');
        bar.className = 'modal-timer';
        bar.setAttribute('aria-hidden', 'true');
        bar.style.cssText = 'position:absolute;left:0;right:0;top:0;height:4px;background:#2563eb;opacity:.7;' +
          'transform-origin:left center;transform:scaleX(1);z-index:30;pointer-events:none;' +
          'transition:transform ' + o.sec + 's linear';
        box.appendChild(bar);
        requestAnimationFrame(() => requestAnimationFrame(() => { if (bar) bar.style.transform = 'scaleX(0)'; }));
      }
    }
  }

  function wrap(name) {
    const orig = base[name];
    if (typeof orig !== 'function') return;
    base[name] = function (...args) {
      const opts = (name === 'open') ? args[0] : null;
      const o = norm((opts && opts.modalOpts) || pending);
      pending = null;
      const r = orig.apply(base, args);      // (orig appelle this.close() → minuteurs précédents annulés)
      if (o) apply(o, opts);
      return r;
    };
  }
  wrap('open');
  wrap('openImage');
  const origClose = base.close;
  base.close = function () { clearAll(); return origClose.apply(base, arguments); };

  App.modalOpts = {
    norm,
    /* Arme les options pour l'ouverture réalisée DANS fn (synchrone). */
    withOpts(o, fn) {
      pending = o || null;
      try { return fn(); } finally { pending = null; }
    },
    /* Bloc de formulaire (espace prof). prefix : « mf » (module), « tr » (étape). */
    fieldsHtml(prefix, o) {
      const v = norm(o) || { autoplay: false, autoClose: false, sec: 0 };
      const id = (s) => prefix + '-mo-' + s;
      return '<fieldset class="module-fieldset" id="' + id('box') + '"><legend>Ouverture de la fenêtre</legend>' +
        '<label class="inline" style="gap:.45rem"><input type="checkbox" id="' + id('auto') + '"' + (v.autoplay ? ' checked' : '') +
        '> Lancer automatiquement la vidéo ou le son à l\u2019ouverture</label>' +
        '<label class="inline" style="gap:.45rem"><input type="checkbox" id="' + id('end') + '"' + (v.autoClose ? ' checked' : '') +
        '> Fermer la fenêtre à la fin de la vidéo ou du son</label>' +
        '<label class="inline" style="gap:.45rem">Durée d\u2019ouverture <input type="number" id="' + id('sec') +
        '" min="1" max="3600" step="1" style="width:5.5rem" placeholder="illimitée" value="' + (v.sec > 0 ? v.sec : '') +
        '"> secondes (vide = pas de limite ; vaut aussi pour une fenêtre sans média)</label>' +
        '<span class="hint">La fenêtre se ferme au premier des deux événements (fin du média ou durée). ' +
        'Une barre fine en haut de la fenêtre montre le temps restant. Ouvrir une question annule la fermeture automatique.</span>' +
        '</fieldset>';
    },
    read(prefix) {
      const g = (s) => document.getElementById(prefix + '-mo-' + s);
      if (!g('auto')) return null;
      return norm({ autoplay: g('auto').checked, autoClose: g('end').checked, sec: Number(g('sec').value) || 0 });
    }
  };
})();
