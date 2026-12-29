/**
 * Noyau cryptographique de l'E2EE v4 (multi-appareil) — cf. doc/securite/13-e2ee-v4-multi-appareil.md.
 *
 * Module pur : aucune dépendance Vue, réseau ni stockage. Il fournit :
 * - la clé de compte AK (256 bits) qui enveloppe les clés privées d'identité ;
 * - l'enveloppe d'AK par appareil : chiffrement asymétrique (ECDH + AES-GCM) vers la clé publique de
 *   l'appareil, pour qu'un appareil puisse envelopper une nouvelle AK pour les autres (rotation) ;
 *   la clé privée de l'appareil est scellée localement par DK (coffre matériel de l'appareil) ;
 * - la clé de récupération RK (saisie par l'utilisateur) et son enveloppe ;
 * - la liaison d'un nouvel appareil (ECDH éphémère + code de vérification).
 *
 * Aucune de ces valeurs n'est jamais connue du serveur. Chaque enveloppe porte une AAD qui la lie à
 * son usage, à l'utilisateur et, pour un appareil, à son identifiant : le serveur ne peut ni
 * l'attribuer à un autre compte ni l'échanger contre l'enveloppe d'un autre usage.
 *
 * Les octets d'AK ne sont manipulés en clair que le temps d'une opération (création, liaison,
 * enveloppe) ; la clé utilisée au quotidien est un CryptoKey non extractable (importAccountKey).
 */

const enc = new TextEncoder();

export const E2EE_V4_VERSION = 'v4';
export const KEY_LENGTH = 32;

const toB64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromB64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const randomBytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

export class E2eeV4Error extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'E2eeV4Error';
    }
}

// ---------------------------------------------------------------------------
// Enveloppe AES-GCM générique : "iv ‖ ciphertext", AAD = étiquette + contexte
// ---------------------------------------------------------------------------

async function aesKey(raw: Uint8Array, usages: KeyUsage[]): Promise<CryptoKey> {
    if (raw.length !== KEY_LENGTH) throw new E2eeV4Error('Invalid key length');
    return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, false, usages);
}

async function seal(key: CryptoKey, aad: string, plain: BufferSource): Promise<Uint8Array> {
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: enc.encode(aad) }, key, plain));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv, 0);
    out.set(ct, 12);
    return out;
}

async function open(key: CryptoKey, aad: string, blob: Uint8Array): Promise<ArrayBuffer> {
    if (blob.length < 12 + 16) throw new E2eeV4Error('Envelope too short');
    try {
        return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(0, 12), additionalData: enc.encode(aad) }, key, blob.slice(12));
    } catch {
        throw new E2eeV4Error('Envelope cannot be opened');
    }
}

// ---------------------------------------------------------------------------
// Clé de compte (AK) et enveloppe des clés privées d'identité
// ---------------------------------------------------------------------------

/** 32 octets aléatoires. À ne garder en clair que le temps de l'enveloppe ou de la liaison. */
export const generateAccountKeyBytes = (): Uint8Array => randomBytes(KEY_LENGTH);

/** Clé AES-GCM non extractable pour le quotidien : envelopper / ouvrir les clés d'identité. */
export const importAccountKey = (akBytes: Uint8Array): Promise<CryptoKey> => aesKey(akBytes, ['encrypt', 'decrypt']);

export type IdentityPurpose = 'rsa' | 'sign';

const identityAad = (purpose: IdentityPurpose, userId: string) => `synco-e4-identity|${purpose}|${userId}`;

/**
 * Enveloppe une clé privée d'identité (PKCS#8 : exactement les mêmes octets que sous le PIN en v3,
 * ce qui rend la migration sans perte). Résultat au format des colonnes existantes (ciphertext, iv).
 */
export async function sealIdentityKey(ak: CryptoKey, purpose: IdentityPurpose, userId: string, pkcs8: BufferSource) {
    const blob = await seal(ak, identityAad(purpose, userId), pkcs8);
    return { ciphertext: toB64(blob.slice(12)), iv: toB64(blob.slice(0, 12)) };
}

export async function openIdentityKey(
    ak: CryptoKey,
    purpose: IdentityPurpose,
    userId: string,
    sealed: { ciphertext: string; iv: string }
): Promise<ArrayBuffer> {
    const iv = fromB64(sealed.iv);
    const ct = fromB64(sealed.ciphertext);
    const blob = new Uint8Array(iv.length + ct.length);
    blob.set(iv, 0);
    blob.set(ct, iv.length);
    return open(ak, identityAad(purpose, userId), blob);
}

