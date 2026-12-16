import { describe, expect, test } from 'bun:test';
import { assertWriteUnderOpeningKey, KeyContextChangedError, keyScopeOf, openingScopeOf, rememberOpeningScope, resolveFileKek } from './fileKeys';
import { setCachedThreadKey } from './threadKeyCache';

describe('KEK d\'un fichier : le salon passe avant l\'espace', () => {
    test('un fichier de salon rangé dans un dossier d\'espace est emballé sous la clé du salon', async () => {
        const threadKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        setCachedThreadKey('salon-1', 'enc', threadKey, 3);
        // Sans clé d'espace disponible dans ce test : si la résolution consultait l'espace d'abord, elle lèverait.
        const got = await resolveFileKek({ workspaceId: 'espace-1', threadId: 'salon-1' });
        expect(got.key).toBe(threadKey);
        expect(got.version).toBe(3);
    });
});

describe('ré-écriture : sous la clé qui a ouvert le fichier', () => {
    test('un fichier de salon dont le serveur retire threadId n\'est jamais réécrit sous la clé d\'espace', () => {
        const opened = keyScopeOf({ workspaceId: 'espace-1', threadId: 'salon-1' });
        expect(opened).toBe('thread:salon-1');
        expect(() => assertWriteUnderOpeningKey(opened, { workspaceId: 'espace-1', threadId: null })).toThrow(KeyContextChangedError);
        expect(() => assertWriteUnderOpeningKey(opened, { workspaceId: 'espace-1', threadId: 'salon-2' })).toThrow(KeyContextChangedError);
    });

    test('même contexte : accepté ; fichier jamais lu ici : refusé', () => {
        const opened = keyScopeOf({ workspaceId: 'espace-1' });
        expect(() => assertWriteUnderOpeningKey(opened, { workspaceId: 'espace-1', dmPeerId: null })).not.toThrow();
        expect(() => assertWriteUnderOpeningKey(null, { workspaceId: 'espace-1' })).toThrow(KeyContextChangedError);
        expect(() => assertWriteUnderOpeningKey(opened, {})).toThrow(KeyContextChangedError);
    });

    test('la portée de lecture est retenue par fichier', () => {
        rememberOpeningScope('f1', { workspaceId: 'e', threadId: 's' });
        expect(openingScopeOf('f1')).toBe('thread:s');
        expect(openingScopeOf('inconnu')).toBeNull();
    });
});
