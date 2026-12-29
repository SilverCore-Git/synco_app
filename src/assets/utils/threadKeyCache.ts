import { registerKeyCache } from './keyCaches';

// Clés AES des salons déjà déchiffrées pendant la session. Sans ce cache,
// chaque ouverture d'un salon attendait l'aller-retour get-thread-access ET un
// déchiffrement RSA-4096 (~20 ms dans WebKitGTK) avant de pouvoir afficher le
// moindre message, même pour un salon rouvert dix fois.
//
// La version chiffrée (encryptedKey) est conservée à côté : ThreadView.vue
// affiche avec la clé en cache puis la revalide auprès du serveur, et ne
// refait le déchiffrement RSA que si elle a changé (réinitialisation E2EE,
// redistribution des clés).
//
// Mémoire uniquement, jamais persisté, vidé dès que l'E2EE est verrouillé.

interface CachedThreadKey {
    encryptedKey: string;
    key: CryptoKey;
    /** Version de la clé (docs/plan/14 §3.1) : 1 tant que le salon n'a jamais été renouvelé. */
    version: number;
    /** Faux : origine non prouvée sur cet appareil, lecture seule (keyVersions.ts). */
    writable: boolean;
}

const cache = new Map<string, CachedThreadKey>();

export function getCachedThreadKey(threadId: string): CachedThreadKey | undefined {
    return cache.get(threadId);
}

export function setCachedThreadKey(threadId: string, encryptedKey: string, key: CryptoKey, version = 1, writable = true): void {
    cache.set(threadId, { encryptedKey, key, version, writable });
}

export function invalidateThreadKey(threadId: string): void {
    cache.delete(threadId);
}

registerKeyCache(() => cache.clear());
