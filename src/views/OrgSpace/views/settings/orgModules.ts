/**
 * Les modules d'organisation tels que la page Paramètres › Modules les présente (ModulesSettings.vue). Chaque ligne
 * pose l'ancre `general-module-<key>` de la recherche des paramètres.
 */

export type OrgModuleKey = 'todo' | 'files' | 'ai' | 'agenda' | 'whiteboard';

export interface OrgModuleDef {
    key: OrgModuleKey;
    name: string;
    icon: string;
    desc: string;
    /** Une ligne, quand les chiffres du module ne sont pas lisibles (pas de statistiques de l'organisation). */
    short: string;
    /** Sa page de statistiques. */
    stats: string;
    /** Où les membres le retrouvent. */
    where: { icon: string; label: string }[];
    /** Page de réglages liée, montrée si le membre peut l'ouvrir. */
    link?: { label: string; route: string };
    /** Ce que « Retirer de l'organisation » supprimera. */
    purge: string;
}

export const ORG_MODULES: OrgModuleDef[] = [
    {
        key: 'todo', name: 'Tâches', icon: 'bi-list-check',
        short: "Tableaux de tâches des espaces", stats: 'OrgSettingsStatsTasks',
        desc: 'Un tableau de tâches dans chaque espace, et la liste de toutes vos tâches.',
        where: [{ icon: 'bi-layout-sidebar', label: 'SpaceBar' }, { icon: 'bi-grid', label: 'chaque espace' }],
        purge: 'les tâches et leurs tableaux',
    },
    {
        key: 'files', name: 'Fichiers', icon: 'bi-file-earmark',
        short: "Dossiers et fichiers chiffrés", stats: 'OrgSettingsStatsFiles',
        desc: 'Dossiers et fichiers chiffrés de chaque espace, partageables par lien.',
        where: [{ icon: 'bi-grid', label: 'chaque espace' }],
        link: { label: 'Stockage', route: 'OrgSettingsStorage' },
        purge: 'les fichiers, les dossiers et les liens de partage',
    },
    {
        key: 'agenda', name: 'Agenda', icon: 'bi-calendar3',
        short: "Calendriers d'équipe et invitations", stats: 'OrgSettingsStatsAgenda',
        desc: "Calendrier personnel et d'équipe, avec invités, réponses et rappels.",
        where: [{ icon: 'bi-layout-sidebar', label: 'SpaceBar' }],
        purge: 'les événements, leurs invitations et rappels, et les calendriers externes connectés',
    },
    {
        key: 'ai', name: 'Synco AI', icon: 'bi-robot',
        short: "L'assistant de l'organisation", stats: 'OrgSettingsStatsAI',
        desc: "L'assistant de l'organisation, avec les fournisseurs que vous lui donnez.",
        where: [{ icon: 'bi-layout-sidebar', label: 'SpaceBar' }, { icon: 'bi-window', label: 'dock' }],
        link: { label: 'Réglages Synco AI', route: 'OrgSettingsAIProviders' },
        purge: "les conversations, la mémoire, les clés des fournisseurs et l'appairage du runtime",
    },
    {
        key: 'whiteboard', name: 'Tableau blanc', icon: 'bi-easel',
        short: "Tableaux blancs personnels chiffrés", stats: 'OrgSettingsStatsWhiteboards',
        desc: "Tableaux blancs personnels chiffrés, depuis l'accueil, la barre Maj ou Ctrl+Maj+B.",
        where: [{ icon: 'bi-house', label: 'accueil' }],
        purge: 'les tableaux blancs personnels',
    },
];
