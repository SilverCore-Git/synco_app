<template>
    <PrivacyPanel title="Durée de conservation" icon="bi-hourglass-split">
        <div class="space-y-5 px-5 pb-5 text-sm">
            <p v-if="overrides.loading.value && !view" class="text-(--text2)">Chargement…</p>
            <ErrorLine :message="overrides.error.value" />
            <template v-if="view">
                <p>
                    Durée appliquée par défaut : <span class="font-black">{{ formatDays(view.effectiveDays) }}</span>
                    <template v-if="view.catalogDays !== null"> (catalogue : {{ formatDays(view.catalogDays) }})</template>
                    <template v-if="bounds">. Réglable {{ bounds }}.</template>
                </p>

                <form class="space-y-3" @submit.prevent="start('set', null, null, globalDays, globalReason)">
                    <p class="font-bold">Durée globale</p>
                    <div class="flex items-start gap-3">
                        <div>
                            <label :for="`${uid}-gd`" :class="UI.label">Jours</label>
                            <input :id="`${uid}-gd`" v-model="globalDays" :class="UI.input + ' !w-28'" inputmode="numeric" :placeholder="String(view.effectiveDays ?? '')" />
                        </div>
                        <div class="flex-1">
                            <label :for="`${uid}-gr`" :class="UI.label">Motif</label>
                            <input :id="`${uid}-gr`" v-model="globalReason" :class="UI.input" maxlength="500" />
                        </div>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <button type="submit" class="primary" :disabled="busy || globalDays.trim() === '' || globalReason.trim().length < 3">Enregistrer…</button>
                        <button v-if="view.global" type="button" class="default" :disabled="globalReason.trim().length < 3" @click="askReset(null, null, globalReason, view.global?.days ?? null)">Rétablir la durée du catalogue…</button>
                    </div>
                    <p v-if="view.global" class="text-(--text2)">Réglée le {{ formatDate(view.global.setAt) }} : « {{ view.global.reason }} ». Pour la rétablir, renseignez d’abord un motif.</p>
                </form>

                <div class="space-y-3">
                    <p class="font-bold">Durée propre à une organisation</p>
                    <OrgPicker v-model="org" empty-label="Choisir une organisation" :clearable="false" label="Organisation à régler" @update:modelValue="onOrgChange" />
                    <form v-if="org" class="space-y-3" @submit.prevent="start('set', org.id, orgTarget, orgDays, orgReason)">
                        <p class="text-(--text2)">« {{ orgTarget }} » : <template v-if="orgView.loading.value">…</template><template v-else-if="orgView.data.value">{{ formatDays(orgView.data.value.effectiveDays) }}{{ orgView.data.value.override ? ' (réglage propre)' : ' (durée globale)' }}</template><template v-else>—</template></p>
                        <div class="flex items-start gap-3">
                            <div>
                                <label :for="`${uid}-od`" :class="UI.label">Jours</label>
                                <input :id="`${uid}-od`" v-model="orgDays" :class="UI.input + ' !w-28'" inputmode="numeric" />
                            </div>
                            <div class="flex-1">
                                <label :for="`${uid}-or`" :class="UI.label">Motif</label>
                                <input :id="`${uid}-or`" v-model="orgReason" :class="UI.input" maxlength="500" />
                            </div>
                        </div>
                        <div class="flex flex-wrap gap-2">
                            <button type="submit" class="primary" :disabled="busy || orgDays.trim() === '' || orgReason.trim().length < 3">Enregistrer pour cette organisation…</button>
                            <button v-if="orgView.data.value?.override" type="button" class="default" :disabled="orgReason.trim().length < 3" @click="askReset(org.id, orgTarget, orgReason, orgView.data.value?.override?.days ?? null)">Retirer le réglage…</button>
                        </div>
                    </form>
                </div>

                <div>
                    <p class="font-bold">Organisations avec une durée propre</p>
                    <p v-if="orgRows.length === 0 && !overrides.loading.value" class="mt-2 text-(--text2)">Aucune organisation n’a de durée propre.</p>
                    <ul class="mt-2 divide-y divide-(--text)/5">
                        <li v-for="row in orgRows" :key="row.orgId" class="flex items-center justify-between gap-3 py-2">
                            <span class="min-w-0 truncate" :title="row.orgId">{{ orgNames.get(row.orgId) ?? `Organisation …${row.orgId.slice(-6)}` }}</span>
                            <span class="flex shrink-0 items-center gap-3">
                                <span class="tabular-nums font-bold">{{ formatDays(row.days) }}</span>
                                <button type="button" class="default text-xs" :disabled="orgReason.trim().length < 3" :title="orgReason.trim().length < 3 ? 'Renseignez d’abord un motif ci-dessus' : ''" @click="askReset(row.orgId, orgNames.get(row.orgId) ?? null, orgReason, row.days)">Retirer</button>
                            </span>
                        </li>
                    </ul>
                    <button v-if="overrides.hasNext()" type="button" class="default mt-2 text-xs" :disabled="overrides.more.value" @click="overrides.next()">Voir plus</button>
                </div>
            </template>
            <p v-if="saved" role="status" :class="UI.ok">{{ saved }}</p>
            <ErrorLine :message="error" />
            <p class="text-(--text2)">Actuellement {{ formatCount(item.rows) }} éléments conservés dans ce type.</p>
        </div>

        <ConfirmDelete :show="pending !== null" :itemName="phrase" checkbox :checktext="pending?.step === 'confirm'" :loading="busy"
            :title="title" :message="message" :buttonText="pending?.step === 'preview' ? 'Confirmer et appliquer' : 'Continuer'" @confirm="submit" @cancel="pending = null" />
    </PrivacyPanel>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import {
    errorMessage, formatCount, formatDate, formatDays, guardedCall, pathSegment, retentionShortens, usePaged, useResource,
    type CatalogDataType, type OrgRetentionView, type OverviewItem, type ResetRetentionResult, type RetentionPreviewRequired, type RetentionView, type SetRetentionResult,
} from '@/services/adminPrivacy';
import ErrorLine from './ErrorLine.vue';
import OrgPicker, { type OrgChoice } from './OrgPicker.vue';
import PrivacyPanel from './PrivacyPanel.vue';
import { UI, usePrivacy } from './usePrivacy';

