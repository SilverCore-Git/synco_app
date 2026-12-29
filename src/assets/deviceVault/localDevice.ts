import {
    E2eeV4Error, createDeviceEnvelope, generateDeviceId, generateDeviceKeyPair, generateDeviceKeyPairPq, isPqDeviceKey, openDeviceEnvelope,
    openDeviceEnvelopePq, openDevicePrivateKey, openDevicePrivateKeyBytes, sealDevicePrivateKey, signDeviceCertificate,
} from '../utils/e2eeV4';
import { asIdentitySigner, type IdentitySigner } from '../utils/identitySigner';
import { canonicalDeviceKey } from '../utils/identitySig';
import type { SealedSeed } from '../utils/kemKeyCore';
import { VaultError, type DeviceVault, type KeyValueStore, type VaultContext, type VaultKind } from './types';

/**
 * Appareil local de l'E2EE v4 : enregistrement de l'appareil sur ce poste, déverrouillage de la clé de
 * compte (AK) à chaque ouverture. Rien ici n'est secret en clair : la clé privée de l'appareil est
 * scellée par DK, et DK n'existe que dans le coffre de la plateforme.
 */

export type DevicePlatform = 'web' | 'ios' | 'android' | 'desktop';

export interface LocalDeviceRecord {
    v: 1;
    userId: string;
    deviceId: string;
    vaultKind: VaultKind;
    /** Clé privée de l'appareil scellée par DK : PKCS#8 ECDH (v4) ou graine ML-KEM-1024 (v5, D15). */
    sealedPrivateKey: string;
    /** JWK EC P-256 (v4) ou AKP ML-KEM-1024 (v5). */
    publicKey: JsonWebKey;
    createdAt: number;
    /**
     * Clés publiques d'identité du compte (JWK canoniques), dérivées des clés privées ouvertes par une
     * AK authentifiée lors de l'inscription. À chaque déverrouillage, les clés ouvertes doivent y
     * correspondre : un serveur qui servirait une fausse enveloppe ET de fausses clés d'identité
     * (spec §7) est détecté. Absent des enregistrements antérieurs à P4.
     */
    identity?: IdentityPin;
    /** Compte v5 : clé de messages ML-DSA-44 de cet appareil (D17, D33). */
    messageKey?: LocalMessageKey;
    /** Compte v4 : clé ML-KEM que cet appareil gardera après la migration (D45). */
    prepared?: LocalPreparedKey;
}

/**
 * Paire ML-KEM-1024 préparée d'avance (D45). La graine est scellée par la même DK et sous le même but que la clé actuelle
 * de l'appareil : après la migration, elle prend sa place sans redemander le coffre (promotePreparedKey).
 */
export interface LocalPreparedKey {
    publicKey: JsonWebKey;
    sealedPrivateKey: string;
    /** Clé de signature d'identité qui a certifié la clé publiée ; absente ou différente de l'actuelle : à publier. */
    publishedBy?: string;
}

/**
 * Clé de messages de l'appareil (D33) : graine ML-DSA-44 scellée sous l'AK (but `msg-pq`, sujet
 * `<userId>|<deviceId>`, ouverte seulement dans le Worker de clé) et son certificat `mkc1`.
 * `published` : le certificat a été accepté par le serveur (sinon, nouvel essai au déverrouillage).
 */
export interface LocalMessageKey {
    mkid: string;
    sealed: SealedSeed;
    publicKey: string;
    issuedAt: number;
    certificate: string;
    published: boolean;
}

export interface IdentityPin {
    publicKey: string;
    publicSignKey: string;
}

const recordKey = (userId: string) => `e4-device:${userId}`;

async function newPreparedKey(dk: Uint8Array, deviceId: string): Promise<LocalPreparedKey> {
    const { publicKey, seed } = generateDeviceKeyPairPq();
    try {
        return { publicKey, sealedPrivateKey: await sealDevicePrivateKey(dk, deviceId, seed as BufferSource) };
    } finally {
        seed.fill(0);
    }
}

export const getLocalDevice = (store: KeyValueStore, userId: string) => store.get<LocalDeviceRecord>(recordKey(userId));

/** Corps de POST /api/e2ee/v4/init ou /devices (champ `device`). */
export interface DevicePayload {
    id: string;
    name: string;
    platform: DevicePlatform;
    /** JWK sérialisé (l'API le stocke tel quel). */
    publicKey: string;
    certificate: string;
    envelope: string;
}

