/**
 * Motifs de la garde web (10 §4.4) de l'appel en attente, partagés par la page IA et le dock : lus d'abord dans le
 * `guard` du dernier snapshot reçu (`pendingToolCall` déjà dans le flux), sinon relus par l'API, puis déchiffrés sous
 * `CK` (`loadWebGuard`). Jamais bloquant : sans motifs, la carte montre le texte exact. Les sources sont injectées.
 */
import { ref, watch, type Ref } from 'vue';
import { loadWebGuard, type GuardSources, type WebGuard } from './webGuard';

export type WebGuardState = 'loading' | 'ready' | 'none' | 'error';

export interface WebGuardInput {
    /** Appel web en attente (`null` : aucun, ou pas une conversation runtime). */
    toolCallId: () => string | null;
    sessionId: () => string | null | undefined;
    /** `pendingToolCall` du dernier snapshot (porte `guard` quand le runtime l'a joint). */
    snapshotPending: () => unknown;
    /** Relecture par l'API quand le snapshot ne porte pas l'appel (évènement reçu après lui). */
    fetchPending: () => Promise<unknown>;
    openKey: () => Promise<CryptoKey>;
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function useWebGuard(input: WebGuardInput): { guard: Ref<WebGuard | null>; state: Ref<WebGuardState> } {
    const guard = ref<WebGuard | null>(null);
    const state = ref<WebGuardState>('none');
    let token = 0;
    watch(input.toolCallId, async (toolCallId) => {
        const mine = ++token;
        guard.value = null;
        state.value = 'none';
        const sessionId = input.sessionId();
        if (!toolCallId || !sessionId) return;
        state.value = 'loading';
        try {
            const snap = input.snapshotPending();
            const fromSnapshot = isRec(snap) && snap.id === toolCallId && typeof snap.guard === 'string';
            const g = await loadWebGuard({
                fetchPending: () => (fromSnapshot ? Promise.resolve(snap) : input.fetchPending()),
                openKey: input.openKey,
            } satisfies GuardSources, sessionId, toolCallId);
            if (mine !== token) return;
            guard.value = g;
            state.value = g ? 'ready' : 'none';
        } catch {
            if (mine === token) state.value = 'error';
        }
    }, { immediate: true });
    return { guard, state };
}
