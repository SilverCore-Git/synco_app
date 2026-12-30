import { computed, ref, shallowRef } from "vue";
import { clearAllKeyCaches } from "./keyCaches";
import { undecryptableMessageText } from "./undecryptable";
import { MissingMessageKeyError } from "./cryptoErrors";
import { isFileKeyV3, unwrapFileKeyV3 } from "./fileKeyV3";
import { canonicalEncryptionKey, encryptionKeyKind, isPqSealed, sealTo, sealToBytes, type SealContext } from "./pqKem";
import { open as kemOpen, openBytes as kemOpenBytes, wipe as kemWipe } from "./kemKey";
import { ecdsaIdentitySigner, workerIdentitySigner, type IdentitySigner } from "./identitySigner";

export const privateKey = ref<CryptoKey | null>(null);
// Clé privée ECDSA P-256 d'identité de signature — distincte de privateKey
// (RSA-OAEP, chiffrement uniquement). Audit FC4 §2 : signe les enveloppes de
// clé symétrique qu'on distribue (voir keyEnvelope.ts), jamais de contenu.
export const privateSignKey = ref<CryptoKey | null>(null);
// E2EE v4 — anciennes clés privées RSA (rotations d'identité passées), non extractables : elles ne
// servent qu'à relire ce qui a été scellé pour une ancienne clé publique (rsaDecrypt ci-dessous).
export const archivedPrivateKeys = shallowRef<CryptoKey[]>([]);
// E2EE v5 : l'identité ML-KEM-1024 + ML-DSA-87 vit dans le Worker de clé (kemKey.ts, spéc §4.3). La page
// ne garde que la clé publique ML-KEM recalculée depuis la graine au déverrouillage (§4.4, canonique) :
// non nulle = identité v5 déverrouillée. Un compte a soit `privateKey` (RSA), soit celle-ci.
export const kemPublicKey = ref<string | null>(null);
// Identifiant (`mkid`) de la clé de messages ML-DSA-44 de cet appareil, chargée dans le Worker et dont
// le certificat `mkc1` est publié (D26, D33) : sans elle, un compte v5 ne peut pas signer de message.
export const messageKeyId = ref<string | null>(null);

/**
 * Déchiffrement RSA-OAEP avec la clé donnée ; si c'est la clé d'identité courante et qu'elle échoue,
 * essaie les clés archivées (historique scellé avant une rotation d'identité). Les erreurs restent
 * celles de la clé courante quand aucune ne convient.
 */
async function rsaDecrypt(myPrivateKey: CryptoKey, data: BufferSource): Promise<ArrayBuffer> {
    try {
        return await crypto.subtle.decrypt({ name: "RSA-OAEP" }, myPrivateKey, data);
    } catch (e) {
        if (myPrivateKey !== privateKey.value) throw e;
        for (const old of archivedPrivateKeys.value) {
            try {
                return await crypto.subtle.decrypt({ name: "RSA-OAEP" }, old, data);
            } catch { /* clé suivante */ }
        }
        throw e;
    }
}

/** Ouvre un scellé RSA : clé d'identité v4, ou, pour un compte migré en v5, ses anciennes clés RSA archivées. */
async function openRsaForMe(myPrivateKey: CryptoKey | null | undefined, data: BufferSource): Promise<ArrayBuffer> {
    const key = myPrivateKey ?? privateKey.value;
    if (key) return rsaDecrypt(key, data);
    // Compte v5 déverrouillé sans ancienne clé (reparti de zéro) : rien à déverrouiller, la clé n'existe plus ici.
    let last: unknown = E2EEUnloked.value ? new MissingMessageKeyError() : new Error('Chiffrement de bout en bout verrouillé.');
    for (const old of archivedPrivateKeys.value) {
        try {
            return await crypto.subtle.decrypt({ name: "RSA-OAEP" }, old, data);
        } catch (e) { last = e; }
    }
    throw last;
}

/**
 * Contexte et version d'un scellé (spéc D5, D30) : un scellé `pq1` y est lié, l'ouverture doit
 * présenter les mêmes. Ignorés par RSA-OAEP (ancien format).
 */
export interface SealParams { ctx: SealContext; version: number }

/** Scellé pour soi sans clé versionnée (brouillons de MP, anciennes conversations IA chiffrées pour soi) : `self:<userId>`, v0. */
export const selfSeal = (userId: string): SealParams => ({ ctx: `self:${userId}`, version: 0 });

const b64OfBytes = (buf: ArrayBuffer | Uint8Array): string => {
    const bytes = new Uint8Array(buf);
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(out);
};
const bytesOfB64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const exactBuffer = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const jwkString = (k: string | object): string => (typeof k === 'string' ? k : JSON.stringify(k));

async function rsaEncrypt(publicKeyJwk: string | object, raw: ArrayBuffer): Promise<ArrayBuffer> {
    const key = await crypto.subtle.importKey("jwk", JSON.parse(jwkString(publicKeyJwk)), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    return crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, raw);
}

/**
 * Scelle `raw` pour une clé publique (spéc §7.1) : ML-KEM-1024 → `pq1:…` lié à (ctx, version) ;
 * RSA → RSA-OAEP en base64 comme avant (ctx et version ignorés).
 */
export async function sealForRecipient(publicKey: string | object, raw: ArrayBuffer, seal: SealParams): Promise<string> {
    if (encryptionKeyKind(publicKey) === 'ml-kem-1024') {
        return sealTo(canonicalEncryptionKey(publicKey), new Uint8Array(raw), seal.ctx, seal.version);
    }
    return b64OfBytes(await rsaEncrypt(publicKey, raw));
}

