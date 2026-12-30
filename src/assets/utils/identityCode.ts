import { user } from '@/assets/var';
import { sessionIdentitySigner, verifiedOwnPublicKey } from './crypto';
import { verifyIdentitySignature } from './identitySig';
import { identityCode, type IdentityKeyPair } from './keyTrust';

/**
 * Code de sécurité à comparer avec un contact. Ses propres clés publiques viennent du serveur : elles sont d'abord
 * confrontées aux clés privées ouvertes ici (page en v4, Worker en v5). Sinon, une fausse clé servie aux DEUX personnes
 * donnerait le même code.
 */
export async function identityCodeWith(contact: IdentityKeyPair): Promise<string> {
    const me = user.value;
    const signer = sessionIdentitySigner();
    if (!me?.publicKey || (me.publicSignKey && !signer)) throw new Error('Chiffrement de bout en bout verrouillé.');
    if (!await verifiedOwnPublicKey(me.publicKey)) throw new Error('La clé publique fournie par le serveur ne correspond pas à la vôtre.');
    if (me.publicSignKey) {
        // Octets qui ne peuvent pas être ceux d'une enveloppe de clé (préfixe propre).
        const probe = new TextEncoder().encode(`synco-own-sign-key-check|${crypto.randomUUID()}`);
        if (!await verifyIdentitySignature(me.publicSignKey, await signer!.sign(probe, 'keyEnvelope'), probe, 'keyEnvelope')) {
            throw new Error('La clé de signature fournie par le serveur ne correspond pas à la vôtre.');
        }
    }
    return identityCode({ publicKey: me.publicKey, publicSignKey: me.publicSignKey }, contact);
}
