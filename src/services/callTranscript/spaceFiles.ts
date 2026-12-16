/**
 * Stockage du dossier de transcription dans les fichiers de l'espace du salon (§4.7).
 * Les fichiers passent par l'envoi chiffré habituel ; la `threadId` fait emballer leur clé sous la ThreadKey du salon.
 */
import sfetch from '@/assets/utils/sfetch';
import { createFolderRequest } from '@/services/fileActions';
import { uploadFiles } from '@/assets/uploadFile';
import type { Folder, StoredFile } from '@/types/types';
import type { FinalizerFiles } from './finalizer';

interface SpaceListing { files: StoredFile[]; folders: Folder[] }

export async function fetchSpaceListing(spaceId: string): Promise<SpaceListing> {
    const res = await sfetch(`/api/spaces/${encodeURIComponent(spaceId)}/files`);
    if (!res.ok) throw new Error(`files_${res.status}`);
    const data = await res.json();
    return { files: Array.isArray(data.files) ? data.files : [], folders: Array.isArray(data.folders) ? data.folders : [] };
}

export function createSpaceFiles(opts: { spaceId: string; orgId: string; threadId: string }): FinalizerFiles {
    let listing: Promise<SpaceListing> | null = null;
    const known = () => (listing ??= fetchSpaceListing(opts.spaceId));
    return {
        async findOrCreateFolder(name, parentId) {
            const { folders } = await known();
            const found = folders.find(f => f.name === name && (f.parentId ?? null) === parentId);
            if (found) return found.id;
            const created = await createFolderRequest(opts.spaceId, opts.orgId, name, parentId);
            folders.push(created);
            return created.id;
        },
        async clearFolder(folderId) {
            // Listing frais (pas celui mis en cache) : les restes d'une tentative interrompue viennent d'être écrits.
            const { files } = await fetchSpaceListing(opts.spaceId);
            for (const f of files.filter(x => x.folderId === folderId)) {
                const res = await sfetch(`/api/cdn/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
                if (!res.ok && res.status !== 404) throw new Error(`clear_${res.status}`);
            }
        },
        async uploadText(name, content, folderId) {
            const file = new File([content], name, { type: 'text/markdown' });
            await uploadFiles([file], { workspaceId: opts.spaceId, folderId, threadId: opts.threadId });
        },
    };
}

/** Le fichier « Transcription complète.md » d'un dossier d'appel (pour « Résumer et extraire les tâches »). */
export async function findMergedFile(spaceId: string, folderId: string, mergedName: string): Promise<StoredFile | null> {
    const { files } = await fetchSpaceListing(spaceId);
    return files.find(f => f.folderId === folderId && f.originalName === mergedName) ?? null;
}
