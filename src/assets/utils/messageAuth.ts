import { decryptFromPeer, encryptForPeer, kemUnlocked, messageKeyId, privateSignKey, type SealParams } from './crypto';
import { sign as kemSign } from './kemKey';
import { noteMessageRevision } from './messageRevisions';
import { lookupCreatorSignKey, predatesIdentity, readPinnedSignKey, verifyWithSignKeys, type SignatureTrust } from './keyTrust';
import {
    dmAadV3, dmSignedV3, formatD3Nonce, formatM3Iv, isD3Nonce, isM3Iv, isRt1Author, parseD3Nonce, parseM3Iv, rt1DelegationOf, threadAadV3,
    threadSignedV3, verifyTextDeclaration, type DeclarationSignerTrust, type ParsedM3, type TextUnverifiedReason,
} from './agentMessage';
import {
    MESSAGE_DOMAIN, d4Aad, d4Signed, d5Aad, d5Signed, formatD4, formatD5, formatM4, formatM5, isD4Nonce, isD5Nonce, isM4Iv, isM5Iv,
    m4Aad, m4Signed, m5Aad, m5Signed, parseD4, parseD5, parseM4, parseM5,
} from './msgV5';
import { verifyV5Message } from './msgV5Reader';
import { verifyIdentitySignature } from './identitySig';

/**
 * Messages de salon authentifiés, format v2 (audit FC7 §1-2).
 *
 * Le contenu reste chiffré avec la clé du salon, mais :
 * - l'AAD d'AES-GCM lie le chiffré au salon, à l'expéditeur et à un identifiant de message tiré par
 *   le client (le serveur ne peut plus réattribuer, déplacer ou rejouer un message sous un autre
 *   contexte) ;
 * - le chiffré et son contexte sont signés avec la clé d'identité ECDSA P-256 de l'expéditeur
 *   (FC4 §2), vérifiée contre la clé épinglée (TOFU) : un autre membre, qui détient pourtant la
 *   clé du salon, ne peut plus se faire passer pour lui.
 *
 * Aucune colonne ni route à changer : tout voyage dans le champ `iv` du message, que l'API traite
 * comme opaque. Un `iv` ancien (base64 seul) reste lu comme avant, sans garantie d'origine.
 *
 *   v2 : "m2." + ivB64 + "." + clientMsgId + "." + signatureB64 (vide si l'expéditeur n'a pas de clé de signature)
 *        [+ "." + rev pour une édition : compteur croissant, dans l'AAD et la signature ; absent = 0]
 */

const V2_PREFIX = 'm2.';
const enc = new TextEncoder();
const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

/** legacy : ancien format, sans garantie · unsigned : v2 sans signature exploitable · verified · invalid : signature fausse, rejeu ou clé de signature changée. */
export type MessageAuthState = 'legacy' | 'unsigned' | 'verified' | 'invalid';

export class MessageAuthError extends Error {
    constructor(message?: string) {
        super(message);
        this.name = 'MessageAuthError';
    }
}

interface ParsedIv { iv: string; clientMsgId: string; signature: string; rev: number }

function parseRev(raw: string | undefined): number {
    if (raw === undefined) return 0;
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n < 1) throw new MessageAuthError('Invalid revision');
    return n;
}

const revSuffix = (rev: number) => (rev > 0 ? `|rev:${rev}` : '');

/** Format authentifié : `m2` (humain), `m3` (écrit par l'agent, 12 §4.3) ou `m4` (E2EE v5, D27). */
export const isAuthenticatedIv = (ivField: string | null | undefined): boolean => !!ivField && (ivField.startsWith(V2_PREFIX) || isM3Iv(ivField) || isM4Iv(ivField) || isM5Iv(ivField));

/** Message de salon rédigé par l'IA (`m3`, ou `m5` en v5, D31) : une édition garde cette mention. */
export const isAgentIv = (ivField: string | null | undefined): boolean => isM3Iv(ivField ?? '') || isM5Iv(ivField);

export function parseAuthenticatedIv(ivField: string): ParsedIv {
    const parts = ivField.slice(V2_PREFIX.length).split('.');
    if (parts.length < 3 || parts.length > 4 || !parts[0] || !parts[1]) throw new MessageAuthError('Invalid v2 message iv');
    return { iv: parts[0], clientMsgId: parts[1], signature: parts[2] ?? '', rev: parseRev(parts[3]) };
}

/**
 * Clé de signature à utiliser pour `senderId` : la clé déjà épinglée localement prime sur l'annuaire
 * des membres (fourni par le serveur, qui pourrait omettre la clé pour faire passer un message
 * signé pour « non vérifiable »).
 */
async function senderSignKey(senderId: string): Promise<string | null> {
    return (await readPinnedSignKey(senderId)) ?? lookupCreatorSignKey(senderId);
}

const aad = (threadId: string, senderId: string, clientMsgId: string, rev = 0) =>
    enc.encode(`synco-msg-v2|${threadId}|${senderId}|${clientMsgId}${revSuffix(rev)}`);

const signedBytes = (threadId: string, senderId: string, clientMsgId: string, ivB64: string, ciphertextB64: string, rev = 0) =>
    enc.encode(`synco-sig-v1|thread|${threadId}|${senderId}|${clientMsgId}|${ivB64}|${ciphertextB64}${revSuffix(rev)}`);

export interface MessageContext {
    threadId: string;
    senderId: string;
    /** Lecture d'un `m3` `rt1:` (12 §10.7) : org du salon et identité du message, pour la déclaration du texte. */
    reader?: ThreadReaderContext;
    /** Date du message (serveur) : un `m4` signé par une clé révoquée n'est valide qu'avant sa révocation (D28) ; cf. aussi predatesIdentity. */
    createdAt?: string | number | Date;
}