/** Variante binaire (PeerJS, parts d'équipe SAV) : octets du scellé et algorithme, que le message transporte. */
export async function sealBytesForRecipient(publicKey: string | object, raw: ArrayBuffer, seal: SealParams): Promise<{ bytes: ArrayBuffer; alg: 'rsa' | 'pq1' }> {
    if (encryptionKeyKind(publicKey) === 'ml-kem-1024') {
        return { bytes: exactBuffer(await sealToBytes(canonicalEncryptionKey(publicKey), new Uint8Array(raw), seal.ctx, seal.version)), alg: 'pq1' };
    }
    return { bytes: await rsaEncrypt(publicKey, raw), alg: 'rsa' };
}

/**
 * Ouvre un scellé reçu (spéc §7.2), choix par préfixe : `pq1:…` → Worker de clé (graine courante
 * puis archivées) avec (ctx, version) ; sinon RSA-OAEP avec `myPrivateKey` (par défaut la clé
 * d'identité, puis les clés archivées).
 */
export async function openForMe(sealed: string, seal: SealParams, myPrivateKey?: CryptoKey | null): Promise<ArrayBuffer> {
    if (isPqSealed(sealed)) return exactBuffer(await kemOpen(sealed, seal.ctx, seal.version));
    return openRsaForMe(myPrivateKey, bytesOfB64(sealed) as BufferSource);
}

/** Variante binaire d'openForMe : l'algorithme vient du message (`alg`), pas d'un préfixe. */
export async function openBytesForMe(bytes: ArrayBuffer, alg: 'rsa' | 'pq1' | undefined, seal: SealParams, myPrivateKey?: CryptoKey | null): Promise<ArrayBuffer> {
    if (alg === 'pq1') return exactBuffer(await kemOpenBytes(new Uint8Array(bytes), seal.ctx, seal.version));
    return openRsaForMe(myPrivateKey, bytes);
}

export const E2EEUnloked = computed(() => {
    return (privateKey.value !== null && typeof privateKey.value === 'object') || kemPublicKey.value !== null;
});

/** Identité v5 (ML-KEM + ML-DSA, dans le Worker) déverrouillée. */
export const kemUnlocked = computed(() => kemPublicKey.value !== null);

/** Signataire d'identité de la session déverrouillée (ECDSA en v4, ML-DSA-87 du Worker en v5), ou `null`. */
export function sessionIdentitySigner(): IdentitySigner | null {
    if (privateSignKey.value) return ecdsaIdentitySigner(privateSignKey.value);
    if (kemPublicKey.value) return workerIdentitySigner;
    return null;
}

// Existing accounts were provisioned with a 4-digit PIN and this iteration
// count — bumping it globally would change the derived master key for
// every account and permanently lock everyone out of their stored private
// key. New setups/resets (App.vue now requires >=8 digits there) get the
// higher count via a versioned salt (SALT_V2_PREFIX) instead, so legacy
// accounts keep deriving under their original parameters.
const PIN_ITERATIONS_LEGACY = 100000;
const PIN_ITERATIONS_V2 = 600000; // OWASP 2023 recommendation for PBKDF2-SHA256
export const SALT_V2_PREFIX = "v2:";

// v3: back to a 4-digit PIN (UX), but the private key is no longer wrapped
// by PBKDF2(pin, salt) alone. A second, high-entropy secret (`wrapSecret`)
// lives only server-side and is released through POST /me/pin/unlock, which
// enforces a per-account lockout with exponential backoff after wrong
// guesses. A stolen client-side blob (encryptedPrivateKey+iv+pinSalt) alone
// is therefore cryptographically insufficient to brute-force offline — the
// attacker is missing wrapSecret and must go through the throttled endpoint
// for every one of the 10,000 possible PINs. See synco_api's
// pinSecurityService.ts for the lockout curve.
export const SALT_V3_PREFIX = "v3:";
// Deliberately lower than PIN_ITERATIONS_V2 (600k): v3's brute-force barrier
// is the server-side lockout, not local KDF cost, so this only needs to be
// "not instant" without adding perceptible UI lag on low-end/mobile devices
// on every unlock. The OWASP 600k floor assumes the KDF is the SOLE
// defense — that assumption no longer holds for v3, so this isn't a regression.
const PIN_ITERATIONS_V3 = 210000;

export async function deriveMasterKey (pin: string, salt: string): Promise<CryptoKey>
{

    const isV2 = salt.startsWith(SALT_V2_PREFIX);
    const rawSalt = isV2 ? salt.slice(SALT_V2_PREFIX.length) : salt;
    const iterations = isV2 ? PIN_ITERATIONS_V2 : PIN_ITERATIONS_LEGACY;

    const encoder = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
        "raw", encoder.encode(pin), "PBKDF2", false, ["deriveKey"]
    );

    return await crypto.subtle.deriveKey(
        {
            name: "PBKDF2",
            salt: encoder.encode(rawSalt),
            iterations,
            hash: "SHA-256",
        },
        baseKey,
        { name: "AES-GCM", length: 256 },
        // Jamais exportée (audit FC10) — mêmes deux appelants que
        // deriveMasterKeyV3, tous deux internes à ce fichier.
        false,
        ["encrypt", "decrypt"]
    );

};


