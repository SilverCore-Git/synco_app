import { build as viteBuild, createServer, defineConfig, type Plugin, type ViteDevServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { fileURLToPath, URL } from 'node:url';
import fs from 'fs';
import path from 'path';
import { execSync } from 'node:child_process';
import { createWhiteboardModuleTest, excalidrawAssetsPlugin } from './vite/excalidraw';
import { speechAssetsPlugin } from './vite/speechAssets';

// https://vite.dev/config/
// Check if HTTPS should be used based on VITE_USE_HTTPS in .env file
// We read .env directly since we're in Node.js context (vite.config.ts).
// process.env is checked first so a container/CI can set these without a
// physical .env file on disk (e.g. Docker Compose environment vars).
function getEnvValue(key: string, defaultValue: string = 'false', envFile: string = '.env'): string {
  if (process.env[key] !== undefined) {
    return process.env[key] as string;
  }
  const envPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    const match = envContent.match(new RegExp(`^${key}=(.*)$`, 'm'));
    if (match) {
      return match[1].replace(/^['"]|['"]$/g, ''); // Remove quotes
    }
  }
  return defaultValue;
}

const useHttps = getEnvValue('VITE_USE_HTTPS') !== 'false';

// Certificat de dev fourni (ex. celui de synco_api/certs, signé par une autorité locale que les
// clients approuvent). Sans lui, basicSsl génère un certificat auto-signé : la page est alors en
// erreur TLS et les navigateurs refusent WebAuthn (passkeys / Windows Hello).
const devCertFile = getEnvValue('SYNCO_DEV_CERT', '');
const devKeyFile = getEnvValue('SYNCO_DEV_KEY', '');
const devTls = useHttps && devCertFile && devKeyFile && fs.existsSync(devCertFile) && fs.existsSync(devKeyFile)
  ? { cert: fs.readFileSync(devCertFile), key: fs.readFileSync(devKeyFile) }
  : undefined;

// Origine à ajouter à connect-src pour synco_keyguard, précédée d'un espace ; '' si l'URL est absente ou invalide.
// Même logique que keyguardCspOrigin dans scripts/tauri-run.js.
function keyguardCspOrigin(raw: string): string {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? ` ${url.origin}` : '';
  } catch {
    return '';
  }
}

// index.html embarque sa propre CSP (utilisée par Capacitor et le web) avec le même
// placeholder __DEV_LAN_ORIGIN__ que src-tauri/tauri.conf.json (patché par scripts/tauri-run.js).
// On le résout ici pour que index.html reste cohérent avec le build Tauri.
function devLanCspPlugin(): Plugin {
  let mode = 'development';
  return {
    name: 'dev-lan-csp',
    configResolved(config) {
      mode = config.mode;
    },
    transformIndexHtml(html) {
      const isProd = mode === 'production';
      const envFile = isProd ? '.env.production' : '.env';
      const devLanIp = getEnvValue('VITE_TAURI_DEV_IP', '', envFile);
      let out = devLanIp
        ? html.split('__DEV_LAN_ORIGIN__').join(`https://${devLanIp}:*`)
        : html.split(' __DEV_LAN_ORIGIN__').join('');

      // localhost:* ne doit jamais atteindre le build de production : avant
      // ce correctif ces origines étaient écrites en dur dans la CSP,
      // présentes même en prod (audit FX5). Un build de dev reste permissif
      // (localhost, tous ports) pour que le hot-reload/les outils locaux
      // continuent de fonctionner.
      const devHosts = isProd ? '' : ' http://localhost:* https://localhost:*';
      const devConnect = isProd ? '' : ' http://localhost:* https://localhost:* ws://localhost:* wss://localhost:*';
      // synco_keyguard (récupération par PIN, E2EE v4 §14) est appelé directement par le navigateur : son origine
      // doit figurer dans connect-src. Seule l'origine de VITE_KEYGUARD_URL est reprise (jamais le chemin ni une
      // valeur brute, qui pourrait injecter une directive) ; absente ou invalide, rien n'est ajouté.
      out = out.split('__CSP_KEYGUARD__').join(keyguardCspOrigin(getEnvValue('VITE_KEYGUARD_URL', '', envFile)));

      // App de bureau Linux : WebKitGTK n'a pas WebRTC, tauri-plugin-webrtc le fournit par un shim qui charge son
      // AudioWorklet et l'enveloppe des workers de RTCRtpScriptTransform (E2EE des appels) depuis des URL blob:.
      // Sans blob: dans script-src, il retire RTCRtpScriptTransform et les appels chiffrés échouent. Le CLI Tauri
      // pose TAURI_ENV_PLATFORM pour beforeDevCommand/beforeBuildCommand : le web et les autres OS n'en héritent
      // pas. Une URL blob: ne peut être créée que par un script déjà exécuté de la page : l'ajout n'ouvre rien à
      // une injection HTML, que 'unsafe-inline' (absent) continue de bloquer.
      out = out.split('__CSP_LINUX_WEBRTC__').join(process.env.TAURI_ENV_PLATFORM === 'linux' ? ' blob:' : '');

      out = out
        .split('__CSP_DEV_SCRIPT__').join(devHosts)
        .split('__CSP_DEV_CONNECT__').join(devConnect)
        .split('__CSP_DEV_IMG__').join(devHosts)
        .split('__CSP_DEV_FRAME__').join(devHosts);

      return out;
    },
  };
}

// Service worker FCM : compilé depuis src/sw/ avec le SDK Firebase embarqué, servi à la même URL
// que l'ancien fichier statique (/firebase-messaging-sw.js), donc les abonnements push existants
// continuent de fonctionner. Évite tout importScripts() vers un CDN tiers (audit FX10).
function firebaseSwPlugin(): Plugin {
  const entry = fileURLToPath(new URL('./src/sw/firebase-messaging-sw.ts', import.meta.url));
  const compile = async (): Promise<string> => {
    const result = await viteBuild({
      configFile: false,
      logLevel: 'silent',
      build: {
        write: false,
        minify: true,
        lib: { entry, formats: ['iife'], name: 'SyncoFirebaseSw', fileName: () => 'firebase-messaging-sw.js' },
      },
    });
    const outputs = (Array.isArray(result) ? result : [result]) as any[];
    return outputs[0].output[0].code as string;
  };
  return {
    name: 'firebase-messaging-sw',
    configureServer(server) {
      server.middlewares.use('/firebase-messaging-sw.js', async (_req, res, next) => {
        try {
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.setHeader('Service-Worker-Allowed', '/');
          res.end(await compile());
        } catch (error) {
          next(error);
        }
      });
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'firebase-messaging-sw.js', source: await compile() });
    },
  };
}

