import { ref } from 'vue';
import { listProviderModels, modelListMessage, type ModelKeySource } from '@/services/aiPersonalProviders';
import { runtimeDeps } from '@/services/aiRuntimeUi';

// Une liste chargée avec une clé ENREGISTRÉE (org ou fournisseur du membre) reste en mémoire le temps de la session :
// rouvrir la carte ne repart pas chez le fournisseur (et ne consomme pas le quota journalier de la route).
const cache = new Map<string, string[]>();
const cacheKey = (orgId: string, kind: string, source: ModelKeySource): string | null => {
    if ('orgKey' in source) return `${orgId}\u0000${kind}\u0000org`;
    if ('providerId' in source) return `${orgId}\u0000${kind}\u0000p:${source.providerId}`;
    return null;
};

/** Modèles disponibles chez un fournisseur cloud, lus via synco_api. */
export function useProviderModels() {
    const models = ref<string[]>([]);
    const loading = ref(false);
    const error = ref('');
    let seq = 0;

    const load = async (orgId: string, kind: string, providerName: string, source: ModelKeySource, force = false) => {
        const key = cacheKey(orgId, kind, source);
        if (!force && key && cache.has(key)) {
            models.value = cache.get(key)!;
            error.value = '';
            return;
        }
        const mine = ++seq;
        loading.value = true;
        error.value = '';
        try {
            const r = await listProviderModels(runtimeDeps().api, orgId, kind, source);
            if (mine !== seq) return;
            if (r.ok) {
                models.value = r.models;
                if (key) cache.set(key, r.models);
                if (!r.models.length) error.value = `${providerName} n'a renvoyé aucun modèle pour cette clé.`;
            } else {
                error.value = modelListMessage(r.code, providerName);
            }
        } finally {
            if (mine === seq) loading.value = false;
        }
    };

    const reset = () => { seq++; models.value = []; loading.value = false; error.value = ''; };

    return { models, loading, error, load, reset };
}
