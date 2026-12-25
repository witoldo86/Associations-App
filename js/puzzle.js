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
  window.App.__v.puzzle = 142;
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
    /* v143 : l'espace de jeu épouse le FORMAT DE LA FENÊTRE. Le modèle garde sa
       taille ; la zone d'accueil des pièces reçoit tout le reste (à gauche),
       et l'espace d'assemblage est centré verticalement avec de vraies marges
       (il ne colle plus au bord droit). */
    const MG = 40;
    const A = currentAspect();
    const Hbase = bh + 2 * MG;
    const minTray = 320;
    const minW = bw + minTray + 3 * MG;
    let WS_W = A * Hbase, WS_H = Hbase;
    if (WS_W < minW) { WS_W = minW; WS_H = Math.max(Hbase, WS_W / A); }
    WS_W = Math.round(WS_W); WS_H = Math.round(Math.max(WS_H, 420));
    const trayW = WS_W - bw - 3 * MG;
    const trayX = MG, trayY = MG, trayH = WS_H - 2 * MG;
    const bx = trayX + trayW + MG;
    const by = Math.round((WS_H - bh) / 2);
    return { iw, ih, cols, rows, pw, ph, T, bx, by, boardW: bw, boardH: bh, WS_W, WS_H,
      trayW, trayX, trayY, trayH, aspect: A };
  }

  /* Format (largeur / hauteur) de la place disponible pour l'espace de jeu. */
  function currentAspect() {
    let w = 0, h = 0;
    try {
      const wrap = studentRoot && studentRoot.querySelector('.pz-scale-wrap');
      if (wrap && wrap.clientWidth) {
        w = wrap.clientWidth;
        h = (window.innerHeight || 800) - (wrap.getBoundingClientRect().top || 0) - 16;
      }
    } catch (err) { /* repli ci-dessous */ }
    if (!(w > 0) || !(h > 200)) { w = (window.innerWidth || 1200) * 0.9; h = (window.innerHeight || 800) - 170; }
    return Math.max(1.2, Math.min(3, w / Math.max(240, h)));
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

  /* v143 : image sombre ? — luminance moyenne (échantillon 32×32) ; sur une
     image sombre les contours des pièces passent du noir au blanc. Résultat
     mémorisé sur l'image ; en cas d'échec (image distante protégée), on
     garde les traits sombres. */
  function imgIsDark(img) {
    if (!img || !img.complete || !img.naturalWidth || !CANVAS_OK) return false;
    if (img.__dark !== undefined) return img.__dark;
    let dark = false;
    try {
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0, 32, 32);
      const d = x.getImageData(0, 0, 32, 32).data;
      let sum = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 16) continue;
        sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        n++;
      }
      dark = n > 0 && (sum / n) < 0.42;
    } catch (err) { return false; }
    img.__dark = dark;
    return dark;
  }

  /* Contours clairs ? — réglage du prof (auto / noirs / blancs). */
  function outlineLight(img) {
    const mode = pdata().outline;
    if (mode === 'light') return true;
    if (mode === 'dark') return false;
    return imgIsDark(img);
  }

  /* Résolution des canvas (pixels par unité virtuelle) : suit l'agrandissement
     de l'espace de jeu pour que les pièces restent nettes (voir fitWorkspace). */
  let pxRatio = 2;

  /* Puzzle entièrement assemblé : les contours des pièces s'estompent (fade),
     puis disparaissent — l'image se révèle sans aucun trait. */
  const outlineAlphaOf = (s) => (s && s.completed) ? (typeof s.fade === 'number' ? s.fade : 0) : 1;
  function startOutlineFade(s) {
    s.fade = 1;
    const t0 = Date.now();
    const DUR = 1600;
    const step = () => {
      if (!s || sessions[s.idx] !== s) return;
      const f = Math.max(0, 1 - (Date.now() - t0) / DUR);
      s.fade = f;
      redrawAll(s);
      drawShapes(s);
      const gh = studentRoot && studentRoot.querySelector('.pz-ghost');
      if (gh) gh.style.opacity = String(ghostOpacity() + (1 - ghostOpacity()) * (1 - f));
      if (f > 0) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function drawPiece(cv, s, p) {
    const g = s.g;
    cv.width = Math.ceil((g.pw + 2 * g.T) * pxRatio);
    cv.height = Math.ceil((g.ph + 2 * g.T) * pxRatio);
    cv.style.width = (g.pw + 2 * g.T) + 'px';
    cv.style.height = (g.ph + 2 * g.T) + 'px';
    if (!CANVAS_OK) return;                    // jsdom sans canvas : structure seule
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(pxRatio, 0, 0, pxRatio, 0, 0);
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
    const fa = outlineAlphaOf(s);
    if (fa > 0) {
      buildPath(ctx, g, s.edges, p.r, p.c);
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = fa;
      ctx.strokeStyle = outlineLight(s.imgEl) ? 'rgba(255,255,255,.92)' : 'rgba(15,23,42,.85)';
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  /* =========================================================
     SESSION DE JEU
     ========================================================= */
  /* v143 : le chrono se règle dans l'onglet « Score et récompenses »
     (config.scoring.chrono), commun à toutes les activités. */
  function chronoSec() {
    const c = App.state.config && App.state.config();
    const ch = c && c.scoring && c.scoring.chrono;
    return (ch && ch.on) ? Math.max(0, Math.round(Number(ch.sec) || 0)) : 0;
  }

  function sessionSig(p) {
    return [p.img, p.cut, p.cols, p.rows, p.__imgW, p.__imgH].join('|');
  }

  function loadSessionImage(s, idx, sig, p) {
    const url = msrc(p.img);
    s.imgSrc = url || '';
    const im = new Image();
    im.onload = () => {
      p.__imgW = im.naturalWidth; p.__imgH = im.naturalHeight;
      if (sessions[idx] && sessions[idx].sig === sig) {
        sessions[idx].g = computeGeometry(p);
        sessions[idx].edges = computeEdges(sessions[idx].g, p.cut || 'jigsaw');
        repositionPiecesInTray(sessions[idx]);
        redrawAll(sessions[idx]);
        drawShapes(sessions[idx]);
        if (studentRoot && !studentRoot.hidden) renderStudent();
      }
    };
    if (url) im.src = url;
    s.imgEl = im;
  }

  function getSession() {
    const idx = App.state.tableIndex();
    const p = pdata();
    const sig = sessionSig(p);
    let s = sessions[idx];
    if (s && s.sig !== sig) { delete sessions[idx]; s = null; }  // l'atelier a changé la découpe
    if (s && !s.started) { s.timerOn = chronoSec() > 0; s.remainMs = chronoSec() * 1000; }   // chrono réglé dans Score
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
            cx: g.trayX + 40 + Math.random() * (g.trayW - 80),
            cy: g.trayY + 40 + Math.random() * (g.trayH - 80),
            rot: Math.floor(Math.random() * 8) % 8
          });
        }
      }
      s = sessions[idx] = {
        idx, sig, g, edges, pieces,
        started: false, introShown: false, previewCount: 0, fxDone: {},
        finished: false, completed: false,
        timerOn: chronoSec() > 0,
        remainMs: chronoSec() * 1000,
        lastTick: 0, running: false
      };
      /* Image réelle : recharger pour connaître les dimensions exactes
         (et redessiner les pièces une fois chargée). */
      if (p.img) loadSessionImage(s, idx, sig, p);
    }
    /* Rechargement de la page : le magasin de médias se remplit après le premier
       affichage — l'image (référence « media: ») n'était alors jamais chargée
       (pièces vides). On la recharge dès que son adresse devient disponible. */
    if (s && p.img) {
      const cur = msrc(p.img);
      if (cur && s.imgSrc !== cur) loadSessionImage(s, idx, sig, p);
    }
    return s;
  }
  function repositionPiecesInTray(s) {
    const g = s.g;
    s.pieces.forEach((p2) => {
      if (!p2.locked) {
        p2.cx = Math.min(Math.max(g.trayX + 40, p2.cx), g.trayX + g.trayW - 40);
        p2.cy = Math.min(Math.max(g.trayY + 40, p2.cy), g.trayY + g.trayH - 40);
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
    s.fade = 1;                      // les contours sont encore là au moment de la dernière pose
    if (App.student && App.student.tableCompleted) App.student.tableCompleted();
    renderStudent();
    startOutlineFade(s);
  }

  /* =========================================================
     SCORE (intégration au cumul, comme les autres exercices)
     ========================================================= */
  /* v143 : fonctions attribuées aux pièces (bonus, fenêtre avec contenu et
     questions). Clé « ligne,colonne » (à partir de 0). */
  const fxMap = () => { const q = pdata().pieceFx; return (q && typeof q === 'object') ? q : {}; };
  const pieceStepKeys = () => Object.keys(fxMap()).filter((k) => fxMap()[k] && fxMap()[k].step)
    .map((k) => 'qa_' + fxMap()[k].step.id);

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
    let total = placed * pts + (done ? bonus : 0);
    let max = totalPieces * pts + bonus;

    /* Fonctions des pièces : points bonus à la pose + questions des fenêtres. */
    const sc = (App.state.config && App.state.config() && App.state.config().scoring) || {};
    const qmode = sc.questions || 'points';
    const fx = fxMap();
    let fxBonus = 0, fxBonusMax = 0;
    Object.keys(fx).forEach((key) => {
      const f = fx[key];
      if (!f) return;
      const rc = key.split(',').map(Number);
      const pc = s && s.pieces.find((x) => x.r === rc[0] && x.c === rc[1]);
      const isPlaced = !!(pc && pc.locked);
      if (Number(f.bonus) > 0) {
        fxBonusMax += Number(f.bonus);
        if (isPlaced) fxBonus += Number(f.bonus);
      }
      if (f.step && App.utils.qNormalize) {
        const qs = App.utils.qNormalize(f.step);
        const saved = (App.student && App.student.getStepAnswers) ? App.student.getStepAnswers('qa_' + f.step.id) : {};
        qs.forEach((q, qi) => {
          const resp = isPlaced ? saved[qi] : undefined;
          const hasResp = Array.isArray(resp) ? resp.length > 0 : (resp != null && String(resp).length > 0);
          const chk = hasResp ? App.utils.qCheck(q, resp) : { correct: false, points: 0 };
          const sc2 = qmode === 'off' ? { points: 0, maxPoints: 0 }
            : qmode === 'one' ? { points: chk.correct ? 1 : 0, maxPoints: 1 }
            : { points: chk.points, maxPoints: App.utils.qMaxPoints(q) };
          total += sc2.points; max += sc2.maxPoints;
          const exp = q.type === 'choice'
            ? (q.options || []).filter((o) => o.correct).map((o) => o.text).join(' ; ')
            : (Array.isArray(q.expected) ? q.expected.join(' ; ') : String(q.expected || ''));
          answers.push({
            id: 'q_' + key + '_' + qi,
            label: 'Question ' + (qi + 1) + ' — pièce (ligne ' + (rc[0] + 1) + ', colonne ' + (rc[1] + 1) + ')',
            given: hasResp ? (Array.isArray(resp) ? resp.join(' ; ') : String(resp)) : '(pas de réponse)',
            expected: exp || '—',
            pts: fmtPts(sc2.points), maxPoints: fmtPts(sc2.maxPoints),
            scored: qmode !== 'off', ok: !!chk.correct, counted: hasResp
          });
        });
      }
    });
    if (fxBonusMax > 0) {
      answers.push({
        id: 'fxbonus', label: 'Bonus de pose (pièces spéciales)',
        given: fmtPts(fxBonus) + ' pt', expected: fmtPts(fxBonusMax) + ' pt',
        pts: fmtPts(fxBonus), maxPoints: fmtPts(fxBonusMax),
        scored: true, ok: fxBonus === fxBonusMax, counted: fxBonus > 0
      });
      total += fxBonus; max += fxBonusMax;
    }

    /* Malus : chaque affichage du modèle pendant la partie. */
    const malusUnit = Math.max(0, Number(p.previewMalus) || 0);
    const views = s ? (s.previewCount || 0) : 0;
    if (malusUnit > 0) {
      answers.push({
        id: 'malus', label: 'Malus — modèle revu',
        given: views + ' fois', expected: '0 fois',
        pts: views ? '-' + fmtPts(views * malusUnit) : '0', maxPoints: '0',
        scored: true, ok: views === 0, counted: views > 0
      });
      total -= views * malusUnit;
    }
    total = Math.max(0, total);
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
    if (App.student && App.student.clearStepAnswers) App.student.clearStepAnswers(pieceStepKeys());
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
      firePieceFx(s, p);
      return true;
    }
    return false;
  }

  /* v143 : fonctions attribuées par le prof à la pose d'une pièce. */
  function firePieceFx(s, p) {
    const key = p.r + ',' + p.c;
    const f = fxMap()[key];
    if (!f) return;
    s.fxDone = s.fxDone || {};
    if (s.fxDone[key]) return;
    s.fxDone[key] = true;
    try {
      if (Number(f.bonus) > 0 && App.student && App.student.placementReward && studentRoot && !studentRoot.hidden) {
        const el = studentRoot.querySelector('.pz-piece[data-pi="' + s.pieces.indexOf(p) + '"]');
        if (el) App.student.placementReward(el, Number(f.bonus));
      }
    } catch (err) {}
    if (f.step && App.student && App.student.showStep) {
      setTimeout(() => { try { App.student.showStep(f.step, () => App.modal.close()); } catch (err) {} }, 250);
    }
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
      (App.maquette && App.maquette.titleHtml ? App.maquette.titleHtml('puzzle') : '<h2>PUZZLE</h2>') +
      /* v135 : tableau de bord à ONGLETS. */
      '<div class="dash-tabs" id="pz-dash">' +
      '<div class="dash-tab-btns" role="tablist">' +
      '<button type="button" class="dash-tab" data-pz-tab="style">Style de l\u2019activité</button>' +
      '<button type="button" class="dash-tab" data-pz-tab="consignes">Consignes</button>' +
      '<button type="button" class="dash-tab" data-pz-tab="puzzle">Puzzle</button>' +
      '<button type="button" class="dash-tab" data-pz-tab="score">Score et récompenses</button>' +
      '<button type="button" class="dash-tab" data-pz-tab="resume">Résumé</button>' +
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
      '<div class="tri-dispo" role="group" aria-label="Couleur des contours des pièces">' +
      '<span class="tri-dispo-label">Contours :</span>' +
      [['auto', 'Automatique'], ['dark', 'Noirs'], ['light', 'Blancs']].map((o) =>
        '<button type="button" class="tri-dispo-btn' + ((p.outline || 'auto') === o[0] ? ' is-current' : '') +
        '" data-pz-outline="' + o[0] + '" aria-pressed="' + ((p.outline || 'auto') === o[0] ? 'true' : 'false') + '">' + o[1] + '</button>').join('') +
      '<span class="hint">Automatique : blancs sur une image sombre, noirs sinon.</span>' +
      '</div>' +
      '<div class="tri-dispo" role="group" aria-label="Temps et options">' +
      /* v135 : les points par pièce et le bonus vivent dans l'onglet
         « Score et récompenses » (partie Points du tiroir). */
      '<span class="tri-dispo-label">Opacité du modèle</span>' +
      '<input type="range" min="0" max="100" step="1" data-pz-setting="modelOpacity" value="' + esc(String(pdata().modelOpacity)) + '" title="Opacité de l\'image modèle dans le cadre de réalisation de l\'élève (0 = masquée)">' +
      '<span class="hint">' + pdata().modelOpacity + ' %</span>' +
      '<label class="tri-style-field"><input type="checkbox" data-pz-setting="allowPreview"' + (p.allowPreview === false ? '' : ' checked') + '> Autoriser à revoir le modèle pendant la partie</label>' +
      '<label class="tri-style-field"><input type="checkbox" data-pz-setting="showShapes"' + (p.showShapes ? ' checked' : '') + '> Afficher la forme des pièces sur le plateau réponse</label>' +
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
      '<div class="pz-mq"><h3 class="pz-mq-title" style="margin:1rem 0 .3rem">Maquette de ce que verra l\u2019élève</h3>' +
      '<p class="hint">Cliquez sur une pièce pour lui attribuer une fonction à la pose : points bonus, fenêtre avec texte / image / son / vidéo / page web, avec ou sans questions. ⚙ = pièce qui a une fonction.</p>' +
      '<div class="pz-mq-pair" style="display:flex;gap:2rem;flex-wrap:wrap;align-items:flex-start;justify-content:center">' +
      '<div><div class="hint" style="text-align:center;margin-bottom:.3rem">Puzzle assemblé — cliquez une pièce</div>' +
      '<div class="pz-mq-scale" data-pz-mqscale><div class="pz-mq-board" data-pz-mq></div></div></div>' +
      '<div><div class="hint" style="text-align:center;margin-bottom:.3rem">Espace d\'assemblage de l\'élève — modèle à <span data-pz-oplab>' + pdata().modelOpacity + '</span> %</div>' +
      '<div data-pz-asm></div></div>' +
      '</div></div>' +
      '</div>' +
      '<div class="dash-tabpane" data-pz-pane="score">' +
      '<div id="puzzle-scorebar" aria-label="Score et récompenses de ce puzzle"></div>' +
      '</div>' +
      '<div class="dash-tabpane" data-pz-pane="resume">' + (App.maquette && App.maquette.summaryHtml ? App.maquette.summaryHtml(App.state.tableIndex()) : '') + '</div>' +
      '</div>' +
      '</section>' +
      '</div>';

    const sb = teacherRoot.querySelector('#puzzle-scorebar');
    if (sb && App.maquette && App.maquette.renderScoreBar) App.maquette.renderScoreBar(sb, { puzzle: true, flat: true });
    /* Style général (layout, couleurs, taille du texte, coins) — v134 :
       présent en tête de TOUS les tableaux de bord. */
    const gs = teacherRoot.querySelector('#puzzle-genstyle');
    if (gs && App.maquette && App.maquette.renderGeneralStyle) App.maquette.renderGeneralStyle(gs);
    drawTeacherMaquette();
    applyPzTabs();
  }

  function onTeacherInput(e) {
    /* v143 : les champs colorés / numériques ne réagissent qu'à la
       VALIDATION (change) — réagir à chaque cran reconstruisait le panneau
       sous la main du prof (curseur d'opacité qui décroche, sélecteur de
       couleur qui se referme, saisie qui perd le focus). Seul le curseur
       d'opacité suit en direct, sans rien reconstruire. */
    const styleEl = e.target.closest('[data-pz-style]');
    if (styleEl) {
      if (e.type === 'input') return;
      const L = layout();
      L[styleEl.dataset.pzStyle] = styleEl.value;
      App.state.persist();
      return;
    }
    const nobg = e.target.closest('[data-pz-nobg]');
    if (nobg) {
      if (e.type === 'input') return;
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
      if (key === 'modelOpacity') {
        const v = Math.min(100, Math.max(0, Math.round(Number(setEl.value) || 0)));
        p.modelOpacity = v;
        const gh = teacherRoot && teacherRoot.querySelector('.pz-mq-ghost');
        if (gh) gh.style.opacity = String(v / 100);
        const ol = teacherRoot && teacherRoot.querySelector('[data-pz-oplab]');
        if (ol) ol.textContent = String(v);
        const lab = setEl.nextElementSibling;
        if (lab) lab.textContent = v + ' %';
        if (e.type === 'change') App.state.persist();
        return;
      }
      if (e.type === 'input') return;
      if (key === 'allowPreview' || key === 'showShapes') { p[key] = setEl.checked; App.state.persist(); return; }
      const v = Number(setEl.value);
      if (key === 'cols' || key === 'rows') {
        p[key] = Math.max(2, Math.min(6, Math.round(v) || 4));
        delete sessions[App.state.tableIndex()];   // la découpe change : nouvelle partie
        mqSel = null;
        if (p.pieceFx) delete p.pieceFx;           // la grille change : les fonctions des pièces n'ont plus de sens
      } else if (key === 'minutes') {
        p[key] = Math.max(0, Math.round(v) || 0);
        const s = sessions[App.state.tableIndex()];
        if (s && !s.started) { s.timerOn = p[key] > 0; s.remainMs = p[key] * 60000; }
      } else {
        p[key] = Math.max(0, v || 0);
      }
      App.state.persist();
      if (key === 'cols' || key === 'rows') renderTeacher();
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
    const olBtn = e.target.closest('[data-pz-outline]');
    if (olBtn) {
      const v = olBtn.dataset.pzOutline;
      const p0 = pdata();
      if (v === 'dark' || v === 'light') p0.outline = v; else delete p0.outline;
      App.state.persist();
      renderTeacher();
      return;
    }
    const mqHost = e.target.closest('[data-pz-mq]');
    if (mqHost) { onMaquetteClick(e, mqHost); return; }
    const cutBtn = e.target.closest('[data-pz-cut]');
    if (cutBtn) {
      const p = pdata();
      p.cut = cutBtn.dataset.pzCut === 'grid' ? 'grid' : 'jigsaw';
      mqSel = null;
      if (p.pieceFx) delete p.pieceFx;
      delete sessions[App.state.tableIndex()];     // la découpe change : nouvelle partie
      App.state.persist();
      renderTeacher();
    }
  }


  /* =========================================================
     v143 — MAQUETTE DE L'ÉLÈVE (espace prof) : le puzzle assemblé, dont
     chaque pièce est sélectionnable pour lui attribuer des fonctions à la
     pose (points bonus, fenêtre avec contenu et/ou questions).
     ========================================================= */
  let mqImgEl = null;
  let mqSel = null;
  function mqImage(p) {
    if (!p.img) return null;
    const url = msrc(p.img);
    /* Après un rechargement de la page l'adresse « media: » n'est pas encore
       résolue : on ne garde l'image en cache que si son adresse l'est. */
    if (mqImgEl && mqImgEl.__src === p.img && mqImgEl.__url === url) return mqImgEl;
    const im = new Image();
    im.__src = p.img;
    im.__url = url;
    im.onload = () => {
      if (p.__imgW !== im.naturalWidth || p.__imgH !== im.naturalHeight) {
        p.__imgW = im.naturalWidth; p.__imgH = im.naturalHeight;
      }
      if (teacherRoot && !teacherRoot.hidden) drawTeacherMaquette();
    };
    if (url) im.src = url;
    mqImgEl = im;
    return im;
  }

  function drawTeacherMaquette() {
    if (!teacherRoot) return;
    const host = teacherRoot.querySelector('[data-pz-mq]');
    const wrap = teacherRoot.querySelector('[data-pz-mqscale]');
    if (!host || !wrap) return;
    const p = pdata();
    if (!p.img) {
      host.style.cssText = '';
      host.innerHTML = '<p class="hint">⚠ Chargez d\u2019abord l\u2019image du puzzle pour voir la maquette.</p>';
      wrap.style.height = '';
      return;
    }
    const im = mqImage(p);
    const g = computeGeometry(p);
    const edges = computeEdges(g, p.cut || 'jigsaw');
    const sess = { g, edges, imgEl: im };
    const k = Math.min(1, 280 / g.boardW);   // maquette réduite (50 %)
    const L = layout();
    host.style.cssText = 'position:relative;width:' + g.boardW + 'px;height:' + g.boardH + 'px;' +
      'transform:scale(' + k + ');transform-origin:top left;cursor:pointer;' +
      (L.boardBg ? 'background:' + L.boardBg + ';' : '') + 'outline:1px dashed #94a3b8';
    wrap.style.height = (g.boardH * k) + 'px';
    wrap.style.width = (g.boardW * k) + 'px';
    wrap.style.margin = '0 auto';              // centrée dans la fenêtre
    wrap.style.position = 'relative';
    wrap.style.overflow = 'visible';
    const fx = fxMap();
    let html = '';
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        html += '<canvas class="pz-mq-piece" data-r="' + r + '" data-c="' + c + '" style="position:absolute;pointer-events:none;' +
          'left:' + (c * g.pw - g.T) + 'px;top:' + (r * g.ph - g.T) + 'px"></canvas>';
        const f = fx[r + ',' + c];
        if (f) {
          const lab = (Number(f.bonus) > 0 ? '+' + fmtPts(f.bonus) : '') + (f.step ? (Number(f.bonus) > 0 ? ' ' : '') + '\u2753' : '');
          html += '<span class="pz-mq-fx" style="position:absolute;pointer-events:none;left:' + (c * g.pw + g.pw / 2) + 'px;top:' + (r * g.ph + g.ph / 2) +
            'px;transform:translate(-50%,-50%);background:#2563eb;color:#fff;border-radius:999px;padding:.1rem .5rem;font-size:' +
            Math.max(12, Math.round(Math.min(g.pw, g.ph) * 0.2)) + 'px;box-shadow:0 1px 4px rgba(0,0,0,.4)">\u2699 ' + esc(lab) + '</span>';
        }
      }
    }
    if (mqSel) {
      const rc = mqSel.split(',').map(Number);
      if (!(rc[0] >= 0 && rc[0] < g.rows && rc[1] >= 0 && rc[1] < g.cols)) { mqSel = null; }
    }
    if (mqSel) {
      const rc = mqSel.split(',').map(Number);
      html += '<div class="pz-mq-sel" style="position:absolute;pointer-events:none;left:' + (rc[1] * g.pw) + 'px;top:' + (rc[0] * g.ph) +
        'px;width:' + g.pw + 'px;height:' + g.ph + 'px;border:3px solid #f59e0b;box-sizing:border-box"></div>';
    }
    host.innerHTML = html;
    host.querySelectorAll('.pz-mq-piece').forEach((cv) => {
      drawPiece(cv, sess, { r: Number(cv.dataset.r), c: Number(cv.dataset.c) });
    });
    /* Espace d'assemblage tel que l'élève le verra : cadre (fond, contour) et
       modèle en filigrane à l'opacité réglée — mise à jour en direct. */
    const asm = teacherRoot.querySelector('[data-pz-asm]');
    if (asm) {
      const url = msrc(p.img);
      asm.style.cssText = 'position:relative;margin:0 auto;width:' + (g.boardW * k) + 'px;height:' + (g.boardH * k) + 'px';
      asm.innerHTML =
        '<div class="pz-mq-asm" style="position:absolute;left:0;top:0;width:' + g.boardW + 'px;height:' + g.boardH + 'px;' +
        'overflow:hidden;border-radius:10px;transform:scale(' + k + ');transform-origin:top left;' +
        zoneStyle('boardBg', 'boardBorderW', 'boardBorderC', 'boardBorderS') + '">' +
        (url ? '<img class="pz-ghost pz-mq-ghost" src="' + esc(url) + '" alt="" style="position:absolute;left:0;top:0;width:' + g.boardW +
          'px;height:' + g.boardH + 'px;pointer-events:none;opacity:' + ghostOpacity() + '" draggable="false">' : '') +
        (p.showShapes ? '<canvas class="pz-shapes" style="position:absolute;left:0;top:0;pointer-events:none;width:' + g.boardW + 'px;height:' + g.boardH + 'px"></canvas>' : '') +
        '<span class="pz-zone-label">Espace d\u2019assemblage</span></div>';
      drawShapes(sess, teacherRoot);
    }
  }

  function onMaquetteClick(e, host) {
    const p = pdata();
    if (!p.img) return;
    const g = computeGeometry(p);
    const rect = host.getBoundingClientRect();
    const k = rect.width ? rect.width / g.boardW : 1;
    const x = (e.clientX - rect.left) / (k || 1);
    const y = (e.clientY - rect.top) / (k || 1);
    const c = Math.min(g.cols - 1, Math.max(0, Math.floor(x / g.pw)));
    const r = Math.min(g.rows - 1, Math.max(0, Math.floor(y / g.ph)));
    mqSel = r + ',' + c;
    drawTeacherMaquette();
    openPieceEditor(r, c);
  }

  const FX_KINDS = [['richtext', 'Texte enrichi (indice, consigne\u2026)'], ['image', 'Image'], ['audio', 'Son'],
                    ['video', 'Vid\u00e9o'], ['url', 'Page web']];
  function openPieceEditor(r, c) {
    const T = App.teacher;
    if (!T || !T.valueFieldsetHtml || !T.questionsBlockHtml || !App.modal) {
      alert('\u00c9diteur indisponible : rechargez la page (Ctrl+F5).');
      return;
    }
    const p = pdata();
    const key = r + ',' + c;
    const fx = (p.pieceFx && p.pieceFx[key]) || {};
    const st = fx.step || null;
    const fk = 'pzfx';
    const kindLabel = (st && (FX_KINDS.filter((x) => x[0] === st.kind)[0] || [])[1]) || '';
    const bonusBlock =
      '<fieldset class="module-fieldset"><legend>Points bonus \u00e0 la pose</legend>' +
      '<label class="inline" style="gap:.45rem"><input type="checkbox" id="pzfx-bonus-on"' + (Number(fx.bonus) > 0 ? ' checked' : '') + '> Accorder des points bonus quand cette pi\u00e8ce est bien pos\u00e9e</label> ' +
      '<input type="number" id="pzfx-bonus" min="0.5" step="0.5" style="width:5rem" value="' + (Number(fx.bonus) > 0 ? esc(String(fx.bonus)) : '1') + '"> pt</fieldset>';
    let stepBlock;
    if (st) {
      stepBlock =
        '<fieldset class="module-fieldset"><legend>Fen\u00eatre \u00e0 la pose \u2014 ' + esc(kindLabel) + '</legend>' +
        '<div class="field"><label for="pzfx-label">Titre de la fen\u00eatre (facultatif)</label>' +
        '<input id="pzfx-label" type="text" value="' + esc(st.label || '') + '"></div>' +
        T.valueFieldsetHtml(st.kind, st.data, fk, 'Contenu') +
        T.questionsBlockHtml('pzfx-q', st.questions, { rewards: true, rewardsValue: st.qRewards, label: 'Poser des questions dans cette fen\u00eatre' }) +
        '<button type="button" class="btn link danger" id="pzfx-del-step">Retirer la fen\u00eatre</button></fieldset>';
    } else {
      stepBlock =
        '<fieldset class="module-fieldset"><legend>Fen\u00eatre \u00e0 la pose</legend>' +
        '<p class="hint">Quand l\u2019\u00e9l\u00e8ve pose cette pi\u00e8ce au bon endroit, une fen\u00eatre s\u2019ouvre : indice, image, son, vid\u00e9o ou page web, avec ou sans questions (compt\u00e9es dans le score).</p>' +
        '<div class="inline" style="gap:.5rem"><select id="pzfx-kind">' +
        FX_KINDS.map((x) => '<option value="' + x[0] + '">' + esc(x[1]) + '</option>').join('') +
        '</select><button type="button" class="btn" id="pzfx-add-step">Ajouter une fen\u00eatre</button></div></fieldset>';
    }
    App.modal.open({
      title: 'Pi\u00e8ce (ligne ' + (r + 1) + ', colonne ' + (c + 1) + ') \u2014 fonctions \u00e0 la pose',
      html:
        '<form id="pzfx-form" novalidate onsubmit="return false">' + bonusBlock + stepBlock +
        '<div class="form-actions"><button type="button" class="btn primary" id="pzfx-save">Enregistrer</button>' +
        '<button type="button" class="btn" id="pzfx-clear">Retirer toute fonction</button>' +
        '<button type="button" class="btn" data-close>Annuler</button></div></form>'
    });
    const $ = (id) => document.getElementById(id);
    const form = $('pzfx-form');
    if (st) {
      if (T.valueBind && form) T.valueBind(form);
      if (T.bindQuestions) T.bindQuestions('pzfx-q');
    }
    const readBonus = () => {
      const on = $('pzfx-bonus-on');
      const v = Math.round((Number($('pzfx-bonus').value) || 0) * 2) / 2;
      return (on && on.checked && v > 0) ? v : 0;
    };
    const addBtn = $('pzfx-add-step');
    if (addBtn) addBtn.addEventListener('click', () => {
      const kind = $('pzfx-kind').value;
      const type = App.schema.Types[kind];
      const bonus = readBonus();
      p.pieceFx = p.pieceFx || {};
      const next = { step: { id: App.utils.uid('pzs'), kind, role: 'transition', label: '', data: type.createEmpty(), qRewards: 'correct' } };
      if (bonus) next.bonus = bonus;
      p.pieceFx[key] = next;
      App.modal.close();
      openPieceEditor(r, c);
    });
    const delStep = $('pzfx-del-step');
    if (delStep) delStep.addEventListener('click', () => {
      const bonus = readBonus();
      if (bonus) p.pieceFx[key] = { bonus }; else if (p.pieceFx) delete p.pieceFx[key];
      App.modal.close();
      openPieceEditor(r, c);
    });
    $('pzfx-clear').addEventListener('click', () => {
      if (p.pieceFx) { delete p.pieceFx[key]; if (!Object.keys(p.pieceFx).length) delete p.pieceFx; }
      App.state.persist();
      App.modal.close();
    });
    $('pzfx-save').addEventListener('click', () => {
      const out = {};
      const bonus = readBonus();
      if (bonus) out.bonus = bonus;
      if (st) {
        const type = App.schema.Types[st.kind];
        const data = App.schema.buildPayload(st.kind, T.valueCollect(st.kind, fk));
        const qOn = $('q-on-pzfx-q');
        const qs = (qOn && qOn.checked && T.collectQuestions) ? T.collectQuestions('pzfx-q') : [];
        if (!type.validate(data) && !qs.length) {
          alert('La fen\u00eatre est vide : ajoutez un contenu ou des questions, ou retirez-la.');
          return;
        }
        const rw = $('q-rewards-pzfx-q');
        const lab = $('pzfx-label');
        out.step = { id: st.id, kind: st.kind, role: 'transition', label: lab ? lab.value.trim() : '', data, qRewards: rw ? rw.value : 'correct' };
        if (qs.length) out.step.questions = qs;
      }
      p.pieceFx = p.pieceFx || {};
      if (out.bonus || out.step) p.pieceFx[key] = out; else delete p.pieceFx[key];
      if (!Object.keys(p.pieceFx).length) delete p.pieceFx;
      App.state.persist();
      App.modal.close();
    });
  }

  /* Bouton « ❓ Questions » du titre : questions attachées aux pièces. */
  P.openQuestionsOverview = function () {
    if (!App.fx) return;
    const fx = fxMap();
    const entries = Object.keys(fx).map((key) => {
      const rc = key.split(',').map(Number);
      return { label: 'Pi\u00e8ce (ligne ' + (rc[0] + 1) + ', colonne ' + (rc[1] + 1) + ')', fx: fx[key], edit: () => openPieceEditor(rc[0], rc[1]) };
    });
    App.fx.openOverview({ entries, how: 'Dans l\u2019onglet Maquette, cliquez sur une pi\u00e8ce pour lui attribuer une fen\u00eatre et des questions.' });
  };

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
      '<div class="pz-zone pz-tray" style="left:' + g.trayX + 'px;top:' + g.trayY + 'px;width:' + g.trayW + 'px;height:' + g.trayH + 'px;' + zoneStyle('piecesBg', 'piecesBorderW', 'piecesBorderC', 'piecesBorderS') + '">' +
      '<span class="pz-zone-label">Pièces — molette ou ← → pour tourner</span></div>' +
      /* Espace d'assemblage (à droite) + modèle en filigrane */
      '<div class="pz-zone pz-board" style="left:' + g.bx + 'px;top:' + g.by + 'px;width:' + g.boardW + 'px;height:' + g.boardH + 'px;' + zoneStyle('boardBg', 'boardBorderW', 'boardBorderC', 'boardBorderS') + '">' +
      (p.img ? '<img class="pz-ghost" src="' + esc(msrc(p.img)) + '" alt="" style="width:' + g.boardW + 'px;height:' + g.boardH + 'px;opacity:' + (s.completed ? 1 : ghostOpacity()) + '" draggable="false">' : '') +
      (p.showShapes ? '<canvas class="pz-shapes" style="position:absolute;left:0;top:0;pointer-events:none;width:' + g.boardW + 'px;height:' + g.boardH + 'px"></canvas>' : '') +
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
    drawShapes(s);
    fitWorkspace();
  }

  /* v143 : forme des pièces tracée sur le plateau réponse (option du prof). */
  function drawShapes(s, rootEl) {
    const rt = rootEl || studentRoot;
    if (!rt || !CANVAS_OK) return;
    const cv = rt.querySelector('.pz-shapes');
    if (!cv) return;
    const g = s.g;
    cv.width = Math.ceil(g.boardW * pxRatio);
    cv.height = Math.ceil(g.boardH * pxRatio);
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(pxRatio, 0, 0, pxRatio, 0, 0);
    ctx.clearRect(0, 0, g.boardW, g.boardH);
    const fa = outlineAlphaOf(s);
    if (fa <= 0) return;
    ctx.globalAlpha = fa;
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = outlineLight(s.imgEl) ? 'rgba(255,255,255,.75)' : 'rgba(15,23,42,.5)';
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        ctx.save();
        ctx.translate(c * g.pw, r * g.ph);
        buildPath(ctx, g, s.edges, r, c);
        ctx.stroke();
        ctx.restore();
      }
    }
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
      /* Place restante dans la fenêtre sous la barre du puzzle (et non plus
         72 % de la hauteur) ; l'espace de jeu S'AGRANDIT autant que possible
         (plus de plafond à 100 %) : pièces et zone d'assemblage grossissent
         ensemble, proportions gardées. */
      const top = wrap.getBoundingClientRect().top || 0;
      const availH = Math.max(320, (window.innerHeight || 800) - top - 16);
      let ses = getSession();
      /* Partie pas encore commencée et format de fenêtre très différent de celui
         utilisé pour la mise en page : on la recompose (pièces redistribuées). */
      if (!ses.started && ses.g && Math.abs(currentAspect() - ses.g.aspect) / ses.g.aspect > 0.1 && !ses.__refit) {
        delete sessions[App.state.tableIndex()];
        ses = getSession();
        ses.__refit = true;
        renderStudent();
        return;
      }
      const g = ses.g;
      const k = availW > 0 ? Math.max(0.2, Math.min(3, availW / g.WS_W, availH / g.WS_H)) : 1;
      ws.style.transformOrigin = 'top left';
      ws.style.transform = 'scale(' + k + ')';
      /* La feuille de style centre la boîte NON agrandie (justify-content:center) :
         dès que l'espace de jeu est agrandi, il débordait donc à droite et
         se faisait couper. On aligne à gauche et on centre par la marge. */
      wrap.style.justifyContent = 'flex-start';
      ws.style.marginLeft = Math.max(0, Math.floor((availW - g.WS_W * k) / 2)) + 'px';
      wrap.style.height = (g.WS_H * k) + 'px';
      wrap.style.overflow = 'visible';
      /* Pièces nettes : résolution des canvas proportionnelle à l'agrandissement. */
      const need = Math.min(4, Math.max(2, Math.ceil(k * (window.devicePixelRatio || 1))));
      if (need !== pxRatio) {
        pxRatio = need;
        const s = getSession();
        redrawAll(s);
        drawShapes(s);
      }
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
      const malus = Math.max(0, Number(p.previewMalus) || 0);
      if (malus > 0 && !window.confirm('Revoir le modèle te coûte ' + fmtPts(malus) + ' point' + (malus > 1 ? 's' : '') + '. Continuer ?')) return;
      s.previewCount = (s.previewCount || 0) + 1;
      App.modal.open({
        title: 'Modèle à reconstituer' + (s.timerOn ? ' — le chrono tourne toujours ⏱' : ''),
        html: (p.img ? '<div class="pz-intro"><img class="pz-intro-img" src="' + esc(msrc(p.img)) + '" alt="Modèle"></div>'
                     : '<p class="hint">(aucune image)</p>') +
          (malus > 0 ? '<p class="hint">Malus : −' + esc(fmtPts(malus)) + ' pt (modèle revu ' + s.previewCount + ' fois)</p>' : '') +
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
  /* Les flèches ← → doivent fonctionner SANS que la pièce ait le focus clavier
     (un canvas n'est pas focalisable : l'événement partait vers <body>) :
     écoute au niveau du document, limitée à la vue élève du puzzle. */
  if (!P.__kbBound) {
    P.__kbBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (!studentRoot || !document.body.contains(studentRoot)) return;
      if (!document.body.classList.contains('student-mode')) return;
      if (!App.state.docType || App.state.docType() !== 'puzzle') return;
      const t = e.target;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (document.querySelector('#modal-root .modal')) return;
      onKeyDown(e);
    });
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
