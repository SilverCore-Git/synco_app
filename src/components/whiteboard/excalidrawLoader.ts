// Chargement paresseux d'Excalidraw (tableau blanc) et de React : rien de tout ça n'est dans le bundle
// de démarrage (cf. vite/excalidraw.ts). Un seul chargement par session, partagé par tous les tableaux.

declare global {
    interface Window {
        /** Lu par Excalidraw pour trouver ses polices ; sinon il les demande à esm.sh (bloqué par la CSP). */
        EXCALIDRAW_ASSET_PATH?: string | string[];
    }
}

/** Même dossier que EXCALIDRAW_ASSETS_DIR de vite/excalidraw.ts (servi en dev, copié au build). */
const ASSETS_DIR = 'excalidraw-assets';

export type ExcalidrawModule = typeof import('@excalidraw/excalidraw');

export interface ExcalidrawRuntime {
    excalidraw: ExcalidrawModule;
    createElement: typeof import('react').createElement;
    createRoot: typeof import('react-dom/client').createRoot;
}

let runtime: Promise<ExcalidrawRuntime> | null = null;

export function loadExcalidraw(): Promise<ExcalidrawRuntime> {
    if (!runtime) {
        // Avant le premier import : Excalidraw lit la variable quand il enregistre ses polices.
        window.EXCALIDRAW_ASSET_PATH = `${import.meta.env.BASE_URL}${ASSETS_DIR}/`;
        runtime = Promise.all([
            import('@excalidraw/excalidraw'),
            import('react'),
            import('react-dom/client'),
            import('@excalidraw/excalidraw/index.css'),
        ]).then(([excalidraw, react, reactDom]) => ({
            excalidraw,
            createElement: react.createElement,
            createRoot: reactDom.createRoot,
        }));
        // Échec (hors ligne, chunk introuvable après une mise à jour) : on pourra réessayer.
        runtime.catch(() => { runtime = null; });
    }
    return runtime;
}
