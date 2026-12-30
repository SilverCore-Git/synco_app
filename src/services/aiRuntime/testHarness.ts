/**
 * Banc d'essai du service runtime (tests unitaires seulement, jamais importé par l'app) : faux
 * runtime (vraies clés WebCrypto, vrai défi), fausse API enregistrant chaque requête, magasin en
 * mémoire, horloge manuelle.
 */
import {
    CHALLENGE_DOMAIN_V2,
    canonicalRuntimeEcJwk,
    challengeMacV2,
    challengeTranscriptV2,
    fromB64u,
    respondChallenge,
    runtimeFingerprintHex,
    signRuntimeCertificate,
    toB64u,
    type ChallengeRequest,
    type ChallengeRequestV2,
    type RuntimeCertificate,
    type RuntimePublicKeys,
} from '@/assets/utils/runtimeCert';
import { kemDecapsulateWithSeed, kemPublicKeyFromSeed } from '@/assets/utils/pqKem';
import { pqSignPublicKeyFromSeed, pqSignWithSeed } from '@/assets/utils/pqSig';
import { IDENTITY_DOMAINS } from '@/assets/utils/identitySig';
import type { IdentitySigner } from '@/assets/utils/identitySigner';
import type { SignatureTrust } from '@/assets/utils/keyTrust';
import type { AiRuntimeDeps, HttpMethod, HttpResult, KeyRef } from './ports';

export const ORG = 'cm3orgexample0000000000001';
export const OTHER_ORG = 'cm3orgother00000000000002';
export const ADMIN = '11111111-2222-4333-8444-555555555555';
export const USER = '66666666-7777-4888-9999-aaaaaaaaaaaa';
export const URL_RT = 'https://runtime.example.com';

const ecdh = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as Promise<CryptoKeyPair>;
const ecdsa = () => crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>;
export const pubJwk = async (k: CryptoKey) => canonicalRuntimeEcJwk(await crypto.subtle.exportKey('jwk', k));

export interface FakeRuntime {
    runtimeId: string;
    url: string;
    kex: CryptoKeyPair;
    csk: CryptoKeyPair;
    keys: RuntimePublicKeys;
    fprHex: string;
    /** Le runtime répond au défi avec d'autres clés (imposteur sans `kex_priv` / `csk_priv`). */
    impostor?: { kex: CryptoKeyPair; csk: CryptoKeyPair };
    orgId: string | null;
    challenges: number;
    /** Génération des clés (D37). */
    gen: 1 | 2;
    /** Runtime v2 : graines `kex` (64 o) et `csk` (32 o). */
    seeds?: { kex: Uint8Array; csk: Uint8Array };
}

export async function makeRuntime(orgId: string | null = ORG): Promise<FakeRuntime> {
    const kex = await ecdh(), csk = await ecdsa();
    const runtimeId = crypto.randomUUID();
    const keys = { sig: toB64u(crypto.getRandomValues(new Uint8Array(32))), kex: await pubJwk(kex.publicKey), csk: await pubJwk(csk.publicKey) };
    return { runtimeId, url: URL_RT, kex, csk, keys, fprHex: await runtimeFingerprintHex(runtimeId, keys), orgId, challenges: 0, gen: 1 };
}

/** Runtime v2 (D37) : `kex` ML-KEM-1024 et `csk` ML-DSA-87 tirées de graines. `kex` / `csk` WebCrypto inutilisées. */
export async function makeRuntimeV2(orgId: string | null = ORG): Promise<FakeRuntime> {
    const seeds = { kex: crypto.getRandomValues(new Uint8Array(64)), csk: crypto.getRandomValues(new Uint8Array(32)) };
    const runtimeId = crypto.randomUUID();
    const keys = { sig: toB64u(crypto.getRandomValues(new Uint8Array(32))), kex: kemPublicKeyFromSeed(seeds.kex), csk: pqSignPublicKeyFromSeed('ML-DSA-87', seeds.csk) };
    return { runtimeId, url: URL_RT, kex: await ecdh(), csk: await ecdsa(), keys, fprHex: await runtimeFingerprintHex(runtimeId, keys), orgId, challenges: 0, gen: 2, seeds };
}