// ---------------------------------------------------------------------------
// Appareil : paire ECDH + clé locale DK
// ---------------------------------------------------------------------------
//
// - DK (256 bits) vit dans le coffre matériel de l'appareil (Keychain, Keystore, passkey PRF…).
//   Elle ne scelle que la clé privée ECDH de l'appareil, stockée localement.
// - La clé publique de l'appareil est enregistrée sur le serveur. Toute enveloppe d'AK destinée à
//   cet appareil est chiffrée vers elle : n'importe quel appareil connecté peut donc en produire une
//   (liaison, rotation d'AK) sans connaître DK.

export const generateDeviceKeyBytes = (): Uint8Array => randomBytes(KEY_LENGTH);
export const generateDeviceId = (): string => crypto.randomUUID();

export interface DeviceKeyPair {
    publicKey: JsonWebKey;
    /** PKCS#8 de la clé privée ECDH, à sceller avec sealDevicePrivateKey avant tout stockage. */
    privateKeyPkcs8: ArrayBuffer;
}

export async function generateDeviceKeyPair(): Promise<DeviceKeyPair> {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    return {
        publicKey: canonicalJwk(await crypto.subtle.exportKey('jwk', pair.publicKey)),
        privateKeyPkcs8: await crypto.subtle.exportKey('pkcs8', pair.privateKey),
    };
}

const devicePrivateAad = (deviceId: string) => `synco-e4-device-private|${deviceId}`;

/** Scelle la clé privée de l'appareil sous DK pour un stockage local. */
export async function sealDevicePrivateKey(dk: Uint8Array, deviceId: string, pkcs8: BufferSource): Promise<string> {
    return toB64(await seal(await aesKey(dk, ['encrypt']), devicePrivateAad(deviceId), pkcs8));
}

/** Clé privée ECDH non extractable de l'appareil, prête à ouvrir ses enveloppes. */
export async function openDevicePrivateKey(dk: Uint8Array, deviceId: string, sealed: string): Promise<CryptoKey> {
    const pkcs8 = await openDevicePrivateKeyBytes(dk, deviceId, sealed);
    try {
        return await crypto.subtle.importKey('pkcs8', pkcs8 as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    } finally {
        pkcs8.fill(0);
    }
}

/** PKCS#8 de la clé privée de l'appareil, pour la resceller sous une autre DK (changement de coffre). À effacer après usage. */
export async function openDevicePrivateKeyBytes(dk: Uint8Array, deviceId: string, sealed: string): Promise<Uint8Array> {
    return new Uint8Array(await open(await aesKey(dk, ['decrypt']), devicePrivateAad(deviceId), fromB64(sealed)));
}

const deviceEnvelopeAad = (userId: string, deviceId: string) => `synco-e4-device-envelope|${userId}|${deviceId}`;

async function deviceEnvelopeKey(privateKey: CryptoKey, peerPublic: JsonWebKey, ephemeralPublic: JsonWebKey, userId: string, deviceId: string, devicePublic: JsonWebKey) {
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importPeer(peerPublic) }, privateKey, 256);
    const ikm = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits']);
    const info = enc.encode(`synco-e4-device-envelope|${userId}|${deviceId}|${JSON.stringify(canonicalJwk(devicePublic))}|${JSON.stringify(canonicalJwk(ephemeralPublic))}`);
    const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('synco-e4-device-v1'), info }, ikm, 256);
    return aesKey(new Uint8Array(bits), ['encrypt', 'decrypt']);
}

/** Enveloppe AK vers la clé publique d'un appareil : "<clé publique éphémère JSON>.<blob b64>". */
export async function createDeviceEnvelope(devicePublicKey: JsonWebKey, akBytes: Uint8Array, userId: string, deviceId: string): Promise<string> {
    if (akBytes.length !== KEY_LENGTH) throw new E2eeV4Error('Invalid account key length');
    const eph = await ecdhKeyPair();
    const ephPublic = canonicalJwk(await crypto.subtle.exportKey('jwk', eph.publicKey));
    const key = await deviceEnvelopeKey(eph.privateKey, devicePublicKey, ephPublic, userId, deviceId, devicePublicKey);
    const blob = await seal(key, deviceEnvelopeAad(userId, deviceId), akBytes as BufferSource);
    return `${toB64(enc.encode(JSON.stringify(ephPublic)))}.${toB64(blob)}`;
}

