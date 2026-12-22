import { reactive } from 'vue';
import { openedOrg } from '@/assets/var';
import { orgMentionRenderSource } from '@/composables/mentionSource';
import type { ExtractedReference } from '@/composables/useReferences';
import type { DocRefKind } from '@/services/docEditor/docNodes';

/**
 * Libellés des références d'un document (chips). Les personnes et les espaces se lisent dans l'organisation déjà
 * chargée ; le reste (salons, tâches, fichiers, dossiers, rôles) part en un seul appel groupé à
 * /api/mentions/resolve, comme le rendu des messages. Le serveur ne renvoie aucun libellé sans accès.
 */
export interface DocRefLabel {
    label: string;
    ok: boolean;
    spaceId?: string | null;
    pending: boolean;
}

const labels = reactive(new Map<string, DocRefLabel>());
let queue: ExtractedReference[] = [];
let scheduled = false;
const BATCH = 100;

const keyOf = (kind: DocRefKind, id: string) => `${kind}:${id}`;

function localLabel(kind: DocRefKind, id: string): DocRefLabel | null {
    const org = openedOrg.value;
    if (kind === 'user') {
        const u = org?.members?.find((m) => m.user?.id === id)?.user;
        return u ? { label: u.name || u.pseudo || id, ok: true, pending: false } : null;
    }
    if (kind === 'space') {
        const sp = org?.spaces?.find((s) => s.id === id);
        // Un espace dont on n'est pas membre n'est pas dans la liste : rien n'est révélé.
        return sp ? { label: sp.name, ok: true, spaceId: sp.id, pending: false } : { label: 'Accès refusé', ok: false, pending: false };
    }
    return null;
}

async function flush() {
    scheduled = false;
    while (queue.length) {
        const batch = queue.splice(0, BATCH);
        let items: Awaited<ReturnType<typeof orgMentionRenderSource.resolve>> = null;
        try {
            items = await orgMentionRenderSource.resolve(batch);
        } catch (error) {
            console.warn('[Doc] références', error);
        }
        const seen = new Set<string>();
        for (const it of items ?? []) {
            const k = keyOf(it.type, it.id);
            seen.add(k);
            labels.set(k, { label: it.ok ? (it.label ?? it.id) : 'Accès refusé', ok: !!it.ok, spaceId: it.spaceId, pending: false });
        }
        for (const b of batch) {
            const k = keyOf(b.type, b.id);
            const cur = labels.get(k);
            if (!seen.has(k) && cur?.pending) labels.set(k, { ...cur, label: items ? 'Accès refusé' : cur.label === '…' ? 'Introuvable' : cur.label, ok: false, pending: false });
        }
    }
}

/** Libellé (réactif) d'une référence ; lance sa résolution au premier appel. À appeler hors d'un `computed`. */
export function ensureDocRefLabel(kind: DocRefKind, id: string, hint?: string): void {
    const k = keyOf(kind, id);
    const cur = labels.get(k);
    if (cur && !(hint && cur.pending)) return;
    const local = localLabel(kind, id);
    if (local) { labels.set(k, local); return; }
    labels.set(k, { label: hint ?? cur?.label ?? '…', ok: true, pending: true });
    if (cur) return; // déjà en file
    queue.push({ type: kind as ExtractedReference['type'], id });
    if (!scheduled) { scheduled = true; queueMicrotask(() => void flush()); }
}

export function docRefLabel(kind: DocRefKind, id: string): DocRefLabel {
    return labels.get(keyOf(kind, id)) ?? { label: '…', ok: true, pending: true };
}
