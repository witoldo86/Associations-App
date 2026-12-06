/* js/media.js — Magasin de médias (IndexedDB)
   But : ne plus saturer le stockage local (localStorage ≈ 5 Mo).
   Les fichiers choisis par l'enseignant (images, sons, vidéos) sont
   rangés comme <blob> dans IndexedDB (centaines de Mo disponibles),
   et les cellules ne gardent qu'une référence légère « media:<clé> ».
   - resolve(src)  : référence → URL utilisable dans <img>/<audio>/<video>
   - hydrate(data) : détecte les anciennes sources « data: » (base64)
                     et les déplace dans le magasin
   - inline(data)  : reconstruit un jeu de données autonome avec les
                     fichiers réintégrés en « data: » (exports JSON / data.js)
   Sans IndexedDB (ancien navigateur, navigation privée) tout passe en
   mode transparent : les « data: » restent en place comme avant. */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.media = 125;
  const App = (window.App = window.App || {});
  const DB_NAME = 'assoc3-media';
  const STORE = 'medias';
  const PREFIX = 'media:';

  const blobs = new Map();  // clé -> Blob (référence, lisible à la demande)
  const urls = new Map();   // clé -> blob: URL pour <img>/<audio>/<video>
  let dbPromise = null;
  let usable = typeof indexedDB !== 'undefined' && !!indexedDB;

  function openDb() {
    if (!usable) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      let req;
      try { req = indexedDB.open(DB_NAME, 1); }
      catch (e) { usable = false; return resolve(null); }
      req.onupgradeneeded = () => {
        try { req.result.createObjectStore(STORE); } catch (e) { /* déjà créée */ }
      };
      req.onsuccess = () => {
        try {
          req.result.onversionchange = () => {
            try { req.result.close(); } catch (e) { /* ignoré */ }
          };
        } catch (e) { /* ignoré */ }
        resolve(req.result);
      };
      req.onerror = () => { usable = false; dbPromise = null; resolve(null); };
      req.onblocked = () => { resolve(null); };
    });
    return dbPromise;
  }

  function tx(db, mode) {
    try { return db.transaction(STORE, mode).objectStore(STORE); }
    catch (e) { return null; }
  }

  function reqPromise(request, onOk) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(onOk ? onOk(request.result) : request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function newKey() {
    return 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function cacheBlob(key, blob) {
    blobs.set(key, blob);
    if (!urls.has(key) && typeof URL !== 'undefined' && URL.createObjectURL) {
      try { urls.set(key, URL.createObjectURL(blob)); } catch (e) { /* blob illisible */ }
    }
  }

  function revokeAll() {
    if (typeof URL !== 'undefined' && URL.revokeObjectURL) {
      urls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { /* ignoré */ } });
    }
    urls.clear();
    blobs.clear();
  }

  function newRecord(blob, name) {
    return {
      key: newKey(),
      name: String(name || 'fichier'),
      type: blob.type || 'application/octet-stream',
      size: blob.size || 0,
      created: Date.now(),
      blob: blob
    };
  }

  /* Parcourt récursivement toutes les chaînes d'un jeu de données
     (cellules, textes enrichis, questions, étapes de transition, tableaux). */
  function walkStrings(node, fn, seen) {
    if (!node || typeof node !== 'object') return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach((el) => walkStrings(el, fn, seen));
      return;
    }
    Object.keys(node).forEach((k) => {
      const v = node[k];
      if (typeof v === 'string') fn(node, k, v);
      else if (v && typeof v === 'object') walkStrings(v, fn, seen);
    });
  }

  const RE_DATA_URL = /data:[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+\/=]+/g;

  /** data: URL (base64 ou texte, paramètres acceptés) -> Blob. Synchrone ; null si illisible. */
  function dataUrlToBlob(dataUrl) {
    const s = String(dataUrl);
    const comma = s.indexOf(',');
    if (s.indexOf('data:') !== 0 || comma < 0) return null;
    const params = s.slice(5, comma).split(';');
    const mime = params.shift() || 'application/octet-stream';
    const isB64 = params.indexOf('base64') !== -1;
    const payload = s.slice(comma + 1);
    if (isB64) {
      try {
        const bin = atob(payload);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Blob([bytes], { type: mime });
      } catch (e) { return null; }
    }
    try { return new Blob([decodeURIComponent(payload)], { type: mime }); }
    catch (e) { return new Blob([payload], { type: mime }); }
  }

  /** Blob -> data: URL (pour les exports autonomes). */
  function blobToDataUrl(blob) {
    return new Promise((resolve) => {
      if (typeof FileReader === 'undefined' || !blob) return resolve(null);
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || '') || null);
      fr.onerror = () => resolve(null);
      fr.readAsDataURL(blob);
    });
  }

  function preload(db) {
    const store = tx(db, 'readonly');
    if (!store) return;
    reqPromise(store.getAll(), (records) => records || [])
      .then((records) => {
        records.forEach((rec) => {
          if (rec && rec.key && rec.blob) cacheBlob(rec.key, rec.blob);
        });
        /* Le premier rendu peut survenir avant la fin de ce préchargement
           (affichage asynchrone) : les références « media: » étaient alors
           affichées vides jusqu'au prochain re-rendu. On relance un rendu
           de rattrapage dès que les fichiers sont disponibles. */
        if (records.length && App.state && typeof App.state.emit === 'function') {
          App.state.emit();
        }
      })
      .catch((e) => console.warn('[media] préchargement impossible', e));
  }

  openDb().then((db) => { if (db) preload(db); });

  const api = {
    get available() { return usable; },
    PREFIX: PREFIX,

    /* Range un fichier sur le disque du navigateur (IndexedDB)
       et renvoie la référence légère « media:<clé> ». */
    put(blob, name) {
      return openDb().then((db) => {
        if (!db || !blob) throw new Error('Magasin de médias indisponible.');
        const rec = newRecord(blob, name);
        const store = tx(db, 'readwrite');
        if (!store) throw new Error('Magasin de médias indisponible.');
        return reqPromise(store.put(rec, rec.key)).then(() => {
          cacheBlob(rec.key, rec.blob);
          return PREFIX + rec.key;
        });
      });
    },

    putFile(file) { return api.put(file, file && file.name); },

    /* Référence « media:<clé> » -> URL affichable (synchrone).
       Toute autre source (http, data:, blob:) est renvoyée telle quelle. */
    resolve(src) {
      if (typeof src !== 'string' || src.indexOf(PREFIX) !== 0) return src;
      const url = urls.get(src.slice(PREFIX.length));
      return url != null ? url : '';
    },

    /* URL «blob:» (remise par resolve) → référence «media:<clé>»,
       si le magasin connaît cette URL ; sinon null.
       Utilisé pour récupérer les images insérées par l'éditeur riche. */
    reverse(url) {
      if (typeof url !== 'string' || typeof URL === 'undefined' ||
          url.indexOf('blob:') !== 0) return null;
      let found = null;
      urls.forEach((u, k) => { if (!found && u === url) found = PREFIX + k; });
      return found;
    },

    /* Déplace les sources « data: » intégrées aux cellules vers le
       magasin ; renvoie true si au moins une cellule a été allégée.
       Les cellules ne sont modifiées qu'après enregistrement réussi. */
    hydrate(data) {
      return openDb().then((db) => {
        if (!db || !data || !Array.isArray(data.rows)) return false;
        const ops = [];
        /* Cellules du tableau courant ET de chaque tableau de l'enchaînement
           (sinon les images des autres tableaux ne seraient ni rangées dans
           le magasin, ni réintégrées à l'export). */
        const rowLists = [data.rows];
        (Array.isArray(data.tables) ? data.tables : []).forEach((t) => {
          if (t && Array.isArray(t.rows)) rowLists.push(t.rows);
        });
        rowLists.forEach((rows) => rows.forEach((row) => {
          const cells = row && row.cells;
          if (!cells || typeof cells !== 'object') return;
          Object.keys(cells).forEach((id) => {
            const v = cells[id];
            if (!v || typeof v !== 'object' || typeof v.src !== 'string') return;
            if (v.src.indexOf('data:') !== 0) return;
            if (v.src.indexOf(PREFIX) === 0) return;
            const blob = dataUrlToBlob(v.src);
            if (!blob) return;
            const rec = newRecord(blob, 'cellule-' + id);
            ops.push({ rec, cell: v });
          });
        }));
        /* Étapes de transition (enchaînements de tableaux) : même rangement. */
        (Array.isArray(data.transitions) ? data.transitions : []).forEach((list) => {
          (list || []).forEach((st) => {
            const v = st && st.data;
            if (!v || typeof v !== 'object' || typeof v.src !== 'string') return;
            if (v.src.indexOf('data:') !== 0 || v.src.indexOf(PREFIX) === 0) return;
            const blob = dataUrlToBlob(v.src);
            if (!blob) return;
            const rec = newRecord(blob, 'transition-' + st.id);
            ops.push({ rec, cell: v });
          });
        });
        if (!ops.length) return false;
        const store = tx(db, 'readwrite');
        if (!store) return false;
        const puts = ops.map((op) =>
          reqPromise(store.put(op.rec, op.rec.key)).then(() => {
            cacheBlob(op.rec.key, op.rec.blob);
            op.cell.src = PREFIX + op.rec.key;
            return true;
          }).catch((e) => { console.warn('[media] rangement impossible', e); return false; })
        );
        return Promise.all(puts).then((results) => results.indexOf(true) !== -1);
      });
    },

    /* Rangement profond : TOUTES les sources « data: » (base64) trouvées
       dans les chaînes — y compris les images collées dans les textes
       enrichis — sont déplacées dans le magasin (IndexedDB) et remplacées
       par une référence légère « media: » (résolue à l'affichage par
       resolveMediaInHtml). Renvoie le nombre de fichiers rangés. */
    compact(data) {
      return openDb().then((db) => {
        if (!db || !data) return 0;
        const targets = [];
        const uniq = new Map();   // data: URL -> référence media: (ou null)
        walkStrings(data, (obj, k, s) => {
          if (s.length < 30 || s.indexOf('data:') === -1) return;
          RE_DATA_URL.lastIndex = 0;
          if (!RE_DATA_URL.test(s)) return;
          targets.push({ obj: obj, k: k });
          RE_DATA_URL.lastIndex = 0;
          let m;
          while ((m = RE_DATA_URL.exec(s)) !== null) { if (!uniq.has(m[0])) uniq.set(m[0], null); }
        }, new Set());
        if (!targets.length) return 0;
        /* Phase 1 : chaque fichier unique est rangé UNE fois (en série). */
        let stored = 0;
        const urls = Array.from(uniq.keys());
        let chain = Promise.resolve();
        urls.forEach((du) => {
          chain = chain.then(() => {
            const blob = dataUrlToBlob(du);
            if (!blob) return null;
            return api.put(blob, 'texte-integre').then((ref) => { stored++; uniq.set(du, ref); })
              .catch(() => { uniq.set(du, null); });
          });
        });
        /* Phase 2 : remplacement des occurrences. */
        return chain.then(() => {
          targets.forEach((t) => {
            let s = t.obj[t.k];
            uniq.forEach((ref, du) => { if (ref) s = s.split(du).join(ref); });
            if (s !== t.obj[t.k]) t.obj[t.k] = s;
          });
          return stored;
        });
      });
    },

    /* Recopie profonde du jeu de données avec les références « media: »
       réintégrées en « data: » (exports JSON / data.js autonomes). */
    inline(data) {
      return openDb().then((db) => {
        if (!data) return data;
        let out;
        try { out = JSON.parse(JSON.stringify(data)); }
        catch (e) { return data; }
        if (!db || !Array.isArray(out.rows)) return out;
        const jobs = [];
        /* Cellules du tableau courant ET de chaque tableau de l'enchaînement. */
        const rowLists = [out.rows];
        (Array.isArray(out.tables) ? out.tables : []).forEach((t) => {
          if (t && Array.isArray(t.rows)) rowLists.push(t.rows);
        });
        rowLists.forEach((rows) => rows.forEach((row) => {
          const cells = row && row.cells;
          if (!cells || typeof cells !== 'object') return;
          Object.keys(cells).forEach((id) => {
            const v = cells[id];
            if (!v || typeof v !== 'object' || typeof v.src !== 'string') return;
            if (v.src.indexOf(PREFIX) !== 0) return;
            const key = v.src.slice(PREFIX.length);
            const work = new Promise((done) => {
              const put = (blob) => blobToDataUrl(blob).then((d) => { if (d) v.src = d; done(); });
              const cached = blobs.get(key);
              if (cached) { put(cached).catch(() => done()); return; }
              const store = tx(db, 'readonly');
              if (!store) return done();
              reqPromise(store.get(key))
                .then((rec) => (rec && rec.blob ? put(rec.blob) : done()))
                .catch(() => done());
            });
            jobs.push(work);
          });
        }));
        /* Étapes de transition (enchaînements de tableaux) : même réintégration. */
        (Array.isArray(out.transitions) ? out.transitions : []).forEach((list) => {
          (list || []).forEach((st) => {
            const v = st && st.data;
            if (!v || typeof v !== 'object' || typeof v.src !== 'string') return;
            if (v.src.indexOf(PREFIX) !== 0) return;
            const key = v.src.slice(PREFIX.length);
            const work = new Promise((done) => {
              const put = (blob) => blobToDataUrl(blob).then((d) => { if (d) v.src = d; done(); });
              const cached = blobs.get(key);
              if (cached) { put(cached).catch(() => done()); return; }
              const store = tx(db, 'readonly');
              if (!store) return done();
              reqPromise(store.get(key))
                .then((rec) => (rec && rec.blob ? put(rec.blob) : done()))
                .catch(() => done());
            });
            jobs.push(work);
          });
        });
        /* Textes enrichis : réintégrer aussi les images rangées
           (références « media: » dans les attributs src du HTML)
           pour un export autonome. */
        const htargets = [];
        walkStrings(out, (obj, k, s) => {
          if (s.indexOf('src="media:') !== -1) htargets.push({ obj: obj, k: k });
        }, new Set());
        htargets.forEach((t) => {
          const work = new Promise((done) => {
            const s0 = t.obj[t.k];
            const keys = [];
            const re = /src="media:([A-Za-z0-9_-]+)"/g;
            let m;
            while ((m = re.exec(s0)) !== null) { if (keys.indexOf(m[1]) === -1) keys.push(m[1]); }
            if (!keys.length) return done();
            let s = s0;
            let pending = keys.length;
            keys.forEach((key) => {
              const finish = (du) => {
                if (du) s = s.split('src="media:' + key + '"').join('src="' + du + '"');
                if (--pending === 0) { if (s !== s0) t.obj[t.k] = s; done(); }
              };
              const fromBlob = (blob) => blobToDataUrl(blob).then((d) => finish(d || null));
              const cached = blobs.get(key);
              if (cached) { fromBlob(cached).catch(() => finish(null)); return; }
              const store = tx(db, 'readonly');
              if (!store) { finish(null); return; }
              reqPromise(store.get(key))
                .then((rec) => (rec && rec.blob ? fromBlob(rec.blob) : finish(null)))
                .catch(() => finish(null));
            });
          });
          jobs.push(work);
        });
        return Promise.all(jobs).then(() => out);
      });
    },

    /* Vide entièrement le magasin (menu « Tout effacer »). */
    clear() {
      return openDb().then((db) => {
        revokeAll();
        if (!db) return;
        const store = tx(db, 'readwrite');
        if (!store) return;
        reqPromise(store.clear())
          .catch((e) => console.warn('[media] vidage impossible', e));
      });
    }
  };

  App.media = api;
})();
