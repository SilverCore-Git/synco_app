import { get, set, del } from 'idb-keyval';
import { shallowRef } from 'vue';
import { user, openedOrg } from '@/assets/var';
import { readIdentityChain } from './identityChains';
import { identityChainPath, predecessorSignKeys, provenPredecessorKeys, type IdentityTransition } from './e2eeV4';
import { canonicalIdentityEncryptionKey, canonicalIdentitySignKey } from './identitySig';

/**
 * Épinglage des clés publiques E2EE des autres utilisateurs (TOFU).
 *
 * Le serveur n'est pas une source d'autorité sur l'identité des clés : la
 * première clé vue pour un utilisateur est épinglée localement, et toute clé
 * différente ensuite est refusée au lieu d'être utilisée en silence.
 *
 * Audit FC1 (01/10) : ce contrôle n'existait que pour l'envoi d'un DM texte ;
 * tous les autres scellements de clés symétriques (salons, espaces, DM,
 * session IA) utilisaient la clé publique telle que servie. Tout scellement
 * passe désormais par `requireTrustedKey()`. Le magasin est cloisonné par
 * compte local, les clés sont comparées sous forme canonique (RFC 7638) et
 * l'empreinte affichée est complète.
 */

const LEGACY_PREFIX = 'trusted-pubkey:';
const ns = () => `trusted-pubkey:${user.value?.id ?? 'anon'}:`;

type RsaJwk = { kty?: string; n?: string; e?: string };

/** JWK RSA canonique : seuls e, kty, n, dans l'ordre de la RFC 7638. */
export function canonicalRsaJwk(jwk: string | object): string {
    const k = (typeof jwk === 'string' ? JSON.parse(jwk) : jwk) as RsaJwk;
    if (k?.kty !== 'RSA' || typeof k.n !== 'string' || typeof k.e !== 'string') {
        throw new Error('Clé publique RSA invalide');
    }
    return JSON.stringify({ e: k.e, kty: 'RSA', n: k.n });
}

/**
 * Clé publique de chiffrement d'identité canonique : RSA (mêmes octets que canonicalRsaJwk, les
 * épingles existantes restent valables) ou ML-KEM-1024 AKP (E2EE v5, §3.3). Lève sinon.
 */
export function canonicalEncryptionJwk(jwk: string | object): string {
    const k = canonicalIdentityEncryptionKey(jwk);
    if (!k) throw new Error('Clé publique de chiffrement invalide');
    return k.canonical;
}

/**
 * Empreinte RFC 7638 complète (SHA-256 du JWK canonique), en groupes de 4
 * caractères pour la comparaison hors bande. Elle était tronquée à 64 bits
 * et calculée sur la chaîne JSON brute (non canonique). Clé ML-KEM : SHA-256 de sa forme
 * canonique AKP, comme l'empreinte des membres du runtime (member_pins.rs).
 */
export async function computeKeyFingerprint(publicKeyJWK: string | object): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalEncryptionJwk(publicKeyJWK)));
    const hex = Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    return hex.match(/.{4}/g)!.join(' ');
}

export type KeyTrustResult = 'new' | 'match' | 'changed';

async function readPinned(userId: string): Promise<string | undefined> {
    const pinned = await get<string>(ns() + userId);
    if (pinned) return pinned;
    // Migration de l'ancien magasin non cloisonné : repris une fois, sous
    // forme canonique, pour ne pas redemander toutes les approbations.
    const legacy = await get<string>(LEGACY_PREFIX + userId);
    if (!legacy) return undefined;
    await del(LEGACY_PREFIX + userId);
    try {
        const canon = canonicalEncryptionJwk(legacy);
        await set(ns() + userId, canon);
        return canon;
    } catch {
        return undefined;
    }
}

/** État de la clé courante d'un utilisateur, sans rien mémoriser. */
export async function checkKeyTrust(userId: string, currentPublicKeyJWK: string | object): Promise<KeyTrustResult> {
    const canon = canonicalEncryptionJwk(currentPublicKeyJWK);
    const pinned = await readPinned(userId);
    if (!pinned) return 'new';
    return pinned === canon ? 'match' : 'changed';
}

/**
 * Épingle explicitement une clé de chiffrement (première rencontre, sa propre identité). Un changement vérifié par
 * l'utilisateur passe par `trustVerifiedIdentity`, qui épingle les DEUX clés ensemble.
 */
