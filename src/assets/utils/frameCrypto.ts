/**
 * Surchiffrement des trames média d'un appel P2P (Insertable Streams), commun au
 * chemin Chrome (createEncodedStreams, thread principal) et au chemin standard
 * RTCRtpScriptTransform (Firefox, Safari ; worker workers/frameCrypto.worker.ts).
 *
 * Format de trame, identique sur les deux chemins pour que Chrome ↔ Firefox/Safari
 * restent compatibles :
 *   audio : IV aléatoire (12 octets) ‖ AES-GCM(clé de session, trame)
 *   vidéo : en-tête VP8 ‖ IV (12 octets) ‖ AES-GCM(clé de session, reste ; AAD = en-tête)
 *
 * L'en-tête VP8 (10 octets pour une image clé, 3 sinon) reste lisible car le navigateur
 * qui reçoit s'en sert pour reconnaître une image clé avant de nous passer la trame. Il ne
 * dit que le type et les dimensions de l'image, et il est authentifié. VP8 est imposé
 * (preferVp8) : les autres codecs demandent de lire bien plus que l'en-tête.
 */

interface EncodedFrame { data: ArrayBuffer }

const IV_LENGTH = 12;

/** Octets laissés en clair : le bit 0 du premier octet VP8 vaut 0 pour une image clé (RFC 6386 §9.1). */
const clearLength = (kind: 'audio' | 'video', bytes: Uint8Array): number =>
    kind === 'audio' ? 0 : (bytes[0]! & 1) === 0 ? 10 : 3;

/** `getKey` est lu à chaque trame : la clé peut arriver après la création du transform. */
export function createFrameTransform(
    side: 'send' | 'receive',
    getKey: () => CryptoKey | null,
    kind: 'audio' | 'video' = 'audio',
): TransformStream<EncodedFrame, EncodedFrame> {
    return new TransformStream<EncodedFrame, EncodedFrame>({
        async transform(frame, controller) {
            const key = getKey();
            if (!key) return; // clé pas prête : la trame est abandonnée, jamais envoyée en clair

            try {
                const input = new Uint8Array(frame.data);
                const clear = clearLength(kind, input);
                if (input.byteLength <= clear + (side === 'send' ? 0 : IV_LENGTH)) return;
                const header = input.slice(0, clear);
                const aad = clear ? { additionalData: header } : {};

                if (side === 'send') {
                    const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
                    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, ...aad }, key, input.slice(clear));
                    const payload = new Uint8Array(clear + IV_LENGTH + ciphertext.byteLength);
                    payload.set(header, 0);
                    payload.set(iv, clear);
                    payload.set(new Uint8Array(ciphertext), clear + IV_LENGTH);
                    frame.data = payload.buffer;
                } else {
                    const plain = await crypto.subtle.decrypt(
                        { name: 'AES-GCM', iv: input.slice(clear, clear + IV_LENGTH), ...aad },
                        key,
                        input.slice(clear + IV_LENGTH)
                    );
                    const payload = new Uint8Array(clear + plain.byteLength);
                    payload.set(header, 0);
                    payload.set(new Uint8Array(plain), clear);
                    frame.data = payload.buffer;
                }
                controller.enqueue(frame);
            } catch {
                // Chiffrement ou déchiffrement impossible : trame abandonnée.
            }
        },
    });
}

/** N'offre que VP8 (et la retransmission) sur les pistes vidéo, à appeler avant createOffer / createAnswer. */
export function preferVp8(pc: RTCPeerConnection): void {
    const codecs = RTCRtpReceiver.getCapabilities?.('video')?.codecs.filter(c => /^video\/(vp8|rtx)$/i.test(c.mimeType));
    if (!codecs?.some(c => /vp8/i.test(c.mimeType))) return;
    for (const transceiver of pc.getTransceivers()) {
        if (transceiver.receiver.track?.kind === 'video') transceiver.setCodecPreferences?.(codecs);
    }
}
