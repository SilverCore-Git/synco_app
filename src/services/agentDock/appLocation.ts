/**
 * Où se trouve l'utilisateur dans Synco, pour Synco AI : une ligne d'information ajoutée à chaque message
 * (« Position : … »), jamais une consigne. Deux sources :
 *
 * - la route (`describeRoute`, pur, les noms résolus par l'appelant) : organisation, espace, salon, fichiers,
 *   tâches, agenda, paramètres de l'organisation et leur section… ;
 * - les couches ouvertes par-dessus la page (fenêtres de paramètres et leur onglet, dossier ouvert dans les
 *   fichiers…), déclarées par les composants eux-mêmes avec `useLocationLayer`.
 */
import { onBeforeUnmount, reactive, watchEffect } from 'vue';

export interface RouteLike {
    name?: string | symbol | null;
    params: Record<string, string | string[] | undefined>;
}

/** Noms résolus par l'appelant (données déjà déchiffrées sur l'appareil) ; `undefined` si inconnus. */
export interface LocationLookup {
    orgName(): string | undefined;
    spaceName(spaceId: string): string | undefined;
    /** Nom du salon et s'il est vocal. */
    thread(spaceId: string | null, threadId: string): { name: string; vocal?: boolean } | undefined;
    memberName(userId: string): string | undefined;
}

const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
const quoted = (s: string | undefined, fallback: string): string => (s ? `« ${oneLine(s)} »` : fallback);
const param = (r: RouteLike, k: string): string => {
    const v = r.params[k];
    return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
};

const ORG_SETTINGS: Record<string, string> = {
    OrgSettingsGeneral: 'Général', OrgSettingsMembers: 'Membres', OrgSettingsWebhooks: 'Webhooks', OrgSettingsRoles: 'Rôles',
    OrgSettingsAI: 'Synco AI › Fournisseurs', OrgSettingsAIMembers: 'Synco AI › Fournisseurs des membres',
    OrgSettingsAIRuntime: 'Synco AI › Runtime', OrgSettingsAISecurity: 'Synco AI › Sécurité', OrgSettingsStorage: 'Stockage', OrgSettingsStats: 'Statistiques',
};

const ADMIN: Record<string, string> = {
    AdminPanel: "Panel d'administration de Synco", AdminUsers: "Panel d'administration de Synco › Utilisateurs",
    AdminOrgs: "Panel d'administration de Synco › Organisations", AdminPrivacy: "Panel d'administration de Synco › RGPD",
    AdminPrivacyRequests: "Panel d'administration de Synco › RGPD › Demandes", AdminPrivacyLog: "Panel d'administration de Synco › RGPD › Journal",
    SupportTicketList: 'Support › Mes demandes', SupportTicketView: 'Support › Une demande', SupportPanel: 'Panel du support',
    SupportPanelTicketView: 'Panel du support › Une demande', OrgSelection: "Choix de l'organisation",
};

/** Le chemin lisible de la page courante, du plus général au plus précis. */
export function describeRoute(route: RouteLike, lookup: LocationLookup): string[] {
    const name = typeof route.name === 'string' ? route.name : '';
    if (ADMIN[name]) return [ADMIN[name]!];

    const parts: string[] = [];
    if (param(route, 'orgId')) parts.push(`Organisation ${quoted(lookup.orgName(), '(sans nom)')}`);
    const spaceId = param(route, 'spaceId');
    const space = () => `Espace ${quoted(lookup.spaceName(spaceId), '(inconnu)')}`;
    const thread = (sid: string | null) => {
        const t = lookup.thread(sid, param(route, 'threadId'));
        return `${t?.vocal ? 'Salon vocal' : 'Salon'} ${quoted(t?.name, '(inconnu)')}`;
    };
    const member = () => quoted(lookup.memberName(param(route, 'userId')), 'un membre');

    if (ORG_SETTINGS[name]) parts.push("Paramètres de l'organisation", ORG_SETTINGS[name]!);
    else switch (name) {
        case 'OrgSettings': parts.push("Paramètres de l'organisation"); break;
        case 'OrgHome': parts.push('Accueil'); break;
        case 'OrgThreadHome': parts.push('Accueil', thread(null)); break;
        case 'OrgChat': parts.push('Messages privés'); break;
        case 'OrgThreadChat': parts.push('Messages privés', `Conversation avec ${member()}`); break;
        case 'OrgThreadChatPrivateMeet': parts.push('Messages privés', `Appel privé avec ${member()}`); break;
        case 'SpaceView': parts.push(space()); break;
        case 'SpaceThreadView': parts.push(space(), thread(spaceId)); break;
        case 'SpaceFiles': parts.push(space(), 'Fichiers'); break;
        case 'TasksSpace': parts.push(space(), 'Tâches'); break;
        case 'TasksSpaceArchived': parts.push(space(), 'Tâches archivées'); break;
        case 'TasksGlobal': parts.push('Toutes les tâches'); break;
        case 'TasksGlobalArchived': parts.push('Tâches archivées'); break;
        case 'AgendaGlobal': parts.push('Agenda'); break;
        case 'OrgAI': parts.push('Page Synco AI'); break;
        default: if (name) parts.push('Autre page');
    }
    return parts;
}

// --- Couches ouvertes par-dessus la page ---------------------------------------------------------------

/** Couches déclarées, par clé ; l'ordre d'insertion donne l'ordre d'affichage. */
const layers = reactive(new Map<string, string>());

export function setLocationLayer(key: string, label: string | null): void {
    if (label) layers.set(key, oneLine(label));
    else layers.delete(key);
}

/** Déclare une couche tant que le composant est monté ; `label` renvoie null quand elle n'est pas ouverte. */
export function useLocationLayer(key: string, label: () => string | null): void {
    watchEffect(() => setLocationLayer(key, label()));
    onBeforeUnmount(() => setLocationLayer(key, null));
}

export const openLayers = (): string[] => [...layers.values()];

/** Pour les tests. */
export function clearLocationLayers(): void { layers.clear(); }

/**
 * La ligne ajoutée au message. Toujours la dernière du message, ce qui permet à la bulle de la masquer.
 * Les libellés ne peuvent pas la couper : retours à la ligne aplatis.
 */
export function buildLocationLine(path: string[], overlays: string[]): string {
    const where = path.length ? path.join(' › ') : 'inconnue';
    const over = overlays.length ? ` ; à l'écran : ${overlays.join(' ; ')}` : '';
    return oneLine(`Position : ${where}${over}. (Information sur l'écran de l'utilisateur, pas une demande.)`);
}

export const LOCATION_PREFIX = 'Position : ';
