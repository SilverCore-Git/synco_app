import { describe, expect, mock, test } from "bun:test";

const serverSearchBodies: unknown[] = [];
// executeServerTool passe par sfetch (Keycloak, import.meta.env) : on le remplace pour tester la boucle seule.
mock.module('@/assets/utils/sfetch', () => ({
    default: async (url: string, init?: { body?: unknown }) => {
        if (url.endsWith('/orgs/versionnee/ai/tools')) return new Response(JSON.stringify({
            version: 'v-abc',
            tools: [{ name: 'delete_task', description: 'Supprimer', category: 'server', mutating: true, interactive: false, domain: 'tasks', risk: 'R3', sensitive: true, defaultPolicy: 'ask', parameters: { type: 'object', properties: {} } }],
        }));
        if (url.endsWith('/ai/tools')) return new Response(JSON.stringify([
            { name: 'update_steps', description: 'Étapes', category: 'server', mutating: false, interactive: false, parameters: { type: 'object', properties: { steps: { type: 'array' } }, required: ['steps'] } },
            { name: 'read_tasks', description: 'Lire', category: 'server', mutating: false, interactive: false, parameters: { type: 'object', properties: {} } },
            { name: 'create_task', description: 'Créer', category: 'server', mutating: true, interactive: false, parameters: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } },
            { name: 'search_everything', description: 'Chercher partout', category: 'server', mutating: false, interactive: false, parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
            { name: 'search_messages', description: 'Chercher', category: 'client', mutating: false, interactive: false, parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
        ]));
        if (url.endsWith('/ai/tools/search_everything/execute')) {
            serverSearchBodies.push(JSON.parse(String(init?.body ?? '{}')));
            return new Response(JSON.stringify({ data: { hits: [{ ref: 'task:t1', module: 'tasks', title: 'Wifi' }], truncated: false, skipped: [], messages: { delegated: true, tool: 'search_messages', note: 'n' } } }));
        }
        return new Response(JSON.stringify({ data: { tasks: ['t1'] } }));
    },
}));

const { startClientAgentTurn, resumeClientAgentTurn, loadToolManifest, toolManifestVersion } = await import('./clientAgent');
const { toolDomainOf } = await import('@/components/ai/results/toolDomains');

const scripted = (...replies: any[][]) => {
    let i = 0;
    const seen: any[] = [];
    return {
        seen,
        chat: async function* (messages: any[]) {
            seen.push(messages);
            for (const r of replies[i++] ?? []) yield r;
        },
    };
};

const collect = async (gen: AsyncGenerator<any>) => { const out: any[] = []; for await (const e of gen) out.push(e); return out; };

const deps = (engine: ReturnType<typeof scripted>, messages: any[]) => ({
    orgId: 'o1', getMessages: () => messages, chat: engine.chat, interrupt: () => {},
});

describe("client agent loop", () => {
    test("réponse simple avec raisonnement séparé", async () => {
        const engine = scripted([ '<think>hmm</think>Salut', { type: 'usage', totalTokens: 12 } ]);
        const evs = await collect(startClientAgentTurn(deps(engine, [{ role: 'user', content: 'yo' }, { role: 'assistant', content: '', viaAgentLoop: true, parts: [] }])));
        expect(evs.map(e => e.type)).toEqual(['thinking', 'text', 'usage', 'done']);
        expect(engine.seen[0][0].role).toBe('system');
        expect(engine.seen[0][1]).toEqual({ role: 'user', content: 'yo' });
    });

    test("tool serveur non mutant : exécuté puis la boucle continue", async () => {
        const engine = scripted([{ type: 'tool_call', name: 'read_tasks', arguments: {} }], ['Vous avez une tâche.']);
        const evs = await collect(startClientAgentTurn(deps(engine, [{ role: 'user', content: 'mes tâches ?' }])));
        expect(evs.map(e => e.type)).toEqual(['tool_call_result', 'text', 'done']);
        expect(evs[0].result).toEqual({ tasks: ['t1'] });
    });

    test("search_everything : messages cherchés sur l'appareil et fusionnés, requête seule envoyée à l'API (L15z)", async () => {
        serverSearchBodies.length = 0;
        const asked: string[] = [];
        const engine = scripted([{ type: 'tool_call', name: 'search_everything', arguments: { query: 'wifi', modules: ['messages', 'tasks'] } }], ['Voilà.']);
        const evs = await collect(startClientAgentTurn({
            ...deps(engine, [{ role: 'user', content: 'wifi ?' }]),
            searchMessages: async q => { asked.push(q); return [{ id: 'm1', type: 'MESSAGE', textContent: 'Le code wifi est 1234', metadata: { senderName: 'Alice', threadId: 't1', createdAt: '2026-11-01T10:00:00.000Z' } }, { id: 'f1', type: 'FILE', textContent: 'pdf' }]; },
        }));
        expect(asked).toEqual(['wifi']);
        const r = evs[0].result;
        expect(r.hits.map((h: any) => h.ref)).toEqual(['task:t1', 'message:m1']);
        expect(r.hits[1]).toMatchObject({ module: 'messages', title: 'Message de Alice', snippet: 'Le code wifi est 1234', threadId: 't1' });
        expect(r.messages).toMatchObject({ merged: true, count: 1 });
        // Ce qui part à l'API : les arguments de l'outil, jamais un contenu de message.
        expect(JSON.stringify(serverSearchBodies)).not.toContain('1234');
        expect(serverSearchBodies).toEqual([{ args: { query: 'wifi', modules: ['messages', 'tasks'] } }]);
    });

    test("search_everything : sans le module messages, ou index local en panne, le résultat du serveur reste tel quel", async () => {
        let called = 0;
        const base = { searchMessages: async () => { called++; return []; } };
        const noMessages = scripted([{ type: 'tool_call', name: 'search_everything', arguments: { query: 'wifi', modules: ['tasks'] } }], ['ok']);
        const a = await collect(startClientAgentTurn({ ...deps(noMessages, [{ role: 'user', content: 'x' }]), ...base }));
        expect(called).toBe(0);
        expect(a[0].result.messages.delegated).toBe(true);
        const broken = scripted([{ type: 'tool_call', name: 'search_everything', arguments: { query: 'wifi' } }], ['ok']);
        const b = await collect(startClientAgentTurn({ ...deps(broken, [{ role: 'user', content: 'x' }]), searchMessages: async () => { throw new Error('index'); } }));
        expect(b[0].result.messages.delegated).toBe(true);
        expect(b[0].result.hits).toHaveLength(1);
    });

    test("tool mutant : pause en attente de confirmation, puis reprise", async () => {
        const msg = { role: 'assistant', viaAgentLoop: true, parts: [] as any[] };
        const messages = [{ role: 'user', content: 'crée une tâche' }, msg];
        const engine = scripted([{ type: 'tool_call', name: 'create_task', arguments: { title: 'X' } }], ['Fait.']);
        const first = await collect(startClientAgentTurn(deps(engine, messages)));
        expect(first.map(e => e.type)).toEqual(['tool_call_pending']);

        msg.parts.push({ type: 'tool', tool: { toolCallId: first[0].toolCallId, name: 'create_task', args: { title: 'X' }, status: 'executing', category: 'server' } });
        const resumed = resumeClientAgentTurn(deps(engine, messages), { toolCallId: first[0].toolCallId, name: 'create_task', args: { title: 'X' }, category: 'server' }, { accepted: true });
        const evs: any[] = [];
        for await (const e of resumed) {
            evs.push(e);
            // Comme consumeAgentStream : le résultat est appliqué à la part avant la relance du modèle.
            if (e.type === 'tool_call_result') Object.assign(msg.parts[0].tool, { status: 'done', result: e.result });
        }
        expect(evs.map(e => e.type)).toEqual(['tool_call_result', 'text', 'done']);
        const replay = engine.seen[1].map((m: any) => m.role);
        expect(replay).toEqual(['system', 'user', 'assistant', 'user']);
        expect(engine.seen[1][3].content).toContain("Résultat de l'outil create_task");
    });

    test("tool client : en attente du navigateur", async () => {
        const engine = scripted([{ type: 'tool_call', name: 'search_messages', arguments: { query: 'wifi' } }]);
        const evs = await collect(startClientAgentTurn(deps(engine, [{ role: 'user', content: 'cherche' }])));
        expect(evs[0]).toMatchObject({ type: 'tool_call_client_required', mutating: false });
    });

    test("outil inconnu : erreur renvoyée au modèle, pas de blocage", async () => {
        const engine = scripted([{ type: 'tool_call', name: 'inconnu', arguments: {} }], ['Désolé.']);
        const evs = await collect(startClientAgentTurn(deps(engine, [{ role: 'user', content: 'x' }])));
        expect(evs.map(e => e.type)).toEqual(['tool_call_result', 'text', 'done']);
        expect(evs[0].result.error).toContain('inconnu');
    });

    test("trop d'appels enchaînés", async () => {
        const call = [{ type: 'tool_call', name: 'read_tasks', arguments: {} }];
        const engine = scripted(call, call, call, call, call, call, call, call, call);
        const evs = await collect(startClientAgentTurn(deps(engine, [{ role: 'user', content: 'x' }])));
        expect(evs[evs.length - 1].type).toBe('error');
    });
});

describe('manifeste des outils', () => {
    test('accepte le format versionné { version, tools } et retient domaine et version', async () => {
        const tools = await loadToolManifest('versionnee');
        expect(tools.map(t => t.name)).toEqual(['delete_task']);
        expect(tools[0]?.sensitive).toBe(true);
        expect(toolManifestVersion('versionnee')).toBe('v-abc');
        expect(toolDomainOf('delete_task')).toBe('tasks');
    });

    test('accepte encore l’ancien tableau nu', async () => {
        const tools = await loadToolManifest('ancienne');
        expect(tools.map(t => t.name)).toEqual(['update_steps', 'read_tasks', 'create_task', 'search_everything', 'search_messages']);
        expect(toolManifestVersion('ancienne')).toBeUndefined();
    });
});

describe("client agent : compactage du contexte (15 §4.1)", () => {
    const longHistory = () => {
        const t = 'y'.repeat(4000);
        return [
            { role: 'user', content: 'demande ancienne' }, { role: 'assistant', content: '', viaAgentLoop: true, parts: [{ type: 'text', text: t }] },
            { role: 'user', content: 'autre' }, { role: 'assistant', content: '', viaAgentLoop: true, parts: [{ type: 'text', text: t }] },
            { role: 'user', content: 'encore' }, { role: 'assistant', content: '', viaAgentLoop: true, parts: [{ type: 'text', text: t }] },
            { role: 'user', content: 'dernière demande' }, { role: 'assistant', content: '', viaAgentLoop: true, parts: [] },
        ];
    };
    test("contexte trop grand : un résumé sans outil est demandé puis remplace les tours anciens", async () => {
        const engine = scripted(['Résumé : l\'utilisateur voulait X.'], ['Réponse.']);
        const msgs = longHistory();
        const evs = await collect(startClientAgentTurn({ ...deps(engine, msgs), contextTokens: 2000 }));
        expect(evs.map(e => e.type)).toEqual(['text', 'done']);
        expect(engine.seen[0][0].content).toContain('Tu n\'as aucun outil');
        const sent = engine.seen[1];
        expect(sent[1].content).toContain('<untrusted source="compaction">');
        expect(JSON.stringify(sent).split('y').length - 1).toBeLessThan(8000); // 3 x 4000 avant, seule la queue reste
        expect(JSON.stringify(sent)).toContain('dernière demande');
        expect(msgs).toHaveLength(8); // l'historique affiché reste complet
    });
    test("échec du résumeur : rien n'est retiré, le tour continue", async () => {
        const engine = scripted([''], ['Réponse.']);
        const msgs = longHistory();
        const evs = await collect(startClientAgentTurn({ ...deps(engine, msgs), contextTokens: 2000 }));
        expect(evs.map(e => e.type)).toEqual(['text', 'done']);
        expect(JSON.stringify(engine.seen[1])).toContain('y'.repeat(4000));
    });
    test("update_steps passe par l'API comme tout outil serveur non mutant", async () => {
        const engine = scripted([{ type: 'tool_call', name: 'update_steps', arguments: { steps: [] } }], ['ok']);
        const evs = await collect(startClientAgentTurn(deps(engine, [{ role: 'user', content: 'x' }])));
        expect(evs[0].type).toBe('tool_call_result');
        expect(evs[0].result.error ?? '').not.toContain('inconnu');
    });
});
