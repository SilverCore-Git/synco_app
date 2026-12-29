import { user } from '@/assets/var';
import { assertOwnPublicKeyMatches, privateKey, privateSignKey } from './crypto';
import { identityCode, type IdentityKeyPair } from './keyTrust';

/**
 * Code de sécurité à comparer avec un contact. Ses propres clés publiques viennent du serveur : elles sont d'abord
 * confrontées aux clés privées ouvertes ici. Sinon, une fausse clé servie aux DEUX personnes donnerait le même code.
 */
export async function identityCodeWith(contact: IdentityKeyPair): Promise<string> {
    const me = user.value;
    if (!me?.publicKey || !privateKey.value) throw new Error('Chiffrement de bout en bout verrouillé.');
    await assertOwnPublicKeyMatches(me.publicKey, privateKey.value);
    if (me.publicSignKey) {
        if (!privateSignKey.value) throw new Error('Chiffrement de bout en bout verrouillé.');
        await assertOwnSignKeyMatches(me.publicSignKey, privateSignKey.value);
    }
    return identityCode({ publicKey: me.publicKey, publicSignKey: me.publicSignKey }, contact);
}

async function assertOwnSignKeyMatches(publicSignKey: string, priv: CryptoKey): Promise<void> {
    const alg = { name: 'ECDSA', hash: 'SHA-256' } as const;
    const { kty, crv, x, y } = JSON.parse(publicSignKey) as JsonWebKey;
    const pub = await crypto.subtle.importKey('jwk', { kty, crv, x, y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const probe = new TextEncoder().encode(`synco-own-sign-key-check|${crypto.randomUUID()}`);
    if (!await crypto.subtle.verify(alg, pub, await crypto.subtle.sign(alg, priv, probe), probe)) {
        throw new Error('La clé de signature fournie par le serveur ne correspond pas à la vôtre.');
    }
}