/** Ouvre l'enveloppe d'un appareil avec sa clé privée. Renvoie les octets d'AK (à effacer après usage). */
export async function openDeviceEnvelope(
    devicePrivateKey: CryptoKey,
    devicePublicKey: JsonWebKey,
    envelope: string,
    userId: string,
    deviceId: string
): Promise<Uint8Array> {
    const [ephB64, blobB64, extra] = envelope.split('.');
    if (!ephB64 || !blobB64 || extra !== undefined) throw new E2eeV4Error('Invalid device envelope');
    let ephPublic: JsonWebKey;
    try { ephPublic = JSON.parse(new TextDecoder().decode(fromB64(ephB64))); } catch { throw new E2eeV4Error('Invalid device envelope'); }
    const key = await deviceEnvelopeKey(devicePrivateKey, ephPublic, ephPublic, userId, deviceId, devicePublicKey);
    const ak = new Uint8Array(await open(key, deviceEnvelopeAad(userId, deviceId), fromB64(blobB64)));
    if (ak.length !== KEY_LENGTH) throw new E2eeV4Error('Invalid account key length');
    return ak;
}

// ---------------------------------------------------------------------------
// Clé de récupération (RK) : 256 bits, saisie par l'utilisateur
// ---------------------------------------------------------------------------

// Alphabet Crockford (sans I, L, O, U) : lisible à la main, tolérant aux confusions courantes.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function base32Encode(bytes: Uint8Array): string {
    let bits = 0;
    let value = 0;
    let out = '';
    for (const b of bytes) {
        value = (value << 8) | b;
        bits += 8;
        while (bits >= 5) {
            out += B32[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
}

function base32Decode(text: string): Uint8Array {
    let bits = 0;
    let value = 0;
    const out: number[] = [];
    for (const ch of text) {
        const idx = B32.indexOf(ch);
        if (idx < 0) throw new E2eeV4Error('Invalid recovery key character');
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Uint8Array.from(out);
}

const CHECKSUM_CHARS = 4;

async function checksum(bytes: Uint8Array): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
    return base32Encode(digest.slice(0, 3)).slice(0, CHECKSUM_CHARS);
}

export const generateRecoveryKeyBytes = (): Uint8Array => randomBytes(KEY_LENGTH);

/** « XXXX-XXXX-… » : 52 caractères + 4 de contrôle, par groupes de 4. */
export async function formatRecoveryKey(bytes: Uint8Array): Promise<string> {
    if (bytes.length !== KEY_LENGTH) throw new E2eeV4Error('Invalid recovery key length');
    const text = base32Encode(bytes).slice(0, 52) + await checksum(bytes);
    return text.match(/.{1,4}/g)!.join('-');
}

/**
 * Lit une clé saisie à la main : insensible à la casse, aux espaces et aux tirets, et corrige les
 * confusions O→0, I/L→1. Vérifie la somme de contrôle (faute de frappe détectée avant tout essai).
 */
export async function parseRecoveryKey(input: string): Promise<Uint8Array> {
    const text = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (text.length !== 52 + CHECKSUM_CHARS) throw new E2eeV4Error('Invalid recovery key length');
    const bytes = base32Decode(text.slice(0, 52)).slice(0, KEY_LENGTH);
    if (bytes.length !== KEY_LENGTH || await checksum(bytes) !== text.slice(52)) throw new E2eeV4Error('Invalid recovery key checksum');
    return bytes;
}

async function recoveryWrapKey(rk: Uint8Array, userId: string): Promise<CryptoKey> {
    const ikm = await crypto.subtle.importKey('raw', rk as BufferSource, 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: enc.encode(`synco-e4-recovery|${userId}`), info: enc.encode('synco-e4-recovery-key') },
        ikm,
        256
    );
    return aesKey(new Uint8Array(bits), ['encrypt', 'decrypt']);
}

const recoveryAad = (userId: string) => `synco-e4-recovery-envelope|${userId}`;

export async function createRecoveryEnvelope(rk: Uint8Array, akBytes: Uint8Array, userId: string): Promise<string> {
    return toB64(await seal(await recoveryWrapKey(rk, userId), recoveryAad(userId), akBytes as BufferSource));
}

export async function openRecoveryEnvelope(rk: Uint8Array, envelope: string, userId: string): Promise<Uint8Array> {
    const ak = new Uint8Array(await open(await recoveryWrapKey(rk, userId), recoveryAad(userId), fromB64(envelope)));
    if (ak.length !== KEY_LENGTH) throw new E2eeV4Error('Invalid account key length');
    return ak;
}

// ---------------------------------------------------------------------------
// Liaison d'un nouvel appareil : ECDH P-256 éphémère
// ---------------------------------------------------------------------------
//
// Nouvel appareil : createLinkRequest() → publicKey (QR code) + requestId.
// Appareil connecté : answerLinkRequest() → clé publique éphémère + enveloppe d'AK, déposées sur le serveur.
// Nouvel appareil : completeLink() → AK. Les deux côtés affichent le même code de vérification.
//
// Authenticité de la liaison : un SECRET DE LIAISON de 128 bits, tiré par le nouvel appareil et
// transmis HORS du serveur (QR code, ou code recopié à la main). Il entre dans la dérivation de la
// clé d'enveloppe. Conséquences :
// - un serveur actif qui connaît les deux clés publiques ne peut pas fabriquer une enveloppe que le
//   nouvel appareil accepterait (il lui manque le secret) : pas d'injection d'une fausse AK ;
// - s'il substitue la clé du nouvel appareil, il ne peut pas dériver la clé d'enveloppe non plus :
//   il n'obtient pas AK.
// Le secret doit être fort (128 bits) : un secret court se testerait hors ligne contre l'enveloppe.
// Le code à 6 chiffres (`sas`) n'est PAS une défense (20 bits se forcent en quelques secondes) : il
// confirme seulement l'intention de l'utilisateur.

export const LINK_SECRET_BYTES = 16;

export const generateLinkSecret = (): Uint8Array => randomBytes(LINK_SECRET_BYTES);

const LINK_SECRET_CHARS = 26;

/** « XXXX-XXXX-… » (26 caractères + 2 de contrôle) à afficher / recopier ; le QR code peut transporter les mêmes octets. */
export async function formatLinkSecret(secret: Uint8Array): Promise<string> {
    if (secret.length !== LINK_SECRET_BYTES) throw new E2eeV4Error('Invalid link secret length');
    const body = base32Encode(secret).slice(0, LINK_SECRET_CHARS);
    return (body + (await checksum(secret)).slice(0, 2)).match(/.{1,4}/g)!.join('-');
}

/** Lit un secret saisi à la main (casse, espaces, tirets et O/0, I/L/1 tolérés) ; la somme de contrôle détecte les fautes de frappe. */
export async function parseLinkSecret(input: string): Promise<Uint8Array> {
    const text = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (text.length !== LINK_SECRET_CHARS + 2) throw new E2eeV4Error('Invalid link secret length');
    const bytes = base32Decode(text.slice(0, LINK_SECRET_CHARS)).slice(0, LINK_SECRET_BYTES);
    if (bytes.length !== LINK_SECRET_BYTES || (await checksum(bytes)).slice(0, 2) !== text.slice(LINK_SECRET_CHARS)) {
        throw new E2eeV4Error('Invalid link secret checksum');
    }
    return bytes;
}

type EcJwk = { kty: 'EC'; crv: 'P-256'; x: string; y: string };

const canonicalJwk = (jwk: JsonWebKey): EcJwk => {
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string') {
        throw new E2eeV4Error('Invalid link public key');
    }
    return { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
};

const ecdhKeyPair = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);

