import sfetch from './sfetch';
import { encryptSpaceKeyForMember, encryptThreadKeyForMember, generateSpaceKey, generateThreadKey, type SealParams } from './crypto';
import { preloadIdentityChains, resolveRecipientKey } from './keyTrust';
import { isFirstSeen, isShownMember, noteAccessGrants, UnknownRecipientError } from './keyRecipients';
import { signKeyEnvelope } from './keyEnvelope';
import { sealKeyChainLink, type ChainContext } from './keyChain';
import { noteCurrentVersion, pinOrCheckKey, type KeyContext } from './keyPinning';

/**
 * Renouvellement d'une clé de salon ou d'espace après un retrait (synco_ai_runtime/docs/plan/14 §4).
 *
 * Un appareil d'un membre restant : prend le bail (`claim`), tire `K_n`, la scelle pour chaque destinataire actuel (pages de
 * 500, clé publique ÉPINGLÉE comme pour un partage), dépose les copies, signe l'enveloppe FC4 et le maillon `skc1`, puis
 * commit. Jamais une rangée par membre dans l'interface : seulement une progression « n / total ».
 */

export type RotationKind = 'thread' | 'space';

export interface RotationApi {
    request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; body: any }>;
}

export interface RotationCrypto {
    /** `K_n` aléatoire. */
    generate(kind: RotationKind): Promise<CryptoKey>;
    /** Clé publique ÉPINGLÉE du destinataire (lève si elle a changé sans validation) puis scellé de `K_n` lié à (ctx, version). */
    /** Charge d'un coup ce que `sealFor` lirait sinon personne par personne. */
    preload?(people: Array<{ id: string; publicKey: string }>): Promise<void>;
    sealFor(kind: RotationKind, key: CryptoKey, userId: string, publicKey: string, seal: SealParams): Promise<string>;
    /** Enveloppe FC4 signée par l'identité de l'appareil. */
    signEnvelope(key: CryptoKey, ctx: KeyContext, version: number): Promise<{ commitment: string; signature: string }>;
    /** Octets bruts de la clé (pour le maillon). */
    exportRaw(key: CryptoKey): Promise<ArrayBuffer>;
}

/** Contrôle et trace des destinataires listés par le serveur (keyRecipients.ts). */
export interface RotationRecipients {
    isShown(kind: RotationKind, ref: string, userId: string): Promise<boolean>;
    isFirstSeen(userId: string, publicKey: string): Promise<boolean>;
    noteGrants(kind: RotationKind, ref: string, userIds: readonly string[]): Promise<void>;
}

export interface RotationDeps {
    api: RotationApi;
    crypto: RotationCrypto;
    recipients: RotationRecipients;
}

export const defaultRotationDeps = (): RotationDeps => ({
    api: {
        async request(method, path, body) {
            const res = await sfetch(path, body === undefined ? { method } : { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
            return { status: res.status, body: await res.json().catch(() => null) };
        },
    },
    crypto: {
        generate: (kind) => (kind === 'thread' ? generateThreadKey() : generateSpaceKey()),
        preload: preloadIdentityChains,
        async sealFor(kind, key, userId, publicKey, seal) {
            const trusted = await resolveRecipientKey(userId, publicKey);
            return kind === 'thread' ? encryptThreadKeyForMember(key, trusted, seal) : encryptSpaceKeyForMember(key, trusted, seal);
        },
        signEnvelope: (key, ctx, version) => signKeyEnvelope(key, ctx, version),
        exportRaw: (key) => crypto.subtle.exportKey('raw', key),
    },
    recipients: { isShown: isShownMember, isFirstSeen, noteGrants: noteAccessGrants },
});

/** Un autre appareil tient le bail : attendre l'évènement de rotation (au plus `retryAfter` secondes), puis réessayer. */
export class RotationClaimedError extends Error {
    readonly retryAfter: number;
    constructor(retryAfter: number) {
        super('rotation_claimed');
        this.retryAfter = retryAfter;
        this.name = 'RotationClaimedError';
    }
}

/** Bail expiré ou époque dépassée : rien n'a été écrit ; reprendre le bail. */
export class RotationLostError extends Error {
    constructor() {
        super('rotation_lost');
        this.name = 'RotationLostError';
    }
}

/** Aucune rotation exigée sur cette ressource (404 no_rotation) : rien à faire. */
export class NoRotationError extends Error {
    constructor() {
        super('no_rotation');
        this.name = 'NoRotationError';
    }
}

export class RotationFailedError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, status: number) {
        super(code);
        this.code = code;
        this.status = status;
        this.name = 'RotationFailedError';
    }
}

