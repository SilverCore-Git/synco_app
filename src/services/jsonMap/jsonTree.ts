// Carte mentale d'un JSON : conversion d'une valeur JSON en arbre markmap (@markmap/core). Fonctions pures, sans DOM
// ni réseau, pour pouvoir les tester avec bun.
//
// Les libellés sont des nœuds mdast en ligne (texte, gras, code) : markmap les dessine en SVG comme du texte, jamais
// comme du HTML, donc un JSON piégé (« <img onerror=…> ») ne peut rien exécuter.
import { assignIds, type Inline, type MarkmapNode } from '@markmap/core';

const JSON_EXTENSIONS = ['json', 'geojson', 'jsonld', 'webmanifest'];

/** Vrai si le fichier s'ouvre aussi en carte mentale (extension seulement : le MIME d'un .json varie). */
export function isJsonMapFile(filename: string): boolean {
    const dot = filename.lastIndexOf('.');
    return dot >= 0 && JSON_EXTENSIONS.includes(filename.slice(dot + 1).toLowerCase());
}

export interface JsonMapLimits {
    /** Nœuds au plus dans tout l'arbre ; au-delà, les branches restantes sont résumées. */
    maxNodes: number;
    /** Enfants au plus par objet ou tableau ; les suivants sont résumés en un nœud. */
    maxChildren: number;
    /** Caractères au plus d'une chaîne affichée. */
    maxText: number;
}

export const DEFAULT_LIMITS: JsonMapLimits = { maxNodes: 5000, maxChildren: 200, maxText: 120 };

export type JsonMapResult =
    | { ok: true; root: MarkmapNode; nodes: number; truncated: boolean }
    | { ok: false; error: string; line?: number; column?: number };

/** Champs qui nomment un élément de tableau, dans l'ordre de préférence. */
const NAME_FIELDS = ['name', 'title', 'label', 'nom', 'titre', 'key', 'id', 'type'];

const text = (value: string): Inline => ({ type: 'text', value });
const strong = (value: string): Inline => ({ type: 'strong', children: [text(value)] });
const code = (value: string): Inline => ({ type: 'inlineCode', value });

function node(content: Inline[], children: MarkmapNode[] = []): MarkmapNode {
    return { id: '', type: 'json', content, notes: [], data: {}, children };
}

/** Chaîne coupée à `max` caractères (sans couper une paire de substitution), sur une seule ligne. */
export function clip(value: string, max: number): string {
    const flat = value.replace(/\s+/g, ' ');
    const chars = Array.from(flat);
    return chars.length <= max ? flat : `${chars.slice(0, max).join('')}…`;
}

const formatCount = (n: number) => n.toLocaleString('fr-FR');

/** Valeur simple telle qu'affichée : chaînes entre guillemets, le reste tel quel. */
function scalar(value: unknown, limits: JsonMapLimits): string {
    if (typeof value === 'string') return `"${clip(value, limits.maxText)}"`;
    return String(value);
}

/** Résumé d'un objet ou d'un tableau : « {3} », « [12] ». */
function shape(value: object): string {
    return Array.isArray(value) ? `[${formatCount(value.length)}]` : `{${formatCount(Object.keys(value).length)}}`;
}

/** Nom lisible d'un élément de tableau qui est un objet (« name », « title »…), ou null. */
export function itemName(value: unknown): string | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const rec = value as Record<string, unknown>;
    for (const field of NAME_FIELDS) {
        const v = rec[field];
        if ((typeof v === 'string' && v.trim()) || typeof v === 'number') return clip(String(v), 60);
    }
    return null;
}

/**
 * Arbre markmap d'une valeur JSON déjà lue. `rootLabel` nomme la racine (en général le nom du fichier).
 * Les ids sont stables (calculés d'après le chemin) : un repli survit à une modification ailleurs dans le fichier.
 */