async function importPeer(jwk: JsonWebKey): Promise<CryptoKey> {
    return crypto.subtle.importKey('jwk', canonicalJwk(jwk), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
}

export interface LinkRequest {
    requestId: string;
    publicKey: JsonWebKey;
    privateKey: CryptoKey;
    /** À montrer à l'utilisateur (QR / code), jamais à envoyer au serveur. */
    linkSecret: Uint8Array;
}

/** Côté nouvel appareil. `privateKey` reste en mémoire jusqu'à completeLink(). */
export async function createLinkRequest(): Promise<LinkRequest> {
    const pair = await ecdhKeyPair();
    return {
        requestId: crypto.randomUUID(),
        publicKey: canonicalJwk(await crypto.subtle.exportKey('jwk', pair.publicKey)),
        privateKey: pair.privateKey,
        linkSecret: generateLinkSecret(),
    };
}

async function deriveLinkSecrets(
    privateKey: CryptoKey,
    peerPublicKey: JsonWebKey,
    ctx: { userId: string; requestId: string; newDevicePublicKey: JsonWebKey; responderPublicKey: JsonWebKey; linkSecret: Uint8Array }
) {
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importPeer(peerPublicKey) }, privateKey, 256);
    const ikm = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits']);
    // Le transcript (les deux clés publiques) est lié à la dérivation : toute substitution change la clé ET le code.
    const info = enc.encode(`synco-e4-link|${ctx.userId}|${ctx.requestId}|${JSON.stringify(canonicalJwk(ctx.newDevicePublicKey))}|${JSON.stringify(canonicalJwk(ctx.responderPublicKey))}`);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array([...enc.encode('synco-e4-link-v2|'), ...ctx.linkSecret]), info }, ikm, 256 + 32));
    const sasNumber = new DataView(bits.buffer, 32, 4).getUint32(0) % 1_000_000;
    const sas = String(sasNumber).padStart(6, '0');
    return { wrapKey: await aesKey(bits.slice(0, 32), ['encrypt', 'decrypt']), sas: `${sas.slice(0, 3)} ${sas.slice(3)}` };
}

const linkAad = (userId: string, requestId: string) => `synco-e4-link-envelope|${userId}|${requestId}`;

