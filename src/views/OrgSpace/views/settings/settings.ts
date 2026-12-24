/**
 * Registre des paramètres de l'organisation : la seule source de leur arborescence.
 *
 *   groupe (titre dans la barre, pas de page)
 *     └─ section (une page, avec son icône)
 *          └─ sous-section (une page, en retrait sous sa section)
 *
 * Les routes (router.ts), la barre de gauche (ThreadsBar), la recherche (settingsSearch.ts), les titres d'onglets
 * (appTabs.ts) et la position donnée à Synco AI (appLocation.ts) se déduisent tous de SETTINGS_GROUPS.
 *
 * Ajouter une page : une entrée dans `sections` (ou dans `children` d'une section), avec sa route, son chemin et son
 * composant. Rien d'autre à câbler. Une section qui n'a que des sous-sections peut omettre `component` : elle mène
 * alors à sa première sous-section visible.
 *
 * Renommer une adresse : garder l'ancienne dans `aliases`, elle redirige (onglets ouverts, liens enregistrés).
 */

import type { Component } from 'vue';
import type { RouteRecordRaw } from 'vue-router';
import type { Permission } from '@/config/permissions.config';

/** Modules d'organisation (activeModules) dont une page peut dépendre. */
type SettingsModule = 'todo' | 'files' | 'ai' | 'agenda' | 'whiteboard';

/** 'stats' : accès calculé à part, ORG_STATS ou SPACE_STATS sur un space (voir useSettingsAccess).
 *  'setup' : la configuration guidée, ouverte à qui a l'un des droits de ses parcours (SETUP_PERMISSIONS). */
type SettingsPermission = Permission | 'stats' | 'setup';

/** Droits qui ouvrent la configuration guidée : ceux que ses questions règlent (setup/setupModel.ts). */
const SETUP_PERMISSIONS: Permission[] = ['ORG_GENERAL', 'ORG_MEMBERS', 'ORG_ROLES', 'ORG_STORAGE', 'ORG_AI'];

type LazyComponent = () => Promise<Component | { default: Component }>;

interface SettingsPageDef {
    /** Nom de la route (unique, préfixé OrgSettings). */
    route: string;
    /** Chemin sous /settings ; pour une sous-section, relatif à sa section. */
    path: string;
    name: string;
    /** Icône bootstrap : requise pour une section, ignorée pour une sous-section. */
    icon?: string;
    component?: LazyComponent;
    /** Props fixes passées au composant (ex. la partie d'une vue partagée entre deux pages). */
    props?: Record<string, unknown>;
    /** Héritée de la section, puis du groupe, si absente. */
    permission?: SettingsPermission;
    /** Au moins un de ces modules doit être actif. Hérité comme la permission. */
    modules?: SettingsModule[];
    /** Mots-clés pour la recherche des paramètres. */
    keywords?: string[];
    /** Anciennes adresses, qui redirigent vers celle-ci. */
    aliases?: { path: string; route?: string }[];
    children?: SettingsPageDef[];
}

interface SettingsGroupDef {
    id: string;
    name: string;
    permission?: SettingsPermission;
    modules?: SettingsModule[];
    sections: SettingsPageDef[];
}

const STATS_SETTINGS_ROUTE = 'OrgSettingsStats';

const GeneralSettings = () => import('./views/GeneralSettings.vue');
const MembersSettings = () => import('./views/MembersSettings.vue');
const AISettings = () => import('./views/AISettings.vue');
const AISettingsSection = () => import('./views/AISettingsSection.vue');

