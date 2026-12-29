import { signActionProof } from '../utils/e2eeV4';
import { encryptionKeyKind } from '../utils/pqKem';
import { envelopeSignedBy, signKeyEnvelope } from '../utils/keyEnvelope';
import { openForMe, sealForRecipient, type SealParams } from '../utils/crypto';
import { keyCommitment, type KeyContext } from '../utils/keyPinning';
import type { SignatureTrust } from '../utils/keyTrust';
import { workerIdentitySigner } from '../utils/identitySigner';
import type { PersonalKey, ResealedKey, SealedIdentity, V4Api } from './session';

/**
 * Clés scellées pour soi (mémoire de l'agent, tableaux blancs, session IA, conversations du runtime) après un changement
 * d'identité : cet appareil les ouvre avec l'ancienne clé archivée et les rescelle en `pq1` vers la nouvelle (spéc v5,
 * inventaire §4.5). La valeur et la version des clés ne changent pas. Une enveloppe FC4 n'est signée à nouveau que si la
 * précédente était bien de soi : sinon ce serait se porter garant d'une clé que le serveur a pu glisser.
 */
export interface PersonalKeysDeps {
    api: Pick<V4Api, 'personalKeys' | 'resealPersonalKeys'>;
    userId: string;
    /** Clé publique ML-KEM de l'identité déverrouillée (recalculée dans le Worker, jamais celle du serveur). */
    ownPublicKey: string;
    /** Ses propres clés de signature, actuelle et anciennes prouvées (keyTrust.verifyWithSignKeys). */
    verifySelf: (verify: (jwk: string) => Promise<boolean>) => Promise<SignatureTrust>;
    fetchSealed: () => Promise<SealedIdentity>;
}

const BATCH = 100;

const contextOf = (k: PersonalKey, userId: string): KeyContext => {
    switch (k.kind) {
        case 'memory': return `aimem:${k.orgId}:${userId}`;
        case 'whiteboard': return `wb:${k.orgId}:${userId}`;
        case 'ai': return `ai:${k.orgId}`;
        case 'conversation': return `aiconv:${k.orgId}:${k.ref}`;
    }
};

/** L'enveloppe actuelle a-t-elle été signée par soi (clé actuelle ou ancienne, prouvée) sur le contexte attendu ? */
async function signedBySelf(raw: ArrayBuffer, ctx: KeyContext, k: PersonalKey, deps: PersonalKeysDeps): Promise<boolean> {
    const { commitment, signature, version } = k;
    if (!commitment || !signature || k.creatorId !== deps.userId || k.kind === 'whiteboard') return false;
    // Une conversation à l'ancien contexte (`aiconv:<session>`) ne nomme pas l'org : sa mise à niveau passe par ailleurs (L00h).
    if (k.kind === 'conversation' && k.envelopeCtxVersion !== 2) return false;
    if ((await keyCommitment(raw, ctx, version)) !== commitment) return false;
    return (await deps.verifySelf((jwk) => envelopeSignedBy({ ctx, version, commitment, signature }, jwk)).catch(() => 'none')) === 'trusted';
}

async function resealOne(k: PersonalKey, deps: PersonalKeysDeps): Promise<ResealedKey | null> {
    const ctx = contextOf(k, deps.userId);
    const seal: SealParams = { ctx, version: k.version };
    let raw: ArrayBuffer;
    try {
        raw = await openForMe(k.encryptedKey, seal);
    } catch {
        return null; // scellée pour une identité perdue (réinitialisation) : rien à sauver
    }
    try {
        if (raw.byteLength !== 32) return null;
        const mine = await signedBySelf(raw, ctx, k, deps);
        if (k.kind === 'memory' && !mine) return null;
        const envelope = mine ? await signKeyEnvelope(raw, ctx, k.version, workerIdentitySigner) : {};
        return { kind: k.kind, ref: k.ref, version: k.version, encryptedKey: await sealForRecipient(deps.ownPublicKey, raw, seal), ...envelope };
    } finally {
        new Uint8Array(raw).fill(0);
    }
}

/**
 * Rescelle ses clés personnelles. `all` : toutes (renouvellement v5 → v5) ; sinon seulement celles encore en RSA, ce qui
 * permet de reprendre au déverrouillage suivant une opération interrompue. Rien n'est perdu en cas d'échec : l'archive
 * d'identité ouvre toujours l'ancien scellé.
 */
export async function resealPersonalKeys(deps: PersonalKeysDeps, opts: { all?: boolean } = {}): Promise<{ resealed: number; skipped: number }> {
    if (encryptionKeyKind(deps.ownPublicKey) !== 'ml-kem-1024') throw new Error('Une clé neuve ne se scelle qu’en ML-KEM');
    let resealed = 0;
    let skipped = 0;
    let cursor: string | undefined;
    do {
        const page = await deps.api.personalKeys({ all: opts.all, cursor });
        const items: ResealedKey[] = [];
        for (const k of page.keys) {
            const item = await resealOne(k, deps);
            if (item) items.push(item); else skipped += 1;
        }
        for (let i = 0; i < items.length; i += BATCH) {
            const body = { items: items.slice(i, i + BATCH) };
            const { encryptedPrivateKey } = await deps.fetchSealed();
            await deps.api.resealPersonalKeys({ ...body, proof: await signActionProof(workerIdentitySigner, deps.userId, 'keys-reseal', encryptedPrivateKey, body) });
            resealed += body.items.length;
        }
        cursor = page.next ?? undefined;
    } while (cursor);
    return { resealed, skipped };
}
