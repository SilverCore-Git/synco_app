import { archivedKeyBytes, openIdentityArchiveEntries, openIdentityKey, sealIdentityArchive, sealIdentityKey, type ArchivedKey, type IdentityPurpose } from './e2eeV4';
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
 * - `reseal` rescelle une graine chargée sous une autre AK (rotation d'AK, D35) ;
 * - `unlock` avec `archive` ouvre l'archive d'identité (spéc §9.3) dans le Worker : les graines ML-KEM
 *   archivées y restent, seuls les PKCS#8 RSA archivés repartent vers la page (qui les importe en
 *   CryptoKey non extractables) ; `sealArchive` la rescelle sous une nouvelle AK (D35) ;
 * - `prepareNext` tire une identité de remplacement (rotation, D32) à côté de l'actuelle, qui signe encore la
 *   transition et la preuve ; `sealNext` la scelle avec l'archive complétée ; `commitNext` la met en service
 *   une fois acceptée par le serveur, `dropNext` l'abandonne ;
 * - `wipe` remet les graines à zéro (la page termine ensuite le Worker).
 */

export type SealedSeed = { ciphertext: string; iv: string };
export type SeedSlot = 'kem' | 'sign-pq' | 'msg-pq';
export type SignKey = 'identity' | 'message' | 'next-identity';

export type KemKeyRequest =
    | { op: 'unlock'; ak: CryptoKey; userId: string; kem?: SealedSeed; signPq?: SealedSeed; msgPq?: { sealed: SealedSeed; deviceId: string }; archive?: string }
    | { op: 'reseal'; ak: CryptoKey; userId: string; slot: SeedSlot; deviceId?: string }
    | { op: 'sealArchive'; ak: CryptoKey; userId: string }
    | { op: 'generate'; ak: CryptoKey; userId: string; slot: SeedSlot; deviceId?: string }
    | { op: 'prepareNext'; hasArchive: boolean; rsa?: Uint8Array[] }
    | { op: 'sealNext'; ak: CryptoKey; userId: string }
    | { op: 'commitNext' }
    | { op: 'dropNext' }
    | { op: 'open'; sealed: string; ctx: SealContext; version: number }
    | { op: 'openBytes'; bytes: Uint8Array; ctx: SealContext; version: number }
    | { op: 'sign'; key: SignKey; message: Uint8Array; domain: string }
    | { op: 'wipe' };