export interface Person {
    id: string;
    sign: CryptoKeyPair;
    signPub: string;
    rsa: CryptoKeyPair;
    /** Clé publique de chiffrement : RSA (v4) ou ML-KEM-1024 (v5). */
    rsaPub: string;
    /** Identité v5 : signataire ML-DSA-87 (alors `signPub` est la clé ML-DSA-87 et `sign` est inutilisée). */
    signer?: IdentitySigner;
}

export async function makePerson(id: string): Promise<Person> {
    const sign = await ecdsa();
    const rsa = (await crypto.subtle.generateKey(
        { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt'],
    )) as CryptoKeyPair;
    return { id, sign, signPub: await pubJwk(sign.publicKey), rsa, rsaPub: JSON.stringify(await crypto.subtle.exportKey('jwk', rsa.publicKey)) };
}

/** Personne à identité v5 : ML-DSA-87 (graine) et ML-KEM-1024 (graine). */
export async function makePersonV5(id: string): Promise<Person> {
    const base = await makePerson(id);
    const signSeed = crypto.getRandomValues(new Uint8Array(32));
    const signer: IdentitySigner = {
        generation: 'v5',
        async sign(bytes, family) {
            const sig = pqSignWithSeed('ML-DSA-87', signSeed, bytes, IDENTITY_DOMAINS[family]);
            let bin = '';
            for (let i = 0; i < sig.length; i += 0x8000) bin += String.fromCharCode(...sig.subarray(i, i + 0x8000));
            return btoa(bin);
        },
    };
    return { ...base, signer, signPub: pqSignPublicKeyFromSeed('ML-DSA-87', signSeed), rsaPub: kemPublicKeyFromSeed(crypto.getRandomValues(new Uint8Array(64))) };
}

export async function certify(rt: FakeRuntime, admin: Person, orgId = ORG, serial = 1): Promise<Record<string, unknown>> {
    const cert: RuntimeCertificate = { orgId, runtimeId: rt.runtimeId, url: rt.url, keys: rt.keys, adminId: admin.id, issuedAt: 1_795_000_000, serial };
    const signature = await signRuntimeCertificate(admin.signer ?? admin.sign.privateKey, cert);
    return { v: rt.gen, ...cert, keys: { sig: rt.keys.sig, kex: JSON.parse(rt.keys.kex), csk: JSON.parse(rt.keys.csk) }, signature };
}

export interface Recorded {
    method: HttpMethod;
    path: string;
    body: unknown;
}

export interface Timer {
    at: number;
    fn: () => void;
    id: number;
}

export interface Harness {
    deps: AiRuntimeDeps;
    requests: Recorded[];
    store: Map<string, unknown>;
    rt: FakeRuntime;
    admin: Person;
    user: Person;
    /** Vue du registre servie par `GET …/ai/runtime`. */
    registry: { runtime: Record<string, unknown> | null; allowedForMe: boolean; policy: Record<string, unknown> };
    /** Réponses programmables de l'API : rend `undefined` pour la réponse par défaut. */
    override: (method: HttpMethod, path: string, body: unknown) => HttpResult | undefined;
    /** Clés « ouvrables » localement : `kind|ref|version` → octets. */
    held: Map<string, Uint8Array>;
    opened: KeyRef[];
    /** `CK` dont l'enveloppe v2, signée par soi sur l'org courante, est valide (L00h) : ouvertes sans registre. */
    bound: Set<string>;
    /** Clés manquantes servies par `GET …/current/missing`. */
    missing: unknown[];
    threads: Set<string>;
    spaces: Set<string>;
    trust: (userId: string) => SignatureTrust | null;
    signKeys: Map<string, string>;
    now: { t: number; ms: number };
    timers: Timer[];
    current: Record<string, unknown> | null;
    mandates: Map<string, Record<string, unknown>>;
    advance(ms: number): Promise<void>;
}

const flush = async () => {
    for (let i = 0; i < 50; i++) await Promise.resolve();
};

export async function makeHarness(options: { rt?: FakeRuntime; admin?: Person; user?: Person } = {}): Promise<Harness> {
    const rt = options.rt ?? (await makeRuntime());
    const admin = options.admin ?? (await makePerson(ADMIN));
    const user = options.user ?? (await makePerson(USER));
    const h = {
        requests: [] as Recorded[],
        store: new Map<string, unknown>(),
        rt,
        admin,
        user,
        registry: {
            runtime: { runtimeId: rt.runtimeId, url: rt.url, certificate: await certify(rt, admin), certSerial: 1, online: true, signer: { adminId: admin.id, isAdmin: true } },
            allowedForMe: true,
            policy: { enabled: true, maxDelegationDays: 7 },
        } as Harness['registry'],
        override: (() => undefined) as Harness['override'],
        held: new Map<string, Uint8Array>(),
        opened: [] as KeyRef[],
        bound: new Set<string>(),
        missing: [] as unknown[],
        threads: new Set<string>(),
        spaces: new Set<string>(),
        trust: (() => null) as Harness['trust'],
        signKeys: new Map<string, string>([[admin.id, admin.signPub], [user.id, user.signPub]]),
        now: { t: 1_795_000_000, ms: 0 },
        timers: [] as Timer[],
        current: null as Record<string, unknown> | null,
        mandates: new Map<string, Record<string, unknown>>(),
    } as Omit<Harness, 'deps' | 'advance'> as Harness;
    let timerId = 0;

    const api = async (method: HttpMethod, path: string, body?: unknown): Promise<HttpResult> => {
        h.requests.push({ method, path, body: body === undefined ? undefined : JSON.parse(JSON.stringify(body)) });
        const o = h.override(method, path, body);
        if (o) return o;
        const d = `/api/orgs/${ORG}/ai/runtime/delegations`;
        if (method === 'GET' && path === `/api/orgs/${ORG}/ai/runtime`) return { status: 200, body: h.registry };
        if (method === 'POST' && path === `/api/orgs/${ORG}/ai/runtime`) return { status: 201, body: { runtime: {}, recertified: false } };
        if (method === 'POST' && path === d) {
            const b = body as Record<string, unknown>;
            h.current = { delegationId: b.delegationId, runtimeId: b.runtimeId, scope: 'org', iat: b.iat, exp: b.exp, status: 'active', runtimeStatus: 'online', entryCount: 0, mandateVersion: b.mandateVersion, mode: b.mode };
            const { sha256, toB64u: b64u } = await import('@/assets/utils/runtimeCert');
            h.mandates.set(String(b.delegationId), {
                delegationId: b.delegationId, userId: USER, orgId: ORG, runtimeId: b.runtimeId, scope: 'org', iat: b.iat, exp: b.exp,
                wrapHash: b64u(await sha256(new TextEncoder().encode(String(b.wrap)))), signature: b.mandateSignature,
                version: b.mandateVersion, mode: b.mode, ownerRsaSpkiHex: b.ownerRsaSpkiHex, ownerEncKeyFp: b.ownerEncKeyFp, certificate: null,
            });
            return { status: 201, body: h.current };
        }
        if (method === 'GET' && path === `${d}/current`) return { status: 200, body: { delegation: h.current } };
        if (method === 'GET' && path === `${d}/current/missing`) return h.current ? { status: 200, body: h.missing } : { status: 404, body: { error: 'not_found' } };
        if (method === 'DELETE' && path === `${d}/current`) {
            const id = h.current?.delegationId;
            h.current = null;
            return { status: 200, body: { revoked: id ? [id] : [] } };
        }
        const entries = /^\/api\/orgs\/[^/]+\/ai\/runtime\/delegations\/([^/]+)\/entries$/.exec(path);
        if (method === 'POST' && entries) {
            const list = (body as { entries: unknown[] }).entries;
            if (h.current) h.current.entryCount = Number(h.current.entryCount) + list.length;
            return { status: 201, body: { added: list.length } };
        }
        const mandate = /^\/api\/orgs\/[^/]+\/ai\/runtime\/delegations\/([^/]+)\/mandate$/.exec(path);
        if (method === 'GET' && mandate) {
            const m = h.mandates.get(decodeURIComponent(mandate[1]!));
            return m ? { status: 200, body: m } : { status: 404, body: { error: 'not_found' } };
        }
        if (path.endsWith('/autonomous_mode/opt-in')) return { status: 200, body: { feature: 'autonomous_mode', enabled: method === 'PUT' } };
        return { status: 404, body: { error: 'not_found' } };
    };

    const deps: AiRuntimeDeps = {
        api: { request: api },
        runtime: {
            async identity(url) {
                if (url !== rt.url) return { status: 404, body: null };
                return { status: 200, body: { v: rt.gen, runtimeId: rt.runtimeId, url: rt.url, keys: { sig: rt.keys.sig, kex: JSON.parse(rt.keys.kex), csk: JSON.parse(rt.keys.csk) }, fingerprint: rt.fprHex, orgId: rt.orgId } };
            },
            async challenge(_url, body) {
                rt.challenges++;
                if ((body as { v?: unknown }).v === 2) {
                    // Runtime v2 (D39) : le runtime v1 du banc refuse ce défi, comme le vrai.
                    if (!rt.seeds) return { status: 400, body: { error: 'challenge_invalid' } };
                    const req = body as ChallengeRequestV2;
                    const transcript = await challengeTranscriptV2(req, rt.runtimeId, rt.fprHex);
                    const shared = kemDecapsulateWithSeed(fromB64u(req.clientCt), rt.impostor ? crypto.getRandomValues(new Uint8Array(64)) : rt.seeds.kex);
                    const mac = await challengeMacV2(shared, transcript);
                    const sig = toB64u(pqSignWithSeed('ML-DSA-87', rt.seeds.csk, new TextEncoder().encode(transcript), CHALLENGE_DOMAIN_V2));
                    return { status: 200, body: { v: 2, runtimeId: rt.runtimeId, mac, sig } };
                }
                if (rt.seeds) return { status: 400, body: { error: 'challenge_version_unsupported' } };
                const b = body as ChallengeRequest & { clientEph: object };
                const req: ChallengeRequest = { purpose: b.purpose, orgId: b.orgId, userId: b.userId, nonce: b.nonce, clientEph: canonicalRuntimeEcJwk(b.clientEph) };
                const k = rt.impostor ?? { kex: rt.kex, csk: rt.csk };
                const r = await respondChallenge(req, rt.runtimeId, rt.fprHex, k.kex.privateKey, k.csk.privateKey);
                return { status: 200, body: { v: 1, runtimeId: rt.runtimeId, ...r } };
            },
        },
        store: {
            get: async key => h.store.get(key),
            set: async (key, value) => void h.store.set(key, JSON.parse(JSON.stringify(value))),
        },
        identity: {
            userId: () => user.id,
            signKey: () => user.signer ?? user.sign.privateKey,
            publicSignKey: () => user.signPub,
            verifiedEncryptionKey: async () => user.rsaPub,
        },
        signTrust: {
            async verify(userId, _served, verify) {
                const forced = h.trust(userId);
                if (forced) return forced;
                const k = h.signKeys.get(userId);
                if (!k) return 'unknown';
                return (await verify(k)) ? 'trusted' : 'none';
            },
        },
        directory: {
            signKeyOf: (_org, userId) => h.signKeys.get(userId) ?? null,
            hasThread: (orgId, id) => orgId === ORG && h.threads.has(id),
            hasSpace: (orgId, id) => orgId === ORG && h.spaces.has(id),
        },
        keys: {
            async open(_orgId, key, opts) {
                h.opened.push(key);
                const raw = h.held.get(`${key.kind}|${key.ref}|${key.version}`);
                // L00h (14 §8.3) : une `CK` n'est ouverte que si elle est liée à l'org (`bound`) ou ancienne et dans le registre.
                if (key.kind === 'conv' && !h.bound.has(key.ref) && opts?.inRegistry !== true) return null;
                return raw ? raw.slice() : null;
            },
        },
        clock: {
            now: () => h.now.t,
            setTimeout: (fn, ms) => {
                const t = { at: h.now.ms + ms, fn, id: ++timerId };
                h.timers.push(t);
                return t.id;
            },
            clearTimeout: id => {
                h.timers = h.timers.filter(t => t.id !== id);
            },
        },
        allowDevHttp: false,
    };
    h.deps = deps;
    h.advance = async (ms: number) => {
        const target = h.now.ms + ms;
        for (;;) {
            await flush();
            h.timers.sort((a, b) => a.at - b.at);
            const next = h.timers[0];
            if (!next || next.at > target) break;
            h.timers.shift();
            h.now.t += Math.floor((next.at - h.now.ms) / 1000);
            h.now.ms = next.at;
            next.fn();
        }
        h.now.t += Math.floor((target - h.now.ms) / 1000);
        h.now.ms = target;
        await flush();
    };
    return h;
}