export interface LinkAnswer {
    responderPublicKey: JsonWebKey;
    envelope: string;
    /** Code à comparer avec celui du nouvel appareil. */
    sas: string;
}

/** Côté appareil connecté : `newDevicePublicKey` vient du QR code (ou du serveur si saisie manuelle). */
export async function answerLinkRequest(
    newDevicePublicKey: JsonWebKey,
    akBytes: Uint8Array,
    userId: string,
    requestId: string,
    linkSecret: Uint8Array
): Promise<LinkAnswer> {
    if (akBytes.length !== KEY_LENGTH) throw new E2eeV4Error('Invalid account key length');
    if (linkSecret.length !== LINK_SECRET_BYTES) throw new E2eeV4Error('Invalid link secret length');
    const pair = await ecdhKeyPair();
    const responderPublicKey = canonicalJwk(await crypto.subtle.exportKey('jwk', pair.publicKey));
    const { wrapKey, sas } = await deriveLinkSecrets(pair.privateKey, newDevicePublicKey, { userId, requestId, newDevicePublicKey, responderPublicKey, linkSecret });
    const envelope = toB64(await seal(wrapKey, linkAad(userId, requestId), akBytes as BufferSource));
    return { responderPublicKey, envelope, sas };
}

/** Côté nouvel appareil : ouvre l'enveloppe et renvoie AK avec le code de vérification. */
export async function completeLink(
    request: LinkRequest,
    answer: { responderPublicKey: JsonWebKey; envelope: string },
    userId: string
): Promise<{ akBytes: Uint8Array; sas: string }> {
    const { wrapKey, sas } = await deriveLinkSecrets(request.privateKey, answer.responderPublicKey, {
        userId,
        requestId: request.requestId,
        newDevicePublicKey: request.publicKey,
        responderPublicKey: answer.responderPublicKey,
        linkSecret: request.linkSecret,
    });
    const akBytes = new Uint8Array(await open(wrapKey, linkAad(userId, request.requestId), fromB64(answer.envelope)));
    if (akBytes.length !== KEY_LENGTH) throw new E2eeV4Error('Invalid account key length');
    return { akBytes, sas };
}

// ---------------------------------------------------------------------------
// Certificat d'appareil : signé par la clé de signature d'identité du compte
// ---------------------------------------------------------------------------
//
// Un appareil qui enveloppe AK pour les autres (rotation) ne doit jamais se fier à une clé publique
// fournie telle quelle par le serveur : le serveur pourrait y glisser la sienne et obtenir la
// nouvelle AK, donc toute l'identité. Chaque appareil est donc certifié par la clé de signature
// d'identité (ECDSA), que seuls les appareils déjà liés peuvent utiliser. Le nom n'est pas signé :
// il reste modifiable.

const deviceCertBytes = (userId: string, deviceId: string, platform: string, devicePublicKey: JsonWebKey) =>
    enc.encode(`synco-e4-device-cert|${userId}|${deviceId}|${platform}|${JSON.stringify(canonicalJwk(devicePublicKey))}`);

export async function signDeviceCertificate(
    identitySignKey: CryptoKey,
    userId: string,
    deviceId: string,
    platform: string,
    devicePublicKey: JsonWebKey
): Promise<string> {
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, identitySignKey, deviceCertBytes(userId, deviceId, platform, devicePublicKey) as BufferSource);
    return toB64(new Uint8Array(sig));
}

/** `identitySignPublicKey` : clé de signature d'identité épinglée (keyTrust), pas une valeur du serveur. */
export async function verifyDeviceCertificate(
    identitySignPublicKey: JsonWebKey,
    certificate: string,
    userId: string,
    deviceId: string,
    platform: string,
    devicePublicKey: JsonWebKey
): Promise<boolean> {
    try {
        const key = await crypto.subtle.importKey('jwk', identitySignPublicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        return await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' },
            key,
            fromB64(certificate) as BufferSource,
            deviceCertBytes(userId, deviceId, platform, devicePublicKey) as BufferSource
        );
    } catch {
        return false;
    }
}

// ---------------------------------------------------------------------------
// Rotation d'identité : transitions signées et archive des anciennes clés
// ---------------------------------------------------------------------------
//
// Une rotation d'identité remplace les paires RSA / ECDSA. Pour que les autres membres acceptent les
// nouvelles clés sans alerte (et sans faire confiance au serveur), chaque changement est signé par
// la clé de signature PRÉCÉDENTE ; ils suivent la chaîne depuis la clé qu'ils ont épinglée. Les
// anciennes clés privées RSA restent lisibles par les appareils du compte, dans une archive scellée
// par AK : l'historique chiffré pour l'ancienne clé publique reste déchiffrable.

