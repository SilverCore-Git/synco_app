import {
    canonicalEncryptionKey, encryptionKeyKind, fromB64, generateKemSeed, kemDecapsulateWithSeed, kemEncapsulate,
    kemPublicKeyFromSeed, KEM_LENGTHS, toB64,
} from './pqKem';
import { formatSas, sasFingerprints } from './sas';

/**
 * Échange éphémère `kx2` (spécification synco_pq_scellement_ml-kem.md §15, D55 à D57), commun aux
 * appels et à PrivatMeet. Aucun lien avec WebRTC ni Vue : les messages entrent et sortent par
 * l'appelant (callKeyAgreement.ts, meetKeyAgreement.ts).
 *
 *   I → R  offer   clé ML-KEM-1024 neuve, engagement sur l'aléa nI
 *   R → I  answer  chiffré ML-KEM, aléa nR, confirmation de clé
 *   I → R  finish  nI révélé, confirmation de clé
 *
 * L'engagement empêche un intermédiaire de chercher deux codes de vérification identiques : il est
 * lié à ses propres valeurs avant de connaître celles d'en face. La confirmation est obligatoire :
 * un chiffré ML-KEM altéré ne lève pas d'erreur, il donne une autre clé.
 *
 * Ces octets sont figés ; toute modification crée `kx3`.
 */

export type KxKind = 'call' | 'meet';
export type KxUsage = 'media' | 'i2r' | 'r2i';

export interface KxParams {
    kind: KxKind;
    sid: string;
    initiatorId: string;
    responderId: string;
    /** Secret partagé d'avance (invitation PrivatMeet), 32 octets ; absent pour un appel. */
    psk?: Uint8Array;
    /** Descriptions SDP en place, lues à la fin de l'échange (empreintes DTLS du code de vérification). */
    sdp: () => { local?: string | null; remote?: string | null };
}

export interface KxOffer { publicKey: string; commit: string }
export interface KxAnswer { ciphertext: string; nonce: string; mac: string }
export interface KxFinish { nonce: string; mac: string }

export interface KxResult {
    keys: Record<KxUsage, CryptoKey>;
    /** Code de vérification v3, vide si une empreinte DTLS manque. */
    sas: string;
}

const NONCE_LENGTH = 32;
const HASH_LENGTH = 32;
const enc = new TextEncoder();

const wipe = (...arrays: (Uint8Array | null | undefined)[]) => arrays.forEach(a => a?.fill(0));

const sha256 = async (text: string): Promise<string> =>
    toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))));

/** Champ joint par `|` : jamais vide, jamais de `|`, sinon deux échanges différents auraient les mêmes octets. */
const field = (value: unknown, name: string): string => {
    if (typeof value !== 'string' || !value || value.includes('|')) throw new Error(`kx2 : ${name} invalide`);
    return value;
};

const bytesField = (value: unknown, length: number, name: string): Uint8Array => {
    if (typeof value !== 'string') throw new Error(`kx2 : ${name} invalide`);
    const bytes = fromB64(value);
    if (bytes.length !== length) throw new Error(`kx2 : ${name} de longueur invalide`);
    return bytes;
};

const kemKeyField = (value: unknown): string => {
    if (typeof value !== 'string' || encryptionKeyKind(value) !== 'ml-kem-1024' || canonicalEncryptionKey(value) !== value) {
        throw new Error('kx2 : clé publique invalide');
    }
    return value;
};

const header = (p: KxParams): string => [
    p.kind, field(p.sid, 'session'), field(p.initiatorId, 'initiateur'), field(p.responderId, 'répondeur'),
].join('|');

const pskOf = (p: KxParams): Uint8Array => {
    if (p.kind === 'meet' && !p.psk) throw new Error('kx2 : secret d\'invitation manquant');
    if (p.psk && p.psk.length !== 32) throw new Error('kx2 : secret d\'invitation de longueur invalide');
    return p.psk ?? new Uint8Array(32);
};

const commitment = (head: string, publicKey: string, nonce: Uint8Array) =>
    sha256(`synco-kx2-commit|${head}|${publicKey}|${toB64(nonce)}`);

/** Dérivations depuis le secret ML-KEM, qui est effacé dès son import. */
async function openSchedule(sharedSecret: Uint8Array, psk: Uint8Array) {
    const base = await crypto.subtle.importKey('raw', sharedSecret as BufferSource, 'HKDF', false, ['deriveBits', 'deriveKey'])
        .finally(() => wipe(sharedSecret));
    const hkdf = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: psk as BufferSource, info: enc.encode(info) });
    const macKey = (raw: Uint8Array) =>
        crypto.subtle.importKey('raw', raw as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

    return {
        async confirmKeys(h1: string) {
            const bits = new Uint8Array(await crypto.subtle.deriveBits(hkdf(`synco-kx2-confirm|${h1}`), base, 512));
            try {
                return { responder: await macKey(bits.subarray(0, 32)), initiator: await macKey(bits.subarray(32)) };
            } finally {
                wipe(bits);
            }
        },
        async result(p: KxParams, role: 'initiator' | 'responder', h2: string): Promise<KxResult> {
            const key = (usage: KxUsage) => crypto.subtle.deriveKey(
                hkdf(`synco-kx2-key|${usage}|${h2}`), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            const [media, i2r, r2i] = await Promise.all([key('media'), key('i2r'), key('r2i')]);

            const { local, remote } = p.sdp();
            const mine = sasFingerprints(local);
            const theirs = sasFingerprints(remote);
            let sas = '';
            if (mine && theirs) {
                const [fpI, fpR] = role === 'initiator' ? [mine, theirs] : [theirs, mine];
                sas = formatSas(new Uint8Array(await crypto.subtle.deriveBits(hkdf(`synco-sas-v3|${h2}|I:${fpI}|R:${fpR}`), base, 64)));
            }
            return { keys: { media, i2r, r2i }, sas };
        },
    };
}

const sign = async (key: CryptoKey, text: string) => toB64(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text))));

