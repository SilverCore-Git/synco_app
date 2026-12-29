/**
 * Mémoire de l'agent côté appareil (runtime docs/plan/15 §4, 07 §12) : `MK`, souvenirs, interrupteur.
 *
 * - `MK` est tirée ICI, scellée pour soi et signée (memoryCrypto.ts), déposée par `POST /key` ; elle ne quitte jamais
 *   l'appareil en clair. En mémoire, seule une `CryptoKey` non extractable est gardée ; les octets bruts (délégation au
 *   runtime) se redéchiffrent depuis le scellé RSA à la demande, puis sont mis à zéro par l'appelant.
 * - À la lecture, l'enveloppe est vérifiée AVANT tout usage : engagement sur `aimem:<orgId>:<userId>` de l'org et de
 *   l'utilisateur COURANTS, signature de SOI (`trusted`), puis épinglage FC4 (`aimem:`).
 * - Un souvenir n'est écrit que par une action de l'utilisateur (PC134) : ce module n'a pas d'écriture automatique.
 * - Dépendances injectées (`MemoryDeps`) : testable sans Vue ni réseau ; le câblage réel est dans memoryDefaults.ts.
 */
import type { ApiPort, LocalStorePort, SignTrustPort } from '@/services/aiRuntime/ports';
import { envelopeSignedBy } from '@/assets/utils/keyEnvelope';
import type { KeyContext } from '@/assets/utils/keyPinning';
import type { SealParams } from '@/assets/utils/crypto';
import { registerKeyCache } from '@/assets/utils/keyCaches';
import {
    apiDeleteAll, apiDeleteEntry, apiGetKey, apiGetMemorySettings, apiKeepEntry, apiListEntries, apiPostKey, apiPutEntry,
    apiPutMemorySettings, MemoryApiError, type RemoteEntry,
} from './memoryApi';
import type { IdentitySigner } from '@/assets/utils/identitySigner';
import {
    assertMemoryCommitment, cleanMemoryText, decryptMemoryEntry, encryptMemoryEntry, importMemoryKey, MEMORY_MAX_ENTRIES, memoryContext,
    MemoryCryptoError, newMemoryKeyBytes, sealMemoryKey, withKeyCopy, type MemoryCategory, type MemoryEnvelope, type MemoryPlain,
} from './memoryCrypto';

export interface MemoryDeps {
    api: ApiPort;
    store: LocalStorePort;
    userId(): string | null;
    /** Clé publique de chiffrement d'identité (RSA ou ML-KEM) vérifiée contre la clé privée locale, `null` si verrouillé. */
    ownPublicKey(): Promise<string | null>;
    signKey(): CryptoKey | IdentitySigner | null;
    publicSignKey(): string | null;
    signTrust: SignTrustPort;
    /** Ouverture du scellé de `MK` (RSA-OAEP, ou pq1 lié à `aimem:<orgId>:<userId>` et à la version, D30). */
    unwrap(sealedB64: string, seal: SealParams): Promise<ArrayBuffer>;
    /** Épinglage FC4 : lève si une autre clé était déjà épinglée pour (ctx, version). */
    pin(raw: ArrayBuffer, ctx: KeyContext, version: number): Promise<void>;
    /** Oublie toutes les épingles de `ctx` sur cet appareil (départ de l'org, clé disparue côté API). */
    forgetPins(ctx: KeyContext): Promise<void>;
}

export class MemoryError extends Error {
    readonly code: 'locked' | 'invalid_text' | 'not_ready' | 'too_many_probes';
    constructor(code: MemoryError['code']) {
        super(code);
        this.name = 'MemoryError';
        this.code = code;
    }
}

interface LoadedKey {
    mkVersion: number;
    encryptedKey: string;
    mk: CryptoKey;
}

const loaded = new Map<string, LoadedKey>();
const slot = (userId: string, orgId: string) => `${userId}:${orgId}`;

/** Oublie les `MK` en mémoire (verrouillage, déconnexion, « Tout effacer »). */
export function clearMemoryKeys(): void {
    loaded.clear();
}
registerKeyCache(clearMemoryKeys);

const requireUser = (deps: MemoryDeps): string => {
    const id = deps.userId();
    if (!id) throw new MemoryError('locked');
    return id;
};

// --- clé -----------------------------------------------------------------------------------------------------------