export async function decryptUserPrivateKey (
    encryptedPrivKeyBase64: string,
    ivBase64: string,
    masterKey: CryptoKey
): Promise<CryptoKey> 
{

    const encryptedData = Uint8Array.from(atob(encryptedPrivKeyBase64), c => c.charCodeAt(0));
    const iv = Uint8Array.from(atob(ivBase64), c => c.charCodeAt(0));

    const decryptedRaw = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        masterKey,
        encryptedData
    );

    return await crypto.subtle.importKey(
        "pkcs8",
        decryptedRaw,
        { name: "RSA-OAEP", hash: "SHA-256" },
        false,
        ["decrypt"]
    );
};



export async function encryptForPeer (text: string, peerPublicKeyJWK: string, seal: SealParams, myPublicKeyJWK?: string | object, additionalData?: Uint8Array)
{

    const encoder = new TextEncoder();

    const messageKey = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt"]
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
        additionalData ? { name: "AES-GCM", iv, additionalData: additionalData as BufferSource } : { name: "AES-GCM", iv },
        messageKey,
        encoder.encode(text)
    );

    const exportedAesKey = await crypto.subtle.exportKey("raw", messageKey);
    const encryptedAesKey = await sealForRecipient(peerPublicKeyJWK, exportedAesKey, seal);

    let selfEncryptedAesKey = undefined;
    if (myPublicKeyJWK) {
        selfEncryptedAesKey = await sealForRecipient(myPublicKeyJWK, exportedAesKey, seal);
    }
    new Uint8Array(exportedAesKey).fill(0);

    return {
        ciphertext: b64OfBytes(ciphertext),
        encryptedAesKey,
        iv: b64OfBytes(iv),
        selfEncryptedAesKey
    };

}


export async function encryptAesKeyWithRsa(rawAesKey: ArrayBuffer, pubKeyJWK: string | object, seal: SealParams): Promise<string>
{
    return sealForRecipient(pubKeyJWK, rawAesKey, seal);
}


export async function decryptFromPeer (
    ciphertextBase64: string,
    encryptedAesKeyBase64: string,
    ivBase64: string,
    myPrivateKey: CryptoKey | null,
    seal: SealParams,
    additionalData?: Uint8Array
)
{

    const ciphertext = bytesOfB64(ciphertextBase64);
    const iv = bytesOfB64(ivBase64);

    const aesKeyRaw = await openForMe(encryptedAesKeyBase64, seal, myPrivateKey);

    const aesKey = await crypto.subtle.importKey(
        "raw", aesKeyRaw, "AES-GCM", false, ["decrypt"]
    );
    new Uint8Array(aesKeyRaw).fill(0);

    const decrypted = await crypto.subtle.decrypt(
        additionalData ? { name: "AES-GCM", iv: iv as BufferSource, additionalData: additionalData as BufferSource } : { name: "AES-GCM", iv: iv as BufferSource },
        aesKey,
        ciphertext as BufferSource
    );

    return new TextDecoder().decode(decrypted);

}


/**
 * Clé AES d'un MP ouverte avec ma clé privée : `encryptedAesKey` si j'en suis le destinataire,
 * `selfEncryptedAesKey` si j'en suis l'expéditeur. Sert aux options d'un sondage de MP, chiffrées sous la clé
 * du message porteur (composables/polls.ts) : ni nouvelle clé, ni nouvel emballage asymétrique. Non extractible.
 */
export async function openDmMessageKey(encryptedAesKeyBase64: string, myPrivateKey: CryptoKey | null | undefined): Promise<CryptoKey>
{
    const wrapped = Uint8Array.from(atob(encryptedAesKeyBase64), c => c.charCodeAt(0));
    const raw = await openRsaForMe(myPrivateKey, wrapped);
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}


// Mêmes fonctions que encryptForPeer/decryptFromPeer, mais sur un ArrayBuffer
// brut plutôt qu'une chaîne — pour le partage de fichiers en session
// éphémère (usePrivatMeet.ts). Pas de base64 ici : les objets envoyés par
// PeerJS DataConnection utilisent sa sérialisation binaire native (le même
// mécanisme qui découpe déjà les gros payloads en chunks), donc encoder en
// base64 n'apporterait que ~33% de taille en plus pour rien.
export async function encryptBufferForPeer (buffer: ArrayBuffer, peerPublicKeyJWK: string, seal: SealParams)
{

    const fileKey = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt"]
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        fileKey,
        buffer
    );

    const exportedAesKey = await crypto.subtle.exportKey("raw", fileKey);
    // Destinataire ML-KEM : octets du scellé pq1 (kem_ct ‖ iv ‖ gcm_ct) et `alg: 'pq1'` (spéc §7.1).
    const { bytes: encryptedAesKey, alg } = await sealBytesForRecipient(peerPublicKeyJWK, exportedAesKey, seal);
    new Uint8Array(exportedAesKey).fill(0);

    return {
        ciphertext,
        encryptedAesKey,
        iv: iv.buffer,
        alg
    };

}

export async function decryptBufferFromPeer (
    ciphertext: ArrayBuffer,
    encryptedAesKey: ArrayBuffer,
    iv: ArrayBuffer,
    myPrivateKey: CryptoKey | null,
    seal: SealParams,
    alg: 'rsa' | 'pq1' = 'rsa'
): Promise<ArrayBuffer>
{

    const aesKeyRaw = await openBytesForMe(encryptedAesKey, alg, seal, myPrivateKey);

    const aesKey = await crypto.subtle.importKey(
        "raw", aesKeyRaw, "AES-GCM", false, ["decrypt"]
    );
    new Uint8Array(aesKeyRaw).fill(0);

    return await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        aesKey,
        ciphertext
    );

}


