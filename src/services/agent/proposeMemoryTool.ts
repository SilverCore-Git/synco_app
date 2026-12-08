/**
 * Outil `propose_memory` (15 §4.4, PC134) : le modèle PROPOSE un souvenir, il n'écrit rien. Le résultat immédiat est
 * `{ status: 'proposed' }` ; la carte « Retenir » (MemoryProposalCard), sur un clic de l'utilisateur, écrit seule, chiffré
 * sous MK. Mêmes règles que le worker du runtime : texte de 1 à 500 caractères, catégorie de la liste, aucun autre champ.
 */
import { MEMORY_CATEGORIES, MEMORY_TEXT_MAX } from '@/services/aiMemory/memoryCrypto';

export const PROPOSE_MEMORY = 'propose_memory';

/** Arguments valides ? (`text` 1 à 500 caractères, `category` facultative de la liste fermée, rien d'autre.) */
export function isValidProposal(args: unknown): boolean {
    if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
    const o = args as Record<string, unknown>;
    if (Object.keys(o).some(k => k !== 'text' && k !== 'category')) return false;
    if (typeof o.text !== 'string') return false;
    const n = [...o.text].length;
    if (n < 1 || n > MEMORY_TEXT_MAX) return false;
    return o.category === undefined || (typeof o.category === 'string' && (MEMORY_CATEGORIES as readonly string[]).includes(o.category));
}

/** Résultat rendu au modèle : rien n'est enregistré dans les deux cas. */
export const proposeMemoryResult = (args: unknown): { status: 'proposed' } | { error: 'invalid_arguments' } =>
    isValidProposal(args) ? { status: 'proposed' } : { error: 'invalid_arguments' };

/** Outils offerts au modèle : `propose_memory` seulement si la mémoire est utilisable (le manifeste est mis en cache par
 *  organisation, il ne suit pas l'interrupteur du compte). */
export const withMemoryOffer = <T extends { name: string }>(tools: readonly T[], offered: boolean): T[] =>
    tools.filter(t => offered || t.name !== PROPOSE_MEMORY);