/** Ouvre une enveloppe servie : refus (levée) si elle n'est pas pour CETTE org et CET utilisateur, ou pas signée par soi. */
async function openEnvelope(deps: MemoryDeps, orgId: string, userId: string, env: MemoryEnvelope): Promise<LoadedKey> {
    const ctx = memoryContext(orgId, userId);
    const raw = await deps.unwrap(env.encryptedKey, { ctx, version: env.mkVersion }).catch(() => { throw new MemoryCryptoError('bad-key'); });
    try {
        if (raw.byteLength !== 32) throw new MemoryCryptoError('bad-key');
        const full = { ctx, version: env.mkVersion, commitment: env.commitment, signature: env.signature };
        await assertMemoryCommitment(raw, full);
        let trust: string;
        try {
            trust = await deps.signTrust.verify(userId, deps.publicSignKey(), jwk => envelopeSignedBy(full, jwk));
        } catch {
            trust = 'none';
        }
        // Pas de TOFU ni d'historique d'un autre : la signature doit être de MA clé d'identité connue et prouvée.
        if (trust !== 'trusted') throw new MemoryCryptoError('bad-signature');
        await deps.pin(raw, ctx, env.mkVersion);
        return { mkVersion: env.mkVersion, encryptedKey: env.encryptedKey, mk: await importMemoryKey(raw) };
    } finally {
        new Uint8Array(raw).fill(0);
    }
}

// --- plancher de version (indice local `ai-memory-ver`) ----------------------------------------------------------
//
// `min` : plus petite `mkVersion` que cet appareil accepte encore ; `seen` : plus haute qu'il a ouverte. Une enveloppe
// servie sous `min` est REFUSÉE (`stale-key`) : une API qui ressert une `MK` effacée (par exemple la v1 après « Tout
// effacer ») n'est pas crue, même signée par soi. « Tout effacer » et un 404 de `GET /key` montent `min` au-dessus de
// `seen` (et de `nextMkVersion`) ; seul le départ de l'org efface l'indice. Ancien format : un nombre (= `seen` = `min`).

interface VersionFloor { min: number; seen: number }

const hintSlot = (userId: string, orgId: string) => `ai-memory-ver:${userId}:${orgId}`;
const safeVersion = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);

async function readFloor(deps: MemoryDeps, userId: string, orgId: string): Promise<VersionFloor> {
    const v = await deps.store.get(hintSlot(userId, orgId)).catch(() => null);
    if (typeof v === 'number') return { min: safeVersion(v), seen: safeVersion(v) };
    if (typeof v === 'object' && v !== null) {
        const o = v as { min?: unknown; seen?: unknown };
        return { min: safeVersion(o.min), seen: safeVersion(o.seen) };
    }
    return { min: 0, seen: 0 };
}

async function writeFloor(deps: MemoryDeps, userId: string, orgId: string, f: VersionFloor): Promise<void> {
    try { await deps.store.set(hintSlot(userId, orgId), { v: 2, min: f.min, seen: f.seen }); } catch { /* best effort */ }
}

async function rememberVersion(deps: MemoryDeps, userId: string, orgId: string, v: number): Promise<void> {
    const f = await readFloor(deps, userId, orgId);
    await writeFloor(deps, userId, orgId, { min: Math.max(f.min, v), seen: Math.max(f.seen, v) });
}

/** La clé connue a disparu (« Tout effacer », 404) : plus aucune version déjà vue n'est acceptable ; épingles oubliées. */
async function keyGone(deps: MemoryDeps, userId: string, orgId: string, nextMkVersion: number | null): Promise<void> {
    const f = await readFloor(deps, userId, orgId);
    await writeFloor(deps, userId, orgId, { min: Math.max(f.min, f.seen + 1, nextMkVersion ?? 0), seen: f.seen });
    await deps.forgetPins(memoryContext(orgId, userId)).catch(() => undefined);
}

/**
 * Oublie la mémoire de cette org SUR L'APPAREIL (départ ou expulsion) : `MK` en cache, souvenirs en cache, indice de
 * version et épingles `aimem:`. Une réinscription repart de la version que donne l'API (son compteur survit au départ).
 */
export async function forgetOrgMemoryOnDevice(deps: MemoryDeps, orgId: string): Promise<void> {
    const userId = deps.userId();
    if (!userId) return;
    loaded.delete(slot(userId, orgId));
    invalidateMemoryList(orgId);
    try { await deps.store.set(hintSlot(userId, orgId), null); } catch { /* best effort */ }
    await deps.forgetPins(memoryContext(orgId, userId)).catch(() => undefined);
}

