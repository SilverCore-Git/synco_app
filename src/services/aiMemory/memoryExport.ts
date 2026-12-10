/**
 * « Mes données » (PC50, PC122 ; 15 §4.5) : ce que la mémoire pèse par organisation, lu sans déchiffrer, et l'export
 * DÉCHIFFRÉ par l'app (l'export serveur ne contient que le chiffré et les métadonnées, comme `ai.sessions`).
 */
import { apiListEntries } from './memoryApi';
import { listMemories, type MemoryDeps } from './memoryService';

export interface OrgRef {
    id: string;
    name: string;
}

export interface OrgMemoryUsage {
    orgId: string;
    orgName: string;
    count: number;
    bytes: number;
    /** Date d'effacement la plus proche. */
    nextExpiry: Date | null;
    failed: boolean;
}

/** Nombre, taille et prochaine expiration par org : métadonnées de l'API seulement, aucun déchiffrement ni clé. */
export async function memoryUsage(deps: MemoryDeps, orgs: readonly OrgRef[]): Promise<OrgMemoryUsage[]> {
    const rows = await Promise.all(orgs.map(async (o): Promise<OrgMemoryUsage> => {
        try {
            const entries = await apiListEntries(deps.api, o.id);
            const expiries = entries.map(e => new Date(e.expiresAt).getTime()).filter(Number.isFinite);
            return {
                orgId: o.id, orgName: o.name, count: entries.length, bytes: entries.reduce((n, e) => n + e.length, 0),
                nextExpiry: expiries.length ? new Date(Math.min(...expiries)) : null, failed: false,
            };
        } catch {
            return { orgId: o.id, orgName: o.name, count: 0, bytes: 0, nextExpiry: null, failed: true };
        }
    }));
    return rows;
}

export interface MemoryExportFile {
    exportedAt: string;
    note: string;
    organizations: Array<{
        orgId: string;
        orgName: string;
        memories: Array<{ text: string; category?: string; sourceConversation?: string; createdAt: string; updatedAt: string; expiresAt: string }>;
        /** Lignes que cet appareil n'a pas pu lire : comptées, jamais exportées en clair. */
        unreadable: number;
        failed: boolean;
    }>;
}

/** Export déchiffré sur l'appareil, pour les orgs de `usage` qui ont des souvenirs. */
export async function exportMemories(deps: MemoryDeps, usage: readonly OrgMemoryUsage[], now: Date = new Date()): Promise<MemoryExportFile> {
    const out: MemoryExportFile['organizations'] = [];
    for (const u of usage.filter(x => x.count > 0)) {
        try {
            const snap = await listMemories(deps, u.orgId);
            out.push({
                orgId: u.orgId,
                orgName: u.orgName,
                memories: snap.items.map(m => ({
                    text: m.text,
                    ...(m.category && { category: m.category }),
                    ...(m.source && { sourceConversation: m.source.sessionId }),
                    createdAt: m.createdAt.toISOString(),
                    updatedAt: m.updatedAt.toISOString(),
                    expiresAt: m.expiresAt.toISOString(),
                })),
                unreadable: snap.unreadable.length,
                failed: false,
            });
        } catch {
            out.push({ orgId: u.orgId, orgName: u.orgName, memories: [], unreadable: u.count, failed: true });
        }
    }
    return {
        exportedAt: now.toISOString(),
        note: 'Souvenirs de la mémoire de Synco AI, déchiffrés par votre appareil. L\'export serveur ne contient que le chiffré.',
        organizations: out,
    };
}
