/**
 * Pièces jointes d'un message (15 §3.2, §3.6 ; 05 §6.2) : références de ressources et extrait de MP.
 *
 * Pur, sans réseau ni Vue. Invariants (testés) :
 * - un extrait de MP n'est construit qu'après l'avertissement accepté (`warningAccepted`), jamais par défaut ;
 * - il est borné : 200 messages et 64 Kio de texte au plus, les plus récents d'abord ; fichiers et images jamais copiés ;
 * - jamais plus de 5 références par message ni 20 ressources par conversation, l'extrait compris ;
 * - une référence ne porte jamais un MP, un ticket de support ni un membre ;
 * - le clair n'existe que le temps de le sceller sous `CK` (AAD `sessionId:messageId:attachments`).
 */
import { decryptAiFieldStrict, encryptAiFieldStrict } from '@/assets/utils/aiActionPlan';

export const MAX_RESOURCES = 20;
export const MAX_REFS_PER_MESSAGE = 5;
export const DM_MAX_MESSAGES = 200;
export const DM_MAX_TEXT_BYTES = 64 * 1024;
/** Version du texte d'avertissement ; enregistrée sur l'appareil seulement (aucune ligne serveur, PC137). */
export const DM_COPY_WARNING_VERSION = 1;

export const RESOURCE_KINDS = ['thread', 'space', 'file', 'folder', 'task', 'event', 'report'] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const RESOURCE_LABEL: Record<ResourceKind, string> = {
    thread: 'Salon', space: 'Espace', file: 'Fichier', folder: 'Dossier', task: 'Tâche', event: 'Évènement', report: 'Rapport',
};

export interface ResourceRef {
    kind: ResourceKind;
    id: string;
    /** Nom affiché (écrit par d'autres : le runtime l'enveloppe `untrusted`). */
    name?: string;
    range?: { from?: string; to?: string };
}

export interface DmLine { at: string; from: 'me' | 'peer'; text: string }

export interface DmExcerpt {
    dmId: string;
    peerId: string;
    peerName?: string;
    range: { from?: string; to?: string; last?: number };
    messages: DmLine[];
}

