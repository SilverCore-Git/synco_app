/**
 * Carte « Retenir » de `propose_memory` (15 §4.4) : le modèle propose, l'utilisateur décide. L'appel est non bloquant (son
 * résultat immédiat est `{ status: 'proposed' }`) ; le texte vient du modèle, donc d'une source non fiable : il est affiché
 * en texte brut, modifiable, et rien n'est écrit tant que l'utilisateur n'a pas cliqué (PC134, même en mode autonome).
 */
import { cleanMemoryText, MEMORY_CATEGORIES, type MemoryCategory } from './memoryCrypto';
import { saveMemory, type MemoryDeps } from './memoryService';

export interface MemoryProposal {
    text: string;
    category?: MemoryCategory;
}

const isCategory = (v: unknown): v is MemoryCategory => typeof v === 'string' && (MEMORY_CATEGORIES as readonly string[]).includes(v);

/** Arguments de l'appel (objet ou JSON) → proposition, ou `null` si inexploitable. Un texte long est rogné à 500 caractères. */
export function parseProposal(args: unknown): MemoryProposal | null {
    let a: unknown = args;
    if (typeof a === 'string') {
        try { a = JSON.parse(a); } catch { return null; }
    }
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    const o = a as Record<string, unknown>;
    if (typeof o.text !== 'string') return null;
    const text = cleanMemoryText([...o.text.trim()].slice(0, 500).join(''));
    if (text === null) return null;
    return isCategory(o.category) ? { text, category: o.category } : { text };
}

export interface ProposalDecision {
    v: 1;
    state: 'saved' | 'dismissed';
    entryId?: string;
}

const slot = (userId: string, orgId: string, sessionId: string | null, toolCallId: string) =>
    `ai-memory-proposal:${userId}:${orgId}:${sessionId ?? 'new'}:${toolCallId}`;

export async function readDecision(deps: MemoryDeps, orgId: string, sessionId: string | null, toolCallId: string): Promise<ProposalDecision | null> {
    const userId = deps.userId();
    if (!userId) return null;
    const v = await deps.store.get(slot(userId, orgId, sessionId, toolCallId)).catch(() => null);
    if (!v || typeof v !== 'object') return null;
    const d = v as Partial<ProposalDecision>;
    return d.v === 1 && (d.state === 'saved' || d.state === 'dismissed') ? { v: 1, state: d.state, ...(typeof d.entryId === 'string' && { entryId: d.entryId }) } : null;
}

async function writeDecision(deps: MemoryDeps, orgId: string, sessionId: string | null, toolCallId: string, d: ProposalDecision): Promise<void> {
    const userId = deps.userId();
    if (userId) await deps.store.set(slot(userId, orgId, sessionId, toolCallId), d).catch(() => undefined);
}

export async function dismissProposal(deps: MemoryDeps, orgId: string, sessionId: string | null, toolCallId: string): Promise<void> {
    await writeDecision(deps, orgId, sessionId, toolCallId, { v: 1, state: 'dismissed' });
}

/**
 * Clic « Retenir » : écrit le souvenir avec le texte EXACT validé (modifié ou non), la conversation d'origine dans le chiffré.
 * Seul chemin d'écriture déclenché depuis une conversation, et il part d'un geste de l'utilisateur.
 */
export async function acceptProposal(
    deps: MemoryDeps,
    orgId: string,
    sessionId: string | null,
    toolCallId: string,
    input: { text: string; category?: MemoryCategory },
): Promise<{ id: string; expiresAt: Date }> {
    const saved = await saveMemory(deps, orgId, {
        text: input.text,
        ...(input.category && { category: input.category }),
        ...(sessionId && { source: { sessionId } }),
    });
    await writeDecision(deps, orgId, sessionId, toolCallId, { v: 1, state: 'saved', entryId: saved.id });
    return saved;
}
