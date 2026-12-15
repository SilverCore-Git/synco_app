// Excalidraw (tableau blanc) côté build : polices auto-hébergées et découpage des chunks.
//
// - Polices : sans `window.EXCALIDRAW_ASSET_PATH`, Excalidraw les télécharge depuis esm.sh, que la CSP
//   (default-src 'self', pas de font-src) bloque. On les sert donc depuis notre origine, sous
//   EXCALIDRAW_ASSETS_DIR : lues dans node_modules en dev, copiées dans le build (13 Mo, jamais commitées).
//   Le chemin doit rester celui de src/components/whiteboard/excalidrawLoader.ts.
//   Excalidraw ajoute en plus esm.sh comme source de repli de chaque police (tentée à l'export en image) :
//   ce repli est réécrit vers notre origine, pour qu'aucune URL tierce ne subsiste dans le code livré.
// - Chunks : le `manualChunks` de vite.config.ts range tout node_modules dans `vendor`, chargé au
//   démarrage. Les paquets qui ne servent qu'à Excalidraw (React compris) en sont exclus pour rester
//   derrière l'import paresseux du tableau blanc : zéro impact sur le reste de l'app.

import fs from 'fs';
import path from 'path';
import type { Plugin } from 'vite';

export const EXCALIDRAW_ASSETS_DIR = 'excalidraw-assets';

const ISLAND_ROOTS = ['@excalidraw/excalidraw', 'react', 'react-dom'];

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

type PackageJson = { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; peerDependencies?: Record<string, string> };

function readPackage(root: string, name: string): PackageJson | null {
    try {
        return JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf-8'));
    } catch {
        return null; // dépendance optionnelle absente
    }
}

/** Fermeture des dépendances installées, par nom de paquet. */
function dependencyClosure(root: string, starts: string[]): Set<string> {
    const seen = new Set<string>();
    const queue = [...starts];
    while (queue.length) {
        const name = queue.pop()!;
        if (seen.has(name)) continue;
        const pkg = readPackage(root, name);
        if (!pkg) continue;
        seen.add(name);
        for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies })) {
            if (!seen.has(dep)) queue.push(dep);
        }
    }
    return seen;
}

/**
 * Paquets utilisés UNIQUEMENT par Excalidraw et React : ceux qu'une autre dépendance de l'app utilise aussi
 * restent dans `vendor` (ils y sont déjà chargés), les autres suivent l'import paresseux.
 */
export function excalidrawOnlyPackages(root: string): Set<string> {
    const app = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8')) as PackageJson;
    const others = Object.keys(app.dependencies ?? {}).filter((n) => !ISLAND_ROOTS.includes(n));
    const shared = dependencyClosure(root, others);
    return new Set([...dependencyClosure(root, ISLAND_ROOTS)].filter((n) => !shared.has(n)));
}

/** Nom du paquet d'un module de node_modules (dernier segment, pour les copies imbriquées). */
export function packageNameOf(id: string): string | null {
    const i = id.lastIndexOf('node_modules/');
    if (i < 0) return null;
    const parts = id.slice(i + 'node_modules/'.length).split('/');
    return parts[0]!.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]!;
}
