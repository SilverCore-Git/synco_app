import { openedOrg } from '@/assets/var';
import { highestSeenVersion, isPinnedKey, KeyChangedError, noteCurrentVersion, pinOrCheckKey, type KeyContext } from './keyPinning';
import { KeyEnvelopeError, keyEnvelopeOrigin } from './keyEnvelope';
import { lookupCreatorSignKey, UntrustedKeyError } from './keyTrust';
import { ChainInvalidError, isChainShape, openKeyChainLink, type ChainContext } from './keyChain';
import { registerKeyCache } from './keyCaches';
import sfetch from './sfetch';

/**
 * Clés de salon et d'espace versionnées après une rotation (synco_ai_runtime/docs/plan/14 §3).
 *
 * - Première vue d'une version : enveloppe FC4 vérifiée (§3.4). En version 1, une clé sans enveloppe vérifiable se lit mais
 *   ne sert à écrire que sur un appareil qui l'utilisait déjà ; une version n ≥ 2 EXIGE une enveloppe, signée par un MEMBRE (jamais `rt1:`), sinon refus : l'API
 *   ne peut pas injecter une version non signée.
 * - Versions plus anciennes : dérivées de la clé courante par la chaîne `skc1` (§3.3). Une clé dérivée est authentique
 *   (elle sort d'un chiffré authentifié sous une clé déjà vérifiée) ; si une épingle existe pour (ctx, v), elle doit lui
 *   être égale (sinon `KeyChangedError`), sinon elle est épinglée. Mémoire seulement, effacée au verrouillage.
 */

export interface ServedEnvelope {
    creatorId?: string | null;
    commitment?: string | null;
    signature?: string | null;
    /** Délégation dont le runtime a signé l'enveloppe rt1 courante ; absente : celle de `creatorId`. */
    envelopeDelegationId?: string | null;
}

/**
 * Origine d'une clé servie. `proven` : enveloppe signée par une clé de confiance (ou enveloppe du runtime vérifiée).
 * `unproven` : rien ne prouve d'où vient la clé ; elle peut avoir été choisie par le serveur.
 */
export type KeyOrigin = 'proven' | 'unproven';

/** Enveloppe `rt1` d'une clé créée par le runtime : mandat, certificat, puis `csk` (rt1VerifierInstall.ts). */
export type Rt1EnvelopeVerifier = (input: {
    delegationId: string; ctx: KeyContext; version: number; rawKey: ArrayBuffer; commitment: string; signature: string; memberIds: readonly string[];
}) => Promise<boolean>;
let rt1Envelope: Rt1EnvelopeVerifier | null = null;
export function setRt1EnvelopeVerifier(verifier: Rt1EnvelopeVerifier | null): void { rt1Envelope = verifier; }

const toRaw = async (key: CryptoKey | ArrayBuffer): Promise<ArrayBuffer> =>
    key instanceof ArrayBuffer ? key : crypto.subtle.exportKey('raw', key);

/**
 * Règle du lecteur pour la clé courante servie (§3.4). `memberIds` : membres du salon ou de l'espace dans la liste servie
 * au moment de la première vue (contrôle faible, mais il écarte au moins un ex-membre correctement retiré).
 *
 * Version 1 : une enveloppe absente, fausse ou invérifiable ne prouve rien (le serveur pourrait l'ôter) ; la clé est
 * rendue `unproven`, jamais refusée. Version ≥ 2 : enveloppe d'un membre exigée, sinon KeyEnvelopeError ; signée par une
 * ancienne clé que la clé actuelle n'a pas reconnue, elle est `unproven`.
 */
