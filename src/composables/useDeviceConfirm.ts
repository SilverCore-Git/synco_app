import { reactive, ref } from 'vue';
import { getLocalDevice, idbStore, VaultError, type VaultContext } from '@/assets/deviceVault';
import { withAccountKey } from '@/assets/e2eeV4/session';
import { deviceContext } from '@/assets/e2eeV4/runtime';
import { createExtensionScene, type SceneView } from '@/assets/e2eeV4/extensionScene';
import { keycloak, reauthenticateForAction } from '@/assets/keycloak';
import { DeviceConfirmationError, requiresRecentLogin, type DeviceConfirmation } from '@/services/adminPrivacy/guard';
import { PendingSlot } from '@/services/adminPrivacy/pendingSlot';
import { assertFreshSameUser } from '@/services/adminPrivacy/reauth';

/**
 * Confirmation par l'appareil avant une action sensible hors des paramètres de sécurité (R11, PC166 §4.3).
 *
 * Réutilise le mécanisme existant de Paramètres › Appareils (DevicesSecurity.vue : `vaultCtx` puis `withAccountKey`,
 * « la confirmation des opérations sensibles ») : le coffre de l'appareil est rouvert (PIN local, passkey, biométrie
 * ou clic « Autoriser » de Synco Extension, selon le coffre), puis la clé est effacée aussitôt. Le PIN ne sort jamais
 * de l'appareil et ne prouve rien au serveur : protection locale contre une session laissée ouverte.
 * Échec fermé : un appareil sans coffre local (compte pas encore en E2EE v4) ne peut pas confirmer.
 *
 * L'état du PIN saisi vit seulement le temps de la saisie ; le rendu est fait par DeviceConfirmHost.vue.
 */
export const deviceStepUp = reactive({ open: false, pin: '', reason: '' });
export const deviceScene = ref<SceneView | null>(null);
const sceneCtl = createExtensionScene({ onChange: (v) => { deviceScene.value = v; } });
const pinSlot = new PendingSlot<VaultContext>();
let abort: AbortController | null = null;

const closePin = () => { deviceStepUp.open = false; deviceStepUp.pin = ''; };

export function submitDevicePin() {
    const pin = deviceStepUp.pin;
    closePin();
    pinSlot.resolve({ pin });
}

/** Annule une saisie ou une attente en cours (bouton, fermeture, sortie de la section). */
export function cancelDeviceConfirm() {
    closePin();
    pinSlot.cancel(new VaultError('cancelled'));
    sceneCtl.markUserCancel();
    abort?.abort();
}

function promptCtx(reason: string): VaultContext {
    const op = new AbortController();
    abort = op;
    return {
        reason, signal: op.signal,
        onPrompt: () => {
            const end = sceneCtl.begin('confirm');
            return (outcome) => { if (abort === op) abort = null; end(outcome); };
        },
    };
}

function map(e: unknown): DeviceConfirmationError {
    if (e instanceof DeviceConfirmationError) return e;
    if (e instanceof VaultError) {
        if (e.code === 'cancelled') return new DeviceConfirmationError('device_confirm_cancelled');
        if (e.code === 'wrong-pin') return new DeviceConfirmationError('wrong_pin');
        if (e.code === 'locked') return new DeviceConfirmationError('pin_locked');
        if (e.code === 'wiped') return new DeviceConfirmationError('device_wiped');
    }
    return new DeviceConfirmationError('device_confirm_failed');
}

export async function confirmWithDevice(reason: string): Promise<DeviceConfirmation> {
    // Une nouvelle demande remplace l'ancienne : celle-ci est rejetée (jamais laissée en attente).
    pinSlot.cancel(new VaultError('cancelled'));
    closePin();
    abort?.abort();
    try {
        const dev = await deviceContext();
        const record = await getLocalDevice(idbStore, dev.userId);
        const vault = record ? dev.vaultFor(record.vaultKind) : undefined;
        if (!vault) throw new DeviceConfirmationError('device_confirm_unavailable');
        // PC167 : un coffre sans interaction ne vaut pas confirmation. Reconnexion Keycloak récente (jeton frais,
        // même compte), dont le serveur revérifie auth_time ; l'app de bureau seulement, sinon refus.
        let reauthToken: string | undefined;
        if (requiresRecentLogin(record!.vaultKind)) {
            let token: string | null;
            try { token = await reauthenticateForAction(); } catch { throw new DeviceConfirmationError('reauth_failed'); }
            if (!token) throw new DeviceConfirmationError('reauth_unavailable');
            assertFreshSameUser(token, keycloak.tokenParsed?.sub);
            reauthToken = token;
        }
        let ctx: VaultContext;
        if (vault.capabilities.needsPin) {
            deviceStepUp.pin = '';
            deviceStepUp.reason = reason;
            deviceStepUp.open = true;
            ctx = await pinSlot.open(new VaultError('cancelled'));
        } else {
            ctx = promptCtx(reason);
        }
        await withAccountKey(dev, ctx, async () => undefined);
        return reauthToken ? { reauthToken } : {};
    } catch (e) {
        throw map(e);
    }
}
