/**
 * Clés de transcription d'un salon : TrK de chaque version de la ThreadKey (§4.4), dérivée à la demande.
 * La ThreadKey est lue puis exportée un instant (HKDF veut les octets) ; les octets sont effacés aussitôt.
 */
import { getThreadKey, getThreadKeyAtVersion, readThreadKey } from '@/assets/utils/fileKeys';
import { invalidateThreadKey, setCachedThreadKey } from '@/assets/utils/threadKeyCache';
import { rotateKey } from '@/assets/utils/keyRotation';
import { deriveTranscriptKey } from './crypto';
import type { TranscriptKeys } from './uploader';

export interface TranscriptKeyring extends TranscriptKeys {
    /** TrK d'une version donnée (courante ou ancienne, par la chaîne de rotation) ; `null` si indisponible. */
    keyFor(version: number): Promise<CryptoKey | null>;
    /** La clé du salon vient d'être renouvelée (évènement de rotation) : invalide la clé en cache ; `current()` attend la nouvelle. */
    noteRotation(): Promise<void>;
}

async function trkOf(threadKey: CryptoKey, threadId: string, transcriptId: string): Promise<CryptoKey> {
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', threadKey));
    try {
        return await deriveTranscriptKey(raw, threadId, transcriptId);
    } finally {
        raw.fill(0);
    }
}

export interface KeyringDeps {
    getThreadKey: typeof getThreadKey;
    readThreadKey: typeof readThreadKey;
    getThreadKeyAtVersion: typeof getThreadKeyAtVersion;
    invalidateThreadKey: typeof invalidateThreadKey;
    setCachedThreadKey: typeof setCachedThreadKey;
    rotateKey: typeof rotateKey;
}

const defaultDeps: KeyringDeps = { getThreadKey, readThreadKey, getThreadKeyAtVersion, invalidateThreadKey, setCachedThreadKey, rotateKey };

export function createTranscriptKeyring(threadId: string, transcriptId: string, selfId: string, deps: KeyringDeps = defaultDeps): TranscriptKeyring {
    const { getThreadKey, readThreadKey, getThreadKeyAtVersion, invalidateThreadKey, setCachedThreadKey, rotateKey } = deps;
    const byVersion = new Map<number, Promise<CryptoKey>>();
    const remember = (version: number, make: () => Promise<CryptoKey>) => {
        let p = byVersion.get(version);
        if (!p) { p = make(); byVersion.set(version, p); p.catch(() => byVersion.delete(version)); }
        return p;
    };
    let refreshing: Promise<void> | null = null;

    return {
        async current() {
            // Rotation connue (évènement, refus de l'API) : jamais d'envoi sous l'ancienne clé, on attend le renouvellement.
            if (refreshing) await refreshing.catch(() => {});
            const { key, version } = await getThreadKey(threadId);
            return { key: await remember(version, () => trkOf(key, threadId, transcriptId)), version };
        },
        async keyFor(version) {
            try {
                const cur = await readThreadKey(threadId);
                if (cur.version === version) return await remember(version, () => trkOf(cur.key, threadId, transcriptId));
                return await remember(version, async () => trkOf(await getThreadKeyAtVersion(threadId, version), threadId, transcriptId));
            } catch {
                return null;
            }
        },
        noteRotation() { return this.refresh('key_rotated'); },
        refresh(code) {
            // Un seul renouvellement à la fois, même si plusieurs phrases reçoivent le même refus.
            if (refreshing) return refreshing;
            refreshing = (async () => {
                try {
                    if (code === 'key_rotation_required') {
                        const cur = await getThreadKey(threadId);
                        try {
                            const result = await rotateKey('thread', threadId, cur, { selfId });
                            if (result.ownEncryptedKey) setCachedThreadKey(threadId, result.ownEncryptedKey, result.key, result.version);
                            else invalidateThreadKey(threadId);
                            return;
                        } catch {
                            // Bail tenu par un autre appareil, ou rotation déjà faite : on recharge la clé du serveur.
                        }
                    }
                    invalidateThreadKey(threadId);
                    await getThreadKey(threadId);
                } finally {
                    refreshing = null;
                }
            })();
            return refreshing;
        },
    };
}
