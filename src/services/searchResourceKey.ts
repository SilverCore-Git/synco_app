/**
 * Clé de ressource de l'index de recherche chiffré (lot R7).
 *
 * `resourceKey = base64url(HMAC-SHA256(K, type + "\0" + resourceId))` avec `K` dérivée par HKDF-SHA256 de la clé
 * AES du salon (celle qui chiffre l'index), avec séparation de domaine. Seuls les membres du salon ont cette clé :
 * le serveur voit une valeur opaque qu'il ne peut ni recalculer (même en connaissant l'identifiant du message) ni
 * relier à une ressource, mais tout membre la recalcule pour retrouver et supprimer l'entrée avec le message.
 * Deux entrées d'une même ressource ont la même clé (le serveur sait qu'elles vont ensemble, rien de plus).
 */

const DOMAIN = 'synco/search-index/resource-key/v1';

const derived = new WeakMap<CryptoKey, Promise<CryptoKey | null>>();

async function deriveHmacKey(aesKey: CryptoKey): Promise<CryptoKey | null> {
    if (!aesKey.extractable) return null;
    const raw = await crypto.subtle.exportKey('raw', aesKey);
    try {
        const ikm = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
        return await crypto.subtle.deriveKey(
            { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(DOMAIN) },
            ikm,
            { name: 'HMAC', hash: 'SHA-256', length: 256 },
            false,
            ['sign'],
        );
    } finally {
        new Uint8Array(raw).fill(0);
    }
}

const toBase64Url = (bytes: Uint8Array): string =>
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** `null` si la clé du salon n'est pas extractable : l'entrée est alors indexée sans clé (comme avant le lot R7). */
export async function computeResourceKey(aesKey: CryptoKey, type: string, resourceId: string): Promise<string | null> {
    let pending = derived.get(aesKey);
    if (!pending) {
        pending = deriveHmacKey(aesKey).catch(() => null);
        derived.set(aesKey, pending);
    }
    const hmacKey = await pending;
    if (!hmacKey) return null;
    const mac = await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(`${type}\0${resourceId}`));
    return toBase64Url(new Uint8Array(mac));
}
