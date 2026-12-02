/** Pièces jointes : extrait de MP après avertissement et borné, 5 par message, 20 par conversation (15 §3.2, §3.6). */
import { describe, expect, test } from 'bun:test';
import { decryptAiFieldStrict } from '@/assets/utils/aiActionPlan';
import {
    AttachmentsError, DM_MAX_MESSAGES, DM_MAX_TEXT_BYTES, MAX_RESOURCES, buildDmExcerpt, composeAttachments, countSentResources, providerNameOfOrg, previewDmExcerpt, isValidRef, sealAttachments, supportsAttachments,
} from './attachments';
import { addRef, clearAllDrafts, clearDraft, draftOf, setExcerpt, setSent, takeDraft } from './attachmentsDraft';
import { watchDraftLifecycle } from './draftLifecycle';
import { openedOrg, user } from '@/assets/var';

const line = (i: number, text = `m${i}`, from: 'me' | 'peer' = i % 2 ? 'peer' : 'me') => ({ at: `2026-11-18T10:${String(i % 60).padStart(2, '0')}:00Z`, from, text });
const base = (lines: ReturnType<typeof line>[], warningAccepted = true) => ({ dmId: 'dm1', peerId: 'u2', peerName: 'Léa', lines, range: { last: 50 }, warningAccepted });
const codeOf = (fn: () => unknown): string | null => { try { fn(); return null; } catch (e) { return e instanceof AttachmentsError ? e.code : 'autre'; } };

describe('extrait de MP', () => {
    test("jamais sans l'avertissement accepté (échoue sans le contrôle de buildDmExcerpt)", () => {
        expect(codeOf(() => buildDmExcerpt(base([line(1)], false)))).toBe('warning_not_accepted');
        expect(codeOf(() => buildDmExcerpt({ ...base([line(1)]), warningAccepted: undefined as unknown as boolean }))).toBe('warning_not_accepted');
        expect(buildDmExcerpt(base([line(1)])).excerpt.messages).toHaveLength(1);
    });

    test('borné à 200 messages : les plus récents sont gardés', () => {
        const r = buildDmExcerpt(base(Array.from({ length: 450 }, (_, i) => line(i))));
        expect(r.excerpt.messages).toHaveLength(DM_MAX_MESSAGES);
        expect(r.excerpt.messages[DM_MAX_MESSAGES - 1]!.text).toBe('m449');
        expect(r.excerpt.messages[0]!.text).toBe('m250');
        expect(r.trimmed).toBe(true);
    });

    test('borné à 64 Kio (octets, pas caractères)', () => {
        const big = 'é'.repeat(1000); // 2 000 octets
        const r = buildDmExcerpt(base(Array.from({ length: 100 }, (_, i) => line(i, big))));
        const bytes = r.excerpt.messages.reduce((n, m) => n + new TextEncoder().encode(m.text).length, 0);
        expect(bytes).toBeLessThanOrEqual(DM_MAX_TEXT_BYTES);
        expect(r.excerpt.messages.length).toBe(32);
        expect(r.trimmed).toBe(true);
    });

    test('fichiers et images : jamais copiés, seulement « [fichier] »', () => {
        const r = buildDmExcerpt(base([{ ...line(1, ''), hasFile: true } as ReturnType<typeof line>, { ...line(2, 'Voici'), hasFile: true } as ReturnType<typeof line>]));
        expect(r.excerpt.messages.map(m => m.text)).toEqual(['[fichier]', 'Voici [fichier]']);
    });

    test('aperçu pour l’avertissement : décompte seulement, mêmes bornes', () => {
        expect(previewDmExcerpt(Array.from({ length: 450 }, (_, i) => line(i)))).toEqual({ count: DM_MAX_MESSAGES, trimmed: true });
        expect(previewDmExcerpt([line(1), line(2)])).toEqual({ count: 2, trimmed: false });
    });

    test('vide ou interlocuteur invalide : refusé', () => {
        expect(codeOf(() => buildDmExcerpt(base([])))).toBe('empty_excerpt');
        expect(codeOf(() => buildDmExcerpt(base([line(1, '   ')])))).toBe('empty_excerpt');
        expect(codeOf(() => buildDmExcerpt({ ...base([line(1)]), peerId: 'a|b' }))).toBe('invalid_peer');
    });
});

