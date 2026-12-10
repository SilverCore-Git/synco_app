import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import vectors from './prompt-cases.json';
import { assemblePrompt, PROMPT_BLOCK_ORDER, promptBlock, PromptCaseInvalid, selectBlocks, type PromptInput } from './assemble';
import { buildClientAgentSystemPrompt } from '../clientAgentPrompt';

const sha256 = async (text: string): Promise<string> => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

type Case = { name: string; input: PromptInput; expect: string; expectBlocks?: string[]; expectSha256: string | null };

describe('prompt système : copie de la source unique (15 §5.2)', () => {
    test("l'empreinte du fichier copié égale celle du vecteur (la copie == la source)", async () => {
        const text = readFileSync(new URL('./prompt-blocks.json', import.meta.url), 'utf8');
        expect(await sha256(text)).toBe(vectors.blocksSha256);
    });

    test('22 blocs, dans l\'ordre du vecteur', () => {
        expect(PROMPT_BLOCK_ORDER.length).toBe(22);
        expect([...PROMPT_BLOCK_ORDER]).toEqual(vectors.blockOrder);
        for (const n of PROMPT_BLOCK_ORDER) expect(promptBlock(n).length).toBeGreaterThan(20);
    });

    for (const c of vectors.cases as Case[]) {
        test(`cas : ${c.name}`, async () => {
            if (c.expect === 'ok') {
                expect(selectBlocks(c.input)).toEqual(c.expectBlocks as string[]);
                expect(c.expectSha256).not.toBeNull();
                expect(await sha256(assemblePrompt(c.input))).toBe(c.expectSha256 as string);
            } else {
                expect(() => assemblePrompt(c.input)).toThrow(PromptCaseInvalid);
            }
        });
    }
});

describe('buildClientAgentSystemPrompt', () => {
    const tool = { name: 'read_tasks', description: 'Lire les tâches.', category: 'server' as const, mutating: false, interactive: false, parameters: { type: 'object', properties: {} } };

    test("blocs communs du régime client en format texte, puis la liste d'outils", () => {
        const prompt = buildClientAgentSystemPrompt([tool], 'low');
        const head = assemblePrompt({ role: 'parent', regime: 'client', toolFormat: 'text', mode: null, effort: 'low', profile: null, hasDeferredTools: false, subagentsAllowed: false, resources: 0, dmExcerpts: 0, memoriesInjected: 0 });
        expect(prompt.startsWith(`${head}\n\n[OUTILS DISPONIBLES]\n- read_tasks(`)).toBe(true);
        expect(prompt).toContain('<tool_call>');
    });

    test('plus de consigne « ne refuse jamais » ni de « 100% locales »', () => {
        const prompt = buildClientAgentSystemPrompt([], 'medium');
        expect(prompt).not.toMatch(/NE REFUSE JAMAIS|100 ?% locales/);
        expect(prompt).toContain('[CONFIDENTIALITE]');
    });
});
