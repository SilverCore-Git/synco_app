/**
 * Motifs de la garde web (10 §4.4) de l'appel en attente, partagés par la page IA et le dock : lus dans l'attente
 * scellée (L20 SR1), d'abord dans le dernier snapshot reçu, sinon relue par l'API et ouverte sous `CK`
 * (`loadWebGuard`). État `error` : attente non vérifiable, l'envoi n'est pas proposé. Les sources sont injectées.
 */
import { ref, watch, type Ref } from 'vue';
import { loadWebGuard, type GuardSources, type WebGuard } from './webGuard';

export type WebGuardState = 'loading' | 'ready' | 'none' | 'error';

export interface WebGuardInput {
    /** Appel web en attente (`null` : aucun, ou pas une conversation runtime). */
    toolCallId: () => string | null;
    sessionId: () => string | null | undefined;
    /** `pendingToolCall` du dernier snapshot (porte `guard` et `nonce`, authentifiés par `CK`). */
    snapshotPending: () => unknown;
    /** Relecture par l'API quand le snapshot ne porte pas l'appel (évènement reçu après lui). */
    fetchPending: () => Promise<unknown>;
    openKey: () => Promise<CryptoKey>;
}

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
            const g = await loadWebGuard({
                snapshotPending: input.snapshotPending,
                fetchPending: input.fetchPending,
                openKey: input.openKey,
            } satisfies GuardSources, sessionId, toolCallId);
            if (mine !== token) return;
            guard.value = g;
            state.value = 'ready';
        } catch {
            if (mine === token) state.value = 'error';
        }
    }, { immediate: true });
    return { guard, state };
}
