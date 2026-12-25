/* js/maquette.js — éditeur visuel de la mise en page (espace prof)
   Les modifications se font sur un BROUILLON, puis sont enregistrées
   AUTOMATIQUEMENT une fraction de seconde après le dernier geste :
   les espaces élève/prof suivent tout de suite, sans bouton « Valider ». */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.maquette = 142;
  const App = (window.App = window.App || {});
  const M = (App.maquette = {});
  const T = App.theme;
  const esc = App.utils.escapeHtml;

  // Zones acceptées par type d'élément glissé (pools-order = réordonner dans les Réserves)
  const ACCEPTS = {
    module: ['columns', 'left', 'right', 'hidden', 'pools-order'],
    pools: ['pools-top', 'pools-bottom', 'pools-left', 'pools-right'],
    row: ['rows']
  };
  // Zones recevant un bouton « + » d'ajout de module
  const ADD_ZONE = { columns: 'columns', 'pools-top': 'pools', 'pools-bottom': 'pools', 'pools-left': 'pools', 'pools-right': 'pools', left: 'left', right: 'right', hidden: 'hidden' };

  const chipActions = (id, withColor, withContents) =>
    '<span class="mq-acts">' +
      '<button type="button" class="mq-act" data-mq-act="edit" data-act-id="' + esc(id) + '" title="Éditer ce module">✎</button>' +
      (withContents
        ? '<button type="button" class="mq-act" data-mq-act="contents" data-act-id="' + esc(id) + '" title="Éditer le contenu du panneau d\'information">📝</button>'
        : '') +
      '<button type="button" class="mq-act" data-mq-act="view" data-act-id="' + esc(id) + '" title="Visualiser les contenus">📄</button>' +
      (withColor
        ? '<button type="button" class="mq-act" data-mq-act="color" data-act-id="' + esc(id) + '" title="Couleur du bac (réserves)">🎨</button>'
        : '') +
      '<button type="button" class="mq-act danger" data-mq-act="del" data-act-id="' + esc(id) + '" title="Supprimer ce module">🗑</button>' +
    '</span>';
  const DRAG_THRESHOLD = 6;

  let root = null;
  let draft = null;
  let drag = null;
  let hoverZone = null;
  let applyTimer = null;
  let flashTimer = null;

  const $ = (sel) => root.querySelector(sel);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const modLabel = (m) => m.label || m.id;
  // Modules par ligne : 0 = tous sur une ligne (largeurs réglables), sinon 1 à 4
  const gridN = (v) => { v = Math.floor(Number(v)); return v >= 1 && v <= 4 ? v : 0; };
  const gridCols = (n, total) => (n ? Math.max(1, Math.min(n, total)) : 0);
  // Largeurs manuelles indépendantes : plateau (span) et réserves (poolSpan)
  const spanOf = (m) => Math.max(0.5, Number(m.span) || 1);
  const poolSpanOf = (m) => Math.max(0.5, Number(m.poolSpan) || 1);
  // Découpe une liste en rangées de n éléments (mode grille « N par ligne »)
  const chunkOf = (arr, n) => {
    const out = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  };

  /* =========================================================
     BROUILLON
     ========================================================= */
  function fromState() {
    const c = App.state.config();
    return {
      title: c.title || '',
      subtitle: c.subtitle || '',
      theme: T.resolve(App.state.activeTheme ? App.state.activeTheme() : c.theme),
      poolsSide: ['bottom', 'left', 'right'].indexOf(c.layout && c.layout.poolsSide) !== -1 ? c.layout.poolsSide : 'top',
      /* v139 : ordre des bacs DANS les réserves, indépendant de l'ordre des
         colonnes du plateau (liste d'ids de modules ; [] = ordre naturel). */
      poolOrder: (c.layout && Array.isArray(c.layout.poolOrder)) ? c.layout.poolOrder.map(String) : [],
      boardCols: gridN(c.layout && c.layout.boardCols),
      poolsCols: gridN(c.layout && c.layout.poolsCols),
      modules: clone(c.modules),
      rowIds: App.state.rows().map((r) => String(r.id))
    };
  }

  const getVal = (key) => (key.indexOf('theme.') === 0 ? draft.theme[key.slice(6)] : draft[key]);
  function setVal(key, value) {
    if (key.indexOf('theme.') === 0) draft.theme[key.slice(6)] = value;
    else draft[key] = value;
  }

  /* =========================================================
     TABLEAU DE BORD À ONGLETS (v135 — Associations)
     Style général / Score et récompenses / Maquette / Lignes de l'exercice.
     L'aperçu (maquette) reste le contenu principal : il est dans son onglet,
     les réglages dans les leurs. Le champ « Format de la fenêtre d'image »
     (ex « Options de l'exercice ») rejoint le Style général (slot rempli
     par teacher.js, qui possède le réglage).
     ========================================================= */
  function dashTabsHtml() {
    const tab = (key, label) =>
      '<button type="button" class="dash-tab' + (maqTab === key ? ' is-active' : '') +
      '" data-mq-tab="' + key + '">' + label + '</button>';
    const pane = (key, inner) =>
      '<div class="dash-tabpane" data-mq-pane="' + key + '"' +
      (maqTab === key ? '' : ' hidden') + '>' + inner + '</div>';
    return `<div class="dash-tabs" id="mq-dash">
      <div class="dash-tab-btns" role="tablist">
        ${tab('style', 'Style de l\'activité')}
        ${tab('score', 'Score et récompenses')}
        ${tab('consigne', 'Consigne')}
        ${tab('maquette', 'Maquette')}
        ${tab('rows', 'Lignes de l\'exercice')}
        ${tab('resume', 'Résumé')}
      </div>
      ${pane('style', styleBarHtml() + '<div id="mq-wallpaper-slot"></div>')}
      ${pane('score', scoreBarHtml())}
      ${pane('consigne', '<div class="inline tri-head-tools">' +
        '<button type="button" class="btn" data-mq-dialog="title">✎ Titre</button>' +
        '<button type="button" class="btn" data-mq-dialog="subtitle">✎ Consigne</button>' +
        '<button type="button" class="btn" data-mq-dialog="intro" title="Modale de consignes affichée à l\'élève à son arrivée sur l\'activité (option)">💬 Consignes au démarrage</button>' +
        '</div>' +
        '<p class="hint">Le titre et la consigne (bandeau de l\'élève) se règlent avec « ✎ Titre » et « ✎ Consigne ». La modale de consignes (optionnelle) s\'affiche à chaque arrivée sur le tableau.</p>')}
      ${pane('maquette', '<div id="mq-imgmodal-slot"></div><div class="mq-preview-col" id="mq-preview"></div>')}
      ${pane('rows', '<div id="mq-pane-rows"></div>')}
      ${pane('resume', '<div id="mq-pane-resume"></div>')}
    </div>`;
  }

  /* =========================================================
     MONTAGE
     ========================================================= */
  const options = (table) => Object.keys(table).map((k) =>
    '<option value="' + k + '">' + esc(table[k].label) + '</option>').join('');

  /* Les polices ne se choisissent plus ici : le titre et la consigne dans
     leurs fenêtres d'édition (bouton ✎ de l'aperçu), les contenus dans chaque
     éditeur de texte enrichi. Le texte simple utilise la police système. */
  /* Styles de layout prêts à l'emploi (palettes) : le menu reflète les
     couleurs courantes — si elles correspondent à une palette, celle-ci est
     présélectionnée ; sinon « Personnalisé ». */
  function paletteKeyOf() {
    const t = (draft && draft.theme) || {};
    return Object.keys(T.PALETTES).find((k) => {
      const p = T.PALETTES[k];
      return String(t.primary || '').toLowerCase() === p.primary &&
             String(t.bg || '').toLowerCase() === p.bg &&
             String(t.ink || '').toLowerCase() === p.ink;
    }) || '';
  }
  function paletteOptions() {
    const cur = paletteKeyOf();
    let html = '<option value=""' + (cur ? '' : ' selected') + '>Personnalisé (réglage libre)</option>';
    Object.keys(T.PALETTES).forEach((k) => {
      html += '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' +
        esc(T.PALETTES[k].label) + '</option>';
    });
    return html;
  }
  function syncPalette() {
    const sel = root.querySelector('#mq-palette');
    if (sel) { const k = paletteKeyOf(); if (sel.value !== k) sel.value = k; }
  }

  function styleBarHtml() {
    const own = !(App.state.themeIsOwn) || App.state.themeIsOwn();
    return `
      <div class="mq-stylebar mq-stylebar-col">
        <span class="mq-stylebar-title">Style de l’activité</span>
        <label class="inline mq-own-check" style="gap:.45rem"><input type="checkbox" data-own-toggle${own ? ' checked' : ''}>
          <strong>Personnaliser le style de cette activité</strong></label>
        <span class="hint">${own ? 'Cette activité a son propre style.' : 'Cette activité suit le style commun du parcours (panneau de droite). Cochez la case pour la personnaliser.'}</span>
        <fieldset class="mq-own-fields"${own ? '' : ' disabled'}><div class="mq-own-grid">
        <div class="field"><label for="mq-palette">Style de layout</label>
          <select id="mq-palette">${paletteOptions()}</select></div>
        <div class="inline inline-colors">
          <div class="field field-auto"><label for="mq-primary">Principale</label>
            <input id="mq-primary" type="color" data-mq="theme.primary"></div>
          <div class="field field-auto"><label for="mq-bg">Fond</label>
            <input id="mq-bg" type="color" data-mq="theme.bg"></div>
          <div class="field field-auto"><label for="mq-ink">Texte</label>
            <input id="mq-ink" type="color" data-mq="theme.ink"></div>
        </div>
        <div class="field"><label for="mq-font">Police</label>
          <select id="mq-font" data-mq="theme.font">${options(T.FONTS)}</select></div>
        <div class="field"><label for="mq-scale">Taille du texte</label>
          <select id="mq-scale" data-mq="theme.scale">${options(T.SCALES)}</select></div>
        <div class="field"><label for="mq-radius">Coins</label>
          <select id="mq-radius" data-mq="theme.radius">${options(T.RADII)}</select></div>
        </div></fieldset>
      </div>`;
  }

  /* =========================================================
     BARRE « SCORE & RÉCOMPENSES » — sous « Style général ».
     Réglages PAR DÉFAUT pour tout l'exercice : calcul du score des
     associations et des questions, récompenses visuelles (conditions et
     forme), écran de fin. L'onglet « Questions » d'un module peut choisir
     une récompense particulière (qRewards) qui prime pour ses questions.
     Écriture directe dans la config (enregistrement automatique).
     ========================================================= */
  function rewardsPackOptions(cur) {
    const packs = [
      ['fireworks', 'Feux d\'artifice'],
      ['confetti', 'Confettis — pluie colorée'],
      ['stars', 'Étoiles'],
      ['nature', 'Nature — fleurs et papillons'],
      ['museum', 'Musée — poussière dorée']
    ];
    return packs.map(([k, lbl]) =>
      '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + lbl + '</option>').join('');
  }

  /* Lignes des BONUS DE TEMPS (v134) : plusieurs possibles — si
     l'activité est terminée en ≤ sec secondes, + pts au score. */
  function timeBonusRowsHtml(sc) {
    const list = (sc && Array.isArray(sc.timeBonuses)) ? sc.timeBonuses : [];
    if (!list.length) return '<p class="hint" id="mq-tb-empty">Aucun bonus de temps : l\'activit\u00e9 n\'est pas chronom\u00e9tr\u00e9e.</p>';
    return list.map((b) => `
      <div class="mq-tb-row" data-tb-id="${esc(b.id)}">
        <span class="mq-tb-lbl">si fini en ≤</span>
        <input type="number" min="5" step="5" data-tb="sec" value="${esc(String(Number(b.sec) || 60))}" title="Délai en secondes" aria-label="Délai en secondes">
        <span class="mq-tb-lbl">s → +</span>
        <input type="number" min="0.5" step="0.5" data-tb="pts" value="${esc(String(Number(b.pts) || 2))}" title="Points de bonus" aria-label="Points de bonus">
        <span class="mq-tb-lbl">pts</span>
        <button type="button" class="mq-act danger" data-tb-del="${esc(b.id)}" title="Supprimer ce bonus de temps">🗑</button>
      </div>`).join('');
  }

  /* Variantes TRI (tri = true) et QUIZZ (quizz = true) : le barème du tri
     est FIXE (1 point par élément correctement classé dans son bac) et le
     barème du quizz se règle QUESTION PAR QUESTION (bouton ✎ de chaque
     question) — le menu de mode des associations ("ligne entière",
     paires…) n'a pas de sens ici : il est remplacé par un libellé clair,
     et le menu "Questions" (propre aux associations) disparaît. */
  /* v136 : flat = true → pas de tiroir repliable (la barre Score
     vit dans un onglet, elle est toujours visible). */
  function scoreBarHtml(tri, quizz, puzzle, flat, memory) {
    const c = App.state.config();
    const sc = c.scoring || {};
    const l = c.layout || {};
    const qMode = sc.questions || 'points';
    const rMode = (l.rewards === 'on' || l.rewards === true) ? 'on'
      : (l.rewards === 'progressive' ? 'progressive' : 'off');
    const fx = ['fireworks','confetti','stars','nature','museum'].indexOf(l.rewardsFx) !== -1 ? l.rewardsFx : 'fireworks';
    const boost = Math.max(0, Math.min(3, Number(l.rewardsBoost) || 0));
    const boostLabels = ['Normale', 'Forte', 'Très forte', 'Énorme'];
    const modeField = (puzzle || memory)
      ? ''
      : quizz
      ? `<div class="field"><label>Quizz</label>
          <span class="hint">Points fixés question par question (bouton ✎ de chaque question)</span></div>`
      : tri
      ? (function () {
          /* v142 — points des éléments : même valeur pour tous (saisie
             ici, appliquée à l'unanimité) OU individualisée sur chaque
             carte de l'atelier (les éditeurs « … pt » n'apparaissent
             sur les cartes QUE dans ce mode). */
          const trd = (App.state && typeof App.state.tri === 'function') ? App.state.tri() : null;
          const per = !!(trd && trd.ptsMode === 'perItem');
          const sameVal = (trd && trd.items && trd.items.length) ? Number(trd.items[0].pts) : 1;
          return `<div class="field"><label>Points des éléments</label>
            <div class="inline" style="gap:.5rem;flex-wrap:wrap">
              <label class="inline" style="gap:.3rem">
                <input type="radio" name="tri-pts-mode" value="same" ${per ? '' : 'checked'}>
                La même pour tous</label>
              <input type="number" id="tri-pts-same" min="0" max="100" step="0.5" value="${esc(String(sameVal))}"
                     ${per ? 'disabled' : ''} title="Points gagnés pour chaque élément bien placé (appliqué à tous)" style="width:4.5rem">
              <span class="hint">pt</span>
            </div>
            <label class="inline" style="gap:.3rem;margin-top:.25rem">
              <input type="radio" name="tri-pts-mode" value="perItem" ${per ? 'checked' : ''}>
              Selon les éléments — réglés sur chaque carte (maquette)</label>
          </div>`;
        })()
      : `<div class="field"><label for="mq-score-mode">Associations</label>
          <select id="mq-score-mode">
            <option value="all-or-nothing"${sc.mode==='all-or-nothing'?' selected':''}>Ligne entière juste = 1 point</option>
            <option value="pairs"${sc.mode==='pairs'?' selected':''}>1 point par paire correcte (à partir de 2 étiquettes justes)</option>
            <option value="weighted"${sc.mode==='weighted'?' selected':''}>Pondéré par module</option>
          </select></div>`;
    const questionsField = (tri || quizz || puzzle || memory) ? '' : `<div class="field"><label for="mq-score-questions">Questions</label>
          <select id="mq-score-questions">
            <option value="points"${qMode==='points'?' selected':''}>Barème du prof — points par question</option>
            <option value="one"${qMode==='one'?' selected':''}>1 point par question juste</option>
            <option value="off"${qMode==='off'?' selected':''}>Ne pas compter dans le score</option>
          </select></div>`;
    const rewardsOnLabel = memory ? 'À chaque paire trouvée'
      : puzzle ? 'Aux pièces bien placées'
      : quizz ? 'À chaque bonne réponse'
      : tri ? 'À chaque élément bien classé' : 'À chaque ligne complétée';
    /* v135 : PUZZLE — points par pièce et bonus de fin réglés ICI
       (partie Points du tiroir), écrits dans les données du puzzle
       (handler data-pz-setting de l'atelier Puzzle). */
    const pz = (function () {
      if (!puzzle || !App.state || !App.state.tables) return null;
      const ts = App.state.tables();
      const t = ts[App.state.tableIndex ? App.state.tableIndex() : 0];
      return (t && t.puzzle) || null;
    })();
    /* v143 : points / pièce, bonus et malus sur UNE SEULE ligne. */
    const pzLine = puzzle
      ? `<div class="mq-score-line mq-pz-line" style="gap:.5rem 1.2rem;flex-wrap:wrap;align-items:center">
          <label for="mq-pz-pts">Points / pièce</label>
          <input type="number" id="mq-pz-pts" min="0" step="0.5" data-pz-setting="ptsPerPiece"
                 value="${esc(String(Number(pz && pz.ptsPerPiece) || 0))}" title="Points attribués pour chaque pièce bien placée" style="width:5rem">
          <label for="mq-pz-bonus">Bonus si assemblé à temps</label>
          <input type="number" id="mq-pz-bonus" min="0" step="0.5" data-pz-setting="bonus"
                 value="${esc(String(Number(pz && pz.bonus) || 0))}" title="Points bonus si le puzzle est assemblé avant la fin du chrono (0 = pas de bonus)" style="width:5rem">
          <label for="mq-pz-malus">Malus par affichage du modèle</label>
          <input type="number" id="mq-pz-malus" min="0" step="0.5" data-pz-setting="previewMalus"
                 value="${esc(String(Number(pz && pz.previewMalus) || 0))}" title="Points retirés chaque fois que l'élève rouvre le modèle pendant la partie (0 = pas de malus). Sans effet si le modèle ne peut pas être revu." style="width:5rem">
        </div>`
      : '';
    /* MEMORY : points par bonne paire et pénalité par erreur (écrits dans les données du memory,
       gérés par js/memory.js — ids mem-good / mem-penalty). */
    const memD = (function () {
      if (!memory || !App.state || !App.state.tables) return null;
      const t = App.state.tables()[App.state.tableIndex ? App.state.tableIndex() : 0];
      return (t && t.memory && t.memory.score) || null;
    })();
    const memLine = memory
      ? `<div class="mq-score-line mq-mem-line" style="gap:.5rem 1.2rem;flex-wrap:wrap;align-items:center">
          <label for="mem-good">Points par bonne paire</label>
          <input type="number" id="mem-good" min="0" max="100" step="0.5"
                 value="${esc(String(memD && memD.good != null ? Number(memD.good) : 1))}" title="Points gagnés pour chaque paire trouvée" style="width:5rem">
          <label for="mem-penalty">Pénalité par erreur</label>
          <input type="number" id="mem-penalty" min="0" max="100" step="0.5"
                 value="${esc(String(Number(memD && memD.penalty) || 0))}" title="Points retirés à chaque erreur : deux cartes retournées qui ne forment pas une paire (0 = pas de pénalité ; le total ne descend jamais sous 0)" style="width:5rem">
        </div>`
      : '';
    const chSec = Math.max(0, Math.round(Number(sc.chrono && sc.chrono.sec) || 0));
    const chOn = !!(sc.chrono && sc.chrono.on);
    const note = memory
      ? `<span class="hint mq-scorebar-note">Vaut pour CE memory — points par paire, pénalité par erreur, chrono et bonus de temps se règlent ici.</span>`
      : puzzle
      ? `<span class="hint mq-scorebar-note">Vaut pour CE puzzle — points, bonus, malus et chrono se règlent ici.</span>`
      : quizz
      ? `<span class="hint mq-scorebar-note">Vaut pour CE quizz — le nombre de points de chaque question se règle DANS la question (bouton ✎ de la liste ci-dessous).</span>`
      : tri
      ? `<span class="hint mq-scorebar-note">Vaut pour CE tableau de tri — en mode « selon les éléments », la valeur en points de chacun se règle sur sa carte (champ « … pt » de l'atelier).</span>`
      : `<span class="hint mq-scorebar-note">Vaut pour tout l'exercice — sauf récompense
          particulière choisie dans l'onglet « Questions » d'un module.</span>`;
    /* Tiroir : la barre Score se replie/déplie (état gardé d'un
       re-rendu à l'autre). v136 : plus de tiroir pour le TRI (flat) —
       l'onglet remplace le repliage. */
    const head = flat ? '' : `
        <div class="mq-scorebar-head">
          <span class="mq-stylebar-title">Score &amp; récompenses</span>
        </div>`;
    return `
      <div class="mq-stylebar mq-scorebar${flat ? ' mq-scorebar-flat' : ''}" id="mq-scorebar">
      ${head}
      <details class="mq-drawer" data-drawer="points"${scDrawer.points ? ' open' : ''}>
        <summary>Points<span class="mq-drawer-sub"> — barème, chrono et bonus de temps</span></summary>
        ${modeField}
        ${questionsField}
        ${pzLine}
        ${memLine}
        <div class="mq-score-sec"><span class="mq-score-sec-title">Chrono &amp; bonus de temps</span></div>
        <div class="mq-score-line mq-chrono-line" style="gap:.5rem .8rem;flex-wrap:wrap;align-items:center">
          <label class="inline" style="gap:.35rem"><input type="checkbox" id="mq-chrono-on"${chOn ? ' checked' : ''}> <strong>Activer un chrono</strong> (compte à rebours)</label>
          <label for="mq-chrono-min">Temps imparti</label>
          <input type="number" id="mq-chrono-min" min="0" max="180" step="1" value="${Math.floor(chSec / 60)}"${chOn ? '' : ' disabled'} style="width:4.5rem"> <span>min</span>
          <input type="number" id="mq-chrono-sec" min="0" max="59" step="5" value="${chSec % 60}"${chOn ? '' : ' disabled'} style="width:4.5rem"> <span>s</span>
          <span class="hint">Quand le temps est écoulé, l'activité s'arrête et le score obtenu est enregistré.</span>
        </div>
        <div class="mq-score-line"><span class="hint"><strong>Bonus de temps</strong> — points accordés si l'activité est terminée dans un délai :</span></div>
        <div id="mq-time-bonuses">${timeBonusRowsHtml(sc)}</div>
        <div class="mq-score-line">
          <button type="button" class="btn small" id="mq-tb-add"
                  title="Ajouter un bonus de temps : points gagnés si l'activité est terminée dans le délai">＋ Ajouter un bonus de temps</button>
          <span class="hint">Plusieurs bonus possibles — si l'activité est terminée dans le délai, les points s'ajoutent au score et déclenchent les récompenses visuelles.</span>
        </div>
      </details>
      <details class="mq-drawer" data-drawer="rewards"${scDrawer.rewards ? ' open' : ''}>
        <summary>Récompenses visuelles<span class="mq-drawer-sub"> — effets, bulles de points, écran de fin</span></summary>
        <div class="mq-score-line mq-rewards-line">
          <label for="mq-rewards">Récompenses</label>
          <select id="mq-rewards" class="compact">
            <option value="off"${rMode==='off'?' selected':''}>Aucune</option>
            <option value="on"${rMode==='on'?' selected':''}>${rewardsOnLabel}</option>
            <option value="progressive"${rMode==='progressive'?' selected':''}>Selon la réussite (intensité)</option>
          </select>
          <label for="mq-rewards-fx">Forme</label>
          <select id="mq-rewards-fx" class="compact">${rewardsPackOptions(fx)}</select>
          <label for="mq-rewards-boost">Intensité</label>
          <input type="range" id="mq-rewards-boost" min="0" max="3" step="1" value="${boost}">
          <span class="hint mq-rewards-boost-val" id="mq-rewards-boost-val">${boostLabels[boost]}</span>
          <button type="button" class="btn small" id="mq-rewards-try"
                  title="Déclenche tout de suite ce pack pour le voir">Tester</button>
        </div>
        <div class="mq-score-line">
        <label for="mq-rewards-bubbles">Bulle de points</label>
        <select id="mq-rewards-bubbles" class="compact">
          <option value="on"${l.rewardsBubbles ? ' selected' : ''}>Oui — +N pts</option>
          <option value="off"${l.rewardsBubbles ? '' : ' selected'}>Non</option>
        </select>
        <input type="color" id="mq-bubble-color" value="${esc(l.rewardsBubbleColor || '#bae6fd')}" title="Couleur de la bulle">
        <input type="color" id="mq-bubble-text" value="${esc(l.rewardsBubbleTextColor || '#075985')}" title="Couleur du texte dans la bulle">
        <label class="hint" style="display:inline-flex;align-items:center;gap:.25rem;white-space:nowrap">
          <input type="checkbox" id="mq-bubble-random"${l.rewardsBubbleRandom ? ' checked' : ''}> Aléatoires</label>
        <span class="fx-bubble-demo" id="mq-bubble-demo" aria-hidden="true"
              title="Aperçu de la bulle telle que réglée">+3 pts</span>
      </div>
      <div class="mq-score-line">
        <label for="mq-rewards-end">Écran de fin</label>
        <select id="mq-rewards-end" class="compact">
          <option value="on"${l.rewardsEnd===false?'':' selected'}>Afficher</option>
          <option value="off"${l.rewardsEnd===false?' selected':''}>Ne pas afficher</option>
        </select>
        <input id="mq-rewards-msg" type="text" value="${esc(l.rewardsMessage || '')}"
               placeholder="Bravo, tu as tout trouvé !" title="Message de l'écran de fin">
        <label for="mq-rewards-end-fx">Visuel</label>
        <select id="mq-rewards-end-fx" class="compact" title="Type d'événement visuel à l'écran de fin">${rewardsPackOptions(l.rewardsEndFx || 'fireworks')}</select>
      </div>
      ${note}
      </details>
      </div>`;
  }

  let scorebarOpen = true;
  /* Tiroirs de la barre Score (communs à toutes les activités) : état gardé d'un rendu à l'autre. */
  const scDrawer = { points: true, rewards: false };
  /* Onglet actif du tableau de bord Associations (v135). */
  let maqTab = 'maquette';

  function bindScoreBar(rootEl) {
    const bar = (rootEl || root).querySelector('#mq-scorebar');
    if (!bar) return;
    bar.querySelectorAll('details.mq-drawer').forEach((d) => {
      d.addEventListener('toggle', () => { scDrawer[d.dataset.drawer] = d.open; });
    });
    const toggleBtn = bar.querySelector('#mq-scorebar-toggle');
    if (toggleBtn) toggleBtn.addEventListener('click', () => {
      scorebarOpen = !scorebarOpen;
      const body = bar.querySelector('.mq-scorebar-body');
      if (body) body.hidden = !scorebarOpen;
      toggleBtn.textContent = scorebarOpen ? '▾ Replier' : '▸ Déplier';
      toggleBtn.setAttribute('aria-expanded', scorebarOpen ? 'true' : 'false');
    });
    /* TRI — points des éléments (v142) : valeur commune (mode « même
       pour tous », appliquée à tous les éléments) ou bascule vers
       « selon les éléments » (réglage sur chaque carte de l'atelier). */
    const triSame = bar.querySelector('#tri-pts-same');
    if (triSame) {
      triSame.addEventListener('change', () => {
        const trd = (App.state && typeof App.state.tri === 'function') ? App.state.tri() : null;
        if (!trd || trd.ptsMode === 'perItem') return;
        const v = Math.round((Number(triSame.value) || 0) * 2) / 2;
        const val = (v >= 0 && v <= 100) ? v : 1;
        trd.items.forEach((it) => { it.pts = val; });
        triSame.value = String(val);
        App.state.persist();
      });
    }
    bar.querySelectorAll('input[name="tri-pts-mode"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        const trd = (App.state && typeof App.state.tri === 'function') ? App.state.tri() : null;
        if (!trd) return;
        trd.ptsMode = radio.value === 'perItem' ? 'perItem' : 'same';
        if (trd.ptsMode === 'same') {
          const v = trd.items.length ? Number(trd.items[0].pts) : 1;
          trd.items.forEach((it) => { it.pts = v; });
        }
        App.state.persist();
      });
    });
    const write = (fn) => {
      const c2 = JSON.parse(JSON.stringify(App.state.config()));
      c2.scoring = Object.assign({}, c2.scoring || {});
      c2.layout = Object.assign({}, c2.layout || {});
      fn(c2.scoring, c2.layout);
      App.state.updateConfig(c2);
    };
    /* BONUS DE TEMPS (v134) : ajout, suppression, édition (délai et
       points) — écrits dans le scoring DU TABLEAU COURANT. */
    bar.addEventListener('click', (e) => {
      const add = e.target.closest('#mq-tb-add');
      if (add) {
        write((sc) => {
          if (!Array.isArray(sc.timeBonuses)) sc.timeBonuses = [];
          sc.timeBonuses.push({ id: App.utils.uid('tb'), sec: 60, pts: 2 });
        });
        return;
      }
      const del = e.target.closest('[data-tb-del]');
      if (del) {
        const bid = del.getAttribute('data-tb-del');
        write((sc) => {
          if (Array.isArray(sc.timeBonuses)) sc.timeBonuses = sc.timeBonuses.filter((b) => b.id !== bid);
        });
      }
    });
    bar.addEventListener('change', (e) => {
      const tbRow = e.target.closest('.mq-tb-row');
      if (tbRow && e.target.dataset && e.target.dataset.tb) {
        const bid = tbRow.dataset.tbId;
        const field = e.target.dataset.tb;
        write((sc) => {
          const b = (sc.timeBonuses || []).find((x) => x.id === bid);
          if (!b) return;
          if (field === 'sec') b.sec = Math.max(5, Math.round(Number(e.target.value) || 60));
          else b.pts = Math.max(0, Math.round((Number(e.target.value) || 0) * 2) / 2);
        });
        return;
      }
      const id = e.target.id;
      if (id === 'mq-chrono-on' || id === 'mq-chrono-min' || id === 'mq-chrono-sec') {
        const mi = bar.querySelector('#mq-chrono-min');
        const se = bar.querySelector('#mq-chrono-sec');
        const on = !!bar.querySelector('#mq-chrono-on').checked;
        let tot = Math.max(0, Math.round(Number(mi && mi.value) || 0)) * 60 + Math.max(0, Math.min(59, Math.round(Number(se && se.value) || 0)));
        if (on && tot <= 0) tot = 300;           // 5 min par défaut à l'activation
        write((sc) => { sc.chrono = { on: on, sec: tot }; });
        return;
      }
      if (id === 'mq-score-mode') write((sc) => { sc.mode = e.target.value; });
      else if (id === 'mq-score-questions') write((sc) => { sc.questions = e.target.value; });
      else if (id === 'mq-rewards') write((sc, l) => { l.rewards = e.target.value; });
      else if (id === 'mq-rewards-fx') write((sc, l) => { l.rewardsFx = e.target.value; });
      else if (id === 'mq-rewards-end') { write((sc, l) => { l.rewardsEnd = e.target.value === 'on'; }); updateEndState(rootEl); }
      else if (id === 'mq-rewards-end-fx') write((sc, l) => { l.rewardsEndFx = e.target.value; });
      else if (id === 'mq-rewards-boost') {
        write((sc, l) => { l.rewardsBoost = Number(e.target.value) || 0; });
        updateBoostLabel();
      }
      else if (id === 'mq-rewards-bubbles') write((sc, l) => { l.rewardsBubbles = e.target.value === 'on'; });
      else if (id === 'mq-bubble-color') write((sc, l) => { l.rewardsBubbleColor = e.target.value; });
      else if (id === 'mq-bubble-text') write((sc, l) => { l.rewardsBubbleTextColor = e.target.value; });
      else if (id === 'mq-bubble-random') { write((sc, l) => { l.rewardsBubbleRandom = e.target.checked; }); updateBubbleDemo(rootEl); }
    });
    /* Curseur d'intensité : le libellé suit la poignée pendant le
       glissement (sans écrire la config avant le relâchement). */
    const updateBoostLabel = () => {
      const inp = bar.querySelector('#mq-rewards-boost');
      const lab = bar.querySelector('#mq-rewards-boost-val');
      if (inp && lab) lab.textContent = ['Normale', 'Forte', 'Très forte', 'Énorme'][Math.max(0, Math.min(3, Number(inp.value) || 0))];
    };
    bar.addEventListener('input', (e) => {
      if (e.target.id === 'mq-rewards-boost') { updateBoostLabel(); return; }
      if (e.target.id === 'mq-bubble-color' || e.target.id === 'mq-bubble-text') { updateBubbleDemo(rootEl); return; }
      if (e.target.id !== 'mq-rewards-msg') return;
      write((sc, l) => { l.rewardsMessage = e.target.value; });
    });
    const tryBtn = bar.querySelector('#mq-rewards-try');
    if (tryBtn) tryBtn.addEventListener('click', () => {
      const sel = bar.querySelector('#mq-rewards-fx');
      if (App.student && App.student.previewFx && sel) App.student.previewFx(sel.value);
    });
    /* Aperçu de la bulle + état (activé/grisé) de la ligne écran de fin. */
    updateBubbleDemo(rootEl);
    updateEndState(rootEl);
  }

  /* Aperçu en bout de ligne « Bulle de points » : une bulle ronde habillée
     avec les réglages choisis (couleurs du prof, ou dégradé représentatif
     quand « Aléatoires » est coché ; estompée si l'option est sur Non). */
  function updateBubbleDemo(rootEl) {
    const bar2 = (rootEl || root).querySelector('#mq-scorebar');
    if (!bar2) return;
    const demo = bar2.querySelector('#mq-bubble-demo');
    if (!demo) return;
    const rnd = bar2.querySelector('#mq-bubble-random');
    const col = bar2.querySelector('#mq-bubble-color');
    const txt = bar2.querySelector('#mq-bubble-text');
    const on = bar2.querySelector('#mq-rewards-bubbles');
    if (rnd && rnd.checked) {
      demo.style.background = 'radial-gradient(circle at 30% 30%, hsla(200,85%,75%,.95), hsla(265,80%,68%,.9))';
      demo.style.borderColor = 'hsla(220,80%,55%,.95)';
    } else {
      const c = (col && col.value) || '#bae6fd';
      demo.style.background = c;
      demo.style.borderColor = c;
    }
    demo.style.color = (txt && txt.value) || '#075985';
    demo.style.opacity = (on && on.value === 'off') ? '.35' : '1';
  }

  /* Ligne « Écran de fin » : message et visuel grisés quand l'écran de fin
     est désactivé (ils ne servent alors à rien). */
  function updateEndState(rootEl) {
    const bar2 = (rootEl || root).querySelector('#mq-scorebar');
    if (!bar2) return;
    const sel = bar2.querySelector('#mq-rewards-end');
    if (!sel) return;
    const off = sel.value === 'off';
    ['mq-rewards-msg', 'mq-rewards-end-fx'].forEach((id) => {
      const el = bar2.querySelector('#' + id);
      if (el) el.disabled = off;
    });
  }

  /* Rafraîchit la barre quand la config change ailleurs (import, fenêtre
     de grille…) — sans écraser la saisie en cours. */
  function syncScoreBar(rootEl) {
    const c = App.state.config();
    const sc = c.scoring || {};
    const l = c.layout || {};
    const bar2 = (rootEl || root).querySelector('#mq-scorebar');
    const set = (id, v) => {
      const el = bar2 && bar2.querySelector('#' + id);
      if (el && el.value !== String(v) && document.activeElement !== el) el.value = String(v);
    };
    set('mq-score-mode', sc.mode || 'all-or-nothing');
    set('mq-score-questions', sc.questions || 'points');
    {
      const ch = sc.chrono || {};
      const tot = Math.max(0, Math.round(Number(ch.sec) || 0));
      const chk = bar2 && bar2.querySelector('#mq-chrono-on');
      if (chk) chk.checked = !!ch.on;
      set('mq-chrono-min', Math.floor(tot / 60));
      set('mq-chrono-sec', tot % 60);
      ['mq-chrono-min', 'mq-chrono-sec'].forEach((i2) => { const e2 = bar2 && bar2.querySelector('#' + i2); if (e2) e2.disabled = !ch.on; });
    }
    const rMode = (l.rewards === 'on' || l.rewards === true) ? 'on'
      : (l.rewards === 'progressive' ? 'progressive' : 'off');
    set('mq-rewards', rMode);
    set('mq-rewards-fx', ['fireworks','confetti','stars','nature','museum'].indexOf(l.rewardsFx) !== -1 ? l.rewardsFx : 'fireworks');
    set('mq-rewards-end', l.rewardsEnd === false ? 'off' : 'on');
    set('mq-rewards-boost', Math.max(0, Math.min(3, Number(l.rewardsBoost) || 0)));
    const boostLab = (rootEl || root).querySelector('#mq-rewards-boost-val');
    if (boostLab) boostLab.textContent = ['Normale', 'Forte', 'Très forte', 'Énorme'][Math.max(0, Math.min(3, Number(l.rewardsBoost) || 0))];
    set('mq-rewards-bubbles', l.rewardsBubbles ? 'on' : 'off');
    set('mq-bubble-color', l.rewardsBubbleColor || '#bae6fd');
    set('mq-bubble-text', l.rewardsBubbleTextColor || '#075985');
    const bubbleRnd = (rootEl || root).querySelector('#mq-bubble-random');
    if (bubbleRnd) bubbleRnd.checked = !!l.rewardsBubbleRandom;
    const msg = (rootEl || root).querySelector('#mq-rewards-msg');
    if (msg && document.activeElement !== msg) msg.value = l.rewardsMessage || '';
    set('mq-rewards-end-fx', ['fireworks','confetti','stars','nature','museum'].indexOf(l.rewardsEndFx) !== -1 ? l.rewardsEndFx : 'fireworks');
    const tbBox = bar2.querySelector('#mq-time-bonuses');
    if (tbBox) tbBox.innerHTML = timeBonusRowsHtml(sc);
    updateBubbleDemo(rootEl);
    updateEndState(rootEl);
  }

  /* v143 : titre du tableau de bord = TYPE d'activité en grand + champ
     « Nom de l'activité » (prof seulement). Partagé par les 4 types. */
    /* Icônes des activités : SVG (couleur du texte) pour Associations et Tri, émojis pour les autres. */
  const ACT_SVG = {
    assoc: '<svg class="act-svg" viewBox="0 0 60 40" width="1.5em" height="1em" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="9" width="17" height="22" rx="3"/><rect x="41" y="9" width="17" height="22" rx="3"/><line x1="24" y1="20" x2="36" y2="20"/><polyline points="30.3,16.9 36.0,20.0 30.3,23.1"/><polyline points="29.7,23.1 24.0,20.0 29.7,16.9"/></svg>',
    tri: '<svg class="act-svg" viewBox="0 0 60 40" width="1.5em" height="1em" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="10" width="17" height="20" rx="3"/><rect x="41" y="22" width="17" height="13" rx="3"/><rect x="41" y="4" width="17" height="13" rx="3"/><line x1="20" y1="20" x2="38" y2="28"/><polyline points="34.0,22.9 38.0,28.0 31.5,28.5"/><line x1="20" y1="20" x2="38" y2="12"/><polyline points="31.5,11.5 38.0,12.0 34.0,17.1"/></svg>'
  };
  const ACT_EMO = { quizz: '\u2753', puzzle: '\uD83E\uDDE9', memory: '\uD83C\uDCCF' };
  function actIcon(type) {
    const t = (type === 'tri' || type === 'quizz' || type === 'puzzle' || type === 'memory') ? type : 'assoc';
    return '<span class="act-ico act-ico-' + t + '" aria-hidden="true">' + (ACT_SVG[t] || ACT_EMO[t] || '') + '</span>';
  }
  M.activityIcon = actIcon;

  M.titleHtml = function (type) {
    const TL = { assoc: 'ASSOCIATIONS', tri: 'TRI', quizz: 'QUIZZ', puzzle: 'PUZZLE', memory: 'MEMORY' };
    let nm = '';
    try { nm = App.state.tableName(App.state.tableIndex()); } catch (err) { nm = ''; }
    return '<div class="dash-title-row"><h2 class="dash-title">' + (TL[type] || 'ASSOCIATIONS') + '</h2>' +
      '<input type="text" class="dash-name" data-table-name maxlength="40" ' +
      'placeholder="Nom de l\u2019activit\u00e9" aria-label="Nom de l\u2019activit\u00e9" value="' + esc(nm) + '">' +
      ((type === 'tri' || type === 'puzzle' || type === 'memory')
        ? '<button type="button" class="btn small dash-q-btn" data-act-questions="' + type + '" style="margin-left:auto" title="Voir toutes les questions de l\u2019exercice et les \u00e9l\u00e9ments auxquels elles sont rattach\u00e9es">\u2753 Questions</button>' : '') +
      (type === 'assoc' ? '' : '<button type="button" class="btn small dash-nav-btn" data-act-nav' +
        ((type === 'tri' || type === 'puzzle' || type === 'memory') ? ' style="margin-left:.4rem"' : ' style="margin-left:auto"') +
        ' title="Choisir quels boutons de navigation (pr\u00e9c\u00e9dent, suivant, enregistrer, recommencer) sont accessibles \u00e0 l\u2019\u00e9l\u00e8ve dans CETTE activit\u00e9">\uD83E\uDDED Navigation</button>') +
      '</div>';
  };
  /* Un seul écouteur pour tous les types : enregistrement à la validation. */
  document.addEventListener('change', (e) => {
    const inp = e.target && e.target.closest ? e.target.closest('[data-table-name]') : null;
    if (!inp) return;
    App.state.setTableName(App.state.tableIndex(), inp.value);
  });
  /* Titre du tableau de bord : en parcours vierge, « NOUVEAU PARCOURS » +
     nom du parcours ; sinon type d'activité + nom de l'activité. */
  function syncNameInput() {
    if (!root) return;
    const blank = !!(App.state.isBlank && App.state.isBlank());
    const h = root.querySelector('.dash-title');
    const inp = root.querySelector('.dash-name');
    if (h && inp) {
      let val = '';
      try {
        val = blank ? App.state.course().name : App.state.tableName(App.state.tableIndex());
      } catch (err) { val = ''; }
      h.textContent = blank ? 'NOUVEAU PARCOURS' : 'ASSOCIATIONS';
      if (blank) {
        inp.removeAttribute('data-table-name'); inp.setAttribute('data-course-name', '');
        inp.placeholder = 'Nom du parcours'; inp.setAttribute('aria-label', 'Nom du parcours');
      } else {
        inp.removeAttribute('data-course-name'); inp.setAttribute('data-table-name', '');
        inp.placeholder = 'Nom de l\u2019activité'; inp.setAttribute('aria-label', 'Nom de l\u2019activité');
      }
      if (document.activeElement !== inp && inp.value !== val) inp.value = val;
    }
    /* Parcours vierge : pas d'onglets ni d'outils, seulement le choix. */
    const hide = (el, on) => { if (el) el.style.display = on ? 'none' : ''; };
    hide(root.querySelector('.panel-head .tools'), blank);
    hide(root.querySelector(':scope > p.hint'), blank);
    hide(root.querySelector('.dash-tab-btns'), blank);
    if (blank) {
      maqTab = 'maquette';
      root.querySelectorAll('[data-mq-pane]').forEach((p) => { p.hidden = p.dataset.mqPane !== 'maquette'; });
      root.querySelectorAll('[data-mq-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.mqTab === 'maquette'));
    }
  }

  /* Double-clic sur « Présentation » : édition de la fenêtre. */
  document.addEventListener('dblclick', (e) => {
    const c = e.target && e.target.closest && e.target.closest('[data-tb-act="course"]');
    if (!c) return;
    e.preventDefault();
    if (App.teacher && App.teacher.openCourseIntroDialog) App.teacher.openCourseIntroDialog();
  });

  /* Nom du parcours + option « fenêtre d'information » (niveau séquence). */
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const cn = t.closest('[data-course-name]');
    if (cn) { App.state.setCourseName(cn.value); return; }
    const ci = t.closest('[data-course-intro-on]');
    if (ci) {
      const c = App.state.course();
      const cur = (c.intro && typeof c.intro === 'object') ? c.intro : { on: false, html: { title: '', html: '' } };
      c.intro = { on: !!ci.checked, html: cur.html || { title: '', html: '' } };
      App.state.saveCourse();
      if (ci.checked && App.teacher && App.teacher.openCourseIntroDialog) {
        const h = c.intro.html || {};
        if (!String(h.html || '').trim() && !String(h.title || '').trim()) App.teacher.openCourseIntroDialog();
      }
    }
  });

  M.mount = function (container) {
    root = container;
    root.innerHTML = `
      <div class="panel-head">
        ${M.titleHtml('assoc')}
        <div class="tools">
          <button type="button" class="btn small" id="mq-questions-btn"
                  title="Voir toutes les questions de l'exercice et les modules auxquels elles sont rattachées">❓ Questions</button>
          <button type="button" class="btn small" data-act-nav title="Choisir quels boutons de navigation (précédent, suivant, enregistrer, recommencer) sont accessibles à l'élève dans CETTE activité">🧭 Navigation</button>
          <span id="mq-status" class="mq-status" role="status" aria-live="polite"></span>
        </div>
      </div>
      <p class="hint">
        Tout se pilote ici : glissez les modules pour les déplacer ou les réordonner,
        ajoutez-en avec le bouton <strong>＋</strong> de chaque zone, éditez/visualisez/supprimez
        avec <strong>✎ 📄 🗑</strong> au survol des blocs, modifiez le titre, la consigne
        et les grilles avec les deux boutons <strong>⌗</strong> (un pour le plateau,
        un pour les réserves), voyez toutes les questions avec <strong>❓ Questions</strong>,
        réordonnez ou mélangez les lignes dans l'onglet <strong>Lignes de l'exercice</strong>.
        Enchaînez plusieurs tableaux d'exercices avec la barre <strong>Enchaînement</strong>
        (le bouton <strong>⛓</strong> entre deux tableaux règle la transition). Les couleurs,
        la taille du texte et les coins se règlent dans le cadre « Style général » ;
        chaque police se choisit dans sa fenêtre d'édition (titre, consigne, contenus).
        Chaque réglage est
        <strong>enregistré automatiquement</strong> (indicateur en haut à droite) et aussitôt
        visible dans les espaces élève et prof.
      </p>
      ${dashTabsHtml()}`;

    /* Le bloc « Enchaînement » vit HORS de l'aperçu re-rendu : il est
       épinglé au-dessus de la maquette et reste disponible sur TOUS les
       tableaux (navigation d'une maquette à l'autre, y compris quand on
       arrive sur un tableau autre que le premier). */
    /* Tableau de bord de la séquence : de préférence #seq-bar (div de tête
       dans le gabarit prof, VISIBLE quelle que soit la nature du tableau
       courant — associations ou tri). Repli historique : #mq-tables-slot,
       créé ici avant l'aperçu si le gabarit prof ne fournit pas #seq-bar. */
    let tablesSlot = document.getElementById('seq-bar');
    if (!tablesSlot) {
      tablesSlot = document.createElement('div');
      tablesSlot.className = 'mq-preview-col mq-tables-pinned';
      tablesSlot.id = 'mq-tables-slot';
      const previewCol = root.querySelector('#mq-preview');
      if (previewCol && previewCol.parentNode) {
        previewCol.parentNode.insertBefore(tablesSlot, previewCol);
      }
    }
    /* Délégation des clics sur le tableau de bord : #seq-bar vit HORS de
       root (frère du cadre .teacher), donc root.addEventListener('click')
       ne le capte pas — on le branche explicitement, une seule fois. */
    if (!root.contains(tablesSlot) && !tablesSlot.__seqBound) {
      tablesSlot.__seqBound = true;
      tablesSlot.addEventListener('click', onClick);
      /* Le glisser des pastilles (réordonner les tableaux) : #seq-bar est
         hors de root, le pointerdown doit donc y être branché aussi. */
      tablesSlot.addEventListener('pointerdown', onPointerDown);
    }

    draft = fromState();
    syncControls();
    renderPreview();
    setStatus('', false);

    root.addEventListener('pointerdown', onPointerDown);
    /* Perte de focus de la fenêtre (changement d'onglet/alt-tab) : terminer
       tout geste en cours, sinon la maquette se gèle. */
    window.addEventListener('blur', () => { if (rz) onResizeEnd(); if (drag) endDrag(); if (seqDrag) endSeqDrag(); });
    root.addEventListener('input', onFieldInput);
    root.addEventListener('change', onFieldInput);
    root.addEventListener('click', onClick);
    root.addEventListener('dblclick', onDblClick);
    const qBtn = root.querySelector('#mq-questions-btn');
    if (qBtn) qBtn.addEventListener('click', () => {
      if (App.teacher && App.teacher.openQuestionsOverview) App.teacher.openQuestionsOverview();
    });
    bindScoreBar();
    syncScoreBar();

    /* Style de layout : choisir une palette règle d'un coup principale,
       fond et texte (réglables ensuite à la main). */
    const pal = root.querySelector('#mq-palette');
    if (pal) pal.addEventListener('change', () => {
      const p = T.PALETTES[pal.value];
      if (!p) return;
      draft.theme = Object.assign({}, draft.theme, { primary: p.primary, bg: p.bg, ink: p.ink });
      syncControls();
      renderPreview();
      scheduleApply();
    });

    App.state.onChange(() => {
      /* Pendant un redimensionnement (ou un glisser effectif), on ne
         reconstruit PAS le brouillon : les largeurs en cours d'ajustement
         vivent dans les objets du brouillon, et une reconstruction ici les
         ferait revenir aux anciennes valeurs (« les tailles se remettent
         comme elles étaient »). Un enregistrement programmé peut très bien
         aboutir en plein glissement : il commit l'état courant du brouillon,
         et le commit final (au relâchement) réconcilie tout. */
      if (rz || (drag && drag.dragging)) return;
      if (applyTimer) { clearTimeout(applyTimer); applyTimer = null; }
      draft = fromState();
      syncControls();
      syncPalette();
      syncScoreBar();
      renderPreview();
      setStatus('', false);
    });
  };

  function syncControls() {
    root.querySelectorAll('[data-mq]').forEach((el) => {
      const key = el.dataset.mq;
      let v = getVal(key);
      if (key === 'theme.titleColor') v = v || draft.theme.ink;
      if (el.value !== v) el.value = v;
    });
  }

  /* =========================================================
     ENREGISTREMENT AUTOMATIQUE
     ========================================================= */
  function setStatus(text, busy) {
    const el = root && root.querySelector('#mq-status');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-busy', !!busy);
  }

  /* Programme l'application du brouillon après une courte pause :
   pendant le rendu en direct (glisser, redimensionner) rien n'est
   réécrit, c'est le dernier état qui fait foi. */
  function scheduleApply() {
    setStatus('Enregistrement…', true);
    clearTimeout(applyTimer);
    applyTimer = setTimeout(runApply, 600);
  }

  function runApply() {
    applyTimer = null;
    if (!applyDraft(true)) { setStatus('', false); return; }
    setStatus('✓ Enregistré', false);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      if (applyTimer == null) setStatus('', false);
    }, 2500);
  }

  function onFieldInput(e) {
    const own = e.target.closest && e.target.closest('[data-own-toggle]');
    if (own) {
      /* Personnaliser / suivre le style commun du parcours. */
      if (applyTimer != null) runApply();
      const fs = own.closest('.mq-stylebar') && own.closest('.mq-stylebar').querySelector('.mq-own-fields');
      if (fs) fs.disabled = !own.checked;
      gateWallpaper(root.querySelector('#mq-wallpaper-slot'), own.checked);
      App.state.setThemeOwn(own.checked);
      return;
    }
    const el = e.target.closest('[data-mq]');
    if (!el) return;
    const key = el.dataset.mq;
    setVal(key, (key === 'boardCols' || key === 'poolsCols') ? gridN(el.value) : el.value);
    if (String(key).indexOf('theme.') === 0) syncPalette();
    renderPreview();
    scheduleApply();
  }

  /* Double-clic sur un bloc de module (plateau, tiroirs, masqués) ou sur un
     bloc de réserve : ouvre la fenêtre d'édition à onglets du module. */
  function onDblClick(e) {
    const insEl = e.target.closest('[data-ins]');
    if (insEl) {
      const chip = insEl.parentNode;
      const mm = draft.modules.find((x) => x.id === (chip.dataset.dragId || chip.dataset.spanId));
      if (mm) {
        INS_KEYS[insEl.dataset.insKind].forEach((k) => { delete mm[k]; });
        renderPreview();
        scheduleApply();
      }
      return;
    }
    const chip = e.target.closest('.mq-mini, .mq-chip-module');
    if (!chip || !root.contains(chip)) return;
    if (chip.dataset.dragKind !== 'module') return;
    const id = chip.dataset.dragId;
    if (!id || !App.teacher) return;
    e.preventDefault();
    e.stopPropagation();
    App.teacher.editModule(id);
  }

  function onClick(e) {
    /* Onglets du tableau de bord (v135) : Style général / Score /
       Maquette / Lignes. */
    const tabBtn = e.target.closest('[data-mq-tab]');
    if (tabBtn) {
      maqTab = tabBtn.dataset.mqTab;
      root.querySelectorAll('[data-mq-tab]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.mqTab === maqTab));
      root.querySelectorAll('[data-mq-pane]').forEach((p) => {
        p.hidden = p.dataset.mqPane !== maqTab;
      });
      return;
    }
    /* Parcours vierge : choix de la première activité (crée le tableau et
       fait sortir du mode vierge — addTable remet blank à false). */
    const ciEdit = e.target.closest('[data-course-intro-edit]');
    if (ciEdit) {
      e.preventDefault(); e.stopPropagation();
      if (App.teacher && App.teacher.openCourseIntroDialog) App.teacher.openCourseIntroDialog();
      return;
    }
    const blankNew = e.target.closest('[data-blank-new]');
    if (blankNew) {
      e.preventDefault();
      e.stopPropagation();
      if (applyTimer != null) runApply();
      App.state.addTable(false, blankNew.dataset.blankNew);
      return;
    }
    /* Barre « Enchaînement » : changer de tableau, régler une transition.
       Le brouillon de la maquette est d'abord enregistré (sinon il serait
       perdu en changeant de tableau). */
    const tb = e.target.closest('[data-tb-act]');
    if (tb) {
      e.preventDefault();
      e.stopPropagation();
      if (applyTimer != null) runApply();
      const St = App.state;
      const act = tb.dataset.tbAct;
      const i = Number(tb.dataset.tbI) || 0;
      /* Après une réorganisation par glisser (relâchement sur la même
         pastille), le clic résiduel ne doit ni changer de tableau ni
         rouvrir la fenêtre de transition. */
      if ((act === 'switch' || act === 'chain') && seqSuppressClick) { seqSuppressClick = false; return; }
      if (act === 'switch') {
        const wasCourse = seqCourseSel;
        seqCourseSel = false;
        St.switchTable(i);
        if (wasCourse) renderSeqBar(document.getElementById('seq-bar') || document.getElementById('mq-tables-slot'));
      }
      else if (act === 'nav') {
        if (App.nav && App.nav.openCourseDialog) App.nav.openCourseDialog();
      }
      else if (act === 'test') {
        /* ▶ Tester : le tableau demandé devient le tableau courant, puis on
           passe dans la vue élève (comme un clic sur « Espace élève »). */
        if (seqCourseSel) {
          /* Test de la PRÉSENTATION : on repart du premier tableau, la fenêtre
             d'information s'ouvre comme chez l'élève. */
          const cs0 = St.course ? St.course() : {};
          if (!(cs0.intro && cs0.intro.on)) {
            window.alert('La présentation est désactivée : double-cliquez sur la pastille « Présentation » pour la rédiger et l\u2019activer.');
            return;
          }
          if (St.tableIndex() !== 0) St.switchTable(0);
          if (App.student && App.student.resetCourseIntro) App.student.resetCourseIntro();
        } else if (i !== St.tableIndex()) St.switchTable(i);
        /* Si un écran de fin était resté affiché d'une session élève
           précédente, le retirer : il recouvrirait la vue élève. */
        if (App.student && App.student.dismissEndScreen) App.student.dismissEndScreen();
        const stuBtn = document.querySelector('.mode-switch button[data-mode="student"]');
        if (stuBtn) stuBtn.click();
      }
      else if (act === 'add') openSeqAddMenu(St);
      else if (act === 'course') {
        /* Simple clic : on sélectionne la présentation (sans rien rouvrir ni
           re-rendre — le double-clic suivant doit retrouver la même pastille). */
        seqCourseSel = true;
        const bar = tb.closest('.mq-tables') || document;
        bar.querySelectorAll('.mq-tb-pill.is-current').forEach((x) => x.classList.remove('is-current'));
        tb.classList.add('is-current');
      }
      else if (act === 'chainfinal' && App.teacher && App.teacher.openTransitionDialog) App.teacher.openTransitionDialog('final');
      else if (act === 'final' && App.teacher && App.teacher.openFinalDialog) App.teacher.openFinalDialog();
      else if (act === 'del') {
        if (St.tableCount() > 1 &&
            window.confirm('Supprimer le tableau \u00ab ' + St.tableLabel(i) + ' \u00bb et sa transition ?')) {
          St.removeTable(i);
        }
      }
      else if (act === 'chain' && App.teacher && App.teacher.openTransitionDialog) {
        App.teacher.openTransitionDialog(i);
      }
      else if (act === 'info') {
        /* v139 : tiroir « Résumé » de l'activité sélectionnée. */
        tbSummaryOpen = !tbSummaryOpen;
        renderSeqBar(document.getElementById('seq-bar') || document.getElementById('mq-tables-slot'));
      }
      return;
    }
    /* Pilules de ligne : ouvrir l'éditeur de lignes sur l'onglet du module choisi */
    const qp = e.target.closest('[data-qrow]');
    if (qp) {
      e.preventDefault();
      e.stopPropagation();
      if (App.teacher && qp.dataset.qrow && qp.dataset.qmod) {
        App.teacher.editRowModule(qp.dataset.qrow, qp.dataset.qmod);
      }
      return;
    }
    /* Gestion des modules pilotée depuis les blocs et étiquettes de la maquette */
    const act = e.target.closest('[data-mq-act]');
    if (act) {
      e.preventDefault();
      e.stopPropagation();
      const id = act.dataset.actId;
      const A = App.teacher;
      if (!id || !A) return;
      if (act.dataset.mqAct === 'edit') A.editModule(id);
      else if (act.dataset.mqAct === 'contents') A.editInfoContents(id);
      else if (act.dataset.mqAct === 'view') A.moduleContents(id);
      else if (act.dataset.mqAct === 'color') openPoolColorDialog(id);
      else if (act.dataset.mqAct === 'del') A.removeModule(id);
      return;
    }
    const tog = e.target.closest('[data-drawer-toggle]');
    if (tog) {
      e.preventDefault();
      e.stopPropagation();
      const z = tog.dataset.drawerToggle;
      if (z) { drawerOpen[z] = !drawerOpen[z]; renderPreview(); }
      return;
    }
    const eq = e.target.closest('[data-mq-eq]');
    if (eq) {
      e.preventDefault();
      e.stopPropagation();
      draft.modules.forEach((m) => {
        if (m.role !== 'associate') return;
        if (eq.dataset.mqEq === 'pools') m.poolSpan = 1;
        else m.span = 1;
      });
      renderPreview();
      scheduleApply();
      return;
    }
    const sh = e.target.closest('[data-mq-shuffle]');
    if (sh) {
      e.preventDefault();
      e.stopPropagation();
      draft.rowIds = App.utils.shuffle(draft.rowIds);
      renderPreview();
      scheduleApply();
      return;
    }
    const dispoBtn = e.target.closest('[data-dispo]');
    if (dispoBtn) {
      e.preventDefault();
      e.stopPropagation();
      draft.poolsSide = dispoBtn.dataset.dispo;
      renderPreview();
      scheduleApply();
      return;
    }
    const dlg = e.target.closest('[data-mq-dialog]');
    if (dlg) {
      e.preventDefault();
      e.stopPropagation();
      const k = dlg.dataset.mqDialog;
      if (!App.teacher) return;
      if (k === 'gridboard') App.teacher.openBoardGridDialog();
      else if (k === 'gridpools') App.teacher.openReserveGridDialog();
      else if (k === 'infopanel') App.teacher.openInfoPanelDialog(dlg.dataset.mqZone);
      else if (k === 'intro') App.teacher.openIntroDialog();
      else App.teacher.openTextDialog(k);
      return;
    }
    const addBtn = e.target.closest('[data-mq-add]');
    if (addBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (App.teacher) App.teacher.addModule(addBtn.dataset.mqAdd);
      return;
    }
    const reset = e.target.closest('[data-mq-reset]');
    if (reset) {
      draft.theme[reset.dataset.mqReset] = '';
      syncControls(); renderPreview(); scheduleApply();
      return;
    }
    const btn = e.target.closest('button[id]');
    if (!btn) return;
    /* (le bouton « Style par défaut » a été retiré : décochez « Personnaliser le style de cette activité ») */
  }

  /* Applique le brouillon aux données officielles ; renvoie false si
     la disposition n'est pas applicable (mode silencieux : sans alerte). */
  function applyDraft(silent) {
    if (!draft.modules.some((m) => m.role === 'associate')) {
      if (!silent) alert('Il faut au moins un module « à associer » dans le plateau.');
      return false;
    }
    const c = clone(App.state.config());
    c.title = draft.title.trim();
    c.subtitle = draft.subtitle.trim();
    if (App.state.themeIsOwn && !App.state.themeIsOwn()) {
      /* Activité qui suit le style commun : seuls les réglages de titre/consigne lui appartiennent. */
      const keep = T.resolve(c.theme);
      ['titleSize', 'titleColor', 'subtitleSize', 'titleFont', 'subtitleFont'].forEach((k) => { keep[k] = T.resolve(draft.theme)[k]; });
      c.theme = keep;
    } else {
      c.theme = T.resolve(draft.theme);
    }
    c.layout = Object.assign({}, c.layout, {
      poolsSide: draft.poolsSide, boardCols: draft.boardCols, poolsCols: draft.poolsCols
    });
    delete c.layout.poolsWidth;      // réglage abandonné : remplacé par les marges individuelles
    /* v139 : ordre des bacs des réserves DISSOCIÉ de l'ordre du plateau.
       On ne l'enregistre que s'il diffère de l'ordre naturel (fichiers propres). */
    {
      const assocIds = draft.modules.filter((m) => m.role === 'associate').map((m) => String(m.id));
      const po = (draft.poolOrder || []).map(String).filter((x) => assocIds.indexOf(x) !== -1);
      assocIds.forEach((x) => { if (po.indexOf(x) === -1) po.push(x); });
      if (po.length && po.join('|') !== assocIds.join('|')) c.layout.poolOrder = po;
      else delete c.layout.poolOrder;
    }
    c.modules = clone(draft.modules);
    // updateConfig déclenche onChange (le brouillon est reconstruit) :
    // on garde donc l'ordre des lignes du brouillon AVANT l'appel.
    const rowIds = draft.rowIds.slice();
    App.state.updateConfig(c);
    App.state.reorderRows(rowIds);
    return true;
  }

  /* =========================================================
     APERÇU
     ========================================================= */
  const kindLabel = (m) => {
    const k = App.schema.kindInfo(m.kind);
    return k ? k.label : m.kind;
  };

  const SPANS = [[0.75, 'Étroite'], [1, 'Normale'], [1.5, 'Large'], [2, 'Très large']];

  /* v146 : marge INDIVIDUELLE d'un module, de chaque côté (en % de sa case) :
     poolL/poolR pour les réserves, boardL/boardR pour le plateau. La case
     (largeur relative réglée par les poignées intermédiaires) ne change pas ;
     la poignée extérieure ne déplace QUE son bord. */
  const INS_KEYS = { board: ['boardL', 'boardR'], pool: ['poolL', 'poolR'] };
  const insOf = (m, k) => { const v = Number(m && m[k]); return v > 0 ? Math.min(75, Math.round(v * 10) / 10) : 0; };
  const BAND_STYLE = 'position:absolute;top:0;bottom:0;pointer-events:none;z-index:-1;background:repeating-linear-gradient(45deg,rgba(100,116,139,.35) 0 4px,rgba(255,255,255,.6) 4px 8px);';
  const HANDLE_STYLE = 'position:absolute;top:12%;bottom:12%;width:7px;border-radius:3px;background:#2563eb;opacity:.75;cursor:ew-resize;z-index:0;touch-action:none;';
  const insetHtml = (m, kind) => {
    const k = INS_KEYS[kind];
    const l = insOf(m, k[0]), r = insOf(m, k[1]);
    const tip = 'Glisser : réduire ce module de ce côté (double-clic : pleine largeur)';
    return '<span data-ins-band="L" style="' + BAND_STYLE + 'left:0;width:' + l + '%"></span>' +
      '<span data-ins-band="R" style="' + BAND_STYLE + 'right:0;width:' + r + '%"></span>' +
      '<span data-ins="L" data-ins-kind="' + kind + '" title="' + tip + '" style="' + HANDLE_STYLE + 'left:calc(' + l + '% - 3px)"></span>' +
      '<span data-ins="R" data-ins-kind="' + kind + '" title="' + tip + '" style="' + HANDLE_STYLE + 'right:calc(' + r + '% - 3px)"></span>';
  };
  const RESIZER = '<div class="mq-resizer" title=""></div>';

  // Petits boutons d'édition placés dans l'aperçu (✎ textes, ⌗ grille, 🔀 lignes)
  const editBtn = (kind, label) =>
    '<button type="button" class="mq-edit" data-mq-dialog="' + kind + '" title="' + label + '">✎</button>';
  const SHUFFLE_BTN = '<button type="button" class="mq-edit" data-mq-shuffle ' +
    'title="Mélanger les lignes (ordre aléatoire)">🔀</button>';
  /* Modale de consignes au démarrage (option PAR tableau, tous types). */
  const INTRO_BTN = '<button type="button" class="mq-edit" data-mq-dialog="intro" ' +
    'title="Consignes au démarrage : modale affichée à l\'élève à son arrivée sur l\'activité (option)">💬</button>';
  /* Deux boutons ⌗ distincts : celui du plateau règle la disposition du
     plateau, celui des réserves la présentation des réserves (bacs par
     ligne, disposition et couleur de chaque bac). Les panneaux d'info ont
     leurs propres boutons ⚙ (tiroirs « Infos »). */
  const GRID_BOARD_BTN = '<button type="button" class="mq-edit" data-mq-dialog="gridboard" ' +
    'title="Grille du plateau : modules par ligne">⌗</button>';
  const GRID_POOLS_BTN = '<button type="button" class="mq-edit" data-mq-dialog="gridpools" ' +
    'title="Présentation des réserves : bacs par ligne, disposition dans chaque bac, couleur">⌗</button>';
  /* Boutons ⇔ : remettre une répartition homogène (toutes les largeurs
     égales sur chaque ligne) — pour le plateau ou pour les bacs. */
  const EQ_BOARD_BTN = '<button type="button" class="mq-edit" data-mq-eq="board" ' +
    'title="Égaliser les largeurs du plateau (répartition homogène)">⇔</button>';
  const EQ_POOLS_BTN = '<button type="button" class="mq-edit" data-mq-eq="pools" ' +
    'title="Égaliser les bacs des réserves (répartition homogène)">⇔</button>';

  /* Bloc d'un module du plateau ou d'une zone latérale/masquée.
     Les boutons ✎ 📝 📄 🗑 apparaissent au survol PARTOUT (plateau, réserves,
     tiroirs, modules masqués) : chaque module reste éditable, visualisable et
     supprimable quel que soit son emplacement — le double-clic ouvre toujours
     la fenêtre d'édition à onglets. */
  /* Couleurs des cases du plateau (⌗ plateau) : fond et contour réglés
     par colonne (fenêtre ⌗ → sélection d'une colonne), avec repli sur les
     réglages globaux du plateau. Comme pour les bacs des réserves, la
     maquette montre ce que verra l'élève. Sans aucun réglage (ni par
     colonne ni global), on garde l'apparence standard des blocs. */
  function slotChipStyle(m) {
    const L = (App.state.config() && App.state.config().layout) || {};
    const w = (m.slotBorderW != null) ? m.slotBorderW : (L.slotBorderW != null ? L.slotBorderW : null);
    const c = m.slotBorderC || L.slotBorderC || '';
    const bg = m.slotBg || L.slotBg || '';
    if (w == null && !c && !bg) return '';
    const parts = [];
    if (bg) parts.push('background:' + esc(bg));
    parts.push('border:' + Math.max(1, Number(w) || 1) + 'px dashed ' + esc(c || '#cbd5e1'));
    return parts.join(';');
  }

  function moduleChip(m, showWidth) {
    const span = Number(m.span) || 1;
    const slotDecls = showWidth ? slotChipStyle(m) : '';
    const decls = 'flex-grow:' + span + ';flex-basis:0;min-width:0' +
      (showWidth ? ';position:relative;isolation:isolate' : '') +
      (slotDecls ? ';' + slotDecls : '');
    const style = showWidth ? ' style="' + decls + '"' : '';
    const badge = showWidth ? '' : '<span class="badge">' + esc(kindLabel(m)) + '</span>';
    const lock = (m.unlockAfter && m.unlockAfter.length)
      ? ' <span class="badge" title="Verrou pédagogique actif">🔒</span>' : '';
    /* Questions posées dans la fenêtre de visualisation : le prof voit d'un
       coup d'œil où il a placé des questions (❓). */
    const qmark = (App.utils.qNormalize(m).length)
      ? ' <span class="badge" title="Contient des questions">❓</span>' : '';
    const actions = chipActions(m.id, false, m.role === 'informative');
    return '<div class="mq-chip mq-chip-module' + (m.role === 'associate' ? ' is-assoc' : '') +
      '" data-drag-kind="module" data-drag-id="' + esc(m.id) + '" title="' + esc(m.id) + '"' + style + '>' +
      '<span class="mq-grip" aria-hidden="true">⣿</span>' +
      '<span class="mq-name">' + esc(modLabel(m)) + '</span>' +
      badge + lock + qmark +
      actions + (showWidth ? insetHtml(m, 'board') : '') + '</div>';
  }

  function zoneHtml(name, title, inner, cls, itemsAttr, labelExtra) {
    const plus = ADD_ZONE[name]
      ? '<button type="button" class="mq-add" data-mq-add="' + ADD_ZONE[name] + '" title="Ajouter un module">＋</button>' : '';
    return '<div class="mq-zone ' + (cls || '') + '" data-zone="' + name + '">' +
      '<div class="mq-zone-label">' + title + plus + (labelExtra || '') + '</div>' +
      '<div class="mq-zone-items"' + (itemsAttr || '') + '>' + (inner || '<span class="mq-empty">Déposez ici</span>') + '</div>' +
      '</div>';
  }

  /* Tiroirs repliables des panneaux gauche/droit : même structure de zone
     (mq-zone mq-side + data-zone) pour le dépôt, mais le corps se replie.
     État de session uniquement : fermés au chargement de la page. */
  const drawerOpen = { left: false, right: false };

  /* Organisation du panneau d'info : réglage PAR PANNEAU (infoColsLeft /
     infoColsRight), avec repli sur l'ancien réglage global infoCols. */
  function sideInfoCols(name) {
    const l = (App.state.config() && App.state.config().layout) || {};
    const v = name === 'right' ? l.infoColsRight : l.infoColsLeft;
    const n = Number(v === undefined ? l.infoCols : v);
    return (n === 2 || n === 3) ? n : 1;
  }

  function sideDrawerHtml(name, title) {
    const mods = draft.modules.filter((m) => m.role === 'informative' && m.zone === name);
    const open = !!drawerOpen[name];
    /* Aspect du panneau (⚙ du tiroir « Infos ») : fond (avec transparence
       possible) et contour — la maquette montre ce que verra l'élève. */
    const lD = (App.state.config() && App.state.config().layout) || {};
    const dKey = (k) => k + (name === 'right' ? 'Right' : 'Left');
    const dDecls = [];
    const dBg = lD[dKey('infoBg')];
    if (dBg === 'none') dDecls.push('background:transparent');
    else if (dBg) dDecls.push('background:' + esc(dBg));
    if (lD[dKey('infoBorderW')] !== undefined) {
      const dW = Math.max(0, Math.floor(Number(lD[dKey('infoBorderW')]) || 0));
      if (dW >= 1) dDecls.push('border:' + dW + 'px solid ' + esc(lD[dKey('infoBorderC')] || '#e2e8f0'));
      else dDecls.push('border:none');
    }
    const plus = ADD_ZONE[name]
      ? '<button type="button" class="mq-add" data-mq-add="' + ADD_ZONE[name] + '" title="Ajouter un module">＋</button>' : '';
    /* Bouton de présentation du panneau (organisation des modules d'info),
       à gauche du bouton ＋ — ces options de pool ne figurent plus dans la
       fenêtre d'édition d'un module seul. */
    const gear = '<button type="button" class="mq-add mq-drawer-gear" data-mq-dialog="infopanel" data-mq-zone="' + name + '" title="Présentation de CE panneau : organisation de ses modules d\'info" aria-label="Présentation du panneau d\'information">\u2699</button>';
    return '<div class="mq-zone mq-side mq-drawer ' + (open ? 'is-open' : 'is-closed') + '" data-zone="' + name + '">' +
      '<div class="mq-drawer-head-row">' +
        '<button type="button" class="mq-drawer-head" data-drawer-toggle="' + name + '" aria-expanded="' + open + '">' +
          '<span class="mq-drawer-chevron" aria-hidden="true">' + (open ? '\u25bd' : '\u25b7') + '</span>' +
          '<span class="mq-drawer-title">' + esc(title) + '</span>' +
          '<span class="mq-drawer-count" title="Modules dans ce panneau">' + mods.length + '</span>' +
        '</button>' + gear + plus +
      '</div>' +
      '<div class="mq-drawer-body" data-cols="' + sideInfoCols(name) + '"' +
        (dDecls.length ? ' style="' + dDecls.join(';') + '"' : '') + (open ? '' : ' hidden') + '>' +
        (mods.length ? mods.map(moduleChip).join('') : '<span class="mq-empty">Déposez ici</span>') +
      '</div>' +
      '</div>';
  }

  function rowChips() {
    const rows = App.state.rows();
    const byId = new Map(rows.map((r) => [String(r.id), r]));
    const first = draft.modules.find((m) => m.role === 'associate');
    const type = first && App.schema.Types[first.kind];
    const mods = draft.modules.filter((m) => m.role === 'associate');
    return draft.rowIds.map((id, i) => {
      const r = byId.get(id);
      let s = '';
      if (r && type && r.cells[first.id] != null) s = String(type.summary(r.cells[first.id]) || '');
      if (s.length > 22) s = s.slice(0, 22) + '…';
      /* Pilules : accès direct aux questions de chaque élément de la ligne,
         sans passer par la fenêtre 📄 « contenus en place ». */
      let pills = '';
      if (r) {
        pills = '<span class="mq-qpills">' + mods.map((m) => {
          if (r.cells[m.id] == null) return '';
          const rowQ = (r.questions && Array.isArray(r.questions[m.id])) ? r.questions[m.id].length : 0;
          const qCount = rowQ || App.utils.qNormalize(m).length;
          const mark = qCount
            ? '<span class="qpill-mark">❓' + qCount + '</span>'
            : '<span class="qpill-mark qpill-empty">＋</span>';
          return '<button type="button" class="mq-qpill" data-qrow="' + esc(id) + '" data-qmod="' + esc(m.id) + '"' +
            ' title="Questions de « ' + esc(modLabel(m)) + ' » dans cette ligne">' +
            '<span class="qpill-label">' + esc(modLabel(m)) + '</span>' + mark + '</button>';
        }).join('') + '</span>';
      }
      return '<div class="mq-chip mq-chip-row" data-drag-kind="row" data-drag-id="' + esc(id) + '">' +
        '<span class="mq-grip" aria-hidden="true">⠿</span>' + (i + 1) + ' · ' + esc(s || '(vide)') + pills + '</div>';
    }).join('');
  }

  /* Couleur pastel d'un bac de réserves (choix dans un échantillon) */
  const PASTELS = [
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

  function openPoolColorDialog(id) {
    const m = draft.modules.find((x) => x.id === id);
    if (!m) return;
    const cur = m.poolColor || '';
    const sw = PASTELS.map(([v, l]) =>
      '<button type="button" class="swatch' + (v === cur ? ' is-selected' : '') +
      '" data-swatch="' + esc(v) + '" style="background:' + (v || '#fff') +
      '" title="' + esc(l) + '" aria-label="' + esc(l) + '"></button>').join('');
    App.modal.open({
      title: 'Couleur du bac « ' + modLabel(m) + ' » (affiché dans les réserves)',
      html: '<div class="swatch-list">' + sw + '</div>' +
        '<p class="hint">La couleur teinte le fond du bac côté élève.</p>'
    });
    [...document.querySelectorAll('[data-swatch]')].forEach((btn) => {
      btn.addEventListener('click', () => {
        m.poolColor = btn.dataset.swatch || '';
        if (!m.poolColor) delete m.poolColor;
        App.modal.close();
        renderPreview();
        scheduleApply();
      });
    });
  }

  /* =========================================================
     MENU « ＋ Tableau » : choix du TYPE du nouveau tableau
     (Associations ou Tri). Le type est fixé à la création et ne se
     change plus ensuite — d'où ce menu à chaque ajout.
     ========================================================= */
  function openSeqAddMenu(St) {
    if (!App.modal || !App.modal.open) { St.addTable(true); return; }
    App.modal.open({
      title: 'Ajouter un tableau à la séquence — quel type d\'exercice ?',
      html:
        '<div class="seq-add-menu">' +
        '<button type="button" class="seq-add-btn" data-seq-add="assoc">' +
        '<strong>' + actIcon('assoc') + ' Associations</strong>' +
        '<small>Réserve d\'étiquettes à déposer sur le plateau (l\'exercice historique de l\'application).</small>' +
        '</button>' +
        '<button type="button" class="seq-add-btn" data-seq-add="tri">' +
        '<strong>' + actIcon('tri') + ' Tri</strong>' +
        '<small>Une collection d\'éléments à trier dans plusieurs bacs.</small>' +
        '</button>' +
        '<button type="button" class="seq-add-btn" data-seq-add="quizz">' +
        '<strong>' + actIcon('quizz') + ' Quizz</strong>' +
        '<small>Des questions (image, texte enrichi, page web, son, vidéo) et des réponses — QCM ou saisie libre.</small>' +
        '</button>' +
        '<button type="button" class="seq-add-btn" data-seq-add="puzzle">' +
        '<strong>' + actIcon('puzzle') + ' Puzzle</strong>' +
        '<small>Une image découpée en pièces à reconstituer (chrono et points au choix).</small>' +
        '</button>' +
        '<button type="button" class="seq-add-btn" data-seq-add="memory">' +
        '<strong>' + actIcon('memory') + ' Memory</strong>' +
        '<small>Des paires de cartes à retrouver (images, textes), avec mémorisation, pénalité et chrono au choix.</small>' +
        '</button>' +
        '</div>' +
        '<p class="hint">Le type d\'un tableau est fixé à sa création : il ne peut plus être modifié ensuite. ' +
        'Le tableau est ajouté à la fin de la séquence.</p>'
    });
    [...document.querySelectorAll('[data-seq-add]')].forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.seqAdd;
        App.modal.close();
        if (kind === 'tri' || kind === 'quizz' || kind === 'puzzle' || kind === 'memory') {
          St.addTable(false, kind);
        } else {
          const inherit = window.confirm(
            'Nouveau tableau : quelle présentation ?\n\n' +
            'OK — Reprendre la mise en forme du tableau actuel (thème, disposition des bacs et du plateau, contours, score, bacs, titre, consigne). Seules les lignes démarrent vides.\n\n' +
            'Annuler — Partir d\'une page blanche (présentation par défaut).'
          );
          St.addTable(inherit, 'assoc');
        }
      });
    });
  }

  /* =========================================================
     BARRE « ENCHAÎNEMENT » — les tableaux de l'exercice. Le bouton ⛓
     entre deux tableaux ouvre la fenêtre de transition (écrans entre les
     deux, avec ou sans questions). ＋ Tableau : ajoute un tableau à la suite.
     ========================================================= */
  /* v139 : tiroir « Résumé » de l'Enchaînement — pour l'activité
     sélectionnée : la ou les consignes, les points attribuables (barème de
     l'activité + questions + bonus de temps) et le nombre de questions. */
  let tbSummaryOpen = false;
  function tableSummaryHtml(i) {
    const St = App.state;
    const t = St.tables()[i];
    if (!t) return '';
    const type = St.tableType(i);
    const title = St.tableLabel(i);
    const typeLabel = type === 'tri' ? 'Tri' : type === 'quizz' ? 'Quizz' : type === 'puzzle' ? 'Puzzle' : type === 'memory' ? 'Memory' : 'Associations';
    const strip = (h) => (App.utils.stripHtml ? String(App.utils.stripHtml(h)) : String(h).replace(/<[^>]*>/g, ' '));
    const fmt = (n) => (Math.round((Number(n) || 0) * 2) / 2).toString().replace('.', ',');
    let sub = '';
    if (type === 'assoc') sub = (t.config && t.config.subtitle) || '';
    else if (type === 'tri') sub = (t.tri && t.tri.subtitle) || '';
    else if (type === 'quizz') sub = (t.quizz && t.quizz.subtitle) || '';
    else if (type === 'puzzle') sub = (t.puzzle && t.puzzle.subtitle) || '';
    else if (type === 'memory') sub = (t.memory && t.memory.subtitle) || '';
    const consigneTxt = strip(String(sub || '')).replace(/\s+/g, ' ').trim();
    const introOn = !!(t.config && t.config.intro && t.config.intro.on);
    const bonuses = (t.config && t.config.scoring && Array.isArray(t.config.scoring.timeBonuses)) ? t.config.scoring.timeBonuses : [];
    let ptsTxt = '';
    let ptsTotal = 0;
    let qCountTxt = null;
    if (type === 'assoc') {
      const rowsN = Array.isArray(t.rows) ? t.rows.length : 0;
      const mods = ((t.config && t.config.modules) || []).filter((m) => m.role === 'associate');
      const sc = (t.config && t.config.scoring) || {};
      const mode = sc.mode || 'all-or-nothing';
      if (mode === 'pairs') {
        ptsTotal = rowsN * mods.length;
        ptsTxt = fmt(ptsTotal) + ' (1 point par étiquette bien placée — ' + rowsN + ' × ' + mods.length + ')';
      } else if (mode === 'weighted') {
        const wgt = sc.weights || {};
        const sum = mods.reduce((s, m) => s + (Number(wgt[m.id]) || 1), 0);
        ptsTotal = rowsN * sum;
        ptsTxt = fmt(ptsTotal) + ' (valeurs par module — ' + rowsN + ' lignes × ' + fmt(sum) + ')';
      } else {
        ptsTotal = rowsN;
        ptsTxt = fmt(ptsTotal) + ' (1 point par ligne juste — ' + rowsN + ' lignes)';
      }
      const qmode = sc.questions || 'points';
      const qPtsOf = (qs) => qs.reduce((s, q) => s + (App.utils.qMaxPoints ? App.utils.qMaxPoints(q) : (Number(q.points) || 1)), 0);
      let qsAll = [];
      mods.forEach((m) => { qsAll = qsAll.concat(App.utils.qNormalize ? App.utils.qNormalize(m) : (m.questions || [])); });
      (t.rows || []).forEach((r) => {
        const rq = (r && r.questions) || {};
        Object.keys(rq).forEach((mid) => {
          qsAll = qsAll.concat(App.utils.qNormalize ? App.utils.qNormalize({ questions: rq[mid] }) : (rq[mid] || []));
        });
      });
      qCountTxt = String(qsAll.length);
      if (qsAll.length && qmode === 'one') { ptsTotal += qsAll.length; ptsTxt += ' + ' + qsAll.length + ' pt(s) de questions (1 par question juste)'; }
      else if (qsAll.length && qmode === 'points') { const qp = qPtsOf(qsAll); ptsTotal += qp; ptsTxt += ' + ' + fmt(qp) + ' pt(s) de questions (barème du prof)'; }
      else if (qsAll.length) ptsTxt += ' (questions hors score)';
    } else if (type === 'tri') {
      const items = (t.tri && t.tri.items) || [];
      const correct = (t.tri && t.tri.correct) || {};
      const counted = items.filter((it) => correct[String(it.id)]);
      const ptsOf = (it) => (it.pts == null ? 1 : Math.max(0, Math.round((Number(it.pts) || 0) * 2) / 2));
      ptsTotal = counted.reduce((s, it) => s + ptsOf(it), 0);
      ptsTxt = fmt(ptsTotal) + ' (' + counted.length + ' élément(s) classé(s) — valeur de chaque élément au choix du prof)';
    } else if (type === 'quizz') {
      const qs = (t.quizz && t.quizz.questions) || [];
      ptsTotal = qs.reduce((s, q) => s + Math.max(0, Number(q.points) || 1), 0);
      ptsTxt = fmt(ptsTotal) + ' (' + qs.length + ' question(s), barème question par question)';
      qCountTxt = String(qs.length);
    } else if (type === 'puzzle') {
      const pz = t.puzzle || {};
      const pieces = Math.max(1, Number(pz.cols) || 4) * Math.max(1, Number(pz.rows) || 4);
      const per = Math.max(0, Number(pz.ptsPerPiece) || 1);
      ptsTotal = pieces * per;
      ptsTxt = fmt(ptsTotal) + ' (' + pieces + ' pièces × ' + fmt(per) + ' pt(s))';
      const bonus = Number(pz.bonus) || 0;
      if (Number(pz.minutes) > 0 && bonus > 0) { ptsTotal += bonus; ptsTxt += ' + ' + fmt(bonus) + ' pt(s) de bonus (fini en ≤ ' + Number(pz.minutes) + ' min)'; }
    } else if (type === 'memory') {
      const mm = t.memory || {};
      const okF = (f) => !!(f && (f.item || (f.text && String(f.text.text || '').trim())));
      const np = (mm.pairs || []).filter((p) => p && okF(p.a) && okF(p.b)).length;
      const gd = (mm.score && mm.score.good != null) ? Math.max(0, Number(mm.score.good) || 0) : 1;
      const pen = Math.max(0, Number(mm.score && mm.score.penalty) || 0);
      ptsTotal = np * gd;
      ptsTxt = fmt(ptsTotal) + ' (' + np + ' paire(s) × ' + fmt(gd) + ' pt(s)' + (pen > 0 ? ', pénalité ' + fmt(pen) + ' pt par erreur' : '') + ')';
      qCountTxt = String(np);
    }
    if (bonuses.length) {
      const bPts = bonuses.reduce((s, b) => s + (Number(b.pts) || 0), 0);
      ptsTotal += bPts;
      ptsTxt += ' + ' + fmt(bPts) + ' pt(s) de bonus de temps (' + bonuses.length + ')';
    }
    return '<div class="mq-tb-drawer-title">Résumé — « ' + esc(title||'') + ' » <span class="mq-tb-sum-muted">(' + typeLabel + ')</span></div>' +
      '<ul>' +
      '<li><strong>Consigne(s) :</strong> ' + (consigneTxt ? esc(consigneTxt) : '<span class="mq-tb-sum-muted">aucune</span>') +
        (introOn ? ' <span class="mq-tb-sum-muted">+ modale de consignes au démarrage (activée)</span>' : '') + '</li>' +
      '<li><strong>Points attribuables :</strong> ' + esc(ptsTxt) + '</li>' +
      (qCountTxt != null ? '<li><strong>Questions :</strong> ' + esc(qCountTxt) + '</li>' : '') +
      '</ul>';
  }
  M.summaryHtml = function (i) { return tableSummaryHtml(i); };

  function tableBarHtml() {
    const tables = App.state.tables();
    const cur = App.state.tableIndex();
    /* Parcours vierge : sans activité, « Tester » n'a pas de sens. */
    const blankMode = !!(App.state.isBlank && App.state.isBlank());
    if (lastSeqCur !== cur) { seqCourseSel = false; lastSeqCur = cur; }
    const seq = [];     // zone « tableaux et transitions »
    const tools = [];   // zone « outils »
    const cs = (App.state.course && App.state.course()) || {};
    const introOn = !!(cs.intro && cs.intro.on);
    const finOn = !!(cs.final && cs.final.on);
    /* Début de l'enchaînement : fenêtre de présentation du parcours. */
    if (!blankMode) {
      seq.push('<button type="button" class="mq-tb-pill mq-tb-course' + (introOn ? ' is-on' : ' is-off') + (seqCourseSel ? ' is-current' : '') + '" data-tb-act="course" ' +
        'title="Fenêtre d\'information affichée avant le début du parcours — cliquez pour la sélectionner (▶ Tester la joue), double-cliquez pour la rédiger">📋 Présentation' + (introOn ? '' : ' (désactivée)') + '</button>');
    }
    tables.forEach((t, i) => {
      if (i) {
        seq.push('<button type="button" class="mq-tb-chain" data-tb-act="chain" data-tb-i="' + (i - 1) + '"' +
          ' title="Transition entre \u00ab ' + esc(App.state.tableLabel(i - 1)) + ' \u00bb et \u00ab ' + esc(App.state.tableLabel(i)) +
          ' \u00bb — cliquez pour la régler, ou glissez-la sur une autre pour les échanger">⛓</button>');
      }
      const isTri = App.state.tableType ? App.state.tableType(i) === 'tri' : false;
      const isQuizz = App.state.tableType ? App.state.tableType(i) === 'quizz' : false;
      const isPuzzle = App.state.tableType ? App.state.tableType(i) === 'puzzle' : false;
      const isMemory = App.state.tableType ? App.state.tableType(i) === 'memory' : false;
      seq.push('<button type="button" class="mq-tb-pill' + (i === cur && !seqCourseSel ? ' is-current' : '') + (isTri ? ' mq-tb-type-tri' : '') + '" data-tb-act="switch" data-tb-i="' + i + '"' +
        ' title="Travailler sur ce tableau — ou glisser la pastille pour réordonner la séquence' + (isTri ? ' (exercice de tri)' : (isQuizz ? ' (quizz)' : (isPuzzle ? ' (puzzle)' : (isMemory ? ' (memory)' : '')))) + '">' + '<span class="mq-tb-label">' + actIcon(App.state.tableType ? App.state.tableType(i) : 'assoc') + ' <span class="mq-tb-name">' + (esc(App.state.tableName(i) || '') || (i + 1)) + '</span></span></button>');
    });
    /* Fin de l'enchaînement : transition vers la fenêtre finale, puis la fenêtre. */
    if (!blankMode && tables.length) {
      seq.push('<button type="button" class="mq-tb-chain mq-tb-chain-final" data-tb-act="chainfinal" data-tb-final="1"' +
        ' title="Transition entre \u00ab ' + esc(App.state.tableLabel(tables.length - 1)) + ' \u00bb et la fenêtre finale — cliquez pour la régler">⛓</button>');
      seq.push('<button type="button" class="mq-tb-pill mq-tb-final' + (finOn ? ' is-on' : ' is-off') + '" data-tb-act="final" ' +
        'title="Fenêtre affichée à la fin du dernier tableau : réussites et message de fin — cliquez pour la rédiger">🏁 Fenêtre finale' + (finOn ? '' : ' (désactivée)') + '</button>');
    }
    /* Outils : ajouter, tester… la poubelle toujours en dernier. */
    tools.push('<button type="button" class="mq-tb-pill mq-tb-add" data-tb-act="add" title="Ajouter une activité à la suite du parcours"><span class="mq-add-ico">＋</span><span class="mq-tb-label">Ajouter une activité</span></button>');
    if (!blankMode) {
      tools.push('<button type="button" class="mq-tb-pill mq-tb-test" data-tb-act="test" data-tb-i="' + cur + '"' +
        ' title="Essayer « ' + esc(App.state.tableLabel(cur)) + ' » comme le verra l\'élève">▶ Tester</button>');
    }
    if (tables.length > 1) {
      tools.push('<button type="button" class="mq-tb-pill mq-tb-del" data-tb-act="del" data-tb-i="' + cur + '" title="Supprimer l\'activité courante">🗑 Effacer</button>');
    }
    let courseName = '';
    try { courseName = App.state.course().name; } catch (err) {}
    return '<div class="mq-tables"><div class="mq-seq-head"><span class="mq-tables-title">Parcours d\u2019activités</span>' +
      '<button type="button" class="mq-seq-toggle" data-seq-toggle title="Replier ou déplier le parcours" aria-label="Replier ou déplier le parcours"></button></div>' +
      (blankMode ? '' : '<input type="text" class="mq-course-name" data-course-name maxlength="60" ' +
        'placeholder="Nom du parcours" aria-label="Nom du parcours" value="' + esc(courseName) + '">') +
      (blankMode ? '' : '<button type="button" class="btn small mq-nav-course" data-tb-act="nav" ' +
        'title="Choisir, pour tout le parcours, quels boutons de navigation l\'élève peut utiliser">🧭 Configurer la navigation</button>') +
      '<div class="mq-tb-zones">' +
      '<div class="mq-seq-zone"><span class="mq-zone-cap">Activités et transition</span>' +
      '<div class="mq-seq-row">' + seq.join('') + '</div></div>' +
      '<div class="mq-tools-zone"><span class="mq-zone-cap">Outils</span>' +
      '<div class="mq-tools-row">' + tools.join('') + '</div></div>' +
      '</div></div>';
  }

  function blankIntroOn() {
    try { const c = App.state.course(); return !!(c.intro && c.intro.on); } catch (err) { return false; }
  }

  function renderPreview() {
    syncNameInput();
    const wpSlot = root && root.querySelector('#mq-wallpaper-slot');
    if (wpSlot && !(App.state.isBlank && App.state.isBlank()) && !wpSlot.contains(document.activeElement)) {
      M.renderWallpaper(wpSlot);
      gateWallpaper(wpSlot, !(App.state.themeIsOwn) || App.state.themeIsOwn());
    }
    const rpane = root && root.querySelector('#mq-pane-resume');
    if (rpane) rpane.innerHTML = (App.state.isBlank && App.state.isBlank()) ? '' : tableSummaryHtml(App.state.tableIndex());
    /* =============================================================
       PARCOURS VIERGE : après « Tout effacer », aucune activité n'existe
       encore. La maquette affiche alors UNIQUEMENT un panneau de choix
       d'activité — c'est ce choix qui fait apparaître la maquette de
       l'exercice correspondant (le type est fixé à la création).
       ============================================================== */
    const blankMode = !!(App.state.isBlank && App.state.isBlank());
    try { root.classList.toggle('mq-blank', blankMode); } catch (err) {}
    if (blankMode) {
      const pv = document.getElementById('mq-preview') || root.querySelector('#mq-preview');
      if (pv) {
        pv.innerHTML =
          '<div class="mq-blank-panel">' +
            '<p class="mq-blank-title">Nouveau parcours — choisissez la première activité</p>' +
            '<p class="hint">La maquette de l\'exercice apparaîtra ici dès que l\'activité sera choisie. ' +
            'Le type d\'une activité est fixé à sa création.</p>' +
            '<div class="mq-blank-choices">' +
              '<button type="button" class="mq-blank-btn" data-blank-new="assoc">' +
                '<strong>' + actIcon('assoc') + ' Associations</strong>' +
                '<small>Réserve d\'étiquettes à déposer sur le plateau (l\'exercice historique de l\'application).</small>' +
              '</button>' +
              '<button type="button" class="mq-blank-btn" data-blank-new="tri">' +
                '<strong>' + actIcon('tri') + ' Tri</strong>' +
                '<small>Une collection d\'éléments à trier dans plusieurs bacs.</small>' +
              '</button>' +
              '<button type="button" class="mq-blank-btn" data-blank-new="quizz">' +
                '<strong>' + actIcon('quizz') + ' Quizz</strong>' +
                '<small>Des questions (image, texte, page web, son, vidéo) et des réponses — QCM ou saisie libre.</small>' +
              '</button>' +
              '<button type="button" class="mq-blank-btn" data-blank-new="puzzle">' +
                '<strong>' + actIcon('puzzle') + ' Puzzle</strong>' +
                '<small>Une image découpée en pièces à reconstituer (chrono et points au choix).</small>' +
              '</button>' +
              '<button type="button" class="mq-blank-btn" data-blank-new="memory">' +
                '<strong>' + actIcon('memory') + ' Memory</strong>' +
                '<small>Des paires de cartes à retrouver (images, textes), avec mémorisation, pénalité et chrono au choix.</small>' +
              '</button>' +
            '</div>' +
            '<div class="mq-blank-options" style="margin-top:1rem;padding-top:.75rem;border-top:1px solid #e2e8f0;text-align:center">' +
              '<button type="button" class="btn link" data-course-intro-edit title="Ouvre l\u2019\u00e9diteur : d\u00e8s qu\u2019un contenu est r\u00e9dig\u00e9, la fen\u00eatre est cr\u00e9\u00e9e">' +
              '\u270e Afficher une fen\u00eatre d\u2019information sur le parcours avant le d\u00e9but (texte enrichi)' +
              (blankIntroOn() ? ' \u2014 r\u00e9dig\u00e9e \u2713' : '') + '</button>' +
            '</div>' +
          '</div>';
      }
    }
    /* La barre « Enchaînement » est rendue EN DERNIER, dans un essai/attrapé
       séparé (voir la fin de cette fonction) : même si la construction de
       l'aperçu échoue n'importe où, la navigation entre tableaux reste
       garantie. En mode vierge, le panneau de choix a DÉJÀ rempli #mq-preview
       : on saute l'aperçu normal (qui l'écraserait) mais on rend quand même
       la barre Enchaînement (＋ Tableau suffit sans activité). */
    const tablesSlot = document.getElementById('seq-bar') || root.querySelector('#mq-tables-slot');
    if (blankMode) { renderSeqBar(tablesSlot); return; }
    try {
    const t = T.resolve(draft.theme);
    const applied = T.scaleValue(T.resolve(App.state.config().theme).scale);
    const pv = T.scaleValue(t.scale) / applied;
    const vars = T.vars(t);
    const style = Object.keys(vars).map((k) => k + ':' + vars[k]).join(';') + ';--pv:' + pv;

    const assoc = draft.modules.filter((m) => m.role === 'associate');
    /* v139 : l'ordre des bacs des RÉSERVES peut être DISSOCIÉ de l'ordre des
       colonnes du plateau (draft.poolOrder). Sans ordre mémorisé, même ordre. */
    const poolsList = (() => {
      const wanted = (draft.poolOrder || []).map(String);
      const out = [];
      wanted.forEach((id) => {
        const m = assoc.find((x) => String(x.id) === id);
        if (m) out.push(m);
      });
      assoc.forEach((m) => { if (out.indexOf(m) === -1) out.push(m); });
      return out;
    })();
    const LD = (App.state.config() && App.state.config().layout) || {};
    const inZone = (z) => draft.modules.filter((m) => m.role === 'informative' && m.zone === z);

    // Réserves : mini-grille montrant la disposition choisie.
    // Comme pour le plateau : si la grille tient de toute façon sur une ligne,
    // on garde les largeurs manuelles et des séparateurs de redimensionnement.
    const pcDraft = gridCols(draft.poolsCols, assoc.length);
    const pc = (pcDraft && pcDraft >= assoc.length) ? 0 : pcDraft;
    const poolsOneLine = !pc;
    const miniChip = (m, flex) => {
      /* Contour du bac (⌗ réserves) : reflété dans la maquette comme chez
         l'élève (largeur, type de trait, couleur), avec repli global. */
      const bw = (m.poolBorderW != null) ? m.poolBorderW : (LD.poolBorderW != null ? LD.poolBorderW : null);
      const bc = m.poolBorderC || LD.poolBorderC || '#2563eb';
      const bs = m.poolBorderS || LD.poolBorderS || 'dashed';
      const st = [
        flex ? 'flex-grow:' + poolSpanOf(m) + ';flex-basis:0' : '',
        'position:relative;isolation:isolate',
        m.poolColor ? 'background:' + esc(m.poolColor) : '',
        (bw != null && Number(bw) >= 1) ? 'border:' + Number(bw) + 'px ' + esc(bs) + ' ' + esc(bc) : ''
      ].filter(Boolean).join(';');
      /* Nom du pool : centré, tronqué avec « … » si trop long
         (text-overflow ne fonctionne pas directement sur un conteneur flex).
         Plus de boutons sur les blocs des réserves : le double-clic ouvre
         la fenêtre d'édition à onglets (couleur du bac → onglet Présentation). */
      return '<span class="mq-mini" data-drag-kind="module" data-drag-id="' + esc(m.id) +
        '" data-span-id="' + esc(m.id) + '"' +
        (st ? ' style="' + st + '"' : '') +
        ' title="' + esc(m.id) + ' — double-cliquez pour régler ce module"><span class="mq-mini-label" title="' + esc(modLabel(m)) + '">' +
        esc(modLabel(m)) + '</span>' + chipActions(m.id, false, m.role === 'informative') + insetHtml(m, 'pool') + '</span>';
    };
    let poolsInner;
    let poolsMiniAttr = '';
    /* Réserves à gauche/droite du plateau : la colonne est étroite, on
       montre donc les bacs EMPILÉS verticalement dans la maquette
       (un bac par ligne), comme chez l'élève. */
    const verticalPools = draft.poolsSide === 'left' || draft.poolsSide === 'right';
    if (verticalPools) {
      poolsInner = poolsList.map((m) =>
        '<div class="mq-mrow">' + miniChip(m, true) + '</div>').join('');
    } else if (poolsOneLine) {
      const n = assoc.length;
      const fair = n > 1 ? 'calc((100% - ' + (9 * (n - 1)) + 'px)/' + n + ')' : '100%';
      const poolParts = [];
      assoc.forEach((m, i) => { if (i) poolParts.push('9px'); poolParts.push('minmax(min(190px,' + fair + '),' + poolSpanOf(m) + 'fr)'); });
      poolsInner = poolsList.map((m) => miniChip(m, false)).join(RESIZER);
      poolsMiniAttr = ' style="grid-template-columns:' + poolParts.join(' ') + '"';
    } else {
      poolsInner = chunkOf(poolsList, pc).map((g) =>
        '<div class="mq-mrow">' + g.map((m) => miniChip(m, true)).join(RESIZER) + '</div>').join('');
    }
    const poolsChip = '<div class="mq-chip mq-chip-pools" data-drag-kind="pools" data-drag-id="pools">' +
      '<span class="mq-grip" aria-hidden="true">⠿</span>' +
      '<div class="mq-pools-body"><div class="mq-pools-title">Réserves</div>' +
      '<div class="mq-mini-pools" data-zone="pools-order"' + poolsMiniAttr + '>' + poolsInner + '</div></div></div>';

    // Plateau : rangées de N modules (poignées entre voisins de la même
    // rangée), ou une seule ligne si N vaut 0 ou que la grille tient de toute
    // façon sur une ligne — dans ce cas, largeurs manuelles et séparateurs.
    const bcDraft = gridCols(draft.boardCols, assoc.length);
    const bc = (bcDraft && bcDraft >= assoc.length) ? 0 : bcDraft;
    // Grille N par ligne : rangées de N modules, poignées entre voisins de
    // la même rangée (les largeurs span restent respectées dans chaque rangée).
    const boardInner = bc
      ? chunkOf(assoc, bc).map((g) =>
          '<div class="mq-mrow">' + g.map((m) => moduleChip(m, true)).join(RESIZER) + '</div>').join('')
      : assoc.map((m) => moduleChip(m, true)).join(RESIZER);
    /* Cadre de la réserve (⌗ réserves) : fond et contour de l'ensemble
       des bacs, affichés dans la maquette comme chez l'élève. */
    const poolFrameDecls = [];
    if (LD.reserveBg) poolFrameDecls.push('background:' + esc(LD.reserveBg));
    if (Number(LD.reserveBorderW) >= 1)
      poolFrameDecls.push('border:' + Number(LD.reserveBorderW) + 'px solid ' + esc(LD.reserveBorderC || '#94a3b8'));
    const poolsZone = (name, side) => zoneHtml(name, 'Réserves',
      draft.poolsSide === side ? poolsChip : '', 'mq-pools',
      poolFrameDecls.length ? ' style="' + poolFrameDecls.join(';') + '"' : '',
      GRID_POOLS_BTN + EQ_POOLS_BTN);

    /* Panneaux d'information : position FIXE — ils vivent dans les marges
       latérales (200 px), en pleine hauteur, chez le prof comme chez
       l'élève. (Les anciens modes plateau/réserves ne servent plus.) */
    const asideMode = 'both';
    const leftZone = sideDrawerHtml('left', 'Infos');
    const rightZone = sideDrawerHtml('right', 'Infos');
    /* Cadre du plateau (⌗ plateau) : fond et contour de l'ensemble,
       affichés dans la maquette comme chez l'élève. */
    const frameDecls = [];
    if (LD.boardBg) frameDecls.push('background:' + esc(LD.boardBg));
    const fbw = (LD.boardBorderW != null) ? Number(LD.boardBorderW) : 0;
    if (fbw >= 1) frameDecls.push('border:' + fbw + 'px solid ' + esc(LD.boardBorderC || '#94a3b8'));
    const columnsZone = zoneHtml('columns', 'Plateau — colonnes à associer (dans l\'ordre)',
      boardInner, 'mq-board', frameDecls.length ? ' style="' + frameDecls.join(';') + '"' : '',
      GRID_BOARD_BTN + EQ_BOARD_BTN);
    /* Quand les tiroirs n'entourent pas le plateau (mode « à côté des
       réserves »), on aligne quand même le plateau sur la bande centrale
       (classe utilisée par le CSS) pour que réserves et plateau aient la
       même longueur. */
    /* marqueur de mode pour le CSS (déroulé des tiroirs par-dessus) */
    const screenCls = 'mq-screen' + (asideMode === 'both' ? ' mq-mode-both' : '');
    const mainRow = '<div class="mq-main' + (asideMode === 'pools' ? ' mq-main-solo' : '') + '">' +
      (asideMode === 'board' ? leftZone : '') + columnsZone +
      (asideMode === 'board' ? rightZone : '') + '</div>';
    const besideRow = '<div class="mq-beside-row">' +
      leftZone +
      (draft.poolsSide === 'top' ? poolsZone('pools-top', 'top') : poolsZone('pools-bottom', 'bottom')) +
      rightZone + '</div>';
    /* Réserves au-dessus / en dessous du plateau (zones empilées) ou
       à gauche / à droite du plateau (rangée horizontale mq-hrow). */
    const centerRow = () => (draft.poolsSide === 'left' || draft.poolsSide === 'right')
      ? '<div class="mq-hrow">' +
          (draft.poolsSide === 'left'
            ? poolsZone('pools-left', 'left') + mainRow
            : mainRow + poolsZone('pools-right', 'right')) +
        '</div>'
      : (draft.poolsSide === 'top'
          ? poolsZone('pools-top', 'top') + mainRow
          : mainRow + poolsZone('pools-bottom', 'bottom'));   // une seule zone de réserves : celle du côté choisi

    /* Sélecteur de disposition réserves/plateau, sur la ligne du titre
       (au centre) : 4 choix, appliqués à la maquette comme à l'élève. */
    const dispoChoices = [['top', 'Au-dessus'], ['bottom', 'En dessous'], ['left', 'À gauche'], ['right', 'À droite']];
    const dispo = '<div class="mq-dispo" role="group" aria-label="Position des réserves par rapport au plateau">' +
      '<span class="mq-dispo-label">Réserves :</span>' +
      dispoChoices.map((d) =>
        '<button type="button" class="mq-dispo-btn' + (draft.poolsSide === d[0] ? ' is-current' : '') +
        '" data-dispo="' + d[0] + '"' + (draft.poolsSide === d[0] ? ' aria-pressed="true"' : ' aria-pressed="false"') +
        '>' + d[1] + '</button>').join('') +
      '</div>';

      $('#mq-preview').innerHTML =
      '<div class="' + screenCls + '" style="' + esc(style) + '">' +
        '<div class="mq-titleline">' +
          '<div class="mq-title">' + esc(draft.title || 'Titre') +
            editBtn('title', 'Modifier le titre (texte, taille, couleur, police)') + '</div>' +
          dispo +
        '</div>' +
        '<div class="mq-subtitle">' + esc(App.utils.stripHtml(draft.subtitle)) +
          editBtn('subtitle', 'Modifier la consigne (texte enrichi, taille, police)') + INTRO_BTN + '</div>' +
        (asideMode === 'both'
          ? '<div class="mq-canvas">' + leftZone +
              '<div class="mq-center">' + centerRow() +
              '</div>' + rightZone + '</div>'
          : asideMode === 'pools'
            ? (draft.poolsSide === 'top'
                ? besideRow + mainRow + poolsZone('pools-bottom', 'bottom')
                : poolsZone('pools-top', 'top') + mainRow + besideRow)
            : poolsZone('pools-top', 'top') + mainRow + poolsZone('pools-bottom', 'bottom')) +
      '</div>' +
      zoneHtml('hidden', 'Modules masqués (non affichés à l\'élève)', inZone('hidden').map(moduleChip).join(''), 'mq-hidden mq-cards');
    } catch (err) {
      /* Un contenu inhabituel ne doit JAMAIS faire perdre la navigation :
         le bloc « Enchaînement » vit hors de l'aperçu (il est déjà rendu
         ci-dessus), donc même si l'aperçu échoue, on peut toujours changer
         de tableau et revenir à l'espace prof. On affiche un aperçu dégradé
         au lieu de laisser la maquette vide. */
      console.error('[maquette] rendu de l\'aperçu impossible :', err);
      $('#mq-preview').innerHTML =
        '<div class="mq-preview-error">Aperçu indisponible pour ce tableau ' +
        '(contenu inhabituel). La navigation entre tableaux et les réglages ' +
        'restent disponibles ; essayez de recharger la page (Ctrl+F5).</div>';
    }
    /* Barre « Enchaînement » : rendue APRÈS l'aperçu et protégée à part.
       C'est elle qui porte les pastilles de navigation entre tableaux —
       sa disparition était la cause du blocage « impossible de revenir
       au premier tableau ». */
    renderSeqBar(tablesSlot);
  }

  /* Rendu protégé de la barre « Enchaînement » (aussi utilisé par le
     parcours vierge, qui saute l'aperçu normal). */
  function renderSeqBar(tablesSlot) {
    if (!tablesSlot) return;
    try {
      tablesSlot.innerHTML = tableBarHtml();
    } catch (err) {
      console.error('[maquette] barre Enchaînement indisponible :', err);
      tablesSlot.innerHTML =
        '<div class="mq-tables"><span class="mq-tables-title">Enchaînement</span>' +
        '<span class="mq-preview-error">indisponible — rechargez la page (Ctrl+F5)</span></div>';
    }
  }

  /* =========================================================
     GLISSER-DÉPOSER (souris et tactile)
     ========================================================= */
  function onPointerDown(e) {
    /* Sécurité : un geste resté coincé (relâchement hors de la fenêtre,
       changement d'onglet…) ne doit pas geler la maquette — on le termine
       d'office avant d'examiner le nouveau geste. */
    if (rz) onResizeEnd();
    if (drag) endDrag();
    if (seqDrag) endSeqDrag();
    /* Pastilles de la barre « Enchaînement » : glisser une pastille de
       TABLEAU réordonne la séquence ; glisser une pastille de TRANSITION
       (⛓ violette) vers un autre créneau échange les deux transitions.
       Un simple clic (en dessous du seuil) reste un clic. */
    const tbPill = e.target.closest('.mq-tb-pill[data-tb-act="switch"]');
    if (tbPill) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      startSeqDrag(e, tbPill, 'table');
      return;
    }
    const trChip = e.target.closest('.mq-tb-chain:not([data-tb-final])');
    if (trChip) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      startSeqDrag(e, trChip, 'transition');
      return;
    }
    if (e.target.closest('[data-ins]')) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      startInset(e);
      return;
    }
    if (e.target.closest('.mq-resizer')) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      startResize(e);
      return;
    }
    const chip = e.target.closest('.mq-chip, .mq-mini');
    if (!chip || !root.contains(chip) || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag = {
      kind: chip.dataset.dragKind, id: chip.dataset.dragId, chip,
      startX: e.clientX, startY: e.clientY, offX: 0, offY: 0,
      dragging: false, ghost: null
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', endDrag);
  }

  function beginDrag(e) {
    const rect = drag.chip.getBoundingClientRect();
    const ghost = drag.chip.cloneNode(true);
    ghost.classList.add('mq-ghost');
    ghost.style.width = rect.width + 'px';
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    drag.offX = drag.startX - rect.left;
    drag.offY = drag.startY - rect.top;
    drag.dragging = true;
    drag.chip.classList.add('dragging');
  }

  function zoneAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const z = el && el.closest('.mq-zone, [data-zone]');
    return z && root.contains(z) && ACCEPTS[drag.kind] && ACCEPTS[drag.kind].includes(z.dataset.zone) ? z : null;
  }

  function onMove(e) {
    if (!drag) return;
    if (!drag.dragging) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
      beginDrag(e);
    }
    drag.ghost.style.transform =
      'translate(' + (e.clientX - drag.offX) + 'px,' + (e.clientY - drag.offY) + 'px)';
    const z = zoneAt(e.clientX, e.clientY);
    if (z !== hoverZone) {
      if (hoverZone) hoverZone.classList.remove('drop-hover');
      hoverZone = z;
      if (z) z.classList.add('drop-hover');
    }
  }

  function onUp(e) {
    const d = drag;
    const zone = hoverZone;
    endDrag();
    if (!d || !d.dragging || !zone) return;
    const sel = zone.dataset.zone === 'pools-order' ? '.mq-mini' : '.mq-chip';
    drop(d, zone.dataset.zone, insertIndex(zone, d, e.clientX, e.clientY, sel));
  }

  let rz = null;

  /* v144 : poignées EXTÉRIEURES des réserves — réduisent (symétriquement) la
     largeur de l'ensemble des réserves ; l'élève voit la même largeur. */
  let insz = null;
  function startInset(e) {
    const h = e.target.closest('[data-ins]');
    const chip = h && h.parentNode;
    const m = chip && draft.modules.find((x) => x.id === (chip.dataset.dragId || chip.dataset.spanId));
    if (!m) return;
    /* Aimants : bords utiles de TOUS les autres modules (réserves ET plateau)
       — alignés, les bacs de la réserve et les cases du plateau se correspondent. */
    const targets = [];
    root.querySelectorAll('[data-ins]').forEach((x) => {
      if (x.parentNode === chip) return;
      const r = x.getBoundingClientRect();
      if (r.width) targets.push(r.left + r.width / 2);
    });
    /* Hauteur de la ligne-guide : uniquement la zone de réglage (de la
       première réserve/colonne à la dernière), pas toute la fenêtre. */
    let gTop = Infinity, gBottom = -Infinity;
    root.querySelectorAll('[data-ins]').forEach((x) => {
      const r = x.parentNode.getBoundingClientRect();
      if (r.width) { gTop = Math.min(gTop, r.top); gBottom = Math.max(gBottom, r.bottom); }
    });
    insz = { chip, m, side: h.dataset.ins, keys: INS_KEYS[h.dataset.insKind], rect: chip.getBoundingClientRect(), targets, guide: null, gTop, gBottom };
    window.addEventListener('pointermove', onInsetMove);
    window.addEventListener('pointerup', onInsetEnd);
    window.addEventListener('pointercancel', onInsetEnd);
    e.preventDefault();
    e.stopPropagation();
  }
  function onInsetMove(e) {
    if (!insz || !insz.rect.width) return;
    const { rect, m, keys, side, chip } = insz;
    const MIN = 20;                                  // il reste au moins 20 % de la case
    let x = e.clientX;
    let snapped = null;
    let best = 9;                                    // portée de l'aimant (px)
    insz.targets.forEach((t) => { const d = Math.abs(t - x); if (d < best) { best = d; snapped = t; } });
    if (snapped != null) x = snapped;
    if (snapped != null) {
      if (!insz.guide) {
        insz.guide = document.createElement('div');
        insz.guide.style.cssText = 'position:fixed;top:' + insz.gTop + 'px;height:' + Math.max(0, insz.gBottom - insz.gTop) + 'px;width:2px;margin-left:-1px;background:#16a34a;z-index:2147483000;pointer-events:none;opacity:.85';
        document.body.appendChild(insz.guide);
      }
      insz.guide.style.left = snapped + 'px';
    } else if (insz.guide) { insz.guide.remove(); insz.guide = null; }
    let l = insOf(m, keys[0]);
    let r = insOf(m, keys[1]);
    if (side === 'L') {
      l = (x - rect.left) / rect.width * 100;
      l = Math.max(0, Math.min(100 - MIN - r, l));
      if (l < 2) l = 0;
    } else {
      r = (rect.right - x) / rect.width * 100;
      r = Math.max(0, Math.min(100 - MIN - l, r));
      if (r < 2) r = 0;
    }
    l = Math.round(l * 10) / 10;
    r = Math.round(r * 10) / 10;
    if (l > 0) m[keys[0]] = l; else delete m[keys[0]];
    if (r > 0) m[keys[1]] = r; else delete m[keys[1]];
    const q = (s) => chip.querySelector(s);
    q('[data-ins-band="L"]').style.width = l + '%';
    q('[data-ins-band="R"]').style.width = r + '%';
    q('[data-ins="L"]').style.left = 'calc(' + l + '% - 3px)';
    q('[data-ins="R"]').style.right = 'calc(' + r + '% - 3px)';
  }
  function onInsetEnd() {
    window.removeEventListener('pointermove', onInsetMove);
    window.removeEventListener('pointerup', onInsetEnd);
    window.removeEventListener('pointercancel', onInsetEnd);
    if (insz && insz.guide) insz.guide.remove();
    insz = null;
    renderPreview();
    scheduleApply();
  }

  function startResize(e) {
    const sep = e.target.closest('.mq-resizer');
    if (!sep) return;
    const left = sep.previousElementSibling;
    const right = sep.nextElementSibling;
    if (!left || !right || left.classList.contains('mq-resizer')) return;
    const modulesOf = (el) => draft.modules.find((x) =>
      x.id === (el.dataset.dragId || el.dataset.spanId));
    const mods = [left, right].map(modulesOf);
    if (mods.some((m) => !m)) return;
    const isPools = !!sep.closest('.mq-mini-pools');
    const wKey = isPools ? 'poolSpan' : 'span';
    const widths = mods.map((m) => Math.max(0.5, Number(m[wKey]) || 1));
    const lr = left.getBoundingClientRect();
    const rr = right.getBoundingClientRect();
    rz = {
      chips: [left, right], mods, wKey,
      sep,
      spans: widths,
      pxPerSpan: (lr.width + rr.width) / (widths[0] + widths[1]),
      grid: (isPools && sep.parentNode.classList &&
        sep.parentNode.classList.contains('mq-mini-pools')) ? sep.parentNode : null,
      startX: e.clientX
    };
    window.addEventListener('pointermove', onResizeMove);
    window.addEventListener('pointerup', onResizeEnd);
    window.addEventListener('pointercancel', onResizeEnd);
    e.preventDefault();
  }

  function onResizeMove(e) {
    if (!rz) return;
    const clampSpan = (v) => Math.min(3, Math.max(0.5, v));
    const pair = rz.spans[0] + rz.spans[1];
    let delta = (e.clientX - rz.startX) / rz.pxPerSpan;
    let a = clampSpan(rz.spans[0] + delta);
    a = Math.min(a, Math.max(0.5, pair - 0.5));
    let b = clampSpan(pair - a);
    /* Aimant « largeurs égales » : quand les deux voisins arrivent à
       quelques pour-cent l'une de l'autre, on accroche exactement la même
       taille et on signale l'égalité (poignée en vert + contour des blocs). */
    const eps = Math.max(0.08, pair * 0.04);
    const half = pair / 2;
    rz.snap = (Math.abs(a - b) <= eps && half >= 0.5 && half <= 3);
    if (rz.snap) { a = half; b = half; }
    rz.mods[0][rz.wKey] = a;
    rz.mods[1][rz.wKey] = b;
    if (rz.chips[0]) rz.chips[0].style.flexGrow = a;
    if (rz.chips[1]) rz.chips[1].style.flexGrow = b;
    if (rz.grid) syncMiniTemplate(rz.grid);
    if (rz.sep) {
      rz.sep.classList.toggle('is-snap', !!rz.snap);
      rz.sep.title = rz.snap ? 'Largeurs égales' : '';
    }
    rz.chips.forEach((c) => c && c.classList.toggle('mq-snap', !!rz.snap));
  }

  /* Reconstruit le gabarit de la mini-grille des réserves après un changement de largeur. */
  function syncMiniTemplate(container) {
    container.style.gridTemplateColumns = [...container.children].map((el) => {
      if (el.classList.contains('mq-resizer')) return '9px';
      const m = draft.modules.find((x) => x.id === el.dataset.spanId);
      return 'minmax(0,' + poolSpanOf(m || {}) + 'fr)';
    }).join(' ');
  }

  function onResizeEnd() {
    window.removeEventListener('pointermove', onResizeMove);
    window.removeEventListener('pointerup', onResizeEnd);
    window.removeEventListener('pointercancel', onResizeEnd);
    if (rz) {
      if (rz.sep) { rz.sep.classList.remove('is-snap'); rz.sep.title = ''; }
      (rz.chips || []).forEach((c) => c && c.classList.remove('mq-snap'));
    }
    rz = null;
    scheduleApply();
  }

  function endDrag() {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', endDrag);
    if (hoverZone) { hoverZone.classList.remove('drop-hover'); hoverZone = null; }
    if (drag) {
      drag.chip.classList.remove('dragging');
      if (drag.ghost) drag.ghost.remove();
    }
    drag = null;
  }

  /* =========================================================
     GLISSER DANS LA BARRE « ENCHAÎNEMENT » — deux sortes de pastilles :
     - les TABLEAUX (data-tb-act="switch") : déposer sur une autre pastille
       réordonne la séquence (repère avant/après) ;
     - les TRANSITIONS (mq-tb-chain, violettes) : déposer sur une autre
       pastille ⛓ ÉCHANGE les deux transitions (les créneaux restent
       toujours remplis).
     Même mécanique que les modules (seuil, fantôme, pointer events —
     souris ET tactile). Un clic sans déplacement reste un clic.
     ========================================================= */
  let seqDrag = null;
  let seqCourseSel = false;   // la pastille « Présentation » est la sélection courante
  let lastSeqCur = -1;
  let seqSuppressClick = false;

  const seqHoverSel = (kind) =>
    (kind === 'transition' ? '.mq-tb-chain:not([data-tb-final])' : '.mq-tb-pill[data-tb-act="switch"]');

  function startSeqDrag(e, el, kind) {
    seqSuppressClick = false;
    const rect = el.getBoundingClientRect();
    seqDrag = {
      kind, el,
      from: Number(el.dataset.tbI) || 0,
      startX: e.clientX, startY: e.clientY,
      offX: e.clientX - rect.left, offY: e.clientY - rect.top,
      dragging: false, ghost: null, hover: null
    };
    window.addEventListener('pointermove', onSeqMove);
    window.addEventListener('pointerup', onSeqUp);
    window.addEventListener('pointercancel', endSeqDrag);
  }

  function beginSeqDrag() {
    const rect = seqDrag.el.getBoundingClientRect();
    const ghost = seqDrag.el.cloneNode(true);
    ghost.classList.add('mq-ghost');
    ghost.style.width = rect.width + 'px';
    document.body.appendChild(ghost);
    seqDrag.ghost = ghost;
    seqDrag.dragging = true;
    seqDrag.el.classList.add(seqDrag.kind === 'transition' ? 'tr-dragging' : 'tb-dragging');
  }

  function onSeqMove(e) {
    if (!seqDrag) return;
    if (!seqDrag.dragging) {
      if (Math.hypot(e.clientX - seqDrag.startX, e.clientY - seqDrag.startY) < DRAG_THRESHOLD) return;
      beginSeqDrag();
    }
    seqDrag.ghost.style.transform =
      'translate(' + (e.clientX - seqDrag.offX) + 'px,' + (e.clientY - seqDrag.offY) + 'px)';
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const hit = el && el.closest(seqHoverSel(seqDrag.kind));
    const hover = (hit && hit !== seqDrag.el) ? hit : null;
    if (hover !== seqDrag.hover) {
      if (seqDrag.hover) seqDrag.hover.classList.remove('tb-drop-before', 'tb-drop-after', 'tr-drop-hover');
      seqDrag.hover = hover;
    }
    if (!seqDrag.hover) return;
    if (seqDrag.kind === 'transition') {
      seqDrag.hover.classList.add('tr-drop-hover');   // échange : cible entière
      return;
    }
    /* Tableau : la moitié gauche de la pastille survolée insère AVANT
       elle, la moitié droite APRÈS elle. */
    const r = seqDrag.hover.getBoundingClientRect();
    /* Enchaînement empilé (colonne) : on compare la position verticale. */
    const rowEl = seqDrag.hover.closest('.mq-seq-row');
    const vert = !!rowEl && getComputedStyle(rowEl).flexDirection === 'column';
    const before = vert ? ((e.clientY - r.top) < r.height / 2) : ((e.clientX - r.left) < r.width / 2);
    seqDrag.hover.classList.toggle('tb-drop-before', before);
    seqDrag.hover.classList.toggle('tb-drop-after', !before);
  }

  function onSeqUp() {
    const d = seqDrag;
    const hover = d && d.hover;
    const before = (hover && d.kind === 'table') ? hover.classList.contains('tb-drop-before') : false;
    endSeqDrag();
    if (!d || !d.dragging || !hover) return;   // simple clic → laisser passer
    const St = App.state;
    if (applyTimer != null) runApply();
    if (d.kind === 'transition') {
      /* Échange des deux transitions (les créneaux restent remplis). */
      const to = Number(hover.dataset.tbI) || 0;
      if (d.from === to || !St.swapTransitions) return;
      seqSuppressClick = true;
      St.swapTransitions(d.from, to);
      return;
    }
    const n = St.tableCount();
    const from = d.from;
    const hi = Number(hover.dataset.tbI) || 0;
    /* Créneau d'insertion dans l'ordre D'ORIGINE, ramené à une position
       FINALE après retrait du tableau déplacé (p > from → p - 1). */
    let p = before ? hi : hi + 1;
    const to = p <= from ? p : p - 1;
    if (to === from || to < 0 || to >= n) return;
    /* Le clic qui suit le relâchement ne doit pas changer de tableau
       (ni rouvrir la fenêtre de transition). */
    seqSuppressClick = true;
    St.moveTableTo(from, to);
  }

  function endSeqDrag() {
    window.removeEventListener('pointermove', onSeqMove);
    window.removeEventListener('pointerup', onSeqUp);
    window.removeEventListener('pointercancel', endSeqDrag);
    if (seqDrag) {
      if (seqDrag.hover) seqDrag.hover.classList.remove('tb-drop-before', 'tb-drop-after', 'tr-drop-hover');
      seqDrag.el.classList.remove('tb-dragging', 'tr-dragging');
      if (seqDrag.ghost) seqDrag.ghost.remove();
    }
    seqDrag = null;
  }

  /** Position d'insertion parmi les éléments de la zone (hors élément glissé).
      sel : sélecteur des éléments frères ('.mq-chip' ou '.mq-mini'). */
  function insertIndex(zoneEl, d, x, y, sel) {
    const chips = [...zoneEl.querySelectorAll(sel || '.mq-chip')].filter((c) => c !== d.chip);
    for (let i = 0; i < chips.length; i++) {
      const r = chips[i].getBoundingClientRect();
      if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) return i;
    }
    return chips.length;
  }

  function drop(d, zone, index) {
    if (d.kind === 'pools') draft.poolsSide =
      zone === 'pools-bottom' ? 'bottom' :
      zone === 'pools-left' ? 'left' :
      zone === 'pools-right' ? 'right' : 'top';
    else if (d.kind === 'row') moveRow(d.id, index);
    else if (zone === 'pools-order') moveInPools(d.id, index);
    else if (d.kind === 'module') moveModule(d.id, zone, index);
    renderPreview();
    scheduleApply();
  }

  /* Réordonne les modules à associer depuis la mini-grille des Réserves.
     Un module informatif déposé dans les Réserves devient « à associer ». */
  /* v139 : réordonner les bacs des RÉSERVES ne touche PLUS à l'ordre des
     colonnes du plateau : on mémorise un ordre propre (poolOrder, liste
     d'ids de modules). Le plateau garde l'ordre naturel des modules. */
  function moveInPools(id, index) {
    const m = draft.modules.find((x) => x.id === id);
    if (!m) return;
    if (m.role !== 'associate') {
      m.role = 'associate';
      delete m.zone;
    }
    const assocIds = draft.modules.filter((x) => x.role === 'associate').map((x) => String(x.id));
    const wanted = (draft.poolOrder || []).map(String).filter((x) => assocIds.indexOf(x) !== -1);
    assocIds.forEach((x) => { if (wanted.indexOf(x) === -1) wanted.push(x); });
    const rest = wanted.filter((x) => x !== String(id));
    rest.splice(Math.max(0, Math.min(Number(index) || 0, rest.length)), 0, String(id));
    draft.poolOrder = rest;
  }

  function moveRow(id, index) {
    const ids = draft.rowIds.filter((x) => x !== id);
    ids.splice(index, 0, id);
    draft.rowIds = ids;
  }

  function moveModule(id, zone, index) {
    const m = draft.modules.find((x) => x.id === id);
    if (!m) return;
    const toColumns = zone === 'columns';

    if (m.role === 'associate' && !toColumns &&
        draft.modules.filter((x) => x.role === 'associate').length === 1) {
      alert('Il faut garder au moins un module « à associer » dans le plateau.');
      return;
    }
    if (toColumns && m.role !== 'associate') {
      const type = App.schema.Types[m.kind];
      const empty = App.state.rows().filter((r) => !(r.cells[m.id] != null && type.validate(r.cells[m.id]))).length;
      if (empty > 0 && !confirm('« ' + modLabel(m) + ' » est vide dans ' + empty +
          ' ligne(s). Dans le plateau, chaque ligne doit avoir un contenu. Continuer ?')) return;
    }

    draft.modules = draft.modules.filter((x) => x !== m);
    if (toColumns) { m.role = 'associate'; delete m.zone; }
    else { m.role = 'informative'; m.zone = zone; }

    const members = draft.modules.filter((x) =>
      toColumns ? x.role === 'associate' : (x.role === 'informative' && x.zone === zone));
    let at;
    if (!members.length) at = draft.modules.length;
    else if (index < members.length) at = draft.modules.indexOf(members[index]);
    else at = draft.modules.indexOf(members[members.length - 1]) + 1;
    draft.modules.splice(at, 0, m);
  }

  M.draft = () => draft;

  /* Montage autonome de la barre « Score & récompenses » — tableau de bord
     personnel d'un tableau de TRI (qui n'a pas de maquette) : rendu,
     branchement et synchronisation sur le conteneur donné. Les réglages
     sont lus/écrits dans la config du tableau COURANT (chaque tableau,
     assoc ou tri, possède sa propre config). */
  /* ===== CADRE « STYLE GÉNÉRAL » réutilisable (v134) =====
     Les mêmes options que la maquette (style de layout, couleurs,
     taille du texte, coins), posées en tête de CHAQUE tableau de bord
     (tri, quizz, puzzle). Écrites dans LA CONFIG DU TABLEAU COURANT. */
  function generalStyleHtml() {
    const own = !(App.state.themeIsOwn) || App.state.themeIsOwn();
    /* Activité qui suit le style commun : on AFFICHE le style commun (grisé). */
    const th = own ? ((App.state.config().theme) || {}) : (App.state.activeTheme ? App.state.activeTheme() : {});
    const cur = Object.keys(T.PALETTES).find((k) => {
      const p = T.PALETTES[k];
      return String(th.primary || '').toLowerCase() === p.primary &&
             String(th.bg || '').toLowerCase() === p.bg &&
             String(th.ink || '').toLowerCase() === p.ink;
    }) || '';
    let pal = '<option value=""' + (cur ? '' : ' selected') + '>Personnalisé (réglage libre)</option>';
    Object.keys(T.PALETTES).forEach((k) => {
      pal += '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + esc(T.PALETTES[k].label) + '</option>';
    });
    const optsSel = (map, sel) => Object.keys(map).map((k) =>
      '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(map[k].label) + '</option>').join('');
    return `
      <div class="mq-stylebar mq-genstyle mq-stylebar-col">
        <span class="mq-stylebar-title">Style de l’activité</span>
        <label class="inline mq-own-check" style="gap:.45rem"><input type="checkbox" data-own-toggle${own ? ' checked' : ''}>
          <strong>Personnaliser le style de cette activité</strong></label>
        <span class="hint">${own ? 'Cette activité a son propre style.' : 'Cette activité suit le style commun du parcours (panneau de droite). Cochez la case pour la personnaliser.'}</span>
        <fieldset class="mq-own-fields"${own ? '' : ' disabled'}><div class="mq-own-grid">
        <div class="field"><label>Style de layout</label><select data-gs="palette">${pal}</select></div>
        <div class="inline inline-colors">
          <div class="field field-auto"><label>Principale</label><input type="color" data-gs="primary" value="${esc(th.primary || '#2563eb')}"></div>
          <div class="field field-auto"><label>Fond</label><input type="color" data-gs="bg" value="${esc(th.bg || '#ffffff')}"></div>
          <div class="field field-auto"><label>Texte</label><input type="color" data-gs="ink" value="${esc(th.ink || '#0f172a')}"></div>
        </div>
        <div class="field"><label>Police</label><select data-gs="font">${optsSel(T.FONTS, th.font || 'system')}</select></div>
        <div class="field"><label>Taille du texte</label><select data-gs="scale">${optsSel(T.SCALES, th.scale || 'normal')}</select></div>
        <div class="field"><label>Coins</label><select data-gs="radius">${optsSel(T.RADII, th.radius || 'soft')}</select></div>
        </div></fieldset>
      </div>`;
  }
  /* Papier peint d'une activité : grisé tant que le style n'est pas personnalisé. */
  function gateWallpaper(slot, own) {
    if (!slot) return;
    slot.classList.toggle('is-disabled', !own);
    slot.querySelectorAll('input, select, button').forEach((el) => { el.disabled = !own; });
  }
  M.renderGeneralStyle = function (container) {
    if (!container) return;
    const own = !(App.state.themeIsOwn) || App.state.themeIsOwn();
    container.innerHTML = generalStyleHtml() + '<div data-wp-slot></div>';
    const slot = container.querySelector('[data-wp-slot]');
    M.renderWallpaper(slot);
    /* Papier peint de l'activité : grisé tant que le style n'est pas personnalisé. */
    gateWallpaper(slot, own);
    if (container.__gsBound) return;
    container.__gsBound = true;
    container.addEventListener('change', (e) => {
      const ownBox = e.target.closest && e.target.closest('[data-own-toggle]');
      if (ownBox) { App.state.setThemeOwn(ownBox.checked); return; }
      if (!e.target.closest('[data-gs]')) return;
      if (App.state.themeIsOwn && !App.state.themeIsOwn()) return;
      const c2 = JSON.parse(JSON.stringify(App.state.config()));
      const g = {};
      container.querySelectorAll('[data-gs]').forEach((el) => { g[el.dataset.gs] = el.value; });
      const th = { primary: g.primary, bg: g.bg, ink: g.ink, font: g.font, scale: g.scale, radius: g.radius };
      /* La palette ne s'applique QUE si c'est le menu des palettes qui vient d'être changé :
         sinon elle écrasait les couleurs choisies à la main. */
      const changedPalette = !!(e.target.matches && e.target.matches('[data-gs="palette"]'));
      const pal = changedPalette ? T.PALETTES[g.palette] : null;
      if (pal) { th.primary = pal.primary; th.bg = pal.bg; th.ink = pal.ink; }
      /* On conserve les réglages de titre / consigne déjà présents. */
      c2.theme = T.resolve(Object.assign({}, c2.theme || {}, th));
      c2.themeOwn = true;
      App.state.updateConfig(c2);
    });
  };


  /* =========================================================
     PAPIER PEINT (v143) — image de fond de la vue élève, avec une opacité
     plus atténuée encore derrière les zones à compléter. Réglable pour
     TOUTES les activités (papier peint commun du parcours) ou propre à
     une activité. Rendu : js/wallpaper.js.
     ========================================================= */
  function wallpaperHtml(common) {
    const St = App.state;
    const c = St.config() || {};
    const use = common ? 'common' : ((c.wallpaper && c.wallpaper.use) || 'common');
    const own = use === 'own';
    const w = own ? (c.wallpaper || {}) : ((St.course && St.course().wallpaper) || {});
    const nz = (v, d) => (v != null && v !== '' && isFinite(Number(v))) ? Number(v) : d;
    const op = nz(w.opacity, 20), zn = nz(w.zone, 35), tile = nz(w.tile, 200);
    const mode = w.mode || 'cover';
    const shown = w.img ? ((App.media && App.media.resolve) ? App.media.resolve(w.img) : w.img) : '';
    const isUrl = /^https?:\/\//i.test(w.img || '');
    const sel = (v, cur) => v === cur ? ' selected' : '';
    const edit = use === 'none' ? '' : `
      <p class="hint">${own ? 'Réglages du papier peint de CETTE activité.' : 'Réglages du papier peint COMMUN : ils valent pour toutes les activités qui l\u2019utilisent.'}</p>
      <div class="field"><label>Image</label>
        <div class="inline">
          <input type="url" data-wp="url" placeholder="URL (https://…)" value="${isUrl ? esc(w.img) : ''}">
          <span class="or">ou</span>
          <input type="file" data-wp="file" accept="image/*">
        </div>
        ${shown ? `<div class="image-preview"><img alt="" src="${esc(shown)}" style="max-height:70px"><button type="button" class="btn link" data-wp-clear>Retirer</button></div>` : ''}
      </div>
      <div class="field"><label>Opacité du papier peint : <output data-wp-out="opacity">${op} %</output></label>
        <input type="range" min="0" max="100" step="1" data-wp="opacity" value="${op}"></div>
      <div class="field"><label>Opacité derrière les zones à compléter (plateau, réserves, bacs…) : <output data-wp-out="zone">${zn} %</output></label>
        <input type="range" min="0" max="100" step="1" data-wp="zone" value="${zn}">
        <span class="hint">En pourcentage de l\u2019opacité ci-dessus : 0 = l\u2019image disparaît derrière les zones.</span></div>
      <div class="field"><label>Affichage</label>
        <select data-wp="mode">
          <option value="cover"${sel('cover', mode)}>Remplir la fenêtre (recadré, proportions gardées)</option>
          <option value="stretch"${sel('stretch', mode)}>Étirer pour remplir toute la fenêtre</option>
          <option value="tile"${sel('tile', mode)}>Répéter comme un motif</option>
        </select>
        <label class="inline" style="gap:.4rem;margin-top:.3rem"${mode === 'tile' ? '' : ' hidden'} data-wp-tile>Taille du motif
          <input type="number" min="40" max="800" step="10" data-wp="tile" value="${tile}" style="width:5rem"> px</label>
      </div>`;
    return `<div class="mq-stylebar mq-wallpaper">
      <span class="mq-stylebar-title">${common ? 'Papier peint du parcours' : 'Papier peint'}</span>
      ${common ? '' : `<div class="field"><label>Papier peint de cette activité</label>
        <select data-wp="use">
          <option value="common"${sel('common', use)}>Celui commun à toutes les activités</option>
          <option value="own"${sel('own', use)}>Un papier peint propre à cette activité</option>
          <option value="none"${sel('none', use)}>Aucun papier peint</option>
        </select></div>`}
      ${edit}
    </div>`;
  }
  function wpWrite(patch, common) {
    const St = App.state;
    if (common) {
      const course = St.course();
      course.wallpaper = Object.assign({}, course.wallpaper || {}, patch);
      St.saveCourse();
      return;
    }
    const c2 = JSON.parse(JSON.stringify(St.config()));
    const use = (c2.wallpaper && c2.wallpaper.use) || 'common';
    if (patch.use) {
      const base = Object.assign({}, c2.wallpaper || {});
      if (patch.use === 'own' && !base.img) {
        /* Point de départ : les réglages du papier peint commun. */
        const com = St.course().wallpaper || {};
        ['img', 'opacity', 'zone', 'mode', 'tile'].forEach((k) => { if (com[k] != null) base[k] = com[k]; });
      }
      base.use = patch.use;
      c2.wallpaper = base;
      St.updateConfig(c2);
      return;
    }
    if (use === 'own') {
      c2.wallpaper = Object.assign({}, c2.wallpaper || {}, patch, { use: 'own' });
      St.updateConfig(c2);
    } else {
      const course = St.course();
      course.wallpaper = Object.assign({}, course.wallpaper || {}, patch);
      St.saveCourse();
    }
  }
  M.renderWallpaper = function (container, opts) {
    if (!container) return;
    const common = !!(opts && opts.common);
    container.innerHTML = wallpaperHtml(common);
    if (container.__wpBound) return;
    container.__wpBound = true;
    container.addEventListener('input', (e) => {
      const k = e.target && e.target.dataset && e.target.dataset.wp;
      if (k !== 'opacity' && k !== 'zone') return;
      const out = container.querySelector('[data-wp-out="' + k + '"]');
      if (out) out.textContent = e.target.value + ' %';
    });
    container.addEventListener('change', (e) => {
      const t = e.target;
      const k = t && t.dataset && t.dataset.wp;
      if (!k) return;
      if (k === 'use') wpWrite({ use: t.value }, common);
      else if (k === 'opacity' || k === 'zone' || k === 'tile') wpWrite({ [k]: Number(t.value) }, common);
      else if (k === 'mode') wpWrite({ mode: t.value }, common);
      else if (k === 'url') wpWrite({ img: String(t.value || '').trim() }, common);
      else if (k === 'file') {
        const file = t.files && t.files[0];
        if (!file) return;
        const done = (ref) => wpWrite({ img: ref }, common);
        const fb = () => { const fr = new FileReader(); fr.onload = () => done(String(fr.result)); fr.readAsDataURL(file); };
        if (App.media && typeof App.media.putFile === 'function') App.media.putFile(file).then(done).catch(fb);
        else fb();
      }
    });
    container.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('[data-wp-clear]')) { e.preventDefault(); wpWrite({ img: '' }, common); }
    });
  };

  M.renderScoreBar = function (container, opts) {
    if (!container) return;
    container.innerHTML = scoreBarHtml(!!(opts && opts.tri), !!(opts && opts.quizz), !!(opts && opts.puzzle), !!(opts && opts.flat), !!(opts && opts.memory));
    bindScoreBar(container);
    syncScoreBar(container);
  };
})();
