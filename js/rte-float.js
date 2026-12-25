/* js/rte-float.js — barre d'édition du texte enrichi en FENÊTRE VOLANTE
   La barre (zone texte à gauche, zone image à droite) n'apparaît que lorsqu'on clique dans un éditeur,
   près de lui ; elle se déplace par sa poignée et se referme au clic ailleurs. La barre reste à sa
   place dans le DOM (position:fixed) : tous les gestionnaires existants continuent de fonctionner.
   Si ce fichier n'est pas chargé, les barres s'affichent comme avant (la classe body.rte-floating
   n'est posée que par ce script). */
(function () {
  const doc = document;
  let active = null;        // barre actuellement affichée
  let editor = null;        // éditeur visé
  let timer = 0;
  const saved = new WeakMap();   // position choisie par l'utilisateur (par barre)

  function toolbarFor(ed) {
    const rte = ed.closest('.rte');
    let tb = rte && rte.querySelector('.rte-toolbar');
    if (tb) return tb;
    const scope = ed.closest('.modal, form') || doc;
    return scope.querySelector('.rte-shared .rte-toolbar');
  }

  function place(tb, ed) {
    const s = saved.get(tb);
    const w = tb.offsetWidth, h = tb.offsetHeight;
    let left, top;
    if (s) { left = s.left; top = s.top; }
    else {
      const r = ed.getBoundingClientRect();
      left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
      top = r.top - h - 8;
      if (top < 8) top = Math.min(Math.max(8, window.innerHeight - h - 8), r.bottom + 8);
    }
    tb.style.left = left + 'px';
    tb.style.top = top + 'px';
    /* Compense un éventuel ancêtre transformé (le « fixed » serait alors relatif à lui). */
    const b = tb.getBoundingClientRect();
    const dx = left - b.left, dy = top - b.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      tb.style.left = (left + dx) + 'px';
      tb.style.top = (top + dy) + 'px';
    }
  }

  function imageState(tb, ed) {
    if (!tb || !ed) return;
    const imgs = ed.querySelectorAll('img');
    const has = !!ed.querySelector('img.rte-img-sel') || imgs.length === 1;
    tb.querySelectorAll('[data-img-align], [data-img-size]').forEach((c) => { c.disabled = !has; });
    const zone = tb.querySelector('.rte-tb-img');
    if (zone) zone.classList.toggle('is-idle', !has);
  }

  function show(ed) {
    const tb = toolbarFor(ed);
    if (!tb) return;
    if (active && active !== tb) hide();
    active = tb; editor = ed;
    tb.classList.add('rte-float-on');
    place(tb, ed);
    imageState(tb, ed);
    clearInterval(timer);
    timer = setInterval(() => {
      if (!active || !doc.contains(active) || !doc.contains(editor)) { hide(); return; }
      imageState(active, editor);
    }, 400);
  }

  function hide() {
    clearInterval(timer);
    if (active) active.classList.remove('rte-float-on');
    active = null; editor = null;
  }

  doc.addEventListener('focusin', (e) => {
    const ed = e.target.closest && e.target.closest('.rte-editor');
    if (ed) { show(ed); return; }
    if (active && !(e.target.closest && e.target.closest('.rte-toolbar'))) hide();
  });

  doc.addEventListener('click', (e) => {
    const ed = e.target.closest && e.target.closest('.rte-editor');
    if (ed) { if (active) imageState(active, editor); }
  });

  doc.addEventListener('pointerdown', (e) => {
    if (!active) return;
    const t = e.target;
    if (t.closest && (t.closest('.rte-toolbar') || t.closest('.rte-editor'))) return;
    hide();
  }, true);

  window.addEventListener('resize', () => { if (active && editor && !saved.get(active)) place(active, editor); });
  doc.addEventListener('scroll', () => { if (active && editor && !saved.get(active)) place(active, editor); }, true);

  /* Déplacement par la poignée. */
  let drag = null;
  doc.addEventListener('pointerdown', (e) => {
    const g = e.target.closest && e.target.closest('[data-rte-grip]');
    if (!g) return;
    const tb = g.closest('.rte-toolbar');
    if (!tb) return;
    const r = tb.getBoundingClientRect();
    drag = { tb, dx: e.clientX - r.left, dy: e.clientY - r.top, base: r };
    e.preventDefault();
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const w = drag.tb.offsetWidth, h = drag.tb.offsetHeight;
    const left = Math.max(0, Math.min(window.innerWidth - w, e.clientX - drag.dx));
    const top = Math.max(0, Math.min(window.innerHeight - h, e.clientY - drag.dy));
    drag.tb.style.left = left + 'px';
    drag.tb.style.top = top + 'px';
    saved.set(drag.tb, { left, top });
  });
  window.addEventListener('pointerup', () => { drag = null; });

  doc.body.classList.add('rte-floating');
})();

/* ---------------------------------------------------------------------------------------------
   Titre (étiquette) de la fenêtre de lecture : couleurs de texte
   Quand le bandeau porte une couleur d'étiquette, les couleurs de texte posées dans le titre
   étaient TOUTES retirées (pour éviter un texte de la teinte du bandeau). Désormais :
   - un passage SURLIGNÉ garde la couleur choisie par le prof (le surlignage assure le contraste) ;
     s'il n'a pas de couleur propre, il reçoit une encre lisible sur son surlignage ;
   - ailleurs, la couleur est retirée comme avant (le texte suit le contraste du bandeau).
   --------------------------------------------------------------------------------------------- */
(function () {
  const App = window.App;
  const T = App && App.schema && App.schema.Types && App.schema.Types.richtext;
  if (!T || typeof T.titleHtmlOf !== 'function') return;
  const HEX = /^#[0-9a-fA-F]{3,8}$/;
  T.modalTitleHtml = function (v) {
    const rich = T.titleHtmlOf(v);
    if (!rich) return '';
    const hasBandeau = !!(v && typeof v.titleColor === 'string' && HEX.test(v.titleColor));
    if (!hasBandeau) return rich;
    const tpl = document.createElement('template');
    tpl.innerHTML = rich;
    tpl.content.querySelectorAll('*').forEach((el) => {
      if (!el.style) return;
      const hlHost = el.style.backgroundColor ? el : (el.closest ? el.closest('[style*="background"]') : null);
      const hl = hlHost && hlHost.style ? hlHost.style.backgroundColor : '';
      if (hl) {
        if (!el.style.color && el === hlHost) {
          const m = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(hl);
          if (m) {
            const hex = '#' + [m[1], m[2], m[3]].map((n) => ('0' + Number(n).toString(16)).slice(-2)).join('');
            el.style.color = App.utils.contrastText(hex);
          }
        }
        return;                       // couleur du prof conservée sur texte surligné
      }
      el.style.removeProperty('color');
    });
    const box = document.createElement('div');
    box.appendChild(tpl.content);
    return box.innerHTML;
  };
})();