interface KeyState { key: LoadedKey | null; nextMkVersion: number | null }

async function lookupKey(deps: MemoryDeps, orgId: string, opts: { fresh?: boolean }): Promise<KeyState> {
    const userId = requireUser(deps);
    const cached = loaded.get(slot(userId, orgId));
    if (cached && !opts.fresh) return { key: cached, nextMkVersion: null };
    const found = await apiGetKey(deps.api, orgId);
    if (!found.env) {
        loaded.delete(slot(userId, orgId));
        await keyGone(deps, userId, orgId, found.nextMkVersion);
        return { key: null, nextMkVersion: found.nextMkVersion };
    }
    const env = found.env;
    if (env.mkVersion < (await readFloor(deps, userId, orgId)).min) {
        loaded.delete(slot(userId, orgId));
        throw new MemoryCryptoError('stale-key');
    }
    if (cached && cached.mkVersion === env.mkVersion && cached.encryptedKey === env.encryptedKey) return { key: cached, nextMkVersion: null };
    const key = await openEnvelope(deps, orgId, userId, env);
    loaded.set(slot(userId, orgId), key);
    await rememberVersion(deps, userId, orgId, key.mkVersion);
    return { key, nextMkVersion: null };
}

/**
 * `MK` courante de l'org (relue au serveur si absente du cache) ou `null` si la personne n'en a pas. Lève
 * `MemoryCryptoError` pour une enveloppe refusée, dont `stale-key` sous le plancher de version de l'appareil.
 */
export async function loadMemoryKey(deps: MemoryDeps, orgId: string, opts: { fresh?: boolean } = {}): Promise<LoadedKey | null> {
    return (await lookupKey(deps, orgId, opts)).key;
}

/** Dépôts tentés au plus : la version donnée par l'API (PC158), puis celle de son `409 memory_key_stale`. */
const MAX_ATTEMPTS = 3;

/**
 * `MK` courante, créée si la personne n'en a pas : tirage, scellé, signature, `POST /key`. Version = celle qu'attend
 * l'API (`nextMkVersion` du 404, PC158), jamais sous le plancher de l'appareil ; pas de sondage version après version.
 */
export async function ensureMemoryKey(deps: MemoryDeps, orgId: string): Promise<LoadedKey> {
    const userId = requireUser(deps);
    const state = await lookupKey(deps, orgId, {});
    if (state.key) return state.key;
    const own = await deps.ownPublicKey();
    const signKey = deps.signKey();
    if (!own || !signKey) throw new MemoryError('locked');
    let version = Math.max(1, state.nextMkVersion ?? 1, (await readFloor(deps, userId, orgId)).min);
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const raw = newMemoryKeyBytes();
        try {
            const env = await sealMemoryKey({ raw, orgId, userId, mkVersion: version, ownPublicKey: own, signKey });
            await apiPostKey(deps.api, orgId, env);
            await withKeyCopy(raw, copy => deps.pin(copy, memoryContext(orgId, userId), version));
            const key: LoadedKey = { mkVersion: version, encryptedKey: env.encryptedKey, mk: await importMemoryKey(raw) };
            loaded.set(slot(userId, orgId), key);
            await rememberVersion(deps, userId, orgId, version);
            return key;
        } catch (e) {
            // L'API attend une autre version : on prend la sienne, seulement si elle monte (jamais sous le plancher).
            if (e instanceof MemoryApiError && e.code === 'memory_key_stale' && e.nextMkVersion !== undefined && e.nextMkVersion > version) {
                version = e.nextMkVersion;
                continue;
            }
            if (e instanceof MemoryApiError && e.code === 'memory_key_exists') {
                // Un autre appareil l'a créée entre-temps : on adopte la sienne (vérifiée).
                const other = await loadMemoryKey(deps, orgId, { fresh: true });
                if (other) return other;
                continue;
            }
            throw e;
        } finally {
            raw.fill(0);
        }
    }
    throw new MemoryError('too_many_probes');
}