const SETTINGS_GROUPS: SettingsGroupDef[] = [
    {
        id: 'organization',
        name: 'Organisation',
        permission: 'ORG_GENERAL',
        sections: [
            {
                route: 'OrgSettingsSetup', path: 'setup', name: 'Configuration', icon: 'bi-signpost-2',
                component: () => import('./views/SetupSettings.vue'), permission: 'setup',
                keywords: ['configurer', 'onboarding', 'premiers pas', 'questions', 'parcours', 'assistant', 'démarrer'],
            },
            {
                route: 'OrgSettingsProfile', path: 'profile', name: 'Profil', icon: 'bi-building',
                component: GeneralSettings,
                keywords: ['organisation', 'nom', 'logo', 'identité'],
                aliases: [{ path: 'general', route: 'OrgSettingsGeneral' }],
            },
            {
                route: 'OrgSettingsModules', path: 'modules', name: 'Modules', icon: 'bi-grid',
                component: () => import('./views/ModulesSettings.vue'),
                keywords: ['fonctionnalités', 'activer', 'désactiver', 'options', 'ajouter', 'retirer'],
            },
        ],
    },
    {
        id: 'people',
        name: 'Personnes',
        sections: [
            {
                route: 'OrgSettingsMembers', path: 'members', name: 'Membres', icon: 'bi-people-fill',
                permission: 'ORG_MEMBERS', component: MembersSettings,
                keywords: ['équipe', 'utilisateurs', 'exclure', 'capacité'],
            },
            {
                route: 'OrgSettingsInvitations', path: 'invitations', name: 'Invitations', icon: 'bi-envelope-plus',
                permission: 'ORG_MEMBERS', component: () => import('./views/InvitationsSettings.vue'),
                keywords: ['inviter', 'invitation', 'rejoindre', 'lien', 'e-mail'],
            },
            {
                route: 'OrgSettingsRoles', path: 'roles', name: 'Rôles et permissions', icon: 'bi-shield-lock',
                permission: 'ORG_ROLES', component: () => import('./views/RolesSettings.vue'),
                keywords: ['rôle', 'permission', 'droits', 'autorisations', 'accès'],
            },
        ],
    },
    {
        id: 'ai',
        name: 'Synco AI',
        permission: 'ORG_AI',
        modules: ['ai'],
        sections: [
            {
                route: 'OrgSettingsAIProviders', path: 'ai/providers', name: 'Fournisseurs', icon: 'bi-cpu',
                component: AISettings, props: { part: 'providers' },
                keywords: ['ia', 'intelligence artificielle', 'assistant', 'llm', 'modèle', 'fournisseur'],
                aliases: [{ path: 'ai', route: 'OrgSettingsAI' }],
            },
            {
                route: 'OrgSettingsAIWebSearch', path: 'ai/web-search', name: 'Recherche web', icon: 'bi-globe2',
                component: AISettings, props: { part: 'web-search' },
                keywords: ['internet', 'accès web', 'navigation', 'web search'],
            },
            {
                route: 'OrgSettingsAITranscription', path: 'ai/transcription', name: 'Transcription', icon: 'bi-mic',
                component: () => import('./views/TranscriptionSettings.vue'),
                keywords: ['transcription', 'whisper', 'voxtral', 'appels', 'vocaux', 'speech to text', 'voix'],
            },
            {
                route: 'OrgSettingsAIMemberKeys', path: 'ai/member-keys', name: 'Fournisseurs privés', icon: 'bi-key',
                component: AISettings, props: { part: 'member-keys' },
                keywords: ['fournisseurs des membres', 'clés des membres', 'clé personnelle', 'bloquer'],
                aliases: [{ path: 'ai/members', route: 'OrgSettingsAIMembers' }],
            },
            {
                route: 'OrgSettingsAIRuntime', path: 'ai/runtime', name: 'Runtime', icon: 'bi-hdd-rack',
                component: AISettingsSection, props: { part: 'runtime' },
                keywords: ['runtime', 'serveur', 'auto-hébergé', 'appairer'],
            },
            {
                route: 'OrgSettingsAISecurity', path: 'ai/security', name: 'Sécurité', icon: 'bi-shield-check',
                component: AISettingsSection, props: { part: 'security' },
                keywords: ['sécurité', 'politique', 'risque', 'autoriser', 'journal'],
            },
        ],
    },
    {
        id: 'files',
        name: 'Fichiers',
        permission: 'ORG_STORAGE',
        modules: ['files'],
        sections: [
            {
                route: 'OrgSettingsStorage', path: 'storage', name: 'Stockage', icon: 'bi-hdd-network',
                component: () => import('./views/StorageSettings.vue'),
                keywords: ['quota', 'espace disque', 'fichiers', 'utilisation'],
            },
            {
                route: 'OrgSettingsLinks', path: 'links', name: 'Liens de partage', icon: 'bi-box-arrow-up-right',
                component: () => import('./views/LinksSettings.vue'),
                keywords: ['partage', 'lien public', 'fichiers partagés', 'révoquer'],
            },
        ],
    },
    {
        id: 'integrations',
        name: 'Intégrations',
        sections: [
            {
                route: 'OrgSettingsWebhooks', path: 'webhooks', name: 'Webhooks', icon: 'bi-link-45deg',
                permission: 'ORG_WEBHOOKS', component: () => import('./views/WebhooksSettings.vue'),
                keywords: ['intégration', 'bot', 'api', 'automatisation', 'hook'],
            },
        ],
    },
    {
        // Une page par module, comme le groupe Synco AI. Droits : ORG_STATS (organisation) ou SPACE_STATS (un espace).
        id: 'stats',
        name: 'Statistiques',
        permission: 'stats',
        sections: [
            {
                route: STATS_SETTINGS_ROUTE, path: 'stats', name: 'Vue d’ensemble', icon: 'bi-speedometer2',
                component: () => import('./views/stats/StatsOverview.vue'),
                keywords: ['statistiques', 'activité', 'usage', 'tableau de bord', 'chiffres', 'membres actifs'],
            },
            {
                route: 'OrgSettingsStatsMessages', path: 'stats/messages', name: 'Messages', icon: 'bi-chat-dots',
                component: () => import('./views/stats/StatsMessages.vue'),
                keywords: ['statistiques', 'salons', 'réactions', 'qui écrit'],
            },
            {
                route: 'OrgSettingsStatsTasks', path: 'stats/tasks', name: 'Tâches', icon: 'bi-list-check',
                modules: ['todo'], component: () => import('./views/stats/StatsTasks.vue'),
                keywords: ['statistiques', 'retard', 'terminées', 'délai'],
            },
            {
                route: 'OrgSettingsStatsFiles', path: 'stats/files', name: 'Fichiers', icon: 'bi-file-earmark',
                modules: ['files'], component: () => import('./views/stats/StatsFiles.vue'),
                keywords: ['statistiques', 'volume', 'envois', 'plus gros fichiers'],
            },
            {
                route: 'OrgSettingsStatsAgenda', path: 'stats/agenda', name: 'Agenda', icon: 'bi-calendar3',
                modules: ['agenda'], component: () => import('./views/stats/StatsAgenda.vue'),
                keywords: ['statistiques', 'réunions', 'invitations', 'événements'],
            },
            {
                route: 'OrgSettingsStatsAI', path: 'stats/ai', name: 'Synco AI', icon: 'bi-robot',
                modules: ['ai'], component: () => import('./views/stats/StatsAi.vue'),
                keywords: ['statistiques', 'requêtes', 'jetons', 'tokens', 'consommation'],
            },
            {
                route: 'OrgSettingsStatsWhiteboards', path: 'stats/whiteboards', name: 'Tableaux blancs', icon: 'bi-easel',
                modules: ['whiteboard'], component: () => import('./views/stats/StatsWhiteboards.vue'),
                keywords: ['statistiques', 'tableau blanc'],
            },
        ],
    },
];

