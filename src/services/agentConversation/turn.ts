import { effectScope, watch, type Ref } from 'vue';

/**
 * Tour local ou serveur lancé par une surface (L23). Il garde la conversation qu'il avait au départ (identifiant ET
 * tableau de messages) : si la conversation affichée change (une autre est chargée, une nouvelle est ouverte), le tour
 * est abandonné aussitôt, avant de lire, d'écrire ou de synchroniser l'autre conversation.
 *
 * Seul le tour lui-même peut faire adopter un identifiant à la conversation :
 * - `any` : évènement `session` du flux (synchrone, rien ne peut s'intercaler) ;
 * - `create` : synchro de fin de tour qui crée la conversation (seulement si elle n'avait pas encore d'identifiant).
 * `onAdopt` n'est appelé que pour la création de la conversation de CE tour : un brouillon du dock ne se lie jamais
 * au tour d'une autre surface.
 */

export interface TurnHooks {
    onAdopt(sessionId: string): void;
    onAbort(): void;
}

export interface TurnGuard<M> {
    readonly thread: M[];
    readonly sessionId: string | null;
    readonly aborted: boolean;
    adopting: false | 'any' | 'create';
    end(): void;
}

export function startTurn<M>(messages: Ref<M[]>, activeId: Ref<string | null>, hooks: TurnHooks): TurnGuard<M> {
    const scope = effectScope(true);
    const state = { thread: messages.value, sessionId: activeId.value, aborted: false, adopting: false as TurnGuard<M>['adopting'] };
    const guard: TurnGuard<M> = {
        get thread() { return state.thread; },
        get sessionId() { return state.sessionId; },
        get aborted() { return state.aborted; },
        get adopting() { return state.adopting; },
        set adopting(v) { state.adopting = v; },
        end() { scope.stop(); },
    };
    scope.run(() => watch([messages, activeId] as const, ([arr, id]) => {
        if (state.aborted || (arr === state.thread && id === state.sessionId)) return;
        const adoptable = arr === state.thread && !!id
            && (state.adopting === 'any' || (state.adopting === 'create' && state.sessionId === null));
        if (adoptable) {
            const created = state.sessionId === null;
            state.sessionId = id;
            if (created) hooks.onAdopt(id);
            return;
        }
        state.aborted = true;
        scope.stop();
        hooks.onAbort();
    }, { flush: 'sync' }));
    return guard;
}
