import { organizations, user } from '@/assets/var';
import { refetchUser } from '@/assets/init';
import { E2EEUnloked, kemPublicKey, lockSecurity } from '@/assets/utils/crypto';
import { clearAllKeyCaches } from '@/assets/utils/keyCaches';
import { verifyWithSignKeys } from '@/assets/utils/keyTrust';
import { applyIdentityKeys, deviceContext, sealedFrom } from '@/assets/e2eeV4/runtime';
import { createIdentityWatch } from '@/assets/e2eeV4/identityWatch';
import type { VaultContext } from '@/assets/deviceVault';
import { rotateIdentity, type DeviceContext, type IdentityKeys, type KeepPinRecovery, type RotationResult } from '@/assets/e2eeV4/session';
import { resealPersonalKeys } from '@/assets/e2eeV4/personalKeys';
import { useToast } from '@/composables/useToast';

/**
 * Changement d'identité du compte (migration v4 → v5, renouvellement v5 → v5) côté application : la session prend les
 * nouvelles clés, puis, en arrière-plan, l'appareil rescelle ce qui l'était pour l'ancienne identité (clés personnelles),
 * redélègue aux runtimes de Synco AI et signe à nouveau la clé d'équipe du SAV. Rien n'est perdu si l'onglet se ferme :
 * une marque locale, sans secret, fait reprendre ce travail au prochain déverrouillage.
 */

const markerKey = (userId: string) => `synco-e2ee-after-rotation:${userId}`;
const marker = {
    set(userId: string) { try { localStorage.setItem(markerKey(userId), '1'); } catch { /* stockage refusé : reprise non garantie */ } },
    has(userId: string) { try { return localStorage.getItem(markerKey(userId)) !== null; } catch { return false; } },
    clear(userId: string) { try { localStorage.removeItem(markerKey(userId)); } catch { /* rien à effacer */ } },
};

const watch = createIdentityWatch({
    unlocked: () => E2EEUnloked.value,
    served: () => user.value?.publicSignKey,
    // Fonction fléchée obligatoire : init.ts et ce module s'importent en boucle, et une fois l'app compilée `refetchUser`
    // n'existe pas encore quand cette ligne s'exécute (page blanche au démarrage).
    refetch: () => refetchUser(),
    onReplaced: () => {
        lockSecurity();
        useToast().show('Vos clés ont été renouvelées depuis un autre appareil. Déverrouillez pour continuer.', 'info', 10000);
    },
});

/** Nouvelle identité : rotation, mise en service des clés, puis suites en arrière-plan. */
export function renewIdentity(dev: DeviceContext, removeIds: string[], ctx: VaultContext | undefined, keep?: KeepPinRecovery): Promise<RotationResult> {
    marker.set(dev.userId);
    return watch.whileRotating(async () => {
        const result = await rotateIdentity(dev, removeIds, dev.fetchSealed, ctx, keep);
        if (result.removedThisDevice) watch.forget(); // l'appelant verrouille, après avoir montré la clé de récupération
        else if (result.keys) await adopt(result.keys);
        return result;
    }).catch((e) => {
        // Réponse perdue : le serveur a pu appliquer la rotation, et la session n'aurait plus les bonnes clés.
        void watch.recheck();
        throw e;
    });
}

async function adopt(keys: IdentityKeys): Promise<void> {
    // Serveur injoignable juste après la rotation : la session garde quand même ses nouvelles clés.
    await refetchUser().catch(e => console.warn('[E2EE] profil non relu après la rotation :', e));
    clearAllKeyCaches();
    applyIdentityKeys(keys);
    watch.track();
    void afterIdentityChange();
}

/** Déverrouillage de la session : retient l'identité ouverte et reprend un travail interrompu. */
export function onSessionUnlocked(): void {
    watch.track();
    if (!kemPublicKey.value || !user.value?.id) return;
    if (marker.has(user.value.id)) void afterIdentityChange();
    else void reseal(false).catch(e => console.warn('[E2EE] clés personnelles non rescellées :', e));
}

export const onSessionLocked = () => watch.forget();

async function reseal(all: boolean): Promise<void> {
    const own = kemPublicKey.value;
    if (!own) return;
    const dev = await deviceContext();
    await resealPersonalKeys({
        api: dev.api, userId: dev.userId, ownPublicKey: own,
        verifySelf: verify => verifyWithSignKeys(dev.userId, user.value?.publicSignKey, verify),
        fetchSealed: async () => { await refetchUser({ required: true }); return sealedFrom(user.value); },
    }, { all });
}

let following: Promise<void> | null = null;

/** Suites d'un changement d'identité. Chaque étape est indépendante ; la marque ne tombe que si toutes ont abouti. */
export function afterIdentityChange(): Promise<void> {
    return following ??= follow().finally(() => { following = null; });
}

async function follow(): Promise<void> {
    const me = user.value?.id;
    if (!me || !kemPublicKey.value) return;
    let done = true;
    const step = async (name: string, run: () => Promise<boolean | void>) => {
        if (!E2EEUnloked.value) { done = false; return; }
        try {
            if ((await run()) === false) done = false;
        } catch (e) {
            done = false;
            console.warn(`[E2EE] après le changement d'identité, ${name} :`, e);
        }
    };
    await step('clés personnelles', () => reseal(true));
    await step('délégations de Synco AI', async () => {
        const [{ renewDelegations }, { runtimeDeps }] = await Promise.all([import('@/services/aiRuntime/sync'), import('@/services/aiRuntimeUi')]);
        return renewDelegations(runtimeDeps(), organizations.value.map(o => o.id));
    });
    await step('clé du support', async () => {
        const { loadSupportRole } = await import('@/services/support/role');
        if ((await loadSupportRole()) !== 'superadmin') return;
        const keys = await import('@/services/support/keys');
        await keys.resignStaffKeys();
        if ((await keys.fetchCurrentStaffKey())?.upgradeDue) await keys.createStaffKeyVersion();
    });
    if (done) marker.clear(me);
}

/** Évènement `e2ee-identity-changed` : ce compte a changé de clés, peut-être depuis un autre appareil. */
export const onIdentityChanged = (payload: { publicSignKey?: string } | undefined) => watch.changed(payload?.publicSignKey);

/** Reconnexion de la socket : l'évènement a pu être manqué. */
export const checkSessionIdentity = () => watch.recheck();
