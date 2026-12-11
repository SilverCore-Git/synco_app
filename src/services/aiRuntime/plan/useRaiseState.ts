/**
 * État relu pour la section rouge (15 §13.3 points 1 et 3) : celui de l'org DE LA CONVERSATION (jamais l'org affichée à
 * l'écran), relu à chaque changement de plan ou d'org ; une réponse arrivée pour une ancienne org est jetée, et
 * `loading` reste vrai tant que l'état courant n'est pas relu (la carte garde « Accepter » désactivé). Relecture m6.
 */
import { ref, watch, type Ref } from 'vue';
import type { ConfigRights } from '../planKinds/orgConfigArgs';
import type { RaiseState } from './powerRaise';

export interface RaiseLoaders {
    state(orgId: string): Promise<RaiseState>;
    rights(orgId: string): Promise<ConfigRights | null>;
}

export function useRaiseState(key: () => { planId: string; has: boolean; orgId: string }, loaders: RaiseLoaders): {
    loading: Ref<boolean>; state: Ref<RaiseState>; rights: Ref<ConfigRights | null>;
} {
    const loading = ref(false);
    const state = ref<RaiseState>({});
    const rights = ref<ConfigRights | null>(null);
    let token = 0;
    watch(() => { const k = key(); return [k.planId, k.has, k.orgId] as const; }, async ([, has, orgId]) => {
        const mine = ++token;
        // Plan ou org changé : rien de l'ancien état ne sert (un état vide compte comme une hausse, échec fermé).
        state.value = {};
        rights.value = null;
        if (!has || !orgId) { loading.value = false; return; }
        loading.value = true;
        try {
            const [s, r] = await Promise.all([loaders.state(orgId).catch(() => ({})), loaders.rights(orgId).catch(() => null)]);
            if (mine !== token) return;
            state.value = s;
            rights.value = r;
        } finally {
            if (mine === token) loading.value = false;
        }
    }, { immediate: true });
    return { loading, state, rights };
}
