<template>
    <span class="inline-flex flex-col items-start gap-0.5">
        <PrivacyBadge :tone="tone">{{ REQUEST_STATUS_LABEL[request.status] }}</PrivacyBadge>
        <span v-if="request.statusCode" class="text-xs text-(--text2)">{{ STATUS_CODE_LABEL[request.statusCode] ?? request.statusCode }}</span>
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { REQUEST_STATUS_LABEL, STATUS_CODE_LABEL, type RequestView } from '@/services/adminPrivacy';
import PrivacyBadge from './PrivacyBadge.vue';

const props = defineProps<{ request: RequestView }>();
const tone = computed(() => {
    const s = props.request.status;
    return s === 'DONE' ? 'ok' : s === 'REFUSED' ? 'neutral' : s === 'BLOCKED' ? 'bad' : s === 'IN_PROGRESS' ? 'info' : 'warn';
});
</script>
