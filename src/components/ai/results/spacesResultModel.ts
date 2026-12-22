/**
 * Modèle d'affichage des résultats d'outils du domaine Espaces (L15c). Pur et testable : `SpacesResult.vue`
 * ne fait que le rendre. Tout nom vient d'autres membres ; il n'est jamais rendu en HTML.
 */

import { formatBytes, formatCount } from '@/views/OrgSpace/components/SpaceStats/statsFormat';

export interface ResultCard { id: string; icon: string; title: string; subtitle?: string }
export interface StatRow { label: string; value: string }

export type SpacesResultView =
    | { kind: 'cards'; cards: ResultCard[] }
    | { kind: 'stats'; rows: StatRow[] }
    | { kind: 'message'; text: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

const MESSAGES: Record<string, string> = {
    remove_space_members: 'Membres retirés de l\'espace.',
    leave_space: 'Espace quitté.',
    delete_space: 'Espace supprimé.',
};

type KpiFormat = 'count' | 'bytes' | 'hours';
type KpiLabel = [key: string, label: string, format?: KpiFormat];

const TASK_KPIS: KpiLabel[] = [
    ['total', 'Total'], ['todo', 'À faire'], ['inProgress', 'En cours'], ['done', 'Terminées'], ['overdue', 'En retard'],
    ['created', 'Créées sur la période'], ['completed', 'Terminées sur la période'],
];
const FILE_KPIS: KpiLabel[] = [
    ['files', 'Fichiers'], ['bytes', 'Volume', 'bytes'], ['added', 'Ajoutés sur la période'], ['addedBytes', 'Volume ajouté', 'bytes'],
];

/** Indicateurs affichés par page de Paramètres › Statistiques (`kind` du résultat). Sans `kind` : ancien résultat, tâches ou fichiers. */
const KPI_LABELS: Record<string, KpiLabel[]> = {
    tasks: TASK_KPIS,
    files: FILE_KPIS,
    messages: [
        ['messages', 'Messages'], ['previous', 'Période précédente'], ['authors', 'Auteurs'], ['replies', 'Réponses'],
        ['reactions', 'Réactions'], ['activeChannels', 'Salons actifs'],
    ],
    agenda: [
        ['events', 'Événements'], ['previous', 'Période précédente'], ['meetingHours', 'Heures de réunion', 'hours'],
        ['invitations', 'Invitations'], ['accepted', 'Acceptées'], ['pending', 'Sans réponse'],
    ],
    ai: [
        ['requests', 'Requêtes'], ['inputTokens', 'Jetons en entrée'], ['outputTokens', 'Jetons en sortie'],
        ['users', 'Utilisateurs'], ['conversations', 'Conversations'], ['previousConversations', 'Période précédente'],
    ],
    whiteboards: [
        ['boards', 'Tableaux'], ['created', 'Créés sur la période'], ['updated', 'Modifiés sur la période'],
        ['authors', 'Auteurs'], ['bytes', 'Volume', 'bytes'],
    ],
    legacy: [...TASK_KPIS, ...FILE_KPIS],
};

function formatKpi(value: number, format: KpiFormat = 'count'): string {
    if (format === 'bytes') return formatBytes(value);
    if (format === 'hours') return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} h`;
    return formatCount(value);
}

function statsView(result: unknown): SpacesResultView {
    if (!isRecord(result)) return { kind: 'message', text: 'Aucune statistique.' };
    const kind = str(result.kind);
    if (kind === 'scopes') {
        const cards: ResultCard[] = [];
        if (result.org === true) cards.push({ id: 'org', icon: 'bi-building', title: 'Organisation', subtitle: 'Statistiques consultables' });
        for (const sp of Array.isArray(result.spaces) ? result.spaces.filter(isRecord) : []) {
            const id = str(sp.id);
            if (id) cards.push({ id, icon: 'bi-folder', title: str(sp.name) ?? 'Sans nom', subtitle: 'Statistiques de l\'espace' });
        }
        return cards.length ? { kind: 'cards', cards } : { kind: 'message', text: 'Aucune statistique consultable.' };
    }
    if (kind === 'overview') {
        const rows = ([['activeMembers', 'Membres actifs'], ['previousActiveMembers', 'Période précédente'], ['memberCount', 'Membres']] as const)
            .flatMap(([key, label]) => {
                const v = num(result[key]);
                return v === undefined ? [] : [{ label, value: formatCount(v) }];
            });
        return rows.length ? { kind: 'stats', rows } : { kind: 'message', text: 'Aucune statistique.' };
    }
    const kpis = isRecord(result.kpis) ? result.kpis : null;
    if (!kpis) return { kind: 'message', text: 'Aucune statistique.' };
    const rows = (KPI_LABELS[kind ?? 'legacy'] ?? KPI_LABELS.legacy!).flatMap(([key, label, format]) => {
        const v = num(kpis[key]);
        return v === undefined ? [] : [{ label, value: formatKpi(v, format) }];
    });
    return rows.length ? { kind: 'stats', rows } : { kind: 'message', text: 'Aucune statistique.' };
}

export function buildSpacesView(toolName: string, result: unknown): SpacesResultView {
    if (toolName === 'get_space') {
        if (!isRecord(result)) return { kind: 'message', text: 'Espace introuvable.' };
        const id = str(result.id);
        if (!id) return { kind: 'message', text: 'Espace introuvable.' };
        const members = num(result.memberCount) ?? 0;
        const categories = Array.isArray(result.categories) ? result.categories.length : 0;
        const threads = Array.isArray(result.threads) ? result.threads.filter(isRecord) : [];
        const cards: ResultCard[] = [{
            id, icon: 'bi-folder',
            title: str(result.name) ?? 'Sans nom',
            subtitle: `${plural(members, 'membre', 'membres')} · ${plural(categories, 'catégorie', 'catégories')} · ${plural(threads.length, 'salon', 'salons')}`,
        }];
        for (const t of threads) {
            const tid = str(t.id);
            if (!tid) continue;
            cards.push({ id: tid, icon: t.type === 'vocal' ? 'bi-volume-up-fill' : 'bi-hash', title: str(t.name) ?? 'Sans nom', subtitle: t.isPrivate === true ? 'Salon privé' : undefined });
        }
        return { kind: 'cards', cards };
    }
    if (toolName === 'get_stats') return statsView(result);
    return { kind: 'message', text: MESSAGES[toolName] ?? 'Terminé.' };
}
