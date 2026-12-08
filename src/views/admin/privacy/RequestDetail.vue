<template>
    <PrivacyPanel :title="`Demande ${request.number} · ${REQUEST_TYPE_LABEL[request.type]}`" icon="bi-person-lines-fill">
        <div class="space-y-5 px-5 pb-5 text-sm">
            <dl class="space-y-3">
                <div><dt class="text-(--text2)">Personne</dt><dd class="mt-0.5">{{ request.hasAccount ? 'Identifiée par son compte' : 'Sans compte Synco (adresse e-mail seule)' }}</dd></div>
                <div><dt class="text-(--text2)">Reçue par</dt><dd class="mt-0.5">{{ CHANNEL_LABEL[request.channel] }}, le {{ formatDate(request.receivedAt) }}</dd></div>
                <div>
                    <dt class="text-(--text2)">Échéance</dt>
                    <dd class="mt-0.5"><DueCell :request="request" /><span v-if="request.extendedDueAt" class="text-(--text2)"> · prolongée ({{ EXTENSION_LABEL[request.extensionReason ?? ''] ?? request.extensionReason }})</span></dd>
                </div>
                <div><dt class="text-(--text2)">Statut</dt><dd class="mt-0.5"><StatusBadge :request="request" /></dd></div>
            </dl>

            <p v-if="notice" role="status" :class="UI.ok">{{ notice }}</p>
            <ErrorLine :message="error" />

            <div v-if="open" class="flex flex-wrap gap-2">
                <button v-if="allowed.length > 0" type="button" class="second" @click="openStatus">Changer le statut…</button>
                <button v-if="request.extendedDueAt === null" type="button" class="second" @click="dialog = 'extend'; notice = null">Prolonger le délai…</button>
            </div>
            <p v-if="request.status === 'IDENTITY_PENDING' || request.status === 'RECEIVED'" class="text-(--text2)">{{ request.hasAccount ? 'Seule la personne confirme son identité, depuis son compte : la demande passe alors en cours.' : 'Une demande sans compte ne peut pas être instruite ici : la procédure d’identification reste à valider.' }}</p>

            <div v-if="workable" class="space-y-3 rounded-xl bg-(--bg2) p-4">
                <p class="font-black">Fiche de la personne</p>
                <p class="text-(--text2)">Comptes et durées par type : aucun contenu, aucune date d’activité. L’ouverture exige un motif, prévient la personne et dure 48 h.</p>
                <template v-if="request.subjectFileOpenUntil">
                    <p>Ouverte jusqu’au {{ formatDateTime(request.subjectFileOpenUntil) }}.</p>
                    <button type="button" class="second" :disabled="viewing" @click="viewFile">{{ viewing ? 'Chargement…' : 'Consulter la fiche' }}</button>
                    <p class="text-(--text2)">Chaque consultation est journalisée.</p>
                </template>
                <button v-else type="button" class="second" @click="reason = ''; notice = null; dialog = 'open-file'">Ouvrir la fiche…</button>
                <div v-if="file" class="overflow-x-auto">
                    <table class="w-full min-w-[24rem]">
                        <caption class="sr-only">Fiche de la personne</caption>
                        <thead><tr><th scope="col" :class="UI.th">Type</th><th scope="col" :class="UI.th + ' text-right'">Éléments</th><th scope="col" :class="UI.th">Protection</th></tr></thead>
                        <tbody class="divide-y divide-(--text)/10">
                            <tr v-for="t in fileTypes" :key="t.dataTypeId">
                                <td :class="UI.td">{{ t.label }}</td>
                                <td :class="UI.td + ' text-right tabular-nums'">{{ formatCount(t.count) }}</td>
                                <td :class="UI.td">{{ t.protection.map((p) => PROTECTION_LABEL[p] ?? p).join(', ') }}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <div v-if="workable && (request.type === 'ACCESS' || request.type === 'PORTABILITY')" class="space-y-2">
                <button type="button" class="primary" @click="notice = null; dialog = 'export'">Préparer l’export…</button>
                <p class="text-(--text2)">Livré à la personne dans son app, jamais à l’administrateur.</p>
            </div>

            <div v-if="workable && request.type === 'ERASURE'" class="space-y-3 rounded-xl border border-red-500/20 bg-red-500/5 p-4">
                <p class="font-black text-red-500">Effacer le compte</p>
                <p class="text-(--text2)">Bloqué si la personne est propriétaire d’une organisation. Irréversible : motif, phrase à recopier, puis confirmation de cet appareil.</p>
                <div>
                    <label :for="`${uid}-er`" :class="UI.label">Motif (journalisé)</label>
                    <textarea :id="`${uid}-er`" v-model="eraseReason" :class="UI.input" rows="2" maxlength="500"></textarea>
                </div>
                <button type="button" class="danger" :disabled="eraseReason.trim().length < 3 || busy" @click="notice = null; dialog = 'erase'">Effacer le compte…</button>
            </div>

            <div>
                <p class="font-black">Historique</p>
                <ul class="mt-2 space-y-1 text-(--text2)">
                    <li>{{ formatDate(request.receivedAt) }} · reçue</li>
                    <li v-for="row in historyRows" :key="row.id">{{ formatDate(row.at) }} · {{ ACTION_LABEL[row.action] ?? row.action }}{{ row.reason ? ` (motif : ${row.reason})` : '' }}</li>
                    <li v-if="request.closedAt">{{ formatDate(request.closedAt) }} · {{ (REQUEST_STATUS_LABEL[request.status] ?? '').toLowerCase() }}</li>
                </ul>
                <div v-if="history.error.value" class="mt-2"><ErrorLine :message="history.error.value" /></div>
                <p v-if="history.data.value && history.data.value.length === 0" class="mt-2 text-(--text2)">Aucune action enregistrée parmi les 100 dernières.</p>
            </div>
        </div>

        <FormPopup :open="dialog === 'status'" :title="`Changer le statut de ${request.number}`" confirm-label="Enregistrer" :busy="busy" :confirm-disabled="statusInvalid" @confirm="run('status')" @cancel="close">
            <div>
                <label :for="`${uid}-st`" :class="UI.label">Nouveau statut</label>
                <select :id="`${uid}-st`" v-model="nextStatus" :class="UI.input">
                    <option value="">Choisir…</option>
                    <option v-for="value in allowed" :key="value" :value="value" :disabled="value === 'IN_PROGRESS' && request.hasAccount && (request.status === 'RECEIVED' || request.status === 'IDENTITY_PENDING')">{{ REQUEST_STATUS_LABEL[value] }}</option>
                </select>
            </div>
            <div v-if="needsCode">
                <label :for="`${uid}-co`" :class="UI.label">{{ nextStatus === 'REFUSED' ? 'Raison du refus' : 'Raison du blocage (facultatif)' }}</label>
                <select :id="`${uid}-co`" v-model="code" :class="UI.input">
                    <option value="">{{ nextStatus === 'REFUSED' ? 'Choisir…' : 'Aucune' }}</option>
                    <option v-for="value in STATUS_CODES" :key="value" :value="value">{{ STATUS_CODE_LABEL[value] }}</option>
                </select>
            </div>
            <p class="text-xs text-(--text2)">Une demande close (faite ou refusée) informe la personne.</p>
        </FormPopup>

        <FormPopup :open="dialog === 'extend'" title="Prolonger le délai de 2 mois ?" description="Le délai est prolongé de 2 mois, une seule fois. La personne est informée." confirm-label="Prolonger" :busy="busy" @confirm="run('extend')" @cancel="close">
            <div>
                <label :for="`${uid}-ex`" :class="UI.label">Motif de la prolongation</label>
                <select :id="`${uid}-ex`" v-model="extension" :class="UI.input"><option v-for="value in EXTENSION_REASONS" :key="value" :value="value">{{ EXTENSION_LABEL[value] }}</option></select>
            </div>
        </FormPopup>

        <FormPopup :open="dialog === 'open-file'" title="Ouvrir la fiche de la personne" description="La personne reçoit une notification et un e-mail avec ce motif. La fiche reste ouverte 48 h. Votre appareil vous demandera de confirmer." confirm-label="Ouvrir la fiche" :busy="busy" :confirm-disabled="reason.trim().length < 10" @confirm="run('open-file')" @cancel="close">
            <div>
                <label :for="`${uid}-re`" :class="UI.label">Motif (10 caractères au moins, vu par la personne)</label>
                <textarea :id="`${uid}-re`" v-model="reason" :class="UI.input" rows="3" maxlength="500"></textarea>
            </div>
        </FormPopup>

        <ConfirmDelete :show="dialog === 'export'" itemName="export" title="Préparer l’export ?" message="L’export est préparé puis livré à la personne dans son app. Vous ne le voyez ni ne le recevez. Votre appareil vous demandera de confirmer." buttonText="Préparer l’export" :loading="busy" @confirm="run('export')" @cancel="close" />

        <ConfirmDelete :show="dialog === 'erase'" :itemName="erasePhrase" checkbox checktext :loading="busy" :title="`Effacer le compte (${request.number}) ?`" buttonText="Effacer définitivement"
            message="Le compte et ses données sont supprimés. Cette action est irréversible. Votre appareil vous demandera ensuite de confirmer." @confirm="run('erase')" @cancel="close" />
    </PrivacyPanel>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import {
    ACTION_LABEL, CHANNEL_LABEL, EXTENSION_REASONS, PROTECTION_LABEL, REQUEST_STATUS_LABEL, REQUEST_TYPE_LABEL, STATUS_CODES, STATUS_CODE_LABEL, TRANSITIONS,
    eraseConfirmPhrase, errorMessage, formatCount, formatDate, formatDateTime, guardedCall, isOpenRequest, pathSegment, useResource,
    type AdminLogRow, type Page, type RequestStatus, type RequestView, type SubjectFile,
} from '@/services/adminPrivacy';
import DueCell from './DueCell.vue';
import ErrorLine from './ErrorLine.vue';
import FormPopup from './FormPopup.vue';
import PrivacyPanel from './PrivacyPanel.vue';
import StatusBadge from './RequestStatus.vue';
import { UI, usePrivacy } from './usePrivacy';

