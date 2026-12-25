/* js/teacher.js */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.teacher = 142;
  const App = window.App;
  const T = (App.teacher = {});
  const esc = App.utils.escapeHtml;

  let root = null;
  let editingRowId = null;
  let selectedRowId = null;
  let editingModuleId = null;
  let editingCellCtx = null;
  let flattenedRowIds = new Set();
  let rowsView = (() => {
    try { return localStorage.getItem('assoc3-rows-view') === 'compact' ? 'compact' : 'modules'; }
    catch (e) { return 'modules'; }
  })();

  const $ = (sel) => root.querySelector(sel);
  const $$ = (sel) => [...root.querySelectorAll(sel)];

  /* Source affichable : « media:<clé> » -> URL de blob (js/media.js). */
  function resolveSrc(src) {
    if (App.media && typeof App.media.resolve === 'function') return App.media.resolve(src);
    return src;
  }

  function cfg() { return App.state.config(); }
  function assocMods() { return cfg().modules.filter((m) => m.role === 'associate'); }
  function allMods()   { return cfg().modules; }

  /* =========================================================
     MONTAGE
     ========================================================= */
  /* Gestion des modules pilotée depuis la maquette (js/maquette.js) */
  T.addModule = function (zone) { startAddModule(zone); };
  T.editModule = startEditModule;
  T.moduleContents = showModuleContents;
  T.editRowModule = startEditRow;
  T.removeModule = deleteModule;

  /* =========================================================
     DIALOGUES RAPIDES DEPUIS LA MAQUETTE (boutons ✎ et ⌗)
     ========================================================= */
  const gridNLocal = (v) => { v = Math.floor(Number(v)); return v >= 1 && v <= 4 ? v : 0; };
  const cloneData = (o) => JSON.parse(JSON.stringify(o));
  /* Libellé affichable d'un module (repli : identifiant). */
  const modLabelOf = (m) => (m && (m.label || String(m.id || ''))) || '';
  /* Options « N par ligne / tous sur une ligne » des fenêtres de grille. */
  const gridOptsLocal = (cur) => '<option value="0"' + (!cur ? ' selected' : '') +
      '>Tous sur une ligne</option>' +
    [1, 2, 3, 4].map((n) => '<option value="' + n + '"' + (cur === n ? ' selected' : '') +
      '>' + n + ' par ligne</option>').join('');

  function openTextDialog(kind) {
    const isTitle = kind !== 'subtitle';
    const c = cfg();
    const t = c.theme || {};
    const sizes = isTitle ? App.theme.TITLE_SIZES : App.theme.SUBTITLE_SIZES;
    const sizeKey = isTitle ? 'titleSize' : 'subtitleSize';
    const value = isTitle ? (c.title || '') : (c.subtitle || '');
    const sizeVal = App.theme.resolve(t)[sizeKey];
    const fontKey = isTitle ? 'titleFont' : 'subtitleFont';
    const ownFont = t[fontKey] || '';
    /* Seule la police du paramètre concerné ; la police d'interface reste
       le réglage global par défaut (elle se règle dans chaque éditeur riche). */
    const fontOpts = Object.keys(App.theme.FONTS).map((k) =>
      '<option value="' + k + '"' + (k === ownFont ? ' selected' : '') + '>' +
      esc(App.theme.FONTS[k].label) + '</option>').join('');
    const ownFontOpts = '<option value=""' + (!ownFont ? ' selected' : '') + '>' +
      'Par défaut (syst\u00e8me)</option>' + fontOpts;
    const sizeOpts = Object.keys(sizes).map((k) =>
      '<option value="' + k + '"' + (k === sizeVal ? ' selected' : '') + '>' +
      esc(sizes[k].label) + '</option>').join('');

    const contentField = isTitle
      ? '<input id="tx-content" type="text" value="' + esc(value) + '">'
      : '<div class="rte" data-rte-module="__subtitle__" data-rte-field="subtitle">' +
          rteToolbarHtml() +
          '<div class="rte-editor" contenteditable="true" ' +
          'data-placeholder="Consigne (ce que verra l\u2019\u00e9l\u00e8ve)">' + rteEditorHtml(value) + '</div>' +
        '</div>';

    App.modal.open({
      title: isTitle ? 'Modifier le titre' : 'Modifier la consigne',
      html:
        '<form id="tx-form" novalidate onsubmit="return false">' +
          '<div class="field"><label for="tx-content">' +
            (isTitle ? 'Titre' : 'Consigne (ce que verra l\u2019\u00e9l\u00e8ve)') + '</label>' +
            contentField + '</div>' +
          '<div class="inline">' +
            '<div class="field"><label for="tx-size">Taille</label>' +
              '<select id="tx-size">' + sizeOpts + '</select></div>' +
            (isTitle
              ? '<div class="field field-auto"><label for="tx-color">Couleur</label><span class="inline">' +
                '<input id="tx-color" type="color" value="' +
                esc(t.titleColor || t.ink || '#1f2937') + '">' +
                '<button type="button" class="btn link" id="tx-color-auto">Auto</button></span></div>'
              : '') +
            '<div class="field"><label for="tx-tfont">Police ' +
              (isTitle ? 'du titre' : 'de la consigne') + '</label>' +
              '<select id="tx-tfont">' + ownFontOpts + '</select></div>' +
          '</div>' +
          '<div class="form-actions">' +
            '<button type="button" class="btn" data-close>Fermer</button>' +
            '<button type="button" class="btn primary" id="tx-save">Appliquer</button>' +
          '</div>' +
        '</form>'
    });

    let autoColor = false;
    const colorInput = document.getElementById('tx-color');
    if (isTitle) {
      document.getElementById('tx-color-auto').addEventListener('click', () => {
        autoColor = true;
        colorInput.value = t.ink || '#1f2937';
      });
      colorInput.addEventListener('input', () => { autoColor = false; });
    }
    document.getElementById('tx-save').addEventListener('click', () => {
      const c2 = cloneData(cfg());
      c2.theme = Object.assign({}, c2.theme, {
        [sizeKey]: document.getElementById('tx-size').value,
        [fontKey]: document.getElementById('tx-tfont').value
      });
      if (isTitle) {
        c2.title = String(document.getElementById('tx-content').value).trim();
        c2.theme.titleColor = autoColor ? '' : (colorInput.value || '');
      } else {
        const editor = document.querySelector(
          '[data-rte-module="__subtitle__"][data-rte-field="subtitle"] .rte-editor');
        const raw = editor ? editor.innerHTML : '';
        const withRefs = App.utils.htmlWithMediaRefs ? App.utils.htmlWithMediaRefs(raw) : raw;
        c2.subtitle = App.utils.sanitizeRich(withRefs);
      }
      c2.theme = App.theme.resolve(c2.theme);
      App.state.updateConfig(c2);
      App.modal.close();
    });
    bindFieldEvents(document.getElementById('tx-form'));
    const focusEl = isTitle
      ? document.getElementById('tx-content')
      : document.querySelector('[data-rte-module="__subtitle__"] .rte-editor');
    if (focusEl) focusEl.focus();
  }

  /* Position des panneaux d'information : plateau (défaut), réserves,
     ou pleine hauteur (les deux) — les anciens réglages sont convertis. */
  function asideModeLocal(l) {
    if (l && l.infosAside) return String(l.infosAside);
    return (l && l.infosBesidePools) ? 'pools' : 'board';
  }

  /* Fenêtre ⌗ du PLATEAU : uniquement la disposition sur le plateau.
     Les options des réserves sont dans la fenêtre ⌗ des réserves, celles
     des panneaux d'information dans leurs propres boutons ⚙ (tiroirs). */
  /* Zones d'accueil du plateau : mise en forme du texte affiché dans une
     case vide (nom du module) — police, taille, couleur, opacité. */
  const SLOT_FONTS = [
    ['', 'Police par défaut'],
    ['Georgia, serif', 'Georgia (serif)'],
    ['"Times New Roman", serif', 'Times New Roman (serif)'],
    ['Arial, Helvetica, sans-serif', 'Arial (sans-serif)'],
    ['Verdana, sans-serif', 'Verdana (sans-serif)'],
    ['"Trebuchet MS", sans-serif', 'Trebuchet MS (sans-serif)'],
    ['"Courier New", monospace', 'Courier New (machine)'],
    ['"Comic Sans MS", cursive', 'Comic Sans MS (manuscrite)']
  ];
  const SLOT_SIZES = [
    ['', 'Taille par défaut'],
    ['0.7rem', 'Très petit'], ['0.8rem', 'Petit'], ['0.9rem', 'Moyen'],
    ['1rem', 'Grand'], ['1.15rem', 'Très grand']
  ];
  const SLOT_OPS = [
    ['', 'Bien visible (100 %)'], ['0.8', 'Discret (80 %)'], ['0.6', 'Très discret (60 %)'],
    ['0.4', 'Filigrane (40 %)']
  ];
  const selHtml = (id, opts, cur, aria) =>
    '<select id="' + id + '"' + (aria ? ' aria-label="' + esc(aria) + '"' : '') + '>' +
    opts.map(([v, lbl]) => '<option value="' + esc(v) + '"' +
      ((cur || '') === v ? ' selected' : '') + '>' + esc(lbl) + '</option>').join('') +
    '</select>';

  /* =========================================================
     FENÊTRES « PRÉSENTATION » (réserves et plateau) — socle commun :
     - curseur de grille (Auto + 1 à 4) en haut de la fenêtre ;
     - mini-maquette des bacs telle qu'ils sont disposés chez l'élève ;
     - sélection d'un bac au clic (Ctrl+clic : plusieurs à la fois) ;
     - UNE zone de réglage (contour + fond) appliquée aux bacs choisis ;
     - plus de bouton « Appliquer » : enregistré automatiquement à la
       fermeture de la fenêtre.
     ========================================================= */
  function openBacsDialog(opts) {
    const sel = new Set();       /* bacs sélectionnés */
    const edits = {};            /* réglages modifiés, par bac */
    let gridVal = opts.gridVal;  /* valeur du curseur (0 = Auto) */

    const spanOfB = (b) => Math.max(0.5, Number(b.span) || 1);
    const stateOf = (b) => Object.assign({ w: b.w, c: b.c, bg: b.bg, s: b.s || 'dashed',
      iBg: b.iBg || '', iW: b.iW || '', iC: b.iC || '#334155' }, edits[b.id] || {});

    const bacBox = (b) => {
      const st = stateOf(b);
      const css = [];
      if (st.w >= 1) css.push('border:' + st.w + 'px ' + (st.s || 'dashed') + ' ' + st.c);
      else css.push('border:1px dashed #cbd5e1');
      if (st.bg) css.push('background:' + st.bg);
      /* Aperçu du style des ÉTIQUETTES du bac : le libellé est habillé
         comme le seront les modules dans le bac. */
      const iCss = [];
      if (st.iBg) iCss.push('background:' + st.iBg);
      if (st.iW === '0') iCss.push('border:none');
      else if (st.iW && Number(st.iW) >= 1) iCss.push('border:' + Number(st.iW) + 'px solid ' + (st.iC || '#334155'));
      return '<div class="rg-map-bac' + (sel.has(b.id) ? ' is-sel' : '') +
        '" data-rg-bac="' + esc(b.id) + '" style="' + esc(css.join(';')) +
        '" title="' + esc(b.label) + ' — cliquez pour sélectionner (Ctrl+clic : plusieurs)">' +
        '<span' + (iCss.length ? ' style="' + esc(iCss.join(';')) + '"' : '') + '>' + esc(b.label) + '</span></div>';
    };

    /* Mini-maquette : mêmes groupements que chez l'élève (grille N par
       ligne avec les largeurs relatives, ou une seule ligne en Auto). */
    const renderMap = () => {
      const mapEl = document.getElementById('rg-map');
      if (!mapEl) return;
      const bacs = opts.bacs();
      let html = '';
      if (bacs.length) {
        if (gridVal >= 1 && bacs.length > gridVal) {
          const rows = [];
          for (let i = 0; i < bacs.length; i += gridVal) {
            const g = bacs.slice(i, i + gridVal);
            rows.push('<div class="rg-map-line" style="display:grid;grid-template-columns:' +
              g.map((b) => spanOfB(b) + 'fr').join(' ') + '">' + g.map(bacBox).join('') + '</div>');
          }
          html = rows.join('');
        } else {
          html = '<div class="rg-map-line" style="display:grid;grid-template-columns:' +
            bacs.map((b) => spanOfB(b) + 'fr').join(' ') + '">' + bacs.map(bacBox).join('') + '</div>';
        }
      } else {
        html = '<p class="hint">Aucun module « à associer » pour l’instant.</p>';
      }
      mapEl.innerHTML = html;
    };

    /* Zone de réglage : reflète le (ou les) bac(s) sélectionné(s). */
    const syncZone = () => {
      const zoneEl = document.getElementById('rg-zone');
      if (!zoneEl) return;
      zoneEl.classList.toggle('is-disabled', !sel.size);
      const first = [...sel][0];
      const b0 = first ? opts.bacs().find((b) => b.id === first) : null;
      if (b0) {
        const st = stateOf(b0);
        const wSel = document.getElementById('rg-w');
        const cIn = document.getElementById('rg-c');
        const bgSel = document.getElementById('rg-bg');
        const sSel = document.getElementById('rg-s');
        const ibgSel = document.getElementById('rg-ibg');
        const iwSel = document.getElementById('rg-iw');
        const icSel = document.getElementById('rg-ic');
        if (wSel) wSel.value = String(st.w);
        if (cIn) cIn.value = st.c;
        if (bgSel) bgSel.value = st.bg || '';
        if (sSel) sSel.value = st.s || 'dashed';
        if (ibgSel) ibgSel.value = st.iBg || '';
        if (iwSel) iwSel.value = String(st.iW || '');
        if (icSel) icSel.value = st.iC || '#334155';
      }
      const cnt = document.getElementById('rg-sel-count');
      if (cnt) cnt.textContent = sel.size === 0 ? 'aucun sélectionné'
        : sel.size === 1 ? '1 sélectionné' : sel.size + ' sélectionnés';
    };

    /* Changement dans la zone : mémorisé pour chaque bac sélectionné,
       aperçu immédiat dans la mini-maquette, enregistré à la fermeture. */
    const zoneChange = () => {
      if (!sel.size) return;
      const wSel = document.getElementById('rg-w');
      const cIn = document.getElementById('rg-c');
      const bgSel = document.getElementById('rg-bg');
      const sSel = document.getElementById('rg-s');
      const w = wSel ? Math.max(0, Math.min(5, Math.floor(Number(wSel.value) || 0))) : 0;
      const c = cIn ? String(cIn.value || opts.zone.colorDefault) : opts.zone.colorDefault;
      const bg = bgSel ? String(bgSel.value || '') : '';
      const s = sSel ? String(sSel.value || 'dashed') : 'dashed';
      /* Réglages des ÉTIQUETTES du bac (réserves uniquement) : fond, contour
         et couleur, appliqués aux modules DANS chaque bac sélectionné. */
      const ibgSel = document.getElementById('rg-ibg');
      const iwSel = document.getElementById('rg-iw');
      const icSel = document.getElementById('rg-ic');
      const iBg = ibgSel ? String(ibgSel.value || '') : '';
      const iW = iwSel ? String(iwSel.value) : '';
      const iC = icSel ? String(icSel.value || '#334155') : '#334155';
      sel.forEach((id) => { edits[id] = { w, c, bg, s, iBg, iW, iC }; });
      renderMap();
    };

    const wOpts = '<option value="0">Aucun contour</option>' +
      [1, 2, 3, 4, 5].map((n) => '<option value="' + n + '">' + n + ' px</option>').join('');

    App.modal.open({
      title: opts.title,
      wide: true,
      html:
        '<form id="grid-form" novalidate>' +
          (opts.topHtml || '') +
          '<div class="field rg-slider-field"><label for="rg-cols-r">' + esc(opts.gridLabel) +
            ' : <strong id="rg-cols-val">' + (gridVal >= 1 ? gridVal + ' par ligne' : 'Auto') + '</strong></label>' +
            '<input type="range" id="rg-cols-r" min="0" max="4" step="1" value="' + gridVal + '" aria-label="' + esc(opts.gridLabel) + '">' +
            '<div class="rg-scale" aria-hidden="true"><span>Auto</span><span>1</span><span>2</span><span>3</span><span>4</span></div>' +
          '</div>' +
          '<div class="field"><label>' + esc(opts.mapLabel) + '</label>' +
            '<div class="rg-map" id="rg-map"></div>' +
          '</div>' +
          '<fieldset class="module-fieldset" id="rg-zone"><legend>' + esc(opts.zone.legend) +
            ' — <span id="rg-sel-count">aucun sélectionné</span></legend>' +
            '<div class="inline" style="gap:1rem;align-items:center;flex-wrap:wrap">' +
              '<label class="inline" style="gap:.35rem">Contour' +
                '<select id="rg-w" aria-label="Taille du contour">' + wOpts + '</select>' +
              '</label>' +
              '<label class="inline" style="gap:.35rem">Couleur du contour' +
                '<input type="color" id="rg-c" value="' + esc(opts.zone.colorDefault) + '" aria-label="Couleur du contour">' +
              '</label>' +
              (opts.zone.styleOpts
                ? '<label class="inline" style="gap:.35rem">Type de trait' +
                  '<select id="rg-s" aria-label="Type de trait du contour">' + opts.zone.styleOpts + '</select>' +
                '</label>'
                : '') +
              '<label class="inline" style="gap:.35rem">' + esc(opts.zone.bgLabel) +
                selHtml('rg-bg', POOL_PASTELS, '', 'Couleur de fond') +
              '</label>' +
            '</div>' +
            (opts.zone.itemOpts
              ? '<div class="inline" style="gap:1rem;align-items:center;flex-wrap:wrap;margin-top:.4rem">' +
                  '<label class="inline" style="gap:.35rem">Fond des étiquettes' +
                    selHtml('rg-ibg', POOL_PASTELS, '', 'Couleur de fond des étiquettes') +
                  '</label>' +
                  '<label class="inline" style="gap:.35rem">Contour des étiquettes' +
                    '<select id="rg-iw" aria-label="Taille du contour des étiquettes">' +
                      '<option value="">Contour standard</option>' +
                      '<option value="0">Aucun contour</option>' +
                      [1, 2, 3, 4, 5].map((n) => '<option value="' + n + '">' + n + ' px</option>').join('') +
                    '</select>' +
                  '</label>' +
                  '<label class="inline" style="gap:.35rem">Couleur du contour' +
                    '<input type="color" id="rg-ic" value="#334155" aria-label="Couleur du contour des étiquettes">' +
                  '</label>' +
                '</div>'
              : '') +
            '<div class="hint" style="margin:.3rem 0 0">Cliquez sur un bac dans la maquette ci-dessus ' +
              '(Ctrl+clic pour en choisir plusieurs), réglez son contour et son fond ici : ' +
              'l’aperçu se met à jour aussitôt et tout est enregistré à la fermeture de la fenêtre.</div>' +
          '</fieldset>' +
          (opts.extraHtml || '') +
          '<div class="form-actions"><button type="button" class="btn" data-close>Fermer</button></div>' +
        '</form>',
      onClose: () => opts.apply(gridVal, edits)
    });

    const slider = document.getElementById('rg-cols-r');
    if (slider) slider.addEventListener('input', (ev) => {
      gridVal = Math.max(0, Math.min(4, Math.floor(Number(ev.target.value) || 0)));
      const lbl = document.getElementById('rg-cols-val');
      if (lbl) lbl.textContent = gridVal >= 1 ? gridVal + ' par ligne' : 'Auto';
      renderMap();
    });
    const mapEl = document.getElementById('rg-map');
    if (mapEl) mapEl.addEventListener('click', (e) => {
      const bac = e.target.closest('[data-rg-bac]');
      if (!bac) return;
      const id = bac.getAttribute('data-rg-bac');
      if (e.ctrlKey || e.metaKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); }
      else { sel.clear(); sel.add(id); }
      syncZone(); renderMap();
    });
    ['rg-w', 'rg-c', 'rg-bg'].concat(opts.zone.styleOpts ? ['rg-s'] : [])
      .concat(opts.zone.itemOpts ? ['rg-ibg', 'rg-iw', 'rg-ic'] : []).forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', zoneChange);
    });
    renderMap(); syncZone();
  }

  /* Fenêtre ⌗ du PLATEAU : grille (curseur), mini-maquette des colonnes,
     contour et fond par colonne sélectionnée, texte des cases vides. */
  function openBoardGridDialog() {
    const l = cfg().layout || {};
    /* Réglages du TEXTE des cases et du CADRE du plateau : mémorisés à la
       volée (la fenêtre étant enregistrée à la fermeture, le DOM n'est plus
       lisible alors). */
    const textSet = {};
    const grabText = () => {
      const g = (id) => { const el = document.getElementById(id); return el ? String(el.value) : ''; };
      const fnt = g('gd-sfont'); if (fnt) textSet.slotFont = fnt; else delete textSet.slotFont;
      const sz = g('gd-stsize'); if (sz) textSet.slotTextSize = sz; else delete textSet.slotTextSize;
      textSet.slotTextColor = g('gd-stc') || '#b6bfcc';
      const op = g('gd-sop'); if (op) textSet.slotTextO = Number(op); else delete textSet.slotTextO;
      /* Cadre du plateau : fond + contour de l'ensemble (tout le plateau). */
      const bw = Math.max(0, Math.min(5, Math.floor(Number(g('gd-bw')) || 0)));
      if (bw >= 1) {
        textSet.boardBorderW = bw;
        textSet.boardBorderC = g('gd-bc') || '#94a3b8';
      } else { delete textSet.boardBorderW; delete textSet.boardBorderC; }
      const bbg = g('gd-bbg'); if (bbg) textSet.boardBg = bbg; else delete textSet.boardBg;
    };
    const curW = (l.boardBorderW != null) ? Math.max(0, Math.min(5, Math.floor(Number(l.boardBorderW) || 0))) : 0;
    const bwOpts = '<option value="0"' + (curW === 0 ? ' selected' : '') + '>Aucun contour</option>' +
      [1, 2, 3, 4, 5].map((n) => '<option value="' + n + '"' + (curW === n ? ' selected' : '') + '>' + n + ' px</option>').join('');
    openBacsDialog({
      title: 'Présentation du plateau',
      gridVal: l.boardCols || 0,
      gridLabel: 'Modules par ligne sur le plateau',
      mapLabel: 'Colonnes du plateau — cliquez pour en régler une, Ctrl+clic pour en choisir plusieurs',
      bacs: () => assocMods().map((m) => ({
        id: m.id, label: modLabelOf(m), span: m.span,
        w: (m.slotBorderW != null) ? m.slotBorderW : (l.slotBorderW != null ? l.slotBorderW : 1),
        c: m.slotBorderC || l.slotBorderC || '#cbd5e1',
        bg: m.slotBg || l.slotBg || ''
      })),
      zone: {
        legend: 'Colonne(s) sélectionnée(s)',
        bgLabel: 'Fond des cases',
        colorDefault: '#cbd5e1'
      },
      extraHtml:
        '<fieldset class="module-fieldset"><legend>Cadre du plateau — fond et contour de l\'ensemble</legend>' +
          '<div class="inline" style="gap:1rem;align-items:center;flex-wrap:wrap">' +
            '<label class="inline" style="gap:.35rem">Contour' +
              '<select id="gd-bw" aria-label="Taille du contour du plateau">' + bwOpts + '</select>' +
            '</label>' +
            '<label class="inline" style="gap:.35rem">Couleur du contour' +
              '<input type="color" id="gd-bc" value="' + esc(l.boardBorderC || '#94a3b8') + '" aria-label="Couleur du contour du plateau">' +
            '</label>' +
            '<label class="inline" style="gap:.35rem">Fond du plateau' +
              selHtml('gd-bbg', POOL_PASTELS, l.boardBg || '', 'Couleur de fond du plateau') +
            '</label>' +
          '</div>' +
        '</fieldset>' +
        '<fieldset class="module-fieldset"><legend>Texte affiché dans les cases vides (tout le plateau)</legend>' +
          '<div class="inline" style="gap:1rem;align-items:center;flex-wrap:wrap">' +
            '<label class="inline" style="gap:.35rem">Police' +
              selHtml('gd-sfont', SLOT_FONTS, l.slotFont || '', 'Police du texte des zones') +
            '</label>' +
            '<label class="inline" style="gap:.35rem">' +
              selHtml('gd-stsize', SLOT_SIZES, l.slotTextSize || '', 'Taille du texte des zones') +
            '</label>' +
            '<label class="inline" style="gap:.35rem">Couleur' +
              '<input type="color" id="gd-stc" value="' + esc(l.slotTextColor || '#b6bfcc') + '" aria-label="Couleur du texte des zones">' +
            '</label>' +
            '<label class="inline" style="gap:.35rem">Opacité' +
              selHtml('gd-sop', SLOT_OPS, l.slotTextO === undefined ? '' : String(l.slotTextO), 'Opacité du texte des zones') +
            '</label>' +
          '</div>' +
        '</fieldset>' +
        '<p class="hint">Le <strong>plateau</strong> est la zone où l’élève dépose ses réponses. ' +
          'Dans chaque ligne, les largeurs réglées avec les poignées sont conservées. ' +
          'Les réserves se règlent avec le bouton ⌗ de la zone « Réserves », ' +
          'la position des réserves (au-dessus, en dessous, à gauche, à droite) se choisit ' +
          'directement sur la ligne du titre de la maquette.</p>',
      apply: (gridVal, edits) => {
        /* textSet est mémorisé à la volée (change) ET une première fois
           à l'ouverture : à la fermeture, le DOM est déjà vidé. Les clés
           absentes de textSet (réglage remis sur « par défaut » / « aucun »)
           sont supprimées du layout au lieu de conserver l'ancienne valeur. */
        const c2 = cloneData(cfg());
        ['slotFont', 'slotTextSize', 'slotTextO', 'boardBorderW', 'boardBorderC', 'boardBg']
          .forEach((k) => { if (!(k in textSet)) delete c2.layout[k]; });
        c2.layout = Object.assign({}, c2.layout, Object.assign({ boardCols: gridVal }, textSet));
        c2.modules = c2.modules.map((m) => {
          if (m.role !== 'associate') return m;
          const ed = edits[m.id];
          if (!ed) return m;
          const out = Object.assign({}, m);
          out.slotBorderW = ed.w;
          if (ed.w >= 1) out.slotBorderC = ed.c; else delete out.slotBorderC;
          if (ed.bg) out.slotBg = ed.bg; else delete out.slotBg;
          return out;
        });
        App.state.updateConfig(c2);
      }
    });
    ['gd-sfont', 'gd-stsize', 'gd-stc', 'gd-sop', 'gd-bw', 'gd-bc', 'gd-bbg'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', grabText);
    });
    grabText();   /* mémorise l'état initial (relevé à chaque changement ensuite) */
  }


  /* Types de trait du contour des bacs (⌗ réserves → zone de réglage). */
  const BORDER_STYLES = '<option value="dashed">Pointillés (défaut)</option>' +
    '<option value="solid">Plein</option>' +
    '<option value="double">Double</option>';

  const POOL_PASTELS = [
    ['', 'Aucune (couleur par défaut)'],
    ['#fde68a', 'Jaune pastel'],
    ['#fbcfe8', 'Rose pastel'],
    ['#bfdbfe', 'Bleu pastel'],
    ['#bbf7d0', 'Vert pastel'],
    ['#ddd6fe', 'Violet pastel'],
    ['#fed7aa', 'Orange pastel'],
    ['#99f6e4', 'Turquoise pastel'],
    ['#e5e7eb', 'Gris clair']
  ];

  /* Fenêtre ⌗ des RÉSERVES : curseur de grille, mini-maquette des bacs
     (tels que disposés chez l'élève), contour et fond par bac sélectionné.
     La POSITION des réserves (au-dessus / en dessous / à gauche / à droite)
     se choisit maintenant directement sur la ligne du titre de la maquette. */
  function openReserveGridDialog() {
    const l = cfg().layout || {};
    /* Cadre de la réserve (l'ensemble des bacs) : mémorisé à la volée,
       appliqué à la fermeture avec le reste. */
    const frameSet = {};
    const grabFrame = () => {
      const g = (id) => { const el = document.getElementById(id); return el ? String(el.value) : ''; };
      const bw = Math.max(0, Math.min(5, Math.floor(Number(g('rs-w')) || 0)));
      if (bw >= 1) {
        frameSet.reserveBorderW = bw;
        frameSet.reserveBorderC = g('rs-c') || '#94a3b8';
      } else { delete frameSet.reserveBorderW; delete frameSet.reserveBorderC; }
      const bg = g('rs-bg'); if (bg) frameSet.reserveBg = bg; else delete frameSet.reserveBg;
    };
    const curRW = (l.reserveBorderW != null) ? Math.max(0, Math.min(5, Math.floor(Number(l.reserveBorderW) || 0))) : 0;
    const rwOpts = '<option value="0"' + (curRW === 0 ? ' selected' : '') + '>Aucun contour</option>' +
      [1, 2, 3, 4, 5].map((n) => '<option value="' + n + '"' + (curRW === n ? ' selected' : '') + '>' + n + ' px</option>').join('');
    openBacsDialog({
      title: 'Présentation des réserves',
      gridVal: l.poolsCols || 0,
      gridLabel: 'Bacs par ligne dans les réserves',
      mapLabel: 'Bacs des réserves — cliquez pour en régler un, Ctrl+clic pour en choisir plusieurs',
      bacs: () => assocMods().map((m) => ({
        id: m.id, label: modLabelOf(m), span: m.poolSpan,
        w: (m.poolBorderW != null) ? m.poolBorderW : (l.poolBorderW != null ? l.poolBorderW : 1),
        c: m.poolBorderC || l.poolBorderC || '#2563eb',
        s: m.poolBorderS || l.poolBorderS || 'dashed',
        bg: m.poolColor || '',
        iBg: m.itemBg || '',
        iW: (m.itemBorderW != null) ? String(m.itemBorderW) : '',
        iC: m.itemBorderC || '#334155'
      })),
      zone: {
        legend: 'Bac(s) sélectionné(s)',
        bgLabel: 'Fond du bac',
        colorDefault: '#2563eb',
        styleOpts: BORDER_STYLES,
        itemOpts: true
      },
      /* Cadre de la réserve (l'ensemble des bacs) : placé EN TÊTE de fenêtre,
         au-dessus du curseur du nombre de bacs. */
      topHtml:
        '<fieldset class="module-fieldset"><legend>Cadre de la réserve — fond et contour de l\'ensemble des bacs</legend>' +
          '<div class="inline" style="gap:1rem;align-items:center;flex-wrap:wrap">' +
            '<label class="inline" style="gap:.35rem">Contour' +
              '<select id="rs-w" aria-label="Taille du contour de la réserve">' + rwOpts + '</select>' +
            '</label>' +
            '<label class="inline" style="gap:.35rem">Couleur du contour' +
              '<input type="color" id="rs-c" value="' + esc(l.reserveBorderC || '#94a3b8') + '" aria-label="Couleur du contour de la réserve">' +
            '</label>' +
            '<label class="inline" style="gap:.35rem">Fond de la réserve' +
              selHtml('rs-bg', POOL_PASTELS, l.reserveBg || '', 'Couleur de fond de la réserve') +
            '</label>' +
          '</div>' +
        '</fieldset>' +
        '<p class="hint">Le <strong>contour</strong> s’applique au <strong>bac</strong> lui-même ' +
          'et la couleur teinte le <strong>fond du bac</strong> côté élève. ' +
          'Les réglages « étiquettes » (fond, contour) concernent les <strong>modules DANS le bac</strong> ' +
          'et <strong>restent visibles quand l\'étiquette est déposée dans le plateau</strong>. ' +
          'L’organisation des étiquettes <strong>à l’intérieur de chaque bac</strong> ' +
          '(étiquettes par ligne) se règle dans la fenêtre du module, sous le type de contenu. ' +
          'Le plateau se règle avec le bouton ⌗ de la zone « Plateau », ' +
          'les panneaux d’information avec le bouton ⚙ de chaque tiroir « Infos ».</p>',
      apply: (gridVal, edits) => {
        const c2 = cloneData(cfg());
        c2.layout = Object.assign({}, c2.layout, { poolsCols: gridVal });
        /* Cadre de la réserve : les clés absentes (réglage remis sur
           « aucun » / « aucune ») sont effacées au lieu de coller. */
        ['reserveBorderW', 'reserveBorderC', 'reserveBg'].forEach((k) => {
          if (!(k in frameSet)) delete c2.layout[k]; else c2.layout[k] = frameSet[k];
        });
        c2.modules = c2.modules.map((m) => {
          if (m.role !== 'associate') return m;
          const out = Object.assign({}, m);
          /* L'organisation des étiquettes dans le bac (poolCols) se règle
             désormais dans la fenêtre du module — on n'y touche plus ici. */
          const ed = edits[m.id];
          if (ed) {
            out.poolBorderW = ed.w;
            if (ed.w >= 1) out.poolBorderC = ed.c; else delete out.poolBorderC;
            /* Type de trait (pointillés / plein / double) : « dashed » est
               le défaut (clé effacée pour ne pas coller). */
            if (ed.s && ed.s !== 'dashed') out.poolBorderS = ed.s; else delete out.poolBorderS;
            if (ed.bg) out.poolColor = ed.bg; else delete out.poolColor;
            /* Fond et contour des ÉTIQUETTES du bac (les modules qu'il
               contient) : retour au standard = clés effacées. */
            if (ed.iBg) out.itemBg = ed.iBg; else delete out.itemBg;
            if (ed.iW === '') { delete out.itemBorderW; delete out.itemBorderC; }
            else {
              const iw = Math.max(0, Math.min(5, Math.floor(Number(ed.iW) || 0)));
              out.itemBorderW = iw;
              if (iw >= 1) out.itemBorderC = ed.iC || '#334155'; else delete out.itemBorderC;
            }
          }
          return out;
        });
        App.state.updateConfig(c2);
      }
    });
    ['rs-w', 'rs-c', 'rs-bg'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', grabFrame);
    });
    grabFrame();   /* mémorise l'état initial */
  }

  /* Présentation d'UN panneau d'information (bouton ⚙ du tiroir « Infos ») :
     organisation des modules d'info DE CE PANNEAU (réglage propre à gauche
     et à droite, hérité de l'ancien réglage global infoCols si absent).
     Ces options concernent le panneau, pas la fenêtre d'un module seul. */
  function openInfoPanelDialog(zone) {
    const side = zone === 'right' ? 'right' : 'left';
    const sideName = side === 'right' ? 'droite' : 'gauche';
    const l = cfg().layout || {};
    /* Clés PROPRES à ce panneau (suffixe Left / Right), même logique que
       infoColsLeft / infoColsRight. */
    const bgKey = side === 'right' ? 'infoBgRight' : 'infoBgLeft';
    const bwKey = side === 'right' ? 'infoBorderWRight' : 'infoBorderWLeft';
    const bcKey = side === 'right' ? 'infoBorderCRight' : 'infoBorderCLeft';
    const sideCols = side === 'right'
      ? (l.infoColsRight === undefined ? l.infoCols : l.infoColsRight)
      : (l.infoColsLeft === undefined ? l.infoCols : l.infoColsLeft);
    const mods = allMods().filter((x) => x.role === 'informative' && x.zone === side);
    /* Aspect du panneau : fond (« none » = transparent) et contour. */
    const curBg = l[bgKey] || '';
    const curBW = (l[bwKey] != null) ? Math.max(0, Math.min(5, Math.floor(Number(l[bwKey]) || 0))) : null;
    const ipBgOpts = '<option value=""' + (curBg === '' ? ' selected' : '') + '>Blanc (par défaut)</option>' +
      '<option value="none"' + (curBg === 'none' ? ' selected' : '') + '>Aucun fond (transparent)</option>' +
      POOL_PASTELS.slice(1).map((p) => '<option value="' + p[0] + '"' + (curBg === p[0] ? ' selected' : '') + '>' + esc(p[1]) + '</option>').join('');
    const ipBwOpts = '<option value=""' + (curBW == null ? ' selected' : '') + '>Contour standard</option>' +
      '<option value="0"' + (curBW === 0 ? ' selected' : '') + '>Aucun contour</option>' +
      [1, 2, 3, 4, 5].map((n) => '<option value="' + n + '"' + (curBW === n ? ' selected' : '') + '>' + n + ' px</option>').join('');
    App.modal.open({
      title: 'Présentation du panneau d\u2019information — ' + sideName,
      html:
        '<form id="info-panel-form" novalidate>' +
          '<div class="hint" style="margin-bottom:.6rem">Les panneaux d\'information vivent dans les marges latérales ' +
            'de l\'exercice (200 px à gauche et à droite), sur toute la hauteur.</div>' +
          '<div class="field"><label for="ip-cols">Modules par ligne dans ce panneau</label>' +
            '<select id="ip-cols">' +
              '<option value="1"' + (!sideCols || sideCols <= 1 ? ' selected' : '') + '>Empilés — un par ligne (défaut)</option>' +
              '<option value="2"' + (sideCols === 2 ? ' selected' : '') + '>2 par ligne</option>' +
              '<option value="3"' + (sideCols === 3 ? ' selected' : '') + '>3 par ligne</option>' +
            '</select>' +
            '<div class="mf-grid-preview" id="ip-preview" title="Aperçu de la disposition"></div>' +
            (mods.length
              ? '<div class="hint" style="margin-top:.3rem">Ce réglage ne concerne que le panneau ' + sideName +
                '. Le contenu de chaque module se consulte en ouvrant le tiroir « Infos » de la maquette.</div>'
              : '<div class="hint" style="margin-top:.3rem">Ce panneau (' + sideName +
                ') ne contient encore aucun module d\'information — ajoutez-en avec le bouton ＋.</div>') +
          '</div>' +
          '<fieldset class="module-fieldset"><legend>Aspect du panneau — fond et contour</legend>' +
            '<div class="inline" style="gap:1rem;align-items:center;flex-wrap:wrap">' +
              '<label class="inline" style="gap:.35rem">Fond du panneau' +
                '<select id="ip-bg" aria-label="Couleur de fond du panneau">' + ipBgOpts + '</select>' +
              '</label>' +
              '<label class="inline" style="gap:.35rem">Contour' +
                '<select id="ip-bw" aria-label="Taille du contour du panneau">' + ipBwOpts + '</select>' +
              '</label>' +
              '<label class="inline" style="gap:.35rem">Couleur du contour' +
                '<input type="color" id="ip-bc" value="' + esc(l[bcKey] || '#e2e8f0') + '" aria-label="Couleur du contour du panneau">' +
              '</label>' +
            '</div>' +
            '<div class="hint" style="margin:.3rem 0 0">« Aucun fond (transparent) » laisse voir le fond de la page ' +
              'derrière le panneau ; le contour et sa couleur s\'appliquent à ce panneau seul.</div>' +
          '</fieldset>' +
          '<div class="form-actions">' +
            '<button type="button" class="btn" data-close>Fermer</button>' +
            '<button type="button" class="btn primary" id="ip-save">Appliquer</button>' +
          '</div>' +
        '</form>'
    });
    const preview = () => {
      const box = document.getElementById('ip-preview');
      const sel = document.getElementById('ip-cols');
      if (!box || !sel) return;
      const n = Number(sel.value) || 1;
      const cells = mods.map((mm) => (mm.label || mm.id));
      box.classList.toggle('is-grid', cells.length > 1);
      box.style.gridTemplateColumns = 'repeat(' + n + ', 1fr)';
      box.innerHTML = cells.length
        ? cells.map((t) => '<span class="mf-grid-box" title="' + esc(t) + '">' + esc(t) + '</span>').join('')
        : '<span class="hint">Aucun module dans ce panneau</span>';
    };
    const sel = document.getElementById('ip-cols');
    if (sel) sel.addEventListener('change', preview);
    preview();
    document.getElementById('ip-save').addEventListener('click', () => {
      const n = Number(document.getElementById('ip-cols').value);
      const cols = (n === 2 || n === 3) ? n : 1;
      const c2 = cloneData(cfg());
      if (side === 'right') c2.layout.infoColsRight = cols;
      else c2.layout.infoColsLeft = cols;
      /* Aspect du panneau : les réglages remis sur « standard / défaut »
         effacent les clés au lieu de conserver l'ancienne valeur. */
      const g = (id) => { const el = document.getElementById(id); return el ? String(el.value) : ''; };
      const bg = g('ip-bg');
      if (bg) c2.layout[bgKey] = bg; else delete c2.layout[bgKey];
      const bwRaw = g('ip-bw');
      if (bwRaw === '') { delete c2.layout[bwKey]; delete c2.layout[bcKey]; }
      else {
        const bw = Math.max(0, Math.min(5, Math.floor(Number(bwRaw) || 0)));
        c2.layout[bwKey] = bw;
        if (bw >= 1) c2.layout[bcKey] = g('ip-bc') || '#e2e8f0'; else delete c2.layout[bcKey];
      }
      App.state.updateConfig(c2);
      App.modal.close();
    });
  }

  /* =========================================================
     VUE D'ENSEMBLE DES QUESTIONS (bouton ❓ de la maquette) :
     toutes les questions de l'exercice, module par module, avec leur
     barème, leur récompense et les questions propres à certaines lignes.
     ========================================================= */
  function qOvRewardsLabel(m) {
    const r = m.qRewards || 'none';
    if (r === 'correct') return 'r\u00e9compense si la r\u00e9ponse est juste';
    if (r === 'answer') return 'r\u00e9compense d\u00e8s qu\u2019une r\u00e9ponse est donn\u00e9e';
    return 'aucune r\u00e9compense';
  }

  function qOvQuestionHtml(q, i, ref) {
    const pts = App.utils.qMaxPoints(q);
    const typeLbl = q.type === 'choice' ? 'Choix multiple' : 'R\u00e9ponse simple';
    let expected;
    if (q.type === 'choice') {
      const opts = (q.options || []).filter((o) => o && App.utils.stripHtml(o.text || '').trim());
      expected = opts.length
        ? '<ul class="q-ov-opts">' + opts.map((o) =>
            '<li>' + (o.correct ? '<strong class="q-ov-ok" title="Bonne r\u00e9ponse">\u2713</strong> '
                                : '<span class="q-ov-no">\u2717</span> ') +
            esc(App.utils.stripHtml(o.text)) + '</li>').join('') + '</ul>'
        : '<span class="muted">(aucune proposition)</span>';
    } else {
      const exp = Array.isArray(q.expected) ? q.expected.join(' / ') : q.expected;
      expected = (exp && String(exp).trim())
        ? '<span class="muted">R\u00e9ponse attendue :</span> ' + esc(String(exp))
        : '<span class="muted">(toute r\u00e9ponse est accept\u00e9e)</span>';
    }
    return '<div class="q-ov-q">' +
        '<div class="q-ov-q-head">' +
          '<span class="badge">Q' + (i + 1) + '</span>' +
          '<span class="badge">' + typeLbl + '</span>' +
          '<span class="badge">' + pts + ' pt' + (pts > 1 ? 's' : '') + '</span>' +
          (ref ? '<button type="button" class="btn small q-ov-pencil" style="margin-left:auto" data-ov-qmod="' + esc(ref.mod) + '"' +
            (ref.row ? ' data-ov-qrow="' + esc(ref.row) + '"' : '') +
            ' title="' + (ref.row ? 'Modifier ou supprimer cette question (fen\u00eatre de la ligne, onglet de ce module)' : 'Modifier ou supprimer cette question (fen\u00eatre du module, onglet Questions)') +
            '">\u270e</button>' : '') +
        '</div>' +
        '<div class="q-ov-q-body">' + (App.utils.stripHtml(q.html || '')
          ? q.html : '<span class="muted">(sans \u00e9nonc\u00e9)</span>') + '</div>' +
        '<div class="q-ov-q-expected">' + expected + '</div>' +
      '</div>';
  }

  function openQuestionsOverview() {
    const rows = App.state.rows();
    /* Seuls les modules qui comportent effectivement des questions figurent
       dans la vue d'ensemble ; les autres sont rappelés discrètement en bas. */
    const hasQ = (m) => App.utils.qNormalize(m).length ||
      rows.some((r) => r.questions && Array.isArray(r.questions[m.id]) && r.questions[m.id].length);
    const withQ = allMods().filter(hasQ);
    const without = allMods().filter((m) => !hasQ(m));
    const blocks = withQ.map((m) => {
      const qs = App.utils.qNormalize(m);
      const rowQs = rows.map((r, ri) => ({
        r, ri,
        list: (r.questions && Array.isArray(r.questions[m.id])) ? r.questions[m.id] : []
      })).filter((x) => x.list.length);
      const totalPts = qs.reduce((s2, q) => s2 + App.utils.qMaxPoints(q), 0) +
        rowQs.reduce((s2, x) => s2 + x.list.reduce((ss, q) => ss + App.utils.qMaxPoints(q), 0), 0);
      const head = '<div class="q-ov-head">' +
          '<strong>' + esc(modLabelOf(m)) + '</strong>' +
          '<span class="badge">' + (m.role === 'informative' ? 'informatif' : '\u00e0 associer') + '</span>' +
          (totalPts ? '<span class="badge">bar\u00e8me : ' + totalPts + ' pt' + (totalPts > 1 ? 's' : '') + '</span>' : '') +
          '<span class="badge" title="R\u00e9compense visuelle de ce module">' + esc(qOvRewardsLabel(m)) + '</span>' +
          '<button type="button" class="btn small" data-ov-edit="' + esc(m.id) + '" title="Ouvre la fen\u00eatre du module, onglet Questions">\u270e Modifier</button>' +
        '</div>';
      const genHtml = qs.length
        ? '<div class="q-ov-gen">' +
            '<div class="q-ov-sub">Questions g\u00e9n\u00e9rales — pos\u00e9es pour tous les \u00e9l\u00e9ments du module (une seule fois au score)</div>' +
            qs.map((q, i) => qOvQuestionHtml(q, i, { mod: m.id })).join('') + '</div>'
        : '';
      const rowHtml = rowQs.map((x) =>
        '<div class="q-ov-row">' +
          '<div class="q-ov-sub">Questions propres \u00e0 la ligne ' + (x.ri + 1) +
            ' \u2014 \u00e9l\u00e9ment \u00ab ' + esc(String((x.r.cells && x.r.cells[m.id] != null)
              ? (App.schema.Types[m.kind] && App.schema.Types[m.kind].summary
                  ? App.schema.Types[m.kind].summary(x.r.cells[m.id]) : x.r.cells[m.id]) || ('ligne ' + (x.ri + 1))
              : ('ligne ' + (x.ri + 1))) ) + ' \u00bb (remplacent les questions g\u00e9n\u00e9rales pour cet \u00e9l\u00e9ment)</div>' +
          x.list.map((q, i) => qOvQuestionHtml(q, i, { mod: m.id, row: x.r.id })).join('') +
        '</div>').join('');
      return '<div class="q-ov-module">' + head + genHtml + rowHtml + '</div>';
    }).join('');
    const footer = without.length
      ? '<p class="hint">Modules sans question pour l\u2019instant : ' +
        (without.map((m) => esc(modLabelOf(m))).join(', ') || '') +
        '. Pour en ajouter : double-cliquez sur le module (onglet \u00ab Questions \u00bb), ' +
        'ou utilisez le bouton \u00ab \uff0b Question \u00bb sur une \u00e9tiquette de la fen\u00eatre \U0001F4C4.</p>'
      : '';
    App.modal.open({
      title: 'Questions de l\u2019exercice — ' +
        (withQ.length
          ? withQ.length + ' module' + (withQ.length > 1 ? 's' : '') + ' avec questions'
          : 'aucune question'),
      html:
        '<div class="q-overview">' +
          '<p class="hint">C\u2019est ici que l\u2019\u00e9l\u00e8ve rencontre les questions : un bouton ' +
            '\u00ab Question(s) \u00bb pulsant dans la fen\u00eatre de visualisation de chaque \u00e9l\u00e9ment concern\u00e9 ' +
            '(et dans celle des modules d\u2019information). Les r\u00e9ponses de l\u2019\u00e9l\u00e8ve arrivent dans ' +
            'le fichier \u00ab R\u00e9sultats \u00e9l\u00e8ves \u00bb.</p>' +
          (withQ.length ? blocks : '<p class="hint">Aucune question pour l\u2019instant — double-cliquez ' +
            'sur un module de la maquette et ouvrez son onglet \u00ab Questions \u00bb.</p>') +
          footer +
        '</div>'
    });
    [...document.querySelectorAll('[data-ov-edit]')].forEach((btn) => {
      btn.addEventListener('click', () => startEditModule(btn.dataset.ovEdit, 'questions'));
    });
    /* Crayon d'une question : une question PROPRE À UNE LIGNE s'édite dans la fenêtre de la ligne
       (onglet de son module, bloc « Questions »), une question générale dans la fenêtre du module. */
    [...document.querySelectorAll('.q-ov-pencil')].forEach((btn) => {
      btn.addEventListener('click', () => {
        const mod = btn.dataset.ovQmod, row = btn.dataset.ovQrow;
        App.modal.close();
        if (row) startEditRow(row, mod); else startEditModule(mod, 'questions');
      });
    });
  }

  /* =========================================================
     ENCHAÎNEMENTS DE TABLEAUX — écran(s) de transition entre deux tableaux.
     Chaque étape est un « pseudo-module » (image, son, vidéo, texte enrichi,
     page web) : elle réutilise TEL QUEL l'éditeur de modules complet,
     questions comprises — et c'est le prof qui décide de l'enchaînement.
     ========================================================= */
  const TR_KINDS = ['image', 'audio', 'video', 'richtext', 'url'];
  const trKindLabel = (kind) => {
    const t = App.schema.Types[kind];
    return t ? t.label : kind;
  };
  function transitionsOf(b) {
    const d = App.state.data;
    if (b === 'final') return Array.isArray(d.finalTransition) ? d.finalTransition : [];
    return (Array.isArray(d.transitions) && Array.isArray(d.transitions[b])) ? d.transitions[b] : [];
  }
  function openTransitionDialog(b) {
    const isFinal = (b === 'final');
    const bnd = isFinal ? 'final' : Math.max(0, Number(b) || 0);
    const steps = transitionsOf(bnd);
    const from = isFinal ? App.state.tableTitle(App.state.tableCount() - 1) : App.state.tableTitle(bnd);
    const to = isFinal ? 'Fenêtre finale' : App.state.tableTitle(bnd + 1);
    const rows = steps.map((st, i) =>
      '<div class="tr-step" data-tr-i="' + i + '">' +
        '<span class="tr-step-name">' + esc(st.label || trKindLabel(st.kind)) + '</span>' +
        '<span class="badge">' + esc(trKindLabel(st.kind)) + '</span>' +
        ((App.utils.qNormalize(st).length) ? '<span class="badge" title="Contient des questions">❓</span>' : '') +
        '<span class="tr-step-acts">' +
          '<button type="button" class="btn link" data-tr-act="edit" data-tr-i="' + i + '" title="Éditer cette étape">✎</button>' +
          '<button type="button" class="btn link" data-tr-act="up" data-tr-i="' + i + '" title="Monter">↑</button>' +
          '<button type="button" class="btn link" data-tr-act="down" data-tr-i="' + i + '" title="Descendre">↓</button>' +
          '<button type="button" class="btn link danger" data-tr-act="del" data-tr-i="' + i + '" title="Supprimer cette étape">🗑</button>' +
        '</span>' +
      '</div>').join('') ||
      '<p class="hint">Aucune étape : à la fin du tableau, l\'élève passera directement au suivant.</p>';
    const kindOpts = TR_KINDS.map((k) => '<option value="' + k + '">' + esc(trKindLabel(k)) + '</option>').join('');
    App.modal.open({
      title: 'Transition — après « ' + from + ' » → « ' + to + ' »',
      html:
        '<div id="tr-steps">' + rows + '</div>' +
        '<div class="inline" style="gap:.5rem; margin-top:1rem; flex-wrap:wrap">' +
          '<select id="tr-new-kind">' + kindOpts + '</select>' +
          '<button type="button" class="btn" id="tr-add">＋ Ajouter cette étape</button>' +
        '</div>' +
        '<p class="hint">Ces écrans s\'affichent enchaînés entre les deux tableaux, après l\'écran de fin ' +
        'du tableau « ' + from + ' ». Une étape peut porter des questions — elles comptent dans le score. ' +
        'L\'étape « Page web » affiche un site ou un jeu HTML (fichier .html) dans un cadre intégré.</p>' +
        '<p class="hint">🎮 Jeux : n\'importe quel jeu compatible peut rapporter des points en étape ' +
        '« Page web » — il doit envoyer à la fin d\'une partie le message ' +
        '<code>{ type: \'jeu:score\', score: &lt;score final&gt; }</code> à la page parente. Son score ' +
        'entre alors automatiquement dans le score cumulé : <strong>30 % du score du jeu, arrondis au ' +
        'point supérieur</strong> (coefficient fixe). Si l\'élève rejoue, le meilleur score obtenu est ' +
        'conservé. Jeu fourni en exemple : « Laïcité Breaker » (games/laicite-breaker.html).</p>'
    });
    const list = document.getElementById('tr-steps');
    if (list) list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tr-act]');
      if (!btn) return;
      const i = Number(btn.dataset.trI) || 0;
      const act = btn.dataset.trAct;
      const cur = transitionsOf(bnd).slice();
      if (act === 'edit') {
        if (cur[i]) openStepEditor(bnd, cur[i].id);
        return;
      }
      if (act === 'del') cur.splice(i, 1);
      else if (act === 'up' && i > 0) { const t = cur[i]; cur[i] = cur[i - 1]; cur[i - 1] = t; }
      else if (act === 'down' && i < cur.length - 1) { const t = cur[i]; cur[i] = cur[i + 1]; cur[i + 1] = t; }
      else return;
      App.state.setTransition(bnd, cur);
      App.modal.close();
      openTransitionDialog(bnd);
    });
    const addBtn = document.getElementById('tr-add');
    if (addBtn) addBtn.addEventListener('click', () => {
      const kind = document.getElementById('tr-new-kind').value;
      openStepEditor(bnd, null, kind);
    });
  }

  /* Éditeur d'une étape (nouvelle ou existante) : même formulaire qu'un
     module (renderModuleFieldset / collectFields) + bloc Questions. */
  function openStepEditor(b, stepId, kindForNew) {
    const bnd = (b === 'final') ? 'final' : Math.max(0, Number(b) || 0);
    const steps = transitionsOf(bnd);
    const idx = steps.findIndex((s) => String(s.id) === String(stepId));
    const isNew = idx === -1;
    const kind = isNew
      ? (TR_KINDS.indexOf(kindForNew) !== -1 ? kindForNew : 'image')
      : steps[idx].kind;
    const type = App.schema.Types[kind];
    const base = isNew
      ? { id: App.utils.uid('st'), kind: kind, role: 'transition', label: '', data: type.createEmpty(), qRewards: 'correct' }
      : steps[idx];
    const key = 'tr-' + base.id;
    App.modal.open({
      title: (isNew ? 'Nouvelle étape de transition — ' : 'Étape de transition — ') + trKindLabel(kind),
      html:
        '<div class="field"><label for="tr-label">Nom de l\'étape (facultatif)</label>' +
        '<input id="tr-label" type="text" value="' + esc(base.label || '') + '" placeholder="ex. Bravo… une surprise t\'attend"></div>' +
        renderModuleFieldset({ id: base.id, kind: kind, label: 'Contenu de l\'étape' }, base.data, base.id) +
        (App.modalOpts ? App.modalOpts.fieldsHtml('tr', base.modalOpts) : '') +
        questionsBlockHtml(key, isNew ? null : base.questions,
          { rewards: true, rewardsValue: base.qRewards,
            label: 'Ajouter des questions à cette étape de transition' }) +
        '<div class="form-actions">' +
          '<button type="button" class="btn primary" id="tr-save">Enregistrer</button>' +
          '<button type="button" class="btn" id="tr-cancel">Annuler</button>' +
        '</div>'
    });
    /* Outils d'édition riche : la modale est recréée à chaque ouverture,
       on câble donc SES propres éléments. */
    const modalEl = document.querySelector('#modal-root .modal');
    if (modalEl) bindFieldEvents(modalEl);
    bindQuestions(key);
    document.getElementById('tr-cancel').addEventListener('click', () => {
      App.modal.close();
      openTransitionDialog(bnd);
    });
    document.getElementById('tr-save').addEventListener('click', () => {
      const data = App.schema.buildPayload(kind, collectFields(kind, base.id));
      if (!type.validate(data)) {
        alert('Le contenu de l\'étape est vide : choisissez une image, un son, une vidéo, du texte ou une adresse web.');
        return;
      }
      const qs = collectQuestions(key);
      const qOn = document.getElementById('q-on-' + key);
      const rwEl = document.getElementById('q-rewards-' + key);
      const next = {
        id: base.id, kind: kind, role: 'transition',
        label: document.getElementById('tr-label').value.trim(),
        data: data,
        qRewards: rwEl ? rwEl.value : 'correct'
      };
      if (qOn && qOn.checked && qs.length) next.questions = qs;
      const stepMo = App.modalOpts && App.modalOpts.read('tr');
      if (stepMo) next.modalOpts = stepMo;
      const cur = transitionsOf(bnd).slice();
      if (isNew) cur.push(next); else cur[idx] = next;
      App.state.setTransition(bnd, cur);
      App.modal.close();
      openTransitionDialog(bnd);
    });
  }
  T.openTransitionDialog = openTransitionDialog;

  T.openTextDialog = openTextDialog;

  /* =========================================================
     MODALE DE CONSIGNES AU DÉMARRAGE (option PAR tableau)
     Une case à cocher + un contenu enrichi (texte mis en forme, images,
     sons, vidéos, pages web — l'éditeur générique des modules). Stocké
     dans config.intro du tableau courant ; réapparaît à chaque arrivée
     de l'élève sur le tableau (voir js/student.js).
     ========================================================= */
  const INTRO_KEY = '__intro__';
  T.openIntroDialog = function () {
    const St = App.state;
    const c = St.config();
    const intro = (c && c.intro && typeof c.intro === 'object')
      ? c.intro : { on: false, html: { title: '', html: '' } };
    App.modal.open({
      title: 'Consignes au démarrage de cette activité',
      html: '<div class="intro-dialog">' +
        '<label class="quizz-mode-radio"><input type="checkbox" id="intro-on"' + (intro.on ? ' checked' : '') + '> ' +
        '<strong>Afficher une modale de consignes au début de cette activité</strong>' +
        '<span class="hint"> l\'élève doit cliquer sur « C\'est parti ! » pour commencer ; ' +
        'la modale réapparaît à chaque arrivée sur ce tableau (transition, Recommencer…).</span></label>' +
        (T.valueFieldsetHtml
          ? T.valueFieldsetHtml('richtext', intro.html, INTRO_KEY, 'Contenu des consignes')
          : '<p class="hint">(éditeur de contenu indisponible)</p>') +
        '<p class="hint">Si le contenu est vide, rien ne s\'affiche même si l\'option est cochée.</p>' +
        '<div class="form-actions"><button type="button" class="btn" data-close>Annuler</button>' +
        '<button type="button" class="btn primary" id="intro-save">Enregistrer</button></div>' +
        '</div>'
    });
    const box = document.querySelector('.intro-dialog');
    if (box && T.valueBind) T.valueBind(box);
    const save = document.getElementById('intro-save');
    if (save) save.addEventListener('click', () => {
      const onChk = document.getElementById('intro-on');
      const on = !!(onChk && onChk.checked);
      let built = null;
      if (T.valueCollect) {
        try { built = App.schema.buildPayload('richtext', T.valueCollect('richtext', INTRO_KEY)); } catch (err) {}
      }
      const c2 = St.config();
      c2.intro = {
        on: on,
        html: built || (c2.intro && c2.intro.html) || { title: '', html: '' }
      };
      St.updateConfig(c2);   // _normalize + persist + emit → re-rendus
      App.modal.close();
    });
  };

  /* =========================================================
     v143 — FENÊTRES DU PARCOURS (niveau séquence)
     - présentation : fenêtre d'information (texte enrichi) AVANT le début ;
     - fenêtre finale : à la fin du dernier tableau, avec ou sans le détail
       des points par tableau, et un message de fin (texte enrichi).
     Stockées dans App.state.course() (intro / final).
     ========================================================= */
  const COURSE_INTRO_KEY = '__course_intro__';
  const COURSE_FINAL_KEY = '__course_final__';
  T.openCourseIntroDialog = function () {
    const St = App.state;
    const course = St.course();
    const intro = (course.intro && typeof course.intro === 'object')
      ? course.intro : { on: false, html: { title: '', html: '' } };
    App.modal.open({
      title: 'Fenêtre d\u2019information du parcours',
      html: '<div class="course-dialog">' +
        '<p class="hint">Cette fenêtre est vue une fois par l\u2019élève, avant la première activité. ' +
        'Dès qu\u2019un contenu est rédigé, elle est créée ; pour la supprimer, videz le contenu.</p>' +
        (T.valueFieldsetHtml ? T.valueFieldsetHtml('richtext', intro.html, COURSE_INTRO_KEY, 'Contenu de la fenêtre')
          : '<p class="hint">(éditeur de contenu indisponible)</p>') +
        '<p class="hint">Contenu vide : aucune fenêtre n\u2019est affichée.</p>' +
        '<div class="form-actions"><button type="button" class="btn" data-close>Annuler</button>' +
        '<button type="button" class="btn primary" id="course-intro-save">Enregistrer</button></div></div>'
    });
    const box = document.querySelector('.course-dialog');
    if (box && T.valueBind) T.valueBind(box);
    const save = document.getElementById('course-intro-save');
    if (save) save.addEventListener('click', () => {
      let built = null;
      try { built = App.schema.buildPayload('richtext', T.valueCollect('richtext', COURSE_INTRO_KEY)); } catch (err) {}
      const c = St.course();
      const h = built || (c.intro && c.intro.html) || { title: '', html: '' };
      /* La fenêtre existe dès que le contenu comporte quelque chose (texte, titre ou média). */
      const strip = (x) => (App.utils.stripHtml ? App.utils.stripHtml(String(x || '')) : String(x || '')).replace(/\s+/g, ' ').trim();
      const hasContent = !!(strip(h.title) || strip(h.html) || /<(img|video|audio|iframe)\b/i.test(String(h.html || '')));
      c.intro = { on: hasContent, html: h };
      St.saveCourse();
      App.modal.close();
    });
  };

  T.openFinalDialog = function () {
    const St = App.state;
    const course = St.course();
    const fin = (course.final && typeof course.final === 'object')
      ? course.final : { on: false, showScores: true, html: { title: '', html: '' } };
    App.modal.open({
      title: 'Fenêtre finale du parcours',
      html: '<div class="course-dialog">' +
        '<label class="quizz-mode-radio"><input type="checkbox" id="course-final-on"' + (fin.on ? ' checked' : '') + '> ' +
        '<strong>Afficher une fenêtre à la fin du dernier tableau</strong></label>' +
        '<label class="quizz-mode-radio"><input type="checkbox" id="course-final-scores"' + (fin.showScores !== false ? ' checked' : '') + '> ' +
        'Afficher les réussites (points obtenus à chaque tableau et total)</label>' +
        (T.valueFieldsetHtml ? T.valueFieldsetHtml('richtext', fin.html, COURSE_FINAL_KEY, 'Message de fin (facultatif)')
          : '<p class="hint">(éditeur de contenu indisponible)</p>') +
        '<div class="form-actions"><button type="button" class="btn" data-close>Annuler</button>' +
        '<button type="button" class="btn primary" id="course-final-save">Enregistrer</button></div></div>'
    });
    const box = document.querySelector('.course-dialog');
    if (box && T.valueBind) T.valueBind(box);
    const save = document.getElementById('course-final-save');
    if (save) save.addEventListener('click', () => {
      const on = document.getElementById('course-final-on');
      const sc = document.getElementById('course-final-scores');
      let built = null;
      try { built = App.schema.buildPayload('richtext', T.valueCollect('richtext', COURSE_FINAL_KEY)); } catch (err) {}
      const c = St.course();
      c.final = {
        on: !!(on && on.checked), showScores: !!(sc && sc.checked),
        html: built || (c.final && c.final.html) || { title: '', html: '' }
      };
      St.saveCourse();
      App.modal.close();
    });
  };
  T.openBoardGridDialog = openBoardGridDialog;
  T.openReserveGridDialog = openReserveGridDialog;
  T.openInfoPanelDialog = openInfoPanelDialog;
  T.openQuestionsOverview = openQuestionsOverview;
  T.qOvQuestionHtml = qOvQuestionHtml;

  T.mount = function (container) {
    root = container;
    root.innerHTML = tpl();
    bind();
    renderAll();
    App.state.onChange(() => renderAll());
    if (App.maquette) App.maquette.mount($('#maquette-panel'));
    /* Onglets du tableau de bord Associations (v135) : le réglage du
       format de la fenêtre d'image rejoint l'onglet « Style général », la
       liste des lignes l'onglet « Lignes de l'exercice ». */
    try {
      const imgWrap = document.getElementById('cfg-imgwrap');
      const styleSlot = document.getElementById('mq-imgmodal-slot');
      if (imgWrap && styleSlot) {
        styleSlot.appendChild(imgWrap);
        imgWrap.hidden = false;
      }
      const rowsSection = document.getElementById('rows-panel');
      const rowsSlot = document.getElementById('mq-pane-rows');
      if (rowsSection && rowsSlot) rowsSlot.appendChild(rowsSection);
    } catch (err) { console.error('[teacher] onglets', err); }
    /* Deuxième type d'exercice (TRI) : le sélecteur en tête d'espace prof
       et la vue dédiée (masquée tant que le type est « associations »). */
    if (App.tri) {
      App.tri.mountTeacher(root);
    }
    /* Troisième type d'exercice (QUIZZ) : vue d'atelier dédiée (masquée
       tant que le tableau courant n'est pas un quizz). */
    if (App.quizz && App.quizz.mountTeacher) {
      App.quizz.mountTeacher(root);
    }
    /* Quatrième type d'exercice (PUZZLE) : vue d'atelier dédiée (masquée
       tant que le tableau courant n'est pas un puzzle). */
    if (App.puzzle && App.puzzle.mountTeacher) {
      App.puzzle.mountTeacher(root);
    }
  };

  function tpl() {
    return `
    /* Tableau de bord de la séquence : frère du cadre .teacher (PAS dedans)
       pour rester visible quelle que soit la nature du tableau courant
       (associations OU tri — la vue tri masque .teacher mais pas ce bloc).
       Rempli par la maquette (renderPreview). */
    <div id="seq-bar" class="seq-bar" aria-label="Tableau de bord de la séquence de tableaux"></div>
    <div class="teacher">
      <section class="panel" id="maquette-panel"></section>
      ${panelConfig()}
      ${panelRows()}
    </div>`;
  }

  /* =========================================================
     FORMAT DE LA FENÊTRE D'IMAGE (v135)
     L'ancien panneau « Options de l'exercice » disparaît : ce réglage
     rejoint l'onglet « Style général » du tableau de bord (le bloc est
     déplacé dans la maquette au montage). Enregistrement automatique.
     ========================================================= */
  function panelConfig() {
    return `
    <div class="inline" id="cfg-imgwrap" hidden>
      <div class="field">
        <label for="cfg-imgmodal">Fenêtre d'image (élève)</label>
        <select id="cfg-imgmodal">
          <option value="fullscreen">Quasi plein écran (recommandé)</option>
          <option value="compact">Compact (ajusté à l'image)</option>
        </select>
      </div>
    </div>`;
  }

  /* Remplit le formulaire depuis l'état (montage, import, effacement…) */
  function syncConfigForm() {
    const c = cfg();
    $('#cfg-imgmodal').value = (c.layout && c.layout.imageModal) || 'fullscreen';
  }

  function saveConfig() {
    const c = cfg();
    c.layout = Object.assign({}, c.layout, { imageModal: $('#cfg-imgmodal').value });
    App.state.updateConfig(c);
  }

  /* =========================================================
     PANNEAU MODULES
     ========================================================= */
  function deleteModule(id) {
    const c = cfg();
    const mod = c.modules.find((m) => String(m.id) === String(id));
    if (!mod) return;
    if (!confirm('Supprimer le module « ' + (mod.label || mod.id) + ' » ? Les données associées deviendront invisibles (mais non supprimées).')) return;
    c.modules = c.modules.filter((m) => String(m.id) !== String(id));
    c.modules.forEach((m) => {
      if (Array.isArray(m.unlockAfter)) {
        m.unlockAfter = m.unlockAfter.filter((x) => String(x) !== String(id));
      }
    });
    App.state.updateConfig(c);
  }

  /* =========================================================
     FORMULAIRE MODULE — dans une MODAL
     ========================================================= */
  function startAddModule(zone) {
    editingModuleId = null;
    openModuleModal(null, zone);
  }

  function startEditModule(id, tab) {
    const m = allMods().find((x) => x.id === id);
    if (!m) return;
    editingModuleId = id;
    openModuleModal(m);
    /* Onglet demandé (ex. « questions ») : ouvert directement. */
    if (tab) {
      const b = document.querySelector('#mf-tabs .modal-tab[data-tab="' + tab + '"]');
      if (b) b.click();
    }
  }

  function openModuleModal(m, zone) {
    App.modal.open({
      title: m ? 'Modifier le module : ' + (m.label || m.id) : 'Nouveau module',
      html: moduleFormHtml(m, zone)
    });
    const idInput = document.getElementById('mf-id');
    if (idInput && !idInput.readOnly) idInput.focus();
    bindModuleForm();
  }

  function moduleFormHtml(m, zone) {
    const isNew = !m;
    const kinds = Object.entries(App.schema.Types);
    const others = allMods().filter((x) => !m || x.id !== m.id);
    const unlockSet = new Set((m && m.unlockAfter) || []);
    /* Zone présélectionnée quand l'ajout part de la maquette : « à associer »
       (plateau, réserve) ou « informatif » (panneau gauche/droit, masqué). */
    const zoneOk = isNew && ['columns', 'pools', 'left', 'right', 'hidden'].indexOf(zone) !== -1;
    const presetRole = zoneOk ? (zone === 'columns' || zone === 'pools' ? 'associate' : 'informative') : null;

    /* Apparition conditionnelle des modules informatifs : dès qu'une des
       lignes cochées est complétée par l'élève. */
    const isInfo = isNew ? presetRole === 'informative' : m.role === 'informative';
    const rowList = isNew || isInfo ? App.state.rows() : [];
    const revealSet = new Set((m && Array.isArray(m.revealRows)) ? m.revealRows.map(String) : []);
    const assocAll = allMods().filter((x) => x.role === 'associate');
    /* Le prof pointe un agencement : on montre TOUS les blocs de la ligne. */
    const rowLabelOf = (r, i) => {
      const parts = assocAll.map((mm) => {
        const vt = App.schema.Types[mm.kind];
        if (!vt || !r.cells || r.cells[mm.id] == null) return '';
        let s = String(vt.summary(r.cells[mm.id]) || '');
        if (s.length > 20) s = s.slice(0, 20) + '…';
        return s;
      }).filter(Boolean);
      return 'Ligne ' + (i + 1) + (parts.length ? ' — ' + parts.join(' · ') : ' (vide)');
    };
    const revealBlock = isInfo
      ? `<fieldset class="module-fieldset">
          <legend>Apparition du panneau (optionnel)</legend>
          <div class="hint" style="margin-bottom:.3rem">Le panneau d'information apparaît dès que l'élève a réalisé, sur n'importe
            quelle ligne du plateau, l'agencement exact des éléments de l'une des lignes cochées ici.
            Et/ou après avoir consulté les éléments des modules
            cochés dans l\'onglet « Verrouillage ». Sans coche : visible dès le début.
            ${rowList.length ? '' : 'Créez d’abord des lignes pour pouvoir les cocher.'}</div>
          <div class="inline">
          ${rowList.map((r, i) => `
            <label class="inline" style="gap:.3rem">
              <input type="checkbox" data-reveal-row="${esc(String(r.id))}" ${revealSet.has(String(r.id)) ? 'checked' : ''}>
              ${esc(rowLabelOf(r, i))}
            </label>`).join('')}
          </div>
        </fieldset>`
      : '';

    /* L'option « cliquable » ne concerne que les modules informatifs :
       elle est grisée (désactivée) tant que le rôle n'est pas « Informatif »,
       et réactivée en direct si le prof change le rôle. */
    const currentRole = m ? m.role : (presetRole || 'associate');

    /* Verrouillage pédagogique : on distingue clairement les conditions liées
       aux réserves (modules « à associer ») de celles liées aux panneaux
       d'information (modules informatifs), et on ajoute la condition
       « mot de passe » (l'élève doit le saisir dans une fenêtre). */
    const othersAssoc = others.filter((o) => o.role === 'associate');
    const othersInfo = others.filter((o) => o.role === 'informative');
    const lockChecks = (list, emptyText) => list.map((o) => `
            <label class="inline" style="gap:.3rem">
              <input type="checkbox" data-unlock="${esc(o.id)}" ${unlockSet.has(o.id)?'checked':''}>
              ${esc(o.label || o.id)}
            </label>`).join('') || '<span class="hint">' + emptyText + '</span>';
    const lockBlock = `
      <fieldset class="module-fieldset" id="mf-unlock-fieldset">
        <legend>Verrouillage pédagogique (optionnel)</legend>
        <div class="hint" style="margin-bottom:.3rem">Conditions à remplir avant que ce module soit accessible
          (ou avant qu'il apparaisse, s'il s'agit d'un panneau d'information).
          Plusieurs conditions peuvent être cochées : elles s'ajoutent.</div>
        <div class="mf-lock-group">
          <div class="mf-lock-title">Avant tout — les réserves (modules « à associer »)</div>
          <div class="hint" style="margin-bottom:.3rem">L'élève doit d'abord avoir ouvert tous les éléments des réserves cochées.</div>
          <div class="inline">${lockChecks(othersAssoc, 'Aucun module « à associer » pour le moment.')}</div>
        </div>
        <div class="mf-lock-group">
          <div class="mf-lock-title">Les panneaux d'information (modules informatifs)</div>
          <div class="hint" style="margin-bottom:.3rem">L'élève doit d'abord avoir consulté le contenu des panneaux cochés.</div>
          <div class="inline">${lockChecks(othersInfo, 'Aucun module informatif pour le moment.')}</div>
        </div>
        <div class="mf-lock-group">
          <div class="mf-lock-title">Mot de passe</div>
          <label class="inline" style="gap:.45rem">
            <input id="mf-pw-on" type="checkbox" ${m && m.password ? 'checked' : ''}>
            Exiger un mot de passe pour ouvrir ce module
          </label>
          <div class="field" id="mf-pw-field">
            <label for="mf-password">Mot de passe (visible ici — côté élève, il devra le saisir dans une fenêtre)</label>
            <input id="mf-password" type="text" value="${esc((m && m.password) || '')}" placeholder="ex. 1725" autocomplete="off">
          </div>
          <span class="hint">Ce mot de passe est une clé pédagogique (donnée visible dans l'exercice),
            pas une protection de confidentialité.</span>
        </div>
      </fieldset>`;

    /* Onglet « Contenu du pool » : vue d'ensemble en lecture seule des
       contenus déjà saisis (mêmes éléments que la fenêtre 📄 de la maquette). */
    const overviewHtml = isNew
      ? '<p class="hint">Enregistrez d\'abord le module (bouton « Ajouter ») pour pouvoir saisir son contenu.</p>'
      : (m.role === 'informative'
        ? '<div class="module-contents"><div class="mini-info-head">Contenu du panneau d\'information</div>' +
          '<div class="mini-info">' + esc(String(infoOverviewSummary(m)).slice(0, 400)) + '</div>' +
          '<p class="hint">Un seul contenu, indépendant des lignes — éditez-le avec le bouton ' +
          '\ud83d\udcdd du bloc dans la maquette, ou via la fenêtre de visualisation des contenus.</p></div>'
        : '<div class="module-contents">' + moduleItemsHtml(m).html + '</div>');

    /* Modules informatifs : fenêtre allégée (Module + Questions). Les options
       d'organisation du panneau (présentation du pool) partent dans le bouton
       ⚙ du tiroir « Infos » de la maquette, et le contenu du panneau se voit
       en ouvrant simplement le tiroir. */
    /* Les options de présentation du bac (disposition des éléments, couleur)
       ne figurent plus ici : elles sont dans la fenêtre ⌗ « Présentation des
       réserves » de la maquette. La fenêtre d'un module ne garde que ses
       options propres (Module / Contenu du pool / Questions). */
    const tabHtml = '<div class="modal-tabs" id="mf-tabs" role="tablist">' +
      '<button type="button" class="modal-tab is-active" data-tab="module">Module</button>' +
      (isInfo ? '' :
        '<button type="button" class="modal-tab" data-tab="contents">Contenu du pool</button>') +
      '<button type="button" class="modal-tab" data-tab="lock">Verrouillage</button>' +
      '<button type="button" class="modal-tab" data-tab="questions">Questions</button>' +
      '</div>';

    return `
    ${tabHtml}
    <div class="form-actions mf-top-actions">
      <button type="button" class="btn primary" id="mf-save">${isNew ? 'Ajouter' : 'Enregistrer'}</button>
      <button type="button" class="btn" id="mf-cancel">Annuler</button>
      <span class="hint" style="margin:0">L\'enregistrement est en haut de la fenêtre : inutile de descendre pour valider.</span>
    </div>
    <form id="module-form" novalidate>
      <input id="mf-zone" type="hidden" value="${zoneOk ? esc(zone) : ''}">
      <div class="modal-tabpane is-active" data-pane="module">
      <div class="inline">
        <div class="field">
          <label>Identifiant technique (facultatif — déduit du libellé si vide)</label>
          <input id="mf-id" type="text" value="${esc(m?m.id:'')}" ${isNew?'':'readonly'}
                 placeholder="généré automatiquement" pattern="[a-zA-Z0-9_\\-]+">
        </div>
        <div class="field">
          <label>Libellé (affiché à l'élève)</label>
          <input id="mf-label" type="text" value="${esc(m?m.label:'')}" placeholder="ex. Son">
        </div>
      </div>
      <div class="inline">
        <div class="field">
          <label>Type de contenu</label>
          <select id="mf-kind">
            ${kinds.map(([k, v]) => `<option value="${esc(k)}" ${m&&m.kind===k?'selected':''}>${esc(v.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Rôle</label>
          <select id="mf-role">
            <option value="associate" ${currentRole==='associate'?'selected':''}>À associer (colonne du plateau)</option>
            <option value="informative" ${currentRole==='informative'?'selected':''}>Informatif (panneau latéral)</option>
          </select>
        </div>
      </div>
      <div class="field" id="mf-poolcols-row">
        <label>Étiquettes par ligne dans ce bac (réserves de l'élève)</label>
        <select id="mf-poolcols">
          <option value="" ${!(m && m.poolCols) ? 'selected' : ''}>Auto — choisi par l\'application (selon les éléments)</option>
          ${[1, 2, 3, 4].map((n2) => `<option value="${n2}" ${m && m.poolCols === n2 ? 'selected' : ''}>${n2} par ligne</option>`).join('')}
        </select>
        <span class="hint">« Auto » : l\'application estime la lisibilité des éléments déjà saisis
          (longueur des textes, nature du média) et choisit le nombre de colonnes —
          l\'aperçu ci-dessous montre le résultat. Forcez 1 ou 2 par ligne si ce bac
          contient de très grands éléments. Ce réglage vaut pour CE bac seul.</span>
        <div class="pcx" id="mf-poolcols-preview" aria-label="Aperçu de la grille du bac"></div>
      </div>
      <div class="field" id="mf-clickable-row">
        <label class="inline" style="gap:.45rem">
          <input id="mf-clickable" type="checkbox" ${m && m.clickable ? 'checked' : ''}>
          Cliquable chez l'élève — ouvre le contenu en grand dans une fenêtre
          (uniquement pour les modules informatifs des panneaux latéraux)
        </label>
      </div>
      ${App.modalOpts ? App.modalOpts.fieldsHtml('mf', m && m.modalOpts) : ''}
      ${isInfo ? `<div class="field">
          <label>Affichage dans le panneau d'information</label>
          <select id="mf-infomode">
            <option value="full" ${(m && m.infoMode !== 'title') ? 'selected' : ''}>Tout le contenu, déplié dans le panneau</option>
            <option value="title" ${(m && m.infoMode === 'title') ? 'selected' : ''}>Seulement le titre — un clic ouvre la fenêtre du contenu</option>
          </select>
        </div>` : ''}
      ${revealBlock}
      ${isInfo ? '' : `<div class="field" id="mf-pooltitle-row">
          <label class="inline" style="gap:.45rem">
            <input id="mf-pooltitle" type="checkbox" ${m && m.kind === 'richtext' && m.poolTitleOnly ? 'checked' : ''}>
            N'afficher que le titre dans les réserves de l'élève — pour un module
            de texte enrichi (un clic sur le titre ouvre le contenu)
          </label>
          <label class="inline" style="gap:.45rem">
            <input id="mf-pooltitlestyle" type="checkbox" ${m && m.kind === 'richtext' && m.poolTitleStyle ? 'checked' : ''}>
            Dans les réserves, les éléments reprennent la mise en forme du titre
            (taille, police, gras, italique, surlignage…)
          </label>
          <span class="hint">Sans cette coche, les éléments des réserves restent
            neutres. La couleur de l'étiquette, elle, colore toujours le bandeau
            de la fenêtre de lecture — jamais le texte des réserves (un titre
            surligné reste lisible). La disposition des éléments dans le bac se
            règle ci-dessus (sous le type de contenu) ; la couleur du bac, dans
            la fenêtre ⌗ « Présentation des réserves » de la maquette.</span>
        </div>`}
      </div>
      ${isInfo ? '' : `<div class="modal-tabpane" data-pane="contents" hidden>
        ${overviewHtml}
      </div>`}
      <div class="modal-tabpane" data-pane="lock" hidden>
        ${lockBlock}
      </div>
      <div class="modal-tabpane" data-pane="questions" hidden>
        ${questionsBlockHtml('mf', isNew ? null : m.questions,
          { rewards: true, rewardsValue: m && m.qRewards, pending: isNew,
            note: 'Ces questions s\'appliquent à TOUS les éléments du module. Pour une question différente selon l\'élément (une par image, par exemple), ouvrez la ligne : chaque onglet de la ligne a son propre bloc « Questions », qui remplace celles-ci pour l\'élément de cette ligne.' })}
      </div>
    </form>`;
  }

  /* Résumé du contenu d'un module informatif (onglet « Contenu du pool »). */
  function infoOverviewSummary(m) {
    const type = App.schema.Types[m.kind];
    const v = m.data;
    if (v == null || (type.validate && !type.validate(v))) return '(vide)';
    return type.summary(v) || '(contenu)';
  }

  /* =========================================================
     ONGLET « QUESTIONS » — questions posées dans la fenêtre de
     visualisation du module (réponse simple ou choix multiple,
     points attribués par le prof à chaque question).
     ========================================================= */
  /* Bloc questions — réutilisé par la fenêtre module (clé « mf ») et par
     chaque onglet d'une ligne (clé « row-<module> ») : les questions d'une
     ligne sont propres à l'élément issu de cette ligne et REMPLACENT les
     questions générales du module pour cet élément. */
  function questionsBlockHtml(key, qs, opts) {
    opts = opts || {};
    const list = Array.isArray(qs) ? qs : [];
    const on = list.length > 0;
    const editor = opts.pending
      ? '<p class="hint">Enregistrez d\'abord (bouton « Ajouter ») pour pouvoir rédiger les questions.</p>'
      : questionsEditorHtml(key, list);
    return `
      <label class="inline" style="gap:.45rem">
        <input id="q-on-${esc(key)}" type="checkbox" ${on ? 'checked' : ''}>
        ${esc(opts.label || 'Ajouter des questions à la fenêtre de visualisation de ce module\n        (chez l\'élève, un bouton « Question(s) » y pulsera tant qu\'il n\'a pas répondu)')}
      </label>
      <div id="q-body-${esc(key)}" ${on ? '' : 'hidden'}>
        ${editor}
      </div>
      ${opts.rewards ? (() => {
        const rw = opts.rewardsValue || 'correct';
        return `<div class="field" id="q-rewards-row-${esc(key)}">
          <label>Récompense visuelle après la réponse (si les effets sont activés dans la Grille)</label>
          <select id="q-rewards-${esc(key)}">
            <option value="correct" ${rw !== 'none' && rw !== 'answer' ? 'selected' : ''}>Seulement si la réponse est bonne</option>
            <option value="answer" ${rw === 'answer' ? 'selected' : ''}>À chaque réponse envoyée</option>
            <option value="none" ${rw === 'none' ? 'selected' : ''}>Aucune récompense</option>
          </select>
        </div>`;
      })() : ''}
      ${opts.note ? `<p class="hint">${esc(opts.note)}</p>` : ''}`;
  }

  /* Éditeur inline : une question = texte enrichi + type + barème. */
  function questionsEditorHtml(key, qs) {
    return `
      <div id="q-editor-${esc(key)}">${(qs || []).map((q, i) => qItemHtml(q, i)).join('')}</div>
      <div class="form-actions" style="justify-content:flex-start">
        <button type="button" class="btn" id="q-add-${esc(key)}">＋ Ajouter une question</button>
      </div>
      <p class="hint">Réponse simple : comparaison souple (majuscules, accents et espaces ignorés) ;
        réponse attendue vide = toute réponse compte. Choix multiple : c'est vous qui cochez
        les bonnes propositions — l'élève ne voit pas la correction immédiatement, vous la verrez
        dans son fichier de réponses.</p>`;
  }

  function qItemHtml(q, i) {
    const isChoice = !!(q && q.type === 'choice');
    const opts = (q && Array.isArray(q.options) && q.options.length)
      ? q.options
      : [{ text: '', correct: false }, { text: '', correct: false }];
    return `
      <fieldset class="module-fieldset mf-q-item" data-q-index="${i}">
        <legend>Question ${i + 1}</legend>
        <div class="inline mf-q-head" style="gap:1rem; align-items:center; flex-wrap:wrap">
          <label class="inline" style="gap:.35rem">
            <input type="checkbox" data-q-mc="${i}" ${isChoice ? 'checked' : ''}>
            Choix multiple
          </label>
          <label class="inline" style="gap:.35rem">
            Points
            <input type="number" data-q-points="${i}" min="0" step="0.5"
                   value="${esc(String((q && q.points != null) ? q.points : 1))}" style="width:4.5rem">
          </label>
          <button type="button" class="btn link danger" data-q-del="${i}" title="Supprimer cette question">🗑 Supprimer</button>
        </div>
        <div class="rte" data-rte-module="qedit" data-rte-field="qtext${i}">
          ${rteToolbarHtml()}
          <div class="rte-editor" contenteditable="true"
               data-placeholder="Énoncé de la question (texte enrichi, images permises)…">${rteEditorHtml((q && q.html) || '')}</div>
        </div>
        <div class="mf-q-simple" ${isChoice ? 'hidden' : ''}>
          <div class="field">
            <label>Réponse attendue (facultative — vide = toute réponse compte)</label>
            <input type="text" data-q-expected="${i}" value="${esc((q && q.expected) || '')}" placeholder="ex. 1789">
          </div>
        </div>
        <div class="mf-q-choice" ${isChoice ? '' : 'hidden'}>
          <div class="hint" style="margin:.3rem 0">Propositions — cochez la ou les bonnes réponses :</div>
          ${opts.map((o, j) => `
            <div class="inline" style="gap:.5rem; margin-bottom:.25rem">
              <label class="inline" style="gap:.3rem" title="Bonne réponse">
                <input type="checkbox" data-q-opt-ok="${i}:${j}" ${o && o.correct ? 'checked' : ''}>✔
              </label>
              <input type="text" data-q-opt="${i}:${j}" value="${esc((o && o.text) || '')}" placeholder="Proposition ${j + 1}" style="flex:1">
            </div>`).join('')}
          <button type="button" class="btn link" data-q-opt-add="${i}">＋ Ajouter une proposition</button>
        </div>
      </fieldset>`;
  }

  /* Lecture de l'éditeur → questions à enregistrer (HTML sanitisé ici). */
  function collectQuestions(key) {
    const wrap = document.getElementById('q-editor-' + key);
    if (!wrap) return [];
    const out = [];
    wrap.querySelectorAll('.mf-q-item').forEach((it) => {
      const editor = it.querySelector('.rte-editor');
      const raw = editor ? editor.innerHTML : '';
      const withRefs = App.utils.htmlWithMediaRefs ? App.utils.htmlWithMediaRefs(raw) : raw;
      const html = App.utils.sanitizeRich(withRefs);
      if (!App.utils.stripHtml(html).trim()) return;      // question vide : ignorée
      const mcEl = it.querySelector('[data-q-mc]');
      const ptsEl = it.querySelector('[data-q-points]');
      const q = {
        html,
        type: (mcEl && mcEl.checked) ? 'choice' : 'simple',
        points: Math.max(0, Number(ptsEl && ptsEl.value) || 1),
        options: [], expected: ''
      };
      if (q.type === 'choice') {
        it.querySelectorAll('[data-q-opt]').forEach((inp) => {
          const ok = it.querySelector('[data-q-opt-ok="' + inp.dataset.qOpt + '"]');
          q.options.push({ text: inp.value, correct: !!(ok && ok.checked) });
        });
      } else {
        const exp = it.querySelector('[data-q-expected]');
        q.expected = exp ? exp.value.trim() : '';
      }
      out.push(q);
    });
    return out;
  }

  /* Modification structurelle (ajout/suppression) : on lit d'abord l'état
     du DOM (sinon le texte saisi serait perdu), puis on reconstruit. */
  function qStructural(key, fn) {
    const cur = collectQuestions(key);
    const next = (typeof fn === 'function') ? fn(cur) : cur;
    const ed = document.getElementById('q-editor-' + key);
    if (ed) ed.innerHTML = (next || []).map((q, i) => qItemHtml(q, i)).join('');
  }

  /* Câblage d'un bloc questions (délégué sur #q-body-<key>). */
  function bindQuestions(key) {
    const body = document.getElementById('q-body-' + key);
    const qOn = document.getElementById('q-on-' + key);
    if (qOn && body) qOn.addEventListener('change', () => { body.hidden = !qOn.checked; });
    if (!body) return;
    body.addEventListener('change', (e) => {
      const mc = e.target.closest('[data-q-mc]');
      if (!mc) return;
      const it = mc.closest('.mf-q-item');
      if (!it) return;
      const simple = it.querySelector('.mf-q-simple');
      const choice = it.querySelector('.mf-q-choice');
      if (simple) simple.hidden = mc.checked;
      if (choice) choice.hidden = !mc.checked;
    });
    body.addEventListener('click', (e) => {
      const add = e.target.closest('#q-add-' + key);
      if (add) {
        qStructural(key, (cur) => {
          cur.push({ html: '', type: 'simple', expected: '', options: [], points: 1 });
          return cur;
        });
        return;
      }
      const del = e.target.closest('[data-q-del]');
      if (del) {
        qStructural(key, (cur) => {
          cur.splice(Number(del.dataset.qDel), 1);
          return cur;
        });
        return;
      }
      const optAdd = e.target.closest('[data-q-opt-add]');
      if (optAdd) {
        qStructural(key, (cur) => {
          const q = cur[Number(optAdd.dataset.qOptAdd)];
          if (q) { q.type = 'choice'; q.options.push({ text: '', correct: false }); }
          return cur;
        });
      }
    });
  }

  function bindModuleForm() {
    document.getElementById('mf-save').addEventListener('click', saveModule);
    document.getElementById('mf-cancel').addEventListener('click', hideModuleForm);
    document.getElementById('module-form').addEventListener('submit', (e) => {
      e.preventDefault();
      saveModule();
    });
    /* Outils d'édition riche + questions : les éditeurs de l'onglet
       « Questions » sont dans le formulaire, les gestionnaires communs
       (barre d'outils, couleurs, images) s'y appliquent tels quels. */
    bindFieldEvents(document.getElementById('module-form'));
    bindQuestions('mf');
    /* Navigation entre onglets (Module / Contenu du pool / Questions). */
    const tabs = document.getElementById('mf-tabs');
    if (tabs) tabs.addEventListener('click', (e) => {
      const b = e.target.closest('.modal-tab');
      if (!b) return;
      tabs.querySelectorAll('.modal-tab').forEach((x) => x.classList.toggle('is-active', x === b));
      document.querySelectorAll('#module-form .modal-tabpane').forEach((p) => {
        const active = p.dataset.pane === b.dataset.tab;
        p.classList.toggle('is-active', active);
        p.hidden = !active;
      });
    });
    /* L'option « cliquable » ne vaut que pour les modules informatifs :
       grisée tant que le rôle n'est pas « Informatif ». */
    const roleSel = document.getElementById('mf-role');
    const clickCb = document.getElementById('mf-clickable');
    const clickRow = document.getElementById('mf-clickable-row');
    const pcRow = document.getElementById('mf-poolcols-row');
    const syncClickable = () => {
      const info = roleSel.value === 'informative';
      if (clickCb) clickCb.disabled = !info;
      if (clickRow) {
        clickRow.classList.toggle('is-disabled', !info);
        clickRow.title = info ? '' : 'Option réservée aux modules informatifs (panneaux latéraux) — le rôle est « À associer ».';
      }
      /* La disposition dans le bac ne vaut que pour les modules « à associer ». */
      if (pcRow) {
        pcRow.classList.toggle('is-disabled', info);
        pcRow.title = info ? 'Option réservée aux modules « à associer » (bacs des réserves de l’élève).' : '';
      }
    };
    if (roleSel) roleSel.addEventListener('change', syncClickable);
    syncClickable();

    /* Aperçu de la grille du bac : miniatures des éléments déjà saisis
       (échantillon pris au hasard parmi les lignes remplies), disposés
       selon chaque candidat — Auto (choix intelligent de l'application)
       puis 1 à 4 par ligne. Un clic sur un aperçu choisit cette grille. */
    const renderPoolColsPreview = () => {
      const wrap = document.getElementById('mf-poolcols-preview');
      if (!wrap) return;
      const mod = editingModuleId ? cfg().modules.find((x) => x.id === editingModuleId) : null;
      const selEl = document.getElementById('mf-poolcols');
      const curVal = selEl ? String(selEl.value) : '';
      if (!mod || mod.role !== 'associate') { wrap.innerHTML = ''; return; }
      const type = App.schema.Types[mod.kind];
      const rows = App.state.rows();
      const filled = rows.filter((r) => r && r.cells && r.cells[mod.id] != null &&
        type.validate && type.validate(r.cells[mod.id]));
      if (!filled.length) {
        wrap.innerHTML = '<span class="hint">L\'aperçu paraîtra dès que des éléments seront saisis dans les lignes.</span>';
        return;
      }
      /* Aperçu FIDÈLE (une « photographie » du réglage) : les éléments sont
         rendus par le moteur RÉEL de la vue élève (mêmes classes .pool /
         .item, mêmes styles, couleurs et contours du bac, même ajustement
         automatique des textes), dans un bac réduit à UNE LIGNE du
         réglage candidat — assez pour voir comment le texte s'inscrit et
         comment les éléments se côtoient. Ce n'est pas une vue générique. */
      const gl = cfg().layout || {};
      const sample = App.utils.shuffle(filled).slice(0, 4);
      const autoC = App.utils.autoPoolCols(mod, rows);
      const cand = [['', 'Auto → ' + autoC + ' par ligne', autoC]]
        .concat([1, 2, 3, 4].map((nn) => [String(nn), nn + ' par ligne', nn]));
      const shotVars = (c) => [
        '--pool-cols:' + c,
        mod.poolColor ? '--pool-color:' + esc(mod.poolColor) : '',
        (mod.poolBorderW != null) ? '--pool-border-w:' + Number(mod.poolBorderW) + 'px'
          : ((Number(gl.poolBorderW) > 0) ? '--pool-border-w:' + Number(gl.poolBorderW) + 'px' : ''),
        mod.poolBorderC ? '--pool-border-c:' + esc(mod.poolBorderC)
          : (gl.poolBorderC ? '--pool-border-c:' + esc(gl.poolBorderC) : '')
      ].filter(Boolean).join(';');
      wrap.innerHTML = cand.map(([val, label, c]) => {
        const line = sample.slice(0, c);
        const items = line.map((r, i) =>
          type.render(r.cells[mod.id],
            { key: 'pcx_' + String(val || 'auto') + '_' + i, module: mod.id,
              titleOnly: !!mod.poolTitleOnly, poolTitleStyle: !!mod.poolTitleStyle })
        ).join('');
        return '<button type="button" class="pcx-card' + (curVal === val ? ' is-current' : '') +
        '" data-pcx="' + val + '" title="Choisir : ' + esc(label) + '">' +
          '<span class="pcx-shotbox">' +
            '<span class="pcx-shot pool is-gridded' + (mod.poolColor ? ' has-color' : '') +
              '" style="' + shotVars(c) + '">' + items + '</span>' +
          '</span>' +
          '<span class="pcx-label">' + esc(label) + '</span>' +
        '</button>';
      }).join('');
      /* Le rendu est fidèle JUSQUE DANS L'AJUSTEMENT : le même moteur
         d'ajustement que chez l'élève (réduction au juste, césures
         équilibrées) est appliqué aux éléments de l'aperçu — mesuré à la
         largeur de référence, puis l'aperçu est RÉTRÉCI visuellement
         (mise à l'échelle) pour rester compact : mêmes proportions,
         même répartition du texte, simplement plus petit. */
      requestAnimationFrame(() => {
        if (App.student && typeof App.student.fitTextLabels === 'function') {
          App.student.fitTextLabels(wrap);
        }
        wrap.querySelectorAll('.pcx-shotbox').forEach((box) => {
          const shot = box.querySelector('.pcx-shot');
          if (!shot) return;
          shot.style.transform = '';
          shot.style.transformOrigin = '0 0';
          const k = Math.min(1, (box.clientWidth || 0) / 360);
          if (k > 0 && k < 1) {
            shot.style.transform = 'scale(' + k.toFixed(3) + ')';
            box.style.height = Math.round(shot.offsetHeight * k) + 'px';
          } else {
            box.style.height = '';
          }
        });
      });
    };
    const pcxWrap = document.getElementById('mf-poolcols-preview');
    if (pcxWrap) pcxWrap.addEventListener('click', (e) => {
      const card = e.target.closest('[data-pcx]');
      if (!card) return;
      const selEl = document.getElementById('mf-poolcols');
      if (selEl) {
        selEl.value = card.getAttribute('data-pcx');
        selEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      renderPoolColsPreview();
    });
    const pcSelSync = document.getElementById('mf-poolcols');
    if (pcSelSync) pcSelSync.addEventListener('change', renderPoolColsPreview);
    renderPoolColsPreview();
  }

  /* La miniature de disposition (ex-onglet « Présentation ») vit désormais
     dans la fenêtre ⌗ « Présentation des réserves » (openReserveGridDialog)
     et dans les fenêtres ⚙ des panneaux d'information. */

  function hideModuleForm() {
    App.modal.close();
    editingModuleId = null;
  }

  function convertCellValue(fromKind, toKind, val) {
    if (fromKind === toKind) return val;
    const targetType = App.schema.Types[toKind];
    if (!targetType) return val;

    // Texte simple -> Texte enrichi : copie le texte dans html (et title si court)
    if (fromKind === 'text' && toKind === 'richtext') {
      const str = typeof val === 'string' ? val.trim() : '';
      if (!str) return targetType.createEmpty();
      const safe = esc(str);
      return {
        title: '',
        html: `<p>${safe}</p>`
      };
    }

    // Texte enrichi -> Texte simple : extrait le texte brut
    if (fromKind === 'richtext' && toKind === 'text') {
      if (!val || typeof val !== 'object') return '';
      const plain = App.utils.stripHtml(val.html);
      return plain || String(val.title || '').trim();
    }

    // Autres changements de type : valeur vide propre du nouveau type
    return targetType.createEmpty();
  }

  /* Identifiant technique déduit du libellé, sans accents ni espaces. */
  function slugFromLabel(label) {
    const s = String(label).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
    return s || 'module';
  }

  function saveModule() {
    const rawId = document.getElementById('mf-id').value.trim();
    const label = document.getElementById('mf-label').value.trim();
    const kind = document.getElementById('mf-kind').value;
    const role = document.getElementById('mf-role').value;
    const unlockAfter = [...document.querySelectorAll('input[data-unlock]:checked')]
      .map((x) => x.dataset.unlock);

    if (!label) { alert('Donnez un libellé au module (ce que verra l\'élève).'); return; }

    let id = rawId;
    if (!id) id = slugFromLabel(label);
    if (!/^[a-zA-Z0-9_\-]+$/.test(id)) { alert('Identifiant : lettres, chiffres, _ et - uniquement.'); return; }

    const c = cfg();
    const isNew = !editingModuleId;

    if (isNew && c.modules.some((m) => m.id === id)) {
      if (rawId) { alert('Cet identifiant existe déjà.'); return; }
      let n = 2;
      while (c.modules.some((m) => m.id === id + '-' + n)) n++;
      id = id + '-' + n;
    }

    const clickableEl = document.getElementById('mf-clickable');
    const revealChecked = [...document.querySelectorAll('input[data-reveal-row]:checked')]
      .map((x) => x.dataset.revealRow);
    const poolTitleEl = document.getElementById('mf-pooltitle');
    /* Mot de passe (verrouillage pédagogique) : actif seulement si la case
       est cochée ET qu'un mot de passe non vide est saisi. */
    const pwOnEl = document.getElementById('mf-pw-on');
    const pwEl = document.getElementById('mf-password');
    const password = (pwOnEl && pwOnEl.checked && pwEl) ? pwEl.value.trim() : '';
    /* Disposition dans le bac : réglée ICI, bac par bac (sous le type de
       contenu) — « Auto » (vide) retire le forçage. La couleur du bac reste
       dans la fenêtre ⌗ « Présentation des réserves » et est conservée. */
    const prev = (!isNew && c.modules.find((x) => x.id === editingModuleId)) || null;
    const pcEl = document.getElementById('mf-poolcols');
    const poolCols = (role === 'associate' && pcEl && pcEl.value) ? Number(pcEl.value) : null;
    const payload = { id, label, kind, role, unlockAfter,
        poolCols,
        poolColor: role === 'associate' ? ((prev && prev.poolColor) || '') : '',
        poolBorderW: (prev && prev.poolBorderW != null) ? prev.poolBorderW : null,
      poolBorderC: (prev && prev.poolBorderC) || '',
      poolTitleOnly: kind === 'richtext' && !!(poolTitleEl && poolTitleEl.checked),
      poolTitleStyle: kind === 'richtext' &&
        !!(document.getElementById('mf-pooltitlestyle') && document.getElementById('mf-pooltitlestyle').checked),
      clickable: !!(clickableEl && clickableEl.checked),
      modalOpts: (App.modalOpts && App.modalOpts.read('mf')) || undefined,
      password,
      /* Panneau informatif visible dès qu'une des lignes cochées est
         complétée (ou des éléments consultés, via le verrou) ; liste
         vide = toujours visible. */
      revealRows: role === 'informative' ? revealChecked : [],
      infoMode: role === 'informative' && document.getElementById('mf-infomode') &&
        document.getElementById('mf-infomode').value === 'title' ? 'title' : 'full',
      /* Questions de la fenêtre de visualisation : enregistrées telles quelles
         (déjà sanitisées à la collecte). Pour un module neuf, l'onglet
         demande d'abord d'enregistrer — questions éditables ensuite. */
      questions: (!isNew && document.getElementById('q-on-mf') &&
        document.getElementById('q-on-mf').checked) ? collectQuestions('mf') : [],
      qRewards: (document.getElementById('q-rewards-mf') || {}).value || 'correct' };

    if (editingModuleId == null) {
      const zoneEl = document.getElementById('mf-zone');
      const z = zoneEl ? zoneEl.value : '';
      if (z) payload.zone = z;
    }

    if (isNew) {
      c.modules.push(payload);
    } else {
      const idx = c.modules.findIndex((m) => m.id === editingModuleId);
      if (idx < 0) { alert('Module introuvable.'); return; }

      const prevModule = c.modules[idx];
      const oldKind = prevModule.kind;

      if (oldKind !== kind) {
        App.state.rows().forEach((r) => {
          if (id in r.cells) {
            r.cells[id] = convertCellValue(oldKind, kind, r.cells[id]);
          }
        });
      }

      c.modules[idx] = Object.assign({}, prevModule, payload);
    }

    App.state.updateConfig(c);
    hideModuleForm();
    alert('Module enregistré. Pensez à réexporter data.js si vous utilisez la version portable.');
  }

  /* =========================================================
     APERÇU DES CONTENUS D'UN MODULE (modal)
     ========================================================= */
  /* Générateur d'éléments « contenus en place » : partagé entre la fenêtre
     📄 de la maquette (showModuleContents) et l'onglet « Contenu du pool »
     de la modale d'édition du module (vue d'ensemble en lecture seule). */
  /* withQuestions : ajoute, sur chaque ligne, le badge ❓ (nombre de
     questions de CET élément) et un bouton « ＋ Question » qui ouvre
     l'éditeur de lignes directement sur l'onglet de ce module — pour
     garnir d'une question un module précis d'une ligne précise. */
  function moduleItemsHtml(m, withQuestions) {
    const type = App.schema.Types[m.kind];
    const rows = App.state.rows();

    if (m.role === 'informative') {
      const v = m.data;
      const ok = v != null && type.validate && type.validate(v);
      const s = ok ? (type.summary(v) || '(contenu)') : '(vide)';
      return { count: ok ? 1 : 0,
        html: '<div class="mini-info-head">' + (ok ? 'Défini' : 'Vide') + '</div>' +
          '<div class="mini-info">' + esc(String(s).slice(0, 400)) + '</div>' };
    }

    let count = 0;
    const modQCount = App.utils.qNormalize(m).length;
    const items = rows.map((r, rowIndex) => {
      const v = r.cells[m.id];
      const has = v != null && type.validate && type.validate(v);
      if (has) count++;
      /* Questions de CET élément : les questions propres à la ligne
         remplacent les questions générales du module. */
      const rowQCount = (r.questions && Array.isArray(r.questions[m.id])) ? r.questions[m.id].length : 0;
      const qBits = (withQuestions)
        ? ((rowQCount || modQCount)
            ? ' <span class="badge" title="Cet élément a des questions">❓ ' +
              (rowQCount || modQCount) + '</span>' : '') +
          ' <button type="button" class="btn small" data-mcq-row="' + esc(r.id) +
          '" data-mcq-mod="' + esc(m.id) + '" title="Ajouter ou modifier les questions de CET élément (cette ligne)">＋ Question</button>'
        : '';
      const num = '<div class="mini-info-head">Ligne ' +
        (rowIndex + 1) +
        (has ? '' : ' <span class="muted">(vide)</span>') + qBits + '</div>';

      if (m.kind === 'image' && v && v.src) {
        const src = resolveSrc(v.src);
        return num + '<div class="mini-line">' +
          (src
            ? '<img class="mini" src="' + esc(src) + '" alt="">'
            : '<span class="mini-info muted">(média introuvable)</span>') +
          '<span class="mini-info">' + esc(v.caption || '(sans légende)') + '</span></div>';
      }
      if (m.kind === 'richtext' && v) {
        const txt = App.utils.stripHtml(v.html);
        /* Le titre est un texte enrichi (avec mise en forme) : on affiche
           son texte, jamais les balises (span style…). */
        const plainTitle = v.title ? App.utils.stripHtml(String(v.title)) : '';
        return num + '<div class="mini-info">' +
          (plainTitle ? '<strong>' + esc(plainTitle) + '</strong> ' : '') +
          esc(txt.slice(0, 160) || '(vide)') + '</div>';
      }
      if ((m.kind === 'audio' || m.kind === 'video') && v) {
        const pres = v.html ? App.utils.stripHtml(v.html) : '';
        return num + '<div class="mini-info">' +
          esc(v.caption || '(sans titre)') +
          (v.src && !/^https?:/i.test(v.src)
            ? ' <span class="muted">(fichier intégré)</span>'
            : ' <span class="muted">(' + esc(v.src || 'aucune source') + ')</span>') +
          (pres ? '<div class="muted">Présentation : ' + esc(pres.slice(0, 120)) + '</div>' : '') +
          '</div>';
      }
      if (m.kind === 'url' && v) {
        const pres = v.html ? App.utils.stripHtml(v.html) : '';
        return num + '<div class="mini-info">' +
          esc(v.caption || '(sans titre)') + ' — ' +
          (v.src ? '<a href="' + esc(v.src) + '" target="_blank" rel="noopener">' + esc(v.src) + '</a>' : '<span class="muted">(sans URL)</span>') +
          (pres ? '<div class="muted">Présentation : ' + esc(pres.slice(0, 120)) + '</div>' : '') +
          '</div>';
      }
      const s = v == null ? '' : (type.summary(v) || '');
      return num + '<div class="mini-info">' + esc(s || '(vide)') + '</div>';
    }).join('<hr>');
    return { count, html: items };
  }

  function showModuleContents(moduleId) {
    const m = allMods().find((x) => x.id === moduleId);
    if (!m) return;
    const rows = App.state.rows();

    if (m.role === 'informative') {
      const type = App.schema.Types[m.kind];
      const v = m.data;
      const ok = v != null && type.validate && type.validate(v);
      const s = ok ? (type.summary(v) || '(contenu)') : '(vide)';
      App.modal.open({
        title: (m.label || m.id) + ' — contenu du panneau',
        html: '<div class="module-contents">' +
          '<div class="mini-info-head">' + (ok ? 'Défini' : 'Vide') + '</div>' +
          '<div class="mini-info">' + esc(String(s).slice(0, 400)) + '</div></div>'
      });
      return;
    }

    const built = moduleItemsHtml(m, true);
    const count = built.count;
    const items = built.html;

    const uniformBtn = (m.kind === 'richtext' && rows.length > 1)
      ? '<div class="form-actions"><button type="button" class="btn" id="mc-uniform" ' +
        'title="Donner à tous les éléments la même mise en forme">🖌 Uniformiser le style de tous les éléments…</button></div>' : '';

    App.modal.open({
      title: (m.label || m.id) + ' — contenus en place (' + count + '/' + rows.length + ')',
      html: uniformBtn +
        '<div class="module-contents">' + (rows.length ? items : '<p class="hint">Aucune ligne pour le moment.</p>') + '</div>'
    });

    const ub = document.getElementById('mc-uniform');
    if (ub) ub.addEventListener('click', () => openUniformDialog(m.id));
    /* « ＋ Question » sur une étiquette : ouvre l'éditeur de lignes
       directement sur l'onglet du module concerné. */
    [...document.querySelectorAll('[data-mcq-row]')].forEach((btn) => {
      btn.addEventListener('click', () =>
        startEditRow(btn.dataset.mcqRow, btn.dataset.mcqMod));
    });
  }


  /* =========================================================
     UNIFORMISER LE STYLE — tous les éléments d'une même réserve
     (bouton 🖌 de la fenêtre « contenus en place »). Le prof choisit
     l'élément modèle ; les autres reprennent sa mise en forme (taille,
     couleurs, alignement, interlignage, étiquette) en gardant leur texte.
     ========================================================= */
  function openUniformDialog(moduleId) {
    const m = allMods().find((x) => String(x.id) === String(moduleId));
    if (!m || m.kind !== 'richtext') return;
    const rows = App.state.rows();
    if (rows.length < 2) {
      alert('Il faut au moins deux éléments (lignes) pour uniformiser la mise en forme.');
      return;
    }
    const type = App.schema.Types.richtext;
    const opts = rows.map((r, i) => {
      const v = r.cells[m.id];
      const s = (v && v.title && App.utils.stripHtml(String(v.title))) ||
        type.summary(v) || '(vide)';
      return '<option value="' + esc(r.id) + '">Ligne ' + (i + 1) + ' — ' +
        esc(String(s).slice(0, 50)) + '</option>';
    }).join('');

    App.modal.open({
      title: 'Uniformiser le style — ' + (m.label || m.id),
      html:
        '<form id="uniform-form" novalidate onsubmit="return false">' +
        '<p class="hint">Choisissez l\'élément dont la mise en forme servira de modèle. ' +
        'Seront appliqués à <strong>tous</strong> les éléments de cette réserve : ' +
        'taille, couleur et position du titre, couleur de l\'étiquette (bandeau), ' +
        'et pour le contenu : taille, couleur de texte, surlignage, alignement et interlignage. ' +
        'Chaque élément garde son texte — et reste personnalisable ensuite.</p>' +
        '<div class="field"><label for="uf-row">Élément modèle</label>' +
        '<select id="uf-row">' + opts + '</select></div>' +
        '<fieldset class="module-fieldset"><legend>Paramètres à reprendre</legend>' +
          '<label class="inline" style="gap:.35rem; display:block; margin-bottom:.25rem">' +
            '<input type="checkbox" id="uf-title" checked> Mise en forme du titre (taille, police, graisse, italique, soulignement, position, interlignage)</label>' +
          '<label class="inline" style="gap:.35rem; display:block; margin-bottom:.25rem">' +
            '<input type="checkbox" id="uf-label" checked> Couleur de l\'étiquette de titre (bandeau)</label>' +
          '<label class="inline" style="gap:.35rem; display:block">' +
            '<input type="checkbox" id="uf-body" checked> Mise en forme du contenu (taille, couleur, surlignage, alignement, interlignage)</label>' +
        '</fieldset>' +
        '<div class="form-actions">' +
          '<button type="button" class="btn" data-close>Annuler</button>' +
          '<button type="button" class="btn primary" id="uf-apply">Appliquer à tous</button>' +
        '</div></form>'
    });

    document.getElementById('uf-apply').addEventListener('click', () => {
      const rid = document.getElementById('uf-row').value;
      const src = rows.find((r) => String(r.id) === String(rid));
      if (!src || !src.cells[m.id]) { alert('L\'élément modèle est vide.'); return; }
      const sig = src.cells[m.id];
      const uOpts = {
        title: !!(document.getElementById('uf-title') || {}).checked,
        label: !!(document.getElementById('uf-label') || {}).checked,
        body: !!(document.getElementById('uf-body') || {}).checked
      };
      if (!uOpts.title && !uOpts.label && !uOpts.body) {
        alert('Cochez au moins un paramètre à reprendre.');
        return;
      }
      const bulk = rows
        .filter((r) => String(r.id) !== String(src.id) && r.cells[m.id])
        .map((r) => ({ id: r.id, cells: { [m.id]: App.schema.Types.richtext.uniformize(sig, r.cells[m.id], uOpts) } }));
      if (!bulk.length) { App.modal.close(); return; }
      App.state.updateRowsBulk(bulk);
      App.modal.close();
      renderRows();
      alert('Mise en forme appliquée à ' + bulk.length + ' élément' + (bulk.length > 1 ? 's' : '') +
        '. Chacun garde son texte et reste modifiable individuellement.');
    });
  }

  /* =========================================================
     CONTENU D'UN MODULE D'INFORMATION — fenêtre dédiée (bouton 📝)
     Un seul contenu par module, indépendant des lignes : édité dans
     les mêmes champs (zone de texte enrichi, image, média…) que les
     cellules, stocké une fois pour toutes dans la fiche du module.
     ========================================================= */
  function openInfoContents(moduleId) {
    const m = allMods().find((x) => String(x.id) === String(moduleId));
    if (!m || m.role !== 'informative') return;
    const type = App.schema.Types[m.kind];
    const value = m.data != null ? m.data : type.createEmpty();

    App.modal.open({
      title: 'Contenu d\'information : ' + (m.label || m.id),
      html:
        '<form id="info-form" novalidate onsubmit="return false">' +
        '<p class="hint">Un seul contenu pour ce panneau, indépendant des lignes. ' +
        'L\'affichage (tout déplié ou titre seul) se choisit dans la fenêtre ' +
        'du module (bouton ✎ de la maquette).</p>' +
        renderModuleFieldset(m, value) +
        '<div class="form-actions">' +
          '<button type="button" class="btn" data-close>Fermer</button>' +
          '<button type="button" class="btn primary" id="info-save">Enregistrer</button>' +
        '</div>' +
        '</form>'
    });

    document.getElementById('info-save').addEventListener('click', () => {
      const c = cfg();
      const mod = c.modules.find((x) => String(x.id) === String(moduleId));
      if (mod) {
        mod.data = App.schema.buildPayload(mod.kind, collectFields(mod.kind, mod.id));
        App.state.updateConfig(c);
      }
      App.modal.close();
      renderRows();
    });
    bindFieldEvents(document.getElementById('info-form'));
  }
  T.editInfoContents = openInfoContents;

  /* =========================================================
     PANNEAU LIGNES
     ========================================================= */
function panelRows() {
    return `
    <section class="panel" id="rows-panel">
      <div class="panel-head">
        <div class="row-head-left">
          <h2>Lignes de l'exercice <span class="badge" id="row-count">0</span></h2>
          <button type="button" class="btn small rows-flatten-all" id="rows-toggle-flatten"
                  title="Plier ou déplier toutes les lignes"
                  aria-label="Plier ou déplier toutes les lignes">⊟ Tout plier</button>
        </div>
        <div class="tools">
          <div class="inline" role="group" aria-label="Vue des lignes" style="gap:.25rem;margin-right:.6rem">
            <button type="button" class="btn small" data-rows-view="compact" title="Vue synthétique : lignes compactes, comme l'ancienne présentation">Vue synthétique</button>
            <button type="button" class="btn small" data-rows-view="modules" title="Vue en modules : cellules détaillées, une boîte par module">Vue modules</button>
          </div>
          <button type="button" class="btn small" id="rows-shuffle" title="Mélanger l'ordre des lignes (le nouvel ordre est conservé)">🔀 Mélanger</button>
          <button type="button" class="btn primary" id="row-add">+ Nouvelle ligne</button>
        </div>
      </div>
      <p class="hint" id="row-empty" hidden>Aucune ligne. Cliquez sur « Nouvelle ligne ».</p>
      <ol class="triplet-list" id="row-list"></ol>
    </section>`;
  }

/* Mélange l'ordre des lignes (ordre conservé ensuite). */
  function onShuffleRows() {
    const ids = App.state.rows().map((r) => String(r.id));
    if (ids.length < 2) return;
    if (!confirm('Mélanger l\u2019ordre des lignes ? Le nouvel ordre sera conserv\u00e9.')) return;
    let out = ids;
    for (let k = 0; k < 6 && out.join('|') === ids.join('|'); k++) out = App.utils.shuffle(ids.slice());
    App.state.reorderRows(out);
  }

  /* Glisser-déposer des lignes par la poignée ⠿ (HTML5 : la ligne n'est « draggable » que pendant
     l'appui sur sa poignée, pour ne pas gêner les clics et les champs). */
  function bindRowDnd(list) {
    if (!list) return;
    let dragId = null;
    const clearMarks = () => list.querySelectorAll('.row-drop-before, .row-drop-after, .row-dragging')
      .forEach((x) => x.classList.remove('row-drop-before', 'row-drop-after', 'row-dragging'));
    list.addEventListener('pointerdown', (e) => {
      const g = e.target.closest('[data-row-grip]');
      const li = g && g.closest('li[data-row-id]');
      if (li) li.draggable = true;
    });
    document.addEventListener('pointerup', () => {
      list.querySelectorAll('li[draggable="true"]').forEach((x) => { if (dragId == null) x.draggable = false; });
    });
    list.addEventListener('dragstart', (e) => {
      const li = e.target.closest && e.target.closest('li[data-row-id]');
      if (!li || !li.draggable) return;
      dragId = li.dataset.rowId;
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); } catch (err) { /* ignoré */ }
      setTimeout(() => li.classList.add('row-dragging'), 0);
    });
    list.addEventListener('dragover', (e) => {
      if (dragId == null) return;
      const li = e.target.closest('li[data-row-id]');
      if (!li || li.dataset.rowId === dragId) return;
      e.preventDefault();
      const r = li.getBoundingClientRect();
      const after = (e.clientY - r.top) > r.height / 2;
      list.querySelectorAll('.row-drop-before, .row-drop-after').forEach((x) => x.classList.remove('row-drop-before', 'row-drop-after'));
      li.classList.add(after ? 'row-drop-after' : 'row-drop-before');
    });
    list.addEventListener('drop', (e) => {
      if (dragId == null) return;
      const li = e.target.closest('li[data-row-id]');
      if (!li || li.dataset.rowId === dragId) { clearMarks(); return; }
      e.preventDefault();
      const r = li.getBoundingClientRect();
      const after = (e.clientY - r.top) > r.height / 2;
      const ids = App.state.rows().map((x) => String(x.id)).filter((x) => x !== String(dragId));
      let at = ids.indexOf(String(li.dataset.rowId));
      if (at < 0) { clearMarks(); return; }
      if (after) at += 1;
      ids.splice(at, 0, String(dragId));
      dragId = null;
      clearMarks();
      App.state.reorderRows(ids);
    });
    list.addEventListener('dragend', () => {
      dragId = null;
      clearMarks();
      list.querySelectorAll('li[draggable="true"]').forEach((x) => { x.draggable = false; });
    });
  }

function onToggleFlattenAll() {
    const rows = App.state.rows();
    if (!rows.length) return;
    const allFlat = rows.every((r) => flattenedRowIds.has(String(r.id)));
    if (allFlat) {
      flattenedRowIds.clear();
    } else {
      flattenedRowIds = new Set(rows.map((r) => String(r.id)));
    }
    renderRows();
  }

  function renderRows() {
    const rows = App.state.rows();
    const mods = allMods().filter((m) => m.role === 'associate');
    $('#row-count').textContent = rows.length;
    const toggleBtn = $('#rows-toggle-flatten');
    if (toggleBtn) {
      const allFlat = rows.length > 0 && rows.every((r) => flattenedRowIds.has(String(r.id)));
      toggleBtn.disabled = rows.length === 0;
      toggleBtn.setAttribute('aria-pressed', allFlat ? 'true' : 'false');
      toggleBtn.classList.toggle('primary', allFlat);
      toggleBtn.title = allFlat ? 'Déplier toutes les lignes' : 'Plier toutes les lignes';
      toggleBtn.textContent = allFlat ? '⇕ Tout déplier' : '⊟ Tout plier';
    }
    $('#row-empty').hidden = rows.length > 0;
    if (selectedRowId && !rows.some((r) => String(r.id) === String(selectedRowId))) {
      selectedRowId = null;
    }
    const list = $('#row-list');
    list.classList.toggle('rows-compact', rowsView === 'compact');
    [...document.querySelectorAll('[data-rows-view]')].forEach((b) => {
      const active = b.dataset.rowsView === rowsView;
      b.classList.toggle('primary', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const renderer = rowsView === 'compact' ? rowCompactHtml : rowModulesHtml;
    list.innerHTML = rows.map(renderer).join('');
  }

  /* Vue des lignes : « modules » (détaillée) ou « synthétique » (compacte,
     inspirée de l'ancienne présentation : vignette + résumé court). */
  function rowModulesHtml(r, i) {
      const mods = allMods().filter((m) => m.role === 'associate');
      const cellsHtml = mods.map((m) => cellPreviewHtml(m, r.cells[m.id], r)).join('');
      const isSel = String(r.id) === String(selectedRowId);
      const isFlat = flattenedRowIds.has(String(r.id));
      const total = App.state.rows().length;
      return `
        <li class="triplet-item${isSel?' selected':''}${isFlat?' is-flattened':''}" data-row-id="${esc(r.id)}">
          <div class="triplet-body">
            <div class="row-tools">
              <span class="row-grip" data-row-grip title="Glisser pour réordonner les lignes" aria-label="Glisser pour réordonner">⠿</span>
              <button type="button" class="btn small${isFlat?' primary':''}" data-row-act="flatten"
                      title="${isFlat ? 'Déplier la ligne' : 'Aplatir la ligne'}"
                      aria-label="${isFlat ? 'Déplier cette ligne' : 'Aplatir cette ligne'}"
                      aria-pressed="${isFlat ? 'true' : 'false'}">${isFlat ? '⇕' : '⊟'}</button>
              <button type="button" class="btn small" data-row-act="up" title="Monter"
                      aria-label="Monter cette ligne" ${i===0?'disabled':''}>↑</button>
              <button type="button" class="btn small" data-row-act="down" title="Descendre"
                      aria-label="Descendre cette ligne" ${i===total-1?'disabled':''}>↓</button>
              <button type="button" class="btn small primary" data-row-act="edit" title="Modifier"
                      aria-label="Modifier cette ligne">✎</button>
              <button type="button" class="btn small danger" data-row-act="del" title="Supprimer"
                      aria-label="Supprimer cette ligne">🗑</button>
            </div>
            <div class="row-cells">${cellsHtml || '<em class="muted">vide</em>'}</div>
          </div>
        </li>`;
  }

  /* Ligne compacte (vue synthétique) : une vignette par module, sans boîte
     détaillée — image en vignette, texte en gras, même clic pour éditer.
     SANS les boutons ↑↓ ✎ 🗑 : ils restent dans la vue détaillée. */
  function rowCompactHtml(r, i) {
    const mods = allMods().filter((m) => m.role === 'associate');
    const cellsHtml = mods.map((m) => compactCellHtml(m, r.cells[m.id], r)).join('');
    const isSel = String(r.id) === String(selectedRowId);
    return `
      <li class="triplet-item${isSel ? ' selected' : ''}" data-row-id="${esc(r.id)}">
        <div class="triplet-body">
          <span class="row-grip" data-row-grip title="Glisser pour réordonner les lignes" aria-label="Glisser pour réordonner">⠿</span>
          <div class="row-cells compact">${cellsHtml || '<em class="muted">ligne vide</em>'}</div>
        </div>
      </li>`;
  }

  /* Pastille « questions » d'un élément (module × ligne) : ❓n si l'élément a des questions,
     ＋ sinon ; un clic ouvre la fenêtre de la ligne sur l'onglet de ce module. */
  function rowQBadge(m, r) {
    if (!r) return '';
    const rowQ = (r.questions && Array.isArray(r.questions[m.id])) ? r.questions[m.id].length : 0;
    const n = rowQ || App.utils.qNormalize(m).length;
    const tip = rowQ ? 'Questions propres à cet élément'
      : (n ? 'Questions générales du module (cliquez pour en donner de propres à cet élément)' : 'Ajouter une question à cet élément');
    return '<button type="button" class="syn-q' + (n ? '' : ' is-empty') + '" data-rowq-row="' + esc(r.id) +
      '" data-rowq-mod="' + esc(m.id) + '" title="' + tip + '">' + (n ? '\u2753' + n : '\uff0b') + '</button>';
  }

  function compactCellHtml(m, v, r) {
    const type = App.schema.Types[m.kind];
    const valid = Boolean(v != null && type && (!type.validate || type.validate(v)));
    const modAttr = ` data-module-id="${esc(m.id)}" title="${valid ? 'Modifier' : 'Ajouter'} ${esc(m.label || m.id)}"`;
    if (!valid) return `<div class="syn-cell empty"${modAttr}><span class="syn-missing">—</span><span class="syn-name">${esc(m.label || m.id)}</span></div>`;
    if (m.kind === 'image') {
      return `<div class="syn-cell image"${modAttr}>` +
        `<span class="syn-thumb"><img src="${esc(resolveSrc(v && v.src))}" alt="" loading="lazy" decoding="async"></span>` +
        `<span class="syn-name">${esc(m.label || m.id)}</span>${rowQBadge(m, r)}</div>`;
    }
    let main = '';
    if (m.kind === 'text') main = esc(String(v).trim());
    else if (m.kind === 'richtext') {
      const title = v && v.title ? App.utils.stripHtml(String(v.title)) : '';
      const txt = App.utils.stripHtml((v && v.html) || '');
      main = esc(title || txt.slice(0, 60) || '(texte)');
    } else {
      const cap = (v && (v.caption || v.src)) || '';
      const icon = m.kind === 'audio' ? '🔊' : (m.kind === 'video' ? '🎬' : '🌐');
      main = icon + ' ' + esc(String(cap || '').slice(0, 60));
    }
    return `<div class="syn-cell"${modAttr}><span class="syn-text">${main}</span><span class="syn-name">${esc(m.label || m.id)}</span>${rowQBadge(m, r)}</div>`;
  }

  /* Vignette d'aperçu d'une cellule (module × ligne) */
  function cellPreviewHtml(m, v, r) {
    const type = App.schema.Types[m.kind];
    let label = `<div class="cell-label">${esc(m.label || m.id)}</div>`;
    const grow = Math.max(0.5, Number(m.span) || 1);
    const styleAttr = ` style="flex-grow:${grow}"`;
    const valid = Boolean(v != null && type && (!type.validate || type.validate(v)));
    const modAttr = ` data-module-id="${esc(m.id)}" title="${valid ? 'Modifier' : 'Ajouter'} ${esc(m.label || m.id)}"`;
    if (valid && r) label = label.replace('</div>', rowQBadge(m, r) + '</div>');
    const copyBtn = valid
      ? `<button type="button" class="cell-copy btn small" data-cell-copy="1" data-module-id="${esc(m.id)}"
           title="Copier ce contenu sur d'autres lignes" aria-label="Copier ce contenu sur d'autres lignes">⧉</button>`
      : '';

    if (!valid) {
      return `<div class="cell-box empty"${styleAttr}${modAttr}>${copyBtn}${label}<div class="cell-content">—</div></div>`;
    }

    let content = '';
    let boxExtraClass = '';

    if (m.kind === 'image') {
      const caption = v && v.caption ? String(v.caption).trim() : '';
      boxExtraClass = caption ? ' has-caption' : ' image-only';
      content =
        `<img class="cell-thumb" src="${esc(resolveSrc(v.src))}" alt="" loading="lazy" decoding="async">` +
        (caption ? `<span class="cell-snippet">${esc(caption)}</span>` : '');
    } else if (m.kind === 'text') {
      const raw = String(v).trim();
      const shortClass = raw.length <= 16 ? ' is-short' : '';
      content = `<span class="cell-text${shortClass}">${esc(v)}</span>`;
    } else if (m.kind === 'richtext') {
      const title = v && v.title ? App.utils.stripHtml(String(v.title)) : '';
      const rawHtml = v && v.html ? String(v.html) : '';
      const txt = App.utils.stripHtml(rawHtml);
      const totalLen = (title + ' ' + txt).trim().length;
      const shortClass = totalLen <= 28 ? ' is-short' : '';
      content =
        (title ? `<span class="cell-text${shortClass}">${esc(title)}</span>` : '') +
        (txt ? `<span class="cell-snippet${shortClass}">${esc(txt.slice(0, 180))}</span>` : '');
    } else if (m.kind === 'audio' || m.kind === 'video') {
      const cap = v && v.caption ? v.caption : (m.kind === 'audio' ? '(son)' : '(vidéo)');
      content =
        `<span class="cell-icon">${m.kind === 'audio' ? '🔊' : '🎬'}</span>` +
        `<span class="cell-snippet">${esc(cap)}</span>`;
    } else if (m.kind === 'url') {
      const cap = (v && v.caption) || (v && v.src) || '';
      content =
        `<span class="cell-icon">🌐</span>` +
        `<span class="cell-snippet">${esc(cap)}</span>`;
    } else {
      const s = type && typeof type.summary === 'function' ? (type.summary(v) || '') : '';
      content = `<span class="cell-snippet">${esc(s)}</span>`;
    }

    return `<div class="cell-box${boxExtraClass}"${styleAttr}${modAttr}>${copyBtn}${label}<div class="cell-content">${content}</div></div>`;
  }

  function startAddRow() {
    editingRowId = null;
    showRowForm(null);
  }

  function startEditRow(id, tabModuleId) {
    const r = App.state.rows().find((x) => String(x.id) === String(id));
    if (!r) return;
    editingRowId = id;
    showRowForm(r, tabModuleId);
  }

  /* =========================================================
     FORMULAIRE LIGNE — dans une MODAL
     ========================================================= */
  function showRowForm(row, tabModuleId) {
    /* Les modules informatifs ne figurent plus dans les lignes :
       leurs contenus s'éditent ligne par ligne (bouton 📝 dans la maquette). */
    const mods = allMods().filter((m) => m.role === 'associate');
    if (!mods.length) {
      alert('Créez d\'abord au moins un module « à associer » (dans la maquette).');
      return;
    }
    /* Un onglet par module : contenu de l'élément + questions propres à
       CETTE ligne (elles remplacent les questions générales du module pour
       l'élément issu de cette ligne — une question différente par image…). */
    const rowTabs = mods.map((m, i) =>
      `<button type="button" class="modal-tab${i === 0 ? ' is-active' : ''}" data-tab="m-${esc(m.id)}">${esc(m.label || m.id)}</button>`).join('');
    const formFields = mods.map((m, i) => {
      const currentValue = row ? row.cells[m.id] : App.schema.Types[m.kind].createEmpty();
      const rq = (row && row.questions && row.questions[m.id]) || [];
      return `
        <div class="modal-tabpane${i === 0 ? ' is-active' : ''}" data-pane="m-${esc(m.id)}"${i === 0 ? '' : ' hidden'}>
          ${renderModuleFieldset(m, currentValue)}
          ${questionsBlockHtml('row-' + m.id, rq, {
            label: 'Ajouter des questions pour l\'élément « ' + (m.label || m.id) +
                   ' » de CETTE ligne (elles remplacent, pour cet élément seulement, ' +
                   'les questions générales du module)'
          })}
        </div>`;
    }).join('');

    App.modal.open({
      title: row ? 'Modifier la ligne' : 'Nouvelle ligne',
      html: `
        <form id="row-form" novalidate>
          <div class="modal-tabs" id="row-tabs" role="tablist">${rowTabs}</div>
          ${formFields}
          <div class="form-actions">
            <button type="submit" class="btn primary">${row ? 'Enregistrer' : 'Ajouter'}</button>
            <button type="button" class="btn" id="row-cancel">Annuler</button>
          </div>
        </form>`
    });

    const form = document.getElementById('row-form');
    document.getElementById('row-cancel').addEventListener('click', hideRowForm);
    form.addEventListener('submit', onSubmitRow);
    bindFieldEvents(form);
    /* Navigation entre onglets + câblage du bloc questions de chaque module. */
    const tabs = document.getElementById('row-tabs');
    if (tabs) tabs.addEventListener('click', (e) => {
      const b = e.target.closest('.modal-tab');
      if (!b) return;
      tabs.querySelectorAll('.modal-tab').forEach((x) => x.classList.toggle('is-active', x === b));
      form.querySelectorAll('.modal-tabpane').forEach((p) => {
        const active = p.dataset.pane === b.dataset.tab;
        p.classList.toggle('is-active', active);
        p.hidden = !active;
      });
    });
    mods.forEach((m) => bindQuestions('row-' + m.id));
    /* Ouverture directe sur l'onglet d'un module (bouton « ＋ Question »
       d'une étiquette de la fenêtre 📄). */
    if (tabModuleId) {
      const tab = tabs && tabs.querySelector('.modal-tab[data-tab="m-' + tabModuleId + '"]');
      if (tab) tab.click();
    }
  }

  function hideRowForm() {
    App.modal.close();
    editingRowId = null;
  }

  /* =========================================================
     FORMULAIRE D'UN SEUL BLOC — dans une MODAL
     ========================================================= */
  function showSingleCellForm(rowId, moduleId) {
    const row = App.state.rows().find((x) => String(x.id) === String(rowId));
    const m = allMods().find((x) => String(x.id) === String(moduleId));
    if (!row || !m) return;

    editingCellCtx = { rowId: row.id, moduleId: m.id };
    const type = App.schema.Types[m.kind];
    const currentValue = row.cells[m.id] != null ? row.cells[m.id] : type.createEmpty();
    const rowIndex = App.state.rows().findIndex((x) => String(x.id) === String(row.id)) + 1;

    App.modal.open({
      title: `Ligne ${rowIndex} — ${m.label || m.id}`,
      html: `
        <form id="cell-form" novalidate>
          ${renderModuleFieldset(m, currentValue)}
          <div class="form-actions">
            <button type="submit" class="btn primary">Enregistrer</button>
            <button type="button" class="btn" id="cell-cancel">Annuler</button>
          </div>
        </form>`
    });

    const form = document.getElementById('cell-form');
    document.getElementById('cell-cancel').addEventListener('click', hideSingleCellForm);
    form.addEventListener('submit', onSubmitSingleCell);
    bindFieldEvents(form);
  }

  function hideSingleCellForm() {
    App.modal.close();
    editingCellCtx = null;
  }

  function onSubmitSingleCell(e) {
    e.preventDefault();
    if (!editingCellCtx) return;
    const { rowId, moduleId } = editingCellCtx;
    const m = allMods().find((x) => String(x.id) === String(moduleId));
    if (!m) return;

    const val = collectModuleValue(m.id);
    const type = App.schema.Types[m.kind];
    if (type && typeof type.validate === 'function' && !type.validate(val)) {
      const ok = confirm(
        'Le contenu de « ' + (m.label || type.label) + ' » est vide ou incomplet.\n\n' +
        'Enregistrer quand m\u00eame ? Vous pourrez compléter cet élément plus tard.'
      );
      if (!ok) return;
    }

    App.state.updateRow(rowId, { [m.id]: val });
    selectedRowId = rowId;
    hideSingleCellForm();
  }

  /* Copie du contenu d'une cellule vers d'autres lignes.
     Avec le pool dédupliqué côté élève, ces copies n'affichent qu'un seul
     exemplaire dans la réserve, qui peut être redéposé autant de fois. */
  function openCopyDialog(sourceRowId, moduleId) {
    const m = allMods().find((x) => String(x.id) === String(moduleId));
    const src = App.state.rows().find((x) => String(x.id) === String(sourceRowId));
    if (!m || !src) return;
    const type = App.schema.Types[m.kind];
    const value = src.cells[m.id];
    if (value == null || !type || (type.validate && !type.validate(value))) {
      alert('Cette cellule est vide : rien à copier.');
      return;
    }
    const others = App.state.rows().filter((x) => String(x.id) !== String(sourceRowId));
    if (!others.length) {
      alert("Il n'y a qu'une seule ligne : rien à copier.");
      return;
    }
    const sigOf = (x) => JSON.stringify(x == null ? null : x);
    const ownSig = sigOf(value);
    const labelOf = (r) => {
      const mod = allMods().find((mm) => mm.role === 'associate' &&
        r.cells[mm.id] != null);
      const txt = mod ? App.schema.Types[mod.kind].summary(r.cells[mod.id]) : '';
      return 'Ligne ' + (App.state.rows().indexOf(r) + 1) + (txt ? ' — ' + App.utils.stripHtml(txt).slice(0, 40) : '');
    };

    const listHtml = others.map((r) => {
      const same = sigOf(r.cells[m.id]) === ownSig;
      return `
        <label class="inline" style="gap:.4rem;padding:.15rem 0">
          <input type="checkbox" class="copy-row" data-copy-row="${esc(r.id)}" ${same?'checked':''}>
          ${esc(labelOf(r))}${same ? ' <span class="muted">(contenu identique)</span>' : ''}
        </label>`;
    }).join('');

    App.modal.open({
      title: 'Copier « ' + (m.label || m.id) + ' » vers d\'autres lignes',
      html: `
        <div class="hint" style="margin-bottom:.6rem">Le contenu copié remplace celui des lignes cochées.
          Chez l'élève, ce module n'apparaît qu'une seule fois dans la réserve
          et peut être redéposé sur chaque ligne concernée.</div>
        <div id="copy-rows">${listHtml}</div>
        <div class="form-actions" style="margin-top:1rem">
          <button type="button" class="btn link" id="copy-all">Sélectionner toutes les lignes</button>
          <button type="button" class="btn primary" id="copy-apply">Copier</button>
          <button type="button" class="btn" data-close>Annuler</button>
        </div>`
    });

    document.getElementById('copy-all').addEventListener('click', () => {
      document.querySelectorAll('#copy-rows .copy-row').forEach((cb) => { cb.checked = true; });
    });
    document.getElementById('copy-apply').addEventListener('click', () => {
      const updates = [...document.querySelectorAll('#copy-rows .copy-row:checked')]
        .map((cb) => ({ id: cb.dataset.copyRow, cells: { [m.id]: JSON.parse(JSON.stringify(value)) } }));
      if (!updates.length) { App.modal.close(); return; }
      App.state.updateRowsBulk(updates);
      App.modal.close();
      renderRows();
    });
  }

  /* Types de contenu pour lesquels le bouton œil « Aperçu élève » est
     affiché (v141 — auparavant limité au texte enrichi). */
  const PREVIEW_KINDS = ['richtext', 'image', 'audio', 'video', 'url'];

  function renderModuleFieldset(m, value, idKey) {
    const type = App.schema.Types[m.kind];
    const fields = type.formSchema(value || type.createEmpty());
    const key = idKey || m.id;
    /* v138 : dès que la modale contient PLUSIEURS éditeurs enrichis
       (titre + contenu), une SEULE barre d'outils est affichée, au-dessus
       des champs : elle met en forme l'éditeur dans lequel on a cliqué
       (plus de répétition des mêmes boutons sous chaque zone). */
    const rtCount = fields.filter((f) => f.type === 'richtext').length;
    const sharedBar = rtCount >= 2
      ? `<div class="rte rte-shared">${rteToolbarHtml()}
           <div class="rte-shared-hint">Barre commune — met en forme l'éditeur dans lequel vous cliquez (titre ou contenu)</div>
         </div>`
      : '';
    /* UN SEUL bouton œil, en bas du formulaire — il montre la fenêtre de
       lecture telle que l'élève la verra. v141 : disponible pour TOUS les
       types de contenu affichables (texte enrichi, image, son, vidéo, page
       web) — donc aussi dans les modales des étapes de transition. Les
       œils de la barre d'outils ont été retirés. */
    const preview = PREVIEW_KINDS.indexOf(m.kind) !== -1
      ? `<div class="form-actions">
           <button type="button" class="btn" data-richtext-preview="${esc(m.id)}"
                   title="Montrer la fenêtre de lecture vue par l'élève">👁 Aperçu élève</button>
         </div>` : '';
    /* v140 — page web : prévenir le prof que certains sites refusent
       d'être intégrés dans un cadre (protection du site visité) ; côté
       élève, un bouton « Ouvrir dans un nouvel onglet » est toujours
       affiché sous la page, ce qui contourne le refus. */
    const urlHint = m.kind === 'url'
      ? `<p class="hint web-editor-hint">🌍 Certains sites (Google, Wikipédia, la presse…) refusent d'être
           affichés dans un cadre intégré : le navigateur montrera une page d'erreur
           à la place. Ce n'est pas un dysfonctionnement — l'élève verra toujours un
           bouton « Ouvrir dans un nouvel onglet » sous la page pour l'ouvrir en
           pleine page. Un fichier local (ex. jeu.html) s'affiche toujours.</p>` : '';
    /* ÉDITION EN PLACE (texte enrichi) : la fenêtre s'affiche telle que l'élève la verra ; un
       double-clic sur le titre ou le contenu les rend modifiables, avec la barre volante. */
    const F = (n) => fields.find((f) => f.name === n);
    if (m.kind === 'richtext' && F('title') && F('html') && F('titleColor') && F('contentBg')) {
      const liveEd = (f, cls, ph) =>
        `<div class="rte" data-rte-module="${esc(key)}" data-rte-field="${esc(f.name)}">` +
        `<div class="rte-editor rte-live-ed ${cls}" contenteditable="false" data-placeholder="${esc(ph)}">${rteEditorHtml(String(f.value == null ? '' : f.value))}</div></div>`;
      const tcF = Object.assign({}, F('titleColor'), { label: 'Couleur de l\u2019étiquette (bandeau)', hint: '' });
      const cbF = Object.assign({}, F('contentBg'), { label: 'Couleur de fond du contenu', hint: '' });
      return `
      <fieldset class="module-fieldset" data-module="${esc(m.id)}" data-kind="${esc(m.kind)}" data-label="${esc(m.label || '')}">
        <legend>${esc(m.label || m.id)} <span class="badge">${esc(type.label)}</span></legend>
        ${sharedBar}
        <div class="rte-live-colors">${renderField(key, tcF)}${renderField(key, cbF)}
          <div class="field"><label>Taille et disposition</label>
            <button type="button" class="btn small" data-win-edit title="Régler la taille de la fenêtre (proportionnelle à l'écran) et placer le cadre du texte">⤢ Taille et disposition de la fenêtre</button>
            <input id="f_${esc(key)}_layout" data-field="layout" type="hidden" value="${esc(String(F('layout') && F('layout').value ? F('layout').value : ''))}">
          </div>
        </div>
        <div class="rte-live">
          <div class="rte-live-modal">
            <div class="modal-head rte-live-head"><h3>${liveEd(F('title'), 'rte-live-title', 'Double-cliquez ici pour écrire le titre (facultatif)')}</h3><span class="modal-close rte-live-x" aria-hidden="true">✕</span></div>
            <div class="modal-body rte-live-body">${liveEd(F('html'), 'rte-live-content', 'Double-cliquez ici pour écrire le contenu')}</div>
          </div>
        </div>
        <p class="hint rte-live-hint">Cette fenêtre montre ce que verra l\u2019élève. Double-cliquez sur le titre ou sur le contenu pour les modifier ; la barre de mise en forme apparaît alors. Titre vide : fenêtre sans bandeau.</p>
        ${preview}
      </fieldset>`;
    }
    return `
      <fieldset class="module-fieldset" data-module="${esc(m.id)}" data-kind="${esc(m.kind)}" data-label="${esc(m.label || '')}">
        <legend>${esc(m.label || m.id)} <span class="badge">${esc(type.label)}</span></legend>
        ${sharedBar}
        ${urlHint}
        ${fields.map((f) => renderField(key, f, rtCount >= 2)).join('')}
        ${preview}
      </fieldset>`;
  }

  function renderField(moduleId, field, noToolbar) {
    const id = 'f_' + moduleId + '_' + field.name;
    const label = esc(field.label || field.name);
    const value = field.value == null ? '' : String(field.value);

    if (field.type === 'text') {
      return fieldHtml(id, label, `<input id="${id}" data-field="${esc(field.name)}" type="text" value="${esc(value)}"${field.required?' required':''}>`);
    }
    if (field.type === 'url') {
      return fieldHtml(id, label, `<input id="${id}" data-field="${esc(field.name)}" type="url" value="${esc(value)}" placeholder="https://…">`);
    }
    if (field.type === 'color') {
      /* Variante réinitialisable (allowEmpty) : la couleur « par défaut »
         est représentée par une valeur vide — une pastille noire du sélecteur
         natif ne veut alors pas dire couleur noire appliquée. */
      if (field.allowEmpty) {
        return fieldHtml(id, label, `<div class="inline">
          <input id="${id}_picker" type="color" value="${esc(value||'#ffffff')}"
                 data-color-for="${esc(field.name)}">
          <button type="button" class="btn link" data-clear-color="${esc(field.name)}"
                  title="Revenir à la couleur par défaut">Par défaut</button>
          ${field.hint ? `<span class="hint">${esc(field.hint)}</span>` : ''}
          <input id="${id}" data-field="${esc(field.name)}" type="hidden" value="${esc(value||'')}">
        </div>`);
      }
      return fieldHtml(id, label, `<input id="${id}" data-field="${esc(field.name)}" type="color" value="${esc(value || (field.allowEmpty ? '#ffffff' : '#000000'))}">`);
    }
    if (field.type === 'select') {
      const opts = (field.options||[]).map((o) => {
        const val = typeof o === 'string' ? o : o.value;
        const lab = typeof o === 'string' ? o : o.label;
        return `<option value="${esc(val)}" ${value===val?'selected':''}>${esc(lab)}</option>`;
      }).join('');
      return fieldHtml(id, label, `<select id="${id}" data-field="${esc(field.name)}">${opts}</select>`);
    }
    if (field.type === 'url-or-file') {
      const showPreview = (field.accept||'').indexOf('image') !== -1;
      const isUrl = !!value && !/^(media:|data:|blob:)/i.test(value);   // URL OU chemin relatif (ressources/…)
      const shown = resolveSrc(value);
      return `
        <div class="field">
          <label>${label}</label>
          <div class="inline">
            <input id="${id}_url" type="text" placeholder="URL (https://…) ou chemin (ressources/photo.jpg)" value="${isUrl?esc(value):''}">
            <span class="or">ou</span>
            <input id="${id}_file" type="file" accept="${esc(field.accept||'')}">
            ${(App.resources && App.resources.canBrowse && App.resources.canBrowse()) ? '<button type="button" class="btn small" data-res-browse="' + id + '" title="Choisir un fichier dans le dossier ressources">📂 ressources</button>' : ''}
          </div>
          ${(App.resources && App.resources.enabled()) ? '<span class="hint">📁 Mode « dossier ressources » actif : le fichier choisi n\u2019est pas importé, seul son chemin <code>' + esc(App.resources.base()) + 'nom</code> est mémorisé (copiez le fichier dans ce dossier).</span>' : ''}
          ${showPreview ? `
            <div class="image-preview" id="${id}_preview" ${value?'':'hidden'}>
              <img alt="" src="${esc(shown)}">
              <button type="button" class="btn link" data-clear="${id}">Retirer</button>
            </div>` : ''}
          <input id="${id}" data-field="${esc(field.name)}" type="hidden" value="${esc(value)}">
        </div>`;
    }
   if (field.type === 'richtext') {
      return `
        <div class="field">
          <label>${label}</label>
          <div class="rte" data-rte-module="${esc(moduleId)}" data-rte-field="${esc(field.name)}">
            ${noToolbar ? '' : rteToolbarHtml()}
            <div class="rte-editor" contenteditable="true" data-placeholder="${esc(field.label||'')}">${rteEditorHtml(value)}</div>
          </div>
        </div>`;
    }
    return `<p class="hint">Type de champ inconnu : ${esc(field.type)}</p>`;
  }

  /* Sélecteur de fichier + insertion dans l'éditeur riche.
     Le fichier est rangé dans le magasin de médias (IndexedDB) comme pour
     les images de modules ; l'éditeur l'affiche immédiatement. */
  function pickAndInsertImage(editor) {
    if (!editor) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const done = (ref) => {
        editor.focus();
        /* L'éditeur affiche l'image tout de suite (URL blob:) ; à l'enregistrement
           elle redevient une référence « media: » (htmlWithMediaRefs). */
        let shown = ref;
        try { if (App.media && typeof App.media.resolve === 'function') shown = App.media.resolve(ref) || ref; } catch (err) {}
        document.execCommand('insertHTML', false,
          '<p><img src="' + esc(shown) + '" alt=""></p>');
      };
      if (App.media && typeof App.media.putFile === 'function') {
        App.media.putFile(file).then(done).catch(() => fallbackImageInsert(file, done));
        return;
      }
      fallbackImageInsert(file, done);
    });
    input.click();
  }

  function fallbackImageInsert(file, done) {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.readAsDataURL(file);
  }

  /* Affichage de l'éditeur : les références « media: » sont montrées via
     leur URL affichable ; l'enregistrement les reconvertit (voir collect). */
  function rteEditorHtml(value) {
    if (App.utils && typeof App.utils.resolveMediaInHtml === 'function') {
      return App.utils.resolveMediaInHtml(value);
    }
    return value;
  }

  /* Barre d'outils commune à tous les éditeurs riches. */
  function rteToolbarHtml() {
    return `
            <div class="rte-toolbar">
              <div class="rte-tb-grip" data-rte-grip title="Glisser pour déplacer cette fenêtre d'options">⠿ Mise en forme</div>
              <div class="rte-tb-body">
                <div class="rte-tb-text">
                  <button type="button" class="rte-btn" data-cmd="bold" title="Gras"><b>G</b></button>
                  <button type="button" class="rte-btn" data-cmd="italic" title="Italique"><i>I</i></button>
                  <button type="button" class="rte-btn" data-cmd="underline" title="Souligné"><u>S</u></button>
                  <span class="rte-sep"></span>
                  <button type="button" class="rte-btn" data-cmd="justifyLeft" title="Texte aligné à gauche" aria-label="Texte aligné à gauche"><span class="rte-ta rte-ta-left"></span></button>
                  <button type="button" class="rte-btn" data-cmd="justifyCenter" title="Texte centré" aria-label="Texte centré"><span class="rte-ta rte-ta-center"></span></button>
                  <button type="button" class="rte-btn" data-cmd="justifyRight" title="Texte aligné à droite" aria-label="Texte aligné à droite"><span class="rte-ta rte-ta-right"></span></button>
                  <span class="rte-sep"></span>
                  <select class="rte-select rte-font" title="Police d'écriture" aria-label="Police d'écriture">
                    <option value="">Police par défaut</option>
                    <option value="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">Sans-serif (système)</option>
                    <option value="Georgia, 'Times New Roman', serif">Serif (Georgia)</option>
                    <option value="'Trebuchet MS', sans-serif">Trebuchet</option>
                    <option value="Verdana, sans-serif">Verdana</option>
                    <option value="'Courier New', monospace">Monospace</option>
                  </select>
                  <select class="rte-select rte-size" title="Taille du texte" aria-label="Taille du texte">
                    <option value="">Taille</option>
                    <option value="0.85rem">Petit</option>
                    <option value="1rem">Normal</option>
                    <option value="1.2rem">Grand</option>
                    <option value="1.45rem">Très grand</option>
                    <option value="2.9rem">Énorme</option>
                    <option value="5.8rem">Gigantesque</option>
                  </select>
                  <select class="rte-select rte-lineheight" title="Interlignage" aria-label="Interlignage">
                    <option value="">Interligne</option>
                    <option value="1.2">Serré (1,2)</option>
                    <option value="1.5">Standard (1,5)</option>
                    <option value="1.85">Aéré (1,85)</option>
                    <option value="2.2">Large (2,2)</option>
                  </select>
                  <span class="rte-sep"></span>
                  <label class="rte-color"><input type="color" class="rte-color-input" data-color="fore" value="#dc2626"><span>Couleur</span></label>
                  <button type="button" class="rte-btn" data-apply-color="fore" title="Appliquer la couleur choisie" aria-label="Appliquer la couleur choisie">✓</button>
                  <label class="rte-color"><input type="color" class="rte-color-input" data-color="back" value="#fef3c7"><span>Surligner</span></label>
                  <button type="button" class="rte-btn" data-apply-color="back" title="Appliquer la couleur de surlignage choisie" aria-label="Appliquer le surlignage choisi">✓</button>
                  <button type="button" class="rte-btn" data-clear-hilite="1" title="Enlever totalement le surlignage" aria-label="Enlever totalement le surlignage">⬜</button>
                  <span class="rte-sep"></span>
                  <button type="button" class="rte-btn" data-cmd="clear" title="Effacer la mise en forme">✕</button>
                </div>
                <div class="rte-tb-img" aria-label="Options d'image">
                  <span class="rte-tb-cap">Image</span>
                  <button type="button" class="rte-btn rte-img-import" data-action="rte-image" title="Ajouter une image dans le texte">🖼 +</button>
                  <div class="rte-img-line">
                    <button type="button" class="rte-btn" data-img-align="left" title="Image à gauche (le texte l'entoure). Cliquez d'abord sur l'image." aria-label="Image à gauche"><span class="rte-ia rte-ia-left"></span></button>
                    <button type="button" class="rte-btn" data-img-align="center" title="Image centrée. Cliquez d'abord sur l'image." aria-label="Image centrée"><span class="rte-ia rte-ia-center"></span></button>
                    <button type="button" class="rte-btn" data-img-align="right" title="Image à droite (le texte l'entoure). Cliquez d'abord sur l'image." aria-label="Image à droite"><span class="rte-ia rte-ia-right"></span></button>
                  </div>
                  <select class="rte-img-size" data-img-size title="Taille de l'image sélectionnée" aria-label="Taille de l'image">
                    <option value="">Taille</option>
                    <option value="25">25 %</option>
                    <option value="50">50 %</option>
                    <option value="75">75 %</option>
                    <option value="100">100 %</option>
                  </select>
                </div>
              </div>
            </div>`;
  }

  /* v138 : barre commune — l'éditeur visé est celui du bloc .rte voisin,
     sinon le DERNIER éditeur cliqué (barre partagée titre + contenu),
     sinon le premier éditeur de la fenêtre. */
  let rteActive = null;
  function rteTargetEditor(el) {
    const rteEl = el && el.closest && el.closest('.rte');
    if (rteEl) {
      const own = rteEl.querySelector('.rte-editor');
      if (own) return own;
    }
    if (rteActive && document.contains(rteActive)) return rteActive;
    const scope = (el && el.closest && el.closest('.modal, form')) || document;
    return scope.querySelector('.rte-editor');
  }

  function fieldHtml(id, label, inputHtml) {
    return `<div class="field"><label for="${id}">${label}</label>${inputHtml}</div>`;
  }

  /* Aperçu DIRECT du fond de la zone de contenu (texte enrichi) : l'éditeur « Contenu »
     prend la couleur choisie pendant que le prof la règle. */
  function previewContentBg(scope, color) {
    const ed = (scope || document).querySelector('[data-rte-field="html"] .rte-editor');
    if (!ed) return;
    const ok = typeof color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(color);
    if (ok) {
      ed.style.setProperty('background', color, 'important');
      ed.style.setProperty('color', App.utils.contrastText(color), 'important');
    } else { ed.style.removeProperty('background'); ed.style.removeProperty('color'); }
  }

  /* Aperçu DIRECT de la couleur d'étiquette : l'éditeur « Titre » prend la couleur du bandeau. */
  function previewTitleBg(scope, color) {
    const ok = typeof color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(color);
    const head = (scope || document).querySelector('.rte-live-head');
    if (head) {            // édition en place : c'est le BANDEAU de la fenêtre qui prend la couleur
      [['background', color], ['color', ok ? App.utils.contrastText(color) : ''], ['border-bottom-color', color]].forEach((p) => {
        if (ok) head.style.setProperty(p[0], p[1], 'important'); else head.style.removeProperty(p[0]);
      });
      return;
    }
    const ed = (scope || document).querySelector('[data-rte-field="title"] .rte-editor');
    if (!ed) return;
    ed.style.background = ok ? color : '';
    ed.style.color = ok ? App.utils.contrastText(color) : '';
  }

  function bindFieldEvents(formEl) {
    const cbHidden = formEl.querySelector('input[type=hidden][data-field="contentBg"]');
    if (cbHidden && cbHidden.value) previewContentBg(formEl, cbHidden.value);
    const tcHidden = formEl.querySelector('input[type=hidden][data-field="titleColor"]');
    if (tcHidden && tcHidden.value) previewTitleBg(formEl, tcHidden.value);
    /* Fiabilité des outils : le clic sur un bouton de la barre ne fait PAS
       sortir le focus de l'éditeur (sinon la sélection était perdue et la
       mise en forme s'appliquait au mauvais passage — comportement
       erratique signalé par le prof). */
    /* v138 : barre commune — on retient le DERNIER éditeur cliqué : c'est
       lui que la barre d'outils unique mettra en forme. */
    formEl.addEventListener('focusin', (e) => {
      const ed = e.target.closest ? e.target.closest('.rte-editor') : null;
      if (ed) rteActive = ed;
    });
    formEl.addEventListener('mousedown', (e) => {
      const btn = e.target.closest('.rte-btn');
      if (btn) { e.preventDefault(); return; }
      const edM = e.target.closest ? e.target.closest('.rte-editor') : null;
      if (edM) rteActive = edM;
      /* Menus déroulants et sélecteurs de couleur : on ne peut pas empêcher
         le changement de focus (il faut pouvoir choisir dans la liste), alors
         on mémorise la sélection AVANT qu'elle ne soit perdue. */
      const ctl = e.target.closest('.rte-select, .rte-color-input');
      if (ctl) {
        const editor = rteTargetEditor(ctl);
        if (editor) rteRemember(editor);
      }
    });
    /* v143 : image d'un texte enrichi — sélection (clic sur la miniature),
       alignement gauche / centre / droite et taille. */
    const rteSelectedImage = (editor) => {
      if (!editor) return null;
      let im = editor.querySelector('img.rte-img-sel');
      if (!im) {
        const all = editor.querySelectorAll('img');
        if (all.length === 1) im = all[0];
      }
      if (!im) alert('Cliquez d\u2019abord sur l\u2019image à modifier.');
      return im;
    };
    const rteAlignImage = (im, how) => {
      const s = im.style;
      s.marginTop = '0.3rem'; s.marginBottom = '0.4rem';
      if (how === 'left') { s.cssFloat = 'left'; s.display = ''; s.marginLeft = '0'; s.marginRight = '0.9rem'; }
      else if (how === 'right') { s.cssFloat = 'right'; s.display = ''; s.marginLeft = '0.9rem'; s.marginRight = '0'; }
      else { s.cssFloat = 'none'; s.display = 'block'; s.marginLeft = 'auto'; s.marginRight = 'auto'; }
    };
    formEl.addEventListener('change', (e) => {
      const sz = e.target.closest && e.target.closest('[data-img-size]');
      if (!sz) return;
      const im = rteSelectedImage(rteTargetEditor(sz));
      if (im && sz.value) { im.style.width = sz.value + '%'; im.style.height = 'auto'; im.style.maxWidth = '100%'; }
      sz.value = '';
    });
    formEl.addEventListener('click', (e) => {
      const alignBtn = e.target.closest('[data-img-align]');
      if (alignBtn) {
        e.preventDefault();
        e.stopPropagation();
        const im = rteSelectedImage(rteTargetEditor(alignBtn));
        if (im) rteAlignImage(im, alignBtn.dataset.imgAlign);
        return;
      }
      if (!e.target.closest('[data-img-size]')) {
        formEl.querySelectorAll('.rte-img-sel').forEach((x) => x.classList.remove('rte-img-sel'));
        const picked = e.target.closest('.rte-editor img');
        if (picked) picked.classList.add('rte-img-sel');
      }
      const imgBtn = e.target.closest('[data-action="rte-image"]');
      if (imgBtn) {
        e.preventDefault();
        e.stopPropagation();
        pickAndInsertImage(rteTargetEditor(imgBtn));
        return;
      }
      /* 👁 Aperçu élève (un seul par module enrichi, en bas du formulaire) :
         montre la fenêtre de lecture TELLE QUE L'ÉLÈVE la verra en cliquant
         sur le module — titre et contenu mis en forme, bandeau coloré. */
      const prevBtn = e.target.closest('[data-richtext-preview]');
      if (prevBtn) {
        e.preventDefault();
        /* v138 : correctif — l'aperçu ne dépend plus de la liste des modules
           de l'exercice (il ne marchait QUE pour les vrais modules ; dans
           toutes les modales génériques — consignes, élément du tri, contenu
           de question… — le bouton ne faisait rien). */
        const fs = prevBtn.closest('.module-fieldset');
        if (fs) {
          const kind = fs.dataset.kind || 'richtext';
          if (PREVIEW_KINDS.indexOf(kind) !== -1) {
            const v = App.schema.buildPayload(kind, collectFields(kind, fs.dataset.module));
            openReadingPreview({ label: fs.dataset.label || '' }, v, kind);
          }
        }
        return;
      }
      /* ✓ Appliquer : AVANT la branche générique .rte-btn (le bouton porte
         aussi cette classe) — applique la couleur choisie au carré voisin. */
      const applyColorBtn = e.target.closest('[data-apply-color]');
      if (applyColorBtn) {
        e.preventDefault();
        const rteEl = applyColorBtn.closest('.rte');
        const colorInput = rteEl && rteEl.querySelector('.rte-color-input[data-color="' + applyColorBtn.dataset.applyColor + '"]');
        if (rteEl && colorInput) {
          rteExec(rteTargetEditor(applyColorBtn),
            colorInput.dataset.color === 'fore' ? 'foreColor' : 'hiliteColor', colorInput.value);
        }
        return;
      }
      /* Enlever totalement le surlignage (et pas seulement le changer). */
      const clearHilite = e.target.closest('[data-clear-hilite]');
      if (clearHilite) {
        e.preventDefault();
        rteExec(rteTargetEditor(clearHilite), 'hiliteColor', 'transparent');
        return;
      }
      const btn = e.target.closest('.rte-btn');
      if (btn) {
        e.preventDefault();
        const editor = rteTargetEditor(btn);
        const cmd = btn.dataset.cmd;
        rteExec(editor, cmd === 'clear' ? 'removeFormat' : cmd, null);
        return;
      }
      const clearColorBtn = e.target.closest('[data-clear-color]');
      if (clearColorBtn) {
        e.preventDefault();
        const wrap = clearColorBtn.closest('.field');
        const hidden = wrap && wrap.querySelector('input[type=hidden][data-field="' + clearColorBtn.dataset.clearColor + '"]');
        const picker = wrap && wrap.querySelector('input[type=color][data-color-for="' + clearColorBtn.dataset.clearColor + '"]');
        if (hidden) hidden.value = '';
        if (picker) picker.value = '#ffffff';   // blanc = défaut (étiquette sans bandeau coloré)
        if (clearColorBtn.dataset.clearColor === 'contentBg') previewContentBg(formEl, '');
        if (clearColorBtn.dataset.clearColor === 'titleColor') previewTitleBg(formEl, '');
        return;
      }
      const resBtn = e.target.closest('[data-res-browse]');
      if (resBtn) {
        e.preventDefault();
        const fid = resBtn.dataset.resBrowse;
        App.resources.browse({ onPick: (path) => {
          document.getElementById(fid).value = path;
          const u = document.getElementById(fid + '_url'); if (u) u.value = path;
          const fl = document.getElementById(fid + '_file'); if (fl) fl.value = '';
          const pv = document.getElementById(fid + '_preview');
          if (pv) { pv.querySelector('img').src = resolveSrc(path); pv.hidden = false; }
        } });
        return;
      }
      const clearBtn = e.target.closest('[data-clear]');
      if (clearBtn) {
        e.preventDefault();
        const id = clearBtn.dataset.clear;
        document.getElementById(id).value = '';
        document.getElementById(id + '_url').value = '';
        document.getElementById(id + '_file').value = '';
        const preview = document.getElementById(id + '_preview');
        if (preview) { preview.querySelector('img').removeAttribute('src'); preview.hidden = true; }
      }
    });
    formEl.addEventListener('input', (e) => {
      const titleColor = e.target.closest('input[type=color][data-color-for]');
      if (titleColor) {
        const wrap = titleColor.closest('.field');
        const hidden = wrap && wrap.querySelector('input[type=hidden][data-field="' + titleColor.dataset.colorFor + '"]');
        if (hidden) hidden.value = titleColor.value;
        if (titleColor.dataset.colorFor === 'contentBg') previewContentBg(formEl, titleColor.value);
        if (titleColor.dataset.colorFor === 'titleColor') previewTitleBg(formEl, titleColor.value);
        return;
      }
      /* Couleurs du texte : l'application « en direct » pendant le choix
         (event input) fragmentait la sélection. La couleur est appliquée
         à la validation du sélecteur natif (event change, ci-dessous) ou
         via le bouton ✓ à côté du carré de couleur. */
      if (e.target.id && e.target.id.endsWith('_url')) {
        const baseId = e.target.id.slice(0, -4);
        document.getElementById(baseId).value = e.target.value;
        const preview = document.getElementById(baseId + '_preview');
        if (preview) {
          const src = e.target.value;
          if (src) { preview.querySelector('img').src = src; preview.hidden = false; }
          else { preview.querySelector('img').removeAttribute('src'); preview.hidden = true; }
        }
      }
    });
    formEl.addEventListener('change', (e) => {
      if (e.target.classList && e.target.classList.contains('rte-color-input')) {
        rteExec(rteTargetEditor(e.target), e.target.dataset.color === 'fore' ? 'foreColor' : 'hiliteColor', e.target.value);
        return;
      }
      if (e.target.id && e.target.id.endsWith('_file')) {
        const baseId = e.target.id.slice(0, -5);
        onFileField(e.target, baseId);
      }
      if (e.target.classList.contains('rte-font')) {
        applyRteSpanStyle(rteTargetEditor(e.target), 'fontFamily', e.target.value);
        e.target.value = '';
        return;
      }
      if (e.target.classList.contains('rte-size')) {
        applyRteSpanStyle(rteTargetEditor(e.target), 'fontSize', e.target.value);
        e.target.value = '';
        return;
      }
      if (e.target.classList.contains('rte-lineheight')) {
        applyRteLineHeight(rteTargetEditor(e.target), e.target.value);
        e.target.value = '';
        return;
      }
    });
  }
  
  /* =========================================================
     SÉLECTION DANS LES ÉDITEURS RICHES
     Cliquer un bouton ou un menu de la barre d'outils fait sortir
     le focus de l'éditeur et peut effacer la sélection : on mémorise
     en continu la dernière sélection vue dans chaque éditeur et on la
     restitue juste avant d'appliquer un effet.
     ========================================================= */
  const rteRanges = new WeakMap();
  document.addEventListener('selectionchange', () => {
    if (Date.now() < rteSelLock) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.anchorNode) return;
    const node = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
    if (!node) return;
    const host = node.closest('.rte-editor');
    if (host && host.isContentEditable) rteRanges.set(host, sel.getRangeAt(0).cloneRange());
  });

  /* Verrou court : le focus() déclenche un selectionchange qui ramène le
     curseur au début de l'éditeur — on l'ignore pendant la restauration. */
  let rteSelLock = 0;
  function rteRestoreSelection(editor) {
    const r = rteRanges.get(editor);
    rteSelLock = Date.now() + 200;
    editor.focus();
    if (r) {
      try {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      } catch (err) { return false; }
    }
    return !!r;
  }

  /* Sélection « utile » dans l'éditeur : sélection live, ou plage
     sauvegardée (le clic sur un bouton/sélecteur la fait perdre), à
     condition qu'elle ne soit pas réduite et qu'elle appartienne bien à
     cet éditeur. Sinon → null. */
  function rteActiveRange(editor) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const r = sel.getRangeAt(0);
      if (!r.collapsed && editor.contains(r.commonAncestorContainer)) return r.cloneRange();
    }
    const saved = rteRanges.get(editor);
    if (saved && !saved.collapsed && editor.contains(saved.commonAncestorContainer)) {
      return saved.cloneRange();
    }
    return null;
  }

  /* Prépare l'outil : focus + sélection utile. SI AUCUN TEXTE N'EST
     SÉLECTIONNÉ, la plage devient TOUT le contenu de l'éditeur : le
     réglage (gras, taille, couleur…) s'applique alors à l'ensemble du
     texte, sans avoir à sélectionner (demande prof). */
  function rteReadyRange(editor) {
    rteSelLock = Date.now() + 200;
    editor.focus();
    let r = rteActiveRange(editor);
    if (!r) {
      r = document.createRange();
      r.selectNodeContents(editor);
    }
    const sel = window.getSelection();
    try {
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (err) { /* jsdom, etc. */ }
    if (!sel || !sel.rangeCount) {
      /* Dernier recours : sélectionner tout le contenu plutôt que de laisser
         la commande s'appliquer à une sélection vide (réglage sans effet). */
      try { sel.selectAllChildren(editor); } catch (err2) { /* jsdom, etc. */ }
    }
    return r;
  }

  /* Mémorise la sélection live d'un éditeur (l'event selectionchange est
     ignoré pendant le verrou, donc on le fait explicitement). */
  function rteRemember(editor) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const r = sel.getRangeAt(0);
      if (editor.contains(r.commonAncestorContainer)) rteRanges.set(editor, r.cloneRange());
    }
  }

  /* Exécute une commande sur l'éditeur : sélection utile (ou tout le
     texte), commande, puis mémorisation de la sélection résultat. */
  function rteExec(editor, cmd, val) {
    rteReadyRange(editor);
    /* Écriture des couleurs en style inline (span style=…) et non en
       balises <font> : c'est ce qui permet à la couleur de texte choisie
       de survivre à l'assainissement à l'enregistrement. */
    try { document.execCommand('styleWithCSS', false, true); } catch (err) { /* ancien moteur */ }
    document.execCommand(cmd, false, val == null ? null : val);
    rteRemember(editor);
  }

  function applyRteSpanStyle(editor, cssProp, cssVal) {
    if (!cssVal) return;
    /* Sélection utile, ou TOUT le texte si rien n'est sélectionné :
       choisir une taille/police sans sélection met en forme l'ensemble. */
    const range = rteReadyRange(editor);
    if (!range) return;
    const sel = window.getSelection();

    const span = document.createElement('span');
    span.style[cssProp] = cssVal;
    try {
      range.surroundContents(span);
    } catch (_) {
      const frag = range.extractContents();
      span.appendChild(frag);
      range.insertNode(span);
    }
    /* La sélection reste sur le texte recouvert (elle n'est plus réduite
       au curseur) : les outils suivants s'appliquent au même passage. */
    sel.removeAllRanges();
    const after = document.createRange();
    after.selectNodeContents(span);
    sel.addRange(after);
    rteRemember(editor);
  }

