/* js/fx.js — « fenêtre et questions attachées à un élément » (communes au Tri, au Memory et au Puzzle)
   Un élément (carte du tri, paire du memory, pièce du puzzle) peut porter une « fonction » :
     fx = { bonus?: nombre de points, step?: { id, kind, label, data, questions?, qRewards } }
   Quand l'élève réussit l'élément (bon bac, paire trouvée, pièce posée), la fenêtre s'ouvre
   (App.student.showStep) ; ses questions comptent dans le score de l'activité. */
(function () {
  const App = (window.App = window.App || {});
  (App.__v = App.__v || {}).fx = 151;
  const esc = (s) => App.utils.escapeHtml(s);
  const FX = (App.fx = {});
  const KINDS = [['richtext', 'Texte enrichi (indice, consigne\u2026)'], ['image', 'Image'], ['audio', 'Son'],
                 ['video', 'Vid\u00e9o'], ['url', 'Page web']];
  const fmt = (n) => String(Math.round(Number(n) * 10) / 10);
  FX.KINDS = KINDS;

  function sanQ(q) {
    q.html = App.utils.sanitizeRich(String(q.html || ''));
    q.type = q.type === 'choice' ? 'choice' : 'simple';
    q.expected = q.expected != null ? String(q.expected) : '';
    q.points = Math.max(0, Number(q.points) || 1);
    q.options = Array.isArray(q.options)
      ? q.options.map((o) => ({ text: (o && o.text != null) ? String(o.text) : '', correct: !!(o && o.correct) })) : [];
  }

  /* Nettoyage (import, enregistrement) : renvoie un fx propre, ou null. */
  FX.clean = function (fx) {
    if (!fx || typeof fx !== 'object') return null;
    const out = {};
    const b = Math.round((Number(fx.bonus) || 0) * 2) / 2;
    if (b > 0) out.bonus = Math.min(100, b);
    const s = fx.step;
    if (s && typeof s === 'object' && KINDS.some((k) => k[0] === s.kind) && App.schema.Types[s.kind]) {
      const type = App.schema.Types[s.kind];
      const data = type.validate(s.data) ? s.data : type.createEmpty();
      if (data && typeof data === 'object' && typeof data.html === 'string') data.html = App.utils.sanitizeRich(data.html);
      const st = { id: String(s.id || App.utils.uid('fxs')), kind: s.kind, role: 'transition',
        label: String(s.label || ''), data,
        qRewards: ['correct', 'answer', 'none'].indexOf(s.qRewards) !== -1 ? s.qRewards : 'correct' };
      if (Array.isArray(s.questions)) {
        const qs = s.questions.filter((q) => q && typeof q === 'object');
        qs.forEach(sanQ);
        if (qs.length) st.questions = qs;
      }
      out.step = st;
    }
    return (out.bonus || out.step) ? out : null;
  };
  FX.has = (fx) => !!(fx && (Number(fx.bonus) > 0 || fx.step));
  FX.hasQuestions = (fx) => !!(fx && fx.step && App.utils.qNormalize(fx.step).length);
  FX.stepKeys = (list) => (list || []).filter((f) => f && f.step).map((f) => 'qa_' + f.step.id);

  /* Déclenchement à la réussite de l'élément. */
  FX.fire = function (fx, anchorEl) {
    if (!fx) return;
    try {
      if (Number(fx.bonus) > 0 && anchorEl && App.student && App.student.placementReward) {
        App.student.placementReward(anchorEl, Number(fx.bonus));
      }
    } catch (err) { /* ignoré */ }
    if (fx.step && App.student && App.student.showStep) {
      setTimeout(() => { try { App.student.showStep(fx.step, () => App.modal.close()); } catch (err) { /* ignoré */ } }, 250);
    }
  };

  /* Score des fenêtres : entries = [{ label, fx, done }] ; renvoie { answers, total, max }. */
  FX.score = function (entries) {
    const sc = (App.state.config && App.state.config() && App.state.config().scoring) || {};
    const qmode = sc.questions || 'points';
    const answers = [];
    let total = 0, max = 0, bonus = 0, bonusMax = 0;
    (entries || []).forEach((en) => {
      const f = en.fx;
      if (!f) return;
      if (Number(f.bonus) > 0) { bonusMax += Number(f.bonus); if (en.done) bonus += Number(f.bonus); }
      if (f.step) {
        const qs = App.utils.qNormalize(f.step);
        const saved = (App.student && App.student.getStepAnswers) ? App.student.getStepAnswers('qa_' + f.step.id) : {};
        qs.forEach((q, qi) => {
          const resp = en.done ? saved[qi] : undefined;
          const has = Array.isArray(resp) ? resp.length > 0 : (resp != null && String(resp).length > 0);
          const chk = has ? App.utils.qCheck(q, resp) : { correct: false, points: 0 };
          const r = qmode === 'off' ? { points: 0, maxPoints: 0 }
            : qmode === 'one' ? { points: chk.correct ? 1 : 0, maxPoints: 1 }
            : { points: chk.points, maxPoints: App.utils.qMaxPoints(q) };
          total += r.points; max += r.maxPoints;
          const exp = q.type === 'choice'
            ? (q.options || []).filter((o) => o.correct).map((o) => o.text).join(' ; ')
            : (Array.isArray(q.expected) ? q.expected.join(' ; ') : String(q.expected || ''));
          answers.push({
            id: 'q_' + f.step.id + '_' + qi,
            label: 'Question ' + (qi + 1) + ' \u2014 ' + en.label,
            given: has ? (Array.isArray(resp) ? resp.join(' ; ') : String(resp)) : '(pas de r\u00e9ponse)',
            expected: exp || '\u2014', pts: fmt(r.points), maxPoints: fmt(r.maxPoints),
            ptsNum: r.points, maxNum: r.maxPoints,
            scored: qmode !== 'off', ok: !!chk.correct, counted: has
          });
        });
      }
    });
    if (bonusMax > 0) {
      answers.push({ id: 'fxbonus', label: 'Bonus (\u00e9l\u00e9ments sp\u00e9ciaux)', given: fmt(bonus) + ' pt', expected: fmt(bonusMax) + ' pt',
        pts: fmt(bonus), maxPoints: fmt(bonusMax), ptsNum: bonus, maxNum: bonusMax, scored: true, ok: bonus === bonusMax, counted: bonus > 0 });
      total += bonus; max += bonusMax;
    }
    return { answers, total, max };
  };

  /* ----- Éditeur d'un fx (fenêtre d'édition commune) -----
     opts : { title, fx, when (« quand ... »), withBonus, onSave(fxOrNull) } */
  FX.openEditor = function (opts) {
    const T = App.teacher;
    if (!T || !T.valueFieldsetHtml || !T.questionsBlockHtml || !App.modal) {
      alert('\u00c9diteur indisponible : rechargez la page (Ctrl+F5).');
      return;
    }
    const fx = JSON.parse(JSON.stringify(opts.fx || {}));
    const st = fx.step || null;
    const fk = 'fxe';
    const when = opts.when || '\u00e0 la r\u00e9ussite';
    const kindLabel = (st && (KINDS.filter((x) => x[0] === st.kind)[0] || [])[1]) || '';
    const bonusBlock = opts.withBonus === false ? '' :
      '<fieldset class="module-fieldset"><legend>Points bonus ' + esc(when) + '</legend>' +
      '<label class="inline" style="gap:.45rem"><input type="checkbox" id="fxe-bonus-on"' + (Number(fx.bonus) > 0 ? ' checked' : '') + '> Accorder des points bonus</label> ' +
      '<input type="number" id="fxe-bonus" min="0.5" step="0.5" style="width:5rem" value="' + (Number(fx.bonus) > 0 ? esc(String(fx.bonus)) : '1') + '"> pt</fieldset>';
    let stepBlock;
    if (st) {
      stepBlock =
        '<fieldset class="module-fieldset"><legend>Fen\u00eatre \u2014 ' + esc(kindLabel) + '</legend>' +
        '<div class="field"><label for="fxe-label">Titre de la fen\u00eatre (facultatif)</label>' +
        '<input id="fxe-label" type="text" value="' + esc(st.label || '') + '"></div>' +
        T.valueFieldsetHtml(st.kind, st.data, fk, 'Contenu') +
        T.questionsBlockHtml('fxe-q', st.questions, { rewards: true, rewardsValue: st.qRewards, label: 'Poser des questions dans cette fen\u00eatre' }) +
        '<button type="button" class="btn link danger" id="fxe-del-step">Retirer la fen\u00eatre</button></fieldset>';
    } else {
      stepBlock =
        '<fieldset class="module-fieldset"><legend>Fen\u00eatre</legend>' +
        '<p class="hint">' + esc(opts.hint || 'Une fen\u00eatre s\u2019ouvre quand l\u2019\u00e9l\u00e8ve r\u00e9ussit cet \u00e9l\u00e9ment : indice, image, son, vid\u00e9o ou page web, avec ou sans questions (compt\u00e9es dans le score).') + '</p>' +
        '<div class="inline" style="gap:.5rem"><select id="fxe-kind">' +
        KINDS.map((x) => '<option value="' + x[0] + '">' + esc(x[1]) + '</option>').join('') +
        '</select><button type="button" class="btn" id="fxe-add-step">Ajouter une fen\u00eatre</button></div></fieldset>';
    }
    App.modal.open({
      title: opts.title || '\u00c9l\u00e9ment \u2014 fen\u00eatre et questions',
      html: '<form id="fxe-form" novalidate onsubmit="return false">' + bonusBlock + stepBlock +
        '<div class="form-actions"><button type="button" class="btn primary" id="fxe-save">Enregistrer</button>' +
        '<button type="button" class="btn" id="fxe-clear">Tout retirer</button>' +
        '<button type="button" class="btn" data-close>Annuler</button></div></form>'
    });
    const $ = (id) => document.getElementById(id);
    const form = $('fxe-form');
    if (st) {
      if (T.valueBind && form) T.valueBind(form);
      if (T.bindQuestions) T.bindQuestions('fxe-q');
    }
    const readBonus = () => {
      const on = $('fxe-bonus-on');
      if (!on) return 0;
      const v = Math.round((Number($('fxe-bonus').value) || 0) * 2) / 2;
      return (on.checked && v > 0) ? v : 0;
    };
    const again = (next) => { App.modal.close(); FX.openEditor(Object.assign({}, opts, { fx: next })); };
    const addBtn = $('fxe-add-step');
    if (addBtn) addBtn.addEventListener('click', () => {
      const kind = $('fxe-kind').value;
      const type = App.schema.Types[kind];
      const next = { step: { id: App.utils.uid('fxs'), kind, role: 'transition', label: '', data: type.createEmpty(), qRewards: 'correct' } };
      const b = readBonus(); if (b) next.bonus = b;
      again(next);
    });
    const delStep = $('fxe-del-step');
    if (delStep) delStep.addEventListener('click', () => { const b = readBonus(); again(b ? { bonus: b } : {}); });
    $('fxe-clear').addEventListener('click', () => { App.modal.close(); opts.onSave(null); });
    $('fxe-save').addEventListener('click', () => {
      const out = {};
      const b = readBonus(); if (b) out.bonus = b;
      if (st) {
        const type = App.schema.Types[st.kind];
        const data = App.schema.buildPayload(st.kind, T.valueCollect(st.kind, fk));
        const qOn = $('q-on-fxe-q');
        const qs = (qOn && qOn.checked && T.collectQuestions) ? T.collectQuestions('fxe-q') : [];
        if (!type.validate(data) && !qs.length) {
          alert('La fen\u00eatre est vide : ajoutez un contenu ou des questions, ou retirez-la.');
          return;
        }
        const rw = $('q-rewards-fxe-q');
        const lab = $('fxe-label');
        out.step = { id: st.id, kind: st.kind, role: 'transition', label: lab ? lab.value.trim() : '', data, qRewards: rw ? rw.value : 'correct' };
        if (qs.length) out.step.questions = qs;
      }
      App.modal.close();
      opts.onSave(FX.clean(out));
    });
  };

  /* ----- Vue d'ensemble des questions d'une activité (bouton « Questions » du titre) -----
     entries : [{ label, fx, edit() }] */
  FX.openOverview = function (opts) {
    const T = App.teacher;
    const qHtml = (T && T.qOvQuestionHtml) ? T.qOvQuestionHtml : null;
    const list = (opts.entries || []).filter((e) => FX.hasQuestions(e.fx));
    const blocks = list.map((e, idx) => {
      const qs = App.utils.qNormalize(e.fx.step);
      const pts = qs.reduce((s2, q) => s2 + App.utils.qMaxPoints(q), 0);
      return '<div class="q-ov-module"><div class="q-ov-head"><strong>' + esc(e.label) + '</strong>' +
        '<span class="badge">bar\u00e8me : ' + fmt(pts) + ' pt' + (pts > 1 ? 's' : '') + '</span>' +
        '<button type="button" class="btn small" data-fxov="' + idx + '" title="Modifier ou supprimer ces questions">\u270e Modifier</button></div>' +
        qs.map((q, i) => qHtml ? qHtml(q, i, null) : '<div class="q-ov-q"><div class="q-ov-q-body">' + (q.html || '') + '</div></div>').join('') + '</div>';
    }).join('');
    const none = (opts.entries || []).filter((e) => !FX.hasQuestions(e.fx));
    App.modal.open({
      title: 'Questions de l\u2019exercice \u2014 ' + (list.length ? list.length + ' \u00e9l\u00e9ment' + (list.length > 1 ? 's' : '') + ' avec questions' : 'aucune question'),
      html: '<div class="q-overview"><p class="hint">' + esc(opts.hint || 'Les questions sont pos\u00e9es dans une fen\u00eatre qui s\u2019ouvre quand l\u2019\u00e9l\u00e8ve r\u00e9ussit l\u2019\u00e9l\u00e9ment concern\u00e9.') + '</p>' +
        (list.length ? blocks : '<p class="hint">Aucune question pour l\u2019instant. ' + esc(opts.how || '') + '</p>') +
        (none.length && list.length ? '<p class="hint">\u00c9l\u00e9ments sans question : ' + none.map((e) => esc(e.label)).join(', ') + '.</p>' : '') + '</div>'
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-fxov]'), (b) => {
      b.addEventListener('click', () => { const e = list[Number(b.dataset.fxov)]; App.modal.close(); if (e && e.edit) e.edit(); });
    });
  };

  /* Bouton « ❓ Questions » du titre de chaque activité (Tri, Puzzle, Memory). */
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('[data-act-questions]');
    if (!btn) return;
    e.preventDefault();
    const type = btn.getAttribute('data-act-questions');
    const mod = type === 'tri' ? App.tri : (type === 'memory' ? App.memory : (type === 'puzzle' ? App.puzzle : null));
    if (mod && mod.openQuestionsOverview) mod.openQuestionsOverview();
  });
})();
