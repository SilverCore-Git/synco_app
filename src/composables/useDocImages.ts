import { fetchDecryptedFile } from '@/assets/utils/downloadFile';

/**
 * Images d'un document : des fichiers Synco chiffrés, écrits `![alt](synco://file/<id>)` dans le Markdown, déchiffrés
 * sur l'appareil. Une image déjà ouverte dans la session n'est ni re-téléchargée ni re-déchiffrée.
 */
const SYNCO_FILE = /^synco:\/\/file\/([a-zA-Z0-9_-]{1,64})$/;

export const syncoFileId = (src: unknown): string | null => (typeof src === 'string' ? SYNCO_FILE.exec(src)?.[1] ?? null : null);
export const syncoImageSrc = (fileId: string): string => `synco://file/${fileId}`;

/** Formats affichés (une image SVG passe par <img> : ses scripts ne s'exécutent pas). */
export const DOC_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml']);
export const DOC_IMAGE_MAX_BYTES = 20 * 1024 * 1024;

const blobs = new Map<string, Promise<Blob>>();
const urls = new Map<string, Promise<string>>();

export function docImageBlob(fileId: string): Promise<Blob> {
    let p = blobs.get(fileId);
    if (!p) {
        p = fetchDecryptedFile(fileId).then(({ buffer, metadata }) => {
            if (!DOC_IMAGE_TYPES.has(metadata.mimeType)) throw new Error('not_an_image');
            return new Blob([buffer], { type: metadata.mimeType });
        });
        // Un échec (réseau, droits) n'est pas mis en cache : la prochaine ouverture réessaie.
        p.catch(() => { blobs.delete(fileId); urls.delete(fileId); });
        blobs.set(fileId, p);
    }
    return p;
}

export function docImageUrl(fileId: string): Promise<string> {
    let p = urls.get(fileId);
    if (!p) {
        p = docImageBlob(fileId).then((b) => URL.createObjectURL(b));
        urls.set(fileId, p);
    }
    return p;
}

/** Fichier envoyé depuis l'éditeur, avant qu'il soit lu : il s'affiche sans aller-retour. */
export function primeDocImage(fileId: string, file: Blob): void {
    blobs.set(fileId, Promise.resolve(file));
}
