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
import { registerKeyCache } from '@/assets/utils/keyCaches';
import {
    apiDeleteAll, apiDeleteEntry, apiGetKey, apiKeepEntry, apiListEntries, apiPostKey, apiPutEntry, MemoryApiError, type RemoteEntry,
} from './memoryApi';
import {
    assertMemoryCommitment, cleanMemoryText, decryptMemoryEntry, encryptMemoryEntry, importMemoryKey, MEMORY_MAX_ENTRIES, memoryContext,
    MemoryCryptoError, newMemoryKeyBytes, sealMemoryKey, type MemoryCategory, type MemoryEnvelope, type MemoryPlain,
} from './memoryCrypto';

export interface MemoryDeps {
    api: ApiPort;
    store: LocalStorePort;
    userId(): string | null;
    /** Clé publique RSA d'identité vérifiée (correspond à la clé privée locale), `null` si verrouillé. */
    ownRsaPublicKey(): Promise<string | null>;
    signKey(): CryptoKey | null;
    publicSignKey(): string | null;
    signTrust: SignTrustPort;
    /** RSA-OAEP avec la clé privée locale. */
    unwrap(sealedB64: string): Promise<ArrayBuffer>;
    /** Épinglage FC4 : lève si une autre clé était déjà épinglée pour (ctx, version). */
    pin(raw: ArrayBuffer, ctx: KeyContext, version: number): Promise<void>;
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
    const raw = await deps.unwrap(env.encryptedKey).catch(() => { throw new MemoryCryptoError('bad-key'); });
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

const hintSlot = (userId: string, orgId: string) => `ai-memory-ver:${userId}:${orgId}`;

async function rememberVersion(deps: MemoryDeps, userId: string, orgId: string, v: number): Promise<void> {
    try { await deps.store.set(hintSlot(userId, orgId), v); } catch { /* indice seulement */ }
}

/** `MK` courante de l'org (relue au serveur si absente du cache) ou `null` si la personne n'en a pas. */
export async function loadMemoryKey(deps: MemoryDeps, orgId: string, opts: { fresh?: boolean } = {}): Promise<LoadedKey | null> {
    const userId = requireUser(deps);
    const cached = loaded.get(slot(userId, orgId));
    if (cached && !opts.fresh) return cached;
    const env = await apiGetKey(deps.api, orgId);
    if (!env) {
        loaded.delete(slot(userId, orgId));
        return null;
    }
    if (cached && cached.mkVersion === env.mkVersion && cached.encryptedKey === env.encryptedKey) return cached;
    const key = await openEnvelope(deps, orgId, userId, env);
    loaded.set(slot(userId, orgId), key);
    await rememberVersion(deps, userId, orgId, key.mkVersion);
    return key;
}

/** Bornes de la recherche de la `mkVersion` à déposer après un « Tout effacer » (l'API en garde le compteur, pas l'appareil). */
const MAX_PROBES = 30;

/**
 * `MK` courante, créée si la personne n'en a pas : tirage, scellé, signature, `POST /key`. L'API n'accepte que
 * `mkVersion = dernière émise + 1` (compteur qui survit à « Tout effacer ») ; l'appareil part de son indice local + 1 et
 * monte tant que l'API répond `memory_key_stale`.
 */
export async function ensureMemoryKey(deps: MemoryDeps, orgId: string): Promise<LoadedKey> {
    const userId = requireUser(deps);
    const existing = await loadMemoryKey(deps, orgId);
    if (existing) return existing;
    const rsa = await deps.ownRsaPublicKey();
    const signKey = deps.signKey();
    if (!rsa || !signKey) throw new MemoryError('locked');
    const hint = await deps.store.get(hintSlot(userId, orgId)).catch(() => null);
    let version = (typeof hint === 'number' && Number.isSafeInteger(hint) && hint >= 0 ? hint : 0) + 1;
    for (let attempt = 0; attempt < MAX_PROBES; attempt++, version++) {
        const raw = newMemoryKeyBytes();
        try {
            const env = await sealMemoryKey({ raw, orgId, userId, mkVersion: version, ownRsaPublicKey: rsa, signKey });
            await apiPostKey(deps.api, orgId, env);
            await deps.pin(raw.slice().buffer, memoryContext(orgId, userId), version);
            const key: LoadedKey = { mkVersion: version, encryptedKey: env.encryptedKey, mk: await importMemoryKey(raw) };
            loaded.set(slot(userId, orgId), key);
            await rememberVersion(deps, userId, orgId, version);
            return key;
        } catch (e) {
            if (e instanceof MemoryApiError && e.code === 'memory_key_stale') continue;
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
    return new Uint8Array(await deps.unwrap(key.encryptedKey));
}

// --- interrupteur « Utiliser ma mémoire » (local, par utilisateur et par org) ----------------------------------------

const enabledSlot = (userId: string, orgId: string) => `ai-memory-enabled:${userId}:${orgId}`;

/** Défaut : activé (dès le premier souvenir) ; désactivé = rien injecté, rien délégué, rien proposé. */
export async function isMemoryEnabled(deps: MemoryDeps, orgId: string): Promise<boolean> {
    const userId = deps.userId();
    if (!userId) return false;
    const v = await deps.store.get(enabledSlot(userId, orgId)).catch(() => null);
    return !(typeof v === 'object' && v !== null && (v as { enabled?: unknown }).enabled === false);
}

export async function setMemoryEnabled(deps: MemoryDeps, orgId: string, enabled: boolean): Promise<void> {
    await deps.store.set(enabledSlot(requireUser(deps), orgId), { v: 1, enabled });
    invalidateMemoryList(orgId);
}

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