export async function trustKey(userId: string, publicKeyJWK: string | object): Promise<void> {
    await set(ns() + userId, canonicalEncryptionJwk(publicKeyJWK));
}

export class UntrustedKeyError extends Error {
    readonly userId: string;
    readonly state: KeyTrustResult;
    constructor(userId: string, state: KeyTrustResult) {
        super(`La clé de sécurité de cet utilisateur a changé : vérifiez-la avant de lui partager une clé.`);
        this.name = 'UntrustedKeyError';
        this.userId = userId;
        this.state = state;
    }
}

/**
 * Clés refusées par un chemin automatique, à présenter à l'utilisateur
 * (KeyChangeNotice.vue, puis KeyTrustAlerts.vue) pour vérification du code.
 */
export interface KeyTrustAlert {
    userId: string;
    publicKey: string;
    /** Clé de signature annoncée avec elle : le code comparé couvre les deux, la validation épingle les deux. */
    publicSignKey: string | null;
    /**
     * `unproven` : la personne annonce un renouvellement signé, mais cet appareil n'a jamais su que ses deux clés allaient
     * ensemble. `changed` : aucun renouvellement signé ne mène à cette clé.
     */
    reason: 'unproven' | 'changed';
}
export const keyTrustAlerts = shallowRef<KeyTrustAlert[]>([]);
/**
 * Aucune fenêtre ne s'ouvre d'elle-même : une ligne le dit dans la conversation concernée (KeyChangeNotice.vue), et la fenêtre
 * s'ouvre sur les personnes demandées. null : fermée.
 */
export const keyTrustPanel = shallowRef<string[] | null>(null);
/** Personnes dont la ligne a été masquée pour la session. Elles restent dans Paramètres › Sécurité, et rien ne leur est transmis. */
export const hiddenKeyAlerts = shallowRef<ReadonlySet<string>>(new Set());
/** Change quand un code vient d'être validé : la conversation ouverte relit ce qu'elle masquait. */
export const identityTrustRevision = shallowRef(0);

function reportUntrusted(userId: string, publicKey: string, reason: KeyTrustAlert['reason']) {
    if (keyTrustAlerts.value.some(a => a.userId === userId)) return;
    keyTrustAlerts.value = [...keyTrustAlerts.value, { userId, publicKey, publicSignKey: servedKeysOf(userId).sign, reason }];
}

export function dismissKeyTrustAlert(userId: string) {
    keyTrustAlerts.value = keyTrustAlerts.value.filter(a => a.userId !== userId);
}

export function hideKeyAlerts(userIds: readonly string[]) {
    hiddenKeyAlerts.value = new Set([...hiddenKeyAlerts.value, ...userIds]);
}

/**
 * Point de passage obligatoire avant tout scellement d'une clé symétrique
 * pour la clé publique d'un autre utilisateur.
 *
 * - 'match' : la clé épinglée, renvoyée telle quelle ;
 * - 'new'   : première rencontre — épinglée (TOFU), comme Signal. Une personne à qui cet appareil n'a encore rien envoyé,
 *   mais dont il a noté les clés à l'ouverture de l'org, n'est pas une première rencontre : une autre clé est un changement ;
 * - 'changed' : refus (UntrustedKeyError) et signalement à l'utilisateur.
 *   Une clé substituée par le serveur pour un membre déjà connu ne reçoit
 *   donc plus aucune copie de clé.
 */
export async function requireTrustedKey(userId: string, publicKeyJWK: string | object | null | undefined): Promise<string> {
    if (!publicKeyJWK) throw new Error('Clé publique absente');
    const jwk = typeof publicKeyJWK === 'string' ? publicKeyJWK : JSON.stringify(publicKeyJWK);
    const state = await checkKeyTrust(userId, jwk);
    if (state === 'match') return jwk;
    if (state === 'new' && !await differsFromFirstSight(userId, jwk)) {
        await noteFirstSight(userId, { rsa: jwk });
        await trustKey(userId, jwk);
        return jwk;
    }
    const chain = await checkTransitionChain(userId, { rsa: jwk });
    if (chain === 'accepted') {
        await trustKey(userId, jwk);
        return jwk;
    }
    reportUntrusted(userId, jwk, chain === 'unproven' ? 'unproven' : 'changed');
    throw new UntrustedKeyError(userId, 'changed');
}