export async function verifyServedKeyEnvelope(
    rawKey: CryptoKey | ArrayBuffer,
    ctx: KeyContext,
    version: number,
    data: ServedEnvelope,
    memberIds: readonly string[],
): Promise<KeyOrigin> {
    const { creatorId, commitment, signature } = data;
    if (version < 2) {
        if (!creatorId || !commitment || !signature) return 'unproven';
        if (creatorId.startsWith('rt1:')) {
            // Après une réinitialisation, l'enveloppe est celle d'une délégation plus récente que celle de création.
            const delegationId = data.envelopeDelegationId || creatorId.slice('rt1:'.length);
            const verified = await rt1Envelope?.({ delegationId, ctx, version, rawKey: await toRaw(rawKey), commitment, signature, memberIds }).catch(() => false);
            return verified ? 'proven' : 'unproven';
        }
        try {
            return await keyEnvelopeOrigin(rawKey, { ctx, version, commitment, signature }, creatorId, lookupCreatorSignKey(creatorId));
        } catch (e) {
            if (e instanceof KeyEnvelopeError || e instanceof UntrustedKeyError) return 'unproven';
            throw e;
        }
    }
    // Une version ≥ 2 sans enveloppe : refusée (pas de TOFU).
    if (!creatorId || !commitment || !signature) throw new KeyEnvelopeError('untrusted-creator');
    // `rt1:` refusé pour n ≥ 2 en v1 (D2 = A : le runtime ne renouvelle jamais).
    if (creatorId.startsWith('rt1:') || !memberIds.includes(creatorId)) throw new KeyEnvelopeError('untrusted-creator');
    const signKey = lookupCreatorSignKey(creatorId);
    if (!signKey) throw new KeyEnvelopeError('untrusted-creator');
    return keyEnvelopeOrigin(rawKey, { ctx, version, commitment, signature }, creatorId, signKey);
}

/** Ce que cet appareil peut faire d'une clé courante servie. */
export interface KeyStanding {
    /** Faux : lecture seule. Ni message, ni fichier, ni partage de cette clé tant que son origine n'est pas prouvée. */
    writable: boolean;
    /** L'enveloppe de notre copie ne prouve rien, mais cet appareil connaît la clé : il peut la signer (keyAttestation.ts). */
    needsEnvelope: boolean;
}

/** Écriture demandée avec une clé dont l'origine n'est pas prouvée sur cet appareil. */
export class UnprovenKeyError extends Error {
    constructor() {
        super("L'origine de la clé de chiffrement n'est pas encore confirmée sur cet appareil : lecture seule pour le moment.");
        this.name = 'UnprovenKeyError';
    }
}

/**
 * Point de passage unique d'une clé COURANTE servie (salon, espace, MP) : jamais plus ancienne que la plus haute version déjà
 * acceptée ici, enveloppe vérifiée, épinglée à sa version, puis version mémorisée. Une ANCIENNE version demandée pour
 * relire l'historique ne passe pas par ici (deriveKeyAtVersion).
 *
 * Origine non prouvée : la clé sert à lire, mais n'est ni épinglée ni mémorisée. Exception, version 1 seulement : l'appareil
 * qui utilisait déjà EXACTEMENT cette clé continue d'écrire (les salons d'avant les enveloppes ne se bloquent pas).
 */
export async function acceptServedCurrentKey(
    rawKey: CryptoKey | ArrayBuffer,
    ctx: KeyContext,
    version: number,
    data: ServedEnvelope,
    memberIds: readonly string[],
    /** Contexte signé par le créateur, quand il diffère de celui de l'épingle (MP : dmEnvelopeContext). */
    envelopeCtx: KeyContext = ctx,
): Promise<KeyStanding> {
    if (version < await highestSeenVersion(ctx)) throw new KeyEnvelopeError('rolled-back');
    const origin = await verifyServedKeyEnvelope(rawKey, envelopeCtx, version, data, memberIds);
    // Une autre clé que celle épinglée est refusée dans tous les cas.
    const pinned = await isPinnedKey(rawKey, ctx, version);
    if (origin === 'unproven' && !(version === 1 && pinned)) return { writable: false, needsEnvelope: false };
    await pinOrCheckKey(rawKey, ctx, version);
    await noteCurrentVersion(ctx, version);
    return { writable: true, needsEnvelope: origin === 'unproven' };
}

/** Membres connus d'un salon (liste servie) : ses membres, sinon ceux de l'organisation ouverte. */
export function threadMemberIds(threadId: string): string[] {
    const org = openedOrg.value;
    const all = [...(org?.home?.threads ?? []), ...(org?.spaces ?? []).flatMap((s) => s.threads ?? [])];
    const thread = all.find((t) => t.id === threadId);
    if (thread && thread.membersId.length > 0) return thread.membersId;
    return (org?.members ?? []).map((m) => m.userId);
}

/** Membres connus d'un espace. */
export function spaceMemberIds(spaceId: string): string[] {
    return openedOrg.value?.spaces?.find((s) => s.id === spaceId)?.membersId ?? [];
}

// ── Chaîne ────────────────────────────────────────────────────────────

export interface ChainPage {
    links: Array<{ version: number; chain: string }>;
    next: number | null;
}

