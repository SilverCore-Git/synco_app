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
import { SETTINGS_NODES, settingsNodeOf, settingsTrail } from './settings';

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
    /** Groupe, page (et sous-page) où se trouve le réglage, ex. « Synco AI › Runtime ». */
    breadcrumb: string;
    icon: string;
}

/** Une entrée par page et sous-page du registre, avec ses mots-clés : une recherche vague (« inviter », « IA ») tombe
 *  au moins sur la bonne page. */
const pageEntries: SettingsSearchEntry[] = SETTINGS_NODES.map(node => ({
    id: node.route, label: node.name, route: node.route, keywords: node.keywords,
}));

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
    ['voice_note_transcription', 'Transcription des messages vocaux', ['vocal', 'message vocal', 'voix', 'retranscription', 'transcrire']],
    ['cloud_transcription', 'Transcription dans le cloud', ['cloud', 'mistral', 'voxtral', 'scaleway', 'ovh', 'openai', 'gemini', 'whisper', 'voix']],
];

/** Règles réglées sur la page de leur sujet plutôt que dans Sécurité (voir AISettingsSection.vue). */
const POLICY_PAGE: Record<string, string> = {
    web_access: 'OrgSettingsAIWebSearch',
    personal_ai_providers: 'OrgSettingsAIMemberKeys',
    runtime_mode: 'OrgSettingsAIRuntime',
    cloud_transcription: 'OrgSettingsAITranscription',
};