/**
 * Variante STRICTE de requireTrustedKey, pour les chemins de fond (demandes de clé en attente,
 * pendingKeyRequests.ts) : vrai seulement pour une clé déjà épinglée, ou à laquelle une chaîne de
 * transitions signées mène depuis l'épingle. Jamais de confiance au premier contact : sans validation
 * préalable, un membre inconnu, ou ajouté au salon par l'API elle-même, n'obtient rien. Une clé
 * changée sans chaîne est présentée à l'utilisateur (KeyTrustAlerts.vue) ; la valider relance l'envoi.
 */
export async function isVerifiedKey(userId: string, publicKeyJWK: string | object | null | undefined): Promise<boolean> {
    if (!publicKeyJWK) return false;
    const jwk = typeof publicKeyJWK === 'string' ? publicKeyJWK : JSON.stringify(publicKeyJWK);
    let state: KeyTrustResult;
    try {
        state = await checkKeyTrust(userId, jwk);
    } catch {
        return false;
    }
    if (state === 'match') return true;
    if (state === 'new') return false;
    const chain = await checkTransitionChain(userId, { rsa: jwk });
    if (chain === 'accepted') return true;
    reportUntrusted(userId, jwk, chain === 'unproven' ? 'unproven' : 'changed');
    return false;
}

/**
 * Clé publique à utiliser pour sceller une clé à destination de `userId`.
 * Pour soi-même : sa propre clé, vérifiée contre la clé privée au
 * déverrouillage (assertOwnPublicKeyMatches) ; pour un autre : la clé
 * épinglée (requireTrustedKey).
 */
export async function resolveRecipientKey(userId: string, publicKeyJWK: string | object | null | undefined): Promise<string> {
    if (userId === user.value?.id) {
        if (!user.value?.publicKey) throw new Error('Clé publique personnelle absente');
        return user.value.publicKey;
    }
    return requireTrustedKey(userId, publicKeyJWK);
}

// ---------------------------------------------------------------------------
// Clé d'identité de signature (FC4 §2) — TOFU séparé de la clé de
// chiffrement ci-dessus : namespace, épingle et alerte distincts, pour ne
// rien changer au comportement déjà audité de requireTrustedKey ci-dessus.
// ---------------------------------------------------------------------------

type EcJwk = { kty?: string; crv?: string; x?: string; y?: string };

/** JWK EC canonique : seuls crv, kty, x, y, dans l'ordre (même esprit que canonicalRsaJwk). */
export function canonicalEcJwk(jwk: string | object): string {
    const k = (typeof jwk === 'string' ? JSON.parse(jwk) : jwk) as EcJwk;
    if (k?.kty !== 'EC' || k.crv !== 'P-256' || typeof k.x !== 'string' || typeof k.y !== 'string') {
        throw new Error('Clé de signature EC invalide');
    }
    return JSON.stringify({ crv: k.crv, kty: k.kty, x: k.x, y: k.y });
}

/**
 * Clé de signature d'identité canonique : EC P-256 (mêmes octets que canonicalEcJwk) ou ML-DSA-87
 * AKP (E2EE v5). Lève sinon : une clé de messages ML-DSA-44 n'est jamais une clé d'identité.
 */
export function canonicalSignJwk(jwk: string | object): string {
    const k = canonicalIdentitySignKey(jwk);
    if (!k) throw new Error('Clé de signature invalide');
    return k.canonical;
}

const signNs = () => `trusted-signkey:${user.value?.id ?? 'anon'}:`;

/** Clé de signature déjà épinglée (TOFU) pour `userId`, si elle existe. */
export async function readPinnedSignKey(userId: string): Promise<string | undefined> {
    return await get<string>(signNs() + userId);
}

/**
 * Épingle explicitement une clé de signature. Réservé à sa propre identité E2EE v4 (création,
 * liaison, réinitialisation de dernier recours), dont la clé publique est dérivée de la clé privée
 * ouverte : jamais une valeur servie par le serveur.
 */
export async function trustSignKey(userId: string, publicSignKeyJWK: string | object): Promise<void> {
    const jwk = canonicalSignJwk(publicSignKeyJWK);
    const previous = await readPinnedSignKey(userId);
    // Sa propre clé précédente (renouvellement des clés) : ce qu'elle a signé reste vérifiable.
    if (previous && previous !== jwk) await addSignKeyHistory(userId, [previous]);
    await set(signNs() + userId, jwk);
}

