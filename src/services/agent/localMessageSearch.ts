/**
 * Recherche dans les messages DÉCHIFFRÉS de l'appareil (index local vectoriel + texte), pour l'outil client
 * `search_messages` et pour la fusion dans `search_everything` (L15z). Rien n'est envoyé à l'API : seul le texte de la
 * requête passe par le worker de vectorisation local. Charge l'index et le worker à l'appel (module léger à l'import).
 */
import { toRaw } from 'vue';
import { openedOrg } from '@/assets/var';
import { E2EEUnloked, privateKey } from '@/assets/utils/crypto';

/** Résultats locaux au plus pour `search_messages` (comme avant L15z). */
export const LOCAL_SEARCH_LIMIT = 5;

/** Hits bruts de l'index (embedding compris : à borner avant de les donner au modèle). */
export async function searchLocalIndex(query: string, limit = LOCAL_SEARCH_LIMIT): Promise<any[]> {
    const [{ default: globalVectorWorker }, { localSearchDB }, { SearchSyncService }] = await Promise.all([
        import('@/services/GlobalVectorWorker'), import('@/services/LocalSearchVectorDB'), import('@/services/SearchSyncService'),
    ]);
    const org = openedOrg.value;
    if (org && org.spaces && E2EEUnloked.value) {
        for (const space of org.spaces) {
            await SearchSyncService.restoreWorkspaceIndexes(space.id, privateKey.value ? toRaw(privateKey.value) : null);
        }
    }
    const workerId = Date.now().toString();
    const vector = await new Promise<number[]>((resolve, reject) => {
        const handler = (e: MessageEvent) => {
            if (e.data.id === workerId && e.data.status === 'complete') {
                globalVectorWorker.removeEventListener('message', handler);
                resolve(e.data.vector);
            } else if (e.data.id === workerId && e.data.status === 'error') {
                globalVectorWorker.removeEventListener('message', handler);
                reject(new Error(e.data.error));
            }
        };
        globalVectorWorker.addEventListener('message', handler);
        globalVectorWorker.postMessage({ id: workerId, text: query, type: 'SEARCH' });
    });
    return localSearchDB.searchByVector(vector, query, undefined, limit);
}