export interface RotationProgress {
    done: number;
    total: number;
}

export interface RotationResult {
    version: number;
    /** Le nouveau `K_n`, à mettre en cache. */
    key: CryptoKey;
    /** Copie de CET utilisateur (scellée pour lui), pour le cache de clés de salon. */
    ownEncryptedKey: string | null;
}

export const ctxOf = (kind: RotationKind, ref: string): ChainContext => `${kind}:${ref}`;

/**
 * Renouvelle la clé `current` de `(kind, ref)`. `selfId` : identifiant de l'utilisateur (pour rendre sa propre copie).
 * Lève [`RotationClaimedError`], [`RotationLostError`], [`NoRotationError`] ou [`RotationFailedError`].
 */
export async function rotateKey(
    kind: RotationKind,
    ref: string,
    current: { key: CryptoKey; version: number },
    options: { selfId: string; manual?: boolean; onProgress?: (p: RotationProgress) => void },
    deps: RotationDeps = defaultRotationDeps(),
): Promise<RotationResult> {
    const { api, crypto: c, recipients: known } = deps;
    const claim = await api.request('POST', `/api/e2ee/key-rotations/${kind}/${encodeURIComponent(ref)}/claim`, options.manual ? { manual: true } : {});
    if (claim.status === 404) throw new NoRotationError();
    if (claim.status === 409) throw new RotationClaimedError(Number(claim.body?.retryAfter) || 5);
    if (claim.status !== 200 || !claim.body) throw new RotationFailedError(String(claim.body?.error ?? 'claim_failed'), claim.status);
    const { rotationId, epoch, fromVersion, toVersion, recipientCount } = claim.body as { rotationId: string; epoch: number; fromVersion: number; toVersion: number; recipientCount: number };
    // Le bail porte sur la version que NOUS détenons : sinon notre clé n'est pas celle à remplacer.
    if (fromVersion !== current.version || toVersion !== fromVersion + 1) throw new RotationFailedError('version_mismatch', 409);

    const ctx = ctxOf(kind, ref);
    const seal: SealParams = { ctx: ctx as KeyContext, version: toVersion };
    const next = await c.generate(kind);
    let done = 0;
    let own: string | null = null;
    const firstSeen: string[] = [];
    let cursor: string | null = null;
    options.onProgress?.({ done, total: recipientCount });
    do {
        const page = await api.request('GET', `/api/e2ee/key-rotations/${rotationId}/recipients${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
        if (page.status === 409) throw new RotationLostError();
        if (page.status !== 200 || !page.body) throw new RotationFailedError(String(page.body?.error ?? 'recipients_failed'), page.status);
        const recipients = page.body.recipients as Array<{ userId: string; publicKey: string }>;
        const copies: Array<{ userId: string; encryptedKey: string }> = [];
        await c.preload?.(recipients.map((r) => ({ id: r.userId, publicKey: r.publicKey })));
        for (const r of recipients) {
            // Personne absente de la liste des membres affichée : la rotation s'arrête, rien n'est encore utilisable.
            if (r.userId !== options.selfId && !await known.isShown(kind, ref, r.userId)) throw new UnknownRecipientError();
            if (r.userId !== options.selfId && await known.isFirstSeen(r.userId, r.publicKey)) firstSeen.push(r.userId);
            // Clé publique non vérifiée : la rotation s'arrête (jamais une clé scellée pour une clé inconnue).
            const sealed = await c.sealFor(kind, next, r.userId, r.publicKey, seal);
            if (r.userId === options.selfId) own = sealed;
            copies.push({ userId: r.userId, encryptedKey: sealed });
            done += 1;
            if (done % 50 === 0) options.onProgress?.({ done, total: Math.max(recipientCount, done) });
        }
        if (copies.length > 0) {
            // Noté avant l'envoi : une copie partie donne l'accès, que la rotation aboutisse ou non.
            await known.noteGrants(kind, ref, firstSeen.splice(0));
            const staged = await api.request('POST', `/api/e2ee/key-rotations/${rotationId}/copies`, { epoch, copies });
            if (staged.status === 409) throw new RotationLostError();
            if (staged.status !== 201) throw new RotationFailedError(String(staged.body?.error ?? 'copies_failed'), staged.status);
        }
        options.onProgress?.({ done, total: Math.max(recipientCount, done) });
        cursor = (page.body.next as string | null) ?? null;
    } while (cursor);

    const envelope = await c.signEnvelope(next, ctx as KeyContext, toVersion);
    const chain = await sealKeyChainLink(await c.exportRaw(next), await c.exportRaw(current.key), ctx, toVersion);
    const commit = await api.request('POST', `/api/e2ee/key-rotations/${rotationId}/commit`, { epoch, ...envelope, chain });
    if (commit.status === 409) throw new RotationLostError();
    if (commit.status !== 200) throw new RotationFailedError(String(commit.body?.error ?? 'commit_failed'), commit.status);
    // Clé tirée ici : épinglée tout de suite, le serveur ne peut plus en présenter une autre ni revenir à l'ancienne. La
    // rotation est déjà faite : un stockage local indisponible ne la fait pas échouer.
    await pinOrCheckKey(next, ctx as KeyContext, toVersion).then(() => noteCurrentVersion(ctx as KeyContext, toVersion))
        .catch((e) => console.warn('[E2EE] Épinglage de la clé renouvelée impossible :', e));
    return { version: Number(commit.body?.version ?? toVersion), key: next, ownEncryptedKey: own };
}

export interface PendingRotation {
    kind: RotationKind;
    ref: string;
    fromVersion: number;
    /** Passage au post-quantique (E2EE v5, D14) : sans urgence, n'empêche pas d'écrire. */
    background?: true;
}

/** Rotations exigées dont l'appareil détient la clé (file de l'appareil qui a retiré, ou reprise au démarrage). */
export async function fetchPendingRotations(orgId: string, deps: RotationDeps = defaultRotationDeps()): Promise<PendingRotation[]> {
    const r = await deps.api.request('GET', `/api/e2ee/key-rotations/pending?orgId=${encodeURIComponent(orgId)}`);
    return r.status === 200 && Array.isArray(r.body?.pending) ? r.body.pending : [];
}

/**
 * File locale de l'appareil qui retire (D1 = C, 14 §4.1) : une rotation à la fois, en tâche de fond, sans bloquer l'écran.
 * `run` renouvelle une ressource ; une rotation prise par un autre appareil ou déjà faite est simplement passée. La file se
 * résume à une progression (`done / total` ressources), jamais une ligne par membre.
 */
export async function runRotationQueue(
    items: ReadonlyArray<{ kind: RotationKind; ref: string }>,
    run: (item: { kind: RotationKind; ref: string }) => Promise<void>,
    onProgress?: (done: number, total: number) => void,
): Promise<{ done: number; skipped: number; failed: number }> {
    let done = 0;
    let skipped = 0;
    let failed = 0;
    for (const item of items) {
        try {
            await run(item);
            done += 1;
        } catch (e) {
            if (e instanceof NoRotationError || e instanceof RotationClaimedError) skipped += 1;
            else failed += 1; // la rotation paresseuse reprendra : la ressource reste bloquée en écriture, jamais lisible autrement
        }
        onProgress?.(done + skipped + failed, items.length);
    }
    return { done, skipped, failed };
}

/** Rotations d'arrière-plan qu'un appareil prend à chaque ouverture de l'org ; les autres membres en prennent d'autres. */
export const BACKGROUND_ROTATIONS_PER_OPEN = 5;

/**
 * Part de cet appareil dans les rotations d'arrière-plan : quelques-unes, tirées au hasard, pour que les membres connectés en
 * même temps (orgs de 1 000 membres) ne se disputent pas les mêmes.
 */
export function pickBackgroundRotations(pending: readonly PendingRotation[], max = BACKGROUND_ROTATIONS_PER_OPEN, random: () => number = Math.random): PendingRotation[] {
    const pool = pending.filter((p) => p.background);
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    return pool.slice(0, max);
}