// Anciennes clés de signature d'un utilisateur, prouvées : épinglées ici avant d'être remplacées par
// une chaîne de transitions valide (ou par sa propre identité renouvelée). Elles ne servent qu'à
// vérifier ce qui a été signé AVANT le renouvellement (messages, enveloppes de clés).
const signHistoryNs = () => `trusted-signkey-history:${user.value?.id ?? 'anon'}:`;

async function readSignKeyHistory(userId: string): Promise<string[]> {
    return (await get<string[]>(signHistoryNs() + userId)) ?? [];
}

/** Anciennes clés de signature de `userId` connues et prouvées sur cet appareil. */
export const readFormerSignKeys = readSignKeyHistory;

async function addSignKeyHistory(userId: string, keys: string[]): Promise<void> {
    const history = await readSignKeyHistory(userId);
    const added = keys.filter(k => !history.includes(k));
    if (added.length) await set(signHistoryNs() + userId, [...history, ...added]);
}

// Anciennes clés de signature écartées par une vérification à la main alors que rien ne prouvait qu'elles allaient avec la
// clé de chiffrement : ce qu'elles ont signé reste lisible (`history`), sans jamais être présenté comme vérifié.
const signRetiredNs = () => `trusted-signkey-retired:${user.value?.id ?? 'anon'}:`;
const readRetiredSignKeys = async (userId: string): Promise<string[]> => (await get<string[]>(signRetiredNs() + userId)) ?? [];

// ---------------------------------------------------------------------------
// Lien entre les deux clés d'un contact
// ---------------------------------------------------------------------------

/**
 * Les deux clés d'un contact vues ENSEMBLE à son tout premier contact sur cet appareil, ou vérifiées ensemble par
 * l'utilisateur. Un contact est « lié » tant que ses deux épingles sont exactement cette paire. Sans ce lien, rien ne
 * prouve que sa clé de signature lui appartient : une transition qu'elle signe ne peut pas remplacer en silence sa clé de
 * chiffrement. Un contact épinglé avant l'existence de ce lien n'est donc pas lié.
 */
interface KeyBinding { rsa: string | null; sign: string | null; verified?: boolean }
const bindingNs = () => `identity-binding:${user.value?.id ?? 'anon'}:`;
const readBinding = (userId: string) => get<KeyBinding>(bindingNs() + userId);

const canonOrNull = (canon: (jwk: string | object) => string, jwk: string | object | null | undefined): string | null => {
    if (!jwk) return null;
    try { return canon(jwk); } catch { return null; }
};

/** Clé de signature annoncée pour un membre (`signIdentity` avec l'organisation, `publicSignKey` ailleurs). */
export const servedSignKey = (u: { publicSignKey?: string; signIdentity?: { publicSignKey: string } } | null | undefined): string | undefined =>
    u?.signIdentity?.publicSignKey ?? u?.publicSignKey;

/** Les deux clés annoncées pour ce membre par l'annuaire de l'org ouverte. */
function servedKeysOf(userId: string): { rsa: string | null; sign: string | null } {
    const member = openedOrg.value?.members?.find((m: any) => m.userId === userId)?.user;
    return { rsa: canonOrNull(canonicalEncryptionJwk, member?.publicKey), sign: canonOrNull(canonicalSignJwk, servedSignKey(member)) };
}

/** À appeler juste avant d'épingler une première clé. Sans effet si une des deux clés est déjà connue. */
async function noteFirstSight(userId: string, seen: { rsa?: string; sign?: string }): Promise<void> {
    if (await readBinding(userId) || await readPinned(userId) || await readPinnedSignKey(userId)) return;
    const served = servedKeysOf(userId);
    const rsa = seen.rsa ? canonicalEncryptionJwk(seen.rsa) : served.rsa;
    const sign = seen.sign ? canonicalSignJwk(seen.sign) : served.sign;
    await set(bindingNs() + userId, { rsa, sign } satisfies KeyBinding);
}

/**
 * Clé de chiffrement connue ici : épinglée, ou seulement notée au premier contact. Une clé notée ne vaut pas accord pour
 * envoyer (isFirstSeen, isVerifiedKey ne regardent que l'épingle) : elle sert à voir qu'une autre l'a remplacée.
 */
const knownEncryptionKey = async (userId: string): Promise<string | undefined> => await readPinned(userId) ?? (await readBinding(userId))?.rsa ?? undefined;

