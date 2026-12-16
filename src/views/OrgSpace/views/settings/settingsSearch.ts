/**
 * Recherche dans les paramètres de l'organisation.
 *
 * Les pages de paramètres sont des routes : le contenu d'une page fermée n'existe pas dans le DOM, on ne peut donc
 * pas le fouiller. On cherche dans cet index déclaré à la main ; chaque entrée pointe vers une route et, le plus
 * souvent, vers un bloc marqué `data-setting="<anchor>"` dans la page (voir revealSetting.ts pour le saut).
 *
 * Ajouter un réglage : poser `data-setting="mon-ancre"` sur son bloc et une entrée ici. settingsSearch.test.ts
 * vérifie que chaque ancre de l'index existe bien dans un .vue des paramètres, et inversement.
 */

import { AI_PROVIDERS } from '@/services/aiProviders';
import { settingOfRoute, settingsViews } from './settings';

interface SettingsSearchEntry {
    /** Clé unique de l'entrée (l'ancre, ou la route pour une page entière). */
    id: string;
    label: string;
    route: string;
    /** Bloc à atteindre dans la page ; absent = la page elle-même. */
    anchor?: string;
    keywords?: string[];
}

interface SettingsSearchResult {
    entry: SettingsSearchEntry;
    /** Page (et sous-page) où se trouve le réglage, ex. « Synco AI › Runtime ». */
    breadcrumb: string;
    icon: string;
}

/** Mots-clés des pages entières, pour qu'une recherche vague (« inviter », « IA ») tombe au moins sur la bonne page. */
const PAGE_KEYWORDS: Record<string, string[]> = {
    OrgSettingsGeneral: ['organisation', 'général', 'réglages'],
    OrgSettingsMembers: ['équipe', 'utilisateurs', 'inviter', 'invitation'],
    OrgSettingsRoles: ['rôle', 'permission', 'droits', 'autorisations', 'accès'],
    OrgSettingsWebhooks: ['intégration', 'bot', 'api', 'automatisation', 'hook'],
    OrgSettingsStorage: ['quota', 'espace disque', 'fichiers', 'utilisation'],
    OrgSettingsAI: ['ia', 'intelligence artificielle', 'assistant', 'llm', 'modèle', 'fournisseur'],
    OrgSettingsAIMembers: ['fournisseurs privés', 'clé personnelle', 'bloquer'],
    OrgSettingsAIRuntime: ['runtime', 'serveur', 'auto-hébergé', 'appairer'],
    OrgSettingsAISecurity: ['sécurité', 'politique', 'risque', 'autoriser'],
    OrgSettingsLinks: ['partage', 'lien public', 'fichiers partagés', 'révoquer'],
    OrgSettingsStats: ['activité', 'usage', 'tableau de bord', 'chiffres'],
};

/** Une entrée par page et sous-page (« Fournisseurs » a la même route que « Synco AI » : une seule entrée). */
const pageEntries: SettingsSearchEntry[] = settingsViews.flatMap(view => [
    { id: view.route, label: view.name, route: view.route, keywords: PAGE_KEYWORDS[view.route] },
    ...(view.children ?? [])
        .filter(child => child.route !== view.route)
        .map(child => ({ id: child.route, label: child.name, route: child.route, keywords: PAGE_KEYWORDS[child.route] })),
]);

/** Libellés des politiques : les mêmes titres que FeaturePolicyCard.vue. */
const POLICY_ENTRIES: Array<[feature: string, label: string, keywords: string[]]> = [
    ['autonomous_mode', 'Mode autonome', ['agent', 'autonomie', 'salons']],
    ['runtime_mode', 'Mode runtime', ['agent', 'serveur']],
    ['tool_auto_accept', '« Toujours accepter » une action', ['agent', 'outils', 'validation', 'confirmation']],
    ['web_access', "Accès web de l'agent", ['internet', 'recherche web', 'navigation']],
    ['subagents', 'Sous-agents', ['agent', 'délégation']],
    ['agent_memory', "Mémoire de l'agent", ['souvenirs', 'mémoire']],
    ['personal_ai_providers', 'Fournisseurs IA privés', ['clé personnelle', 'clé api', 'membres']],
    ['call_transcription', 'Transcription des appels', ['appel vocal', 'salon vocal', 'voix', 'retranscription', 'compte rendu']],
];