const rsaCanonical = (jwk: JsonWebKey) => {
    if (jwk.kty !== 'RSA' || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') throw new E2eeV4Error('Invalid RSA public key');
    return JSON.stringify({ e: jwk.e, kty: 'RSA', n: jwk.n });
};
const ecCanonical = (jwk: JsonWebKey) => {
    const k = canonicalJwk(jwk);
    return JSON.stringify({ crv: 'P-256', kty: 'EC', x: k.x, y: k.y });
};
const parseJwk = (j: string | JsonWebKey): JsonWebKey => (typeof j === 'string' ? JSON.parse(j) : j);

const identityTransitionBytes = (userId: string, seq: number, oldSign: string, newPub: string, newSign: string) =>
    enc.encode(`synco-e4-identity-transition|${userId}|${seq}|${oldSign}|${newPub}|${newSign}`);

export interface IdentityTransition {
    seq: number;
    oldPublicSignKey: string;
    newPublicKey: string;
    newPublicSignKey: string;
    signature: string;
    /** Empreintes des anciennes clés de signature reconnues par `newPublicSignKey`, et sa signature (contre-signature). */
    predecessors?: string[] | null;
    predecessorsSignature?: string | null;
}

/** Signe le passage à une nouvelle identité avec la clé de signature ACTUELLE. */
export async function signIdentityTransition(
    oldSignPrivateKey: CryptoKey,
    userId: string,
    seq: number,
    oldPublicSignKey: string | JsonWebKey,
    newPublicKey: string | JsonWebKey,
    newPublicSignKey: string | JsonWebKey,
): Promise<IdentityTransition> {
    const oldSign = ecCanonical(parseJwk(oldPublicSignKey));
    const newPub = rsaCanonical(parseJwk(newPublicKey));
    const newSign = ecCanonical(parseJwk(newPublicSignKey));
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, oldSignPrivateKey, identityTransitionBytes(userId, seq, oldSign, newPub, newSign) as BufferSource);
    return { seq, oldPublicSignKey: oldSign, newPublicKey: newPub, newPublicSignKey: newSign, signature: toB64(new Uint8Array(sig)) };
}

/** Un maillon est valide s'il est signé par la clé de signature qu'il remplace. */
async function transitionSignedByOld(userId: string, t: IdentityTransition): Promise<{ oldSign: string; newPub: string; newSign: string } | null> {
    let oldSign: string, newPub: string, newSign: string;
    try {
        oldSign = ecCanonical(parseJwk(t.oldPublicSignKey));
        newPub = rsaCanonical(parseJwk(t.newPublicKey));
        newSign = ecCanonical(parseJwk(t.newPublicSignKey));
    } catch {
        return null;
    }
    try {
        const key = await crypto.subtle.importKey('jwk', JSON.parse(oldSign), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64(t.signature) as BufferSource, identityTransitionBytes(userId, t.seq, oldSign, newPub, newSign) as BufferSource);
        return ok ? { oldSign, newPub, newSign } : null;
    } catch {
        return null;
    }
}

/**
 * Suit la chaîne de transitions depuis une clé de signature épinglée (jamais depuis une valeur du
 * serveur) et renvoie chaque identité traversée, dans l'ordre. Liste vide si aucune transition
 * valide ne part de la clé épinglée. Chaque maillon doit être signé par la clé du maillon précédent.
 */
export async function identityChainPath(
    userId: string,
    pinnedPublicSignKey: string | JsonWebKey,
    chain: IdentityTransition[],
): Promise<Array<{ publicKey: string; publicSignKey: string }>> {
    let current = ecCanonical(parseJwk(pinnedPublicSignKey));
    const path: Array<{ publicKey: string; publicSignKey: string }> = [];
    for (const t of [...chain].sort((a, b) => a.seq - b.seq)) {
        const link = await transitionSignedByOld(userId, t);
        if (!link || link.oldSign !== current) continue;
        current = link.newSign;
        path.push({ publicKey: link.newPub, publicSignKey: link.newSign });
    }
    return path;
}

/** Identité au bout de la partie valide de la chaîne (cf. identityChainPath), ou `null`. */
export async function followIdentityChain(
    userId: string,
    pinnedPublicSignKey: string | JsonWebKey,
    chain: IdentityTransition[],
): Promise<{ publicKey: string; publicSignKey: string } | null> {
    return (await identityChainPath(userId, pinnedPublicSignKey, chain)).slice(-1)[0] ?? null;
}

