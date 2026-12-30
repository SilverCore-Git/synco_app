import { PinVault } from "../deviceVault/pinVault";
import { type DeviceVault, type KeyValueStore, type VaultError } from "../deviceVault/types";
import { actionProofMessage, followIdentityChain, verifyDeviceCertificate, verifyPreparedDeviceKey, type IdentityTransition, type ProofAction } from "../utils/e2eeV4";
import { identityPairGeneration, verifyIdentitySignature } from "../utils/identitySig";
import { messageKeyId, verifyMkc1, type MessageKeyCert } from "../utils/msgV5";
import {
    IdentityMismatchError, V4ApiError,
    type DeviceContext, type InitBody, type OwnIdentityTrust, type PendingLink, type PersonalKey, type RemoteDevice, type SealedIdentity, type V4Api,
} from "./session";

/** Utilitaires de test de l'E2EE v4 (importés uniquement par les *.test.ts). */

export const U = "user-1";

export const memory = (): KeyValueStore => {
    const m = new Map<string, unknown>();
    return { get: async <T>(k: string) => m.get(k) as T | undefined, set: async (k, v) => { m.set(k, structuredClone(v)); }, del: async (k) => { m.delete(k); } };
};

/** Serveur simulé : mêmes règles de couverture et d'usage unique que synco_api. */
export function fakeServer() {
    const state = {
        user: null as null | (SealedIdentity & { publicKey: string; publicSignKey: string }),
        devices: new Map<string, RemoteDevice & { envelope: string }>(),
        recovery: null as string | null,
        /** Enveloppe de la récupération par PIN (tenue par l'acteur synco_api). */
        pinRecovery: null as string | null,
        identityArchive: null as string | null,
        transitions: [] as IdentityTransition[],
        links: new Map<string, PendingLink & { responderPublicKey?: string; envelope?: string }>(),
        calls: [] as Array<{ route: string; body: unknown }>,
        /** E2EE v5 ouverte (GET /api/e2ee/v5/status) : comptes neufs v5, identité RSA neuve refusée (D36). */
        v5Enabled: false,
        /** Migration ouverte (GET /api/e2ee/v5/migration, D46). */
        migrationOpen: false,
        /** Certificats mkc1 publiés (POST /api/e2ee/v5/message-keys). */
        messageKeys: [] as MessageKeyCert[],
        /** Clés scellées pour soi (GET /api/e2ee/v5/personal-keys). */
        personalKeys: [] as PersonalKey[],
    };
    /** Même contrôle que synco_api (verifyActionProof) : signature par la clé de signature actuelle. */
    const requireProof = async (action: ProofAction, body: Record<string, unknown>) => {
        const proof = body.proof;
        let ok = false;
        if (typeof proof === "string" && state.user) {
            // ECDSA (v4) ou ML-DSA-87 avec le domaine synco-e5-action-proof (v5), d'après la clé du compte.
            const msg = new TextEncoder().encode(await actionProofMessage(U, action, state.user.encryptedPrivateKey, body));
            ok = await verifyIdentitySignature(state.user.publicSignKey, proof, msg, "actionProof").catch(() => false);
        }
        if (!ok) throw new V4ApiError(403, "preuve d'identité");
    };
    /** Même règle que checkIdentityGeneration (synco_api) : identité RSA neuve refusée une fois la v5 ouverte. */
    const requireGeneration = (identity: InitBody["identity"], fresh: boolean) => {
        const g = identityPairGeneration(identity.publicKey, identity.publicSignKey);
        if (!g) throw new V4ApiError(400, "identité incohérente");
        if (g === "v4" && fresh && state.v5Enabled) throw new V4ApiError(409, "v5 requise", { reason: "v5_required" });
        if (g === "v5" && !state.v5Enabled) throw new V4ApiError(409, "v5 fermée", { reason: "v5_disabled" });
    };
    const addDev = (d: InitBody["device"]) => state.devices.set(d.id, { id: d.id, name: d.name, platform: d.platform, publicKey: d.publicKey, certificate: d.certificate, envelope: d.envelope, createdAt: new Date().toISOString(), lastUsedAt: null });
    const api: V4Api & { __sealed(): Promise<SealedIdentity> } = {
        async init(body) { state.calls.push({ route: "init", body }); requireGeneration(body.identity, !body.verifier && !body.proof); if (body.proof) await requireProof("init", body as unknown as Record<string, unknown>); state.user = body.identity; addDev(body.device); state.recovery = body.recoveryEnvelope ?? null; },
        async reset(body) { state.calls.push({ route: "reset", body }); requireGeneration(body.identity, true); state.devices.clear(); state.user = body.identity; addDev(body.device); state.recovery = body.recoveryEnvelope ?? null; },
        async listDevices() { return [...state.devices.values()].map(({ envelope: _e, ...d }) => d); },
        async getEnvelope(id) { const d = state.devices.get(id); if (!d) throw new V4ApiError(404, "absent"); return { envelope: d.envelope, publicKey: d.publicKey, certificate: d.certificate }; },
        async renameDevice(id, name) { state.devices.get(id)!.name = name; },
        async addDevice(body) {
            state.calls.push({ route: "addDevice", body });
            if (body.linkRequestId) { const l = state.links.get(body.linkRequestId); if (!l?.envelope) throw new V4ApiError(409, "pas de liaison"); state.links.delete(body.linkRequestId); }
            addDev(body.device);
        },
        async rotate(body) {
            state.calls.push({ route: "rotate", body });
            await requireProof("rotate", body as unknown as Record<string, unknown>);
            const remaining = [...state.devices.keys()].filter(id => !body.removeDeviceIds.includes(id)).sort();
            const provided = body.envelopes.map(e => e.deviceId).sort();
            if (JSON.stringify(remaining) !== JSON.stringify(provided)) throw new V4ApiError(409, "couverture");
            if (state.recovery && !body.recoveryEnvelope) throw new V4ApiError(400, "récupération requise");
            if (state.identityArchive && !body.identityArchive) throw new V4ApiError(400, "archive requise");
            if (body.identityArchive) state.identityArchive = body.identityArchive;
            Object.assign(state.user!, body.identity);
            for (const e of body.envelopes) state.devices.get(e.deviceId)!.envelope = e.envelope;
            if (body.recoveryEnvelope && state.recovery) state.recovery = body.recoveryEnvelope;
            let pinRecoveryDisabled = false;
            if (state.pinRecovery) {
                if (body.pinRecoveryEnvelope) state.pinRecovery = body.pinRecoveryEnvelope;
                else { state.pinRecovery = null; pinRecoveryDisabled = true; }
            }
            for (const id of body.removeDeviceIds) state.devices.delete(id);
            state.links.clear();
            return { pinRecoveryDisabled };
        },
        async rotateIdentity(body) {
            state.calls.push({ route: "rotateIdentity", body });
            await requireProof("rotate-identity", body as unknown as Record<string, unknown>);
            const t = body.transition;
            if (t.seq !== state.transitions.length) throw new V4ApiError(409, "rang");
            const signed = { seq: t.seq, oldPublicSignKey: state.user!.publicSignKey, newPublicKey: t.publicKey, newPublicSignKey: t.publicSignKey, signature: t.signature,
                ...(t.predecessors ? { predecessors: t.predecessors.keys, predecessorsSignature: t.predecessors.signature } : {}) };
            const end = await followIdentityChain(U, state.user!.publicSignKey, [signed]);
            if (!end || end.publicKey !== t.publicKey || end.publicSignKey !== t.publicSignKey) throw new V4ApiError(400, "transition");
            const removeIds = body.removeDeviceIds ?? [];
            const remaining = [...state.devices.keys()].filter(id => !removeIds.includes(id)).sort();
            if (JSON.stringify(remaining) !== JSON.stringify(body.devices.map(d => d.deviceId).sort())) throw new V4ApiError(409, "couverture");
            const before = identityPairGeneration(state.user!.publicKey, state.user!.publicSignKey);
            const migrating = before === "v4" && identityPairGeneration(t.publicKey, t.publicSignKey) === "v5";
            if (migrating && !state.migrationOpen) throw new V4ApiError(409, "fermée", { reason: "migration_closed" });
            if (before === "v4" && !migrating && state.migrationOpen) throw new V4ApiError(409, "v5 requise", { reason: "v5_required" });
            for (const d of body.devices) {
                const stored = state.devices.get(d.deviceId)!;
                if (migrating && (!stored.prepared || stored.prepared.publicKey !== d.publicKey)) throw new V4ApiError(409, "non préparé", { reason: "device_not_prepared", deviceId: d.deviceId });
                const known = migrating ? { ...stored, publicKey: d.publicKey! } : stored;
                if (!(await verifyDeviceCertificate(JSON.parse(t.publicSignKey), d.certificate, U, d.deviceId, known.platform, JSON.parse(known.publicKey)))) throw new V4ApiError(400, "certificat");
            }
            if (state.recovery && !body.recoveryEnvelope) throw new V4ApiError(400, "récupération requise");
            Object.assign(state.user!, body.identity, { publicKey: t.publicKey, publicSignKey: t.publicSignKey });
            for (const d of body.devices) Object.assign(state.devices.get(d.deviceId)!, { envelope: d.envelope, certificate: d.certificate, ...(migrating ? { publicKey: d.publicKey, prepared: null } : {}) });
            for (const k of state.messageKeys) k.revokedAt ??= Date.now();
            for (const id of removeIds) state.devices.delete(id);
            if (body.recoveryEnvelope && state.recovery) state.recovery = body.recoveryEnvelope;
            let pinRecoveryDisabled = false;
            if (state.pinRecovery) {
                if (body.pinRecoveryEnvelope) state.pinRecovery = body.pinRecoveryEnvelope;
                else { state.pinRecovery = null; pinRecoveryDisabled = true; }
            }
            state.identityArchive = body.identityArchive;
            state.transitions.push(signed);
            state.links.clear();
            return { pinRecoveryDisabled };
        },
        async getIdentityArchive() { return state.identityArchive; },
        async getTransitions() { return [...state.transitions]; },
        async putPredecessors(list) {
            state.calls.push({ route: "putPredecessors", body: list });
            Object.assign(state.transitions[state.transitions.length - 1]!, { predecessors: list.keys, predecessorsSignature: list.signature });
        },
        async getRecovery() { return state.recovery; },
        async putRecovery(recoveryEnvelope, proof) { await requireProof("recovery-put", { recoveryEnvelope, proof }); state.recovery = recoveryEnvelope; },
        async deleteRecovery(proof) { await requireProof("recovery-delete", { proof }); state.recovery = null; },
        /** Hors API : identité scellée actuelle (DeviceContext.fetchSealed). */
        __sealed: async (): Promise<SealedIdentity> => ({ ...state.user! }),
        async createLink(body) { state.links.set(body.id, { ...body, createdAt: "", expiresAt: "" }); return { expiresAt: "" }; },
        async pendingLinks() { return [...state.links.values()].filter(l => !l.envelope); },
        async answerLink(id, body) {
            await requireProof("link-answer", { ...body, requestId: id });
            const l = state.links.get(id); if (!l || l.envelope) throw new V4ApiError(404, "x");
            // Même règle que synco_api (D34) : demande ML-KEM → pq1 sans clé du répondant ; demande EC → clé requise.
            const pq = JSON.parse(l.publicKey).kty === "AKP";
            if (pq ? (body.responderPublicKey !== undefined || !body.envelope.startsWith("pq1:")) : !body.responderPublicKey) throw new V4ApiError(400, "réponse de liaison");
            Object.assign(l, { responderPublicKey: body.responderPublicKey, envelope: body.envelope });
        },
        async getLink(id) { const l = state.links.get(id); return l ? { answered: !!l.envelope, responderPublicKey: l.responderPublicKey ?? null, envelope: l.envelope ?? null } : null; },
        async cancelLink(id) { state.links.delete(id); },
        async migration() {
            const version = state.user ? identityPairGeneration(state.user.publicKey, state.user.publicSignKey) ?? "none" : "none";
            return { open: state.migrationOpen, opensAt: null, deadline: null, deadlinePassed: false, version, forced: false };
        },
        async publishPreparedKey(id, body) {
            const d = state.devices.get(id);
            if (!d) throw new V4ApiError(404, "appareil");
            if (!(await verifyPreparedDeviceKey(state.user!.publicSignKey, body.certificate, U, id, body.publicKey))) throw new V4ApiError(400, "clé préparée");
            d.prepared = { ...body };
        },
        async personalKeys() { return { keys: [...state.personalKeys], next: null }; },
        async resealPersonalKeys(body) {
            state.calls.push({ route: "resealPersonalKeys", body });
            await requireProof("keys-reseal", body as unknown as Record<string, unknown>);
            for (const i of body.items) Object.assign(state.personalKeys.find(k => k.kind === i.kind && k.ref === i.ref && k.version === i.version)!, i);
        },
        async v5Status() { return { enabled: state.v5Enabled }; },
        async publishMessageKey(body) {
            state.calls.push({ route: "publishMessageKey", body });
            if (!state.user || identityPairGeneration(state.user.publicKey, state.user.publicSignKey) !== "v5") throw new V4ApiError(409, "pas v5", { reason: "not_v5" });
            if (!state.devices.has(body.deviceId)) throw new V4ApiError(404, "appareil");
            const cert: MessageKeyCert = { ...body, userId: U, mkid: await messageKeyId(body.publicKey) };
            if (!(await verifyMkc1(cert, state.user.publicSignKey))) throw new V4ApiError(400, "certificat mkc1");
            if (state.messageKeys.some(k => k.mkid === cert.mkid)) throw new V4ApiError(409, "déjà publiée");
            for (const k of state.messageKeys) if (k.deviceId === body.deviceId && !k.revokedAt) k.revokedAt = Date.now();
            state.messageKeys.push(cert);
        },
    };
    return { api, state };
}

