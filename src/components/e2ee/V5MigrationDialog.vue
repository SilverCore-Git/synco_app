<template>

    <div>
        <Popup :isOpen="state.open" :closable="closable" @close="later">
            <template #title>{{ state.step === 'recovery' ? 'Votre nouvelle clé de récupération' : 'Nouvelle version du chiffrement de bout en bout' }}</template>

            <div v-if="state.step === 'offer'" class="space-y-4">
                <p v-if="forced" class="text-sm font-medium text-(--text)">L'équipe de Synco demande cette mise à jour pour continuer.</p>
                <p class="text-sm text-(--text) leading-relaxed">
                    Vos prochaines clés résisteront aussi aux ordinateurs quantiques. La mise à jour prend quelques instants, et votre historique reste lisible.
                </p>

                <ul v-if="facts.length" class="facts">
                    <li v-for="f in facts" :key="f.icon"><i class="bi" :class="f.icon" aria-hidden="true" /> <span>{{ f.text }}</span></li>
                </ul>

                <details class="more">
                    <summary>En savoir plus</summary>
                    <p>Vos messages et vos fichiers sont protégés par des clés que vous seul détenez. Un ordinateur quantique assez puissant, s'il existe un jour, pourrait casser les anciennes.</p>
                    <p>Les nouvelles utilisent ML-KEM et ML-DSA, deux normes publiées par le NIST pour y résister. Elles sont créées sur cet appareil, et Synco n'y a jamais accès.</p>
                    <p>Les messages déjà envoyés gardent leur chiffrement d'origine.</p>
                </details>

                <p v-if="state.error" class="text-sm text-red-500 leading-relaxed" role="alert">{{ state.error }}</p>
            </div>

            <div v-else-if="state.step === 'working'" class="py-10 flex flex-col items-center gap-3" role="status">
                <SpinLoader />
                <p class="text-sm text-(--text2)">Création de vos nouvelles clés…</p>
            </div>

            <div v-else class="space-y-4">
                <p v-if="state.error" class="text-sm text-red-500 leading-relaxed" role="alert">{{ state.error }}</p>
                <p class="text-sm text-(--text2) leading-relaxed">
                    {{ state.error
                        ? "La mise à jour n'est pas terminée, mais cette clé est déjà valable. Gardez-la : elle vous rend vos messages si vous perdez tous vos appareils."
                        : replacedRecovery
                            ? "L'ancienne ne fonctionne plus. Gardez celle-ci : elle vous rend vos messages si vous perdez tous vos appareils."
                            : 'Gardez-la précieusement : elle vous rend vos messages si vous perdez tous vos appareils.' }}
                </p>
                <RecoveryKeyPanel :key-text="state.recoveryText" :account-label="accountLabel" @saved="state.saved = true" />
            </div>

            <template v-if="state.step !== 'working'" #footer>
                <template v-if="state.step === 'offer'">
                    <button v-if="!forced" class="default" @click="later">Plus tard</button>
                    <button class="primary" :class="{ loader: state.loading }" :disabled="state.loading" @click="migrate">{{ state.error ? 'Réessayer' : 'Migrer' }}</button>
                </template>
                <button v-else class="primary" :disabled="!state.saved" @click="finishRecovery">{{ state.error ? 'Continuer' : 'Terminer' }}</button>
            </template>
        </Popup>

        <V4MigrationDialog ref="v4Dialog" chained @migrated="onV4Migrated" @aborted="backToOffer('')" />
        <VaultConfirm ref="vaultConfirm" />
    </div>

</template>

<script setup lang="ts">

import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import Popup from '../Popup.vue';
import SpinLoader from '../SpinLoader.vue';
import RecoveryKeyPanel from './RecoveryKeyPanel.vue';
import V4MigrationDialog from './V4MigrationDialog.vue';
import VaultConfirm from './VaultConfirm.vue';
import { user } from '@/assets/var';
import { lockSecurity } from '@/assets/utils/crypto';
import type { VaultContext } from '@/assets/deviceVault';
import { checkDevices, type DeviceContext } from '@/assets/e2eeV4/session';
import { deviceContext } from '@/assets/e2eeV4/runtime';
import { keepPinRecovery, pinRecoveryStatus } from '@/assets/e2eeV4/pinRecovery';
import { pinRecoveryActors, pinRecoveryConfigured } from '@/assets/e2eeV4/pinRecoveryApi';
import { explainProtectedError } from '@/assets/e2eeV4/protectedErrors';
import { recoveryKeySaved, renewIdentity } from '@/services/e2eeIdentity';
import useE2eeMigration from '@/composables/useE2eeMigration';
import { useToast } from '@/composables/useToast';

