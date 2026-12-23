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
})();