// Identité du build, affichée dans la vue « Développeur » des paramètres (DeveloperInfo.vue).
// Version : SYNCO_APP_VERSION (CI, image Docker), sinon src-tauri/tauri.conf.json — que
// release-version.mjs réécrit avant les builds natifs. Commit : GIT_SHA / GITHUB_SHA, sinon git.
function buildInfo() {
  let version = process.env.SYNCO_APP_VERSION?.trim() || '';
  if (!version) {
    try {
      version = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src-tauri/tauri.conf.json'), 'utf-8')).version;
    } catch {
      version = '0.0.0';
    }
  }
  let commit = (process.env.GIT_SHA || process.env.GITHUB_SHA || '').trim();
  if (!commit) {
    try {
      commit = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      commit = '';
    }
  }
  return { version, commit: commit || null, builtAt: new Date().toISOString() };
}

// Version de la documentation embarquée (doc/.version, écrit par scripts/fetch-docs.mjs : « vX.Y.Z » ou « local »).
// Affichée dans la vue « Développeur » à côté de la version de l'app. Absente : doc/ n'a pas été préparé.
function docsVersion(): string {
  try {
    return fs.readFileSync(path.resolve(process.cwd(), 'doc/.version'), 'utf-8').trim() || 'inconnue';
  } catch {
    return 'absente';
  }
}

// Développement seulement : /l/<id> (adresse d'un lien de téléchargement) est servi par la page
// publique, un serveur Vite à part (vite.share.config.ts, origine distincte de l'app). Une redirection
// 302 garde le fragment #secret : le navigateur le reporte sur la nouvelle adresse, il n'est jamais
// envoyé ici.
//
// `npm run dev` démarre aussi ce second serveur, dans le même processus, quand VITE_SHARE_URL est local :
// plus besoin de lancer `npm run dev:share` à côté. S'il tourne déjà (lancé à la main), on le garde.
function shareLinkDevRedirectPlugin(): Plugin {
  return {
    name: 'share-link-dev-redirect',
    apply: 'serve',
    async configureServer(server) {
      const shareUrl = (getEnvValue('VITE_SHARE_URL', 'http://localhost:5175') || 'http://localhost:5175').replace(/\/+$/, '');

      let shareServer: ViteDevServer | null = null;
      const { hostname, port } = new URL(shareUrl);
      if (hostname === 'localhost' || hostname === '127.0.0.1') {
        try {
          shareServer = await createServer({
            configFile: fileURLToPath(new URL('./vite.share.config.ts', import.meta.url)),
            server: { port: Number(port) || 5175, strictPort: true },
            clearScreen: false,
          });
          await shareServer.listen();
          server.config.logger.info(`  ➜  Page de partage : ${shareUrl}/l/<id>`);
        } catch (e) {
          await shareServer?.close().catch(() => {});
          shareServer = null;
          const busy = (e as NodeJS.ErrnoException)?.code === 'EADDRINUSE' || /already in use/i.test(String(e));
          server.config.logger.warn(busy
            ? `  Page de partage : port ${port} déjà pris (npm run dev:share déjà lancé ?), on garde celui-là.`
            : `  Page de partage non démarrée : ${String(e)}`);
        }
      }
      // Vite attend server.close() avant de redémarrer (changement de config, `r`) : le serveur de
      // partage doit avoir libéré son port avant que la nouvelle instance ne le reprenne.
      const closeMain = server.close.bind(server);
      server.close = async () => {
        await shareServer?.close().catch(() => {});
        return closeMain();
      };

      server.middlewares.use((req, res, next) => {
        const match = /^\/l\/([A-Za-z0-9_-]{22})\/?$/.exec((req.url ?? '').split('?')[0] ?? '');
        if (!match) return next();
        res.statusCode = 302;
        res.setHeader('Location', `${shareUrl}/l/${match[1]}`);
        res.setHeader('Cache-Control', 'no-store');
        res.end();
      });
    },
  };
}