/**
 * Passage d'un compte à l'E2EE v5 (D10, D13), proposé à chaque déverrouillage : ce composant est monté avec l'application
 * déverrouillée. Compte v4 : rotation d'identité. Compte v2 ou v3 : migration v4 (V4MigrationDialog, `chained`), puis la
 * même rotation. Migration forcée : ni « Plus tard », ni fermeture ; en cas d'échec, seulement réessayer.
 */

const toast = useToast();
const { status, available, refresh, requests } = useE2eeMigration();

const state = reactive({
    open: false,
    step: 'offer' as 'offer' | 'working' | 'recovery',
    loading: false,
    error: '',
    recoveryText: '',
    saved: false,
});

const forced = computed(() => status.value?.forced === true);
const closable = computed(() => state.step === 'offer' && !forced.value);
const accountLabel = computed(() => user.value?.email || user.value?.name || '');
const vaultConfirm = ref<InstanceType<typeof VaultConfirm> | null>(null);
const v4Dialog = ref<InstanceType<typeof V4MigrationDialog> | null>(null);

/** Compte v4 : ce que la mise à jour change pour ses autres appareils et sa récupération. */
interface Details { dev: DeviceContext; notReady: string[]; hasRecovery: boolean; pinRecovery: boolean }
const details = ref<Details | null>(null);
const replacedRecovery = ref(false);

async function loadDetails(): Promise<Details> {
    const dev = await deviceContext();
    const [devices, recovery, pin] = await Promise.all([
        checkDevices(dev), dev.api.getRecovery(), pinRecoveryConfigured ? pinRecoveryStatus(pinRecoveryActors) : null,
    ]);
    return {
        dev,
        notReady: devices.filter(d => !d.isThisDevice && !d.ready).map(d => d.name),
        hasRecovery: recovery !== null,
        pinRecovery: !!pin?.enabled && !pin.locked,
    };
}