// For thread E2EE

export async function decryptThreadKeyWithRsa(
    encryptedThreadKeyBase64: string,
    myPrivateKey: CryptoKey | null,
    seal: SealParams
): Promise<CryptoKey>
{

    const decryptedRawAesKey = await openForMe(encryptedThreadKeyBase64, seal, myPrivateKey);

    try {
        return await crypto.subtle.importKey(
            "raw",
            decryptedRawAesKey,
            { name: "AES-GCM", length: 256 },
            true,
            ["encrypt", "decrypt"]
        );
    } finally {
        new Uint8Array(decryptedRawAesKey).fill(0);
    }

}

export async function encryptMessageWithContentKey(text: string, threadKey: CryptoKey) 
{

    const encoder = new TextEncoder();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        threadKey,
        encoder.encode(text)
    );

    return {
        ciphertext: btoa(String.fromCharCode(...new Uint8Array(ciphertext))),
        iv: btoa(String.fromCharCode(...iv))
    };

}


/** Déchiffre ou lève : l'appelant montre l'erreur. */
export async function openMessageWithContentKey(ciphertextBase64: string, ivBase64: string, threadKey: CryptoKey): Promise<string> {
    const ciphertext = Uint8Array.from(atob(ciphertextBase64), c => c.charCodeAt(0));
    const iv = Uint8Array.from(atob(ivBase64), c => c.charCodeAt(0));
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, threadKey, ciphertext));
}

/** Même chose, mais rend un texte de remplacement au lieu de lever. */
export async function decryptMessageWithContentKey(
    ciphertextBase64: string, 
    ivBase64: string, 
    threadKey: CryptoKey
): Promise<string> 
{

    try {

        return await openMessageWithContentKey(ciphertextBase64, ivBase64, threadKey);

    } catch (e) {
        console.error("[E2EE] Échec du déchiffrement du message", e);
        return undecryptableMessageText();
    }

}

export async function generateThreadKey(): Promise<CryptoKey> 
{
    return await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"]
    );
}

export async function encryptThreadKeyForMember(
    threadKey: CryptoKey,
    memberPublicKeyJWK: string | object,
    seal: SealParams
): Promise<string>
{
    const rawThreadKey = await crypto.subtle.exportKey("raw", threadKey);
    try {
        return await sealForRecipient(memberPublicKeyJWK, rawThreadKey, seal);
    } finally {
        new Uint8Array(rawThreadKey).fill(0);
    }
}


// For Files E2EE (Workspaces & Orgs)

export async function generateSpaceKey(): Promise<CryptoKey> 
{
    return await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"]
    );
}

export async function encryptSpaceKeyForMember(
    spaceKey: CryptoKey,
    memberPublicKeyJWK: string | object,
    seal: SealParams
): Promise<string>
{
    const rawKey = await crypto.subtle.exportKey("raw", spaceKey);
    try {
        return await sealForRecipient(memberPublicKeyJWK, rawKey, seal);
    } finally {
        new Uint8Array(rawKey).fill(0);
    }
}

export async function decryptSpaceKeyWithRsa(
    encryptedSpaceKeyBase64: string,
    myPrivateKey: CryptoKey | null,
    seal: SealParams
): Promise<CryptoKey>
{
    const decryptedRawAesKey = await openForMe(encryptedSpaceKeyBase64, seal, myPrivateKey);

    try {
        return await crypto.subtle.importKey(
            "raw",
            decryptedRawAesKey,
            { name: "AES-GCM", length: 256 },
            true,
            ["encrypt", "decrypt"]
        );
    } finally {
        new Uint8Array(decryptedRawAesKey).fill(0);
    }
}


/**
 * Wraps a raw FileKey (DEK) with the SpaceKey / DM key (KEK), using its own
 * IV. Never reuse an IV across two AES-GCM operations, even under different
 * keys — a dedicated random IV per operation removes any risk tied to a
 * future key-reuse bug. It's prepended to the ciphertext so no extra wire
 * field / backend column is needed for it. Used by the chunked file format
 * (v2, chunkedCrypto.ts).
 */
export async function wrapFileKey(rawFileKey: ArrayBuffer, kek: CryptoKey): Promise<string>
{
    const keyIv = crypto.getRandomValues(new Uint8Array(12));
    const encryptedFileKeyBuffer = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: keyIv },
        kek,
        rawFileKey
    );

    const combinedFileKey = new Uint8Array(keyIv.length + encryptedFileKeyBuffer.byteLength);
    combinedFileKey.set(keyIv, 0);
    combinedFileKey.set(new Uint8Array(encryptedFileKeyBuffer), keyIv.length);

    return btoa(String.fromCharCode(...combinedFileKey));
}

/** Inverse of wrapFileKey() (current layout: key-wrap IV prepended). */
export async function unwrapFileKey(encryptedFileKeyBase64: string, kek: CryptoKey): Promise<ArrayBuffer>
{
    if (isFileKeyV3(encryptedFileKeyBase64)) return (await unwrapFileKeyV3(encryptedFileKeyBase64, kek)).raw;
    const encryptedFileKeyBytes = Uint8Array.from(atob(encryptedFileKeyBase64), c => c.charCodeAt(0));
    return crypto.subtle.decrypt(
        { name: "AES-GCM", iv: encryptedFileKeyBytes.slice(0, 12) },
        kek,
        encryptedFileKeyBytes.slice(12)
    );
}




// Set up