const settingEntries: SettingsSearchEntry[] = [
    // Paramètres généraux
    { id: 'general-logo', label: "Logo de l'organisation", route: 'OrgSettingsGeneral', keywords: ['image', 'avatar', 'photo', 'icône'] },
    { id: 'general-name', label: "Nom de l'organisation", route: 'OrgSettingsGeneral', keywords: ['renommer', 'titre'] },
    { id: 'general-modules', label: 'Modules & fonctionnalités', route: 'OrgSettingsGeneral', keywords: ['activer', 'désactiver', 'options'] },
    { id: 'general-module-todo', label: 'Module Tâches', route: 'OrgSettingsGeneral', keywords: ['todo', 'to-do', 'kanban'] },
    { id: 'general-module-files', label: 'Module Fichiers', route: 'OrgSettingsGeneral', keywords: ['drive', 'documents'] },
    { id: 'general-module-ai', label: 'Module Synco AI', route: 'OrgSettingsGeneral', keywords: ['ia', 'assistant'] },
    { id: 'general-module-agenda', label: 'Module Agenda', route: 'OrgSettingsGeneral', keywords: ['calendrier', 'événements', 'réunions'] },
    { id: 'general-module-whiteboard', label: 'Module Tableau blanc', route: 'OrgSettingsGeneral', keywords: ['excalidraw', 'dessin', 'schéma', 'whiteboard'] },
    { id: 'general-delete', label: "Supprimer l'organisation", route: 'OrgSettingsGeneral', keywords: ['zone de danger', 'effacer', 'fermer'] },

    // Membres
    { id: 'members-capacity', label: 'Capacité et limite de membres', route: 'OrgSettingsMembers', keywords: ['places', 'quota', 'licences', 'sièges'] },
    { id: 'members-list', label: 'Liste des membres', route: 'OrgSettingsMembers', keywords: ['rôle', 'exclure', 'expulser', 'retirer', 'utilisateurs'] },
    { id: 'members-invite-links', label: "Liens d'invitation", route: 'OrgSettingsMembers', keywords: ['inviter', 'rejoindre', 'expiration', 'utilisations'] },
    { id: 'members-email-invites', label: 'Invitations par e-mail', route: 'OrgSettingsMembers', keywords: ['inviter', 'mail', 'courriel', 'renvoyer'] },

    // Rôles
    { id: 'roles-list', label: 'Liste des rôles', route: 'OrgSettingsRoles', keywords: ['créer un rôle', 'nouveau rôle', 'ordre', 'hiérarchie'] },
    { id: 'roles-permissions', label: "Permissions d'un rôle", route: 'OrgSettingsRoles', keywords: ['droits', 'autorisations', 'accès', 'couleur'] },

    // Stockage
    { id: 'storage-usage', label: 'Stockage utilisé', route: 'OrgSettingsStorage', keywords: ['quota', 'espace disque', 'capacité'] },
    { id: 'storage-spaces', label: 'Stockage par espace de travail', route: 'OrgSettingsStorage', keywords: ['répartition', 'spaces'] },
    { id: 'storage-files', label: 'Fichiers stockés', route: 'OrgSettingsStorage', keywords: ['supprimer des fichiers', 'nettoyer', 'libérer'] },

    // Synco AI › Fournisseurs
    { id: 'ai-local-providers', label: 'Fournisseurs locaux et auto-hébergés', route: 'OrgSettingsAI', keywords: ['local', 'webgpu', 'passerelle', 'gateway'] },
    { id: 'ai-cloud-providers', label: 'Fournisseurs API cloud', route: 'OrgSettingsAI', keywords: ['clé api', 'cloud'] },
    ...AI_PROVIDERS.map(p => ({
        id: `ai-provider-${p.id}`, label: p.name, route: 'OrgSettingsAI', keywords: ['fournisseur', 'clé api', 'modèles', p.id],
    })),
    { id: 'ai-default-provider', label: 'Fournisseur par défaut', route: 'OrgSettingsAI', keywords: ['modèle par défaut'] },
    { id: 'ai-personal-kinds', label: 'Types de fournisseurs privés permis', route: 'OrgSettingsAI', keywords: ['membres', 'clé personnelle'] },
    { id: 'ai-web-search', label: 'Recherche sur le web', route: 'OrgSettingsAI', keywords: ['internet', 'accès web', 'navigation', 'web search', 'service de recherche', 'linkup', 'brave', 'staan', 'mojeek'] },
    { id: 'ai-reasoning', label: 'Profondeur de réflexion par défaut', route: 'OrgSettingsAI', keywords: ['raisonnement', 'reasoning', 'effort', 'tokens'] },

    // Synco AI › Fournisseurs des membres
    { id: 'ai-members-providers', label: 'Fournisseurs ajoutés par les membres', route: 'OrgSettingsAIMembers', keywords: ['bloquer', 'clé personnelle'] },

    // Synco AI › Runtime
    { id: 'ai-runtime', label: 'Runtime de l’organisation', route: 'OrgSettingsAIRuntime', keywords: ['appairer', 'désappairer', 'serveur', 'auto-hébergé'] },
    { id: 'ai-runtime-policy', label: 'Politique du runtime', route: 'OrgSettingsAIRuntime', keywords: ['autoriser', 'délégation'] },

    // Synco AI › Sécurité
    ...POLICY_ENTRIES.map(([feature, label, keywords]) => ({
        id: `ai-policy-${feature}`, label, route: 'OrgSettingsAISecurity', keywords: ['politique', ...keywords],
    })),
    { id: 'ai-policy-journal', label: 'Journal des politiques', route: 'OrgSettingsAISecurity', keywords: ['historique', 'audit', 'changements'] },
].map(e => ({ ...e, anchor: e.id }));

