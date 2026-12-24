/**
 * Mise en forme commune des barres latérales des fichiers en collaboration (document, tableau blanc, PDF,
 * texte) : nombres, tailles et dates en français, groupes de lignes « libellé → valeur ».
 */

const nf = new Intl.NumberFormat('fr-FR');
const df = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

export const formatNumber = (v: number): string => nf.format(v);

/** Une date lisible, ou null si elle manque ou ne se lit pas. */
export function formatDate(v?: string | Date | null): string | null {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : df.format(d);
}

export function formatBytes(v: number): string {
    if (v < 1024) return `${nf.format(v)} o`;
    if (v < 1024 * 1024) return `${(v / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Ko`;
    return `${(v / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}

/** « 1 page », « 3 pages ». */
export const plural = (count: number, one: string, many: string): string => `${nf.format(count)} ${count > 1 ? many : one}`;

export type PanelRow = [label: string, value: string];
export interface PanelGroup {
    title: string;
    rows: PanelRow[];
}

/**
 * Les lignes qui ont quelque chose à dire : une valeur absente, nulle ou vide n'est pas affichée. Les nombres
 * sont mis en forme.
 */
export function keepRows(rows: [string, string | number | null | undefined | false][]): PanelRow[] {
    const out: PanelRow[] = [];
    for (const [label, value] of rows) {
        if (value === null || value === undefined || value === false || value === 0 || value === '') continue;
        out.push([label, typeof value === 'number' ? nf.format(value) : value]);
    }
    return out;
}

/** Ce que la fenêtre sait du fichier (l'éditeur lui-même n'en sait rien). */
export interface PanelFileInfo {
    size?: number;
    createdAt?: string | Date;
    updatedAt?: string | Date;
}

/** Le groupe « Fichier », le même partout : taille, dates, droit d'accès, session en direct. */
export function fileGroup(info: PanelFileInfo | undefined, opts: { canWrite: boolean; live?: number; extra?: [string, string | number | null][] }): PanelGroup {
    return {
        title: 'Fichier',
        rows: keepRows([
            ...(opts.extra ?? []),
            ['Taille enregistrée', info?.size ? formatBytes(info.size) : null],
            ['Créé le', formatDate(info?.createdAt)],
            ['Modifié le', formatDate(info?.updatedAt)],
            ['Accès', opts.canWrite ? 'Modification' : 'Lecture seule'],
            ['En direct', opts.live && opts.live > 1 ? plural(opts.live, 'personne', 'personnes') : null],
        ]),
    };
}
