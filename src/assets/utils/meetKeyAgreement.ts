import { Kx2Initiator, Kx2Responder, meetSid, type KxParams, type KxResult } from './kx2';
import { fromB64, toB64 } from './pqKem';

/**
 * Clés d'une session PrivatMeet : échange `kx2` (ML-KEM-1024) lié au secret de l'invitation, puis
 * canal chiffré `MEET2` (une clé par sens). Repli en RSA-OAEP face à une app ancienne (D55), avec
 * les mêmes règles que callKeyAgreement.ts : une app à jour n'envoie jamais E2EE_HANDSHAKE la
 * première, et `legacy` affiche l'avertissement et retire le code de vérification.
 */

export type MeetPayloadKind = 'text' | 'file-meta' | 'file-chunk' | 'file-received';
const PAYLOAD_KINDS: readonly string[] = ['text', 'file-meta', 'file-chunk', 'file-received'];

export interface MeetEnvelope { type: 'MEET2'; k: MeetPayloadKind; ct: ArrayBuffer }
type Transport = (message: Record<string, unknown>) => unknown;

const enc = new TextEncoder();

/** Octets reçus de PeerJS : ArrayBuffer ou vue, selon la taille du message. */
export function receivedBytes(value: unknown): Uint8Array {
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    throw new Error('PrivatMeet : octets attendus');
}

/**
 * Canal chiffré, dans l'ordre. Le numéro de message (IV et AAD) n'est pas transmis : un message
 * rejoué, supprimé, déplacé ou d'un autre type ne se déchiffre pas. Un message refusé ne décale pas
 * le compteur.
 */
export class MeetChannel {
    private sent = 0n;
    private received = 0n;
    private sending: Promise<unknown> = Promise.resolve();
    private opening: Promise<unknown> = Promise.resolve();

    private readonly sendKey: CryptoKey;
    private readonly receiveKey: CryptoKey;
    private readonly transport: Transport;

    constructor(sendKey: CryptoKey, receiveKey: CryptoKey, transport: Transport) {
        this.sendKey = sendKey;
        this.receiveKey = receiveKey;
        this.transport = transport;
    }

    private static params(k: MeetPayloadKind, n: bigint) {
        const iv = new Uint8Array(12);
        new DataView(iv.buffer).setBigUint64(4, n);
        return { name: 'AES-GCM', iv, additionalData: enc.encode(`synco-meet2|${k}|${n}`) };
    }

    /** Chiffre et envoie ; les envois simultanés partent dans l'ordre des appels. */
    send(k: MeetPayloadKind, data: Uint8Array | string): Promise<void> {
        const task = this.sending.then(async () => {
            const bytes = typeof data === 'string' ? enc.encode(data) : data;
            // Incrémenté avant l'envoi : un IV ne sert jamais deux fois, même après un échec.
            const ct = await crypto.subtle.encrypt(MeetChannel.params(k, this.sent++), this.sendKey, bytes as BufferSource);
            await this.transport({ type: 'MEET2', k, ct } satisfies MeetEnvelope);
        });
        this.sending = task.catch(() => {});
        return task;
    }

    open(message: { k?: unknown; ct?: unknown }): Promise<{ k: MeetPayloadKind; data: Uint8Array }> {
        const task = this.opening.then(async () => {
            if (typeof message.k !== 'string' || !PAYLOAD_KINDS.includes(message.k)) throw new Error('PrivatMeet : type de message inconnu');
            const k = message.k as MeetPayloadKind;
            const data = await crypto.subtle.decrypt(MeetChannel.params(k, this.received), this.receiveKey, receivedBytes(message.ct) as BufferSource);
            this.received++;
            return { k, data: new Uint8Array(data) };
        });
        this.opening = task.catch(() => {});
        return task;
    }
}

export interface MeetKeyMessage {
    type: string;
    publicKeyJWK?: string;
    publicKey?: string;
    commit?: string;
    ciphertext?: string;
    nonce?: string;
    mac?: string;
}

export type MeetKeyResult =
    | { legacy: false; channel: MeetChannel; sas: string }
    /** App ancienne en face : paire RSA de la session et clé du pair (messages ENCRYPTED_MESSAGE / FILE_*). */
    | { legacy: true; privateKey: CryptoKey; peerPublicKeyJWK: string };

export interface MeetKeyAgreementOptions {
    role: 'initiator' | 'responder';
    localId: string;
    remoteId: string;
    /** Secret de l'invitation, transmis par Socket.IO au seul destinataire (audit FC6). */
    secret: Uint8Array;
    sdp: KxParams['sdp'];
    send: Transport;
}