/**
 * Chiffre un message de salon au format v2. `clientMsgId` : à reprendre de l'original pour une
 * édition ; sinon un nouvel identifiant est tiré.
 */
export async function encryptThreadMessageV2(
    text: string,
    threadKey: CryptoKey,
    ctx: MessageContext,
    clientMsgId: string = crypto.randomUUID(),
    rev = 0
): Promise<{ ciphertext: string; iv: string }> {
    const ivBytes = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: ivBytes, additionalData: aad(ctx.threadId, ctx.senderId, clientMsgId, rev) },
        threadKey,
        enc.encode(text)
    ));
    const ciphertext = toB64(ct);
    const ivB64 = toB64(ivBytes);

    let signature = '';
    if (privateSignKey.value) {
        const sig = await crypto.subtle.sign(
            { name: 'ECDSA', hash: 'SHA-256' },
            privateSignKey.value,
            signedBytes(ctx.threadId, ctx.senderId, clientMsgId, ivB64, ciphertext, rev) as BufferSource
        );
        signature = toB64(new Uint8Array(sig));
    }
    return { ciphertext, iv: `${V2_PREFIX}${ivB64}.${clientMsgId}.${signature}${rev > 0 ? `.${rev}` : ''}` };
}

const safeM3 = (ivField: string): ParsedM3 | null => {
    try { return parseM3Iv(ivField); } catch { return null; }
};

const safeM4 = (ivField: string) => {
    try { return parseM4(ivField); } catch { return null; }
};

const safeM5 = (ivField: string) => {
    try { return parseM5(ivField); } catch { return null; }
};

/** Identifiant de message à reprendre pour une édition ; undefined si le message est ancien. */
export const clientMsgIdOf = (ivField: string | null | undefined): string | undefined => {
    if (!ivField) return undefined;
    if (isM3Iv(ivField)) return safeM3(ivField)?.clientMsgId;
    if (isM4Iv(ivField)) return safeM4(ivField)?.clientMsgId;
    if (isM5Iv(ivField)) return safeM5(ivField)?.clientMsgId;
    return ivField.startsWith(V2_PREFIX) ? parseAuthenticatedIv(ivField).clientMsgId : undefined;
};

/** Révision d'un message v2 / v3 (0 = jamais édité), pour calculer la suivante lors d'une édition. */
export const revisionOf = (ivField: string | null | undefined): number => {
    if (!ivField) return 0;
    if (isM3Iv(ivField)) return safeM3(ivField)?.rev ?? 0;
    if (isM4Iv(ivField)) return safeM4(ivField)?.rev ?? 0;
    if (isM5Iv(ivField)) return safeM5(ivField)?.rev ?? 0;
    return ivField.startsWith(V2_PREFIX) ? parseAuthenticatedIv(ivField).rev : 0;
};

/**
 * Clé épinglée, anciennes clés prouvées, puis anciennes clés désignées par la chaîne de transitions
 * (cf. verifyWithSignKeys) : un message signé avant un renouvellement de clés de son expéditeur reste
 * affiché. Une signature qu'aucune de ces clés ne valide reste 'invalid' (message masqué), sauf pour un message antérieur
 * à l'identité actuelle de l'expéditeur (compte réinitialisé) : affiché, jamais comme vérifié.
 */
const AUTH_BY_TRUST: Record<SignatureTrust, MessageAuthState> = {
    trusted: 'verified',
    history: 'unsigned', // ancienne clé sans preuve locale : affiché, mais pas comme vérifié
    unknown: 'unsigned',
    none: 'invalid',
};

async function verifySenderSignature(senderId: string, signatureB64: string, signed: Uint8Array, createdAt?: string | number | Date): Promise<MessageAuthState> {
    const refused = (): MessageAuthState => predatesIdentity(senderId, createdAt) ? 'unsigned' : 'invalid';
    const signKeyJwk = await senderSignKey(senderId);
    // Pas de signature alors que l'expéditeur a une clé d'identité : signature retirée.
    if (!signatureB64) return signKeyJwk ? refused() : 'unsigned';
    if (!signKeyJwk) return 'unsigned'; // clé d'identité introuvable localement : non vérifiable
    try {
        const trust = await verifyWithSignKeys(senderId, lookupCreatorSignKey(senderId), async (jwk) => {
            const key = await crypto.subtle.importKey('jwk', JSON.parse(jwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
            return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64(signatureB64) as BufferSource, signed as BufferSource);
        });
        return trust === 'none' ? refused() : AUTH_BY_TRUST[trust];
    } catch {
        return 'invalid';
    }
}

async function verifySignature(parsed: ParsedIv, ctx: MessageContext, ciphertextB64: string): Promise<MessageAuthState> {
    return verifySenderSignature(
        ctx.senderId,
        parsed.signature,
        signedBytes(ctx.threadId, ctx.senderId, parsed.clientMsgId, parsed.iv, ciphertextB64, parsed.rev),
        ctx.createdAt
    );
}

/**
 * Déchiffre un message v2 et évalue son authenticité. Lève si l'AAD ne correspond pas (message
 * déplacé ou réattribué). `replayed` : ce message répète l'identifiant d'un message plus ancien
 * (cf. findReplayedMessages) ; il est alors 'invalid'.
 */
export async function decryptThreadMessageV2(
    ciphertextB64: string,
    ivField: string,
    threadKey: CryptoKey,
    ctx: MessageContext,
    replayed = false
): Promise<{ text: string; auth: MessageAuthState; agent?: AgentMark }> {
    if (isM3Iv(ivField)) return decryptThreadMessageV3(ciphertextB64, ivField, threadKey, ctx, replayed);
    if (isM4Iv(ivField)) return decryptThreadMessageV4(ciphertextB64, ivField, threadKey, ctx, replayed);
    if (isM5Iv(ivField)) return decryptThreadMessageV5(ciphertextB64, ivField, threadKey, ctx, replayed);
    const parsed = parseAuthenticatedIv(ivField);
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(parsed.iv), additionalData: aad(ctx.threadId, ctx.senderId, parsed.clientMsgId, parsed.rev) },
        threadKey,
        fromB64(ciphertextB64)
    );
    let auth = replayed ? 'invalid' : await verifySignature(parsed, ctx, ciphertextB64);
    // Version plus ancienne que la dernière éditée déjà vue : retour en arrière imposé par le serveur.
    if (auth !== 'invalid' && !await noteMessageRevision(`thread|${ctx.threadId}|${ctx.senderId}|${parsed.clientMsgId}`, parsed.rev)) auth = 'invalid';
    return { text: new TextDecoder().decode(plain), auth };
}

