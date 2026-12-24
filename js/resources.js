/* js/resources.js — mode « dossier ressources » (chemins relatifs)
   Quand le mode est actif, choisir un fichier (image, son, vidéo…) dans n'importe quel
   champ NE l'importe PAS dans le navigateur : seul le chemin « ressources/nom.ext » est
   mémorisé. Le fichier doit se trouver dans le dossier « ressources » placé à côté de
   index.html. Pendant la séance, un aperçu est affiché grâce au fichier choisi.
   À charger APRÈS js/media.js. */
(function () {
  const App = (window.App = window.App || {});
  (App.__v = App.__v || {}).resources = 150;
  const media = App.media;
  if (!media) return;
  const KEY = 'assoc3:resMode';
  const DIR = 'ressources/';
  const picked = new Map();   // chemin -> URL blob: (aperçu de la séance)

  const store = App.utils && App.utils.safeStorage;
  const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };
  const write = (v) => { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* ignoré */ } };

  const SUB_KEY = 'assoc3:resSub';
  /* Sous-dossier du projet : lettres, chiffres, - _ et / (pas de « .. »), sans / aux extrémités. */
  function cleanSub(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\\/g, '/').replace(/[^A-Za-z0-9_\-\/ ]+/g, '').replace(/ +/g, '-')
      .split('/').filter((p) => p && p !== '.' && p !== '..').join('/');
  }
  const readSub = () => { try { return cleanSub(localStorage.getItem(SUB_KEY)); } catch (e) { return ''; } };

  App.resources = {
    DIR: DIR,
    enabled: read,
    set(v) { write(!!v); },
    subdir: readSub,
    setSubdir(s) { try { localStorage.setItem(SUB_KEY, cleanSub(s)); } catch (e) { /* ignoré */ } return readSub(); },
    /* Dossier courant : « ressources/ » ou « ressources/projet/ ». */
    base() { const s = readSub(); return DIR + (s ? s + '/' : ''); }
  };

  function cleanName(n) {
    return String(n || 'fichier').replace(/[\\/:*?"<>|#%]+/g, '_').trim() || 'fichier';
  }

  const origPutFile = media.putFile;
  const origResolve = media.resolve;
  const origReverse = media.reverse;

  media.putFile = function (file) {
    if (!read() || !file) return origPutFile.call(media, file);
    const path = App.resources.base() + cleanName(file.name);
    try { picked.set(path, URL.createObjectURL(file)); } catch (e) { /* pas d'aperçu */ }
    return Promise.resolve(path);
  };
  media.resolve = function (src) {
    if (typeof src === 'string' && picked.has(src)) return picked.get(src);
    return origResolve.call(media, src);
  };
  media.reverse = function (url) {
    if (typeof url === 'string' && url.indexOf('blob:') === 0) {
      let found = null;
      picked.forEach((u, p) => { if (!found && u === url) found = p; });
      if (found) return found;
    }
    return origReverse.call(media, url);
  };

  /* ---------- A. Dossiers déjà utilisés par la séquence ---------- */
  App.resources.usedFolders = function () {
    const out = new Map();
    let json = '';
    try { json = JSON.stringify(App.state && App.state.data ? App.state.data : {}); } catch (e) { return out; }
    const re = /ressources\/([^"\\<>']+)/g;
    let m;
    while ((m = re.exec(json)) !== null) {
      const parts = m[1].split('/');
      if (parts.length < 1 || !/\.[A-Za-z0-9]{1,5}$/.test(parts[parts.length - 1].trim())) continue;
      const folder = parts.slice(0, -1).join('/');
      out.set(folder, (out.get(folder) || 0) + 1);
    }
    return out;
  };

  /* ---------- B. Navigateur du vrai dossier « ressources » (Chromium) ---------- */
  App.resources.canBrowse = function () {
    return typeof window.showDirectoryPicker === 'function' && window.isSecureContext !== false;
  };
  App.resources.remember = function (path, blobUrl) { picked.set(path, blobUrl); };

  let rootHandle = null;
  let layer = null;
  let thumbUrls = [];

  const IMG_RE = /\.(jpe?g|png|gif|webp|svg|bmp|avif)$/i;
  const AUD_RE = /\.(mp3|ogg|oga|wav|m4a|weba|aac|flac)$/i;
  const VID_RE = /\.(mp4|webm|ogv|mov|m4v)$/i;
  const esc = (s) => (App.utils && App.utils.escapeHtml) ? App.utils.escapeHtml(s) : String(s);

  function closeBrowser() {
    thumbUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { /* ignoré */ } });
    thumbUrls = [];
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    layer = null;
    document.removeEventListener('keydown', onKey, true);
  }
  function onKey(e) {
    if (e.key === 'Escape' && layer) { e.stopPropagation(); e.stopImmediatePropagation(); closeBrowser(); }
  }

  App.resources.browse = async function (opts) {
    opts = opts || {};
    if (!App.resources.canBrowse()) {
      alert('Le parcours du dossier n\u2019est disponible que dans Chrome, Edge ou Opera (ordinateur). ' +
        'Tapez le chemin à la main, par exemple ressources/projet/photo.jpg.');
      return;
    }
    if (!rootHandle) {
      try { rootHandle = await window.showDirectoryPicker({ id: 'assoc-ressources', mode: 'read' }); }
      catch (e) { return; }
    }
    closeBrowser();
    layer = document.createElement('div');
    layer.className = 'res-browser-backdrop';
    document.body.appendChild(layer);
    document.addEventListener('keydown', onKey, true);
    layer.addEventListener('click', (e) => { if (e.target === layer) closeBrowser(); });

    const stack = [rootHandle];
    const names = [];

    async function render() {
      thumbUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { /* ignoré */ } });
      thumbUrls = [];
      const dir = stack[stack.length - 1];
      const rel = names.join('/');
      const entries = [];
      try { for await (const [name, h] of dir.entries()) entries.push({ name, h }); }
      catch (e) { entries.length = 0; }
      entries.sort((a, b) => (a.h.kind === b.h.kind ? a.name.localeCompare(b.name, 'fr', { numeric: true }) : (a.h.kind === 'directory' ? -1 : 1)));
      const crumbs = ['<button type="button" class="res-crumb" data-up="0">ressources</button>']
        .concat(names.map((n, i) => '<span>/</span><button type="button" class="res-crumb" data-up="' + (i + 1) + '">' + esc(n) + '</button>')).join('');
      layer.innerHTML =
        '<div class="res-browser" role="dialog" aria-modal="true" aria-label="Dossier ressources">' +
          '<div class="res-browser-head"><div class="res-crumbs">' + crumbs + '</div>' +
          '<button type="button" class="res-x" data-close aria-label="Fermer">✕</button></div>' +
          '<div class="res-browser-bar">' +
            '<button type="button" class="btn small" data-use-folder>📁 Utiliser « ' + esc(rel || 'ressources') + ' » comme sous-dossier du projet</button>' +
            '<button type="button" class="btn small" data-change-root>Changer de dossier racine</button>' +
            '<span class="res-status" aria-live="polite"></span>' +
          '</div>' +
          '<div class="res-grid">' +
            (entries.length ? entries.map((en, i) => en.h.kind === 'directory'
              ? '<button type="button" class="res-item res-dir" data-i="' + i + '"><span class="res-ico">📁</span><span class="res-name">' + esc(en.name) + '</span></button>'
              : '<button type="button" class="res-item res-file" data-i="' + i + '"><span class="res-ico" data-thumb="' + i + '">' +
                (AUD_RE.test(en.name) ? '🔊' : (VID_RE.test(en.name) ? '🎬' : (IMG_RE.test(en.name) ? '🖼' : '📄'))) +
                '</span><span class="res-name">' + esc(en.name) + '</span></button>').join('')
              : '<p class="res-empty">Dossier vide.</p>') +
          '</div>' +
        '</div>';
      const status = layer.querySelector('.res-status');
      layer.querySelector('[data-close]').addEventListener('click', closeBrowser);
      layer.querySelector('[data-change-root]').addEventListener('click', async () => {
        try { rootHandle = await window.showDirectoryPicker({ id: 'assoc-ressources', mode: 'read' }); } catch (e) { return; }
        stack.length = 1; stack[0] = rootHandle; names.length = 0; render();
      });
      layer.querySelector('[data-use-folder]').addEventListener('click', () => {
        const s = App.resources.setSubdir(rel);
        const input = document.getElementById('res-sub');
        if (input) input.value = s;
        document.dispatchEvent(new CustomEvent('resources:subdir'));
        status.textContent = s ? 'Sous-dossier du projet : ' + s : 'Sous-dossier du projet : (aucun)';
      });
      layer.querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => {
        const k = Number(b.dataset.up); stack.length = k + 1; names.length = k; render();
      }));
      layer.querySelectorAll('.res-item').forEach((b) => b.addEventListener('click', async () => {
        const en = entries[Number(b.dataset.i)];
        if (!en) return;
        if (en.h.kind === 'directory') { stack.push(en.h); names.push(en.name); render(); return; }
        const path = DIR + (rel ? rel + '/' : '') + en.name;
        try { picked.set(path, URL.createObjectURL(await en.h.getFile())); } catch (e) { /* pas d'aperçu */ }
        if (typeof opts.onPick === 'function') { opts.onPick(path); closeBrowser(); return; }
        try { await navigator.clipboard.writeText(path); status.textContent = 'Chemin copié : ' + path; }
        catch (e) { status.textContent = 'Chemin : ' + path; }
      }));
      /* Miniatures des images (les 120 premières). */
      let n = 0;
      for (let i = 0; i < entries.length && n < 120; i++) {
        const en = entries[i];
        if (en.h.kind !== 'file' || !IMG_RE.test(en.name)) continue;
        n++;
        try {
          const f = await en.h.getFile();
          if (!layer) return;
          const u = URL.createObjectURL(f);
          thumbUrls.push(u);
          const slot = layer.querySelector('[data-thumb="' + i + '"]');
          if (slot) slot.innerHTML = '<img alt="" src="' + u + '">';
        } catch (e) { /* ignoré */ }
      }
    }
    render();
  };
})();
