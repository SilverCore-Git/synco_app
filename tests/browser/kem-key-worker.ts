/**
 * Essai du Worker de clé E2EE v5 dans un vrai navigateur ou WebView (spécification §4.3) :
 * Worker module chargé par Vite (`new Worker(new URL(…), { type: 'module' })`), clonage d'un
 * CryptoKey AES non extractable vers le Worker, puis generate / unlock / open / sign / wipe.
 *
 * Ouvrir /tests/browser/kem-key-worker.html sur le serveur de dev (web, Tauri, Capacitor).
 * Résultat : `window.__result = { ua, ok, r: { étape: true | "message d'erreur" } }`.
 */
import { generateAccountKeyBytes, importAccountKey } from '@/assets/utils/e2eeV4';
import * as kemKey from '@/assets/utils/kemKey';
import { sealTo } from '@/assets/utils/pqKem';
import { pqVerify } from '@/assets/utils/pqSig';

const r: Record<string, true | string> = {};
const step = async (name: string, fn: () => Promise<unknown> | unknown) => {
    const t0 = performance.now();
    try {
        const v = await fn();
        r[name] = v === false ? 'false' : true;
    } catch (e) {
        r[name] = e instanceof Error ? e.message : String(e);
    }
    r[name + ' (ms)'] = (performance.now() - t0).toFixed(1) as any;
};
const rejects = async (p: Promise<unknown>) => { try { await p; return false; } catch { return true; } };

/** Un Worker jetable essaie d'exporter le CryptoKey cloné : doit échouer (non extractable). */
function exportInWorker(key: CryptoKey): Promise<string> {
    const src = `self.onmessage = async (e) => { try { await crypto.subtle.exportKey('raw', e.data); postMessage('exporté'); } catch (err) { postMessage('refusé:' + err.name); } };`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    return new Promise(resolve => { w.onmessage = e => { w.terminate(); resolve(String(e.data)); }; w.postMessage(key); });
}

async function main() {
    const ak = await importAccountKey(generateAccountKeyBytes());
    const msg = new TextEncoder().encode('essai');
    let kem!: Awaited<ReturnType<typeof kemKey.generate>>;
    let sig!: Awaited<ReturnType<typeof kemKey.generate>>;
    let msgKey!: Awaited<ReturnType<typeof kemKey.generate>>;

    await step('AK non extractable dans la page', async () => ak.extractable === false && (await rejects(crypto.subtle.exportKey('raw', ak))));
    await step('AK clonée vers un Worker reste non extractable', async () => {
        const res = await exportInWorker(ak);
        if (!res.startsWith('refusé')) throw new Error(res);
    });
    await step('generate kem (Worker module chargé)', async () => { kem = await kemKey.generate(ak, 'u1', 'kem'); });
    await step('generate sign-pq', async () => { sig = await kemKey.generate(ak, 'u1', 'sign-pq'); });
    await step('generate msg-pq', async () => { msgKey = await kemKey.generate(ak, 'u1', 'msg-pq', 'd1'); });
    await step('wipe + terminate', () => kemKey.wipe());
    await step('unlock (nouveau Worker) : mêmes clés publiques', async () => {
        const pubs = await kemKey.unlock(ak, 'u1', {
            kem: { ciphertext: kem.ciphertext, iv: kem.iv },
            signPq: { ciphertext: sig.ciphertext, iv: sig.iv },
            msgPq: { sealed: { ciphertext: msgKey.ciphertext, iv: msgKey.iv }, deviceId: 'd1' },
        });
        return pubs.kemPublicKey === kem.publicKey && pubs.signPublicKey === sig.publicKey && pubs.msgPublicKey === msgKey.publicKey;
    });
    await step('scellé pq1 dans la page, ouvert par le Worker', async () => {
        const raw = crypto.getRandomValues(new Uint8Array(32));
        const opened = await kemKey.open(await sealTo(kem.publicKey, raw, 'thread:essai', 1), 'thread:essai', 1);
        return opened.length === 32 && opened.every((b, i) => b === raw[i]);
    });
    await step('mauvais contexte refusé', async () => rejects(kemKey.open(await sealTo(kem.publicKey, msg, 'thread:essai', 1), 'thread:autre', 1)));
    await step('signature ML-DSA-87 (identité) vérifiée dans la page', async () =>
        pqVerify(sig.publicKey, await kemKey.sign('identity', msg, 'synco-e5-essai'), msg, 'synco-e5-essai', 'ML-DSA-87'));
    await step('signature ML-DSA-44 (messages) vérifiée dans la page', async () =>
        pqVerify(msgKey.publicKey, await kemKey.sign('message', msg, 'synco-e5-essai'), msg, 'synco-e5-essai', 'ML-DSA-44'));
    await step('wipe : plus rien ne s’ouvre', async () => {
        await kemKey.wipe();
        return rejects(kemKey.open(await sealTo(kem.publicKey, msg, 'thread:essai', 1), 'thread:essai', 1));
    });
    await kemKey.wipe();
}

main().catch(e => { r['exception'] = String(e); }).finally(() => {
    const ok = Object.entries(r).filter(([k]) => !k.endsWith('(ms)')).every(([, v]) => v === true);
    (window as any).__result = { ua: navigator.userAgent, ok, r };
    document.getElementById('out')!.textContent = `${ok ? 'OK' : 'ÉCHEC'}\n${navigator.userAgent}\n\n` + Object.entries(r).map(([k, v]) => `${k} : ${v}`).join('\n');
});
