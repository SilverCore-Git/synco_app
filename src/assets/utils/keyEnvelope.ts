import { sessionIdentitySigner } from './crypto';
import { asIdentitySigner, type IdentitySigner } from './identitySigner';
import { keyCommitment, type KeyContext } from './keyPinning';
import { lookupCreatorSignKey, verifyWithSignKeys } from './keyTrust';
import { canonicalIdentitySignKey, verifyIdentitySignature } from './identitySig';

/**
 * Enveloppe signée d'une clé symétrique distribuée (ThreadKey/WorkspaceKey/
 * DMConversationKey/AiSessionKey) — audit FC4 §2.
 *
 * keyPinning.ts (FC4 §1) détecte qu'une clé change de valeur APRÈS avoir été
 * épinglée une première fois, mais fait confiance sans preuve à la toute
 * première clé vue pour un (contexte, version). Cette enveloppe comble ce
 * trou : le créateur signe (ctx, version, commitment) avec sa propre clé
 * d'identité (ECDSA P-256 en v4, ML-DSA-87 en v5), et le destinataire vérifie cette
 * signature contre la clé d'identité épinglée du créateur (keyTrust.ts)
 * avant de faire confiance à la clé — y compris au premier contact.
 *
 * Ni `commitment` ni `signature` ne révèlent la clé elle-même.
 */
export interface KeyEnvelope {
    v: 1;
    ctx: KeyContext;
    version: number;
    creatorId: string;
    commitment: string;
    signature: string;
}

function envelopeBytes(ctx: KeyContext, version: number, commitment: string): Uint8Array {
    return new TextEncoder().encode(`synco-key-envelope-v1|${ctx}|${version}|${commitment}`);
}

/**
 * Signe la clé `rawKey` pour (ctx, version) avec l'identité déverrouillée (ECDSA en v4, ML-DSA-87 et
 * domaine `synco-e5-key-envelope` en v5, D29), ou avec `signKey` quand l'appelant injecte la sienne
 * (service runtime, testable sans état global).
 */
export async function signKeyEnvelope(
    rawKey: CryptoKey | ArrayBuffer,
    ctx: KeyContext,
    version: number,
    signKey: CryptoKey | IdentitySigner | null = sessionIdentitySigner()
): Promise<{ commitment: string; signature: string }> {
    if (!signKey) throw new Error('Clé de signature verrouillée');
    const commitment = await keyCommitment(rawKey, ctx, version);
    const signature = await asIdentitySigner(signKey).sign(envelopeBytes(ctx, version, commitment), 'keyEnvelope');
    return { commitment, signature };
}

export class KeyEnvelopeError extends Error {
    readonly reason: 'commitment-mismatch' | 'bad-signature' | 'untrusted-creator' | 'rolled-back';
    constructor(reason: 'commitment-mismatch' | 'bad-signature' | 'untrusted-creator' | 'rolled-back') {
        super("L'origine de cette clé de chiffrement n'a pas pu être vérifiée.");
        this.name = 'KeyEnvelopeError';
        this.reason = reason;
    }
}

async function assertCommitment(rawKey: CryptoKey | ArrayBuffer, envelope: { ctx: KeyContext; version: number; commitment: string }): Promise<void> {
    const commitment = await keyCommitment(rawKey, envelope.ctx, envelope.version);
    if (commitment !== envelope.commitment) throw new KeyEnvelopeError('commitment-mismatch');
}

/**
 * Signature de l'enveloppe par la clé d'identité `publicSignKeyJWK` : ECDSA P-256 (v4) ou ML-DSA-87
 * avec le domaine `synco-e5-key-envelope` (v5, D29). Clé inexploitable : 'bad-signature'.
 */
export async function envelopeSignedBy(
    envelope: { ctx: KeyContext; version: number; commitment: string; signature: string },
    publicSignKeyJWK: string | object
): Promise<boolean> {
    if (!canonicalIdentitySignKey(publicSignKeyJWK)) throw new KeyEnvelopeError('bad-signature');
    return verifyIdentitySignature(publicSignKeyJWK, envelope.signature, envelopeBytes(envelope.ctx, envelope.version, envelope.commitment), 'keyEnvelope');
}

/**
 * Vérifie que `rawKey` correspond bien à l'enveloppe signée, et que la
 * signature a été produite par la clé d'identité (déjà résolue/épinglée)
 * de `creatorId`. N'épingle rien elle-même : à appeler avant pinOrCheckKey.
 */
