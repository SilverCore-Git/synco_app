/**
 * Chiffrement des tableaux blancs personnels : une clé `WK` (AES-256-GCM) par (utilisateur, org), tirée sur l'appareil
 * et scellée pour soi (RSA-OAEP de l'identité, comme la mémoire de l'agent ; migrera vers ML-KEM avec le reste).
 * Pas de signature ECDSA (crypto post-quantique seulement pour le neuf) : la clé est épinglée sur l'appareil au premier
 * usage (`wb:<orgId>:<userId>`), une clé remplacée ensuite par l'API est refusée.
 *
 * Format `gcm1:` + b64(nonce 12 ‖ chiffré ‖ tag 16), AAD `wb:<orgId>:<userId>:<boardId>:<champ>` : un titre ne se
 * déchiffre pas comme scène, ni sous un autre tableau, une autre org ou un autre compte. Base64 par blocs : une scène
 * pèse jusqu'à 20 Mo (encryptAiField déborderait la pile).
 */
import { fromBase64, toBase64 } from './boardCrypto';

export type BoardField = 'title' | 'scene';

export const whiteboardContext = (orgId: string, userId: string) => `wb:${orgId}:${userId}` as const;
export const boardAad = (orgId: string, userId: string, boardId: string, field: BoardField) =>
    new TextEncoder().encode(`${whiteboardContext(orgId, userId)}:${boardId}:${field}`);

export const newWhiteboardKeyBytes = (): Uint8Array => crypto.getRandomValues(new Uint8Array(32));

export const importWhiteboardKey = (raw: ArrayBuffer | Uint8Array): Promise<CryptoKey> => {
    if (raw.byteLength !== 32) throw new Error('WK doit faire 32 octets');
    return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
};

export interface FieldIds {
    orgId: string;
    userId: string;
    boardId: string;
}

export async function sealBoardField(key: CryptoKey, ids: FieldIds, field: BoardField, plaintext: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: boardAad(ids.orgId, ids.userId, ids.boardId, field), tagLength: 128 },
        key,
        new TextEncoder().encode(plaintext),
    );
    const out = new Uint8Array(12 + ct.byteLength);
    out.set(iv, 0);
    out.set(new Uint8Array(ct), 12);
    return `gcm1:${toBase64(out)}`;
}

export async function openBoardField(key: CryptoKey, ids: FieldIds, field: BoardField, wire: string): Promise<string> {
    if (!wire.startsWith('gcm1:')) throw new Error('format');
    const raw = fromBase64(wire.slice(5));
    if (raw.length < 28) throw new Error('format');
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: boardAad(ids.orgId, ids.userId, ids.boardId, field), tagLength: 128 },
        key,
        raw.slice(12) as BufferSource,
    );
    return new TextDecoder('utf-8', { fatal: true }).decode(plain);
}