async function checkMac(key: CryptoKey, mac: Uint8Array, text: string) {
    if (!(await crypto.subtle.verify('HMAC', key, mac as BufferSource, enc.encode(text)))) throw new Error('kx2 : confirmation de clé refusée');
}

const firstHash = (head: string, publicKey: string, commit: string, ciphertext: string, nonce: string) =>
    sha256(`synco-kx2|${head}|${publicKey}|${commit}|${ciphertext}|${nonce}`);
const finalHash = (h1: string, nonce: Uint8Array) => sha256(`synco-kx2-final|${h1}|${toB64(nonce)}`);
const responderText = (h1: string) => `synco-kx2-responder|${h1}`;
const initiatorText = (h2: string) => `synco-kx2-initiator|${h2}`;

/** Côté initiateur : une seule offre, une seule réponse acceptée. */
export class Kx2Initiator {
    private seed: Uint8Array | null = null;
    private nonce: Uint8Array | null = null;
    private offered: { publicKey: string; commit: string } | null = null;

    private readonly params: KxParams;

    constructor(params: KxParams) { this.params = params; }

    async offer(): Promise<KxOffer> {
        if (this.offered || this.seed) throw new Error('kx2 : offre déjà faite');
        const head = header(this.params);
        pskOf(this.params);
        this.seed = generateKemSeed();
        this.nonce = crypto.getRandomValues(new Uint8Array(NONCE_LENGTH));
        const publicKey = kemPublicKeyFromSeed(this.seed);
        const commit = await commitment(head, publicKey, this.nonce);
        this.offered = { publicKey, commit };
        return this.offered;
    }

    async finish(answer: KxAnswer): Promise<{ message: KxFinish; result: KxResult }> {
        const { seed, nonce, offered } = this;
        if (!seed || !nonce || !offered) throw new Error('kx2 : réponse inattendue');
        // Pris une fois pour toutes, avant tout await : une seconde réponse est refusée.
        this.seed = this.nonce = null;
        try {
            const ciphertext = bytesField(answer.ciphertext, KEM_LENGTHS.cipherText, 'chiffré');
            bytesField(answer.nonce, NONCE_LENGTH, 'aléa');
            const mac = bytesField(answer.mac, HASH_LENGTH, 'confirmation');

            const schedule = await openSchedule(kemDecapsulateWithSeed(ciphertext, seed), pskOf(this.params));
            const h1 = await firstHash(header(this.params), offered.publicKey, offered.commit, answer.ciphertext, answer.nonce);
            const confirm = await schedule.confirmKeys(h1);
            await checkMac(confirm.responder, mac, responderText(h1));

            const h2 = await finalHash(h1, nonce);
            return {
                message: { nonce: toB64(nonce), mac: await sign(confirm.initiator, initiatorText(h2)) },
                result: await schedule.result(this.params, 'initiator', h2),
            };
        } finally {
            wipe(seed, nonce);
        }
    }

    dispose() {
        wipe(this.seed, this.nonce);
        this.seed = this.nonce = null;
    }
}

/** Côté répondeur : une seule offre et une seule fin acceptées. */
export class Kx2Responder {
    private used = false;
    private pending: {
        schedule: Awaited<ReturnType<typeof openSchedule>>;
        initiatorKey: CryptoKey;
        offer: KxOffer;
        h1: string;
    } | null = null;

    private readonly params: KxParams;

    constructor(params: KxParams) { this.params = params; }

    async answer(offer: KxOffer): Promise<KxAnswer> {
        if (this.used) throw new Error('kx2 : offre inattendue');
        const head = header(this.params);
        const psk = pskOf(this.params);
        const publicKey = kemKeyField(offer.publicKey);
        bytesField(offer.commit, HASH_LENGTH, 'engagement');
        this.used = true;

        const { cipherText, sharedSecret } = kemEncapsulate(publicKey);
        const ciphertext = toB64(cipherText);
        const nonce = toB64(crypto.getRandomValues(new Uint8Array(NONCE_LENGTH)));
        const schedule = await openSchedule(sharedSecret, psk);
        const h1 = await firstHash(head, publicKey, offer.commit, ciphertext, nonce);
        const confirm = await schedule.confirmKeys(h1);
        const mac = await sign(confirm.responder, responderText(h1));
        this.pending = { schedule, initiatorKey: confirm.initiator, offer: { publicKey, commit: offer.commit }, h1 };
        return { ciphertext, nonce, mac };
    }

    async complete(finish: KxFinish): Promise<KxResult> {
        const pending = this.pending;
        if (!pending) throw new Error('kx2 : fin inattendue');
        this.pending = null;
        const nonce = bytesField(finish.nonce, NONCE_LENGTH, 'aléa');
        const mac = bytesField(finish.mac, HASH_LENGTH, 'confirmation');
        if (await commitment(header(this.params), pending.offer.publicKey, nonce) !== pending.offer.commit) {
            throw new Error('kx2 : engagement non respecté');
        }
        const h2 = await finalHash(pending.h1, nonce);
        await checkMac(pending.initiatorKey, mac, initiatorText(h2));
        return pending.schedule.result(this.params, 'responder', h2);
    }

    dispose() {
        this.used = true;
        this.pending = null;
    }
}

/** Identifiant de session PrivatMeet, tiré du secret de l'invitation sans le révéler. */
export const meetSid = (secret: Uint8Array): Promise<string> => sha256(`synco-kx2-meet-sid|${toB64(secret)}`);