export interface MessageAttachments {
    v: 1;
    contextRefs?: ResourceRef[];
    dmExcerpt?: DmExcerpt;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const REF_ID = /^[A-Za-z0-9_\-.~@+]{1,100}$/;

export const isResourceKind = (k: string): k is ResourceKind => (RESOURCE_KINDS as readonly string[]).includes(k);

/** Une référence valide : type de la liste fermée (donc jamais `dm`, `support`, `ticket`, `member`) et identifiant conforme. */
export function isValidRef(r: { kind: string; id: string }): boolean {
    return isResourceKind(r.kind) && REF_ID.test(r.id);
}

const utf8 = (s: string): number => new TextEncoder().encode(s).length;

export type AttachmentError =
    | 'warning_not_accepted' | 'empty_excerpt' | 'invalid_peer' | 'too_many_refs' | 'too_many_resources' | 'invalid_ref' | 'caps_missing';

export class AttachmentsError extends Error {
    readonly code: AttachmentError;
    constructor(code: AttachmentError) { super(code); this.code = code; }
}

export interface DmExcerptInput {
    dmId: string;
    peerId: string;
    peerName?: string;
    /** Messages du MP déjà déchiffrés sur l'appareil, du plus ancien au plus récent (fichiers : texte vide ou nom). */
    lines: Array<{ at: string; from: 'me' | 'peer'; text: string; hasFile?: boolean }>;
    range: { from?: string; to?: string; last?: number };
    /** Case « J'ai compris » de l'avertissement : doit être vraie, jamais précochée. */
    warningAccepted: boolean;
}

function selectLines(lines: DmExcerptInput['lines']): { kept: DmLine[]; trimmed: boolean } {
    const all: DmLine[] = lines
        .map(l => ({ at: l.at, from: l.from, text: l.hasFile && !l.text.trim() ? '[fichier]' : l.hasFile ? `${l.text} [fichier]` : l.text }))
        .filter(l => l.text.trim().length > 0);
    const kept: DmLine[] = [];
    let bytes = 0;
    for (let i = all.length - 1; i >= 0 && kept.length < DM_MAX_MESSAGES; i--) {
        const line = all[i]!;
        const size = utf8(line.text);
        if (bytes + size > DM_MAX_TEXT_BYTES) break;
        bytes += size;
        kept.unshift(line);
    }
    return { kept, trimmed: kept.length < all.length };
}

/** Ce que l'extrait contiendrait, pour l'avertissement : rien n'est construit ni joint (aucun contenu rendu). */
export function previewDmExcerpt(lines: DmExcerptInput['lines']): { count: number; trimmed: boolean } {
    const { kept, trimmed } = selectLines(lines);
    return { count: kept.length, trimmed };
}

/**
 * Construit l'extrait figé d'un MP. Refuse sans l'avertissement accepté ; garde les messages les PLUS RÉCENTS qui
 * tiennent dans 200 messages et 64 Kio. Un fichier ou une image du MP n'est jamais copié : « [fichier] » seulement.
 */
export function buildDmExcerpt(input: DmExcerptInput): { excerpt: DmExcerpt; trimmed: boolean } {
    if (input.warningAccepted !== true) throw new AttachmentsError('warning_not_accepted');
    if (!ID.test(input.dmId) || !ID.test(input.peerId)) throw new AttachmentsError('invalid_peer');
    const { kept, trimmed } = selectLines(input.lines);
    if (kept.length === 0) throw new AttachmentsError('empty_excerpt');
    const name = input.peerName?.trim().slice(0, 120);
    return {
        excerpt: { dmId: input.dmId, peerId: input.peerId, ...(name ? { peerName: name } : {}), range: input.range, messages: kept },
        trimmed,
    };
}

/** Ressources comptées : références + extrait. */
export function countResources(a: Pick<MessageAttachments, 'contextRefs' | 'dmExcerpt'>): number {
    return (a.contextRefs?.length ?? 0) + (a.dmExcerpt ? 1 : 0);
}

/**
 * Contrôle final avant envoi. `already` : ressources déjà jointes dans la conversation (20 au plus en tout).
 * Rend `null` quand il n'y a rien à joindre.
 */
export function composeAttachments(
    draft: { refs: ResourceRef[]; excerpt: DmExcerpt | null },
    already = 0,
): MessageAttachments | null {
    if (draft.refs.length > MAX_REFS_PER_MESSAGE) throw new AttachmentsError('too_many_refs');
    for (const r of draft.refs) if (!isValidRef(r)) throw new AttachmentsError('invalid_ref');
    const a: MessageAttachments = { v: 1 };
    if (draft.refs.length) a.contextRefs = draft.refs.map(r => ({ kind: r.kind, id: r.id, ...(r.name ? { name: r.name.slice(0, 120) } : {}), ...(r.range ? { range: r.range } : {}) }));
    if (draft.excerpt) {
        if (draft.excerpt.messages.length > DM_MAX_MESSAGES) throw new AttachmentsError('too_many_resources');
        const bytes = draft.excerpt.messages.reduce((n, m) => n + utf8(m.text), 0);
        if (bytes > DM_MAX_TEXT_BYTES) throw new AttachmentsError('too_many_resources');
        a.dmExcerpt = draft.excerpt;
    }
    if (countResources(a) === 0) return null;
    if (already + countResources(a) > MAX_RESOURCES) throw new AttachmentsError('too_many_resources');
    return a;
}

/** Scelle le clair sous `CK` (AAD `sessionId:messageId:attachments`) ; le clair n'est ni stocké ni journalisé. */
export function sealAttachments(ck: CryptoKey | Uint8Array, sessionId: string, messageId: string, a: MessageAttachments): Promise<string> {
    return encryptAiFieldStrict(ck, sessionId, messageId, 'attachments', JSON.stringify(a));
}

/** Le runtime annonce `attachments` dans `ready.caps` ; sans cela, rien n'est envoyé (il fermerait en 4400). */
export const supportsAttachments = (caps: readonly string[] | null | undefined): boolean => !!caps && caps.includes('attachments');

/** Texte du fournisseur cité dans l'avertissement : celui de l'org pour les conversations runtime (jamais la config locale de l'appareil). */
export function providerNameOfOrg(org: { activeModules?: { aiConfig?: { defaultProvider?: unknown } } } | null | undefined, names: Record<string, string>): string {
    const id = org?.activeModules?.aiConfig?.defaultProvider;
    return typeof id === 'string' && names[id] ? names[id] : 'configuré par votre organisation';
}

/** Ressources déjà jointes dans l'historique d'une conversation : relit `attachments` (scellé sous CK) des messages `user`. */
export async function countSentResources(
    ck: CryptoKey | Uint8Array, sessionId: string, stored: ReadonlyArray<{ id?: unknown; role?: unknown; attachments?: unknown }>,
): Promise<number> {
    let n = 0;
    for (const m of stored) {
        if (m.role !== 'user' || typeof m.id !== 'string' || typeof m.attachments !== 'string' || !m.attachments.startsWith('gcm1:')) continue;
        try {
            const a = JSON.parse(await decryptAiFieldStrict(ck, sessionId, m.id, 'attachments', m.attachments)) as MessageAttachments;
            n += countResources({ contextRefs: Array.isArray(a.contextRefs) ? a.contextRefs : undefined, dmExcerpt: a.dmExcerpt });
        } catch { /* illisible : ne compte pas (le worker applique le même plafond) */ }
    }
    return Math.min(n, MAX_RESOURCES);
}
