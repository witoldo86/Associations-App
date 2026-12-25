/* js/winlayout.js — TAILLE et DISPOSITION d'une fenêtre d'information (texte enrichi)
   Donnée : value.layout = { w, h, fx, fy, fw, fh }
     w, h        : taille de la fenêtre, en % de la largeur / hauteur de l'écran de l'élève (25–98 / 25–96)
     fx, fy, fw, fh : cadre du contenu, en % de la zone de contenu de la fenêtre (facultatif)
   Absent = comportement automatique habituel.
   Ce fichier : (1) assainit et conserve la donnée (schéma texte enrichi), (2) applique la disposition
   quand une fenêtre s'ouvre (App.modal.open accepte opts.layout), (3) fournit l'éditeur « Taille et
   disposition » (poignées aux coins de la fenêtre, cadre de contenu déplaçable/redimensionnable). */
(function () {
  const App = (window.App = window.App || {});
  (App.__v = App.__v || {}).winlayout = 151;
  const WL = (App.winlayout = {});

  const num = (v, lo, hi) => { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)) : null; };
  WL.clean = function (l) {
    if (!l || typeof l !== 'object') return null;
    const w = num(l.w, 25, 98), h = num(l.h, 25, 96);
    if (w == null || h == null) return null;
    const out = { w, h };
    const fx = num(l.fx, 0, 95), fy = num(l.fy, 0, 95), fw = num(l.fw, 10, 100), fh = num(l.fh, 10, 100);
    if (fx != null && fy != null && fw != null && fh != null) {
      out.fx = fx; out.fy = fy; out.fw = Math.min(fw, Math.round((100 - fx) * 10) / 10); out.fh = Math.min(fh, Math.round((100 - fy) * 10) / 10);
    }
    return out;
  };
  const parse = (s) => { try { return typeof s === 'string' && s ? JSON.parse(s) : (s && typeof s === 'object' ? s : null); } catch (e) { return null; } };

  /* ---------- 1. Données : schéma texte enrichi ---------- */
  (function patchSchema() {
    const T = App.schema && App.schema.Types && App.schema.Types.richtext;
    if (!T) return;
    const fs = T.formSchema;
    T.formSchema = function (v) {
      const a = fs.apply(this, arguments);
      a.push({ name: 'layout', type: 'layout', label: 'Disposition de la fenêtre', value: (v && v.layout) ? JSON.stringify(v.layout) : '' });
      return a;
    };
    const bd = T.build;
    T.build = function (f) {
      const o = bd.apply(this, arguments);
      const L = WL.clean(parse(f && f.layout));
      if (L) o.layout = L;
      return o;
    };
    const un = T.uniformize;
    if (typeof un === 'function') {
      T.uniformize = function (src, dst) {
        const r = un.apply(this, arguments);
        if (dst && dst.layout && r && typeof r === 'object') r.layout = dst.layout;
        return r;
      };
    }
    const cv = App.schema.coerceValue;
    App.schema.coerceValue = function (kind, v) {
      const r = cv.apply(this, arguments);
      if (kind === 'richtext' && v && typeof v === 'object' && r && typeof r === 'object') {
        const L = WL.clean(v.layout);
        if (L) r.layout = L;
      }
      return r;
    };
    /* Ouverture « lecture » d'un texte enrichi (types génériques) : avec la disposition. */
    T.open = function (v) {
      App.modal.open({
        title: (v && v.title) ? App.utils.stripHtml(String(v.title)).trim() : '',
        titleHtml: T.modalTitleHtml(v),
        titleColor: (v && v.title && App.utils.stripHtml(String(v.title)).trim() && v.titleColor) || '',
        html: '<div class="modal-rich"' + (T.contentStyleOf ? T.contentStyleOf(v) : '') + '>' +
          ((v && v.html) ? App.utils.resolveMediaInHtml(T.contentHtmlOf(v)) : '') + '</div>',
        layout: v && v.layout
      });
    };
  })();

  /* ---------- 2. Application à l'ouverture d'une fenêtre ---------- */
  const CONTENT_SEL = '.modal-rich, .s-intro-wrap, .s-intro-body, .tr-step-body';
  WL.applyTo = function (modalEl, layout) {
    const L = WL.clean(layout);
    if (!modalEl || !L) return;
    const body = modalEl.querySelector('.modal-body');
    modalEl.style.width = L.w + 'vw';
    modalEl.style.maxWidth = '98vw';
    modalEl.style.height = L.h + 'vh';
    modalEl.style.maxHeight = '96vh';
    modalEl.style.display = 'flex';
    modalEl.style.flexDirection = 'column';
    if (!body) return;
    body.style.flex = '1 1 auto';
    body.style.minHeight = '0';
    if (L.fw == null) return;
    const kids = [].slice.call(body.children);
    const content = kids.filter((k) => k.matches && k.matches(CONTENT_SEL));
    if (!content.length) return;
    const others = kids.filter((k) => content.indexOf(k) === -1);
    body.style.position = 'relative';
    body.style.padding = '0';
    body.style.overflow = 'hidden';
    const frame = doc.createElement('div');
    frame.className = 'win-frame';
    frame.style.cssText = 'position:absolute;box-sizing:border-box;overflow:auto;left:' + L.fx + '%;top:' + L.fy + '%;width:' + L.fw + '%;height:' + L.fh + '%';
    content.forEach((c) => frame.appendChild(c));
    body.appendChild(frame);
    if (others.length) {
      const foot = doc.createElement('div');
      foot.className = 'win-foot';
      foot.style.cssText = 'position:absolute;left:0;right:0;bottom:0;padding:.5rem;text-align:center;z-index:2';
      others.forEach((o) => foot.appendChild(o));
      body.appendChild(foot);
    }
  };
  const doc = document;
  (function wrapOpen() {
    const M = App.modal;
    if (!M || M.__winWrapped) return;
    const prev = M.open;
    M.open = function (opts) {
      const r = prev.apply(this, arguments);
      try {
        if (opts && opts.layout) WL.applyTo(M.root && M.root.querySelector('.modal'), opts.layout);
      } catch (err) { /* ignoré */ }
      return r;
    };
    M.__winWrapped = true;
  })();

  /* ---------- 3. Éditeur « Taille et disposition » ---------- */
  let cur = null;     // { live, hidden, layout, frame, bar, modal, body, ed }
  const DEF = { w: 60, h: 70, fx: 3, fy: 4, fw: 94, fh: 90 };

  function hiddenOf(live) {
    const fs = live.closest('.module-fieldset') || live.parentNode;
    return fs.querySelector('input[type=hidden][data-field="layout"]');
  }
  function save() {
    if (!cur) return;
    cur.hidden.value = cur.auto ? '' : JSON.stringify(WL.clean(cur.layout) || '');
  }
  function paint() {
    if (!cur) return;
    const L = cur.layout, m = cur.modal, f = cur.frame;
    m.style.width = (L.w * window.innerWidth / 100) + 'px';
    m.style.height = (L.h * window.innerHeight / 100) + 'px';
    f.style.left = L.fx + '%'; f.style.top = L.fy + '%'; f.style.width = L.fw + '%'; f.style.height = L.fh + '%';
    const info = cur.bar.querySelector('.win-info');
    if (info) info.textContent = 'Fenêtre : ' + Math.round(L.w) + ' % × ' + Math.round(L.h) + ' % de l\u2019écran';
  }

  WL.enter = function (live) {
    if (cur || !live) return;
    const hidden = hiddenOf(live);
    const modal = live.querySelector('.rte-live-modal');
    const body = live.querySelector('.rte-live-body');
    const rte = live.querySelector('.rte[data-rte-field="html"]');
    if (!hidden || !modal || !body || !rte) return;
    const L = Object.assign({}, DEF, WL.clean(parse(hidden.value)) || {});
    if (L.fx == null) Object.assign(L, { fx: DEF.fx, fy: DEF.fy, fw: DEF.fw, fh: DEF.fh });
    live.classList.add('win-full');
    /* Compense un ancêtre transformé (le « fixed » serait relatif à lui). */
    const r0 = live.getBoundingClientRect();
    if (Math.abs(r0.left) > 1 || Math.abs(r0.top) > 1) live.style.transform = 'translate(' + (-r0.left) + 'px,' + (-r0.top) + 'px)';
    const frame = doc.createElement('div');
    frame.className = 'win-frame-edit';
    frame.innerHTML = '<div class="win-grip" data-win-grip title="Glisser pour déplacer le cadre du texte">⠿ Cadre du texte</div>' +
      '<div class="win-rs" data-win-rs title="Tirer pour agrandir ou réduire le cadre"></div>';
    body.insertBefore(frame, rte);
    frame.insertBefore(rte, frame.querySelector('.win-rs'));
    ['nw', 'ne', 'sw', 'se'].forEach((c) => {
      const h = doc.createElement('div');
      h.className = 'win-corner win-c-' + c; h.setAttribute('data-win-corner', c);
      h.title = 'Tirer pour changer la taille de la fenêtre';
      modal.appendChild(h);
    });
    const bar = doc.createElement('div');
    bar.className = 'win-bar';
    bar.innerHTML = '<span class="win-info"></span>' +
      '<button type="button" class="btn small" data-win-auto>↺ Taille automatique</button>' +
      '<button type="button" class="btn small primary" data-win-done>✓ Terminer</button>' +
      '<span class="win-hint">Tirez les coins de la fenêtre ; déplacez le cadre par sa poignée ; double-cliquez le texte pour le modifier.</span>';
    live.appendChild(bar);
    cur = { live, hidden, layout: L, frame, bar, modal, body, rte, auto: !hidden.value };
    paint(); save();
  };

  WL.exit = function () {
    if (!cur) return;
    const { live, frame, modal, body, rte } = cur;
    save();
    body.insertBefore(rte, frame);
    frame.remove();
    modal.querySelectorAll('.win-corner').forEach((c) => c.remove());
    cur.bar.remove();
    modal.style.width = ''; modal.style.height = '';
    live.classList.remove('win-full');
    live.style.transform = '';
    cur = null;
  };

  WL.reset = function () {
    if (!cur) return;
    cur.auto = true;
    cur.layout = Object.assign({}, DEF);
    paint();
    save();
  };

  let drag = null;
  doc.addEventListener('click', (e) => {
    const t = e.target;
    const eb = t.closest && t.closest('[data-win-edit]');
    if (eb) { e.preventDefault(); WL.enter(eb.closest('.module-fieldset') && eb.closest('.module-fieldset').querySelector('.rte-live')); return; }
    if (t.closest && t.closest('[data-win-done]')) { e.preventDefault(); WL.exit(); return; }
    if (t.closest && t.closest('[data-win-auto]')) { e.preventDefault(); WL.reset(); return; }
  });
  doc.addEventListener('pointerdown', (e) => {
    if (!cur) return;
    const t = e.target;
    const corner = t.closest && t.closest('[data-win-corner]');
    const grip = t.closest && t.closest('[data-win-grip]');
    const rs = t.closest && t.closest('[data-win-rs]');
    if (!corner && !grip && !rs) return;
    e.preventDefault(); e.stopPropagation();
    cur.auto = false;
    const br = cur.body.getBoundingClientRect();
    drag = { kind: corner ? 'corner' : (grip ? 'move' : 'resize'), x0: e.clientX, y0: e.clientY, L0: Object.assign({}, cur.layout), bw: br.width, bh: br.height };
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!drag || !cur) return;
    const L = cur.layout, L0 = drag.L0;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (drag.kind === 'corner') {
      const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
      L.w = Math.max(25, Math.min(98, 2 * Math.abs(e.clientX - cx) / window.innerWidth * 100));
      L.h = Math.max(25, Math.min(96, 2 * Math.abs(e.clientY - cy) / window.innerHeight * 100));
    } else if (drag.kind === 'move') {
      L.fx = Math.max(0, Math.min(100 - L0.fw, L0.fx + dx / drag.bw * 100));
      L.fy = Math.max(0, Math.min(100 - L0.fh, L0.fy + dy / drag.bh * 100));
    } else {
      L.fw = Math.max(10, Math.min(100 - L0.fx, L0.fw + dx / drag.bw * 100));
      L.fh = Math.max(10, Math.min(100 - L0.fy, L0.fh + dy / drag.bh * 100));
    }
    paint();
  });
  window.addEventListener('pointerup', () => { if (drag) { drag = null; save(); } });
  window.addEventListener('resize', () => { if (cur) paint(); });
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && cur) { e.stopImmediatePropagation(); e.preventDefault(); WL.exit(); }
  }, true);
})();