/**
 * `m4` (E2EE v5, D27) : chiffré avec la clé du salon, AAD liée au `mkid`, signé par la clé de messages
 * ML-DSA-44 de l'appareil, certifiée par l'identité ML-DSA-87 de l'expéditeur (msgV5Reader).
 */
async function decryptThreadMessageV4(
    ciphertextB64: string,
    ivField: string,
    threadKey: CryptoKey,
    ctx: MessageContext,
    replayed: boolean
): Promise<{ text: string; auth: MessageAuthState }> {
    const p = parseM4(ivField);
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(p.iv), additionalData: m4Aad(ctx.threadId, ctx.senderId, p.clientMsgId, p.mkid, p.rev) as BufferSource },
        threadKey,
        fromB64(ciphertextB64)
    );
    let auth: MessageAuthState = replayed
        ? 'invalid'
        : await verifyV5Message(ctx.senderId, p.mkid, p.signature, m4Signed(ctx.threadId, ctx.senderId, p.clientMsgId, p.mkid, p.iv, ciphertextB64, p.rev), ctx.createdAt);
    if (auth !== 'invalid' && !await noteMessageRevision(`thread|${ctx.threadId}|${ctx.senderId}|${p.clientMsgId}`, p.rev)) auth = 'invalid';
    return { text: new TextDecoder().decode(plain), auth };
}

/** `m5` (D31) : comme `m4`, avec l'auteur `ai` lié à l'AAD et à la signature ; affiché « avec Synco AI ». */
async function decryptThreadMessageV5(
    ciphertextB64: string,
    ivField: string,
    threadKey: CryptoKey,
    ctx: MessageContext,
    replayed: boolean
): Promise<{ text: string; auth: MessageAuthState; agent: AgentMark }> {
    const p = parseM5(ivField);
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(p.iv), additionalData: m5Aad(ctx.threadId, ctx.senderId, p.clientMsgId, p.author, p.mkid, p.rev) as BufferSource },
        threadKey,
        fromB64(ciphertextB64)
    );
    let auth: MessageAuthState = replayed
        ? 'invalid'
        : await verifyV5Message(ctx.senderId, p.mkid, p.signature, m5Signed(ctx.threadId, ctx.senderId, p.clientMsgId, p.author, p.mkid, p.iv, ciphertextB64, p.rev), ctx.createdAt);
    if (auth !== 'invalid' && !await noteMessageRevision(`thread|${ctx.threadId}|${ctx.senderId}|${p.clientMsgId}`, p.rev)) auth = 'invalid';
    return { text: new TextDecoder().decode(plain), auth, agent: { author: 'ai' } };
}

// ---------------------------------------------------------------------------
// Écriture v5 : m4 / d4 (humain) et m5 / d5 (rédigé par l'IA), D27 et D31
// ---------------------------------------------------------------------------
//
// Signés par la clé de messages ML-DSA-44 de l'appareil (Worker de clé, D17), dont le certificat `mkc1`
// est publié (crypto.messageKeyId). Le `mkid` entre dans l'AAD : il est lu AVANT de chiffrer.

function requireMessageKeyId(): string {
    const mkid = messageKeyId.value;
    if (!mkid) throw new MessageAuthError('Clé de messages indisponible');
    return mkid;
}

const signWithMessageKey = async (bytes: Uint8Array): Promise<string> => toB64(await kemSign('message', bytes, MESSAGE_DOMAIN));

async function aesEncrypt(key: CryptoKey, aadBytes: Uint8Array, text: string): Promise<{ ivB64: string; ciphertext: string }> {
    const ivBytes = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivBytes, additionalData: aadBytes as BufferSource }, key, enc.encode(text)));
    return { ivB64: toB64(ivBytes), ciphertext: toB64(ct) };
}

/** Message de salon `m4` (compte v5). */
export async function encryptThreadMessageV4(
    text: string, threadKey: CryptoKey, ctx: MessageContext, clientMsgId: string = crypto.randomUUID(), rev = 0
): Promise<{ ciphertext: string; iv: string }> {
    const mkid = requireMessageKeyId();
    const { ivB64, ciphertext } = await aesEncrypt(threadKey, m4Aad(ctx.threadId, ctx.senderId, clientMsgId, mkid, rev), text);
    const signature = await signWithMessageKey(m4Signed(ctx.threadId, ctx.senderId, clientMsgId, mkid, ivB64, ciphertext, rev));
    return { ciphertext, iv: formatM4({ iv: ivB64, clientMsgId, mkid, signature, rev }) };
}