/** Une page du registre, avec ce qu'elle hérite de sa section et de son groupe. */
interface SettingsNode {
    route: string;
    /** Chemin complet sous /settings. */
    path: string;
    name: string;
    /** Icône de la section (une sous-section prend celle de sa section). */
    icon: string;
    permission: SettingsPermission;
    modules: SettingsModule[];
    keywords: string[];
    group: SettingsGroupDef;
    section: SettingsPageDef;
    /** null pour une section. */
    sub: SettingsPageDef | null;
    def: SettingsPageDef;
}

function flatten(groups: SettingsGroupDef[]): SettingsNode[] {
    const nodes: SettingsNode[] = [];
    for (const group of groups) {
        for (const section of group.sections) {
            const node = (def: SettingsPageDef, sub: SettingsPageDef | null): SettingsNode => {
                const permission = def.permission ?? section.permission ?? group.permission;
                if (!permission) throw new Error(`Paramètres : aucune permission pour ${def.route}`);
                return {
                    route: def.route,
                    path: sub ? `${section.path}/${def.path}` : def.path,
                    name: def.name,
                    icon: section.icon ?? 'bi-gear',
                    permission,
                    modules: def.modules ?? section.modules ?? group.modules ?? [],
                    keywords: def.keywords ?? [],
                    group, section, sub, def,
                };
            };
            nodes.push(node(section, null));
            for (const child of section.children ?? []) nodes.push(node(child, child));
        }
    }
    return nodes;
}

const SETTINGS_NODES: SettingsNode[] = flatten(SETTINGS_GROUPS);

/** Les pages d'une section : ses sous-sections, dans l'ordre du registre. */
const childrenOf = (node: SettingsNode, nodes = SETTINGS_NODES): SettingsNode[] =>
    node.sub ? [] : nodes.filter(n => n.section === node.section && n.sub);

/** La page d'une route, y compris d'une ancienne adresse. */
function settingsNodeOf(routeName: unknown, nodes = SETTINGS_NODES): SettingsNode | null {
    if (typeof routeName !== 'string') return null;
    return nodes.find(n => n.route === routeName || n.def.aliases?.some(a => a.route === routeName)) ?? null;
}

/** Fil d'Ariane d'une page : groupe, section, sous-section (ex. ['Synco AI', 'Runtime']). */
const settingsTrail = (node: SettingsNode): string[] =>
    [node.group.name, node.section.name, ...(node.sub ? [node.sub.name] : [])];

/** Ce qu'il faut savoir du membre pour décider des pages qu'il voit. */
interface SettingsAccessContext {
    can: (permission: Permission) => boolean;
    canSeeStats: boolean;
    /** Tous les parcours de la configuration guidée que le membre peut faire sont faits : la page Configuration prend
     *  une coche pour icône, et n'est plus la page d'arrivée des paramètres. */
    setupDone?: boolean;
    modules: Partial<Record<SettingsModule, boolean>>;
}

