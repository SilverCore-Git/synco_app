// Excalidraw (tableau blanc) côté build : polices auto-hébergées et découpage des chunks.
//
// - Polices : sans `window.EXCALIDRAW_ASSET_PATH`, Excalidraw les télécharge depuis esm.sh, que la CSP
//   (default-src 'self', pas de font-src) bloque. On les sert donc depuis notre origine, sous
//   EXCALIDRAW_ASSETS_DIR : lues dans node_modules en dev, copiées dans le build (13 Mo, jamais commitées).
//   Le chemin doit rester celui de src/components/whiteboard/excalidrawLoader.ts.
//   Excalidraw ajoute en plus esm.sh comme source de repli de chaque police (tentée à l'export en image) :
//   ce repli est réécrit vers notre origine, pour qu'aucune URL tierce ne subsiste dans le code livré.
// - Chunks : le `manualChunks` de vite.config.ts range tout node_modules dans `vendor`, chargé au
//   démarrage. Les modules qui ne servent qu'au tableau blanc (Excalidraw, React et leurs dépendances) en
//   sont exclus pour rester derrière l'import paresseux : zéro impact sur le reste de l'app.

import fs from 'fs';
import path from 'path';
import type { Plugin } from 'vite';

export const EXCALIDRAW_ASSETS_DIR = 'excalidraw-assets';

const fontsDir = (root: string) => path.join(root, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts');

function listFiles(dir: string, prefix = ''): string[] {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) return listFiles(path.join(dir, entry.name), rel);
        return entry.isFile() ? [rel] : [];
    });
}

const EXCALIDRAW_DIST = /@excalidraw[\\/]excalidraw[\\/]dist[\\/].*\.js$/;
const FALLBACK_URL = /("ASSETS_FALLBACK_URL",\s*)`https:\/\/esm\.sh\/[\s\S]*?\/dist\/prod\/`/;

/** Remplace le repli esm.sh des polices par notre dossier ; `null` si le fichier n'en contient pas. */
export function rewriteFontFallback(code: string, base: string): string | null {
    if (!code.includes('https://esm.sh/')) return null;
    const out = code.replace(FALLBACK_URL, `$1\`\${window.location.origin}${base}${EXCALIDRAW_ASSETS_DIR}/\``);
    // Motif introuvable (nouvelle version d'Excalidraw) : on échoue plutôt que de livrer l'URL tierce.
    if (out.includes('https://esm.sh/')) throw new Error('[excalidraw-assets] repli esm.sh des polices non réécrit : vérifier vite/excalidraw.ts');
    return out;
}

/** Sert (dev) puis copie (build) les polices d'Excalidraw sous /excalidraw-assets/fonts/. */
export function excalidrawAssetsPlugin(): Plugin {
    let root = process.cwd();
    let isBuild = false;
    let base = '/';
    return {
        name: 'excalidraw-assets',
        // Dev : Excalidraw est pré-bundlé par esbuild, qui ne passe pas par `transform`.
        config(config) {
            const devBase = config.base ?? '/';
            return {
                optimizeDeps: {
                    esbuildOptions: {
                        plugins: [{
                            name: 'excalidraw-font-fallback',
                            setup(build) {
                                build.onLoad({ filter: EXCALIDRAW_DIST }, (args) => {
                                    const code = rewriteFontFallback(fs.readFileSync(args.path, 'utf-8'), devBase);
                                    return code === null ? undefined : { contents: code, loader: 'js' };
                                });
                            },
                        }],
                    },
                },
            };
        },
        configResolved(config) {
            root = config.root;
            isBuild = config.command === 'build';
            base = config.base;
        },
        transform(code, id) {
            if (!EXCALIDRAW_DIST.test(id.split('?')[0]!)) return null;
            const out = rewriteFontFallback(code, base);
            return out === null ? null : { code: out, map: null };
        },
        configureServer(server) {
            const base = fontsDir(root);
            server.middlewares.use(`/${EXCALIDRAW_ASSETS_DIR}/fonts/`, (req, res, next) => {
                const rel = decodeURIComponent((req.url ?? '').split('?')[0]!).replace(/^\/+/, '');
                const file = path.resolve(base, rel);
                // Jamais en dehors du dossier des polices (../, chemin absolu…).
                if (!file.startsWith(base + path.sep) || !file.endsWith('.woff2') || !fs.existsSync(file)) return next();
                res.setHeader('Content-Type', 'font/woff2');
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
                fs.createReadStream(file).pipe(res);
            });
        },
        generateBundle() {
            if (!isBuild) return;
            const base = fontsDir(root);
            const files = listFiles(base).filter((f) => f.endsWith('.woff2'));
            if (files.length === 0) this.error('[excalidraw-assets] aucune police trouvée dans ' + base);
            for (const rel of files) {
                this.emitFile({ type: 'asset', fileName: `${EXCALIDRAW_ASSETS_DIR}/fonts/${rel}`, source: fs.readFileSync(path.join(base, rel)) });
            }
        },
    };
}

type ModuleInfoLookup = (id: string) => { importers: readonly string[]; dynamicImporters: readonly string[] } | null;

// Code de l'app propre au tableau blanc : seul endroit qui importe Excalidraw et React.
const WHITEBOARD_SRC = /[\\/]src[\\/]components[\\/]whiteboard[\\/]/;

/**
 * Test « module de node_modules utilisé seulement par le tableau blanc », d'après le graphe de Rollup :
 * tous ses importeurs (statiques ou dynamiques) sont eux-mêmes propres au tableau blanc. Un paquet qu'une
 * autre partie de l'app importe aussi reste dans `vendor` (déjà chargé au démarrage). Un test par build.
 * `alsoLazy` : sources d'autres vues chargées à la demande, comptées comme le tableau blanc (un paquet qu'elles
 * partagent avec lui, comme d3 pour Mermaid et markmap, reste ainsi hors du démarrage).
 */
export function createWhiteboardModuleTest(alsoLazy?: RegExp): (id: string, getModuleInfo: ModuleInfoLookup) => boolean {
    const memo = new Map<string, boolean>();
    const test = (id: string, getModuleInfo: ModuleInfoLookup): boolean => {
        if (WHITEBOARD_SRC.test(id) || alsoLazy?.test(id)) return true;
        if (!id.includes('node_modules')) return false; // reste de l'app
        const known = memo.get(id);
        if (known !== undefined) return known;
        memo.set(id, true); // cycle d'imports : hypothèse provisoire (au pire, module chargé plus tôt que nécessaire)
        const info = getModuleInfo(id);
        const importers = info ? [...info.importers, ...info.dynamicImporters] : [];
        const result = importers.length > 0 && importers.every((importer) => test(importer, getModuleInfo));
        memo.set(id, result);
        return result;
    };
    return test;
}
