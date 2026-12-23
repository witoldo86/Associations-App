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


  /* Lecture automatique « robuste » : plusieurs tentatives (média pas encore prêt),
     repli en sourdine si le navigateur refuse le son, et — en dernier recours —
     un gros bouton ▶ (un clic de l'élève débloque toujours la lecture). */
  function startMedia(media, my, root) {
    const alive = () => my === seq && root.contains(media);
    let userPaused = false;
    media.addEventListener('pause', () => { if (media.dataset.autoTry === '1') return; userPaused = true; });
    media.setAttribute('playsinline', '');
    media.autoplay = true;

    function overlay(label, onClick) {
      const box = root.querySelector('.modal, .modal-image');
      if (!box || box.querySelector('.modal-autoplay-btn')) return null;
      if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'modal-autoplay-btn';
      b.textContent = label;
      b.style.cssText = 'position:absolute;left:50%;bottom:1rem;transform:translateX(-50%);z-index:40;' +
        'padding:.6rem 1.1rem;border:none;border-radius:999px;background:#2563eb;color:#fff;' +
        'font-size:1rem;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.3)';
      b.addEventListener('click', (e) => { e.stopPropagation(); onClick(b); });
      box.appendChild(b);
      return b;
    }

    function attempt(stage) {
      if (!alive() || userPaused || !media.paused) return;
      media.dataset.autoTry = '1';
      let p;
      try { p = media.play(); } catch (err) { p = Promise.reject(err); }
      const done = () => { setTimeout(() => { delete media.dataset.autoTry; }, 0); };
      if (!p || typeof p.then !== 'function') { done(); return; }
      p.then(done, (err) => {
        done();
        if (!alive()) return;
        if (!media.muted && stage < 2) {
          console.warn('[modal-options] lecture automatique avec le son refusée (' + (err && err.name) + ') — essai en sourdine.');
          media.muted = true;
          attempt(2);
          overlay('🔊 Activer le son', (b) => { media.muted = false; b.remove(); if (media.paused) media.play().catch(() => {}); });
        } else if (err && err.name !== 'AbortError') {
          console.warn('[modal-options] lecture automatique impossible (' + (err && err.name) + ').');
          overlay('▶ Lancer', (b) => { media.muted = false; b.remove(); media.play().catch(() => {}); });
        }
      });
    }

    attempt(1);
    ['loadedmetadata', 'canplay'].forEach((ev) => {
      media.addEventListener(ev, () => { if (media.paused) attempt(media.muted ? 2 : 1); }, { once: true });
    });
    media.addEventListener('playing', () => {
      const b = root.querySelector('.modal-autoplay-btn');
      if (b && !media.muted) b.remove();
    });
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
    if (media && o.autoplay) startMedia(media, my, root);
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