function applyRteLineHeight(editor, lineHeightVal) {
    if (!lineHeightVal) {
      editor.style.lineHeight = '';
      editor.querySelectorAll('p, div, li, blockquote').forEach((node) => {
        node.style.lineHeight = '';
      });
      return;
    }

    /* Sélection utile, ou tout le texte si rien n'est sélectionné. */
    const range = rteReadyRange(editor);
    let appliedToBlock = false;
    if (range && editor.contains(range.commonAncestorContainer)) {
      const blocks = [...editor.querySelectorAll('p, div, li, blockquote')].filter((b) =>
        range.intersectsNode(b)
      );
      if (blocks.length) {
        blocks.forEach((b) => { b.style.lineHeight = lineHeightVal; });
        appliedToBlock = true;
      }
    }
    rteRemember(editor);

    if (!appliedToBlock) {
      let wrapper = editor.querySelector(':scope > p, :scope > div');
      if (!wrapper) {
        wrapper = document.createElement('p');
        while (editor.firstChild) {
          wrapper.appendChild(editor.firstChild);
        }
        editor.appendChild(wrapper);
      }
      wrapper.style.lineHeight = lineHeightVal;
    }
  }

  /* 👁 Aperçu élève : la fenêtre de lecture (celle que l'élève ouvre en
     cliquant sur le module) avec les valeurs ACTUELLES du formulaire —
     titre et contenu mis en forme, bandeau coloré. Affichée en calque
     par-dessus le formulaire d'édition : fermer l'aperçu ne perd aucune
     modification en cours. */
  /* v141 — aperçu élève pour TOUS les types de contenu affichables :
     texte enrichi (fenêtre de lecture complète, bandeau coloré), image,
     son, vidéo (lecteur + éventuelle présentation enrichie) et page web
     (cadre intégré + barre 🌐, comme chez l'élève). Calque indépendant :
     le formulaire d'édition reste intact dessous. */
  function openReadingPreview(m, value, kind) {
    kind = kind || 'richtext';
    let titleHtml = '', titleText = '', body = '', tc = '';
    if (kind === 'richtext') {
      const T = App.schema.Types.richtext;
      titleHtml = T.modalTitleHtml(value);
      /* Titre vide : pas d'étiquette du tout (comme chez l'élève) — fenêtre sans bandeau. */
      titleText = (value && value.title && App.utils.stripHtml(String(value.title)).trim()) || '';
      if (!titleText) titleHtml = '';
      body = '<div class="modal-rich"' + (T.contentStyleOf ? T.contentStyleOf(value) : '') + '>' +
        ((value && value.html) ? App.utils.resolveMediaInHtml(value.html) : '<p class="muted">(Contenu vide)</p>') +
        '</div>';
      tc = (titleText && value && typeof value.titleColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value.titleColor))
        ? ' style="background:' + esc(value.titleColor) + ';color:' + App.utils.contrastText(value.titleColor) +
          ';border-bottom-color:' + esc(value.titleColor) + '"' : '';
    } else {
      const cap = (value && (value.caption || value.title)) || '';
      titleText = App.utils.stripHtml(String(cap)) || m.label ||
        (App.schema.Types[kind] || {}).label || 'Aperçu';
      const src = (value && value.src) ? String(resolveSrc(value.src)) : '';
      const mediaEmpty = '<p class="muted">(Contenu vide — rien de choisi)</p>';
      if (kind === 'image') {
        body = src
          ? '<img src="' + esc(src) + '" alt="" style="max-width:100%;max-height:65vh;display:block;margin:0 auto;border-radius:8px">'
          : mediaEmpty;
      } else if (kind === 'audio') {
        body = src
          ? '<audio controls src="' + esc(src) + '" style="width:100%"></audio>'
          : mediaEmpty;
      } else if (kind === 'video') {
        body = src
          ? '<video controls src="' + esc(src) + '" style="width:100%;max-height:60vh"></video>'
          : mediaEmpty;
      } else if (kind === 'url') {
        body = src
          ? '<iframe class="modal-web-frame" src="' + esc(src) + '" sandbox="allow-scripts allow-same-origin"></iframe>' +
            App.utils.webFrameBar(value.src)
          : mediaEmpty;
      }
      /* Présentation enrichie facultative (son/vidéo/page web). */
      if (value && value.html) {
        body += '<div class="modal-rich" style="margin-top:.75rem">' +
          App.utils.resolveMediaInHtml(value.html) + '</div>';
      }
    }
    const wide = (kind === 'url');

    /* Calque indépendant du modal-root : le formulaire d'édition reste
       intact dessous (App.modal ne gère qu'une fenêtre à la fois). */
    let layer = document.getElementById('reading-preview-root');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'reading-preview-root';
      document.body.appendChild(layer);
    }
    layer.innerHTML =
      '<div class="modal-backdrop reading-preview-backdrop">' +
        '<div class="modal' + (wide ? ' modal-wide' : '') + '" role="dialog" aria-modal="true">' +
          '<div class="modal-head"' + tc + '>' +
            '<h3>' + (titleHtml || App.utils.escapeHtml(titleText)) + '</h3>' +
            '<button type="button" class="modal-close" data-preview-close aria-label="Fermer l\'aperçu">✕</button>' +
          '</div>' +
          '<div class="modal-body">' + body + '</div>' +
        '</div>' +
      '</div>';

    /* Bouton « Question(s) » : présent quand le module en porte — état pulsant
       tant qu'aucune réponse n'a été donnée (chez l'élève, l'état est mémorisé). */
    const closeLayer = () => { if (layer) layer.innerHTML = ''; };
    if (App.utils.qNormalize(m).length) {
      const qHead = layer.querySelector('.modal-head');
      const qBtn = document.createElement('button');
      qBtn.type = 'button';
      qBtn.className = 'q-badge is-pending';
      qBtn.setAttribute('data-questions-badge', m.id);
      qBtn.textContent = '❓ Question(s)';
      qBtn.title = 'Voir les questions (aperçu prof — rien n\'est enregistré)';
      if (qHead) qHead.appendChild(qBtn);
      qBtn.addEventListener('click', () => {
        layer.innerHTML = questionsPreviewShell(m);
        bindQuestionsPreview(m);
      });
    }
    if (App.winlayout && App.winlayout.applyTo && kind === 'richtext' && value && value.layout) {
      App.winlayout.applyTo(layer.querySelector('.modal'), value.layout);
    }
    layer.querySelector('.reading-preview-backdrop').addEventListener('click', (e) => {
      if (e.target.classList.contains('reading-preview-backdrop') || e.target.hasAttribute('data-preview-close')) {
        e.stopPropagation();
        closeLayer();
      }
    });
    /* Échap ferme l'APERÇU seulement (pas le formulaire dessous) : la
       capture bloque la propagation vers le gestionnaire d'App.modal. */
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeLayer(); document.removeEventListener('keydown', onKey, true); }
    };
    document.addEventListener('keydown', onKey, true);
  }

  /* Aperçu prof de la fenêtre Questions (aucune réponse enregistrée) : mêmes
     écrans que l'élève — énoncés mis en forme, propositions cochables, champs
     libres, barème affiché, correction instantanée sur demande. */
  function questionsPreviewShell(m) {
    const qs = App.utils.qNormalize(m);
    return '<div class="modal-backdrop reading-preview-backdrop">' +
      '<div class="modal" role="dialog" aria-modal="true">' +
        '<div class="modal-head"><h3>Questions — ' + esc(m.label || m.id) + '</h3>' +
          '<button type="button" class="modal-close" data-preview-close aria-label="Fermer l\'aperçu">✕</button></div>' +
        '<div class="modal-body"><form id="q-preview-form" novalidate>' +
          qs.map((q, i) => `
            <fieldset class="module-fieldset">
              <legend>Question ${i + 1} — ${esc(String(q.points))} point${q.points > 1 ? 's' : ''}${q.type === 'choice' ? ' (choix multiple)' : ''}</legend>
              <div class="modal-rich">${App.utils.resolveMediaInHtml(q.html)}</div>
              ${q.type === 'choice'
                ? q.options.map((o, j) =>
                    '<label class="inline" style="gap:.4rem; margin:.15rem 0"><input type="checkbox" data-q-pick="' + i + ':' + j + '"> ' +
                    esc(o.text) + '</label>').join('')
                : '<input type="text" data-q-free="' + i + '" placeholder="Ta réponse…" style="width:100%">'}
            </fieldset>`).join('') +
          '<div class="form-actions"><button type="button" class="btn primary" id="q-preview-check">✓ Corriger (aperçu)</button>' +
          '<button type="button" class="btn" data-preview-close>Fermer</button></div>' +
          '<div id="q-preview-result" class="hint" style="margin-top:.5rem"></div>' +
        '</form></div>' +
      '</div>' +
    '</div>';
  }

  function bindQuestionsPreview(m) {
    const layer = document.getElementById('reading-preview-root');
    if (!layer) return;
    const close = () => { if (layer) layer.innerHTML = ''; };
    layer.querySelector('.reading-preview-backdrop').addEventListener('click', (e) => {
      if (e.target.classList.contains('reading-preview-backdrop') || e.target.hasAttribute('data-preview-close')) {
        e.stopPropagation();
        close();
      }
    });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); document.removeEventListener('keydown', onKey, true); }
    };
    document.addEventListener('keydown', onKey, true);
    const checkBtn = document.getElementById('q-preview-check');
    if (!checkBtn) return;
    checkBtn.addEventListener('click', () => {
      const qs = App.utils.qNormalize(m);
      let total = 0, max = 0;
      const lines = qs.map((q, i) => {
        let resp = '';
        if (q.type === 'choice') {
          resp = [...layer.querySelectorAll('[data-q-pick="' + i + ':"]')]
            .filter((cb) => cb.checked)
            .map((cb) => q.options[Number(cb.dataset.qPick.split(':')[1])].text);
        } else {
          const inp = layer.querySelector('[data-q-free="' + i + '"]');
          resp = inp ? inp.value : '';
        }
        const chk = App.utils.qCheck(q, resp);
        total += chk.points;
        max += App.utils.qMaxPoints(q);
        return 'Question ' + (i + 1) + ' : ' +
          (chk.correct ? '✓ juste — ' + chk.points + ' pt(s)' : '✗ pas encore') ;
      });
      const res = document.getElementById('q-preview-result');
      if (res) res.textContent = lines.join(' · ') + (max ? ' — total : ' + total + ' / ' + max + ' points' : '');
    });
  }

  function onFileField(input, baseId) {
    const file = input.files[0];
    if (!file) return;
    const apply = (value) => {
      document.getElementById(baseId).value = value;
      document.getElementById(baseId + '_url').value = /^ressources\//.test(value) ? value : '';
      const preview = document.getElementById(baseId + '_preview');
      if (preview) { preview.querySelector('img').src = resolveSrc(value); preview.hidden = false; }
    };
    if (App.media && typeof App.media.putFile === 'function') {
      App.media.putFile(file).then(apply).catch(() => fallbackFileField(file, apply, input));
      return;
    }
    fallbackFileField(file, apply, input);
  }

  function fallbackFileField(file, apply, input) {
    if (file.size > 800 * 1024) {
      const ko = Math.round(file.size / 1024);
      if (!confirm('Fichier volumineux (' + ko + ' Ko).\nLe stockage local risque de saturer.\nPréférez une URL. Continuer ?')) {
        if (input) input.value = '';
        return;
      }
    }
    const reader = new FileReader();
    reader.onload = () => apply(String(reader.result));
    reader.readAsDataURL(file);
  }

  /* Lit les champs d'un type de contenu dans la page en cours ; keyBase
     distingue les occurrences (une cellule par module, ou par ligne pour
     les contenus d'information). */
  function collectFields(kind, keyBase) {
    const type = App.schema.Types[kind];
    const fields = type.formSchema(type.createEmpty());
    const collected = {};
    fields.forEach((f) => {
      const id = 'f_' + keyBase + '_' + f.name;
      if (f.type === 'richtext') {
        const editor = document.querySelector(
          '[data-rte-module="' + keyBase + '"][data-rte-field="' + f.name + '"] .rte-editor');
        const raw = editor ? editor.innerHTML : '';
        const withRefs = App.utils.htmlWithMediaRefs
          ? App.utils.htmlWithMediaRefs(raw) : raw;
        collected[f.name] = App.utils.sanitizeRich(withRefs);
      } else {
        const el = document.getElementById(id);
        collected[f.name] = el ? el.value : '';
      }
    });
    return collected;
  }

  function collectModuleValue(moduleId) {
    const m = allMods().find((x) => x.id === moduleId);
    if (!m) return null;
    return App.schema.buildPayload(m.kind, collectFields(m.kind, m.id));
  }

  /* Éditeur de valeur GÉNÉRIQUE (utilisé par l'exercice de tri, js/tri.js) :
     mêmes champs et même éditeur enrichi que la modale de module, pour un
     simple contenu (texte, image, son, vidéo, page web, texte enrichi). */
  function openValueEditor(kind, value, title, onSave) {
    const type = App.schema.Types[kind];
    if (!type) return;
    const m = { id: 'val_' + App.utils.uid('v'), kind, label: title || type.label };
    App.modal.open({
      title: m.label,
      html: '<form id="value-editor-form" novalidate onsubmit="return false">' +
        renderModuleFieldset(m, value, m.id) +
        '<div class="form-actions">' +
        '<button type="button" class="btn" data-close>Annuler</button>' +
        '<button type="button" class="btn primary" id="value-editor-save">Enregistrer</button>' +
        '</div></form>'
    });
    const form = document.getElementById('value-editor-form');
    if (form) bindFieldEvents(form);
    const saveBtn = document.getElementById('value-editor-save');
    if (saveBtn) saveBtn.addEventListener('click', () => {
      const built = App.schema.buildPayload(kind, collectFields(kind, m.id));
      if (!type.validate(built)) { alert('Contenu incomplet ou invalide.'); return; }
      App.modal.close();
      onSave(built);
    });
  }
  T.openValueEditor = openValueEditor;

  /* Helpers POUR COMPOSER une modale contenant l'éditeur de contenu
     générique (utilisé par le quizz : contenu + réponse dans LA MÊME
     fenêtre, au lieu de deux modales enchaînées). Mêmes champs que la
     modale de module : texte enrichi, image, son, vidéo, page web. */
  T.valueFieldsetHtml = function (kind, value, idKey, label) {
    const m = { id: idKey, kind, label: label || ((App.schema.Types[kind] || {}).label || kind) };
    return renderModuleFieldset(m, value, idKey);
  };
  T.valueCollect = function (kind, idKey) { return collectFields(kind, idKey); };
  T.valueBind = function (formEl) { bindFieldEvents(formEl); };
  /* v143 : éditeur de questions réutilisé par les fenêtres de pièces du puzzle. */
  T.questionsBlockHtml = function (key, qs, opts) { return questionsBlockHtml(key, qs, opts); };
  T.bindQuestions = function (key) { bindQuestions(key); };
  T.collectQuestions = function (key) { return collectQuestions(key); };

  function onSubmitRow(e) {
    e.preventDefault();
    const mods = allMods().filter((m) => m.role === 'associate');
    const cells = {};
    for (const m of mods) {
      cells[m.id] = collectModuleValue(m.id);
    }
    const fakeRow = { id: editingRowId || 'tmp', cells };
    const errors = App.schema.validateRow(fakeRow, cfg());
    if (errors.length) {
      /* Une ligne incomplète est admissible : le prof complète plus tard.
         La confirm ne demande son accord que si des éléments sont vides. */
      const ok = confirm(
        'Cette ligne est incompl\u00e8te (\u00e9l\u00e9ments laiss\u00e9s \u00e0 remplir) :\n\n' +
        errors.map((x) => '• ' + x.message).join('\n') +
        '\n\nEnregistrer quand m\u00eame ? Vous pourrez compléter ces éléments plus tard.'
      );
      if (!ok) return;
    }
    /* Questions propres à la ligne : lues dans chaque onglet de module
       (liste vide quand la case est décochée → les questions générales
       du module s'appliquent à nouveau). */
    const rowQuestions = {};
    mods.forEach((m) => {
      const onEl = document.getElementById('q-on-row-' + m.id);
      if (onEl && onEl.checked) rowQuestions[m.id] = collectQuestions('row-' + m.id);
    });
    if (editingRowId) {
      App.state.updateRow(editingRowId, cells, rowQuestions);
      selectedRowId = editingRowId;
    } else {
      const newId = App.utils.uid('r');
      const newRow = { id: newId, cells };
      if (Object.keys(rowQuestions).length) newRow.questions = rowQuestions;
      App.state.addRow(newRow);
      selectedRowId = newId;
    }
    hideRowForm();
  }

  function onRowListClick(e) {
    const qb = e.target.closest('[data-rowq-row]');
    if (qb) {
      e.stopPropagation();
      clearTimeout(rowClickTimer);
      startEditRow(qb.dataset.rowqRow, qb.dataset.rowqMod);
      return;
    }
    const copyBtn = e.target.closest('.cell-copy[data-module-id]');
    if (copyBtn) {
      e.stopPropagation();
      const li = copyBtn.closest('li[data-row-id]');
      if (li) openCopyDialog(li.dataset.rowId, copyBtn.dataset.moduleId);
      return;
    }

    const btn = e.target.closest('button[data-row-act]');
    if (btn && !btn.disabled) {
      const li = btn.closest('li[data-row-id]');
      if (li) {
        const id = li.dataset.rowId;
        const act = btn.dataset.rowAct;
        if (act === 'flatten') {
          const key = String(id);
          if (flattenedRowIds.has(key)) flattenedRowIds.delete(key);
          else flattenedRowIds.add(key);
          renderRows();
        } else if (act === 'up') App.state.moveRow(id, -1);
        else if (act === 'down') App.state.moveRow(id, 1);
        else if (act === 'edit') startEditRow(id);
        else if (act === 'del') {
          if (confirm('Supprimer cette ligne ?')) App.state.removeRow(id);
        }
      }
      return;
    }

    const cellBox = e.target.closest('.cell-box[data-module-id], .syn-cell[data-module-id]');
    if (cellBox) {
      const li = cellBox.closest('li[data-row-id]');
      if (li) {
        selectedRowId = li.dataset.rowId;
        showSingleCellForm(li.dataset.rowId, cellBox.dataset.moduleId);
      }
      return;
    }

    const li = e.target.closest('li[data-row-id]');
    if (!li) return;
    const id = li.dataset.rowId;
    /* Différer la sélection : si le rendu était immédiat, le premier clic
       reconstruisait la liste et l'élément disparaissait avant le second
       clic — le double-clic n'arrivait jamais (constat prof : double-clic
       sans effet sur les lignes compactes). */
    clearTimeout(rowClickTimer);
    rowClickTimer = setTimeout(() => {
      selectedRowId = (String(selectedRowId) === String(id)) ? null : id;
      renderRows();
    }, 260);
  }

  /* Minuteur du clic simple sur une ligne (annulé par le double-clic). */
  let rowClickTimer = 0;

  function onRowListDblClick(e) {
    clearTimeout(rowClickTimer);
    if (e.target.closest('button[data-row-act], [data-rowq-row], [data-row-grip]')) return;
    if (e.target.closest('.cell-box[data-module-id], .syn-cell[data-module-id]')) return;
    const li = e.target.closest('li[data-row-id]');
    if (!li) return;
    startEditRow(li.dataset.rowId);
  }

  /* =========================================================
     PANNEAU DONNÉES
     ========================================================= */
  function panelData() {
    return `
    <section class="panel">
      <h2>Données</h2>
      <div class="tools">
        <button type="button" class="btn primary" id="data-portable">📦 Exporter pour la classe (.js)</button>
        <button type="button" class="btn" id="data-export">Sauvegarder (JSON)</button>
        <button type="button" class="btn" id="data-import-btn">📥 Charger une séquence (.js / .json)</button>
        <button type="button" class="btn" id="data-cleanup">🧽 Libérer de l'espace</button>
        <input type="file" id="data-import" accept="application/json,.json,application/javascript,.js" hidden>
        <button type="button" class="btn" id="data-results-btn">📂 Résultats élèves</button>
        <input type="file" id="data-results-input" accept="application/json,.json" multiple hidden>
        <button type="button" class="btn danger" id="data-clear-all">Tout effacer</button>
      </div>
    </section>`;
  }

  /* Jeu de données autonome pour l'export : les références « media: »
     sont réintégrées en « data: » (fichiers réincrustés). */
  function exportData() {
    if (App.media && typeof App.media.inline === 'function') {
      return App.media.inline(App.state.data).then(inlineWallpapers);
    }
    return Promise.resolve(App.state.data);
  }
  /* Papier peint : une image rangée dans le magasin de médias (« media: »)
     est réintégrée en « data: » pour que l'export soit autonome. */
  async function inlineWallpapers(d) {
    if (!d || !App.media || typeof App.media.resolve !== 'function') return d;
    const ws = [];
    const add = (w) => { if (w && typeof w.img === 'string' && w.img.indexOf('media:') === 0) ws.push(w); };
    add(d.config && d.config.wallpaper);
    (Array.isArray(d.tables) ? d.tables : []).forEach((t) => add(t && t.config && t.config.wallpaper));
    add(d.course && d.course.wallpaper);
    for (const w of ws) {
      try {
        const url = App.media.resolve(w.img);
        if (!url) continue;
        const blob = await (await fetch(url)).blob();
        w.img = await new Promise((ok) => {
          const fr = new FileReader();
          fr.onload = () => ok(String(fr.result));
          fr.onerror = () => ok(w.img);
          fr.readAsDataURL(blob);
        });
      } catch (err) { /* image laissée en référence */ }
    }
    return d;
  }


  /* =========================================================
     EXPORT : « tout intégrer » (autonome) OU « allégé » (médias dans le dossier ressources/)
     ========================================================= */
  const RES_DIR = 'ressources/';
  const RE_B64 = /data:[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+\/=]+/g;
  const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
    'image/svg+xml': 'svg', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
    'audio/mp4': 'm4a', 'audio/webm': 'weba', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/ogg': 'ogv' };

  function walkStr(node, fn) {
    if (Array.isArray(node)) {
      node.forEach((v, i) => { if (typeof v === 'string') node[i] = fn(v); else if (v && typeof v === 'object') walkStr(v, fn); });
    } else if (node && typeof node === 'object') {
      Object.keys(node).forEach((k) => { const v = node[k]; if (typeof v === 'string') node[k] = fn(v); else if (v && typeof v === 'object') walkStr(v, fn); });
    }
  }
  function readMediaRecords(keys) {
    return new Promise((resolve) => {
      const out = new Map();
      if (!keys.length || typeof indexedDB === 'undefined') return resolve(out);
      let rq;
      try { rq = indexedDB.open('assoc3-media', 1); } catch (e) { return resolve(out); }
      rq.onerror = () => resolve(out);
      rq.onsuccess = () => {
        const db = rq.result;
        let left = keys.length;
        const one = () => { if (--left === 0) { try { db.close(); } catch (e) {} resolve(out); } };
        let store;
        try { store = db.transaction('medias', 'readonly').objectStore('medias'); } catch (e) { return resolve(out); }
        keys.forEach((k) => {
          const g = store.get(k);
          g.onsuccess = () => { if (g.result && g.result.blob) out.set(k, g.result); one(); };
          g.onerror = one;
        });
      };
    });
  }
  function fileSlug(name) {
    return String(name || 'fichier').replace(/\.[^.]+$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'fichier';
  }
  function extOf(name, type) {
    const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(name || ''));
    return m ? m[1].toLowerCase() : (MIME_EXT[type] || 'bin');
  }

  /* Copie du jeu de données où chaque fichier rangé (« media: ») ou intégré (« data: » base64)
     devient un chemin « ressources/nom.ext » ; renvoie aussi la liste des fichiers à fournir. */
  async function exportLight() {
    const data = JSON.parse(JSON.stringify(App.state.data));
    const keys = new Set();
    const datas = new Set();
    walkStr(data, (s) => {
      if (s.indexOf('media:') !== -1) { const re = /media:([A-Za-z0-9_-]+)/g; let m; while ((m = re.exec(s)) !== null) keys.add(m[1]); }
      if (s.indexOf('data:') !== -1) { RE_B64.lastIndex = 0; let m; while ((m = RE_B64.exec(s)) !== null) datas.add(m[0]); }
      return s;
    });
    const recs = await readMediaRecords(Array.from(keys));
    const files = [];
    const tokens = [];
    const used = new Set();
    const baseDir = (App.resources && App.resources.base) ? App.resources.base() : RES_DIR;
    const uniq = (slug, ext) => {
      let p = baseDir + slug + '.' + ext, n = 2;
      while (used.has(p)) p = baseDir + slug + '-' + (n++) + '.' + ext;
      used.add(p);
      return p;
    };
    keys.forEach((k) => {
      const r = recs.get(k);
      if (!r) return;
      const p = uniq(fileSlug(r.name), extOf(r.name, r.type));
      files.push({ path: p, blob: r.blob });
      tokens.push(['media:' + k, p]);
    });
    let n = 0;
    for (const du of datas) {
      try {
        const blob = await (await fetch(du)).blob();
        const p = uniq('integre-' + (++n), MIME_EXT[blob.type] || 'bin');
        files.push({ path: p, blob });
        tokens.push([du, p]);
      } catch (e) { /* laissé tel quel */ }
    }
    tokens.sort((a, b) => b[0].length - a[0].length);
    walkStr(data, (s) => {
      let out = s;
      tokens.forEach(([tok, p]) => { if (out.indexOf(tok) !== -1) out = out.split(tok).join(p); });
      return out;
    });
    return { data, files };
  }

  /* Archive .zip (sans compression) : le dossier « ressources » se décompresse tel quel. */
  const CRC_T = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  async function buildZip(files) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer());
      const name = enc.encode(f.path);
      const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    let csize = 0;
    central.forEach((c) => { csize += c.length; });
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
  }

  /* Fenêtre de choix du mode d'export → 'full' | 'light' | null (annulé). */
  function askExportMode(title) {
    return new Promise((resolve) => {
      let chosen = null;
      App.modal.open({
        title: title || 'Mode d\u2019export',
        onClose: () => resolve(chosen),
        html:
          '<p>Que faire des images, sons et vidéos de la séquence ?</p>' +
          '<div style="display:grid;gap:.6rem">' +
          '<button type="button" class="btn primary" data-exp="full" style="text-align:left;white-space:normal;padding:.7rem .9rem">' +
            '<strong>Tout intégrer (fichier autonome)</strong><br><small>Un seul fichier, qui fonctionne partout. ' +
            'Il peut devenir très lourd si la séquence contient beaucoup de médias.</small></button>' +
          '<button type="button" class="btn" data-exp="light" style="text-align:left;white-space:normal;padding:.7rem .9rem">' +
            '<strong>Export allégé (dossier « ressources »)</strong><br><small>Fichier léger. Les médias sont fournis à part dans une archive ' +
            '« ressources.zip » à décompresser à côté de index.html (les fichiers déjà référencés par un chemin ressources/… restent à leur place).</small></button>' +
          '</div>'
      });
      const root = App.modal.root;
      root.querySelectorAll('[data-exp]').forEach((b) => {
        b.addEventListener('click', () => { chosen = b.dataset.exp; App.modal.close(); });
      });
    });
  }

  async function downloadResources(files) {
    if (!files.length) return false;
    const zip = await buildZip(files);
    await new Promise((r) => setTimeout(r, 500));
    App.utils.download('ressources.zip', zip, 'application/zip');
    return true;
  }

  /* Nom de fichier sûr : sans accents ni espaces, sans extension. */
  function seqFileSlug(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\.js$/i, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
  }

  async function onExportPortable() {
    const mode = await askExportMode('Publier pour la classe');
    if (!mode) return;
    let suggestion = 'data';
    try { suggestion = seqFileSlug(App.state.course().name) || 'data'; } catch (err) {}
    const ans = window.prompt(
      'Nom du fichier de la séquence (sans « .js »).\n\n' +
      '• « data » : chargé automatiquement à l\u2019ouverture de l\u2019application.\n' +
      '• Autre nom : à placer dans le dossier « sequences », puis lien index.html?seq=nom.\n\n' +
      'Pour un fichier « data.js », saisissez : data', suggestion === 'data' ? 'data' : suggestion);
    if (ans === null) return;
    const name = seqFileSlug(ans) || 'data';
    const light = (mode === 'light') ? await exportLight() : null;
    const data = light ? light.data : await exportData();
    const content =
      '/* Séquence « ' + name + ' » — générée le ' + new Date().toLocaleString('fr-FR') + ' */\n' +
      'window.ASSOC3_SEED = ' + JSON.stringify(data, null, 2) + ';\n';
    App.utils.download(name + '.js', content, 'application/javascript');
    if (light) {
      const zipped = await downloadResources(light.files);
      alert(zipped
        ? 'Export allégé : ' + light.files.length + ' fichier(s) média dans « ressources.zip ».\n\nDécompressez l\u2019archive : le dossier « ressources » doit se trouver à côté de index.html (et du fichier ' + name + '.js).'
        : 'Export allégé : aucun média à fournir à part (les chemins ressources/… déjà présents restent à utiliser tels quels).');
    }
    if (name === 'data') {
      alert('Fichier "data.js" généré. Placez-le à côté de index.html : il s\u2019ouvrira automatiquement.');
    } else {
      alert('Fichier "' + name + '.js" généré.\n\n' +
        '1. Placez-le dans le dossier « sequences » (à créer à côté de index.html).\n' +
        '2. Donnez aux élèves le lien : index.html?seq=' + name + '\n\n' +
        'Pour en faire la séquence par défaut, renommez-le « data.js » et placez-le à côté de index.html.');
    }
  }

  async function onExport() {
    const mode = await askExportMode('Sauvegarder ma séquence');
    if (!mode) return;
    const light = (mode === 'light') ? await exportLight() : null;
    const data = light ? light.data : await exportData();
    App.utils.download('associations.json', JSON.stringify(data, null, 2), 'application/json');
    if (light) {
      const zipped = await downloadResources(light.files);
      alert(zipped
        ? 'Sauvegarde allégée : les ' + light.files.length + ' fichier(s) média sont dans « ressources.zip » — gardez-le avec le JSON.'
        : 'Sauvegarde allégée : aucun média à fournir à part.');
    }
  }

  async function onImport(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      let text = await file.text();
      /* Un « data.js » exporté pour la classe est aussi accepté : on en
         extrait l'objet ASSOC3_SEED (pratique pour restaurer une sauvegarde). */
      const mSeed = text.match(/window\.ASSOC3_SEED\s*=\s*([\s\S]*?);\s*$/);
      if (mSeed) text = mSeed[1];
      const data = JSON.parse(text);
      const isV2 = data && data.config && Array.isArray(data.rows);
      const isV1 = data && Array.isArray(data.triplets);
      if (!isV2 && !isV1) { alert('Format non reconnu.'); return; }
      if (isV1) {
        if (!confirm('Format ancien détecté. Remplacer toutes les données par cet import ?')) return;
        App.state.replaceAll(data);
        alert('✓ ' + data.triplets.length + ' ligne(s) importée(s) (migration).');
        return;
      }
      const nTables = (Array.isArray(data.tables) && data.tables.length) ? data.tables.length : 1;
      const replace = window.confirm(
        'Import de « ' + (file.name || 'fichier') + ' » — ' + nTables + ' tableau(x).\n\n' +
        'OK — Remplacer TOUTES les données actuelles par ce fichier.\n\n' +
        'Annuler — Conserver les données actuelles et AJOUTER ce contenu ' +
        'à la fin de l’enchaînement, comme nouveau(x) tableau(x).');
      if (replace) {
        App.state.replaceAll(data);
        alert('✓ Données remplacées (' + data.rows.length + ' ligne(s) dans le tableau affiché).');
      } else {
        const added = App.state.importTables(data);
        if (!added) { alert('Rien à ajouter (tableau non reconnu).'); return; }
        alert('✓ ' + added + ' tableau(x) ajouté(s) à la fin de l’enchaînement.\n\n' +
              'La transition vers ce tableau est vide : ouvrez ⛓ dans la barre ' +
              '« Enchaînement » pour la créer si besoin.');
      }
    } catch (err) {
      alert('Erreur : ' + err.message);
    }
  }

  /* Rangement profond des données + rapport sur l'espace occupé. */
  async function onCleanup() {
    const raw = () => { try { return localStorage.getItem(App.storage.KEY) || ''; } catch (e) { return ''; } };
    const ko = (s) => Math.max(1, Math.round(s.length / 1024));
    const before = raw();
    let n = 0;
    try { n = (App.media && typeof App.media.compact === 'function') ? await App.media.compact(App.state.data) : 0; } catch (err) {}
    App.state.persist();
    const after = raw();
    alert(n
      ? '✓ ' + n + ' fichier(s) intégrés aux textes rangés dans le magasin de médias.\n\n' +
        'Taille des données locales : ' + ko(before) + ' Ko → ' + ko(after) + ' Ko (limite du navigateur ≈ 5 000 Ko).'
      : 'Rien à ranger. Taille des données locales : ' + ko(after) + ' Ko (limite ≈ 5 000 Ko).\n\n' +
        'Si la taille reste élevée, allégez les gros fichiers (vidéos surtout) : préférez des liens web aux fichiers importés.');
  }

  function onClearAll() {
    const typed = window.prompt(
      'Supprimer TOUTES les données (séquence, médias rangés dans le navigateur) ? Action irréversible.\n\n' +
      'Conseil : faites d\u2019abord « Fichier ▸ Sauvegarder ma séquence ».\n\nPour confirmer, tapez EFFACER :');
    if (typed === null || String(typed).trim().toUpperCase() !== 'EFFACER') return;
    /* « Tout effacer » = préparer un NOUVEAU PARCOURS : aucune activité n'est
       créée (blank:true) — l'espace prof n'affiche que les réglages généraux
       et l'enchaînement, la maquette reste vide jusqu'au choix de l'activité
       (panneau de la maquette). La présentation repart d'une page blanche
       (configuration par défaut), pas de l'exercice effacé. */
    if (App.media && typeof App.media.clear === 'function') {
      App.media.clear();
    }
    App.state.replaceAll({
      version: 2, updated: Date.now(),
      config: App.schema.defaultConfig(), rows: [],
      tables: [], transitions: [], tableIndex: 0, blank: true
    });
  }

  async function onResultsLoad(e) {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const parsed = await Promise.all(files.map(async (file) => {
      try {
        const data = JSON.parse(await file.text());
        return (data && data.type === 'assoc3-result' && Array.isArray(data.answers)) ? data : null;
      } catch (err) {
        console.warn('Fichier ignoré :', file.name);
        return null;
      }
    }));
    showResultsModal(parsed.filter(Boolean));
  }

  function showResultsModal(results) {
    if (!results.length) { alert('Aucun résultat valide.'); return; }
    const rows = App.state.rows();
    const byId = {};
    rows.forEach((r) => { byId[String(r.id)] = r; });
    const mods = assocMods();

    /* Cohérence statut / marques : chaque ligne de réponse est confrontée à
       la ligne de référence qu'elle reproduit le mieux (même barème que le
       score élève : égalité = 0 point). Une ligne correcte mais assemblée à
       un autre endroit du plateau s'affiche donc entièrement ✓ au lieu de
       contredire son statut. */
    function bestRefOf(cells, refIds, rmods) {
      let best = null; let bestC = 0; let tie = false;
      refIds.forEach((rid) => {
        let c = 0;
        rmods.forEach((m) => { if (String(cells[m.id]) === rid) c++; });
        if (c > bestC) { best = rid; bestC = c; tie = false; }
        else if (c === bestC && c > 0) tie = true;
      });
      return { refId: tie ? null : best, good: tie ? 0 : bestC };
    }
    function answerLine(a, refIds, rmods, cellContent) {
      const cells = a.cells || {};
      const total = rmods.length;
      const m0 = bestRefOf(cells, refIds, rmods);
      const ok = total > 0 && m0.good === total;
      const rowCls = ok ? 'row-ok' : (m0.good > 0 ? 'row-partial' : 'row-ko');
      const cellRows = rmods.map((m) => {
        const rowId = cells[m.id];
        if (rowId == null) return '<td><span class="mini-missing">—</span></td>';
        const mark = (m0.refId != null && String(rowId) === m0.refId)
          ? '<span class="cell-mark ok">✓</span>' : '<span class="cell-mark ko">✗</span>';
        return '<td>' + cellContent(m, rowId) + mark + '</td>';
      }).join('');
      const first = ok ? '✓' : (m0.good > 0 ? m0.good + '/' + total : '✗');
      const tip = ok ? 'Ligne entièrement correcte'
        : (m0.good > 0 ? m0.good + ' étiquette(s) bien associée(s) sur ' + total
                       : 'Aucune étiquette bien associée');
      return '<tr class="' + rowCls + '" title="' + tip + '">' +
        '<td>' + first + '</td>' + cellRows + '</tr>';
    }

    /* Enchaînement de tableaux : détail par tableau (titre, score, cases).
       Pour le tableau courant de l'atelier, le contenu des cases est résolu ;
       pour les autres, le nom court de la ligne (figé à la sauvegarde de l'élève). */
    function tableBlocks(r) {
      return '<div class="result-tables">' + r.tables.map((tb) => {
        /* Tableau de TRI de la séquence : élément / bac attendu / bac de
           l'élève (1 point par élément bien placé). */
        if (tb.type === 'tri') {
          const triRows = (tb.triAnswers || []).map((a) =>
            '<tr class="' + (a.ok ? 'row-ok' : (a.counted ? 'row-ko' : '')) + '">' +
            '<td>' + esc(a.label || '—') + '</td>' +
            '<td>' + esc(a.expected || '—') + '</td>' +
            '<td>' + esc(a.chosen || '—') + '</td>' +
            '<td>' + (a.counted ? (a.ok ? '✓' : '✗') : '—') + '</td></tr>').join('');
          return '<div class="result-table-block">' +
            '<div class="result-head"><strong>' + esc(tb.title || ('Tableau ' + ((tb.index || 0) + 1))) + '</strong>' +
            '<span class="result-score">Score : ' + ((tb.score && tb.score.total != null) ? tb.score.total : '—') + ' / ' +
            ((tb.score && tb.score.max != null) ? tb.score.max : '—') + '</span></div>' +
            '<p class="hint">Exercice de tri — 1 point par élément bien placé</p>' +
            '<table class="result-table"><thead><tr><th>Élément</th><th>Bac attendu</th>' +
            '<th>Bac de l\'élève</th><th></th></tr></thead><tbody>' +
            (triRows || '<tr><td colspan="4">—</td></tr>') +
            '</tbody></table></div>';
        }
        /* Tableau QUIZZ de la séquence : question / réponse de l'élève /
           réponse attendue (1 point par question juste). */
        if (tb.type === 'quizz') {
          const qzRows = (tb.quizzAnswers || []).map((a) =>
            '<tr class="' + (a.ok === true ? 'row-ok' : (a.scored && a.ok === false ? 'row-ko' : '')) + '">' +
            '<td>' + esc(a.label || '—') + (a.pts ? ' (' + a.pts + ' pt' + (a.pts > 1 ? 's' : '') + ')' : '') + '</td>' +
            '<td>' + esc(a.given || '—') + '</td>' +
            '<td>' + esc(a.expected || '—') + '</td>' +
            '<td>' + (a.scored ? (a.ok === true ? '✓' : (a.ok === false ? '✗' : '—')) : '—') + '</td></tr>').join('');
          return '<div class="result-table-block">' +
            '<div class="result-head"><strong>' + esc(tb.title || ('Tableau ' + ((tb.index || 0) + 1))) + '</strong>' +
            '<span class="result-score">Score : ' + ((tb.score && tb.score.total != null) ? tb.score.total : '—') + ' / ' +
            ((tb.score && tb.score.max != null) ? tb.score.max : '—') + '</span></div>' +
            '<p class="hint">Quizz — points par question (fixés par le prof — QCM exact, ou mots attendus tous présents)</p>' +
            '<table class="result-table"><thead><tr><th>Question</th><th>Réponse de l\'élève</th>' +
            '<th>Réponse attendue</th><th></th></tr></thead><tbody>' +
            (qzRows || '<tr><td colspan="4">—</td></tr>') +
            '</tbody></table></div>';
        }
        /* Tableau PUZZLE de la séquence : pièces bien placées + bonus. */
        if (tb.type === 'puzzle' || tb.type === 'memory') {
          const pzRows = (tb.puzzleAnswers || tb.memoryAnswers || []).map((a) =>
            '<tr class="' + (a.ok === true ? 'row-ok' : (a.scored && a.ok === false ? 'row-ko' : '')) + '">' +
            '<td>' + esc(a.label || '—') + '</td>' +
            '<td>' + esc(a.given || '—') + '</td>' +
            '<td>' + esc(a.expected || '—') + '</td>' +
            '<td>' + esc(a.pts || '0') + ' pt</td></tr>').join('');
          return '<div class="result-table-block">' +
            '<div class="result-head"><strong>' + esc(tb.title || ('Tableau ' + ((tb.index || 0) + 1))) + '</strong>' +
            '<span class="result-score">Score : ' + ((tb.score && tb.score.total != null) ? tb.score.total : '—') + ' / ' +
            ((tb.score && tb.score.max != null) ? tb.score.max : '—') + '</span></div>' +
            '<p class="hint">' + (tb.type === 'memory' ? 'Memory — points par paire trouvée, pénalité par erreur et bonus de temps (barème du prof)' : 'Puzzle — points par pièce bien placée + bonus si assemblé à temps (barème du prof)') + '</p>' +
            '<table class="result-table"><thead><tr><th>Détail</th><th>Résultat de l\'élève</th>' +
            '<th>Attendu</th><th>Points</th></tr></thead><tbody>' +
            (pzRows || '<tr><td colspan="4">—</td></tr>') +
            '</tbody></table></div>';
        }
        const tmods = tb.modules || [];
        const rowName = {};
        (tb.rows || []).forEach((rw) => { rowName[String(rw.id)] = rw.name || rw.id; });
        const isCurrent = App.state.tableIndex && tb.index === App.state.tableIndex();
        /* Réponses partielles visibles : ligne orange, compteur, ✓/✗ par
           case — marques recalculées face à la référence la mieux reproduite. */
        const refIds = (tb.rows || []).map((rw) => String(rw.id));
        const cellContent = (m, rowId) => {
          if (isCurrent) {
            const row = byId[String(rowId)];
            if (row) {
              const v = row.cells[m.id];
              const ty = App.schema.Types[m.kind];
              const s = v == null ? '' : ((ty && ty.summary(v)) || '');
              if (s) return esc(String(s).slice(0, 60));
            }
          }
          return esc(String(rowName[String(rowId)] || '?'));
        };
        const detail = (tb.answers || []).map((a) =>
          answerLine(a, refIds, tmods, cellContent)).join('');
        const qp = (tb.questionAnswers || []).reduce((s, q) => s + (q.points || 0), 0);
        const qm = (tb.questionAnswers || []).reduce((s, q) => s + (q.maxPoints || 0), 0);
        return '<div class="result-table-block">' +
          '<div class="result-head"><strong>' + esc(tb.title || ('Tableau ' + ((tb.index || 0) + 1))) + '</strong>' +
          '<span class="result-score">Score : ' + ((tb.score && tb.score.total != null) ? tb.score.total : '—') + ' / ' +
          ((tb.score && tb.score.max != null) ? tb.score.max : '—') + '</span></div>' +
          '<table class="result-table"><thead><tr><th></th>' +
          tmods.map((m) => '<th>' + esc(m.label || m.id) + '</th>').join('') +
          '</tr></thead><tbody>' + detail + '</tbody></table>' +
          (qm ? '<p class="hint">Questions : ' + qp + ' / ' + qm + '</p>' : '') +
          '</div>';
      }).join('') + '</div>';
    }

    /* Deux types d'exercices coexistent dans les fichiers de résultats :
       les réponses du TRI (docType: 'tri') ont leur propre tableau
       (élément / bac attendu / bac de l'élève), les associations gardent
       l'affichage historique. */
    /* Les fichiers de sÉQUENCE consolidée (associations + tri) montrent le
       tri DANS le détail par tableau (tableBlocks) : la carte dédiée au tri
       ne sert que pour les fichiers du SEUL atelier de tri (sans tables). */
    const isPureTri = (r) => r && r.docType === 'tri' && r.tri &&
      !(Array.isArray(r.tables) && r.tables.length);
    const triResults = results.filter(isPureTri);
    const assocResults = results.filter((r) => !r || !isPureTri(r));
    function triCard(r) {
      const t = r.tri || {};
      const date = esc((r.student && (r.student.name || r.student.date)) || '—');
      const score = (r.score && r.score.total != null) ? r.score.total : '—';
      const max = (r.score && r.score.max != null) ? r.score.max : '—';
      const rowsHtml = (t.answers || []).map((a) =>
        '<tr class="' + (a.ok ? 'row-ok' : (a.counted ? 'row-ko' : '')) + '">' +
        '<td>' + esc(a.label || '—') + '</td>' +
        '<td>' + esc(a.expected || '—') + '</td>' +
        '<td>' + esc(a.chosen || '—') + '</td>' +
        '<td>' + (a.counted ? (a.ok ? '✓' : '✗') : '—') + '</td>' +
        '</tr>').join('');
      return '<div class="result-card">' +
        '<div class="result-head"><strong>' + date + '</strong>' +
        '<span class="result-score">Score : ' + score + ' / ' + max + '</span></div>' +
        '<p class="hint">Exercice de tri' + (t.title ? ' — ' + esc(String(t.title)) : '') + '</p>' +
        '<table class="result-table"><thead><tr><th>Élément</th><th>Bac attendu</th>' +
        '<th>Bac de l\u2019élève</th><th></th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="4">—</td></tr>') +
        '</tbody></table></div>';
    }

    const html = triResults.map(triCard).join('') + assocResults.map((r) => {
      const date = esc((r.student && (r.student.name || r.student.date)) || '—');
      const score = (r.score && r.score.total != null) ? r.score.total : '—';
      const max = (r.score && r.score.max != null) ? r.score.max : '—';
      const refIds = rows.map((rw) => String(rw.id));
      const cellContent = (m, rowId) => {
        const row = byId[String(rowId)];
        if (!row) return '';
        const v = row.cells[m.id];
        const s = v == null ? '' : (App.schema.Types[m.kind].summary(v) || '');
        return esc(String(s).slice(0, 60));
      };
      const detail = r.answers.map((a) =>
        answerLine(a, refIds, mods, cellContent)).join('');
      return '<div class="result-card">' +
        '<div class="result-head"><strong>' + date + '</strong>' +
        '<span class="result-score">Score : ' + score + ' / ' + max + '</span></div>' +
        (Array.isArray(r.tables) && r.tables.length
          ? tableBlocks(r)
          : '<table class="result-table"><thead><tr><th></th>' +
            mods.map((m) => '<th>' + esc(m.label || m.id) + '</th>').join('') +
            '</tr></thead><tbody>' + detail + '</tbody></table>') +
        '</div>';
    }).join('');

    App.modal.open({
      title: 'Résultats élèves (' + results.length + ')',
      html: '<div class="results-list">' + html + '</div>'
    });
  }

  /* =========================================================
     ÉVÉNEMENTS GLOBAUX
     ========================================================= */
  function bind() {
    $('#cfg-imgmodal').addEventListener('change', saveConfig);
    $('#row-add').addEventListener('click', startAddRow);
    $('#rows-toggle-flatten').addEventListener('click', onToggleFlattenAll);
    $('#rows-shuffle').addEventListener('click', onShuffleRows);
    bindRowDnd($('#row-list'));
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rows-view]');
      if (!b || rowsView === b.dataset.rowsView) return;
      rowsView = b.dataset.rowsView;
      try { localStorage.setItem('assoc3-rows-view', rowsView); } catch (err) {}
      selectedRowId = null;
      renderRows();
    });
    $('#row-list').addEventListener('click', onRowListClick);
    $('#row-list').addEventListener('dblclick', onRowListDblClick);

    document.getElementById('data-portable').addEventListener('click', onExportPortable);
    document.getElementById('data-export').addEventListener('click', onExport);
    document.getElementById('data-import-btn').addEventListener('click', () => document.getElementById('data-import').click());
    document.getElementById('data-import').addEventListener('change', onImport);
    document.getElementById('data-results-btn').addEventListener('click', () => document.getElementById('data-results-input').click());
    document.getElementById('data-results-input').addEventListener('change', onResultsLoad);
    document.getElementById('data-clear-all').addEventListener('click', onClearAll);
    { const el = document.getElementById('data-cleanup');
      if (el) el.addEventListener('click', onCleanup); }
  }

  function renderAll() {
    /* Parcours vierge : on ne garde visibles que la maquette (panneau de
       choix d'activité) et l'enchaînement — les ateliers « Options de
       l'exercice » et lignes n'ont pas de sens sans tableau. */
    try { if (root) root.classList.toggle('teacher-blank', !!(App.state.isBlank && App.state.isBlank())); } catch (e) {}
    try { syncConfigForm(); } catch (e) { console.error('[teacher.syncConfigForm]', e); }
    try { renderRows(); } catch (e) { console.error('[teacher.renderRows]', e); }
  }
})();