describe('références', () => {
    test('jamais un MP, un ticket de support ni un membre', () => {
        for (const kind of ['dm', 'support', 'ticket', 'member', 'url']) expect(isValidRef({ kind, id: 'x1' })).toBe(false);
        for (const kind of ['thread', 'space', 'file', 'folder', 'task', 'event', 'report']) expect(isValidRef({ kind, id: 'x1' })).toBe(true);
        expect(isValidRef({ kind: 'thread', id: 'a|b' })).toBe(false);
        expect(codeOf(() => composeAttachments({ refs: [{ kind: 'dm' as 'thread', id: 'x' }], excerpt: null }))).toBe('invalid_ref');
    });

    test('5 références par message', () => {
        const refs = Array.from({ length: 6 }, (_, i) => ({ kind: 'task' as const, id: `t${i}` }));
        expect(codeOf(() => composeAttachments({ refs, excerpt: null }))).toBe('too_many_refs');
        expect(composeAttachments({ refs: refs.slice(0, 5), excerpt: null })!.contextRefs).toHaveLength(5);
    });

    test('20 ressources par conversation, extrait compris', () => {
        const refs = [{ kind: 'task' as const, id: 'a' }, { kind: 'task' as const, id: 'b' }];
        expect(composeAttachments({ refs, excerpt: null }, MAX_RESOURCES - 2)!.contextRefs).toHaveLength(2);
        expect(codeOf(() => composeAttachments({ refs, excerpt: null }, MAX_RESOURCES - 1))).toBe('too_many_resources');
        const ex = buildDmExcerpt(base([line(1)])).excerpt;
        expect(codeOf(() => composeAttachments({ refs, excerpt: ex }, MAX_RESOURCES - 2))).toBe('too_many_resources');
    });

    test('un extrait hors bornes construit à la main est refusé à la composition', () => {
        const ex = buildDmExcerpt(base([line(1)])).excerpt;
        const tooMany = { ...ex, messages: Array.from({ length: 201 }, (_, i) => line(i)) };
        expect(codeOf(() => composeAttachments({ refs: [], excerpt: tooMany }))).toBe('too_many_resources');
        const tooBig = { ...ex, messages: [line(1, 'x'.repeat(DM_MAX_TEXT_BYTES + 1))] };
        expect(codeOf(() => composeAttachments({ refs: [], excerpt: tooBig }))).toBe('too_many_resources');
    });

    test('rien à joindre : null', () => {
        expect(composeAttachments({ refs: [], excerpt: null })).toBeNull();
    });
});

describe('brouillon', () => {
    test('plafonds à l’ajout, doublon ignoré, restauration après échec', () => {
        clearDraft('s1');
        for (let i = 0; i < 5; i++) addRef('s1', { kind: 'file', id: `f${i}` });
        addRef('s1', { kind: 'file', id: 'f0' });
        expect(codeOf(() => addRef('s1', { kind: 'file', id: 'f9' }))).toBe('too_many_refs');
        expect(codeOf(() => addRef('s1', { kind: 'dm' as 'file', id: 'x' }))).toBe('invalid_ref');
        const t = takeDraft('s1');
        expect(t.refs).toHaveLength(5);
        t.restore();
        expect(takeDraft('s1').refs).toHaveLength(5);
        clearDraft('s1');
    });

    test('20 en tout : les envois précédents comptent', () => {
        clearDraft('s2');
        for (let batch = 0; batch < 4; batch++) {
            for (let i = 0; i < 5; i++) addRef('s2', { kind: 'task', id: `t${batch}-${i}` });
            takeDraft('s2').commit();
        }
        expect(codeOf(() => addRef('s2', { kind: 'task', id: 'encore' }))).toBe('too_many_resources');
        const ex = buildDmExcerpt(base([line(1)])).excerpt;
        expect(codeOf(() => setExcerpt('s2', ex))).toBe('too_many_resources');
        clearDraft('s2');
    });

    test('le brouillon d’une conversation neuve suit son premier message', () => {
        clearDraft('s3'); clearDraft(null);
        addRef(null, { kind: 'space', id: 'sp1' });
        const t = takeDraft('s3');
        expect(t.refs.map(r => r.id)).toEqual(['sp1']);
        clearDraft('s3'); clearDraft(null);
    });
});

