<template>
    <Popup :isOpen="open" @close="emit('cancel')">
        <template #title>{{ title }}</template>
        <p v-if="description" class="text-sm text-(--text2) mb-4">{{ description }}</p>
        <div class="space-y-4"><slot /></div>
        <div v-if="error" class="mt-4"><ErrorLine :message="error" /></div>
        <template #footer>
            <button type="button" class="default" :disabled="busy" @click="emit('cancel')">Annuler</button>
            <button type="button" class="primary" :class="{ loader: busy }" :disabled="busy || confirmDisabled" @click="emit('confirm')">{{ confirmLabel }}</button>
        </template>
    </Popup>
</template>

<script setup lang="ts">
import Popup from '@/components/Popup.vue';
import ErrorLine from './ErrorLine.vue';

defineProps<{ open: boolean; title: string; description?: string; confirmLabel: string; busy?: boolean; error?: string | null; confirmDisabled?: boolean }>();
const emit = defineEmits<{ confirm: []; cancel: [] }>();
</script>