/** Octets bruts de `MK` pour la délégation au runtime (`kind` `memory`) ; l'appelant les met à zéro. `null` si indisponible. */
export async function openMemoryKeyBytesWith(deps: MemoryDeps, orgId: string, ref: string, version: number): Promise<Uint8Array | null> {
    const userId = deps.userId();
    if (!userId || ref !== userId) return null;
    if (!(await isMemoryEnabled(deps, orgId))) return null;
    const key = await loadMemoryKey(deps, orgId);
    if (!key || key.mkVersion !== version) return null;
    return new Uint8Array(await deps.unwrap(key.encryptedKey, { ctx: memoryContext(orgId, userId), version: key.mkVersion }));
}

// --- interrupteur « Utiliser ma mémoire » (réglage du COMPTE, stocké par l'API, PC160) ---------------------------------
//
// Éteint : l'API retire aussitôt l'entrée `memory` des délégations actives (le runtime est prévenu) et lui refuse la
// lecture ; ici, rien n'est injecté, rien n'est délégué. Relu au plus toutes les 60 s ; injoignable = éteint (prudence).

const settingsCache = new Map<string, { at: number; enabled: boolean }>();
const SETTINGS_TTL_MS = 60_000;
registerKeyCache(() => settingsCache.clear());

/** Défaut côté API : allumé. `orgId` sert seulement à joindre la route (le réglage vaut pour toutes les orgs). */
export async function isMemoryEnabled(deps: MemoryDeps, orgId: string, now: number = Date.now()): Promise<boolean> {
    const userId = deps.userId();
    if (!userId) return false;
    const hit = settingsCache.get(userId);
    if (hit && now - hit.at < SETTINGS_TTL_MS) return hit.enabled;
    try {
        const { enabled } = await apiGetMemorySettings(deps.api, orgId);
        settingsCache.set(userId, { at: now, enabled });
        return enabled;
    } catch {
        return false;
    }
}

export async function setMemoryEnabled(deps: MemoryDeps, orgId: string, enabled: boolean): Promise<boolean> {
    const userId = requireUser(deps);
    const r = await apiPutMemorySettings(deps.api, orgId, enabled);
    settingsCache.set(userId, { at: Date.now(), enabled: r.enabled });
    invalidateMemoryList();
    return r.enabled;
}

/** Oublie le réglage relu (tests, changement de compte). */
export const forgetMemorySettings = (): void => settingsCache.clear();

// --- souvenirs -------------------------------------------------------------------------------------------------------

export interface MemoryItem {
    id: string;
    text: string;
    category?: MemoryCategory;
    source?: { sessionId: string };
    length: number;
    createdAt: Date;
    updatedAt: Date;
    expiresAt: Date;
}

export interface MemorySnapshot {
    hasKey: boolean;
    items: MemoryItem[];
    /** Lignes que cet appareil ne peut pas lire (autre `MK`, chiffré illisible) : listées pour pouvoir être effacées. */
    unreadable: Array<{ id: string; expiresAt: Date }>;
    /** Octets de clair déclarés par l'API (pas de déchiffrement nécessaire). */
    totalBytes: number;
}

const date = (iso: string): Date => new Date(iso);

async function decryptAll(orgId: string, userId: string, key: LoadedKey, rows: RemoteEntry[]): Promise<MemorySnapshot> {
    const items: MemoryItem[] = [];
    const unreadable: MemorySnapshot['unreadable'] = [];
    for (const r of rows) {
        try {
            if (r.mkVersion !== key.mkVersion) throw new MemoryCryptoError('decrypt-failed');
            const plain = await decryptMemoryEntry(key.mk, { orgId, userId, entryId: r.id }, r.content);
            items.push({ id: r.id, ...plain, length: r.length, createdAt: date(r.createdAt), updatedAt: date(r.updatedAt), expiresAt: date(r.expiresAt) });
        } catch {
            unreadable.push({ id: r.id, expiresAt: date(r.expiresAt) });
        }
    }
    items.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return { hasKey: true, items, unreadable, totalBytes: rows.reduce((n, r) => n + r.length, 0) };
}

