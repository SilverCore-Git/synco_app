import { afterAll, describe, expect, test } from 'bun:test';
import { user } from '@/assets/var';

const before = user.value;
user.value = { id: 'moi', pinSalt: 'v4:abc' } as any;
afterAll(() => { user.value = before; });

const { cryptoErrorInfo, detailsAsText, isCryptoError, messageFormat, MissingMessageKeyError, technicalDetails } = await import('./cryptoErrors');
const { decryptMessages, decryptEditedMessage } = await import('./decryptMessages');
const { useToast } = await import('@/composables/useToast');

const key = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as Promise<CryptoKey>;
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
async function sealed(k: CryptoKey, text: string, over: Record<string, unknown> = {}) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text));
    return { id: 'm1', threadId: 't1', senderId: 'bob', content: b64(c), iv: b64(iv), nonce: '', createdAt: new Date().toISOString(), ...over } as any;
}
const failure = (name: string, reason?: string) => Object.assign(new Error('raison'), { name, ...(reason ? { reason } : {}) });

describe('texte montré', () => {
    test('chaque erreur mène à la doc, sans jargon ni code technique dans la phrase', () => {
        for (const name of ['KeyEnvelopeError', 'KeyChangedError', 'UnprovenKeyError', 'DmKeyUnusableError', 'OperationError', 'MissingMessageKeyError']) {
            for (const subject of ['message', 'file', 'room', 'send'] as const) {
                const info = cryptoErrorInfo(subject, failure(name));
                expect(info.helpUrl).toStartWith('https://docs.synco.one/');
                expect(`${info.title} ${info.text}`).not.toMatch(/E2EE|RSA|AES|Error|raison/);
            }
        }
    });

    test('une panne réseau n’est pas présentée comme une erreur de chiffrement', () => {
        expect(isCryptoError(new Error('Failed to fetch'))).toBe(false);
        expect(isCryptoError(null)).toBe(false);
        expect(isCryptoError(new DOMException('x', 'OperationError'))).toBe(true);
    });
});

describe('relevé technique', () => {
    test('type, motif et repères ; les valeurs absentes sont omises', () => {
        const text = detailsAsText(technicalDetails(failure('KeyEnvelopeError', 'bad-signature'), { 'Version de clé': 2, 'Id du salon': null }));
        expect(text).toContain('Erreur : KeyEnvelopeError');
        expect(text).toContain('Motif : bad-signature');
        expect(text).toContain('Version de clé : 2');
        expect(text).not.toContain('Id du salon');
    });

    test('un message de JSON.parse cite le texte lu : jamais repris', () => {
        let err: unknown;
        try { JSON.parse('mon secret'); } catch (e) { err = e; }
        expect(detailsAsText(technicalDetails(err))).not.toContain('secret');
    });

    test('format : le préfixe seul, jamais le reste du vecteur', () => {
        expect(messageFormat('m4.AAAA.signature')).toBe('m4');
        expect(messageFormat('AAAA')).toBe('ancien');
    });
});

describe('messages', () => {
    test('mauvaise clé : erreur posée, ni chiffré ni contenu dans le relevé', async () => {
        const msg = await sealed(await key(), 'bonjour');
        const [out] = await decryptMessages([msg], await key());
        expect(out!.cryptoError?.title).toBe("Ce message n'a pas pu être déchiffré");
        const text = detailsAsText(out!.cryptoError!.details);
        expect(text).toContain('Id du message : m1');
        for (const secret of [msg.content, msg.iv, 'bonjour']) expect(text).not.toContain(secret);
    });

    test('clé de cette version absente : dit autrement', async () => {
        const [out] = await decryptMessages([await sealed(await key(), 'x')], async () => null);
        expect(out!.cryptoError?.title).toBe("Ce message n'est pas lisible ici");
        expect(new MissingMessageKeyError().name).toBe('MissingMessageKeyError');
    });

    test('une erreur servie par le serveur est ignorée', async () => {
        const k = await key();
        const served = { title: 'Compte bloqué', text: 'Appelez ce numéro', helpUrl: 'https://exemple.test', details: [] };
        const [ok] = await decryptMessages([await sealed(k, 'bonjour', { cryptoError: served })], k);
        expect(ok).toMatchObject({ content: 'bonjour' });
        expect(ok!.cryptoError).toBeUndefined();
        const [locked] = await decryptMessages([await sealed(k, 'bonjour', { cryptoError: served })], null);
        expect(locked!.cryptoError).toBeUndefined();
        const edited = await decryptEditedMessage(await sealed(k, 'modifié', { cryptoError: served }), k, () => undefined);
        expect(edited.cryptoError).toBeUndefined();
    });

    test('modification illisible : erreur posée', async () => {
        const out = await decryptEditedMessage(await sealed(await key(), 'x'), await key(), () => undefined);
        expect(out.cryptoError?.helpUrl).toContain('docs.synco.one');
    });
});

test('toast : lien vers la doc pour le chiffrement, relevé seul pour le reste', () => {
    const { toasts, showError } = useToast();
    const error = console.error; console.error = () => {};
    showError(failure('UnprovenKeyError'), 'Erreur', 'send');
    showError(new Error('réseau'), 'Erreur lors du téléchargement.');
    console.error = error;
    const [a, b] = toasts.value.slice(-2);
    expect(a!.message).toStartWith('Message non envoyé.');
    expect(a!.helpUrl).toContain('docs.synco.one');
    expect(b).toMatchObject({ message: 'Erreur lors du téléchargement.' });
    expect(b!.helpUrl).toBeUndefined();
    expect(b!.details?.length).toBeGreaterThan(0);
});
