<template>
    <div class="space-y-6">

        <PrivacyPanel title="Passage à la v5 du chiffrement">
            <div class="px-5 pb-5 space-y-4">
                <ErrorLine :message="overviewError" />
                <template v-if="overview">
                    <p class="text-sm text-(--text2)">{{ scheduleText }}</p>
                    <dl class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-4">
                        <div v-for="v in VERSIONS" :key="v">
                            <dt class="text-xs text-(--text2)">{{ VERSION_LABEL[v] }}</dt>
                            <dd class="mt-0.5 text-xl font-bold tabular-nums text-(--text)">{{ overview.totals[v].toLocaleString('fr-FR') }}</dd>
                        </div>
                    </dl>
                    <p class="text-xs text-(--text2) tabular-nums">{{ overview.total.toLocaleString('fr-FR') }} comptes au total</p>
                </template>
                <SkeletonRows v-else-if="!overviewError" :rows="2" />
            </div>
        </PrivacyPanel>

        <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
            <PrivacyPanel class="self-start" title="Comptes">
                <template #action>
                    <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                        <input v-model="q" type="search" maxlength="64" :class="UI.input + ' sm:!w-64'" placeholder="Nom ou e-mail" aria-label="Rechercher un compte" />
                        <SelectMenu v-model="version" :options="versionOptions" align="right" aria-label="Filtrer par version" />
                    </div>
                </template>

                <div v-if="listError" class="px-5 pb-5 space-y-3">
                    <ErrorLine :message="listError" />
                    <button type="button" class="default text-xs" @click="load(true)">Réessayer</button>
                </div>
                <SkeletonRows v-else-if="loading && rows.length === 0" :rows="6" />
                <p v-else-if="rows.length === 0 && !next" class="px-5 py-8 text-center text-sm text-(--text2)">Aucun compte ne correspond.</p>

                <div v-if="rows.length" class="overflow-x-auto">
                    <table class="w-full">
                        <caption class="sr-only">Comptes et version de leur chiffrement</caption>
                        <thead>
                            <tr class="bg-(--bg2)/50">
                                <th scope="col" :class="UI.th">Compte</th>
                                <th scope="col" :class="UI.th">Version</th>
                                <th scope="col" :class="UI.th + ' hidden sm:table-cell'">Suivi</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-(--text)/5">
                            <tr v-for="u in rows" :key="u.id" :class="[UI.row, selected === u.id ? 'bg-(--primary)/10' : '']">
                                <td :class="UI.td">
                                    <button type="button" class="text-left font-bold hover:text-(--primary) transition-colors" :aria-pressed="selected === u.id" @click="select(u.id)">{{ $p(u.name) || 'Sans nom' }}</button>
                                    <p class="mt-0.5 text-xs text-(--text2) break-all">{{ u.email }}</p>
                                </td>
                                <td :class="UI.td + ' whitespace-nowrap'">{{ VERSION_LABEL[u.version] }}</td>
                                <td :class="UI.td + ' hidden sm:table-cell text-(--text2)'">{{ followUp(u) }}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <div v-if="next && !listError" class="px-5 py-3">
                    <p v-if="!rows.length && !loading" class="mb-3 text-sm text-(--text2)">Aucun résultat pour l'instant : tous les comptes n'ont pas encore été parcourus.</p>
                    <button type="button" class="default text-xs" :disabled="loading" @click="load(false)">{{ loading ? 'Chargement…' : rows.length ? 'Voir plus de comptes' : 'Continuer la recherche' }}</button>
                </div>
            </PrivacyPanel>

            <div class="xl:sticky xl:top-0 xl:self-start">
                <PrivacyPanel v-if="!selected"><p class="px-5 py-8 text-center text-sm text-(--text2)">Choisissez un compte pour voir son chiffrement.</p></PrivacyPanel>
                <PrivacyPanel v-else :title="detail ? ($p(detail.name) || 'Sans nom') : undefined">
                    <SkeletonRows v-if="!detail && !detailError" :rows="4" />
                    <div class="px-5 pb-5 space-y-5" :class="{ 'pt-5': !detail }">
                        <template v-if="detail">
                            <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 text-sm">
                                <template v-for="f in detailFacts" :key="f.label">
                                    <dt class="text-(--text2)">{{ f.label }}</dt>
                                    <dd class="text-(--text) break-words">{{ f.value }}</dd>
                                </template>
                            </dl>
                            <template v-if="needsMigration(detail.version) && !detail.banned">
                                <p v-if="!detail.open" class="text-xs text-(--text2) leading-relaxed">Rappeler et forcer seront possibles une fois la migration ouverte.</p>
                                <div class="flex flex-wrap gap-2">
                                    <button type="button" class="primary text-sm" :class="{ loader: busy === 'remind' }" :disabled="!detail.open || !!detail.nextReminderAt || !!busy" @click="act('remind')">Rappeler</button>
                                    <button v-if="!detail.forcedAt" type="button" class="second text-sm" :disabled="!detail.open || !!busy" @click="confirmForce = true">Forcer</button>
                                    <button v-else type="button" class="second text-sm" :class="{ loader: busy === 'force' }" :disabled="!!busy" @click="act('force', false)">Ne plus forcer</button>
                                </div>
                                <p v-if="detail.nextReminderAt" class="text-xs text-(--text2)">Prochain rappel possible le {{ formatDateTime(detail.nextReminderAt) }}.</p>
                            </template>
                        </template>
                        <ErrorLine :message="detailError" />
                    </div>
                </PrivacyPanel>
            </div>
        </div>

        <Popup :isOpen="confirmForce" @close="confirmForce = false">
            <template #title>Forcer la migration ?</template>
            <p class="text-sm text-(--text) leading-relaxed">
                Au prochain déverrouillage, <span class="font-bold">{{ $p(detail?.name) || detail?.email }}</span> devra migrer pour continuer à utiliser Synco : l'écran n'aura plus de bouton « Plus tard ».
            </p>
            <p class="mt-3 text-sm text-(--text2) leading-relaxed">Ses autres appareils qui n'ont pas la dernière version de Synco seront à reconnecter.</p>
            <template #footer>
                <button class="default" @click="confirmForce = false">Annuler</button>
                <button class="primary" :class="{ loader: busy === 'force' }" :disabled="!!busy" @click="act('force', true)">Forcer</button>
            </template>
        </Popup>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import ErrorLine from './privacy/ErrorLine.vue';