const WORKABLE: readonly RequestStatus[] = ['IN_PROGRESS', 'BLOCKED'];
const EXTENSION_LABEL: Readonly<Record<string, string>> = { complexity: 'complexité de la demande', volume: 'nombre de demandes' };
type Dialog = 'status' | 'extend' | 'open-file' | 'export' | 'erase' | null;

const props = defineProps<{ initial: RequestView }>();
const emit = defineEmits<{ changed: [] }>();
const { call, confirm: confirmDevice } = usePrivacy();

const uid = `reqd-${props.initial.id.slice(-6)}`;
const request = ref<RequestView>(props.initial);
const dialog = ref<Dialog>(null);
const busy = ref(false);
const viewing = ref(false);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const reason = ref('');
const eraseReason = ref('');
const nextStatus = ref<RequestStatus | ''>('');
const code = ref('');
const extension = ref<string>(EXTENSION_REASONS[0]);
const file = ref<SubjectFile | null>(null);

const base = (): string => `/requests/${pathSegment(request.value.id)}`;
const open = computed(() => isOpenRequest(request.value));
const workable = computed(() => WORKABLE.includes(request.value.status) && request.value.hasAccount);
const allowed = computed(() => TRANSITIONS[request.value.status]);
const needsCode = computed(() => nextStatus.value === 'REFUSED' || nextStatus.value === 'BLOCKED');
const statusInvalid = computed(() => nextStatus.value === '' || (nextStatus.value === 'REFUSED' && code.value === ''));
const erasePhrase = computed(() => eraseConfirmPhrase(request.value));
const fileTypes = computed(() => (file.value?.types ?? []).filter((t) => t.count === null || t.count > 0));

