/* js/app.js */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.app = 142;
  const App = window.App;
  const TEACHER_CODE = '2468';
  let currentMode = 'student';

  /* --- Cadenas : accès prof mémorisé (bascule 🔒 / 🔓) --- */
  const LOCK_KEY = 'assoc3:unlocked';
  const store = App.utils.safeStorage;
  const isUnlocked = () => store.get(LOCK_KEY) === '1';

  function setLockIcon() {
    const btn = document.getElementById('btn-lock');
    if (!btn) return;
    btn.textContent = isUnlocked() ? '🔓' : '🔒';
    btn.setAttribute('aria-label',
      isUnlocked() ? 'Accès prof libre, cliquer pour verrouiller'
                   : 'Accès prof verrouillé, cliquer pour déverrouiller');
  }

  function switchMode(mode) {
    currentMode = mode;
    /* Sécurité de navigation : en QUITTANT la vue élève, retirer l'écran de
       fin (plein écran, au-dessus de tout) et un éventuel fantôme de
       glissement restés affichés — sinon ils recouvrent l'en-tête et
       empêchent de revenir à l'espace prof (bug signalé après « ▶ Tester »
       sur un nouveau tableau). */
    if (mode !== 'student') {
      if (App.student && App.student.dismissEndScreen) App.student.dismissEndScreen();
      const ghost = document.querySelector('.tri-ghost');
      if (ghost && ghost.parentNode) ghost.remove();
    }
    document.body.classList.toggle('student-mode', mode === 'student');
    document.querySelectorAll('.mode-switch button').forEach((button) => {
      button.classList.toggle('active', button.dataset.mode === mode);
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    });
    document.getElementById('view-teacher').hidden = mode !== 'teacher';
    document.getElementById('view-student').hidden = mode !== 'student';
  }

  document.addEventListener('DOMContentLoaded', () => {
    /* Badge de version : il affiche la version des fichiers RÉELLEMENT
       chargés. Chaque fichier js se déclare dans App.__v (son nom + sa
       version) : si un fichier manque ou est ancien (remplacement
       incomplet, cache…), le badge le signale EN ROUGE au lieu d'afficher
       un « v106 » trompeur. */
    try {
      const badge = document.getElementById('app-version');
      const V = (window.App && window.App.__v) || {};
      const FILES = ['utils', 'theme', 'schema', 'media', 'storage', 'state',
        'modal', 'maquette', 'teacher', 'student', 'tri', 'quizz', 'puzzle', 'app'];
      const EXPECTED = 142;
      const problems = [];
      FILES.forEach((n) => {
        if (V[n] == null) problems.push(n + ' ?');
        else if (V[n] < EXPECTED) problems.push(n + ' v' + V[n]);
      });
      if (badge) {
        if (problems.length) {
          badge.textContent = 'v' + EXPECTED + ' ⚠ ' + problems.join(', ');
          badge.title = 'FICHIERS NON À JOUR : ' + problems.join(', ') +
            ' — remplacez TOUS les fichiers (index.html, styles.css, dossier js/), puis Ctrl+F5.';
          badge.style.background = '#fef2f2';
          badge.style.borderColor = '#fca5a5';
          badge.style.color = '#b91c1c';
          badge.style.fontWeight = '600';
        } else {
          badge.textContent = 'v' + EXPECTED;
          badge.title = 'Version des fichiers de l\'application : tous à jour.';
        }
      }
    } catch (e) { console.error('[badge]', e); }

    App.modal.init();

    // 1) Charger l'état AVANT tout montage
    try { App.state.init(); } catch (e) { console.error('[state.init]', e); }
    try {
      /* Le thème et le titre suivent le type d'exercice actif
         (associations ou tri — voir js/tri.js et js/state.js). */
      const applyActiveTheme = () => App.theme.apply({
        theme: App.state.activeTheme ? App.state.activeTheme() : (App.state.config().theme || {}),
        title: App.state.activeTitle ? App.state.activeTitle() : ''
      });
      applyActiveTheme();
      App.state.onChange(applyActiveTheme);
    } catch (e) { console.error('[theme]', e); }

    // 2) Monter chaque vue isolément
    try { App.teacher.mount(document.getElementById('view-teacher')); }
    catch (e) { console.error('[teacher.mount]', e); }
    try { App.student.mount(document.getElementById('view-student')); }
    catch (e) { console.error('[student.mount]', e); }
    /* Vue élève de l'exercice de tri (masquée si le type actif est
       « associations ») + synchronisation des vues selon le type. */
    try {
      if (App.tri) {
        App.tri.mountStudent(document.getElementById('view-student'));
        App.tri.init();
      }
    } catch (e) { console.error('[tri.mount]', e); }
    /* Vue élève de l'ACTIVITÉ QUIZZ + synchronisation des vues selon le
       type du tableau courant (associations / tri / quizz). */
    try {
      if (App.quizz) {
        App.quizz.mountStudent(document.getElementById('view-student'));
        App.quizz.init();
      }
    } catch (e) { console.error('[quizz.mount]', e); }
    /* Vue élève de l'ACTIVITÉ PUZZLE + synchronisation des vues selon le
       type du tableau courant (associations / tri / quizz / puzzle). */
    try {
      if (App.puzzle) {
        App.puzzle.mountStudent(document.getElementById('view-student'));
        App.puzzle.init();
      }
    } catch (e) { console.error('[puzzle.mount]', e); }
    
        try { if (App.memory) App.memory.boot(); } catch (e) { console.error('[memory.mount]', e); }

    // 3) Notifier les vues que l'état est prêt
    try { App.state.emit(); } catch (e) { console.error('[state.emit]', e); }

    const dialog = document.createElement('dialog');
    dialog.className = 'teacher-access';
    dialog.setAttribute('aria-labelledby', 'access-title');
    dialog.innerHTML = `
      <form id="teacher-access-form">
        <h2 id="access-title">Accès à l'espace prof</h2>
        <div class="field">
          <label for="teacher-code">Code d'accès</label>
          <input id="teacher-code" type="password" autocomplete="off" required autofocus
            aria-describedby="teacher-code-error">
        </div>
        <p id="teacher-code-error" class="access-error" role="alert"></p>
        <div class="form-actions">
          <button type="button" class="btn" id="access-cancel">Annuler</button>
          <button type="submit" class="btn primary">Entrer</button>
        </div>
      </form>`;
    document.body.appendChild(dialog);
    const input = dialog.querySelector('input');
    const error = dialog.querySelector('[role="alert"]');
    dialog.querySelector('#access-cancel').addEventListener('click', () => dialog.close());
    dialog.querySelector('form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (input.value !== TEACHER_CODE) {
        error.textContent = 'Code incorrect. Réessayez.';
        input.setAttribute('aria-invalid', 'true');
        input.select();
        return;
      }
      dialog.close();
      switchMode('teacher');
    });
    dialog.addEventListener('close', () => { input.value = ''; });

    // Clic sur « Espace prof » : sans code si le cadenas est ouvert
    document.querySelectorAll('.mode-switch button').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.mode === 'teacher' && currentMode !== 'teacher') {
          if (isUnlocked()) { switchMode('teacher'); return; }
          input.value = '';
          input.removeAttribute('aria-invalid');
          error.textContent = '';
          dialog.showModal();
        } else if (button.dataset.mode === 'student') {
          switchMode('student');
        }
      });
    });

    // Le bouton cadenas ouvre/ferme l'accès libre à l'espace prof
    const lockBtn = document.getElementById('btn-lock');
    if (lockBtn) {
      lockBtn.addEventListener('click', () => {
        if (isUnlocked()) {
          store.remove(LOCK_KEY);
          if (currentMode === 'teacher') switchMode('student');
        } else {
          store.set(LOCK_KEY, '1');
        }
        setLockIcon();
      });
      setLockIcon();
    }

    switchMode('student');
  });
})();