import { openIdentityKey, sealIdentityKey, type IdentityPurpose } from './e2eeV4';
import { generateKemSeed, kemPublicKeyFromSeed, openSealedBytesWithSeed, openSealedWithSeed, type SealContext } from './pqKem';
import { generatePqSignSeed, pqSignPublicKeyFromSeed, pqSignWithSeed, type PqSignAlg } from './pqSig';

/**
 * Logique du Worker de clé v5 (spécification §4.3, décision D2), séparée de la coquille Worker
 * (src/workers/kemKey.worker.ts) pour être testée hors navigateur.
 *
 * Ce module détient TOUTES les graines d'identité : ML-KEM-1024 (chiffrement), ML-DSA-87 (identité),
 * ML-DSA-44 (clé de messages de l'appareil). Aucune réponse ne contient de graine ni de clé privée :
 * - `unlock` / `generate` ouvrent ou tirent les graines sous la clé de compte AK (CryptoKey non
 *   extractable, clonée depuis la page) et rendent seulement les clés publiques (et le scellé) ;
 * - `open` / `openBytes` rendent une clé symétrique ouverte depuis un scellé pq1 lié à (ctx, version) ;
 * - `sign` rend une signature ML-DSA pour un domaine `synco-e5-…` ;
 * - `wipe` remet les graines à zéro (la page termine ensuite le Worker).
 */

export type SealedSeed = { ciphertext: string; iv: string };
export type SeedSlot = 'kem' | 'sign-pq' | 'msg-pq';
export type SignKey = 'identity' | 'message';

export type KemKeyRequest =
    | { op: 'unlock'; ak: CryptoKey; userId: string; kem?: SealedSeed; signPq?: SealedSeed; msgPq?: { sealed: SealedSeed; deviceId: string } }
    | { op: 'generate'; ak: CryptoKey; userId: string; slot: SeedSlot; deviceId?: string }
    | { op: 'open'; sealed: string; ctx: SealContext; version: number }
    | { op: 'openBytes'; bytes: Uint8Array; ctx: SealContext; version: number }
    | { op: 'sign'; key: SignKey; message: Uint8Array; domain: string }
    | { op: 'wipe' };

export type UnlockResult = { kemPublicKey?: string; signPublicKey?: string; msgPublicKey?: string };
export type GenerateResult = { publicKey: string } & SealedSeed;

const SIGN_ALG: Record<Exclude<SeedSlot, 'kem'>, PqSignAlg> = { 'sign-pq': 'ML-DSA-87', 'msg-pq': 'ML-DSA-44' };

const isCryptoKey = (k: unknown): k is CryptoKey => typeof CryptoKey !== 'undefined' && k instanceof CryptoKey;

function subject(slot: SeedSlot, userId: string, deviceId?: string): string {
    if (typeof userId !== 'string' || !userId || userId.includes('|')) throw new Error('Utilisateur invalide');
    if (slot !== 'msg-pq') return userId;
    if (typeof deviceId !== 'string' || !deviceId || deviceId.includes('|')) throw new Error('Appareil invalide');
    return `${userId}|${deviceId}`;
}

const publicKeyOf = (slot: SeedSlot, seed: Uint8Array): string =>
    slot === 'kem' ? kemPublicKeyFromSeed(seed) : pqSignPublicKeyFromSeed(SIGN_ALG[slot], seed);

export class KemKeyHolder {
    private seeds: Partial<Record<SeedSlot, Uint8Array>> = {};
    /** Anciennes graines ML-KEM (rotation, archive §9.3) : essayées après la graine courante. */
    private archivedKem: Uint8Array[] = [];

    private setSeed(slot: SeedSlot, seed: Uint8Array) {
        const old = this.seeds[slot];
        if (old && slot === 'kem') this.archivedKem.push(old);
        else old?.fill(0);
        this.seeds[slot] = seed;
    }

    private async openSeed(ak: CryptoKey, slot: SeedSlot, subj: string, sealed: SealedSeed): Promise<{ seed: Uint8Array; publicKey: string }> {
        const seed = new Uint8Array(await openIdentityKey(ak, slot as IdentityPurpose, subj, sealed));
        try {
            return { seed, publicKey: publicKeyOf(slot, seed) };
        } catch (e) {
            seed.fill(0);
            throw e;
        }
    }