async function differsFromFirstSight(userId: string, jwk: string): Promise<boolean> {
    const known = await knownEncryptionKey(userId);
    return !!known && known !== canonicalEncryptionJwk(jwk);
}

async function isIdentityBound(userId: string): Promise<boolean> {
    // Soi-même : les deux clés sont dérivées de ses propres clés privées (trustSignKey, runtime.ts).
    if (userId === user.value?.id) return true;
    const b = await readBinding(userId);
    return !!b?.rsa && !!b.sign && b.rsa === await knownEncryptionKey(userId) && b.sign === await readPinnedSignKey(userId);
}

export interface IdentityStatus {
    state: KeyTrustResult;
    /** Vrai : l'utilisateur a comparé le code de CES deux clés sur cet appareil. */
    verified: boolean;
}

/** État des deux clés annoncées pour un contact. Un renouvellement prouvé est d'abord suivi ; rien d'autre n'est mémorisé. */
export async function checkIdentity(userId: string, publicKey: string | object, publicSignKey: string | object | null | undefined): Promise<IdentityStatus> {
    const rsa = canonicalEncryptionJwk(publicKey);
    const sign = canonOrNull(canonicalSignJwk, publicSignKey);
    const differs = async () => {
        const [pinnedRsa, pinnedSign] = [await knownEncryptionKey(userId), await readPinnedSignKey(userId)];
        return (!!pinnedRsa && pinnedRsa !== rsa) || (!!pinnedSign && pinnedSign !== sign);
    };
    const changed = await differs() && (!sign || await checkTransitionChain(userId, { rsa, sign }) !== 'accepted' || await differs());
    const [pinnedRsa, binding] = [await readPinned(userId), await readBinding(userId)];
    const state = changed ? 'changed' : pinnedRsa ? 'match' : 'new';
    return { state, verified: state === 'match' && binding?.verified === true && binding.rsa === rsa && binding.sign === sign };
}

/**
 * L'utilisateur a comparé le code avec la personne : ses DEUX clés sont épinglées ensemble, et liées. Une ancienne clé de
 * signature liée reste valable pour ce qu'elle a signé ; une ancienne clé jamais prouvée est mise à l'écart.
 */
export async function trustVerifiedIdentity(userId: string, publicKey: string | object, publicSignKey: string | object | null | undefined): Promise<void> {
    const rsa = canonicalEncryptionJwk(publicKey);
    const sign = canonOrNull(canonicalSignJwk, publicSignKey);
    const previous = await readPinnedSignKey(userId);
    if (previous && previous !== sign) {
        if (await isIdentityBound(userId)) await addSignKeyHistory(userId, [previous]);
        else {
            const old = [...await readRetiredSignKeys(userId), ...await readSignKeyHistory(userId), previous];
            await set(signRetiredNs() + userId, [...new Set(old)].filter(k => k !== sign));
            await del(signHistoryNs() + userId);
        }
    }
    await set(ns() + userId, rsa);
    if (sign) await set(signNs() + userId, sign);
    else await del(signNs() + userId);
    await set(bindingNs() + userId, { rsa, sign, verified: true } satisfies KeyBinding);
    identityTrustRevision.value++;
}

export interface IdentityKeyPair { publicKey: string | object; publicSignKey?: string | object | null }

/**
 * Code de sécurité d'une conversation : 256 bits sur les DEUX clés des DEUX personnes, dans un ordre fixe. Les deux voient
 * donc le même code, et une seule clé remplacée d'un côté suffit à le changer. Groupes de 4 caractères.
 */
export async function identityCode(a: IdentityKeyPair, b: IdentityKeyPair): Promise<string> {
    const part = (k: IdentityKeyPair) => `${canonicalEncryptionJwk(k.publicKey)}|${canonOrNull(canonicalSignJwk, k.publicSignKey) ?? ''}`;
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(['synco-identity-fp-v2', ...[part(a), part(b)].sort()].join('|')));
    const hex = Array.from(new Uint8Array(hash)).map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
    return hex.match(/.{4}/g)!.join(' ');
}

// Chaîne de transitions servie par l'API, mise en cache brièvement : un salon déchiffre ses messages
// en parallèle et chacun peut avoir besoin de la chaîne de son expéditeur.
const TRANSITIONS_TTL_MS = 30_000;
const transitionsCache = new Map<string, { at: number; chain: Promise<IdentityTransition[]> }>();

