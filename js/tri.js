/* js/tri.js — EXERCICE DE TRI (deuxième type d'exercice, aux côtés des
   associations). Portée du type : GLOBALE au document (choix validé par le
   prof) — le sélecteur en tête de l'espace prof bascule tout l'exercice ;
   les données des deux types coexistent dans le fichier, rien n'est perdu.

   Côté prof : une vue très proche de ce que verra l'élève — la zone de
   mélange et les bacs — avec en plus les outils (créer / importer des
   éléments, ajouter des bacs). Placer un élément dans un bac DÉFINIT la
   bonne réponse ; le laisser dans la zone de mélange le retire de la
   réponse attendue. Enregistrement automatique, comme le reste de
   l'atelier (pas de bouton « Appliquer »).

   Côté élève : les éléments sont présentés AU HASARD dans la zone de
   mélange ; il les glisse dans les bacs (ou revient en mélange), puis
   enregistre ses réponses (fichier de résultats, même mécanique que
   l'activité d'associations). */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.tri = 142;
  const App = window.App;
  const esc = App.utils.escapeHtml;

  const T = (App.tri = {});
  const DRAG_THRESHOLD = 6;

  let teacherRoot = null;
  /* v135 : onglet actif du tableau de bord à onglets du tri. */
  let triTab = 'maquette';
  let studentRoot = null;
  /* Réponses de l'élève (session) : itemId -> binId (absent = en mélange). */
  let placement = {};
  /* Éléments dont la fenêtre à la réussite a déjà été ouverte (session élève). */
  let fxDone = {};
  /* Ordre de présentation dans la zone de mélange (mélange au hasard à
     chaque ouverture / « Recommencer »). */
  let mixOrder = [];
  /* Glisser-déposer en cours (pointer) : { id, ghost, started, x0, y0 }. */
  let drag = null;
  let dropTarget = null;

  /* =========================================================
     DONNÉES
     ========================================================= */
  const tridata = () => App.state.tri();
  const binsOf = () => tridata().bins;
  const itemsOf = () => tridata().items;
  const itemById = (id) => itemsOf().find((it) => String(it.id) === String(id));
  const binById = (id) => binsOf().find((b) => String(b.id) === String(id));
  const binName = (id) => { const b = id && binById(id); return b ? b.label : ''; };

  /* =========================================================
     v150 — MODALITÉ « TRAIN DE CARTES »
     tri.mode === 'train' : un bac (= une place numérotée) par élément ;
     le prof place chaque élément dans la bonne place ; l'élève fait de même.
     tri.trainView : 'line' (bande horizontale + ascenseur + maquette de
     prévisualisation en bas) ou 'rows' (places en lignes superposées).
     ========================================================= */
  const isTrain = () => { const t = tridata(); return !!t && t.mode === 'train'; };
  const isDefaultLabel = (s) => /^Bac(\s+\d+)?$/i.test(String(s || '').trim());
  /* Un bac par élément : en ajoute / retire (en commençant par les places
     vides en fin de train) jusqu'à égalité. Renvoie true si modifié. */
  function syncTrain() {
    const t = tridata();
    if (!t || t.mode !== 'train') return false;
    let changed = false;
    while (t.bins.length < t.items.length) {
      t.bins.push({ id: App.utils.uid('b'), label: 'Bac' });
      changed = true;
    }
    const used = (b) => Object.keys(t.correct).some((k) => String(t.correct[k]) === String(b.id));
    while (t.bins.length > t.items.length) {
      let idx = -1;
      for (let i = t.bins.length - 1; i >= 0; i--) { if (!used(t.bins[i])) { idx = i; break; } }
      if (idx < 0) break;
      if (t.binTexts) delete t.binTexts[String(t.bins[idx].id)];
      t.bins.splice(idx, 1);
      changed = true;
    }
    return changed;
  }
  function setMode(mode) {
    const t = tridata();
    if (mode === 'train' && t.mode !== 'train') {
      if (t.bins.length && !confirm('Passer en « train de cartes » remplace les bacs actuels par un bac par élément. ' +
        'Les réponses déjà définies seront effacées. Continuer ?')) return;
      t.mode = 'train';
      t.bins = [];
      t.correct = {};
      t.binTexts = {};
      syncTrain();
    } else if (mode !== 'train') {
      delete t.mode;
    }
    App.state.persist();
  }
  /* Proportions des éléments (largeur / hauteur) : les images sont mesurées au
     chargement (mémorisé) ; les bacs du train prennent la même forme. */
  const aspectCache = {};
  function triAspect() {
    const res = (s) => (App.media && typeof App.media.resolve === 'function') ? App.media.resolve(s) : s;
    const vals = [];
    let pendingLoads = 0;
    itemsOf().forEach((it) => {
      if (it.kind !== 'image' || !it.data || !it.data.src) return;
      const url = res(it.data.src);
      if (!url) return;
      if (aspectCache[url]) { vals.push(aspectCache[url]); return; }
      if (aspectCache[url] === 0) return;           // mesure déjà en cours
      aspectCache[url] = 0;
      pendingLoads++;
      const im = new Image();
      im.onload = () => {
        aspectCache[url] = (im.naturalWidth && im.naturalHeight) ? im.naturalWidth / im.naturalHeight : 1;
        try {
          if (isTrain() && studentRoot && !studentRoot.hidden) {
            const s0 = studentRoot.querySelector('#tri-train-strip');
            fitTriTrain(s0 ? s0.scrollLeft : 0);
          }
          if (isTrain() && teacherRoot && !teacherRoot.hidden) fitTriTeacher();
        } catch (err) { /* vue non affichée */ }
      };
      im.onerror = () => { aspectCache[url] = 1; };
      im.src = url;
    });
    if (!vals.length) return 1.2;
    /* Moyenne géométrique : une image très large et une très haute se compensent. */
    const g = Math.exp(vals.reduce((a, v) => a + Math.log(v), 0) / vals.length);
    return Math.max(0.4, Math.min(3, g));
  }

  /* Échelle des places du train par rapport aux miniatures du mélange. */
  const TRAIN_SCALE = 1.5;
  let trainThumb = { w: 120, h: 84 };
  let trainScaleEff = 1;                              // échelle effectivement appliquée aux miniatures du mélange
  const mixScaleOf = () => { const v = Number((tridata() || {}).mixScale); return (v === 1.5 || v === 2) ? v : 1; };
  /* Mesure la taille naturelle d'une miniature du mélange (mémorisée : le
     mélange peut être vide une fois tout posé). */
  function measureThumb(mixZone) {
    const el = mixZone && mixZone.querySelector('.tri-item');
    if (!el) return;
    const probe = el.querySelector('img') || el;
    const w = probe.offsetWidth, h = probe.offsetHeight;
    if (w > 20 && h > 20) trainThumb = { w, h };
  }

  /* Aperçu miniature d'un élément (maquette de prévisualisation). */
  function miniHtml(it) {
    const res = (s) => (App.media && typeof App.media.resolve === 'function') ? App.media.resolve(s) : s;
    if (it.kind === 'image' && it.data && it.data.src) return '<img src="' + esc(res(it.data.src)) + '" alt="" draggable="false">';
    if (it.kind === 'audio') return '<span class="tri-map-ico">🔊</span>';
    if (it.kind === 'video') return '<span class="tri-map-ico">🎬</span>';
    if (it.kind === 'url') return '<span class="tri-map-ico">🌐</span>';
    return '<span class="tri-map-txt">' + esc(labelOf(it).slice(0, 28)) + '</span>';
  }
  /* v142 : mode de valorisation des éléments (onglet « Score et
     récompenses »). 'same' = une valeur commune pour tous (réglée dans
     l'onglet) ; 'perItem' = valeur réglée sur chaque carte de l'atelier —
     les éditeurs « … pt » n'apparaissent sur les cartes QUE dans ce mode. */
  const perItemPts = () => { const tr = tridata(); return !!tr && tr.ptsMode === 'perItem'; };
  const labelOf = (it) => {
    const ty = App.schema.Types[it.kind];
    const s = (ty && ty.summary && ty.summary(it.data)) || '';
    return String(s || '(élément)').slice(0, 80);
  };
  /* Réponse du prof : itemId -> binId (absent = non classé). */
  const expectedOf = (id) => tridata().correct[String(id)] || null;
  function setExpected(itemId, binId) {
    const c = tridata().correct;
    if (binId) c[String(itemId)] = String(binId);
    else delete c[String(itemId)];
    App.state.persist();
  }

  /* Barème du tri : 1 point par élément correctement classé ;
     seuls comptent les éléments dont le prof a défini une réponse
     (laissés en mélange côté prof = non comptés). */
  function computeResults(pl) {
    const answers = itemsOf().map((it) => {
      const exp = expectedOf(it.id);
      const chosen = (pl && pl[String(it.id)]) || null;
      const ok = !!exp && !!chosen && String(chosen) === String(exp);
      const pts = itemPts(it);
      return {
        id: String(it.id),
        label: labelOf(it),
        chosen: binName(chosen) || null,
        expected: binName(exp) || null,
        counted: !!exp,
        pts,
        ptsEarned: (ok && exp) ? pts : 0,
        ok
      };
    });
    /* v134 : la valeur de chaque élément est AU CHOIX DU PROF (1 par
       défaut) — le total et le maximum somment ces points. */
    const counted = answers.filter((a) => a.counted);
    let total = counted.reduce((s2, a) => s2 + (a.ok ? a.pts : 0), 0);
    let max = counted.reduce((s2, a) => s2 + a.pts, 0);
    /* Fenêtres des éléments : points des questions et bonus (comptés si l'élément est bien classé). */
    if (App.fx) {
      const entries = itemsOf().map((it, i) => ({ label: itemLabel(it, i), fx: it.fx, done: !!(answers[i] && answers[i].ok) }));
      const r = App.fx.score(entries);
      r.answers.forEach((a) => answers.push({ id: a.id, label: a.label, chosen: a.given, expected: a.expected,
        counted: a.counted, pts: a.maxNum, ptsEarned: a.ptsNum, ok: a.ok }));
      total += r.total; max += r.max;
    }
    return { answers, total, max };
  }

  /* =========================================================
     OUTILS COMMUNS
     ========================================================= */
  function itemHtml(it, opts) {
    const o = opts || {};
    const ty = App.schema.Types[it.kind];
    const inner = (ty && ty.render) ? ty.render(it.data, { key: 'tri_' + it.id, static: true }) : '';
    return '<div class="tri-item" data-tri-item="' + esc(it.id) + '"' + (o.extra || '') + '>' +
      inner +
      /* Valeur en points de CET élément (v134) : au choix du prof,
         réglée directement sur la carte (côté prof seulement). */
      (o.ptsEditor ?
        '<span class="tri-item-pts" title="Points gagnés si cet élément est bien placé dans son bac (au choix du prof)">' +
        '<input type="number" min="0" max="100" step="0.5" value="' + esc(String(itemPts(it))) +
        '" data-tri-pts="' + esc(it.id) + '" aria-label="Points de cet élément"> pt</span>' : '') +
 (o.fxEditor ?
        '<button type="button" class="tri-item-fx' + ((App.fx && App.fx.has(it.fx)) ? ' is-on' : '') + '" data-tri-fx="' + esc(it.id) +
        '" title="Fenêtre et questions quand cet élément est bien classé">❓</button>' : '') +
      (o.noDelete ? '' :
        '<button type="button" class="tri-item-del" data-tri-del="' + esc(it.id) +
        '" title="Retirer cet élément">✕</button>') +
      '</div>';
  }

  /* Points d'un élément (normalisés : 0 à 100, 1 par défaut — un
     élément SANS valeur explicite vaut 1, 0 reste un choix du prof). */
  function itemPts(it) {
    if (!it || it.pts == null || !isFinite(Number(it.pts))) return 1;
    const v = Math.round((Number(it.pts) || 0) * 2) / 2;
    return (v >= 0 && v <= 100) ? v : 1;
  }

  function zoneHtml(id, dropAttr, title, inner, emptyHint, styleStr, toolsHtml) {
    return '<div class="tri-zone tri-mix" id="' + id + '" ' + dropAttr +
      (styleStr ? ' style="' + esc(styleStr) + '"' : '') + '>' +
      '<div class="tri-zone-head">' +
      '<h3 class="tri-zone-title">' + esc(title) + '</h3>' +
      (toolsHtml || '') +
      '</div>' +
      '<div class="tri-items">' + inner + '</div>' +
      (inner ? '' : '<p class="hint tri-empty-hint">' + esc(emptyHint) + '</p>') +
      '</div>';
  }

  /* ===== Apparence des zones (fond, contour, type de trait) =====
     Réglage GÉNÉRAL (barre « Apparence » de l'atelier : mélange + tous les
     bacs) et réglage PAR BAC (b.color/b.borderW/b.borderC/b.borderS, via la
     modale du bac) — mêmes conventions que les réserves d'associations. */
  function styleCss(o) {
    if (!o) return '';
    const parts = [];
    if (o.bg) parts.push('background:' + o.bg);
    const bw = (o.borderW != null) ? Number(o.borderW) : null;
    if (bw != null && bw >= 1) {
      parts.push('border:' + bw + 'px ' + (o.borderS || 'dashed') + ' ' + (o.borderC || '#cbd5e1'));
    } else {
      if (o.borderS) parts.push('border-style:' + o.borderS);
      if (o.borderC) parts.push('border-color:' + o.borderC);
    }
    return parts.join(';');
  }
  function mixStyleCss() {
    const t = tridata();
    return styleCss({ bg: t.mixBg, borderW: t.mixBorderW, borderC: t.mixBorderC, borderS: t.mixBorderS });
  }
  function binStyleCss(b) {
    const t = tridata();
    return styleCss({
      bg: (b && b.color) || t.binBg,
      borderW: (b && b.borderW != null) ? b.borderW : t.binBorderW,
      borderC: (b && b.borderC) || t.binBorderC,
      borderS: (b && b.borderS) || t.binBorderS
    });
  }

  /* v151 : polices proposées pour le texte au centre des bacs. */
  const BIN_FONTS = [
    ['', 'Police du site'],
    ['Arial, Helvetica, sans-serif', 'Arial'],
    ['Georgia, serif', 'Georgia'],
    ['"Times New Roman", Times, serif', 'Times New Roman'],
    ['Verdana, Geneva, sans-serif', 'Verdana'],
    ['"Trebuchet MS", sans-serif', 'Trebuchet MS'],
    ['"Courier New", monospace', 'Courier New'],
    ['"Comic Sans MS", "Comic Neue", cursive', 'Comic Sans']
  ];
  const trainNumbersOn = () => { const t = tridata(); return !t || t.trainNumbers !== false; };
  const binTextOf = (id) => { const t = tridata(); return (t && t.binTexts && t.binTexts[String(id)]) || null; };
  /* Texte libre au centre d'un bac (taille, couleur, police choisies par le prof).
     Stocké au niveau du tableau (tri.binTexts[binId]) ; affiché derrière les cartes. */
  function binTextHtml(b) {
    const tx = binTextOf(b.id);
    if (!tx || !String(tx.text || '').trim()) return '';
    const size = Math.max(8, Math.min(200, Number(tx.size) || 24));
    const css = ['font-size:' + size + 'px'];
    if (/^#[0-9a-fA-F]{3,8}$/.test(tx.color || '')) css.push('color:' + tx.color);
    if (BIN_FONTS.some((f) => f[0] && f[0] === tx.font)) css.push('font-family:' + tx.font);
    if (tx.bold) css.push('font-weight:700');
    if (tx.italic) css.push('font-style:italic');
    return '<div class="tri-bin-text" style="' + esc(css.join(';')) + '">' + esc(String(tx.text)) + '</div>';
  }

  function binCardHtml(b, inner, dropAttr, withTools, o) {
    const train = o && o.train;
    const st = binStyleCss(b);
    const showNum = train && trainNumbersOn();
    const customLabel = !(train && isDefaultLabel(b.label));
    const headLabel = train
      ? (showNum ? '<span class="tri-train-num">' + train + '</span>' + (customLabel ? ' ' + esc(b.label) : '') : (customLabel ? esc(b.label) : ''))
      : esc(b.label);
    /* Train : l'apparence (fond, contour) est portée par une « face » dédiée,
       indépendante des règles générales de .tri-bin. */
    return '<div class="tri-bin' + (train ? ' tri-train-bin' : '') + '" data-tri-bin="' + esc(b.id) + '" ' + dropAttr +
      (!train && st ? ' style="' + esc(st) + '"' : '') + '>' +
      (train ? '<div class="tri-train-face"' + (st ? ' style="' + esc(st) + '"' : '') + '></div>' : '') +
      binTextHtml(b) +
      '<div class="tri-bin-head">' +
      '<h4 class="tri-bin-label">' + headLabel + '</h4>' +
      (withTools
        ? '<span class="tri-bin-acts">' +
          '<button type="button" class="mq-act" data-tri-bin-edit="' + esc(b.id) + '" title="Texte, intitulé, couleurs et contour (ou double-clic sur la place)">🎨</button>' +
          (train ? '' : '<button type="button" class="mq-act danger" data-tri-bin-del="' + esc(b.id) + '" title="Supprimer ce bac (les éléments retournent en mélange)">🗑</button>') +
          '</span>'
        : '') +
      '</div>' +
      '<div class="tri-items">' + inner + '</div>' +
      (inner || train ? '' : '<p class="hint tri-empty-hint">Déposez ici les éléments de ce bac.</p>') +
      '</div>';
  }

  /* =========================================================
     BARRE « TYPE D'EXERCICE » (en tête de l'espace prof)
     ========================================================= */
  T.typebarHtml = function () {
    const cur = App.state.docType();
    return '<div class="tri-typebar panel">' +
      '<span class="tri-typebar-label">Type d\u2019exercice</span>' +
      '<select id="teacher-doctype" aria-label="Type d\u2019exercice">' +
      '<option value="assoc"' + (cur !== 'tri' ? ' selected' : '') + '>Associations (étiquettes ↔ plateau)</option>' +
      '<option value="tri"' + (cur === 'tri' ? ' selected' : '') + '>Tri (une collection, plusieurs bacs)</option>' +
      '</select>' +
      '<span class="hint">Le choix s\u2019applique à tout l\u2019exercice. Les données de chaque type sont conservées : ' +
      'changer de type ne supprime rien.</span>' +
      '</div>';
  };

  T.bindTypebar = function (scope) {
    const sel = scope.querySelector('#teacher-doctype');
    if (!sel) return;
    sel.addEventListener('change', () => {
      const next = sel.value === 'tri' ? 'tri' : 'assoc';
      if (next === App.state.docType()) { syncTypebar(); return; }
      const other = next === 'tri' ? 'l\u2019activité de tri' : 'l\u2019activité d\u2019associations';
      const go = confirm('Passer à ' + other + ' ?\n\n' +
        'Le contenu de l\u2019activité actuelle est conservé : vous le retrouverez ' +
        'en revenant sur ce type d\u2019exercice.');
      if (!go) { syncTypebar(); return; }
      App.state.setDocType(next);
    });
  };

  function syncTypebar() {
    /* La barre de type vit dans l'espace prof (au-dessus des deux vues) :
       on la cherche dans tout le document. */
    const sel = document.getElementById('teacher-doctype');
    if (sel) sel.value = App.state.docType();
  }

  /* =========================================================
     VUES : visibilité selon le type d'exercice
     ========================================================= */
  function syncViews() {
    const isTri = App.state.docType() === 'tri';
    ['view-teacher', 'view-student'].forEach((vid) => {
      const v = document.getElementById(vid);
      if (v) v.classList.toggle('tri-active', isTri);
    });
    /* Le thème et le titre suivent le type d'exercice actif. */
    try {
      App.theme.apply({
        theme: App.state.activeTheme(),
        title: App.state.activeTitle ? App.state.activeTitle() : ''
      });
    } catch (err) { console.warn('[tri] thème', err); }
    const tt = document.getElementById('tri-teacher');
    if (tt) { tt.hidden = !isTri; if (isTri) renderTeacher(); }
    const ts = document.getElementById('tri-student');
    if (ts) { ts.hidden = !isTri; if (isTri) renderStudent(); }
    syncTypebar();
  }

  /* =========================================================
     ESPACE PROF
     ========================================================= */
  T.mountTeacher = function (container) {
    teacherRoot = document.createElement('div');
    teacherRoot.id = 'tri-teacher';
    teacherRoot.className = 'tri-view';
    teacherRoot.hidden = true;
    container.appendChild(teacherRoot);
    bindTeacher(teacherRoot);
    bindDnd(teacherRoot, { mode: 'teacher' });
    if (typeof ResizeObserver === 'function') {
      let lastW = 0, raf = 0;
      new ResizeObserver(() => {
        const w = teacherRoot.offsetWidth;
        if (w === lastW) return;
        lastW = w;
        if (!w || !isTrain()) return;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => { try { fitTriTeacher(); } catch (err) { /* vue non affichée */ } });
      }).observe(teacherRoot);
    }
    return teacherRoot;
  };

  /* v135 : applique l'onglet actif du tableau de bord (boutons + panes). */
  function applyTriTabs() {
    if (!teacherRoot) return;
    teacherRoot.querySelectorAll('[data-tri-tab]').forEach((b) =>
      b.classList.toggle('is-active', b.getAttribute('data-tri-tab') === triTab));
    teacherRoot.querySelectorAll('[data-tri-pane]').forEach((p) => {
      p.hidden = p.getAttribute('data-tri-pane') !== triTab;
    });
    const ws = teacherRoot.querySelector('.tri-workspace');
    if (ws) ws.style.display = (triTab === 'maquette') ? '' : 'none';
  }

  function bindTeacher(root) {
    /* Délégation : la vue est re-rendue à chaque changement de données. */
    root.addEventListener('click', (e) => {
      /* v135 : onglets du tableau de bord. */
      const tabBtn = e.target.closest('[data-tri-tab]');
      if (tabBtn) { triTab = tabBtn.getAttribute('data-tri-tab'); applyTriTabs(); return; }
      if (e.target.closest('#tri-title-edit')) { editTitle(); return; }
      if (e.target.closest('#tri-intro-edit') && App.teacher.openIntroDialog) { App.teacher.openIntroDialog(); return; }
      if (e.target.closest('#tri-add-item')) { chooseKind(); return; }
      if (e.target.closest('#tri-add-bin')) { addBin(); return; }
      if (e.target.closest('#tri-import-images')) {
        const impInput = root.querySelector('#tri-images-input');
        if (impInput) { impInput.click(); }
        return;
      }
      /* Palette 🎨 de la zone de MÉLANGE (v134) — mêmes réglages que pour
         un bac : fond + contour, écrits dans CE tableau de tri. */
      if (e.target.closest('[data-tri-mix-style]')) { editMixStyle(); return; }
      const fxb = e.target.closest('[data-tri-fx]');
      if (fxb) { openItemFx(fxb.getAttribute('data-tri-fx')); return; }
      const del = e.target.closest('[data-tri-del]');
      if (del) { removeItem(del.getAttribute('data-tri-del')); return; }
      /* Disposition de l'exercice : position de la zone de mélange par
         rapport aux bacs (appliquée au prof ET à l'élève). */
      const modeB = e.target.closest('[data-tri-mode]');
      if (modeB) { setMode(modeB.getAttribute('data-tri-mode')); return; }
      if (e.target.closest('[data-tri-trainnum]')) { const t0 = tridata(); t0.trainNumbers = (t0.trainNumbers === false); App.state.persist(); return; }
      const scB = e.target.closest('[data-tri-mixscale]');
      if (scB) { const v = Number(scB.getAttribute('data-tri-mixscale')); tridata().mixScale = (v === 1.5 || v === 2) ? v : 1; App.state.persist(); return; }
      const viewB = e.target.closest('[data-tri-trainview]');
      if (viewB) { tridata().trainView = viewB.getAttribute('data-tri-trainview') === 'rows' ? 'rows' : 'line'; App.state.persist(); return; }
      const lay = e.target.closest('[data-tri-layout]');
      if (lay) { tridata().layoutMix = lay.getAttribute('data-tri-layout'); App.state.persist(); return; }
      const bEdit = e.target.closest('[data-tri-bin-edit]');
      if (bEdit) { editBin(bEdit.getAttribute('data-tri-bin-edit')); return; }
      const bDel = e.target.closest('[data-tri-bin-del]');
      if (bDel) { deleteBin(bDel.getAttribute('data-tri-bin-del')); return; }
      const itEl = e.target.closest('.tri-item[data-tri-item]');
      if (itEl) { editItem(itEl.getAttribute('data-tri-item')); return; }
    });
    /* Double-clic sur un bac : texte, intitulé, couleurs et contour. */
    root.addEventListener('dblclick', (e) => {
      if (e.target.closest('.tri-item, button, input, select, textarea, a')) return;
      const bin = e.target.closest('.tri-bin[data-tri-bin]');
      if (bin) { editBin(bin.getAttribute('data-tri-bin')); }
    });
    /* Import d'images en lot : l'input est recréé à chaque rendu. */
    root.addEventListener('change', (e) => {
      if (e.target && e.target.id === 'tri-images-input') {
        importImages(e.target);
        e.target.value = '';
      }
    });
  }

  function renderTeacher() {
    if (!teacherRoot || App.state.docType() !== 'tri') return;
    syncTrain();
    const t = tridata();
    const train = t.mode === 'train';
    const layout = t.layoutMix || 'top';
    const mixItems = itemsOf().filter((it) => !expectedOf(it.id));
    const mixHtml = mixItems.map((it) => itemHtml(it, { ptsEditor: perItemPts(), fxEditor: true })).join('');
    const binsHtml = binsOf().map((b, bi) => {
      const inBin = itemsOf().filter((it) => String(expectedOf(it.id)) === String(b.id));
      return binCardHtml(b, inBin.map((it) => itemHtml(it, { ptsEditor: perItemPts(), fxEditor: true })).join(''),
        'data-tri-drop="bin:' + esc(b.id) + '"', true, train ? { train: bi + 1 } : null);
    }).join('');
    const modeBtn = (v, lab) => '<button type="button" class="tri-dispo-btn' + (((v === 'train') === train) ? ' is-current' : '') +
      '" data-tri-mode="' + v + '" aria-pressed="' + (((v === 'train') === train) ? 'true' : 'false') + '">' + lab + '</button>';
    const viewBtn = (v, lab) => '<button type="button" class="tri-dispo-btn' + (((t.trainView === 'rows' ? 'rows' : 'line') === v) ? ' is-current' : '') +
      '" data-tri-trainview="' + v + '">' + lab + '</button>';
    const modeBlock =
      '<div class="tri-dispo" role="group" aria-label="Modalité du tri">' +
      '<span class="tri-dispo-label">Modalité :</span>' +
      modeBtn('classic', 'Bacs classiques') + modeBtn('train', 'Train de cartes') +
      (train
        ? '<span class="tri-dispo-label" style="margin-left:1rem">Présentation chez l\u2019élève :</span>' +
          viewBtn('line', 'En ligne (ascenseur + aperçu)') + viewBtn('rows', 'Lignes superposées') +
          '<span class="tri-dispo-label" style="margin-left:1rem">Miniatures du mélange :</span>' +
          [[1, 'Petites'], [1.5, 'Moyennes (×1,5)'], [2, 'Grandes (×2)']].map((m) =>
            '<button type="button" class="tri-dispo-btn' + (mixScaleOf() === m[0] ? ' is-current' : '') + '" data-tri-mixscale="' + m[0] +
            '" aria-pressed="' + (mixScaleOf() === m[0] ? 'true' : 'false') + '">' + m[1] + '</button>').join('') +
          '<button type="button" class="tri-dispo-btn' + (trainNumbersOn() ? ' is-current' : '') + '" style="margin-left:1rem" data-tri-trainnum="1" aria-pressed="' +
          (trainNumbersOn() ? 'true' : 'false') + '" title="Afficher ou masquer les numéros des places">' +
          (trainNumbersOn() ? 'Numéros affichés' : 'Numéros masqués') + '</button>'
        : '') +
      '</div>' +
      (train ? '<p class="hint">Un bac numéroté est créé automatiquement pour chaque élément : ' +
        'glissez chaque élément dans sa place pour définir la réponse. Double-cliquez sur une place (ou 🎨) pour y écrire un texte, lui donner un intitulé et régler ses couleurs.</p>' : '');

    teacherRoot.innerHTML =
      '<div class="teacher tri-teacher-inner">' +
      '<section class="panel">' +
      (App.maquette && App.maquette.titleHtml ? App.maquette.titleHtml('tri') : '<h2>TRI</h2>') +
      /* v135 : tableau de bord à ONGLETS (Style général / Score et
         récompenses / Consignes / Maquette). L'espace de travail
         (mélange + bacs) reste visible SOUS les onglets. Les réglages
         d'apparence des bacs quittent le tableau de bord : ils restent
         accessibles par les boutons 🎨 de chaque zone. */
      '<div class="dash-tabs" id="tri-dash">' +
      '<div class="dash-tab-btns" role="tablist">' +
      '<button type="button" class="dash-tab" data-tri-tab="style">Style de l\u2019activité</button>' +
      '<button type="button" class="dash-tab" data-tri-tab="score">Score et récompenses</button>' +
      '<button type="button" class="dash-tab" data-tri-tab="maquette">Consigne et maquette</button>' +
      '<button type="button" class="dash-tab" data-tri-tab="resume">Résumé</button>' +
      '</div>' +
      '<div class="dash-tabpane" data-tri-pane="style">' +
      '<div id="tri-genstyle"></div>' +
      '</div>' +
      '<div class="dash-tabpane" data-tri-pane="score">' +
      '<div id="tri-scorebar" aria-label="Score et récompenses de ce tableau de tri"></div>' +
      '</div>' +
      '<div class="dash-tabpane" data-tri-pane="resume">' + (App.maquette && App.maquette.summaryHtml ? App.maquette.summaryHtml(App.state.tableIndex()) : '') + '</div>' +
      '<div class="dash-tabpane" data-tri-pane="maquette">' +
      '<div class="inline tri-head-tools">' +
      '<button type="button" class="btn" id="tri-title-edit">✎ Titre &amp; consigne</button>' +
      '<button type="button" class="btn" id="tri-intro-edit" title="Modale de consignes affichée à l\'élève à son arrivée sur cet exercice (option)">💬 Consignes au démarrage</button>' +
      '</div>' +
      '<p class="hint">La consigne (bandeau de l\'élève) se règle avec « ✎ Titre &amp; consigne ». ' +
      'La modale de consignes (optionnelle) s\'affiche à chaque arrivée sur ce tableau.</p>' +
      '<p class="hint">Créez ou importez des éléments : ils arrivent dans la <strong>zone de mélange</strong>. ' +
      'Pour définir la bonne réponse, faites glisser chaque élément dans son bac — il revient ' +
      'automatiquement en mélange chez l\u2019élève. Un élément laissé en mélange n\u2019entre pas dans le score. ' +
      'Tout est enregistré automatiquement.</p>' +
      modeBlock +
      (train ? '' : '<div class="tri-dispo" role="group" aria-label="Disposition de l\'exercice de tri (position de la zone de mélange)">' +
      '<span class="tri-dispo-label">Disposition :</span>' +
      [['top', 'Mélange au-dessus'], ['bottom', 'Mélange en dessous'],
       ['left', 'Mélange à gauche'], ['right', 'Mélange à droite']]
        .map((d) =>
          '<button type="button" class="tri-dispo-btn' + (layout === d[0] ? ' is-current' : '') +
          '" data-tri-layout="' + d[0] + '"' + (layout === d[0] ? ' aria-pressed="true"' : ' aria-pressed="false"') +
          '>' + d[1] + '</button>').join('') +
      '</div>') +
      '<div class="inline tri-tools-bar" role="toolbar" aria-label="Outils de composition de l\'exercice de tri">' +
      '<button type="button" class="btn primary" id="tri-add-item">＋ Ajouter un élément</button>' +
      '<button type="button" class="btn" id="tri-import-images">🖼 Importer des images (par lot)</button>' +
      (train ? '' : '<button type="button" class="btn" id="tri-add-bin" title="Ajouter un bac de tri (les éléments y seront à classer)">+bac de tri</button>') +
      '<input type="file" id="tri-images-input" accept="image/*" multiple hidden>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '</section>' +
      '<div class="tri-workspace tri-layout-' + (train ? 'top' : layout) + (train ? ' tri-train-rows' : '') + '">' +
      zoneHtml('tri-mix-teacher', 'data-tri-drop="mix"', 'Zone de mélange', mixHtml,
        'Aucun élément en mélange : créez ou importez des éléments, ou faites-les revenir ici.',
        mixStyleCss(),
        /* Palette 🎨 du mélange (v134) : mêmes options que chaque bac. */
        '<span class="tri-bin-acts"><button type="button" class="mq-act" data-tri-mix-style="1" ' +
        'title="Fond et contour de la zone de mélange">🎨</button></span>') +
      '<div class="' + (train ? 'tri-train-strip tri-train-tbins' : 'tri-bins') + '" id="tri-bins-teacher">' + binsHtml +
      (binsOf().length ? '' : '<p class="hint tri-empty-hint">Aucun bac : cliquez sur « +bac de tri ».</p>') +
      '</div>' +
      '</div>' +
      '</div>';
    /* Barre « Score & récompenses » du tableau de bord personnel du tri :
       variante TRI (le barème du classement est fixe : 1 point par élément
       bien classé — pas de menu "ligne entière") ; les réglages sont écrits
       dans LA CONFIG DE CE TABLEAU (chaque tableau a la sienne). */
    const sb = teacherRoot.querySelector('#tri-scorebar');
    /* v136 : flat — plus de tiroir repliable : l'onglet « Score et
       récompenses » remplace le repliage, la barre reste visible. */
    if (sb && App.maquette && App.maquette.renderScoreBar) App.maquette.renderScoreBar(sb, { tri: true, flat: true });
    /* Barre « Apparence » : réglage général fond/contour/trait des bacs
       (le mélange a désormais SA palette 🎨, sur la zone elle-même). */
    bindStyleBar(teacherRoot);
    /* Style général (layout, couleurs, taille du texte, coins) — v134 :
       présent en tête de TOUS les tableaux de bord. */
    const gs = teacherRoot.querySelector('#tri-genstyle');
    if (gs && App.maquette && App.maquette.renderGeneralStyle) App.maquette.renderGeneralStyle(gs);
    /* Valeur en points de chaque élément (v134) : saisie sur la carte —
       v142 : uniquement en mode « selon les éléments » (sinon la valeur
       commune de l'onglet Score s'applique à tous, voir js/maquette.js). */
    teacherRoot.querySelectorAll('[data-tri-pts]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const it = itemById(inp.getAttribute('data-tri-pts'));
        if (!it) return;
        const v = Math.round((Number(inp.value) || 0) * 2) / 2;
        it.pts = (v >= 0 && v <= 100) ? v : 1;
        inp.value = String(it.pts);
        App.state.persist();
      });
    });
    /* v135 : applique l'état des onglets après chaque re-rendu. */
    applyTriTabs();
    fitTriTeacher();
  }

  /* v143 — maquette du tri : la zone de mélange épouse le nombre d'éléments.
     Une ligne au minimum ; au-delà de ce qui tient sur une ligne, la zone
     s'agrandit et les miniatures, CENTRÉES, se répartissent en lignes
     équilibrées (9 éléments → 5 + 4 plutôt que 8 + 1). */
  /* Vue prof du train : places à la forme des éléments, en lignes superposées. */
  function fitTriTeacherTrain() {
    const box = teacherRoot && teacherRoot.querySelector('#tri-bins-teacher.tri-train-tbins');
    if (!box) return;
    const W = box.clientWidth;
    if (!W) return;
    const padX = 22;
    const head = box.querySelector('.tri-bin-head');
    const padY = (head ? head.offsetHeight : 32) + 26;
    const tmix = teacherRoot.querySelector('#tri-mix-teacher');
    const tItems = tmix ? Array.prototype.slice.call(tmix.querySelectorAll('.tri-item')) : [];
    tItems.forEach((el) => { el.style.zoom = ''; });
    measureThumb(tmix);
    const sT = Math.max(1, Math.min(mixScaleOf(), (W - padX - 12) / (trainThumb.w * TRAIN_SCALE)));
    trainScaleEff = sT;
    tItems.forEach((el) => { el.style.zoom = sT === 1 ? '' : String(sT); });
    box.style.setProperty('--tri-card-w', Math.round(trainThumb.w * sT * TRAIN_SCALE + padX) + 'px');
    box.style.setProperty('--tri-card-h', Math.round(trainThumb.h * sT * TRAIN_SCALE + padY) + 'px');
    /* Les éléments posés dans les places gardent la MÊME taille que dans le bac de mélange. */
    box.querySelectorAll('.tri-item').forEach((el) => { el.style.zoom = sT === 1 ? '' : String(sT); });
  }

  /* Largeurs ADAPTATIVES (tri « bacs classiques ») : la zone de mélange épouse le nombre d'éléments
     qu'elle contient ; chaque bac de tri est d'autant plus large qu'il contient d'éléments. */
  function applyAdaptiveWidths(rootEl) {
    const ws = rootEl && rootEl.querySelector('.tri-workspace');
    if (!ws) return;
    const on = !isTrain();
    ws.classList.toggle('tri-adapt', on);
    const box = ws.querySelector('.tri-bins');
    if (!box) return;
    Array.prototype.forEach.call(box.children, (bin) => {
      if (!bin.classList || !bin.classList.contains('tri-bin')) return;
      if (!on) { bin.style.flex = ''; bin.style.minWidth = ''; return; }
      const n = bin.querySelectorAll('.tri-item').length;
      /* Un MOT n'est jamais coupé : le bac est au moins aussi large que son plus long mot
         (largeur « min-content » de chaque élément, césures désactivées par la feuille de style). */
      const itemsBox = bin.querySelector('.tri-items');
      let need = 0;
      if (itemsBox) {
        Array.prototype.forEach.call(itemsBox.querySelectorAll('.tri-item'), (el) => {
          const pw = el.style.width, pm = el.style.maxWidth;
          el.style.width = 'min-content';
          el.style.maxWidth = 'none';
          need = Math.max(need, el.getBoundingClientRect().width);
          el.style.width = pw;
          el.style.maxWidth = pm;
        });
        if (need) {
          const chrome = Math.max(24, bin.getBoundingClientRect().width - itemsBox.clientWidth);
          need = Math.ceil(need + chrome + 2);
        }
      }
      bin.style.minWidth = need ? 'min(100%, ' + need + 'px)' : '';
      bin.style.flex = (0.5 + n) + ' 1 ' + Math.max(150, need) + 'px';
    });
  }

  function fitTriTeacher() {
    if (!teacherRoot || teacherRoot.hidden) return;
    if (isTrain()) fitTriTeacherTrain();
    applyAdaptiveWidths(teacherRoot);
    const ws = teacherRoot.querySelector('.tri-workspace');
    const mix = teacherRoot.querySelector('#tri-mix-teacher');
    const box = mix && mix.querySelector('.tri-items');
    if (!ws || !mix || !box) return;
    const col = /tri-layout-(top|bottom)/.test(ws.className);
    if (col) mix.style.flex = '0 0 auto';          // hauteur = contenu (plus de base fixe)
    box.style.maxWidth = '';
    box.style.marginLeft = '';
    box.style.marginRight = '';
    box.style.justifyContent = 'center';
    const items = Array.prototype.slice.call(box.querySelectorAll('.tri-item'));
    if (items.length < 2) return;
    const W = box.clientWidth;
    if (!W) return;
    const cs = window.getComputedStyle(box);
    const gap = parseFloat(cs.columnGap) || 8;
    const wItem = Math.max.apply(null, items.map((el) => el.getBoundingClientRect().width));
    if (!wItem) return;
    const cap = Math.max(1, Math.floor((W + gap) / (wItem + gap)));
    const rows = Math.ceil(items.length / cap);
    const per = Math.ceil(items.length / rows);
    box.style.maxWidth = Math.ceil(per * wItem + (per - 1) * gap + 2) + 'px';
    box.style.marginLeft = 'auto';
    box.style.marginRight = 'auto';
  }
  window.addEventListener('resize', () => { try { fitTriTeacher(); } catch (err) { /* vue non affichée */ } });

  function editTitle() {
    const t = tridata();
    const input = prompt('Titre de l\u2019exercice :', t.title || '');
    if (input === null) return;
    t.title = input.trim() || t.title;
    const sub = prompt('Consigne (ce que verra l\u2019élève) :',
      App.utils.stripHtml ? App.utils.stripHtml(t.subtitle || '') : (t.subtitle || ''));
    if (sub !== null) t.subtitle = App.utils.sanitizeRich(sub);
    App.state.persist();
  }

  function addBin() {
    const bs = binsOf();
    let i = bs.length + 1;
    let name = 'Bac ' + i;
    while (bs.some((b) => b.label === name)) { i++; name = 'Bac ' + i; }
    const label = prompt('Nom du bac :', name);
    if (label === null) return;
    tridata().bins.push({ id: App.utils.uid('b'), label: label.trim() || name });
    App.state.persist();
  }

  /* Types de trait du contour : intitulés COMPLETS (le conteneur arrondi
     de la barre « Apparence » a été retiré, plus besoin de rogner). */
  function traitOptions(cur) {
    return [['', 'Pointillés (défaut)'], ['dashed', 'Pointillés'],
            ['solid', 'Plein (trait continu)'], ['double', 'Double']]
      .map((o) => '<option value="' + o[0] + '"' + ((cur || '') === o[0] ? ' selected' : '') +
        '>' + esc(o[1]) + '</option>').join('');
  }

  /* Barre « Apparence » : réglage général (mélange + tous les bacs).
     Écrite dans LES DONNÉES DE CE TABLEAU DE TRI. */
  function bindStyleBar(root) {
    root.querySelectorAll('[data-tri-style]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const t = tridata();
        const k = inp.getAttribute('data-tri-style');
        if (k === 'binBorderW' || k === 'mixBorderW') {
          const v = String(inp.value).trim();
          if (v === '' || Number(v) <= 0) delete t[k]; else t[k] = Number(v);
        } else if (k === 'binBorderS' || k === 'mixBorderS') {
          if (!inp.value) delete t[k]; else t[k] = inp.value;
        } else {
          t[k] = inp.value;
        }
        App.state.persist();
      });
    });
  }

  /* Modale de la zone de MÉLANGE (v134) : fond + contour (largeur,
     couleur, type de trait) — remplace les réglages de la barre
     « Apparence » générale (déplacés ICI, comme pour chaque bac). */
  function editMixStyle() {
    const t = tridata();
    App.modal.open({
      title: 'Zone de mélange',
      html:
        '<div class="tri-style-grid">' +
        '<label class="tri-style-check"><input type="checkbox" id="tri-mix-has-bg"' + (t.mixBg ? ' checked' : '') + '> Fond personnalisé</label>' +
        '<input type="color" id="tri-mix-color" value="' + esc(t.mixBg || '#ffffff') + '">' +
        '<label class="tri-style-check"><input type="checkbox" id="tri-mix-has-bd"' + ((t.mixBorderW != null || t.mixBorderC || t.mixBorderS) ? ' checked' : '') + '> Contour personnalisé</label>' +
        '<label class="tri-style-field">épaisseur <input type="number" min="1" max="10" id="tri-mix-bw" value="' + (t.mixBorderW != null ? esc(String(t.mixBorderW)) : '2') + '"></label>' +
        '<input type="color" id="tri-mix-bc" value="' + esc(t.mixBorderC || '#cbd5e1') + '">' +
        '<select id="tri-mix-bs">' + traitOptions(t.mixBorderS || 'dashed') + '</select>' +
        '</div>' +
        '<p class="hint">Ces réglages ne concernent que la zone de mélange de CE tableau de tri.</p>' +
        '<div class="form-actions" style="justify-content:flex-end">' +
        '<button type="button" class="btn" id="tri-mix-reset">Réglage par défaut</button>' +
        '<button type="button" class="btn primary" id="tri-mix-save">Appliquer</button>' +
        '</div>'
    });
    const q = (s) => App.modal.root.querySelector(s);
    q('#tri-mix-save').addEventListener('click', () => {
      if (q('#tri-mix-has-bg').checked) t.mixBg = q('#tri-mix-color').value;
      else delete t.mixBg;
      if (q('#tri-mix-has-bd').checked) {
        const bw = Number(q('#tri-mix-bw').value);
        t.mixBorderW = (bw >= 1) ? bw : 2;
        t.mixBorderC = q('#tri-mix-bc').value;
        t.mixBorderS = q('#tri-mix-bs').value || 'dashed';
      } else {
        delete t.mixBorderW; delete t.mixBorderC; delete t.mixBorderS;
      }
      App.modal.close();
      App.state.persist();
    });
    q('#tri-mix-reset').addEventListener('click', () => {
      delete t.mixBg; delete t.mixBorderW; delete t.mixBorderC; delete t.mixBorderS;
      App.modal.close();
      App.state.persist();
    });
  }

  /* Modale d'un bac : nom + fond + contour (largeur, couleur, type de
     trait) propres à CE bac ; sans réglage propre, il suit le réglage
     général de la barre « Apparence ». */
  function editBin(id) {
    const b = binById(id);
    if (!b) return;
    const tx0 = binTextOf(id) || {};
    App.modal.open({
      title: 'Bac « ' + b.label + ' »',
      html:
        '<label class="module-fieldset"><span class="module-label">Nom du bac</span>' +
        '<input id="tri-bin-name" value="' + esc(isTrain() && isDefaultLabel(b.label) ? '' : b.label) + '"' +
        (isTrain() ? ' placeholder="Intitulé de cette place (facultatif)"' : '') + '></label>' +
        '<fieldset class="module-fieldset"><legend>Texte au centre du bac</legend>' +
        '<textarea id="tri-bin-text" rows="3" placeholder="Texte affiché au centre (facultatif) — Entrée pour passer à la ligne">' + esc(tx0.text || '') + '</textarea>' +
        '<div class="tri-style-grid">' +
        '<label class="tri-style-field">police <select id="tri-bin-font">' + BIN_FONTS.map((f) =>
          '<option value="' + esc(f[0]) + '"' + ((tx0.font || '') === f[0] ? ' selected' : '') + '>' + esc(f[1]) + '</option>').join('') + '</select></label>' +
        '<label class="tri-style-field">taille (px) <input type="number" min="8" max="200" id="tri-bin-fsize" value="' + esc(String(tx0.size || 24)) + '"></label>' +
        '<label class="tri-style-field">couleur <input type="color" id="tri-bin-fcolor" value="' + esc(tx0.color || '#1f2937') + '"></label>' +
        '<label class="tri-style-check"><input type="checkbox" id="tri-bin-fbold"' + (tx0.bold ? ' checked' : '') + '> Gras</label>' +
        '<label class="tri-style-check"><input type="checkbox" id="tri-bin-fital"' + (tx0.italic ? ' checked' : '') + '> Italique</label>' +
        '</div></fieldset>' +
        '<div class="tri-style-grid">' +
        '<label class="tri-style-check"><input type="checkbox" id="tri-bin-has-bg"' + (b.color ? ' checked' : '') + '> Fond personnalisé</label>' +
        '<input type="color" id="tri-bin-color" value="' + esc(b.color || '#ffffff') + '">' +
        '<label class="tri-style-check"><input type="checkbox" id="tri-bin-has-bd"' + ((b.borderW != null || b.borderC || b.borderS) ? ' checked' : '') + '> Contour personnalisé</label>' +
        '<label class="tri-style-field">épaisseur <input type="number" min="1" max="10" id="tri-bin-bw" value="' + (b.borderW != null ? esc(String(b.borderW)) : '2') + '"></label>' +
        '<input type="color" id="tri-bin-bc" value="' + esc(b.borderC || '#2563eb') + '">' +
        '<select id="tri-bin-bs">' + traitOptions(b.borderS || 'dashed') + '</select>' +
        '</div>' +
        '<p class="hint">Sans réglage personnalisé, le bac suit la barre « Apparence » de l\'atelier (bacs).</p>' +
        '<div class="form-actions" style="justify-content:flex-end">' +
        '<button type="button" class="btn" id="tri-bin-reset">Suivre le réglage général</button>' +
        '<button type="button" class="btn primary" id="tri-bin-save">Appliquer</button>' +
        '</div>'
    });
    const q = (s) => App.modal.root.querySelector(s);
    q('#tri-bin-save').addEventListener('click', () => {
      const name = String(q('#tri-bin-name').value || '').trim();
      if (name) b.label = name; else if (isTrain()) b.label = 'Bac';
      const t1 = tridata();
      if (!t1.binTexts || typeof t1.binTexts !== 'object') t1.binTexts = {};
      const txt = String(q('#tri-bin-text').value || '').replace(/\s+$/, '');
      if (txt.trim()) {
        const fs = Number(q('#tri-bin-fsize').value);
        t1.binTexts[String(b.id)] = {
          text: txt,
          font: q('#tri-bin-font').value || '',
          size: (fs >= 8 && fs <= 200) ? fs : 24,
          color: q('#tri-bin-fcolor').value,
          bold: !!q('#tri-bin-fbold').checked,
          italic: !!q('#tri-bin-fital').checked
        };
      } else {
        delete t1.binTexts[String(b.id)];
      }
      if (q('#tri-bin-has-bg').checked) b.color = q('#tri-bin-color').value;
      else delete b.color;
      if (q('#tri-bin-has-bd').checked) {
        const bw = Number(q('#tri-bin-bw').value);
        b.borderW = (bw >= 1) ? bw : 2;
        b.borderC = q('#tri-bin-bc').value;
        b.borderS = q('#tri-bin-bs').value || 'dashed';
      } else {
        delete b.borderW; delete b.borderC; delete b.borderS;
      }
      App.modal.close();
      App.state.persist();
    });
    q('#tri-bin-reset').addEventListener('click', () => {
      delete b.color; delete b.borderW; delete b.borderC; delete b.borderS;
      App.modal.close();
      App.state.persist();
    });
  }

  function deleteBin(id) {
    const b = binById(id);
    if (!b) return;
    if (!confirm('Supprimer le bac « ' + b.label + ' » ? Les éléments qu\u2019il contient retourneront dans la zone de mélange.')) return;
    const t = tridata();
    t.bins = t.bins.filter((x) => String(x.id) !== String(id));
    if (t.binTexts) delete t.binTexts[String(id)];
    Object.keys(t.correct).forEach((k) => {
      if (String(t.correct[k]) === String(id)) delete t.correct[k];
    });
    App.state.persist();
  }

  function removeItem(id) {
    const it = itemById(id);
    if (!it) return;
    if (!confirm('Retirer cet élément (« ' + labelOf(it) + ' ») de l\u2019exercice ?')) return;
    const t = tridata();
    t.items = t.items.filter((x) => String(x.id) !== String(id));
    delete t.correct[String(id)];
    syncTrain();
    App.state.persist();
  }

  /* ---- Création / édition d'un élément (mêmes types que l'association) ---- */
  const KIND_MENU = [
    ['text', 'Texte'],
    ['image', 'Image'],
    ['richtext', 'Texte enrichi (titre + contenu)'],
    ['audio', 'Son'],
    ['video', 'Vidéo'],
    ['url', 'Page web']
  ];

  function chooseKind() {
    App.modal.open({
      title: 'Ajouter un élément à trier',
      html: '<div class="tri-kind-menu">' +
        KIND_MENU.map((kv) =>
          '<button type="button" class="btn tri-kind-btn" data-tri-kind="' + kv[0] + '">' +
          esc(kv[1]) + '</button>').join('') +
        '</div>' +
        '<p class="hint">Les images peuvent aussi être importées EN LOT ' +
        '(bouton « 🖼 Importer des images (par lot) ») : un élément par fichier.</p>'
    });
    App.modal.root.querySelectorAll('[data-tri-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        App.modal.close();
        createItem(btn.getAttribute('data-tri-kind'));
      });
    });
  }

  function createItem(kind) {
    openItemEditor(kind, null, (value) => {
      tridata().items.push({ id: App.utils.uid('ti'), kind, data: value, pts: 1 });
      syncTrain();
      App.state.persist();
    });
  }

  /* Fenêtre + questions attachées à un élément (js/fx.js). */
  function itemLabel(it, i) {
    let s = '';
    try { const ty = App.schema.Types[it.kind]; s = (ty && ty.summary) ? String(ty.summary(it.data) || '') : ''; } catch (err) { s = ''; }
    s = s.replace(/\s+/g, ' ').trim().slice(0, 50);
    return '\u00c9l\u00e9ment ' + (i + 1) + (s ? ' \u2014 \u00ab ' + s + ' \u00bb' : '');
  }
  function openItemFx(id) {
    const it = itemById(id);
    if (!it || !App.fx) return;
    App.fx.openEditor({
      title: itemLabel(it, itemsOf().indexOf(it)) + ' \u2014 fen\u00eatre et questions',
      when: 'quand l\u2019\u00e9l\u00e9ment est bien class\u00e9',
      hint: 'Quand l\u2019\u00e9l\u00e8ve place cet \u00e9l\u00e9ment dans le bon bac, une fen\u00eatre s\u2019ouvre : indice, image, son, vid\u00e9o ou page web, avec ou sans questions (compt\u00e9es dans le score).',
      fx: it.fx,
      onSave: (f) => {
        const cur = itemById(id);
        if (!cur) return;
        if (f) cur.fx = f; else delete cur.fx;
        App.state.persist();
      }
    });
  }
  function openQuestionsOverview() {
    if (!App.fx) return;
    App.fx.openOverview({
      entries: itemsOf().map((it, i) => ({ label: itemLabel(it, i), fx: it.fx, edit: () => openItemFx(it.id) })),
      how: 'Cliquez sur le bouton \u2753 d\u2019un \u00e9l\u00e9ment dans l\u2019atelier de tri.'
    });
  }
  T.openQuestionsOverview = openQuestionsOverview;

  function editItem(id) {
    const it = itemById(id);
    if (!it) return;
    openItemEditor(it.kind, it.data, (value) => {
      it.data = value;
      App.state.persist();
    });
  }

  /* Éditeur de valeur : réutilise l'éditeur générique de l'espace prof
     (mêmes champs, même éditeur enrichi, que l'activité d'associations). */
  function openItemEditor(kind, value, onSave) {
    const title = (kind === 'image') ? 'Nouvelle image' : 'Nouvel élément';
    if (App.teacher && typeof App.teacher.openValueEditor === 'function') {
      App.teacher.openValueEditor(kind, value, title, onSave);
      return;
    }
    /* Repli (tests) : saisie simple pour le texte. */
    if (kind === 'text') {
      const v = prompt('Texte :', value || '');
      if (v !== null && v.trim()) onSave(v);
    }
  }

  /* ---- Import d'images EN LOT : un élément par fichier choisi ---- */
  function importImages(input) {
    const files = Array.from((input && input.files) || []);
    if (!files.length) return;
    let pending = files.length;
    let done = 0;
    /* On pousse toujours dans le tableau COURANT (la normalisation peut
       recréer les tableaux entre deux fichiers importés). */
    const pushItem = (data) => {
      App.state.tri().items.push({ id: App.utils.uid('ti'), kind: 'image', data, pts: 1 });
      done++;
    };
    const finish = () => {
      syncTrain();
      App.state.persist();
      if (done) alert(done + ' image(s) importée(s) dans la zone de mélange.');
    };
    const baseName = (n) => String(n || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const fallbackDataUrl = (file, cb) => {
      const fr = new FileReader();
      fr.onload = () => { addOne(String(fr.result || '')); };
      fr.onerror = () => { if (--pending === 0) finish(); };
      fr.readAsDataURL(file);
    };
    const addOne = (src) => {
      if (src) pushItem({ src, caption: '' });
      if (--pending === 0) finish();
    };
    files.forEach((f) => {
      if (App.media && App.media.available && typeof App.media.putFile === 'function') {
        App.media.putFile(f).then((ref) => {
          pushItem({ src: ref, caption: '' });
          if (--pending === 0) finish();
        }).catch(() => fallbackDataUrl(f));
      } else {
        fallbackDataUrl(f);
      }
    });
  }

  /* =========================================================
     ESPACE ÉLÈVE
     ========================================================= */
  T.mountStudent = function (container) {
    studentRoot = document.createElement('div');
    studentRoot.id = 'tri-student';
    studentRoot.className = 'tri-view';
    studentRoot.hidden = true;
    container.appendChild(studentRoot);
    bindStudent(studentRoot);
    bindDnd(studentRoot, { mode: 'student' });
    /* L'espace élève est souvent affiché APRÈS le rendu (changement de mode) :
       on recale le train dès que la vue prend sa largeur réelle. */
    if (typeof ResizeObserver === 'function') {
      let lastW = 0, raf = 0;
      new ResizeObserver(() => {
        const w = studentRoot.offsetWidth;
        if (w === lastW) return;
        lastW = w;
        if (!w || !isTrain()) return;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          const s0 = studentRoot.querySelector('#tri-train-strip');
          try { fitTriTrain(s0 ? s0.scrollLeft : 0); } catch (err) { /* vue non affichée */ }
        });
      }).observe(studentRoot);
    }
    return studentRoot;
  };

  function bindStudent(root) {
    root.addEventListener('click', (e) => {
      if (e.target.closest('#tri-save')) { onSaveTri(); return; }
      if (e.target.closest('#tri-reset')) { placement = {}; T.reset(); return; }
      const mapCell = e.target.closest('[data-map-bin]');
      if (mapCell) {
        const strip = root.querySelector('#tri-train-strip');
        const bin = strip && strip.querySelector('[data-tri-bin="' + String(mapCell.getAttribute('data-map-bin')).replace(/"/g, '\\"') + '"]');
        if (bin) strip.scrollTo({ left: Math.max(0, bin.offsetLeft - (strip.clientWidth - bin.offsetWidth) / 2), behavior: 'smooth' });
        return;
      }
      const del = e.target.closest('[data-tri-del]');
      if (del) return;   // pas de suppression côté élève (le bouton est masqué par CSS)
      const itEl = e.target.closest('.tri-item[data-tri-item]');
      if (itEl) { openItemReading(itEl.getAttribute('data-tri-item')); }
    });
  }

  T.reset = function () {
    placement = {};
    fxDone = {};
    if (App.fx && App.student && App.student.clearStepAnswers) {
      App.student.clearStepAnswers(App.fx.stepKeys(itemsOf().map((it) => it.fx)));
    }
    /* Recommencer : le tableau sort du score cumulé jusqu'à ce qu'il soit
       à nouveau complété. */
    if (App.student && App.student.clearTableResult) {
      App.student.clearTableResult(App.state.tableIndex ? App.state.tableIndex() : 0);
    }
    if (App.student && App.student.dismissEndScreen) App.student.dismissEndScreen();
    if (App.student && App.student.syncNavButtons) App.student.syncNavButtons();
    /* Ordre de présentation AU HASARD (demande du prof : l'élève découvre
       les éléments mélangés dans la zone de mélange). */
    mixOrder = App.utils.shuffle
      ? App.utils.shuffle(itemsOf().map((it) => String(it.id)))
      : itemsOf().map((it) => String(it.id));
    renderStudent();
  };

  function renderStudent() {
    if (!studentRoot || App.state.docType() !== 'tri') return;
    const t = tridata();
    const layout = t.layoutMix || 'top';
    const ordered = mixOrder
      .map((id) => itemById(id))
      .filter(Boolean);
    /* Les éléments créés après le mélange (import en cours de séance)
       passent aussi par la zone de mélange. */
    itemsOf().forEach((it) => {
      if (mixOrder.indexOf(String(it.id)) === -1) ordered.push(it);
    });
    /* Une réponse qui désigne un bac disparu (changement de modalité…) repart en mélange. */
    Object.keys(placement).forEach((k) => { if (placement[k] && !binById(placement[k])) placement[k] = null; });
    if (t.mode === 'train') { syncTrain(); renderStudentTrain(t, ordered); return; }
    const inMix = ordered.filter((it) => !placement[String(it.id)]);
    const mixHtml = inMix.map((it) => itemHtml(it, { noDelete: true })).join('');
    const binsHtml = binsOf().map((b) => {
      const inBin = ordered.filter((it) => String(placement[String(it.id)] || '') === String(b.id));
      return binCardHtml(b, inBin.map((it) => itemHtml(it, { noDelete: true })).join(''),
        'data-tri-drop="bin:' + esc(b.id) + '"', false);
    }).join('');

    studentRoot.innerHTML =
      '<div class="student tri-student-view">' +
      '<div class="student-toolbar">' +
      '<div class="instructions">' +
      (t.title ? '<strong class="tri-student-title">' + esc(t.title) + '</strong> ' : '') +
      (t.subtitle ? App.utils.resolveMediaInHtml(t.subtitle) : '') +
      '</div>' +
      '<div class="tools">' +
      '<button type="button" class="btn" id="tri-save"' +
      (allPlaced() ? '' : ' disabled') + '>Enregistrer mes réponses</button>' +
      '<button type="button" class="btn" id="tri-reset">Recommencer</button>' +
      '</div></div>' +
      '<div class="tri-workspace tri-student-workspace tri-layout-' + layout + '">' +
      zoneHtml('tri-mix-student', 'data-tri-drop="mix"', 'À trier', mixHtml,
        'Tout est classé : vous pouvez enregistrer vos réponses.', mixStyleCss()) +
      '<div class="tri-bins" id="tri-bins-student">' + binsHtml + '</div>' +
      '</div>' +
      (itemsOf().length ? '' :
        '<p class="empty-state">Aucun élément à trier pour le moment. Passez dans l\u2019espace prof pour préparer l\u2019exercice.</p>') +
      '</div>';
    fitTriStudent();
  }

  /* ---- Vue élève « train de cartes » ---- */
  function renderStudentTrain(t, ordered) {
    const oldStrip = studentRoot.querySelector('#tri-train-strip');
    const prevScroll = oldStrip ? oldStrip.scrollLeft : 0;
    const view = t.trainView === 'rows' ? 'rows' : 'line';
    const bins = binsOf();
    const itemIn = (b) => ordered.find((it) => String(placement[String(it.id)] || '') === String(b.id));
    const inMix = ordered.filter((it) => !placement[String(it.id)]);
    const mixHtml = inMix.map((it) => itemHtml(it, { noDelete: true })).join('');
    const binsHtml = bins.map((b, i) => {
      const it = itemIn(b);
      return binCardHtml(b, it ? itemHtml(it, { noDelete: true }) : '',
        'data-tri-drop="bin:' + esc(b.id) + '"', false, { train: i + 1 });
    }).join('');
    const mapHtml = view === 'line'
      ? '<div class="tri-train-map' + (trainNumbersOn() ? '' : ' tri-map-nonum') + '" id="tri-train-map" role="navigation" aria-label="Aperçu du train : cliquez une place pour y aller">' +
        bins.map((b, i) => {
          const it = itemIn(b);
          return '<button type="button" class="tri-map-cell' + (it ? ' is-filled' : '') + '" data-map-bin="' + esc(b.id) +
            '" title="Place ' + (i + 1) + (isDefaultLabel(b.label) ? '' : ' — ' + esc(b.label)) + '">' +
            '<span class="tri-map-n">' + (i + 1) + '</span>' + (it ? miniHtml(it) : '') + '</button>';
        }).join('') + '</div>'
      : '';
    studentRoot.innerHTML =
      '<div class="student tri-student-view tri-train-view">' +
      '<div class="student-toolbar">' +
      '<div class="instructions">' +
      (t.title ? '<strong class="tri-student-title">' + esc(t.title) + '</strong> ' : '') +
      (t.subtitle ? App.utils.resolveMediaInHtml(t.subtitle) : '') +
      '</div>' +
      '<div class="tools">' +
      '<button type="button" class="btn" id="tri-save"' + (allPlaced() ? '' : ' disabled') + '>Enregistrer mes réponses</button>' +
      '<button type="button" class="btn" id="tri-reset">Recommencer</button>' +
      '</div></div>' +
      '<div class="tri-workspace tri-student-workspace tri-train-ws tri-train-' + view + '">' +
      zoneHtml('tri-mix-student', 'data-tri-drop="mix"', 'À trier', mixHtml,
        'Tout est classé : vous pouvez enregistrer vos réponses.', mixStyleCss()) +
      '<div class="tri-train-strip" id="tri-train-strip">' + binsHtml + '</div>' +
      mapHtml +
      '</div>' +
      (itemsOf().length ? '' :
        '<p class="empty-state">Aucun élément à trier pour le moment. Passez dans l\u2019espace prof pour préparer l\u2019exercice.</p>') +
      '</div>';
    fitTriTrain(prevScroll);
  }

  /* Repère de la maquette : les places actuellement visibles dans la bande. */
  function syncTrainMap() {
    if (!studentRoot) return;
    const strip = studentRoot.querySelector('#tri-train-strip');
    const map = studentRoot.querySelector('#tri-train-map');
    if (!strip || !map) return;
    const l = strip.scrollLeft, r = l + strip.clientWidth;
    map.querySelectorAll('[data-map-bin]').forEach((cell) => {
      const bin = strip.querySelector('[data-tri-bin="' + String(cell.getAttribute('data-map-bin')).replace(/"/g, '\\"') + '"]');
      const vis = !!bin && (bin.offsetLeft + bin.offsetWidth > l + 4) && (bin.offsetLeft < r - 4);
      cell.classList.toggle('is-visible', vis);
    });
  }

  function fitTriTrain(prevScroll) {
    if (!studentRoot || studentRoot.hidden || !studentRoot.offsetWidth) return;
    const ws = studentRoot.querySelector('.tri-train-ws');
    if (!ws) return;
    const availH = Math.max(380, (window.innerHeight || 800) - ws.getBoundingClientRect().top - 16);
    ws.style.height = availH + 'px';
    const rows = ws.classList.contains('tri-train-rows');
    const mix = ws.querySelector('#tri-mix-student');
    const strip = ws.querySelector('#tri-train-strip');
    const map = ws.querySelector('#tri-train-map');
    if (map) map.style.maxHeight = Math.round(availH * 0.26) + 'px';
    /* Miniatures du mélange : taille naturelle × échelle choisie par le prof
       (petite ×1, moyenne ×1,5, grande ×2) ; chaque place du train fait 1,5 fois
       la miniature affichée et la carte posée la remplit exactement (CSS).
       L'aperçu du bas n'est pas concerné. */
    const mixBox = mix && mix.querySelector('.tri-items');
    if (mixBox) mixBox.querySelectorAll('.tri-item').forEach((el) => { el.style.zoom = ''; });
    measureThumb(mix);
    if (!strip) return;
    const headEl = strip.querySelector('.tri-bin-head');
    const headH = headEl ? headEl.offsetHeight : 32;
    const padX = 22;                                   // marges + contour d'une place (horizontal)
    const padY = headH + 26;                           // bandeau + marges + contour (vertical)
    const th = trainThumb.h, tw = trainThumb.w;
    let s = mixScaleOf();
    /* Réduction automatique si tout ne tient pas dans la fenêtre. */
    const mapH = map ? Math.min(map.scrollHeight, availH * 0.26) : 0;
    const sW = (strip.clientWidth - padX - 12) / (tw * TRAIN_SCALE);
    const sH = rows ? Infinity : (availH - padY - 22 - 40 - mapH - 64) / (th * (TRAIN_SCALE + 1));
    s = Math.max(1, Math.min(s, sW, sH));
    trainScaleEff = s;
    if (mix) mix.style.maxHeight = Math.round(Math.max(availH * (rows ? 0.3 : 0.28), th * s + 48)) + 'px';
    if (mixBox) mixBox.querySelectorAll('.tri-item').forEach((el) => { el.style.zoom = s === 1 ? '' : String(s); });
    const cardW = Math.round(tw * s * TRAIN_SCALE + padX);
    const cardH = Math.round(th * s * TRAIN_SCALE + padY);
    strip.style.setProperty('--tri-card-w', cardW + 'px');
    strip.style.setProperty('--tri-card-h', cardH + 'px');
    if (!rows) {
      /* Ligne continue : la bande a la hauteur des places (+ ascenseur). */
      strip.style.flex = '0 0 auto';
      strip.style.height = (cardH + 22) + 'px';
    }
    /* Les cartes posées remplissent leur place (plus de zoom) : taille pilotée par le CSS. */
    strip.querySelectorAll('.tri-item').forEach((el) => { el.style.zoom = ''; });
    strip.scrollLeft = prevScroll || 0;
    strip.addEventListener('scroll', syncTrainMap, { passive: true });
    syncTrainMap();
  }

  /* v143 : l'exercice occupe toute la hauteur de la fenêtre (zones de mélange
     et bacs répartis et centrés, sans bande vide en bas), et les miniatures
     de la zone de mélange s'agrandissent au maximum pour la remplir. */
  /* Plus grand agrandissement (zoom) qui fait tenir TOUTES les miniatures d'une
     zone dans sa hauteur et sa largeur, sans défilement. */
  function bestZoom(zone, box, items, maxZ) {
    const setZoom = (z) => items.forEach((el) => { el.style.zoom = z === 1 ? '' : String(z); });
    setZoom(1);
    if (!items.length) return 1;
    const room = () => zone.getBoundingClientRect().bottom - box.getBoundingClientRect().top - 12;
    const wMax = box.clientWidth;
    const used = () => {
      const t0 = box.getBoundingClientRect().top;
      let b = 0;
      items.forEach((el) => { b = Math.max(b, el.getBoundingClientRect().bottom); });
      return b - t0;
    };
    const fits = () => used() <= room() && items.every((el) => el.getBoundingClientRect().width <= wMax + 1);
    if (room() < 40) return 1;
    /* Tout tient déjà : on agrandit. Sinon : on RÉDUIT les miniatures (jusqu'à
       35 %) pour qu'elles tiennent toutes dans la zone. */
    let lo, hi;
    if (fits()) { lo = 1; hi = maxZ; } else { lo = 0.35; hi = 1; }
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2;
      setZoom(mid);
      if (fits()) lo = mid; else hi = mid;
    }
    setZoom(1);
    return lo;
  }

  function fitTriStudent() {
    if (!studentRoot || studentRoot.hidden) return;
    applyAdaptiveWidths(studentRoot);
    const ws = studentRoot.querySelector('.tri-student-workspace');
    if (!ws) return;
    const top = ws.getBoundingClientRect().top;
    const availH = Math.max(320, (window.innerHeight || 800) - top - 16);
    ws.style.height = availH + 'px';
    /* Les bacs de tri occupent toute la hauteur de leur emplacement (ils ne
       s'arrêtent plus au milieu de la page). */
    const binsBox = ws.querySelector('#tri-bins-student');
    if (binsBox) {
      binsBox.style.alignContent = 'stretch';
      binsBox.style.alignItems = 'stretch';
      binsBox.style.gridAutoRows = 'minmax(min-content, 1fr)';
      binsBox.style.minHeight = '0';
      binsBox.style.minWidth = '0';
    }
    /* Le contenu d'une zone ne doit JAMAIS faire changer la disposition : si
       malgré tout ça déborde, la zone défile sur elle-même. */
    ws.querySelectorAll('.tri-bin, #tri-mix-student').forEach((z) => { z.style.minHeight = '0'; z.style.overflow = 'auto'; });
    /* Zone de mélange : miniatures au maximum. */
    const mix = ws.querySelector('#tri-mix-student');
    const mixBox = mix && mix.querySelector('.tri-items');
    if (mix && mixBox) {
      const mi = Array.prototype.slice.call(mixBox.querySelectorAll('.tri-item'));
      const z = bestZoom(mix, mixBox, mi, 3);
      mi.forEach((el) => { el.style.zoom = z === 1 ? '' : String(z); });
    }
    /* Bacs : même agrandissement pour tous (le plus grand qui convient à chacun). */
    const bins = Array.prototype.slice.call(ws.querySelectorAll('.tri-bin'))
      .map((bin) => ({ bin, box: bin.querySelector('.tri-items') }))
      .filter((o) => o.box)
      .map((o) => Object.assign(o, { items: Array.prototype.slice.call(o.box.querySelectorAll('.tri-item')) }))
      .filter((o) => o.items.length);
    if (bins.length) {
      const z = Math.min.apply(null, bins.map((o) => bestZoom(o.bin, o.box, o.items, 2.5)));
      bins.forEach((o) => o.items.forEach((el) => { el.style.zoom = z === 1 ? '' : String(z); }));
    }
  }
  window.addEventListener('resize', () => {
    try {
      if (isTrain() && studentRoot && !studentRoot.hidden) {
        const s0 = studentRoot.querySelector('#tri-train-strip');
        fitTriTrain(s0 ? s0.scrollLeft : 0);
      } else fitTriStudent();
    } catch (err) { /* vue non affichée */ }
  });

  const allPlaced = () => itemsOf().length > 0 &&
    itemsOf().every((it) => placement[String(it.id)]);

  function openItemReading(id) {
    const it = itemById(id);
    if (!it) return;
    const ty = App.schema.Types[it.kind];
    if (ty && typeof ty.open === 'function') ty.open(it.data);
  }

  function onSaveTri() {
    if (!allPlaced()) return;
    /* Séquence consolidée : le fichier de résultats est UNIQUE et cumule
       TOUS les tableaux (associations ET tri) — même chemin de sauvegarde
       que l'exercice d'associations (App.student.saveResults). */
    if (App.student && App.student.saveResults) { App.student.saveResults(); return; }
    const res = computeResults(placement);
    const input = prompt('Ton nom (nom + prénom) :', '');
    if (input === null) return;
    const name = input.trim() || 'anonyme';
    const payload = {
      type: 'assoc3-result',
      version: 2,
      docType: 'tri',
      savedAt: new Date().toISOString(),
      student: { name },
      score: { total: res.total, max: res.max },
      /* Compatibilité avec le filtre du lecteur de résultats de l'atelier
         (Array.isArray(data.answers)) : le détail du tri vit dans tri.answers. */
      answers: [],
      tri: {
        title: tridata().title,
        bins: binsOf().map((b) => ({ id: b.id, label: b.label })),
        answers: res.answers
      }
    };
    const safeName = name.replace(/[^a-z0-9_\-]/gi, '_').toLowerCase() || 'anonyme';
    const stamp = payload.savedAt.replace(/[:.]/g, '-').slice(0, 19);
    const filename = 'resultat_' + safeName + '_' + stamp + '.json';
    App.utils.download(filename, JSON.stringify(payload, null, 2), 'application/json');
    alert('Le téléchargement des réponses a été lancé.\n\nFichier : ' + filename);
  }

  /* =========================================================
     GLISSER-DÉPOSER (pointer) — prof ET élève
     Un élément se dépose dans un bac (ou revient en mélange) ;
     côté prof cela DÉFINIT la réponse, côté élève cela RÉPOND.
     Un clic simple (sans glissement) ouvre l'élément.
     ========================================================= */
  function bindDnd(root, opts) {
    root.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, a, input, select, [contenteditable]')) return;
      const itemEl = e.target.closest('.tri-item[data-tri-item]');
      if (!itemEl) return;
      drag = {
        id: itemEl.getAttribute('data-tri-item'),
        itemEl,
        opts,
        started: false,
        x0: e.clientX,
        y0: e.clientY
      };
      e.preventDefault();
    });
  }

  /* Train « en ligne » : près des bords de la bande, le glissement la fait défiler. */
  function edgeScrollTick() {
    if (!drag || !drag.started || !drag.lastPt) return;
    const strip = document.getElementById('tri-train-strip');
    if (!strip || !strip.closest('.tri-train-line')) return;
    const r = strip.getBoundingClientRect();
    const x = drag.lastPt.x, y = drag.lastPt.y;
    if (y < r.top - 140 || y > r.bottom + 140) return;
    const zone = 80;
    let dx = 0;
    if (x < r.left + zone) dx = -Math.ceil((r.left + zone - x) / 4);
    else if (x > r.right - zone) dx = Math.ceil((x - (r.right - zone)) / 4);
    if (!dx) return;
    strip.scrollLeft += Math.max(-26, Math.min(26, dx));
    updateDropTarget(x, y);
  }
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.lastPt = { x: e.clientX, y: e.clientY };
    if (!drag.started) {
      if (Math.abs(e.clientX - drag.x0) < DRAG_THRESHOLD &&
          Math.abs(e.clientY - drag.y0) < DRAG_THRESHOLD) return;
      startGhost(e);
    }
    moveGhost(e);
    updateDropTarget(e.clientX, e.clientY);
  });

  window.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.started) {
      cleanupGhost(d);
      const target = dropTarget;
      setDropTarget(null);
      if (target) dropItem(d.id, target, d.opts);
      else if (typeof d.opts.afterDrag === 'function') d.opts.afterDrag();
    } else if (typeof d.opts.onClick === 'function') {
      d.opts.onClick(d.id);
    }
  });
  window.addEventListener('pointercancel', () => {
    if (drag && drag.started) cleanupGhost(drag);
    setDropTarget(null);
    drag = null;
  });

  function startGhost(e) {
    const rect = drag.itemEl.getBoundingClientRect();
    const ghost = drag.itemEl.cloneNode(true);
    ghost.classList.add('tri-ghost');
    /* Le fantôme a la taille NATURELLE de la miniature (celle qu'elle aura dans
       un bac), pas celle de la case agrandie du mélange. */
    const zk = parseFloat(drag.itemEl.style.zoom) || 1;
    ghost.style.zoom = '';
    ghost.style.width = (rect.width / zk) + 'px';
    ghost.style.height = (rect.height / zk) + 'px';
    ghost.style.left = '0';
    ghost.style.top = '0';
    ghost.style.transformOrigin = '0 0';
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    drag.gs = 1;
    drag.dx = (e.clientX - rect.left) / zk;
    drag.dy = (e.clientY - rect.top) / zk;
    if (isTrain() && rect.width > 0 && rect.height > 0) {
      if (drag.itemEl.closest('.tri-train-strip')) {
        /* Carte posée dans une place : le fantôme reprend la taille d'une miniature
           du MÉLANGE (taille naturelle × échelle choisie), pas celle de la place. */
        drag.gs = trainScaleEff;
        ghost.style.width = trainThumb.w + 'px';
        ghost.style.height = trainThumb.h + 'px';
        drag.dx = Math.max(0, Math.min(trainThumb.w * drag.gs, (e.clientX - rect.left) * trainThumb.w * drag.gs / rect.width));
        drag.dy = Math.max(0, Math.min(trainThumb.h * drag.gs, (e.clientY - rect.top) * trainThumb.h * drag.gs / rect.height));
      } else {
        /* Depuis le mélange : même taille affichée que la miniature. */
        drag.gs = zk;
        drag.dx = e.clientX - rect.left;
        drag.dy = e.clientY - rect.top;
      }
    }
    drag.itemEl.classList.add('tri-dragging');
    drag.started = true;
    drag.scrollTimer = setInterval(edgeScrollTick, 16);
  }

  function moveGhost(e) {
    if (!drag.ghost) return;
    drag.ghost.style.transform =
      'translate(' + (e.clientX - drag.dx) + 'px,' + (e.clientY - drag.dy) + 'px)' +
      (drag.gs && drag.gs !== 1 ? ' scale(' + drag.gs + ')' : '');
  }

  function cleanupGhost(d) {
    if (d.scrollTimer) { clearInterval(d.scrollTimer); d.scrollTimer = 0; }
    if (d.ghost && d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
    if (d.itemEl) d.itemEl.classList.remove('tri-dragging');
  }

  function zoneFromPoint(x, y) {
    const stack = (document.elementsFromPoint ? document.elementsFromPoint(x, y) : []);
    for (let i = 0; i < stack.length; i++) {
      const z = stack[i].closest ? stack[i].closest('[data-tri-drop]') : null;
      if (z) return z.getAttribute('data-tri-drop');
    }
    return null;
  }

  function setDropTarget(attr) {
    if (dropTarget === attr) return;
    document.querySelectorAll('.tri-drop-hover').forEach((el) => el.classList.remove('tri-drop-hover'));
    dropTarget = attr;
    if (!attr) return;
    const sel = attr === 'mix' ? '[data-tri-drop="mix"]' : '[data-tri-drop="' + attr.replace(/"/g, '\\"') + '"]';
    document.querySelectorAll(sel).forEach((el) => el.classList.add('tri-drop-hover'));
  }

  function updateDropTarget(x, y) {
    setDropTarget(zoneFromPoint(x, y));
  }

  /* Dépôt : attr = 'mix' ou 'bin:<id>'.
     - prof : définit la bonne réponse (réponse -> correct[item] = bin) ;
     - élève : enregistre la réponse de la session (placement[item] = bin). */
  function dropItem(id, attr, opts) {
    const binId = (attr && attr.indexOf('bin:') === 0) ? attr.slice(4) : null;
    /* Train de cartes : une place = une carte. Si la place est occupée, la carte
       présente part à l'ancienne place de la carte déplacée (échange) ou en mélange. */
    if (binId && isTrain()) {
      const stu = !!(opts && opts.mode === 'student');
      const where = (k) => stu ? (placement[String(k)] || null) : expectedOf(k);
      const prevBin = where(id);
      const occ = itemsOf().find((o) => String(o.id) !== String(id) && String(where(o.id) || '') === String(binId));
      if (occ) {
        if (stu) placement[String(occ.id)] = prevBin || null;
        else if (prevBin) tridata().correct[String(occ.id)] = String(prevBin);
        else delete tridata().correct[String(occ.id)];
      }
    }
    if (opts && opts.mode === 'student') {
      placement[String(id)] = binId || null;
      renderStudent();
      studentPlacementChanged(id, binId);
    } else {
      setExpected(id, binId);
    }
  }

  /* ===== Consolidation du score (côté élève) =====
     Chaque placement met à jour la contribution du tableau de TRI au
     score cumulé de la séquence :
     - un BON placement (l'élément est dans le bac attendu par le prof)
       rapporte 1 point (barème du tri : 1 point par élément bien placé)
       et déclenche la récompense visuelle choisie pour CE tableau (mode,
       intensité, bulle de points) ;
     - quand TOUS les éléments sont placés : le tableau est terminé — score
       figé + écran de fin (cumul de toute la séquence, même chemin que
       l'exercice d'associations) ;
     - si l'élève reprend un élément (retour en mélange) : la ligne du
       tableau sort du cumul et l'écran de fin s'efface. */
  function studentPlacementChanged(id, binId) {
    if (!App.student || !App.state.tableType) return;
    const idx = App.state.tableIndex();
    /* Récompense immédiate du bon placement (avant l'écran de fin). */
    if (binId) {
      const exp = expectedOf(id);
      if (exp && String(binId) === String(exp)) {
        const el = studentRoot &&
          studentRoot.querySelector('.tri-item[data-tri-item="' + String(id).replace(/"/g, '\\"') + '"]');
        const it = itemById(id);
        /* La bulle de points affiche la VALEUR DE L'ÉLÉMENT (v134). */
        if (el && App.student.placementReward) App.student.placementReward(el, itemPts(it));
        if (it && it.fx && App.fx && !fxDone[String(id)]) { fxDone[String(id)] = true; App.fx.fire(it.fx, el); }
      }
    }
    if (allPlaced()) {
      if (App.student.tableCompleted) App.student.tableCompleted();
      return;
    }
    if (App.student.clearTableResult) App.student.clearTableResult(idx);
    if (App.student.dismissEndScreen) App.student.dismissEndScreen();
    /* Un élément repris ou déplacé peut rendre le tableau inachevé : le
       bouton permanent « Tableau suivant » doit se re-griser. */
    if (App.student.syncNavButtons) App.student.syncNavButtons();
  }

  /* Clic simple : prof = éditer l'élément ; élève = lire le contenu. */
  function teacherClick(id) { editItem(id); }
  function studentClick(id) { openItemReading(id); }

  /* Brancher les comportements de clic dans bindDnd via opts.onClick. */
  const _bindDnd = bindDnd;
  bindDnd = function (root, opts) {
    opts.onClick = opts.mode === 'student' ? studentClick : teacherClick;
    opts.afterDrag = opts.mode === 'student'
      ? () => renderStudent()
      : () => renderTeacher();
    _bindDnd(root, opts);
  };

  /* =========================================================
     RÉACTION AUX CHANGEMENTS D'ÉTAT
     ========================================================= */
  T.syncViews = syncViews;

  T.init = function () {
    App.state.onChange(() => {
      syncViews();
      if (App.state.docType() !== 'tri') return;
      /* Changements venant du prof (données) : la session élève repart
         d'un mélange neuf ; les réponses déjà posées par l'élève dans la
         séance sont conservées si les éléments existent toujours. */
      const valid = {};
      itemsOf().forEach((it) => { valid[String(it.id)] = true; });
      Object.keys(placement).forEach((k) => { if (!valid[k]) delete placement[k]; });
      if (mixOrder.length !== itemsOf().length) T.reset();
      else renderStudent();
    });
    syncViews();
  };

  /* Résultats COURANTS du tableau de tri (côté élève) : utilisé par la
     consolidation du score (js/student.js) — 1 point par élément bien
     placé, comptés uniquement si le prof a défini un bac attendu. */
  T.currentResults = function () { return computeResults(placement); };
  /* Tout est posé ? (tableau de tri terminé — bouton « Tableau suivant ») */
  T.allPlaced = allPlaced;

  /* ---- Exposition pour les tests ---- */
  T.__test = {
    computeResults,
    setExpected,
    dropItem,
    dropStudent: (id, attr) => dropItem(id, attr, { mode: 'student' }),
    placement: () => placement,
    setPlacement: (id, binId) => { placement[String(id)] = binId || null; },
    renderTeacher,
    renderStudent,
    teacherRoot: () => teacherRoot,
    studentRoot: () => studentRoot,
    addBinDirect: (label) => { tridata().bins.push({ id: App.utils.uid('b'), label }); App.state.persist(); },
    addItemDirect: (kind, data) => {
      const it = { id: App.utils.uid('ti'), kind, data };
      tridata().items.push(it);
      App.state.persist();
      return it;
    }
  };
})();