export function jsonToTree(value: unknown, rootLabel: string, limits: JsonMapLimits = DEFAULT_LIMITS)
    : { root: MarkmapNode; nodes: number; truncated: boolean } {
    let budget = limits.maxNodes - 1; // la racine compte
    let truncated = false;

    const children = (container: object): MarkmapNode[] => {
        const entries: [string, unknown][] = Array.isArray(container)
            ? container.map((v, i) => [`[${i}]`, v])
            : Object.entries(container);
        const out: MarkmapNode[] = [];
        for (const [i, [key, v]] of entries.entries()) {
            if (i >= limits.maxChildren || budget <= 0) {
                truncated = true;
                out.push(node([text(`… ${formatCount(entries.length - i)} de plus (voir la vue Texte)`)]));
                break;
            }
            budget--;
            out.push(entry(key, v, Array.isArray(container)));
        }
        return out;
    };

    const entry = (key: string, v: unknown, inArray: boolean): MarkmapNode => {
        if (v !== null && typeof v === 'object') {
            const name = inArray ? itemName(v) : null;
            const label: Inline[] = [strong(key)];
            if (name) label.push(text(` · ${name}`));
            label.push(text(` ${shape(v)}`));
            return node(label, children(v));
        }
        return node([strong(key), text(' '), code(scalar(v, limits))]);
    };

    const root = value !== null && typeof value === 'object'
        ? node([strong(rootLabel), text(` ${shape(value)}`)], children(value))
        : node([strong(rootLabel), text(' '), code(scalar(value, limits))]);
    assignIds(root);
    return { root, nodes: limits.maxNodes - budget, truncated };
}

/** Ligne et colonne (à partir de 1) d'une position dans le texte. */
export function lineColumnAt(source: string, position: number): { line: number; column: number } {
    const before = source.slice(0, Math.max(0, position));
    const lines = before.split('\n');
    return { line: lines.length, column: (lines[lines.length - 1] ?? '').length + 1 };
}

/** Lit un texte JSON et en fait un arbre ; en cas d'erreur de syntaxe, la position quand le moteur la donne. */
export function parseJsonForMap(source: string, rootLabel: string, limits: JsonMapLimits = DEFAULT_LIMITS): JsonMapResult {
    const body = source.replace(/^\uFEFF/, '');
    if (!body.trim()) return { ok: false, error: 'Le fichier est vide.' };
    let value: unknown;
    try {
        value = JSON.parse(body);
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        const line = /line (\d+) column (\d+)/i.exec(message);
        if (line) return { ok: false, error: message, line: Number(line[1]), column: Number(line[2]) };
        const pos = /position (\d+)/i.exec(message);
        if (pos) return { ok: false, error: message, ...lineColumnAt(body, Number(pos[1])) };
        return { ok: false, error: message };
    }
    return { ok: true, ...jsonToTree(value, rootLabel, limits) };
}

/**
 * Profondeur de repli de départ : la plus grande qui laisse au plus `maxVisible` nœuds visibles (au-delà, les libellés deviennent illisibles une fois la carte ajustée à la fenêtre) (au moins 1, la
 * racine et ses enfants), sans dépasser la profondeur de l'arbre. Même sens que l'option `foldLevel` de markmap :
 * les nœuds à cette profondeur et au-delà sont repliés.
 */
export function initialFoldLevel(root: MarkmapNode, maxVisible = 80): number {
    const perDepth: number[] = [];
    const walk = (n: MarkmapNode, depth: number) => {
        perDepth[depth] = (perDepth[depth] ?? 0) + 1;
        for (const c of n.children) walk(c, depth + 1);
    };
    walk(root, 0);
    // Repli au niveau L : nœuds visibles = profondeurs 0..L (les nœuds au niveau L sont affichés, repliés).
    const at = (depth: number) => perDepth[depth] ?? 0;
    let visible = at(0) + at(1);
    let level = 1;
    while (level + 1 < perDepth.length && visible + at(level + 1) <= maxVisible) {
        visible += at(level + 1);
        level++;
    }
    return level;
}
