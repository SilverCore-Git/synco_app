/**
 * Fabrique des exécutants des kinds de configuration (12 §4.2 bis) : un fichier `planKinds/<kind>.ts` par kind (contrat
 * du dossier), tous construits ici. Exécutant toujours l'appareil (PC149), sensibles (jamais précochés ni « Toujours
 * accepter » : absents de la liste blanche d'`aiAutoAccept.ts`), liés à l'outil `change_org_settings`. Pas un exécutant
 * lui-même (aucun `export default`).
 */
import type { JsonObject, JsonValue } from '@/assets/utils/aiActionPlan';
import { cleanText } from '../plan/planLabels';
import type { PlanKindExecutor } from './registry';
import { CONFIG_SCHEMAS, CONFIG_TOOL, checkConfigArgs, type ConfigKind } from './orgConfigArgs';
import { configClientTools } from './orgConfigClient';

const s = (v: JsonValue | undefined, max = 60): string => (typeof v === 'string' ? cleanText(v, max) : '');
const isObj = (v: JsonValue | undefined): v is JsonObject => !!v && typeof v === 'object' && !Array.isArray(v);

export const FEATURE_LABEL: Readonly<Record<string, string>> = {
    autonomous_mode: 'mode autonome', runtime_mode: 'mode runtime', tool_auto_accept: '« Toujours accepter »', web_access: 'accès web',
    subagents: 'sous-agents', agent_memory: 'mémoire', personal_ai_providers: 'fournisseurs personnels', call_transcription: 'transcription des appels',
};
export const MODULE_LABEL: Readonly<Record<string, string>> = { todo: 'Tâches', files: 'Fichiers', ai: 'Synco AI', agenda: 'Agenda' };
const PROVIDER_LABEL: Readonly<Record<string, string>> = { openai: 'OpenAI', mistral: 'Mistral', gemini: 'Gemini', custom: 'serveur personnalisé', gateway: 'passerelle', local: 'modèle local' };
const provider = (v: JsonValue | undefined) => PROVIDER_LABEL[s(v, 32)] ?? s(v, 32);
const MODE_LABEL: Readonly<Record<string, string>> = { all: 'tous les membres', none: 'personne', list: 'une liste de membres' };

/**
 * Noms relus par l'appareil (relecture I4) : bénéficiaires d'une politique, propriétaire d'un fournisseur personnel.
 * Jamais tirés du plan ; `null` = inconnu de cette org.
 */
export interface ConfigNames {
    member(userId: string): string | null;
    owner?(providerId: string): string | null;
}

