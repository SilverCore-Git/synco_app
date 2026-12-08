/**
 * Injection de la mémoire dans le contexte, en local (régime `client`) et en régime `server` (15 §4.3, §4.4).
 *
 * - Souvenirs lus et déchiffrés SUR L'APPAREIL (MK) ; jamais lus par un admin, jamais écrits ici.
 * - Condition : politique `agent_memory` ouverte pour la personne ET interrupteur « Utiliser ma mémoire » actif (défaut :
 *   actif). Sinon rien n'est injecté. Aucun souvenir n'est proposé en dehors d'un clic (PC134).
 * - Total au plus ~2 000 jetons (8 000 caractères) ; au-delà, les 20 plus pertinents (recherche lexicale sur le message).
 * - Un souvenir est une DONNÉE : bloc unique `<untrusted source="memory">` (memoryBlock.ts, même format que l'API et le
 *   runtime), une ligne par souvenir, chevrons neutralisés.
 * - Régime `server` : l'API ne peut pas déchiffrer MK ; les souvenirs choisis partent en clair dans `memoryContext`, à
 *   CHAQUE tour, et l'API les met dans le prompt système de la requête sans jamais les écrire dans la conversation.
 *   Les anciens messages qui contiennent le bloc (format d'avant) restent lus : `stripInjectedMemory`.
 */
import { shallowRef } from 'vue';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import { isMemoryEnabled, listMemoriesCached, type MemoryDeps, type MemoryItem } from '@/services/aiMemory/memoryService';
import { MEMORY_BLOCK_HEADER, memoryLine, renderMemoryBlock, type MemoryLine } from './memoryBlock';

export { MEMORY_BLOCK_HEADER };
/** Pied du bloc de l'ANCIEN format (joint au premier message en régime server) : lu seulement, jamais écrit. */
export const LEGACY_MEMORY_BLOCK_FOOTER = '[FIN DE LA MÉMOIRE]';
export const MEMORY_MAX_INJECTED = 20;
/** ~2 000 jetons à 4 caractères le jeton. */
export const MEMORY_BUDGET_CHARS = 8_000;

const STOP = new Set(['les', 'des', 'une', 'que', 'qui', 'pour', 'dans', 'avec', 'sur', 'pas', 'est', 'sont', 'mon', 'mes', 'ton', 'tes', 'son', 'ses', 'the', 'and', 'quand', 'comme', 'plus', 'fait', 'faire', 'tout', 'tous', 'cette', 'ces', 'ceci', 'cela']);

const words = (s: string): string[] =>
    s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOP.has(w));

/** Recherche lexicale simple : mots du message présents dans le souvenir (préfixe de 5 lettres pour les accords). */
export function scoreMemory(text: string, query: string): number {
    const q = new Set(words(query).map(w => w.slice(0, 5)));
    if (q.size === 0) return 0;
    let n = 0;
    for (const w of new Set(words(text).map(x => x.slice(0, 5)))) if (q.has(w)) n++;
    return n;
}

const lineOf = (m: MemoryItem): string => memoryLine(toLine(m));

const toLine = (m: MemoryItem): MemoryLine => (m.category ? { text: m.text, category: m.category } : { text: m.text });

/**
 * Souvenirs retenus : tous s'ils tiennent dans le budget ; sinon les plus pertinents pour `query` (à égalité, les plus
 * récents), au plus 20 et dans le budget.
 */
export function selectMemories(items: readonly MemoryItem[], query: string): MemoryItem[] {
    const total = items.reduce((n, m) => n + lineOf(m).length + 1, 0);
    if (total <= MEMORY_BUDGET_CHARS && items.length <= MEMORY_MAX_INJECTED) return [...items];
    const ranked = items
        .map(m => ({ m, s: scoreMemory(m.text, query) }))
        .sort((a, b) => b.s - a.s || b.m.updatedAt.getTime() - a.m.updatedAt.getTime());
    const out: MemoryItem[] = [];
    let used = 0;
    for (const { m } of ranked) {
        const len = lineOf(m).length + 1;
        if (out.length >= MEMORY_MAX_INJECTED || used + len > MEMORY_BUDGET_CHARS) continue;
        out.push(m);
        used += len;
    }
    return out;
}

