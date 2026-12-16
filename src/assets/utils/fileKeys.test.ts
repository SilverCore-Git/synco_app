import { describe, expect, test } from 'bun:test';
import { resolveFileKek } from './fileKeys';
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
