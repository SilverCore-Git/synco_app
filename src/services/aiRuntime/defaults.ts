/**
 * Câblage réel du service runtime : `sfetch` pour l'API, `fetch` direct vers le runtime, IndexedDB
 * (`idb-keyval`) pour les épingles, identité déverrouillée de `crypto.ts`, annuaire de l'org ouverte.
 * Non couvert par les tests unitaires (tout passe par les ports) : à vérifier en recette.
 */
import { get, set } from 'idb-keyval';
import sfetch from '@/assets/utils/sfetch';
import { openedOrg, user } from '@/assets/var';
import { E2EEUnloked, privateKey, sessionIdentitySigner, unwrapAiSessionKey, verifiedOwnPublicKey } from '@/assets/utils/crypto';
import { lookupCreatorSignKey, verifyWithSignKeys } from '@/assets/utils/keyTrust';
import { signKeyEnvelope, verifyKeyEnvelopeIfPresent } from '@/assets/utils/keyEnvelope';
import { acceptServedCurrentKey, spaceMemberIds, threadMemberIds, UnprovenKeyError } from '@/assets/utils/keyVersions';
import { classifyConversationKey, conversationContextV1, conversationContextV2 } from './conversationKeyBinding';
import { pinOrCheckKey, type KeyContext } from '@/assets/utils/keyPinning';
import useWSocket from '@/composables/useWSocket';
import type { Org, Thread } from '@/types/types';
import type { AiRuntimeDeps, HttpMethod, HttpResult, KeyRef } from './ports';
import { openMemoryKeyBytes } from '@/services/aiMemory/memoryRuntimeKey';

const DIRECT_TIMEOUT_MS = 10_000;
const THREAD_KEY_TIMEOUT_MS = 15_000;

async function readJson(res: Response): Promise<unknown> {
    try {
        return await res.json();
    } catch {
        return null;
    }
}

async function directFetch(url: string, init: RequestInit): Promise<HttpResult> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), DIRECT_TIMEOUT_MS);
    try {
        // Requête directe au runtime : sans cookie ni jeton de l'API (01 §4, §5).
        const res = await fetch(url, { ...init, credentials: 'omit', cache: 'no-store', redirect: 'error', signal: ctrl.signal });
        return { status: res.status, body: await readJson(res) };
    } finally {
        clearTimeout(timer);
    }
}

function orgThreadIds(org: Org): Set<string> {
    const ids = new Set<string>();
    const add = (threads: Thread[] | undefined) => threads?.forEach(t => ids.add(t.id));
    add(org.home?.threads);
    org.home?.categories?.forEach(c => add(c.threads));
    org.spaces?.forEach(s => {
        add(s.threads);
        s.categories?.forEach(c => add(c.threads));
    });
    return ids;
}

const toBytes = (buf: ArrayBuffer): Uint8Array => new Uint8Array(buf);

interface ServedKey {
    encryptedKey?: unknown;
    version?: unknown;
    creatorId?: string | null;
    commitment?: string | null;
    signature?: string | null;
    envelopeDelegationId?: string | null;
    /** L00h : 2 = enveloppe sur `aiconv:<orgId>:<sessionId>` ; null/absent = ancien contexte. */
    envelopeCtxVersion?: number | null;
    updateRequired?: boolean;
    error?: string;
}

/** Vérification par défaut : enveloppe FC4 si présente, puis épinglage. */
const checkOptionalEnvelope = async (raw: ArrayBuffer, ctx: KeyContext, version: number, data: ServedKey): Promise<void> => {
    await verifyKeyEnvelopeIfPresent(raw, ctx, version, data);
    await pinOrCheckKey(raw, ctx, version);
};

/** Une clé confiée au runtime lui sert aussi à écrire : une origine non prouvée sur cet appareil est refusée. */
const acceptForWriting = async (...args: Parameters<typeof acceptServedCurrentKey>): Promise<void> => {
    if (!(await acceptServedCurrentKey(...args)).writable) throw new UnprovenKeyError();
};

