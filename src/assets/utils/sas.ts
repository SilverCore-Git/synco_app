/** Empreintes DTLS d'une description SDP (a=fingerprint:), normalisées et triées. */
export function dtlsFingerprints(sdp: string | undefined | null): string[] {
    return (sdp ?? '').split(/\r?\n/)
        .filter(l => l.startsWith('a=fingerprint:'))
        .map(l => l.slice('a=fingerprint:'.length).trim().toUpperCase())
        .sort();
}

/**
 * Code de vérification (SAS) v3 (spéc §15, D56) : dérivé par kx2.ts de tout l'échange ML-KEM et des
 * empreintes DTLS de chaque rôle. Un intermédiaire, sur l'échange de clés ou sur DTLS, produit deux
 * codes différents, avec ou sans surchiffrement des trames (audit FC8).
 *
 * Sans doublon : une renégociation vidéo répète la même empreinte dans chaque section du SDP, le
 * code ne doit pas en dépendre. Chaîne vide si la description n'a pas d'empreinte.
 */
export const sasFingerprints = (sdp: string | undefined | null): string => [...new Set(dtlsFingerprints(sdp))].join(',');

/** 8 octets → 12 chiffres en 4 groupes de 3, faciles à lire à voix haute. */
export function formatSas(bits: Uint8Array): string {
    if (bits.length !== 8) throw new Error('Code de vérification : 8 octets attendus');
    const n = bits.reduce((acc, b) => acc * 256n + BigInt(b), 0n) % 1_000_000_000_000n;
    return n.toString().padStart(12, '0').replace(/(\d{3})(?=\d)/g, '$1 ');
}

/** Comparaison d'un code saisi : espaces et casse ignorés. */
export const normalizeSas = (code: string) => code.replace(/\s+/g, '').toUpperCase();