function isTransitionsCached(userId: string): boolean {
    const hit = transitionsCache.get(userId);
    return !!hit && Date.now() - hit.at < TRANSITIONS_TTL_MS;
}

/** Oublie la chaîne en cache : une nouvelle vérification lit une reconnaissance tout juste publiée. */
export function forgetCachedTransitions(userId?: string): void {
    if (userId === undefined) transitionsCache.clear();
    else transitionsCache.delete(userId);
}

async function fetchTransitions(userId: string, fresh = false): Promise<IdentityTransition[]> {
    const hit = transitionsCache.get(userId);
    if (!fresh && hit && Date.now() - hit.at < TRANSITIONS_TTL_MS) return hit.chain;
    const chain = readIdentityChain(userId);
    transitionsCache.set(userId, { at: Date.now(), chain });
    chain.catch(() => transitionsCache.delete(userId));
    return chain;
}

/**
 * Avant de sceller une clé pour beaucoup de monde : charge d'un coup les chaînes des personnes dont la clé a changé, que
 * requireTrustedKey lirait sinon l'une après l'autre. Ne décide de rien ; un échec laisse chaque lecture se refaire.
 */
export async function preloadIdentityChains(people: Iterable<{ id: string; publicKey?: string | object | null }>): Promise<void> {
    const changed: string[] = [];
    for (const { id, publicKey } of people) {
        if (!publicKey || id === user.value?.id) continue;
        try {
            if (await differsFromFirstSight(id, typeof publicKey === 'string' ? publicKey : JSON.stringify(publicKey))) changed.push(id);
        } catch { /* clé illisible : refusée plus loin */ }
    }
    await Promise.allSettled(changed.map((id) => fetchTransitions(id)));
}

/**
 * Point de passage avant de faire confiance à la signature d'une enveloppe
 * de clé (keyEnvelope.ts) au nom de `userId` :
 * - 'match'   : la clé épinglée, renvoyée telle quelle ;
 * - 'new'     : première rencontre — épinglée (TOFU) ;
 * - 'changed' : refus. Un créateur qui change de clé de signature sans
 *   préavis est un signal plus sérieux qu'un simple changement de clé de
 *   chiffrement (cf. requireTrustedKey) : pas de session de rattrapage
 *   automatique ici, seulement un refus.
 */
export async function requireTrustedSignKey(userId: string, publicSignKeyJWK: string | object | null | undefined): Promise<string> {
    if (!publicSignKeyJWK) throw new Error('Clé de signature absente');
    const jwk = canonicalSignJwk(publicSignKeyJWK);
    const pinned = await readPinnedSignKey(userId);
    if (!pinned) {
        await noteFirstSight(userId, { sign: jwk });
        await set(signNs() + userId, jwk);
        return jwk;
    }
    if (pinned !== jwk && await checkTransitionChain(userId, { sign: jwk }) !== 'accepted') throw new UntrustedKeyError(userId, 'changed');
    return jwk;
}

/**
 * Épingle, au premier contact, la clé de signature de chaque membre de l'organisation ouverte. Sans elle, le
 * renouvellement ou la migration d'un membre ne peut pas être prouvé (acceptedByTransitionChain), et chacun de ses
 * contacts reçoit une alerte de clé changée. Une clé déjà épinglée n'est jamais remplacée ; rien n'est épinglé pour
 * un membre dont la clé de chiffrement servie n'est plus celle qu'on connaît.
 */
export async function pinDirectorySignKeys(members: Array<{ user?: { id?: string; publicKey?: string; publicSignKey?: string; signIdentity?: { publicSignKey: string } } }>): Promise<void> {
    const account = user.value?.id;
    for (const { user: u } of members) {
        const signKey = servedSignKey(u);
        if (!u?.id || !signKey || u.id === account) continue;
        if (!account || user.value?.id !== account) return; // compte changé en cours de route
        try {
            if (await readPinnedSignKey(u.id)) continue;
            if (u.publicKey && await checkKeyTrust(u.id, u.publicKey) === 'changed') continue;
            await requireTrustedSignKey(u.id, signKey);
        } catch (e) {
            console.warn(`[E2EE] clé de signature de ${u.id} non épinglée :`, e);
        }
    }
}