interface Pending {
    kind: 'set' | 'reset';
    orgId: string | null;
    orgName: string | null;
    days?: number;
    reason: string;
    step: 'confirm' | 'preview';
    /** Raccourcit : le serveur répond d'abord par un aperçu sans rien appliquer ; l'appareil confirme APRÈS (un seul PIN). */
    shortens: boolean;
    preview?: RetentionPreviewRequired;
}

/**
 * Durées de conservation, globale et par organisation. Chaque envoi passe par : motif, phrase tapée, confirmation de
 * l'appareil (R11, PC166). Raccourcir la durée effective passe en plus par un aperçu serveur (combien d'éléments
 * partiraient) et une seconde confirmation de l'appareil ; retirer un réglage d'org aussi quand il raccourcit (PC126).
 */
const props = defineProps<{ entry: CatalogDataType; item: OverviewItem; scopeOrg: OrgChoice | null }>();
const emit = defineEmits<{ changed: [] }>();
const { call, orgNames, confirm: confirmDevice } = usePrivacy();

const uid = `ret-${props.entry.id}`;
const base = (): string => `/retention/${pathSegment(props.entry.id)}`;
const globalDays = ref('');
const globalReason = ref('');
const org = ref<OrgChoice | null>(props.scopeOrg);
const orgDays = ref('');
const orgReason = ref('');
const pending = ref<Pending | null>(null);
const busy = ref(false);
const error = ref<string | null>(null);
const saved = ref<string | null>(null);

const overrides = usePaged<RetentionView>((cursor) => call<RetentionView>(base(), { query: { cursor } }));
const view = computed(() => overrides.pages.value[0] ?? null);
const orgRows = computed(() => overrides.pages.value.flatMap((page) => page.orgs));
const orgView = useResource(() => call<OrgRetentionView>(`${base()}/orgs/${pathSegment(org.value?.id ?? '')}`));

const loadOrg = () => { if (org.value) void orgView.load(); else orgView.data.value = null; };
const onOrgChange = () => { saved.value = null; loadOrg(); };
onMounted(() => { void overrides.reload(); loadOrg(); });

const bounds = computed(() => {
    const min = view.value?.minDays ?? props.entry.retention.minDays ?? null;
    const max = view.value?.maxDays ?? props.entry.retention.maxDays ?? null;
    return min !== null || max !== null ? `entre ${min ?? 1} et ${max ?? '∞'} jours` : null;
});
const orgTarget = computed(() => (org.value ? (orgNames.get(org.value.id) ?? org.value.name) : null));
const phrase = computed(() => `${pending.value?.kind === 'reset' ? 'RETABLIR' : 'MODIFIER'} ${props.entry.id}`);

