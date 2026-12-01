/**
 * `CK` liée à l'org (L00h ; synco_ai_runtime/docs/plan/14 §8). L'enveloppe FC4 d'une `CK` signe
 * `aiconv:<orgId>:<sessionId>` (contexte v2) : l'appareil ne délègue une `CK` au runtime que si cette enveloppe, signée PAR LUI,
 * nomme l'org courante. Une `CK` ancienne (contexte `aiconv:<sessionId>`) reste déléguable tant qu'elle est dans le registre
 * local, puis elle est mise à niveau (§8.4). Tout autre cas : jamais ouverte pour la délégation (échec fermé).
 */
import { envelopeSignedBy } from '@/assets/utils/keyEnvelope';
import { keyCommitment, type KeyContext } from '@/assets/utils/keyPinning';
import { verifyWithSignKeys } from '@/assets/utils/keyTrust';

export type ConversationKeyVerdict = 'bound' | 'legacy_registry' | 'refused';

export const conversationContextV1 = (sessionId: string): KeyContext => `aiconv:${sessionId}`;
/** `orgId` et `sessionId` sans « : » (00 §3.2) : aucune ambiguïté entre les deux contextes. */
export const conversationContextV2 = (orgId: string, sessionId: string): KeyContext => `aiconv:${orgId}:${sessionId}`;

export interface ServedConversationEnvelope {
    envelopeCtxVersion?: number | null;
    creatorId?: string | null;
    commitment?: string | null;
    signature?: string | null;
}

/** Enveloppe signée par la clé d'identité de `selfId` (`trusted` seulement : jamais l'historique d'un autre) sur `ctx`. */
async function signedBySelf(raw: ArrayBuffer, ctx: KeyContext, env: ServedConversationEnvelope, selfId: string, selfSignKey: string | null): Promise<boolean> {
    const { creatorId, commitment, signature } = env;
    if (!commitment || !signature || creatorId !== selfId || !selfSignKey) return false;
    if ((await keyCommitment(raw, ctx, 1).catch(() => null)) !== commitment) return false;
    try {
        return (await verifyWithSignKeys(selfId, selfSignKey, (jwk) => envelopeSignedBy({ ctx, version: 1, commitment, signature }, jwk))) === 'trusted';
    } catch {
        return false;
    }
}

/** Règle du lecteur (§8.3). `inRegistry` : la conversation est dans le registre local `rt-conv:<user>:<org>` (lecture seule). */
export async function classifyConversationKey(input: {
    orgId: string;
    sessionId: string;
    raw: ArrayBuffer;
    selfId: string;
    selfSignKey: string | null;
    served: ServedConversationEnvelope;
    inRegistry: boolean;
}): Promise<ConversationKeyVerdict> {
    const { orgId, sessionId, raw, selfId, selfSignKey, served, inRegistry } = input;
    const version = served.envelopeCtxVersion ?? null;
    if (version === 2) {
        // Enveloppe présente, `creatorId` = soi, engagement et signature vérifiés avec SA propre clé sur l'org courante.
        return (await signedBySelf(raw, conversationContextV2(orgId, sessionId), served, selfId, selfSignKey)) ? 'bound' : 'refused';
    }
    if (version === null || version === 1) {
        // Enveloppe éventuelle vérifiée sur l'ancien contexte (refus si fausse) ET conversation dans le registre local.
        // `creatorId` seul (posé par l'API) ne fait pas une enveloppe : commitment et signature la font ; une moitié d'enveloppe est fausse.
        const hasEnvelope = !!(served.commitment || served.signature);
        if (hasEnvelope && !(await signedBySelf(raw, conversationContextV1(sessionId), served, selfId, selfSignKey))) return 'refused';
        return inRegistry ? 'legacy_registry' : 'refused';
    }
    return 'refused';
}
