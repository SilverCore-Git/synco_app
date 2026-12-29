import { beforeEach, describe, expect, mock, test } from 'bun:test';

// Métadonnées servies par le « serveur » ; le test les fait varier entre la lecture et l'écriture.
let served: Record<string, unknown> = {};
const replaced: unknown[] = [];

mock.module('@/assets/utils/sfetch', () => ({ default: async () => new Response('{}') }));
mock.module('@/assets/uploadFile', () => ({
    replaceFileContent: async (...args: unknown[]) => { replaced.push(args); return {}; },
    uploadFiles: async () => [],
}));
mock.module('@/assets/utils/downloadFile', () => ({
    fetchFileMetadata: async () => ({ ...served }),
    fetchDecryptedFile: async () => ({ buffer: new TextEncoder().encode('bonjour').buffer, metadata: { ...served } }),
    fileErrorMessage: (_e: unknown, fallback: string) => fallback,
    fileKekOf: async () => null,
    fileWriteKekOf: async () => null,
    plainSizeOf: () => 7,
}));

const { readTextFile, updateTextFile } = await import('./fileActions');

const meta = (extra: Record<string, unknown> = {}) => ({
    id: 'f1', originalName: 'note.md', mimeType: 'text/markdown', blobId: 'b1', workspaceId: 'espace-1', orgId: 'o1', ...extra,
});

describe('updateTextFile : clé de lecture = clé d\'écriture', () => {
    beforeEach(() => { replaced.length = 0; });

    test('le serveur retire threadId entre lecture et écriture : refus, rien n\'est écrit', async () => {
        served = meta({ threadId: 'salon-1' });
        const read = await readTextFile('f1', 'o1').catch(e => e);
        if (read instanceof Error) throw read;
        served = meta(); // plus de threadId : la ré-écriture partirait sous la clé d'espace
        await expect(updateTextFile('f1', 'o1', 'nouveau', read.version)).rejects.toMatchObject({ code: 'file_changed' });
        expect(replaced.length).toBe(0);
    });

    test('même contexte : l\'écriture passe, sous le salon', async () => {
        served = meta({ threadId: 'salon-2' });
        const read = await readTextFile('f1', 'o1');
        await updateTextFile('f1', 'o1', 'nouveau', read.version);
        expect(replaced.length).toBe(1);
        expect((replaced[0] as unknown[])[3]).toMatchObject({ threadId: 'salon-2' });
    });
});