/**
 * E2EE v4, rotation d'identité : une clé changée est acceptée sans alerte seulement si une chaîne de
 * transitions, chacune signée par la clé de signature précédente, part de la clé de signature
 * ÉPINGLÉE ici pour cet utilisateur et aboutit exactement à la clé présentée. Le serveur fournit la
 * chaîne mais ne peut pas la forger. Sans clé de signature épinglée, rien n'est vérifiable : le
 * comportement reste celui d'avant (alerte / refus).
 *
 * La clé de CHIFFREMENT n'est remplacée que pour un contact lié (isIdentityBound) : sinon la chaîne est valide, mais rien
 * ne prouve que la clé qui l'a signée appartient à la personne dont on connaît la clé de chiffrement (`unproven`).
 */
async function checkTransitionChain(userId: string, presented: { rsa?: string; sign?: string }): Promise<'accepted' | 'unproven' | 'none'> {
    try {
        const pinnedSign = await readPinnedSignKey(userId);
        if (!pinnedSign) return 'none';
        // Cache d'abord, puis une relecture fraîche : la clé présentée peut venir d'un renouvellement
        // plus récent que la chaîne en cache.
        for (const fresh of [false, true]) {
            const path = await identityChainPath(userId, pinnedSign, await fetchTransitions(userId, fresh));
            const end = path[path.length - 1];
            if (!end) continue;
            if (presented.rsa && canonicalEncryptionJwk(presented.rsa) !== end.publicKey) continue;
            if (presented.sign && canonicalSignJwk(presented.sign) !== end.publicSignKey) continue;
            const bound = await isIdentityBound(userId);
            if (presented.rsa && !bound) return 'unproven';
            // Toutes les clés de signature traversées restent valables pour ce qu'elles ont signé avant.
            await addSignKeyHistory(userId, [pinnedSign, ...path.slice(0, -1).map(p => p.publicSignKey)]);
            await set(signNs() + userId, end.publicSignKey);
            if (bound) {
                // Rien n'a encore été envoyé à cette personne : la clé est notée, pas épinglée (isFirstSeen).
                if (await readPinned(userId)) await trustKey(userId, end.publicKey);
                // Le code comparé à la main ne couvre plus ces clés : `verified` ne suit pas.
                await set(bindingNs() + userId, { rsa: end.publicKey, sign: end.publicSignKey } satisfies KeyBinding);
                // Alerte née d'une chaîne illisible sur le moment (panne) : la même clé vient d'être prouvée.
                const alert = keyTrustAlerts.value.find((a) => a.userId === userId);
                if (alert && canonicalEncryptionJwk(alert.publicKey) === end.publicKey) dismissKeyTrustAlert(userId);
            }
            return 'accepted';
        }
        return 'none';
    } catch {
        return 'none';
    }
}

/**
 * Niveau de confiance d'une signature produite au nom de `userId` :
 * - 'trusted' : par sa clé épinglée, ou par une de ses anciennes clés prouvées (cf. addSignKeyHistory) ;
 * - 'history' : par une clé que la chaîne de transitions désigne comme antérieure à sa clé actuelle, mais
 *   que celle-ci n'a pas reconnue (cf. provenPredecessorKeys) : n'importe qui a pu la fabriquer. À
 *   traiter comme « sans signature » : affiché, jamais présenté comme vérifié, jamais utilisé pour écrire ;
 * - 'unknown' : aucune clé de signature connue pour lui (ni épinglée ni servie) ;
 * - 'none'    : aucune des clés ci-dessus ne valide la signature.
 */
export type SignatureTrust = 'trusted' | 'history' | 'unknown' | 'none';

/**
 * Point de passage unique pour vérifier une signature d'identité (messages, enveloppes de clés).
 * `servedSignKey` : la clé annoncée par le serveur (annuaire des membres), suivie par la chaîne de
 * transitions si elle diffère de la clé épinglée. `verify` teste une clé JWK canonique.
 *
 * Avant : seule la clé ACTUELLE était essayée. Après « Renouveler mes clés », tout ce que la personne
 * avait signé avant (messages, clés de salon, d'espace, de fichier) était rejeté comme une usurpation.
 *
 * Lève UntrustedKeyError si la clé servie a changé sans chaîne valide ET qu'aucune clé connue ne
 * valide la signature (comportement inchangé pour une vraie substitution de clé).
 */