export interface EnrollArgs {
    userId: string;
    name: string;
    platform: DevicePlatform;
    /** AK en clair, le temps de l'inscription (à effacer par l'appelant). */
    akBytes: Uint8Array;
    /**
     * Identité déverrouillée : elle certifie la clé publique de l'appareil. ECDSA (`CryptoKey`) pour une
     * identité v4 → appareil ECDH ; ML-DSA-87 du Worker pour une identité v5 → appareil ML-KEM (D15).
     */
    identitySignKey: CryptoKey | IdentitySigner;
    /**
     * Compte v5 : produit la clé de messages de l'appareil (D33) une fois son identifiant tiré, avant
     * l'écriture de l'enregistrement local.
     */
    messageKey?: (deviceId: string) => Promise<LocalMessageKey>;
    /** Coffres par ordre de préférence ; on passe au suivant quand un coffre est « unavailable ». */
    vaults: DeviceVault[];
    store: KeyValueStore;
    ctx?: VaultContext;
    /** Identité du compte à épingler dans l'enregistrement local (voir LocalDeviceRecord.identity). */
    identity?: IdentityPin;
}

/**
 * Enregistre cet appareil : paire ECDH, DK dans le meilleur coffre disponible, clé privée scellée,
 * certificat, enveloppe d'AK vers sa propre clé publique. L'enregistrement local n'est écrit qu'une
 * fois le coffre rempli ; en cas d'échec, rien ne subsiste.
 */
export async function enrollThisDevice(args: EnrollArgs): Promise<{ payload: DevicePayload; record: LocalDeviceRecord }> {
    const deviceId = generateDeviceId();
    const signer = asIdentitySigner(args.identitySignKey);
    // Clé privée de l'appareil : PKCS#8 ECDH (v4) ou graine ML-KEM-1024 (v5), effacée après scellé.
    const pair: { publicKey: JsonWebKey; secret: Uint8Array } = signer.generation === 'v5'
        ? (({ publicKey, seed }) => ({ publicKey, secret: seed }))(generateDeviceKeyPairPq())
        : await generateDeviceKeyPair().then(p => ({ publicKey: p.publicKey, secret: new Uint8Array(p.privateKeyPkcs8) }));

    let vault: DeviceVault | undefined;
    let dk: Uint8Array | undefined;
    let lastError: unknown;
    for (const candidate of args.vaults) {
        try {
            dk = await candidate.create(deviceId, args.ctx);
            vault = candidate;
            break;
        } catch (e) {
            lastError = e;
            // Seule l'indisponibilité de la plateforme autorise un repli ; une annulation, un PIN manquant… remontent.
            if (!(e instanceof VaultError) || e.code !== 'unavailable') throw e;
        }
    }
    if (!vault || !dk) { pair.secret.fill(0); throw lastError instanceof Error ? lastError : new VaultError('unavailable'); }

    try {
        const sealedPrivateKey = await sealDevicePrivateKey(dk, deviceId, pair.secret as BufferSource);
        pair.secret.fill(0);
        const certificate = await signDeviceCertificate(signer, args.userId, deviceId, args.platform, pair.publicKey);
        const envelope = await createDeviceEnvelope(pair.publicKey, args.akBytes, args.userId, deviceId);
        const prepared = signer.generation === 'v4' ? await newPreparedKey(dk, deviceId) : undefined;
        const messageKey = args.messageKey ? await args.messageKey(deviceId) : undefined;

        const record: LocalDeviceRecord = {
            v: 1, userId: args.userId, deviceId, vaultKind: vault.capabilities.kind, sealedPrivateKey, publicKey: pair.publicKey, createdAt: Date.now(),
            ...(args.identity ? { identity: args.identity } : {}),
            ...(messageKey ? { messageKey } : {}),
            ...(prepared ? { prepared } : {}),
        };
        await args.store.set(recordKey(args.userId), record);
        return {
            record,
            payload: { id: deviceId, name: args.name, platform: args.platform, publicKey: JSON.stringify(pair.publicKey), certificate, envelope },
        };
    } catch (e) {
        await vault.remove(deviceId).catch(() => {});
        throw e;
    } finally {
        pair.secret.fill(0);
        dk.fill(0);
    }
}