/** Message de salon rédigé par l'IA, `m5` (compte v5, D31). */
export async function encryptThreadMessageV5(
    text: string, threadKey: CryptoKey, ctx: MessageContext, clientMsgId: string = crypto.randomUUID(), rev = 0
): Promise<{ ciphertext: string; iv: string }> {
    const mkid = requireMessageKeyId();
    const { ivB64, ciphertext } = await aesEncrypt(threadKey, m5Aad(ctx.threadId, ctx.senderId, clientMsgId, 'ai', mkid, rev), text);
    const signature = await signWithMessageKey(m5Signed(ctx.threadId, ctx.senderId, clientMsgId, 'ai', mkid, ivB64, ciphertext, rev));
    return { ciphertext, iv: formatM5({ iv: ivB64, clientMsgId, author: 'ai', mkid, signature, rev }) };
}

/** Clé de conversation courante d'un MP (version k) ; dmCrypto.getDMConversationKey par défaut. */
export type DmCurrentKey = (peerId: string) => Promise<{ key: CryptoKey; version: number }>;
const defaultDmCurrentKey: DmCurrentKey = async (peerId) => (await import('./dmCrypto')).getDMConversationKey(peerId);

/** MP `d4` (compte v5, D18, D27) : chiffré avec la clé de conversation, sans clé par message. `iv` va dans `nonce`. */
export async function encryptDmV4(
    text: string, ctx: DmContext, clientMsgId: string = crypto.randomUUID(), rev = 0, currentKey: DmCurrentKey = defaultDmCurrentKey
): Promise<{ ciphertext: string; iv: string }> {
    const mkid = requireMessageKeyId();
    const { key, version: k } = await currentKey(ctx.recipientId);
    const { ivB64, ciphertext } = await aesEncrypt(key, d4Aad(ctx.senderId, ctx.recipientId, clientMsgId, k, mkid, rev), text);
    const signature = await signWithMessageKey(d4Signed(ctx.senderId, ctx.recipientId, clientMsgId, k, mkid, ivB64, ciphertext, rev));
    return { ciphertext, iv: formatD4({ iv: ivB64, clientMsgId, k, mkid, signature, rev }) };
}

/** MP rédigé par l'IA, `d5` (compte v5, D31). */
export async function encryptDmV5(
    text: string, ctx: DmContext, clientMsgId: string = crypto.randomUUID(), rev = 0, currentKey: DmCurrentKey = defaultDmCurrentKey
): Promise<{ ciphertext: string; iv: string }> {
    const mkid = requireMessageKeyId();
    const { key, version: k } = await currentKey(ctx.recipientId);
    const { ivB64, ciphertext } = await aesEncrypt(key, d5Aad(ctx.senderId, ctx.recipientId, clientMsgId, k, 'ai', mkid, rev), text);
    const signature = await signWithMessageKey(d5Signed(ctx.senderId, ctx.recipientId, clientMsgId, k, 'ai', mkid, ivB64, ciphertext, rev));
    return { ciphertext, iv: formatD5({ iv: ivB64, clientMsgId, k, author: 'ai', mkid, signature, rev }) };
}

/** Le compte de la session écrit-il en v5 (identité ML-KEM + ML-DSA dans le Worker) ? */
export const writesV5 = (): boolean => kemUnlocked.value;

/** Message de salon à envoyer : `m4` pour un compte v5, `m2` sinon. */
export const encryptThreadMessage = (text: string, threadKey: CryptoKey, ctx: MessageContext, clientMsgId?: string, rev = 0) =>
    (writesV5() ? encryptThreadMessageV4 : encryptThreadMessageV2)(text, threadKey, ctx, clientMsgId, rev);

/** Message de salon rédigé par l'IA : `m5` pour un compte v5, `m3` sinon. */
export const encryptAgentThreadMessage = (text: string, threadKey: CryptoKey, ctx: MessageContext, clientMsgId?: string, rev = 0) =>
    (writesV5() ? encryptThreadMessageV5 : encryptThreadMessageV3)(text, threadKey, ctx, clientMsgId, rev);

/** Champs d'un MP à envoyer ; `encryptedAesKey` / `selfEncryptedAesKey` absents pour un `d4` / `d5`. */
export interface EncryptedDm { ciphertext: string; iv: string; encryptedAesKey?: string; selfEncryptedAesKey?: string }

/**
 * MP à envoyer : `d4` (clé de conversation) pour un compte v5, `d2` (clé par message scellée pour le
 * destinataire et pour soi) sinon. `peerPublicKeyJWK` doit être la clé épinglée du destinataire.
 */
export async function encryptDm(
    text: string, peerPublicKeyJWK: string, myPublicKeyJWK: string | object | undefined, ctx: DmContext, clientMsgId?: string, rev = 0
): Promise<EncryptedDm> {
    if (writesV5()) return encryptDmV4(text, ctx, clientMsgId, rev);
    return encryptDmV2(text, peerPublicKeyJWK, myPublicKeyJWK, ctx, clientMsgId, rev);
}

/** MP rédigé par l'IA : `d5` pour un compte v5, `d3` sinon. */
export async function encryptAgentDm(
    text: string, peerPublicKeyJWK: string, myPublicKeyJWK: string | object | undefined, ctx: DmContext, clientMsgId?: string, rev = 0
): Promise<EncryptedDm> {
    if (writesV5()) return encryptDmV5(text, ctx, clientMsgId, rev);
    return encryptDmV3(text, peerPublicKeyJWK, myPublicKeyJWK, ctx, clientMsgId, rev);
}

/**
 * Ids des messages qui rejouent l'identifiant d'un message PLUS ANCIEN de la liste (même salon,
 * même expéditeur). Le plus ancien reste valide. Calculé avant le déchiffrement, qui est parallèle.
 */
