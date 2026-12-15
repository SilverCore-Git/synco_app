/**
 * Fichier de tableau blanc (`.excalidraw`) : lecture et écriture du JSON, avec les bornes de Synco.
 *
 * Le format est celui d'Excalidraw (`serializeAsJSON`, type "excalidraw"), pour que les fichiers s'échangent
 * avec excalidraw.com et les autres outils. Ce module ne dépend pas d'Excalidraw (testable sans navigateur) :
 * ce qu'il rend passe ensuite TOUJOURS par `restore` d'Excalidraw, qui migre les fichiers anciens et répare
 * les champs manquants.
 */

import { WHITEBOARD_FORMAT } from '@/assets/utils/textFileFormats';

export const WHITEBOARD_EXT = WHITEBOARD_FORMAT.ext;
export const WHITEBOARD_MIME = WHITEBOARD_FORMAT.mimeType;

/** Taille max d'un tableau enregistré : les images collées y sont stockées en dataURL (limite assumée en v1). */
export const MAX_BOARD_BYTES = 20 * 1024 * 1024;
/** Une image seule : la limite d'Excalidraw à l'insertion (4 Mio), en longueur de dataURL base64. */
export const MAX_BOARD_IMAGE_DATAURL = Math.ceil((4 * 1024 * 1024 * 4) / 3) + 64;

export type BoardErrorCode = 'invalid' | 'too_large' | 'image_too_large';

export class BoardFileError extends Error {
    readonly code: BoardErrorCode;
    constructor(code: BoardErrorCode) {
        super(BOARD_ERROR_MESSAGES[code]);
        this.code = code;
        this.name = 'BoardFileError';
    }
}

export const BOARD_ERROR_MESSAGES: Record<BoardErrorCode, string> = {
    invalid: "Ce fichier n'est pas un tableau blanc Excalidraw valide.",
    too_large: `Le tableau dépasse la taille maximale (${MAX_BOARD_BYTES / 1024 / 1024} Mo). Retirez des images.`,
    image_too_large: 'Une image du tableau dépasse 4 Mo.',
};

/** Contenu brut d'un fichier : à passer à `restore` d'Excalidraw avant usage. */
export interface RawBoard {
    elements: unknown[];
    appState: Record<string, unknown>;
    files: Record<string, { dataURL?: unknown }>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lit un fichier `.excalidraw` déchiffré. Un fichier vide est un tableau vide (fichier tout juste créé). */
export function parseBoard(bytes: Uint8Array): RawBoard {
    if (bytes.byteLength > MAX_BOARD_BYTES) throw new BoardFileError('too_large');
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        throw new BoardFileError('invalid');
    }
    if (text.trim() === '') return { elements: [], appState: {}, files: {} };

    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        throw new BoardFileError('invalid');
    }
    // `type` est présent depuis les toutes premières versions du format ; une bibliothèque
    // (excalidrawlib) ou un autre JSON n'est pas un tableau.
    if (!isRecord(data) || data.type !== 'excalidraw' || !Array.isArray(data.elements)) {
        throw new BoardFileError('invalid');
    }
    return {
        elements: data.elements,
        appState: isRecord(data.appState) ? data.appState : {},
        files: isRecord(data.files) ? (data.files as RawBoard['files']) : {},
    };
}

/** Encode le JSON produit par `serializeAsJSON` et applique les bornes avant tout envoi. */
export function encodeBoard(json: string, files: RawBoard['files'] = {}): Uint8Array {
    for (const file of Object.values(files)) {
        if (typeof file?.dataURL === 'string' && file.dataURL.length > MAX_BOARD_IMAGE_DATAURL) {
            throw new BoardFileError('image_too_large');
        }
    }
    const bytes = new TextEncoder().encode(json);
    if (bytes.byteLength > MAX_BOARD_BYTES) throw new BoardFileError('too_large');
    return bytes;
}

/** Contenu d'un tableau neuf, identique à ce qu'écrit Excalidraw pour une scène vide. */
export function emptyBoardJson(): string {
    return JSON.stringify({
        type: 'excalidraw',
        version: 2,
        source: 'https://app.synco.one',
        elements: [],
        appState: { gridSize: 20, gridStep: 5, gridModeEnabled: false, viewBackgroundColor: '#ffffff' },
        files: {},
    }, null, 2);
}

/** Un fichier est un tableau blanc d'après son extension (des fichiers importés ont un MIME générique). */
export const isWhiteboardFile = (name: string, mimeType?: string): boolean =>
    name.toLowerCase().endsWith(`.${WHITEBOARD_EXT}`) || mimeType === WHITEBOARD_MIME;