describe('scellement', () => {
    test('AAD sessionId:messageId:attachments ; un autre message ne l’ouvre pas', async () => {
        const ck = new Uint8Array(32).fill(3);
        const SID = '0f0e0d0c-0b0a-4908-8706-050403020100';
        const a = composeAttachments({ refs: [{ kind: 'thread', id: 't1' }], excerpt: buildDmExcerpt(base([line(1, 'secret')])).excerpt })!;
        const sealed = await sealAttachments(ck, SID, 'm1', a);
        expect(sealed.startsWith('gcm1:')).toBe(true);
        expect(sealed).not.toContain('secret');
        expect(JSON.parse(await decryptAiFieldStrict(ck, SID, 'm1', 'attachments', sealed))).toEqual(a);
        await expect(decryptAiFieldStrict(ck, SID, 'm2', 'attachments', sealed)).rejects.toBeDefined();
    });

    test('caps', () => {
        expect(supportsAttachments(['attachments', 'steps'])).toBe(true);
        expect(supportsAttachments([])).toBe(false);
        expect(supportsAttachments(undefined)).toBe(false);
    });
});

describe('recomptage et cycle de vie (I2, I3, m8)', () => {
    const ck = new Uint8Array(32).fill(4);
    const SID = '0f0e0d0c-0b0a-4908-8706-050403020100';

    test('le plafond de 20 se recompte sur l’historique chiffré, pas sur la mémoire (échoue sans countSentResources)', async () => {
        const mk = async (id: string, refs: number) => ({
            id, role: 'user',
            attachments: await sealAttachments(ck, SID, id, { v: 1, contextRefs: Array.from({ length: refs }, (_, i) => ({ kind: 'thread' as const, id: `t${id}${i}` })) }),
        });
        const history = [await mk('a', 5), await mk('b', 5), await mk('c', 5), await mk('d', 4), { id: 'e', role: 'assistant', attachments: 'gcm1:xx' }, { id: 'f', role: 'user', attachments: 'gcm1:illisible' }];
        expect(await countSentResources(ck, SID, history)).toBe(19);
        setSent('sx', await countSentResources(ck, SID, history));
        addRef('sx', { kind: 'thread', id: 'nouvelle' });
        expect(codeOf(() => addRef('sx', { kind: 'thread', id: 'trop' }))).toBe('too_many_resources');
        // Une pièce jointe collée sur un autre message (AAD) ne compte pas.
        expect(await countSentResources(ck, SID, [{ ...(await mk('a', 5)), id: 'zz' }])).toBe(0);
        clearAllDrafts();
    });

    test('le fournisseur cité est celui de l’org, pas la config locale', () => {
        const names = { mistral: 'Mistral AI', openai: 'OpenAI' };
        expect(providerNameOfOrg({ activeModules: { aiConfig: { defaultProvider: 'mistral' } } }, names)).toBe('Mistral AI');
        expect(providerNameOfOrg(null, names)).toBe('configuré par votre organisation');
    });

    test('déconnexion ou changement d’org : plus aucun brouillon ni extrait (échoue sans watchDraftLifecycle)', () => {
        watchDraftLifecycle();
        (user as { value: unknown }).value = { id: 'u1' };
        (openedOrg as { value: unknown }).value = { id: 'o1' };
        addRef('s9', { kind: 'thread', id: 't1' });
        setExcerpt('s9', buildDmExcerpt(base([line(1, 'secret')])).excerpt);
        expect(draftOf('s9').excerpt).not.toBeNull();
        (openedOrg as { value: unknown }).value = { id: 'o2' };
        expect(draftOf('s9').refs).toEqual([]);
        expect(draftOf('s9').excerpt).toBeNull();
        addRef('s9', { kind: 'thread', id: 't2' });
        (user as { value: unknown }).value = null;
        expect(draftOf('s9').refs).toEqual([]);
        clearAllDrafts();
    });
});