export function findReplayedMessages(msgs: Array<{ id: string; threadId: string; senderId: string | null; iv: string | null; createdAt: string | Date }>): Set<string> {
    const replayed = new Set<string>();
    const seen = new Set<string>();
    const ordered = [...msgs].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    for (const m of ordered) {
        const cid = clientMsgIdOf(m.iv);
        if (!cid) continue;
        const key = `${m.threadId}|${m.senderId}|${cid}`;
        if (seen.has(key)) replayed.add(m.id);
        else seen.add(key);
    }
    return replayed;
}


// ---------------------------------------------------------------------------
// Messages privés (DM), format v2 — audit FC7 §1-2
// ---------------------------------------------------------------------------
//
// Le DM est chiffré pour le destinataire (RSA-OAEP + AES-GCM) sans qu'aucune clé de l'expéditeur
// n'intervienne : n'importe qui peut en fabriquer un. Le format v2 ajoute au champ `nonce` (opaque
// pour l'API) un identifiant de message et une signature ECDSA de l'expéditeur ; l'AAD d'AES-GCM
// lie le chiffré à (expéditeur, destinataire, identifiant). Les clés AES emballées font partie des
// octets signés.
//
//   "d2." + ivB64 + "." + clientMsgId + "." + signatureB64

const DM_V2_PREFIX = 'd2.';

export interface DmContext {
    senderId: string;
    recipientId: string;
    /** Date du MP (serveur), pour la règle de révocation d'un `d4` (D28). */
    createdAt?: string | number | Date;
}

/** Clé de conversation de version k d'un MP `d4` (dmCrypto.getDMConversationKeyAt, injectable pour les tests). */
export type DmKeyAt = (version: number) => Promise<CryptoKey>;

/** Contexte du scellé de la clé par message d'un MP `d2`/`d3` (D30) : même valeur pour les deux copies. */
export const dmMessageSeal = (ctx: DmContext): SealParams => ({ ctx: `msg:${ctx.senderId}:${ctx.recipientId}`, version: 0 });

export const isAuthenticatedDmNonce = (nonce: string | null | undefined): boolean => !!nonce && (nonce.startsWith(DM_V2_PREFIX) || isD3Nonce(nonce) || isD4Nonce(nonce) || isD5Nonce(nonce));

/** MP v5 (`d4`, `d5`) : chiffré avec la clé de conversation, sans clé AES par message (encryptedAesKey absent). */
export const isConversationKeyDm = (nonce: string | null | undefined): boolean => isD4Nonce(nonce) || isD5Nonce(nonce);

/** MP rédigé par l'IA (`d3`, ou `d5` en v5) : une édition garde cette mention. */
export const isAgentDmNonce = (nonce: string | null | undefined): boolean => isD3Nonce(nonce ?? '') || isD5Nonce(nonce);

function parseDmNonce(nonce: string): ParsedIv {
    const parts = nonce.slice(DM_V2_PREFIX.length).split('.');
    if (parts.length < 3 || parts.length > 4 || !parts[0] || !parts[1]) throw new MessageAuthError('Invalid v2 DM nonce');
    return { iv: parts[0], clientMsgId: parts[1], signature: parts[2] ?? '', rev: parseRev(parts[3]) };
}

const safeD3 = (nonce: string) => {
    try { return parseD3Nonce(nonce); } catch { return null; }
};

const safeD4 = (nonce: string) => {
    try { return parseD4(nonce); } catch { return null; }
};

const safeD5 = (nonce: string) => {
    try { return parseD5(nonce); } catch { return null; }
};

export const dmClientMsgIdOf = (nonce: string | null | undefined): string | undefined => {
    if (!nonce) return undefined;
    if (isD3Nonce(nonce)) return safeD3(nonce)?.clientMsgId;
    if (isD4Nonce(nonce)) return safeD4(nonce)?.clientMsgId;
    if (isD5Nonce(nonce)) return safeD5(nonce)?.clientMsgId;
    return nonce.startsWith(DM_V2_PREFIX) ? parseDmNonce(nonce).clientMsgId : undefined;
};

export const dmRevisionOf = (nonce: string | null | undefined): number => {
    if (!nonce) return 0;
    if (isD3Nonce(nonce)) return safeD3(nonce)?.rev ?? 0;
    if (isD4Nonce(nonce)) return safeD4(nonce)?.rev ?? 0;
    if (isD5Nonce(nonce)) return safeD5(nonce)?.rev ?? 0;
    return nonce.startsWith(DM_V2_PREFIX) ? parseDmNonce(nonce).rev : 0;
};

const dmAad = (ctx: DmContext, clientMsgId: string, rev = 0) =>
    enc.encode(`synco-dm-v2|${ctx.senderId}|${ctx.recipientId}|${clientMsgId}${revSuffix(rev)}`);

const dmSignedBytes = (ctx: DmContext, clientMsgId: string, ivB64: string, ciphertext: string, encryptedAesKey: string, selfEncryptedAesKey: string, rev = 0) =>
    enc.encode(`synco-sig-v1|dm|${ctx.senderId}|${ctx.recipientId}|${clientMsgId}|${ivB64}|${ciphertext}|${encryptedAesKey}|${selfEncryptedAesKey}${revSuffix(rev)}`);

/** Chiffre un DM au format v2. `iv` du résultat est à envoyer dans le champ `nonce`. */
export async function encryptDmV2(
    text: string,
    peerPublicKeyJWK: string,
    myPublicKeyJWK: string | object | undefined,
    ctx: DmContext,
    clientMsgId: string = crypto.randomUUID(),
    rev = 0
) {
    const r = await encryptForPeer(text, peerPublicKeyJWK, dmMessageSeal(ctx), myPublicKeyJWK, dmAad(ctx, clientMsgId, rev));
    let signature = '';
    if (privateSignKey.value) {
        const sig = await crypto.subtle.sign(
            { name: 'ECDSA', hash: 'SHA-256' },
            privateSignKey.value,
            dmSignedBytes(ctx, clientMsgId, r.iv, r.ciphertext, r.encryptedAesKey, r.selfEncryptedAesKey ?? '', rev) as BufferSource
        );
        signature = toB64(new Uint8Array(sig));
    }
    return { ...r, iv: `${DM_V2_PREFIX}${r.iv}.${clientMsgId}.${signature}${rev > 0 ? `.${rev}` : ''}` };
}