/** Page de maillons de `from` vers le bas ; `null` si indisponible. */
export type FetchChainPage = (from: number) => Promise<ChainPage | null>;

/**
 * Repli par copie d'une ancienne version (`GET …/key?version=n`, enveloppe tolérée absente) : permis SEULEMENT quand aucun
 * maillon n'existe pour dériver cette version (rotation d'avant la chaîne), c.-à-d. aucun maillon de version `n + 1`.
 * Un maillon présent mais refusé (`chain_invalid`), ou une chaîne illisible, ne se contourne jamais par la copie.
 */
export async function legacyCopyFallbackAllowed(fetchPage: FetchChainPage, version: number): Promise<boolean> {
    const page = await fetchPage(version + 1).catch(() => null);
    if (!page) return false;
    return !page.links.some((l) => l.version === version + 1);
}

/** Pages de maillons d'un salon ou d'un espace (14 §5.1), `null` si indisponible. */
export const chainPageFetcher = (kind: 'thread' | 'space', ref: string): FetchChainPage => async (from) => {
    const res = await sfetch(`/api/e2ee/key-chain/${kind}/${encodeURIComponent(ref)}?from=${from}&limit=100`, { method: 'GET' });
    return res.ok ? ((await res.json()) as ChainPage) : null;
};

const derived = new Map<string, CryptoKey>();
registerKeyCache(() => derived.clear());

const slot = (ctx: ChainContext, version: number) => `${ctx}@${version}`;

/** Garde en mémoire la clé courante servie : point de départ évité d'une requête (utile aux tests). */
export function rememberDerivedKey(ctx: ChainContext, version: number, key: CryptoKey): void {
    derived.set(slot(ctx, version), key);
}

/** Pages de maillons lues au plus pour une remontée (100 maillons chacune). */
const MAX_PAGES = 20;

const importAes = (raw: ArrayBuffer): Promise<CryptoKey> =>
    crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

/**
 * Clé de la version `wanted` d'un salon ou d'un espace, dérivée de la clé courante `current` en remontant la chaîne.
 * Chaque clé dérivée est comparée à l'épingle de sa version (`KeyChangedError` si elle la contredit, sinon épinglée) :
 * une chaîne qui contredit une épingle est une attaque ou un bogue. Depuis une clé courante non prouvée (`writable` faux), rien
 * n'est épinglé ni gardé : la clé dérivée ne vaut pas mieux que son point de départ. Refus (`ChainInvalidError`) : maillon manquant ou invalide.
 */
export async function deriveKeyAtVersion(
    ctx: ChainContext,
    current: { key: CryptoKey; version: number; writable?: boolean },
    wanted: number,
    fetchPage: FetchChainPage,
    /** Contexte d'épinglage, quand il diffère de celui de la chaîne (MP : `dm:<pair>`). */
    pinCtx: KeyContext = ctx as KeyContext,
): Promise<CryptoKey> {
    if (wanted === current.version) return current.key;
    if (wanted > current.version || wanted < 1) throw new ChainInvalidError();
    const proven = current.writable !== false;
    const hit = proven ? derived.get(slot(ctx, wanted)) : undefined;
    if (hit) return hit;

    let key = current.key;
    let version = current.version;
    let links = new Map<number, string>();
    let from: number | null = version;
    let pages = 0;
    while (version > wanted) {
        const cached = proven ? derived.get(slot(ctx, version - 1)) : undefined;
        if (cached) { key = cached; version -= 1; continue; }
        let chain = links.get(version);
        if (chain === undefined) {
            if (from === null || pages++ >= MAX_PAGES) throw new ChainInvalidError();
            const page = await fetchPage(from);
            if (!page) throw new ChainInvalidError();
            links = new Map(page.links.filter((l) => isChainShape(l.chain)).map((l) => [l.version, l.chain]));
            from = page.next;
            chain = links.get(version);
            if (chain === undefined) throw new ChainInvalidError();
        }
        const previous = await importAes(await openKeyChainLink(key, ctx, version, chain));
        version -= 1;
        // Épingle de la version dérivée : égale, ou posée ici ; une contradiction lève KeyChangedError.
        if (proven) {
            await pinOrCheckKey(previous, pinCtx, version);
            derived.set(slot(ctx, version), previous);
        } else {
            await isPinnedKey(previous, pinCtx, version);
        }
        key = previous;
    }
    return key;
}

export { ChainInvalidError, KeyChangedError };
