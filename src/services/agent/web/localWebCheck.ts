import type { WebGuard } from '@/services/aiRuntime/conversation/webGuard';
import { guardNamesFor } from './apiWebTools';
import { LocalWebGuard, precheck, scanHistory, type HistoryItem, type Precheck } from './localWebGuard';

/** Une partie d'un tour d'assistant, réduite à ce que la garde lit. */
interface PartLike { type: string; tool?: { toolCallId: string; name: string; result?: unknown; status?: string } }
interface MessageLike { role: string; content?: string; parts?: PartLike[] }

/** Historique de la conversation affichée, du plus ancien au plus récent (messages système exclus). */
export function historyOf(messages: readonly MessageLike[]): HistoryItem[] {
    const out: HistoryItem[] = [];
    for (const m of messages) {
        if (m.role === 'user' && !m.content?.startsWith('[SYSTEM]')) out.push({ role: 'user', text: m.content ?? '' });
        for (const p of m.parts ?? []) {
            if (p.type !== 'tool' || !p.tool) continue;
            out.push({ role: 'tool', id: p.tool.toolCallId, name: p.tool.name, result: p.tool.result, rejected: p.tool.status === 'rejected' });
        }
    }
    return out;
}

/**
 * Décision de l'appareil avant un appel web par l'API : garde reconstruite depuis la conversation affichée et les
 * noms des membres. Noms illisibles : refus (`web_unavailable`), comme le worker (aucune requête sans garde complète).
 */
export async function checkWebCall(
    orgId: string,
    name: string,
    args: unknown,
    toolCallId: string,
    messages: readonly MessageLike[],
    names: (orgId: string) => Promise<string[]> = guardNamesFor,
): Promise<Precheck> {
    let memberNames: string[];
    try {
        memberNames = await names(orgId);
    } catch {
        return { kind: 'refuse', code: 'web_unavailable' };
    }
    const g = new LocalWebGuard();
    g.addNames(memberNames);
    const h = scanHistory(historyOf(messages), toolCallId, g);
    return precheck(name, args, h, g);
}

/** Motifs d'une confirmation, au format affiché par `PendingActionBar` (comme la garde scellée du runtime). */
export const toWebGuard = (p: Extract<Precheck, { kind: 'confirm' }>): WebGuard => ({
    reasons: p.reasons,
    spans: p.spans.map(([start, end]) => ({ start, end })),
});
