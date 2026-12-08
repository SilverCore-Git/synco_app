/**
 * État réactif de la mémoire d'une org pour l'interface (onglet « Mémoire », carte « Retenir », « Mes données »).
 * Toute la logique (crypto, API) est dans memoryService.ts ; ici seulement chargement, erreurs et rafraîchissement.
 */
import { computed, ref, type Ref } from 'vue';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import { MemoryApiError } from './memoryApi';
import { MemoryCryptoError, MEMORY_MAX_ENTRIES } from './memoryCrypto';
import { defaultMemoryDeps } from './memoryDefaults';
import { memoryErrorText } from './memoryView';
import {
    deleteMemory, eraseAllMemories, isMemoryEnabled, keepMemory, listMemories, MemoryError, saveMemory, setMemoryEnabled,
    type MemorySnapshot, type SaveMemoryInput,
} from './memoryService';

export const errorCodeOf = (e: unknown): string =>
    e instanceof MemoryApiError || e instanceof MemoryError ? e.code
        : e instanceof MemoryCryptoError ? 'unreadable'
        : e instanceof Error && e.name === 'KeyChangedError' ? 'unreadable'
        : 'unknown';

export function useOrgMemory(orgId: Ref<string | undefined>) {
    const deps = defaultMemoryDeps();
    const snapshot = ref<MemorySnapshot | null>(null);
    const loading = ref(false);
    const loadError = ref<string | null>(null);
    const allowed = ref(false);
    const enabled = ref(true);

    const items = computed(() => snapshot.value?.items ?? []);
    const unreadable = computed(() => snapshot.value?.unreadable ?? []);
    const count = computed(() => items.value.length + unreadable.value.length);
    const full = computed(() => count.value >= MEMORY_MAX_ENTRIES);

    async function load(): Promise<void> {
        const org = orgId.value;
        if (!org) return;
        loading.value = true;
        loadError.value = null;
        try {
            const [snap, features, on] = await Promise.all([
                listMemories(deps, org),
                fetchMyFeatures(deps.api, org).catch(() => []),
                isMemoryEnabled(deps, org),
            ]);
            snapshot.value = snap;
            allowed.value = features.some(f => f.feature === 'agent_memory' && f.allowed);
            enabled.value = on;
        } catch (e) {
            loadError.value = errorCodeOf(e);
        } finally {
            loading.value = false;
        }
    }

    /** Exécute une action puis relit ; renvoie un message d'erreur ou `null`. */
    async function run(action: (org: string) => Promise<unknown>): Promise<string | null> {
        const org = orgId.value;
        if (!org) return memoryErrorText(undefined);
        try {
            await action(org);
            await load();
            return null;
        } catch (e) {
            return memoryErrorText(errorCodeOf(e));
        }
    }

    return {
        snapshot, loading, loadError, allowed, enabled, items, unreadable, count, full,
        load,
        save: (input: SaveMemoryInput) => run(org => saveMemory(deps, org, input)),
        keep: (id: string) => run(org => keepMemory(deps, org, id)),
        remove: (id: string) => run(org => deleteMemory(deps, org, id)),
        eraseAll: () => run(org => eraseAllMemories(deps, org)),
        /**
         * Interrupteur du COMPTE (PC160), enregistré par l'API : éteint, elle retire aussitôt `MK` des délégations actives.
         * Optimiste ; revient en arrière et renvoie le message d'erreur si l'API refuse.
         */
        setEnabled: async (on: boolean): Promise<string | null> => {
            const org = orgId.value;
            if (!org) return memoryErrorText(undefined);
            const before = enabled.value;
            enabled.value = on;
            try {
                enabled.value = await setMemoryEnabled(deps, org, on);
                return null;
            } catch (e) {
                enabled.value = before;
                return memoryErrorText(errorCodeOf(e));
            }
        },
    };
}
