/**
 * Bloc mémoire du prompt (runtime docs/plan/15 §4.3) : format UNIQUE pour le régime client (ici), le régime server (rendu
 * par synco_api `memoryInject.ts`) et le worker du runtime (`crates/worker/src/memory.rs`). Vecteurs
 * `scripts/e2ee-vectors/memory-inject.json`, générés depuis CE fichier et rejoués des trois côtés.
 *
 *   [MÉMOIRE DE L'UTILISATEUR]
 *   <untrusted source="memory">- (preference) texte
 *   - texte</untrusted>
 *
 * Un souvenir est une DONNÉE : une ligne chacun (Cc dont U+0085, U+2028, U+2029 et marques bidirectionnelles remplacés
 * par une espace), chevrons neutralisés par l'enveloppe `untrusted`. Aucune dépendance : rejouable tel quel.
 */
import { wrapUntrusted } from './untrusted';

export const MEMORY_BLOCK_HEADER = "[MÉMOIRE DE L'UTILISATEUR]";
export const MEMORY_BLOCK_SOURCE = 'memory';

export interface MemoryLine {
    text: string;
    category?: 'preference' | 'context' | 'fact';
}

// Cc (U+0000-U+001F, U+007F-U+009F, dont U+0085), U+2028, U+2029, marques et isolats bidirectionnels.
const FLATTEN = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** Une ligne ; seules les espaces U+0020 de bord sont ôtées (identique au worker, dont `trim` diffère de celui de JS). */
export const flattenMemoryText = (text: string): string => text.replace(FLATTEN, ' ').replace(/^ +| +$/g, '');

export const memoryLine = (m: MemoryLine): string => `- ${m.category ? `(${m.category}) ` : ''}${flattenMemoryText(m.text)}`;

/** Bloc à joindre au prompt système, ou `null` sans souvenir. */
export function renderMemoryBlock(lines: readonly MemoryLine[]): string | null {
    if (lines.length === 0) return null;
    return `${MEMORY_BLOCK_HEADER}\n${wrapUntrusted(MEMORY_BLOCK_SOURCE, lines.map(memoryLine).join('\n'))}`;
}
