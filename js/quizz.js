/* js/quizz.js — ACTIVITÉ QUIZZ (troisième type d'exercice, aux côtés des
   associations et du tri). Le type d'un tableau est fixé à sa création :
   un tableau « quizz » porte SA liste de questions dans le même tableau,
   et l'enchaînement peut mélanger associations / tri / quizz.

   Chaque question = une ZONE QUESTION (texte enrichi, image, son, vidéo,
   page web — les mêmes formats que les modules) + une ZONE RÉPONSE :
   - QCM : propositions cochables, avec UNE ou PLUSIEURS bonnes réponses
     au choix du prof (réglage PAR question) ;
   - saisie libre : l'élève écrit sa réponse ; le prof peut définir des
     « mots attendus » (facultatif) pour une correction automatique
     (1 point si tous présents), sinon la réponse est enregistrée sans
     note automatique.

   Côté prof : atelier avec liste des questions (ajouter, modifier —
   contenu via l'éditeur générique des modules, réponses QCM/libre),
   barre « Score & récompenses » (réglages propres à CE tableau),
   disposition (position de la zone question) et allure des zones.

   Côté élève : les questions défilent dans la fenêtre ; l'élève répond
   puis valide chaque question (verrouillée après validation) ; quand
   tout est répondu : score consolidé, écran de fin et navigation vers le
   tableau suivant — la même mécanique que les autres types d'exercices. */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.quizz = 142;
  const App = window.App;
  const esc = App.utils.escapeHtml;

  const Q = (App.quizz = {});

  let teacherRoot = null;
  let studentRoot = null;
  /* Réponses de l'élève (session) : qid -> { props:[ids] | text, validated, correct }. */
  let responses = {};
  let navPulse = false;

  const qdata = () => {
    const t = App.state.tables()[App.state.tableIndex()];
    if (!t || t.type !== 'quizz') return App.schema.defaultQuizz();
    if (!t.quizz || typeof t.quizz !== 'object') t.quizz = App.schema.defaultQuizz();
    return t.quizz;
  };
  const questionsOf = () => {
    const q = qdata();
    if (!Array.isArray(q.questions)) q.questions = [];
    return q.questions;
  };
  const questionById = (id) => questionsOf().find((x) => String(x.id) === String(id));
  const layout = () => {
    const q = qdata();
    if (!q.layout || typeof q.layout !== 'object') q.layout = App.schema.defaultQuizz().layout;
    return q.layout;
  };

  /* =========================================================
     VUES : visibilité selon le type d'exercice (comme le tri)
     ========================================================= */
  function syncViews() {
    const isQuizz = App.state.docType() === 'quizz';
    ['view-teacher', 'view-student'].forEach((vid) => {
      const v = document.getElementById(vid);
      if (v) v.classList.toggle('quizz-active', isQuizz);
    });
    try {
      App.theme.apply({
        theme: App.state.activeTheme ? App.state.activeTheme() : {},
        title: App.state.activeTitle ? App.state.activeTitle() : ''
      });
    } catch (err) { console.warn('[quizz] thème', err); }
    if (teacherRoot) { teacherRoot.hidden = !isQuizz; if (isQuizz) renderTeacher(); }
    if (studentRoot) { studentRoot.hidden = !isQuizz; if (isQuizz) renderStudent(); }
  }

  Q.init = function () {
    App.state.onChange(() => {
      syncViews();
      if (App.state.docType() !== 'quizz') return;
      /* Une question supprimée par le prof disparaît des réponses de la
         séance ; les autres réponses sont conservées. */
      const valid = {};
      questionsOf().forEach((q) => { valid[String(q.id)] = true; });
      Object.keys(responses).forEach((k) => { if (!valid[k]) delete responses[k]; });
      syncNav();
    });
    syncViews();
  };

  /* =========================================================
     ESPACE PROF
     ========================================================= */
  Q.mountTeacher = function (container) {
    /* Idempotent : le montage peut être demandé deux fois (teacher.mount
       ET l'app directe) — on réutilise la vue existante. */
    const existing = container.querySelector('#quizz-teacher');
    if (existing) { teacherRoot = existing; return teacherRoot; }
    teacherRoot = document.createElement('div');
    teacherRoot.id = 'quizz-teacher';
    teacherRoot.className = 'quizz-view';
    teacherRoot.hidden = true;
    container.appendChild(teacherRoot);
    teacherRoot.addEventListener('click', onTeacherClick);
    teacherRoot.addEventListener('input', onTeacherInput);
    teacherRoot.addEventListener('pointerdown', onTeacherPointerDown);
    return teacherRoot;
  };

  function traitOptions(cur) {
    return [['', 'Pointillés (défaut)'], ['dashed', 'Pointillés'],
            ['solid', 'Plein (trait continu)'], ['double', 'Double']]
      .map((o) => '<option value="' + o[0] + '"' + ((cur || '') === o[0] ? ' selected' : '') +
        '>' + esc(o[1]) + '</option>').join('');
  }

  /* Miniature du contenu d'une question (liste condensée) : l'image du
     contenu quand il y en a une, sinon un pictogramme du type. */
  function thumbHtml(q) {
    const v = q.data || {};
    const icon = (emo, label) =>
      '<span class="quizz-thumb quizz-thumb-icon" title="' + esc(label) + '">' + emo + '</span>';
    const img = (src) => '<img class="quizz-thumb" src="' + esc(src) + '" alt="" draggable="false">';
    switch (q.kind) {
      case 'image': return v.src ? img(msrc(v.src)) : icon('🖼', 'Image');
      case 'audio': return icon('🎵', 'Son');
      case 'video': return icon('🎬', 'Vidéo');
      case 'url':   return icon('🌐', 'Page web');
      default: {
        const m = /<img[^>]*src="([^"]+)"/.exec(v.html || '');
        if (m) { try { return img(msrc(m[1])); } catch (err) {} }
        return icon('📝', 'Texte');
      }
    }
  }

  /* Ligne condensée (façon lignes d'éléments associés) : poignée de
     glisser + miniature + résumé + badges (type, réponse, points) +
     outils. La réordonnancement se fait AU GLISSER (boutons ↑/↓ retirés). */
  function questionRow(q) {
    const ty = App.schema.Types[q.kind];
    const summary = (ty && typeof ty.summary === 'function') ? ty.summary(q.data) : '';
    const pts = Math.max(1, Math.round(Number(q.points) || 1));
    const ptsTxt = ' — ' + pts + ' pt' + (pts > 1 ? 's' : '');
    const mode = q.mode === 'free'
      ? ((q.freeWords || '').trim()
        ? 'Saisie libre (mots attendus)' + ptsTxt
        : 'Saisie libre (non notée)')
      : 'QCM — ' + ((q.props || []).filter((p) => p.correct).length) + ' bonne(s) réponse(s) sur ' +
        ((q.props || []).length) + ' propositions' + ptsTxt;
    return '<div class="quizz-qrow" data-qid="' + esc(q.id) + '">' +
      '<span class="quizz-qdrag" title="Glisser pour réordonner">⠿</span>' +
      thumbHtml(q) +
      '<span class="quizz-qrow-main">' +
        '<span class="quizz-qrow-title">' + esc(String(summary || '(contenu à compléter)').slice(0, 90)) + '</span>' +
        '<span class="badge">' + esc((ty && ty.label) || q.kind) + '</span>' +
        '<span class="badge quizz-mode-badge">' + esc(mode) + '</span>' +
      '</span>' +
      '<span class="tools quizz-qtools">' +
        '<button type="button" class="btn small" data-qz-edit="' + esc(q.id) + '" title="Modifier la question (contenu et réponse)">✎</button>' +
        '<button type="button" class="btn small" data-qz-del="' + esc(q.id) + '" title="Supprimer la question">🗑</button>' +
      '</span>' +
      '</div>';
  }

  /* v135 : onglet actif du tableau de bord à onglets du quizz. */
  let qzTab = 'style';
  function applyQzTabs() {
    if (!teacherRoot) return;
    teacherRoot.querySelectorAll('[data-quizz-tab]').forEach((b) =>
      b.classList.toggle('is-active', b.getAttribute('data-quizz-tab') === qzTab));
    teacherRoot.querySelectorAll('[data-quizz-pane]').forEach((p) => {
      p.hidden = p.getAttribute('data-quizz-pane') !== qzTab;
    });
  }

  function renderTeacher() {
    if (!teacherRoot || App.state.docType() !== 'quizz') return;
    const q = qdata();
    const L = layout();
    const qs = questionsOf();

    teacherRoot.innerHTML =
      '<div class="teacher quizz-teacher-inner">' +
      '<section class="panel">' +
      (App.maquette && App.maquette.titleHtml ? App.maquette.titleHtml('quizz') : '<h2>QUIZZ</h2>') +
      /* v135 : tableau de bord \u00e0 ONGLETS \u2014 Style g\u00e9n\u00e9ral / Score et
         r\u00e9compenses / Consignes / Maquette. v139 : onglets Consignes et Maquette FUSIONNES ; la liste des questions
         reste sous les onglets ; le bouton \uff0b Question vit dans l'onglet
         fusionne. */
      '<div class="dash-tabs" id="quizz-dash">' +
      '<div class="dash-tab-btns" role="tablist">' +
      '<button type="button" class="dash-tab" data-quizz-tab="style">Style de l\u2019activit\u00e9</button>' +
      '<button type="button" class="dash-tab" data-quizz-tab="score">Score et r\u00e9compenses</button>' +
      '<button type="button" class="dash-tab" data-quizz-tab="maquette">Consignes &amp; maquette</button>' +
      '<button type="button" class="dash-tab" data-quizz-tab="resume">R\u00e9sum\u00e9</button>' +
      '</div>' +
      '<div class="dash-tabpane" data-quizz-pane="style">' +
      '<div id="quizz-genstyle"></div>' +
      '</div>' +
      '<div class="dash-tabpane" data-quizz-pane="score">' +
      '<div id="quizz-scorebar" aria-label="Score et r\u00e9compenses de ce quizz"></div>' +
      '</div>' +
      '<div class="dash-tabpane" data-quizz-pane="resume">' + (App.maquette && App.maquette.summaryHtml ? App.maquette.summaryHtml(App.state.tableIndex()) : '') + '</div>' +
      '<div class="dash-tabpane" data-quizz-pane="maquette">' +
      '<div class="inline tri-head-tools">' +
      '<button type="button" class="btn" id="quizz-title-edit">\u270e Titre &amp; consigne</button>' +
      '<button type="button" class="btn" id="quizz-intro-edit" title="Modale de consignes affich\u00e9e \u00e0 l\'\u00e9l\u00e8ve \u00e0 son arriv\u00e9e sur ce quizz (option)">\ud83d\udcac Consignes au d\u00e9marrage</button>' +
      '</div>' +
      /* v135 : option \u2014 l\u2019\u00e9l\u00e8ve peut-il revenir modifier une question
         d\u00e9j\u00e0 valid\u00e9e ? (r\u00e9ponse \u00e0 la question laiss\u00e9e ouverte en v129) */
      '<label class="tri-style-field qz-flag-row"><input type="checkbox" data-quizz-flag="reanswer"' + (q.reanswer ? ' checked' : '') + '> <strong>Autoriser l\'\u00e9l\u00e8ve \u00e0 revenir sur ses r\u00e9ponses</strong> (ajoute un bouton \u00ab Modifier ma r\u00e9ponse \u00bb sur les questions d\u00e9j\u00e0 valid\u00e9es)</label>' +
      '<p class="hint">La modale de consignes (optionnelle) s\'affiche \u00e0 chaque arriv\u00e9e sur ce tableau.</p>' +
      '<div class="tri-dispo tri-stylebar" role="group" aria-label="Allure des zones question et réponse">' +
      '<span class="tri-dispo-label">Apparence :</span>' +
      '<span class="tri-dispo-label">Question</span>' +
      '<label class="tri-style-field">fond <input type="color" data-quizz-style="quizBg" value="' + esc(L.quizBg || '#ffffff') + '" title="Couleur de fond de la zone question"></label>' +
      '<label class="tri-style-field">sans fond <input type="checkbox" data-quizz-nobg="quizBg"' + (L.quizBg ? '' : ' checked') + ' title="Aucun fond (transparent)"></label>' +
      '<label class="tri-style-field">contour <input type="number" min="0" max="10" data-quizz-style="quizBorderW" value="' + (L.quizBorderW != null ? esc(String(L.quizBorderW)) : '') + '" placeholder="—" title="Épaisseur du contour de la zone question (0 ou vide = aucun)"></label>' +
      '<input type="color" data-quizz-style="quizBorderC" value="' + esc(L.quizBorderC || '#cbd5e1') + '" title="Couleur du contour de la zone question">' +
      '<select data-quizz-style="quizBorderS" title="Type de trait du contour de la zone question">' + traitOptions(L.quizBorderS) + '</select>' +
      '<span class="tri-dispo-label">Réponse</span>' +
      '<label class="tri-style-field">fond <input type="color" data-quizz-style="ansBg" value="' + esc(L.ansBg || '#ffffff') + '" title="Couleur de fond de la zone réponse"></label>' +
      '<label class="tri-style-field">sans fond <input type="checkbox" data-quizz-nobg="ansBg"' + (L.ansBg ? '' : ' checked') + ' title="Aucun fond (transparent)"></label>' +
      '<label class="tri-style-field">contour <input type="number" min="0" max="10" data-quizz-style="ansBorderW" value="' + (L.ansBorderW != null ? esc(String(L.ansBorderW)) : '') + '" placeholder="—" title="Épaisseur du contour de la zone réponse (0 ou vide = aucun)"></label>' +
      '<input type="color" data-quizz-style="ansBorderC" value="' + esc(L.ansBorderC || '#cbd5e1') + '" title="Couleur du contour de la zone réponse">' +
      '<select data-quizz-style="ansBorderS" title="Type de trait du contour de la zone réponse">' + traitOptions(L.ansBorderS) + '</select>' +
      '</div>' +
      /* v138 : le bouton «＋ Question» et son aide quittent le Style général
         et vivent désormais dans l'onglet Maquette (comme les outils du tri). */
      '<p class="hint">Cliquez sur <strong>\uff0b Question</strong> : une SEULE fen\u00eatre permet de ' +
      'composer la question \u2014 texte enrichi avec images, sons, vid\u00e9os et pages web \u2014 et de r\u00e9gler la r\u00e9ponse : ' +
      '<strong>QCM</strong> (une ou plusieurs bonnes r\u00e9ponses) ou <strong>saisie libre</strong> ' +
      '(mots attendus facultatifs), ainsi que les points. Tout est enregistr\u00e9 automatiquement.</p>' +
      '<div class="inline tri-head-tools quizz-add-row">' +
      '<button type="button" class="btn primary" id="quizz-add-question">\uff0b Question</button>' +
      '</div>' +
      '<div class="quizz-qlist">' +
      (qs.map((qq) => questionRow(qq)).join('') ||
        '<p class="hint tri-empty-hint">Aucune question : cliquez sur « ＋ Question ».</p>') +
      '</div>' +
      '</div>' +
      '</div>' +
      '</section>' +
      '</div>';

    const sb = teacherRoot.querySelector('#quizz-scorebar');
    if (sb && App.maquette && App.maquette.renderScoreBar) App.maquette.renderScoreBar(sb, { quizz: true });
    /* Style général (layout, couleurs, taille du texte, coins) — v134 :
       présent en tête de TOUS les tableaux de bord. */
    const gs = teacherRoot.querySelector('#quizz-genstyle');
    if (gs && App.maquette && App.maquette.renderGeneralStyle) App.maquette.renderGeneralStyle(gs);
    /* v135 : applique l'état des onglets après chaque re-rendu. */
    applyQzTabs();
  }

  function onTeacherInput(e) {
    /* v135 : cases à cocher du tableau de bord (ex. revenir en arrière). */
    const flagEl = e.target.closest('[data-quizz-flag]');
    if (flagEl) {
      qdata()[flagEl.dataset.quizzFlag] = !!flagEl.checked;
      App.state.persist();
      return;
    }
    const styleEl = e.target.closest('[data-quizz-style]');
    if (styleEl) {
      const L = layout();
      L[styleEl.dataset.quizzStyle] = styleEl.value;
      App.state.persist();
      return;
    }
    const nobg = e.target.closest('[data-quizz-nobg]');
    if (nobg) {
      const L = layout();
      const key = nobg.dataset.quizzNobg;
      if (nobg.checked) {
        L[key] = '';
        const color = teacherRoot.querySelector('[data-quizz-style="' + key + '"]');
        if (color) color.value = '#ffffff';
      } else {
        if (!L[key]) L[key] = '#ffffff';
        const color = teacherRoot.querySelector('[data-quizz-style="' + key + '"]');
        if (color) color.value = L[key];
      }
      App.state.persist();
    }
  }

  /* =========================================================
     RÉORDONNER LES QUESTIONS PAR GLISSER (liste du prof)
     La poignée ⠿ de chaque ligne saisit la ligne (pointer events — souris
     ET tactile) ; un liseré ambre au-dessus/en-dessous de la ligne
     survolée montre le créneau d'insertion. Au relâchement, la question
     est déplacée dans la liste puis tout est enregistré.
     ========================================================= */
  let qDrag = null;

  function onTeacherPointerDown(e) {
    const handle = e.target.closest('.quizz-qdrag');
    if (!handle || !teacherRoot.contains(handle)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (qDrag) endQDrag();
    const row = handle.closest('.quizz-qrow');
    if (!row) return;
    const rect = row.getBoundingClientRect();
    qDrag = {
      row, id: row.dataset.qid,
      startX: e.clientX, startY: e.clientY,
      offX: e.clientX - rect.left, offY: e.clientY - rect.top,
      dragging: false, ghost: null, hover: null
    };
    window.addEventListener('pointermove', onQDragMove);
    window.addEventListener('pointerup', onQDragUp);
    window.addEventListener('pointercancel', endQDrag);
    e.preventDefault();   // pas de sélection de texte pendant le glisser
  }

  function onQDragMove(e) {
    if (!qDrag) return;
    if (!qDrag.dragging) {
      if (Math.hypot(e.clientX - qDrag.startX, e.clientY - qDrag.startY) < 6) return;
      const rect = qDrag.row.getBoundingClientRect();
      const ghost = qDrag.row.cloneNode(true);
      ghost.classList.add('mq-ghost');
      ghost.style.width = rect.width + 'px';
      document.body.appendChild(ghost);
      qDrag.ghost = ghost;
      qDrag.dragging = true;
      qDrag.row.classList.add('qz-dragging');
    }
    qDrag.ghost.style.transform =
      'translate(' + (e.clientX - qDrag.offX) + 'px,' + (e.clientY - qDrag.offY) + 'px)';
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const hit = el && el.closest('.quizz-qrow');
    const hover = (hit && hit !== qDrag.row) ? hit : null;
    if (hover !== qDrag.hover) {
      if (qDrag.hover) qDrag.hover.classList.remove('qz-drop-before', 'qz-drop-after');
      qDrag.hover = hover;
    }
    if (!qDrag.hover) return;
    const r = qDrag.hover.getBoundingClientRect();
    const before = (e.clientY - r.top) < r.height / 2;
    qDrag.hover.classList.toggle('qz-drop-before', before);
    qDrag.hover.classList.toggle('qz-drop-after', !before);
  }

  function onQDragUp() {
    const d = qDrag;
    const hover = d && d.hover;
    const before = hover ? hover.classList.contains('qz-drop-before') : false;
    endQDrag();
    if (!d || !d.dragging || !hover) return;   // simple clic → laisser passer
    const qs = questionsOf();
    const from = qs.findIndex((x) => String(x.id) === String(d.id));
    const hi = qs.findIndex((x) => String(x.id) === String(hover.dataset.qid));
    if (from < 0 || hi < 0) return;
    /* Créneau d'insertion (ordre d'origine → position finale, comme pour
       les tableaux de l'Enchaînement). */
    let p = before ? hi : hi + 1;
    const to = p <= from ? p : p - 1;
    if (to === from || to < 0 || to >= qs.length) return;
    const moved = qs.splice(from, 1)[0];
    qs.splice(to, 0, moved);
    App.state.persist();   // emit → re-rendu de la liste
  }

  function endQDrag() {
    window.removeEventListener('pointermove', onQDragMove);
    window.removeEventListener('pointerup', onQDragUp);
    window.removeEventListener('pointercancel', endQDrag);
    if (qDrag) {
      if (qDrag.hover) qDrag.hover.classList.remove('qz-drop-before', 'qz-drop-after');
      qDrag.row.classList.remove('qz-dragging');
      if (qDrag.ghost) qDrag.ghost.remove();
    }
    qDrag = null;
  }

  function onTeacherClick(e) {
    /* v135 : onglets du tableau de bord. */
    const tabBtn = e.target.closest('[data-quizz-tab]');
    if (tabBtn) { qzTab = tabBtn.getAttribute('data-quizz-tab'); applyQzTabs(); return; }
    if (e.target.closest('#quizz-title-edit')) { editTitle(); return; }
    if (e.target.closest('#quizz-intro-edit') && App.teacher.openIntroDialog) { App.teacher.openIntroDialog(); return; }
    if (e.target.closest('#quizz-add-question')) { addQuestion(); return; }
    const editBtn = e.target.closest('[data-qz-edit]');
    if (editBtn) { const q = questionById(editBtn.dataset.qzEdit); if (q) openQuestionEditor(q); return; }
    const delBtn = e.target.closest('[data-qz-del]');
    if (delBtn) {
      const q = questionById(delBtn.dataset.qzDel);
      if (q && window.confirm('Supprimer cette question ?')) {
        const qs = questionsOf();
        qs.splice(qs.indexOf(q), 1);
        delete responses[String(q.id)];
        App.state.persist();
      }
    }
  }

  function editTitle() {
    const q = qdata();
    const input = window.prompt('Titre du quizz :', q.title || '');
    if (input === null) return;
    q.title = input.trim() || q.title;
    const sub = window.prompt('Consigne (ce que verra l\'élève) :',
      App.utils.stripHtml ? App.utils.stripHtml(q.subtitle || '') : (q.subtitle || ''));
    if (sub !== null) q.subtitle = App.utils.sanitizeRich(sub);
    App.state.persist();
  }

  /* =========================================================
     ÉDITEUR DE QUESTION — UNE SEULE MODALE
     Contenu (texte enrichi, image, son, vidéo, page web — l'éditeur
     générique des modules) + type de réponse (QCM / saisie libre) +
     propositions + points, le tout dans la même fenêtre.
     ========================================================= */
  function addQuestion(kind) {
    const k = kind || 'richtext';
    const q = {
      id: App.utils.uid('qz'),
      kind: k,
      data: App.schema.Types[k].createEmpty(),
      mode: 'qcm',
      props: [
        { id: App.utils.uid('p'), text: '', correct: true },
        { id: App.utils.uid('p'), text: '', correct: false }
      ],
      freeWords: '',
      points: 1
    };
    questionsOf().push(q);
    App.state.persist();
    openQuestionEditor(q);
  }

  function openQuestionEditor(q) {
    const kind = q.kind || 'richtext';
    const ty = App.schema.Types[kind];
    const idKey = 'qze_' + String(q.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const propsRows = () => (q.props || []).map((p) =>
      '<div class="quizz-prop-row" data-pid="' + esc(p.id) + '">' +
      '<input type="checkbox" data-prop-ok="' + esc(p.id) + '"' + (p.correct ? ' checked' : '') +
      ' title="Bonne réponse (plusieurs possibles)">' +
      '<input type="text" data-prop-text="' + esc(p.id) + '" value="' + esc(p.text || '') + '" placeholder="Proposition…">' +
      '<button type="button" class="btn small" data-prop-del="' + esc(p.id) + '" title="Retirer cette proposition">🗑</button>' +
      '</div>').join('');
    const modeRadio = (mode, label, hint) =>
      '<label class="quizz-mode-radio"><input type="radio" name="quizz-qmode" value="' + mode + '"' +
      ((q.mode || 'qcm') === mode ? ' checked' : '') + '> <strong>' + label + '</strong>' +
      '<span class="hint"> ' + hint + '</span></label>';
    App.modal.open({
      title: 'Composer la question',
      html: '<form id="quizz-qform" novalidate onsubmit="return false">' +
        '<div class="quizz-qedit-grid">' +
        '<div class="quizz-qedit-form">' +
        /* Contenu : l'éditeur générique des modules (texte enrichi avec
           images, sons, vidéos, pages web — ou l'éditeur du type existant). */
        (App.teacher && typeof App.teacher.valueFieldsetHtml === 'function'
          ? App.teacher.valueFieldsetHtml(kind, q.data, idKey, 'Contenu de la question')
          : '<p class="hint">(éditeur de contenu indisponible)</p>') +
        '<fieldset class="module-fieldset"><legend>Type de réponse</legend>' +
        modeRadio('qcm', 'QCM', 'l\'élève choisit parmi des propositions.') +
        modeRadio('free', 'Saisie libre', 'l\'élève écrit sa réponse.') +
        '</fieldset>' +
        '<fieldset class="module-fieldset" id="quizz-qcm-block"><legend>Propositions (cochez LA ou LES bonnes réponses)</legend>' +
        '<div id="quizz-props">' + propsRows() + '</div>' +
        '<div class="form-actions"><button type="button" class="btn" id="quizz-add-prop">＋ proposition</button></div>' +
        '</fieldset>' +
        '<fieldset class="module-fieldset" id="quizz-free-block"><legend>Saisie libre</legend>' +
        '<div class="field"><label for="quizz-free-words">Mots attendus (facultatif — séparés par des virgules ; ' +
        'tous présents dans la réponse = question juste, sinon la réponse est enregistrée sans note automatique)</label>' +
        '<input id="quizz-free-words" type="text" value="' + esc(q.freeWords || '') + '"></div>' +
        '</fieldset>' +
        '<fieldset class="module-fieldset"><legend>Points</legend>' +
        '<div class="field"><label for="quizz-q-points">Nombre de points pour une bonne réponse</label>' +
        '<input id="quizz-q-points" type="number" min="1" step="1" value="' + esc(String(Number(q.points) || 1)) + '"></div>' +
        '</fieldset>' +
        '<div class="form-actions">' +
        '<button type="button" class="btn" data-close>Annuler</button>' +
        '<button type="button" class="btn primary" id="quizz-qsave">Enregistrer</button>' +
        '</div>' +
        '</div>' +
        '<aside class="quizz-qedit-preview" aria-label="Aperçu de la question">' +
        '<h4 class="quizz-qedit-preview-title">Aperçu — vu par l\'élève</h4>' +
        '<div id="qz-preview"></div>' +
        '</aside>' +
        '</div>' +
        '</form>'
    });
    const form = document.getElementById('quizz-qform');
    if (form && App.teacher && typeof App.teacher.valueBind === 'function') App.teacher.valueBind(form);
    /* APERÇU EN DIRECT (panneau de droite) : le contenu collecté dans
       l'éditeur est rendu tel que l'élève le verra (image affichée,
       lecteur son/vidéo, page web…). Rafraîchi à l'ouverture, pendant la
       saisie (input/change/clic) et via un observateur de mutations (les
       insertions de l'éditeur enrichi ne déclenchent pas toujours
       d'événement input). Les mutations QUE DE l'aperçu sont ignorées
       (sinon la boucle aperçu → mutation → aperçu ne s'arrêterait plus). */
    const renderQzPreview = () => {
      const pv = document.getElementById('qz-preview');
      if (!pv) return;
      let data = q.data;
      try {
        if (App.teacher && typeof App.teacher.valueCollect === 'function') {
          const built = App.schema.buildPayload(kind, App.teacher.valueCollect(kind, idKey));
          if (built) data = built;
        }
      } catch (err) {}
      try { pv.innerHTML = promptHtml({ kind, data: data || {} }, 'teacher'); } catch (err) {}
    };
    let qzPrevTimer = null;
    const scheduleQzPreview = () => {
      if (qzPrevTimer) clearTimeout(qzPrevTimer);
      qzPrevTimer = setTimeout(() => { qzPrevTimer = null; renderQzPreview(); }, 150);
    };
    if (form) {
      ['input', 'change', 'click'].forEach((ev) => form.addEventListener(ev, scheduleQzPreview));
      const pv0 = document.getElementById('qz-preview');
      if (pv0 && typeof MutationObserver === 'function') {
        new MutationObserver((muts) => {
          for (const m of muts) {
            const tgt = m.target;
            if (tgt === pv0 || (pv0.contains && pv0.contains(tgt))) continue;
            scheduleQzPreview(); return;
          }
        }).observe(form, { subtree: true, childList: true, characterData: true });
      }
      renderQzPreview();
    }
    const syncBlocks = () => {
      const mode = (document.querySelector('input[name="quizz-qmode"]:checked') || {}).value || 'qcm';
      const b1 = document.getElementById('quizz-qcm-block');
      const b2 = document.getElementById('quizz-free-block');
      if (b1) b1.style.display = mode === 'qcm' ? '' : 'none';
      if (b2) b2.style.display = mode === 'free' ? '' : 'none';
    };
    document.querySelectorAll('input[name="quizz-qmode"]').forEach((r) => r.addEventListener('change', syncBlocks));
    syncBlocks();
    const collectAnswerSettings = () => {
      const mode = (document.querySelector('input[name="quizz-qmode"]:checked') || {}).value || 'qcm';
      q.mode = mode;
      const ptsEl = document.getElementById('quizz-q-points');
      q.points = Math.max(1, Math.round(Number(ptsEl && ptsEl.value) || 1));
      if (mode === 'qcm') {
        const props = [];
        document.querySelectorAll('#quizz-props .quizz-prop-row').forEach((row) => {
          const pid = row.dataset.pid;
          const txt = row.querySelector('[data-prop-text]');
          const ok = row.querySelector('[data-prop-ok]');
          if (txt && String(txt.value).trim()) {
            props.push({ id: pid, text: String(txt.value).trim(), correct: !!(ok && ok.checked) });
          }
        });
        q.props = props;
      } else {
        const fw = document.getElementById('quizz-free-words');
        q.freeWords = fw ? String(fw.value).trim() : '';
      }
    };
    const addProp = document.getElementById('quizz-add-prop');
    if (addProp) addProp.addEventListener('click', () => {
      const pid = App.utils.uid('p');
      document.getElementById('quizz-props').insertAdjacentHTML('beforeend',
        '<div class="quizz-prop-row" data-pid="' + esc(pid) + '">' +
        '<input type="checkbox" data-prop-ok="' + esc(pid) + '" title="Bonne réponse (plusieurs possibles)">' +
        '<input type="text" data-prop-text="' + esc(pid) + '" value="" placeholder="Proposition…">' +
        '<button type="button" class="btn small" data-prop-del="' + esc(pid) + '" title="Retirer cette proposition">🗑</button>' +
        '</div>');
    });
    document.getElementById('quizz-props').addEventListener('click', (ev) => {
      const del = ev.target.closest('[data-prop-del]');
      if (del) {
        const row = del.closest('.quizz-prop-row');
        if (row) row.remove();
      }
    });
    const saveBtn = document.getElementById('quizz-qsave');
    if (saveBtn) saveBtn.addEventListener('click', () => {
      collectAnswerSettings();
      /* Contenu : collecté depuis l'éditeur enrichi de la même modale. */
      if (App.teacher && typeof App.teacher.valueCollect === 'function') {
        const built = App.schema.buildPayload(kind, App.teacher.valueCollect(kind, idKey));
        if (!ty || !ty.validate(built)) {
          App.state.persist();
          window.alert('Composez d\'abord le contenu de la question (texte, image, son, vidéo ou page web).');
          return;
        }
        q.data = built;
      }
      /* Un QCM doit avoir au moins une proposition ET au moins une bonne réponse. */
      if (q.mode === 'qcm') {
        if (!q.props.length) { window.alert('Ajoutez au moins une proposition.'); return; }
        if (!q.props.some((p) => p.correct)) { window.alert('Cochez au moins UNE bonne réponse.'); return; }
      }
      App.modal.close();
      App.state.persist();
    });
  }

  /* =========================================================
     AFFICHAGE D'UNE QUESTION (prof et élève — mêmes formats que
     les modules ; cliquable pour la fenêtre de lecture en grand)
     ========================================================= */
  const msrc = (src) => (App.media && typeof App.media.resolve === 'function') ? App.media.resolve(src) : src;

  function promptHtml(q, where) {
    const v = q.data || {};
    const rich = (h) => '<div class="q-rich">' + App.utils.resolveMediaInHtml(h || '') + '</div>';
    switch (q.kind) {
      case 'richtext': {
        let html = (v.html || '');
        try {
          if (App.schema.Types.richtext && App.schema.Types.richtext.contentHtmlOf) {
            html = App.schema.Types.richtext.contentHtmlOf(v);
          }
        } catch (err) {}
        return (v.title ? '<h3 class="q-title">' + esc(v.title) + '</h3>' : '') + rich(html);
      }
      case 'image': {
        const src = v.src ? msrc(v.src) : '';
        return (src ? '<img class="q-img" src="' + esc(src) + '" alt="" draggable="false">' : '<span class="hint">(image manquante)</span>') +
          (v.caption ? '<p class="q-cap">' + esc(v.caption) + '</p>' : '');
      }
      case 'audio': {
        const src = v.src ? msrc(v.src) : '';
        return (src ? '<audio class="q-audio" controls src="' + esc(src) + '"></audio>' : '<span class="hint">(son manquant)</span>') +
          (v.caption ? '<p class="q-cap">' + esc(v.caption) + '</p>' : '') + rich(v.html);
      }
      case 'video': {
        const src = v.src ? msrc(v.src) : '';
        return (src ? '<video class="q-video" controls src="' + esc(src) + '"></video>' : '<span class="hint">(vidéo manquante)</span>') +
          (v.caption ? '<p class="q-cap">' + esc(v.caption) + '</p>' : '') + rich(v.html);
      }
      case 'url':
        return (v.caption ? '<p class="q-cap"><strong>' + esc(v.caption) + '</strong></p>' : '') +
          rich(v.html) +
          (v.src ? '<button type="button" class="btn small q-open-page" data-q-open="' + esc(q.id) + '">🌍 Ouvrir la page « ' + esc(v.caption || 'Page web') + ' »</button>' : '');
      default:
        return '<span class="hint">(contenu non pris en charge : ' + esc(q.kind) + ')</span>';
    }
  }

  /* =========================================================
     CÔTÉ ÉLÈVE
     ========================================================= */
  Q.mountStudent = function (container) {
    const existing = container.querySelector('#quizz-student');
    if (existing) { studentRoot = existing; return studentRoot; }
    studentRoot = document.createElement('div');
    studentRoot.id = 'quizz-student';
    studentRoot.className = 'quizz-view';
    studentRoot.hidden = true;
    container.appendChild(studentRoot);
    studentRoot.addEventListener('click', onStudentClick);
    return studentRoot;
  };

  function answerHtml(q) {
    const r = responses[String(q.id)] || { props: [], text: '', validated: false, correct: null };
    if (q.mode === 'free') {
      return '<div class="a-zone">' +
        '<textarea class="q-free" data-free="' + esc(q.id) + '" rows="3" placeholder="Écris ta réponse ici…" ' +
        (r.validated ? 'disabled' : '') + '>' + esc(r.text || '') + '</textarea>' +
        (r.validated ? reanswerHtml(q, r) :
          '<button type="button" class="btn primary q-validate" data-validate="' + esc(q.id) + '">Valider ma réponse</button>') +
        '</div>';
    }
    const correctIds = (q.props || []).filter((p) => p.correct).map((p) => String(p.id));
    const props = (q.props || []).map((p) => {
      const chosen = (r.props || []).indexOf(String(p.id)) !== -1;
      let cls = 'qcm-prop';
      if (!r.validated && chosen) cls += ' selected';
      if (r.validated) {
        if (p.correct) cls += ' ok';
        else if (chosen) cls += ' ko';
      }
      return '<button type="button" class="' + cls + '" data-prop="' + esc(p.id) + '" data-q="' + esc(q.id) + '"' +
        (r.validated ? ' disabled' : '') + '>' + esc(p.text || '—') + '</button>';
    }).join('');
    return '<div class="a-zone"><div class="qcm">' + props + '</div>' +
      (r.validated ? reanswerHtml(q, r) :
        '<button type="button" class="btn primary q-validate" data-validate="' + esc(q.id) + '"' +
        ((r.props || []).length ? '' : ' disabled') + '>Valider ma réponse</button>') +
      '</div>';
  }

  /* v135 : badge « validée » +, si le prof l'a permis (option du tableau de
     bord onglet Consignes), bouton « Modifier ma réponse » pour revenir
     sur la question. */
  function reanswerHtml(q, r) {
    const badge = validatedBadge(q, r);
    if (!r.validated || !qdata().reanswer) return badge;
    return '<span class="q-validated-row">' + badge +
      '<button type="button" class="btn small q-reanswer" data-reanswer="' + esc(q.id) +
      '" title="Revenir sur cette question pour modifier la réponse">Modifier ma réponse</button></span>';
  }

  /* v135 : « Modifier ma réponse » — la question redevient modifiable :
     la validation et la correction sont effacées, le tableau sort du score
     cumulé jusqu'à ce qu'il soit à nouveau complété (même logique que
     « Recommencer » pour CE tableau). */
  function reanswer(qid) {
    const r = responses[String(qid)];
    if (!r || !r.validated) return;
    r.validated = false;
    r.correct = null;
    navPulse = false;
    if (App.student && App.student.clearTableResult) {
      App.student.clearTableResult(App.state.tableIndex ? App.state.tableIndex() : 0);
    }
    if (App.student && App.student.dismissEndScreen) App.student.dismissEndScreen();
    if (App.student && App.student.syncNavButtons) App.student.syncNavButtons();
    if (quizOpen) updateQuizModal();
    else renderStudent();
  }

  function validatedBadge(q, r) {
    if (r.correct === true) return '<span class="q-mark ok">✓ Juste</span>';
    if (r.correct === false) return '<span class="q-mark ko">✗ Faux</span>';
    return '<span class="q-mark">✓ Réponse enregistrée</span>';
  }

  /* =========================================================
     CÔTÉ ÉLÈVE — SÉRIE DE QUESTIONS DANS UNE MODALE
     La page affiche une carte de départ ; les questions se succèdent
     UNE PAR UNE dans une fenêtre (barre de progression, navigation
     Précédent / Suivant, Terminer quand tout est répondu).
     ========================================================= */
  let quizOpen = false;
  let quizIdx = 0;

  function answeredCount() {
    return questionsOf().filter((qq) => responses[String(qq.id)] && responses[String(qq.id)].validated).length;
  }

  function renderStudent() {
    if (!studentRoot || App.state.docType() !== 'quizz') return;
    const q = qdata();
    const qs = questionsOf();
    const nT = App.state.tableCount ? App.state.tableCount() : 1;
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    const finished = allAnswered();
    const answered = answeredCount();

    studentRoot.innerHTML =
      '<div class="student quizz-student-inner">' +
      '<div class="student-toolbar">' +
      '<div class="instructions">' +
      (q.title ? '<strong class="quizz-student-title">' + esc(q.title) + '</strong> ' : '') +
      (q.subtitle ? App.utils.resolveMediaInHtml(q.subtitle) : '') +
      '</div>' +
      '<div class="tools">' +
      (nT > 1 ?
        '<button type="button" class="btn s-nav-btn" id="qz-nav-prev"' + (idx <= 0 ? ' disabled' : '') + '>◀ Tableau précédent</button>' +
        '<button type="button" class="btn s-nav-btn' + (finished && navPulse ? ' s-nav-pulse' : '') + '" id="qz-nav-next"' +
        (finished ? '' : ' disabled') + '>Tableau suivant ▶</button>' : '') +
      '<button type="button" class="btn" id="quizz-save"' + (finished ? '' : ' disabled') + '>Enregistrer mes réponses</button>' +
      '<button type="button" class="btn" id="quizz-reset">Recommencer</button>' +
      '</div></div>' +
      '<div class="quizz-flow quizz-start-wrap">' +
      (qs.length ?
        '<div class="quizz-start-card">' +
        '<div class="quizz-start-count">' +
        (finished ? '✓ Quizz terminé — ' + answered + ' / ' + qs.length + ' question' + (qs.length > 1 ? 's' : '') + ' répondue' + (answered > 1 ? 's' : '')
          : answered + ' / ' + qs.length + ' question' + (qs.length > 1 ? 's' : '') + ' répondue' + (answered > 1 ? 's' : '')) +
        '</div>' +
        '<button type="button" class="btn primary" id="quizz-start">' +
        (finished ? '👁 Revoir mes réponses' : (answered ? '▶ Reprendre le quizz' : '▶ Commencer le quizz')) + '</button>' +
        (!finished ? '<p class="hint">Les questions défilent une par une dans cette fenêtre.</p>' : '') +
        '</div>'
        : '<p class="empty-state">Aucune question pour le moment. Passez dans l\'espace prof pour préparer le quizz.</p>') +
      '</div>' +
      '</div>';
    bindStudentInput();
  }

  function openQuizModal() {
    const qs = questionsOf();
    if (!qs.length) return;
    /* Reprendre là où l'élève s'était arrêté (première non répondue). */
    const firstUn = qs.findIndex((qq) => !(responses[String(qq.id)] || {}).validated);
    quizIdx = (!allAnswered() && firstUn >= 0) ? firstUn : 0;
    if (quizIdx >= qs.length) quizIdx = 0;
    quizOpen = true;
    App.modal.open({
      title: (qdata().title || 'Quizz'),
      html: '<div class="quizz-modal">' +
        '<div class="qz-progress"><span id="qz-prog-label"></span>' +
        '<div class="qz-progress-bar"><div class="qz-progress-fill" id="qz-prog-fill"></div></div></div>' +
        '<div id="qz-modal-body"></div>' +
        '<div class="form-actions qz-modal-nav">' +
        '<button type="button" class="btn" id="qz-prev">← Précédent</button>' +
        '<span class="qz-dots" id="qz-dots"></span>' +
        '<button type="button" class="btn" id="qz-next">Suivant →</button>' +
        '<button type="button" class="btn primary" id="qz-finish">Terminer ✓</button>' +
        '</div></div>',
      onClose: () => {
        quizOpen = false;
        renderStudent();
        /* Fin du quizz (dernière réponse validée dans la fenêtre, ou
           fermeture directe) : compléter le tableau comme les autres. */
        if (allAnswered() && App.student && App.student.tableCompleted) App.student.tableCompleted();
      }
    });
    const root = App.modal.root;
    const prev = root.querySelector('#qz-prev');
    if (prev) prev.addEventListener('click', () => { if (quizIdx > 0) { quizIdx--; updateQuizModal(); } });
    const next = root.querySelector('#qz-next');
    if (next) next.addEventListener('click', () => {
      if (quizIdx < questionsOf().length - 1) { quizIdx++; updateQuizModal(); }
    });
    const fin = root.querySelector('#qz-finish');
    if (fin) fin.addEventListener('click', () => { App.modal.close(); });
    const body = root.querySelector('#qz-modal-body');
    if (body) {
      body.addEventListener('click', onQuizModalClick);
      body.addEventListener('input', onQuizModalInput);
    }
    updateQuizModal();
  }

  function onQuizModalClick(e) {
    const openBtn = e.target.closest('[data-q-open]');
    if (openBtn) {
      /* Page web d'une question : la fenêtre de lecture remplace la
         modale du quizz (quizOpen repasse à faux via onClose). */
      quizOpen = false;
      const q = questionById(openBtn.dataset.qOpen);
      const ty = q && App.schema.Types[q.kind];
      if (ty && typeof ty.open === 'function') ty.open(q.data);
      return;
    }
    const propBtn = e.target.closest('.qcm-prop');
    if (propBtn && !propBtn.disabled) {
      const qid = propBtn.dataset.q;
      const q = questionById(qid);
      if (!q) return;
      const r = (responses[qid] = responses[qid] || { props: [], text: '', validated: false, correct: null });
      if (r.validated) return;
      const pid = String(propBtn.dataset.prop);
      const i = (r.props || []).indexOf(pid);
      if (i >= 0) r.props.splice(i, 1); else (r.props = r.props || []).push(pid);
      updateQuizModal();
      return;
    }
    /* v135 : revenir sur une question déjà validée (si le prof l'a permis). */
    const reBtn = e.target.closest('.q-reanswer');
    if (reBtn) { reanswer(reBtn.dataset.reanswer); return; }
    const valBtn = e.target.closest('.q-validate');
    if (valBtn) validateQuestion(valBtn.dataset.validate);
  }

  function onQuizModalInput(e) {
    const ta = e.target.closest('textarea[data-free]');
    if (!ta) return;
    const r = (responses[ta.dataset.free] = responses[ta.dataset.free] || { props: [], text: '', validated: false, correct: null });
    if (r.validated) return;
    r.text = ta.value;
  }

  function updateQuizModal() {
    if (!quizOpen || !App.modal.root) return;
    const qs = questionsOf();
    if (!qs.length) { App.modal.close(); return; }
    if (quizIdx >= qs.length) quizIdx = qs.length - 1;
    if (quizIdx < 0) quizIdx = 0;
    const root = App.modal.root;
    const body = root.querySelector('#qz-modal-body');
    if (!body) return;
    const qq = qs[quizIdx];
    const st = zoneStyleFor(qq);
    body.innerHTML =
      '<div class="quizz-qcard quizz-qstudent" data-qid="' + esc(qq.id) + '">' +
      '<div class="q-zone"' + (st.q ? ' style="' + st.q + '"' : '') + '>' + promptHtml(qq, 'student') + '</div>' +
      '<div class="a-wrap"' + (st.a ? ' style="' + st.a + '"' : '') + '>' + answerHtml(qq) + '</div>' +
      '</div>';
    const answered = answeredCount();
    const lab = root.querySelector('#qz-prog-label');
    if (lab) lab.textContent = 'Question ' + (quizIdx + 1) + ' / ' + qs.length +
      ' — ' + answered + ' répondue' + (answered > 1 ? 's' : '');
    const fill = root.querySelector('#qz-prog-fill');
    if (fill) fill.style.width = Math.round(100 * answered / qs.length) + '%';
    const dots = root.querySelector('#qz-dots');
    if (dots) dots.innerHTML = qs.map((x, i) => {
      const done = !!(responses[String(x.id)] || {}).validated;
      return '<span class="qz-dot' + (i === quizIdx ? ' cur' : '') + (done ? ' done' : '') + '">' +
        (done ? '✓' : (i + 1)) + '</span>';
    }).join('');
    const prev = root.querySelector('#qz-prev');
    if (prev) prev.disabled = quizIdx <= 0;
    const next = root.querySelector('#qz-next');
    if (next) next.hidden = quizIdx >= qs.length - 1;
    const fin = root.querySelector('#qz-finish');
    if (fin) {
      fin.hidden = quizIdx < qs.length - 1;
      fin.disabled = !allAnswered();
      fin.title = allAnswered() ? '' : 'Répondez d\'abord à toutes les questions';
    }
  }

  /* Allure des zones : fond + contour (réglages généraux du quizz),
     appliqués DIRECTEMENT aux div .q-zone et .a-zone de la carte. */
  function zoneStyleFor(qq) {
    const L = layout();
    const dec = (bg, w, c, s) => {
      const out = [];
      if (bg) out.push('background:' + esc(bg));
      const bw = Number(w);
      if (bw >= 1) out.push('border:' + bw + 'px ' + esc(s || 'dashed') + ' ' + esc(c || '#cbd5e1'));
      return out.join(';');
    };
    return {
      q: dec(L.quizBg, L.quizBorderW, L.quizBorderC, L.quizBorderS),
      a: dec(L.ansBg, L.ansBorderW, L.ansBorderC, L.ansBorderS)
    };
  }

  function onStudentClick(e) {
    if (e.target.closest('#quizz-start')) { openQuizModal(); return; }
    if (e.target.closest('#quizz-reset')) { Q.reset(); return; }
    if (e.target.closest('#quizz-save')) { if (App.student && App.student.saveResults) App.student.saveResults(); return; }
    if (e.target.closest('#qz-nav-prev')) { if (App.student && App.student.goPrevTable) App.student.goPrevTable(); return; }
    if (e.target.closest('#qz-nav-next')) { if (App.student && App.student.goNextTable) App.student.goNextTable(); return; }
    const openBtn = e.target.closest('[data-q-open]');
    if (openBtn) {
      const q = questionById(openBtn.dataset.qOpen);
      const ty = q && App.schema.Types[q.kind];
      if (ty && typeof ty.open === 'function') ty.open(q.data);
      return;
    }
    const propBtn = e.target.closest('.qcm-prop');
    if (propBtn && !propBtn.disabled) {
      const qid = propBtn.dataset.q;
      const q = questionById(qid);
      if (!q) return;
      const r = (responses[qid] = responses[qid] || { props: [], text: '', validated: false, correct: null });
      if (r.validated) return;
      const pid = String(propBtn.dataset.prop);
      const i = (r.props || []).indexOf(pid);
      if (i >= 0) r.props.splice(i, 1); else (r.props = r.props || []).push(pid);
      /* QCM à choix MULTIPLE : cocher plusieurs propositions reste possible ;
         on ne valide pas automatiquement. */
      renderStudent();
      return;
    }
    /* v135 : revenir sur une question déjà validée (si le prof l'a permis). */
    const reBtn = e.target.closest('.q-reanswer');
    if (reBtn) { reanswer(reBtn.dataset.reanswer); return; }
    const valBtn = e.target.closest('.q-validate');
    if (valBtn) validateQuestion(valBtn.dataset.validate);
  }

  function bindStudentInput() {
    if (!studentRoot || studentRoot.__inputBound) return;
    studentRoot.__inputBound = true;
    studentRoot.addEventListener('input', (e) => {
      const ta = e.target.closest('textarea[data-free]');
      if (!ta) return;
      const r = (responses[ta.dataset.free] = responses[ta.dataset.free] || { props: [], text: '', validated: false, correct: null });
      if (r.validated) return;
      r.text = ta.value;
    });
  }

  /* Réponse enregistrée + corrigée : 1 point si juste. La récompense
     visuelle suit les points gagnés (comme pour les dépôts). */
  function validateQuestion(qid) {
    const q = questionById(qid);
    if (!q) return;
    const r = (responses[qid] = responses[qid] || { props: [], text: '', validated: false, correct: null });
    if (r.validated) return;
    const before = Q.currentResults().total;
    r.validated = true;
    if (q.mode === 'free') {
      const expected = wordsOf(q.freeWords);
      r.correct = expected.length
        ? expected.every((w) => normText(r.text).indexOf(w) !== -1)
        : null;                       // pas de mots attendus : non notée
    } else {
      const want = (q.props || []).filter((p) => p.correct).map((p) => String(p.id)).sort().join('|');
      const got = (r.props || []).slice().sort().join('|');
      r.correct = !!want && want === got;   // QCM exact : toutes les bonnes, rien d'autre
    }
    const gained = Q.currentResults().total - before;
    const zone = (quizOpen && App.modal.root) ? App.modal.root : studentRoot;
    const card = zone.querySelector('.quizz-qstudent[data-qid="' + cssId(qid) + '"]');
    if (gained > 0 && card && App.student && App.student.placementReward) {
      try { App.student.placementReward(card, gained); } catch (err) {}
    }
    if (quizOpen) updateQuizModal();
    else renderStudent();
    if (allAnswered()) {
      navPulse = true;
      /* Modale ouverte : la fin du tableau est déclenchée à sa fermeture
         (bouton « Terminer » ou croix), pas pendant la question. */
      if (!quizOpen && App.student && App.student.tableCompleted) App.student.tableCompleted();
    }
  }

  const cssId = (s) => String(s).replace(/[^a-zA-Z0-9_\-]/g, (c) => '\\' + c);

  function normText(s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  const wordsOf = (s) => String(s || '').split(/[,;]/).map((w) => normText(w)).filter(Boolean);

  /* Score du quizz courant : le nombre de points de chaque question est
     fixé par le prof (champ « Points » de la question, défaut 1).
     Question notée juste (QCM exact, ou saisie libre avec tous les mots
     attendus) = les points de la question. */
  Q.currentResults = function () {
    const qs = questionsOf();
    const answers = qs.map((q) => {
      const r = responses[String(q.id)] || { props: [], text: '', validated: false, correct: null };
      const pts = Math.max(1, Math.round(Number(q.points) || 1));
      const scored = q.mode === 'qcm' || !!(q.freeWords || '').trim();
      const ty = App.schema.Types[q.kind];
      const given = q.mode === 'free'
        ? String(r.text || '')
        : (r.props || []).map((pid) => {
            const p = (q.props || []).find((x) => String(x.id) === String(pid));
            return p ? p.text : '';
          }).filter(Boolean).join(' + ');
      return {
        id: q.id,
        label: ((ty && typeof ty.summary === 'function' && ty.summary(q.data)) || 'Question').slice(0, 80),
        mode: q.mode,
        pts: pts,
        scored: !!scored,
        given: given,
        expected: q.mode === 'free'
          ? (q.freeWords || '')
          : (q.props || []).filter((p) => p.correct).map((p) => p.text).join(' + '),
        ok: r.validated ? r.correct === true : null,
        counted: !!(scored && r.validated && r.correct === true)
      };
    });
    const max = answers.reduce((s, a) => s + (a.scored ? a.pts : 0), 0);
    const total = answers.reduce((s, a) => s + (a.counted ? a.pts : 0), 0);
    return { answers: answers, total: total, max: max };
  };

  /* Tout est répondu ? (toutes les questions validées — boutons
     « Enregistrer » et « Tableau suivant ») */
  const allAnswered = () => questionsOf().length > 0 &&
    questionsOf().every((q) => responses[String(q.id)] && responses[String(q.id)].validated);
  Q.allAnswered = allAnswered;

  function syncNav() {
    if (!studentRoot || App.state.docType() !== 'quizz') return;
    const prev = studentRoot.querySelector('#qz-nav-prev');
    const next = studentRoot.querySelector('#qz-nav-next');
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    const nT = App.state.tableCount ? App.state.tableCount() : 1;
    if (prev) prev.disabled = idx <= 0;
    if (next) {
      const finished = allAnswered();
      next.disabled = !finished;
      next.classList.toggle('s-nav-pulse', finished && navPulse);
    }
  }

  Q.reset = function () {
    responses = {};
    navPulse = false;
    quizOpen = false;
    quizIdx = 0;
    /* Recommencer : le tableau sort du score cumulé jusqu'à ce qu'il soit
       à nouveau complété. */
    if (App.student && App.student.clearTableResult) {
      App.student.clearTableResult(App.state.tableIndex ? App.state.tableIndex() : 0);
    }
    if (App.student && App.student.dismissEndScreen) App.student.dismissEndScreen();
    if (App.student && App.student.syncNavButtons) App.student.syncNavButtons();
    renderStudent();
    /* Recommencer = nouvelle arrivée : les consignes se représentent. */
    if (App.student && App.student.maybeIntro) App.student.maybeIntro(true);
  };
})();
