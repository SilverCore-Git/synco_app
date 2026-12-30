import { ref } from 'vue';
import { user } from '@/assets/var';
import { getThreadKey } from '@/assets/utils/fileKeys';
import { getWorkspaceKey, adoptWorkspaceKey } from '@/assets/utils/workspaceCrypto';
import { setCachedThreadKey, invalidateThreadKey } from '@/assets/utils/threadKeyCache';
import { E2EEUnloked } from '@/assets/utils/crypto';
import { fetchPendingRotations, pickBackgroundRotations, rotateKey, runRotationQueue, type RotationKind } from '@/assets/utils/keyRotation';

/**
 * File locale de l'appareil qui retire un membre (synco_ai_runtime/docs/plan/14 §4.1, D1 = C) : en tâche de fond et sans
 * bloquer l'écran, il renouvelle une à une les clés que l'API a marquées « rotation exigée ». Les autres déclencheurs sont
 * paresseux (le prochain appareil qui écrit renouvelle). L'état se résume à UNE progression en ressources, jamais une
 * rangée par membre (orgs de 1 000 membres).
 */

/** Progression de la file : `null` hors rotation. */
export const rotationQueue = ref<{ done: number; total: number } | null>(null);

let running = false;

/** Renouvelle une ressource : clé courante détenue, bail, copies, commit, caches mis à jour. */
async function renew(kind: RotationKind, ref_: string): Promise<void> {
    const me = user.value?.id;
    if (!me) throw new Error('no_user');
    const current = kind === 'thread' ? await getThreadKey(ref_) : await getWorkspaceKey(ref_);
    const result = await rotateKey(kind, ref_, current, { selfId: me });
    if (kind === 'thread') {
        if (result.ownEncryptedKey) setCachedThreadKey(ref_, result.ownEncryptedKey, result.key, result.version);
        else invalidateThreadKey(ref_);
    } else {
        adoptWorkspaceKey(ref_, result.key, result.version);
    }
}

/**
 * Lance la file pour l'org : appelée après un retrait fait par un appareil humain (expulsion, retrait d'un espace). Sans effet si
 * une file tourne déjà ou si rien n'est exigé (interrupteur serveur coupé : la liste est vide).
 */
export async function startPendingRotations(orgId: string): Promise<void> {
    if (running) return;
    running = true;
    try {
        const pending = (await fetchPendingRotations(orgId)).filter((p) => !p.background);
        if (pending.length === 0) return;
        rotationQueue.value = { done: 0, total: pending.length };
        await runRotationQueue(pending, (item) => renew(item.kind, item.ref), (done, total) => { rotationQueue.value = { done, total }; });
    } catch (e) {
        console.warn('[E2EE] File de renouvellement des clés interrompue :', e);
    } finally {
        rotationQueue.value = null;
        running = false;
    }
}

/** Délai avant la file d'arrière-plan, tiré au hasard : l'ouverture de l'org passe d'abord, et les membres sont décalés. */
const BACKGROUND_DELAY_MS = { min: 30_000, spread: 120_000 };

let backgroundRunning = false;

async function runBackgroundRotations(orgId: string, active: () => boolean): Promise<void> {
    if (backgroundRunning) return;
    backgroundRunning = true;
    try {
        const mine = pickBackgroundRotations(await fetchPendingRotations(orgId));
        const { failed } = await runRotationQueue(mine, async (item) => {
            if (!active()) throw new Error('org fermée ou session verrouillée');
            await renew(item.kind, item.ref);
        });
        if (failed) console.warn(`[E2EE] ${failed} clé(s) non renouvelée(s) en arrière-plan : reprise à une prochaine ouverture`);
    } catch (e) {
        console.warn('[E2EE] Renouvellement des clés en arrière-plan interrompu :', e);
    } finally {
        backgroundRunning = false;
    }
}

/**
 * Ouverture d'une org : prend, plus tard et sans rien afficher, quelques salons et espaces à passer en clé post-quantique
 * (E2EE v5, D14). Rend l'annulation, à appeler quand l'org se ferme.
 */
export function scheduleBackgroundRotations(orgId: string): () => void {
    let open = true;
    const active = () => open && E2EEUnloked.value;
    const timer = setTimeout(() => { if (active()) void runBackgroundRotations(orgId, active); }, BACKGROUND_DELAY_MS.min + Math.random() * BACKGROUND_DELAY_MS.spread);
    return () => { open = false; clearTimeout(timer); };
}