export async function verifyWithSignKeys(
    userId: string,
    servedSignKey: string | object | null | undefined,
    verify: (canonicalJwk: string) => Promise<boolean>,
): Promise<SignatureTrust> {
    let current = await readPinnedSignKey(userId);
    let untrusted: unknown = null;
    if (servedSignKey) {
        try {
            current = await requireTrustedSignKey(userId, servedSignKey);
        } catch (e) {
            if (!(e instanceof UntrustedKeyError)) throw e;
            untrusted = e; // clé servie refusée : on reste sur la clé épinglée
        }
    }
    if (!current) return 'unknown';

    const tried = new Set<string>();
    const attempt = async (k: string) => {
        if (tried.has(k)) return false;
        tried.add(k);
        try { return await verify(k); } catch { return false; }
    };

    const history = await readSignKeyHistory(userId);
    for (const k of [current, ...[...history].reverse()]) {
        if (await attempt(k)) return 'trusted';
    }
    const retired = await readRetiredSignKeys(userId);
    // Chaîne en cache d'abord ; relue une fois si elle venait du cache (renouvellement tout récent).
    const fromCache = isTransitionsCached(userId);
    let chainRead = false;
    for (const fresh of fromCache ? [false, true] : [false]) {
        try {
            const chain = await fetchTransitions(userId, fresh);
            chainRead = true;
            // L'annuaire local peut dater d'avant un renouvellement (org ouverte depuis) : une clé plus récente, à laquelle
            // mène la chaîne signée depuis la clé épinglée, est prouvée. Elle n'est pas épinglée ici : la clé de chiffrement
            // encore servie par cet annuaire passerait pour une substitution.
            const newer = (await identityChainPath(userId, current, chain)).map(p => p.publicSignKey);
            for (const k of newer) if (await attempt(k)) return 'trusted';
            // Anciennes clés que sa clé de confiance a reconnues : prouvées.
            const proven = await provenPredecessorKeys(userId, [current, ...newer, ...history], chain);
            const claimed = history.length === 0 ? await predecessorSignKeys(userId, current, chain) : [];
            // Retenues une fois toute la chaîne reconnue : tant qu'une ancienne clé attend sa preuve, ce qu'elle a
            // signé reste lisible par le repli ci-dessous, fermé dès que cet appareil a un historique prouvé.
            if (claimed.every(k => proven.includes(k))) await addSignKeyHistory(userId, proven);
            for (const k of proven) if (await attempt(k)) return 'trusted';
            for (const k of claimed) if (await attempt(k)) return 'history';
        } catch { /* chaîne indisponible : rien de plus à essayer */ }
    }

    for (const k of retired) if (await attempt(k)) return 'history';

    if (untrusted) {
        // Ce contenu sera masqué : le dire à l'utilisateur, seul à pouvoir comparer le code. Pas sur une simple panne de lecture.
        const served = servedKeysOf(userId);
        if (chainRead && served.rsa && served.sign === canonOrNull(canonicalSignJwk, servedSignKey)) reportUntrusted(userId, served.rsa, 'changed');
        throw untrusted;
    }
    return 'none';
}

/**
 * Résout la clé de signature publique de `creatorId` depuis l'annuaire des
 * membres de l'organisation ouverte (déjà chargé pour l'affichage des noms/
 * avatars) — pas de requête réseau dédiée. `null` si `creatorId` n'est
 * membre d'aucun espace/salon visible localement (enveloppe non vérifiable,
 * à traiter comme absente par l'appelant).
 */
export function lookupCreatorSignKey(creatorId: string): string | null {
    if (creatorId === user.value?.id) return user.value?.publicSignKey ?? null;
    const member = openedOrg.value?.members?.find((m: any) => m.userId === creatorId);
    return servedSignKey(member?.user) ?? null;
}

/**
 * Ce contenu est-il antérieur à l'identité actuelle de son auteur ? Après une réinitialisation, aucune chaîne ne mène à
 * l'ancienne clé : ce qu'elle a signé n'est plus vérifiable par qui ne l'a jamais connue, sans être faux pour autant.
 * Date inconnue : non. La date est celle du serveur : elle ne prouve rien, elle évite seulement de masquer un ancien message.
 */
export function predatesIdentity(authorId: string, createdAt: string | number | Date | null | undefined): boolean {
    const since = openedOrg.value?.members?.find((m: any) => m.userId === authorId)?.user?.signIdentity?.since;
    if (since === undefined || !createdAt) return false;
    return since === null || new Date(createdAt).getTime() < new Date(since).getTime();
}