export async function setupFirstTimeSecurity (pin: string) 
{

    const salt = generateSalt();
    
    const keyPair = await crypto.subtle.generateKey(
        {
            name: "RSA-OAEP",
            modulusLength: 4096,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: "SHA-256",
        },
        true,
        ["encrypt", "decrypt"]
    );

    const masterKey = await deriveMasterKey(pin, salt);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const exportedPriv = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey);
    
    const encryptedPriv = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        masterKey,
        exportedPriv
    );

    const publicKeyJWK = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    
    const nonExtractablePrivateKey = await crypto.subtle.importKey(
        "pkcs8",
        exportedPriv,
        { name: "RSA-OAEP", hash: "SHA-256" },
        false,
        ["decrypt"]
    );
    privateKey.value = nonExtractablePrivateKey;

    return {
        publicKey: JSON.stringify(publicKeyJWK),
        encryptedPrivateKey: btoa(String.fromCharCode(...new Uint8Array(encryptedPriv))),
        iv: btoa(String.fromCharCode(...iv)),
        pinSalt: salt
    };

};

export async function unlockSecurity(pin: string, salt: string, encryptedKey: string, iv: string) 
{
    try {
        const masterKey = await deriveMasterKey(pin, salt);
        privateKey.value = await decryptUserPrivateKey(encryptedKey, iv, masterKey);
        return true;
    } catch (e) {
        console.error("PIN invalide ou données corrompues");
        return false;
    }
}

/**
 * La clé publique servie par le serveur (/api/users/me) doit correspondre à
 * la clé privée déverrouillée : elle sert à se sceller ses propres copies de
 * clés (selfEncryptedAesKey, clé de conversation DM, clé de session IA). Sans
 * ce contrôle, un serveur malveillant y substituait la sienne (audit FC1 §4).
 */
export class OwnKeyMismatchError extends Error {
    constructor() {
        super("La clé publique fournie par le serveur ne correspond pas à votre clé privée.");
        this.name = 'OwnKeyMismatchError';
    }
}

/**
 * Identité v5 (§4.4) : la clé servie doit être, une fois canonisée, la clé ML-KEM recalculée depuis la
 * graine au déverrouillage. Plus strict que l'aller-retour RSA, et sans opération cryptographique.
 */
export function assertOwnKemPublicKeyMatches(publicKeyJWK: string | null | undefined): void {
    let served: string | null = null;
    try { served = publicKeyJWK ? canonicalEncryptionKey(publicKeyJWK) : null; } catch { served = null; }
    if (!served || !kemPublicKey.value || served !== kemPublicKey.value) throw new OwnKeyMismatchError();
}

/**
 * Sa propre clé publique de chiffrement, vérifiée contre la clé privée déverrouillée (RSA : aller-retour ;
 * ML-KEM : clé recalculée depuis la graine) ; `null` si rien n'est déverrouillé ou si elle ne correspond pas.
 */
export async function verifiedOwnPublicKey(publicKeyJWK: string | null | undefined): Promise<string | null> {
    if (!publicKeyJWK) return null;
    try {
        if (kemPublicKey.value) assertOwnKemPublicKeyMatches(publicKeyJWK);
        else if (privateKey.value) await assertOwnPublicKeyMatches(publicKeyJWK, privateKey.value);
        else return null;
        return publicKeyJWK;
    } catch {
        return null;
    }
}

export async function assertOwnPublicKeyMatches(publicKeyJWK: string | null | undefined, priv: CryptoKey): Promise<void> {
    if (!publicKeyJWK) throw new OwnKeyMismatchError();
    const pub = await crypto.subtle.importKey(
        'jwk', JSON.parse(publicKeyJWK), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']
    ).catch(() => { throw new OwnKeyMismatchError(); });
    const probe = crypto.getRandomValues(new Uint8Array(32));
    const ct = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pub, probe);
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, priv, ct).catch(() => new ArrayBuffer(0)));
    if (pt.length !== probe.length || !pt.every((b, i) => b === probe[i])) {
        throw new OwnKeyMismatchError();
    }
}

export function lockSecurity()
{
    privateKey.value = null;
    privateSignKey.value = null;
    archivedPrivateKeys.value = [];
    kemPublicKey.value = null;
    messageKeyId.value = null;
    // Graines v5 remises à zéro et Worker terminé (sans effet si aucun Worker n'a été démarré).
    void kemWipe().catch(() => {});
    // Sans cet appel, workspaceKeyCache/dmKeyCache/le cache de clé de
    // session IA restaient utilisables après un verrouillage manuel — seul
    // threadKeyCache réagissait déjà (watch(E2EEUnloked, ...) local) à ce
    // que privateKey devienne null (audit FC10).
    clearAllKeyCaches();
}

// ---------------------------------------------------------------------------
// Clé d'identité de signature (FC4 §2) — ECDSA P-256, wrappée sous le même
// master key que la clé privée RSA (même PIN, même compte), stockée côté
// serveur (User.encryptedSignPrivateKey/signKeyIv) pour la même raison que
// encryptedPrivateKey : un second appareil doit pouvoir la déchiffrer.
// ---------------------------------------------------------------------------