const title = computed(() => {
    const p = pending.value;
    if (!p) return '';
    if (p.step === 'preview') return 'Cette durée raccourcit la conservation';
    if (p.kind === 'set') return 'Modifier la durée de conservation ?';
    return p.orgId === null ? 'Rétablir la durée du catalogue ?' : `Retirer le réglage de ${p.orgName ?? 'cette organisation'} ?`;
});
const message = computed(() => {
    const p = pending.value;
    if (!p) return '';
    if (p.step === 'preview' && p.preview) {
        const n = p.preview.count;
        return `Passer de ${formatDays(p.preview.currentDays)} à ${formatDays(p.preview.newDays)}${p.orgName ? ` pour « ${p.orgName} »` : ''} fera supprimer ${formatCount(n)} élément${n > 1 ? 's' : ''} supplémentaire${n > 1 ? 's' : ''} à la prochaine passe. Cette suppression est définitive. Votre appareil vous demandera de confirmer.`;
    }
    if (p.kind === 'set') return `Durée de « ${props.entry.label} »${p.orgName ? ` pour « ${p.orgName} »` : ' (globale)'} : ${formatDays(p.days)}. Motif : « ${p.reason} ». Si la durée raccourcit, un aperçu des suppressions vous sera montré avant toute application. Votre appareil vous demandera de confirmer.`;
    return `${p.orgId === null ? 'La durée globale revient à celle du catalogue.' : 'L’organisation reprend la durée globale. Si celle-ci est plus courte, un aperçu vous sera montré avant toute suppression.'} Motif : « ${p.reason} ».`;
});

const parseDays = (text: string): number | null => (/^\d+$/.test(text.trim()) && Number(text) >= 1 ? Number(text) : null);

const start = (kind: 'set', orgId: string | null, orgName: string | null, daysText: string, reason: string) => {
    const days = parseDays(daysText);
    if (days === null) { error.value = 'La durée doit être un nombre entier de jours, au moins 1.'; return; }
    error.value = null;
    saved.value = null;
    const current = orgId === null ? view.value?.effectiveDays ?? null : orgView.data.value?.effectiveDays ?? null;
    pending.value = { kind, orgId, orgName, days, reason: reason.trim(), step: 'confirm', shortens: retentionShortens({ kind, orgId, newDays: days, currentEffectiveDays: current }) };
};
const askReset = (orgId: string | null, orgName: string | null, reason: string, overrideDays: number | null) => {
    error.value = null;
    saved.value = null;
    const shortens = retentionShortens({
        kind: 'reset', orgId, currentEffectiveDays: null, overrideDays,
        globalEffectiveDays: view.value?.effectiveDays ?? null, catalogDays: view.value?.catalogDays ?? null,
    });
    pending.value = { kind: 'reset', orgId, orgName, reason: reason.trim(), step: 'confirm', shortens };
};

const submit = async () => {
    const p = pending.value;
    if (!p) return;
    const path = p.orgId ? `${base()}/orgs/${pathSegment(p.orgId)}` : base();
    const body: Record<string, unknown> = { reason: p.reason, ...(p.preview ? { previewToken: p.preview.previewToken } : {}) };
    if (p.kind === 'set') body.days = p.days;
    busy.value = true;
    pending.value = null;
    try {
        const request = { method: p.kind === 'set' ? 'PUT' : 'DELETE', body } as const;
        // Un seul PIN : si la durée raccourcit, le premier envoi n'applique rien (aperçu du serveur) et part sans
        // confirmation ; l'appareil confirme au second envoi, avec le jeton d'aperçu. Sinon il confirme avant l'unique envoi.
        const result = p.shortens && p.step === 'confirm'
            ? await call<SetRetentionResult | ResetRetentionResult>(path, request)
            : await guardedCall<SetRetentionResult | ResetRetentionResult>(confirmDevice, `Confirmez la modification de la durée de « ${props.entry.label} ».`, path, request);
        if (result.status === 'preview_required') {
            pending.value = { ...p, step: 'preview', preview: result };
            return;
        }
        error.value = null;
        saved.value = p.kind === 'set' ? 'Durée enregistrée.' : 'Réglage retiré.';
        if (p.orgId === null) { globalDays.value = ''; globalReason.value = ''; } else { orgDays.value = ''; orgReason.value = ''; }
        await Promise.all([overrides.reload(), org.value ? orgView.load() : Promise.resolve()]);
        emit('changed');
    } catch (e) {
        error.value = errorMessage(e);
    } finally {
        busy.value = false;
    }
};
</script>