export const buildMemoryBlock = (items: readonly MemoryItem[]): string => renderMemoryBlock(items.map(toLine)) ?? '';

export interface MemoryInjection {
    items: MemoryItem[];
    /** Régime client : bloc joint au prompt système local. */
    block: string;
    /** Régime server : champ `memoryContext` de la requête (rendu par l'API au même format). */
    lines: MemoryLine[];
}

/** Dernière injection (« 3 souvenirs utilisés », liste au clic) ; vidée quand rien n'est injecté. */
export const lastMemoryUse = shallowRef<{ orgId: string; items: Array<{ id: string; text: string }> } | null>(null);

const policyCache = new Map<string, { at: number; allowed: boolean }>();
const POLICY_TTL_MS = 60_000;

async function memoryPolicyAllowed(deps: MemoryDeps, orgId: string, now: number): Promise<boolean> {
    const hit = policyCache.get(orgId);
    if (hit && now - hit.at < POLICY_TTL_MS) return hit.allowed;
    const allowed = (await fetchMyFeatures(deps.api, orgId)).some(f => f.feature === 'agent_memory' && f.allowed);
    policyCache.set(orgId, { at: now, allowed });
    return allowed;
}

/**
 * `propose_memory` offert au modèle : politique `agent_memory` ouverte pour la personne ET interrupteur du compte allumé
 * (PC160), comme l'injection. Jamais d'exception : en cas de doute, l'outil n'est pas offert.
 */
export async function memoryOffered(deps: MemoryDeps, orgId: string, now: number = Date.now()): Promise<boolean> {
    try {
        return !!deps.userId() && (await isMemoryEnabled(deps, orgId)) && (await memoryPolicyAllowed(deps, orgId, now));
    } catch {
        return false;
    }
}

export const forgetMemoryPolicy = (): void => policyCache.clear();

/**
 * Souvenirs à injecter pour ce message, ou `null` (politique fermée, interrupteur coupé, aucun souvenir, appareil verrouillé,
 * clé refusée). Jamais d'exception : la mémoire est un confort, le tour continue sans.
 */
export async function memoryForTurn(deps: MemoryDeps, orgId: string, query: string, now: number = Date.now()): Promise<MemoryInjection | null> {
    try {
        if (!deps.userId() || !(await isMemoryEnabled(deps, orgId)) || !(await memoryPolicyAllowed(deps, orgId, now))) return clearUse();
        const snap = await listMemoriesCached(deps, orgId, now);
        const items = selectMemories(snap.items, query);
        if (items.length === 0) return clearUse();
        lastMemoryUse.value = { orgId, items: items.map(m => ({ id: m.id, text: m.text })) };
        return { items, block: buildMemoryBlock(items), lines: items.map(toLine) };
    } catch {
        return clearUse();
    }
}

function clearUse(): null {
    lastMemoryUse.value = null;
    return null;
}

/** Régime `server` : champ `memoryContext` du tour (absent sans souvenir). Jamais mêlé au texte du message. */
export const serverMemoryContext = (injection: MemoryInjection | null): { memoryContext?: MemoryLine[] } =>
    injection && injection.lines.length ? { memoryContext: injection.lines } : {};

/**
 * Ancien format (avant L17-mem-fix) : le bloc était joint au premier message de l'utilisateur et persisté avec lui.
 * Retiré à l'affichage de l'historique ; plus jamais écrit.
 */
export function stripInjectedMemory(text: string): string {
    if (!text.startsWith(MEMORY_BLOCK_HEADER)) return text;
    const end = text.indexOf(`\n${LEGACY_MEMORY_BLOCK_FOOTER}`);
    if (end < 0) return text;
    return text.slice(end + 1 + LEGACY_MEMORY_BLOCK_FOOTER.length).replace(/^\n\n/, '');
}