/** Génère la paire, la wrappe sous `masterKey`, et arme privateSignKey.value. */
export async function generateSigningKeypair(masterKey: CryptoKey): Promise<{
    publicSignKey: string;
    encryptedSignPrivateKey: string;
    signKeyIv: string;
}> {
    const keyPair = await crypto.subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' },
        true,
        ['sign', 'verify']
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const exportedPriv = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey);
    const encryptedPriv = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, masterKey, exportedPriv);
    const publicSignKeyJWK = await crypto.subtle.exportKey('jwk', keyPair.publicKey);

    // Jamais exportée nulle part ensuite : seul `sign` (audit FC10, même
    // traitement que privateKey ci-dessus).
    privateSignKey.value = await crypto.subtle.importKey(
        'pkcs8', exportedPriv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
    );

    return {
        publicSignKey: JSON.stringify(publicSignKeyJWK),
        encryptedSignPrivateKey: btoa(String.fromCharCode(...new Uint8Array(encryptedPriv))),
        signKeyIv: btoa(String.fromCharCode(...iv)),
    };
}

/** Déchiffre et arme privateSignKey.value à partir du matériau servi par le serveur. */
export async function unlockSigningKey(encryptedSignPrivateKeyBase64: string, signKeyIvBase64: string, masterKey: CryptoKey): Promise<void> {
    const encryptedData = Uint8Array.from(atob(encryptedSignPrivateKeyBase64), c => c.charCodeAt(0));
    const iv = Uint8Array.from(atob(signKeyIvBase64), c => c.charCodeAt(0));
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, masterKey, encryptedData);
    privateSignKey.value = await crypto.subtle.importKey(
        'pkcs8', decrypted, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
    );
}

/**
 * Migration d'un compte existant (v2/v3, pas encore de clé de signature) :
 * re-dérive le master key courant à partir du PIN déjà saisi pour déverrouiller
 * (jamais mis en cache ailleurs, audit FC10) et génère la paire manquante.
 * `wrapSecret` n'est fourni que pour un compte v3 ; absent pour v2.
 */
export async function generateSigningKeypairForMigration(
    pin: string,
    salt: string,
    // v3 uniquement : round-trip verifier -> wrapSecret dédié (même forme que
    // unlockSecurityV3), le wrapSecret n'étant jamais mis en cache ailleurs
    // une fois le déverrouillage terminé (audit FC10).
    doFetchWrapSecret?: (verifier: string) => Promise<{ wrapSecret: string }>
): Promise<{ publicSignKey: string; encryptedSignPrivateKey: string; signKeyIv: string }> {
    if (salt.startsWith(SALT_V3_PREFIX)) {
        if (!doFetchWrapSecret) throw new Error('doFetchWrapSecret requis pour un compte v3');
        const rawSalt = salt.slice(SALT_V3_PREFIX.length);
        const unlockKeyBytes = await deriveUnlockKeyV3(pin, rawSalt);
        const verifier = await deriveVerifierV3(unlockKeyBytes);
        const { wrapSecret } = await doFetchWrapSecret(verifier);
        const wrapSecretBytes = Uint8Array.from(atob(wrapSecret), c => c.charCodeAt(0));
        const masterKey = await deriveMasterKeyV3(unlockKeyBytes, wrapSecretBytes.buffer);
        return generateSigningKeypair(masterKey);
    }
    // legacy / v2 : dérivation directe, comme deriveMasterKey ci-dessus.
    const masterKey = await deriveMasterKey(pin, salt);
    return generateSigningKeypair(masterKey);
}

// ---------------------------------------------------------------------------
// v3 PIN scheme (4 digits, server-assisted). See SALT_V3_PREFIX above.
// ---------------------------------------------------------------------------

function generateSaltV3Raw(): string {
    const array = new Uint8Array(16);
    window.crypto.getRandomValues(array);
    return btoa(String.fromCharCode(...array));
}

// Local, PIN-derived intermediate key. Never used directly to wrap the
// private key (see deriveMasterKeyV3) — it's combined with the server-held
// wrapSecret first, and is also the input to deriveVerifierV3.
async function deriveUnlockKeyV3(pin: string, rawSalt: string): Promise<ArrayBuffer> {
    const encoder = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
        "raw", encoder.encode(pin), "PBKDF2", false, ["deriveBits"]
    );
    return await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt: encoder.encode(rawSalt), iterations: PIN_ITERATIONS_V3, hash: "SHA-256" },
        baseKey,
        256
    );
}

// Deterministic, PIN-derived proof the server can check without ever
// learning the PIN (HMAC is one-way — the server cannot recover unlockKey,
// let alone the PIN, from a stored verifier).
async function deriveVerifierV3(unlockKeyBytes: ArrayBuffer): Promise<string> {
    const hmacKey = await crypto.subtle.importKey(
        "raw", unlockKeyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
    );
    const sig = await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode("synco-pin-verifier-v3"));
    return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

// Combines the local unlockKey with the server-released wrapSecret via HKDF
// into the actual AES-GCM key that wraps the RSA private key. wrapSecret is
// passed as HKDF's "salt" — both inputs are secret here (unlike typical HKDF
// usage), but either position is cryptographically valid for combining two
// secrets; kept this way so the call site reads clearly on which input came
// from the PIN and which from the server.
async function deriveMasterKeyV3(unlockKeyBytes: ArrayBuffer, wrapSecretBytes: ArrayBuffer): Promise<CryptoKey> {
    const ikm = await crypto.subtle.importKey("raw", unlockKeyBytes, "HKDF", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
        {
            name: "HKDF",
            hash: "SHA-256",
            salt: wrapSecretBytes,
            info: new TextEncoder().encode("synco-pin-masterkey-v3"),
        },
        ikm,
        { name: "AES-GCM", length: 256 },
        // Jamais exportée nulle part (seulement encrypt/decrypt ci-dessous) :
        // non-extractable (audit FC10).
        false,
        ["encrypt", "decrypt"]
    );
}