const history = useResource(async () => (await call<Page<AdminLogRow>>('/audit-log', { query: { limit: 100 } })).items.filter((row) => row.subjectRef === request.value.number));
const historyRows = computed(() => (history.data.value ?? []).slice().reverse());

const refreshRequest = async () => { request.value = await call<RequestView>(base()); };
onMounted(() => { void history.load(); void refreshRequest().catch((e: unknown) => { error.value = errorMessage(e); }); });
// Quitter la fiche efface ce qui a été lu sur la personne.
onBeforeUnmount(() => { file.value = null; reason.value = ''; eraseReason.value = ''; });

const close = () => { dialog.value = null; reason.value = ''; };
const openStatus = () => { nextStatus.value = ''; code.value = ''; notice.value = null; dialog.value = 'status'; };

const run = async (kind: Exclude<Dialog, null>) => {
    busy.value = true;
    error.value = null;
    try {
        let message: string;
        if (kind === 'status') {
            await call<RequestView>(base(), { method: 'PATCH', body: { status: nextStatus.value, ...(code.value ? { statusCode: code.value } : {}) } });
            message = 'Statut mis à jour.';
        } else if (kind === 'extend') {
            await call<RequestView>(base(), { method: 'PATCH', body: { extend: { reason: extension.value } } });
            message = 'Délai prolongé de 2 mois. La personne en est informée.';
        } else if (kind === 'open-file') {
            // Ouvre des données personnelles et prévient la personne : confirmation de l'appareil comme les actions destructrices.
            await guardedCall<{ until: string }>(confirmDevice, 'Confirmez l’ouverture de la fiche de la personne.', `${base()}/subject-access`, { method: 'POST', body: { reason: reason.value.trim() } });
            file.value = null;
            message = 'Fiche ouverte pour 48 h. La personne a été prévenue.';
        } else if (kind === 'export') {
            await guardedCall<unknown>(confirmDevice, 'Confirmez la préparation de l’export.', `${base()}/export`, { method: 'POST' });
            message = 'Export en préparation. Il sera livré à la personne dans son app.';
        } else {
            // Effacement : phrase tapée (ConfirmDelete), puis confirmation de l'appareil juste avant l'envoi.
            dialog.value = null;
            const outcome = await guardedCall<{ status: 'erased' | 'incomplete' }>(confirmDevice, `Confirmez l’effacement du compte (${request.value.number}).`, `${base()}/erase`,
                { method: 'POST', body: { reason: eraseReason.value.trim(), confirmPhrase: erasePhrase.value } });
            file.value = null;
            eraseReason.value = '';
            message = outcome.status === 'erased' ? 'Compte effacé. La demande est close.' : 'Effacement incomplet : il sera terminé par le rejeu automatique. La demande reste ouverte.';
        }
        notice.value = message;
        close();
        await Promise.all([refreshRequest(), history.load()]);
        emit('changed');
    } catch (e) {
        dialog.value = kind === 'erase' ? null : dialog.value;
        error.value = errorMessage(e);
    } finally {
        busy.value = false;
    }
};

const viewFile = async () => {
    viewing.value = true;
    try {
        file.value = await call<SubjectFile>(`${base()}/subject`);
        error.value = null;
    } catch (e) {
        file.value = null;
        notice.value = null;
        error.value = errorMessage(e);
    } finally {
        viewing.value = false;
    }
};
</script>