const SETTINGS_SEARCH_INDEX: SettingsSearchEntry[] = [...pageEntries, ...settingEntries];

/** Minuscules, sans accents ni apostrophes typographiques : « Rôle » et « role » se valent. */
const normalize = (s: string) => s
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`]/g, "'")
    .toLowerCase();

const words = (s: string) => normalize(s).split(/[^a-z0-9]+/).filter(Boolean);

function breadcrumbOf(route: string): { breadcrumb: string; icon: string } {
    const found = settingOfRoute(route);
    if (!found) return { breadcrumb: '', icon: 'bi-gear' };
    const child = found.child && found.child.route !== found.view.route ? found.child : null;
    return { breadcrumb: child ? `${found.view.name} › ${child.name}` : found.view.name, icon: found.view.icon };
}

/**
 * Score d'une entrée (plus petit = meilleur), ou null si elle ne correspond pas.
 * Chaque mot de la requête doit commencer un mot du libellé, des mots-clés ou du nom de la page ;
 * le libellé passe avant les mots-clés, qui passent avant la page.
 */
function scoreOf(entry: SettingsSearchEntry, queryWords: string[], query: string): number | null {
    const label = words(entry.label);
    const keywords = (entry.keywords ?? []).flatMap(words);
    const page = words(breadcrumbOf(entry.route).breadcrumb);

    let score = 0;
    for (const q of queryWords) {
        if (label.some(w => w.startsWith(q))) continue;
        if (keywords.some(w => w.startsWith(q))) { score += 2; continue; }
        if (page.some(w => w.startsWith(q))) { score += 3; continue; }
        return null;
    }
    // Libellé qui commence par la requête entière : en tête. Les pages passent après leurs réglages à score égal.
    if (normalize(entry.label).startsWith(query)) score -= 1;
    if (!entry.anchor) score += 0.5;
    return score;
}

/**
 * Réglages correspondant à `query`, du plus pertinent au moins pertinent (ordre de l'index à égalité).
 * `canSeeRoute` écarte les pages que le membre ne voit pas dans la liste des paramètres.
 */
function searchSettings(query: string, canSeeRoute: (route: string) => boolean, limit = 12): SettingsSearchResult[] {
    const normalized = normalize(query).trim();
    const queryWords = words(normalized);
    if (!queryWords.length) return [];

    return SETTINGS_SEARCH_INDEX
        .filter(entry => canSeeRoute(entry.route))
        .map((entry, order) => ({ entry, order, score: scoreOf(entry, queryWords, normalized) }))
        .filter((r): r is { entry: SettingsSearchEntry; order: number; score: number } => r.score !== null)
        .sort((a, b) => a.score - b.score || a.order - b.order)
        .slice(0, limit)
        .map(({ entry }) => ({ entry, ...breadcrumbOf(entry.route) }));
}

export { SETTINGS_SEARCH_INDEX, searchSettings };
export type { SettingsSearchEntry, SettingsSearchResult };
