/**
 * Barre latérale du tableau blanc : cadres et statistiques de la scène, calculés sur l'appareil à partir des
 * éléments d'Excalidraw (déjà déchiffrés en mémoire). Fonctions pures, sans dépendance à Excalidraw : seule la
 * forme des éléments compte.
 */

/** Ce qui est lu d'un élément Excalidraw. */
export interface BoardElementLike {
    id: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
    isDeleted?: boolean;
    /** Texte (élément `text`). */
    text?: string;
    /** Nom d'un cadre, null s'il n'en a pas. */
    name?: string | null;
    /** Cadre qui contient l'élément. */
    frameId?: string | null;
    /** Image : identifiant du fichier dans `files`. */
    fileId?: string | null;
}

/** Ce qui est lu d'un fichier intégré (image). */
export interface BoardFileLike {
    dataURL: string;
}

export interface BoardFrame {
    id: string;
    /** Nom donné au cadre, ou « Cadre N » dans l'ordre de lecture. */
    name: string;
    named: boolean;
    /** Éléments posés dans le cadre. */
    children: number;
}

export interface BoardStats {
    elements: number;
    shapes: number;
    arrows: number;
    lines: number;
    freedraw: number;
    texts: number;
    images: number;
    frames: number;
    embeds: number;
    words: number;
    characters: number;
    /** Poids des images intégrées (octets décodés), une fois chacune. */
    imageBytes: number;
    /** Étendue de la scène, en pixels du tableau ; null pour un tableau vide. */
    extent: { width: number; height: number } | null;
}

const SHAPES = new Set(['rectangle', 'diamond', 'ellipse']);
const FRAMES = new Set(['frame', 'magicframe']);
const EMBEDS = new Set(['embeddable', 'iframe']);

const live = (elements: readonly BoardElementLike[]) => elements.filter((e) => !e.isDeleted && e.type !== 'selection');

const wordCount = (text: string): number => text.split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Octets d'une URL data: en base64 (taille décodée), ou sa longueur pour une autre forme. */
export function dataUrlBytes(dataURL: string): number {
    const comma = dataURL.indexOf(',');
    if (comma < 0) return dataURL.length;
    const payload = dataURL.slice(comma + 1);
    if (!/;base64$/i.test(dataURL.slice(0, comma))) return payload.length;
    const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
}

/**
 * Cadres de la scène dans l'ordre de lecture (de haut en bas, puis de gauche à droite ; deux cadres dont le haut
 * est à moins de la moitié de la hauteur du plus petit sont sur la même ligne).
 */
export function boardFrames(elements: readonly BoardElementLike[]): BoardFrame[] {
    const shown = live(elements);
    const frames = shown.filter((e) => FRAMES.has(e.type));
    const sameRow = (a: BoardElementLike, b: BoardElementLike) => Math.abs(a.y - b.y) < Math.min(Math.abs(a.height), Math.abs(b.height)) / 2;
    frames.sort((a, b) => (sameRow(a, b) ? a.x - b.x : a.y - b.y));
    const counts = new Map<string, number>();
    for (const e of shown) if (e.frameId) counts.set(e.frameId, (counts.get(e.frameId) ?? 0) + 1);
    return frames.map((f, i) => {
        const name = f.name?.trim();
        return { id: f.id, name: name || `Cadre ${i + 1}`, named: !!name, children: counts.get(f.id) ?? 0 };
    });
}

export function boardStats(elements: readonly BoardElementLike[], files: Readonly<Record<string, BoardFileLike | undefined>>): BoardStats {
    const shown = live(elements);
    const stats: BoardStats = {
        elements: 0, shapes: 0, arrows: 0, lines: 0, freedraw: 0, texts: 0, images: 0, frames: 0, embeds: 0,
        words: 0, characters: 0, imageBytes: 0, extent: null,
    };
    const imageFiles = new Set<string>();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const e of shown) {
        if (FRAMES.has(e.type)) stats.frames++;
        else {
            stats.elements++;
            if (SHAPES.has(e.type)) stats.shapes++;
            else if (e.type === 'arrow') stats.arrows++;
            else if (e.type === 'line') stats.lines++;
            else if (e.type === 'freedraw') stats.freedraw++;
            else if (e.type === 'image') { stats.images++; if (e.fileId) imageFiles.add(e.fileId); }
            else if (EMBEDS.has(e.type)) stats.embeds++;
            else if (e.type === 'text') {
                stats.texts++;
                const text = e.text ?? '';
                stats.words += wordCount(text);
                stats.characters += [...text.replace(/\s/gu, '')].length;
            }
        }
        // Largeur et hauteur négatives possibles (flèches, lignes tracées vers la gauche ou le haut).
        const x1 = Math.min(e.x, e.x + e.width), x2 = Math.max(e.x, e.x + e.width);
        const y1 = Math.min(e.y, e.y + e.height), y2 = Math.max(e.y, e.y + e.height);
        minX = Math.min(minX, x1); minY = Math.min(minY, y1);
        maxX = Math.max(maxX, x2); maxY = Math.max(maxY, y2);
    }
    for (const id of imageFiles) {
        const file = files[id];
        if (file) stats.imageBytes += dataUrlBytes(file.dataURL);
    }
    if (shown.length) stats.extent = { width: Math.round(maxX - minX), height: Math.round(maxY - minY) };
    return stats;
}