async function verifyDmSignature(
    parsed: ParsedIv, ctx: DmContext, ciphertext: string, encryptedAesKey: string, selfEncryptedAesKey: string
): Promise<MessageAuthState> {
    return verifySenderSignature(
        ctx.senderId,
        parsed.signature,
        dmSignedBytes(ctx, parsed.clientMsgId, parsed.iv, ciphertext, encryptedAesKey, selfEncryptedAesKey, parsed.rev),
        ctx.createdAt
    );
}

/**
 * Déchiffre un DM v2 avec `aesKeyForMe` (la clé AES emballée pour moi : `encryptedAesKey` si je suis
 * le destinataire, `selfEncryptedAesKey` si j'en suis l'expéditeur). Lève si le chiffré a été
 * réattribué ou déplacé. `replayed` : cf. findReplayedDms. Un `d4` (v5) se déchiffre avec la clé de
 * conversation de sa version, obtenue par `dmKeyAt` (`aesKeyForMe` est alors ignoré).
 */
export async function decryptDmV2(
    msg: { content: string; nonce: string; encryptedAesKey: string | null | undefined; selfEncryptedAesKey: string | null | undefined },
    aesKeyForMe: string | null | undefined,
    myPrivateKey: CryptoKey | null,
    ctx: DmContext,
    replayed = false,
    dmKeyAt?: DmKeyAt
): Promise<{ text: string; auth: MessageAuthState; agent?: AgentMark }> {
    if (isD4Nonce(msg.nonce) || isD5Nonce(msg.nonce)) {
        if (!dmKeyAt) throw new MessageAuthError('DM conversation key unavailable');
        return isD5Nonce(msg.nonce) ? decryptDmV5(msg, ctx, dmKeyAt, replayed) : decryptDmV4(msg, ctx, dmKeyAt, replayed);
    }
    if (!aesKeyForMe) throw new MessageAuthError('DM message key missing');
    if (isD3Nonce(msg.nonce)) return decryptDmV3(msg, aesKeyForMe, myPrivateKey, ctx, replayed);
    const parsed = parseDmNonce(msg.nonce);
    const text = await decryptFromPeer(msg.content, aesKeyForMe, parsed.iv, myPrivateKey, dmMessageSeal(ctx), dmAad(ctx, parsed.clientMsgId, parsed.rev));
    let auth: MessageAuthState = replayed
        ? 'invalid'
        : await verifyDmSignature(parsed, ctx, msg.content, msg.encryptedAesKey ?? '', msg.selfEncryptedAesKey ?? '');
    if (auth !== 'invalid' && !await noteMessageRevision(`dm|${ctx.senderId}|${ctx.recipientId}|${parsed.clientMsgId}`, parsed.rev)) auth = 'invalid';
    return { text, auth };
}

/**
 * `d4` (E2EE v5, D27) : chiffré avec la clé de conversation de version k, AAD liée à (expéditeur,
 * destinataire, identifiant, k, mkid), signé par la clé de messages certifiée de l'expéditeur.
 */
async function decryptDmV4(
    msg: { content: string; nonce: string },
    ctx: DmContext,
    dmKeyAt: DmKeyAt,
    replayed: boolean
): Promise<{ text: string; auth: MessageAuthState }> {
    const p = parseD4(msg.nonce);
    const key = await dmKeyAt(p.k);
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(p.iv), additionalData: d4Aad(ctx.senderId, ctx.recipientId, p.clientMsgId, p.k, p.mkid, p.rev) as BufferSource },
        key,
        fromB64(msg.content)
    );
    let auth: MessageAuthState = replayed
        ? 'invalid'
        : await verifyV5Message(ctx.senderId, p.mkid, p.signature, d4Signed(ctx.senderId, ctx.recipientId, p.clientMsgId, p.k, p.mkid, p.iv, msg.content, p.rev), ctx.createdAt);
    if (auth !== 'invalid' && !await noteMessageRevision(`dm|${ctx.senderId}|${ctx.recipientId}|${p.clientMsgId}`, p.rev)) auth = 'invalid';
    return { text: new TextDecoder().decode(plain), auth };
}

/** `d5` (D31) : comme `d4`, avec l'auteur `ai` lié à l'AAD et à la signature. */
async function decryptDmV5(
    msg: { content: string; nonce: string },
    ctx: DmContext,
    dmKeyAt: DmKeyAt,
    replayed: boolean
): Promise<{ text: string; auth: MessageAuthState; agent: AgentMark }> {
    const p = parseD5(msg.nonce);
    const key = await dmKeyAt(p.k);
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(p.iv), additionalData: d5Aad(ctx.senderId, ctx.recipientId, p.clientMsgId, p.k, p.author, p.mkid, p.rev) as BufferSource },
        key,
        fromB64(msg.content)
    );
    let auth: MessageAuthState = replayed
        ? 'invalid'
        : await verifyV5Message(ctx.senderId, p.mkid, p.signature, d5Signed(ctx.senderId, ctx.recipientId, p.clientMsgId, p.k, p.author, p.mkid, p.iv, msg.content, p.rev), ctx.createdAt);
    if (auth !== 'invalid' && !await noteMessageRevision(`dm|${ctx.senderId}|${ctx.recipientId}|${p.clientMsgId}`, p.rev)) auth = 'invalid';
    return { text: new TextDecoder().decode(plain), auth, agent: { author: 'ai' } };
}

