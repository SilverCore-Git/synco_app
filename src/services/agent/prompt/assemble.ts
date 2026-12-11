/**
 * Assemblage du prompt système (15 §5.2) à partir de `prompt-blocks.json`, copie versionnée de la source
 * unique `synco_api/src/ai/prompt/blocks.ts` (générée par `bun run ai:prompt`, jamais éditée ici).
 * Mêmes conditions et même ordre que l'API et le runtime : le rejeu de `prompt-cases.json` le vérifie.
 */
import blocksFile from './prompt-blocks.json';

export type PromptBlockName = string;

export interface PromptInput {
    role: 'parent' | 'child';
    regime: 'client' | 'server' | 'runtime';
    toolFormat: 'native' | 'text';
    mode: 'plan' | 'auto' | null;
    effort: 'low' | 'medium' | 'high';
    profile: 'synco' | 'web' | 'analyst' | null;
    hasDeferredTools: boolean;
    subagentsAllowed: boolean;
    resources: number;
    dmExcerpts: number;
    memoriesInjected: number;
    /** `propose_memory` est offert (politique `agent_memory` ouverte et interrupteur allumé) ; absent = faux. */
    memoryOffered?: boolean;
}

export class PromptCaseInvalid extends Error {
    constructor(reason: string) {
        super(`prompt_case_invalid : ${reason}`);
        this.name = 'PromptCaseInvalid';
    }
}

export const PROMPT_BLOCKS_VERSION = 1;
const file = blocksFile as { version: number; joiner: string; blockOrder: string[]; blocks: Record<string, string> };

/** Noms des blocs dans l'ordre d'assemblage. */
export const PROMPT_BLOCK_ORDER: readonly string[] = file.blockOrder;
/** Texte d'un bloc (lève s'il manque : la copie JSON ne correspond plus à ce code). */
export const promptBlock = (name: string): string => {
    const text = file.blocks[name];
    if (text === undefined) throw new Error(`bloc de prompt absent : ${name}`);
    return text;
};

const PROFILES = ['synco', 'web', 'analyst'];
const EFFORTS = ['low', 'medium', 'high'];

const validate = (i: PromptInput): void => {
    if (!EFFORTS.includes(i.effort)) throw new PromptCaseInvalid('effort inconnu');
    if (i.toolFormat === 'text' && i.regime !== 'client') throw new PromptCaseInvalid('format texte hors régime client');
    if (i.role === 'child') {
        if (i.regime !== 'runtime') throw new PromptCaseInvalid('enfant hors régime runtime');
        if (i.profile === null || !PROFILES.includes(i.profile)) throw new PromptCaseInvalid("profil d'enfant absent ou inconnu");
        if (i.mode !== null || i.subagentsAllowed) throw new PromptCaseInvalid('mode ou sous-agents sur un enfant');
        return;
    }
    if (i.profile !== null) throw new PromptCaseInvalid('profil sur un parent');
    if (i.regime === 'runtime') {
        if (i.mode !== 'plan' && i.mode !== 'auto') throw new PromptCaseInvalid('parent runtime sans mandat');
    } else {
        if (i.mode !== null) throw new PromptCaseInvalid('mandat hors régime runtime');
        if (i.subagentsAllowed) throw new PromptCaseInvalid('sous-agents hors régime runtime');
    }
};

/** Blocs retenus, dans l'ordre (conditions de 15 §5.2). Lève `PromptCaseInvalid`. */
export function selectBlocks(i: PromptInput): string[] {
    validate(i);
    const on = new Set<string>(['identity', i.toolFormat === 'text' ? 'tools_text' : 'tools_native', 'untrusted']);
    if (i.role === 'child') {
        if (i.hasDeferredTools) on.add('find_tools');
        on.add(`subagent_${i.profile}`);
    } else {
        on.add('confidentiality');
        on.add('ask_question');
        if (i.hasDeferredTools) on.add('find_tools');
        on.add('steps');
        if (i.regime === 'runtime') {
            on.add(i.mode === 'auto' ? 'autonomous_mode' : 'plan_mode');
            on.add('background');
            if (i.subagentsAllowed) on.add('subagents');
        }
        on.add('org_config');
        on.add('references');
        if (i.resources > 0) on.add('resources');
        if (i.dmExcerpts > 0) on.add('dm_excerpt');
        if (i.memoryOffered === true || i.memoriesInjected > 0) on.add('memory');
    }
    if (i.effort === 'low') on.add('effort_low');
    if (i.effort === 'high') on.add('effort_high');
    return PROMPT_BLOCK_ORDER.filter((n) => on.has(n));
}

/** Texte assemblé (blocs joints), sans les données dynamiques (souvenirs, fiches, extraits, outils). */
export const assemblePrompt = (i: PromptInput): string => selectBlocks(i).map(promptBlock).join(file.joiner);