import PrivacyPanel from './privacy/PrivacyPanel.vue';
import SkeletonRows from './privacy/SkeletonRows.vue';
import { UI } from './privacy/usePrivacy';
import { adminE2ee, needsMigration, VERSION_LABEL, type E2eeOverview, type E2eeUserDetail, type E2eeUserRow, type E2eeVersion } from '@/services/adminE2ee';
import { useToast } from '@/composables/useToast';

/** Suivi de la migration E2EE v5 (D12). Le serveur vérifie le rôle à chaque requête ; aucune clé ne passe ici. */

const VERSIONS: E2eeVersion[] = ['v5', 'v4', 'v3', 'v2', 'legacy', 'none'];
const versionOptions = [{ value: '' as E2eeVersion | '', label: 'Toutes les versions' }, ...VERSIONS.map(v => ({ value: v as E2eeVersion | '', label: VERSION_LABEL[v] }))];

const toast = useToast();
const messageOf = (e: unknown) => e instanceof Error ? e.message : 'Une erreur est survenue.';
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const formatDateTime = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

// --- totaux -----------------------------------------------------------------------

const overview = ref<E2eeOverview | null>(null);
const overviewError = ref('');
const loadOverview = async () => {
    try {
        overview.value = await adminE2ee.overview();
        overviewError.value = '';
    } catch (e) {
        overviewError.value = messageOf(e);
    }
};
const scheduleText = computed(() => {
    const o = overview.value;
    if (!o) return '';
    if (!o.open) return o.opensAt ? `La migration s'ouvrira le ${formatDate(o.opensAt)}.` : "La migration n'est pas ouverte sur ce serveur.";
    if (!o.deadline) return 'La migration est ouverte.';
    return o.deadlinePassed
        ? `Échéance passée le ${formatDate(o.deadline)} : les comptes non migrés ne reçoivent plus les nouvelles clés des salons et des espaces.`
        : `Migration ouverte. Échéance le ${formatDate(o.deadline)}.`;
});

// --- liste ------------------------------------------------------------------------

const q = ref('');
const version = ref<E2eeVersion | ''>('');
const rows = ref<E2eeUserRow[]>([]);
const next = ref<string | null>(null);
const loading = ref(false);
const listError = ref('');
/** Seule la dernière recherche lancée remplit la liste. */
let turn = 0;