const idList = (v: JsonValue | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * « Alice, Bob et 3 autres » : au plus `max` noms (nettoyés), puis le reste compté ; les identifiants inconnus de l'org
 * sont dits à part (« 2 inconnus de l'organisation »), jamais affichés bruts.
 */
export function nameList(userIds: readonly string[], names: ConfigNames, max: number): string {
    const known: string[] = [];
    let unknown = 0;
    for (const id of new Set(userIds)) {
        const n = names.member(id);
        if (n) known.push(`« ${cleanText(n, 40)} »`); else unknown++; // nom choisi par le membre : toujours cité
    }
    const parts = known.slice(0, max);
    const more = known.length - parts.length;
    if (more > 0) parts.push(`${more} autre${more > 1 ? 's' : ''}`);
    if (unknown > 0) parts.push(`${unknown} inconnu${unknown > 1 ? 's' : ''} de l’organisation`);
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}` : (parts[0] ?? '');
}

function configLabel(kind: ConfigKind, a: JsonObject, names?: ConfigNames): string {
    switch (kind) {
        case 'org.settings.update': return `Renommer l’organisation en « ${s(a.name, 80)} »`;
        case 'org.modules.update': {
            const m = isObj(a.modules) ? Object.entries(a.modules) : [];
            const on = m.filter(([, v]) => v === true).map(([k]) => MODULE_LABEL[k] ?? k);
            const off = m.filter(([, v]) => v === false).map(([k]) => MODULE_LABEL[k] ?? k);
            const parts = [on.length ? `activer ${on.join(', ')}` : '', off.length ? `désactiver ${off.join(', ')}` : ''].filter(Boolean);
            return `Modules : ${parts.join(' ; ')}`;
        }
        case 'org.ai.config.update': {
            const parts: string[] = [];
            if (isObj(a.providers)) parts.push(`fournisseurs ${Object.keys(a.providers).map(provider).join(', ')}`);
            if (typeof a.defaultProvider === 'string') parts.push(`par défaut ${provider(a.defaultProvider)}`);
            if (typeof a.reasoningEffort === 'string') parts.push(`réflexion ${s(a.reasoningEffort, 10)}`);
            if (isObj(a.personalProviders)) parts.push('types personnels permis');
            if (isObj(a.runtime)) parts.push('mode runtime');
            return `Configuration de Synco AI : ${parts.join(' · ') || 'réglages'}`;
        }
        case 'org.ai.policy.update': {
            const f = FEATURE_LABEL[s(a.feature, 32)] ?? s(a.feature, 32);
            const addIds = idList(a.addMemberIds);
            const remIds = idList(a.removeMemberIds);
            const add = addIds.length;
            const rem = remIds.length;
            const who = (list: string[]) => (names ? ` (${nameList(list, names, 3)})` : '');
            const bits = [typeof a.mode === 'string' ? `ouvert à ${MODE_LABEL[a.mode] ?? a.mode}` : '', add ? `+${add} membre${add > 1 ? 's' : ''}${who(addIds)}` : '', rem ? `−${rem} membre${rem > 1 ? 's' : ''}${who(remIds)}` : ''];
            return `Politique « ${f} » : ${bits.filter(Boolean).join(', ')}`;
        }
        case 'org.ai.key.set': return `Saisir la clé d’API de ${provider(a.provider)} (carte sécurisée)`;
        case 'org.ai.personal_provider.block': {
            const owner = typeof a.providerId === 'string' ? names?.owner?.(a.providerId) : null;
            const whose = owner ? `de « ${cleanText(owner, 40)} »` : 'd’un membre';
            return `${a.blocked === true ? 'Bloquer' : 'Débloquer'} un fournisseur personnel ${whose}`;
        }
        case 'personal_provider.upsert':
            return typeof a.providerId === 'string' ? `Modifier mon fournisseur personnel${a.label ? ` « ${s(a.label)} »` : ''}` : `Ajouter mon fournisseur personnel « ${s(a.label)} » (${provider(a.kind)})`;
        case 'personal_provider.delete': return 'Supprimer un de mes fournisseurs personnels';
        case 'personal_provider.key.set': return 'Saisir la clé de mon fournisseur personnel (carte sécurisée)';
        case 'ai.self.opt_in': {
            const f = FEATURE_LABEL[s(a.feature, 32)] ?? s(a.feature, 32);
            return a.enabled === true ? `Activer pour moi : ${f}` : `Désactiver pour moi : ${f}`;
        }
    }
}

const META: Readonly<Record<ConfigKind, { icon: string; title: string; chip: [string, string] }>> = {
    'org.settings.update': { icon: 'bi-building-gear', title: 'Réglages généraux de l’organisation', chip: ['réglage général', 'réglages généraux'] },
    'org.modules.update': { icon: 'bi-grid-3x3-gap', title: 'Modules de l’organisation', chip: ['changement de modules', 'changements de modules'] },
    'org.ai.config.update': { icon: 'bi-cpu', title: 'Configuration de Synco AI', chip: ['réglage IA', 'réglages IA'] },
    'org.ai.policy.update': { icon: 'bi-shield-lock', title: 'Politique IA de l’organisation', chip: ['politique IA', 'politiques IA'] },
    'org.ai.key.set': { icon: 'bi-key', title: 'Clé d’API de l’organisation', chip: ['clé à saisir', 'clés à saisir'] },
    'org.ai.personal_provider.block': { icon: 'bi-slash-circle', title: 'Blocage d’un fournisseur personnel', chip: ['blocage', 'blocages'] },
    'personal_provider.upsert': { icon: 'bi-person-gear', title: 'Mon fournisseur personnel', chip: ['fournisseur personnel', 'fournisseurs personnels'] },
    'personal_provider.delete': { icon: 'bi-person-dash', title: 'Suppression d’un fournisseur personnel', chip: ['suppression', 'suppressions'] },
    'personal_provider.key.set': { icon: 'bi-key', title: 'Clé de mon fournisseur personnel', chip: ['clé à saisir', 'clés à saisir'] },
    'ai.self.opt_in': { icon: 'bi-toggle-on', title: 'Mes activations Synco AI', chip: ['activation personnelle', 'activations personnelles'] },
};

/** Intitulé avec les noms relus par l'appareil (section rouge, confirmation hors runtime). */
export const namedConfigLabel = (kind: ConfigKind, a: JsonObject, names: ConfigNames): string => configLabel(kind, a, names);

export function configKind(kind: ConfigKind): PlanKindExecutor {
    const meta = META[kind];
    return {
        kind,
        tool: CONFIG_TOOL,
        schema: CONFIG_SCHEMAS[kind],
        check: (args, refs) => checkConfigArgs(kind, args, refs),
        // Seul un fournisseur personnel créé exporte son identifiant (sa clé peut suivre dans le même plan, `$n.id`).
        exports: kind === 'personal_provider.upsert' ? ['id'] : [],
        // Noms des membres par l'annuaire de l'org (bénéficiaires d'une politique) ; le propriétaire d'un fournisseur
        // personnel est nommé par la section rouge, qui le relit (relecture I4).
        label: (a, r) => configLabel(kind, a, r ? { member: id => r.resolve('user', id) } : undefined),
        chip: n => `${n} ${n > 1 ? meta.chip[1] : meta.chip[0]}`,
        icon: meta.icon,
        title: meta.title,
        // `change_org_settings` hors runtime (relecture I2) : déclaré par chaque kind, le dispatcher le dédoublonne.
        clientTools: configClientTools,
        async execute(args, _planHeader, orgId) {
            const { applyConfigAction } = await import('./orgConfigApply');
            return applyConfigAction(kind, args, orgId);
        },
    };
}
