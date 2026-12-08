<template>
    <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_28rem]">
        <PrivacyPanel class="self-start" icon="bi-inbox" title="Demandes des personnes">
            <template #action>
                <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <input v-model="number" :class="UI.input + ' sm:!w-44'" placeholder="N° de demande" aria-label="Filtrer par numéro de demande" />
                    <select v-model="status" :class="UI.input + ' sm:!w-auto'" aria-label="Filtrer par statut" @change="onStatus">
                        <option value="">Tous les statuts</option>
                        <option v-for="(label, id) in REQUEST_STATUS_LABEL" :key="id" :value="id">{{ label }}</option>
                    </select>
                    <button type="button" class="primary" @click="creating = true"><i class="bi bi-plus-lg mr-1" aria-hidden="true"></i>Nouvelle</button>
                </div>
            </template>
            <SkeletonRows v-if="list.loading.value && all.length === 0" :rows="6" />
            <div v-if="list.error.value" class="px-5 pb-5"><ErrorLine :message="list.error.value" /></div>
            <p v-if="!list.loading.value && !list.error.value && rows.length === 0" class="px-5 py-8 text-center text-sm text-(--text2)">{{ all.length === 0 ? 'Aucune demande.' : 'Aucune demande chargée ne correspond à ce numéro.' }}</p>
            <div v-if="rows.length > 0" class="overflow-x-auto">
                <table class="w-full">
                    <caption class="sr-only">Demandes RGPD</caption>
                    <thead>
                        <tr class="bg-(--bg2)/50">
                            <th scope="col" :class="UI.th">Demande</th>
                            <th scope="col" :class="UI.th + ' hidden md:table-cell'">Reçue</th>
                            <th scope="col" :class="UI.th">Échéance</th>
                            <th scope="col" :class="UI.th + ' hidden sm:table-cell'">Statut</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-(--text)/5">
                        <tr v-for="request in rows" :key="request.id" class="align-top" :class="[UI.row, selected === request.id ? 'bg-(--primary)/10' : '']">
                            <td :class="UI.td">
                                <button type="button" class="font-bold hover:text-(--primary)" :aria-pressed="selected === request.id" @click="selected = request.id">{{ request.number }}</button>
                                <p class="mt-0.5 text-xs text-(--text2)">{{ REQUEST_TYPE_LABEL[request.type] }}</p>
                                <div class="mt-1.5 sm:hidden"><RequestStatus :request="request" /></div>
                            </td>
                            <td :class="UI.td + ' hidden md:table-cell whitespace-nowrap'">{{ formatDate(request.receivedAt) }}<p class="text-xs text-(--text2)">{{ CHANNEL_LABEL[request.channel] }}</p></td>
                            <td :class="UI.td"><DueCell :request="request" /></td>
                            <td :class="UI.td + ' hidden sm:table-cell'"><RequestStatus :request="request" /></td>
                        </tr>
                    </tbody>
                </table>
            </div>
            <div v-if="list.hasNext()" class="px-5 py-3"><button type="button" class="default text-xs" :disabled="list.more.value" @click="list.next()">{{ list.more.value ? 'Chargement…' : 'Voir plus de demandes' }}</button></div>
        </PrivacyPanel>

        <div class="xl:sticky xl:top-0 xl:self-start">
            <RequestDetail v-if="current" :key="current.id" :initial="current" @changed="list.reload()" />
            <PrivacyPanel v-else><p class="px-5 py-8 text-center text-sm text-(--text2)">Choisissez une demande pour la traiter.</p></PrivacyPanel>
        </div>

        <NewRequestPopup :open="creating" @close="creating = false" @created="onCreated" />
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { CHANNEL_LABEL, REQUEST_STATUS_LABEL, REQUEST_TYPE_LABEL, formatDate, usePaged, type Page, type RequestView } from '@/services/adminPrivacy';
import DueCell from './DueCell.vue';
import ErrorLine from './ErrorLine.vue';
import NewRequestPopup from './NewRequestPopup.vue';
import PrivacyPanel from './PrivacyPanel.vue';
import RequestDetail from './RequestDetail.vue';
import RequestStatus from './RequestStatus.vue';
import SkeletonRows from './SkeletonRows.vue';
import { UI, usePrivacy } from './usePrivacy';

const { call } = usePrivacy();
const status = ref('');
const number = ref('');
const selected = ref<string | null>(null);
const creating = ref(false);

const list = usePaged<Page<RequestView>>((cursor) => call<Page<RequestView>>('/requests', { query: { status: status.value, cursor } }));
onMounted(() => { void list.reload(); });
const all = computed(() => list.pages.value.flatMap((page) => page.items));
const rows = computed(() => {
    const needle = number.value.trim().toLowerCase().replace(/^r-?/, '');
    return needle ? all.value.filter((r) => r.number.toLowerCase().replace('r-', '').startsWith(needle)) : all.value;
});
const current = computed(() => (selected.value ? all.value.find((r) => r.id === selected.value) ?? null : null));
const onStatus = () => { selected.value = null; void list.reload(); };
const onCreated = (request: RequestView) => { creating.value = false; selected.value = request.id; void list.reload(); };
</script>
