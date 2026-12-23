/**
 * Découpage d'un vocal en tranches pour Whisper (30 s au plus par passage). Chaque coupure tombe sur le passage le plus
 * calme entre 20 et 30 s, pour ne pas couper un mot. Module pur.
 */

const MIN_CHUNK_S = 20;
const MAX_CHUNK_S = 30;
const WINDOW_S = 0.1;

/** Bornes [début, fin[ des tranches, en échantillons. */
export function splitForWhisper(pcm: Float32Array, sampleRate: number): Array<[number, number]> {
    const max = Math.floor(MAX_CHUNK_S * sampleRate);
    const min = Math.floor(MIN_CHUNK_S * sampleRate);
    const win = Math.max(1, Math.floor(WINDOW_S * sampleRate));
    const out: Array<[number, number]> = [];
    let start = 0;
    while (pcm.length - start > max) {
        let best = start + max;
        let bestEnergy = Infinity;
        for (let at = start + min; at + win <= start + max; at += win) {
            let energy = 0;
            for (let i = at; i < at + win; i++) energy += pcm[i]! * pcm[i]!;
            if (energy < bestEnergy) { bestEnergy = energy; best = at + Math.floor(win / 2); }
        }
        out.push([start, best]);
        start = best;
    }
    if (pcm.length - start > 0) out.push([start, pcm.length]);
    return out;
}

/** Sous ce niveau efficace, une tranche ne contient pas de parole : Whisper n'y inventerait que du texte. */
const SILENCE_RMS = 0.004;

/** Vrai si l'extrait [a, b[ est silencieux (inutile de le donner au moteur). */
export function isSilent(pcm: Float32Array, a = 0, b = pcm.length): boolean {
    if (b <= a) return true;
    let energy = 0;
    for (let i = a; i < b; i++) energy += pcm[i]! * pcm[i]!;
    return Math.sqrt(energy / (b - a)) < SILENCE_RMS;
}