// Modules propres au tableau blanc ou à la carte JSON (markmap) : hors du chunk `vendor` chargé au démarrage
// (vite/excalidraw.ts).
const isWhiteboardModule = createWhiteboardModuleTest(/[\\/]src[\\/]components[\\/]jsonMap[\\/]/);

export default defineConfig({
  define: {
    __APP_BUILD__: JSON.stringify(buildInfo()),
    __SYNCO_DOCS_VERSION__: JSON.stringify(docsVersion()),
  },
  plugins: [
    vue(),
    tailwindcss(),
    useHttps && !devTls ? basicSsl() : undefined,
    devLanCspPlugin(),
    firebaseSwPlugin(),
    shareLinkDevRedirectPlugin(),
    excalidrawAssetsPlugin(),
    speechAssetsPlugin(),
  ].filter(Boolean),
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    },
    // Une seule copie de Vue et de Yjs, même dans les morceaux chargés à la demande.
    dedupe: ['vue', 'yjs'],
  },
  // L'éditeur de documents (DocEditor.vue) n'est importé qu'à l'ouverture d'un .md : sans ça, Vite découvre ses
  // dépendances en cours de route et les ré-optimise. La page déjà chargée garde l'ancien `vue.js?v=…`,
  // l'éditeur prend le nouveau, et deux Vue cohabitent (« Missing ref owner context », affichage cassé).
  optimizeDeps: {
    include: [
      '@tiptap/core', '@tiptap/pm/state', '@tiptap/pm/model', '@tiptap/pm/view', '@tiptap/pm/tables', '@tiptap/vue-3', '@tiptap/vue-3/menus',
      '@tiptap/starter-kit', '@tiptap/markdown', '@tiptap/extensions', '@tiptap/extension-list',
      '@tiptap/extension-table', '@tiptap/extension-image', '@tiptap/extension-collaboration',
      '@tiptap/extension-collaboration-caret', '@tiptap/extension-drag-handle-vue-3', '@tiptap/suggestion',
      '@tiptap/extension-code', '@tiptap/extension-code-block-lowlight', 'lowlight',
      '@tiptap/y-tiptap', 'yjs', 'y-protocols/awareness',
      'pdfmake/build/pdfmake', 'pdfmake/build/vfs_fonts', 'pdfmake/build/standard-fonts/Courier',
      // Éditeurs Word et Excel (OfficeEditor.vue, module Office) : même passe que yjs, pour n'en avoir qu'une copie.
      'docx-vue-viewer', 'xlsx-vue-viewer', 'ooxml-core/collab', 'ooxml-core/xlsx/collab',
      // Éditeur PDF (PdfEditor.vue), chargé à la demande : pré-optimisé pour éviter un rechargement en cours de session.
      '@embedpdf/engine', '@embedpdf/vue/runtime', '@embedpdf/vue/stage', '@embedpdf/vue/render', '@embedpdf/vue/interaction',
      '@embedpdf/vue/selection', '@embedpdf/vue/search', '@embedpdf/vue/annotation', '@embedpdf/vue/history',
      '@embedpdf/vue/form', '@embedpdf/vue/signature',
    ],
  },
  server: {
    host: true,
    // Sous `tauri dev` (le CLI pose TAURI_ENV_PLATFORM), la fenêtre charge toujours devUrl (localhost:5174, seule
    // origine admise par le client Keycloak de dev). Si le port est pris par un autre Vite (copie principale, autre
    // worktree), Vite passait en silence au port suivant et l'app affichait le code de cet autre serveur : mieux
    // vaut échouer tout de suite. Le navigateur garde le repli automatique.
    strictPort: !!process.env.TAURI_ENV_PLATFORM,
    ...(devTls ? { https: devTls } : {}),
    // HSTS is deliberately omitted here (unlike docker/nginx.conf): it's
    // cached per-host by the browser for a year, and dev is sometimes
    // accessed over plain HTTP (VITE_TAURI_DEV_IP / LAN testing) — forcing
    // it would break that. frame-ancestors here only restricts iframe
    // embedding, so it's safe to mirror prod for that one.
    headers: {
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
      'Content-Security-Policy': "frame-ancestors 'self';",
    },
    proxy: {
      '/socket': {
        target: useHttps ? 'https://127.0.0.1:3467' : 'http://127.0.0.1:3467',
        ws: true,
        changeOrigin: true,
        secure: false,
      },
      // Signalisation d'un LiveKit local en ws:// pour une page servie en https:// (reachableLiveKitUrl dans
      // useLiveKit.ts) : WebKit, donc l'app de bureau en dev, bloque ce contenu mixte même vers localhost. Vise le
      // même serveur que VITE_LIVEKIT_URL, que l'API locale annonce aussi (LIVEKIT_HOST de synco_api).
      '/livekit-dev': {
        target: getEnvValue('VITE_LIVEKIT_URL', 'ws://localhost:7880').replace(/^ws(s?):/i, 'http$1:'),
        ws: true,
        changeOrigin: true,
        rewrite: (p: string) => p.replace(/^\/livekit-dev/, '') || '/',
      }
    }
  },
  // Workers en modules ES au build, comme Vite le fait déjà en dev pour les imports ?worker. Le format par défaut
  // (iife) refuse les workers découpés en plusieurs morceaux : ooxml-ui (éditeur Excel) en crée un
  // (xlsx-open-worker.js) et faisait échouer `vite build`. Les new Worker(...) explicites passent déjà type: 'module'.
  worker: {
    format: 'es',
  },
  build: {
    chunkSizeWarningLimit: 1500, // Augmente la limite pour éviter les faux positifs (utile pour les app IA)
    rollupOptions: {
      // Trois pages : l'app, la pop-up d'appel entrant de l'app de bureau (useDesktopCallPopup.ts) et la fenêtre de
      // tableau blanc détachée (whiteboardWindow/detachedBridge.ts).
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        incomingCall: fileURLToPath(new URL('./incoming-call.html', import.meta.url)),
        whiteboard: fileURLToPath(new URL('./whiteboard.html', import.meta.url)),
      },
      output: {
        manualChunks(id, { getModuleInfo }) {
          if (id.includes('node_modules')) {
            // Tableau blanc et carte JSON : découpage laissé à Rollup, derrière l'import paresseux.
            if (isWhiteboardModule(id, getModuleInfo)) return undefined;

            // Séparation des grosses bibliothèques dans leurs propres chunks
            // Éditeur PDF (EmbedPDF, PDFium) : à part, chargé à l'ouverture d'un PDF seulement. Avant la règle
            // « vue », que @embedpdf/vue remplirait sinon (chargée au démarrage).
            if (id.includes('/@embedpdf/')) return 'vendor-pdf';
            if (id.includes('onnxruntime-web')) return 'vendor-ai';
            if (id.includes('livekit')) return 'vendor-livekit';
            if (id.includes('peerjs')) return 'vendor-rtc';
            // Éditeur de code (CodeMirror), chargé à l'ouverture d'un fichier texte seulement : le cœur dans
            // `vendor-code`, chaque grammaire laissée à Rollup derrière son import paresseux (codeLanguages.ts).
            // Avant la règle « vue », que @codemirror/lang-vue remplirait sinon. w3c-keyname reste dans `vendor` :
            // ProseMirror le partage.
            if (/\/node_modules\/(@codemirror\/(lang-|legacy-modes)|@lezer\/(?!(common|highlight|lr)\/))/.test(id)) return undefined;
            if (/\/node_modules\/(@codemirror|@lezer|@marijn\/find-cluster-break|crelt|style-mod)\//.test(id)) return 'vendor-code';
            // Visionneuse de données (Tabulator, PapaParse), chargée à l'ouverture d'un CSV, TSV, SQL ou SQLite
            // seulement. sql.js vit dans son worker (dataViewer.worker.ts), hors de ce découpage.
            if (/\/node_modules\/(tabulator-tables|papaparse)\//.test(id)) return 'vendor-data';
            if (id.includes('vue') || id.includes('@vue')) return 'vendor-vue';
            
            // Tout le reste des bibliothèques externes dans un gros chunk "vendor"
            return 'vendor';
          }
        }
      }
    }
  }
})
