/* js/student.js */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.student = 142;
  const App = window.App;
  const S = (App.student = {});
  const esc = App.utils.escapeHtml;

  // Types d'items qui n'ont pas besoin d'être « ouverts » pour valider un verrou
  const NO_OPEN_KINDS = new Set(['text']);
  const DRAG_THRESHOLD = 10;

  let root = null;
  let board = null;
  let drag = null;
  let viewed = {};        // { [moduleId]: Set(keys) }
  let moduleState = {};   // { [moduleId]: { locked, deps, pw } }
  let pwOk = {};          // { [moduleId]: true } — mot de passe déjà saisi (session)
  /* Réponses de l'élève aux questions des fenêtres de visualisation :
     { [moduleId]: { [indexQuestion]: réponse } } — session en cours.
     Révisables : la modale se rouvre pré-remplie (l'élève ne voit pas
     immédiatement le résultat, il apparaîtra dans le fichier de score). */
  let questionAnswers = {};
  /* Réponses aux questions des étapes de transition : gardées d'un tableau
     à l'autre (questionAnswers est remis à zéro à chaque tableau). */
  let stepAnswers = {};
  let stepGames = {};       // scores des jeux joués dans les transitions
  /* Scores figés des tableaux déjà terminés (enchaînement) : quand l'élève
     passe au tableau suivant, on garde titre, score et détail des réponses
     — le score global CUMULE les tableaux et le fichier de résultats
     montre tous les exercices. */
  let tableResults = [];
  /* Chrono & bonus de temps (v134) : le chrono démarre à CHAQUE ARRIVÉE
     sur un tableau (changement, Recommencer, retour en mode élève) et
     gèle à la fin du tableau ; les bonus du prof sont attribués selon
     le temps réalisé. */
  let tableStartTs = null, tableDoneTs = null, chronoIdx = -1, chronoTimer = null;
  // Bacs dont la taille des vignettes est déjà figée (voir freezePoolColumns)
  const frozenPools = {};
  /* Lignes complètes au rendu précédent : pour ne fêter que les lignes qui
     VIENNENT d'être complétées (pas un simple re-rendu, ni le chargement). */
  let completedPrev = null;
  let expandedModuleId = null;
  let lastSeenIdx = null;   // détection du retour en arrière (Recommencer)
  /* Boutons permanents « Tableau précédent / suivant » (ligne de la
     consigne) : apparaissent dès la fin du premier tableau puis restent
     en place ; navPulse = pulsation d'appel du bouton « suivant ». */
  let navShown = false;
  let navPulse = false;
  let keepResultsBack = false;   // retour volontaire : on CONSERVE les scores
  let hoverEl = null;
  let moveFrame = 0;
  let lastMove = null;

  const $ = (sel) => root.querySelector(sel);
  const cfg = () => App.state.config();
  const assocMods = () => cfg().modules.filter((m) => m.role === 'associate');
  /* v139 : ordre des bacs des RÉSERVES dissocié de l'ordre des colonnes du
     plateau (cfg.layout.poolOrder = liste d'ids de modules). Ids absents de
     la liste ou inconnus : ajoutés à la fin dans l'ordre naturel. */
  const poolOrderedMods = () => {
    const mods = assocMods();
    const po = (cfg().layout && Array.isArray(cfg().layout.poolOrder))
      ? cfg().layout.poolOrder.map(String) : [];
    const out = [];
    po.forEach((id) => {
      const m = mods.find((x) => String(x.id) === id);
      if (m) out.push(m);
    });
    mods.forEach((m) => { if (out.indexOf(m) === -1) out.push(m); });
    return out;
  };
  const infoMods = () => cfg().modules.filter((m) => m.role === 'informative');
  const modLabel = (m) => m.label || m.id;
  const cssId = (id) => CSS.escape(String(id));
  // Largeurs manuelles indépendantes : plateau (span) et réserves (poolSpan)
  const colsTpl = (mods, wKey) => mods.map((m) =>
    'minmax(0,' + (Math.max(0.5, Number(m[wKey]) || 1)) + 'fr)').join(' ');
  /* v146 : marge INDIVIDUELLE d'un module (en % de sa case, par côté) :
     poolL/poolR (réserves), boardL/boardR (plateau). */
  const insetCss = (m, kind) => {
    const k = kind === 'pool' ? ['poolL', 'poolR'] : ['boardL', 'boardR'];
    const l = Number(m[k[0]]), r = Number(m[k[1]]);
    return ((l > 0) ? 'margin-left:' + Math.min(75, l) + '%' : '') +
      ((l > 0 && r > 0) ? ';' : '') +
      ((r > 0) ? 'margin-right:' + Math.min(75, r) + '%' : '');
  };

  // Modules par ligne : 0 = tous sur une ligne (largeurs réglables), sinon 1 à 4
  const gridN = (v) => { v = Math.floor(Number(v)); return v >= 1 && v <= 4 ? v : 0; };

  /** Plan de grille : nombre de colonnes, modèle CSS et nombre de lignes occupées par module.
   *  Avec spanMode (plateau) : si la grille tient de toute façon sur une ligne,
   *  on revient aux largeurs manuelles (span) pour rester cohérent avec l'aperçu prof. */
  function gridPlan(mods, perLine, wKey) {
    const n = gridN(perLine);
    if (!n) return { cols: mods.length || 1, tpl: colsTpl(mods, wKey), lines: 1 };
    const cols = Math.max(1, Math.min(n, mods.length));
    if (wKey && cols >= mods.length) {
      return { cols: mods.length || 1, tpl: colsTpl(mods, wKey), lines: 1 };
    }
    return { cols, tpl: 'repeat(' + cols + ',minmax(0,1fr))', lines: Math.max(1, Math.ceil(mods.length / cols)) };
  }

  // Découpe une liste en lignes de n éléments (mode grille « N par ligne »).
  // Chaque ligne garde les largeurs réglées (span / poolSpan) au lieu de
  // colonnes uniformes.
  const chunk = (arr, n) => {
    const out = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  };
  const groupTpl = (group, wKey) => group.map((m) =>
    'minmax(0,' + (Math.max(0.5, Number(m[wKey]) || 1)) + 'fr)').join(' ');

  /* =========================================================
     MONTAGE
     ========================================================= */
  S.mount = function (container) {
    root = container;
    root.innerHTML = `
    <div class="student view-student-layout">
      <div class="student-toolbar">
        <div class="instructions" id="s-instructions"></div>
        <div class="s-nav" id="s-nav" hidden>
          <button type="button" class="btn s-nav-btn" id="s-nav-prev" disabled>◀ Tableau précédent</button>
          <button type="button" class="btn s-nav-btn" id="s-nav-next" disabled>Tableau suivant ▶</button>
        </div>
        <div class="tools">
          <span id="s-table-pos" class="s-table-pos" hidden></span>
          <span id="s-chrono" class="s-chrono" hidden></span>
          <button type="button" class="btn" id="s-save" disabled>Enregistrer mes réponses</button>
          <button type="button" class="btn" id="s-reset">Recommencer</button>
        </div>
      </div>
      <div class="student-body">
        <aside class="info-sidebar" id="s-info-left" hidden></aside>
        <div class="student-center">
          <div id="s-pools-zone"></div>
          <div class="student-main-row">
            <div class="board" id="board"></div>
          </div>
        </div>
        <aside class="info-sidebar" id="s-info-right" hidden></aside>
      </div>
      <p class="empty-state" id="s-empty" hidden>
        Aucune donnée pour le moment. Passez dans l'<strong>espace prof</strong>
        pour créer des associations.
      </p>
      <p class="empty-state" id="s-blank" hidden>
        🕐 Ce parcours n'est pas encore prêt : l'enseignant prépare une
        nouvelle activité. Revenez un peu plus tard.
      </p>
    </div>`;
    bind();
    S.reset();
    App.state.onChange(() => S.reset());
    /* Retour en mode élève (bouton « Espace élève », ▶ Tester) : la
       modale de consignes se représente si c'est une nouvelle arrivée
       ou si le prof vient de modifier le contenu. */
    if (typeof MutationObserver === 'function') {
      new MutationObserver(() => {
        if (document.body.classList.contains('student-mode')) { maybeIntro(); restartChrono(); }
        else unlockActivity();          // on quitte la vue élève : rien ne doit rester gelé ni bloqué
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    /* La vue élève peut être re-rendue pendant qu'elle est cachée (le prof
       modifie la maquette) : on retente le figage des vignettes dès que la
       vue redevient visible (bascule student-mode sur <body>). On relance
       AUSSI les ajustements des étiquettes : quand la vue est cachée, les
       mesures valent 0 — l'ajustement est sauté APRÈS avoir remis les tailles
       à zéro, ce qui laissait le texte en pleine taille avec des mots mal
       coupés au retour dans la vue élève. */
    if (typeof MutationObserver !== 'undefined') {
      let refitTimer = 0;
      new MutationObserver(() => {
        tryFreezePending();   /* fige d'abord les grilles (les largeurs de référence) */
        clearTimeout(refitTimer);
        refitTimer = setTimeout(() => { balancePools(); fitRichSlots(); fitTextLabels(); }, 60);
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    /* Chrono élève (v134) : rafraîchi régulièrement tant que des bonus
       de temps sont définis pour le tableau courant. */
    startChronoTicker();
  };

  function bind() {
    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('dragstart', (e) => {
      const itemEl = e.target.closest('.item');
      if (itemEl) e.preventDefault();
});
    root.addEventListener('click', onModuleExpandClick);
    $('#s-reset').addEventListener('click', () => {
      stepAnswers = {};                    // tout recommencer : transitions aussi
      stepGames = {};                      // scores des jeux : idem
      introKey = null;                     // les consignes se représenteront
      restartChrono();                     // le chrono repart de zéro (v134)
      if (App.state.tableIndex && App.state.tableIndex() > 0) App.state.switchTable(0);
      else { S.reset(); maybeIntro(true); }
    });
    $('#s-save').addEventListener('click', onSave);
    /* Navigation permanente entre tableaux (remplace les boutons de
       l'ancienne petite modale de fin). */
    const navPrev = document.getElementById('s-nav-prev');
    const navNext = document.getElementById('s-nav-next');
    if (navPrev) navPrev.addEventListener('click', () => {
      const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
      if (idx <= 0) return;
      navPulse = false;                 // pas d'appel en situation de retour
      keepResultsBack = true;           // revoir un tableau garde les scores
      /* Pas de snapshot ici : un tableau quitté inachevé ne doit pas
         créer une fausse entrée de score ; les tableaux terminés sont
         déjà figés par tableCompleted(). */
      App.state.switchTable(idx - 1);
    });
    if (navNext) navNext.addEventListener('click', () => {
      const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
      if (!(App.state.tableCount && App.state.tableCount() > idx + 1)) {
        if (isLastTable() && finalOf()) { navPulse = false; syncNavButtons(); startFinal(); }
        return;
      }
      navPulse = false;                 // l'élève a cliqué : la pulsation cesse
      runTransition(idx);               // écrans de transition puis tableau suivant
    });
    root.addEventListener('click', (e) => {
      const pwBtn = e.target.closest('[data-pw-module]');
      if (pwBtn) { openPasswordModal(pwBtn.dataset.pwModule); return; }
      const el = e.target.closest('.info-item-clickable');
      if (el) openInfoModal(el.dataset.infoModule);
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const el = e.target.closest ? e.target.closest('.info-item-clickable') : null;
      if (el) { e.preventDefault(); openInfoModal(el.dataset.infoModule); }
    });

    // L'écouteur est sur document : root n'a jamais le focus clavier
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && expandedModuleId) closeExpandedModule();
    });

    /* Touches « cachées » (V / R) maintenues pendant un clic sur l'œil. */
    window.addEventListener('keydown', trackHiddenKeys(true));
    window.addEventListener('keyup', trackHiddenKeys(false));
    window.addEventListener('blur', () => hiddenKeys.clear());

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { balancePools(); fitRichSlots(); fitTextLabels(); }, 150);
    });
    /* Une police personnalisée qui charge APRÈS le premier rendu fausse
       les mesures : on réajuste dès qu'elle est prête. */
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(() => { balancePools(); fitRichSlots(); fitTextLabels(); }).catch(() => {});
    }
  }

  /* =========================================================
     RESET / CONSTRUCTION DU PLATEAU
     ========================================================= */
  S.reset = function () {
    const c = cfg();
    const mods = assocMods();
    completedPrev = null;   // pas de feux d'artifice au chargement initial
    /* Arrivée sur un AUTRE tableau : le chrono redémarre (v134). */
    const idxNow = App.state.tableIndex ? App.state.tableIndex() : 0;
    if (chronoIdx !== idxNow) { tableStartTs = Date.now(); tableDoneTs = null; chronoIdx = idxNow; chronoPausedAt = null; timeUpIdx = -1; unlockActivity(); }
    updateChrono();

    /* Repère « Tableau x / y » dans la barre d'outils (enchaînements). */
    const posEl = $('#s-table-pos');
    if (posEl) {
      const nT = App.state.tableCount ? App.state.tableCount() : 1;
      if (nT > 1) {
        posEl.hidden = false;
        posEl.textContent = 'Tableau ' + (App.state.tableIndex() + 1) + ' / ' + nT;
      } else {
        posEl.hidden = true;
        posEl.textContent = '';
      }
    }

    const subEl = $('#s-instructions');
    const sub = c.subtitle || '';
    if (/<[a-z!/]/i.test(sub)) {
      subEl.innerHTML = App.utils.resolveMediaInHtml
        ? App.utils.resolveMediaInHtml(sub) : sub;
    } else {
      subEl.textContent = sub;
    }
    const side = c.layout && c.layout.poolsSide;
    $('.student').classList.toggle('pools-bottom', side === 'bottom');
    $('.student').classList.toggle('pools-left', side === 'left');
    $('.student').classList.toggle('pools-right', side === 'right');

    /* Panneaux d'information : ils vivent DANS les marges latérales
       (200 px à gauche et à droite), sur toute la hauteur de l'exercice.
       Les marges sont permanentes (même sans module d'info) : le cadre de
       l'exercice reste stable. On détache d'abord les asides AVANT de
       réécrire le contenu de la zone des réserves. */
    const zone = $('#s-pools-zone');
    const bodyRow = root.querySelector('.student-body');
    const center = root.querySelector('.student-center');
    const asideL = $('#s-info-left');
    const asideR = $('#s-info-right');
    const move = (aside, parent, before) => {
      if (aside && aside.parentElement !== parent) parent.insertBefore(aside, before || null);
    };
    move(asideL, bodyRow, center);
    move(asideR, bodyRow, null);
    zone.classList.remove('pools-with-infos');
    zone.classList.remove('has-expanded-module');
    const poolMods = poolOrderedMods();
    const poolPlan = gridPlan(poolMods, c.layout && c.layout.poolsCols, 'poolSpan');
    const colHtml = (m) => {
      /* Nombre de colonnes du bac : choix du prof, sinon « Auto »
         intelligent (estimation de lisibilité des éléments saisis). */
      const effCols = m.poolCols ? Number(m.poolCols)
        : App.utils.autoPoolCols(m, App.state.rows());
      const poolStyle = [
        effCols ? '--pool-cols:' + Number(effCols) : '',
        m.poolColor ? '--pool-color:' + esc(m.poolColor) : '',
        (m.poolBorderW != null) ? '--pool-border-w:' + Number(m.poolBorderW) + 'px' : '',
        m.poolBorderC ? '--pool-border-c:' + esc(m.poolBorderC) : '',
        m.poolBorderS ? '--pool-border-s:' + esc(m.poolBorderS) : '',
        /* Fond et contour des ÉTIQUETTES de ce bac (⌗ réserves). */
        m.itemBg ? '--pool-item-bg:' + esc(m.itemBg) : '',
        (m.itemBorderW != null) ? '--pool-item-border-w:' + Number(m.itemBorderW) + 'px' : '',
        m.itemBorderC ? '--pool-item-border-c:' + esc(m.itemBorderC) : ''
      ].filter(Boolean).join(';');
      return `
        <div class="pool-col"${insetCss(m, 'pool') ? ' style="' + insetCss(m, 'pool') + '"' : ''}>
          <h3 class="pool-title">
            <span>${esc(modLabel(m))}</span>
            <button type="button" class="module-preview-open"
              data-preview-module="${esc(m.id)}"
              aria-label="Agrandir le module ${esc(modLabel(m))}"
              aria-pressed="false" title="Agrandir le module">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/>
                <circle cx="12" cy="12" r="3"/>
              </svg>
            </button>
          </h3>
          <div class="pool is-gridded${m.poolColor ? ' has-color' : ''}" data-pool-module="${esc(m.id)}" id="pool-${esc(m.id)}"${poolStyle ? ' style="' + poolStyle + '"' : ''}></div>
          <button type="button" class="module-nav" data-nav-dir="prev"
            aria-label="Module précédent" title="Module précédent"
            style="display:none;position:absolute;top:50%;transform:translateY(-50%);left:.15rem;width:40px;height:56px;font-size:2.4rem;line-height:1;border:none;background:transparent;color:#475569;opacity:.35;cursor:pointer;z-index:6">‹</button>
          <button type="button" class="module-nav" data-nav-dir="next"
            aria-label="Module suivant" title="Module suivant"
            style="display:none;position:absolute;top:50%;transform:translateY(-50%);right:.15rem;width:40px;height:56px;font-size:2.4rem;line-height:1;border:none;background:transparent;color:#475569;opacity:.35;cursor:pointer;z-index:6">›</button>
        </div>`;
    };
    const poolsInner = poolPlan.lines > 1
      ? chunk(poolMods, poolPlan.cols).map((g) =>
          '<div class="pools-line" style="grid-template-columns:' + groupTpl(g, 'poolSpan') + '">' +
          g.map((m) => colHtml(m)).join('') + '</div>').join('')
      : poolMods.map((m) => colHtml(m)).join('');
    /* Contour global des éléments (réglé dans ⌗ réserves) : variables CSS
       posées sur le conteneur, chaque bac pouvant les redéfinir. */
    const gl = c.layout || {};
    const gw = Number(gl.poolBorderW);
    const poolsStyle = '--cols:' + poolPlan.cols +
      (poolPlan.lines > 1 ? '' : ';--cols-tpl:' + poolPlan.tpl) +
      ((gw > 0) ? ';--pool-border-w:' + gw + 'px' : '') +
      (gl.poolBorderC ? ';--pool-border-c:' + esc(gl.poolBorderC) : '') +
      (gl.poolBorderS ? ';--pool-border-s:' + esc(gl.poolBorderS) : '') +
      /* Cadre de la réserve (⌗ réserves) : fond et contour de l'ensemble. */
      (gl.reserveBg ? ';background:' + esc(gl.reserveBg) : '') +
      ((Number(gl.reserveBorderW) >= 1)
        ? ';border:' + Number(gl.reserveBorderW) + 'px solid ' + esc(gl.reserveBorderC || '#94a3b8') : '') +
      (((Number(gl.reserveBorderW) >= 1) || gl.reserveBg)
        ? ';padding:.5rem;border-radius:var(--radius)' : '');
    zone.innerHTML =
     '<div class="pools' + (poolPlan.lines > 1 ? ' pools-rows' : '') +
      '" style="' + poolsStyle + '">' +
      poolsInner + '</div>';
    /* (Position fixe : marges latérales, gérée par la grille CSS.) */
    expandedModuleId = null;

    viewed = {};
    pwOk = {};
    questionAnswers = {};   // nouvelles données du prof : réponses reparties à zéro
    /* NB : stepAnswers et stepGames (scores des jeux des transitions) ne
       sont PAS remis à zéro ici : ce reset suit chaque changement de
       tableau, et les transitions déjà jouées doivent conserver leurs
       points. La remise à zéro n'a lieu que sur « Recommencer ». */
    const nowIdx = App.state.tableIndex ? App.state.tableIndex() : 0;
    /* Retour en arrière via le bouton « Tableau précédent » : on CONSERVE
       les scores déjà enregistrés (l'élève peut revoir un tableau sans
       perdre la suite). La remise à zéro ne concerne que « Recommencer ». */
    if (typeof lastSeenIdx === 'number' && nowIdx < lastSeenIdx && !keepResultsBack) tableResults = [];
    keepResultsBack = false;
    lastSeenIdx = nowIdx;
    Object.keys(frozenPools).forEach((k) => { delete frozenPools[k]; });
    mods.forEach((m) => { viewed[m.id] = new Set(); });
    buildBoard();
    renderInfoSidebars();
    render();
    syncNavButtons();
    /* Modale de consignes : à CHAQUE ARRIVÉE sur le tableau (chargement,
       transition, navigation, ▶ Tester) — jamais pendant que l'élève
       travaille sur le tableau. */
    maybeIntroOnArrival();
  };

  /* =========================================================
     MODALE DE CONSIGNES AU DÉMARRAGE (option par tableau)
     Le prof peut activer, pour CHAQUE activité de la séquence, une
     modale qui présente les consignes (contenu enrichi : texte, images,
     sons, vidéos, pages web) dès l'arrivée de l'élève ; l'activité ne
     commence qu'après « C'est parti ! ». Elle réapparaît À CHAQUE
     ARRIVÉE (chargement, transition ⛓, navigation, Recommencer).
     Pour un puzzle, la fenêtre du modèle s'affiche À LA SUITE.
     ========================================================= */
  let introKey = null;         // dernier couple (tableau, contenu) affiché
  let lastIntroTable = null;   // dernier tableau où l'arrivée a été traitée

  const introOf = () => {
    const c = cfg();
    const it = c && c.intro;
    if (!it || !it.on || !it.html) return null;
    const h = String(it.html.html || '');
    /* Non vide = du texte OU un média (image/son/vidéo/page). */
    const hasContent = /<(img|audio|video|iframe)[\s>]/i.test(h) ||
      (App.utils.stripHtml ? String(App.utils.stripHtml(h)).trim().length > 0
                          : h.replace(/<[^>]*>/g, '').trim().length > 0);
    return hasContent ? it : null;
  };

  /* v143 : fenêtre SANS étiquette de titre quand le titre est vide (le bandeau
     disparaît ; seule la croix de fermeture reste) + classe optionnelle. */
  (function () {
    const M = App.modal;
    if (!M || M.__noHead) return;
    M.__noHead = true;
    const orig = M.open;
    M.open = function (opts) {
      orig.call(this, opts);
      try {
        const modal = this.root && this.root.querySelector('.modal');
        if (!modal) return;
        const h3 = modal.querySelector('.modal-head h3');
        if (h3 && !h3.textContent.trim() && !h3.querySelector('img')) {
          const head = h3.parentNode;
          const btn = head.querySelector('.modal-close');
          modal.style.position = 'relative';
          btn.style.cssText = 'position:absolute;top:.5rem;right:.6rem;z-index:3';
          modal.insertBefore(btn, modal.firstChild);
          head.remove();
          const body = modal.querySelector('.modal-body');
          if (body) body.style.paddingTop = '2.2rem';
        }
      } catch (err) {}
      /* Rechargement de la page (F5) : le magasin de médias (IndexedDB) se
         remplit APRÈS le premier affichage — les références « media: » d'une
         fenêtre ouverte tout de suite restaient vides. On les résout dès que
         les fichiers sont disponibles. */
      try {
        const rootEl = this.root;
        let tries = 0;
        const pending = () => Array.from(rootEl.querySelectorAll('[src^="media:"]'));
        if (pending().length && App.media && typeof App.media.resolve === 'function') {
          const iv = setInterval(() => {
            const list = pending();
            list.forEach((el) => {
              const url = App.media.resolve(el.getAttribute('src'));
              if (url) {
                if (el.tagName === 'IMG') el.addEventListener('load', () => {
                  const m = rootEl.querySelector('.modal');
                  if (m && typeof m.__fit === 'function') m.__fit();
                }, { once: true });
                el.setAttribute('src', url);
              }
            });
            if (!pending().length || ++tries > 40 || !rootEl.querySelector('.modal')) clearInterval(iv);
          }, 150);
        }
      } catch (err) {}
    };
  })();

  /* Étiquette de fenêtre issue d'un texte enrichi : vide → aucune étiquette. */
  function richHead(data) {
    const t = String((data && data.title) || '').trim();
    const plain = t ? String(App.utils.stripHtml ? App.utils.stripHtml(t) : t.replace(/<[^>]*>/g, '')).trim() : '';
    if (!plain) return { title: '', titleHtml: '', titleColor: '' };
    const T = App.schema && App.schema.Types && App.schema.Types.richtext;
    return {
      title: plain,
      titleHtml: (T && typeof T.modalTitleHtml === 'function') ? T.modalTitleHtml(data) : '',
      titleColor: (data && data.titleColor) || ''
    };
  }

  /* Fenêtre de présentation : ~90 % de la hauteur de l'écran, contenu réduit
     (zoom) jusqu'à tenir SANS ascenseur. */
  function fitCourseModal() {
    const modal = document.querySelector('#modal-root .modal');
    if (!modal) return;
    modal.style.cssText += ';display:flex;flex-direction:column;height:90vh;max-height:90vh;width:min(94vw,1100px);max-width:94vw;overflow:hidden';
    const body = modal.querySelector('.modal-body');
    const wrap = modal.querySelector('.s-intro-wrap');
    if (!body || !wrap) return;
    body.style.cssText += ';flex:1 1 auto;min-height:0;max-height:none;height:auto;display:flex;flex-direction:column;overflow:hidden';
    wrap.style.cssText += ';flex:1 1 auto;min-height:0;overflow:hidden';
    const inner = wrap.firstElementChild;
    if (!inner) return;
    inner.style.display = 'flow-root';
    /* Aucune sous-zone défilante : la feuille de style limitait la hauteur du
       texte de consigne (ascenseur interne + grand vide en dessous). */
    const unclip = (el) => {
      el.style.maxHeight = 'none';
      el.style.overflow = 'visible';
      if (el.tagName !== 'IMG' && el.tagName !== 'VIDEO') el.style.height = 'auto';
    };
    unclip(inner);
    inner.querySelectorAll('div,p,section,figure,span').forEach(unclip);
    const medias = () => Array.from(inner.querySelectorAll('img,video'));
    /* Les images se réduisent (proportions gardées) jusqu'à ce que l'image
       ET le message en dessous tiennent dans la fenêtre, sans ascenseur. */
    const fit = () => {
      const H = wrap.clientHeight;
      if (!H) return;
      const ms = medias();
      ms.forEach((m) => { m.style.maxWidth = '100%'; m.style.objectFit = 'contain'; m.style.height = 'auto'; });
      let mh = H;
      do {
        ms.forEach((m) => { m.style.maxHeight = Math.round(mh) + 'px'; });
        if (inner.offsetHeight <= H) break;
        mh *= 0.92;
      } while (mh > 40);
      wrap.style.overflowY = (inner.offsetHeight > H + 1) ? 'auto' : 'hidden';   // texte seul trop long
    };
    modal.__fit = fit;
    fit();
    medias().forEach((m) => {
      if (m.tagName === 'IMG' ? !m.complete : m.readyState < 1) {
        m.addEventListener(m.tagName === 'IMG' ? 'load' : 'loadedmetadata', fit, { once: true });
      }
    });
    setTimeout(fit, 150);
    setTimeout(fit, 600);
    const onResize = () => { if (!document.body.contains(wrap)) window.removeEventListener('resize', onResize); else fit(); };
    window.addEventListener('resize', onResize);
  }

  function showIntroModal() {
    const c = cfg();
    const data = (c.intro && c.intro.html) || {};
    const actTitle = App.state.activeTitle ? App.state.activeTitle() : (c.title || '');
    const tHtml = String(data.title || '').trim();
    App.modal.open({
      title: richHead(data).title, titleHtml: richHead(data).titleHtml, titleColor: richHead(data).titleColor, layout: data && data.layout,
      html:
        '<div class="s-intro-body"' + richBgStyle(data) + '>' +
        (App.utils.resolveMediaInHtml ? App.utils.resolveMediaInHtml(String(data.html || '')) : String(data.html || '')) +
        '</div>' +
        '<div class="form-actions"><button type="button" class="btn primary" id="s-intro-start">C\'est parti !</button></div>',
      onClose: () => {
        /* Puzzle : la fenêtre du modèle s'affiche À LA SUITE des consignes. */
        if (App.state.tableType && App.state.tableType(App.state.tableIndex()) === 'puzzle' &&
            App.puzzle && App.puzzle.showIntro) {
          setTimeout(() => { try { App.puzzle.showIntro(); } catch (err) {} }, 50);
        }
      }
    });
    const b = document.getElementById('s-intro-start');
    if (b) b.addEventListener('click', () => App.modal.close());
  }

  /* =========================================================
     v143 — PARCOURS : fenêtre d'information (avant le 1er tableau) et
     fenêtre finale (après le dernier tableau). Réglées par le prof dans
     l'enchaînement (App.state.course()).
     ========================================================= */
  let courseIntroKey = null;
  let finalPending = false;
  const courseOf = () => (App.state.course ? App.state.course() : {});
  const hasRich = (h) => {
    h = String(h || '');
    return /<(img|audio|video|iframe)[\s>]/i.test(h) ||
      (App.utils.stripHtml ? String(App.utils.stripHtml(h)).trim().length > 0
                           : h.replace(/<[^>]*>/g, '').trim().length > 0);
  };
  function courseIntroOf() {
    const it = courseOf().intro;
    if (!it || !it.on || !it.html) return null;
    return (hasRich(it.html.html) || hasRich(it.html.title)) ? it : null;
  }
  function finalOf() {
    const f = courseOf().final;
    return (f && f.on) ? f : null;
  }
  function isLastTable() {
    const nT = App.state.tableCount ? App.state.tableCount() : 1;
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    return idx >= nT - 1;
  }
  /* Fond du contenu choisi par le prof (texte enrichi) : style du bloc de contenu. */
  function richBgStyle(data) {
    const c = data && data.contentBg;
    return (typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c))
      ? ' style="background:' + c + ';color:' + App.utils.contrastText(c) + ';padding:.9rem 1rem;border-radius:10px"' : '';
  }
  function richBlock(data) {
    const r = (x) => (App.utils.resolveMediaInHtml ? App.utils.resolveMediaInHtml(String(x || '')) : String(x || ''));
    return '<div class="s-intro-body"' + richBgStyle(data) + '>' + r(data && data.html) + '</div>';
  }
  function showCourseIntroModal() {
    const c = courseOf();
    App.modal.open({
      title: richHead(c.intro.html).title, titleHtml: richHead(c.intro.html).titleHtml, titleColor: richHead(c.intro.html).titleColor, layout: c.intro.html && c.intro.html.layout,
      html: '<div class="s-intro-wrap"><div class="s-intro-inner">' + richBlock(c.intro.html) + '</div></div>' +
        '<div class="form-actions"><button type="button" class="btn primary" id="s-intro-start">C\'est parti !</button></div>',
      onClose: () => {
        /* Chaînage : consignes du tableau, puis (puzzle) fenêtre du modèle. */
        setTimeout(() => {
          try {
            if (introOf()) maybeIntro(true);
            else if (App.state.tableType && App.state.tableType(App.state.tableIndex()) === 'puzzle' &&
                     App.puzzle && App.puzzle.showIntro) App.puzzle.showIntro();
          } catch (err) {}
        }, 50);
      }
    });
    const b = document.getElementById('s-intro-start');
    if (b) b.addEventListener('click', () => App.modal.close());
    fitCourseModal();
  }

  /* Réussites du parcours : un score par tableau + transitions + jeux. */
  function finalScoreData() {
    const nT = App.state.tableCount ? App.state.tableCount() : 1;
    let rows = [];
    if (nT > 1) {
      snapshotCurrentTable();
      rows = tableResults.slice().sort((a, b) => a.index - b.index)
        .map((t) => ({ title: t.title, total: t.score.total, max: t.score.max }));
    } else {
      const sn = computeCurrentScore();
      rows = [{ title: App.state.tableTitle ? App.state.tableTitle(0) : 'Tableau 1', total: sn.total, max: sn.max }];
    }
    const steps = stepQuestionScore();
    const games = stepGameScore();
    if (steps.max) rows.push({ title: 'Questions des transitions', total: steps.total, max: steps.max });
    if (games.total) rows.push({ title: 'Jeux des transitions', total: games.total, max: 0 });
    return {
      rows,
      total: rows.reduce((s, r) => s + (Number(r.total) || 0), 0),
      max: rows.reduce((s, r) => s + (Number(r.max) || 0), 0)
    };
  }
  /* Listes d'étapes déjà jouées : transitions entre tableaux (boundary < idx)
     + transition vers la fenêtre finale si elle a été lancée. */
  let finalPlayed = false;
  function playedTransitionLists(idx) {
    const d = App.state.data;
    const out = (Array.isArray(d.transitions) ? d.transitions : []).filter((l, b) => b < idx);
    if (finalPlayed && Array.isArray(d.finalTransition)) out.push(d.finalTransition);
    return out;
  }
  /* Fin du parcours : étapes de la transition finale (si elles existent),
     puis la fenêtre finale. */
  function startFinal() {
    if (!finalOf()) return;
    const steps = Array.isArray(App.state.data.finalTransition) ? App.state.data.finalTransition : [];
    if (!steps.length) { showFinalWindow(); return; }
    finalPlayed = true;
    const play = (i) => {
      if (i >= steps.length) { showFinalWindow(); return; }
      showStepModal(steps[i], () => play(i + 1));
    };
    play(0);
  }
  S.startFinal = startFinal;
  function showFinalWindow() {
    const f = finalOf();
    if (!f) return;
    const c = courseOf();
    let scores = '';
    if (f.showScores !== false) {
      const d = finalScoreData();
      const fmt = (n) => String(Math.round(Number(n) * 10) / 10);
      scores = '<table class="result-table" style="margin:.75rem auto;min-width:60%"><thead><tr><th>Activité</th><th>Points</th></tr></thead><tbody>' +
        d.rows.map((r) => '<tr><td>' + esc(r.title) + '</td><td>' + fmt(r.total) + (r.max ? ' / ' + fmt(r.max) : ' pt') + '</td></tr>').join('') +
        '</tbody><tfoot><tr><th>Total</th><th>' + fmt(d.total) + (d.max ? ' / ' + fmt(d.max) : '') + '</th></tr></tfoot></table>';
    }
    const msg = (f.html && (hasRich(f.html.html) || hasRich(f.html.title))) ? richBlock(f.html) : '';
    App.modal.open({
      title: richHead(f.html).title, titleHtml: richHead(f.html).titleHtml, titleColor: richHead(f.html).titleColor, layout: f.html && f.html.layout,
      html: msg + scores +
        '<div class="form-actions" style="justify-content:center">' +
        '<button type="button" class="btn primary" id="s-final-save">Enregistrer mes réponses</button>' +
        '<button type="button" class="btn" data-close>Fermer</button></div>'
    });
    const sv = document.getElementById('s-final-save');
    if (sv) sv.addEventListener('click', () => { onSave(); });
  }
  S.showFinalWindow = showFinalWindow;
  S.resetCourseIntro = function () { courseIntroKey = null; };
  const triggerFinalIfPending = () => {
    if (!finalPending) return;
    finalPending = false;
    setTimeout(() => { try { startFinal(); } catch (err) {} }, 250);
  };

  function maybeIntro(force) {
    if (!document.body.classList.contains('student-mode')) return;
    if (App.state.isBlank && App.state.isBlank()) return;
    /* v143 : la fenêtre d'information du PARCOURS passe avant tout, une seule
       fois, à l'arrivée sur le premier tableau (« Recommencer » la redonne). */
    const ci = courseIntroOf();
    if (ci && (App.state.tableIndex ? App.state.tableIndex() : 0) === 0) {
      const ckey = String((ci.html && ci.html.html) || '').length + '|' + String((ci.html && ci.html.title) || '').length;
      if (force || ckey !== courseIntroKey) { courseIntroKey = ckey; showCourseIntroModal(); return; }
    }
    const it = introOf();
    if (!it) { introKey = null; return; }
    const key = (App.state.tableIndex ? App.state.tableIndex() : 0) + '#' +
      String((it.html && it.html.html) || '').length;
    if (!force && key === introKey) return;
    introKey = key;
    showIntroModal();
  }
  S.maybeIntro = maybeIntro;   // « Recommencer » des ateliers la redemande

  function maybeIntroOnArrival() {
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    if (idx !== lastIntroTable) { lastIntroTable = idx; maybeIntro(); }
  }

  function buildBoard() {
    const mods = assocMods();
    const rows = App.state.rows();
    board = { keys: {}, items: {}, placement: {}, slots: {}, placed: 0, total: rows.length * mods.length };

    mods.forEach((m) => {
      board.keys[m.id] = [];
      board.slots[m.id] = new Array(rows.length).fill(null);
    });
    rows.forEach((r) => {
      mods.forEach((m) => {
        const key = m.id + '_' + r.id;
        board.items[key] = { key, moduleId: m.id, kind: m.kind, rowId: r.id, value: r.cells[m.id] };
        board.keys[m.id].push(key);
        board.placement[key] = null;
        if (NO_OPEN_KINDS.has(m.kind)) viewed[m.id].add(key);
      });
    });
    mods.forEach((m) => { board.keys[m.id] = App.utils.shuffle(board.keys[m.id]); });
  }

  /* Placement : seule fonction qui modifie placement / slots / compteur */
  function setPlacement(key, row) {
    const item = board.items[key];
    const slots = board.slots[item.moduleId];
    const old = board.placement[key];
    if (old !== null && slots[old] === key) slots[old] = null;
    if (old === null && row !== null) board.placed++;
    else if (old !== null && row === null) board.placed--;
    board.placement[key] = row;
    if (row !== null) slots[row] = key;
  }

  const occupantOf = (moduleId, row) => board.slots[moduleId][row] || null;

  /* =========================================================
     VERROU (unlockAfter)
     ========================================================= */
  function moduleLock(m, mods) {
    /* Condition « mot de passe » : le module reste verrouillé tant que
       l'élève n'a pas saisi le bon mot de passe (fenêtre dédiée). */
    const pwLocked = !!m.password && !pwOk[m.id];
    if (!m.unlockAfter || !m.unlockAfter.length) {
      if (!pwLocked) return { locked: false };
      return { locked: true, pw: true, deps: [] };
    }
    const deps = m.unlockAfter.map((id) => {
      const dep = mods.find((x) => x.id === id);
      if (!dep) return null;
      return { id, label: modLabel(dep), total: board.keys[id].length, seen: viewed[id].size };
    }).filter(Boolean);
    return { locked: deps.some((d) => d.seen < d.total) || pwLocked, pw: pwLocked, deps };
  }

  /* Fenêtre « mot de passe » : l'élève saisit la clé du prof. En cas de
     succès, le module est déverrouillé (pour toute la session) puis la
     suite (onOk) s'exécute — par exemple l'ouverture du contenu. */
  function openPasswordModal(moduleId, onOk) {
    const m = cfg().modules.find((x) => String(x.id) === String(moduleId));
    if (!m || !m.password) return;
    App.modal.open({
      title: 'Mot de passe — ' + modLabel(m),
      html: '<form id="pw-form" novalidate>' +
        '<p class="hint">Ce contenu est protégé par un mot de passe. ' +
        'Demandez-le à votre enseignant(e).</p>' +
        '<div class="field"><label for="pw-input">Mot de passe</label>' +
        '<input id="pw-input" type="password" autocomplete="off"></div>' +
        '<p class="hint" id="pw-error" role="alert" hidden style="color:#b91c1c">' +
        'Mot de passe incorrect — essayez encore.</p>' +
        '<div class="form-actions">' +
        '<button type="button" class="btn" data-close>Annuler</button>' +
        '<button type="submit" class="btn primary" id="pw-ok">Valider</button>' +
        '</div></form>'
    });
    const form = document.getElementById('pw-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('pw-input');
      if (input && input.value === m.password) {
        pwOk[m.id] = true;
        App.modal.close();
        if (typeof onOk === 'function') onOk(); else render();
      } else {
        const err = document.getElementById('pw-error');
        if (err) err.hidden = false;
        if (input) { input.value = ''; input.focus(); }
      }
    });
  }

  /* =========================================================
     RENDU
     ========================================================= */
  /* Zones d'accueil du plateau : réglages du prof (⌗ plateau) — contour,
     couleur de fond (globaux + surcharge par colonne) et mise en forme du
     texte affiché dans la case vide. */
  const slotStyleOf = (m) => {
    const L = cfg().layout || {};
    const style = [
      (m.slotBorderW != null) ? '--slot-border-w:' + Number(m.slotBorderW) + 'px' : '',
      m.slotBorderC ? '--slot-border-c:' + esc(m.slotBorderC) : '',
      m.slotBg ? '--slot-bg:' + esc(m.slotBg) : '',
      insetCss(m, 'board')
    ].filter(Boolean).join(';');
    return style ? ' style="' + style + '"' : '';
  };
  const slotHint = (m) => '<span class="slot-hint">' +
    esc(modLabel(m)) + (moduleState[m.id] && moduleState[m.id].locked ? ' verrouillé' : '') + '</span>';

  /* Mise en forme des étiquettes d'un bac (⌗ réserves : fond, contour) :
     posée SUR l'étiquette (style inline), elle la suit PARTOUT — dans le
     bac comme dans le plateau où elle est déposée. */
  const itemStyleOf = (mod) => {
    if (!mod) return '';
    const d = [];
    if (mod.itemBg) d.push('background:' + mod.itemBg);
    if (mod.itemBorderW != null) {
      const iw = Math.max(0, Number(mod.itemBorderW) || 0);
      if (iw >= 1) d.push('border:' + iw + 'px solid ' + (mod.itemBorderC || '#334155'));
      else d.push('border:none');
    }
    return d.join(';');
  };

  const itemHtml = (key) => {
    const item = board.items[key];
    const mod = cfg().modules.find((x) => String(x.id) === String(item.moduleId));
    let html = App.schema.Types[item.kind].render(item.value,
      { key, module: item.moduleId, titleOnly: !!(mod && mod.poolTitleOnly),
        poolTitleStyle: !!(mod && mod.poolTitleStyle) });
    /* Le style du bac est injecté sur l'étiquette elle-même (aucun rendu
       de type ne pose déjà de style sur le div .item) : au dépôt dans le
       plateau, la case est re-rendue via itemHtml et garde la mise en forme. */
    const style = itemStyleOf(mod);
    if (style) {
      html = html.replace(/^(\s*<div[^>]*class="item[^"]*")/, (mm, tag) =>
        /\sstyle="/.test(tag) ? tag : tag + ' style="' + esc(style) + '"');
    }
    /* Élément portant des questions : petit « ? » sur l'étiquette. */
    try {
      const qs = itemQuestions(item.moduleId, key);
      if (qs.length) {
        const qaKey = qaKeyOf(item.moduleId, key);
        const mark = '<span class="item-qmark' + (qAnswered(qaKey) ? ' is-answered' : '') + '" data-qakey="' + esc(qaKey) +
          '" title="Cet élément a une question" aria-hidden="true">?</span>';
        html = html.replace(/^(\s*<div[^>]*class="item)([^"]*")([^>]*>)/, (m0, a, b2, c) => a + ' has-q' + b2 + c + mark);
      }
    } catch (err) { /* repère facultatif */ }
    return html;
  };

  /* Signature d'une valeur : pour dédupliquer la réserve. Quand le prof a
     copié un contenu sur plusieurs lignes, un seul exemplaire s'affiche ;
     il ne disparaît qu'une fois la dernière copie déposée. */
  const sigOf = (v) => JSON.stringify(v == null ? null : v);

  /* Taille des vignettes figée au départ (bacs en mode « Auto »).
     Au premier affichage du bac complet, on relève combien d'éléments
     tiennent par ligne dans la disposition voulue par le prof, puis on
     bascule le bac en grille « N par ligne » : les vignettes gardent
     ensuite exactement la même taille du début à la fin de l'exercice,
     même quand il ne reste que très peu d'éléments dans le bac.
     IMPORTANT : la mesure n'a de sens que si le bac est réellement
     affiché (vue élève visible) — dans une vue cachée tous les offsets
     valent 0 et tout semblerait tenir sur une seule ligne. */
  function freezePoolColumns(pool) {
    if (pool.closest('[hidden]')) return;   // vue pas encore affichée : on réessaiera
    const items = Array.prototype.slice.call(pool.querySelectorAll(':scope > .item'));
    if (!items.length) return;
    let perRow = 1;
    const firstTop = items[0].offsetTop;
    for (let i = 1; i < items.length; i++) {
      if (Math.abs(items[i].offsetTop - firstTop) <= 1) perRow++;
      else break;
    }
    frozenPools[pool.id] = true;
    pool.classList.add('is-gridded');
    pool.style.setProperty('--pool-cols', perRow);
  }

  /* Conditions de figage partagées entre render() et les nouvelles tentatives */
  function freezeEligible(m, pool) {
    /* Tous les bacs reçoivent désormais leur grille dès le rendu
       (choix du prof ou « Auto » intelligent) : le figeage mesuré
       n'a plus de rôle — on ne touche plus à la grille en cours d'exercice. */
    return !m.poolCols && !frozenPools[pool.id] && pool &&
      !pool.classList.contains('is-gridded') && board && board.keys[m.id] &&
      board.keys[m.id].length &&
      board.keys[m.id].every((k) => board.placement[k] === null) &&
      !(moduleState[m.id] && moduleState[m.id].locked);
  }

  /* Réessaie de figer les bacs restés non mesurés : la vue élève peut être
     re-rendue pendant qu'elle est cachée (quand le prof modifie la maquette),
     auquel cas la mesure était impossible. On retente dès qu'elle redevient
     visible (bascule de mode), tant qu'aucun élément n'a été déposé. */
  function tryFreezePending() {
    assocMods().forEach((m) => {
      const pool = document.getElementById('pool-' + cssId(m.id));
      if (pool && freezeEligible(m, pool)) freezePoolColumns(pool);
    });
  }

  function poolHtml(moduleId) {
    const unplaced = board.keys[moduleId].filter((k) => board.placement[k] === null);
    const reps = new Map();
    unplaced.forEach((k) => {
      const s = sigOf(board.items[k].value);
      if (!reps.has(s)) reps.set(s, k);
    });
    return [...reps.values()].map(itemHtml).join('');
  }

  /* =========================================================
     RÉCOMPENSES VISUELLES (option prof : layout.rewards)
     Feux d'artifice quand une ligne passe de incomplète à complète ;
     grande salve quand TOUTES les lignes le sont. Couche fixe sans
     interaction (pointer-events:none), particules auto-nettoyées.
     ========================================================= */
  const FX_COLORS = ['#f59e0b','#ef4444','#22c55e','#3b82f6','#a855f7','#ec4899','#facc15','#14b8a6'];

  /* Packs d'effets (choix du prof) : chaque famille a ses couleurs et la
     forme de ses particules — étincelles, confettis, étoiles, émojis. */
  const FX_PACKS = {
    fireworks: { colors: FX_COLORS, shape: 'spark' },
    museum:    { colors: ['#d4af37','#f5e6a8','#b8860b','#fff8dc','#e6c860'], shape: 'spark' },
    confetti:  { colors: ['#ef4444','#f59e0b','#22c55e','#3b82f6','#a855f7','#ec4899','#facc15','#14b8a6'], shape: 'confetti' },
    stars:     { colors: ['#facc15','#fbbf24','#f59e0b','#fde047','#93c5fd'], shape: 'char', chars: ['★','✦','✧'] },
    nature:    { colors: ['#22c55e','#86efac','#f472b6','#a3e635','#fb7185'], shape: 'char', chars: ['🌸','🦋','🍃','🌼'] }
  };
  function fxPackName() {
    const v = cfg().layout && cfg().layout.rewardsFx;
    return (v && FX_PACKS[v]) ? v : 'fireworks';
  }
  function fxLayer() {
    let el = document.getElementById('fx-layer');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fx-layer';
      document.body.appendChild(el);
    }
    return el;
  }
  /* Une particule d'éclatement : étincelle ronde (feux d'artifice, musée),
     caractère (étoile, émoji) — même trajectoire, habillage différent. */
  function fxParticle(x, y, p, i, PK) {
    const s = document.createElement('span');
    const ang = Math.random() * Math.PI * 2;
    const dist = 40 + 55 * p + Math.random() * (30 + 60 * p);
    const c = PK.colors[i % PK.colors.length];
    if (PK.shape === 'char') {
      s.className = 'fx-char';
      s.textContent = PK.chars[i % PK.chars.length];
      s.style.color = c;
    } else {
      s.className = 'fx-spark';
      s.style.setProperty('--fx-c', c);
    }
    s.style.left = Math.round(x) + 'px';
    s.style.top = Math.round(y) + 'px';
    s.style.setProperty('--fx-x', Math.round(Math.cos(ang) * dist) + 'px');
    s.style.setProperty('--fx-y', Math.round(Math.sin(ang) * dist) + 'px');
    s.style.setProperty('--fx-d', (0.7 + Math.random() * 0.6).toFixed(2) + 's');
    s.style.setProperty('--fx-s', (0.6 + Math.random() * 0.9).toFixed(2));
    return s;
  }
  /* Confettis : pluie du haut de l'écran (petits rectangles qui tournoient). */
  /* Curseur d'intensité du prof (Normale → Énorme) : multiplie la
     puissance des récompenses visuelles. */
  function fxBoostMult() {
    const b = Number(cfg().layout && cfg().layout.rewardsBoost) || 0;
    return 1 + 0.75 * Math.max(0, Math.min(3, b));
  }
  function fxRain(power) {
    const layer = fxLayer();
    const p = Math.max(0.15, Math.min(4, (power == null ? 1 : power) * fxBoostMult()));
    const PK = FX_PACKS.confetti;
    const n = Math.round(30 + 60 * p);
    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      s.className = 'fx-confetti';
      s.style.left = Math.round(Math.random() * 100) + 'vw';
      s.style.background = PK.colors[i % PK.colors.length];
      s.style.setProperty('--fx-r', Math.round(Math.random() * 720 - 360) + 'deg');
      s.style.setProperty('--fx-x', Math.round(Math.random() * 120 - 60) + 'px');
      s.style.setProperty('--fx-d', (1.4 + Math.random() * 1.6).toFixed(2) + 's');
      s.style.animationDelay = (Math.random() * 0.5).toFixed(2) + 's';
      layer.appendChild(s);
      setTimeout(() => { if (s.parentNode) s.parentNode.removeChild(s); }, 3800);
    }
  }
  function fxShow(x, y, power, packOverride) {
    const PK = FX_PACKS[packOverride || fxPackName()] || FX_PACKS.fireworks;
    const p = Math.max(0.15, Math.min(4, (power == null ? 1 : power) * fxBoostMult()));
    if (PK.shape === 'confetti') { fxRain(power); return; }
    const layer = fxLayer();
    const n = Math.round(10 + 38 * p);
    for (let i = 0; i < n; i++) {
      const s = fxParticle(x, y, p, i, PK);
      layer.appendChild(s);
      setTimeout(() => { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
    }
  }
  /* Fin d'un tableau (associations OU tri) : figer le score du tableau,
     salve de récompenses selon le mode choisi par le prof pour CE tableau,
     puis écran de fin (score CUMULÉ de toute la séquence). Utilisée par
     l'exercice d'associations (toutes les lignes complétées) et par
     l'exercice de tri (tous les éléments placés). */
  function tableCompleted() {
    if (!tableDoneTs) tableDoneTs = Date.now();   // gèle le chrono (v134)
    snapshotCurrentTable();
    updateChrono();
    /* Les points de BONUS DE TEMPS déclenchent les récompenses visuelles
       (bulle « +N pts » au centre), comme les autres points gagnés. */
    const tb = timeBonusState();
    if (tb.bonus > 0 && rewardsMode() !== 'off') {
      setTimeout(() => {
        try { showScoreBubble(fxLayer(), tb.bonus); } catch (e) {}
      }, 250);
    }
    /* Boutons permanents : dès la fin du premier tableau, puis toujours
       visibles ; la pulsation d'appel du bouton « suivant » démarre. */
    navShown = true;
    navPulse = true;
    syncNavButtons();
    finalPending = !!(finalOf() && isLastTable());
    setTimeout(() => {
      const mode = rewardsMode();
      /* Récompenses désactivées : pas de feu d'artifice, MAIS l'écran
         de fin s'affiche quand même — sinon l'élève ne peut jamais
         passer au tableau suivant (bouton bloqué). */
      if (mode !== 'off') {
        let power = 1.5;                           // tableau terminé : grande salve
        if (mode === 'progressive') {
          const { total, max } = computeCurrentScore();
          const ratio = max > 0 ? total / max : 0;
          if (ratio <= 0) power = 0;               // tout faux : pas de célébration
          else power = 0.6 + 0.9 * ratio;
        } else if (mode === 'on' && !computeCurrentScore().total) {
          power = 0;                               // aucun point : aucune récompense
        }
        if (power > 0) fxShow(window.innerWidth / 2, window.innerHeight / 2, power);
      }
      showEndScreen();
    }, 550);
  }
  S.tableCompleted = tableCompleted;

  /* Récompense d'un BON placement (exercice de tri) : petite salve sur
     l'élément posé + bulle de points (« +1 pt ») si l'option est active.
     Les réglages (mode, intensité, bulle) sont ceux du tableau de tri. */
  /* Récompense d'une action QUI RAPORTE DES POINTS : salve + bulle
     proportionnelles aux points gagnés. Aucun point (action neutre ou
     fausse, récompenses désactivées) → AUCUNE récompense visuelle. */
  /* Récompense d'un dépôt qui RAPORTE des points. Fonction nommée DANS LA
     PORTÉE du module : performDrop l'appelle directement — définie seule-
     ment comme propriété exportée (S.placementReward), son appel depuis
     performDrop levait une ReferenceError qui gelait l'affichage du dépôt
     (l'étiquette « refusait » de se poser) dès qu'une action rapportait
     des points (bug v112, corrigé v117). */
  function placementReward(anchorEl, pts) {
    if (rewardsMode() === 'off') return;
    const l = (cfg().layout) || {};
    const n = Math.max(1, Math.round(pts || 1));
    if (anchorEl && l.rewardsBubbles && typeof showScoreBubble === 'function') showScoreBubble(anchorEl, n);
    if (!anchorEl || typeof anchorEl.getBoundingClientRect !== 'function') return;
    const rect = anchorEl.getBoundingClientRect();
    fxShow(rect.left + rect.width / 2, rect.top + rect.height / 2, Math.min(1.6, 0.5 + 0.25 * n));
  }
  S.placementReward = placementReward;

  /* Écran de fin (option prof) : quand toutes les lignes sont complétées —
     score, étoiles (1 à 3 selon la réussite) et message personnalisé. */
  function showEndScreen(msgOverride) {
    const c = cfg();
    /* La navigation vers le tableau suivant se fait désormais par les
       boutons permanents de la barre de la consigne : l'écran de fin ne
       sert plus qu'à montrer le score (fermé par l'élève avec
       « Continuer »). Écran de fin désactivé par le prof : rien. */
    const endOff = !!(c.layout && c.layout.rewardsEnd === false) && msgOverride == null;
    if (endOff) { triggerFinalIfPending(); return; }
    const snap = computeCurrentScore();
    const done = doneTables();
    const steps = stepQuestionScore();    // questions de transition : une seule fois
    const games = stepGameScore();        // jeux des transitions : une seule fois
    /* Score CUMULÉ : tableaux déjà terminés + tableau courant + questions
       et JEUX des transitions déjà jouées. */
    const total = done.reduce((s, t) => s + t.score.total, 0) + snap.total + steps.total + games.total;
    const max = done.reduce((s, t) => s + t.score.max, 0) + snap.max + steps.max + games.max;
    const detail = (done.length || steps.max || games.total)
      ? done.map((t) => esc(t.title) + ' : ' + t.score.total + ' / ' + t.score.max)
          .concat(steps.max ? ['Transitions : ' + steps.total + ' / ' + steps.max] : [])
          .concat(games.total ? ['Jeux : ' + games.total + ' pt' + (games.total > 1 ? 's' : '')] : [])
          .concat(['Ce tableau : ' + snap.total + ' / ' + snap.max]).join(' · ')
      : '';
    const ratio = max > 0 ? total / max : 0;
    const stars = ratio >= 0.999 ? 3 : ratio >= 0.6 ? 2 : 1;
    const msg = (msgOverride != null && String(msgOverride).trim()) ||
      (timeUpFlag ? 'Temps écoulé — voici le score obtenu.' : '') ||
      (c.layout && c.layout.rewardsMessage && String(c.layout.rewardsMessage).trim()) ||
      'Bravo, tu as terminé l\'exercice !';
    let el = document.getElementById('fx-end');
    if (el) el.remove();
    el = document.createElement('div');
    el.id = 'fx-end';
    const minimal = endOff;               // écran de fin désactivé : version allégée
    const endCard = minimal ? '' :
      '<div class="fx-end-stars" aria-label="' + stars + ' étoiles sur 3">' +
      '★★★'.split('').map((ch, i) =>
        '<span class="' + (i < stars ? 'lit' : 'dim') + '">' + ch + '</span>').join('') +
      '</div>' +
      '<h3>Exercice terminé</h3>' +
      '<p class="fx-end-score">Score : ' + total + ' / ' + max + '</p>' +
      (detail ? '<p class="fx-end-detail">' + detail + '</p>' : '') +
      '<p class="fx-end-msg">' + esc(msg) + '</p>';
    el.innerHTML = '<div class="fx-end-card">' + endCard +
      '<button type="button" class="btn primary" id="fx-end-close">Continuer</button>' +
      '</div>';
    document.body.appendChild(el);
    document.getElementById('fx-end-close').addEventListener('click', () => {
      if (el.parentNode) el.remove();
      triggerFinalIfPending();
    });
    /* Événement visuel de l'écran de fin : pack choisi par le prof
       (réglage « Visuel » de la ligne Écran de fin — fireworks, confetti,
       stars, nature, museum ; fireworks par défaut). */
    const endFx = (c.layout && FX_PACKS[c.layout.rewardsEndFx]) ? c.layout.rewardsEndFx : 'fireworks';
    fxShow(window.innerWidth / 2, window.innerHeight / 2, 1.4, endFx);
    setTimeout(() => fxShow(window.innerWidth / 2, window.innerHeight / 2, 1.0, endFx), 350);
  }
  /* =========================================================
     ENCHAÎNEMENT DE TABLEAUX — écrans de transition entre deux tableaux.
     Chaque étape : image / son / vidéo / texte enrichi / page web (iframe,
     où un jeu HTML peut tourner), avec d'éventuelles questions.
     ========================================================= */
  function stepContentHtml(st) {
    const v = st.data || {};
    const msrc = (s) => (App.media && typeof App.media.resolve === 'function') ? App.media.resolve(s) : s;
    let body = '';
    if (st.kind === 'image') {
      body = v.src ? '<img class="tr-media" src="' + esc(msrc(v.src)) + '" alt="">' : '';
    } else if (st.kind === 'audio') {
      body = v.src ? '<audio class="tr-media" controls src="' + esc(msrc(v.src)) + '"></audio>' : '';
    } else if (st.kind === 'video') {
      body = v.src ? '<video class="tr-media" controls src="' + esc(msrc(v.src)) + '"></video>' : '';
    } else if (st.kind === 'url') {
      body = v.src
        ? '<iframe class="tr-frame" src="' + esc(v.src) + '" sandbox="allow-scripts allow-same-origin"></iframe>' +
          App.utils.webFrameBar(v.src)
        : '';
    }
    const richBg = (st.kind === 'richtext') ? richBgStyle(v) : '';
    const rich = v.html
      ? '<div class="modal-rich"' + (richBg || ' style="margin-top:.75rem"') + '>' + App.utils.resolveMediaInHtml(v.html) + '</div>' : '';
    return body + rich;
  }
  /* =========================================================
     JEU DANS UNE TRANSITION (étape « Page web ») — PROTOCOLE GÉNÉRIQUE.
     N'importe quel jeu hébergé dans une étape « Page web » peut rapporter
     des points : il lui suffit d'envoyer, à la fin d'une partie, un
     message postMessage à la page parente :
         { type: 'jeu:score', score: <score final>, game: '<nom>' }
     (le champ « game » est facultatif — simple étiquette pour le fichier
     de résultats ; le jeu fourni games/laicite-breaker.html l'utilise).
     L'ancien type « laicite-breaker:score » reste accepté (compatibilité).
     Score compté dans le cumul : 30 % du score du jeu, arrondi au
     point supérieur (coefficient FIXE, pas de maximum). Si l'élève rejoue,
     c'est le MEILLEUR score obtenu qui est conservé.
     ========================================================= */
  const GAME_COEF = 0.3;
  const gamePts = (score) => Math.ceil(Math.max(0, Number(score) || 0) * GAME_COEF);
  const GAME_MSG_TYPES = ['jeu:score', 'laicite-breaker:score'];   // générique + compat
  let gameFrame = null;     // iframe de l'étape-jeu actuellement affichée

  function onGameMessage(ev) {
    if (!gameFrame || !ev || ev.source !== gameFrame.win) return;
    const d = ev.data;
    if (!d || GAME_MSG_TYPES.indexOf(d.type) === -1) return;
    const score = Math.max(0, Number(d.score) || 0);
    const prev = stepGames[gameFrame.id];
    if (!prev || score > prev.score) {
      stepGames[gameFrame.id] = { score: score, pts: gamePts(score), at: Date.now(),
        game: (d && typeof d.game === 'string') ? d.game : '' };
    }
    updateGameScoreLine();
  }
  window.addEventListener('message', onGameMessage);

  /* Ligne d'information dans la modale de l'étape : score enregistré. */
  function updateGameScoreLine() {
    const el = document.getElementById('tr-game-score');
    if (!el || !gameFrame) return;
    const g = stepGames[gameFrame.id];
    if (!g) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = '🎯 Score du jeu : <b>' + g.score + '</b> → <b>+' + g.pts +
      ' pt' + (g.pts > 1 ? 's' : '') + '</b> au score cumulé (30 %, arrondi au point supérieur).';
  }

  /* Scores des JEUX joués dans les transitions (étape « Page web ») :
     comptés une seule fois pour tout l'enchaînement, uniquement pour les
     transitions DÉJÀ jouées (l'élève a poursuivi vers le tableau suivant). */
  function stepGameScore() {
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    const items = [];
    let total = 0;
    playedTransitionLists(idx).forEach((list) => {
      (list || []).forEach((st) => {
        const g = stepGames[st.id];
        if (!g) return;                          // pas de partie jouée : rien
        total += g.pts;
        items.push({ moduleId: 'gm_' + st.id, label: 'Jeu — ' + (st.label || 'étape'),
                     results: [], points: g.pts, maxPoints: 0, gameScore: g.score,
                     game: g.game || '' });
      });
    });
    return { items, total, max: 0 };
  }
  S.stepGameScore = stepGameScore;               // exposé pour les tests
  /* v143 : fenêtres « à la pose d'une pièce » (puzzle) — même fenêtre que
     les étapes de transition (contenu + questions), réponses mémorisées à
     part dans stepAnswers, comptées par le puzzle lui-même. */
  S.showStep = function (st, next) { showStepModal(st, next || function () { App.modal.close(); }); };
  S.getStepAnswers = function (key) { return stepAnswers[key] || {}; };
  S.clearStepAnswers = function (keys) { (keys || []).forEach(function (k) { delete stepAnswers[k]; }); };
  S.__gameMessage = onGameMessage;               // exposé pour les tests

  function runTransition(boundary) {
    const d = App.state.data;
    const steps = (Array.isArray(d.transitions) && Array.isArray(d.transitions[boundary]))
      ? d.transitions[boundary] : [];
    const play = (i) => {
      if (i >= steps.length) {
        /* Dernière étape : fermer la modale de transition, puis continuer
           le parcours (tableau suivant). Aux étapes intermédiaires la modale
           est simplement remplacée par la suivante. */
        App.modal.close();
        App.state.switchTable(boundary + 1);
        return;
      }
      showStepModal(steps[i], () => play(i + 1));
    };
    /* Une étape de transition défaillante ne doit jamais bloquer l'élève :
       en cas d'erreur, on passe directement à la suite. */
    try { play(0); } catch (err) {
      console.warn('[transition] étape impossible, passage direct', err);
      try { App.modal.close(); } catch (e2) { /* ignoré */ }
      App.state.switchTable(boundary + 1);
    }
  }
  function showStepModal(st, next) {
    const qs = App.utils.qNormalize(st);
    const qaKey = 'qa_' + st.id;
    const rawBody = stepContentHtml(st);
    const body = '<div class="tr-step-body">' + rawBody + '</div>';
    const rh = (st.kind === 'richtext') ? richHead(st.data) : null;
    /* Fenêtre sans contenu (ni texte, ni média) mais avec des questions : on passe DIRECTEMENT à la
       fenêtre des questions ; sa fermeture fait continuer (étape suivante / fermeture). */
    const emptyBody = !/<(img|audio|video|iframe)\b/i.test(rawBody) && !App.utils.stripHtml(rawBody).trim();
    if (qs.length && emptyBody) {
      gameFrame = null;
      openQuestionsCore(qs, qaKey, (rh && rh.title) || st.label || 'Questions', st.qRewards,
        { step: true, onClose: () => { next(); } });
      return;
    }
    App.modal.open({
      title: (rh && rh.title) || st.label || 'Transition',
      titleHtml: (rh && rh.titleHtml) || '',
      titleColor: (rh && rh.titleColor) || '',
      layout: (st.kind === 'richtext' && st.data) ? st.data.layout : undefined,
      modalOpts: st.modalOpts,
      /* Fermeture automatique = « Continuer » (même chemin que le bouton). */
      onAutoClose: () => { const b = document.getElementById('tr-step-next'); if (b) b.click(); else App.modal.close(); },
      html: body +
        (st.kind === 'url' ? '<p class="tr-game-score hint" id="tr-game-score" hidden></p>' : '') +
        (qs.length
          ? '<div class="form-actions" style="justify-content:center"><button type="button" class="btn" id="tr-step-q">❓ Question(s)</button></div>'
          : '') +
        '<div class="form-actions" style="justify-content:center"><button type="button" class="btn primary" id="tr-step-next">Continuer</button></div>',
      wide: st.kind === 'url'
    });
    /* Étape « Page web » : mémoriser l'iframe pour reconnaître les
       messages de score du jeu qu'elle contient (sinon: aucune écoute). */
    if (st.kind === 'url') {
      const fr = document.querySelector('#modal-root iframe.tr-frame');
      gameFrame = (fr && fr.contentWindow) ? { id: st.id, win: fr.contentWindow } : null;
    } else {
      gameFrame = null;
    }
    updateGameScoreLine();
    document.getElementById('tr-step-next').addEventListener('click', () => {
      gameFrame = null;                // la modale se ferme : plus d'écoute
      next();
    });
    const qb = document.getElementById('tr-step-q');
    if (qb) qb.addEventListener('click', () => {
      openQuestionsCore(App.utils.qNormalize(st), qaKey, st.label || 'Questions', st.qRewards,
        { step: true, onClose: () => showStepModal(st, next) });   // revenir à l'étape
    });
  }
  /* Aperçu depuis la fenêtre Grille (espace prof) : déclenche immédiatement
     le pack choisi — sans attendre qu'une ligne soit complétée — et permet
     de prévisualiser l'écran de fin. */
  S.previewFx = function (packName) {
    const x = window.innerWidth / 2;
    const y = window.innerHeight / 2.6;
    fxShow(x, y, 1.2, packName);
    setTimeout(() => fxShow(Math.max(80, x - window.innerWidth * 0.2), y + 60, 0.9, packName), 320);
    setTimeout(() => fxShow(x + window.innerWidth * 0.2, y + 60, 0.9, packName), 640);
  };
  S.previewEndScreen = function (msgOverride) { showEndScreen(msgOverride); };
  /* Ferme l'écran de fin s'il est affiché. Utilisé notamment quand on
     quitte la vue élève : cet overlay plein écran ne doit jamais bloquer
     le retour vers l'espace prof. */
  S.dismissEndScreen = function () {
    const el = document.getElementById('fx-end');
    if (el && el.parentNode) el.remove();
  };
  /* ===== Consolidation du score multi-types (associations + tri) =====
     L'exercice de tri enregistre LUI-MÊME le résultat de son tableau dans
     la même liste que les tableaux d'associations : l'écran de fin et le
     fichier de résultats cumulent ainsi toute la séquence. */
  S.recordTableResult = function (entry) {
    if (!entry || typeof entry.index !== 'number') return;
    tableResults = tableResults.filter((t) => t.index !== entry.index);
    tableResults.push(entry);
  };
  /* Retour en arrière dans le tri (élément reposé en mélange) : la ligne
     du tableau sort du cumul, l'écran de fin s'efface. */
  S.clearTableResult = function (index) {
    tableResults = tableResults.filter((t) => t.index !== index);
  };
  S.currentTableScore = computeCurrentScore;   // exposé pour les tests
  /* Sauvegarde consolidée (fichier de résultats unique, tous tableaux) :
     utilisée aussi par le bouton « Enregistrer mes réponses » du tri. */
  S.saveResults = onSave;
  /* Mode de récompense choisi par le prof : 'off' | 'on' | 'progressive'.
     (Compatibilité : ancien layout.rewards true/false.) */
  function rewardsMode() {
    const r = cfg().layout && cfg().layout.rewards;
    if (r === 'progressive') return 'progressive';
    if (r === 'on' || r === true) return 'on';
    return 'off';
  }
  function fxEnabled() { return rewardsMode() !== 'off'; }

  /* Points gagnés par la combinaison de la ligne : fraction de paires
     correctes (chaque élément au bon endroit rapporte, selon le barème
     du prof — paires, pondéré, ou tout-ou-rien). 0 = combinaison fausse. */
  /* Correspondance d'agencement (modèle pédagogique : une ligne du plateau
     est juste quand elle assemble les BONS éléments — peu importe SUR
     laquelle des lignes du plateau, cf. condition d'apparition des infos).
     Pour chaque ligne de référence : liste des modules dont l'élément posé
     sur la ligne du plateau provient de cette référence. */
  function arrangementScores(rowIndex) {
    const mods = assocMods();
    return App.state.rows().map((ref) => {
      const matched = [];
      mods.forEach((m) => {
        const key = occupantOf(m.id, rowIndex);
        if (key && board.items[key] && String(board.items[key].rowId) === String(ref.id))
          matched.push(m.id);
      });
      return { rowId: ref.id, ok: matched.length, matched };
    });
  }

  /* Bulle de savon « +N pts » : émerge de l'élément/la case qui vient de
     rapporter des points (option du prof ; couleurs au choix ou aléatoires). */
  function showScoreBubble(anchorEl, pts) {
    const base = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : null;
    const x = (base && base.width) ? base.left + base.width / 2 : window.innerWidth / 2;
    const y = (base && base.height) ? base.top : window.innerHeight / 3;
    const b = document.createElement('div');
    b.className = 'fx-bubble';
    b.textContent = '+' + pts + (pts > 1 ? ' pts' : ' pt');
    const size = Math.round(48 + Math.min(36, pts * 5));
    b.style.width = size + 'px';
    b.style.height = size + 'px';
    /* Nombre bien centré DANS le cercle : police proportionnelle au rayon
       (le texte ne touche plus les bords courbes) + hauteur de ligne 1 et
       nowrap côté CSS pour éviter la dérive verticale/horizontale. */
    b.style.fontSize = Math.max(11, Math.round(size * 0.21)) + 'px';
    b.style.left = Math.round(x) + 'px';
    b.style.top = Math.round(y) + 'px';
    b.style.setProperty('--fx-bx', Math.round(Math.random() * 44 - 22) + 'px');
    /* Couleurs choisies par le prof (bulle + texte), ou ALÉATOIRES. */
    const l = (cfg().layout) || {};
    if (l.rewardsBubbleRandom) {
      const h = Math.floor(Math.random() * 360);
      b.style.background = 'radial-gradient(circle at 32% 28%, rgba(255,255,255,.95), hsla(' + h + ',85%,75%,.6) 58%, hsla(' + h + ',80%,62%,.5))';
      b.style.borderColor = 'hsla(' + h + ',80%,55%,.95)';
      b.style.boxShadow = '0 0 18px hsla(' + h + ',80%,60%,.55), inset 0 0 14px rgba(255,255,255,.65)';
    } else {
      if (l.rewardsBubbleColor) b.style.background = l.rewardsBubbleColor;
      if (l.rewardsBubbleTextColor) b.style.color = l.rewardsBubbleTextColor;
    }
    fxLayer().appendChild(b);
    /* Bulles plus véloces : montée courte, éclatement rapide. */
    setTimeout(() => {
      if (fxEnabled()) {
        const r = b.getBoundingClientRect();
        fxShow(r.left + r.width / 2, r.top + r.height / 2, 0.45);
      }
      if (b.parentNode) b.parentNode.removeChild(b);
    }, 1150);
  }

  function render() {
    /* Parcours vierge : aucune activité n'a encore été créée par le prof —
       on affiche un écran d'attente plutôt qu'une maquette vide.
       Tableau QUIZZ : la vue dédiée (js/quizz.js) s'affiche — la vue
       associations reste vide et masquée. */
    const blankMode = !!(App.state.isBlank && App.state.isBlank());
    const quizzMode = !!(App.state.docType && App.state.docType() === 'quizz');
    const puzzleMode = !!(App.state.docType && App.state.docType() === 'puzzle');
    const memoryMode = !!(App.state.docType && App.state.docType() === 'memory');
    const blankEl = $('#s-blank');
    if (blankEl) blankEl.hidden = !blankMode;
    if (blankMode || quizzMode || puzzleMode || memoryMode) {
      $('#s-empty').hidden = true;
      $('#s-pools-zone').style.display = 'none';
      $('#board').innerHTML = '';
      completedPrev = null;
      updateSaveButton();
      return;
    }
    const rows = App.state.rows();
    const mods = assocMods();
    const hasData = rows.length > 0;

    $('#s-empty').hidden = hasData;
    $('#s-pools-zone').style.display = hasData ? '' : 'none';
    updateSaveButton();
    if (!hasData) { $('#board').innerHTML = ''; completedPrev = null; return; }

    mods.forEach((m) => { moduleState[m.id] = moduleLock(m, mods); });

    // Le module agrandi vient de se reverrouiller : on referme
    if (expandedModuleId && moduleState[expandedModuleId] && moduleState[expandedModuleId].locked) {
      closeExpandedModule();
    }

    mods.forEach((m) => {
      const pool = $('#pool-' + cssId(m.id));
      if (!pool) return;
      const lock = moduleState[m.id];
      if (lock.locked) {
        if (lock.pw) {
          /* Verrou « mot de passe » : bouton qui ouvre la fenêtre de saisie. */
          pool.innerHTML = '<div class="pw-lock">' +
            '<p class="hint" role="status" aria-live="polite">Ce bac est protégé par un mot de passe.</p>' +
            '<button type="button" class="btn small" data-pw-module="' + esc(m.id) + '">' +
            '\ud83d\udd13 Entrer le mot de passe</button></div>';
        } else {
          const progress = lock.deps.map((d) => d.seen + '/' + d.total).join(', ');
          pool.innerHTML = '<p class="hint" role="status" aria-live="polite">' +
            'Ouvrez d’abord les éléments requis (' + progress + ').</p>';
        }
      } else {
        pool.innerHTML = poolHtml(m.id);
        /* Figé la taille des vignettes au premier affichage du bac complet :
           le nombre d'éléments par ligne relevé à ce moment ne change plus,
           même quand le bac se vide. (Inutile si le prof a déjà imposé un
           « N par ligne » : la grille est alors figée par construction.) */
        if (freezeEligible(m, pool)) freezePoolColumns(pool);
      }
    });
    updatePreviewButtons();

    const boardPlan = gridPlan(mods, cfg().layout && cfg().layout.boardCols, 'span');
    const multi = boardPlan.lines > 1;
    const slotHtml = (m, r) => {
      const k = occupantOf(m.id, r);
      return '<div class="slot"' + slotStyleOf(m) + ' data-slot-module="' + esc(m.id) + '" data-row="' + r + '">' +
        (k ? itemHtml(k) : slotHint(m)) + '</div>';
    };
    let html = '';
    for (let r = 0; r < rows.length; r++) {
      html += '<div class="row' + (multi ? ' row-multiline' : '') + '" data-row="' + r + '">' +
        '<div class="row-index">' + (r + 1) + '</div>';
      if (multi) {
        html += '<div class="row-lines">' +
          chunk(mods, boardPlan.cols).map((g) =>
            '<div class="row-line" style="grid-template-columns:' + groupTpl(g, 'span') + '">' +
            g.map((m) => slotHtml(m, r)).join('') + '</div>').join('') +
          '</div>';
      } else {
        mods.forEach((m) => { html += slotHtml(m, r); });
      }
      html += '</div>';
    }
    const boardEl = $('#board');
    boardEl.style.setProperty('--cols', String(boardPlan.cols));
    boardEl.style.setProperty('--cols-tpl', boardPlan.tpl);
    /* Réglages globaux des zones d'accueil (⌗ plateau) : variables CSS
       posées sur le plateau, chaque colonne pouvant les redéfinir. */
    const SL = cfg().layout || {};
    const setVar = (name, v) => { if (v !== undefined && v !== null && v !== '') boardEl.style.setProperty(name, v); else boardEl.style.removeProperty(name); };
    if (SL.slotBorderW != null) setVar('--slot-border-w', Number(SL.slotBorderW) + 'px'); else boardEl.style.removeProperty('--slot-border-w');
    setVar('--slot-border-c', SL.slotBorderC);
    setVar('--slot-bg', SL.slotBg);
    setVar('--slot-font', SL.slotFont);
    setVar('--slot-text-size', SL.slotTextSize);
    setVar('--slot-text-c', SL.slotTextColor);
    if (SL.slotTextO != null) setVar('--slot-text-o', String(SL.slotTextO)); else boardEl.style.removeProperty('--slot-text-o');
    /* Cadre du plateau (⌗ plateau) : fond et contour de l'ensemble. */
    if (SL.boardBg) boardEl.style.setProperty('background', SL.boardBg);
    else boardEl.style.removeProperty('background');
    const bbw = (SL.boardBorderW != null) ? Number(SL.boardBorderW) : 0;
    if (bbw >= 1) boardEl.style.setProperty('border', bbw + 'px solid ' + (SL.boardBorderC || '#94a3b8'));
    else boardEl.style.removeProperty('border');
    /* Avec un fond ou un cadre, on décolle légèrement les lignes des bords. */
    if (bbw >= 1 || SL.boardBg) boardEl.style.setProperty('padding', '.5rem .65rem');
    else boardEl.style.removeProperty('padding');
    boardEl.innerHTML = html;
    balancePools();
    fitRichSlots();
    fitTextLabels();

    checkCompletions();
  }

  /* Récompenses visuelles : on fête les lignes qui VIENNENT d'être
     complétées (transition depuis l'affichage précédent) — pas les lignes
     déjà complètes au chargement, ni un simple re-rendu. Appelé après
     chaque changement de placement (dépôt complet comme partiel). */
  function checkCompletions() {
    if (!board) return;
    const rows = App.state.rows();
    const mods = assocMods();
    const completedNow = [];
    for (let r = 0; r < rows.length; r++) {
      if (mods.every((m) => occupantOf(m.id, r))) completedNow.push(r);
    }
    if (completedPrev !== null) {
      /* La récompense visuelle est désormais DÉCLENCHÉE PAR L'ACTION qui
         rapporte des points (performDrop : comparaison avant/après) — pas
         par la complétion d'une ligne. Une ligne complétée sans point ne
         déclenche donc rien. */
      if (rows.length && completedNow.length === rows.length &&
          completedPrev.length < rows.length) {
        /* Le score du tableau est figé DÈS la complétion (pas seulement au
           clic sur « Tableau suivant ») : le fichier de résultats contient
           ainsi toujours le détail des tableaux précédents, même si l'élève
           passe par un chemin inattendu. */
        tableCompleted();
      }
    }
    completedPrev = completedNow;
    syncNavButtons();
  }

  /* Agencement exact d'une ligne de référence réalisé sur la ligne du
     plateau d'index i : chaque module à associer a un élément déposé,
     et tous ces éléments appartiennent à cette même ligne de référence.
     La position n'importe pas : l'élève peut réaliser cet agencement sur
     n'importe quelle ligne du plateau. */
  function rowArrangementPresent(rowIndex, rowId) {
    return assocMods().every((m) => {
      const key = occupantOf(m.id, rowIndex);
      return !!key && String(board.items[key].rowId) === String(rowId);
    });
  }

  /* Contenu du panneau : valide s'il est défini (un seul contenu par module). */
  function infoDataOf(m) {
    const type = App.schema.Types[m.kind];
    return (type && m.data != null && type.validate(m.data)) ? m.data : null;
  }

  /* Titre affiché quand le prof choisit « seulement le titre ». */
  function infoTitleOf(m) {
    const v = infoDataOf(m);
    const t = v == null ? '' : (typeof v === 'string' ? v : String(v.title || v.caption || ''));
    return (App.utils.stripHtml(t) || modLabel(m)).slice(0, 80);
  }

  /* Condition « consultation » : tous les éléments des modules cochés
     (verrouillage pédagogique) ont été ouverts par l'élève. */
  function infoDepsViewed(m) {
    if (!m.unlockAfter || !m.unlockAfter.length) return true;
    return m.unlockAfter.every((depId) => {
      const keys = (board && board.keys[depId]) || [];
      const set = viewed[depId];
      return keys.length === 0 || (!!set && keys.every((k) => set.has(k)));
    });
  }

  /* Condition d'apparition d'un module informatif : l'agencement exact des
     éléments de l'UNE des lignes pointées par le prof est réalisé par
     l'élève — sur n'importe quelle ligne du plateau — et/ou éléments
     consultés. Sans condition : toujours. */
  function infoVisible(m) {
    if (!infoDepsViewed(m)) return false;
    const reveal = Array.isArray(m.revealRows) ? m.revealRows : [];
    if (!reveal.length) return true;
    const rows = App.state.rows();
    return reveal.some((rid) =>
      rows.some((_, i) => rowArrangementPresent(i, rid)));
  }

  function renderInfoSidebars() {
    const infos = infoMods().filter((m) => infoVisible(m) && infoDataOf(m));
    /* Disposition choisie par le prof : réglage PAR PANNEAU (⚙ du tiroir
       « Infos » — infoColsLeft / infoColsRight), avec repli sur l'ancien
       réglage global infoCols. 1 = empilés (défaut), 2 ou 3 par ligne. */
    const lay = cfg().layout || {};
    const colOf = (side) => {
      const v = side === 'right' ? lay.infoColsRight : lay.infoColsLeft;
      const n = Number(v === undefined ? lay.infoCols : v);
      return (n === 2 || n === 3) ? n : 1;
    };

    [['left', $('#s-info-left')], ['right', $('#s-info-right')]].forEach(([side, el]) => {
      const infoCols = colOf(side);
      const html = infos.filter((m) => m.zone === side).map((m) => {
        const type = App.schema.Types[m.kind];
        const head = '<div class="info-module"><h4>' + esc(modLabel(m)) + '</h4>';
        if (m.infoMode === 'title') {
          const dv = infoDataOf(m);
          /* Texte enrichi SANS titre : aucune étiquette dans le panneau (ni titre de repli,
             ni nom du module). */
          if (m.kind === 'richtext' && !(dv && dv.title && App.utils.stripHtml(String(dv.title)).trim())) return '';
          /* Étiquette = bandeau coloré, texte lisible (contraste automatique). */
          const tc = (dv && dv.titleColor && /^#[0-9a-fA-F]{3,8}$/.test(dv.titleColor))
            ? ' style="background:' + esc(dv.titleColor) + ';color:' + esc(App.utils.contrastText(dv.titleColor)) + ';border-color:' + esc(dv.titleColor) + '"' : '';
          return head +
            '<button type="button" class="info-title-link info-item-clickable" data-info-module="' + esc(m.id) + '"' + tc +
            ' title="Afficher en grand">' + esc(infoTitleOf(m)) + '</button></div>';
        }
        const rendered = type.render(m.data, { key: 'info_' + m.id, static: true });
        if (!m.clickable) return head + rendered + '</div>';
        return '<div class="info-item-clickable" data-info-module="' + esc(m.id) +
          '" role="button" tabindex="0" title="Afficher en grand">' + rendered + '</div>';
      }).join('');
      el.innerHTML = html;
      el.dataset.cols = String(infoCols);
      el.hidden = !html;
      /* Aspect du panneau (⚙ du tiroir « Infos ») : fond (avec transparence
         possible) et contour, réglés par panneau (suffixe Left / Right). */
      const bgKey = side === 'right' ? 'infoBgRight' : 'infoBgLeft';
      const bwKey = side === 'right' ? 'infoBorderWRight' : 'infoBorderWLeft';
      const bcKey = side === 'right' ? 'infoBorderCRight' : 'infoBorderCLeft';
      const decls = [];
      const bg = lay[bgKey];
      if (bg === 'none') decls.push('background:transparent');
      else if (bg) decls.push('background:' + bg);
      if (lay[bwKey] !== undefined) {
        const bw = Math.max(0, Math.floor(Number(lay[bwKey]) || 0));
        if (bw >= 1) decls.push('border:' + bw + 'px solid ' + (lay[bcKey] || '#e2e8f0'));
        else decls.push('border:none');
      }
      el.style.cssText = decls.join(';');
    });
  }

  function updateSaveButton() {
    $('#s-save').disabled = !(board && board.total > 0 && board.placed === board.total);
  }

  /* Module d'information cliquable : fenêtre adaptée au contenu
     (texte agrandi, image agrandie, média lisible… ). */
  function openInfoModal(moduleId) {
    const m = infoMods().find((x) => String(x.id) === String(moduleId));
    if (!m) return;
    /* Verrou « mot de passe » : la fenêtre de saisie s'ouvre d'abord ;
       le contenu ne s'affiche qu'après la bonne clé. */
    if (m.password && !pwOk[m.id]) {
      openPasswordModal(m.id, () => openInfoModal(moduleId));
      return;
    }
    const v = infoDataOf(m);
    const type = App.schema.Types[m.kind];
    if (!type || !v) return;

    if (m.kind === 'image') {
      withOpts(m.modalOpts, () => App.modal.openImage(App.media.resolve(v.src), v.caption || modLabel(m)));
      return;
    }

    let body = '';
    if (m.kind === 'richtext') {
      body = '<div class="modal-rich"' + (App.schema.Types.richtext.contentStyleOf ? App.schema.Types.richtext.contentStyleOf(v) : '') + '>' +
        App.utils.resolveMediaInHtml(v.html || '') + '</div>';
    } else if (m.kind === 'text') {
      body = '<p class="modal-info-text">' + esc(v) + '</p>';
    } else if (m.kind === 'audio' || m.kind === 'video' || m.kind === 'url') {
      body = (m.kind === 'audio'
        ? '<audio controls src="' + esc(App.media.resolve(v.src)) + '" style="width:100%"></audio>'
        : m.kind === 'video'
          ? '<video controls src="' + esc(App.media.resolve(v.src)) + '" style="width:100%;max-height:60vh"></video>'
          : '<iframe class="modal-web-frame" src="' + esc(v.src) + '" sandbox="allow-scripts allow-same-origin"></iframe>') +
        (m.kind === 'url' && v && v.src ? App.utils.webFrameBar(v.src) : '') +
        (v.html ? '<div class="modal-rich" style="margin-top:.75rem">' + App.utils.resolveMediaInHtml(v.html) + '</div>' : '');
    } else if (typeof type.open === 'function') {
      withOpts(m.modalOpts, () => type.open(v));
      return;
    }
    const richPlain = (m.kind === 'richtext' && v && v.title)
      ? String(App.utils.stripHtml(String(v.title))).trim() : '';
    /* Texte enrichi sans titre : fenêtre SANS étiquette de titre. */
    const infoTitle = (m.kind === 'richtext') ? richPlain : modLabel(m);
    /* Titre enrichi dans la fenêtre de lecture : mise en forme reprise
       (modalTitleHtml retire les couleurs inline si le bandeau est coloré). */
    const titleHtml = (m.kind === 'richtext' && richPlain &&
      typeof App.schema.Types.richtext.modalTitleHtml === 'function')
      ? App.schema.Types.richtext.modalTitleHtml(v) : '';
    App.modal.open({ title: infoTitle, titleHtml, html: body || '<p>—</p>', wide: m.kind === 'url',
      titleColor: (m.kind === 'richtext' && v && v.titleColor) || '', modalOpts: m.modalOpts,
      layout: (m.kind === 'richtext' && v) ? v.layout : undefined });
    /* Un panneau d'information peut lui aussi porter des questions. */
    injectQuestionsBadge(m.id, null);
  }

  /* =========================================================
     FONCTION CACHÉE : œil + touche V (bien placer) / R (au hasard)
     L'état des touches est suivi en continu ; cliquer le bouton œil
     d'un module pendant que V (ou R) est enfoncée place automatiquement
     les éléments de sa réserve sur le plateau : au bon endroit avec une
     petite animation de « vol » (V), ou répartis au hasard dans les
     lignes (R). La fenêtre agrandie n'est pas ouverte/fermée.
     ========================================================= */
  const hiddenKeys = new Set();
  const trackHiddenKeys = (down) => (e) => {
    const k = (e.key || '').toLowerCase();
    if (k === 'v' || k === 'r') {
      if (down) hiddenKeys.add(k); else hiddenKeys.delete(k);
    }
  };

  function poolItemEl(moduleId, key) {
    return root.querySelector('#pool-' + cssId(moduleId) +
      ' [data-item-key="' + cssId(key) + '"]');
  }

  function slotElAt(moduleId, rowIndex) {
    return root.querySelector('.slot[data-slot-module="' + cssId(moduleId) +
      '"][data-row="' + rowIndex + '"]');
  }

  /* Petit clone « volant » : l'étiquette semble être draguée de la
     réserve jusqu'à sa case. */
  function flyClone(itemEl, toRect, duration) {
    return new Promise((resolve) => {
      const from = itemEl.getBoundingClientRect();
      if (!from.width || !from.height) { resolve(); return; }
      const clone = itemEl.cloneNode(true);
      clone.classList.add('fly-clone');
      clone.style.position = 'fixed';
      clone.style.left = from.left + 'px';
      clone.style.top = from.top + 'px';
      clone.style.width = from.width + 'px';
      clone.style.height = from.height + 'px';
      clone.style.margin = '0';
      document.body.appendChild(clone);
      const dx = toRect.left - from.left;
      const dy = toRect.top - from.top;
      const sx = from.width ? toRect.width / from.width : 1;
      const sy = from.height ? toRect.height / from.height : 1;
      if (!clone.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        clone.remove(); resolve(); return;
      }
      const anim = clone.animate([
        { transform: 'translate(0,0) scale(1,1)' },
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')' }
      ], { duration: duration, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' });
      const finish = () => { if (clone.parentNode) clone.remove(); resolve(); };
      anim.onfinish = finish;
      anim.oncancel = finish;
    });
  }

  let autoPlacing = false;
  async function autoPlacePool(moduleId, mode) {
    if (autoPlacing) return;
    const keys = (board.keys[moduleId] || []).slice();
    if (!keys.length) return;
    autoPlacing = true;
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    try {
      const rows = App.state.rows();
      if (mode === 'v') {
        /* Chaque étiquette de la réserve rejoint SA case (celle de sa
           ligne de référence), l'une après l'autre, en « volant ». */
        for (const key of keys) {
          if (board.placement[key] !== null) continue;
          const item = board.items[key];
          const idx = rows.findIndex((r) => String(r.id) === String(item.rowId));
          const slotEl = idx >= 0 ? slotElAt(moduleId, idx) : null;
          const itemEl = poolItemEl(moduleId, key);
          if (!slotEl || !itemEl) continue;
          await flyClone(itemEl, slotEl.getBoundingClientRect(), 190);
          performDrop(key, slotEl);
          await wait(40);
        }
      } else {
        /* Au hasard : les étiquettes restées dans la réserve sont
           réparties dans les cases libres, dans un ordre mêté. */
        const unplaced = keys.filter((k) => board.placement[k] === null);
        for (let i = unplaced.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const t = unplaced[i]; unplaced[i] = unplaced[j]; unplaced[j] = t;
        }
        const empty = [];
        rows.forEach((r, i) => { if (occupantOf(moduleId, i) === null) empty.push(i); });
        for (let i = empty.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const t = empty[i]; empty[i] = empty[j]; empty[j] = t;
        }
        for (let n = 0; n < unplaced.length; n++) {
          const key = unplaced[n];
          const itemEl = poolItemEl(moduleId, key);
          let slotEl = empty[n] != null ? slotElAt(moduleId, empty[n]) : null;
          if (!slotEl) {
            /* Plus de case libre : échange avec une case occupée au hasard. */
            const occ = rows.map((r, i) => i).filter((i) => occupantOf(moduleId, i) !== null);
            if (!occ.length) break;
            slotEl = slotElAt(moduleId, occ[Math.floor(Math.random() * occ.length)]);
          }
          if (!slotEl || !itemEl) continue;
          await flyClone(itemEl, slotEl.getBoundingClientRect(), 170);
          performDrop(key, slotEl);
          await wait(30);
        }
      }
    } finally {
      autoPlacing = false;
    }
  }

  /* =========================================================
     AGRANDISSEMENT ANIMÉ D'UN MODULE (bouton œil)
     ========================================================= */
  function onModuleExpandClick(e) {
    const nav = e.target.closest('.module-nav');
    if (nav) {
      if (!nav.disabled) navigateExpanded(nav.dataset.navDir === 'prev' ? -1 : 1);
      return;
    }
    const button = e.target.closest('.module-preview-open');
    if (!button || button.disabled) return;
    const id = button.dataset.previewModule;
    /* Fonction cachée : œil + V = tout bien placer (animé),
       œil + R = répartition au hasard. */
    if (hiddenKeys.has('v')) { autoPlacePool(id, 'v'); return; }
    if (hiddenKeys.has('r')) { autoPlacePool(id, 'r'); return; }
    if (expandedModuleId === id) closeExpandedModule();
    else expandModule(id);
  }

  /* Navigation ‹ › entre les modules dans la vue agrandie ;
     on saute les modules verrouillés et on boucle. */
  function navigateExpanded(dir) {
    const mods = assocMods();
    if (!expandedModuleId || mods.length < 2) return;
    const i = mods.findIndex((m) => m.id === expandedModuleId);
    for (let step = 1; step <= mods.length; step++) {
      const cand = mods[((i + dir * step) % mods.length + mods.length) % mods.length];
      if (moduleState[cand.id] && !moduleState[cand.id].locked) {
        expandModule(cand.id);
        return;
      }
    }
  }

  function animateRect(el, from, to) {
    if (!el.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const sx = to.width ? from.width / to.width : 1;
    const sy = to.height ? from.height / to.height : 1;
    el.animate([
      { transformOrigin: 'top left',
        transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${sx}, ${sy})` },
      { transformOrigin: 'top left', transform: 'none' }
    ], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  function toggleExpanded(col, expand) {
    const zone = $('#s-pools-zone');
    const before = col.getBoundingClientRect();
    col.classList.toggle('is-expanded', expand);
    zone.classList.toggle('has-expanded-module', expand);
    if (expand) col.style.maxHeight = '';
    // L'affichage des flèches est piloté ici (et non par la feuille de
    // style) : elles apparaissent ainsi même avec un CSS non à jour.
    col.querySelectorAll('.module-nav').forEach((n) => {
      n.style.display = expand ? 'flex' : 'none';
    });
    animateRect(col, before, col.getBoundingClientRect());
    updatePreviewButtons();
  }

  function expandModule(moduleId) {
    const btn = root.querySelector('[data-preview-module="' + cssId(moduleId) + '"]');
    const col = btn && btn.closest('.pool-col');
    if (!col) return;
    if (expandedModuleId) closeExpandedModule();
    expandedModuleId = moduleId;
    toggleExpanded(col, true);
    updatePreviewButtons();
  }

  function closeExpandedModule() {
    const col = $('#s-pools-zone .pool-col.is-expanded');
    expandedModuleId = null;
    if (col) toggleExpanded(col, false);
    updatePreviewButtons();
  }

  function updatePreviewButtons() {
    root.querySelectorAll('.module-nav').forEach((nav) => {
      nav.disabled = expandedModuleId ? false : true;
    });
    root.querySelectorAll('.module-preview-open').forEach((button) => {
      const id = button.dataset.previewModule;
      const locked = !!(moduleState[id] && moduleState[id].locked);
      const active = id === expandedModuleId;
      button.disabled = locked;
      button.setAttribute('aria-pressed', String(active));
      button.title = locked ? 'Module verrouillé' : (active ? 'Réduire le module' : 'Agrandir le module');
    });
  }

  function balancePools() {
    const zone = $('#s-pools-zone');
    zone.classList.toggle('has-expanded-module', !!expandedModuleId);
    const col = zone.querySelector('.pool-col.is-expanded');
    if (col) col.style.maxHeight = Math.max(180, Math.floor(zone.clientHeight - 8)) + 'px';
    else zone.querySelectorAll('.pool-col').forEach((c) => { c.style.maxHeight = ''; });
  }

  /* Textes enrichis déposés sur le plateau : la case garde la taille qu'elle
     aurait SANS le texte long — c'est le TEXTE qui rétrécit (zoom
     progressif) pour que la même quantité d'infos reste visible, en plus
     petit. Hauteur de référence = les autres cases de la ligne (ou la
     hauteur standard d'une case vide). */
  /* =========================================================
     AJUSTEMENT AUTOMATIQUE DES ÉTIQUETTES TEXTE
     Si le contenu d'une étiquette (ex. « 1846 », « -150 ») dépasse de
     sa boîte — case du plateau trop étroite, bac en colonne latérale,
     taille de police imposée par le prof… — on réduit la police par
     petits paliers jusqu'à ce que le texte tienne DANS l'étiquette.
     Le centrage (flex) est conservé : le texte rétréci reste centré.
     Sans débordement, on ne touche à rien (police CSS habituelle).
     ========================================================= */
  function fitTextLabels(scope) {
    const base = scope || root || document;
    /* Étiquettes TEXTE (tous emplacements) + étiquettes ENRICHIES des
       réserves : ces dernières étaient totalement ignorées — leur titre
       (mise en forme propre du prof, souvent plus grande) et les longues
       lignes de leur contenu pouvaient toucher, voire dépasser, les bords
       de l'étiquette sans jamais être corrigés. */
    base.querySelectorAll('.item-text, .pool .item-info').forEach((el) => {
      /* Repartir de zéro : taille de base de l'étiquette ET tailles inline
         d'origine des éléments internes réduites lors d'un passage antérieur. */
      el.style.fontSize = '';
      el.querySelectorAll('[data-fit-orig]').forEach((k) => {
        if (k.dataset.fitOrig) k.style.fontSize = k.dataset.fitOrig;
        else k.style.removeProperty('font-size');
        k.removeAttribute('data-fit-orig');
      });
      const item = el.closest('.item');
      const box = item && item.parentElement;
      if (!box) return;
      /* Vue cachée : toutes les mesures valent 0, on ne décide rien
         (l'ajustement est relancé au rendu suivant / au redimensionnement). */
      if (!box.offsetWidth && !box.offsetHeight) return;
      const cs = window.getComputedStyle(el);
      let size = parseFloat(cs.fontSize);
      if (!isFinite(size) || size <= 0) size = 16;   // valeur de repli (mesure indisponible)
      const px = (v) => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
      /* Largeur DISPONIBLE à l'intérieur de l'étiquette (sans les marges internes) */
      const availW = () => el.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight);
      /* Mesure RÉELLE de TOUTES les lignes de texte (titre enrichi ET contenu).
         Le Range voit même un texte qui ne déborde que DANS les marges
         internes (jusqu'au contour, typique des cellules étroites) —
         là où scrollWidth/clientWidth ne détectent rien. */
      const textRects = () => {
        try {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects();
        } catch (e) { return null; }
      };
      const widest = () => {
        const rects = textRects();
        if (!rects) return 0;
        let w = 0;
        for (const r of rects) { if (r && r.width > w) w = r.width; }
        return w;
      };
      /* Détection FINE du débordement — on ne réduit que si c'est vraiment
         nécessaire, pour ne pas nuire à la lisibilité :
         - largeur : la plus large ligne mesurée dépasse l'espace disponible
           (au-delà de 0,5 px) ; un texte qui affleure n'est pas rogné ;
         - hauteur : uniquement le débordement RÉEL de la mise en page. */
      const deborde = () => {
        const w = widest();
        if (w > availW() + 0.5) return true;
        return el.scrollWidth > el.clientWidth + 0.5 ||
               el.scrollHeight > el.clientHeight + 0.5;
      };
      /* Mesure du plus long MOT (mot à mot via Range) : c'est lui qui
         décide des césures. Un mot plus large que l'espace disponible sera
         coupé par « break-word » — parfois en ne renvoyant qu'une toute
         petite fin de mot à la ligne (ex. une seule lettre). */
      const longestWordPx = () => {
        /* Mesure INTRINSÈQUE du plus long mot (indépendante des coupures
           déjà appliquées par le navigateur), PAR NŒUD TEXTE : chaque mot
           est mesuré avec la police qui le rend RÉELLEMENT (taille, graisse,
           italique), pas avec celle de l'étiquette entière. Avant, un mot
           placé dans un titre enrichi plus grand, ou simplement un texte en
           gras mesuré sans sa graisse (le raccourci « font » est vide dans
           certains navigateurs, et le repli oubliait font-weight), paraissait
           « petit » à la mesure alors qu'il débordait — le « u » de
           « Fontainebleau » restait alors seul à la ligne. */
        try {
          const cv = document.createElement('canvas');
          const ctx = cv.getContext && cv.getContext('2d');
          if (!ctx || !ctx.measureText) return 0;
          const pxOf = (v) => { const n = parseFloat(v); return isFinite(n) && n > 0 ? n : 0; };
          let best = 0;
          const measureNode = (node) => {
            const txt = node.nodeValue || '';
            if (!/\S/.test(txt)) return;
            const host = node.parentElement || el;
            /* Styles recalculés à CHAQUE mesure (la taille de l'étiquette
               change à chaque tour de boucle) : un instantané pris au début
               donnerait une police périmée. */
            const ecs = window.getComputedStyle(el);
            /* Police effective du nœud : calculée sur son porteur ; si elle
               n'est pas résolue (taille absente), repli sur la police de
               l'étiquette elle-même. */
            const hcs = (host !== el) ? window.getComputedStyle(host) : ecs;
            let sz = pxOf(hcs.fontSize);
            let wg = hcs.fontWeight, stl = hcs.fontStyle, fam = hcs.fontFamily;
            if (!sz) {
              sz = pxOf(ecs.fontSize) || 16;
              wg = wg || ecs.fontWeight; stl = stl || ecs.fontStyle; fam = fam || ecs.fontFamily;
            }
            /* Police composée EN ENTIER (graisse + italique + taille + famille) :
               plus de dépendance au raccourci « font », qui oublie la graisse
               quand il doit être reconstruit — un mot gras était alors mesuré
               trop étroit et la coupe restait moche. */
            ctx.font = (wg || '400') + ' ' + (stl || 'normal') + ' ' + sz + 'px ' + (fam || 'sans-serif');
            const re = /\S+/g; let m;
            while ((m = re.exec(txt))) {
              const wd = ctx.measureText(m[0]).width;
              if (wd > best) best = wd;
            }
          };
          if (document.createTreeWalker) {
            const walker = document.createTreeWalker(el, window.NodeFilter ? window.NodeFilter.SHOW_TEXT : 4, null, false);
            let n;
            while ((n = walker.nextNode())) measureNode(n);
          } else {
            measureNode({ nodeValue: el.textContent, parentElement: el });
          }
          return best;
        } catch (e) { return 0; }   // mesure indisponible : aucune césure détectée
      };
      /* Réduit aussi chaque élément interne qui porte SA PROPRE taille
         absolue (titre enrichi mis en forme par le prof, en px/rem…) :
         sinon la taille de l'étiquette baisse, mais le titre à taille
         fixe continuait de déborder. La taille d'origine est mémorisée
         pour revenir en arrière au passage suivant. */
      const scaleInner = (ratio) => {
        el.querySelectorAll('[style]').forEach((k) => {
          const cur = (k.style.getPropertyValue('font-size') || '').trim();
          const m = cur.match(/^([\d.]+)([a-z%]*)$/i);
          if (!m) return;
          const unit = (m[2] || 'px').toLowerCase();
          if (unit === 'em' || unit === '%') return;   // relative : suit déjà la base
          const val = parseFloat(m[1]);
          if (!isFinite(val) || val <= 0) return;
          if (k.dataset.fitOrig === undefined) k.dataset.fitOrig = cur;
          k.style.fontSize = (val * ratio).toFixed(2) + unit;
        });
      };
      /* Réduction AU JUSTE : on cible directement la plus grande police qui
         tient (cible proportionnelle à la plus large ligne mesurée), puis
         on vérifie — le texte reste aussi grand que possible, lisible. */
      let guard = 12;
      while (guard-- > 0 && deborde()) {
        const w = widest();
        const target = availW();
        let next = null;
        if (w > target && w > 0) next = size * (target / w) * 0.98;
        if (next == null) next = size * 0.9;
        next = Math.max(9, next);
        if (next >= size) break;
        const ratio = next / size;
        size = next;
        el.style.fontSize = size.toFixed(1) + 'px';
        scaleInner(ratio);
      }
      /* Césures équilibrées : si un mot doit quand même être coupé, on
         essaie d'abord de le faire tenir ENTIER en réduisant encore un
         PEU (au total jamais plus de ~25 % : la lisibilité prime). Si le
         mot est vraiment trop long pour la cellule, on garde la taille
         « au juste » — la coupe est alors harmonisée par le navigateur :
         vraie césure française avec trait d'union (hyphens:auto,
         hyphenate-limit-chars) et lignes équilibrées (text-wrap:balance,
         cf. styles.css). */
      /* Césures : dernier recours. Tant qu'un mot ne tient pas ENTIER, on
         continue de réduire (plafond 25 % supprimé : il laissait des fins
         de mot orphelines comme le « u » de « Fontainebleau ») jusqu'au
         plancher de lisibilité 9 px ; au-delà, la césure française
         (hyphens:auto, limites 6/3/3) prend le relais. */
      let tguard = 16;
      while (tguard-- > 0) {
        const lw = longestWordPx();
        if (!lw || lw <= availW() + 0.5) break;
        /* Viser JUSTE : taille proportionnelle à ce qui dépasse (au lieu
           d'une réduction aveugle de 5 % à chaque tour), pour ne pas
           rapetisser le texte plus que nécessaire. */
        const trial = Math.max(9, size * (availW() / lw) * 0.98);   // plancher de lisibilité
        if (trial >= size) break;   // plancher atteint : on garde la césure
        const ratio = trial / size;
        size = trial;
        el.style.fontSize = size.toFixed(1) + 'px';
        scaleInner(ratio);
      }
    });
  }
  S.fitTextLabels = fitTextLabels;   // exposé pour les tests
  S.itemHtml = itemHtml;             // exposé pour les tests

  function fitRichSlots() {
    document.querySelectorAll('#board .row').forEach((row) => {
      try { fitRichRow(row); } catch (err) {
        /* Jamais de texte invisible : en cas d'incident, on lève la mesure. */
        row.querySelectorAll('.slot-noflow').forEach((s) => s.classList.remove('slot-noflow'));
      }
    });
  }
  function fitRichRow(row) {
    {
      const slots = [...row.querySelectorAll('.slot')];
      const richSlots = slots.filter((s) => s.querySelector('.item[data-item-type="richtext"]'));
      if (!richSlots.length) return;

      /* Repartir de zéro : annuler les bornes posées au rendu précédent. */
      slots.forEach((s) => { s.style.height = ''; });
      richSlots.forEach((s) => {
        const it = s.querySelector('.item[data-item-type="richtext"]');
        if (it) { it.style.zoom = ''; it.style.height = ''; it.style.overflow = ''; }
      });

      /* Mesurer la hauteur de référence : le contenu riche est sorti du flux
         pendant la mesure pour ne pas gonfler la ligne. */
      richSlots.forEach((s) => s.classList.add('slot-noflow'));
      const others = slots.filter((s) => !s.classList.contains('slot-noflow'));
      let base;
      if (others.length) {
        base = Math.max.apply(null, others.map((s) => s.offsetHeight));
      } else {
        base = Math.max.apply(null, richSlots.map((s) => s.offsetHeight));
      }
      base = Math.max(base, 88);   // hauteur minimale d'une case (.slot)

      richSlots.forEach((s) => {
        s.classList.remove('slot-noflow');
        s.style.height = base + 'px';
        const it = s.querySelector('.item[data-item-type="richtext"]');
        if (!it) return;
        it.style.height = '100%';
        it.style.overflow = 'hidden';
        let guard = 26;
        while (it.scrollHeight > it.clientHeight + 1 && guard > 0) {
          const z = parseFloat(it.style.zoom || '1');
          const next = Math.max(0.45, z * 0.92);
          if (next === z) break;
          it.style.zoom = String(next);
          guard--;
        }
        /* Texte encore trop grand au zoom minimal : il défile au lieu d'être coupé. */
        if (it.scrollHeight > it.clientHeight + 1) it.style.overflow = 'auto';
        it.style.visibility = 'visible';
      });
    }
  }

  /* =========================================================
     DRAG & DROP
     ========================================================= */
  function onPointerDown(e) {
    const itemEl = e.target.closest('.item');
    if (!itemEl || !root.contains(itemEl) || itemEl.closest('.info-sidebar')) return;
    if (e.button !== 0 || drag) return;

    const key = itemEl.dataset.itemKey;
    const item = board && board.items[key];
    if (!item) return;
    const lock = moduleState[item.moduleId];
    if (lock && lock.locked) return;

    e.preventDefault();
    drag = {
      key, itemEl, pointerId: e.pointerId,
      startX: e.clientX, startY: e.clientY,
      offsetX: 0, offsetY: 0, dragging: false, ghost: null
    };
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
  }

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;

  if (!drag.dragging) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
    startVisualDrag(e);
  }

  lastMove = { x: e.clientX, y: e.clientY };

  // Déplacement du fantôme et détection de la cible :
  // une seule mise à jour par frame.
  if (!moveFrame) {
    moveFrame = requestAnimationFrame(() => {
      moveFrame = 0;

      if (!drag || !drag.dragging || !lastMove) return;

      moveGhost(lastMove);
      highlight(lastMove.x, lastMove.y);
    });
  }
}

function startVisualDrag(e) {
  const rect = drag.itemEl.getBoundingClientRect();

  // Le fantôme ne doit jamais dépasser la largeur du panneau qui
  // accueillera l'élément (case du plateau) : même quand une réserve
  // n'a plus qu'un ou deux objets immenses, il reste manipulable
  // et le pointeur reste bien dessus.
  const slot = root.querySelector('.slot[data-slot-module="' + cssId(board.items[drag.key].moduleId) + '"]');
  const slotW = slot ? slot.getBoundingClientRect().width : 0;
  const ghostW = Math.min(rect.width, 280, slotW > 40 ? slotW : Infinity);

  const ghost = drag.itemEl.cloneNode(true);
  ghost.classList.add('item-ghost');
  /* Le repère « ? » reste sur l'élément : jamais sur le fantôme. */
  ghost.classList.remove('has-q');
  ghost.querySelectorAll('.item-qmark').forEach((n) => n.remove());

  // La miniature ne doit jamais intercepter la souris :
  // sinon, la case de dépôt ne peut plus être détectée.
  ghost.style.pointerEvents = 'none';

  const img = ghost.querySelector('img');
  if (img) {
    img.setAttribute('draggable', 'false');
    img.setAttribute('decoding', 'async');
    img.style.pointerEvents = 'none';
  }

  // Fantôme borné : même quand l'objet occupe toute la ligne,
  // la miniature reste manipulable.
  ghost.style.width = ghostW + 'px';
  ghost.style.height = rect.height + 'px';

  document.body.appendChild(ghost);

  // Le point du fantôme qui suit la souris est borné au fantôme :
  // sur un bouton géant, le pointeur ne « décolle » plus de la vignette.
  drag.offsetX = Math.min(Math.max(drag.startX - rect.left, 0), Math.max(0, ghostW - 12));
  drag.offsetY = Math.min(Math.max(drag.startY - rect.top, 0), Math.max(0, rect.height - 12));
  drag.ghost = ghost;
  drag.dragging = true;

  drag.itemEl.classList.add('item-dragging');

  moveGhost(e);
}

function moveGhost(position) {
  if (!drag || !drag.ghost || !position) return;

  // Accepte soit un événement (clientX/clientY),
  // soit l'objet lastMove (x/y).
  const x = position.clientX !== undefined ? position.clientX : position.x;
  const y = position.clientY !== undefined ? position.clientY : position.y;

  drag.ghost.style.transform =
    `translate(${x - drag.offsetX}px, ${y - drag.offsetY}px) rotate(-2deg)`;
}
  

function dropTargetAt(x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    // Ignore la miniature de glisser-déposer.
    if (drag && drag.ghost && (el === drag.ghost || drag.ghost.contains(el))) {
      continue;
    }

    const t = el.closest('.slot, .pool');

    if (t && root.contains(t)) {
      return t;
    }
  }

  return null;
}

  function highlight(x, y) {
    const t = dropTargetAt(x, y);
    if (t === hoverEl) return;               // DOM touché uniquement si la cible change
    if (hoverEl) hoverEl.classList.remove('drop-hover');
    hoverEl = t;
    if (t) t.classList.add('drop-hover');
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const current = drag;
    const target = current.dragging ? dropTargetAt(e.clientX, e.clientY) : null;
    cleanupDrag();                           // avant tout rendu : le DOM va être reconstruit
    if (!current.dragging) openItem(current.key);
    else if (target) performDrop(current.key, target);
  }

  function onPointerCancel(e) {
    if (drag && (!e || e.pointerId === drag.pointerId)) cleanupDrag();
  }

function cleanupDrag() {
  document.removeEventListener('pointermove', onPointerMove);
  document.removeEventListener('pointerup', onPointerUp);
  document.removeEventListener('pointercancel', onPointerCancel);

  if (moveFrame) cancelAnimationFrame(moveFrame);
  moveFrame = 0;

  if (hoverEl) {
    hoverEl.classList.remove('drop-hover');
    hoverEl = null;
  }

  if (drag) {
    drag.itemEl.classList.remove('item-dragging');

    if (drag.ghost) drag.ghost.remove();
  }

  drag = null;
}

  let lastDropSlot = null;

  function performDrop(key, target) {
    const item = board.items[key];
    const moduleId = target.dataset.slotModule || target.dataset.poolModule;
    if (!item || !target.isConnected || item.moduleId !== moduleId) return;

    const previousRow = board.placement[key];

    if (target.classList.contains('pool')) {
      if (previousRow === null) return;
      
      setPlacement(key, null);
      refreshDropDisplay(moduleId, null, previousRow);
      return;
    }

    const rowIndex = Number(target.dataset.row);
    if (!App.state.rows()[rowIndex]) return;
    
    const occupant = occupantOf(moduleId, rowIndex);
    if (occupant === key) return;

    /* Récompense PROPORTIONNELLE AUX POINTS GAGNÉS par cette action : on
       compare le score avant/après le dépôt. Aucun point gagné (étiquette
       seule sous le seuil, combinaison fausse…) → aucune récompense. */
    const scoreBefore = (rewardsMode() !== 'off') ? computeCurrentScore().total : null;

    lastDropSlot = target;
    setPlacement(key, rowIndex);
    
    if (occupant) { 
    setPlacement(occupant, previousRow);  
    } 
    if (scoreBefore != null) {
      const gained = computeCurrentScore().total - scoreBefore;
      /* try/catch : une défaillance de la récompense ne doit JAMAIS
         empêcher le dépôt ni geler le rafraîchissement de l'affichage. */
      if (gained > 0) { try { placementReward(target, gained); } catch (e) {} }
    }
    refreshDropDisplay(moduleId, rowIndex, previousRow);
  }

  /** Met à jour uniquement la réserve du module et les cases concernées. */
function refreshDropDisplay(moduleId, rowIndex, previousRow) {
  checkCompletions();   // le placement vient d'être mis à jour : fêter si besoin
  const m = assocMods().find((x) => x.id === moduleId); 
  const pool = root.querySelector(`#pool-${cssId(moduleId)}`);

  if (!pool || !m) return;

  // Reconstruit la réserve du module concerné.
  pool.innerHTML = poolHtml(moduleId);

  // Met à jour la case où l'étiquette a été déposée,
  // ainsi que la case d'où elle vient, si nécessaire.
  [rowIndex, previousRow].forEach((row) => {
    if (row === null || row === undefined) return;

    const slot = root.querySelector(
      `.slot[data-slot-module="${cssId(moduleId)}"][data-row="${row}"]`
    );

    if (!slot) return;

    const key = occupantOf(moduleId, row);

    slot.innerHTML = key ? itemHtml(key) : slotHint(m);
  });

  fitRichSlots();
  fitTextLabels();
  updateSaveButton();
  renderInfoSidebars();
}

  /* =========================================================
     OUVERTURE DES ÉLÉMENTS (simple clic)
     ========================================================= */
  /* Fait comme « vu » tous les jumeaux (contenus identiques) d'un élément :
     utile quand le prof a copié le même contenu sur plusieurs lignes —
     sinon les verrous « à ouvrir avant » ne pourraient jamais sauter. */
  function markViewedTwin(moduleId, key) {
    const set = viewed[moduleId];
    if (!set) return;
    const s = sigOf(board.items[key] ? board.items[key].value : null);
    (board.keys[moduleId] || []).forEach((k) => {
      if (board.items[k] && sigOf(board.items[k].value) === s) set.add(k);
    });
  }

  /* v149 : options d'ouverture (lecture auto, fermeture auto, durée) réglées
     par le prof sur le module — voir js/modal-options.js. */
  const modOptsOf = (moduleId) => {
    const m = cfg().modules.find((x) => String(x.id) === String(moduleId));
    return (m && m.modalOpts) || null;
  };
  const withOpts = (o, fn) => (App.modalOpts ? App.modalOpts.withOpts(o, fn) : fn());

  function openItem(key) {
    const item = board.items[key];
    const type = App.schema.Types[item.kind];
    const set = viewed[item.moduleId];
    const isNew = !!set && !set.has(key);
    if (set) markViewedTwin(item.moduleId, key);

    const el = root.querySelector('[data-item-key="' + cssId(key) + '"]');
    const run = () => {
      if (type && type.open) withOpts(modOptsOf(item.moduleId), () => type.open(item.value));
      injectModalNav(item.moduleId, key);
      injectQuestionsBadge(item.moduleId, key);
      // Le rendu n'est refait que si cette ouverture peut changer un verrou
      if (isNew && assocMods().some((m) => m.unlockAfter && m.unlockAfter.includes(item.moduleId))) {
        render();
      } else if (isNew) {
        // Un panneau d'information peut dépendre de la consultation des éléments
        const depInfo = cfg().modules.some((m) => m.role === 'informative' &&
          Array.isArray(m.unlockAfter) && m.unlockAfter.includes(item.moduleId));
        if (depInfo) renderInfoSidebars();
      }
    };

    if (el) {
      el.classList.add('item-clicked');
      setTimeout(() => { el.classList.remove('item-clicked'); run(); }, 110);
    } else {
      run();
    }
  }

  /* =========================================================
     NAVIGATION ‹ › ENTRE LES ÉLÉMENTS D'UN MÊME BAC
     Injectée dans la fenêtre de visualisation (image, son, vidéo,
     page web, cartel…) ouverte au clic sur un élément du pool.
     ========================================================= */
  function injectModalNav(moduleId, currentKey) {
    const keys = board.keys[moduleId] || [];
    if (keys.length < 2) return;
    const box = document.querySelector('#modal-root .modal-image, #modal-root .modal');
    if (!box) return;
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    const i = keys.indexOf(currentKey);
    const state = { keys, i };
    const style = 'position:absolute;top:50%;transform:translateY(-50%);width:40px;height:64px;' +
      'font-size:2.6rem;line-height:1;border:none;background:transparent;color:#64748b;' +
      'opacity:.4;cursor:pointer;z-index:20;';
    const mkBtn = (dir) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'modal-nav';
      b.dataset.itemNav = dir;
      b.textContent = dir === 'prev' ? '‹' : '›';
      b.setAttribute('aria-label', dir === 'prev' ? 'Élément précédent' : 'Élément suivant');
      b.title = b.getAttribute('aria-label');
      b.style.cssText = style + (dir === 'prev' ? 'left:.35rem' : 'right:.35rem');
      return b;
    };
    box.appendChild(mkBtn('prev'));
    box.appendChild(mkBtn('next'));
    box.querySelectorAll('.modal-nav').forEach((b) => {
      b.addEventListener('click', () => {
        const n = state.keys.length;
        state.i = ((state.i + (b.dataset.itemNav === 'prev' ? -1 : 1)) % n + n) % n;
        const k = state.keys[state.i];
        const item = board.items[k];
        const set = viewed[moduleId];
        const isNew = !!set && !set.has(k);
        if (set) markViewedTwin(moduleId, k);
        withOpts(modOptsOf(moduleId), () => App.schema.Types[item.kind].open(item.value));
        setTimeout(() => { injectModalNav(moduleId, k); injectQuestionsBadge(moduleId, k); }, 0);
        if (isNew && assocMods().some((m) => m.unlockAfter && m.unlockAfter.includes(moduleId))) {
          render();
        }
      });
    });
  }

  /* =========================================================
     QUESTIONS DANS LES FENÊTRES DE VISUALISATION
     Bouton « Question(s) » dans l'en-tête de la fenêtre (il pulse tant
     qu'aucune réponse n'a été donnée) ; la modale se rouvre pré-remplie.
     ========================================================= */
  /* Questions propres à CET élément (définies sur sa ligne) — ou null si
     l'élément doit montrer les questions générales du module. */
  function itemQuestionList(moduleId, key) {
    const item = (key && board && board.items[key]) || null;
    const row = item && App.state.rows().find((r) => String(r.id) === String(item.rowId));
    const rq = row && row.questions && row.questions[moduleId];
    return (rq && rq.length) ? rq : null;
  }
  /* Questions de CET élément : celles de sa ligne (une question différente
     par image…), sinon les questions générales du module. */
  function itemQuestions(moduleId, key) {
    const rq = key ? itemQuestionList(moduleId, key) : null;
    if (rq) return App.utils.qNormalize({ questions: rq });
    const m = cfg().modules.find((x) => String(x.id) === String(moduleId));
    return m ? App.utils.qNormalize(m) : [];
  }
  /* Clé de mémorisation des réponses : un élément portant des questions
     propres répond sous sa clé (module_ligne) ; les éléments qui montrent
     les questions GÉNÉRALES du module répondent tous sous la clé du module
     (les mêmes questions ne sont posées/comptées qu'une seule fois). */
  function qaKeyOf(moduleId, key) {
    const rq = key ? itemQuestionList(moduleId, key) : null;
    return (key && rq) ? String(key) : String(moduleId);
  }
  function qAnswered(qaKey) {
    const s = questionAnswers[qaKey];
    return !!s && Object.keys(s).length > 0;
  }

  /* Bouton « Question(s) » dans l'en-tête de la fenêtre de visualisation
     (image, cartel, son, vidéo, page web, panneau d'information…). */
  function injectQuestionsBadge(moduleId, key) {
    const qs = itemQuestions(moduleId, key);
    if (!qs.length) return;
    const qaKey = qaKeyOf(moduleId, key);
    const box = document.querySelector('#modal-root .modal-image, #modal-root .modal');
    const head = box && box.querySelector('.modal-head');
    if (!head || head.querySelector('[data-questions-badge]')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'q-badge ' + (qAnswered(qaKey) ? 'is-answered' : 'is-pending') + (key ? ' q-blink' : '');
    btn.setAttribute('data-questions-badge', qaKey);
    btn.textContent = qAnswered(qaKey) ? '❓ Répondu' : '❓ Question(s)';
    btn.title = qAnswered(qaKey) ? 'Revoir / modifier tes réponses' : 'Il y a des questions ici !';
    btn.addEventListener('click', () => openQuestionsModal(moduleId, key));
    head.insertBefore(btn, head.querySelector('.modal-close'));
  }

  /* Modale des questions : énoncés mis en forme, choix multiples cochables,
     réponses libres ; enregistrement immédiat (le résultat ne s'affiche pas
     tout de suite — il paraîtra dans le fichier de score du prof). */
  /* Fenêtre de questions : tout (énoncés, images, zones de réponse ET bouton
     d'enregistrement) tient dans la fenêtre, sans ascenseur — les images se
     réduisent, puis le texte si besoin. */
  function fitQuestionModal() {
    const modal = document.querySelector('#modal-root .modal');
    const body = modal && modal.querySelector('.modal-body');
    const form = body && body.querySelector('#q-form');
    if (!modal || !body || !form) return;
    modal.style.cssText += ';display:flex;flex-direction:column;max-height:94vh;overflow:hidden;width:min(94vw,900px);max-width:94vw';
    body.style.cssText += ';flex:1 1 auto;min-height:0;max-height:none;height:auto;overflow:hidden';
    form.style.display = 'flow-root';
    form.querySelectorAll('.modal-rich,fieldset').forEach((el) => { el.style.maxHeight = 'none'; el.style.overflow = 'visible'; });
    const medias = () => Array.from(form.querySelectorAll('img,video,iframe'));
    const fit = () => {
      const H = body.clientHeight;
      if (!H) return;
      const ms = medias();
      ms.forEach((m) => { m.style.maxWidth = '100%'; m.style.objectFit = 'contain'; if (m.tagName !== 'IFRAME') m.style.height = 'auto'; });
      let mh = H * 0.6;
      form.style.fontSize = '';
      for (let k = 0; k < 40; k++) {
        ms.forEach((m) => { m.style.maxHeight = Math.round(mh) + 'px'; });
        if (form.offsetHeight <= H) break;
        mh *= 0.9;
        if (mh < 50) break;
      }
      let fs = 100;
      while (form.offsetHeight > H && fs > 75) { fs -= 5; form.style.fontSize = fs + '%'; }
      body.style.overflowY = (form.offsetHeight > H + 1) ? 'auto' : 'hidden';   // dernier recours
    };
    modal.__fit = fit;
    fit();
    medias().forEach((m) => { if (m.tagName === 'IMG' && !m.complete) m.addEventListener('load', fit, { once: true }); });
    setTimeout(fit, 150);
    window.addEventListener('resize', function onR() { if (!document.body.contains(form)) window.removeEventListener('resize', onR); else fit(); });
  }

  /* Cœur commun : fenêtre de questions (modules, éléments de ligne,
     étapes de transition). Pré-remplie avec les réponses précédentes. */
  function openQuestionsCore(qs, qaKey, title, qRewards, opts) {
    opts = opts || {};
    if (!qs.length) return;
    /* Les questions d'une ÉTAPE de transition mémorisent leurs réponses
       dans stepAnswers (elles doivent survivre au changement de tableau). */
    const bucket = opts.step ? stepAnswers : questionAnswers;
    const saved = bucket[qaKey] || {};
    const answered = !!(saved && Object.keys(saved).length > 0);
    const body = '<form id="q-form" novalidate>' +
      qs.map((q, i) => `
        <fieldset class="module-fieldset">
          <legend>Question ${i + 1} — ${esc(String(q.points))} point${q.points > 1 ? 's' : ''}${q.type === 'choice' ? ' — plusieurs réponses possibles' : ''}</legend>
          <div class="modal-rich">${App.utils.resolveMediaInHtml(q.html)}</div>
          ${q.type === 'choice'
            ? q.options.map((o, j) => ({ o, j }))
                .filter(({ o }) => App.utils.qNormText(o.text))
                .map(({ o, j }) =>
                '<label class="inline q-opt" style="gap:.45rem; margin:.2rem 0">' +
                '<input type="checkbox" data-q-pick="' + i + ':' + j + '" data-q-i="' + i + '"> ' +
                esc(o.text) + '</label>').join('')
            : '<input type="text" class="q-free" data-q-free="' + i + '" data-q-i="' + i + '" placeholder="Ta réponse…" style="width:100%">'}
        </fieldset>`).join('') +
      '<div class="form-actions"><button type="button" class="btn primary" id="q-save">Enregistrer mes réponses</button></div>' +
      '<p class="hint" id="q-note">Tes réponses comptent pour le score final — tu pourras les modifier.' +
      (answered ? ' (réponses précédentes rechargées)' : '') + '</p></form>';
    App.modal.open({ title: title, html: body, onClose: opts.onClose });
    fitQuestionModal();
    /* Pré-remplissage avec les réponses précédentes (l'élève peut revenir). */
    const form = document.getElementById('q-form');
    qs.forEach((q, i) => {
      const prev = saved[i];
      if (prev == null) return;
      if (q.type === 'choice') {
        (Array.isArray(prev) ? prev : []).forEach((t) => {
          const norm = App.utils.qNormText(t);
          form.querySelectorAll('[data-q-pick][data-q-i="' + i + '"]').forEach((cb) => {
            const j = Number(cb.dataset.qPick.split(':')[1]);
            if (q.options[j] && App.utils.qNormText(q.options[j].text) === norm) cb.checked = true;
          });
        });
      } else {
        const inp = form.querySelector('[data-q-free][data-q-i="' + i + '"]');
        if (inp && !Array.isArray(prev)) inp.value = String(prev);
      }
    });
    document.getElementById('q-save').addEventListener('click', () => saveQuestionsCore(qs, qaKey, qRewards, opts));
  }

  /* Fenêtre d'un module / d'un élément : questions du module ou de sa ligne. */
  function openQuestionsModal(moduleId, key) {
    const m = cfg().modules.find((x) => String(x.id) === String(moduleId));
    if (!m) return;
    openQuestionsCore(itemQuestions(moduleId, key), qaKeyOf(moduleId, key),
      'Questions — ' + modLabel(m), m.qRewards);
  }

  /* Lecture du formulaire → réponses mémorisées + éventuelle récompense
     visuelle (c'est le prof qui décide : jamais / à chaque réponse /
     seulement si toutes les réponses du module sont bonnes). */
  function saveQuestionsCore(qs, qaKey, qRewards, opts) {
    if (!qs.length) return;
    const form = document.getElementById('q-form');
    if (!form) return;
    const bucket = (opts && opts.step) ? stepAnswers : questionAnswers;
    const saved = {};
    let any = false;
    let allCorrect = true;
    qs.forEach((q, i) => {
      let resp;
      if (q.type === 'choice') {
        resp = [...form.querySelectorAll('[data-q-pick][data-q-i="' + i + '"]:checked')]
          .map((cb) => (q.options[Number(cb.dataset.qPick.split(':')[1])] || {}).text || '')
          .filter((t) => App.utils.qNormText(t));
      } else {
        const inp = form.querySelector('[data-q-free][data-q-i="' + i + '"]');
        resp = inp ? inp.value : '';
      }
      const has = Array.isArray(resp) ? resp.length > 0 : String(resp).trim().length > 0;
      if (has) { saved[i] = resp; any = true; }
      if (!has || !App.utils.qCheck(q, resp).correct) allCorrect = false;
    });
    bucket[qaKey] = saved;
    if (any) {
      document.querySelectorAll('.item-qmark').forEach((el) => { if (el.getAttribute('data-qakey') === String(qaKey)) el.classList.add('is-answered'); });
    }
    const mode = qRewards || 'correct';
    if (fxEnabled() && (mode === 'answer' || (mode === 'correct' && any && allCorrect))) {
      fxShow(window.innerWidth / 2, window.innerHeight / 2, 1.1);
    }
    /* La modale reste ouverte : l'élève peut encore changer d'avis.
       Le badge « Répondu » apparaîtra à la prochaine ouverture. */
    const note = document.getElementById('q-note');
    if (note) note.textContent = '✓ Réponses enregistrées — tu peux les modifier.';
  }
  function saveQuestions(moduleId, key, qaKey) {
    const m = cfg().modules.find((x) => String(x.id) === String(moduleId));
    if (!m) return;
    saveQuestionsCore(itemQuestions(moduleId, key), qaKey, m.qRewards);
  }

  /* =========================================================
     CALCUL DES RÉSULTATS
     ========================================================= */
  /* Nom court d'une ligne de référence (fichier de résultats multi-tableaux :
     le prof n'a pas forcément ces lignes sous les yeux). */
  function rowShortName(r, mods, idx) {
    for (let i = 0; i < mods.length; i++) {
      const v = r.cells[mods[i].id];
      const s = v == null ? '' : (App.schema.Types[mods[i].kind].summary(v) || '');
      if (String(s).trim()) return String(s).slice(0, 60);
    }
    return 'Ligne ' + (idx + 1);
  }

  /* Score du TABLEAU COURANT, quel que soit son type : associations
     (barème du prof sur les lignes du plateau) ou TRI (1 point par
     élément bien placé dans son bac). Consolidation du score cumulé
     sur une séquence mélangeant les deux types. */
  function computeCurrentScore() {
    /* v134 : le BONUS DE TEMPS fait partie du score du tableau (écran de
       fin, fichier de résultats, tableaux déjà terminés). */
    const tbG = timeBonusState();
    if (App.state.tableType && App.state.tableType(App.state.tableIndex()) === 'tri') {
      const r = (App.tri && App.tri.currentResults) ? App.tri.currentResults() : { answers: [], total: 0, max: 0 };
      return { answers: [], questionItems: [], total: (r.total || 0) + tbG.bonus, max: r.max || 0, tri: true, triRes: r, timeBonus: tbG.bonus, elapsedSec: tbG.elapsed };
    }
    /* Tableau QUIZZ : 1 point par question juste (QCM exact, ou saisie
       libre avec tous les mots attendus). */
    if (App.state.tableType && App.state.tableType(App.state.tableIndex()) === 'quizz') {
      const r = (App.quizz && App.quizz.currentResults) ? App.quizz.currentResults() : { answers: [], total: 0, max: 0 };
      return { answers: [], questionItems: [], total: (r.total || 0) + tbG.bonus, max: r.max || 0, quizz: true, quizzRes: r, timeBonus: tbG.bonus, elapsedSec: tbG.elapsed };
    }
    /* Tableau PUZZLE : points par pièce bien placée + bonus si assemblé
       à temps (barème fixé par le prof dans l'atelier Puzzle). */
    if (App.state.tableType && App.state.tableType(App.state.tableIndex()) === 'puzzle') {
      const r = (App.puzzle && App.puzzle.currentResults) ? App.puzzle.currentResults() : { answers: [], total: 0, max: 0 };
      return { answers: [], questionItems: [], total: (r.total || 0) + tbG.bonus, max: r.max || 0, puzzle: true, puzzleRes: r, timeBonus: tbG.bonus, elapsedSec: tbG.elapsed };
    }
    /* Tableau MEMORY : points par paire trouvée, pénalité par erreur (barème du
       prof) + bonus de temps commun à toutes les activités. */
    if (App.state.tableType && App.state.tableType(App.state.tableIndex()) === 'memory') {
      const r = (App.memory && App.memory.currentResults) ? App.memory.currentResults() : { answers: [], total: 0, max: 0 };
      return { answers: [], questionItems: [], total: (r.total || 0) + tbG.bonus, max: r.max || 0, memory: true, memoryRes: r, timeBonus: tbG.bonus, elapsedSec: tbG.elapsed };
    }
    const a = computeAnswers();
    return { answers: a.answers, questionItems: a.questionItems,
      total: (a.total || 0) + tbG.bonus, max: a.max || 0,
      timeBonus: tbG.bonus, elapsedSec: tbG.elapsed };
  }

  /* ===== CHRONO & BONUS DE TEMPS (v134) =====
     Le prof ajoute un ou plusieurs bonus (délai en secondes + points)
     dans le tiroir « Score & récompenses ». Si le tableau est terminé
     dans le délai, les points s'ajoutent au score et déclenchent les
     récompenses visuelles comme les autres points. */
  function restartChrono() {
    tableStartTs = Date.now();
    tableDoneTs = null;
    chronoPausedAt = null;
    timeUpIdx = -1;
    unlockActivity();
    chronoIdx = App.state.tableIndex ? App.state.tableIndex() : 0;
    updateChrono();
  }
  function timeBonusState() {
    const sc = (cfg().scoring) || {};
    const list = Array.isArray(sc.timeBonuses) ? sc.timeBonuses : [];
    if (!list.length) return { bonus: 0, elapsed: 0, any: false };
    const end = tableDoneTs || Date.now();
    const elapsed = tableStartTs ? Math.max(0, (end - tableStartTs) / 1000) : 0;
    let bonus = 0;
    list.forEach((b) => {
      const sec = Number(b && b.sec) || 0;
      if (sec > 0 && elapsed <= sec) bonus += Math.max(0, Number(b && b.pts) || 0);
    });
    return { bonus: Math.round(bonus * 2) / 2, elapsed: Math.round(elapsed * 10) / 10, any: true };
  }
  /* Chrono (compte à rebours) réglé dans « Score et récompenses » : valable
     pour toutes les activités. Le PUZZLE garde son propre affichage (même
     réglage). Temps imparti écoulé → l'activité s'arrête et le score est
     enregistré. Le chrono est suspendu pendant les fenêtres de consignes. */
  let chronoPausedAt = null;
  let timeUpIdx = -1;
  let timeUpFlag = false;
  const chronoLimit = () => {
    const ch = (cfg().scoring || {}).chrono;
    return (ch && ch.on) ? Math.max(0, Math.round(Number(ch.sec) || 0)) : 0;
  };
  const isPuzzleNow = () => !!(App.state.tableType && App.state.tableType(App.state.tableIndex()) === 'puzzle');
  /* Fin de temps : l'activité est GELÉE (plus de manipulation du plateau), mais jamais par un calque
     plein écran : la barre d'outils et les boutons de navigation restent utilisables, et rien ne
     peut rester posé sur l'espace prof. Le gel ne vaut que pour la vue élève (classe sur #view-student). */
  function ensureFreezeStyle() {
    if (document.getElementById('s-timeup-style')) return;
    const st = document.createElement('style');
    st.id = 's-timeup-style';
    st.textContent =
      '#view-student.s-timeup > *:not(.view-student-layout),' +
      '#view-student.s-timeup .view-student-layout > *:not(.student-toolbar){pointer-events:none;opacity:.9}' +
      '#view-student.s-timeup .tools,#view-student.s-timeup .tools *,' +
      '#view-student.s-timeup .s-nav,#view-student.s-timeup .s-nav *{pointer-events:auto}';
    document.head.appendChild(st);
  }
  function unlockActivity() {
    timeUpFlag = false;
    const lk = document.getElementById('s-timeup-lock');     // ancien calque (versions précédentes)
    if (lk) lk.remove();
    ['.app-header', '#s-nav'].forEach((sel) => { const e = document.querySelector(sel); if (e) { e.style.position = ''; e.style.zIndex = ''; } });
    const v = document.getElementById('view-student');
    if (v) v.classList.remove('s-timeup');
  }
  function lockActivity() {
    ensureFreezeStyle();
    const v = document.getElementById('view-student');
    if (v) v.classList.add('s-timeup');
  }
  S.isTimeUp = () => !!(timeUpFlag && timeUpIdx === chronoIdx);
  function onTimeUp() {
    if (timeUpIdx === chronoIdx) return;
    timeUpIdx = chronoIdx;
    timeUpFlag = true;
    lockActivity();
    tableCompleted();                 // fige le score ; l'écran de fin s'affiche
  }
  /* Compte à rebours en GROS (même badge que le chrono du puzzle : classe
     pz-chrono), dans la marge de droite, sous l'en-tête. */
  function bigChrono() {
    let b = document.getElementById('s-chrono-big');
    if (!b) {
      b = document.createElement('div');
      b.id = 's-chrono-big';
      b.className = 'pz-chrono';
      document.body.appendChild(b);
    }
    const hd = document.querySelector('.app-header');
    const top = hd ? Math.round(hd.getBoundingClientRect().bottom) + 8 : 8;
    b.style.cssText = 'position:fixed;top:' + top + 'px;right:12px;margin:0;z-index:35;pointer-events:none';
    return b;
  }
  function updateChrono() {
    const el = document.getElementById('s-chrono');
    if (!el) return;
    const bigEl = document.getElementById('s-chrono-big');
    const sc = (cfg().scoring) || {};
    const limit = chronoLimit();
    const hasBonus = Array.isArray(sc.timeBonuses) && sc.timeBonuses.length > 0;
    const puzzleOwn = limit > 0 && isPuzzleNow();
    if (!(hasBonus || limit > 0) || puzzleOwn || !document.body.classList.contains('student-mode')) {
      el.hidden = true;
      if (bigEl) bigEl.hidden = true;
      return;
    }
    /* Pause pendant les fenêtres de consignes / présentation. */
    if (!tableDoneTs && document.getElementById('s-intro-start')) {
      if (chronoPausedAt == null) chronoPausedAt = Date.now();
    } else if (chronoPausedAt != null) {
      if (tableStartTs) tableStartTs += Date.now() - chronoPausedAt;
      chronoPausedAt = null;
    }
    el.hidden = limit > 0;           // avec un chrono : seul le gros compteur est affiché
    const end = tableDoneTs || chronoPausedAt || Date.now();
    const elapsedSec = tableStartTs ? Math.max(0, (end - tableStartTs) / 1000) : 0;
    if (limit > 0) {
      const remain = Math.max(0, Math.ceil(limit - elapsedSec));
      const mm = Math.floor(remain / 60), ss = remain % 60;
      const big = bigChrono();
      big.hidden = false;
      big.textContent = tableDoneTs
        ? (timeUpFlag ? '⏱ temps écoulé' : '⏱ terminé en ' + Math.round(elapsedSec) + ' s')
        : '⏱ ' + mm + ':' + String(ss).padStart(2, '0');
      big.classList.toggle('pz-low', !tableDoneTs && remain <= 30);
      if (!tableDoneTs && remain <= 0) onTimeUp();
      return;
    }
    if (bigEl) bigEl.hidden = true;
    el.classList.remove('pz-chrono', 'pz-low');
    const secs = Math.round(elapsedSec);
    el.textContent = tableDoneTs ? ('⏱ terminé en ' + secs + ' s') : ('⏱ ' + secs + ' s');
  }
  function startChronoTicker() {
    if (chronoTimer) return;
    chronoTimer = setInterval(updateChrono, 500);
  }

  /* Fige le score du tableau courant dans tableResults (une entrée par
     tableau, remplacée si l'élève refait le tableau). */
  function snapshotCurrentTable() {
    if (!App.state.tableCount || App.state.tableCount() <= 1) return;
    const idx = App.state.tableIndex();
    /* Tableau de TRI : 1 point par élément bien placé dans son bac. */
    if (App.state.tableType && App.state.tableType(idx) === 'tri') {
      const res = (App.tri && App.tri.currentResults) ? App.tri.currentResults() : { answers: [], total: 0, max: 0 };
      tableResults = tableResults.filter((t) => t.index !== idx);
      const tbT = timeBonusState();
      tableResults.push({
        index: idx,
        type: 'tri',
        title: (App.state.tableTitle ? App.state.tableTitle(idx) : ('Tableau ' + (idx + 1))),
        score: { total: res.total + tbT.bonus, max: res.max },
        timeBonus: tbT.bonus, elapsedSec: tbT.elapsed,
        triAnswers: res.answers || []
      });
      return;
    }
    /* Tableau QUIZZ : détail question par question (réponse donnée,
       attendue, juste ou non — les questions non notées sont listées). */
    if (App.state.tableType && App.state.tableType(idx) === 'quizz') {
      const res = (App.quizz && App.quizz.currentResults) ? App.quizz.currentResults() : { answers: [], total: 0, max: 0 };
      tableResults = tableResults.filter((t) => t.index !== idx);
      const tbQ = timeBonusState();
      tableResults.push({
        index: idx,
        type: 'quizz',
        title: (App.state.tableTitle ? App.state.tableTitle(idx) : ('Tableau ' + (idx + 1))),
        score: { total: res.total + tbQ.bonus, max: res.max },
        timeBonus: tbQ.bonus, elapsedSec: tbQ.elapsed,
        quizzAnswers: res.answers || []
      });
      return;
    }
    /* Tableau PUZZLE : pièces bien placées + bonus (détail résumé). */
    if (App.state.tableType && App.state.tableType(idx) === 'puzzle') {
      const res = (App.puzzle && App.puzzle.currentResults) ? App.puzzle.currentResults() : { answers: [], total: 0, max: 0 };
      tableResults = tableResults.filter((t) => t.index !== idx);
      const tbP = timeBonusState();
      tableResults.push({
        index: idx,
        type: 'puzzle',
        title: (App.state.tableTitle ? App.state.tableTitle(idx) : ('Tableau ' + (idx + 1))),
        score: { total: res.total + tbP.bonus, max: res.max },
        timeBonus: tbP.bonus, elapsedSec: tbP.elapsed,
        puzzleAnswers: res.answers || []
      });
      return;
    }
    /* Tableau MEMORY : paires trouvées, erreurs, pénalité + bonus (détail résumé). */
    if (App.state.tableType && App.state.tableType(idx) === 'memory') {
      const res = (App.memory && App.memory.currentResults) ? App.memory.currentResults() : { answers: [], total: 0, max: 0 };
      tableResults = tableResults.filter((t) => t.index !== idx);
      const tbM = timeBonusState();
      tableResults.push({
        index: idx,
        type: 'memory',
        title: (App.state.tableTitle ? App.state.tableTitle(idx) : ('Tableau ' + (idx + 1))),
        score: { total: res.total + tbM.bonus, max: res.max },
        timeBonus: tbM.bonus, elapsedSec: tbM.elapsed,
        memoryAnswers: res.answers || []
      });
      return;
    }
    const snap = computeAnswers();
    const mods = assocMods();
    const rows = App.state.rows();
    tableResults = tableResults.filter((t) => t.index !== idx);
    const tbA = timeBonusState();
    tableResults.push({
      index: idx,
      title: (App.state.tableTitle ? App.state.tableTitle(idx) : ('Tableau ' + (idx + 1))),
      score: { total: snap.total + tbA.bonus, max: snap.max },
      timeBonus: tbA.bonus, elapsedSec: tbA.elapsed,
      modules: mods.map((m) => ({ id: m.id, label: m.label || m.id, kind: m.kind })),
      rows: rows.map((r, i) => ({ id: r.id, name: rowShortName(r, mods, i) })),
      answers: snap.answers.map((a) => ({ rowId: a.row.id, cells: a.cells, pairs: a.pairs, correct: a.correct })),
      questionAnswers: snap.questionItems
    });
  }

  /* Scores des tableaux déjà terminés (hors tableau courant). */
  function doneTables() {
    const cur = App.state.tableIndex ? App.state.tableIndex() : 0;
    /* Uniquement les tableaux AVANT le courant : depuis la navigation
       « précédent/suivant », l'élève peut revenir en arrière, et les
       tableaux situés après seront (re)figés quand il les termine. */
    return tableResults.filter((t) => t.index < cur).sort((a, b) => a.index - b.index);
  }

  /* Le tableau courant est-il terminé ? État VIVANT (plateau rempli / tri
     entièrement posé) OU résultat déjà figé (l'élève peut avoir revu le
     tableau depuis). Sert au bouton permanent « Tableau suivant ». */
  function currentTableFinished() {
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    if ((tableResults || []).some((t) => t.index === idx)) return true;
    if (timeUpFlag && timeUpIdx === chronoIdx) return true;     // temps écoulé : « Suivant » accessible
    const type = App.state.tableType ? App.state.tableType(idx) : 'assoc';
    if (type === 'tri') return !!(App.tri && App.tri.allPlaced && App.tri.allPlaced());
    if (type === 'quizz') return !!(App.quizz && App.quizz.allAnswered && App.quizz.allAnswered());
    if (type === 'puzzle') return !!(App.puzzle && App.puzzle.isFinished && App.puzzle.isFinished());
    if (type === 'memory') return !!(App.memory && App.memory.isFinished && App.memory.isFinished());
    const rows = App.state.rows ? App.state.rows() : [];
    const mods = assocMods();
    return rows.length > 0 && mods.length > 0 &&
      rows.every((rw, r) => mods.every((m) => occupantOf(m.id, r)));
  }

  /* Affiche/actualise les boutons permanents de navigation entre tableaux :
     visibles dès la fin du premier tableau (puis toujours), « précédent »
     grisé sur le tableau 1, « suivant » grisé tant que le tableau courant
     n'est pas terminé — avec pulsation d'appel quand il devient actif. */
  function syncNavButtons() {
    const nav = document.getElementById('s-nav');
    if (!nav) return;
    const nT = App.state.tableCount ? App.state.tableCount() : 1;
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    const finalOn = !!finalOf();
    if ((!(nT > 1) && !finalOn) || !navShown) { nav.hidden = true; return; }
    nav.hidden = false;
    const prevBtn = document.getElementById('s-nav-prev');
    const nextBtn = document.getElementById('s-nav-next');
    if (prevBtn) prevBtn.disabled = idx <= 0;
    if (nextBtn) {
      const finished = currentTableFinished();
      if (!finished) navPulse = false;      // plus finable : plus d'appel
      nextBtn.disabled = !finished;
      nextBtn.textContent = (finalOn && idx >= nT - 1) ? 'Fin du parcours ▶' : 'Tableau suivant ▶';
      nextBtn.classList.toggle('s-nav-pulse', finished && navPulse);
    }
  }
  S.syncNavButtons = syncNavButtons;
  S.currentTableFinished = currentTableFinished;
  /* Navigation entre tableaux partagée avec la vue quizz (mêmes règles :
     retour sans fausse entrée de score, écrans de transition avant le
     tableau suivant, pulsation seulement en situation d'avancement). */
  S.goPrevTable = function () {
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    if (idx <= 0) return;
    navPulse = false;
    keepResultsBack = true;
    App.state.switchTable(idx - 1);
  };
  S.goNextTable = function () {
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    if (!(App.state.tableCount && App.state.tableCount() > idx + 1)) {
      if (isLastTable() && finalOf()) { navPulse = false; syncNavButtons(); startFinal(); }
      return;
    }
    navPulse = false;
    S.dismissEndScreen();             // l'écran de score ne doit jamais masquer la suite
    runTransition(idx);
  };

  function computeAnswers() {
    const c = cfg();
    const mods = assocMods();
    const mode = (c.scoring && c.scoring.mode) || 'all-or-nothing';
    const weights = (c.scoring && c.scoring.weights) || {};
    const weightOf = (m) => Number(weights[m.id]) || 1;

    const weightById = (id) => {
      const m = mods.find((x) => x.id === id);
      return m ? weightOf(m) : 1;
    };

    /* « 1 point par paire correcte » : une SEULE étiquette bien placée ne
       forme pas d'association — il en faut au moins 2 (quand la ligne en
       compte au moins 2) pour gagner des points. Au-delà du seuil, 1 point
       par étiquette correcte. */
    const need = Math.min(2, mods.length);
    let total = 0;
    let max = 0;
    const answers = App.state.rows().map((r, index) => {
      const cells = {};
      const pairs = {};
      mods.forEach((m) => {
        const key = occupantOf(m.id, index);
        const item = key ? board.items[key] : null;
        cells[m.id] = item ? String(item.rowId) : null;
        pairs[m.id] = !!item && item.rowId === r.id;
      });
      /* Agencement : la ligne est juste si elle reproduit l'assemblage d'une
         ligne de référence — SUR N'IMPORTE LAQUELLE ligne du plateau. */
      const scores = arrangementScores(index);
      /* Meilleure ligne de référence pour cette ligne du plateau. Une ÉGALITÉ
         (ex. 2 étiquettes de la ligne A + 2 de la ligne B, ou des étiquettes
         toutes de lignes différentes) ne rapporte RIEN : aucune association
         n'est alors réellement établie. Avant, ces égalités rapportaient des
         points « gratuits » — la moitié des points sans une seule ligne
         correctement assemblée. */
      let bestRef = null;
      let bestCount = 0;
      let tie = false;
      scores.forEach((s) => {
        if (s.ok > bestCount) { bestRef = s; bestCount = s.ok; tie = false; }
        else if (s.ok === bestCount && s.ok > 0) tie = true;
      });
      const bestOk = tie ? 0 : bestCount;
      const bestWeighted = (tie || !bestRef) ? 0 :
        bestRef.matched.reduce((sum, id) => sum + weightById(id), 0);
      const correct = mods.length > 0 && bestOk === mods.length;

      if (mode === 'pairs') {
        max += mods.length;
        total += bestOk >= need ? bestOk : 0;
      } else if (mode === 'weighted') {
        max += mods.reduce((s, m) => s + weightOf(m), 0);
        total += bestOk >= need ? bestWeighted : 0;
      } else {                                   // 'all-or-nothing'
        max += 1;
        total += correct ? 1 : 0;
      }
      return { row: r, cells, pairs, correct };
    });
    /* Les questions comptent dans le score global (barème du prof). */
    const qs = questionScore();
    return { answers, total: total + qs.total, max: max + qs.max, questionItems: qs.items };
  }

  /* Points obtenus aux questions, pour le fichier de score du prof :
     — questions propres à une ligne : comptées pour CETTE ligne (rowId) ;
     — questions générales d'un module : comptées UNE SEULE fois (rowId null),
       quel que soit l'élément par lequel l'élève y a répondu.
       Réponse donnée ou non, juste/faux, points/barème. */
  function questionScore() {
    const rows = App.state.rows();
    /* Mode de comptage des questions (barre « Score & récompenses ») :
       'points' = barème du prof (défaut), 'one' = 1 point par question
       juste, 'off' = hors score (les réponses restent dans le fichier de
       résultats pour le prof). */
    const qmode = (cfg().scoring && cfg().scoring.questions) || 'points';
    const pushResults = (results, qs, saved, rowId) => {
        qs.forEach((q, qi) => {
          const resp = saved[qi];
          const hasResp = Array.isArray(resp) ? resp.length > 0
            : (resp != null && String(resp).length > 0);
          const chk = hasResp ? App.utils.qCheck(q, resp) : { correct: false, points: 0 };
          const scored = qmode === 'off' ? { points: 0, maxPoints: 0 }
            : qmode === 'one' ? { points: chk.correct ? 1 : 0, maxPoints: 1 }
            : { points: chk.points, maxPoints: App.utils.qMaxPoints(q) };
          results.push({ i: results.length, rowId, answered: hasResp,
                         correct: !!chk.correct, points: scored.points,
                         maxPoints: scored.maxPoints });
        });
    };
    const items = [];
    let total = 0;
    let max = 0;
    cfg().modules.forEach((m) => {
      const modQs = App.utils.qNormalize(m);
      const results = [];
      rows.forEach((r) => {
        const rowList = r.questions && Array.isArray(r.questions[m.id]) ? r.questions[m.id] : null;
        if (!rowList || !rowList.length) return;
        pushResults(results, App.utils.qNormalize({ questions: rowList }),
          questionAnswers[m.id + '_' + r.id] || {}, r.id);
      });
      if (modQs.length) {
        pushResults(results, modQs, questionAnswers[m.id] || {}, null);
      }
      if (!results.length) return;
      const pts = results.reduce((s, r) => s + r.points, 0);
      const mx = results.reduce((s, r) => s + r.maxPoints, 0);
      total += pts;
      max += mx;
      items.push({ moduleId: m.id, label: modLabel(m), results, points: pts, maxPoints: mx });
    });
    return { items, total, max };
  }

  /* Questions des étapes de transition : comptées UNE SEULE fois pour tout
     l'enchaînement (elles étaient incluses dans le score de CHAQUE tableau :
     leur barème gonflait le score cumulé d'autant de fois qu'il y a de
     tableaux). Seules les transitions DÉJÀ jouées par l'élève comptent. */
  function stepQuestionScore() {
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    const qmode = (cfg().scoring && cfg().scoring.questions) || 'points';
    const items = [];
    let total = 0;
    let max = 0;
    playedTransitionLists(idx).forEach((list) => {
      (list || []).forEach((st) => {
        const qs = App.utils.qNormalize(st);
        if (!qs.length) return;
        const saved = stepAnswers['qa_' + st.id] || {};
        const results = [];
        qs.forEach((q, qi) => {
          const resp = saved[qi];
          const hasResp = Array.isArray(resp) ? resp.length > 0
            : (resp != null && String(resp).length > 0);
          const chk = hasResp ? App.utils.qCheck(q, resp) : { correct: false, points: 0 };
          const scored = qmode === 'off' ? { points: 0, maxPoints: 0 }
            : qmode === 'one' ? { points: chk.correct ? 1 : 0, maxPoints: 1 }
            : { points: chk.points, maxPoints: App.utils.qMaxPoints(q) };
          results.push({ i: results.length, rowId: null, answered: hasResp,
                         correct: !!chk.correct, points: scored.points,
                         maxPoints: scored.maxPoints });
        });
        const pts = results.reduce((s, r) => s + r.points, 0);
        const mx = results.reduce((s, r) => s + r.maxPoints, 0);
        total += pts;
        max += mx;
        items.push({ moduleId: 'tr_' + st.id, label: 'Transition — ' + (st.label || 'étape'),
                     results, points: pts, maxPoints: mx });
      });
    });
    return { items, total, max };
  }

  function onSave() {
    /* Le garde-fou du bouton ne concerne QUE la vue associations : dans les
       autres exercices (tri, quizz, puzzle), le bouton « Enregistrer mes
       réponses » propre à l'activité a déjà vérifié que c'est terminé. */
    const tType = (App.state.tableType && App.state.tableType(App.state.tableIndex())) || 'assoc';
    const saveBtn = $('#s-save');
    if (tType === 'assoc' && saveBtn && saveBtn.disabled) return;
    const snap = computeCurrentScore();
    const answers = snap.answers || [];
    const questionItems = snap.questionItems || [];
    const steps = stepQuestionScore();    // questions de transition : une seule fois
    const games = stepGameScore();        // jeux des transitions : une seule fois
    /* Fichier de résultats : score CUMULÉ des tableaux de l'enchaînement
       et détail par tableau (le prof voit tous les exercices). */
    const multi = App.state.tableCount && App.state.tableCount() > 1;
    if (multi) snapshotCurrentTable();
    const done = multi ? doneTables() : [];
    const total = done.reduce((s, t) => s + t.score.total, 0) + snap.total + steps.total + games.total;
    const max = done.reduce((s, t) => s + t.score.max, 0) + snap.max + steps.max + games.max;

    const input = prompt('Ton nom (nom + prénom) :', '');
    if (input === null) return;
    const name = input.trim() || 'anonyme';

    const payload = {
      type: 'assoc3-result',
      version: 2,
      savedAt: new Date().toISOString(),
      student: { name },
      course: (courseOf().name || undefined),
      score: { total, max },
      answers,
      /* Détail des questions : points par question, réponse donnée ou non
         (réponse en clair pour les champs libres, textes cochés sinon). */
      questionAnswers: questionItems.concat(steps.items, games.items),
      /* Enchaînement : détail par tableau (titre, score, réponses —
         y compris les tableaux de TRI : type 'tri' + triAnswers). */
      tables: multi ? tableResults.slice().sort((a, b) => a.index - b.index) : undefined
    };
    /* Tableau de TRI courant : détail élément/bac attendu/bac de l'élève
       (compatibilité avec le lecteur de résultats de l'atelier de tri). */
    if (snap.tri && snap.triRes) {
      payload.docType = 'tri';
      payload.tri = {
        title: (App.state.tri() && App.state.tri().title) || '',
        bins: ((App.state.tri() && App.state.tri().bins) || []).map((b) => ({ id: b.id, label: b.label })),
        answers: snap.triRes.answers || []
      };
    }
    /* Tableau QUIZZ courant : détail question par question. */
    if (snap.quizz && snap.quizzRes) {
      payload.docType = 'quizz';
      payload.quizz = {
        title: (App.state.data.quizz && App.state.data.quizz.title) || '',
        answers: snap.quizzRes.answers || []
      };
    }
    /* Tableau PUZZLE courant : pièces bien placées + bonus. */
    if (snap.puzzle && snap.puzzleRes) {
      payload.docType = 'puzzle';
      payload.puzzle = {
        title: (App.state.data.puzzle && App.state.data.puzzle.title) || '',
        answers: snap.puzzleRes.answers || []
      };
    }
    /* Tableau MEMORY courant : paires trouvées, erreurs, temps. */
    if (snap.memory && snap.memoryRes) {
      payload.docType = 'memory';
      payload.memory = {
        title: (App.state.tables()[App.state.tableIndex()].memory || {}).title || '',
        answers: snap.memoryRes.answers || [],
        errors: snap.memoryRes.errors || 0,
        elapsedSec: snap.memoryRes.elapsedSec || 0
      };
    }

    const safeName = name.replace(/[^a-z0-9_\-]/gi, '_').toLowerCase() || 'anonyme';
    const stamp = payload.savedAt.replace(/[:.]/g, '-').slice(0, 19);
    const filename = 'resultat_' + safeName + '_' + stamp + '.json';

    App.utils.download(filename, JSON.stringify(payload, null, 2), 'application/json');
    alert('Le téléchargement des réponses a été lancé.\n\nFichier : ' + filename);
  }
})();
