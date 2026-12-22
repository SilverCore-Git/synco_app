/**
 * Export JSON d'une conversation Synco AI (mode développeur, Apparence) : l'état affiché de la conversation, tel que
 * l'app l'a déchiffré, avec les appels d'outils (arguments, résultats, statuts). Sert au débogage : on voit exactement
 * ce que l'agent a envoyé à un outil et ce qu'il a reçu en retour. Le fichier reste sur l'appareil, rien ne part
 * vers l'API.
 */

export const CONVERSATION_EXPORT_FORMAT = 'synco-ai-conversation';
export const CONVERSATION_EXPORT_VERSION = 1;

export interface ConversationExportInput {
    orgId: string;
    sessionId: string | null;
    title?: string | null;
    /** `runtime` (runtime de l'org) ou `device` (moteur de cet appareil). */
    regime: 'runtime' | 'device';
    runtime?: { status?: string | null; error?: string | null } | null;
    messages: readonly unknown[];
    now?: Date;
}

/** Copie sérialisable : références circulaires, fonctions et BigInt ne font pas échouer l'export. */
export function toJsonSafe(value: unknown): unknown {
    const seen = new WeakSet<object>();
    return JSON.parse(JSON.stringify(value, (_key, v: unknown) => {
        if (typeof v === 'bigint') return v.toString();
        if (typeof v === 'function' || typeof v === 'symbol') return undefined;
        if (v instanceof Map) return Object.fromEntries(v);
        if (v instanceof Set) return [...v];
        if (v && typeof v === 'object') {
            if (seen.has(v)) return '[Circular]';
            seen.add(v);
        }
        return v;
    }) ?? 'null');
}

export function buildConversationExport(input: ConversationExportInput) {
    return {
        format: CONVERSATION_EXPORT_FORMAT,
        version: CONVERSATION_EXPORT_VERSION,
        exportedAt: (input.now ?? new Date()).toISOString(),
        orgId: input.orgId,
        sessionId: input.sessionId,
        title: input.title ?? null,
        regime: input.regime,
        runtime: input.runtime ?? null,
        messages: toJsonSafe(input.messages),
    };
}

/** `synco-ai-<titre>-<AAAA-MM-JJ-HHMMSS>.json`, sans caractère problématique pour un système de fichiers. */
export function conversationExportFileName(title: string | null | undefined, now: Date = new Date()): string {
    const slug = (title ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    const stamp = now.toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');
    return `synco-ai-${slug || 'conversation'}-${stamp}.json`;
}

/** Import paresseux : `downloadFile` charge le worker de chiffrement, inutile tant qu'on n'exporte pas. */
export async function downloadConversationExport(input: ConversationExportInput): Promise<void> {
    const { saveBlob } = await import('@/assets/utils/downloadFile');
    const now = input.now ?? new Date();
    const payload = buildConversationExport({ ...input, now });
    saveBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), conversationExportFileName(input.title, now));
}
