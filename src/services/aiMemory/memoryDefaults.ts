/**
 * Câblage réel de la mémoire : `sfetch` pour l'API, IndexedDB pour les préférences, identité déverrouillée de crypto.ts,
 * épinglage FC4. Non couvert par les tests unitaires (tout passe par `MemoryDeps`) : à vérifier en recette.
 */
import { get, set } from 'idb-keyval';
import sfetch from '@/assets/utils/sfetch';
import { user } from '@/assets/var';
import { assertOwnPublicKeyMatches, privateKey, privateSignKey, unwrapAiSessionKey } from '@/assets/utils/crypto';
import { verifyWithSignKeys } from '@/assets/utils/keyTrust';
import { forgetKeyPins, pinOrCheckKey } from '@/assets/utils/keyPinning';
import type { HttpMethod, HttpResult } from '@/services/aiRuntime/ports';
import type { MemoryDeps } from './memoryService';

async function readJson(res: Response): Promise<unknown> {
    try {
        return await res.json();
    } catch {
        return null;
    }
}

export function defaultMemoryDeps(): MemoryDeps {
    return {
        api: {
            async request(method: HttpMethod, path: string, body?: unknown): Promise<HttpResult> {
                const res = await sfetch(path, body === undefined ? { method } : { method, body: JSON.stringify(body) });
                return { status: res.status, body: await readJson(res) };
            },
        },
        store: { get: key => get(key), set: (key, value) => set(key, value) },
        userId: () => user.value?.id ?? null,
        async ownRsaPublicKey() {
            const pub = user.value?.publicKey ?? null;
            if (!pub || !privateKey.value) return null;
            try {
                await assertOwnPublicKeyMatches(pub, privateKey.value);
                return pub;
            } catch {
                return null;
            }
        },
        signKey: () => privateSignKey.value,
        publicSignKey: () => user.value?.publicSignKey ?? null,
        signTrust: { verify: (userId, served, verify) => verifyWithSignKeys(userId, served, verify) },
        unwrap(sealed) {
            if (!privateKey.value) return Promise.reject(new Error('verrouillé'));
            return unwrapAiSessionKey(sealed, privateKey.value);
        },
        pin: (raw, ctx, version) => pinOrCheckKey(raw, ctx, version),
        forgetPins: ctx => forgetKeyPins(ctx),
    };
}