export interface UnlockArgs {
    userId: string;
    /** Coffre correspondant à `record.vaultKind` (le choix est fait à l'inscription, pas à chaque ouverture). */
    vaultFor: (kind: VaultKind) => DeviceVault | undefined;
    store: KeyValueStore;
    fetchEnvelope: (deviceId: string) => Promise<{ envelope: string; publicKey: string | JsonWebKey }>;
    ctx?: VaultContext;
}

/** Forme canonique d'une clé d'appareil (EC ou ML-KEM), pour comparer celle du serveur à la locale. */
const canonical = (jwk: JsonWebKey) => {
    const c = canonicalDeviceKey(jwk);
    if (!c) throw new E2eeV4Error('Invalid device public key');
    return c.canonical;
};

/**
 * Déverrouille AK sur cet appareil : coffre → DK → clé privée de l'appareil → enveloppe servie par le
 * serveur. La clé publique renvoyée par le serveur doit être celle enregistrée localement, sinon le
 * serveur a tenté de substituer une enveloppe.
 *
 * Appareil v4 : prépare sa clé ML-KEM s'il n'en a pas (D45). Si le compte a été migré depuis un autre appareil,
 * l'enveloppe servie vise cette clé préparée : `promoted` est vrai et `record` la porte déjà, mais rien n'est écrit
 * (l'appelant vérifie d'abord l'identité ouverte, puis appelle promotePreparedKey).
 */
export async function unlockAccountKey(args: UnlockArgs): Promise<{ akBytes: Uint8Array; deviceId: string; record: LocalDeviceRecord; promoted: boolean }> {
    let record = await getLocalDevice(args.store, args.userId);
    if (!record) throw new VaultError('missing', 'Cet appareil n\'est pas enregistré.');
    const vault = args.vaultFor(record.vaultKind);
    if (!vault) throw new VaultError('unavailable', 'Le coffre de cet appareil n\'est plus disponible.');

    const dk = await vault.load(record.deviceId, args.ctx);
    const pq = isPqDeviceKey(record.publicKey);
    // v4 : CryptoKey ECDH non extractable. v5 : graine ML-KEM ouverte le temps de l'enveloppe (D35).
    let privateKey: CryptoKey | undefined;
    let seed: Uint8Array | undefined;
    let preparedSeed: Uint8Array | undefined;
    try {
        if (!pq && !record.prepared) {
            record = { ...record, prepared: await newPreparedKey(dk, record.deviceId) };
            await args.store.set(recordKey(args.userId), record);
        }
        if (!pq) preparedSeed = await openDevicePrivateKeyBytes(dk, record.deviceId, record.prepared!.sealedPrivateKey);
        if (pq) seed = await openDevicePrivateKeyBytes(dk, record.deviceId, record.sealedPrivateKey);
        else privateKey = await openDevicePrivateKey(dk, record.deviceId, record.sealedPrivateKey);
    } finally {
        dk.fill(0);
    }

    try {
        const remote = await args.fetchEnvelope(record.deviceId);
        const remotePublic = typeof remote.publicKey === 'string' ? JSON.parse(remote.publicKey) as JsonWebKey : remote.publicKey;
        if (preparedSeed && canonical(remotePublic) === canonical(record.prepared!.publicKey)) {
            const akBytes = await openDeviceEnvelopePq(preparedSeed, remote.envelope, args.userId, record.deviceId);
            return { akBytes, deviceId: record.deviceId, record: withPreparedKey(record), promoted: true };
        }
        if (canonical(remotePublic) !== canonical(record.publicKey)) {
            throw new E2eeV4Error('Server device key does not match this device');
        }
        const akBytes = seed
            ? await openDeviceEnvelopePq(seed, remote.envelope, args.userId, record.deviceId)
            : await openDeviceEnvelope(privateKey!, record.publicKey, remote.envelope, args.userId, record.deviceId);
        return { akBytes, deviceId: record.deviceId, record, promoted: false };
    } finally {
        seed?.fill(0);
        preparedSeed?.fill(0);
    }
}

/** Enregistrement après migration : la clé préparée devient celle de l'appareil. */
function withPreparedKey({ prepared, messageKey: _old, ...record }: LocalDeviceRecord): LocalDeviceRecord {
    return { ...record, publicKey: prepared!.publicKey, sealedPrivateKey: prepared!.sealedPrivateKey };
}

