<template>
    <PrivacyPanel icon="bi-journal-text" title="Journal des actions">
        <template #action>
            <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <select v-model="action" :class="UI.input + ' sm:!w-auto'" aria-label="Filtrer par action">
                    <option value="">Toutes les actions</option>
                    <option v-for="id in actions" :key="id" :value="id">{{ ACTION_LABEL[id] ?? id }}</option>
                </select>
                <select v-model="typeId" :class="UI.input + ' sm:!w-auto'" aria-label="Filtrer par type de donnée">
                    <option value="">Tous les types</option>
                    <option v-for="id in types" :key="id" :value="id">{{ labelOf(id) }}</option>
                </select>
                <select v-if="access.superAdmin" v-model="actor" :class="UI.input + ' sm:!w-auto'" aria-label="Filtrer par administrateur">
                    <option value="">Tous les administrateurs</option>
                    <option v-for="id in actors" :key="id" :value="id">Admin …{{ id.slice(-6) }}</option>
                </select>
            </div>
        </template>
        <p class="px-5 pb-3 text-sm text-(--text2)">Les filtres portent sur les pages chargées. Le journal ne se modifie pas : seule sa durée de conservation l’efface.</p>
        <SkeletonRows v-if="log.loading.value && loaded.length === 0" :rows="6" />
        <div v-if="log.error.value" class="px-5 pb-5"><ErrorLine :message="log.error.value" /></div>
        <p v-if="!log.loading.value && !log.error.value && rows.length === 0" class="px-5 py-8 text-center text-sm text-(--text2)">{{ loaded.length === 0 ? 'Le journal est vide.' : 'Aucune entrée chargée ne correspond à ces filtres.' }}</p>
        <div v-if="rows.length > 0" class="overflow-x-auto">
            <table class="w-full">
                <caption class="sr-only">Actions d’administration sur les données personnelles</caption>
                <thead>
                    <tr class="bg-(--bg2)/50">
                        <th scope="col" :class="UI.th">Date</th>
                        <th scope="col" :class="UI.th">Action</th>
                        <th v-if="access.superAdmin" scope="col" :class="UI.th + ' hidden lg:table-cell'">Administrateur</th>
                        <th scope="col" :class="UI.th + ' hidden md:table-cell'">Cible</th>
                        <th scope="col" :class="UI.th + ' hidden lg:table-cell text-right'">Éléments</th>
                        <th scope="col" :class="UI.th + ' hidden sm:table-cell'">Motif</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-(--text)/5">
                    <tr v-for="row in rows" :key="row.id" class="align-top" :class="UI.row">
                        <td :class="UI.td + ' whitespace-nowrap'">{{ formatDateTime(row.at) }}</td>
                        <td :class="UI.td">
                            <span class="font-bold">{{ ACTION_LABEL[row.action] ?? row.action }}</span>
                            <p v-if="targetOf(row) || row.reason" class="mt-0.5 text-xs text-(--text2) md:hidden">{{ [targetOf(row), row.reason].filter(Boolean).join(' — ') }}</p>
                        </td>
                        <td v-if="access.superAdmin" :class="UI.td + ' hidden lg:table-cell'" :title="row.actorId">…{{ row.actorId.slice(-6) }}</td>
                        <td :class="UI.td + ' hidden md:table-cell'">{{ targetOf(row) || '—' }}</td>
                        <td :class="UI.td + ' hidden lg:table-cell text-right tabular-nums'">{{ row.count === null ? '—' : formatCount(row.count) }}</td>
                        <td :class="UI.td + ' hidden sm:table-cell max-w-xs break-words'">{{ row.reason ?? '—' }}</td>
                    </tr>
                </tbody>
            </table>
        </div>
        <div v-if="log.hasNext()" class="px-5 py-3"><button type="button" class="default text-xs" :disabled="log.more.value" @click="log.next()">{{ log.more.value ? 'Chargement…' : 'Voir plus d’entrées' }}</button></div>
    </PrivacyPanel>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ACTION_LABEL, formatCount, formatDateTime, usePaged, type AdminLogRow, type Page } from '@/services/adminPrivacy';
import ErrorLine from './ErrorLine.vue';
import PrivacyPanel from './PrivacyPanel.vue';
import SkeletonRows from './SkeletonRows.vue';
import { UI, usePrivacy } from './usePrivacy';

/**
 * Journal des actions : lecture seule, aucune route d'écriture ni de suppression. L'API ne filtre pas : les filtres
 * s'appliquent aux pages déjà chargées. Filtre et colonne « administrateur » réservés au super-admin (PC67).
 */
const { call, access, orgNames, catalog } = usePrivacy();
const action = ref('');
const typeId = ref('');
const actor = ref('');

const log = usePaged<Page<AdminLogRow>>((cursor) => call<Page<AdminLogRow>>('/audit-log', { query: { cursor, limit: 50 } }));
onMounted(() => { void log.reload(); });

const loaded = computed(() => log.pages.value.flatMap((page) => page.items));
const actors = computed(() => Array.from(new Set(loaded.value.map((r) => r.actorId))));
const types = computed(() => Array.from(new Set(loaded.value.map((r) => r.dataTypeId).filter((id): id is string => id !== null))));
const actions = computed(() => Array.from(new Set(loaded.value.map((r) => r.action))));
const rows = computed(() => loaded.value.filter((r) => (!action.value || r.action === action.value) && (!typeId.value || r.dataTypeId === typeId.value) && (!actor.value || r.actorId === actor.value)));

const labelOf = (id: string): string => catalog.data.value?.dataTypes.find((t) => t.id === id)?.label ?? id;
const targetOf = (row: AdminLogRow): string =>
    [row.subjectRef, row.dataTypeId ? labelOf(row.dataTypeId) : null, row.orgId ? orgNames.get(row.orgId) ?? `org …${row.orgId.slice(-6)}` : null].filter(Boolean).join(' · ');
</script>
