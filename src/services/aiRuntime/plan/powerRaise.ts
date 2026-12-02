/**
 * Hausses des pouvoirs de l'agent (synco_ai_runtime/docs/plan/15 §13.3 point 3, PC147) : pour chaque action de
 * configuration, l'appareil compare l'état COURANT (relu par lui, jamais tiré du plan) à l'état qui résulterait de
 * l'action. Toute hausse va dans la section rouge de la carte, « Ceci augmente ce que Synco AI peut faire », une phrase
 * par effet. Une baisse n'est pas rouge. Un état illisible compte comme une hausse (échec fermé).
 * Liste fermée des codes et cas figés par le vecteur `org-config-kinds.json` (`raiseCodes`, `raiseCases`).
 */
import type { JsonObject, JsonValue } from '@/assets/utils/aiActionPlan';
import { FEATURE_LABEL, MODULE_LABEL, nameList, namedConfigLabel, type ConfigNames } from '../planKinds/orgConfigKind';
import { isConfigKind, LIMIT_KEYS, type ConfigRights } from '../planKinds/orgConfigArgs';
import { cleanText } from './planLabels';

export type RaiseCode = 'policy_widened' | 'self_opt_in' | 'tool_relaxed' | 'runtime_widened' | 'module_enabled' | 'new_recipient';
export interface PowerRaise { code: RaiseCode; subject: string }

type PolicyMode = 'none' | 'list' | 'all';
type ToolMode = 'deny' | 'ask' | 'auto';

/** État relu par l'appareil ; un champ absent = inconnu (compté comme hausse). */
export interface RaiseState {
    modules?: Record<string, boolean>;
    aiConfig?: {
        defaultProvider?: string;
        providers?: Record<string, { enabled?: boolean; modelId?: string; strongModelId?: string; endpointUrl?: string; gatewayUrl?: string }>;
        personalProviders?: { allowedKinds?: string[] };
        runtime?: { enabled?: boolean; maxDelegationDays?: number; toolPolicy?: Record<string, string>; limits?: Record<string, number> };
    };
    policies?: Record<string, string>;
    optIns?: Record<string, boolean>;
    personalProviders?: Array<{ id: string; kind?: string; blocked?: boolean; userId?: string }>;
    /** Annuaire de l'org relu (`userId` → nom) : nomme les bénéficiaires d'une hausse (relecture I4). */
    memberNames?: Record<string, string>;
}

/** Plafonds par défaut (09 §2, §3 ; `DEFAULT_ORG_RUNTIME_LIMITS` de l'API) : un plafond absent vaut sa valeur par défaut. */
export const DEFAULT_LIMITS: Readonly<Record<(typeof LIMIT_KEYS)[number], number>> = {
    maxStepsPerTurn: 25, maxTokensPerConversation: 2_000_000, maxTokensPerTurn: 300_000, maxTurnDurationSecs: 1_800,
    maxOutputTokensPerCall: 4_096, confirmationTimeoutSecs: 604_800, keyTimeoutSecs: 604_800,
};
const DEFAULT_DELEGATION_DAYS = 7;

