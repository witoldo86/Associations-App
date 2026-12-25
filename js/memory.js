/* js/memory.js — ACTIVITÉ MEMORY (type de tableau « memory »).
   Côté prof : importer des éléments (images, textes), les glisser dans des paires
   d'emplacements, écrire du texte (taille, couleur, police) sur chaque carte,
   choisir le dos des cartes, la durée de mémorisation et le barème.
   Côté élève : les cartes sont d'abord montrées face visible, puis se retournent ;
   l'élève cherche les paires (retournement animé). */
(function () {
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.memory = 142;
  const App = window.App;
  const esc = App.utils.escapeHtml;
  const M = (App.memory = {});
  const MAX_PAIRS = 15;
  const msrc = (s) => (App.media && typeof App.media.resolve === 'function') ? App.media.resolve(s) : s;
  const isCol = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v);
  const FONTS = [
    ['', 'Police du site'], ['Arial, Helvetica, sans-serif', 'Arial'], ['Georgia, serif', 'Georgia'],
    ['"Times New Roman", Times, serif', 'Times New Roman'], ['Verdana, Geneva, sans-serif', 'Verdana'],
    ['"Trebuchet MS", sans-serif', 'Trebuchet MS'], ['"Courier New", monospace', 'Courier New'],
    ['"Comic Sans MS", "Comic Neue", cursive', 'Comic Sans']
  ];
  const RATIOS = [['4/3', 'Paysage (4:3)'], ['1/1', 'Carrées'], ['3/4', 'Portrait (3:4)'], ['16/9', 'Large (16:9)']];
  const ratioNum = (r) => { const p = String(r || '4/3').split('/'); const v = Number(p[0]) / Number(p[1]); return (v > 0.3 && v < 4) ? v : 4 / 3; };

  /* ---------- Données ---------- */
  App.schema.defaultMemory = () => ({
    title: 'Memory', subtitle: '', items: [], pairs: [], showSec: 5, ratio: '4/3',
    back: { img: '', c1: '#2563eb', c2: '#7c3aed', mark: '?' }, score: { good: 1, penalty: 0 }
  });
  const num = (v, def, lo, hi) => { const n = Number(v); return (v != null && v !== '' && isFinite(n)) ? Math.max(lo, Math.min(hi, n)) : def; };
  const cleanText = (tx) => {
    if (!tx || typeof tx !== 'object' || !String(tx.text || '').trim()) return null;
    const o = { text: String(tx.text), size: Math.round(num(tx.size, 24, 8, 200)) };
    if (isCol(tx.color)) o.color = tx.color;
    if (FONTS.some((f) => f[0] && f[0] === tx.font)) o.font = tx.font;
    if (tx.bold) o.bold = true;
    if (tx.italic) o.italic = true;
    return o;
  };
  /* Normalisation EN PLACE (les objets gardent leur identité : les fenêtres ouvertes
     et les gestionnaires qui détiennent une carte ne travaillent jamais sur une copie périmée). */
  function normalize(m) {
    const d = App.schema.defaultMemory();
    m.title = String(m.title || d.title);
    if (typeof m.subtitle !== 'string') m.subtitle = '';
    m.showSec = Math.round(num(m.showSec, 5, 0, 120));
    if (!RATIOS.some((r) => r[0] === m.ratio)) m.ratio = '4/3';
    if (!m.back || typeof m.back !== 'object') m.back = {};
    if (typeof m.back.img !== 'string') m.back.img = '';
    if (!isCol(m.back.c1)) m.back.c1 = d.back.c1;
    if (!isCol(m.back.c2)) m.back.c2 = d.back.c2;
    m.back.mark = typeof m.back.mark === 'string' ? m.back.mark.slice(0, 3) : '?';
    if (!m.score || typeof m.score !== 'object') m.score = {};
    m.score.good = num(m.score.good, 1, 0, 100);
    m.score.penalty = num(m.score.penalty, 0, 0, 100);
    if (!Array.isArray(m.items)) m.items = [];
    m.items = m.items.filter((it) => it && (it.kind === 'image' || it.kind === 'text'));
    m.items.forEach((it) => { if (!it.id) it.id = App.utils.uid('mi'); it.id = String(it.id); });
    const ids = {}; m.items.forEach((it) => { ids[it.id] = true; });
    if (!Array.isArray(m.pairs)) m.pairs = [];
    m.pairs = m.pairs.filter((p) => p && typeof p === 'object').slice(0, MAX_PAIRS);
    m.pairs.forEach((p) => {
      if (!p.id) p.id = App.utils.uid('mp');
      p.id = String(p.id);
      ['a', 'b'].forEach((s) => {
        if (!p[s] || typeof p[s] !== 'object') p[s] = { item: null, text: null };
        const f = p[s];
        f.item = (f.item && ids[f.item]) ? String(f.item) : null;
        if (f.text && (typeof f.text !== 'object' || !String(f.text.text || '').trim())) f.text = null;
        else if (!f.text) f.text = null;
      });
    });
    return m;
  }
  const curTable = () => { const ts = App.state.tables(); return ts[App.state.tableIndex()]; };
  function mdata() {
    const t = curTable();
    if (!t || t.type !== 'memory') return null;
    if (!t.memory || typeof t.memory !== 'object') t.memory = App.schema.defaultMemory();
    return normalize(t.memory);
  }
  const filled = (f) => !!(f && (f.item || (f.text && String(f.text.text || '').trim())));
  const isMem = () => App.state.docType() === 'memory';

  /* ---------- Rendu d'une carte (face illustrée) ---------- */
  function textStyle(tx) {
    const css = ['font-size:calc(' + (Number(tx.size) || 24) + 'px * var(--mem-scale, 1))'];
    if (isCol(tx.color)) css.push('color:' + tx.color);
    if (tx.font && FONTS.some((f) => f[0] === tx.font)) css.push('font-family:' + tx.font);
    if (tx.bold) css.push('font-weight:700');
    if (tx.italic) css.push('font-style:italic');
    return css.join(';');
  }
  function faceHtml(m, face) {
    if (!face) return '';
    const it = face.item ? m.items.find((x) => x.id === face.item) : null;
    let h = '';
    if (it && it.kind === 'image' && it.data && it.data.src) h += '<img class="mem-img" src="' + esc(msrc(it.data.src)) + '" alt="" draggable="false">';
    else if (it && it.kind === 'text') h += '<div class="mem-itext">' + esc(String(it.data || '')) + '</div>';
    if (face.text && String(face.text.text || '').trim()) {
      h += '<div class="mem-face-text" style="' + esc(textStyle(face.text)) + '">' + esc(String(face.text.text)) + '</div>';
    }
    return h;
  }
  function backHtml(m) {
    const b = m.back;
    if (b.img) return '<img class="mem-img" src="' + esc(msrc(b.img)) + '" alt="" draggable="false">';
    return '<div class="mem-back-default" style="background:linear-gradient(135deg,' + esc(b.c1) + ',' + esc(b.c2) + ')">' +
      (b.mark ? '<span class="mem-back-mark">' + esc(b.mark) + '</span>' : '') + '</div>';
  }

  /* ======================================================
     ESPACE PROF
     ====================================================== */
  let teacherRoot = null;
  let tab = 'maquette';
  let drag = null;
  let dropSlot = null;

  M.mountTeacher = function (container) {
    const existing = container.querySelector('#memory-teacher');
    if (existing) { teacherRoot = existing; return teacherRoot; }
    teacherRoot = document.createElement('div');
    teacherRoot.id = 'memory-teacher';
    teacherRoot.className = 'memory-view memory-view-teacher';
    teacherRoot.hidden = true;
    container.appendChild(teacherRoot);
    bindTeacher(teacherRoot);
    return teacherRoot;
  };

  function slotHtml(m, p, side) {
    const f = p[side];
    const ok = filled(f);
    return '<div class="mem-slot' + (ok ? ' is-filled' : '') + '" data-mem-slot="' + esc(p.id + ':' + side) + '" title="Déposez un élément ici — double-clic : texte sur la carte">' +
      '<div class="mem-slot-face">' + faceHtml(m, f) + '</div>' +
      (ok ? '<span class="mem-slot-acts"><button type="button" class="mq-act" data-mem-slot-edit="' + esc(p.id + ':' + side) + '" title="Texte sur la carte">✎</button>' +
        '<button type="button" class="mq-act danger" data-mem-slot-clear="' + esc(p.id + ':' + side) + '" title="Vider cette carte">✕</button></span>' : '<span class="mem-slot-hint">Déposez ici</span>') +
      '</div>';
  }

  function renderTeacher() {
    if (!teacherRoot || !isMem()) return;
    const m = mdata();
    if (!m) return;
    const dashTab = (k, lab) => '<button type="button" class="dash-tab" data-mem-tab="' + k + '">' + lab + '</button>';
    const poolHtml = m.items.map((it) =>
      '<div class="mem-pool-item" data-mem-item="' + esc(it.id) + '"><div class="mem-pool-thumb">' +
      faceHtml(m, { item: it.id, text: null }) + '</div>' +
      '<button type="button" class="mem-pool-del" data-mem-item-del="' + esc(it.id) + '" title="Retirer cet élément">✕</button></div>').join('');
    const pairsHtml = m.pairs.map((p, i) =>
      '<div class="mem-pair" data-mem-pair="' + esc(p.id) + '"><span class="mem-pair-n">' + (i + 1) + '</span>' +
      slotHtml(m, p, 'a') + '<span class="mem-pair-eq">=</span>' + slotHtml(m, p, 'b') +
      '<button type="button" class="mq-act' + ((App.fx && App.fx.has(p.fx)) ? ' is-on' : '') + '" data-mem-pair-fx="' + esc(p.id) + '" title="Fenêtre et questions quand cette paire est trouvée">❓</button>' +
      '<button type="button" class="mq-act danger" data-mem-pair-del="' + esc(p.id) + '" title="Supprimer cette paire">🗑</button></div>').join('');
    const nb = m.pairs.length;
    teacherRoot.style.setProperty('--mem-ar', String(ratioNum(m.ratio)));
    teacherRoot.innerHTML =
      '<div class="teacher memory-teacher-inner"><section class="panel">' +
      (App.maquette && App.maquette.titleHtml ? App.maquette.titleHtml('memory') : '<h2>MEMORY</h2>') +
      '<div class="dash-tabs"><div class="dash-tab-btns" role="tablist">' +
      dashTab('style', 'Style de l\u2019activité') + dashTab('score', 'Score et récompenses') + dashTab('maquette', 'Consigne et maquette') + dashTab('resume', 'Résumé') +
      '</div>' +
      '<div class="dash-tabpane" data-mem-pane="style"><div id="mem-genstyle"></div></div>' +
      '<div class="dash-tabpane" data-mem-pane="score">' +
        '<div id="mem-scorebar" aria-label="Score et récompenses de ce memory"></div></div>' +
      '<div class="dash-tabpane" data-mem-pane="resume">' + (App.maquette && App.maquette.summaryHtml ? App.maquette.summaryHtml(App.state.tableIndex()) : '') + '</div>' +
      '<div class="dash-tabpane" data-mem-pane="maquette">' +
        '<div class="inline"><button type="button" class="btn" id="mem-title-edit">✎ Titre &amp; consigne</button>' +
        '<button type="button" class="btn" id="mem-intro-edit" title="Modale de consignes affichée à l\u2019élève à son arrivée sur cet exercice (option)">💬 Consignes au démarrage</button></div>' +
        '<p class="hint">Importez vos éléments, puis glissez-les dans les paires. Même élément des deux côtés = memory classique ; deux éléments différents = association (image ↔ nom…). ' +
        'Double-cliquez sur une carte pour y écrire un texte (même sur une image). Tout est enregistré automatiquement.</p>' +
        '<div class="mem-settings">' +
        '<label class="tri-style-field">Mémorisation (s) <input type="number" min="0" max="120" id="mem-showsec" value="' + m.showSec + '" title="Durée pendant laquelle les cartes sont montrées face visible avant de se retourner (0 = pas de mémorisation)"></label>' +
        '<label class="tri-style-field">Format des cartes <select id="mem-ratio">' + RATIOS.map((r) => '<option value="' + r[0] + '"' + (m.ratio === r[0] ? ' selected' : '') + '>' + r[1] + '</option>').join('') + '</select></label>' +
        '<div class="mem-backset"><span class="mem-backprev" style="aspect-ratio:' + esc(m.ratio) + '">' + backHtml(m) + '</span><div class="mem-backctl">' +
        '<strong>Dos des cartes</strong>' +
        '<div class="inline"><button type="button" class="btn small" id="mem-back-img">🖼 Choisir une image</button>' +
        (m.back.img ? '<button type="button" class="btn small" id="mem-back-clear">Dos par défaut</button>' : '') + '</div>' +
        '<div class="inline"><label class="tri-style-field">couleurs <input type="color" id="mem-back-c1" value="' + esc(m.back.c1) + '"> <input type="color" id="mem-back-c2" value="' + esc(m.back.c2) + '"></label>' +
        '<label class="tri-style-field">symbole <input type="text" id="mem-back-mark" maxlength="3" value="' + esc(m.back.mark) + '" style="width:3.5rem"></label></div>' +
        '<span class="hint">Sans image, le dos est un dégradé avec un symbole central.</span></div></div></div>' +
      '</div></div></section>' +
      '<section class="panel mem-workspace">' +
      '<div class="mem-importzone"><div class="inline"><h3 style="margin:0">Éléments importés</h3>' +
      '<button type="button" class="btn primary" id="mem-import-images">🖼 Importer des images (par lot)</button>' +
      '<button type="button" class="btn" id="mem-add-text">＋ Texte</button>' +
      '<button type="button" class="btn" id="mem-auto-pairs" title="Crée une paire (même élément des deux côtés) pour chaque élément non encore utilisé">⚡ Paires automatiques</button>' +
      '<input type="file" id="mem-images-input" accept="image/*" multiple hidden></div>' +
      '<div class="mem-pool" id="mem-pool">' + (poolHtml || '<p class="hint">Aucun élément : importez des images ou ajoutez un texte.</p>') + '</div></div>' +
      '<div class="mem-pairs"><div class="inline"><h3 style="margin:0">Paires (' + nb + '/' + MAX_PAIRS + ')</h3>' +
      '<button type="button" class="btn primary" id="mem-add-pair"' + (nb >= MAX_PAIRS ? ' disabled' : '') + '>＋ Ajouter une paire</button></div>' +
      (pairsHtml ? '<div class="mem-pairs-grid">' + pairsHtml + '</div>' : '<p class="hint">Aucune paire : cliquez sur « ＋ Ajouter une paire ».</p>') + '</div>' +
      '</section></div>';
    const sb = teacherRoot.querySelector('#mem-scorebar');
    if (sb && App.maquette && App.maquette.renderScoreBar) App.maquette.renderScoreBar(sb, { memory: true, flat: true });
    const gs = teacherRoot.querySelector('#mem-genstyle');
    if (gs && App.maquette && App.maquette.renderGeneralStyle) App.maquette.renderGeneralStyle(gs);
    applyTabs();
  }

  function applyTabs() {
    if (!teacherRoot) return;
    teacherRoot.querySelectorAll('[data-mem-tab]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-mem-tab') === tab));
    teacherRoot.querySelectorAll('[data-mem-pane]').forEach((p) => { p.hidden = p.getAttribute('data-mem-pane') !== tab; });
    const ws = teacherRoot.querySelector('.mem-workspace');
    if (ws) ws.style.display = (tab === 'maquette') ? '' : 'none';
  }

  const persist = () => App.state.persist();
  /* Fenêtre + questions attachées à une paire (js/fx.js) : s'ouvre quand l'élève trouve la paire. */
  const pairLabel = (m, p) => 'Paire ' + (m.pairs.indexOf(p) + 1);
  function openPairFx(id) {
    const m = mdata(); if (!m || !App.fx) return;
    const p = m.pairs.find((x) => x.id === id); if (!p) return;
    App.fx.openEditor({
      title: pairLabel(m, p) + ' \u2014 fen\u00eatre et questions',
      when: 'quand la paire est trouv\u00e9e',
      hint: 'Quand l\u2019\u00e9l\u00e8ve trouve cette paire, une fen\u00eatre s\u2019ouvre : indice, image, son, vid\u00e9o ou page web, avec ou sans questions (compt\u00e9es dans le score).',
      fx: p.fx,
      onSave: (f) => {
        const m2 = mdata(); const p2 = m2 && m2.pairs.find((x) => x.id === id);
        if (!p2) return;
        if (f) p2.fx = f; else delete p2.fx;
        persist();
      }
    });
  }
  M.openQuestionsOverview = function () {
    const m = mdata(); if (!m || !App.fx) return;
    App.fx.openOverview({
      entries: m.pairs.map((p) => ({ label: pairLabel(m, p), fx: p.fx, edit: () => openPairFx(p.id) })),
      how: 'Cliquez sur le bouton \u2753 d\u2019une paire dans l\u2019onglet Maquette.'
    });
  };
  const findPair = (m, id) => m.pairs.find((p) => p.id === id);
  const parseSlot = (key) => { const x = String(key).split(':'); return { pair: x[0], side: x[1] === 'b' ? 'b' : 'a' }; };

  function bindTeacher(root) {
    root.addEventListener('click', (e) => {
      const t = e.target;
      const tabBtn = t.closest('[data-mem-tab]');
      if (tabBtn) { tab = tabBtn.getAttribute('data-mem-tab'); applyTabs(); return; }
      const m = mdata();
      if (!m) return;
      if (t.closest('#mem-title-edit')) { editTitle(m); return; }
      if (t.closest('#mem-intro-edit')) { if (App.teacher && App.teacher.openIntroDialog) App.teacher.openIntroDialog(); return; }
      if (t.closest('#mem-add-pair')) {
        if (m.pairs.length >= MAX_PAIRS) return;
        m.pairs.push({ id: App.utils.uid('mp'), a: { item: null, text: null }, b: { item: null, text: null } });
        persist(); return;
      }
      const pf = t.closest('[data-mem-pair-fx]');
      if (pf) { openPairFx(pf.getAttribute('data-mem-pair-fx')); return; }
      const pd = t.closest('[data-mem-pair-del]');
      if (pd) {
        if (!confirm('Supprimer cette paire ?')) return;
        m.pairs = m.pairs.filter((p) => p.id !== pd.getAttribute('data-mem-pair-del'));
        persist(); return;
      }
      if (t.closest('#mem-auto-pairs')) { autoPairs(m); return; }
      if (t.closest('#mem-import-images')) { const inp = root.querySelector('#mem-images-input'); if (inp) inp.click(); return; }
      if (t.closest('#mem-add-text')) {
        const v = prompt('Texte de l\u2019élément :', '');
        if (v && v.trim()) { m.items.push({ id: App.utils.uid('mi'), kind: 'text', data: v.trim() }); persist(); }
        return;
      }
      const idl = t.closest('[data-mem-item-del]');
      if (idl) {
        if (!confirm('Retirer cet élément de la liste (il sera aussi retiré des cartes qui l\u2019utilisent) ?')) return;
        const id = idl.getAttribute('data-mem-item-del');
        m.items = m.items.filter((x) => x.id !== id);
        m.pairs.forEach((p) => { ['a', 'b'].forEach((s) => { if (p[s].item === id) p[s].item = null; }); });
        persist(); return;
      }
      const sc = t.closest('[data-mem-slot-clear]');
      if (sc) { const k = parseSlot(sc.getAttribute('data-mem-slot-clear')); const p = findPair(m, k.pair); if (p) { p[k.side] = { item: null, text: null }; persist(); } return; }
      const se = t.closest('[data-mem-slot-edit]');
      if (se) { editFace(parseSlot(se.getAttribute('data-mem-slot-edit'))); return; }
      if (t.closest('#mem-back-img')) {
        if (App.teacher && typeof App.teacher.openValueEditor === 'function') {
          App.teacher.openValueEditor('image', { src: m.back.img || '', caption: '' }, 'Dos des cartes', (v) => { m.back.img = (v && v.src) || ''; persist(); });
        }
        return;
      }
      if (t.closest('#mem-back-clear')) { m.back.img = ''; persist(); return; }
    });
    root.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, input, select')) return;
      const s = e.target.closest('[data-mem-slot]');
      if (s) editFace(parseSlot(s.getAttribute('data-mem-slot')));
    });
    root.addEventListener('change', (e) => {
      const m = mdata();
      if (!m) return;
      const id = e.target.id;
      if (id === 'mem-images-input') { importImages(m, e.target); e.target.value = ''; return; }
      if (id === 'mem-showsec') { m.showSec = Math.round(num(e.target.value, 5, 0, 120)); persist(); }
      else if (id === 'mem-ratio') { m.ratio = e.target.value; persist(); }
      else if (id === 'mem-back-c1') { m.back.c1 = e.target.value; persist(); }
      else if (id === 'mem-back-c2') { m.back.c2 = e.target.value; persist(); }
      else if (id === 'mem-back-mark') { m.back.mark = String(e.target.value || '').slice(0, 3); persist(); }
      else if (id === 'mem-good') { m.score.good = num(e.target.value, 1, 0, 100); persist(); }
      else if (id === 'mem-penalty') { m.score.penalty = num(e.target.value, 0, 0, 100); persist(); }
    });
    /* Glisser-déposer d'un élément importé vers une carte d'une paire. */
    root.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button, input, select')) return;
      const el = e.target.closest('.mem-pool-item');
      if (!el) return;
      drag = { id: el.getAttribute('data-mem-item'), el, started: false, x0: e.clientX, y0: e.clientY };
      e.preventDefault();
    });
  }

  function editTitle(m) {
    const input = prompt('Titre de l\u2019exercice :', m.title || '');
    if (input === null) return;
    m.title = input.trim() || m.title;
    const sub = prompt('Consigne (ce que verra l\u2019élève) :', App.utils.stripHtml ? App.utils.stripHtml(m.subtitle || '') : (m.subtitle || ''));
    if (sub !== null) m.subtitle = App.utils.sanitizeRich(sub);
    persist();
  }

  function autoPairs(m) {
    const used = {};
    m.pairs.forEach((p) => { if (p.a.item) used[p.a.item] = true; if (p.b.item) used[p.b.item] = true; });
    let n = 0;
    m.items.forEach((it) => {
      if (used[it.id] || m.pairs.length >= MAX_PAIRS) return;
      m.pairs.push({ id: App.utils.uid('mp'), a: { item: it.id, text: null }, b: { item: it.id, text: null } });
      n++;
    });
    if (!n) { alert(m.pairs.length >= MAX_PAIRS ? 'Nombre maximum de paires atteint (' + MAX_PAIRS + ').' : 'Tous les éléments sont déjà utilisés.'); return; }
    persist();
  }

  function importImages(m, input) {
    const files = Array.from((input && input.files) || []);
    if (!files.length) return;
    let pending = files.length, done = 0;
    const push = (src) => {
      const cur = mdata();
      if (cur && src) { cur.items.push({ id: App.utils.uid('mi'), kind: 'image', data: { src, caption: '' } }); done++; }
      if (--pending === 0) { persist(); if (done) alert(done + ' image(s) importée(s). Glissez-les dans les paires, ou utilisez « Paires automatiques ».'); }
    };
    files.forEach((f) => {
      const fb = () => { const fr = new FileReader(); fr.onload = () => push(String(fr.result || '')); fr.onerror = () => push(''); fr.readAsDataURL(f); };
      if (App.media && App.media.available && typeof App.media.putFile === 'function') App.media.putFile(f).then((ref) => push(ref)).catch(fb);
      else fb();
    });
  }

  /* Fenêtre « texte sur la carte » (double-clic sur une carte de paire). */
  function editFace(k) {
    const m = mdata();
    const p = m && findPair(m, k.pair);
    if (!p) return;
    const face = p[k.side];
    const tx = face.text || {};
    App.modal.open({
      title: 'Carte ' + (m.pairs.indexOf(p) + 1) + (k.side === 'a' ? ' (gauche)' : ' (droite)'),
      html:
        '<fieldset class="module-fieldset"><legend>Texte sur la carte (au centre, même par-dessus une image)</legend>' +
        '<textarea id="mem-ftext" rows="3" placeholder="Texte affiché sur la carte (facultatif)">' + esc(tx.text || '') + '</textarea>' +
        '<div class="tri-style-grid">' +
        '<label class="tri-style-field">police <select id="mem-ffont">' + FONTS.map((f) => '<option value="' + esc(f[0]) + '"' + ((tx.font || '') === f[0] ? ' selected' : '') + '>' + esc(f[1]) + '</option>').join('') + '</select></label>' +
        '<label class="tri-style-field">taille (px) <input type="number" min="8" max="200" id="mem-fsize" value="' + esc(String(tx.size || 24)) + '"></label>' +
        '<label class="tri-style-field">couleur <input type="color" id="mem-fcolor" value="' + esc(tx.color || '#ffffff') + '"></label>' +
        '<label class="tri-style-check"><input type="checkbox" id="mem-fbold"' + (tx.bold ? ' checked' : '') + '> Gras</label>' +
        '<label class="tri-style-check"><input type="checkbox" id="mem-fital"' + (tx.italic ? ' checked' : '') + '> Italique</label>' +
        '</div></fieldset>' +
        '<div class="form-actions" style="justify-content:flex-end"><button type="button" class="btn primary" id="mem-fsave">Appliquer</button></div>'
    });
    const q = (s) => App.modal.root.querySelector(s);
    q('#mem-fsave').addEventListener('click', () => {
      const txt = String(q('#mem-ftext').value || '').replace(/\s+$/, '');
      face.text = txt.trim() ? cleanText({ text: txt, size: Number(q('#mem-fsize').value), color: q('#mem-fcolor').value,
        font: q('#mem-ffont').value, bold: q('#mem-fbold').checked, italic: q('#mem-fital').checked }) : null;
      App.modal.close();
      persist();
    });
  }

  /* Glisser-déposer (pointeur) : élément importé → carte d'une paire. */
  function slotFromPoint(x, y) {
    const stack = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
    for (let i = 0; i < stack.length; i++) { const s = stack[i].closest && stack[i].closest('[data-mem-slot]'); if (s) return s; }
    return null;
  }
  function setHover(el) {
    if (dropSlot === el) return;
    document.querySelectorAll('.mem-drop-hover').forEach((n) => n.classList.remove('mem-drop-hover'));
    dropSlot = el;
    if (el) el.classList.add('mem-drop-hover');
  }
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.started) {
      if (Math.abs(e.clientX - drag.x0) < 6 && Math.abs(e.clientY - drag.y0) < 6) return;
      const r = drag.el.getBoundingClientRect();
      const g = drag.el.cloneNode(true);
      g.classList.add('mem-ghost');
      g.style.width = r.width + 'px'; g.style.height = r.height + 'px';
      document.body.appendChild(g);
      drag.ghost = g; drag.dx = r.width / 2; drag.dy = r.height / 2; drag.started = true;
      drag.el.classList.add('mem-dragging');
    }
    drag.ghost.style.transform = 'translate(' + (e.clientX - drag.dx) + 'px,' + (e.clientY - drag.dy) + 'px)';
    setHover(slotFromPoint(e.clientX, e.clientY));
  });
  function endDrag(apply) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.ghost && d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
    if (d.el) d.el.classList.remove('mem-dragging');
    const target = dropSlot;
    setHover(null);
    if (apply && d.started && target) {
      const m = mdata();
      const k = parseSlot(target.getAttribute('data-mem-slot'));
      const p = m && findPair(m, k.pair);
      if (p) { p[k.side].item = d.id; persist(); }
    }
  }
  window.addEventListener('pointerup', () => endDrag(true));
  window.addEventListener('pointercancel', () => endDrag(false));

  /* ======================================================
     ESPACE ÉLÈVE
     ====================================================== */
  let studentRoot = null;
  const sessions = {};
  let lastIndex = -1;

  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; };
  const sigOf = (m) => JSON.stringify([m.pairs, m.showSec, m.ratio, m.back, m.score, m.items.length]);

  function newSession(m) {
    if (App.fx && App.student && App.student.clearStepAnswers) App.student.clearStepAnswers(App.fx.stepKeys(m.pairs.map((p) => p.fx)));
    const cards = [];
    m.pairs.forEach((p) => {
      if (filled(p.a) && filled(p.b)) {
        cards.push({ id: p.id + ':a', pair: p.id, face: p.a });
        cards.push({ id: p.id + ':b', pair: p.id, face: p.b });
      }
    });
    const order = shuffle(cards);
    const byId = {}; order.forEach((c) => { byId[c.id] = c; });
    return { sig: sigOf(m), cards: order, byId, total: order.length / 2, phase: m.showSec > 0 ? 'show' : 'play',
      showLeft: m.showSec, flipped: [], matched: {}, found: 0, errors: 0, start: 0, end: 0, lock: false,
      started: false, timer: 0, rendered: false };
  }
  function sess(m) {
    const idx = App.state.tableIndex();
    let s = sessions[idx];
    if (!s || s.sig !== sigOf(m)) { if (s) clearInterval(s.timer); s = sessions[idx] = newSession(m); }
    return s;
  }

  M.mountStudent = function (container) {
    studentRoot = document.createElement('div');
    studentRoot.id = 'memory-student';
    studentRoot.className = 'memory-view memory-view-student';
    studentRoot.hidden = true;
    container.appendChild(studentRoot);
    studentRoot.addEventListener('click', (e) => {
      if (e.target.closest('#mem-reset')) { M.reset(); return; }
      const c = e.target.closest('[data-mem-card]');
      if (c) onCard(c.getAttribute('data-mem-card'));
    });
    if (typeof ResizeObserver === 'function') {
      let lastW = 0;
      new ResizeObserver(() => {
        const w = studentRoot.offsetWidth;
        const wasHidden = lastW === 0;
        lastW = w;
        if (!w || !isMem()) return;
        if (wasHidden) M.reset(); else fitGrid();
      }).observe(studentRoot);
    }
    window.addEventListener('resize', () => { try { if (isMem() && studentRoot.offsetWidth) fitGrid(); } catch (err) { /* vue masquée */ } });
    return studentRoot;
  };

  M.reset = function () {
    const m = mdata();
    if (!m) return;
    const idx = App.state.tableIndex();
    if (sessions[idx]) clearInterval(sessions[idx].timer);
    delete sessions[idx];
    if (App.student && App.student.clearTableResult) App.student.clearTableResult(idx);
    if (App.student && App.student.dismissEndScreen) App.student.dismissEndScreen();
    renderStudent();
    if (App.student && App.student.syncNavButtons) App.student.syncNavButtons();
  };

  function renderStudent() {
    if (!studentRoot || !isMem()) return;
    const m = mdata();
    if (!m) return;
    const s = sess(m);
    studentRoot.style.setProperty('--mem-ar', String(ratioNum(m.ratio)));
    studentRoot.innerHTML =
      '<div class="student mem-student-view"><div class="student-toolbar"><div class="instructions">' +
      (m.title ? '<strong class="tri-student-title">' + esc(m.title) + '</strong> ' : '') +
      (m.subtitle ? App.utils.resolveMediaInHtml(m.subtitle) : '') + '</div>' +
      '<div class="tools"><button type="button" class="btn" id="mem-reset">Recommencer</button></div></div>' +
      '<div class="mem-status" id="mem-status"></div>' +
      '<div class="mem-board" id="mem-board">' +
      (s.cards.length ? s.cards.map((c) =>
        '<button type="button" class="mem-card' + (s.phase === 'show' || s.matched[c.pair] || s.flipped.indexOf(c.id) !== -1 ? ' is-up' : '') + (s.matched[c.pair] ? ' is-matched' : '') +
        '" data-mem-card="' + esc(c.id) + '" aria-label="Carte"><span class="mem-card-inner">' +
        '<span class="mem-card-face mem-card-front">' + faceHtml(m, c.face) + '</span>' +
        '<span class="mem-card-face mem-card-back">' + backHtml(m) + '</span></span></button>').join('')
        : '<p class="empty-state">Aucune paire complète pour le moment. Passez dans l\u2019espace prof pour préparer le memory.</p>') +
      '</div></div>';
    fitGrid();
    updateStatus();
    startIfNeeded(m, s);
  }

  function fitGrid() {
    if (!studentRoot) return;
    const board = studentRoot.querySelector('#mem-board');
    if (!board) return;
    const m = mdata();
    const n = board.querySelectorAll('.mem-card').length;
    if (!m || !n) return;
    const top = board.getBoundingClientRect().top;
    const availH = Math.max(260, (window.innerHeight || 800) - top - 16);
    board.style.height = availH + 'px';
    const W = board.clientWidth, H = availH, gap = 12, ar = ratioNum(m.ratio);
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const cw = Math.min(340, Math.floor((W - gap * (cols - 1)) / cols));
      if (cw < 60) break;
      const ch = cw / ar, rows = Math.ceil(n / cols);
      if (rows * ch + gap * (rows - 1) <= H && (!best || cw > best.cw)) best = { cols, cw, ch };
    }
    if (!best) { const cols = Math.max(1, Math.floor((W + gap) / (80 + gap))); const cw = Math.max(80, Math.floor((W - gap * (cols - 1)) / cols)); best = { cols, cw, ch: cw / ar }; }
    board.style.setProperty('--mem-scale', String(Math.max(0.3, best.cw / 200)));
    board.style.setProperty('--mem-cw', best.cw + 'px');
    board.style.setProperty('--mem-ch', Math.round(best.ch) + 'px');
    board.style.gridTemplateColumns = 'repeat(' + best.cols + ', ' + best.cw + 'px)';
  }

  const cardEl = (id) => studentRoot && studentRoot.querySelector('[data-mem-card="' + String(id).replace(/"/g, '\\"') + '"]');
  const setUp = (id, up) => { const el = cardEl(id); if (el) el.classList.toggle('is-up', !!up); };
  const elapsedSec = (s) => s.start ? Math.round(((s.end || Date.now()) - s.start) / 1000) : 0;

  function updateStatus() {
    const st = studentRoot && studentRoot.querySelector('#mem-status');
    const m = mdata();
    if (!st || !m) return;
    const s = sess(m);
    if (!s.cards.length) { st.textContent = ''; return; }
    if (s.phase === 'show') st.innerHTML = '👀 Mémorisez les cartes… <strong>' + Math.max(0, Math.ceil(s.showLeft)) + ' s</strong>';
    else st.innerHTML = 'Paires trouvées : <strong>' + s.found + ' / ' + s.total + '</strong> · Erreurs : <strong>' + s.errors + '</strong>' +
      (s.start ? ' · ⏱ <strong>' + elapsedSec(s) + ' s</strong>' : '');
  }

  function startIfNeeded(m, s) {
    if (s.started || !studentRoot.offsetWidth || !s.cards.length) return;
    s.started = true;
    if (s.phase === 'show') {
      const t0 = Date.now();
      s.timer = setInterval(() => {
        s.showLeft = m.showSec - (Date.now() - t0) / 1000;
        if (s.showLeft <= 0) {
          clearInterval(s.timer);
          s.phase = 'play';
          s.cards.forEach((c) => setUp(c.id, false));
          startClock(s);
        }
        updateStatus();
      }, 250);
    } else startClock(s);
  }
  function startClock(s) {
    clearInterval(s.timer);
    s.timer = setInterval(() => { if (s.phase !== 'play') { clearInterval(s.timer); return; } updateStatus(); }, 500);
  }

  function onCard(id) {
    const m = mdata();
    if (!m) return;
    const s = sess(m);
    if (s.phase !== 'play' || s.lock) return;
    const c = s.byId[id];
    if (!c || s.matched[c.pair] || s.flipped.indexOf(id) !== -1) return;
    if (!s.start) s.start = Date.now();
    s.flipped.push(id);
    setUp(id, true);
    if (s.flipped.length === 2) {
      const a = s.byId[s.flipped[0]], b = s.byId[s.flipped[1]];
      if (a.pair === b.pair) {
        s.matched[a.pair] = true; s.found++;
        s.flipped.forEach((x) => { const el = cardEl(x); if (el) el.classList.add('is-matched'); });
        const pr = m.pairs.find((x) => x.id === a.pair);
        if (pr && pr.fx && App.fx) App.fx.fire(pr.fx, cardEl(a.id));
        s.flipped = [];
        if (s.found >= s.total) finish(m, s);
      } else {
        s.errors++; s.lock = true;
        const pair = s.flipped.slice();
        setTimeout(() => { pair.forEach((x) => setUp(x, false)); s.flipped = []; s.lock = false; }, 900);
      }
    }
    updateStatus();
  }

  /* Résultat du tableau (le bonus de temps et le chrono sont gérés par l'application,
     comme pour les autres activités : student.js ajoute le bonus au score). */
  M.currentResults = function () {
    const m = mdata();
    if (!m) return { answers: [], total: 0, max: 0 };
    const s = sess(m);
    const good = m.score.good, pen = m.score.penalty;
    let fxTotal = 0, fxMax = 0;
    const raw0 = s.found * good - s.errors * pen;
    const answers = [];
    m.pairs.forEach((p, i) => {
      if (!(filled(p.a) && filled(p.b))) return;
      const ok = !!s.matched[p.id];
      answers.push({ label: 'Paire ' + (i + 1), given: ok ? 'trouvée' : 'non trouvée', expected: '', ok: ok, scored: true, pts: ok ? good : 0 });
    });
    if (App.fx) {
      const fr = App.fx.score(m.pairs.filter((p) => filled(p.a) && filled(p.b)).map((p) => ({ label: 'paire ' + (m.pairs.indexOf(p) + 1), fx: p.fx, done: !!s.matched[p.id] })));
      fr.answers.forEach((a) => answers.push({ label: a.label, given: a.given, expected: a.expected, ok: a.ok, scored: a.scored, pts: a.ptsNum }));
      fxTotal = fr.total; fxMax = fr.max;
    }
    if (s.errors) answers.push({ label: 'Erreurs', given: s.errors + ' erreur' + (s.errors > 1 ? 's' : ''), expected: '', ok: false, scored: pen > 0, pts: -(s.errors * pen) });
    return { answers: answers, found: s.found, pairs: s.total, errors: s.errors, elapsedSec: elapsedSec(s),
      total: Math.max(0, Math.round((raw0 + fxTotal) * 2) / 2), max: Math.round((s.total * good + fxMax) * 2) / 2 };
  };
  M.isFinished = function () { const m = mdata(); return !!(m && sess(m).phase === 'done'); };

  function finish(m, s) {
    s.phase = 'done'; s.end = Date.now();
    clearInterval(s.timer);
    updateStatus();
    /* L'application fige le chrono, calcule le bonus de temps, affiche l'écran de fin
       et débloque « Tableau suivant » (même protocole que le tri, le quizz, le puzzle). */
    setTimeout(() => { if (App.student && App.student.tableCompleted) App.student.tableCompleted(); }, 650);
  }

  /* ======================================================
     VUES, INIT
     ====================================================== */
  function syncViews() {
    const on = isMem();
    ['view-teacher', 'view-student'].forEach((vid) => {
      const v = document.getElementById(vid);
      if (v) v.classList.toggle('memory-active', on);
    });
    if (teacherRoot) { teacherRoot.hidden = !on; if (on) renderTeacher(); }
    if (studentRoot) {
      studentRoot.hidden = !on;
      if (on) {
        const idx = App.state.tableIndex();
        if (idx !== lastIndex) { lastIndex = idx; const s0 = sessions[idx]; if (s0) { clearInterval(s0.timer); delete sessions[idx]; } }
        renderStudent();
      } else lastIndex = -1;
    }
  }
  M.syncViews = syncViews;

  M.init = function () {
    App.state.onChange(syncViews);
    /* Le type « memory » est reconnu par toute l'application même si js/state.js n'a pas
       (encore) reçu toutes ses modifications : tableType (score, résultats, « Tableau
       suivant », libellés), libellé et titre des tableaux Memory. */
    const St = App.state;
    if (!St.__memWrap) {
      const isM = (self, i) => { const t = self.tables()[i]; return !!(t && t.type === 'memory'); };
      const tt = St.tableType;
      St.tableType = function (i) { return isM(this, i) ? 'memory' : tt.apply(this, arguments); };
      if (St.tableLabel) {
        const tl = St.tableLabel;
        St.tableLabel = function (i) {
          const lab = tl.apply(this, arguments);
          return isM(this, i) ? String(lab).replace(/^ASSOCIATIONS/, 'MEMORY') : lab;
        };
      }
      if (St.tableTitle) {
        const ttl = St.tableTitle;
        St.tableTitle = function (i) {
          if (isM(this, i)) {
            const mt = this.tables()[i].memory;
            const s = mt && mt.title ? String(mt.title).trim() : '';
            if (s) return s;
          }
          return ttl.apply(this, arguments);
        };
      }
      if (St.activeTitle) {
        const at = St.activeTitle;
        St.activeTitle = function () {
          if (this.docType() === 'memory') { const mt = mdata(); return (mt && mt.title) || ''; }
          return at.apply(this, arguments);
        };
      }
      St.__memWrap = true;
    }
    syncViews();
  };

  M.boot = function () {
    try {
      M.mountTeacher(document.getElementById('view-teacher'));
      M.mountStudent(document.getElementById('view-student'));
      M.init();
    } catch (e) { console.error('[memory.boot]', e); }
  };
  M.__test = { normalize, mdata, newSession };
})();