/**
 * Scellé (RSA ou pq1) → octets, une fois la clé acceptée par `check` ; sinon `null`. `sealCtx` : contexte du scellé (D30),
 * distinct de celui de l'enveloppe pour une conversation à l'ancien contexte FC4.
 */
async function openSealed(
    data: ServedKey, ctx: KeyContext, version: number,
    { check = checkOptionalEnvelope, sealCtx = ctx }: { check?: typeof checkOptionalEnvelope; sealCtx?: KeyContext } = {},
): Promise<Uint8Array | null> {
    if (typeof data.encryptedKey !== 'string' || !E2EEUnloked.value) return null;
    const raw = await unwrapAiSessionKey(data.encryptedKey, privateKey.value, { ctx: sealCtx, version });
    const bytes = toBytes(raw);
    try {
        if (bytes.length !== 32) throw new Error('longueur');
        await check(raw, ctx, version, data);
        return bytes;
    } catch (e) {
        bytes.fill(0);
        throw e;
    }
}

async function openThreadKey(threadId: string, wanted: number): Promise<Uint8Array | null> {
    const socket = (await useWSocket()).value;
    if (!socket) return null;
    const response: ServedKey = await new Promise(resolve => {
        socket.timeout(THREAD_KEY_TIMEOUT_MS).emit('get-thread-access', { threadId, v: 2 }, (err: Error | null, res: ServedKey) => {
            resolve(err || !res ? { error: 'timeout' } : res);
        });
    });
    if (response.updateRequired) return null;
    // Version servie (14 §3.1) : la courante ; une version plus ancienne se dérive par la chaîne (non déléguée : lecture seule).
    const version = typeof response.version === 'number' && Number.isSafeInteger(response.version) && response.version >= 1 ? response.version : 1;
    if (version !== wanted) return null;
    if (typeof response.encryptedKey !== 'string' || !E2EEUnloked.value) return null;
    const raw = await unwrapAiSessionKey(response.encryptedKey, privateKey.value, { ctx: `thread:${threadId}`, version });
    const bytes = toBytes(raw);
    try {
        if (bytes.length !== 32) throw new Error('longueur');
        await acceptForWriting(raw, `thread:${threadId}`, version, response, threadMemberIds(threadId));
        return bytes;
    } catch (e) {
        bytes.fill(0);
        throw e;
    }
}

async function openSpaceKey(spaceId: string, version: number): Promise<Uint8Array | null> {
    const res = await sfetch(`/api/spaces/${encodeURIComponent(spaceId)}/key`, { method: 'GET' });
    if (!res.ok) return null;
    const data = (await readJson(res)) as ServedKey | null;
    // Seule la version la plus récente détenue est servie : une version antérieure n'est pas ouvrable ici.
    if (!data || data.version !== version) return null;
    // Mêmes règles que l'espace ouvert dans l'app : enveloppe obligatoire dès la version 2, pas de retour en arrière.
    return openSealed(data, `space:${spaceId}`, version, { check: (raw, ctx, v, served) => acceptForWriting(raw, ctx, v, served, spaceMemberIds(spaceId)) });
}

async function openConversationKeyBytes(orgId: string, sessionId: string, version: number, inRegistry: boolean): Promise<Uint8Array | null> {
    const res = await sfetch(`/api/orgs/${encodeURIComponent(orgId)}/ai/sessions/${encodeURIComponent(sessionId)}/key`, { method: 'GET' });
    if (!res.ok) return null;
    const data = (await readJson(res)) as ServedKey | null;
    if (!data || data.version !== version) return null;
    // L00h (14 §8) : la `CK` n'est ouverte pour la délégation que si son enveloppe, signée par SOI, nomme l'org courante
    // (v2), ou si elle est ancienne et dans le registre local ; sinon `null` (échec fermé), puis mise à niveau de l'ancienne.
    const ctxVersion = data.envelopeCtxVersion === 2 ? 2 : 1;
    const ctx: KeyContext = ctxVersion === 2 ? conversationContextV2(orgId, sessionId) : conversationContextV1(sessionId);
    const bytes = await openSealed(data, ctx, version, { sealCtx: conversationContextV2(orgId, sessionId) });
    if (!bytes) return null;
    const selfId = user.value?.id;
    const verdict = selfId
        ? await classifyConversationKey({ orgId, sessionId, raw: bytes.slice().buffer, selfId, selfSignKey: user.value?.publicSignKey ?? null, served: data, inRegistry }).catch(() => 'refused' as const)
        : 'refused';
    if (verdict === 'refused') {
        bytes.fill(0);
        return null;
    }
    if (verdict === 'legacy_registry') void upgradeConversationEnvelope(orgId, sessionId, bytes.slice());
    return bytes;
}

