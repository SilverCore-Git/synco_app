import { Kx2Initiator, Kx2Responder, type KxParams } from './kx2';

/**
 * Clé de session d'un appel, sur le canal `secure-control` : échange `kx2` (ML-KEM-1024) entre deux
 * apps à jour, repli en ECDH P-256 face à une app ancienne (D55). Une instance par appel.
 *
 * Une app à jour n'envoie jamais KEY_EXCHANGE_REQUEST : ce message désigne donc une app ancienne
 * (ou un intermédiaire qui se fait passer pour elle ; d'où `legacy`, qui affiche l'avertissement et
 * désactive la vérification). Le repli est refusé dès qu'un message `kx2` a été reçu.
 */

export interface CallKeyMessage {
    type: string;
    publicKeyJWK?: string;
    publicKey?: string;
    commit?: string;
    ciphertext?: string;
    nonce?: string;
    mac?: string;
}

export interface CallKeyResult {
    key: CryptoKey;
    /** Code de vérification ; vide si `legacy` ou si une empreinte DTLS manque. */
    sas: string;
    /** App ancienne en face : clé ECDH, non post-quantique, non vérifiable. */
    legacy: boolean;
}

export interface CallKeyAgreementOptions {
    role: 'caller' | 'callee';
    callId: string;
    localId: string;
    remoteId: string;
    sdp: KxParams['sdp'];
    send: (message: CallKeyMessage) => void;
}

const KEY_MESSAGES = new Set(['KX2_OFFER', 'KX2_ANSWER', 'KX2_FINISH', 'KEY_EXCHANGE_REQUEST', 'KEY_EXCHANGE_RESPONSE']);
export const isCallKeyMessage = (type: unknown): boolean => typeof type === 'string' && KEY_MESSAGES.has(type);

export class CallKeyAgreement {
    private readonly initiator: Kx2Initiator | null;
    private readonly responder: Kx2Responder | null;
    private mode: 'open' | 'kx2' | 'done' | 'legacy' = 'open';
    private closed = false;

    private readonly options: CallKeyAgreementOptions;

    constructor(options: CallKeyAgreementOptions) {
        this.options = options;
        const caller = options.role === 'caller';
        const params: KxParams = {
            kind: 'call',
            sid: options.callId,
            initiatorId: caller ? options.localId : options.remoteId,
            responderId: caller ? options.remoteId : options.localId,
            sdp: options.sdp,
        };
        this.initiator = caller ? new Kx2Initiator(params) : null;
        this.responder = caller ? null : new Kx2Responder(params);
    }

    /** À l'ouverture du canal : l'appelant fait l'offre, l'appelé attend. */
    async start(): Promise<void> {
        if (!this.initiator || this.closed) return;
        const offer = await this.initiator.offer();
        if (!this.closed && this.mode === 'open') this.options.send({ type: 'KX2_OFFER', ...offer });
    }

    /**
     * Traite un message d'échange de clés. Rend la clé quand elle est établie et confirmée, `null`
     * si l'échange continue ou si le message n'a pas lieu d'être ; lève s'il est invalide.
     */
    async handle(message: CallKeyMessage): Promise<CallKeyResult | null> {
        if (this.closed) return null;
        switch (message.type) {
            case 'KX2_OFFER': {
                if (!this.responder || this.mode !== 'open') return null;
                this.mode = 'kx2';
                const answer = await this.responder.answer({ publicKey: message.publicKey!, commit: message.commit! });
                if (!this.closed) this.options.send({ type: 'KX2_ANSWER', ...answer });
                return null;
            }
            case 'KX2_ANSWER': {
                if (!this.initiator || this.mode !== 'open') return null;
                this.mode = 'kx2';
                const { message: finish, result } = await this.initiator.finish(
                    { ciphertext: message.ciphertext!, nonce: message.nonce!, mac: message.mac! });
                if (this.closed) return null;
                this.options.send({ type: 'KX2_FINISH', ...finish });
                return { key: result.keys.media, sas: result.sas, legacy: false };
            }
            case 'KX2_FINISH': {
                if (!this.responder || this.mode !== 'kx2') return null;
                this.mode = 'done';
                const result = await this.responder.complete({ nonce: message.nonce!, mac: message.mac! });
                return this.closed ? null : { key: result.keys.media, sas: result.sas, legacy: false };
            }
            case 'KEY_EXCHANGE_REQUEST': {
                if (this.mode !== 'open' || !message.publicKeyJWK) return null;
                this.mode = 'legacy';
                this.wipe();
                const { key, publicKeyJWK } = await legacyEcdh(message.publicKeyJWK, this.options.callId);
                if (this.closed) return null;
                this.options.send({ type: 'KEY_EXCHANGE_RESPONSE', publicKeyJWK });
                return { key, sas: '', legacy: true };
            }
            default:
                // KEY_EXCHANGE_RESPONSE compris : une app à jour n'a jamais envoyé de REQUEST.
                return null;
        }
    }

    private wipe() {
        this.initiator?.dispose();
        this.responder?.dispose();
    }

    /** Fin d'appel, délai dépassé ou recomposition : secrets effacés, plus aucun message traité. */
    dispose() {
        this.closed = true;
        this.wipe();
    }
}

/**
 * Repli : ECDH P-256 + HKDF, mêmes octets que l'app d'avant P5. Réponse seulement, avec une paire
 * neuve par appel. À supprimer en P6 (D55).
 */
async function legacyEcdh(peerPublicKeyJWK: string, callId: string): Promise<{ key: CryptoKey; publicKeyJWK: string }> {
    const ecdh = { name: 'ECDH', namedCurve: 'P-256' };
    const enc = new TextEncoder();
    const peerKey = await crypto.subtle.importKey('jwk', JSON.parse(peerPublicKeyJWK), ecdh, true, []);
    const pair = await crypto.subtle.generateKey(ecdh, false, ['deriveBits']) as CryptoKeyPair;
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peerKey }, pair.privateKey, 256));
    const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    bits.fill(0);
    const key = await crypto.subtle.deriveKey(
        {
            name: 'HKDF', hash: 'SHA-256',
            info: enc.encode('SilverTeams-Call-E2EE-Key'),
            salt: await crypto.subtle.digest('SHA-256', enc.encode(callId)),
        },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
    return { key, publicKeyJWK: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.publicKey)) };
}
