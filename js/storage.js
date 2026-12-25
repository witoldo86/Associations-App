/* js/storage.js */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.storage = 142;
  const App = (window.App = window.App || {});
  const KEY = 'assoc3:v2';
  const OLD_KEY = 'assoc3:v1';

  App.storage = {
    KEY,

    load() {
      const seed = window.ASSOC3_SEED;
      const seedValide = !!(seed && seed.config && Array.isArray(seed.rows));
      /* Lien de séquence (index.html?seq=nom) : le fichier demandé fait foi,
         la copie enregistrée dans le navigateur est ignorée. */
      const forceSeed = /[?&]seq=/.test(location.search);
      if (seedValide && forceSeed) {
        console.info('[storage] séquence demandée par le lien (?seq=) chargée.');
        return this.seedData();
      }

      // 1) Cache localStorage
      let cache = null;
      try {
        const raw = App.utils.safeStorage.get(KEY);
        if (raw) cache = JSON.parse(raw);
        if (!(cache && cache.config && Array.isArray(cache.rows))) cache = null;
        /* Le tableau courant n'est écrit qu'une fois (marqueur « mirror »
           posé par save) : on le reconstruit depuis le miroir. */
        if (cache && Array.isArray(cache.tables)) {
          cache.tables.forEach((t, i) => {
            if (t && t.mirror) {
              /* On GARDE le type et les données propres du tableau (puzzle, tri,
                 quizz, nom…) : seuls config et rows viennent du miroir. Pour
                 les anciennes copies (miroir sans type), le type est retrouvé
                 grâce à docType, et les données dans l'objet de même nom. */
              const base = Object.assign({}, t);
              delete base.mirror;
              if (!base.type && cache.docType) base.type = cache.docType;
              ['tri', 'quizz', 'puzzle', 'memory'].forEach((k) => {
                if (base.type === k && !base[k] && cache[k]) base[k] = cache[k];
              });
              base.config = cache.config;
              base.rows = cache.rows;
              cache.tables[i] = base;
            }
          });
        }
      } catch (e) {
        console.warn('[storage] lecture v2 impossible', e);
        cache = null;
      }

      // 2) data.js présent : on prend le plus récent des deux
      if (seedValide) {
        const seedDate = seed.updated || 0;
        const cacheDate = cache ? (cache.updated || 0) : -1;
        if (!cache || seedDate >= cacheDate) {
          console.info('[storage] data.js chargé (plus récent ou égal au cache).');
          return this.seedData();
        }
        console.info('[storage] cache localStorage retenu (plus récent que data.js).');
        return cache;
      }

      // 3) Pas de data.js : le cache v2 valide est la donnée la plus fraîche
      if (cache) return cache;

      // 4) Migration éventuelle de l'ancien format v1, puis démo
      try {
        const old = App.utils.safeStorage.get(OLD_KEY);
        if (old) {
          const o = JSON.parse(old);
          if (o && Array.isArray(o.triplets)) {
            const migrated = this.migrateV1(o);
            this.save(migrated);
            console.info('[storage] migration v1 → v2 effectuée (' + migrated.rows.length + ' lignes).');
            return migrated;
          }
        }
      } catch (e) { console.warn('[storage] migration impossible', e); }

      return this.seedData();
    },

    save(data) {
      try {
        /* Le tableau courant est présent deux fois dans les données (miroir
           config/rows + tables[tableIndex]) : on ne l'écrit qu'une fois. */
        let out = data;
        if (data && Array.isArray(data.tables) && data.tables.length) {
          const i = Math.max(0, Math.min(Math.floor(Number(data.tableIndex)) || 0, data.tables.length - 1));
          const t = data.tables[i];
          if (t && t.config === data.config && t.rows === data.rows) {
            out = Object.assign({}, data);
            out.tables = data.tables.slice();
            /* Le miroir ne remplace que config et rows : type, puzzle, tri,
               quizz, nom… du tableau courant doivent survivre au rechargement. */
            const keep = Object.assign({}, t);
            delete keep.config;
            delete keep.rows;
            keep.mirror = true;
            out.tables[i] = keep;
          }
        }
        localStorage.setItem(KEY, JSON.stringify(out));
        return { ok: true };
      } catch (e) {
        console.warn('[storage] écriture impossible', e);
        return { ok: false, error: e };
      }
    },

    defaultData() {
      return {
        version: 2,
        updated: Date.now(),
        config: App.schema.defaultConfig(),
        rows: this.demoRows()
      };
    },

    /* Ancien format {triplets:[{date,image,info}]} → v2 */
    migrateV1(old) {
      const config = App.schema.defaultConfig();
      const rows = old.triplets.map((t) => ({
        id: t.id != null ? String(t.id) : App.utils.uid('r'),
        cells: {
          date:   String(t.date || ''),
          image:  { src:(t.image && t.image.src) || '', caption:(t.image && t.image.caption) || '' },
          cartel: { title:(t.info && t.info.title) || '',
                    html:  (t.info && t.info.text)  || '' }
        }
      }));
      return { version: 2, updated: Date.now(), config, rows };
    },

    /* Données issues de data.js (window.ASSOC3_SEED) si présent, sinon démo */
    seedData() {
      const raw = window.ASSOC3_SEED;
      if (!raw) return this.defaultData();
      // Copie : l'état ne doit jamais modifier l'objet global window.ASSOC3_SEED
      const s = typeof structuredClone === 'function' ? structuredClone(raw) : JSON.parse(JSON.stringify(raw));

      if (s.config && Array.isArray(s.rows)) {
        const out = { version: 2, updated: s.updated || 0, config: s.config, rows: s.rows };
        /* Enchaînements de tableaux : un export (data.js) contient TOUTE la
           structure (tables, tableIndex, transitions). On la conserve — sinon,
           au chargement, l'application repartait du seul tableau affiché au
           moment de l'export et les autres tableaux étaient perdus. */
        if (Array.isArray(s.tables) && s.tables.length) {
          out.tables = s.tables;
          out.tableIndex = Math.max(0, Math.min(Math.floor(Number(s.tableIndex)) || 0, s.tables.length - 1));
        }
        if (Array.isArray(s.transitions)) out.transitions = s.transitions;
        /* Parcours : nom, fenêtre de présentation, fenêtre finale et sa transition. */
        if (s.course && typeof s.course === 'object') out.course = s.course;
        if (Array.isArray(s.finalTransition)) out.finalTransition = s.finalTransition;
        return out;
      }

      if (Array.isArray(s.triplets)) {
        return this.migrateV1(s);
      }

      console.warn('[storage] ASSOC3_SEED présent mais format inattendu', s);
      return this.defaultData();
    },

    demoRows() {
      if (!App.utils || !App.utils.uid || !App.utils.svgPlaceholder) return [];
      const mk = (date, color, label, title, html) => ({
        id: App.utils.uid('r'),
        cells: {
          date: String(date),
          image: { src: App.utils.svgPlaceholder(label, color), caption: '' },
          cartel: { title, html }
        }
      });
      return [
        mk('1789', '#2563eb', '1789', 'La Révolution française',
          "<p>Ouverture des États généraux, prise de la Bastille le 14 juillet : l'Ancien Régime s'effondre.</p>"),
        mk('1969', '#7c3aed', '1969', 'Premiers pas sur la Lune',
          '<p>Le 21 juillet 1969, Neil Armstrong pose le pied sur la Lune.</p>'),
        mk('1889', '#0891b2', '1889', 'La tour Eiffel',
          "<p>Construite pour l'Exposition universelle de 1889, elle devient le symbole de Paris.</p>")
      ];
    }
  };
})();
