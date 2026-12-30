/**
 * Ajout de membres à un salon privé par l'agent, exécuté par l'APPAREIL (12 §4.2, `thread.add_members` ; L15z).
 * Route normale de l'utilisateur `POST /api/threads/:id/members` (`X-Synco-Plan`) : la clé du salon est scellée ici
 * pour chaque membre (annuaire local, clé publique épinglée FC1), jamais déléguée.
 *
 * Enveloppe FC4 (PC109, PC110) : l'enveloppe courante de la ThreadKey de l'utilisateur est lue ; si elle est
 * réinitialisée et pas encore reposée (`envelopeResetAt`, ni `commitment` ni `signature`), l'ajout est refusé
 * (`envelope_not_set`) AVANT toute écriture. La route d'appareil n'accepte pas `creatorId` (= l'appelant) : l'enveloppe
 * des nouvelles clés est donc signée par l'utilisateur lui-même (même geste que `SpaceSettings`), jamais attribuée à
 * un autre créateur. Tout refus local intervient avant l'envoi (`DeviceNotSentError`).
 */
import { DeviceHttpError, DeviceNotSentError } from './plan/deviceErrors';
import type { SealParams } from '@/assets/utils/crypto';

export interface AddMembersEnv {
    me: string;
    /** Membres de l'org de la conversation : `publicKey` null = aucune clé exploitable. */
    directory(userId: string): { publicKey: string | null } | null;
    resolveRecipientKey(userId: string, publicKey: string): Promise<string>;
    /** `version` : version de la clé du salon (14 §3.1) ; absente = 1. */
    threadKey(threadId: string): Promise<{ key: CryptoKey; version?: number; access: { commitment?: string | null; signature?: string | null; envelopeResetAt?: string | null } }>;
    seal(key: CryptoKey, recipientKey: string, seal: SealParams): Promise<string>;
    sign(key: CryptoKey, ctx: `thread:${string}`, version: number): Promise<{ commitment: string; signature: string }>;
    post(path: string, body: unknown, planHeader?: string): Promise<void>;
}

/** Destinataires par lots bornés (jusqu'à 100 membres par action). */
const KEY_BATCH = 8;

export async function addThreadMembersOnDevice(
    env: AddMembersEnv, args: { threadId: string; userIds: readonly string[] }, planHeader?: string,
): Promise<{ threadId: string }> {
    const userIds = [...new Set(args.userIds)];
    if (userIds.length === 0 || userIds.length > 100) throw new DeviceNotSentError('invalid_args');
    if (userIds.includes(env.me)) throw new DeviceNotSentError('invalid_args');
    const targets = userIds.map(id => ({ id, entry: env.directory(id) }));
    if (targets.some(t => !t.entry)) throw new DeviceNotSentError('peer_not_in_org');
    // Un membre sans clé publique exploitable : refus AVANT toute écriture (12 §4.2).
    if (targets.some(t => typeof t.entry!.publicKey !== 'string' || !t.entry!.publicKey.trim().startsWith('{'))) {
        throw new DeviceNotSentError('member_without_key');
    }

    const { key, access, version = 1 } = await env.threadKey(args.threadId);
    // PC110 (version 1 seulement, 14 §5.2) : réinitialisée et pas reposée = rien à reprendre ; une enveloppe reposée suit son cours.
    if (version === 1 && access.envelopeResetAt && !access.commitment && !access.signature) throw new DeviceNotSentError('envelope_not_set');

    const sealed: { userId: string; encryptedKey: string }[] = [];
    for (let i = 0; i < targets.length; i += KEY_BATCH) {
        const part = await Promise.all(targets.slice(i, i + KEY_BATCH).map(async t => {
            try {
                return { userId: t.id, encryptedKey: await env.seal(key, await env.resolveRecipientKey(t.id, t.entry!.publicKey!), { ctx: `thread:${args.threadId}`, version }) };
            } catch { throw new DeviceNotSentError('member_without_key'); }
        }));
        sealed.push(...part);
    }
    let envelope: { commitment: string; signature: string };
    try { envelope = await env.sign(key, `thread:${args.threadId}`, version); } catch { throw new DeviceNotSentError('envelope_not_set'); }

    await env.post(`/api/threads/${encodeURIComponent(args.threadId)}/members`, {
        userIds, keyVersion: version, keys: sealed.map(k => ({ ...k, commitment: envelope.commitment, signature: envelope.signature })),
    }, planHeader);
    return { threadId: args.threadId };
}

/** Environnement réel (réseau, socket, clés) ; les imports lourds sont chargés à l'appel (module importable sous `bun test`). */
export async function addAgentThreadMembers(
    orgId: string, args: { threadId: string; userIds: readonly string[] }, planHeader?: string,
): Promise<{ threadId: string }> {
    const [{ openedOrg, user }, { default: sfetch }, { resolveRecipientKey }, { signKeyEnvelope }, { encryptThreadKeyForMember }, messaging, guard] = await Promise.all([
        import('@/assets/var'), import('@/assets/utils/sfetch'), import('@/assets/utils/keyTrust'), import('@/assets/utils/keyEnvelope'),
        import('@/assets/utils/crypto'), import('./agentMessaging'), import('./orgGuard'),
    ]);
    guard.assertThreadInOrg(orgId, args.threadId);
    const me = user.value?.id;
    if (!me) throw new DeviceNotSentError('no_user');
    const env: AddMembersEnv = {
        me,
        directory: id => {
            const m = openedOrg.value?.members?.find(x => x.userId === id);
            return m ? { publicKey: typeof m.user?.publicKey === 'string' ? m.user.publicKey : null } : null;
        },
        resolveRecipientKey,
        threadKey: id => messaging.resolveThreadKeyAccess(id),
        seal: encryptThreadKeyForMember,
        sign: (key, ctx, version) => signKeyEnvelope(key, ctx, version),
        async post(path, body, header) {
            const res = await sfetch(path, { method: 'POST', body: JSON.stringify(body), headers: header ? { 'X-Synco-Plan': header } : {} });
            const data = await res.json().catch(() => ({})) as { error?: unknown };
            if (!res.ok || data.error) throw new DeviceHttpError(res.ok ? 400 : res.status);
        },
    };
    return addThreadMembersOnDevice(env, args, planHeader);
}

