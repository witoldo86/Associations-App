/* js/state.js */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.state = 142;
  const App = window.App;

  App.state = {
    data: { version: 2, updated: 0, config: null, rows: [] },
    _listeners: [],

    init() {
      this.data = App.storage.load();
      if (!this.data.config) this.data.config = App.schema.defaultConfig();
      if (!Array.isArray(this.data.rows)) this.data.rows = [];
      this._normalize();
      // Au démarrage, toujours atterrir sur le tableau 1 : le tableau
      // affiché n'est qu'un état de consultation, pas quelque chose à
      // mémoriser d'une ouverture à l'autre. On CHARGE le tableau 1 dans
      // le miroir (et non l'inverse : _syncCurrent recopie le miroir
      // vers tables[] et écraserait le tableau 1 avec le dernier consulté).
      this.data.tableIndex = 0;
      this._ensureTables();
      const t0 = this.data.tables[0];
      if (t0) {
        if (t0.config) this.data.config = t0.config;
        if (Array.isArray(t0.rows)) this.data.rows = t0.rows;
      }
      this._syncCurrent();
      // Si une hydratation média est possible, l'écriture initiale peut
      // encore contenir des fichiers intégrés : on ne showAlert pas tout de suite.
      const saved = this.persist(this._canHydrate() ? { quiet: true } : null);
      if (!this._canHydrate()) return;
      const self = this;
      App.media.hydrate(this.data)
        .then((changed) => (App.media.compact ? App.media.compact(this.data) : Promise.resolve(0))
          .then((n) => changed || n > 0))
        .then((changed) => {
          if (changed) { self._touch(); }
          if (changed || !saved) self.persist();
        })
        .catch((e) => { console.warn('[state] rangement des médias impossible', e); });
    },

    _canHydrate() {
      return !!(App.media && App.media.available && typeof App.media.hydrate === 'function');
    },

    _normalize() {
      /* Séquence multi-types : chaque tableau porte son type (migration
         idempotente dans _ensureTables) ; data.docType n'est plus qu'un
         miroir du type du tableau courant. */
      this._ensureTables();
      this._normalizeTri();
      this._normalizeCourse();

      const cfg = this.data.config;
      /* Score : modes valides — associations (barre « Score & récompenses »)
         et questions (barème du prof / 1 point par question / hors score). */
      if (!cfg.scoring || typeof cfg.scoring !== 'object') cfg.scoring = {};
      if (['all-or-nothing','pairs','weighted'].indexOf(cfg.scoring.mode) === -1) cfg.scoring.mode = 'all-or-nothing';
      if (['points','one','off'].indexOf(cfg.scoring.questions) === -1) cfg.scoring.questions = 'points';
      /* Papier peint (v143) : propre au tableau (use = 'common' | 'own' | 'none'). */
      cfg.wallpaper = this._cleanWallpaper(cfg.wallpaper, true);
      /* Chrono (v143) : compte à rebours pour TOUTES les activités. */
      const ch0 = cfg.scoring.chrono;
      cfg.scoring.chrono = { on: !!(ch0 && ch0.on), sec: Math.max(0, Math.min(10800, Math.round(Number(ch0 && ch0.sec) || 0))) };
      /* Bonus de temps (v134) : plusieurs possible — si l'exercice est
         terminé en ≤ sec secondes, le total gagne `pts` points (qui
         déclenchent les récompenses visuelles comme les autres points). */
      if (cfg.scoring.timeBonuses !== undefined) {
        if (Array.isArray(cfg.scoring.timeBonuses)) {
          cfg.scoring.timeBonuses = cfg.scoring.timeBonuses
            .map((b) => ({
              id: String((b && b.id) || App.utils.uid('tb')),
              sec: Math.max(5, Math.round(Number(b && b.sec) || 0)),
              pts: Math.max(0, Math.round((Number(b && b.pts) || 0) * 2) / 2)
            }))
            .filter((b) => b.sec > 0 && b.pts > 0);
          if (!cfg.scoring.timeBonuses.length) delete cfg.scoring.timeBonuses;
        } else { delete cfg.scoring.timeBonuses; }
      }
      cfg.modules = cfg.modules.filter((m) => App.schema.kindExists(m.kind));
      /* v139 : ordre des bacs des RÉSERVES (layout.poolOrder) — nettoyé :
         ids inconnus retirés, modules manquants ajoutés à la fin, clé
         supprimée si l'ordre égale l'ordre naturel des modules. */
      if (cfg.layout && cfg.layout.poolOrder !== undefined) {
        if (Array.isArray(cfg.layout.poolOrder)) {
          const ids = cfg.modules.filter((m) => m.role === 'associate').map((m) => String(m.id));
          const po = [];
          cfg.layout.poolOrder.map(String).forEach((x) => {
            if (ids.indexOf(x) !== -1 && po.indexOf(x) === -1) po.push(x);
          });
          ids.forEach((x) => { if (po.indexOf(x) === -1) po.push(x); });
          if (po.length && po.join('|') !== ids.join('|')) cfg.layout.poolOrder = po;
          else delete cfg.layout.poolOrder;
        } else { delete cfg.layout.poolOrder; }
      }
      /* Garde-fou : jamais de maquette sans module à associer — SAUF pour une
         activité créée « vierge » (emptyMaquette) : le prof compose sa maquette
         lui-même, sans rien avoir à effacer d'abord. */
      if (!cfg.modules.some((m) => m.role === 'associate')) {
        if (!cfg.emptyMaquette) cfg.modules.push.apply(cfg.modules, App.schema.defaultConfig().modules);
      } else if (cfg.emptyMaquette) {
        delete cfg.emptyMaquette;
      }
      // Disposition : zone des modules informatifs (migration de l'ancien réglage global infoSide)
      const legacySide = cfg.layout && cfg.layout.infoSide;
      cfg.modules.forEach((m) => {
        if (m.role === 'informative') {
          if (!['left', 'right', 'hidden'].includes(m.zone)) {
            m.zone = legacySide === 'left' ? 'left' : (legacySide === 'none' ? 'hidden' : 'right');
          }
          if (m.infoMode !== 'title') m.infoMode = 'full';
          if (m.role !== 'associate' && m.data == null) m.data = null; // garde la clé propre
        } else {
          delete m.zone;
          delete m.data;
        }
      });

      /* Modules informatifs : UN SEUL contenu par module (indépendant des lignes).
         Les anciennes données par ligne (imports v1/v2) sont fusionnées au mieux. */
      const mergeInfo = (m) => {
        const type = App.schema.Types[m.kind];
        if (!type) return;
        if (m.data != null && type.validate(m.data)) {
          if (m.data && typeof m.data === 'object' && typeof m.data.html === 'string') {
            m.data.html = App.utils.sanitizeRich(m.data.html);
          }
          return;
        }
        const valid = this.data.rows
          .map((r) => (r.cells && r.cells[m.id] != null)
            ? App.schema.coerceValue(m.kind, r.cells[m.id]) : null)
          .filter((v) => v != null && type.validate(v));
        if (!valid.length) { m.data = type.createEmpty(); return; }
        if (m.kind === 'richtext') {
          const withTitle = valid.find((v) => v.title && String(v.title).trim());
          m.data = { title: String((withTitle && withTitle.title) || ''),
                     html: App.utils.sanitizeRich(valid.map((v) => String(v.html || '')).filter(Boolean).join('')) };
        } else if (m.kind === 'text') {
          m.data = valid.join('\n');
        } else if (m.kind === 'audio' || m.kind === 'video' || m.kind === 'url') {
          const html = App.utils.sanitizeRich(valid.map((v) => String(v.html || '')).filter(Boolean).join(''));
          m.data = { src: valid[0].src || '', caption: valid[0].caption || '', html };
        } else {
          m.data = valid[0];
        }
      };
      cfg.modules.forEach((m) => { if (m.role === 'informative') mergeInfo(m); });
      cfg.layout = Object.assign({}, cfg.layout);
      delete cfg.layout.infoSide;
      if (['bottom', 'left', 'right'].indexOf(cfg.layout.poolsSide) === -1) cfg.layout.poolsSide = 'top';
      cfg.theme = App.theme.resolve(cfg.theme);
      if (cfg.themeOwn !== undefined) cfg.themeOwn = !!cfg.themeOwn;
      /* Navigation propre à l'activité : 'on' / 'off' par bouton (absent = suit le parcours). */
      if (cfg.nav && typeof cfg.nav === 'object') {
        const nn = {};
        ['prev', 'next', 'save', 'reset'].forEach((k) => { if (cfg.nav[k] === 'on' || cfg.nav[k] === 'off') nn[k] = cfg.nav[k]; });
        if (Object.keys(nn).length) cfg.nav = nn; else delete cfg.nav;
      } else delete cfg.nav;

      // Consigne enrichie : on ne fait confiance au HTML reçu (import)
      // que s'il contient des balises ; sinon le texte brut garde ses sauts de ligne.
      if (typeof cfg.subtitle === 'string' && /<[a-z!/]/i.test(cfg.subtitle)) {
        cfg.subtitle = App.utils.sanitizeRich(cfg.subtitle);
      }

      // Modale de consignes au démarrage : option PAR tableau (config.intro
      // = { on, html: { title, html } }) — contenu enrichi jamais cru sur
      // parole. Disparaît si l'option est décochée et le contenu vide.
      if (cfg.intro && typeof cfg.intro === 'object') {
        const it = cfg.intro;
        const h = (it.html && typeof it.html === 'object') ? it.html : {};
        it.on = !!it.on;
        it.html = {
          title: typeof h.title === 'string' ? App.utils.sanitizeRich(h.title) : '',
          html: typeof h.html === 'string' ? App.utils.sanitizeRich(h.html) : ''
        };
        /* Couleur d'étiquette (bandeau) et fond du contenu : conservés (validés). */
        if (typeof h.titleColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(h.titleColor)) it.html.titleColor = h.titleColor;
        if (typeof h.contentBg === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(h.contentBg)) it.html.contentBg = h.contentBg;
        if (!it.on && !it.html.title && !it.html.html) delete cfg.intro;
      } else if (cfg.intro !== undefined) {
        delete cfg.intro;
      }

      // Questions des fenêtres de visualisation : HTML importé jamais cru sur parole.
      cfg.modules.forEach((m) => {
        if (!Array.isArray(m.questions)) return;
        m.questions = m.questions.filter((q) => q && typeof q === 'object');
        m.questions.forEach((q) => {
          q.html = App.utils.sanitizeRich(String(q.html || ''));
          q.type = q.type === 'choice' ? 'choice' : 'simple';
          q.expected = q.expected != null ? String(q.expected) : '';
          q.points = Math.max(0, Number(q.points) || 1);
          if (Array.isArray(q.options)) {
            q.options = q.options.map((o) => ({
              text: (o && o.text != null) ? String(o.text) : '',
              correct: !!(o && o.correct)
            }));
          } else q.options = [];
        });
      });

      // Questions propres aux éléments d'une ligne : HTML importé assaini aussi.
      this.data.rows.forEach((r) => {
        if (!r.questions || typeof r.questions !== 'object') { delete r.questions; return; }
        Object.keys(r.questions).forEach((mid) => {
          if (!Array.isArray(r.questions[mid])) { delete r.questions[mid]; return; }
          r.questions[mid] = r.questions[mid].filter((q) => q && typeof q === 'object');
          r.questions[mid].forEach((q) => {
            q.html = App.utils.sanitizeRich(String(q.html || ''));
            q.type = q.type === 'choice' ? 'choice' : 'simple';
            q.expected = q.expected != null ? String(q.expected) : '';
            q.points = Math.max(0, Number(q.points) || 1);
            if (Array.isArray(q.options)) {
              q.options = q.options.map((o) => ({
                text: (o && o.text != null) ? String(o.text) : '',
                correct: !!(o && o.correct)
              }));
            } else q.options = [];
          });
          if (!r.questions[mid].length) delete r.questions[mid];
        });
        if (!Object.keys(r.questions).length) delete r.questions;
      });

      // Étapes de transition (enchaînements de tableaux) : pseudo-modules
      // HORS config — type connu, données coercées, questions assainies.
      const sanQuestion = (q) => {
        q.html = App.utils.sanitizeRich(String(q.html || ''));
        q.type = q.type === 'choice' ? 'choice' : 'simple';
        q.expected = q.expected != null ? String(q.expected) : '';
        q.points = Math.max(0, Number(q.points) || 1);
        if (Array.isArray(q.options)) {
          q.options = q.options.map((o) => ({
            text: (o && o.text != null) ? String(o.text) : '',
            correct: !!(o && o.correct)
          }));
        } else q.options = [];
      };
      const TR_KINDS = ['image', 'audio', 'video', 'richtext', 'url'];
      if (!Array.isArray(this.data.transitions)) this.data.transitions = [];
      const cleanSteps = (list) => (!Array.isArray(list) ? [] :
        list.filter((s) => s && typeof s === 'object' && TR_KINDS.indexOf(s.kind) !== -1)
            .map((s) => {
              const type = App.schema.Types[s.kind];
              const st = {
                id: String(s.id || App.utils.uid('st')),
                kind: s.kind,
                role: 'transition',
                label: String(s.label || ''),
                data: type.validate(s.data) ? s.data : type.createEmpty()
              };
              if (st.data && typeof st.data === 'object' && typeof st.data.html === 'string') {
                st.data.html = App.utils.sanitizeRich(st.data.html);
              }
              if (Array.isArray(s.questions)) {
                st.questions = s.questions.filter((q) => q && typeof q === 'object');
                st.questions.forEach(sanQuestion);
                if (!st.questions.length) delete st.questions;
              }
              st.qRewards = ['correct', 'answer', 'none'].indexOf(s.qRewards) !== -1 ? s.qRewards : 'correct';
              return st;
            }));
      this.data.transitions = this.data.transitions.map(cleanSteps);
      /* v143 : transition entre le DERNIER tableau et la fenêtre finale. */
      this.data.finalTransition = cleanSteps(this.data.finalTransition);

      // Textes enrichis : cartels, plus les présentations des son/vidéo/page web
      const rich = cfg.modules.filter((m) =>
        m.kind === 'richtext' || m.kind === 'audio' || m.kind === 'video' || m.kind === 'url');
      this.data.rows.forEach((r) => {
        if (!r.cells || typeof r.cells !== 'object') r.cells = {};
        cfg.modules.forEach((m) => {
          if (!(m.id in r.cells)) r.cells[m.id] = App.schema.Types[m.kind].createEmpty();
          else r.cells[m.id] = App.schema.coerceValue(m.kind, r.cells[m.id]);
        });
        // Données importées (JSON, data.js) : on ne fait jamais confiance au HTML reçu
        rich.forEach((m) => {
          const v = r.cells[m.id];
          if (v && typeof v.html === 'string') v.html = App.utils.sanitizeRich(v.html);
        });
      });
    },

    /* =========================================================
       EXERCICE DE TRI — données et accès
       ========================================================= */
    _normalizeTri() {
      if (!this.data.tri || typeof this.data.tri !== 'object') {
        this.data.tri = App.schema.defaultTri();
      }
      const tr = this.data.tri;
      tr.title = String(tr.title || 'Atelier de tri');
      tr.subtitle = typeof tr.subtitle === 'string' ? App.utils.sanitizeRich(String(tr.subtitle)) : '';
      /* Disposition de l'exercice : position de la zone de mélange par
         rapport aux bacs (choix du prof). 'top' = mélange au-dessus (défaut). */
      tr.layoutMix = ['top', 'bottom', 'left', 'right'].indexOf(tr.layoutMix) !== -1
        ? tr.layoutMix : 'top';
      if (!Array.isArray(tr.bins)) tr.bins = [];
      tr.bins = tr.bins.filter((b) => b && typeof b === 'object')
        .map((b) => {
          const nb = { id: String(b.id || App.utils.uid('b')), label: String(b.label || 'Bac') };
          /* Apparence PAR BAC (bouton 🎨 de l'atelier tri) : fond, contour
             (épaisseur, couleur, type de trait). Les bacs sans réglage
             propre suivent le réglage général de la barre « Apparence ». */
          const isCol = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v);
          if (isCol(b.color)) nb.color = b.color;
          if (b.borderW != null && Number(b.borderW) >= 1) nb.borderW = Number(b.borderW);
          if (isCol(b.borderC)) nb.borderC = b.borderC;
          if (['dashed', 'solid', 'double'].indexOf(b.borderS) !== -1) nb.borderS = b.borderS;
          return nb;
        });
      if (!Array.isArray(tr.items)) tr.items = [];
      tr.items = tr.items.filter((it) => it && it.kind && App.schema.kindExists(it.kind))
        .map((it) => {
          const type = App.schema.Types[it.kind];
          const data = type.validate(it.data) ? it.data : type.createEmpty();
          /* Données importées : jamais confiance au HTML reçu. */
          if (data && typeof data === 'object' && typeof data.html === 'string') {
            data.html = App.utils.sanitizeRich(data.html);
          }
          /* Valeur en points de l'élément (v134) : au choix du prof
             (0 = l'élément ne rapporte rien), 1 par défaut — un élément
             SANS valeur explicite (anciens documents) vaut 1. */
          const hasPts = it.pts != null && isFinite(Number(it.pts));
          const pts = hasPts ? Math.round((Number(it.pts) || 0) * 2) / 2 : 1;
          const out = { id: String(it.id || App.utils.uid('ti')), kind: it.kind, data,
                   pts: (pts >= 0 && pts <= 100) ? pts : 1 };
          /* Fenêtre et questions attachées à l'élément (js/fx.js). */
          const fxc = (App.fx && App.fx.clean) ? App.fx.clean(it.fx) : (it.fx || null);
          if (fxc) out.fx = fxc;
          return out;
        });
      /* Valeur des points (v142) : 'same' = la même valeur pour TOUS les
         éléments (réglée dans l'onglet Score, appliquée à tous à la saisie),
         'perItem' = valeur réglée sur chaque carte. Ici, on se contente de
         DÉDUIRE le mode des anciens documents (sans ptsMode) :
         personnalisation préservée si les valeurs DIFFÈRENT. Pas de forçage
         d'unanimité ici : il se fait au moment des écritures (handlers de
         la barre Score, js/maquette.js). */
      /* 'perItem' est collant (choix explicite du prof) ; en revanche un
         mode 'same' est r\u00e9\u00e9valu\u00e9 si les valeurs des \u00e9l\u00e9ments divergent. */
      if (tr.ptsMode !== 'perItem') {
        const ptsList = tr.items.map((it) => Number(it.pts));
        tr.ptsMode = ptsList.some((v) => v !== ptsList[0]) ? 'perItem' : 'same';
      }
      if (!tr.correct || typeof tr.correct !== 'object') tr.correct = {};
      const itemIds = {};
      const binIds = {};
      tr.items.forEach((it) => { itemIds[it.id] = true; });
      tr.bins.forEach((b) => { binIds[b.id] = true; });
      Object.keys(tr.correct).forEach((k) => {
        if (!itemIds[k] || !binIds[String(tr.correct[k])]) delete tr.correct[k];
      });
    },

    docType() { this._ensureTables(); return ['tri', 'quizz', 'puzzle', 'memory'].indexOf(this.data.docType) !== -1 ? this.data.docType : 'assoc'; },
    /* Navigation entre types : aller au premier tableau du type demandé.
       S'il n'existe pas et qu'on demande le tri, le créer — équivalent au
       choix « Tri » du menu « ＋ Tableau ». (Le type d'un tableau EXISTANT
       ne change jamais : il est fixé à sa création.) */
    setDocType(t) {
      this._ensureTables();
      const wantTri = (t === 'tri');
      const idx = this.data.tables.findIndex((x) => !!x && (x.type === 'tri') === wantTri);
      if (idx >= 0) { if (idx !== this.tableIndex()) this.switchTable(idx); return idx; }
      if (wantTri) { this.addTable(false, 'tri'); return this.tableIndex(); }
      return -1;
    },
    tri() { this._normalizeTri(); return this.data.tri; },
    /* Thème actif selon le type d'exercice (le tri a son propre réglage,
       valeurs par défaut tant que le prof ne l'a pas personnalisé). */
    activeTheme() {
      /* v151 : STYLE COMMUN DU PARCOURS + personnalisation par activité.
         Une activité suit le style commun (course.theme) tant que « Personnaliser le style de
         cette activité » n'est pas coché ; sinon elle utilise son propre thème (config.theme).
         Les réglages de TITRE / CONSIGNE (taille, couleur, police) restent toujours propres à
         l'activité (ils se règlent dans les fenêtres d'édition du titre et de la consigne). */
      const d = this.data;
      const t = d.tables && d.tables[this.tableIndex()];
      const cfg = (t && t.config) || d.config || {};
      const own = this.themeIsOwn(cfg);
      const mine = App.theme.resolve(cfg.theme);
      if (own) return mine;
      const out = Object.assign({}, this.courseTheme());
      ['titleSize', 'titleColor', 'subtitleSize', 'titleFont', 'subtitleFont'].forEach((k) => { out[k] = mine[k]; });
      return out;
    },
    /* L'activité courante (ou cfg) personnalise-t-elle son style ?
       Documents antérieurs : « oui » si leur thème ou leur papier peint s'écarte des valeurs par défaut. */
    themeIsOwn(cfg) {
      const c = cfg || (this.data && this.data.config) || {};
      if (typeof c.themeOwn === 'boolean') return c.themeOwn;
      const D = App.theme.DEFAULTS;
      const th = App.theme.resolve(c.theme);
      const differs = ['primary', 'bg', 'ink', 'font', 'scale', 'radius'].some((k) => String(th[k]) !== String(D[k]));
      const wu = c.wallpaper && c.wallpaper.use;
      return differs || wu === 'own' || wu === 'none';
    },
    setThemeOwn(on) {
      const c = this.data.config;
      if (!c) return;
      on = !!on;
      const was = this.themeIsOwn(c);
      c.themeOwn = on;
      if (on && !was) {
        /* Point de départ : le style commun (les réglages de titre restent ceux de l'activité). */
        const mine = App.theme.resolve(c.theme);
        const base = this.courseTheme();
        ['titleSize', 'titleColor', 'subtitleSize', 'titleFont', 'subtitleFont'].forEach((k) => { base[k] = mine[k]; });
        c.theme = base;
      }
      if (!on && c.wallpaper) c.wallpaper.use = 'common';
      this._normalize(); this._touch(); this.persist();
    },
    courseTheme() { return App.theme.resolve(this.course().theme); },
    setCourseTheme(th) {
      this.course().theme = App.theme.resolve(Object.assign({}, this.course().theme || {}, th || {}));
      this.saveCourse();
    },
    /* Titre affiché dans la barre supérieure de l'application. */
    activeTitle() {
      const d = this.data;
      if (this.docType() === 'tri') return (d.tri && d.tri.title) || '';
      if (this.docType() === 'quizz') return (d.quizz && d.quizz.title) || '';
      if (this.docType() === 'puzzle') return (d.puzzle && d.puzzle.title) || '';
      if (this.docType() === 'memory') return (d.memory && d.memory.title) || '';
      return (d.config && d.config.title) || '';
    },

    onChange(fn) { this._listeners.push(fn); },
    emit()       { this._listeners.forEach((fn) => fn(this.data)); },
    persist(opts) {
      const res = App.storage.save(this.data);
      if (!res.ok && !(opts && opts.retried) && this._canHydrate()) {
        /* Stockage plein : avant d'alerter, on range les fichiers intégrés (data: / base64)
           dans le magasin de médias (IndexedDB), puis on réécrit la version allégée.
           C'est le cas d'un import de séquence « exportée pour la classe » (médias intégrés). */
        if (!this._compacting) {
          this._compacting = true;
          const self = this;
          App.media.hydrate(this.data)
            .then((c1) => (App.media.compact ? App.media.compact(self.data) : Promise.resolve(0))
              .then((n) => c1 || n > 0))
            .then((changed) => { if (changed) self._touch(); })
            .catch((e) => { console.warn('[state] rangement des médias impossible', e); })
            .then(() => { self._compacting = false; self.persist({ retried: true }); });
        }
        this.emit();
        return false;
      }
      if (!res.ok) {
        this._storageFullCount = (this._storageFullCount || 0) + 1;
        /* Une seule alerte par séance : les tentatives de sauvegarde sont
           fréquentes (enregistrement automatique), le message ne doit pas
           bloquer le travail en boucle. */
        if (this._storageFullCount === 1) {
          alert(
            "Le stockage du navigateur est plein : vos modifications restent à l'écran, " +
            "mais ne sont plus sauvegardées.\n\n" +
            "Remède : dans l'atelier, section « Données », cliquez sur " +
            "« 🧽 Libérer de l'espace » (range les images intégrées aux textes " +
            "dans le magasin de médias du navigateur), puis exportez une sauvegarde (📦).\n\n" +
            "Les fichiers importés sont normalement rangés automatiquement (IndexedDB). " +
            "Rechargez la page et réessayez ; sinon, préférez des URL aux fichiers importés."
          );
        } else {
          console.warn('[state] écriture locale impossible (' + this._storageFullCount + 'e fois).');
        }
      } else {
        this._storageFullCount = 0;
      }
      this.emit();
      return res.ok;
    },
    /* --- Séquence de tableaux (tableau de bord « Enchaînement ») -------
       data.tables = [{type:'assoc', config, rows} | {type:'tri', tri, config, rows}, …] ;
       data.tableIndex = tableau courant ; data.transitions = [ [étapes], … ] —
       transitions[b] = écrans entre le tableau b et le tableau b+1.
       CHAQUE TABLEAU PORTE SON TYPE (associations OU tri) : la séquence peut
       mélanger les types. MIROIRS : data.config / data.rows restent LE
       tableau courant, data.tri est l'objet tri du tableau tri courant
       (référence partagée) — tous les lecteurs existants restent inchangés. */
    /* PARCOURS VIERGE : après « Tout effacer », le prof prépare un nouveau
       parcours. Tant qu'aucune activité n'a été créée (d.blank), on NE doit
       PAS recréer un tableau par défaut : l'espace prof n'affiche que les
       réglages généraux et l'enchaînement, la maquette reste vide. */
    isBlank() { return !!this.data.blank; },
    /* v143 : données du PARCOURS (niveau séquence, hors tableaux) :
       name, intro {on, html:{title,html}}, final {on, showScores, html}. */
    course() {
      const d = this.data;
      if (!d.course || typeof d.course !== 'object') d.course = {};
      if (typeof d.course.name !== 'string') d.course.name = '';
      return d.course;
    },
    setCourseName(v) {
      const c = this.course();
      c.name = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 60);
      this._touch();
      this.persist();
    },
    /* Papier peint : réglages assainis (image, opacités, mode d'affichage). */
    _cleanWallpaper(w, withUse) {
      const o = (w && typeof w === 'object') ? w : {};
      const img = (typeof o.img === 'string' && /^(https?:\/\/|data:image\/|media:)/i.test(o.img.trim())) ? o.img.trim() : '';
      const num = (v, def, lo, hi) => {
        const n = Number(v);
        return (v != null && v !== '' && isFinite(n)) ? Math.max(lo, Math.min(hi, Math.round(n))) : def;
      };
      const out = {
        img: img,
        opacity: num(o.opacity, 20, 0, 100),
        zone: num(o.zone, 35, 0, 100),
        mode: ['cover', 'stretch', 'tile'].indexOf(o.mode) !== -1 ? o.mode : 'cover',
        tile: num(o.tile, 200, 40, 800)
      };
      if (withUse) out.use = ['common', 'own', 'none'].indexOf(o.use) !== -1 ? o.use : 'common';
      return out;
    },
    /* Papier peint EFFECTIF du tableau courant (ou null). */
    wallpaper() {
      const cfg = this.data.config;
      const w = cfg && cfg.wallpaper;
      const use = (w && w.use) || 'common';
      if (use === 'none') return null;
      const src = use === 'own' ? w : this.course().wallpaper;
      return (src && src.img) ? src : null;
    },
    saveCourse() { this._normalizeCourse(); this._touch(); this.persist(); },
    _normalizeCourse() {
      const c = this.course();
      c.wallpaper = this._cleanWallpaper(c.wallpaper, false);
      /* Navigation du parcours : seuls les boutons REFUSÉS à l'élève sont mémorisés (nav.x === false). */
      if (c.nav && typeof c.nav === 'object') {
        const nn = {};
        ['prev', 'next', 'save', 'reset'].forEach((k) => { if (c.nav[k] === false) nn[k] = false; });
        if (Object.keys(nn).length) c.nav = nn; else delete c.nav;
      } else delete c.nav;
      if (c.theme && typeof c.theme === 'object') c.theme = App.theme.resolve(c.theme); else delete c.theme;
      const san = (h) => (typeof h === 'string' && App.utils.sanitizeRich) ? App.utils.sanitizeRich(h) : '';
      const clean = (o) => {
        const h = (o && o.html && typeof o.html === 'object') ? o.html : {};
        const hex = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v)) ? v : '';
        const out = { title: san(h.title), html: san(h.html) };
        if (hex(h.titleColor)) out.titleColor = hex(h.titleColor);      // couleur d'étiquette (bandeau)
        if (hex(h.contentBg)) out.contentBg = hex(h.contentBg);         // fond du contenu
        return out;
      };
      if (c.intro && typeof c.intro === 'object') c.intro = { on: !!c.intro.on, html: clean(c.intro) };
      else delete c.intro;
      if (c.final && typeof c.final === 'object') {
        c.final = { on: !!c.final.on, showScores: c.final.showScores !== false, html: clean(c.final) };
      } else delete c.final;
    },
    _ensureTables() {
      const d = this.data;
      if (d.blank) {
        if (!Array.isArray(d.tables)) d.tables = [];
        d.tableIndex = 0;
        if (!Array.isArray(d.transitions)) d.transitions = [];
        d.docType = 'assoc';
        if (!d.tri || typeof d.tri !== 'object') d.tri = App.schema.defaultTri();
        return;
      }
      if (!Array.isArray(d.tables) || !d.tables.length) {
        d.tables = [{ type: 'assoc', config: d.config, rows: d.rows }];
        d.tableIndex = 0;
      }
      if (!Array.isArray(d.transitions)) d.transitions = [];
      const n = d.tables.length;
      d.tableIndex = Math.max(0, Math.min(Math.floor(Number(d.tableIndex)) || 0, n - 1));
      while (d.transitions.length < n - 1) d.transitions.push([]);
      if (d.transitions.length > n - 1) d.transitions.length = n - 1;
      /* Migration idempotente vers la séquence multi-types : tableaux non
         typés → « assoc » ; l'ancien tri GLOBAL (data.tri, portée globale
         « Option A ») devient UN tableau de type « tri » ajouté à la fin
         de la séquence (uniquement s'il n'est pas vide). Rien n'est perdu,
         aucune duplication (le test « il existe déjà un tableau tri »
         garantit l'unicité). */
      d.tables.forEach((t) => {
        if (!t || typeof t !== 'object') return;
        /* Sauvetage : un tableau Memory dont le type a été réécrit en « assoc » (ancienne version de
           ce fichier) se reconnaît à ses données memory (paires). */
        if (t.type === 'assoc' && t.memory && typeof t.memory === 'object' && Array.isArray(t.memory.pairs)) t.type = 'memory';
        if (t.type !== 'tri' && t.type !== 'assoc' && t.type !== 'quizz' && t.type !== 'puzzle' && t.type !== 'memory') t.type = 'assoc';
        if (t.type === 'memory' && (!t.memory || typeof t.memory !== 'object')) {
          t.memory = App.schema.defaultMemory ? App.schema.defaultMemory() : { title: 'Memory', items: [], pairs: [] };
        }
        if (t.type === 'tri' && (!t.tri || typeof t.tri !== 'object')) {
          t.tri = App.schema.defaultTri();
        }
        if (t.type === 'quizz' && (!t.quizz || typeof t.quizz !== 'object')) {
          t.quizz = App.schema.defaultQuizz();
        }
        if (t.type === 'puzzle' && (!t.puzzle || typeof t.puzzle !== 'object')) {
          t.puzzle = App.schema.defaultPuzzle();
        }
        if (!t.config) t.config = App.schema.defaultConfig();
        if (!Array.isArray(t.rows)) t.rows = [];
      });
      const hasTri = d.tables.some((t) => t && t.type === 'tri');
      const g = d.tri;
      const gNonEmpty = !!(g && typeof g === 'object' &&
        ((Array.isArray(g.items) && g.items.length) || (Array.isArray(g.bins) && g.bins.length)));
      if (!hasTri && gNonEmpty) {
        d.tables.push({ type: 'tri', tri: g, config: App.schema.defaultConfig(), rows: [] });
        d.transitions.push([]);
      }
      /* Miroir du tri : data.tri = l'objet tri du tableau tri courant
         (ou du premier tableau tri existant) — mêmes données, zéro copie. */
      const cur = d.tables[d.tableIndex];
      const triIdx = d.tables.findIndex((t) => t && t.type === 'tri');
      if (cur && cur.type === 'tri') d.tri = cur.tri;
      else if (triIdx >= 0) d.tri = d.tables[triIdx].tri;
      else if (!d.tri || typeof d.tri !== 'object') d.tri = App.schema.defaultTri();
      /* Miroir du quizz : d.quizz = l'objet quizz du tableau quizz courant
         (référence partagée, zéro copie). */
      if (cur && cur.type === 'quizz') d.quizz = cur.quizz;
      else if (!d.quizz || typeof d.quizz !== 'object') d.quizz = App.schema.defaultQuizz();
      /* Miroir du puzzle : d.puzzle = l'objet puzzle du tableau puzzle courant
         (référence partagée, zéro copie). */
      if (cur && cur.type === 'puzzle') d.puzzle = cur.puzzle;
      else if (!d.puzzle || typeof d.puzzle !== 'object') d.puzzle = App.schema.defaultPuzzle();
      /* Miroir du memory : d.memory = l'objet memory du tableau memory courant. */
      if (cur && cur.type === 'memory') d.memory = cur.memory;
      /* data.docType devient un simple miroir du type du tableau courant
         (compatibilité avec les lecteurs existants). */
      d.docType = (cur && cur.type === 'quizz') ? 'quizz'
        : ((cur && cur.type === 'puzzle') ? 'puzzle'
        : ((cur && cur.type === 'memory') ? 'memory'
        : ((cur && cur.type === 'tri') ? 'tri' : 'assoc')));
    },
    /* Le tableau courant est reflété dans data.tables (même référence). */
    _syncCurrent() {
      const d = this.data;
      const i = Math.max(0, Math.min(Math.floor(Number(d.tableIndex)) || 0, d.tables.length - 1));
      const t = d.tables[i];
      if (t) { t.config = d.config; t.rows = d.rows; }
    },
    _touch() {
      this._ensureTables();
      this._syncCurrent();
      this.data.updated = Date.now();
    },
    tables()     { this._ensureTables(); return this.data.tables; },
    tableIndex() { this._ensureTables(); return Math.max(0, Math.min(Math.floor(Number(this.data.tableIndex)) || 0, this.data.tables.length - 1)); },
    tableCount() { return this.tables().length; },
    /* Type d'un tableau (fixé à sa création : 'assoc', 'tri', 'quizz'
       ou 'puzzle'). */
    tableType(i) {
      const t = this.tables()[i];
      if (t && t.type === 'tri') return 'tri';
      if (t && t.type === 'quizz') return 'quizz';
      if (t && t.type === 'puzzle') return 'puzzle';
      if (t && t.type === 'memory') return 'memory';
      return 'assoc';
    },
    tableTitle(i) {
      const t = this.tables()[i];
      /* Un tableau de TRI affiche le titre de son atelier de tri. */
      if (t && t.type === 'tri') {
        const tt = (t.tri && t.tri.title) ? String(t.tri.title).trim() : '';
        if (tt) return tt;
      }
      /* Un tableau QUIZZ affiche le titre de son atelier de quizz. */
      if (t && t.type === 'quizz') {
        const qt = (t.quizz && t.quizz.title) ? String(t.quizz.title).trim() : '';
        if (qt) return qt;
      }
      /* Un tableau MEMORY affiche le titre de son atelier memory. */
      if (t && t.type === 'memory') {
        const mt = (t.memory && t.memory.title) ? String(t.memory.title).trim() : '';
        if (mt) return mt;
      }
      /* Un tableau PUZZLE affiche le titre de son atelier puzzle. */
      if (t && t.type === 'puzzle') {
        const pt = (t.puzzle && t.puzzle.title) ? String(t.puzzle.title).trim() : '';
        if (pt) return pt;
      }
      return (t && t.config && t.config.title && String(t.config.title).trim()) || ('Tableau ' + (i + 1));
    },
    /* v143 : NOM DONNÉ PAR LE PROF à l'activité (réservé à l'espace prof,
       distinct du titre vu par l'élève). Rangé dans le tableau lui-même :
       valable pour les quatre types, sauvegardé avec le reste. */
    tableName(i) {
      const t = this.tables()[i];
      return (t && typeof t.name === 'string') ? t.name.trim() : '';
    },
    setTableName(i, v) {
      const t = this.tables()[i];
      if (!t) return;
      const nm = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 40);
      if (nm) t.name = nm; else delete t.name;
      this._touch();
      this.persist();
    },
    /* Libellé d'une case de l'enchaînement : « TRI : nom » ou, sans nom,
       « TRI - 1 » (numéro = position du tableau dans l'enchaînement). */
    tableLabel(i) {
      const TL = { assoc: 'ASSOCIATIONS', tri: 'TRI', quizz: 'QUIZZ', puzzle: 'PUZZLE', memory: 'MEMORY' };
      const lab = TL[this.tableType(i)] || 'ASSOCIATIONS';
      const nm = this.tableName(i);
      return nm ? (lab + ' : ' + nm) : (lab + ' - ' + (i + 1));
    },
    /* Charge le tableau i dans data.config / data.rows (miroir) :
       _normalize + _touch + persist → emit → l'élève repart à zéro (S.reset). */
    switchTable(i) {
      this._ensureTables();
      this._syncCurrent();
      const idx = Math.max(0, Math.min(Math.floor(Number(i)) || 0, this.data.tables.length - 1));
      if (idx === this.tableIndex()) return;
      this.data.tableIndex = idx;
      const t = this.data.tables[idx];
      this.data.config = (t && t.config) || App.schema.defaultConfig();
      this.data.rows = (t && Array.isArray(t.rows)) ? t.rows : [];
      this._normalize();
      this._touch();
      this.persist();
    },
    addTable(inherit, type) {
      this._ensureTables();
      this._syncCurrent();
      /* TYPE PAR TABLEAU (fixé à la création) : 'assoc' (défaut) ou 'tri'.
         Deux modes de présentation pour les associations, au choix du prof
         (question posée par la maquette) : inherit → COPIE CONFORME de la
         présentation du tableau courant (thème, disposition, contours,
         zones d'accueil, scoring, bacs, titre, consigne) ; seules les
         lignes restent vides. sinon → PAGE BLANCHE : configuration par
         défaut. Un nouveau tableau de TRI démarre vide (aucun élément,
         aucun bac) : il se prépare dans son atelier. */
      let nt;
      if (type === 'tri') {
        nt = { type: 'tri', tri: App.schema.defaultTri(), config: App.schema.defaultConfig(), rows: [] };
      } else if (type === 'quizz') {
        nt = { type: 'quizz', quizz: App.schema.defaultQuizz(), config: App.schema.defaultConfig(), rows: [] };
      } else if (type === 'puzzle') {
        nt = { type: 'puzzle', puzzle: App.schema.defaultPuzzle(), config: App.schema.defaultConfig(), rows: [] };
      } else if (type === 'memory') {
        nt = { type: 'memory', memory: App.schema.defaultMemory ? App.schema.defaultMemory() : { title: 'Memory', items: [], pairs: [] }, config: App.schema.defaultConfig(), rows: [] };
      } else {
        const conf = (inherit !== false)
          ? JSON.parse(JSON.stringify(this.data.config || {}))
          : App.schema.defaultConfig();
        /* Page blanche : MAQUETTE VIDE (plus de modules date / image / cartel
           hérités de la démo d'origine) — le prof ajoute les siens avec les ＋. */
        if (inherit === false) {
          conf.modules = [];
          if (conf.layout) delete conf.layout.poolOrder;
          conf.emptyMaquette = true;
        }
        nt = { type: 'assoc', config: conf, rows: [] };
      }
      /* La création de la première activité fait sortir du parcours vierge. */
      this.data.blank = false;
      this.data.tables.push(nt);
      const idx = this.data.tables.length - 1;
      if (idx === this.tableIndex()) {
        /* Première activité d'un parcours vierge : switchTable verrait
           l'index déjà courant et ne ferait rien — on charge le miroir à la
           main pour que data.config / data.rows pointent sur le nouveau
           tableau (sinon l'ancienne configuration traînerait en miroir). */
        this.data.config = nt.config;
        this.data.rows = nt.rows;
        this._normalize();
        this._touch();
        this.persist();
      } else {
        this.switchTable(idx);
      }
    },
    /* Ajoute à la FIN de l'enchaînement le contenu d'un import (JSON ou
       data.js) : soit un export complet (tables), soit un tableau isolé
       (config + rows). Les données actuelles sont conservées. Renvoie le
       nombre de tableaux ajoutés. */
    importTables(data) {
      this._ensureTables();
      this._syncCurrent();
      if (!data) return 0;
      const items = [];
      if (Array.isArray(data.tables) && data.tables.length) {
        data.tables.forEach((t) => {
          if (t && t.config) items.push({ config: t.config, rows: Array.isArray(t.rows) ? t.rows : [] });
        });
      } else if (data.config) {
        items.push({ config: data.config, rows: Array.isArray(data.rows) ? data.rows : [] });
      }
      if (!items.length) return 0;
      const seam = this.data.tables.length - 1;   // position de la transition « couture »
      this.data.tables.push.apply(this.data.tables, items);
      this._ensureTables();                       // complète le tableau des transitions
      /* Les transitions internes à l'import (entre ses propres tableaux)
         sont reprises ; la couture avec l'existant démarre vide (au prof
         de la créer avec ⛓ si besoin). */
      if (Array.isArray(data.transitions)) {
        data.transitions.forEach((tr, i) => {
          const pos = seam + 1 + i;
          if (pos < this.data.transitions.length && tr && tr.length) this.data.transitions[pos] = tr;
        });
      }
      this.switchTable(seam + 1);                 // on montre le tableau ajouté
      return items.length;
    },

    removeTable(i) {
      this._ensureTables();
      this._syncCurrent();
      if (this.data.tables.length <= 1) return;   // toujours au moins un tableau
      const idx = Math.max(0, Math.min(Math.floor(Number(i)) || 0, this.data.tables.length - 1));
      const wasCurrent = idx === this.tableIndex();
      this.data.tables.splice(idx, 1);
      /* Transitions : celle qui précédait le tableau supprimé est conservée
         (entre son voisin de gauche et le suivant) ; les autres glissent. */
      const old = this.data.transitions.slice();
      const next = [];
      for (let j = 0; j < this.data.tables.length - 1; j++) {
        next.push((j === idx - 1 && idx > 0)
          ? (old[idx - 1] || [])
          : (old[j >= idx - 1 ? j + 1 : j] || []));
      }
      this.data.transitions = next;
      const newIdx = wasCurrent
        ? Math.max(0, idx - 1)
        : (idx < this.data.tableIndex ? this.data.tableIndex - 1 : this.data.tableIndex);
      this.data.tableIndex = Math.min(newIdx, this.data.tables.length - 1);
      const t = this.data.tables[this.data.tableIndex];
      this.data.config = (t && t.config) || App.schema.defaultConfig();
      this.data.rows = (t && Array.isArray(t.rows)) ? t.rows : [];
      this._normalize();
      this._touch();
      this.persist();
    },
    /* Déplacer un tableau (voisin, via moveTableTo). Les transitions ne
       sont PAS attachées aux tableaux : elles restent à leur CRÉNEAU
       (entre deux positions voisines de la séquence) et ne bougent pas
       quand un tableau passe devant elles. */
    moveTable(i, dir) {
      const a = Math.floor(Number(i)) || 0;
      this.moveTableTo(a, a + (Number(dir) < 0 ? -1 : 1));
    },
    /* Réordonner librement : le tableau d'indice `from` est déplacé à la
       position FINALE `to` (après retrait de sa position d'origine).
       Les transitions restent attachées à leur CRÉNEAU (le créneau k vit
       entre la k+1ᵉ et la k+2ᵉ position de la séquence) : elles ne suivent
       pas le tableau déplacé. Le tableau courant suit son déplacement
       (sinon le miroir _syncCurrent écraserait le mauvais élément). */
    moveTableTo(from, to) {
      this._ensureTables();
      this._syncCurrent();
      const n = this.data.tables.length;
      const f = Math.floor(Number(from));
      const t = Math.floor(Number(to));
      if (!(f >= 0) || f >= n || !(t >= 0) || t >= n || f === t) return;
      const d = this.data;
      const moved = d.tables.splice(f, 1)[0];
      d.tables.splice(t, 0, moved);
      /* Transitions : inchangées (attachées aux créneaux, pas aux
         tableaux) — la longueur (n - 1) reste la même. */
      /* Le tableau courant suit son déplacement ; les autres indices
         glissent d'un cran quand ils sont traversés. */
      if (d.tableIndex === f) d.tableIndex = t;
      else if (f < t && d.tableIndex > f && d.tableIndex <= t) d.tableIndex -= 1;
      else if (t < f && d.tableIndex >= t && d.tableIndex < f) d.tableIndex += 1;
      this._touch();
      this.persist();
    },
    /* Échanger deux transitions : la transition du créneau b1 prend la
       place de celle du créneau b2 et réciproquement (glisser-déposer
       d'une pastille de transition vers un autre créneau). */
    swapTransitions(b1, b2) {
      this._ensureTables();
      this._syncCurrent();
      const m = this.data.transitions.length;
      const a = Math.floor(Number(b1));
      const b = Math.floor(Number(b2));
      if (!(a >= 0) || a >= m || !(b >= 0) || b >= m || a === b) return;
      const tr = this.data.transitions;
      const tmp = tr[a]; tr[a] = tr[b]; tr[b] = tmp;
      this._touch();
      this.persist();
    },
    /* Étapes de transition entre le tableau b et le tableau b+1. */
    setTransition(b, steps) {
      this._ensureTables();
      this._syncCurrent();
      if (b === 'final') {
        this.data.finalTransition = (Array.isArray(steps) ? steps : []).slice();
        this._normalize();
        this._touch();
        this.persist();
        return;
      }
      const idx = Math.max(0, Math.min(Math.floor(Number(b)) || 0, this.data.transitions.length - 1));
      this.data.transitions[idx] = (Array.isArray(steps) ? steps : []).slice();
      this._normalize();   // assainit les étapes (type, données, questions)
      this._touch();
      this.persist();
    },

    /* --- Config --- */
    config()          { return this.data.config; },
    updateConfig(cfg) { this.data.config = cfg; this._normalize(); this._touch(); this.persist(); },

    /* --- Lignes (API v2) --- */
    rows()            { return this.data.rows; },
    addRow(row)       { this.data.rows.push(row); this._touch(); this.persist(); },
    /* questions (facultatif) : { [moduleId]: [questions] } — questions
       propres aux éléments de CETTE ligne (une question par image, par
       exemple). Elles remplacent les questions générales du module pour
       l'élément issu de cette ligne. Liste vide = aucune question. */
    updateRow(id, cells, questions) {
      const r = this.data.rows.find((x) => String(x.id) === String(id));
      if (!r) return;
      Object.assign(r.cells, cells);
      if (questions !== undefined) {
        const clean = {};
        Object.keys(questions || {}).forEach((mid) => {
          const q = (questions[mid] || []).filter((x) => x && typeof x === 'object');
          if (q.length) clean[mid] = q;
        });
        if (Object.keys(clean).length) r.questions = clean;
        else delete r.questions;
      }
      this._touch(); this.persist();
    },
    /** Mise à jour groupée : [{ id, cells }] — un seul enregistrement/rendu. */
    updateRowsBulk(list) {
      let touched = false;
      if (!Array.isArray(list)) return;
      list.forEach((u) => {
        if (!u) return;
        const r = this.data.rows.find((x) => String(x.id) === String(u.id));
        if (r && u.cells && typeof u.cells === 'object') {
          Object.assign(r.cells, u.cells);
          touched = true;
        }
      });
      if (touched) { this._touch(); this.persist(); }
    },
    /** Réordonne les lignes selon une liste d'identifiants (ignorée si incomplète). */
    reorderRows(ids) {
      const byId = new Map(this.data.rows.map((r) => [String(r.id), r]));
      const ordered = ids.map((id) => byId.get(String(id))).filter(Boolean);
      if (ordered.length !== this.data.rows.length || new Set(ordered).size !== ordered.length) return;
      if (ordered.every((r, i) => r === this.data.rows[i])) return;
      this.data.rows = ordered;
      this._touch(); this.persist();
    },
    removeRow(id) {
      const n = this.data.rows.length;
      this.data.rows = this.data.rows.filter((x) => String(x.id) !== String(id));
      if (this.data.rows.length !== n) { this._touch(); this.persist(); }
    },
    moveRow(id, dir) {
      const i = this.data.rows.findIndex((x) => String(x.id) === String(id));
      const j = i + dir;
      if (i < 0 || j < 0 || j >= this.data.rows.length) return;
      [this.data.rows[i], this.data.rows[j]] = [this.data.rows[j], this.data.rows[i]];
      this._touch(); this.persist();
    },

    replaceAll(data) {
      // Accepte aussi l'ancien format v1 {triplets:[…]} pour les imports
      if (data && Array.isArray(data.triplets)) {
        const cfg = (this.data && this.data.config) || App.schema.defaultConfig();
        data = {
          version: 2, updated: Date.now(), config: cfg,
          rows: data.triplets.map((t) => ({
            id: t.id != null ? String(t.id) : App.utils.uid('r'),
            cells: {
              date:   String(t.date || ''),
              image:  t.image || { src: '', caption: '' },
              cartel: { title: (t.info && t.info.title) || '',
                        html:  (t.info && t.info.text)  || '' }
            }
          }))
        };
      }
      if (!data || !data.config || !Array.isArray(data.rows)) {
        throw new Error('Format de données invalide (config + rows attendus).');
      }
      this.data = data;
      this._normalize(); this._touch();
      if (this._canHydrate()) {
        const self = this;
        /* Si l'écriture échoue (médias intégrés trop lourds), persist() range lui-même
           les fichiers dans IndexedDB puis réécrit : pas de second rangement ici. */
        if (this.persist({ quiet: true })) {
          App.media.hydrate(this.data).then((changed) => {
            if (changed) { self._normalize(); self._touch(); }
            self.persist();
          });
        }
      } else {
        this.persist();
      }
    }
  };
})();