import { reactive, ref } from 'vue';
import { getLocalDevice, idbStore, VaultError, type VaultContext } from '@/assets/deviceVault';
import { withAccountKey } from '@/assets/e2eeV4/session';
import { deviceContext } from '@/assets/e2eeV4/runtime';
import { createExtensionScene, type SceneView } from '@/assets/e2eeV4/extensionScene';
import { DeviceConfirmationError } from '@/services/adminPrivacy/guard';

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
let resolver: { resolve: (ctx: VaultContext) => void; reject: (e: unknown) => void } | null = null;
let abort: AbortController | null = null;

const closePin = () => { deviceStepUp.open = false; deviceStepUp.pin = ''; };

export function submitDevicePin() {
    const r = resolver;
    resolver = null;
    const pin = deviceStepUp.pin;
    closePin();
    r?.resolve({ pin });
}

/** Annule une saisie ou une attente en cours (bouton, fermeture, sortie de la section). */
export function cancelDeviceConfirm() {
    const r = resolver;
    resolver = null;
    closePin();
    r?.reject(new VaultError('cancelled'));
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

export async function confirmWithDevice(reason: string): Promise<void> {
    try {
        const dev = await deviceContext();
        const record = await getLocalDevice(idbStore, dev.userId);
        const vault = record ? dev.vaultFor(record.vaultKind) : undefined;
        if (!vault) throw new DeviceConfirmationError('device_confirm_unavailable');
        let ctx: VaultContext;
        if (vault.capabilities.needsPin) {
            deviceStepUp.pin = '';
            deviceStepUp.reason = reason;
            deviceStepUp.open = true;
            ctx = await new Promise<VaultContext>((resolve, reject) => { resolver = { resolve, reject }; });
        } else {
            ctx = promptCtx(reason);
        }
        await withAccountKey(dev, ctx, async () => undefined);
    } catch (e) {
        throw map(e);
    }
}