const isObj = (v: JsonValue | undefined): v is JsonObject => !!v && typeof v === 'object' && !Array.isArray(v);
const POLICY_RANK: Record<PolicyMode, number> = { none: 0, list: 1, all: 2 };
const TOOL_RANK: Record<ToolMode, number> = { deny: 0, ask: 1, auto: 2 };
const policyRank = (m: unknown): number => (typeof m === 'string' && m in POLICY_RANK ? POLICY_RANK[m as PolicyMode] : -1);
const toolRank = (m: unknown): number => (typeof m === 'string' && m in TOOL_RANK ? TOOL_RANK[m as ToolMode] : TOOL_RANK.ask);
const ids = (v: JsonValue | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function policyRaises(args: JsonObject, state: RaiseState): PowerRaise[] {
    const feature = typeof args.feature === 'string' ? args.feature : '';
    const known = state.policies?.[feature];
    const adds = ids(args.addMemberIds).length;
    // Politique illisible (sans `ORG_AI`, ou erreur) : toute ouverture ou tout ajout est signalé (échec fermé).
    if (known === undefined) return args.mode !== 'none' && (typeof args.mode === 'string' || adds > 0) ? [{ code: 'policy_widened', subject: feature }] : [];
    const cur = policyRank(known);
    const next = typeof args.mode === 'string' ? policyRank(args.mode) : cur;
    const widened = next > cur || (next === POLICY_RANK.list && adds > 0);
    return widened && next > POLICY_RANK.none ? [{ code: 'policy_widened', subject: feature }] : [];
}

function aiConfigRaises(args: JsonObject, state: RaiseState): PowerRaise[] {
    const out: PowerRaise[] = [];
    const cfg = state.aiConfig;
    if (isObj(args.providers)) {
        for (const [id, entry] of Object.entries(args.providers)) {
            if (!isObj(entry)) continue;
            const cur = cfg?.providers?.[id];
            if (entry.enabled === true && cur?.enabled !== true) out.push({ code: 'new_recipient', subject: `provider:${id}` });
            if (typeof entry.strongModelId === 'string' && entry.strongModelId && entry.strongModelId !== cur?.strongModelId) out.push({ code: 'new_recipient', subject: `strong:${id}` });
            if (typeof entry.endpointUrl === 'string' && entry.endpointUrl !== cur?.endpointUrl) out.push({ code: 'new_recipient', subject: `endpoint:${id}` });
            if (typeof entry.gatewayUrl === 'string' && entry.gatewayUrl !== cur?.gatewayUrl) out.push({ code: 'new_recipient', subject: `gateway:${id}` });
        }
    }
    if (typeof args.defaultProvider === 'string' && args.defaultProvider !== cfg?.defaultProvider) out.push({ code: 'new_recipient', subject: `default:${args.defaultProvider}` });
    if (isObj(args.personalProviders)) {
        const before = new Set(cfg?.personalProviders?.allowedKinds ?? []);
        for (const k of ids(args.personalProviders.allowedKinds)) if (!before.has(k)) out.push({ code: 'new_recipient', subject: `personal_kind:${k}` });
    }
    if (isObj(args.runtime)) {
        const r = args.runtime;
        const cur = cfg?.runtime;
        // Config illisible (relecture m7) : rang le plus bas pour un outil (`deny`), aucun plafond connu.
        const readable = cfg !== undefined;
        if (r.enabled === true && cur?.enabled !== true) out.push({ code: 'runtime_widened', subject: 'enabled' });
        if (typeof r.maxDelegationDays === 'number' && (!readable || r.maxDelegationDays > (cur?.maxDelegationDays ?? DEFAULT_DELEGATION_DAYS))) out.push({ code: 'runtime_widened', subject: 'maxDelegationDays' });
        if (isObj(r.toolPolicy)) {
            for (const [tool, mode] of Object.entries(r.toolPolicy)) {
                const before = readable ? toolRank(cur?.toolPolicy?.[tool]) : TOOL_RANK.deny;
                if (toolRank(mode) > before) out.push({ code: 'tool_relaxed', subject: tool });
            }
        }
        if (isObj(r.limits)) {
            for (const [k, v] of Object.entries(r.limits)) {
                const before = readable ? cur?.limits?.[k] ?? DEFAULT_LIMITS[k as keyof typeof DEFAULT_LIMITS] : undefined;
                if (typeof v === 'number' && (before === undefined || v > before)) out.push({ code: 'runtime_widened', subject: k });
            }
        }
    }
    return out;
}

/** Hausses produites par UNE action, dans un ordre stable (celui du vecteur). */
export function computeRaises(action: { kind: string; args: JsonObject }, state: RaiseState): PowerRaise[] {
    const { kind, args } = action;
    if (!isConfigKind(kind)) return [];
    switch (kind) {
        case 'org.ai.policy.update': return policyRaises(args, state);
        case 'ai.self.opt_in': {
            const f = typeof args.feature === 'string' ? args.feature : '';
            return args.enabled === true && state.optIns?.[f] !== true ? [{ code: 'self_opt_in', subject: f }] : [];
        }
        case 'org.ai.config.update': return aiConfigRaises(args, state);
        case 'org.modules.update':
            return isObj(args.modules)
                ? Object.entries(args.modules).filter(([m, on]) => on === true && state.modules?.[m] !== true).map(([m]) => ({ code: 'module_enabled' as const, subject: m }))
                : [];
        case 'org.ai.key.set': return [{ code: 'new_recipient', subject: `key:${typeof args.provider === 'string' ? args.provider : ''}` }];
        case 'personal_provider.key.set': return [{ code: 'new_recipient', subject: 'personal_key' }];
        case 'personal_provider.upsert': {
            if (typeof args.providerId !== 'string') return [{ code: 'new_recipient', subject: 'personal_provider' }];
            return typeof args.endpointUrl === 'string' || typeof args.gatewayUrl === 'string' ? [{ code: 'new_recipient', subject: 'personal_endpoint' }] : [];
        }
        case 'org.ai.personal_provider.block': {
            if (args.blocked !== false) return [];
            const row = state.personalProviders?.find(p => p.id === args.providerId);
            return row && row.blocked === false ? [] : [{ code: 'new_recipient', subject: 'personal_unblock' }];
        }
        default: return [];
    }
}

const providerName = (id: string) => ({ openai: 'OpenAI', mistral: 'Mistral', gemini: 'Gemini', custom: 'le serveur personnalisé', gateway: 'la passerelle Synco AI', local: 'le modèle local' } as Record<string, string>)[id] ?? id;

/**
 * Phrase affichée dans la section rouge (une par effet). `who` : bénéficiaire nommé depuis l'état relu (membres ajoutés à
 * une politique, propriétaire d'un fournisseur débloqué), jamais depuis le plan (relecture I4).
 */
export function raiseSentence(r: PowerRaise, who?: string): string {
    const [head, tail = ''] = r.subject.split(':');
    switch (r.code) {
        case 'policy_widened': return `Ouvre « ${FEATURE_LABEL[r.subject] ?? r.subject} » à ${who ? who : 'davantage de membres'}.`;
        case 'self_opt_in':
            return r.subject === 'autonomous_mode'
                ? 'Active pour vous le mode autonome : Synco AI pourra agir en votre absence, sans vous demander chaque action.'
                : 'Active pour vous l’accès web : Synco AI pourra chercher et lire des pages web, et ce qu’il y envoie quitte Synco.';
        case 'tool_relaxed': return `Assouplit l’outil « ${r.subject} » : moins de confirmations demandées.`;
        case 'runtime_widened':
            if (r.subject === 'enabled') return 'Active le mode runtime : Synco AI pourra travailler sur un serveur, en arrière-plan.';
            if (r.subject === 'maxDelegationDays') return 'Allonge la durée pendant laquelle Synco AI garde vos accès en arrière-plan.';
            return `Relève un plafond du mode runtime (${r.subject}).`;
        case 'module_enabled': return `Active le module ${MODULE_LABEL[r.subject] ?? r.subject} : Synco AI y aura de nouveaux outils.`;
        case 'new_recipient':
            switch (head) {
                case 'provider': return `Active ${providerName(tail)} : vos conversations pourront lui être envoyées.`;
                case 'strong': return `Pose un modèle « fort » chez ${providerName(tail)} pour les tâches difficiles.`;
                case 'default': return `Fait de ${providerName(tail)} le fournisseur par défaut.`;
                case 'endpoint': case 'gateway': return `Envoie les données de ${providerName(tail)} vers une nouvelle adresse.`;
                case 'personal_kind': return `Permet aux membres d’ajouter leur propre fournisseur ${providerName(tail)}.`;
                case 'key': return `Pose une clé d’API pour ${providerName(tail)} : ce compte recevra les demandes de l’organisation.`;
                case 'personal_key': return 'Pose la clé de votre fournisseur personnel : il pourra recevoir vos conversations.';
                case 'personal_provider': return 'Ajoute votre propre fournisseur : vos conversations pourront lui être envoyées.';
                case 'personal_endpoint': return 'Envoie les données de votre fournisseur personnel vers une nouvelle adresse.';
                case 'personal_unblock': return `Débloque le fournisseur personnel ${who ? `de ${who}` : 'd’un membre'} : il pourra de nouveau recevoir ses conversations.`;
                default: return 'Envoie des données à un nouveau destinataire.';
            }
    }
}

// ---------------------------------------------------------------------------
// Relecture de l'état courant (réseau : recette manuelle)
// ---------------------------------------------------------------------------

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Relit l'état par les routes normales de l'utilisateur. Ce qui ne se lit pas (politiques d'org sans `ORG_AI`, liste
 * des fournisseurs bloqués sans droit d'admin) reste absent : inconnu, donc compté comme hausse.
 */
export async function loadRaiseState(orgId: string, providerIds: readonly string[] = []): Promise<RaiseState> {
    const { runtimeDeps } = await import('@/services/aiRuntimeUi');
    const { fetchMyFeatures, listPolicies } = await import('@/services/aiFeaturePolicies');
    const { normalizeAiConfig } = await import('@/services/aiProviders');
    const { listPersonalProvidersAdmin } = await import('@/services/aiPersonalProviders');
    const api = runtimeDeps().api;
    const state: RaiseState = {};
    const [org, policies, mine] = await Promise.all([
        api.request('GET', `/api/orgs/${encodeURIComponent(orgId)}`).catch(() => null),
        listPolicies(api, orgId).catch(() => null),
        fetchMyFeatures(api, orgId).catch(() => null),
    ]);
    // Fournisseurs personnels visés (au plus 20 relus) : état et propriétaire (route d'admin ; sans le droit, inconnus).
    const rows = await Promise.all([...new Set(providerIds)].slice(0, 20).map(id =>
        listPersonalProvidersAdmin(api, orgId, { id }).then(p => p.items.find(i => i.id === id) ?? null).catch(() => null)));
    const known = rows.filter((r): r is NonNullable<typeof r> => r !== null);
    if (known.length) state.personalProviders = known.map(r => ({ id: r.id, kind: r.kind, blocked: r.state === 'blocked', userId: r.userId }));
    if (org && org.status === 200 && isRec(org.body) && Array.isArray(org.body.members)) {
        const names: Record<string, string> = {};
        for (const m of org.body.members) {
            if (!isRec(m) || typeof m.userId !== 'string' || !isRec(m.user) || typeof m.user.name !== 'string') continue;
            names[m.userId] = m.user.name;
        }
        state.memberNames = names;
    }
    if (org && org.status === 200 && isRec(org.body) && isRec(org.body.activeModules)) {
        const am = org.body.activeModules;
        state.modules = Object.fromEntries(['todo', 'files', 'ai', 'agenda'].map(m => [m, am[m] === true]));
        const raw = am.aiConfig;
        const cfg = normalizeAiConfig(raw);
        const runtime = isRec(raw) && isRec(raw.runtime) ? raw.runtime : undefined;
        state.aiConfig = {
            defaultProvider: cfg.defaultProvider,
            providers: cfg.providers as NonNullable<RaiseState['aiConfig']>['providers'],
            personalProviders: { allowedKinds: [...(cfg.personalProviders?.allowedKinds ?? ['openai', 'mistral', 'gemini', 'custom', 'gateway'])] },
            ...(runtime && {
                runtime: {
                    enabled: runtime.enabled === true,
                    ...(typeof runtime.maxDelegationDays === 'number' && { maxDelegationDays: runtime.maxDelegationDays }),
                    ...(isRec(runtime.toolPolicy) && { toolPolicy: runtime.toolPolicy as Record<string, string> }),
                    ...(isRec(runtime.limits) && { limits: runtime.limits as Record<string, number> }),
                },
            }),
        };
    }
    if (policies) state.policies = Object.fromEntries(policies.map(p => [p.feature, p.mode]));
    if (mine) state.optIns = Object.fromEntries(mine.filter(f => f.feature === 'autonomous_mode' || f.feature === 'web_access').map(f => [f.feature, f.enabled]));
    return state;
}

/** Noms relus (annuaire de l'org, propriétaires des fournisseurs personnels relus). */
export function namesFromState(state: RaiseState): ConfigNames {
    return {
        member: id => state.memberNames?.[id] ?? null,
        owner: pid => { const uid = state.personalProviders?.find(p => p.id === pid)?.userId; return uid ? state.memberNames?.[uid] ?? null : null; },
    };
}

/** Bénéficiaire d'une hausse, nommé : membres ajoutés à une politique (100 au plus), propriétaire d'un fournisseur. */
export function beneficiary(action: { kind: string; args: JsonObject }, state: RaiseState): string | undefined {
    const names = namesFromState(state);
    if (action.kind === 'org.ai.policy.update') {
        if (action.args.mode === 'all') return 'tous les membres';
        const add = ids(action.args.addMemberIds);
        return add.length ? nameList(add, names, 100) : undefined;
    }
    if (action.kind === 'org.ai.personal_provider.block' && typeof action.args.providerId === 'string') {
        const n = names.owner?.(action.args.providerId);
        return n ? `« ${cleanText(n, 40)} »` : 'un membre que Synco n’a pas pu identifier';
    }
    return undefined;
}

/** Lignes de la section rouge : intitulé nommé et une phrase par hausse, depuis l'état relu. */
export function namedRaiseRows(actions: ReadonlyArray<{ n: number; kind: string; args: JsonObject; label: string }>, state: RaiseState): Array<{ n: number; label: string; sentences: string[] }> {
    const names = namesFromState(state);
    return raisesForPlan(actions, state).map(r => {
        const a = actions.find(x => x.n === r.n)!;
        const who = beneficiary(a, state);
        return { n: r.n, label: isConfigKind(a.kind) ? namedConfigLabel(a.kind, a.args, names) : r.label, sentences: r.raises.map(x => raiseSentence(x, who)) };
    });
}

/** Hausses du plan, action par action (seules les actions qui en ont). */
export function raisesForPlan(actions: ReadonlyArray<{ n: number; kind: string; args: JsonObject; label: string }>, state: RaiseState): Array<{ n: number; label: string; raises: PowerRaise[] }> {
    return actions.map(a => ({ n: a.n, label: a.label, raises: computeRaises(a, state) })).filter(r => r.raises.length > 0);
}

/** Droits relus par l'appareil pour recontrôler la permission à l'affichage (la route exécutée fait foi). */
export async function loadConfigRights(orgId: string): Promise<ConfigRights | null> {
    const { runtimeDeps } = await import('@/services/aiRuntimeUi');
    const { fetchMyFeatures } = await import('@/services/aiFeaturePolicies');
    const api = runtimeDeps().api;
    const [perms, features] = await Promise.all([
        api.request('GET', `/api/orgs/${encodeURIComponent(orgId)}/my-permissions`).catch(() => null),
        fetchMyFeatures(api, orgId).catch(() => []),
    ]);
    if (!perms || perms.status !== 200 || !isRec(perms.body) || !isRec(perms.body.permissions)) return null;
    const granted = Object.entries(perms.body.permissions).filter(([, v]) => v === true).map(([k]) => k);
    return {
        // `my-permissions` rend déjà toutes les permissions au propriétaire.
        isOwner: false,
        permissions: new Set(granted),
        allowedPolicies: new Set(features.filter(f => f.allowed).map(f => f.feature)),
    };
}
