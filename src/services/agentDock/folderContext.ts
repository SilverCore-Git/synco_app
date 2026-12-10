/**
 * « Ouvrir Synco AI dans ce dossier » : le contexte d'un dossier du File Manager (ou de sa racine), avec ce que
 * l'utilisateur y voit (chemin, sous-dossiers, fichiers et leurs identifiants). Pur et sans réseau : seules les
 * métadonnées déjà affichées sont jointes, jamais le contenu des fichiers (l'agent le lit avec `read_file`).
 */

import { formatFileSize } from '@/components/ai/results/filesResultModel';
import { MAX_INLINE_CONTENT_CHARS, ROOT_FOLDER_ID, type AgentContext } from './context';

export interface FolderListingFolder { id: string; name: string }
export interface FolderListingFile { id: string; name: string; mimeType?: string; size?: number }

export interface FolderListingInput {
    spaceId: string;
    /** `ROOT_FOLDER_ID` pour la racine. */
    folderId: string;
    /** Noms des dossiers parents puis du dossier courant, racine exclue. */
    path: string[];
    folders: FolderListingFolder[];
    files: FolderListingFile[];
}

/** Marge laissée sous `MAX_INLINE_CONTENT_CHARS` pour la ligne de coupe. */
const CUT_MARGIN = 200;

const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim();

function fileLine(f: FolderListingFile): string {
    const meta = [f.mimeType, formatFileSize(f.size)].filter(Boolean).join(', ');
    return `- « ${oneLine(f.name)} »${meta ? ` — ${meta}` : ''} (id ${f.id})`;
}

/** La liste visible du dossier, coupée proprement si elle dépasse ce qui peut être joint au message. */
export function buildFolderListing(input: FolderListingInput): string {
    const isRoot = input.folderId === ROOT_FOLDER_ID;
    const head = [
        `Chemin : ${['Racine', ...input.path.map(oneLine)].join(' / ')}`,
        `Espace : ${input.spaceId} ; dossier : ${isRoot ? 'racine (pas de folderId)' : input.folderId}`,
    ];
    if (!input.folders.length && !input.files.length) return [...head, 'Ce dossier est vide.'].join('\n');

    const items: string[] = [];
    if (input.folders.length) {
        items.push(`Sous-dossiers (${input.folders.length}) :`);
        for (const f of input.folders) items.push(`- « ${oneLine(f.name)} » (id ${f.id})`);
    }
    if (input.files.length) {
        items.push(`Fichiers (${input.files.length}) :`);
        for (const f of input.files) items.push(fileLine(f));
    }

    const budget = MAX_INLINE_CONTENT_CHARS - CUT_MARGIN;
    const out = [...head];
    let length = out.join('\n').length;
    let omitted = 0;
    for (const line of items) {
        if (omitted || length + line.length + 1 > budget) {
            if (line.startsWith('- ')) omitted++;
            continue;
        }
        out.push(line);
        length += line.length + 1;
    }
    if (omitted) out.push(`… et ${omitted} autre(s) élément(s) non repris ici (liste complète par les outils de fichiers).`);
    return out.join('\n');
}

const plural = (n: number, one: string, many: string): string => `${n} ${n > 1 ? many : one}`;

/** Contexte « dossier » prêt pour `askSynco` : référence (espace + dossier) et liste visible jointe. */
export function buildFolderContext(input: FolderListingInput): AgentContext {
    const isRoot = input.folderId === ROOT_FOLDER_ID;
    return {
        kind: 'folder',
        id: input.folderId,
        spaceId: input.spaceId,
        name: isRoot ? 'Racine' : (input.path[input.path.length - 1] ?? 'Dossier'),
        detail: `${plural(input.folders.length, 'dossier', 'dossiers')} · ${plural(input.files.length, 'fichier', 'fichiers')}`,
        content: buildFolderListing(input),
    };
}
