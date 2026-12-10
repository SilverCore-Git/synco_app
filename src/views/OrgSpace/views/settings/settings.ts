import type { Permission } from '@/config/permissions.config';

/** Sous-page d'une entrée (même permission que son parent), affichée en retrait sous lui dans la barre. */
interface settingsSubView {
    name: string;
    route: string;
}

interface settingsView {
    name: string;
    icon: string; // bi 
    route: string; // /settings/{{ route }}
    permission: Permission;
    children?: settingsSubView[];
}


const STATS_SETTINGS_ROUTE = 'OrgSettingsStats';

const settingsViews: settingsView[] = [
    {
        name: 'Paramètres généraux',
        icon: 'bi-gear-fill',
        route: 'OrgSettingsGeneral',
        permission: 'ORG_GENERAL'
    },
    {
        name: 'Gestion des Membres',
        icon: 'bi-people-fill',
        route: 'OrgSettingsMembers',
        permission: 'ORG_MEMBERS'
    },
    {
        name: 'Rôles & Permissions',
        icon: 'bi-shield-lock',
        route: 'OrgSettingsRoles',
        permission: 'ORG_ROLES'
    },
    {
        name: 'Webhooks',
        icon: 'bi-link-45deg',
        route: 'OrgSettingsWebhooks',
        permission: 'ORG_WEBHOOKS'
    },
    {
        name: 'Stockage',
        icon: 'bi-hdd-network',
        route: 'OrgSettingsStorage',
        permission: 'ORG_STORAGE'
    },
    {
        name: 'Synco AI',
        icon: 'bi-robot',
        route: 'OrgSettingsAI',
        permission: 'ORG_AI',
        children: [
            { name: 'Fournisseurs', route: 'OrgSettingsAI' },
            { name: 'Fournisseurs des membres', route: 'OrgSettingsAIMembers' },
            { name: 'Runtime', route: 'OrgSettingsAIRuntime' },
            { name: 'Sécurité', route: 'OrgSettingsAISecurity' },
        ],
    },
    {
        name: 'Liens de partage',
        icon: 'bi-box-arrow-up-right',
        route: 'OrgSettingsLinks',
        permission: 'ORG_STORAGE'
    },
    {
        // Ouvert aussi par SPACE_STATS sur un seul space : voir useSettingsAccess.
        name: 'Statistiques',
        icon: 'bi-bar-chart-line-fill',
        route: STATS_SETTINGS_ROUTE,
        permission: 'ORG_STATS'
    }
]


/** L'entrée d'une route, et sa sous-page s'il y en a une (ex. « Synco AI » › « Runtime »). */
function settingOfRoute(routeName: unknown): { view: settingsView; child: settingsSubView | null } | null {
    for (const view of settingsViews) {
        const child = view.children?.find(c => c.route === routeName) ?? null;
        if (child || view.route === routeName) return { view, child };
    }
    return null;
}

export {
    settingsViews,
    settingOfRoute,
    STATS_SETTINGS_ROUTE
}

export type {
    settingsView,
    settingsSubView
}