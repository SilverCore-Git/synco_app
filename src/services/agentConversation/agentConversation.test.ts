import { beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { __resetAgentDock, RESTORED_TITLE, useAgentDock } from '@/composables/useAgentDock';
import { askSynco, askSyncoHome, type AskSyncoEnv } from '@/composables/useAskSynco';
import { taskPanelSlots } from '@/composables/dockCapacity';
import { composeFirstMessage, type AgentContext } from '@/services/agentDock/context';
import { __resetDecisions, ANSWER_TOOLS, ALREADY_DECIDED, claimDecision, createDecider, IMAGE_ON_RUNTIME_ERROR, type DecidableTool } from './decision';
import { __resetSurfaces, acquireSurface, pageSurfaceOpen } from './surface';
import { LOCKED_TITLE, PICKER_PAGE_SIZE, pickConversations } from './picker';

// L23 (PC169) : conversation complète dans le dock, partagée avec la page OrgAI.vue.

const src = (rel: string) => readFileSync(join(import.meta.dir, '../..', rel), 'utf8');
const env: AskSyncoEnv = { orgId: () => 'o1', enabled: () => true };
const ctx: AgentContext = { kind: 'task', id: 't1', name: 'Relancer le fournisseur', detail: 'Tâches' };

beforeEach(() => { __resetAgentDock(); __resetDecisions(); __resetSurfaces(); taskPanelSlots.value = 0; });

describe('points d\'entrée : une seule fonction, openConversation', () => {
    test('accueil : « Demander à l\'IA » ouvre le dock sur une nouvelle conversation, sans navigation', () => {
        const d = useAgentDock();
        expect(askSyncoHome(env)).toBe(true);
        const e = d.shown.value!;
        expect(e.state).toBe('open');
        expect(e.sessionId).toBeNull();
        expect(e.choose).toBe(false);
        expect(e.context).toBeNull();
        // Le bouton n'est plus un lien vers la page : un bouton qui appelle askSyncoHome, et rien ne navigue.
        const home = src('views/OrgSpace/views/OrgHome.vue');
        expect(home).not.toContain('`/${orgId}/ai`');
        expect(home).toMatch(/<button v-if="aiEnabled" type="button" class="home-quick" @click="askSyncoHome\(\)">/);
        for (const f of ['composables/useAskSynco.ts', 'composables/useAgentDock.ts']) expect(src(f)).not.toContain('vue-router');
        // IA désactivée ou pas d'org : rien ne s'ouvre (PC80).
        __resetAgentDock();
        expect(askSyncoHome({ orgId: () => 'o1', enabled: () => false })).toBe(false);
        expect(askSyncoHome({ orgId: () => null, enabled: () => true })).toBe(false);
        expect(useAgentDock().visible.value).toBe(false);
    });

    test('outil (Ctrl/Cmd+J) : le dock propose une conversation existante ou une nouvelle', () => {
        const d = useAgentDock();
        d.toggleShortcut('o1', null, ctx);
        const draft = d.shown.value!;
        expect(draft.choose).toBe(true);
        expect(draft.sessionId).toBeNull();
        // « Reprendre » : le brouillon devient la conversation choisie, le contexte de l'outil suit.
        const resumed = d.resumeIn(draft.key, 's-ancienne', 'Budget 2027')!;
        expect(resumed.sessionId).toBe('s-ancienne');
        expect(resumed.choose).toBe(false);
        expect(resumed.context?.id).toBe('t1');
        expect(d.entries.value.length).toBe(1);
        // « Nouvelle » : le choix disparaît, on écrit.
        d.closeAll();
        d.toggleShortcut('o1', null);
        const fresh = d.shown.value!;
        d.startFresh(fresh.key);
        expect(fresh.choose).toBe(false);
        // Reprendre une conversation déjà dans le dock : pas de doublon, l'entrée existante est dépliée.
        d.closeAll();
        d.openConversation({ orgId: 'o1', sessionId: 's1', title: 'Une' });
        d.minimize('s1');
        d.toggleShortcut('o1', null, ctx);
        const again = d.resumeIn(d.shown.value!.key, 's1')!;
        expect(again.key).toBe('s1');
        expect(again.context?.id).toBe('t1');
        expect(d.entries.value.length).toBe(1);
    });

    test('useAskSynco : nouvelle conversation avec le contexte de l\'élément, et ajout à une existante', () => {
        const d = useAgentDock();
        expect(askSynco(ctx, env)).toBe(true);
        const e = d.shown.value!;
        expect(e.sessionId).toBeNull();
        expect(e.choose).toBe(false);
        expect(e.context).toEqual(ctx);
        // Le contexte part avec le premier message, résumé en une ligne à l'affichage.
        expect(composeFirstMessage('Résume', e.context)).toContain('Relancer le fournisseur');
        // « Ajouter à une conversation existante » : la conversation reçoit le contexte.
        d.showChooser(e.key);
        expect(e.choose).toBe(true);
        const added = d.resumeIn(e.key, 's9', 'Fournisseurs')!;
        expect(added.sessionId).toBe('s9');
        expect(added.context).toEqual(ctx);
        // Même chose par la fonction publique.
        const direct = d.openConversation({ orgId: 'o1', sessionId: 's10', context: ctx });
        expect(direct.context).toEqual(ctx);
        // Le composeur unique envoie `composeOutgoing(texte, contexte, références, position, contexte vivant)` dans les deux régimes
        // (sur le runtime, les références passent par leur canal), puis signale le contexte consommé.
        const conv = src('components/ai/AgentConversation.vue');
        expect(conv).toContain('runtime.send(composeOutgoing(text, props.context ?? null, [], locationLine(), props.liveContext?.() || undefined))');
        expect(conv).toContain('composeOutgoing(typed, props.context ?? null, taken.refs, locationLine(), props.liveContext?.() || undefined)');
        expect(src('composables/useAskSynco.ts')).toContain('useAgentDock().openConversation({ orgId, context });');
    });

    test('rien de déchiffré n\'est persisté : au rechargement, seuls les identifiants restent (pas le titre)', () => {
        const store: Record<string, string> = {};
        (globalThis as { localStorage?: unknown }).localStorage = {
            getItem: (k: string) => store[k] ?? null,
            setItem: (k: string, v: string) => { store[k] = v; },
            removeItem: (k: string) => { delete store[k]; },
        };
        const d = useAgentDock();
        d.openConversation({ orgId: 'o1', sessionId: 's1', title: 'Une', context: { ...ctx, content: 'secret du document' } });
        const raw = Object.values(store).join('');
        expect(raw).toContain('s1');
        expect(raw).not.toContain('secret du document');
        expect(raw).not.toContain('Relancer');
        // Le titre est chiffré de bout en bout : jamais sur le disque (il s'affichait avant le code PIN).
        expect(raw).not.toContain('Une');
        delete (globalThis as { localStorage?: unknown }).localStorage;
    });

    test('ancien format avec titres : relu sans titre, et réécrit sans titre dès le chargement', () => {
        const store: Record<string, string> = {};
        (globalThis as { localStorage?: unknown }).localStorage = {
            getItem: (k: string) => store[k] ?? null,
            setItem: (k: string, v: string) => { store[k] = v; },
            removeItem: (k: string) => { delete store[k]; },
        };
        const d = useAgentDock();
        // Vider le dock vide aussi son stockage : l'ancien format est posé ensuite, comme au démarrage de l'app.
        d.closeAll();
        store['synco:agentDock:v1'] = JSON.stringify({ orgId: 'o2', items: [{ sessionId: 's7', title: 'Licenciement de X' }] });
        d.restore('o2');
        expect(Object.values(store).join('')).not.toContain('Licenciement');
        const e = d.entries.value.find(x => x.sessionId === 's7')!;
        expect(e.title).toBe(RESTORED_TITLE);
        expect(e.state).toBe('min');
        // Autre organisation : rien n'est restauré, mais le titre est quand même effacé du disque.
        d.closeAll();
        store['synco:agentDock:v1'] = JSON.stringify({ orgId: 'o3', items: [{ sessionId: 's8', title: 'Secret' }] });
        d.restore('o2');
        expect(d.entries.value).toEqual([]);
        expect(store['synco:agentDock:v1']).not.toContain('Secret');
        delete (globalThis as { localStorage?: unknown }).localStorage;
    });
});

describe('sélecteur : liste paginée, recherche sur le titre déchiffré', () => {
    const sessions = Array.from({ length: 19 }, (_, i) => ({ id: `s${i}`, title: i === 3 ? 'Réunion équipe' : i === 4 ? LOCKED_TITLE : `Conversation ${i}`, updatedAt: new Date(2026, 11, 1 + i).toISOString() }));

    test('les plus récentes d\'abord, par pages', () => {
        const p1 = pickConversations(sessions, '');
        expect(p1.items.length).toBe(PICKER_PAGE_SIZE);
        expect(p1.items[0]!.id).toBe('s18');
        expect(p1.hasMore).toBe(true);
        const p3 = pickConversations(sessions, '', PICKER_PAGE_SIZE * 3);
        expect(p3.items.length).toBe(19);
        expect(p3.hasMore).toBe(false);
    });

    test('recherche sans accents ni casse ; un titre non déchiffré n\'est jamais trouvé', () => {
        expect(pickConversations(sessions, 'reunion EQUIPE').items.map(s => s.id)).toEqual(['s3']);
        expect(pickConversations(sessions, 'chiffré').total).toBe(0);
        expect(pickConversations(sessions, 'zzz').items).toEqual([]);
        expect(pickConversations(sessions, '', 8, 's18').items[0]!.id).toBe('s17');
    });
});

// ── Décisions : mêmes services depuis la page et le dock, une seule fois ────────────────────────────────

interface Call { kind: 'confirm' | 'answer' | 'resume' | 'remember' | 'error' | 'notice'; args: unknown[] }

function surfaceDecider(opts: { runtime: boolean; active: () => boolean; ok?: boolean; calls: Call[]; nonce?: (fresh: boolean) => string | null }) {
    return createDecider<DecidableTool>({
        sessionId: () => 'sess',
        isRuntime: () => opts.runtime,
        isActive: opts.active,
        runtime: {
            confirm: async (id, accept) => { opts.calls.push({ kind: 'confirm', args: [id, accept] }); return opts.ok ?? true; },
            answer: async (id, value) => { opts.calls.push({ kind: 'answer', args: [id, value] }); return opts.ok ?? true; },
            setError: (m) => { opts.calls.push({ kind: 'error', args: [m] }); },
        },
        pendingNonce: async (_id, fresh) => (opts.nonce ? opts.nonce(fresh) : 'n1'),
        notice: (m) => { opts.calls.push({ kind: 'notice', args: [m] }); },
        // Comme handleAgentToolDecision : l'étape passe en `executing` dès la reprise.
        resumeLoop: async (tool, accept, value) => { tool.status = 'executing'; opts.calls.push({ kind: 'resume', args: [tool.toolCallId, tool.name, accept, value] }); },
        rememberAlways: (name) => { opts.calls.push({ kind: 'remember', args: [name] }); },
    });
}

// Les cartes et ce qu'elles émettent (PendingActionBar.vue) : plan (accord du plan), garde web, carte de clé
// (change_org_settings), accord de modèle, ask_question, « Retenir » (propose_memory, outil client).
const CARDS: { card: string; tool: string; act: 'accept' | 'always' | 'reject' | 'answer'; value?: string }[] = [
    { card: 'plan', tool: 'propose_plan', act: 'accept' },
    { card: 'garde web', tool: 'web_fetch', act: 'accept' },
    { card: 'garde web refusée', tool: 'web_search', act: 'reject' },
    { card: 'clé (configuration)', tool: 'change_org_settings', act: 'always' },
    { card: 'accord de modèle', tool: 'request_model_access', act: 'answer', value: JSON.stringify({ choice: 'once' }) },
    { card: 'ask_question', tool: 'ask_question', act: 'answer', value: 'Mardi' },
    { card: 'Retenir', tool: 'propose_memory', act: 'accept' },
];

async function play(surface: 'page' | 'dock', runtime: boolean, c: (typeof CARDS)[number]): Promise<Call[]> {
    __resetDecisions();
    __resetSurfaces();
    const handle = acquireSurface(surface);
    const calls: Call[] = [];
    const d = surfaceDecider({ runtime, active: () => handle.active.value, calls });
    const tool: DecidableTool = { toolCallId: `tc-${c.tool}`, name: c.tool, status: 'pending' };
    if (c.act === 'reject') await d.reject(tool);
    else await d.accept(tool, c.act === 'always', c.value);
    handle.release();
    return calls;
}

describe('parité : chaque carte envoie la même décision dans le dock et dans la page', () => {
    for (const runtime of [true, false]) {
        for (const c of CARDS) {
            test(`${c.card} (${runtime ? 'runtime' : 'local/serveur'})`, async () => {
                const page = await play('page', runtime, c);
                const dock = await play('dock', runtime, c);
                expect(dock).toEqual(page);
                expect(page.length).toBeGreaterThan(0);
                if (runtime) {
                    const expected = ANSWER_TOOLS.has(c.tool) ? 'answer' : 'confirm';
                    expect(page.map(x => x.kind)).toEqual([expected]);
                }
                // « Toujours accepter » n'est jamais retenu pour la configuration de l'org (PC149).
                if (c.tool === 'change_org_settings') expect(page.some(x => x.kind === 'remember')).toBe(false);
            });
        }
    }

    test('image vers le runtime : rien n\'est confirmé à l\'aveugle', async () => {
        const calls: Call[] = [];
        const d = surfaceDecider({ runtime: true, active: () => true, calls });
        const tool: DecidableTool = { toolCallId: 'img', name: 'request_image_upload', status: 'pending' };
        expect(await d.accept(tool, false, 'data:...')).toBe(false);
        expect(calls).toEqual([{ kind: 'error', args: [IMAGE_ON_RUNTIME_ERROR] }]);
        expect(tool.status).toBe('pending');
    });

    test('les cartes ne sont montées que dans le composant partagé, que la page et le dock montent tous les deux', () => {
        const conv = src('components/ai/AgentConversation.vue');
        for (const tag of ['<PendingActionBar', '<AgentTurn', '<RuntimePlanPanel', '<RuntimeArtifact', '<MemoryUsedNote', '<AiComposerControls', '<ResourcePicker', '<ThreadTextarea']) {
            expect(conv).toContain(tag);
            for (const f of ['views/OrgSpace/views/OrgAI.vue', 'components/agentDock/AgentDockPanel.vue', 'components/agentDock/AgentDockColumn.vue']) expect(src(f)).not.toContain(tag);
        }
        expect(src('views/OrgSpace/views/OrgAI.vue')).toContain('<AgentConversation :org-id="orgId" variant="page"');
        expect(src('components/agentDock/AgentDockPanel.vue')).toContain('<AgentConversation');
        // Toute décision de carte passe par createDecider ; aucun appel direct à confirm/answer dans les vues.
        expect(conv).toContain('const decider = createDecider<ToolStep>({');
        expect(conv.match(/runtime\.(confirm|answer)\(/g)?.length).toBe(2);
        expect(conv).not.toMatch(/\sv-html=/);
    });
});

describe('une même attente n\'est confirmée qu\'une fois, page et dock ouverts tous les deux', () => {
    test('la page affichée rend le dock inactif : seul la page décide', async () => {
        const dockSurface = acquireSurface('dock');
        const pageSurface = acquireSurface('page');
        expect(pageSurfaceOpen.value).toBe(true);
        expect(dockSurface.active.value).toBe(false);
        expect(pageSurface.active.value).toBe(true);
        const calls: Call[] = [];
        const fromDock = surfaceDecider({ runtime: true, active: () => dockSurface.active.value, calls });
        const fromPage = surfaceDecider({ runtime: true, active: () => pageSurface.active.value, calls });
        const tool: DecidableTool = { toolCallId: 'tc1', name: 'web_fetch', status: 'pending' };
        expect(await fromDock.accept(tool)).toBe(false);
        expect(await fromPage.accept(tool)).toBe(true);
        expect(await fromPage.accept(tool)).toBe(false);
        expect(calls.filter(c => c.kind === 'confirm')).toEqual([{ kind: 'confirm', args: ['tc1', true] }]);
        // La page fermée, le dock redevient la surface active.
        pageSurface.release();
        expect(dockSurface.active.value).toBe(true);
    });

    test('même si deux surfaces se croient actives (deux copies de l\'attente), une seule décision part', async () => {
        const calls: Call[] = [];
        const a = surfaceDecider({ runtime: true, active: () => true, calls });
        const b = surfaceDecider({ runtime: true, active: () => true, calls });
        const copyA: DecidableTool = { toolCallId: 'tc2', name: 'create_task', status: 'pending' };
        const copyB: DecidableTool = { toolCallId: 'tc2', name: 'create_task', status: 'pending' };
        const results = await Promise.all([a.accept(copyA), b.reject(copyB)]);
        expect(results.filter(Boolean).length).toBe(1);
        expect(calls.filter(c => c.kind === 'confirm').length).toBe(1);
        // Hors runtime aussi (reprise de la boucle d'agent).
        const legacy: Call[] = [];
        const la = surfaceDecider({ runtime: false, active: () => true, calls: legacy });
        const lb = surfaceDecider({ runtime: false, active: () => true, calls: legacy });
        await la.accept({ toolCallId: 'tc3', name: 'create_task', status: 'pending' });
        await lb.accept({ toolCallId: 'tc3', name: 'create_task', status: 'pending' });
        expect(legacy.filter(c => c.kind === 'resume').length).toBe(1);
        // L'auto-exécution réserve la même attente.
        expect(claimDecision('sess', 'tc3')).toBe(false);
    });

    test('un envoi qui échoue rend l\'attente : la décision peut être reprise, toujours une seule fois', async () => {
        const calls: Call[] = [];
        let ok = false;
        const d = createDecider<DecidableTool>({
            sessionId: () => 'sess', isRuntime: () => true, isActive: () => true,
            runtime: {
                confirm: async (id, accept) => { calls.push({ kind: 'confirm', args: [id, accept] }); return ok; },
                answer: async () => ok, setError: () => {},
            },
            pendingNonce: async () => 'n1', notice: () => {}, resumeLoop: async () => {}, rememberAlways: () => {},
        });
        const tool: DecidableTool = { toolCallId: 'tc4', name: 'web_fetch', status: 'pending' };
        expect(await d.accept(tool)).toBe(false);
        expect(tool.status).toBe('pending');
        ok = true;
        expect(await d.accept(tool)).toBe(true);
        expect(tool.status).toBe('executing');
        expect(await d.accept(tool)).toBe(false);
        expect(calls.length).toBe(2);
    });

    test('attente reposée par le runtime avec un NOUVEL aléa : décidable une fois de plus ; même aléa (rechargement) : non', async () => {
        const calls: Call[] = [];
        let nonce: string | null = 'n1';
        const page = surfaceDecider({ runtime: true, active: () => true, calls, nonce: () => nonce });
        const dock = surfaceDecider({ runtime: true, active: () => true, calls, nonce: () => nonce });
        const tool: DecidableTool = { toolCallId: 'tc5', name: 'web_fetch', status: 'pending' };
        expect(await page.accept(tool)).toBe(true);
        // Rechargement de l'historique avant le résultat : l'étape revient `pending`, même attente, même aléa.
        tool.status = 'pending';
        expect(await page.accept(tool)).toBe(false);
        nonce = null;
        expect(await page.accept(tool)).toBe(false);
        // La garde web relance l'appel : nouvel aléa, une seule décision entre page et dock.
        nonce = 'n2';
        const results = await Promise.all([page.accept(tool), dock.reject(tool)]);
        expect(results.filter(Boolean).length).toBe(1);
        expect(calls.filter(c => c.kind === 'confirm').length).toBe(2);
        expect(src('components/ai/AgentConversation.vue')).not.toContain('reopenSettled');
    });

    test('answer (ask_question, accord de modèle) : jamais une seconde réponse, quel que soit l\'aléa', async () => {
        for (const name of ['ask_question', 'request_model_access']) {
            const calls: Call[] = [];
            let nonce = 'n1';
            const d = surfaceDecider({ runtime: true, active: () => true, calls, nonce: () => nonce });
            const tool: DecidableTool = { toolCallId: `a-${name}`, name, status: 'pending' };
            expect(await d.accept(tool, false, 'Mardi')).toBe(true);
            tool.status = 'pending';
            nonce = 'n2';
            expect(await d.accept(tool, false, 'Mercredi')).toBe(false);
            expect(calls.filter(c => c.kind === 'answer').length).toBe(1);
        }
    });

    test('hors runtime : un outil client décidé ne s\'exécute pas deux fois, même revenu pending au rechargement', async () => {
        const calls: Call[] = [];
        let nonce = 'n1';
        const d = surfaceDecider({ runtime: false, active: () => true, calls, nonce: () => nonce });
        const tool: DecidableTool = { toolCallId: 'f1', name: 'create_folder', status: 'pending' };
        expect(await d.accept(tool)).toBe(true);
        tool.status = 'pending';
        nonce = 'n2';
        expect(await d.accept(tool)).toBe(false);
        expect(calls.filter(c => c.kind === 'resume').length).toBe(1);
    });

    test('étape remplacée par un rechargement pendant l\'envoi : réglée d\'après le résultat, pas d\'après l\'objet', async () => {
        for (const sent of [true, false]) {
            __resetDecisions();
            let resolve: (v: boolean) => void = () => {};
            let confirms = 0;
            const d = createDecider<DecidableTool>({
                sessionId: () => 'sess', isRuntime: () => true, isActive: () => true,
                runtime: { confirm: () => { confirms++; return confirms === 1 ? new Promise<boolean>(r => { resolve = r; }) : Promise.resolve(true); }, answer: async () => true, setError: () => {} },
                pendingNonce: async () => 'n1', notice: () => {}, resumeLoop: async () => {}, rememberAlways: () => {},
            });
            const first = d.accept({ toolCallId: 'tc6', name: 'create_task', status: 'pending' });
            await new Promise(r => setTimeout(r, 0));
            // Le rechargement remplace l'étape : nouvel objet `pending`, même attente.
            const replaced: DecidableTool = { toolCallId: 'tc6', name: 'create_task', status: 'pending' };
            expect(await d.accept(replaced)).toBe(false);
            resolve(sent);
            expect(await first).toBe(sent);
            // Envoyée : la même attente (même aléa) reste décidée. Échouée : elle redevient décidable.
            expect(await d.accept(replaced)).toBe(!sent);
        }
        expect(claimDecision('sess', 'tc6', 'n2')).toBe(true);
    });
});

describe('un brouillon du dock ne se lie qu\'à sa propre conversation', () => {
    test('brouillon avec contexte → page complète → autre conversation → retour : page blanche, pas la conversation de la page', async () => {
        const { panelReady, panelSyncAction } = await import('@/services/agentDock/panelSync');
        const d = useAgentDock();
        askSynco(ctx, env);
        const draft = d.shown.value!;
        // La page complète est ouverte et y affiche la conversation S.
        expect(panelSyncAction({ sessionId: null, full: true, picking: false, active: 'S' })).toBe('none');
        expect(panelReady({ sessionId: null, full: true, picking: false, active: 'S', loading: false })).toBe(false);
        // Retour au dock : le brouillon ne montre pas S (le contexte ne peut donc pas partir dans S) et repart à blanc.
        const back = { sessionId: draft.sessionId, full: false, picking: false, active: 'S' };
        expect(panelReady({ ...back, loading: false })).toBe(false);
        expect(panelSyncAction(back, { active: 'S', full: true })).toBe('reset');
        expect(panelReady({ ...back, active: null, loading: false })).toBe(true);
        expect(draft.context).toEqual(ctx);
        // Le panneau suit ces règles, et la liaison du brouillon est synchrone (y compris en fin de tour, syncSession).
        const panel = src('components/agentDock/AgentDockPanel.vue');
        expect(panel).toContain('const ready = computed(() => panelReady({ ...view(), loading: loading.value }));');
        expect(panel).toContain("if (action === 'reset') newSession();");
        expect(src('components/ai/AgentConversation.vue')).toContain('onAdopt: (id) => props.bindSession?.(id, title),');
    });

    test('entrée liée : charge sa conversation ; conversation quittée sur place (autre fournisseur) → brouillon', () => {
        return import('@/services/agentDock/panelSync').then(({ panelSyncAction }) => {
            expect(panelSyncAction({ sessionId: 'S', full: false, picking: false, active: null })).toBe('load');
            expect(panelSyncAction({ sessionId: 'S', full: false, picking: false, active: 'T' }, { active: 'T', full: true })).toBe('load');
            expect(panelSyncAction({ sessionId: 'S', full: false, picking: false, active: null }, { active: 'S', full: false })).toBe('fork');
            expect(panelSyncAction({ sessionId: 'S', full: false, picking: false, active: 'S' })).toBe('none');
            const d = useAgentDock();
            const e = d.openConversation({ orgId: 'o1', sessionId: 'S', title: 'Une' });
            const draft = d.forkToDraft(e.key)!;
            expect(draft.sessionId).toBeNull();
            expect(draft.state).toBe('open');
            expect(d.entries.value.some(x => x.sessionId === 'S')).toBe(false);
        });
    });
});

describe('surface qui perd la main pendant un tour local ou serveur', () => {
    test('le tour se termine là où il a commencé, et la nouvelle surface le voit en cours', async () => {
        const { agentTurnRunning } = await import('./surface');
        const conv = src('components/ai/AgentConversation.vue');
        // Drapeau de tour partagé entre les surfaces (bouton « Annuler » visible sur la page qui prend la main).
        expect(conv).toContain('const isGenerating = agentTurnRunning;');
        // L'auto-exécution d'un outil non mutant ne dépend plus de la surface active : pas d'étape bloquée en `executing`.
        expect(conv).not.toContain('!active.value || !claimDecision');
        expect(conv).toContain('if (turn.aborted || !claimDecision(sessionId, toolCallId)) return;');
        // Une autre conversation chargée entre-temps n'est jamais écrite par ce tour.
        expect(conv).toContain('if (!isGenerating.value || turn.aborted) break;');
        const dockSurface = acquireSurface('dock');
        agentTurnRunning.value = true;
        const pageSurface = acquireSurface('page');
        expect(dockSurface.active.value).toBe(false);
        expect(agentTurnRunning.value).toBe(true);
        pageSurface.release();
        dockSurface.release();
    });
});

describe('un tour garde sa conversation (id et messages) et ne lie que son propre brouillon', () => {
    test('une autre conversation chargée pendant le tour : abandon immédiat, rien lu ni écrit ni synchronisé', async () => {
        const { ref } = await import('vue');
        const { startTurn } = await import('./turn');
        const a = [{ role: 'user' }];
        const messages = ref<{ role: string }[]>(a);
        const active = ref<string | null>('A');
        const events: string[] = [];
        const turn = startTurn(messages, active, { onAdopt: id => events.push(`adopt:${id}`), onAbort: () => events.push('abort') });
        const before = messages.value;
        // loadSession(B) : l'identifiant change d'abord (abandon synchrone, avant que B ne soit lisible), puis le fil.
        active.value = 'B';
        expect(turn.aborted).toBe(true);
        expect(events).toEqual(['abort']);
        messages.value = [{ role: 'assistant' }];
        expect(events).toEqual(['abort']);
        expect(turn.thread).toBe(before);
        expect(turn.thread[0]).toEqual(a[0]!);
        // Le composant n'appelle ni la reprise ni la synchro d'un tour abandonné.
        const conv = src('components/ai/AgentConversation.vue');
        expect(conv).toContain("if (turn.aborted) { toolCall.status = 'error'; toolCall.result = { error: TURN_LEFT }; return; }");
        expect(conv).toContain('if (turn.aborted) return;\n  const shown = activeSyncTarget();');
        expect(conv).not.toMatch(/await syncSession\((text|'')\)/);
    });

    test('nouvelle conversation : seul le tour lui-même fait adopter l\'identifiant et lie le brouillon', async () => {
        const { ref } = await import('vue');
        const { startTurn } = await import('./turn');
        const messages = ref<{ role: string }[]>([]);
        const active = ref<string | null>(null);
        const adopted: string[] = [];
        let aborted = 0;
        const turn = startTurn(messages, active, { onAdopt: id => adopted.push(id), onAbort: () => { aborted++; } });
        turn.adopting = 'any';
        active.value = 'X';
        turn.adopting = false;
        expect(adopted).toEqual(['X']);
        expect(turn.sessionId).toBe('X');
        // Un identifiant observé dans l'état (loadSession(B) pendant la synchro) n'est jamais adopté : abandon.
        active.value = 'B';
        expect(aborted).toBe(1);
        expect(adopted).toEqual(['X']);
        turn.end();
        // Tour d'une autre surface (page) : identifiant posé sans adoption de CE tour → pas de liaison, abandon.
        const other = ref<string | null>(null);
        const mine = startTurn(ref<{ role: string }[]>([]), other, { onAdopt: id => adopted.push(`mine:${id}`), onAbort: () => {} });
        other.value = 'P';
        expect(adopted).toEqual(['X']);
        expect(mine.aborted).toBe(true);
        expect(src('components/ai/AgentConversation.vue')).not.toContain("'session-created'");
    });
});

describe('contre-revue : synchro figée, aléa relu, refus visible', () => {
    test('la synchro d\'un tour vise la conversation du tour, jamais celle affichée après un await', () => {
        const conv = src('components/ai/AgentConversation.vue');
        expect(conv).toContain('sessionId: turn.sessionId,\n    messages: turn.thread,');
        expect(conv).toContain("if (turn.aborted || messages.value !== turn.thread || activeSessionId.value !== null) return;");
        expect(src('services/agentConversation/turn.ts')).toContain("const adoptable = arr === state.thread && !!id && state.adopting === 'any';");
    });

    test('attente reposée par un évènement (snapshot périmé) : l\'aléa est relu par l\'API, la décision passe', async () => {
        const calls: Call[] = [];
        // Snapshot figé sur n1 ; l'attente scellée relue par l'API porte n2 après la relance.
        let api = 'n1';
        const d = surfaceDecider({ runtime: true, active: () => true, calls, nonce: (fresh) => (fresh ? api : 'n1') });
        const tool: DecidableTool = { toolCallId: 'tc7', name: 'web_fetch', status: 'pending' };
        expect(await d.accept(tool)).toBe(true);
        api = 'n2';
        tool.status = 'pending';
        expect(await d.accept(tool)).toBe(true);
        expect(calls.filter(c => c.kind === 'confirm').length).toBe(2);
    });

    test('refus d\'une étape affichée en attente : message visible, jamais un clic sans effet', async () => {
        const calls: Call[] = [];
        const d = surfaceDecider({ runtime: true, active: () => true, calls, nonce: () => null });
        const tool: DecidableTool = { toolCallId: 'tc8', name: 'create_task', status: 'pending' };
        expect(await d.accept(tool)).toBe(true);
        tool.status = 'pending';
        expect(await d.accept(tool)).toBe(false);
        expect(calls.filter(c => c.kind === 'notice')).toEqual([{ kind: 'notice', args: [ALREADY_DECIDED] }]);
        expect(src('components/ai/AgentConversation.vue')).toContain("notice: (message) => { toast.show(message, 'info', 6000); },");
    });
});

describe('second clic pendant l\'envoi', () => {
    test('aucun message tant que la première décision est en vol ; message après coup seulement', async () => {
        const notices: string[] = [];
        let resolve: (v: boolean) => void = () => {};
        const d = createDecider<DecidableTool>({
            sessionId: () => 'sess', isRuntime: () => true, isActive: () => true,
            runtime: { confirm: () => new Promise<boolean>(r => { resolve = r; }), answer: async () => true, setError: () => {} },
            pendingNonce: async () => 'n1', notice: (m) => { notices.push(m); }, resumeLoop: async () => {}, rememberAlways: () => {},
        });
        const tool: DecidableTool = { toolCallId: 'tc9', name: 'web_fetch', status: 'pending' };
        const first = d.accept(tool);
        await new Promise(r => setTimeout(r, 0));
        // Étape affichée encore `pending` (copie rechargée) pendant l'envoi : second clic sans toast.
        const copy: DecidableTool = { toolCallId: 'tc9', name: 'web_fetch', status: 'pending' };
        expect(await d.accept(copy)).toBe(false);
        expect(notices).toEqual([]);
        resolve(true);
        expect(await first).toBe(true);
        expect(await d.accept(copy)).toBe(false);
        expect(notices).toEqual([ALREADY_DECIDED]);
        expect(ALREADY_DECIDED).toContain('rechargez la page');
    });
});