/** Ids des DM qui rejouent l'identifiant d'un DM plus ancien de la liste (le plus ancien reste valide). */
export function findReplayedDms(msgs: Array<{ id: string; senderId: string; recipientId: string; nonce: string | null; createdAt: string | Date }>): Set<string> {
    const replayed = new Set<string>();
    const seen = new Set<string>();
    const ordered = [...msgs].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    for (const m of ordered) {
        const cid = dmClientMsgIdOf(m.nonce);
        if (!cid) continue;
        const key = `${m.senderId}|${m.recipientId}|${cid}`;
        if (seen.has(key)) replayed.add(m.id);
        else seen.add(key);
    }
    return replayed;
}


// ---------------------------------------------------------------------------
// Messages écrits par l'agent : formats m3 (salon) et d3 (MP), 12 §4.3 et §10.7 (L15f, PC88, PC94)
// ---------------------------------------------------------------------------
//
// Mention « avec Synco AI » portée par un champ AUTHENTIFIÉ (`author`) : le serveur ne peut ni l'ôter ni
// l'ajouter sans casser la signature. N'est écrit QUE pour un message écrit par l'agent (ou la révision d'un
// message m3) ; un message écrit à la main reste m2 / d2. Octets exacts : agentMessage.ts (vecteurs message-v3.json).

/** Ce que l'interface affiche sous un message de l'agent. */
export type AgentMark =
    | { author: 'ai' }
    | {
        author: 'rt1';
        delegationId: string;
        /** Déclaration du texte (12 §10.7) : `text_unverified` → avertissement « Texte non confirmé par <nom> ». */
        text: 'text_verified' | 'text_unverified';
        /** Raison interne (journal, détails) ; jamais affichée telle quelle. */
        reason?: TextUnverifiedReason;
        /** Action du plan de la déclaration, pour la détection du rejeu sur la fenêtre chargée (étape 8). */
        action?: { planId: string; n: number };
    };

/**
 * Vérification d'un auteur `rt1:` (12 §4.3 : mandat de la délégation, certificat, signature `csk`). Branchée par
 * l'app quand le mandat est vérifiable ; SANS vérificateur, l'état est `invalid` (le message est masqué, comme toute
 * origine non vérifiée). La déclaration du texte signée par l'utilisateur est contrôlée ensuite.
 */
export type Rt1AuthorVerifier = (input: {
    delegationId: string;
    senderId: string;
    threadId: string;
    /** Org du salon (contexte du lecteur) ; `null` : le vérificateur la cherche dans l'annuaire local. */
    orgId: string | null;
    signed: Uint8Array;
    signature: Uint8Array;
}) => Promise<'verified' | 'unsigned' | 'invalid'>;

let rt1Verifier: Rt1AuthorVerifier | null = null;
export const setRt1AuthorVerifier = (v: Rt1AuthorVerifier | null): void => { rt1Verifier = v; };

/** Contexte du lecteur pour la déclaration du texte : org du salon et identité du message. */
export interface ThreadReaderContext { orgId: string; messageId: string; replyToId: string | null }

async function signOrThrow(bytes: string): Promise<string> {
    // Un message de l'agent est toujours signé : une signature vide le rendrait `invalid` (12 §4.3).
    if (!privateSignKey.value) throw new MessageAuthError('Clé de signature indisponible');
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateSignKey.value, enc.encode(bytes) as BufferSource);
    return toB64(new Uint8Array(sig));
}

/**
 * Chiffre un message de salon écrit par l'agent (`m3`, auteur `ai`), envoyé par l'appareil et signé par la clé
 * d'identité de l'utilisateur. `rev` toujours écrit (0 = original) ; pour une révision, reprendre `clientMsgId`.
 */
export async function encryptThreadMessageV3(
    text: string,
    threadKey: CryptoKey,
    ctx: MessageContext,
    clientMsgId: string = crypto.randomUUID(),
    rev = 0
): Promise<{ ciphertext: string; iv: string }> {
    const ivBytes = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: ivBytes, additionalData: enc.encode(threadAadV3(ctx.threadId, ctx.senderId, clientMsgId, 'ai', rev)) },
        threadKey,
        enc.encode(text)
    ));
    const ciphertext = toB64(ct);
    const ivB64 = toB64(ivBytes);
    const signature = await signOrThrow(threadSignedV3(ctx.threadId, ctx.senderId, clientMsgId, 'ai', ivB64, ciphertext, rev));
    return { ciphertext, iv: formatM3Iv({ iv: ivB64, clientMsgId, author: 'ai', signature, rev }) };
}

/** Lecteur de la déclaration : clés de signature servies de l'expéditeur (`unavailable` si aucune). */
async function declarationSigner(senderId: string, bytes: Uint8Array, signature: Uint8Array): Promise<DeclarationSignerTrust> {
    const served = lookupCreatorSignKey(senderId);
    if (!served && !(await readPinnedSignKey(senderId))) return 'unavailable';
    try {
        // Identité v4 : ECDSA P-256 ; v5 : ML-DSA-87 au domaine `synco-e5-text-decl` (D29).
        const trust = await verifyWithSignKeys(senderId, served, (jwk) => verifyIdentitySignature(jwk, toB64(signature), bytes, 'textDecl'));
        return trust === 'unknown' ? 'unavailable' : trust;
    } catch {
        return 'none';
    }
}

/** Ordre des états, du plus fort au plus faible ; le plus faible des deux l'emporte. */
const weaker = (a: MessageAuthState, b: MessageAuthState): MessageAuthState => {
    const rank: Record<MessageAuthState, number> = { verified: 0, unsigned: 1, legacy: 2, invalid: 3 };
    return rank[a] >= rank[b] ? a : b;
};

