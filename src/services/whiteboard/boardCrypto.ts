/**
 * Chiffrement de la collaboration en direct sur un tableau blanc.
 *
 * Uniquement des algorithmes robustes au post-quantique : AES-256-GCM (jamais AES-128), aléa du navigateur.
 * Aucune signature classique (ni ECDSA, ni Ed25519) : le champ `sig` est réservé à ML-DSA-65 (v2), vide en v1.
 *
 * Clés
 *   KEK : clé du space ou du salon à la version `keyVersion` du fichier (`fileKekOf`), AES-256-GCM.
 *   BSK : clé de session du tableau, AES-256-GCM aléatoire, tirée par le premier client d'une session sans clé,
 *         emballée par la KEK : iv(12) aléatoire, AAD "synco-board-key-v1|fileId|sessionId|keyVersion".
 *
 * Messages (op, file-chunk, snapshot, pointer)
 *   aad   = "synco-board-op-v1|fileId|sessionId|senderUserId|senderClientId|type|seq"
 *   corps = iv(12, aléatoire) ‖ AES-256-GCM(BSK, JSON; aad)
 *   sig   = ""  (v2 : ML-DSA-65 sur aad ‖ corps, quand Synco aura des clés d'identité post-quantiques)
 * `senderClientId` (cid) identifie l'onglet expéditeur : les `seq` sont strictement croissants par
 * (utilisateur, cid, session). `fileId`, `sessionId` et l'expéditeur viennent du contexte local et du serveur,
 * jamais du message : un message déplacé vers un autre tableau, une autre session ou attribué à un autre
 * expéditeur ne se déchiffre pas.
 */

export const BOARD_KEY_LABEL = 'synco-board-key-v1';
export const BOARD_OP_LABEL = 'synco-board-op-v1';
/** Seule version produite ; la v2 (signée) est reconnue mais sa signature ne peut pas encore être vérifiée. */
export const BOARD_MESSAGE_VERSION = 1;

const IV_BYTES = 12;
const KEY_BYTES = 32;

export type BoardMessageType = 'op' | 'file-chunk' | 'snapshot' | 'pointer';

export type BoardCryptoErrorCode = 'weak_key' | 'bad_key' | 'bad_message' | 'unsupported_version' | 'unsigned';

export class BoardCryptoError extends Error {
    readonly code: BoardCryptoErrorCode;
    constructor(code: BoardCryptoErrorCode) {
        super(code);
        this.code = code;
        this.name = 'BoardCryptoError';
    }
}

export interface WrappedBoardKey { keyVersion: number; iv: string; ct: string }

/** Ce que le client connaît de la session : jamais lu dans un message entrant. */
export interface BoardSessionContext { fileId: string; sessionId: string; key: CryptoKey }

/** Enveloppe émise (le serveur y ajoute `from`, l'expéditeur authentifié du socket). */
export interface BoardEnvelope {
    fileId: string;
    sessionId: string;
    v: number;
    type: BoardMessageType;
    cid: string;
    seq: number;
    body: string;
    sig: string;
    to?: string;
}

export interface IncomingEnvelope extends Omit<BoardEnvelope, 'type' | 'seq'> {
    type: string;
    seq?: number;
    from: { userId: string; socketId: string };
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export const toBase64 = (bytes: Uint8Array): string => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
};

export const fromBase64 = (b64: string): Uint8Array => {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
};

const keyAad = (fileId: string, sessionId: string, keyVersion: number) =>
    enc.encode(`${BOARD_KEY_LABEL}|${fileId}|${sessionId}|${keyVersion}`);

export const messageAad = (v: number, fileId: string, sessionId: string, senderUserId: string, cid: string, type: string, seq: number | '') =>
    enc.encode(`synco-board-op-v${v}|${fileId}|${sessionId}|${senderUserId}|${cid}|${type}|${seq}`);

/** Refuse toute clé qui ne serait pas de l'AES-256-GCM (règle : jamais d'AES-128). */
function assertAes256(key: CryptoKey): void {
    const alg = key.algorithm as AesKeyAlgorithm;
    if (alg?.name !== 'AES-GCM' || alg.length !== 256) throw new BoardCryptoError('weak_key');
}

/** Identifiant d'instance cliente (onglet) : 128 bits aléatoires, en base64url. */
export function newClientId(): string {
    return toBase64(crypto.getRandomValues(new Uint8Array(16))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Tire une BSK et l'emballe par la KEK. La clé rendue n'est pas extractible ; les octets bruts sont effacés
 * dès l'emballage.
 */
export async function createSessionKey(
    kek: CryptoKey, ctx: { fileId: string; sessionId: string; keyVersion: number },
): Promise<{ key: CryptoKey; wrapped: WrappedBoardKey }> {
    assertAes256(kek);
    const raw = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
    try {
        const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
        const ct = new Uint8Array(await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv, additionalData: keyAad(ctx.fileId, ctx.sessionId, ctx.keyVersion) }, kek, raw,
        ));
        const key = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        return { key, wrapped: { keyVersion: ctx.keyVersion, iv: toBase64(iv), ct: toBase64(ct) } };
    } finally {
        raw.fill(0);
    }
}