// v3 equivalent of setupFirstTimeSecurity: same RSA keygen + AES-GCM wrap,
// but masterKey comes from HKDF(unlockKey, wrapSecret) instead of directly
// from PBKDF2(pin, salt). Returns the extended payload initE2EE/resetE2EE
// expect for a v3 pinSalt (verifier + wrapSecret added).
export async function setupFirstTimeSecurityV3(pin: string) {

    const rawSalt = generateSaltV3Raw();
    const salt = SALT_V3_PREFIX + rawSalt;

    const unlockKeyBytes = await deriveUnlockKeyV3(pin, rawSalt);
    const verifier = await deriveVerifierV3(unlockKeyBytes);

    const wrapSecretBytes = crypto.getRandomValues(new Uint8Array(32));
    const wrapSecret = btoa(String.fromCharCode(...wrapSecretBytes));

    const masterKey = await deriveMasterKeyV3(unlockKeyBytes, wrapSecretBytes.buffer);

    const keyPair = await crypto.subtle.generateKey(
        {
            name: "RSA-OAEP",
            modulusLength: 4096,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: "SHA-256",
        },
        true,
        ["encrypt", "decrypt"]
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const exportedPriv = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey);

    const encryptedPriv = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        masterKey,
        exportedPriv
    );

    const publicKeyJWK = await crypto.subtle.exportKey("jwk", keyPair.publicKey);

    const nonExtractablePrivateKey = await crypto.subtle.importKey(
        "pkcs8",
        exportedPriv,
        { name: "RSA-OAEP", hash: "SHA-256" },
        false,
        ["decrypt"]
    );
    privateKey.value = nonExtractablePrivateKey;

    // FC4 §2 : la paire de signature est générée ici (pas dans un second
    // aller-retour PIN) puisque masterKey est déjà disponible — mais elle
    // est envoyée séparément à PATCH /me/signKey, pas à /me/initE2EE ou
    // /me/resetE2EE, dont le schéma de validation ignorerait ces champs.
    const signing = await generateSigningKeypair(masterKey);

    return {
        publicKey: JSON.stringify(publicKeyJWK),
        encryptedPrivateKey: btoa(String.fromCharCode(...new Uint8Array(encryptedPriv))),
        iv: btoa(String.fromCharCode(...iv)),
        pinSalt: salt,
        verifier,
        wrapSecret,
        ...signing,
    };

}

// v3 equivalent of unlockSecurity. `doFetch` performs the network round-trip
// to POST /me/pin/unlock (App.vue supplies it via sfetch) — crypto.ts stays
// free of HTTP concerns, matching its existing pure-crypto style. Throws
// (rather than returning false) so the caller can distinguish "wrong PIN"
// from "locked out" via whatever doFetch's rejection carries.
export async function unlockSecurityV3(
    pin: string,
    salt: string,
    encryptedKey: string,
    iv: string,
    doFetch: (verifier: string) => Promise<{ wrapSecret: string }>,
    // FC4 §2 : absents pour un compte pas encore migré — privateSignKey
    // reste alors null, et App.vue génère la paire manquante après coup.
    signKey?: { encryptedSignPrivateKey?: string; signKeyIv?: string }
): Promise<boolean> {
    const rawSalt = salt.slice(SALT_V3_PREFIX.length);
    const unlockKeyBytes = await deriveUnlockKeyV3(pin, rawSalt);
    const verifier = await deriveVerifierV3(unlockKeyBytes);

    const { wrapSecret } = await doFetch(verifier);
    const wrapSecretBytes = Uint8Array.from(atob(wrapSecret), c => c.charCodeAt(0));
    const masterKey = await deriveMasterKeyV3(unlockKeyBytes, wrapSecretBytes.buffer);

    privateKey.value = await decryptUserPrivateKey(encryptedKey, iv, masterKey);

    if (signKey?.encryptedSignPrivateKey && signKey?.signKeyIv) {
        await unlockSigningKey(signKey.encryptedSignPrivateKey, signKey.signKeyIv, masterKey);
    }

    return true;
}


/**
 * Migration v3 → v4 (doc/securite/13-e2ee-v4-multi-appareil.md §8) : rouvre, avec le PIN v3, les
 * MÊMES clés privées d'identité (PKCS#8) pour les réenvelopper sous la clé de compte v4, et
 * fournit la preuve du PIN (`verifier`) que POST /api/e2ee/v4/init exige. Les octets renvoyés
 * sont à effacer par l'appelant dès qu'ils sont scellés.
 */
export async function openV3IdentityForMigration(
    pin: string,
    salt: string,
    sealed: { encryptedPrivateKey: string; keyIv: string; encryptedSignPrivateKey: string; signKeyIv: string },
    doFetch: (verifier: string) => Promise<{ wrapSecret: string }>
): Promise<{ rsaPkcs8: Uint8Array; signPkcs8: Uint8Array; verifier: string | null }> {
    let verifier: string | null = null;
    let masterKey: CryptoKey;
    if (salt.startsWith(SALT_V3_PREFIX)) {
        const unlockKeyBytes = await deriveUnlockKeyV3(pin, salt.slice(SALT_V3_PREFIX.length));
        verifier = await deriveVerifierV3(unlockKeyBytes);
        const { wrapSecret } = await doFetch(verifier);
        masterKey = await deriveMasterKeyV3(unlockKeyBytes, Uint8Array.from(atob(wrapSecret), c => c.charCodeAt(0)).buffer);
    } else if (salt.startsWith(SALT_V2_PREFIX)) {
        // v2 (PIN de 6 à 10 chiffres) : tout se passe côté client, sans vérificateur (preuve d'identité à l'envoi).
        masterKey = await deriveMasterKey(pin, salt);
    } else {
        throw new Error('Compte non v2 ni v3');
    }
    const b64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const rsaPkcs8 = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(sealed.keyIv) }, masterKey, b64(sealed.encryptedPrivateKey)));
    try {
        const signPkcs8 = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(sealed.signKeyIv) }, masterKey, b64(sealed.encryptedSignPrivateKey)));
        return { rsaPkcs8, signPkcs8, verifier };
    } catch (e) {
        rsaPkcs8.fill(0);
        throw e;
    }
}

