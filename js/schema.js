/* js/schema.js */
(function () {
  /* Version du fichier (badge de l'en-tête : contrôle que TOUS les fichiers
     remplacés sont bien ceux qui sont chargés). */
  (window.App = window.App || {}).__v = (window.App.__v || {});
  window.App.__v.schema = 142;
  const App = (window.App = window.App || {});
  const esc = App.utils.escapeHtml;

  /* Source affichable : la référence « media:<clé> » est convertie en
     URL de blob par le magasin de médias (js/media.js). */
  function msrc(src) {
    if (App.media && typeof App.media.resolve === 'function') return App.media.resolve(src);
    return src;
  }

  const Types = {
    text: {
      label: 'Texte',
      createEmpty: () => '',
      validate: (v) => typeof v === 'string' && v.trim().length > 0,
      summary:  (v) => (typeof v === 'string' ? v : ''),
      formSchema: (v) => [
        { name: 'value', type: 'text', label: 'Texte', value: v || '', required: true }
      ],
      build: (f) => f.value,
      render: (v, ctx) =>
        '<div class="item item-text" data-item-key="' + esc(ctx.key) +
        '" data-item-type="text"><span>' + esc(v) + '</span></div>',
      open: () => {}
    },

    image: {
      label: 'Image',
      createEmpty: () => ({ src: '', caption: '' }),
      validate: (v) => !!(v && typeof v.src === 'string' && v.src.length),
      summary:  (v) => (v && v.caption) || (v && v.src ? '(image)' : ''),
      formSchema: (v) => [
        { name:'src',     type:'url-or-file', label:'Image', value:(v&&v.src)||'', accept:'image/*' },
        { name:'caption', type:'text',        label:'Légende (facultatif)', value:(v&&v.caption)||'' }
      ],
      build: (f) => ({ src: f.src, caption: f.caption || '' }),
      render: (v, ctx) => {
        const src = v && v.src ? msrc(v.src) : '';
        return '<div class="item item-image" data-item-key="' + esc(ctx.key) +
        '" data-item-type="image">' +
        (src
          ? '<img src="' + esc(src) + '" alt="" draggable="false">'
          : '<span class="slot-hint">—</span>') +
        '</div>';
      },
      open: (v) => { if (v && v.src) App.modal.openImage(msrc(v.src), v.caption || 'Image'); }
    },

    audio: {
      label: 'Son',
      createEmpty: () => ({ src: '', caption: '', html: '' }),
      validate: (v) => !!(v && (
        (typeof v.src === 'string' && v.src.length) ||
        (typeof v.html === 'string' && v.html.replace(/<[^>]+>/g, '').trim().length))),
      summary:  (v) => (v && v.caption) || '(son)',
      formSchema: (v) => [
        { name:'src',     type:'url-or-file', label:'Audio', value:(v&&v.src)||'', accept:'audio/*' },
        { name:'caption', type:'text',        label:'Titre (facultatif)', value:(v&&v.caption)||'' },
        { name:'html',    type:'richtext',    label:'Présentation (facultatif)', value:(v&&v.html)||'' }
      ],
      build: (f) => ({ src: f.src, caption: f.caption || '', html: App.utils.sanitizeRich(f.html || '') }),
      render: (v, ctx) =>
        '<div class="item item-audio" data-item-key="' + esc(ctx.key) +
        '" data-item-type="audio"><span class="audio-icon">▶</span>' +
        '<span>' + esc((v && v.caption) || 'Son') + '</span></div>',
      open: (v) => App.modal.open({
        title: (v && v.caption) || 'Audio',
        html: (v && v.src
          ? '<audio controls src="' + esc(msrc(v.src)) + '" style="width:100%"></audio>'
          : '<p>—</p>') +
        (v && v.html
          ? '<div class="modal-rich" style="margin-top:.75rem">' + App.utils.resolveMediaInHtml(v.html) + '</div>'
          : '')
      })
    },

    video: {
      label: 'Vidéo',
      createEmpty: () => ({ src: '', caption: '', html: '' }),
      validate: (v) => !!(v && (
        (typeof v.src === 'string' && v.src.length) ||
        (typeof v.html === 'string' && v.html.replace(/<[^>]+>/g, '').trim().length))),
      summary:  (v) => (v && v.caption) || '(vidéo)',
      formSchema: (v) => [
        { name:'src',     type:'url-or-file', label:'Vidéo (mp4 / webm)', value:(v&&v.src)||'', accept:'video/*' },
        { name:'caption', type:'text',        label:'Titre (facultatif)', value:(v&&v.caption)||'' },
        { name:'html',    type:'richtext',    label:'Présentation (facultatif)', value:(v&&v.html)||'' }
      ],
      build: (f) => ({ src: f.src, caption: f.caption || '', html: App.utils.sanitizeRich(f.html || '') }),
      render: (v, ctx) =>
        '<div class="item item-video" data-item-key="' + esc(ctx.key) +
        '" data-item-type="video"><span class="video-icon">▶</span>' +
        '<span>' + esc((v && v.caption) || 'Vidéo') + '</span></div>',
      open: (v) => App.modal.open({
        title: (v && v.caption) || 'Vidéo',
        html: (v && v.src
          ? '<video controls src="' + esc(msrc(v.src)) + '" style="width:100%;max-height:60vh"></video>'
          : '<p>—</p>') +
        (v && v.html
          ? '<div class="modal-rich" style="margin-top:.75rem">' + App.utils.resolveMediaInHtml(v.html) + '</div>'
          : '')
      })
    },

    url: {
      label: 'Page web',
      createEmpty: () => ({ src: '', caption: '', html: '' }),
      /* src : adresse web (https://…) OU fichier local posé à côté de
         l'application (ex. « jeu.html ») — un jeu non publié fonctionne. */
      validate: (v) => !!(v && (
        (typeof v.src === 'string' && v.src.trim().length) ||
        (typeof v.html === 'string' && v.html.replace(/<[^>]+>/g, '').trim().length))),
      summary:  (v) => (v && v.caption) || (v && v.src) || '',
      formSchema: (v) => [
        { name:'src',     type:'text', label:'Adresse web (https://…) ou fichier local (ex. jeu.html)', value:(v&&v.src)||'' },
        { name:'caption', type:'text', label:'Titre (facultatif)', value:(v&&v.caption)||'' },
        { name:'html',    type:'richtext', label:'Présentation (facultatif)', value:(v&&v.html)||'' }
      ],
      build: (f) => ({ src: f.src, caption: f.caption || '', html: App.utils.sanitizeRich(f.html || '') }),
      render: (v, ctx) =>
        '<div class="item item-url" data-item-key="' + esc(ctx.key) +
        '" data-item-type="url"><span class="url-icon">🌐</span>' +
        '<span>' + esc((v && v.caption) || 'Page') + '</span></div>',
      open: (v) => {
        if (!v) return;
        const page = v.src
          ? '<iframe class="modal-web-frame" src="' + esc(v.src) + '" ' +
            'sandbox="allow-scripts allow-same-origin"></iframe>' +
            App.utils.webFrameBar(v.src)
          : '';
        const rich = v.html
          ? '<div class="modal-rich" style="margin-top:.75rem">' + App.utils.resolveMediaInHtml(v.html) + '</div>'
          : '';
        if (!page && !rich) return;
        App.modal.open({ title: (v && v.caption) || 'Page web', html: page + rich, wide: true });
      }
    },

    richtext: {
      label: 'Texte enrichi',
      createEmpty: () => ({ title: '', html: '' }),
      validate: (v) => !!(v && typeof v.html === 'string' &&
                          v.html.replace(/<[^>]+>/g, '').trim().length),
      summary:  (v) => (v && v.title && App.utils.stripHtml(String(v.title))) ||
                       App.utils.stripHtml((v && v.html) || '').slice(0, 60),
      /* Contenu affichable sans doublon : quand le texte du titre se retrouve
         aussi au début du contenu (saisie en double), les blocs concernés
         sont retirés À L'AFFICHAGE — l'étiquette ne montre plus le même
         texte deux fois. Les données du module ne sont pas modifiées. */
      contentHtmlOf: (v) => {
        if (!v || !v.title || !v.html) return (v && v.html) || '';
        const titlePlain = App.utils.stripHtml(String(v.title));
        if (!titlePlain) return v.html;
        const tpl = document.createElement('template');
        tpl.innerHTML = v.html;
        const content = tpl.content;
        let rest = titlePlain;
        let changed = false;
        while (content.firstChild) {
          const node = content.firstChild;
          if (node.nodeType === 3 && !node.textContent.trim()) { content.removeChild(node); continue; }
          const box = document.createElement('div');
          box.appendChild(node.cloneNode(true));
          const plain = App.utils.stripHtml(box.innerHTML);
          if (!plain || rest.indexOf(plain) !== 0) break;
          rest = rest.slice(plain.length).replace(/^[\s\u00a0]+/, '');
          content.removeChild(node);
          changed = true;
          if (!rest) break;
        }
        if (!changed || rest) return v.html;   // dédoublonnage incomplet : on ne retire rien
        const box2 = document.createElement('div');
        box2.appendChild(content);
        return box2.innerHTML;
      },
      formSchema: (v) => [
        { name:'title',      type:'richtext', label:'Titre (facultatif — mis en forme avec la barre d’outils commune ci-dessus)', value:(v&&v.title)||'' },
        { name:'titleColor', type:'color',    label:'Couleur de l\'étiquette de titre (bandeau de la fenêtre de lecture)', value:(v&&v.titleColor)||'', allowEmpty:true,
          hint:'Colore le bandeau supérieur de la fenêtre de lecture — le texte reste lisible (contraste automatique)' },
        { name:'html',  type:'richtext', label:'Contenu',            value:(v&&v.html)||'' },
        { name:'contentBg', type:'color', label:'Couleur de fond du contenu (fenêtre de lecture)', value:(v&&v.contentBg)||'', allowEmpty:true,
          hint:'Fond de la zone de texte — aperçu direct dans l’éditeur' }
      ],
      build: (f) => ({ title: App.utils.sanitizeRich(f.title || ''),
                       html: App.utils.sanitizeRich(f.html || ''),
                       titleColor: (f.titleColor || ''),
                       contentBg: (/^#[0-9a-fA-F]{3,8}$/.test(f.contentBg || '') ? f.contentBg : '') }),
      /* Titre affiché : les anciens titres sont du texte brut (échappés),
         les nouveaux du HTML sanitisé (média résolu). */
      titleHtmlOf: (v) => {
        if (!v || !v.title) return '';
        const t = String(v.title);
        return /<[a-z][\s\S]*>/i.test(t) ? App.utils.resolveMediaInHtml(t) : esc(t);
      },
      /* Paramètres de mise en forme du titre (étiquette) : la couleur
         dédiée + les styles inline du premier élément stylé du titre
         (taille, police… posés via l'éditeur riche). */
      titleFmtOf: (v) => {
        if (!v) return null;
        const out = {};
        if (typeof v.titleColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v.titleColor)) {
          out.color = v.titleColor;
        }
        /* Seuls les éléments qui couvrent TOUT le texte du titre font
           autorité pour la mise en forme d'ensemble (taille, police,
           italique…) : un passage isolé (un seul mot en italique, un
           surlignage) ne doit pas s'étendre à tout le titre — il reste
           en place dans le HTML du titre (titleHtmlOf). */
        const props = ['font-size','font-family','font-weight','font-style','line-height','text-align'];
        const t = String(v.title || '');
        if (/<[a-z][\s\S]*>/i.test(t) && typeof document !== 'undefined') {
          const tpl = document.createElement('template');
          tpl.innerHTML = t;
          const full = tpl.content.textContent.replace(/\u00a0/g, ' ').trim();
          if (full) {
            tpl.content.querySelectorAll('[style]').forEach((el) => {
              if (el.textContent.replace(/\u00a0/g, ' ').trim() !== full) return;
              props.forEach((p) => {
                if (p in out) return;
                const val = el.style.getPropertyValue(p);
                if (val) out[p] = val.trim();
              });
            });
          }
        }
        return Object.keys(out).length ? out : null;
      },
      /* Styles repris dans les réserves : taille, police, graisse… mais
         JAMAIS la couleur : la couleur d'étiquette (titleColor) est
         réservée au bandeau de la fenêtre de lecture. Autrement, un titre
         surligné de la même teinte que l'étiquette devenait illisible
         (texte de la couleur du surlignage). */
      titleStyleOf: (v) => {
        const fmt = App.schema.Types.richtext.titleFmtOf(v);
        if (!fmt) return '';
        return ' style="' + Object.keys(fmt).filter((k) => k !== 'color')
          .map((k) => k + ':' + esc(fmt[k])).join(';') + '"';
      },
            contentStyleOf: (v) => {
        const c = v && v.contentBg;
        return (typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c))
          ? ' style="background:' + c + ';color:' + App.utils.contrastText(c) + ';padding:.9rem 1rem;border-radius:10px"' : '';
      },
      render: (v, ctx) => {
        /* La mise en forme du titre (balises riches, couleur, taille…)
           ne se répercute sur les éléments des réserves QUE si le prof
           l'a demandé (option du module). Sans l'option : texte brut. */
        const styled = !!(ctx && ctx.poolTitleStyle);
        const tc = styled ? App.schema.Types.richtext.titleStyleOf(v) : '';
        const th = styled ? App.schema.Types.richtext.titleHtmlOf(v) : '';
        const plain = (v && v.title && App.utils.stripHtml(String(v.title)).trim()) ||
          App.utils.stripHtml((v && v.html) || '').slice(0, 60) || 'Texte';
        if (ctx && ctx.titleOnly) {
          /* Plus d'indication « ▸ lire » dans les réserves (demande prof) :
             le titre seul suffit, l'info-bulle reste au survol. */
          return '<div class="item item-info item-title-only" data-item-key="' + esc(ctx.key) +
            '" data-item-type="richtext" title="Cliquez pour lire">' +
            '<strong' + tc + '>' + (th || esc(plain)) + '</strong></div>';
        }
        /* NB : tc ne porte jamais la couleur d'étiquette (cf. titleStyleOf) :
           le texte du titre garde l'encre normale, même surligné. */
        return '<div class="item item-info" data-item-key="' + esc(ctx.key) +
          '" data-item-type="richtext">' +
          ((th || (v && v.title)) ? '<strong class="item-title-rich"' + tc + '>' +
            (th || esc(plain)) + '</strong>' : '') +
          '<div class="rich clamp">' + ((v && v.html) ? App.utils.resolveMediaInHtml(App.schema.Types.richtext.contentHtmlOf(v)) : '') + '</div>' +
          '</div>';
      },
      /* Titre enrichi pour la fenêtre de lecture : la mise en forme du
         titre (taille, police, italique, surlignage…) est reprise. Si le
         bandeau porte la couleur d'étiquette, les couleurs inline du
         titre sont retirées — le texte suit le contraste automatique
         (sinon : texte de la même teinte que le bandeau = illisible). */
      modalTitleHtml: (v) => {
        const rich = App.schema.Types.richtext.titleHtmlOf(v);
        if (!rich) return '';
        const hasBandeau = !!(v && typeof v.titleColor === 'string' &&
          /^#[0-9a-fA-F]{3,8}$/.test(v.titleColor));
        if (!hasBandeau) return rich;
        const tpl = document.createElement('template');
        tpl.innerHTML = rich;
        tpl.content.querySelectorAll('*').forEach((el) => {
          if (el.style) el.style.removeProperty('color');
        });
        const box = document.createElement('div');
        box.appendChild(tpl.content);
        return box.innerHTML;
      },
      open: (v) => App.modal.open({
        title: (v && v.title) ? App.utils.stripHtml(String(v.title)).trim() : '',
        titleHtml: App.schema.Types.richtext.modalTitleHtml(v),
        titleColor: (v && v.title && App.utils.stripHtml(String(v.title)).trim() && v.titleColor) || '',titleColor: (v && v.titleColor) || '',
        html: '<div class="modal-rich">' + ((v && v.html) ? App.utils.resolveMediaInHtml(App.schema.Types.richtext.contentHtmlOf(v)) : '') + '</div>'
      }),
      /* ---- OUTIL « UNIFORMISER LE STYLE » ----
         Le prof choisit un élément modèle ; tous les autres éléments de la
         même réserve reprennent SA mise en forme (taille, couleur et
         position du titre, couleur de l'étiquette ; pour le contenu :
         taille, couleurs texte/surlignage, alignement, interlignage).
         Chaque élément garde son TEXTE — il reste personnalisable ensuite. */
      /* Réglages globaux d'un fragment : première occurrence de chaque
         propriété parmi les attributs style (les réglages posés à
         l'ensemble du texte se trouvent dans le span enveloppant). */
      extractFmt: (html, props) => {
        const out = {};
        const stRe = /style="([^"]*)"/gi;
        let st;
        while ((st = stRe.exec(String(html || ''))) !== null) {
          props.forEach((p) => {
            if (p in out) return;
            const mm = new RegExp('(?:^|;)\\s*' + p + '\\s*:\\s*([^;]+)', 'i').exec(st[1]);
            if (mm) out[p] = mm[1].trim();
          });
          if (props.every((p) => p in out)) break;
        }
        return out;
      },
      /* Réapplique une mise en forme à un fragment : styles inline retirés,
         puis tout le contenu enveloppé dans un span portant les réglages
         (comme l'outil appliqué « à tout le texte » sans sélection). */
      restyle: (html, fmt) => {
        const tpl = document.createElement('template');
        tpl.innerHTML = String(html || '');
        tpl.content.querySelectorAll('[style]').forEach((el) => el.removeAttribute('style'));
        const box = document.createElement('div');
        box.appendChild(tpl.content);
        const keys = Object.keys(fmt || {});
        if (keys.length) {
          const span = document.createElement('span');
          span.setAttribute('style', keys.map((k) => k + ':' + fmt[k]).join('; '));
          while (box.firstChild) span.appendChild(box.firstChild);
          box.appendChild(span);
        }
        return App.utils.sanitizeRich(box.innerHTML);
      },
      uniformize: (src, dst, opts) => {
        const T = App.schema.Types.richtext;
        /* À la carte : opts.title / opts.label / opts.body (défaut = tout). */
        const o = (opts && typeof opts === 'object')
          ? { title: !!opts.title, label: !!opts.label, body: !!opts.body }
          : { title: true, label: true, body: true };
        const props = ['font-size', 'font-family', 'font-weight', 'font-style',
          'text-align', 'line-height', 'text-decoration', 'color', 'background-color'];
        const tFmt = o.title ? T.extractFmt(src && src.title, props) : null;
        const bFmt = o.body ? T.extractFmt(src && src.html, props) : null;
        return {
          title: (o.title && tFmt) ? T.restyle(dst && dst.title, tFmt) : (dst && dst.title),
          html: (o.body && bFmt) ? T.restyle(dst && dst.html, bFmt) : (dst && dst.html),
          titleColor: o.label ? ((src && src.titleColor) || '') : ((dst && dst.titleColor) || ''),
          contentBg: (dst && dst.contentBg) || ''
        };
      }
    }
  };

  /* =========================================================
     ADAPTATION DES VALEURS (imports JSON, data.js, résultats élèves)
     Convertit les formes des anciens exports vers le format v2 : par ex.
     un cartel en simple chaîne ou une image réduite à sa source.
     Le meilleur effort est préservé : rien n'est effacé.
     ========================================================= */
  function coerceMedia(v) {
    if (v == null) return { src: '', caption: '' };
    if (typeof v === 'string') return { src: v, caption: '' };
    if (typeof v === 'object') {
      return {
        src: String(v.src != null ? v.src : (v.url || '')),
        caption: String((v.caption != null && v.caption !== '') ? v.caption : (v.title || ''))
      };
    }
    return { src: String(v), caption: '' };
  }

  /* Comme coerceMedia mais préserve la présentation enrichie (html) :
     son, vidéo et page web acceptent un texte enrichi sous le média. */
  function coerceMediaRich(v) {
    const base = coerceMedia(v);
    if (v && typeof v === 'object' && v.html != null) base.html = String(v.html);
    return base;
  }

  const COERCERS = {
    text(v) {
      if (v == null) return '';
      if (typeof v === 'object') {
        return App.utils.stripHtml(v.html || '') || String(v.title || '').trim();
      }
      return String(v);
    },
    image: coerceMedia,
    audio: coerceMediaRich,
    video: coerceMediaRich,
    url: coerceMediaRich,
    richtext(v) {
      const colorOf = (c) => (typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c)) ? c : '';
      if (v == null) return { title: '', html: '', titleColor: '' };
      // Chaîne ancienne : HTML brut conservé tel quel (sanitizeRich l'assainit ensuite)
      if (typeof v === 'string') return { title: '', html: v, titleColor: '' };
      if (typeof v === 'object') {
        return { title: String(v.title || ''), html: String(v.html != null ? v.html : (v.text || '')),
                 titleColor: colorOf(v.titleColor), contentBg: colorOf(v.contentBg) };
      }
      return { title: '', html: '<p>' + esc(String(v)) + '</p>', titleColor: '' };
    }
  };

  App.schema = {
    Types,
    kindExists: (k) => !!Types[k],
    kindInfo:   (k) => Types[k] || null,
    coerceValue: (kind, v) => (COERCERS[kind] ? COERCERS[kind](v) : v),

    defaultConfig() {
      return {
        title: "Atelier d'association",
        subtitle: 'Glissez chaque élément dans la bonne ligne.',
        theme: App.theme.resolve({}),
        layout: { poolsSide: 'top', columns: null },
        scoring: { mode: 'all-or-nothing', questions: 'points' },
        modules: [
          { id:'date',   kind:'text',     label:'Date',   role:'associate', required:true },
          { id:'image',  kind:'image',    label:'Image',  role:'associate' },
          { id:'cartel', kind:'richtext', label:'Cartel', role:'associate',
            unlockAfter:['image'], showLocked:true }
        ]
      };
    },

    /* Données par défaut de l'exercice de TRI (deuxième type d'exercice) :
       une collection unique d'éléments à répartir dans des bacs.
       items : éléments créés/importés (mêmes types que l'association) ;
       bins  : les « bas de tri » ; correct : réponse du prof
       (itemId -> binId ; absent = élément non classé, reste en mélange). */
    /* Données par défaut d'un QUizz (troisième type d'exercice) : une liste
       de questions dans le même tableau (et plusieurs quizz possibles dans
       l'enchaînement). Chaque question : un contenu (mêmes formats que les
       modules : texte enrichi, image, son, vidéo, page web) + une réponse
       — QCM (une ou PLUSIEURS bonnes réponses, au choix du prof) ou zone
       de saisie libre. layout : placement et allure des zones. */
    defaultQuizz() {
      return {
        title: 'Quizz',
        subtitle: 'Lisez chaque question, répondez puis validez.',
        theme: null,
        layout: {
          quizSide: 'top',
          quizBg: '', quizBorderW: 1, quizBorderC: '#cbd5e1', quizBorderS: '',
          ansBg: '', ansBorderW: 1, ansBorderC: '#cbd5e1', ansBorderS: ''
        },
        /* v135 : option laissee au prof - l'eleve peut-il revenir modifier
           une question deja validee ? */
        reanswer: false,
        questions: []
      };
    },

    defaultPuzzle() {
      return {
        title: 'Puzzle',
        subtitle: 'Reconstituez l\u2019image : glissez les pi\u00e8ces, molette ou fl\u00e8ches \u2190 \u2192 pour les tourner.',
        theme: null,
        img: '',
        imgCaption: '',
        cut: 'jigsaw',            // 'grid' (carr\u00e9s) | 'jigsaw' (pi\u00e8ces \u00e0 languettes)
        cols: 4,
        rows: 4,
        minutes: 0,               // 0 = pas de chrono
        ptsPerPiece: 1,           // points par pi\u00e8ce bien plac\u00e9e
        bonus: 2,                 // bonus si tout est assembl\u00e9 \u00e0 temps
        allowPreview: true,       // bouton \u00ab Revoir le mod\u00e8le \u00bb pour l\u2019\u00e9l\u00e8ve
        modelOpacity: 22,         // v135 : opacite (%) de l'image-modele dans le cadre de realisation
        layout: {
          piecesBg: '', piecesBorderW: 1, piecesBorderC: '#cbd5e1', piecesBorderS: '',
          boardBg: '', boardBorderW: 2, boardBorderC: '#94a3b8', boardBorderS: ''
        }
      };
    },

    defaultTri() {
      return {
        title: 'Atelier de tri',
        subtitle: 'Glissez chaque élément dans le bon bac.',
        theme: null,
        bins: [],
        items: [],
        correct: {}
      };
    },

    createEmptyRow(config) {
      const cells = {};
      config.modules.filter((m) => m.role === 'associate')
        .forEach((m) => { cells[m.id] = Types[m.kind].createEmpty(); });
      return { id: App.utils.uid('r'), cells };
    },

    validateRow(row, config) {
      const errors = [];
      config.modules.forEach((m) => {
        if (m.role !== 'associate') return;
        const v = row.cells[m.id];
        if (!Types[m.kind].validate(v)) {
          errors.push({
            module: m.id,
            message: (m.label || Types[m.kind].label) + ' : contenu manquant ou invalide'
          });
        }
      });
      return errors;
    },

    buildPayload(kind, fields) { return Types[kind].build(fields); }
  };
})();