/** Met en service la clé préparée de cet appareil (compte passé en v5, identité déjà vérifiée). */
export async function promotePreparedKey(store: KeyValueStore, userId: string): Promise<void> {
    const record = await getLocalDevice(store, userId);
    if (record?.prepared) await store.set(recordKey(userId), withPreparedKey(record));
}

/** Note quelle identité a certifié la clé préparée acceptée par le serveur. */
export async function setPreparedPublished(store: KeyValueStore, userId: string, publicSignKey: string): Promise<void> {
    const record = await getLocalDevice(store, userId);
    if (record?.prepared) await store.set(recordKey(userId), { ...record, prepared: { ...record.prepared, publishedBy: publicSignKey } });
}

export interface SwitchVaultArgs {
    userId: string;
    store: KeyValueStore;
    from: DeviceVault;
    to: DeviceVault;
    fromCtx?: VaultContext;
    toCtx?: VaultContext;
}

/**
 * Change le coffre de cet appareil (ex. PIN local → passkey) sans changer d'appareil : la clé privée
 * de l'appareil est rescellée sous une nouvelle DK. Rien ne change côté serveur. L'ancien coffre
 * n'est vidé qu'une fois le nouvel enregistrement écrit.
 */
export async function switchVault(args: SwitchVaultArgs): Promise<LocalDeviceRecord> {
    const record = await getLocalDevice(args.store, args.userId);
    if (!record) throw new VaultError('missing', 'Cet appareil n\'est pas enregistré.');
    if (record.vaultKind !== args.from.capabilities.kind) throw new VaultError('unavailable', 'Coffre actuel inattendu.');
    if (args.from.capabilities.kind === args.to.capabilities.kind) return record;

    const oldDk = await args.from.load(record.deviceId, args.fromCtx);
    let pkcs8: Uint8Array;
    let preparedSeed: Uint8Array | undefined;
    try {
        if (record.prepared) preparedSeed = await openDevicePrivateKeyBytes(oldDk, record.deviceId, record.prepared.sealedPrivateKey);
        pkcs8 = await openDevicePrivateKeyBytes(oldDk, record.deviceId, record.sealedPrivateKey);
    } finally {
        oldDk.fill(0);
    }

    try {
        const newDk = await args.to.create(record.deviceId, args.toCtx);
        try {
            const next: LocalDeviceRecord = {
                ...record,
                vaultKind: args.to.capabilities.kind,
                sealedPrivateKey: await sealDevicePrivateKey(newDk, record.deviceId, pkcs8 as BufferSource),
                ...(preparedSeed ? { prepared: { ...record.prepared!, sealedPrivateKey: await sealDevicePrivateKey(newDk, record.deviceId, preparedSeed as BufferSource) } } : {}),
            };
            await args.store.set(recordKey(args.userId), next);
            await args.from.remove(record.deviceId).catch(() => {});
            return next;
        } catch (e) {
            await args.to.remove(record.deviceId).catch(() => {});
            throw e;
        } finally {
            newDk.fill(0);
        }
    } finally {
        pkcs8.fill(0);
        preparedSeed?.fill(0);
    }
}

/** Met à jour l'identité épinglée de cet appareil (après une rotation d'identité vérifiée). */
export async function setLocalIdentity(store: KeyValueStore, userId: string, identity: IdentityPin): Promise<void> {
    const record = await getLocalDevice(store, userId);
    if (!record) return;
    await store.set(recordKey(userId), { ...record, identity });
}

/** Remplace la clé de messages de cet appareil (nouvelle clé, rescellée sous une nouvelle AK, ou publiée). */
export async function setLocalMessageKey(store: KeyValueStore, userId: string, messageKey: LocalMessageKey): Promise<void> {
    const record = await getLocalDevice(store, userId);
    if (!record) return;
    await store.set(recordKey(userId), { ...record, messageKey });
}

/** Oublie cet appareil localement (déconnexion, appareil retiré à distance). */
export async function forgetThisDevice(userId: string, store: KeyValueStore, vaultFor: UnlockArgs['vaultFor']): Promise<void> {
    const record = await getLocalDevice(store, userId);
    if (!record) return;
    await vaultFor(record.vaultKind)?.remove(record.deviceId).catch(() => {});
    await store.del(recordKey(userId));
}
