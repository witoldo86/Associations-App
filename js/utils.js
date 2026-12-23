(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.utils = 142;
  const App = (window.App = window.App || {});
  const utils = (App.utils = {});

  utils.uid = function (prefix) {
    return (prefix || 'id') + '_' +
      Math.random().toString(36).slice(2, 9) +
      Date.now().toString(36).slice(-4);
  };

  utils.shuffle = function (arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  /* « Auto » intelligent pour la grille d'un bac (réserves) : estime la
     lisibilité des éléments déjà saisis (longueur des textes) et propose
     un nombre de colonnes (1 à 4). Utilisé par la vue élève (choix
     « Auto ») et par l'aperçu de la fenêtre module.
     - textes courts (dates, mots) → 4 par ligne ;
     - moyennes → 3, puis 2 ; textes longs → 1 par ligne ;
     - images / médias → côte à côte (2 par ligne) ;
     - jamais plus de colonnes que d'éléments. */
  utils.autoPoolCols = function (mod, rows) {
    const kind = (mod && mod.kind) || 'text';
    const vals = [];
    (rows || []).forEach((r) => {
      const v = r && r.cells ? r.cells[mod.id] : null;
      if (v != null) vals.push(v);
    });
    const n = vals.length;
    if (kind === 'image' || kind === 'audio' || kind === 'video') {
      return Math.max(1, Math.min(2, n || 2));
    }
    const type = (App.schema && App.schema.Types) ? App.schema.Types[kind] : null;
    const lens = [];
    vals.forEach((v) => {
      if (!type || (type.validate && !type.validate(v))) return;
      const s = String((type.summary && type.summary(v)) || '').trim();
      if (s) lens.push(s.length);
    });
    if (!lens.length) return 1;
    let maxLen = 0; let sum = 0;
    lens.forEach((L) => { if (L > maxLen) maxLen = L; sum += L; });
    const avg = sum / lens.length;
    /* Le pire élément pilote la lisibilité, tempéré par la moyenne. */
    const ref = 0.75 * maxLen + 0.25 * avg;
    const cols = ref <= 10 ? 4 : ref <= 20 ? 3 : ref <= 40 ? 2 : 1;
    return Math.max(1, Math.min(cols, lens.length));
  };

  utils.escapeHtml = function (str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  utils.svgPlaceholder = function (label, color) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">' +
      '<rect width="100%" height="100%" fill="' + color + '"/>' +
      '<text x="50%" y="50%" font-family="sans-serif" font-size="72" fill="#fff" ' +
      'text-anchor="middle" dominant-baseline="middle">' + utils.escapeHtml(label) + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };

  /* =========================================================
     SANITIZEUR HTML — formatage simple uniquement
     - parse dans un <template> (document inerte : aucun onerror/onload ne se déclenche)
     - les enfants sont nettoyés AVANT de déplier une balise interdite
     - script/style/iframe… sont supprimés avec leur contenu
     ========================================================= */
  const ALLOWED_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'SPAN', 'P', 'DIV', 'IMG']);
  const SAFE_SRC_RE = /^(https?:\/\/|data:image\/|media:|ressources\/)/i;
  const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH']);
  const ALLOWED_STYLES = ['color', 'background-color', 'font-weight', 'font-style',
    'text-decoration', 'font-family', 'font-size', 'line-height', 'text-align'];
  /* v143 : mise en page d'une IMAGE dans un texte enrichi (alignement et
     taille). Valeurs strictement contrôlées. */
  const IMG_LEN = /^(auto|0|-?[\d.]+(px|rem|em|%))$/;
  const IMG_STYLES = {
    'float': /^(left|right|none)$/,
    'display': /^(block|inline|inline-block)$/,
    'margin-left': IMG_LEN, 'margin-right': IMG_LEN,
    'margin-top': IMG_LEN, 'margin-bottom': IMG_LEN,
    'width': /^[\d.]+(px|%|rem|em)$/,
    'max-width': /^[\d.]+(px|%|rem|em)$/,
    'height': /^auto$/
  };

  function cleanNode(node) {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === 3) return;                       // texte
      if (child.nodeType !== 1) { child.remove(); return; }   // commentaires, etc.
      if (DROP_TAGS.has(child.tagName.toUpperCase())) { child.remove(); return; }

      cleanNode(child);                                       // d'abord les enfants

      /* <font color=… face=…> (forme produite par certains navigateurs
         pour la couleur de texte) : convertie en <span style=…> au lieu
         d'être dépliée — sinon la couleur choisie était perdue à
         l'enregistrement et le texte revenait au noir. */
      if (child.tagName === 'FONT') {
        cleanNode(child);
        const span = document.createElement('span');
        const color = child.getAttribute('color') || '';
        const face = child.getAttribute('face') || '';
        if (color) span.style.color = color;      // validé par le parseur CSS
        if (face) span.style.fontFamily = face;
        [...child.childNodes].forEach((n) => span.appendChild(n));
        child.replaceWith(span);
        return;
      }
      if (child.tagName === 'IMG') {
        const alt = child.getAttribute('alt') || '';
        const src = String(child.getAttribute('src') || '').trim();
        const imgStyles = [];
        ALLOWED_STYLES.forEach((prop) => {
          const val = child.style.getPropertyValue(prop);
          if (val && val.indexOf('url(') === -1 &&
              val.toLowerCase().indexOf('javascript:') === -1) imgStyles.push(prop + ': ' + val);
        });
        Object.keys(IMG_STYLES).forEach((prop) => {
          const val = String(child.style.getPropertyValue(prop) || '').trim();
          if (val && IMG_STYLES[prop].test(val)) imgStyles.push(prop + ': ' + val);
        });
        [...child.attributes].forEach((a) => child.removeAttribute(a.name));
        if (SAFE_SRC_RE.test(src)) child.setAttribute('src', src);
        child.setAttribute('alt', alt);
        if (imgStyles.length) child.setAttribute('style', imgStyles.join('; '));
        return;
      }
      if (!ALLOWED_TAGS.has(child.tagName)) {
        child.replaceWith(...child.childNodes);               // puis on déplie
        return;
      }
      const kept = [];
      ALLOWED_STYLES.forEach((prop) => {
        const val = child.style.getPropertyValue(prop);
        if (val && val.indexOf('url(') === -1 &&
            val.toLowerCase().indexOf('javascript:') === -1) kept.push(prop + ': ' + val);
      });
      [...child.attributes].forEach((a) => child.removeAttribute(a.name));
      if (kept.length) child.setAttribute('style', kept.join('; '));
    });
  }

  utils.sanitizeRich = function (html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html == null ? '' : html);
    cleanNode(tpl.content);
    const box = document.createElement('div');
    box.appendChild(tpl.content);
    return box.innerHTML;
  };

  /* Fichiers du magasin de médias : toute référence « media: » d'un fragment
     HTML est remplacée par une URL affichable (blob:), pour l'affichage. */
  utils.resolveMediaInHtml = function (html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html == null ? '' : html);
    if (App.media && typeof App.media.resolve === 'function') {
      tpl.content.querySelectorAll('[src^="media:"]').forEach((el) => {
        const out = App.media.resolve(el.getAttribute('src'));
        if (out) el.setAttribute('src', out);
      });
    }
    const box = document.createElement('div');
    box.appendChild(tpl.content);
    return box.innerHTML;
  };

  /* Sens inverse, pour l'enregistrement : les images insérées par l'éditeur
     portent une URL « blob: » affichable ; on la reconvertit en référence
     légère « media: » quand le magasin la connaît. */
  utils.htmlWithMediaRefs = function (html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html == null ? '' : html);
    if (App.media && typeof App.media.reverse === 'function') {
      tpl.content.querySelectorAll('img[src^="blob:"]').forEach((img) => {
        const ref = App.media.reverse(img.getAttribute('src'));
        if (ref) img.setAttribute('src', ref);
      });
    }
    const box = document.createElement('div');
    box.appendChild(tpl.content);
    return box.innerHTML;
  };

  const RE_ENTITY = /&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g;
  const ENTITIES = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  /** Texte brut d'un fragment HTML (aperçus, résumés) : les balises sont
      retirées et les entités HTML décodées (&nbsp; ne s'affiche plus
      littéralement dans les aperçus et tableaux de scores). */
  utils.stripHtml = function (html) {
    return String(html || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(RE_ENTITY, (m, code) => {
        if (Object.prototype.hasOwnProperty.call(ENTITIES, code)) return ENTITIES[code];
        if (code.charAt(0) === '#') {
          const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
          return (Number.isFinite(n) && n >= 0 && n <= 0x10ffff) ? String.fromCodePoint(n) : m;
        }
        return m;
      })
      .replace(/[\s\u00a0]+/g, ' ')
      .trim();
  };

  /* v140 — barre affichée sous une page web intégrée (iframe) : bouton
     « Ouvrir dans un nouvel onglet » + aide. Certains sites refusent
     d'être affichés dans un cadre (protection choisie par le site visité,
     en-tête X-Frame-Options) : le navigateur montre alors une page
     d'erreur à la place — le bouton permet d'ouvrir le site en pleine
     page, ce qui fonctionne toujours. Partagée par les trois endroits où
     une page web est intégrée : modale de lecture d'un module, étape
     « Page web » d'une transition, modale générique des types. */
  utils.webFrameBar = function (src) {
    return '<div class="web-frame-bar">' +
      '<a class="btn small web-frame-open" href="' + utils.escapeHtml(src) +
      '" target="_blank" rel="noopener">\ud83c\udf0d Ouvrir dans un nouvel onglet</a>' +
      '<span class="web-frame-hint">Si le site affiche une erreur au lieu de la page ' +
      '(il refuse d\u2019être intégré dans un cadre), utilisez ce bouton pour l\u2019ouvrir en pleine page.</span>' +
      '</div>';
  };

  /** Couleur de texte lisible sur un fond donné (bandeaux colorés) :
     encre foncée sur les fonds clairs, blanc sur les fonds foncés. */
  utils.contrastText = function (hex) {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return '#1f2937';
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? '#1f2937' : '#ffffff';
  };

  /** Téléchargement d'un fichier généré (l'URL n'est révoquée qu'après le clic). */
  utils.download = function (filename, content, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime || 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /** Lecture sûre de localStorage (mode privé, quota…). */
  utils.safeStorage = {
    get(k)    { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    remove(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  /* =========================================================
     QUESTIONS DANS LES FENÊTRES DE VISUALISATION
     Helpers partagés prof / élève : normalisation des questions
     définies par le prof, comparaison souple des réponses, points.
     ========================================================= */
  /* Liste normalisée des questions d'un module ([] si aucune). */
  utils.qNormalize = function (m) {
    const arr = (m && Array.isArray(m.questions)) ? m.questions : [];
    return arr.map((q) => ({
      html: String((q && q.html) || ''),
      type: (q && q.type === 'choice') ? 'choice' : 'simple',
      expected: (q && q.expected != null) ? String(q.expected) : '',
      options: ((q && Array.isArray(q.options)) ? q.options : []).map((o) => ({
        text: (o && o.text != null) ? String(o.text) : '',
        correct: !!(o && o.correct)
      })),
      points: Math.max(0, Number(q && q.points) || 1)
    })).filter((q) => utils.stripHtml(q.html).trim().length);
  };
  /* Comparaison souple : minuscules, sans accents ni apostrophes typographiques,
     espaces réduits — « École » et "ecole " sont identiques. */
  utils.qNormText = function (s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[\u2019\u2018]/g, "'")
      .replace(/\s+/g, ' ').trim();
  };
  /* Correction d'une réponse : { correct, points }. Choix multiple : c'est le
     prof qui a coché les bonnes propositions — l'élève doit les retrouver
     TOUTES (et seulement elles). Réponse simple : comparaison souple avec la
     réponse attendue (vide = toute réponse compte, question ouverte). */
  utils.qCheck = function (q, resp) {
    const pts = Math.max(0, Number(q && q.points) || 1);
    if (!q) return { correct: false, points: 0 };
    if (q.type === 'choice') {
      const rights = (q.options || []).filter((o) => o.correct).map((o) => utils.qNormText(o.text));
      const picks = (Array.isArray(resp) ? resp : []).map((t) => utils.qNormText(t));
      const ok = rights.length > 0 && picks.length === rights.length &&
        rights.every((r) => picks.indexOf(r) !== -1);
      return { correct: ok, points: ok ? pts : 0 };
    }
    const exp = utils.qNormText(q.expected);
    const got = utils.qNormText(Array.isArray(resp) ? (resp[0] || '') : resp);
    const ok = got.length > 0 && (!exp || got === exp);
    return { correct: ok, points: ok ? pts : 0 };
  };
  /* Points maximum d'une question (barème choisi par le prof). */
  utils.qMaxPoints = function (q) { return Math.max(0, Number(q && q.points) || 1); };
})();
