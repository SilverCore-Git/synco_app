/**
 * Emballage Ogg de paquets Opus (RFC 7845), pour le moteur d'enregistrement WebCodecs : là où `MediaRecorder` ne sait
 * produire aucun format (WebKitGTK selon ses plugins GStreamer), `AudioEncoder` donne des paquets Opus bruts et ce module
 * en fait un fichier `.ogg` que tous les lecteurs ouvrent.
 *
 * Module pur : il ne dépend que de Uint8Array.
 */

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let r = i << 24;
        for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
        table[i] = r >>> 0;
    }
    return table;
})();

/** CRC d'une page Ogg : polynôme 0x04c11db7, valeur initiale 0, sans réflexion ni inversion finale. */
export function oggCrc(bytes: Uint8Array): number {
    let crc = 0;
    for (let i = 0; i < bytes.length; i++) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ bytes[i]!) & 0xff]!) >>> 0;
    return crc >>> 0;
}

const FLAG_BOS = 0x02;
const FLAG_EOS = 0x04;

/** Au plus 255 segments par page ; on coupe un peu avant pour garder des pages d'environ une seconde. */
const MAX_SEGMENTS = 255;
const TARGET_PAGE_SAMPLES = 48000;

export interface OggOpusOptions {
    channels: number;
    /** Fréquence du micro, gardée pour information dans l'en-tête (le décodage se fait toujours à 48 kHz). */
    inputSampleRate: number;
    /** Échantillons à 48 kHz à ignorer au début (latence de l'encodeur). 312 est la valeur de libopus. */
    preSkip?: number;
    /** Numéro de flux ; aléatoire par défaut. */
    serial?: number;
}

interface PendingPacket { data: Uint8Array; samples: number }

export class OggOpusWriter {
    private readonly pages: Uint8Array[] = [];
    private readonly serial: number;
    private readonly preSkip: number;
    private sequence = 0;
    private granule = 0;
    private pending: PendingPacket[] = [];
    private pendingSegments = 0;
    private pendingSamples = 0;
    private finished = false;
    private readonly options: OggOpusOptions;

    constructor(options: OggOpusOptions) {
        this.options = options;
        this.serial = options.serial ?? (crypto.getRandomValues(new Uint32Array(1))[0]! >>> 0);
        this.preSkip = options.preSkip ?? 312;
        this.granule = this.preSkip;
        this.writePage([this.opusHead()], 0, FLAG_BOS);
        this.writePage([this.opusTags()], 0, 0);
    }

    /** Ajoute un paquet Opus et sa durée en échantillons à 48 kHz. */
    addPacket(data: Uint8Array, samples48k: number): void {
        if (this.finished) throw new Error('OggOpusWriter déjà terminé');
        const segments = Math.floor(data.byteLength / 255) + 1;
        if (this.pendingSegments + segments > MAX_SEGMENTS) this.flush(0);
        this.pending.push({ data, samples: samples48k });
        this.pendingSegments += segments;
        this.pendingSamples += samples48k;
        if (this.pendingSamples >= TARGET_PAGE_SAMPLES) this.flush(0);
    }

    /** Termine le flux (page de fin) et rend le fichier complet. */
    finish(): Uint8Array<ArrayBuffer> {
        if (!this.finished) {
            this.finished = true;
            this.flush(FLAG_EOS, true);
        }
        const total = this.pages.reduce((n, p) => n + p.byteLength, 0);
        const out = new Uint8Array(total);
        let offset = 0;
        for (const page of this.pages) { out.set(page, offset); offset += page.byteLength; }
        return out;
    }

    private flush(flags: number, force = false): void {
        if (this.pending.length === 0 && !force) return;
        for (const p of this.pending) this.granule += p.samples;
        this.writePage(this.pending.map((p) => p.data), this.granule, flags);
        this.pending = [];
        this.pendingSegments = 0;
        this.pendingSamples = 0;
    }

    private writePage(packets: Uint8Array[], granule: number, flags: number): void {
        const lacing: number[] = [];
        for (const packet of packets) {
            let left = packet.byteLength;
            while (left >= 255) { lacing.push(255); left -= 255; }
            lacing.push(left);
        }
        const bodySize = packets.reduce((n, p) => n + p.byteLength, 0);
        const page = new Uint8Array(27 + lacing.length + bodySize);
        const view = new DataView(page.buffer);
        page.set([0x4f, 0x67, 0x67, 0x53], 0); // « OggS »
        page[4] = 0; // version
        page[5] = flags;
        view.setUint32(6, granule >>> 0, true);
        view.setUint32(10, Math.floor(granule / 0x100000000), true);
        view.setUint32(14, this.serial, true);
        view.setUint32(18, this.sequence++, true);
        view.setUint32(22, 0, true); // CRC, calculé plus bas
        page[26] = lacing.length;
        page.set(lacing, 27);
        let offset = 27 + lacing.length;
        for (const packet of packets) { page.set(packet, offset); offset += packet.byteLength; }
        view.setUint32(22, oggCrc(page), true);
        this.pages.push(page);
    }

    private opusHead(): Uint8Array {
        const head = new Uint8Array(19);
        const view = new DataView(head.buffer);
        head.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0); // « OpusHead »
        head[8] = 1; // version
        head[9] = this.options.channels;
        view.setUint16(10, this.preSkip, true);
        view.setUint32(12, this.options.inputSampleRate, true);
        view.setInt16(16, 0, true); // gain
        head[18] = 0; // famille de canaux : mono ou stéréo
        return head;
    }

    private opusTags(): Uint8Array {
        const vendor = new TextEncoder().encode('Synco');
        const tags = new Uint8Array(8 + 4 + vendor.byteLength + 4);
        const view = new DataView(tags.buffer);
        tags.set([0x4f, 0x70, 0x75, 0x73, 0x54, 0x61, 0x67, 0x73], 0); // « OpusTags »
        view.setUint32(8, vendor.byteLength, true);
        tags.set(vendor, 12);
        view.setUint32(12 + vendor.byteLength, 0, true); // aucun commentaire
        return tags;
    }
}