export async function listMemories(deps: MemoryDeps, orgId: string): Promise<MemorySnapshot> {
    const userId = requireUser(deps);
    let key: LoadedKey | null;
    try {
        key = await loadMemoryKey(deps, orgId);
    } catch (e) {
        if (!(e instanceof MemoryCryptoError) && !(e instanceof Error && e.name === 'KeyChangedError')) throw e;
        // Clé refusée (enveloppe d'une autre org, signature fausse, clé épinglée différente) : rien ne se lit,
        // mais les lignes restent listées pour être effacées.
        const rows = await apiListEntries(deps.api, orgId);
        return { hasKey: true, items: [], unreadable: rows.map(r => ({ id: r.id, expiresAt: date(r.expiresAt) })), totalBytes: rows.reduce((n, r) => n + r.length, 0) };
    }
    if (!key) {
        const rows = await apiListEntries(deps.api, orgId);
        return { hasKey: false, items: [], unreadable: rows.map(r => ({ id: r.id, expiresAt: date(r.expiresAt) })), totalBytes: rows.reduce((n, r) => n + r.length, 0) };
    }
    return decryptAll(orgId, userId, key, await apiListEntries(deps.api, orgId));
}

export interface SaveMemoryInput {
    /** Absent : nouveau souvenir (UUID v4 tiré ici, il entre dans l'AAD). */
    id?: string;
    text: string;
    category?: MemoryCategory;
    source?: { sessionId: string };
}

/** Écriture à l'action de l'utilisateur : « Retenir », « Enregistrer ». Renvoie l'identifiant et l'expiration. */
export async function saveMemory(deps: MemoryDeps, orgId: string, input: SaveMemoryInput): Promise<{ id: string; expiresAt: Date }> {
    const userId = requireUser(deps);
    const text = cleanMemoryText(input.text);
    if (text === null) throw new MemoryError('invalid_text');
    const id = input.id ?? crypto.randomUUID();
    const plain: MemoryPlain = { text };
    if (input.category) plain.category = input.category;
    if (input.source) plain.source = input.source;
    for (let attempt = 0; attempt < 2; attempt++) {
        const key = await ensureMemoryKey(deps, orgId);
        const { content, length } = await encryptMemoryEntry(key.mk, { orgId, userId, entryId: id }, plain);
        try {
            const expiresAt = await apiPutEntry(deps.api, orgId, id, { mkVersion: key.mkVersion, content, length });
            invalidateMemoryList(orgId);
            return { id, expiresAt: date(expiresAt) };
        } catch (e) {
            // `MK` remplacée ailleurs (« Tout effacer » sur un autre appareil) : on relit la clé et on réessaie une fois.
            if (e instanceof MemoryApiError && e.code === 'memory_key_stale' && attempt === 0) {
                loaded.delete(slot(userId, orgId));
                continue;
            }
            throw e;
        }
    }
    throw new MemoryError('not_ready');
}

export async function keepMemory(deps: MemoryDeps, orgId: string, id: string): Promise<Date> {
    const expiresAt = date(await apiKeepEntry(deps.api, orgId, id));
    invalidateMemoryList(orgId);
    return expiresAt;
}

export async function deleteMemory(deps: MemoryDeps, orgId: string, id: string): Promise<void> {
    await apiDeleteEntry(deps.api, orgId, id);
    invalidateMemoryList(orgId);
}

/** « Tout effacer » : lignes ET `MK` côté API ; la copie locale de `MK` est oubliée. Le prochain souvenir ouvre une nouvelle `MK`. */
export async function eraseAllMemories(deps: MemoryDeps, orgId: string): Promise<void> {
    const userId = requireUser(deps);
    await apiDeleteAll(deps.api, orgId);
    loaded.delete(slot(userId, orgId));
    // L'ancienne `MK` est morte : l'appareil refusera désormais toute enveloppe de sa version ou d'une version inférieure.
    await keyGone(deps, userId, orgId, null);
    invalidateMemoryList(orgId);
}

/** Souvenirs de la dernière lecture (60 s) : l'injection ne relit pas le serveur à chaque étape d'un tour. */
const listCache = new Map<string, { at: number; snap: MemorySnapshot }>();
const LIST_TTL_MS = 60_000;

export function invalidateMemoryList(orgId?: string): void {
    if (!orgId) return listCache.clear();
    for (const k of [...listCache.keys()]) if (k.endsWith(`:${orgId}`)) listCache.delete(k);
}
registerKeyCache(() => listCache.clear());

export async function listMemoriesCached(deps: MemoryDeps, orgId: string, now: number = Date.now()): Promise<MemorySnapshot> {
    const k = slot(requireUser(deps), orgId);
    const hit = listCache.get(k);
    if (hit && now - hit.at < LIST_TTL_MS) return hit.snap;
    const snap = await listMemories(deps, orgId);
    listCache.set(k, { at: now, snap });
    return snap;
}

export { MEMORY_MAX_ENTRIES };