/**
 * Migration d'un compte au PIN legacy (4 chiffres, PBKDF2 100 000, entièrement
 * côté client — testable hors ligne) vers le schéma v3 assisté par le
 * serveur, avec verrouillage des essais (audit FC2). Même PIN, même paire de
 * clés : seule la clé privée est ré-emballée. À appeler juste après un
 * déverrouillage legacy réussi.
 */
export async function rewrapLegacyPrivateKeyV3(pin: string, legacySalt: string, encryptedKey: string, iv: string) {
    if (legacySalt.startsWith(SALT_V2_PREFIX) || legacySalt.startsWith(SALT_V3_PREFIX)) {
        throw new Error('Compte non legacy');
    }
    const legacyMaster = await deriveMasterKey(pin, legacySalt);
    const pkcs8 = new Uint8Array(await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: Uint8Array.from(atob(iv), c => c.charCodeAt(0)) },
        legacyMaster,
        Uint8Array.from(atob(encryptedKey), c => c.charCodeAt(0)),
    ));

    try {
        const rawSalt = generateSaltV3Raw();
        const unlockKeyBytes = await deriveUnlockKeyV3(pin, rawSalt);
        const verifier = await deriveVerifierV3(unlockKeyBytes);
        const wrapSecretBytes = crypto.getRandomValues(new Uint8Array(32));
        const masterKey = await deriveMasterKeyV3(unlockKeyBytes, wrapSecretBytes.buffer);
        const newIv = crypto.getRandomValues(new Uint8Array(12));
        const encryptedPriv = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: newIv }, masterKey, pkcs8);

        return {
            pinSalt: SALT_V3_PREFIX + rawSalt,
            iv: btoa(String.fromCharCode(...newIv)),
            encryptedPrivateKey: btoa(String.fromCharCode(...new Uint8Array(encryptedPriv))),
            verifier,
            wrapSecret: btoa(String.fromCharCode(...wrapSecretBytes)),
        };
    } finally {
        pkcs8.fill(0);
    }
}

// For AI session E2EE (provider 'gateway' — clé de session partagée par organisation)

export async function generateAiSessionKey(): Promise<CryptoKey>
{
    return await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"]
    );
}

export async function wrapAiSessionKeyForMember(
    rawKeyBytes: ArrayBuffer,
    recipientPublicKeyJWK: string | object,
    seal: SealParams
): Promise<string>
{
    return sealForRecipient(recipientPublicKeyJWK, rawKeyBytes, seal);
}

export async function unwrapAiSessionKey(
    encryptedKeyBase64: string,
    myPrivateKey: CryptoKey | null,
    seal: SealParams
): Promise<ArrayBuffer>
{
    return openForMe(encryptedKeyBase64, seal, myPrivateKey);
}

/**
 * Wire format partagé avec `Synco_AI_Gateway` et `synco_api` (cf. E2EE_PLAN.md §2) :
 * "gcm1:" + base64standard(nonce(12) || ciphertext||tag(16)), AAD = "{sessionId}:{messageId}:{fieldName}".
 */
export async function encryptAiField(
    key: CryptoKey,
    sessionId: string,
    messageId: string,
    fieldName: string,
    plaintext: string
): Promise<string>
{

    const encoder = new TextEncoder();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aad = encoder.encode(`${sessionId}:${messageId}:${fieldName}`);

    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
        key,
        encoder.encode(plaintext)
    );

    const combined = new Uint8Array(iv.length + ciphertext.byteLength);
    combined.set(iv, 0);
    combined.set(new Uint8Array(ciphertext), iv.length);

    return "gcm1:" + btoa(String.fromCharCode(...combined));

}

export async function decryptAiField(
    key: CryptoKey,
    sessionId: string,
    messageId: string,
    fieldName: string,
    wireValue: string
): Promise<string>
{

    if (!wireValue.startsWith("gcm1:")) {
        throw new Error("Format de champ IA chiffré inconnu.");
    }

    const encoder = new TextEncoder();
    const raw = Uint8Array.from(atob(wireValue.slice(5)), c => c.charCodeAt(0));
    const iv = raw.slice(0, 12);
    const ciphertext = raw.slice(12);
    const aad = encoder.encode(`${sessionId}:${messageId}:${fieldName}`);

    const decrypted = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
        key,
        ciphertext
    );

    return new TextDecoder().decode(decrypted);

}


// Prefixed so deriveMasterKey can tell this salt apart from one generated
// before the PIN_ITERATIONS_V2 bump and use the right iteration count.
export const generateSalt = (): string => {
    const array = new Uint8Array(16);

    window.crypto.getRandomValues(array);

    return SALT_V2_PREFIX + btoa(String.fromCharCode(...array));
};