/** Ouvre la BSK déposée pour cette session. Tout échec est un refus (`bad_key`), jamais un repli. */
export async function openSessionKey(
    kek: CryptoKey, ctx: { fileId: string; sessionId: string }, wrapped: WrappedBoardKey,
): Promise<CryptoKey> {
    assertAes256(kek);
    let raw: Uint8Array | null = null;
    try {
        const iv = fromBase64(wrapped.iv);
        if (iv.length !== IV_BYTES) throw new Error('iv');
        raw = new Uint8Array(await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: iv as BufferSource, additionalData: keyAad(ctx.fileId, ctx.sessionId, wrapped.keyVersion) },
            kek, fromBase64(wrapped.ct) as BufferSource,
        ));
        if (raw.length !== KEY_BYTES) throw new Error('length');
        return await crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    } catch {
        throw new BoardCryptoError('bad_key');
    } finally {
        raw?.fill(0);
    }
}

/** Chiffre un message de l'utilisateur courant. */
export async function sealMessage(
    session: BoardSessionContext, sender: { userId: string; cid: string },
    type: BoardMessageType, seq: number, payload: unknown, to?: string,
): Promise<BoardEnvelope> {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const aad = messageAad(BOARD_MESSAGE_VERSION, session.fileId, session.sessionId, sender.userId, sender.cid, type, seq);
    const ct = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad }, session.key, enc.encode(JSON.stringify(payload)),
    ));
    const body = new Uint8Array(IV_BYTES + ct.length);
    body.set(iv);
    body.set(ct, IV_BYTES);
    return {
        fileId: session.fileId, sessionId: session.sessionId, v: BOARD_MESSAGE_VERSION, type, cid: sender.cid, seq,
        body: toBase64(body), sig: '', ...(to ? { to } : {}),
    };
}

/**
 * Vérifie et déchiffre un message reçu. L'AAD est reconstruite avec le tableau et la session LOCAUX et
 * l'expéditeur annoncé par le serveur : un message d'un autre tableau, d'une autre session, ou dont
 * l'expéditeur a été changé échoue (`bad_message`).
 *
 * Versions : v1 sans signature. v2 = v1 + signature ML-DSA-65 dans `sig`. Une v2 est acceptée (un client
 * plus ancien ne doit pas ignorer un plus récent) : vérifiée si `verifySignature` est fourni (une signature
 * fausse est refusée), sinon traitée avec les seules garanties de la v1, faute de clés d'identité
 * post-quantiques dans Synco aujourd'hui. Au-delà : `unsupported_version`. La v1 reste lue à l'identique.
 */
export async function openMessage(
    session: BoardSessionContext, env: IncomingEnvelope,
    verifySignature?: (senderUserId: string, aad: Uint8Array, body: Uint8Array, sig: Uint8Array) => Promise<boolean>,
): Promise<unknown> {
    if (env.v !== 1 && env.v !== 2) throw new BoardCryptoError('unsupported_version');
    const seq = env.seq ?? '';
    let body: Uint8Array;
    try {
        body = fromBase64(env.body);
    } catch {
        throw new BoardCryptoError('bad_message');
    }
    if (body.length <= IV_BYTES + 16) throw new BoardCryptoError('bad_message');
    const aad = messageAad(env.v, session.fileId, session.sessionId, env.from.userId, env.cid, env.type, seq);
    if (env.v === 1 && env.sig !== '') throw new BoardCryptoError('bad_message');
    if (env.v === 2) {
        if (!env.sig) throw new BoardCryptoError('unsigned');
        if (verifySignature) {
            let sig: Uint8Array;
            try { sig = fromBase64(env.sig); } catch { throw new BoardCryptoError('bad_message'); }
            if (!(await verifySignature(env.from.userId, aad, body, sig))) throw new BoardCryptoError('bad_message');
        }
    }
    let plain: ArrayBuffer;
    try {
        plain = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: body.subarray(0, IV_BYTES) as BufferSource, additionalData: aad as BufferSource },
            session.key, body.subarray(IV_BYTES) as BufferSource,
        );
    } catch {
        throw new BoardCryptoError('bad_message');
    }
    try {
        return JSON.parse(dec.decode(plain));
    } catch {
        throw new BoardCryptoError('bad_message');
    }
}

/**
 * Suivi des `seq` par flux (expéditeur + instance cliente + canal). `strict` : un trou signale des messages
 * perdus (il faut se resynchroniser) ; sinon (curseurs, messages adressés à un seul pair) seul l'ordre compte.
 */
export class SeqTracker {
    private readonly last = new Map<string, number>();

    check(stream: string, seq: number, strict: boolean): 'ok' | 'replay' | 'gap' {
        const prev = this.last.get(stream);
        if (prev !== undefined && seq <= prev) return 'replay';
        // Premier message reçu d'un flux : on prend le train en marche (on a pu arriver en cours de session).
        const gap = strict && prev !== undefined && seq > prev + 1;
        this.last.set(stream, seq);
        return gap ? 'gap' : 'ok';
    }

    reset(): void { this.last.clear(); }
}
