import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

/**
 * Bundle de production de la page d'essai du Worker de clé (kem-key-worker.html), pour vérifier que
 * Vite emballe le Worker module comme dans l'application (rien ne l'importe encore en P0).
 *
 *   node node_modules/vite/bin/vite.js build --config tests/browser/vite.kem-key-worker.config.ts
 *   → node_modules/.kem-key-worker/ (à servir par n'importe quel serveur statique)
 */
const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
    root,
    base: './',
    publicDir: false,
    resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } },
    worker: { format: 'es' },
    build: {
        outDir: fileURLToPath(new URL('../../node_modules/.kem-key-worker', import.meta.url)),
        emptyOutDir: true,
        rollupOptions: { input: fileURLToPath(new URL('./kem-key-worker.html', import.meta.url)) },
    },
});