/**
 * Remonte la chaîne À REBOURS depuis une clé de signature : les clés qu'elle a remplacées, de la plus
 * récente à la plus ancienne. ATTENTION, ce n'est pas une preuve : un maillon n'est signé que par
 * l'ANCIENNE clé, donc n'importe qui peut fabriquer une « clé précédente » qui désigne la clé actuelle.
 * À n'utiliser que pour relire un ancien contenu au niveau de confiance « sans signature », jamais pour le
 * déclarer vérifié : la preuve est provenPredecessorKeys.
 */
export async function predecessorSignKeys(
    userId: string,
    currentPublicSignKey: string | JsonWebKey,
    chain: IdentityTransition[],
): Promise<string[]> {
    let current = ecCanonical(parseJwk(currentPublicSignKey));
    let below = Infinity; // rangs strictement décroissants : une seule chaîne linéaire, pas de boucle
    const out: string[] = [];
    const links = (await Promise.all(chain.map(async t => ({ seq: t.seq, link: await transitionSignedByOld(userId, t) }))))
        .filter((l): l is { seq: number; link: NonNullable<Awaited<ReturnType<typeof transitionSignedByOld>>> } => l.link !== null && Number.isSafeInteger(l.seq));
    for (;;) {
        const prev = links
            .filter(l => l.seq < below && l.link.newSign === current)
            .sort((a, b) => b.seq - a.seq)[0];
        if (!prev) return out;
        below = prev.seq;
        current = prev.link.oldSign;
        out.push(current);
    }
}

// Contre-signature : la clé ACTUELLE reconnaît les anciennes clés du compte. Sans elle, une « ancienne clé » servie par
// l'API ne prouve rien (cf. predecessorSignKeys). Mêmes octets que synco_api (e2eeV4Service.ts).

const MAX_PREDECESSORS = 64;

const identityPredecessorsBytes = (userId: string, signKey: string, fingerprints: string[]) =>
    enc.encode(`synco-e4-identity-predecessors|${userId}|${signKey}|${fingerprints.join(',')}`);

/** SHA-256 (hex minuscule) du JWK canonique d'une clé de signature. */
export async function signKeyFingerprint(publicSignKey: string | JsonWebKey): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', enc.encode(ecCanonical(parseJwk(publicSignKey))));
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export interface PredecessorList {
    keys: string[];
    signature: string;
}

/**
 * La clé actuelle reconnaît `oldPublicSignKeys` (dans l'ordre de la chaîne). À n'appeler qu'avec des clés que CET appareil
 * connaît (knownPredecessorKeys), jamais avec une clé seulement servie par l'API.
 */
export async function signPredecessorList(
    signKey: CryptoKey,
    userId: string,
    publicSignKey: string | JsonWebKey,
    oldPublicSignKeys: string[],
): Promise<PredecessorList> {
    const keys = await Promise.all(oldPublicSignKeys.slice(-MAX_PREDECESSORS).map(signKeyFingerprint));
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signKey, identityPredecessorsBytes(userId, ecCanonical(parseJwk(publicSignKey)), keys) as BufferSource);
    return { keys, signature: toB64(new Uint8Array(sig)) };
}

const canonicalOrNull = (k: unknown): string | null => {
    try { return ecCanonical(parseJwk(k as string)); } catch { return null; }
};

/** Empreintes de la liste portée par cette transition, si `signKey` (sa nouvelle clé) l'a bien signée ; sinon vide. */
async function signedPredecessors(userId: string, signKey: string, t: IdentityTransition): Promise<string[]> {
    const { predecessors: keys, predecessorsSignature: signature } = t;
    if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_PREDECESSORS || typeof signature !== 'string') return [];
    if (keys.some(k => typeof k !== 'string' || !/^[0-9a-f]{64}$/.test(k))) return [];
    try {
        const key = await crypto.subtle.importKey('jwk', JSON.parse(signKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64(signature) as BufferSource, identityPredecessorsBytes(userId, signKey, keys) as BufferSource);
        return ok ? keys : [];
    } catch {
        return [];
    }
}

/**
 * Anciennes clés de signature PROUVÉES : reconnues par une clé de `trusted`, ou par une clé elle-même prouvée ainsi.
 * `trusted` vient de cet appareil (épingle, historique) ; la chaîne servie n'apporte que des candidates.
 */
export async function provenPredecessorKeys(userId: string, trusted: string[], chain: IdentityTransition[]): Promise<string[]> {
    const candidates = new Map<string, string>();
    for (const t of chain) {
        const old = canonicalOrNull(t.oldPublicSignKey);
        if (old) candidates.set(await signKeyFingerprint(old), old);
    }
    const seen = new Set(trusted.map(canonicalOrNull).filter((k): k is string => k !== null));
    const proven: string[] = [];
    const queue = [...seen];
    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
        for (const t of chain) {
            if (canonicalOrNull(t.newPublicSignKey) !== key) continue;
            for (const fp of await signedPredecessors(userId, key, t)) {
                const old = candidates.get(fp);
                if (!old || seen.has(old)) continue;
                seen.add(old);
                proven.push(old);
                queue.push(old);
            }
        }
    }
    return proven;
}