async function load(reset: boolean) {
    const mine = ++turn;
    if (reset) { rows.value = []; next.value = null; }
    loading.value = true;
    listError.value = '';
    try {
        const page = await adminE2ee.users({ q: q.value.trim(), version: version.value, cursor: next.value ?? undefined });
        if (mine !== turn) return;
        rows.value = [...rows.value, ...page.users];
        next.value = page.next;
    } catch (e) {
        if (mine === turn) listError.value = messageOf(e);
    } finally {
        if (mine === turn) loading.value = false;
    }
}

let typing: ReturnType<typeof setTimeout> | undefined;
watch(q, () => { clearTimeout(typing); typing = setTimeout(() => load(true), 300); });
watch(version, () => load(true));
onBeforeUnmount(() => clearTimeout(typing));
onMounted(() => { void loadOverview(); void load(true); });

const followUp = (u: Pick<E2eeUserRow, 'version' | 'forced' | 'remindedAt'>) => {
    if (!needsMigration(u.version)) return '';
    if (u.forced) return 'Migration forcée';
    return u.remindedAt ? `Rappel le ${formatDate(u.remindedAt)}` : 'Aucun rappel';
};

// --- détail -----------------------------------------------------------------------

const selected = ref<string | null>(null);
const detail = ref<E2eeUserDetail | null>(null);
const detailError = ref('');
const busy = ref<'remind' | 'force' | null>(null);
const confirmForce = ref(false);

async function select(id: string) {
    selected.value = id;
    detail.value = null;
    detailError.value = '';
    try {
        const d = await adminE2ee.user(id);
        if (selected.value === id) detail.value = d;
    } catch (e) {
        if (selected.value === id) detailError.value = messageOf(e);
    }
}

const deadlineText = (d: E2eeUserDetail) => {
    if (d.version === 'v5') return 'Sans objet, compte migré';
    if (d.version === 'none') return 'Sans objet, chiffrement non configuré';
    if (!d.open || !d.deadline) return 'Migration non ouverte';
    return d.deadlinePassed ? `Dépassée depuis le ${formatDate(d.deadline)}` : `Le ${formatDate(d.deadline)}`;
};

const detailFacts = computed(() => {
    const d = detail.value;
    if (!d) return [];
    const facts = [
        { label: 'E-mail', value: d.email },
        { label: 'Version', value: VERSION_LABEL[d.version] },
        { label: 'Ouverture', value: d.opensAt ? formatDate(d.opensAt) : 'Non programmée' },
        { label: 'Échéance', value: deadlineText(d) },
    ];
    if (d.v5At) facts.push({ label: 'Migré', value: formatDate(d.v5At) });
    if (d.version === 'v4') facts.push({ label: 'Appareils prêts', value: `${d.preparedDevices} sur ${d.devices}` });
    else if (d.version === 'v5') facts.push({ label: 'Appareils', value: String(d.devices) });
    if (needsMigration(d.version)) {
        facts.push({ label: 'Dernier rappel', value: d.remindedAt ? formatDateTime(d.remindedAt) : 'Aucun' });
        facts.push({ label: 'Migration forcée', value: d.forcedAt ? `Depuis le ${formatDate(d.forcedAt)}` : 'Non' });
    }
    if (d.banned) facts.push({ label: 'Compte', value: 'Banni' });
    return facts;
});

async function act(kind: 'remind' | 'force', forced = true) {
    const id = selected.value;
    if (!id || busy.value) return;
    busy.value = kind;
    detailError.value = '';
    try {
        const d = kind === 'remind' ? await adminE2ee.remind(id) : await adminE2ee.force(id, forced);
        if (selected.value === id) detail.value = d;
        const row = rows.value.find(r => r.id === id);
        if (row) Object.assign(row, { version: d.version, remindedAt: d.remindedAt, forced: !!d.forcedAt });
        toast.show(kind === 'remind' ? 'Rappel envoyé.' : forced ? 'Migration forcée au prochain déverrouillage.' : 'La migration n\'est plus forcée.', 'success');
    } catch (e) {
        if (selected.value === id) detailError.value = messageOf(e);
    } finally {
        busy.value = null;
        confirmForce.value = false;
    }
}
</script>