const KEY_MESSAGES = new Set(['KX2_OFFER', 'KX2_ANSWER', 'KX2_FINISH', 'E2EE_HANDSHAKE']);
export const isMeetKeyMessage = (type: unknown): boolean => typeof type === 'string' && KEY_MESSAGES.has(type);

export class MeetKeyAgreement {
    private exchange: Promise<Kx2Initiator | Kx2Responder>;
    private mode: 'open' | 'kx2' | 'done' | 'legacy' = 'open';
    private closed = false;

    private readonly options: MeetKeyAgreementOptions;

    constructor(options: MeetKeyAgreementOptions) {
        this.options = options;
        const initiator = options.role === 'initiator';
        this.exchange = meetSid(options.secret).then(sid => {
            const params: KxParams = {
                kind: 'meet',
                sid,
                initiatorId: initiator ? options.localId : options.remoteId,
                responderId: initiator ? options.remoteId : options.localId,
                psk: options.secret,
                sdp: options.sdp,
            };
            return initiator ? new Kx2Initiator(params) : new Kx2Responder(params);
        });
    }

    async start(): Promise<void> {
        const exchange = await this.exchange;
        if (!(exchange instanceof Kx2Initiator) || this.closed || this.mode !== 'open') return;
        const offer = await exchange.offer();
        if (!this.closed && this.mode === 'open') await this.options.send({ type: 'KX2_OFFER', ...offer });
    }

    /** Même contrat que CallKeyAgreement.handle ; une erreur doit fermer la connexion. */
    async handle(message: MeetKeyMessage): Promise<MeetKeyResult | null> {
        const { role } = this.options;
        if (this.closed) return null;

        if (message.type === 'E2EE_HANDSHAKE') {
            if (this.mode !== 'open' || !message.publicKeyJWK) return null;
            this.mode = 'legacy';
            void this.wipe();
            return this.legacy(message.publicKeyJWK, message.mac);
        }
        if (message.type === 'KX2_OFFER' && role === 'responder' && this.mode === 'open') {
            this.mode = 'kx2';
            const answer = await (await this.exchange as Kx2Responder).answer({ publicKey: message.publicKey!, commit: message.commit! });
            if (!this.closed) await this.options.send({ type: 'KX2_ANSWER', ...answer });
            return null;
        }
        if (message.type === 'KX2_ANSWER' && role === 'initiator' && this.mode === 'open') {
            this.mode = 'kx2';
            const { message: finish, result } = await (await this.exchange as Kx2Initiator).finish(
                { ciphertext: message.ciphertext!, nonce: message.nonce!, mac: message.mac! });
            if (this.closed) return null;
            await this.options.send({ type: 'KX2_FINISH', ...finish });
            return this.established(result);
        }
        if (message.type === 'KX2_FINISH' && role === 'responder' && this.mode === 'kx2') {
            this.mode = 'done';
            const result = await (await this.exchange as Kx2Responder).complete({ nonce: message.nonce!, mac: message.mac! });
            return this.closed ? null : this.established(result);
        }
        return null;
    }

    private established({ keys, sas }: KxResult): MeetKeyResult {
        const [out, inp] = this.options.role === 'initiator' ? [keys.i2r, keys.r2i] : [keys.r2i, keys.i2r];
        return { legacy: false, channel: new MeetChannel(out, inp, this.options.send), sas };
    }

    /** Repli RSA : vérifie d'abord le HMAC du pair, puis répond avec une paire neuve. À supprimer en P6 (D55). */
    private async legacy(peerPublicKeyJWK: string, mac: unknown): Promise<MeetKeyResult | null> {
        const macKey = await crypto.subtle.importKey(
            'raw', this.options.secret as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
        const text = (jwk: string) => enc.encode(`synco-meet-handshake-v1|${jwk}`);
        if (typeof mac !== 'string' || !(await crypto.subtle.verify('HMAC', macKey, fromB64(mac) as BufferSource, text(peerPublicKeyJWK)))) {
            throw new Error('PrivatMeet : handshake non authentifié');
        }
        const pair = await crypto.subtle.generateKey(
            { name: 'RSA-OAEP', modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
            false, ['encrypt', 'decrypt']) as CryptoKeyPair;
        const publicKeyJWK = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.publicKey));
        if (this.closed) return null;
        await this.options.send({
            type: 'E2EE_HANDSHAKE', publicKeyJWK,
            mac: toB64(new Uint8Array(await crypto.subtle.sign('HMAC', macKey, text(publicKeyJWK)))),
        });
        return { legacy: true, privateKey: pair.privateKey, peerPublicKeyJWK };
    }

    private wipe() {
        return this.exchange.then(e => e.dispose(), () => {});
    }

    dispose() {
        this.closed = true;
        void this.wipe();
    }
}
