import { describe, expect, test } from 'bun:test';
import { computeResourceKey } from './searchResourceKey';

const aes = (extractable = true) => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);

describe('computeResourceKey', () => {
    test('déterministe, 43 caractères base64url', async () => {
        const key = await aes();
        const a = await computeResourceKey(key, 'MESSAGE', 'msg-1');
        expect(a).toBe(await computeResourceKey(key, 'MESSAGE', 'msg-1'));
        expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    test('deux membres avec la même clé de salon obtiennent la même valeur (importée depuis les octets bruts)', async () => {
        const key = await aes();
        const raw = await crypto.subtle.exportKey('raw', key);
        const other = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        expect(await computeResourceKey(other, 'MESSAGE', 'msg-1')).toBe(await computeResourceKey(key, 'MESSAGE', 'msg-1'));
    });

    test('dépend de la clé du salon, du type et de la ressource', async () => {
        const [k1, k2] = [await aes(), await aes()];
        const base = await computeResourceKey(k1, 'MESSAGE', 'msg-1');
        expect(await computeResourceKey(k2, 'MESSAGE', 'msg-1')).not.toBe(base);
        expect(await computeResourceKey(k1, 'FILE', 'msg-1')).not.toBe(base);
        expect(await computeResourceKey(k1, 'MESSAGE', 'msg-2')).not.toBe(base);
    });

    test('séparation de domaine : différent d\'un HMAC direct sous la clé du salon', async () => {
        const key = await aes();
        const raw = await crypto.subtle.exportKey('raw', key);
        const direct = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const mac = new Uint8Array(await crypto.subtle.sign('HMAC', direct, new TextEncoder().encode('MESSAGE\0msg-1')));
        const naive = btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        expect(await computeResourceKey(key, 'MESSAGE', 'msg-1')).not.toBe(naive);
    });

    test('type et ressource ne se confondent pas (« A\\0B » vs « A » + « \\0B »)', async () => {
        const key = await aes();
        expect(await computeResourceKey(key, 'MESSAGE', 'x')).not.toBe(await computeResourceKey(key, 'MESSAGE\0x', ''));
    });

    test('clé non extractable : null (indexation sans clé de ressource)', async () => {
        expect(await computeResourceKey(await aes(false), 'MESSAGE', 'msg-1')).toBeNull();
    });
});