export type UnlockResult = {
    kemPublicKey?: string;
    signPublicKey?: string;
    msgPublicKey?: string;
    /** PKCS#8 des clés RSA de l'archive (copies, à effacer par la page après import). */
    archivedRsa?: Uint8Array[];
};
export type NextIdentity = { kemPublicKey: string; signPublicKey: string };
export type SealedNext = { kem: SealedSeed; signPq: SealedSeed; archive: string };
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

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export class KemKeyHolder {
    private seeds: Partial<Record<SeedSlot, Uint8Array>> = {};
    /** Appareil de la graine `msg-pq` chargée (sujet de son AAD). */
    private msgDeviceId: string | undefined;
    /** Anciennes graines ML-KEM (rotation, archive §9.3) : essayées après la graine courante. */
    private archivedKem: Uint8Array[] = [];
    /** Archive d'identité ouverte (entrées RSA et ML-KEM), pour la resceller sous une nouvelle AK. */
    private archive: ArchivedKey[] | null = null;
    /** Identité de remplacement, pas encore acceptée par le serveur, et l'archive qui l'accompagnera. */
    private next: { kem: Uint8Array; sign: Uint8Array; archive: ArchivedKey[] } | null = null;

    private setSeed(slot: SeedSlot, seed: Uint8Array) {
        const old = this.seeds[slot];
        // Même graine rechargée (nouveau déverrouillage, preuve d'action) : rien à archiver.
        if (old && sameBytes(old, seed)) { seed.fill(0); return; }
        if (old && slot === 'kem') this.archivedKem.push(old);
        else old?.fill(0);
        this.seeds[slot] = seed;
    }

    private setArchive(entries: ArchivedKey[]) {
        this.archive?.forEach(k => archivedKeyBytes(k).fill(0));
        this.archive = entries;
        for (const e of entries) {
            if (e.kind !== 'ml-kem-1024') continue;
            if (!this.archivedKem.some(s => sameBytes(s, e.seed)) && !(this.seeds.kem && sameBytes(this.seeds.kem, e.seed))) {
                this.archivedKem.push(e.seed.slice());
            }
        }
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
        if (!jobs.length && req.archive === undefined) throw new Error('Rien à déverrouiller');
        // Tout ou rien : une graine illisible (ou une archive illisible) n'en laisse aucune chargée.
        const opened = await Promise.allSettled(jobs.map(([slot, subj, sealed]) => this.openSeed(req.ak, slot, subj, sealed)));
        let archive: ArchivedKey[] | undefined;
        let archiveFailed = false;
        if (req.archive !== undefined) {
            try {
                archive = await openIdentityArchiveEntries(req.ak, subject('kem', req.userId), req.archive);
            } catch {
                archiveFailed = true;
            }
        }
        const failed = opened.find(r => r.status === 'rejected');
        if (failed || archiveFailed) {
            for (const r of opened) if (r.status === 'fulfilled') r.value.seed.fill(0);
            archive?.forEach(k => archivedKeyBytes(k).fill(0));
            throw new Error('Déverrouillage impossible');
        }
        const out: UnlockResult = {};
        if (archive) {
            this.setArchive(archive);
            out.archivedRsa = archive.flatMap(k => (k.kind === 'rsa' ? [k.pkcs8.slice()] : []));
        }
        opened.forEach((r, i) => {
            const { seed, publicKey } = (r as PromiseFulfilledResult<{ seed: Uint8Array; publicKey: string }>).value;
            const slot = jobs[i]![0];
            this.setSeed(slot, seed);
            if (slot === 'msg-pq') this.msgDeviceId = req.msgPq!.deviceId;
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
            if (req.slot === 'msg-pq') this.msgDeviceId = req.deviceId;
            return { publicKey, ...sealed };
        } catch (e) {
            seed.fill(0);
            throw e;
        }
    }

    /** Rescelle la graine chargée de `slot` sous `ak` (rotation d'AK) ; la graine ne change pas. */
    async reseal(req: Extract<KemKeyRequest, { op: 'reseal' }>): Promise<SealedSeed> {
        if (!isCryptoKey(req.ak)) throw new Error('Clé de compte invalide');
        const seed = this.seeds[req.slot];
        if (!seed) throw new Error('Graine verrouillée');
        if (req.slot === 'msg-pq' && req.deviceId !== this.msgDeviceId) throw new Error('Appareil invalide');
        return sealIdentityKey(req.ak, req.slot, subject(req.slot, req.userId, req.deviceId), seed as BufferSource);
    }

    /** Rescelle l'archive ouverte au déverrouillage sous `ak` (format v2, spéc §9.3). */
    async sealArchive(req: Extract<KemKeyRequest, { op: 'sealArchive' }>): Promise<string> {
        if (!isCryptoKey(req.ak)) throw new Error('Clé de compte invalide');
        if (!this.archive) throw new Error('Archive non chargée');
        return sealIdentityArchive(req.ak, subject('kem', req.userId), this.archive, { v2: true });
    }

    /**
     * Tire l'identité suivante. L'archive qui la suivra contient l'archive actuelle, la graine ML-KEM actuelle (v5) et
     * les clés RSA données par la page (v4). `hasArchive` : le compte a une archive ; refusé si elle n'est pas ouverte
     * ici, sinon son contenu serait perdu.
     */
    prepareNext(req: Extract<KemKeyRequest, { op: 'prepareNext' }>): NextIdentity {
        if (req.hasArchive && !this.archive) throw new Error('Archive non chargée');
        this.dropNext();
        const copy = (k: ArchivedKey): ArchivedKey => (k.kind === 'rsa' ? { kind: 'rsa', pkcs8: k.pkcs8.slice() } : { kind: k.kind, seed: k.seed.slice() });
        const archive = (this.archive ?? []).map(copy);
        for (const pkcs8 of req.rsa ?? []) {
            if (!(pkcs8 instanceof Uint8Array) || !pkcs8.length) throw new Error('Clé RSA invalide');
            archive.push({ kind: 'rsa', pkcs8: pkcs8.slice() });
        }
        if (this.seeds.kem) archive.push({ kind: 'ml-kem-1024', seed: this.seeds.kem.slice() });
        this.next = { kem: generateKemSeed(), sign: generatePqSignSeed(), archive };
        return { kemPublicKey: publicKeyOf('kem', this.next.kem), signPublicKey: publicKeyOf('sign-pq', this.next.sign) };
    }

    async sealNext(req: Extract<KemKeyRequest, { op: 'sealNext' }>): Promise<SealedNext> {
        if (!isCryptoKey(req.ak)) throw new Error('Clé de compte invalide');
        const next = this.next;
        if (!next) throw new Error('Aucune identité préparée');
        const subj = subject('kem', req.userId);
        const [kem, signPq, archive] = await Promise.all([
            sealIdentityKey(req.ak, 'kem', subj, next.kem as BufferSource),
            sealIdentityKey(req.ak, 'sign-pq', subj, next.sign as BufferSource),
            sealIdentityArchive(req.ak, subj, next.archive, { v2: true }),
        ]);
        return { kem, signPq, archive };
    }

    /** Met l'identité préparée en service. La clé de messages, certifiée par l'ancienne, est oubliée (D33). */
    commitNext(): void {
        const next = this.next;
        if (!next) throw new Error('Aucune identité préparée');
        this.next = null;
        this.setSeed('kem', next.kem);
        this.setSeed('sign-pq', next.sign);
        this.setArchive(next.archive);
        this.seeds['msg-pq']?.fill(0);
        delete this.seeds['msg-pq'];
        this.msgDeviceId = undefined;
    }

    dropNext(): void {
        if (!this.next) return;
        this.next.kem.fill(0);
        this.next.sign.fill(0);
        this.next.archive.forEach(k => archivedKeyBytes(k).fill(0));
        this.next = null;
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
        if (req.key === 'next-identity') {
            if (!this.next) throw new Error('Clé de signature verrouillée');
            return pqSignWithSeed(SIGN_ALG['sign-pq'], this.next.sign, req.message, req.domain);
        }
        const slot = req.key === 'identity' ? 'sign-pq' : req.key === 'message' ? 'msg-pq' : null;
        if (!slot) throw new Error('Clé de signature inconnue');
        const seed = this.seeds[slot];
        if (!seed) throw new Error('Clé de signature verrouillée');
        return pqSignWithSeed(SIGN_ALG[slot], seed, req.message, req.domain);
    }

    wipe(): void {
        this.dropNext();
        for (const s of Object.values(this.seeds)) s?.fill(0);
        for (const s of this.archivedKem) s.fill(0);
        this.archive?.forEach(k => archivedKeyBytes(k).fill(0));
        this.seeds = {};
        this.archivedKem = [];
        this.archive = null;
        this.msgDeviceId = undefined;
    }

    loaded(): SeedSlot[] {
        return (Object.keys(this.seeds) as SeedSlot[]).filter(k => this.seeds[k]);
    }

    handle(req: KemKeyRequest): Promise<unknown> | unknown {
        switch (req?.op) {
            case 'unlock': return this.unlock(req);
            case 'generate': return this.generate(req);
            case 'reseal': return this.reseal(req);
            case 'sealArchive': return this.sealArchive(req);
            case 'prepareNext': return this.prepareNext(req);
            case 'sealNext': return this.sealNext(req);
            case 'commitNext': return this.commitNext();
            case 'dropNext': return this.dropNext();
            case 'open': return this.open(req);
            case 'openBytes': return this.openBytes(req);
            case 'sign': return this.sign(req);
            case 'wipe': return this.wipe();
            default: throw new Error('Opération inconnue');
        }
    }
}