/**
 * Déchiffre un `m3` et évalue son authenticité (12 §4.3) puis, pour un auteur `rt1:`, la déclaration du texte
 * (12 §10.7) : un texte non confirmé est AFFICHÉ (texte de l'enveloppe, ou clair brut), jamais masqué.
 */
async function decryptThreadMessageV3(
    ciphertextB64: string,
    ivField: string,
    threadKey: CryptoKey,
    ctx: MessageContext,
    replayed: boolean
): Promise<{ text: string; auth: MessageAuthState; agent: AgentMark }> {
    const p = parseM3Iv(ivField);
    const plainBytes = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(p.iv), additionalData: enc.encode(threadAadV3(ctx.threadId, ctx.senderId, p.clientMsgId, p.author, p.rev)) },
        threadKey,
        fromB64(ciphertextB64)
    );
    const plaintext = new TextDecoder().decode(plainBytes);
    const signed = threadSignedV3(ctx.threadId, ctx.senderId, p.clientMsgId, p.author, p.iv, ciphertextB64, p.rev, p.td);
    const noteKey = `thread|${ctx.threadId}|${ctx.senderId}|${p.clientMsgId}`;

    if (!isRt1Author(p.author)) {
        let auth: MessageAuthState = replayed || !p.signature ? 'invalid' : await verifySenderSignature(ctx.senderId, p.signature, enc.encode(signed), ctx.createdAt);
        if (auth !== 'invalid' && !await noteMessageRevision(noteKey, p.rev)) auth = 'invalid';
        return { text: plaintext, auth, agent: { author: 'ai' } };
    }

    const delegationId = rt1DelegationOf(p.author)!;
    // Sans vérificateur (03 §10 : mandat, certificat, `csk` couvrant `td`), un auteur `rt1:` n'est PAS vérifiable : il est
    // `invalid` (masqué), jamais `unsigned` affiché. Le serveur ne peut donc pas faire passer un message pour celui de l'agent.
    let auth: MessageAuthState = 'invalid';
    if (!replayed && p.signature && rt1Verifier) {
        try {
            auth = await rt1Verifier({
                delegationId, senderId: ctx.senderId, threadId: ctx.threadId, orgId: ctx.reader?.orgId ?? null,
                signed: enc.encode(signed), signature: fromB64(p.signature),
            });
        } catch {
            auth = 'invalid';
        }
    }
    if (auth !== 'invalid' && !await noteMessageRevision(noteKey, p.rev)) auth = 'invalid';
    if (auth === 'invalid') return { text: plaintext, auth, agent: { author: 'rt1', delegationId, text: 'text_unverified' } };

    const rc = ctx.reader ?? null;
    if (!rc) return { text: plaintext, auth, agent: { author: 'rt1', delegationId, text: 'text_unverified', reason: 'signer_unavailable' } };
    const check = await verifyTextDeclaration(
        { orgId: rc.orgId, threadId: ctx.threadId, senderId: ctx.senderId, messageId: rc.messageId, replyToId: rc.replyToId, rev: p.rev },
        p.td,
        plaintext,
        { verifySigner: declarationSigner },
    );
    if (check.weakKey) auth = weaker(auth, 'unsigned');
    return {
        text: check.display,
        auth,
        agent: { author: 'rt1', delegationId, text: check.state, ...(check.reason ? { reason: check.reason } : {}), ...(check.action ? { action: check.action } : {}) },
    };
}

/** Chiffre un MP écrit par l'agent (`d3`, auteur `ai`) ; `iv` du résultat est à envoyer dans le champ `nonce`. */
export async function encryptDmV3(
    text: string,
    peerPublicKeyJWK: string,
    myPublicKeyJWK: string | object | undefined,
    ctx: DmContext,
    clientMsgId: string = crypto.randomUUID(),
    rev = 0
) {
    const r = await encryptForPeer(text, peerPublicKeyJWK, dmMessageSeal(ctx), myPublicKeyJWK, enc.encode(dmAadV3(ctx.senderId, ctx.recipientId, clientMsgId, rev)));
    const signature = await signOrThrow(dmSignedV3(ctx.senderId, ctx.recipientId, clientMsgId, r.iv, r.ciphertext, r.encryptedAesKey, r.selfEncryptedAesKey ?? '', rev));
    return { ...r, iv: formatD3Nonce({ iv: r.iv, clientMsgId, signature, rev }) };
}

async function decryptDmV3(
    msg: { content: string; nonce: string; encryptedAesKey: string | null | undefined; selfEncryptedAesKey: string | null | undefined },
    aesKeyForMe: string,
    myPrivateKey: CryptoKey | null,
    ctx: DmContext,
    replayed: boolean
): Promise<{ text: string; auth: MessageAuthState; agent: AgentMark }> {
    const p = parseD3Nonce(msg.nonce);
    const text = await decryptFromPeer(msg.content, aesKeyForMe, p.iv, myPrivateKey, dmMessageSeal(ctx), enc.encode(dmAadV3(ctx.senderId, ctx.recipientId, p.clientMsgId, p.rev)));
    let auth: MessageAuthState = replayed || !p.signature
        ? 'invalid'
        : await verifySenderSignature(ctx.senderId, p.signature,
            enc.encode(dmSignedV3(ctx.senderId, ctx.recipientId, p.clientMsgId, p.iv, msg.content, msg.encryptedAesKey ?? '', msg.selfEncryptedAesKey ?? '', p.rev)), ctx.createdAt);
    if (auth !== 'invalid' && !await noteMessageRevision(`dm|${ctx.senderId}|${ctx.recipientId}|${p.clientMsgId}`, p.rev)) auth = 'invalid';
    return { text, auth, agent: { author: 'ai' } };
}