/**
 * Mise à niveau d'une `CK` ancienne (14 §8.4) : l'épingle de l'ancien contexte a déjà été vérifiée par `openSealed` ; l'appareil
 * signe `aiconv:<orgId>:<sessionId>` et dépose l'enveloppe v2. Au mieux : un échec laisse la `CK` ancienne, déléguable via le registre.
 */
async function upgradeConversationEnvelope(orgId: string, sessionId: string, raw: Uint8Array): Promise<void> {
    try {
        const signKey = sessionIdentitySigner();
        if (!signKey) return;
        const ctx = conversationContextV2(orgId, sessionId);
        const { commitment, signature } = await signKeyEnvelope(raw.buffer as ArrayBuffer, ctx, 1, signKey);
        await sfetch(`/api/orgs/${encodeURIComponent(orgId)}/ai/sessions/${encodeURIComponent(sessionId)}/key/envelope`, {
            method: 'PUT',
            body: JSON.stringify({ envelopeCtxVersion: 2, commitment, signature }),
        });
    } catch {
        /* au mieux */
    } finally {
        raw.fill(0);
    }
}

export function createDefaultAiRuntimeDeps(): AiRuntimeDeps {
    return {
        api: {
            async request(method: HttpMethod, path: string, body?: unknown): Promise<HttpResult> {
                const res = await sfetch(path, body === undefined ? { method } : { method, body: JSON.stringify(body) });
                return { status: res.status, body: await readJson(res) };
            },
        },
        runtime: {
            identity: url => directFetch(`${url}/v1/identity`, { method: 'GET' }),
            challenge: (url, body) => directFetch(`${url}/v1/challenge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
        },
        store: {
            get: key => get(key),
            set: (key, value) => set(key, value),
        },
        identity: {
            userId: () => user.value?.id ?? null,
            signKey: () => sessionIdentitySigner(),
            publicSignKey: () => user.value?.publicSignKey ?? null,
            verifiedEncryptionKey: () => verifiedOwnPublicKey(user.value?.publicKey ?? null),
        },
        signTrust: { verify: (userId, served, verify) => verifyWithSignKeys(userId, served, verify) },
        directory: {
            signKeyOf: (orgId, userId) => (openedOrg.value?.id === orgId ? lookupCreatorSignKey(userId) : null),
            hasThread: (orgId, threadId) => openedOrg.value?.id === orgId && orgThreadIds(openedOrg.value).has(threadId),
            hasSpace: (orgId, spaceId) => openedOrg.value?.id === orgId && !!openedOrg.value.spaces?.some(s => s.id === spaceId),
        },
        keys: {
            open(orgId: string, key: KeyRef, opts?: { inRegistry?: boolean }) {
                if (key.kind === 'thread') return openThreadKey(key.ref, key.version);
                if (key.kind === 'space') return openSpaceKey(key.ref, key.version);
                if (key.kind === 'memory') return openMemoryKeyBytes(orgId, key.ref, key.version);
                return openConversationKeyBytes(orgId, key.ref, key.version, opts?.inRegistry === true);
            },
        },
        clock: {
            now: () => Math.floor(Date.now() / 1000),
            setTimeout: (fn, ms) => setTimeout(fn, ms),
            clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
        },
        allowDevHttp: import.meta.env.DEV === true,
    };
}