const settingEntries: SettingsSearchEntry[] = [
    // Organisation › Configuration, Profil et Modules
    { id: 'setup-parcours', label: 'Configuration guidée, parcours par module', route: 'OrgSettingsSetup', keywords: ['configurer les tâches', 'configurer les fichiers', 'configurer synco ai', 'questions', 'onboarding'] },
    { id: 'general-logo', label: "Logo de l'organisation", route: 'OrgSettingsProfile', keywords: ['image', 'avatar', 'photo', 'icône'] },
    { id: 'general-name', label: "Nom de l'organisation", route: 'OrgSettingsProfile', keywords: ['renommer', 'titre'] },
    { id: 'general-modules', label: 'Modules & fonctionnalités', route: 'OrgSettingsModules', keywords: ['activer', 'désactiver', 'options', 'retirer', 'rendre', 'résilier', 'forfait', 'offre'] },
    { id: 'general-module-todo', label: 'Module Tâches', route: 'OrgSettingsModules', keywords: ['todo', 'to-do', 'kanban'] },
    { id: 'general-module-files', label: 'Module Fichiers', route: 'OrgSettingsModules', keywords: ['drive', 'documents'] },
    { id: 'general-module-ai', label: 'Module Synco AI', route: 'OrgSettingsModules', keywords: ['ia', 'assistant'] },
    { id: 'general-module-agenda', label: 'Module Agenda', route: 'OrgSettingsModules', keywords: ['calendrier', 'événements', 'réunions'] },
    { id: 'general-module-whiteboard', label: 'Module Tableau blanc', route: 'OrgSettingsModules', keywords: ['excalidraw', 'dessin', 'schéma', 'whiteboard'] },
    { id: 'general-module-office', label: 'Module Office (bêta)', route: 'OrgSettingsModules', keywords: ['word', 'excel', 'powerpoint', 'docx', 'xlsx', 'pptx', 'traitement de texte', 'tableur', 'présentation', 'beta'] },
    { id: 'modules-add', label: 'Ajouter un module au forfait', route: 'OrgSettingsModules', keywords: ['acheter', 'offre', 'forfait', 'facturation'] },
    { id: 'general-delete', label: "Supprimer l'organisation", route: 'OrgSettingsProfile', keywords: ['zone de danger', 'effacer', 'fermer'] },

    // Personnes › Membres et Invitations
    { id: 'members-capacity', label: 'Capacité et limite de membres', route: 'OrgSettingsMembers', keywords: ['places', 'quota', 'licences', 'sièges'] },
    { id: 'members-list', label: 'Liste des membres', route: 'OrgSettingsMembers', keywords: ['rôle', 'exclure', 'expulser', 'retirer', 'utilisateurs'] },
    { id: 'members-invite-links', label: "Liens d'invitation", route: 'OrgSettingsInvitations', keywords: ['inviter', 'rejoindre', 'expiration', 'utilisations', 'durée', 'validité'] },
    { id: 'members-email-invites', label: 'Invitations par e-mail', route: 'OrgSettingsInvitations', keywords: ['inviter', 'mail', 'courriel', 'renvoyer', 'plusieurs adresses', 'révoquer'] },

    // Rôles
    { id: 'roles-list', label: 'Liste des rôles', route: 'OrgSettingsRoles', keywords: ['créer un rôle', 'nouveau rôle', 'ordre', 'hiérarchie'] },
    { id: 'roles-identity', label: "Nom et couleur d'un rôle", route: 'OrgSettingsRoles', keywords: ['renommer', 'couleur', 'membres du rôle'] },
    { id: 'roles-permissions', label: "Permissions d'un rôle", route: 'OrgSettingsRoles', keywords: ['droits', 'autorisations', 'accès', 'interdire', 'refuser'] },
    { id: 'roles-delete', label: 'Supprimer un rôle', route: 'OrgSettingsRoles', keywords: ['effacer', 'retirer un rôle'] },

    // Stockage
    { id: 'storage-usage', label: 'Stockage utilisé', route: 'OrgSettingsStorage', keywords: ['quota', 'espace disque', 'capacité'] },
    { id: 'storage-plan', label: 'Forfait de stockage', route: 'OrgSettingsStorage', keywords: ['changer de forfait', 'plus d’espace', 'augmenter', 'réduire', 'abonnement', 'offre'] },
    { id: 'storage-spaces', label: 'Stockage par espace de travail', route: 'OrgSettingsStorage', keywords: ['répartition', 'spaces'] },
    { id: 'storage-files', label: 'Fichiers stockés', route: 'OrgSettingsStorage', keywords: ['supprimer des fichiers', 'nettoyer', 'libérer'] },
    { id: 'links-list', label: 'Liens de partage de l’organisation', route: 'OrgSettingsLinks', keywords: ['révoquer un lien', 'lien public', 'mot de passe', 'téléchargement', 'journal', 'prolonger', 'suspendu'] },

    // Intégrations › Webhooks
    { id: 'webhooks-list', label: 'Webhooks de l’organisation', route: 'OrgSettingsWebhooks', keywords: ['intégration', 'github', 'grafana', 'adresse', 'url', 'signature', 'secret', 'refusé', 'pause', 'tester'] },
    { id: 'webhooks-create', label: 'Créer un webhook', route: 'OrgSettingsWebhooks', keywords: ['nouveau webhook', 'brancher un outil', 'poster dans un salon'] },

    // Synco AI › Transcription
    { id: 'ai-transcription-providers', label: 'Moteurs de transcription (appels et vocaux)', route: 'OrgSettingsAITranscription', keywords: ['whisper', 'voxtral', 'mistral', 'scaleway', 'ovh', 'openai', 'gpt-4o-transcribe', 'gemini', 'speaches', 'faster-whisper', 'modèle vocal', 'webgpu', 'serveur de transcription', 'retranscription'] },
    { id: 'ai-transcription-default', label: 'Moteur de transcription par défaut', route: 'OrgSettingsAITranscription', keywords: ['choix du membre', 'modèle vocal par défaut'] },
    { id: 'ai-transcription-cloud', label: 'Transcription par un fournisseur cloud', route: 'OrgSettingsAITranscription', keywords: ['cloud', 'audio envoyé', 'consommation', 'minutes'] },

    // Synco AI › Fournisseurs
    { id: 'ai-providers', label: 'Fournisseurs activés et à activer', route: 'OrgSettingsAIProviders', keywords: ['local', 'webgpu', 'passerelle', 'gateway', 'clé api', 'cloud', 'consommation', 'compte', 'limites'] },
    ...AI_PROVIDERS.map(p => ({
        id: `ai-provider-${p.id}`, label: p.name, route: 'OrgSettingsAIProviders', keywords: ['fournisseur', 'clé api', 'modèles', p.id],
    })),
    { id: 'ai-default-provider', label: 'Fournisseur par défaut', route: 'OrgSettingsAIProviders', keywords: ['modèle par défaut'] },
    { id: 'ai-personal-kinds', label: 'Types de fournisseurs privés permis', route: 'OrgSettingsAIMemberKeys', keywords: ['membres', 'clé personnelle'] },
    { id: 'ai-web-search', label: 'Recherche sur le web', route: 'OrgSettingsAIWebSearch', keywords: ['internet', 'accès web', 'navigation', 'web search', 'service de recherche', 'linkup', 'brave', 'staan', 'mojeek'] },
    { id: 'ai-reasoning', label: 'Profondeur de réflexion par défaut', route: 'OrgSettingsAIProviders', keywords: ['raisonnement', 'reasoning', 'effort', 'tokens'] },

    // Synco AI › Fournisseurs privés
    { id: 'ai-members-providers', label: 'Fournisseurs ajoutés par les membres', route: 'OrgSettingsAIMemberKeys', keywords: ['bloquer', 'clé personnelle'] },

    // Synco AI › Runtime
    { id: 'ai-runtime', label: 'Runtime de l’organisation', route: 'OrgSettingsAIRuntime', keywords: ['appairer', 'désappairer', 'serveur', 'auto-hébergé'] },
    { id: 'ai-runtime-policy', label: 'Politique du runtime', route: 'OrgSettingsAIRuntime', keywords: ['autoriser', 'délégation'] },

    // Synco AI › Sécurité
    ...POLICY_ENTRIES.map(([feature, label, keywords]) => ({
        id: `ai-policy-${feature}`, label, route: POLICY_PAGE[feature] ?? 'OrgSettingsAISecurity', keywords: ['politique', ...keywords],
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
    const node = settingsNodeOf(route);
    if (!node) return { breadcrumb: '', icon: 'bi-gear' };
    return { breadcrumb: settingsTrail(node).join(' › '), icon: node.icon };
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