/**
 * Anciennes clés du compte que CET appareil peut reconnaître, dans l'ordre de la chaîne : celles qu'il a connues
 * (`known`), celles que la chaîne traverse entre une clé connue et la clé actuelle (chaque maillon est signé par la
 * précédente), et celles que ces clés avaient déjà reconnues.
 */
export async function knownPredecessorKeys(userId: string, currentPublicSignKey: string, known: string[], chain: IdentityTransition[]): Promise<string[]> {
    const current = ecCanonical(parseJwk(currentPublicSignKey));
    const own = new Set([current, ...known.map(canonicalOrNull).filter((k): k is string => k !== null)]);
    for (const k of [...own]) {
        const path = await identityChainPath(userId, k, chain);
        const end = path.findIndex(p => p.publicSignKey === current);
        for (const p of path.slice(0, end + 1)) own.add(p.publicSignKey);
    }
    for (const k of await provenPredecessorKeys(userId, [...own], chain)) own.add(k);
    const ordered = [...chain].sort((a, b) => a.seq - b.seq).map(t => canonicalOrNull(t.oldPublicSignKey));
    return [...new Set(ordered.filter((k): k is string => k !== null && k !== current && own.has(k)))];
}

/** Liste déjà publiée et valide pour la clé actuelle. */
export async function publishedPredecessors(userId: string, currentPublicSignKey: string, chain: IdentityTransition[]): Promise<string[]> {
    const current = ecCanonical(parseJwk(currentPublicSignKey));
    const row = [...chain].sort((a, b) => a.seq - b.seq).filter(t => canonicalOrNull(t.newPublicSignKey) === current).pop();
    return row ? signedPredecessors(userId, current, row) : [];
}

const archiveAad = (userId: string) => `synco-e4-identity-archive|${userId}`;

/** Archive des anciennes clés privées RSA (PKCS#8), scellée par AK. */
export async function sealIdentityArchive(ak: CryptoKey, userId: string, rsaPkcs8List: Uint8Array[]): Promise<string> {
    const json = enc.encode(JSON.stringify(rsaPkcs8List.map(toB64)));
    try {
        return toB64(await seal(ak, archiveAad(userId), json as BufferSource));
    } finally {
        json.fill(0);
    }
}

/** Renvoie les PKCS#8 de l'archive (à effacer après import). */
export async function openIdentityArchive(ak: CryptoKey, userId: string, archive: string): Promise<Uint8Array[]> {
    const plain = new Uint8Array(await open(ak, archiveAad(userId), fromB64(archive)));
    try {
        const list = JSON.parse(new TextDecoder().decode(plain)) as unknown;
        if (!Array.isArray(list) || list.some(x => typeof x !== 'string')) throw new E2eeV4Error('Invalid identity archive');
        return (list as string[]).map(fromB64);
    } finally {
        plain.fill(0);
    }
}

// ---------------------------------------------------------------------------
// Preuve de possession de l'identité (audit 2026-10-18, V4A1)
// ---------------------------------------------------------------------------
//
// Les écritures destructrices de l'état chiffré (rotation, récupération, récupération par PIN,
// réponse de liaison) portent une signature de la clé de signature d'identité : une session
// Keycloak volée ne suffit plus à les faire. Mêmes octets que synco_api (e2eeV4Service.ts).

export type ProofAction = 'rotate' | 'rotate-identity' | 'recovery-put' | 'recovery-delete' | 'pin-commit' | 'pin-delete' | 'link-answer';

/** JSON à clés triées récursivement, sans espaces (identique à synco_api). */
export function stableStringify(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(v => stableStringify(v === undefined ? null : v)).join(',')}]`;
    if (value && typeof value === 'object') {
        const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

const sha256B64 = async (text: string) => toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))));

export async function actionProofMessage(userId: string, action: ProofAction, sealedIdentity: string, body: Record<string, unknown>): Promise<string> {
    const { proof: _ignored, ...rest } = body;
    return `synco-e4-proof|${userId}|${action}|${await sha256B64(sealedIdentity)}|${await sha256B64(stableStringify(rest))}`;
}

/** Signe `body` : `sealedIdentity` est l'identité scellée actuelle (User.encryptedPrivateKey). */
export async function signActionProof(signKey: CryptoKey, userId: string, action: ProofAction, sealedIdentity: string, body: Record<string, unknown>): Promise<string> {
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signKey, enc.encode(await actionProofMessage(userId, action, sealedIdentity, body)) as BufferSource);
    return toB64(new Uint8Array(sig));
}