const nameList = (names: string[]) => names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} et ${names.length - 3} autre${names.length > 4 ? 's' : ''}`;
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

const facts = computed(() => {
    const list: { icon: string; text: string }[] = [];
    const s = status.value;
    if (s && s.version !== 'v4') {
        list.push({ icon: 'bi-fingerprint', text: 'Votre code PIN actuel vous sera demandé une dernière fois. Vous choisirez ensuite comment déverrouiller cet appareil.' });
        list.push({ icon: 'bi-key', text: 'Vous recevrez une clé de récupération à garder.' });
    }
    const d = details.value;
    if (d?.notReady.length) list.push({ icon: 'bi-laptop', text: `À reconnecter ensuite : ${nameList(d.notReady)}. Pour l'éviter, ouvrez d'abord la dernière version de Synco sur ${d.notReady.length > 1 ? 'ces appareils' : 'cet appareil'} et déverrouillez-la.` });
    if (d?.hasRecovery) list.push({ icon: 'bi-key', text: 'Vous recevrez une nouvelle clé de récupération : l\'ancienne ne fonctionnera plus.' });
    if (d?.pinRecovery) list.push({ icon: 'bi-123', text: 'Votre code PIN de récupération vous sera demandé.' });
    if (s?.deadline) {
        list.push({
            icon: 'bi-calendar-event',
            text: s.deadlinePassed
                ? `Depuis le ${formatDate(s.deadline)}, les comptes non migrés ne reçoivent plus les nouvelles clés des salons et des espaces.`
                : `À partir du ${formatDate(s.deadline)}, un compte non migré ne recevra plus les nouvelles clés des salons et des espaces.`,
        });
    }
    return list;
});

async function openOffer() {
    if (state.open || !available.value) return;
    Object.assign(state, { open: true, step: 'offer', error: '', recoveryText: '', saved: false });
    await reloadDetails();
}

/** Relit les appareils et la récupération : à l'ouverture, et après un échec (ils ont pu changer entre-temps). */
async function reloadDetails() {
    details.value = null;
    if (status.value?.version !== 'v4') return;
    state.loading = true;
    try {
        details.value = await loadDetails();
    } catch (e) {
        console.warn('[E2EE v5] appareils non vérifiés :', e);
        state.error ||= 'Impossible de vérifier vos autres appareils. Vérifiez votre connexion.';
    } finally {
        state.loading = false;
    }
}

onMounted(async () => {
    await refresh();
    await openOffer();
});
watch(requests, async () => { await refresh(); await openOffer(); });
onBeforeUnmount(() => { state.recoveryText = ''; });

function later() {
    if (state.open && closable.value) state.open = false;
}

function backToOffer(error: string) {
    Object.assign(state, { open: true, step: 'offer', error, recoveryText: '', saved: false });
}

async function migrate() {
    if (state.loading) return;
    state.error = '';
    if (status.value?.version !== 'v4') {
        state.open = false;
        v4Dialog.value?.open();
        return;
    }
    await rotate();
}

/** Compte v2 ou v3 passé en v4 : la même rotation suit. Si elle échoue, sa clé de récupération v4 est montrée. */
async function onV4Migrated(result: { recoveryText: string; pin?: string }) {
    state.open = true;
    state.step = 'working';
    await refresh();
    details.value = null;
    await rotate(result);
}

async function rotate(fromV4?: { recoveryText: string; pin?: string }) {
    state.step = 'working';
    try {
        const d = details.value ??= await loadDetails();
        const ctx: VaultContext = fromV4?.pin ? { pin: fromV4.pin } : await vaultConfirm.value!.vaultCtx(d.dev, 'Confirmez la mise à jour de votre chiffrement.');
        let keep: ReturnType<typeof keepPinRecovery> | undefined;
        if (d.pinRecovery) {
            const recPin = await vaultConfirm.value!.askRecoveryPin();
            if (recPin === undefined) return backToOffer('');
            if (recPin) keep = keepPinRecovery(pinRecoveryActors, d.dev.userId, recPin);
        }
        // Une identité qui ne serait pas v5 est refusée avant toute modification du compte.
        const result = await renewIdentity(d.dev, [], ctx, keep, { requirePq: true });
        if (result.keys?.generation !== 'v5') throw new Error('Identité v5 non obtenue');
        if (result.pinRecoveryDisabled) await pinRecoveryActors.guard.disable().catch(() => {});
        void refresh();
        const relink = result.removed.length;
        toast.show(`Chiffrement mis à jour.${relink ? ` ${relink > 1 ? `${relink} appareils sont` : 'Un appareil est'} à reconnecter dans Paramètres › Appareils.` : ''}`, 'success', 8000);
        replacedRecovery.value = !fromV4;
        if (result.recoveryKeyText) Object.assign(state, { step: 'recovery', recoveryText: result.recoveryKeyText, saved: false, error: '' });
        else state.open = false;
    } catch (e) {
        const { message, lock } = explainProtectedError(e, 'La mise à jour a échoué. Réessayez dans un instant.');
        details.value = null;
        if (lock) { lockSecurity(); toast.show(message!, 'error', 20000); return; }
        if (fromV4) Object.assign(state, { step: 'recovery', recoveryText: fromV4.recoveryText, saved: false, error: message ?? 'Mise à jour interrompue.' });
        else {
            backToOffer(message ?? '');
            await reloadDetails();
        }
    }
}

function finishRecovery() {
    if (!state.saved) return;
    recoveryKeySaved();
    const unfinished = !!state.error;
    state.open = false;
    state.recoveryText = '';
    if (unfinished) void openOffer();
}

</script>

<style scoped>
.facts { display: grid; gap: 0.625rem; }
.facts li { display: flex; align-items: baseline; gap: 0.625rem; font-size: 0.8125rem; line-height: 1.5; color: var(--text); }
.facts i { flex: none; width: 1rem; text-align: center; color: var(--text2); }
.more { font-size: 0.8125rem; color: var(--text2); }
.more summary { cursor: pointer; width: fit-content; transition: color 0.15s ease; }
.more summary:hover, .more[open] summary { color: var(--text); }
.more p { margin-top: 0.5rem; line-height: 1.5; }
</style>