export async function verifyKeyEnvelope(
    rawKey: CryptoKey | ArrayBuffer,
    envelope: { ctx: KeyContext; version: number; commitment: string; signature: string },
    creatorPublicSignKeyJWK: string | object
): Promise<void> {
    await assertCommitment(rawKey, envelope);
    if (!(await envelopeSignedBy(envelope, creatorPublicSignKeyJWK))) throw new KeyEnvelopeError('bad-signature');
}

/**
 * Vérifie une enveloppe au nom de `creatorId` avec toutes ses clés de signature connues
 * (verifyWithSignKeys) et pas seulement l'actuelle : une clé de salon/espace/fichier signée avant un
 * renouvellement des clés de son créateur reste acceptée. Signée par une ancienne clé sans preuve
 * locale ('history') : acceptée au même niveau qu'une enveloppe absente (TOFU), avec un avertissement.
 */
export async function verifyKeyEnvelopeFrom(
    rawKey: CryptoKey | ArrayBuffer,
    envelope: { ctx: KeyContext; version: number; commitment: string; signature: string },
    creatorId: string,
    servedSignKey: string | object
): Promise<void> {
    if (await keyEnvelopeOrigin(rawKey, envelope, creatorId, servedSignKey) === 'unproven') {
        console.warn(`[E2EE] Clé ${envelope.ctx} signée par une ancienne clé de ${creatorId} (avant renouvellement), non prouvée sur cet appareil : acceptée comme sans enveloppe.`);
    }
}

/**
 * Ce que l'enveloppe prouve : `proven` (signée par une clé de confiance de `creatorId`) ou `unproven` (ancienne clé que sa
 * clé actuelle n'a pas reconnue). Lève KeyEnvelopeError si l'engagement ou la signature sont faux.
 */
export async function keyEnvelopeOrigin(
    rawKey: CryptoKey | ArrayBuffer,
    envelope: { ctx: KeyContext; version: number; commitment: string; signature: string },
    creatorId: string,
    servedSignKey: string | object | null
): Promise<'proven' | 'unproven'> {
    await assertCommitment(rawKey, envelope);
    const trust = await verifyWithSignKeys(creatorId, servedSignKey, (jwk) => envelopeSignedBy(envelope, jwk));
    if (trust === 'trusted') return 'proven';
    if (trust === 'history') return 'unproven';
    throw new KeyEnvelopeError('bad-signature');
}

/**
 * Contexte FC4 d'une clé de MP, tel que son créateur l'a signé : `dm:<son pair>`. Le créateur
 * signe `dm:<l'autre participant>` ; lu par cet autre participant, ce contexte est donc
 * `dm:<moi>`, pas `dm:<peerId>` (qui reste le contexte d'épinglage local).
 */
export function dmEnvelopeContext(creatorId: string | null | undefined, peerId: string, myId: string): KeyContext {
    return `dm:${creatorId === peerId ? myId : peerId}`;
}

/**
 * Point d'appel unique côté réception, utilisé par les cinq contextes
 * (espace, salon, DM, session IA). Tolérant par construction dans un seul
 * cas : aucune enveloppe du tout (compte émetteur pas encore migré, ou
 * ancienne donnée) — se comporte alors exactement comme avant FC4 §2
 * (TOFU simple sur la clé symétrique, via keyPinning.ts). Dans tous les
 * autres cas d'échec (signature invalide, commitment incohérent, identité
 * du créateur changée), l'erreur remonte : une enveloppe présente mais
 * invalide est un signal plus sérieux qu'une enveloppe absente.
 */
export async function verifyKeyEnvelopeIfPresent(
    rawKey: CryptoKey | ArrayBuffer,
    ctx: KeyContext,
    version: number,
    data: { creatorId?: string | null; commitment?: string | null; signature?: string | null }
): Promise<void> {
    if (!data.creatorId || !data.commitment || !data.signature) return;

    const creatorSignKey = lookupCreatorSignKey(data.creatorId);
    if (!creatorSignKey) {
        // Annuaire des membres pas encore chargé localement — limitation
        // opérationnelle, pas un signal d'attaque : on ne bloque pas.
        console.warn(`[E2EE] Clé de signature de ${data.creatorId} introuvable localement : enveloppe non vérifiée.`);
        return;
    }

    await verifyKeyEnvelopeFrom(
        rawKey,
        { ctx, version, commitment: data.commitment, signature: data.signature },
        data.creatorId,
        creatorSignKey
    );
}