/** Une page est visible si le membre a sa permission et qu'un de ses modules est actif ; une section sans composant,
 *  si l'une de ses sous-sections l'est. */
function isSettingsNodeVisible(node: SettingsNode, ctx: SettingsAccessContext, nodes = SETTINGS_NODES): boolean {
    const allowed = node.permission === 'stats' ? ctx.canSeeStats
        : node.permission === 'setup' ? SETUP_PERMISSIONS.some(p => ctx.can(p))
            : ctx.can(node.permission);
    if (!allowed) return false;
    if (node.modules.length && !node.modules.some(m => ctx.modules[m])) return false;
    if (!node.sub && !node.def.component) return childrenOf(node, nodes).some(c => isSettingsNodeVisible(c, ctx, nodes));
    return true;
}

/** La route où mène un clic sur une page : elle-même, ou la première sous-section visible d'une section sans composant. */
function settingsTargetRoute(node: SettingsNode, ctx: SettingsAccessContext, nodes = SETTINGS_NODES): string | null {
    if (!isSettingsNodeVisible(node, ctx, nodes)) return null;
    if (node.def.component) return node.route;
    return childrenOf(node, nodes).find(c => isSettingsNodeVisible(c, ctx, nodes))?.route ?? null;
}

/** Icône de la page Configuration une fois la configuration finie. */
const SETUP_DONE_ICON = 'bi-check2-circle';

/** L'icône d'une page : la coche pour la Configuration finie, sinon celle du registre. */
const settingsIcon = (node: SettingsNode, ctx: Pick<SettingsAccessContext, 'setupDone'>): string =>
    (node.def.permission === 'setup' && ctx.setupDone ? SETUP_DONE_ICON : node.icon);

/** La première page qu'un membre peut ouvrir, dans l'ordre du registre ; la Configuration finie est passée. */
function firstSettingsRoute(ctx: SettingsAccessContext, nodes = SETTINGS_NODES): string | null {
    for (const node of nodes) {
        if (node.def.permission === 'setup' && ctx.setupDone) continue;
        const target = settingsTargetRoute(node, ctx, nodes);
        if (target) return target;
    }
    return null;
}

/** Arborescence affichée dans la barre : groupes non vides, sections visibles et leurs sous-sections visibles. */
interface SettingsNavGroup {
    group: SettingsGroupDef;
    sections: { node: SettingsNode; target: string; icon: string; children: SettingsNode[] }[];
}

function settingsNav(ctx: SettingsAccessContext, nodes = SETTINGS_NODES): SettingsNavGroup[] {
    const groups = [...new Set(nodes.map(n => n.group))];
    return groups
        .map(group => ({
            group,
            sections: nodes
                .filter(n => n.group === group && !n.sub)
                .flatMap(node => {
                    const target = settingsTargetRoute(node, ctx, nodes);
                    if (!target) return [];
                    return [{ node, target, icon: settingsIcon(node, ctx), children: childrenOf(node, nodes).filter(c => isSettingsNodeVisible(c, ctx, nodes)) }];
                }),
        }))
        .filter(g => g.sections.length > 0);
}

/** Routes enfants de /settings : une par page, plus une redirection par ancienne adresse. */
function buildSettingsRoutes(groups = SETTINGS_GROUPS): RouteRecordRaw[] {
    const nodes = flatten(groups);
    return nodes.flatMap((node): RouteRecordRaw[] => {
        const first = childrenOf(node, nodes)[0];
        const page: RouteRecordRaw = node.def.component
            ? { path: node.path, name: node.route, component: node.def.component, props: node.def.props ?? {} }
            : first
                ? { path: node.path, name: node.route, redirect: { name: first.route } }
                : (() => { throw new Error(`Paramètres : ${node.route} n'a ni composant ni sous-section`); })();
        const aliases = (node.def.aliases ?? []).map((a): RouteRecordRaw => ({
            path: a.path,
            ...(a.route ? { name: a.route } : {}),
            redirect: { name: node.route },
        }));
        return [page, ...aliases];
    });
}

export {
    SETTINGS_GROUPS,
    SETTINGS_NODES,
    STATS_SETTINGS_ROUTE,
    buildSettingsRoutes,
    childrenOf,
    firstSettingsRoute,
    flatten as flattenSettings,
    isSettingsNodeVisible,
    settingsIcon,
    settingsNav,
    settingsNodeOf,
    settingsTargetRoute,
    settingsTrail,
};

export type {
    SettingsAccessContext,
    SettingsGroupDef,
    SettingsModule,
    SettingsNavGroup,
    SettingsNode,
    SettingsPageDef,
    SettingsPermission,
};
