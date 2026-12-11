<template>
    <PrivacyPanel v-if="list.length > 0" icon="bi-exclamation-triangle-fill" :title="`À traiter (${list.length})`">
        <p v-if="reds > 0" class="px-5 -mt-1 pb-2 text-sm font-bold text-red-500">dont {{ reds }} urgente{{ reds > 1 ? 's' : '' }}</p>
        <ul class="divide-y divide-(--text)/5" aria-label="Alertes">
            <li v-for="(alert, index) in list" :key="`${alert.code}-${alert.jobId ?? alert.request ?? index}`" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 text-sm">
                <span class="flex min-w-0 items-start gap-2.5">
                    <i class="bi bi-exclamation-triangle mt-0.5 shrink-0" :class="alert.level === 'red' ? 'text-red-500' : 'text-amber-500'" aria-hidden="true"></i>
                    <span>
                        <span class="mr-2 font-black" :class="alert.level === 'red' ? 'text-red-500' : 'text-amber-500'">{{ alert.level === 'red' ? 'Urgent' : 'À surveiller' }}</span>
                        <template v-if="alert.code.startsWith('request_')">Demande {{ alert.request }} : {{ ALERT_LABEL[alert.code] }}{{ alert.dueAt ? ` (échéance ${formatDate(alert.dueAt)})` : '' }}</template>
                        <template v-else>Purge « {{ alert.jobId }} » : {{ ALERT_LABEL[alert.code] }}</template>
                    </span>
                </span>
                <router-link v-if="alert.code.startsWith('request_')" to="/root/privacy/requests" class="font-bold text-(--primary) underline">Voir</router-link>
                <a v-else href="#surveillance" class="font-bold text-(--primary) underline">Voir</a>
            </li>
        </ul>
    </PrivacyPanel>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ALERT_LABEL, formatDate, type Resource, type PrivacyAlert } from '@/services/adminPrivacy';
import PrivacyPanel from './PrivacyPanel.vue';

const props = defineProps<{ alerts: Resource<PrivacyAlert[]> }>();
const list = computed(() => props.alerts.data.value ?? []);
const reds = computed(() => list.value.filter((a) => a.level === 'red').length);
</script>