type TestTrust = OwnIdentityTrust & { pinned?: { publicKey: string; publicSignKey: string }; former: string[] };

export function trustStore(): TestTrust {
    const t: TestTrust = {
        former: [],
        async pin(identity, opts) {
            if (t.pinned && !opts?.replace && (t.pinned.publicKey !== identity.publicKey || t.pinned.publicSignKey !== identity.publicSignKey)) throw new IdentityMismatchError("pinned");
            if (t.pinned && t.pinned.publicSignKey !== identity.publicSignKey) t.former.push(t.pinned.publicSignKey);
            t.pinned = identity;
        },
        async pinnedSignKey() { return t.pinned?.publicSignKey; },
        async formerSignKeys() { return [...t.former]; },
    };
    return t;
}

/** Un « appareil » : son stockage, son coffre (PIN local, rapide en test), sa confiance. */
export function device(api: V4Api, pin = "4821") {
    const store = memory();
    const vault = new PinVault(store, 1000);
    const sealed = (api as V4Api & { __sealed?: () => Promise<SealedIdentity> }).__sealed;
    const dev: DeviceContext = {
        userId: U, store, vaultFor: () => vault, api, trust: trustStore(),
        fetchSealed: sealed ?? (async () => { throw new Error("pas d'identité"); }),
    };
    return { dev, vault, ctx: { pin }, opts: { name: "Appareil", platform: "web" as const, vaults: [vault as DeviceVault], ctx: { pin } } };
}

export const sealedOf = (s: ReturnType<typeof fakeServer>["state"]): SealedIdentity => ({ ...s.user! });
export const served = (s: ReturnType<typeof fakeServer>["state"]) => ({ publicKey: s.user!.publicKey, publicSignKey: s.user!.publicSignKey });
export const errName = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return (e as VaultError).code ?? (e as Error).name; } };