    async unlock(req: Extract<KemKeyRequest, { op: 'unlock' }>): Promise<UnlockResult> {
        if (!isCryptoKey(req.ak)) throw new Error('Clé de compte invalide');
        const jobs: [SeedSlot, string, SealedSeed][] = [];
        if (req.kem) jobs.push(['kem', subject('kem', req.userId), req.kem]);
        if (req.signPq) jobs.push(['sign-pq', subject('sign-pq', req.userId), req.signPq]);
        if (req.msgPq) jobs.push(['msg-pq', subject('msg-pq', req.userId, req.msgPq.deviceId), req.msgPq.sealed]);
        if (!jobs.length) throw new Error('Rien à déverrouiller');
        // Tout ou rien : une graine illisible n'en laisse aucune chargée.
        const opened = await Promise.allSettled(jobs.map(([slot, subj, sealed]) => this.openSeed(req.ak, slot, subj, sealed)));
        const failed = opened.find(r => r.status === 'rejected');
        if (failed) {
            for (const r of opened) if (r.status === 'fulfilled') r.value.seed.fill(0);
            throw new Error('Déverrouillage impossible');
        }
        const out: UnlockResult = {};
        opened.forEach((r, i) => {
            const { seed, publicKey } = (r as PromiseFulfilledResult<{ seed: Uint8Array; publicKey: string }>).value;
            const slot = jobs[i]![0];
            this.setSeed(slot, seed);
            if (slot === 'kem') out.kemPublicKey = publicKey;
            else if (slot === 'sign-pq') out.signPublicKey = publicKey;
            else out.msgPublicKey = publicKey;
        });
        return out;
    }

    async generate(req: Extract<KemKeyRequest, { op: 'generate' }>): Promise<GenerateResult> {
        if (!isCryptoKey(req.ak)) throw new Error('Clé de compte invalide');
        if (req.slot !== 'kem' && req.slot !== 'sign-pq' && req.slot !== 'msg-pq') throw new Error('Emplacement inconnu');
        const subj = subject(req.slot, req.userId, req.deviceId);
        const seed = req.slot === 'kem' ? generateKemSeed() : generatePqSignSeed();
        try {
            const publicKey = publicKeyOf(req.slot, seed);
            const sealed = await sealIdentityKey(req.ak, req.slot, subj, seed as BufferSource);
            this.setSeed(req.slot, seed);
            return { publicKey, ...sealed };
        } catch (e) {
            seed.fill(0);
            throw e;
        }
    }

    async open(req: Extract<KemKeyRequest, { op: 'open' }>): Promise<Uint8Array> {
        const current = this.seeds.kem;
        if (!current) throw new Error('Clé ML-KEM verrouillée');
        for (const seed of [current, ...this.archivedKem.slice().reverse()]) {
            try {
                return await openSealedWithSeed(req.sealed, seed, req.ctx, req.version);
            } catch { /* graine suivante */ }
        }
        throw new Error('Scellé illisible');
    }

    /** Comme `open`, pour un scellé binaire (PeerJS, parts d'équipe SAV). */
    async openBytes(req: Extract<KemKeyRequest, { op: 'openBytes' }>): Promise<Uint8Array> {
        if (!(req.bytes instanceof Uint8Array)) throw new Error('Scellé invalide');
        const current = this.seeds.kem;
        if (!current) throw new Error('Clé ML-KEM verrouillée');
        for (const seed of [current, ...this.archivedKem.slice().reverse()]) {
            try {
                return await openSealedBytesWithSeed(req.bytes, seed, req.ctx, req.version);
            } catch { /* graine suivante */ }
        }
        throw new Error('Scellé illisible');
    }

    sign(req: Extract<KemKeyRequest, { op: 'sign' }>): Uint8Array {
        if (!(req.message instanceof Uint8Array)) throw new Error('Message invalide');
        const slot = req.key === 'identity' ? 'sign-pq' : req.key === 'message' ? 'msg-pq' : null;
        if (!slot) throw new Error('Clé de signature inconnue');
        const seed = this.seeds[slot];
        if (!seed) throw new Error('Clé de signature verrouillée');
        return pqSignWithSeed(SIGN_ALG[slot], seed, req.message, req.domain);
    }

    wipe(): void {
        for (const s of Object.values(this.seeds)) s?.fill(0);
        for (const s of this.archivedKem) s.fill(0);
        this.seeds = {};
        this.archivedKem = [];
    }

    loaded(): SeedSlot[] {
        return (Object.keys(this.seeds) as SeedSlot[]).filter(k => this.seeds[k]);
    }

    handle(req: KemKeyRequest): Promise<unknown> | unknown {
        switch (req?.op) {
            case 'unlock': return this.unlock(req);
            case 'generate': return this.generate(req);
            case 'open': return this.open(req);
            case 'openBytes': return this.openBytes(req);
            case 'sign': return this.sign(req);
            case 'wipe': return this.wipe();
            default: throw new Error('Opération inconnue');
        }
    }
}
