<template>

    <div>
        <!-- Confirmation par le coffre (PIN local) -->
        <Popup :isOpen="stepUp.open" :zIndex="2200" @close="cancelStepUp">
            <template #title>Code PIN de cet appareil</template>
            <p class="text-sm text-(--text2) mb-6 text-center">{{ stepUp.reason }}</p>
            <PinPad v-if="stepUp.open" v-model="stepUp.pin" auto-submit :error-tick="stepUp.errorTick" @submit="submitStepUp" />
        </Popup>

        <!-- Code de récupération demandé quand la clé de compte change -->
        <Popup :isOpen="recPinAsk.open" :zIndex="2200" @close="answerRecPin(undefined)">
            <template #title>Garder le code PIN de récupération ?</template>
            <p class="text-sm text-(--text2) mb-6 text-center">Vos clés vont changer. Saisissez ce code pour qu'il reste valable.</p>
            <PinPad v-if="recPinAsk.open" v-model="recPinAsk.pin" auto-submit @submit="answerRecPin(recPinAsk.pin)" />
            <template #footer>
                <button class="default" @click="answerRecPin(undefined)">Annuler</button>
                <button class="second" @click="answerRecPin(null)">Ne pas le garder</button>
            </template>
        </Popup>

        <!-- Fenêtre de Synco Extension ouverte : la même barre d'attente que l'écran de verrouillage, au-dessus de tout -->
        <ExtensionScene :view="scene" @cancel="cancelExtensionWait" />
    </div>

</template>

<script setup lang="ts">

import { onUnmounted, reactive, ref } from 'vue';
import Popup from '../Popup.vue';
import ExtensionScene from './ExtensionScene.vue';
import PinPad from './PinPad.vue';
import { createExtensionScene, type SceneMode, type SceneView } from '@/assets/e2eeV4/extensionScene';
import { getLocalDevice, idbStore, VaultError, type VaultContext } from '@/assets/deviceVault';
import type { DeviceContext } from '@/assets/e2eeV4/session';

/**
 * Confirmation d'une opération sensible par le verrou de cet appareil (PIN local, passkey, biométrie, Synco Extension),
 * et code PIN de récupération à conserver quand la clé de compte change. Partagé par Paramètres › Appareils et par la
 * migration vers l'E2EE v5. Aucune clé ne passe par ce composant.
 */

// --- fenêtre de Synco Extension -------------------------------------------------------

/** Barre d'attente partagée avec l'écran de verrouillage (ExtensionScene) tant que la fenêtre de l'extension est ouverte. */
const scene = ref<SceneView | null>(null);
const sceneCtl = createExtensionScene({ onChange: v => { scene.value = v; } });
let extensionAbort: AbortController | null = null;

/**
 * Contexte d'une opération du coffre : raison affichée, annulation côté page, barre d'attente tant que la fenêtre
 * de l'extension est ouverte. `op` partage l'annulation entre les deux étapes d'un changement de verrou. Aucune clé
 * ni aucun PIN ne passe par cet état.
 */
function promptCtx(reason: string, op = new AbortController(), mode: SceneMode = 'confirm'): VaultContext {
    return {
        reason, signal: op.signal,
        onPrompt: () => {
            extensionAbort = op;
            const end = sceneCtl.begin(mode);
            return (outcome) => {
                if (extensionAbort === op) extensionAbort = null;
                end(outcome);
            };
        },
    };
}

/** La page cesse d'attendre et demande à l'extension de fermer sa fenêtre. Pas de message : l'utilisateur sait ce qu'il a fait. */
function cancelExtensionWait() {
    sceneCtl.markUserCancel();
    extensionAbort?.abort();
}

// --- confirmation par le coffre ------------------------------------------------

const stepUp = reactive({ open: false, pin: '', reason: '', errorTick: 0 });
let stepUpResolver: { resolve: (ctx: VaultContext) => void; reject: (e: unknown) => void } | null = null;

/** Contexte du coffre pour une opération sensible : demande le PIN local si ce coffre l'exige. */
async function vaultCtx(dev: DeviceContext, reason: string, op?: AbortController): Promise<VaultContext> {
    const record = await getLocalDevice(idbStore, dev.userId);
    const vault = record ? dev.vaultFor(record.vaultKind) : undefined;
    if (!vault?.capabilities.needsPin) return promptCtx(reason, op);
    stepUp.pin = '';
    stepUp.reason = reason;
    stepUp.open = true;
    return new Promise((resolve, reject) => { stepUpResolver = { resolve, reject }; });
}

function submitStepUp() {
    const r = stepUpResolver;
    stepUpResolver = null;
    const pin = stepUp.pin;
    stepUp.open = false;
    stepUp.pin = '';
    r?.resolve({ pin });
}

function cancelStepUp() {
    const r = stepUpResolver;
    stepUpResolver = null;
    stepUp.open = false;
    stepUp.pin = '';
    r?.reject(new VaultError('cancelled'));
}

// --- code PIN de récupération ---------------------------------------------------

/** Code de récupération pour une rotation : la chaîne, `null` = désactiver, `undefined` = annuler. */
const recPinAsk = reactive({ open: false, pin: '' });
let recPinResolver: ((v: string | null | undefined) => void) | null = null;

function askRecoveryPin(): Promise<string | null | undefined> {
    recPinAsk.pin = '';
    recPinAsk.open = true;
    return new Promise((resolve) => { recPinResolver = resolve; });
}

function answerRecPin(v: string | null | undefined) {
    const r = recPinResolver;
    recPinResolver = null;
    recPinAsk.open = false;
    recPinAsk.pin = '';
    r?.(v);
}

onUnmounted(() => { cancelExtensionWait(); cancelStepUp(); answerRecPin(undefined); sceneCtl.dispose(); });

defineExpose({ vaultCtx, promptCtx, askRecoveryPin });

</script>
