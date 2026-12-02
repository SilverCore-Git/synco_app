import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sp from '../../../scripts/e2ee-vectors/secret-paste-cases.json';
import { guardSecretPaste, HEX_MIN_LENGTH, IGNORED_URL_HOSTS, looksLikeSecret, maskSecrets, setSecretPasteNotifier, SECRET_MASK, SECRET_PREFIXES } from './secretPasteGuard';

// Clé collée dans le chat (L17-conf, 15 §13.4, PC148) : détectée (vecteur partagé avec synco-e2ee et l'API), masquée
// dans la zone de saisie, jamais envoyée ; la carte sécurisée est proposée. Les deux composeurs appellent le garde en
// tête de leur fonction d'envoi.

afterEach(() => setSecretPasteNotifier(undefined));
const textOf = (c: { text?: string; parts?: string[] }) => c.text ?? (c.parts ?? []).join('');

describe('détection (vecteur secret-paste-cases.json)', () => {
    test('mêmes règles que le vecteur', () => {
        expect([...SECRET_PREFIXES]).toEqual(sp.prefixes);
        expect(HEX_MIN_LENGTH).toBe(sp.hexMinLength);
        expect([...IGNORED_URL_HOSTS]).toEqual(sp.ignoredUrlHosts);
    });
    for (const c of sp.cases) {
        test(c.name, () => expect(looksLikeSecret(textOf(c))).toBe(c.secret));
    }
});

describe('garde des composeurs', () => {
    test('clé : rien n’est envoyé, la zone est masquée, la carte est proposée', () => {
        let opened = 0;
        setSecretPasteNotifier(() => { opened++; });
        let zone = textOf(sp.cases[0]!);
        const sent: string[] = [];
        const send = (text: string) => { if (guardSecretPaste(text, m => { zone = m; })) return; sent.push(text); };
        send(zone);
        expect(sent).toEqual([]);
        expect(opened).toBe(1);
        expect(looksLikeSecret(zone)).toBe(false);
        expect(zone).toBe(`voici ma clé ${SECRET_MASK}`);
    });

    test('message ordinaire : envoyé tel quel, aucune carte', () => {
        let opened = 0;
        setSecretPasteNotifier(() => { opened++; });
        for (const c of sp.cases.filter(x => !x.secret)) expect(guardSecretPaste(textOf(c))).toBe(false);
        expect(opened).toBe(0);
    });

    test('masquage : un lien Google Docs voisin reste intact', () => {
        const doc = 'https://docs.google.com/document/d/1Xq7pL2mN9vB4cR8tY1wE6uI3oP5aS0dFgHjK/edit';
        expect(maskSecrets(`${doc} Xq7pL2mN9vB4cR8tY1wE6uI3oP5aS0dF`)).toBe(`${doc} ${SECRET_MASK}`);
    });

    test('masquage : chaque clé remplacée, le reste gardé', () => {
        const key = ['sk', 'proj', 'AbCdEf0123456789xyzXYZ'].join('-');
        expect(maskSecrets(`a ${key} b ${key}`)).toBe(`a ${SECRET_MASK} b ${SECRET_MASK}`);
    });

    // Le garde doit être la PREMIÈRE instruction de la fonction d'envoi de chaque composeur (avant toute copie du texte).
    for (const [file, fn, field] of [
        ['../../views/OrgSpace/views/OrgAI.vue', 'const sendMessage = async () => {', 'inputMsg.value'],
        ['../../components/agentDock/AgentDockPanel.vue', 'async function submit(): Promise<void> {', 'draft.value'],
        // Réponse libre à `ask_question` (OrgAI et dock) : même garde (relecture I1).
        ['../../views/OrgSpace/components/ai/PendingActionBar.vue', 'function submitAnswer() {', 'answerText.value'],
    ] as const) {
        test(`${file.split('/').pop()} : garde en tête de l’envoi`, () => {
            const src = readFileSync(join(import.meta.dir, file), 'utf8');
            const at = src.indexOf(fn);
            expect(at).toBeGreaterThan(-1);
            const firstLine = src.slice(at + fn.length).trimStart().split('\n')[0]!;
            expect(firstLine).toBe(`if (guardSecretPaste(${field}, masked => { ${field} = masked; })) return;`);
        });
    }
});
