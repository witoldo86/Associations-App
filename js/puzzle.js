/* js/puzzle.js — ACTIVITÉ PUZZLE (quatrième type d'exercice, aux côtés des
   associations, du tri et du quizz). Le type d'un tableau est fixé à sa
   création : un tableau « puzzle » porte SA découpe dans le même tableau,
   et l'enchaînement peut mélanger tous les types.

   Principe (validé par le prof) :
   - le prof charge une image, choisit la découpe (carrés ou imitation
     pièces de puzzle à languettes), le nombre de pièces (grille de 2×2
     à 6×6), un temps facultatif (minutes), les points par pièce bien
     placée, le bonus si tout est assemblé à temps, et l'autorisation
     de revoir le modèle pendant la partie ;
   - l'élève voit d'abord le MODÈLE ENTIER dans une fenêtre ; la partie
     (et le chrono) démarrent à la fermeture de cette fenêtre ;
   - l'espace de travail a deux zones : les pièces mélangées (avec une
     orientation aléatoire) et l'espace d'assemblage (avec le modèle en
     filigrane) ; glisser-déposer pour déplacer, molette ou flèches ← →
     pour faire tourner par pas de 45° ;
   - une pièce est VERROUILLÉE en place quand elle est déposée à sa
     place avec la bonne orientation (aimantation avec tolérance) ;
   - tout est assemblé avant la fin du chrono → points des pièces +
     bonus ; chrono écoulé → points partiels (pièces bien placées).
   Le score s'intègre au cumul de l'enchaînement comme les autres
   exercices (écran de fin + fichier de résultats).

   Rendu : chaque pièce est un CANVAS (indispensable pour les languettes
   du style « puzzle ») ; la rotation par pas de 45° en découle via un
   simple transform CSS. Les coordonnées du jeu vivent dans un repère
   VIRTUEL fixe (indépendant de la taille réelle à l'écran) : la logique
   de placement est ainsi testable sans mise en page réelle, et la mise
   à l'échelle se fait d'un bloc (transform: scale) sur le conteneur.

   Découpe « puzzle » : les languettes (creux/bosses alternés) sont
   calculées de façon DÉTERMINISTE à partir de la grille (même image +
   même grille = même découpe) : le prof retrouve exactement ce qu'il a
   testé, et les pièces voisines s'emboîtent toujours. */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.puzzle = 138;
  const App = window.App;
  const esc = App.utils.escapeHtml;

  const P = (App.puzzle = {});

  let teacherRoot = null;
  let studentRoot = null;
  let navPulse = false;

  /* Sessions de jeu (état vivant, NON persisté) : index de tableau ->
     { geometry, pieces[], started, finished, completed, remainMs… }.
     Comme les réponses du quizz : stockées côté module pour survivre aux
     re-rendus et aux allers-retours entre tableaux (S.reset tourne à
     chaque changement de tableau : ne JAMAIS y remettre ces sessions). */
  const sessions = {};
  let selected = null;            // index de la pièce saisie/sélectionnée
  let timerIv = null;

  const pdata = () => {
    const t = App.state.tables()[App.state.tableIndex()];
    if (!t || t.type !== 'puzzle') return App.schema.defaultPuzzle();
    if (!t.puzzle || typeof t.puzzle !== 'object') t.puzzle = App.schema.defaultPuzzle();
    /* Opacité du modèle en filigrane (v135) : 0 à 100 %, 22 par défaut. */
    const mo = Number(t.puzzle.modelOpacity);
    if (!isFinite(mo)) t.puzzle.modelOpacity = 22;
    else t.puzzle.modelOpacity = Math.min(100, Math.max(0, Math.round(mo)));
    return t.puzzle;
  };
  const layout = () => {
    const p = pdata();
    if (!p.layout || typeof p.layout !== 'object') p.layout = App.schema.defaultPuzzle().layout;
    return p.layout;
  };
  const msrc = (src) => (App.media && typeof App.media.resolve === 'function') ? App.media.resolve(src) : src;

  /* Onglets du tableau de bord (v135) : un seul panneau visible. */
  let pzTab = 'puzzle';
  function applyPzTabs() {
    if (!teacherRoot) return;
    teacherRoot.querySelectorAll('[data-pz-tab]').forEach((b) =>
      b.classList.toggle('is-active', b.dataset.pzTab === pzTab));
    teacherRoot.querySelectorAll('[data-pz-pane]').forEach((p) => {
      p.hidden = p.dataset.pzPane !== pzTab;
    });
  }
  const fmtPts = (n) => String(Math.round(Number(n) * 10) / 10);
  const fmtTime = (ms) => {
    const s2 = Math.max(0, Math.ceil(ms / 1000));
    return String(Math.floor(s2 / 60)).padStart(2, '0') + ':' + String(s2 % 60).padStart(2, '0');
  };

  /* =========================================================
     GÉOMÉTRIE (repère virtuel)
     ========================================================= */
  const BOARD_MAX_W = 620;        // largeur max du modèle (unités virtuelles)
  const BOARD_MAX_H = 560;        // hauteur max du modèle
  const TRAY_W = 360;             // zone des pièces

  /* Petit générateur déterministe (découpe reproductible). */
  function prand(seed) {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  function computeGeometry(p) {
    /* Dimensions du modèle : dimensions naturelles de l'image si
       connues, sinon 4:3 par défaut (recalculées au chargement réel). */
    let iw = (p.__imgW || 0), ih = (p.__imgH || 0);
    if (!iw || !ih) { iw = 800; ih = 600; }
    const ratio = ih / iw;
    let bw = BOARD_MAX_W, bh = BOARD_MAX_W * ratio;
    if (bh > BOARD_MAX_H) { bh = BOARD_MAX_H; bw = BOARD_MAX_H / ratio; }
    const cols = Math.max(2, Math.min(6, Math.round(Number(p.cols) || 4)));
    const rows = Math.max(2, Math.min(6, Math.round(Number(p.rows) || 4)));
    const pw = bw / cols, ph = bh / rows;
    const T = 0.22 * Math.max(pw, ph) + 2;    // débord des languettes
    const bx = TRAY_W + 20, by = 20;
    const WS_W = bx + bw + 20;
    const WS_H = Math.max(505, by + bh + 20);
    return { iw, ih, cols, rows, pw, ph, T, bx, by, boardW: bw, boardH: bh, WS_W, WS_H, trayW: TRAY_W };
  }

  /* Languettes : pour chaque frontière intérieure, un signe ±1 (creux ou
     bosse), DÉTERMINISTE. eH[r][c] : frontière horizontale au-dessus de la
     ligne r (0..rows), colonne c ; +1 = bosse vers le bas (y+).
     ev[r][c] : frontière verticale à gauche de la colonne c (0..cols) ;
     +1 = bosse vers la droite (x+). Bordures extérieures : 0 (plat). */
  function computeEdges(g, cut) {
    const eh = [], ev = [];
    for (let r = 0; r <= g.rows; r++) {
      eh[r] = [];
      for (let c = 0; c < g.cols; c++) {
        eh[r][c] = (cut === 'jigsaw' && r > 0 && r < g.rows && prand(r * 131 + c * 17 + 7) < 0.5) ? -1 : 1;
        if (cut !== 'jigsaw' || r === 0 || r === g.rows) eh[r][c] = 0;
      }
    }
    for (let r = 0; r < g.rows; r++) {
      ev[r] = [];
      for (let c = 0; c <= g.cols; c++) {
        ev[r][c] = (cut === 'jigsaw' && c > 0 && c < g.cols && prand(r * 57 + c * 211 + 13) < 0.5) ? -1 : 1;
        if (cut !== 'jigsaw' || c === 0 || c === g.cols) ev[r][c] = 0;
      }
    }
    return { eh, ev };
  }

  /* Courbe d'une frontière (repère du plateau, sens canonique a→b).
     s = 0 : segment droit. sinon : languette en bezier (classique). */
  function edgeSegs(ax, ay, bx, by, s) {
    if (!s) return { line: true, ax, ay, bx, by };
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const D = len * 0.22 * s;
    const P = (f, g) => [ax + dx * f + nx * g * D, ay + dy * f + ny * g * D];
    const a1 = P(0.40, 0.07), a2 = P(0.26, 0.48), m = P(0.50, 0.48);
    const b1 = P(0.74, 0.48), b2 = P(0.60, 0.07);
    return { line: false, ax, ay, bx, by,
      segs: [[a1[0], a1[1], a2[0], a2[1], m[0], m[1]],
             [b1[0], b1[1], b2[0], b2[1], bx, by]] };
  }
  function pathEdge(ctx, cur, rev) {
    if (cur.line) { ctx.lineTo(rev ? cur.ax : cur.bx, rev ? cur.ay : cur.by); return; }
    if (!rev) {
      ctx.lineTo(cur.ax, cur.ay);
      cur.segs.forEach((sg) => ctx.bezierCurveTo(sg[0], sg[1], sg[2], sg[3], sg[4], sg[5]));
    } else {
      /* Sens inverse : bezier inversée (contrôles échangés, bouts chaînés). */
      const s1 = cur.segs[1], s0 = cur.segs[0];
      ctx.lineTo(s1[4], s1[5]);
      ctx.bezierCurveTo(s1[2], s1[3], s1[0], s1[1], s0[4], s0[5]);
      ctx.bezierCurveTo(s0[2], s0[3], s0[0], s0[1], cur.ax, cur.ay);
    }
  }
  /* Contour de la pièce (r,c) dans son repère local (0,0 = coin haut
     gauche de la pièce, sans le débord) — tracé horaire.
     Toutes les arêtes sont construites DIRECTEMENT en coordonnées locales :
     edgeSegs ne dépend que de dx/dy (relatifs), seul l'origine compte. */
  function buildPath(ctx, g, edges, r, c) {
    const pw = g.pw, ph = g.ph;
    const top = edgeSegs(0, 0, pw, 0, edges.eh[r][c]);
    const right = edgeSegs(pw, 0, pw, ph, edges.ev[r][c + 1]);
    const bottom = edgeSegs(0, ph, pw, ph, edges.eh[r + 1][c]);
    const left = edgeSegs(0, 0, 0, ph, edges.ev[r][c]);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    pathEdge(ctx, top, false);
    pathEdge(ctx, right, false);
    pathEdge(ctx, bottom, true);
    pathEdge(ctx, left, true);
    ctx.closePath();
  }

  /* Canvas 2D disponible ? (jsdom : non — on garde la structure seule, le
     dessin réel n'est utile que dans un vrai navigateur.) */
  const CANVAS_OK = (function () {
    try {
      if (/jsdom/i.test(navigator.userAgent)) return false;
      const c = document.createElement('canvas');
      return !!(c.getContext && c.getContext('2d'));
    } catch (err) { return false; }
  })();

  function drawPiece(cv, s, p) {
    const g = s.g;
    cv.width = Math.ceil((g.pw + 2 * g.T) * 2);
    cv.height = Math.ceil((g.ph + 2 * g.T) * 2);
    cv.style.width = (g.pw + 2 * g.T) + 'px';
    cv.style.height = (g.ph + 2 * g.T) + 'px';
    if (!CANVAS_OK) return;                    // jsdom sans canvas : structure seule
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, g.pw + 2 * g.T, g.ph + 2 * g.T);
    ctx.translate(g.T, g.T);
    buildPath(ctx, g, s.edges, p.r, p.c);
    ctx.save();
    ctx.clip();
    const img = s.imgEl;
    if (img && img.complete && img.naturalWidth) {
      try {
        ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight,
          -p.c * g.pw, -p.r * g.ph, g.boardW, g.boardH);
      } catch (err) {}
    }
    ctx.restore();
    buildPath(ctx, g, s.edges, p.r, p.c);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(15,23,42,.85)';
    ctx.stroke();
  }

  /* =========================================================
     SESSION DE JEU
     ========================================================= */
  function sessionSig(p) {
    return [p.img, p.cut, p.cols, p.rows, p.__imgW, p.__imgH].join('|');
  }

  function getSession() {
    const idx = App.state.tableIndex();
    const p = pdata();
    const sig = sessionSig(p);
    let s = sessions[idx];
    if (s && s.sig !== sig) { delete sessions[idx]; s = null; }  // l'atelier a changé la découpe
    if (!s) {
      const g = computeGeometry(p);
      const edges = computeEdges(g, p.cut || 'jigsaw');
      const pieces = [];
      for (let r = 0; r < g.rows; r++) {
        for (let c = 0; c < g.cols; c++) {
          /* Mélange : position aléatoire dans la zone pièces, orientation
             aléatoire par pas de 45° (8 positions). */
          /* v135 : Math.random() — les pièces sont mélangées DIFFÉREMMENT
             à chaque partie (le prand déterministe donnait le même
             rangement à chaque lancement de l'exercice). */
          pieces.push({
            r, c, locked: false,
            cx: 40 + Math.random() * (g.trayW - 80),
            cy: 40 + Math.random() * (g.WS_H - 80),
            rot: Math.floor(Math.random() * 8) % 8
          });
        }
      }
      s = sessions[idx] = {
        idx, sig, g, edges, pieces,
        started: false, introShown: false,
        finished: false, completed: false,
        timerOn: Number(p.minutes) > 0,
        remainMs: Math.max(0, Math.round(Number(p.minutes) || 0) * 60000),
        lastTick: 0, running: false
      };
      /* Image réelle : recharger pour connaître les dimensions exactes
         (et redessiner les pièces une fois chargée). */
      if (p.img) {
        const im = new Image();
        im.onload = () => {
          p.__imgW = im.naturalWidth; p.__imgH = im.naturalHeight;
          if (sessions[idx] && sessions[idx].sig === sig) {
            sessions[idx].g = computeGeometry(p);
            sessions[idx].edges = computeEdges(sessions[idx].g, p.cut || 'jigsaw');
            repositionPiecesInTray(sessions[idx]);
            redrawAll(sessions[idx]);
            if (studentRoot && !studentRoot.hidden) renderStudent();
          }
        };
        im.src = msrc(p.img);
        s.imgEl = im;
      }
    }
    return s;
  }
  function repositionPiecesInTray(s) {
    const g = s.g;
    s.pieces.forEach((p2) => {
      if (!p2.locked) {
        p2.cx = Math.min(Math.max(40, p2.cx), g.trayW - 40);
        p2.cy = Math.min(Math.max(40, p2.cy), g.WS_H - 40);
      }
    });
  }
  function redrawAll(s) {
    if (!studentRoot) return;
    s.pieces.forEach((p2, i) => {
      const cv = studentRoot.querySelector('.pz-piece[data-pi="' + i + '"]');
      if (cv) drawPiece(cv, s, p2);
    });
  }

  function startGame(s) {
    if (!s || s.started) return;
    s.started = true;
    s.lastTick = Date.now();
    s.running = true;
    if (studentRoot && !studentRoot.hidden) renderStudent();
  }

  function timeUp(s) {
    if (!s || s.finished) return;
    s.finished = true;
    s.completed = false;
    s.running = false;
    navPulse = true;
    /* Le tableau est terminé (temps écoulé) : points partiels figés. */
    if (App.student && App.student.tableCompleted) App.student.tableCompleted();
    renderStudent();
  }

  function onComplete(s) {
    s.finished = true;
    s.completed = true;
    s.running = false;
    navPulse = true;
    if (App.student && App.student.tableCompleted) App.student.tableCompleted();
    renderStudent();
  }

  /* =========================================================
     SCORE (intégration au cumul, comme les autres exercices)
     ========================================================= */
  P.currentResults = function () {
    const p = pdata();
    const s = sessions[App.state.tableIndex()];
    const pts = Math.max(0, Number(p.ptsPerPiece) || 0);
    const bonus = Math.max(0, Number(p.bonus) || 0);
    const totalPieces = s ? s.pieces.length : Math.max(2, Math.round(Number(p.cols) || 4)) * Math.max(2, Math.round(Number(p.rows) || 4));
    const placed = s ? s.pieces.filter((x) => x.locked).length : 0;
    const done = !!(s && s.completed);
    const answers = [
      {
        id: 'pieces', label: 'Pièces bien placées',
        given: placed + ' / ' + totalPieces,
        expected: totalPieces + ' / ' + totalPieces,
        pts: fmtPts(placed * pts), maxPoints: fmtPts(totalPieces * pts),
        scored: true, ok: placed === totalPieces, counted: placed > 0
      },
      {
        id: 'bonus', label: 'Bonus — puzzle assemblé à temps',
        given: done ? 'oui' : 'non', expected: 'oui',
        pts: fmtPts(done ? bonus : 0), maxPoints: fmtPts(bonus),
        scored: bonus > 0, ok: done, counted: done
      }
    ];
    const total = placed * pts + (done ? bonus : 0);
    const max = totalPieces * pts + bonus;
    return { answers, total, max, placed, totalPieces, done };
  };
  P.allPlaced = function () {
    const s = sessions[App.state.tableIndex()];
    return !!s && s.pieces.length > 0 && s.pieces.every((x) => x.locked);
  };
  P.isFinished = function () {
    const s = sessions[App.state.tableIndex()];
    return !!s && s.finished;
  };

  P.reset = function () {
    const idx = App.state.tableIndex();
    delete sessions[idx];
    selected = null;
    navPulse = false;
    if (App.student && App.student.clearTableResult) App.student.clearTableResult(idx);
    if (App.student && App.student.dismissEndScreen) App.student.dismissEndScreen();
    if (App.student && App.student.syncNavButtons) App.student.syncNavButtons();
    renderStudent();
    if (studentModeOn()) maybeIntro();   // nouvelle partie : fenêtre du modèle (vue élève seulement)
  };

  /* =========================================================
     PLACEMENT / ROTATION
     ========================================================= */
  function trySnap(s, p) {
    if (p.locked) return false;
    const g = s.g;
    if ((p.rot % 8) !== 0) return false;           // orientation obligatoire : droite
    const tx = g.bx + (p.c + 0.5) * g.pw;
    const ty = g.by + (p.r + 0.5) * g.ph;
    const tol = Math.min(g.pw, g.ph) * 0.35;
    if (Math.abs(p.cx - tx) > tol || Math.abs(p.cy - ty) > tol) return false;
    p.cx = tx; p.cy = ty; p.rot = 0; p.locked = true;
    return true;
  }

  function afterDrop(s, p) {
    if (trySnap(s, p)) {
      selected = null;
      const doneAll = s.pieces.every((x) => x.locked);
      if (doneAll && !s.finished) onComplete(s);
      else if (studentRoot && !studentRoot.hidden) renderStudent();
      /* Récompense visuelle d'une pièce BIEN PLACÉE (v135) — dès la pièce,
         comme pour un élément de tri bien classé (c'était le bug : aucune
         récompense n'était déclenchée côté puzzle). */
      try {
        const pz = pdata();
        const pts = Math.max(0, Number(pz && pz.ptsPerPiece) || 0);
        if (pts > 0 && App.student && App.student.placementReward &&
            studentRoot && !studentRoot.hidden) {
          const el = studentRoot.querySelector('.pz-piece[data-pi="' + s.pieces.indexOf(p) + '"]');
          if (el) App.student.placementReward(el, pts);
        }
      } catch (err) {}
      return true;
    }
    return false;
  }

  function rotatePiece(s, i, dir) {
    const p = s.pieces[i];
    if (!p || p.locked) return false;
    p.rot = (p.rot + (dir > 0 ? 1 : -1) + 8) % 8;
    stylePiece(s, i);
    return true;
  }

  function stylePiece(s, i) {
    if (!studentRoot) return;
    const p = s.pieces[i];
    const el = studentRoot.querySelector('.pz-piece[data-pi="' + i + '"]');
    if (!el) return;
    const g = s.g;
    el.style.left = (p.cx - (g.pw / 2 + g.T)) + 'px';
    el.style.top = (p.cy - (g.ph / 2 + g.T)) + 'px';
    el.style.transform = 'rotate(' + (p.rot * 45) + 'deg)';
    el.style.zIndex = p.locked ? 1 : (selected === i ? 10 : 5);
    el.classList.toggle('pz-locked', !!p.locked);
  }

  /* =========================================================
     VUES : visibilité selon le type d'exercice (comme le quizz)
     ========================================================= */
  function syncViews() {
    const isPz = App.state.docType() === 'puzzle';
    ['view-teacher', 'view-student'].forEach((vid) => {
      const v = document.getElementById(vid);
      if (v) v.classList.toggle('puzzle-active', isPz);
    });
    try {
      App.theme.apply({
        theme: App.state.activeTheme ? App.state.activeTheme() : {},
        title: App.state.activeTitle ? App.state.activeTitle() : ''
      });
    } catch (err) { console.warn('[puzzle] thème', err); }
    /* Pause/ reprise du chrono selon le tableau affiché. */
    Object.keys(sessions).forEach((k) => {
      const s2 = sessions[k];
      if (Number(k) !== App.state.tableIndex() || !s2.started || s2.finished) s2.running = false;
      else { s2.lastTick = Date.now(); s2.running = true; }
    });
    if (teacherRoot) { teacherRoot.hidden = !isPz; if (isPz) renderTeacher(); }
    if (studentRoot) {
      studentRoot.hidden = !isPz;
      if (isPz) { renderStudent(); if (studentModeOn()) maybeIntro(); }
    }
  }

  /* Vue élève réellement à l'écran ? (mode « élève » actif — sinon on est
     dans l'espace prof : ne JAMAIS ouvrir la fenêtre du modèle par-dessus
     l'atelier, même quand un réglage du prof recrée la partie.) */
  function studentModeOn() {
    return !!(document.body && document.body.classList &&
      document.body.classList.contains('student-mode'));
  }

  function maybeIntro() {
    const s = getSession();
    /* La modale de consignes (option prof) passe D'ABORD : si elle est
       ouverte, on ne consomme PAS l'intro du modèle — student.js la
       redemandera à la fermeture des consignes (chaînage). */
    if (document.getElementById('s-intro-start')) return;
    if (s.introShown || s.started) return;
    s.introShown = true;
    const p = pdata();
    const src = p.img ? msrc(p.img) : '';
    App.modal.open({
      title: 'Puzzle — modèle à reconstituer' + (s.timerOn ? ' (⏱ ' + fmtTime(s.remainMs) + ')' : ''),
      html:
        (src ? '<div class="pz-intro"><img class="pz-intro-img" src="' + esc(src) + '" alt="Modèle"></div>'
             : '<p class="hint">(aucune image : passez dans l\'espace prof pour charger l\'image du puzzle)</p>') +
        '<p class="hint">' + esc(p.subtitle || '') + '</p>' +
        '<div class="form-actions" style="justify-content:center">' +
        '<button type="button" class="btn primary" id="pz-intro-start">Commencer</button></div>',
      onClose: () => startGame(s)
    });
    const b = document.getElementById('pz-intro-start');
    if (b) b.addEventListener('click', () => App.modal.close());
  }
  P.showIntro = maybeIntro;   // chaînage : consignes → fenêtre du modèle

  P.init = function () {
    App.state.onChange(() => {
      syncViews();
      if (App.state.docType() !== 'puzzle') return;
      syncNav();
    });
    /* Passage en mode « élève » : si le tableau courant est un puzzle non
       démarré, afficher la fenêtre du modèle (elle ne s'ouvre jamais tant
       que le prof est dans son espace). */
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        if (!studentModeOn() || !studentRoot || studentRoot.hidden) return;
        if (App.state.docType() !== 'puzzle') return;
        maybeIntro();
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    /* Chrono : une seule horloge pour toutes les sessions. */
    if (!timerIv) {
      timerIv = setInterval(() => {
        const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
        const s = sessions[idx];
        if (s && s.started && !s.finished && s.timerOn && s.running) {
          const now = Date.now();
          s.remainMs -= now - s.lastTick;
          s.lastTick = now;
          if (s.remainMs <= 0) { s.remainMs = 0; timeUp(s); }
          updateChrono();
        }
      }, 500);
    }
    syncViews();
  };

  /* =========================================================
     ESPACE PROF
     ========================================================= */
  P.mountTeacher = function (container) {
    /* Idempotent : le montage peut être demandé deux fois (teacher.mount
       ET l'app directe) — on réutilise la vue existante. */
    const existing = container.querySelector('#puzzle-teacher');
    if (existing) { teacherRoot = existing; return teacherRoot; }
    teacherRoot = document.createElement('div');
    teacherRoot.id = 'puzzle-teacher';
    teacherRoot.className = 'puzzle-view';
    teacherRoot.hidden = true;
    container.appendChild(teacherRoot);
    teacherRoot.addEventListener('click', onTeacherClick);
    teacherRoot.addEventListener('input', onTeacherInput);
    teacherRoot.addEventListener('change', onTeacherInput);
    return teacherRoot;
  };

  function traitOptions(cur) {
    return [['', 'Pointillés (défaut)'], ['dashed', 'Pointillés'],
            ['solid', 'Plein (trait continu)'], ['double', 'Double']]
      .map((o) => '<option value="' + o[0] + '"' + ((cur || '') === o[0] ? ' selected' : '') +
        '>' + esc(o[1]) + '</option>').join('');
  }
  const gridOpts = (cur) => [2, 3, 4, 5, 6].map((n) =>
    '<option value="' + n + '"' + (Number(cur) === n ? ' selected' : '') + '>' + n + '</option>').join('');

  function renderTeacher() {
    if (!teacherRoot || App.state.docType() !== 'puzzle') return;
    const p = pdata();
    const L = layout();
    const cut = p.cut === 'grid' ? 'grid' : 'jigsaw';

    teacherRoot.innerHTML =
      '<div class="teacher puzzle-teacher-inner">' +
      '<section class="panel">' +
      '<h2>Puzzle</h2>' +
      /* v135 : tableau de bord à ONGLETS. */
      '<div class="dash-tabs" id="pz-dash">' +
      '<div class="dash-tab-btns" role="tablist">' +
      '<button type="button" class="dash-tab" data-pz-tab="style">Style général</button>' +
      '<button type="button" class="dash-tab" data-pz-tab="consignes">Consignes</button>' +
      '<button type="button" class="dash-tab" data-pz-tab="puzzle">Puzzle</button>' +
      '<button type="button" class="dash-tab" data-pz-tab="score">Score et récompenses</button>' +
      '</div>' +
      '<div class="dash-tabpane" data-pz-pane="style">' +
      '<div id="puzzle-genstyle"></div>' +
      '</div>' +
      '<div class="dash-tabpane" data-pz-pane="consignes">' +
      '<div class="inline tri-head-tools">' +
      '<button type="button" class="btn" id="puzzle-title-edit">✎ Titre &amp; consigne</button>' +
      '<button type="button" class="btn" id="puzzle-intro-edit" title="Modale de consignes affichée à l\'élève à son arrivée (option — passera AVANT la fenêtre du modèle)">💬 Consignes au démarrage</button>' +
      '</div>' +
      '<p class="hint">La consigne (bandeau de l\'élève) se règle avec « ✎ Titre &amp; consigne ». La modale de consignes (optionnelle) s\'affiche à chaque arrivée sur le tableau, AVANT la fenêtre du modèle.</p>' +
      '</div>' +
      '<div class="dash-tabpane" data-pz-pane="puzzle">' +
      '<button type="button" class="btn primary" id="puzzle-img-btn">🖼 ' + (p.img ? 'Changer l\u2019image' : 'Charger l\u2019image') + '</button>' +
      (p.img ? '<p class="hint pz-img-hint"><img class="pz-thumb" src="' + esc(msrc(p.img)) + '" alt=""> Image chargée' +
        (p.imgCaption ? ' — ' + esc(p.imgCaption) : '') + '</p>'
        : '<p class="hint pz-img-hint">⚠ Aucune image chargée : cliquez sur « Charger l\u2019image ».</p>') +
      '<div class="tri-dispo" role="group" aria-label="Découpe et nombre de pièces">' +
      '<span class="tri-dispo-label">Découpe :</span>' +
      '<button type="button" class="tri-dispo-btn' + (cut === 'grid' ? ' is-current' : '') + '" data-pz-cut="grid"' +
      (cut === 'grid' ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>🔲 Carrés</button>' +
      '<button type="button" class="tri-dispo-btn' + (cut === 'jigsaw' ? ' is-current' : '') + '" data-pz-cut="jigsaw"' +
      (cut === 'jigsaw' ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>🧩 Pièces de puzzle</button>' +
      /* v135 : nombre de pièces COMPACT, sur une seule ligne à côté du
         choix de la forme des pièces. */
      '<span class="pz-grid-line">' +
      '<span class="tri-dispo-label">Pièces</span>' +
      '<select class="pz-grid-sel" data-pz-setting="cols" title="Nombre de colonnes de pièces">' + gridOpts(p.cols) + '</select>' +
      '<span class="pz-grid-x">×</span>' +
      '<select class="pz-grid-sel" data-pz-setting="rows" title="Nombre de lignes de pièces">' + gridOpts(p.rows) + '</select>' +
      '<span class="pz-npieces hint">→ ' + (Math.max(2, Math.min(6, Math.round(Number(p.cols) || 4))) * Math.max(2, Math.min(6, Math.round(Number(p.rows) || 4)))) + ' pièces</span>' +
      '</span>' +
      '</div>' +
      '<div class="tri-dispo" role="group" aria-label="Temps et options">' +
      '<span class="tri-dispo-label">Temps (min)</span>' +
      '<input type="number" min="0" max="180" step="1" data-pz-setting="minutes" value="' + esc(String(Math.round(Number(p.minutes) || 0))) + '" title="Temps limite en minutes — 0 ou vide = pas de chrono" style="width:5rem">' +
      /* v135 : les points par pièce et le bonus vivent dans l'onglet
         « Score et récompenses » (partie Points du tiroir). */
      '<span class="tri-dispo-label">Opacité du modèle</span>' +
      '<input type="range" min="0" max="100" step="1" data-pz-setting="modelOpacity" value="' + esc(String(pdata().modelOpacity)) + '" title="Opacité de l\'image modèle dans le cadre de réalisation de l\'élève (0 = masquée)">' +
      '<span class="hint">' + pdata().modelOpacity + ' %</span>' +
      '<label class="tri-style-field"><input type="checkbox" data-pz-setting="allowPreview"' + (p.allowPreview === false ? '' : ' checked') + '> Autoriser à revoir le modèle pendant la partie</label>' +
      '</div>' +
      '<div class="tri-dispo tri-stylebar" role="group" aria-label="Allure des zones pièces et assemblage">' +
      '<span class="tri-dispo-label">Apparence :</span>' +
      '<span class="tri-dispo-label">Pièces</span>' +
      '<label class="tri-style-field">fond <input type="color" data-pz-style="piecesBg" value="' + esc(L.piecesBg || '#ffffff') + '"></label>' +
      '<label class="tri-style-field">sans fond <input type="checkbox" data-pz-nobg="piecesBg"' + (L.piecesBg ? '' : ' checked') + '></label>' +
      '<label class="tri-style-field">contour <input type="number" min="0" max="10" data-pz-style="piecesBorderW" value="' + (L.piecesBorderW != null ? esc(String(L.piecesBorderW)) : '') + '" placeholder="—"></label>' +
      '<input type="color" data-pz-style="piecesBorderC" value="' + esc(L.piecesBorderC || '#cbd5e1') + '">' +
      '<select data-pz-style="piecesBorderS">' + traitOptions(L.piecesBorderS) + '</select>' +
      '<span class="tri-dispo-label">Assemblage</span>' +
      '<label class="tri-style-field">fond <input type="color" data-pz-style="boardBg" value="' + esc(L.boardBg || '#ffffff') + '"></label>' +
      '<label class="tri-style-field">sans fond <input type="checkbox" data-pz-nobg="boardBg"' + (L.boardBg ? '' : ' checked') + '></label>' +
      '<label class="tri-style-field">contour <input type="number" min="0" max="10" data-pz-style="boardBorderW" value="' + (L.boardBorderW != null ? esc(String(L.boardBorderW)) : '') + '" placeholder="—"></label>' +
      '<input type="color" data-pz-style="boardBorderC" value="' + esc(L.boardBorderC || '#94a3b8') + '">' +
      '<select data-pz-style="boardBorderS">' + traitOptions(L.boardBorderS) + '</select>' +
      '</div>' +
      '</div>' +
      '<div class="dash-tabpane" data-pz-pane="score">' +
      '<div id="puzzle-scorebar" aria-label="Score et récompenses de ce puzzle"></div>' +
      '</div>' +
      '</div>' +
      '</section>' +
      '</div>';

    const sb = teacherRoot.querySelector('#puzzle-scorebar');
    if (sb && App.maquette && App.maquette.renderScoreBar) App.maquette.renderScoreBar(sb, { puzzle: true });
    /* Style général (layout, couleurs, taille du texte, coins) — v134 :
       présent en tête de TOUS les tableaux de bord. */
    const gs = teacherRoot.querySelector('#puzzle-genstyle');
    if (gs && App.maquette && App.maquette.renderGeneralStyle) App.maquette.renderGeneralStyle(gs);
    applyPzTabs();
  }

  function onTeacherInput(e) {
    const styleEl = e.target.closest('[data-pz-style]');
    if (styleEl) {
      const L = layout();
      L[styleEl.dataset.pzStyle] = styleEl.value;
      App.state.persist();
      return;
    }
    const nobg = e.target.closest('[data-pz-nobg]');
    if (nobg) {
      const L = layout();
      const key = nobg.dataset.pzNobg;
      if (nobg.checked) {
        L[key] = '';
        const color = teacherRoot.querySelector('[data-pz-style="' + key + '"]');
        if (color) color.value = '#ffffff';
      } else {
        if (!L[key]) L[key] = '#ffffff';
        const color = teacherRoot.querySelector('[data-pz-style="' + key + '"]');
        if (color) color.value = L[key];
      }
      App.state.persist();
      return;
    }
    const setEl = e.target.closest('[data-pz-setting]');
    if (setEl) {
      const p = pdata();
      const key = setEl.dataset.pzSetting;
      if (key === 'allowPreview') { p.allowPreview = setEl.checked; App.state.persist(); return; }
      const v = Number(setEl.value);
      if (key === 'cols' || key === 'rows') {
        p[key] = Math.max(2, Math.min(6, Math.round(v) || 4));
        delete sessions[App.state.tableIndex()];   // la découpe change : nouvelle partie
      } else if (key === 'minutes') {
        p[key] = Math.max(0, Math.round(v) || 0);
        const s = sessions[App.state.tableIndex()];
        if (s && !s.started) { s.timerOn = p[key] > 0; s.remainMs = p[key] * 60000; }
      } else {
        p[key] = Math.max(0, v || 0);
      }
      App.state.persist();
      if (key === 'cols' || key === 'rows' || key === 'modelOpacity') renderTeacher();
    }
  }

  /* Opacité du modèle en filigrane (v135) : réglage du prof, 0 = masqué. */
  function ghostOpacity() {
    const mo = Number(pdata().modelOpacity);
    return (isFinite(mo) ? Math.min(100, Math.max(0, mo)) : 22) / 100;
  }

  function onTeacherClick(e) {
    /* Onglets du tableau de bord (v135). */
    const tabBtn = e.target.closest('[data-pz-tab]');
    if (tabBtn) { pzTab = tabBtn.dataset.pzTab; applyPzTabs(); return; }
    if (e.target.closest('#puzzle-title-edit')) { editTitle(); return; }
    if (e.target.closest('#puzzle-intro-edit') && App.teacher.openIntroDialog) { App.teacher.openIntroDialog(); return; }
    if (e.target.closest('#puzzle-img-btn')) { editImage(); return; }
    const cutBtn = e.target.closest('[data-pz-cut]');
    if (cutBtn) {
      const p = pdata();
      p.cut = cutBtn.dataset.pzCut === 'grid' ? 'grid' : 'jigsaw';
      delete sessions[App.state.tableIndex()];     // la découpe change : nouvelle partie
      App.state.persist();
      renderTeacher();
    }
  }

  function editTitle() {
    const p = pdata();
    const input = window.prompt('Titre du puzzle :', p.title || '');
    if (input === null) return;
    p.title = input.trim() || p.title;
    const sub = window.prompt('Consigne (ce que verra l\'élève) :',
      App.utils.stripHtml ? App.utils.stripHtml(p.subtitle || '') : (p.subtitle || ''));
    if (sub !== null) p.subtitle = App.utils.sanitizeRich(sub);
    App.state.persist();
  }

  function editImage() {
    const p = pdata();
    if (App.teacher && typeof App.teacher.openValueEditor === 'function') {
      App.teacher.openValueEditor('image', { src: p.img || '', caption: p.imgCaption || '' },
        'Image du puzzle', (v) => {
          p.img = v.src;
          p.imgCaption = v.caption || '';
          delete p.__imgW; delete p.__imgH;
          delete sessions[App.state.tableIndex()]; // nouvelle partie avec la nouvelle image
          App.state.persist();
        });
    }
  }

  /* =========================================================
     CÔTÉ ÉLÈVE
     ========================================================= */
  P.mountStudent = function (container) {
    const existing = container.querySelector('#puzzle-student');
    if (existing) { studentRoot = existing; return studentRoot; }
    studentRoot = document.createElement('div');
    studentRoot.id = 'puzzle-student';
    studentRoot.className = 'puzzle-view';
    studentRoot.hidden = true;
    container.appendChild(studentRoot);
    studentRoot.addEventListener('click', onStudentClick);
    studentRoot.addEventListener('pointerdown', onPiecePointerDown);
    studentRoot.addEventListener('pointermove', onPiecePointerMove);
    studentRoot.addEventListener('pointerup', onPiecePointerUp);
    studentRoot.addEventListener('wheel', onWheel, { passive: false });
    studentRoot.addEventListener('keydown', onKeyDown);
    return studentRoot;
  };

  function zoneStyle(keyBg, keyW, keyC, keyS) {
    const L = layout();
    const out = [];
    if (L[keyBg]) out.push('background:' + esc(L[keyBg]));
    const bw = Number(L[keyW]);
    if (bw >= 1) out.push('border:' + bw + 'px ' + esc(L[keyS] || 'dashed') + ' ' + esc(L[keyC] || '#cbd5e1'));
    return out.join(';');
  }

  function renderStudent() {
    if (!studentRoot || App.state.docType() !== 'puzzle') return;
    const p = pdata();
    const s = getSession();
    const g = s.g;
    const nT = App.state.tableCount ? App.state.tableCount() : 1;
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    const finished = P.isFinished();

    studentRoot.innerHTML =
      '<div class="student puzzle-student-inner">' +
      '<div class="student-toolbar">' +
      '<div class="instructions">' +
      (p.title ? '<strong class="puzzle-student-title">' + esc(p.title) + '</strong> ' : '') +
      (p.subtitle ? App.utils.resolveMediaInHtml(p.subtitle) : '') +
      '<span class="pz-chrono' + (s.timerOn ? '' : ' pz-chrono-off') + '" id="pz-chrono"' + (s.timerOn ? '' : ' hidden') + '>' +
      (s.timerOn ? '⏱ ' + fmtTime(s.remainMs) : '') + '</span>' +
      (s.finished ? '<span class="pz-state ' + (s.completed ? 'pz-ok">✓ Puzzle assemblé' : 'pz-ko">⏱ Temps écoulé') + '</span>' : '') +
      '</div>' +
      '<div class="tools">' +
      (p.allowPreview !== false ?
        '<button type="button" class="btn" id="pz-preview">👁 Revoir le modèle</button>' : '') +
      (nT > 1 ?
        '<button type="button" class="btn s-nav-btn" id="pz-nav-prev"' + (idx <= 0 ? ' disabled' : '') + '>◀ Tableau précédent</button>' +
        '<button type="button" class="btn s-nav-btn' + (finished && navPulse ? ' s-nav-pulse' : '') + '" id="pz-nav-next"' +
        (finished ? '' : ' disabled') + '>Tableau suivant ▶</button>' : '') +
      '<button type="button" class="btn" id="puzzle-save"' + (finished ? '' : ' disabled') + '>Enregistrer mes réponses</button>' +
      '<button type="button" class="btn" id="puzzle-reset">Recommencer</button>' +
      '</div></div>' +
      '<div class="pz-scale-wrap"><div class="pz-workspace" style="width:' + g.WS_W + 'px;height:' + g.WS_H + 'px">' +
      /* Zone des pièces (à gauche) */
      '<div class="pz-zone pz-tray" style="width:' + g.trayW + 'px;height:' + (g.WS_H - 20) + 'px;' + zoneStyle('piecesBg', 'piecesBorderW', 'piecesBorderC', 'piecesBorderS') + '">' +
      '<span class="pz-zone-label">Pièces — molette ou ← → pour tourner</span></div>' +
      /* Espace d'assemblage (à droite) + modèle en filigrane */
      '<div class="pz-zone pz-board" style="left:' + g.bx + 'px;top:' + g.by + 'px;width:' + g.boardW + 'px;height:' + g.boardH + 'px;' + zoneStyle('boardBg', 'boardBorderW', 'boardBorderC', 'boardBorderS') + '">' +
      (p.img ? '<img class="pz-ghost" src="' + esc(msrc(p.img)) + '" alt="" style="width:' + g.boardW + 'px;height:' + g.boardH + 'px;opacity:' + ghostOpacity() + '" draggable="false">' : '') +
      '<span class="pz-zone-label">Espace d\u2019assemblage</span></div>' +
      /* Pièces (canvases) */
      s.pieces.map((pp, i) =>
        '<canvas class="pz-piece" data-pi="' + i + '" tabindex="0"></canvas>').join('') +
      '</div></div>' +
      '</div>';

    /* Position + dessin de chaque pièce. */
    s.pieces.forEach((pp, i) => {
      const cv = studentRoot.querySelector('.pz-piece[data-pi="' + i + '"]');
      if (!cv) return;
      drawPiece(cv, s, pp);
      stylePiece(s, i);
    });
    fitWorkspace();
  }

  /* Mise à l'échelle d'un bloc : le repère virtuel tient dans la place
     disponible (recalculé au redimensionnement de la fenêtre). */
  function fitWorkspace() {
    if (!studentRoot) return;
    const wrap = studentRoot.querySelector('.pz-scale-wrap');
    const ws = studentRoot.querySelector('.pz-workspace');
    if (!wrap || !ws) return;
    try {
      const availW = wrap.clientWidth || 0;
      const availH = Math.max(320, (window.innerHeight || 800) * 0.72);
      const g = getSession().g;
      const k = availW > 0 ? Math.min(1, availW / g.WS_W, availH / g.WS_H) : 1;
      ws.style.transform = 'scale(' + k + ')';
      wrap.style.height = (g.WS_H * k) + 'px';
    } catch (err) {}
  }
  window.addEventListener('resize', () => {
    if (studentRoot && !studentRoot.hidden) fitWorkspace();
  });

  function updateChrono() {
    if (!studentRoot) return;
    const el = studentRoot.querySelector('#pz-chrono');
    const s = sessions[App.state.tableIndex()];
    if (!el || !s || !s.timerOn) return;
    el.textContent = '⏱ ' + fmtTime(s.remainMs);
    el.classList.toggle('pz-low', s.remainMs <= 30000);
  }

  function onStudentClick(e) {
    if (e.target.closest('#puzzle-reset')) { P.reset(); return; }
    if (e.target.closest('#puzzle-save')) { if (App.student && App.student.saveResults) App.student.saveResults(); return; }
    if (e.target.closest('#pz-nav-prev')) { if (App.student && App.student.goPrevTable) App.student.goPrevTable(); return; }
    if (e.target.closest('#pz-nav-next')) { if (App.student && App.student.goNextTable) App.student.goNextTable(); return; }
    if (e.target.closest('#pz-preview')) {
      const p = pdata();
      const s = getSession();
      App.modal.open({
        title: 'Modèle à reconstituer' + (s.timerOn ? ' — le chrono tourne toujours ⏱' : ''),
        html: (p.img ? '<div class="pz-intro"><img class="pz-intro-img" src="' + esc(msrc(p.img)) + '" alt="Modèle"></div>'
                     : '<p class="hint">(aucune image)</p>') +
          '<div class="form-actions" style="justify-content:center">' +
          '<button type="button" class="btn" data-close>Fermer</button></div>'
      });
      return;
    }
    /* Sélection d'une pièce au clic (puis flèches pour tourner). */
    const pc = e.target.closest('.pz-piece');
    if (pc) {
      const s = getSession();
      selected = Number(pc.dataset.pi);
      stylePiece(s, selected);
    }
  }

  /* --- Glisser-déposer des pièces (Pointer Events) --- */
  let drag = null;
  function virtCoords(e) {
    const ws = studentRoot && studentRoot.querySelector('.pz-workspace');
    if (!ws) return null;
    const r = ws.getBoundingClientRect();
    const k = r.width ? (r.width / getSession().g.WS_W) : 1;
    return { x: (e.clientX - r.left) / (k || 1), y: (e.clientY - r.top) / (k || 1) };
  }
  function onPiecePointerDown(e) {
    const pc = e.target.closest('.pz-piece');
    if (!pc) return;
    const s = getSession();
    const i = Number(pc.dataset.pi);
    if (s.pieces[i].locked) return;
    const v = virtCoords(e);
    if (!v) return;
    selected = i;
    drag = { i, dx: v.x - s.pieces[i].cx, dy: v.y - s.pieces[i].cy };
    try { pc.setPointerCapture && pc.setPointerCapture(e.pointerId); } catch (err) {}
    stylePiece(s, i);
    e.preventDefault();
  }
  function onPiecePointerMove(e) {
    if (!drag) return;
    const s = getSession();
    const p = s.pieces[drag.i];
    const v = virtCoords(e);
    if (!v) return;
    p.cx = Math.min(Math.max(0, v.x - drag.dx), s.g.WS_W);
    p.cy = Math.min(Math.max(0, v.y - drag.dy), s.g.WS_H);
    stylePiece(s, drag.i);
    e.preventDefault();
  }
  function onPiecePointerUp(e) {
    if (!drag) return;
    const s = getSession();
    const i = drag.i;
    drag = null;
    afterDrop(s, s.pieces[i]);
  }
  function onWheel(e) {
    const pc = e.target.closest && e.target.closest('.pz-piece');
    const ws = e.target.closest && e.target.closest('.pz-workspace');
    if (!pc && !ws) return;
    if (selected == null) return;
    const s = getSession();
    if (rotatePiece(s, selected, e.deltaY > 0 ? 1 : -1)) e.preventDefault();
  }
  function onKeyDown(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (selected == null) return;
    const s = getSession();
    if (rotatePiece(s, selected, e.key === 'ArrowRight' ? 1 : -1)) e.preventDefault();
  }

  function syncNav() {
    if (!studentRoot || App.state.docType() !== 'puzzle') return;
    const prev = studentRoot.querySelector('#pz-nav-prev');
    const next = studentRoot.querySelector('#pz-nav-next');
    const idx = App.state.tableIndex ? App.state.tableIndex() : 0;
    const nT = App.state.tableCount ? App.state.tableCount() : 1;
    if (prev) prev.disabled = idx <= 0;
    if (next) {
      const finished = P.isFinished();
      next.disabled = !finished;
      next.classList.toggle('s-nav-pulse', finished && navPulse);
    }
  }

  /* Exposé pour les tests (jsdom) : piloter la géométrie et le placement
     sans mise en page réelle. */
  P.__test = {
    session: (idx) => sessions[idx == null ? App.state.tableIndex() : idx],
    drop: (i, cx, cy, rot) => {
      const s = sessions[App.state.tableIndex()];
      const p = s.pieces[i];
      p.cx = cx; p.cy = cy;
      if (rot != null) p.rot = rot;
      return afterDrop(s, p);
    },
    rotate: (i, dir) => rotatePiece(sessions[App.state.tableIndex()], i, dir),
    /* Borne du contour d'une pièce sans canvas : mock ctx qui collecte
       tous les points tracés (moveTo/lineTo/bezierCurveTo). */
    pathBounds: (g, edges, r, c) => {
      const pts = [];
      const mock = {
        beginPath: () => {}, closePath: () => {},
        moveTo: (x, y) => pts.push([x, y]),
        lineTo: (x, y) => pts.push([x, y]),
        bezierCurveTo: (a, b, cc, d, e, f) => { pts.push([a, b], [cc, d], [e, f]); }
      };
      buildPath(mock, g, edges, r, c);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      return { minX: Math.min.apply(null, xs), maxX: Math.max.apply(null, xs),
        minY: Math.min.apply(null, ys), maxY: Math.max.apply(null, ys) };
    }
  };
})();
