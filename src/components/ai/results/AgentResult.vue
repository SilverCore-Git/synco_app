<template>
    <!-- update_steps : la carte « Étapes » (15 §1.4). Les autres outils du domaine `agent` gardent le rendu générique. -->
    <StepsCard v-if="tool.name === 'update_steps'" :steps="steps" />
    <pre v-else-if="tool.result" class="text-xs text-(--text2) whitespace-pre-wrap break-words max-h-64 overflow-y-auto">{{ pretty }}</pre>
</template>

<script setup lang="ts">

import { computed } from 'vue';
import type { ToolStep } from '@/views/OrgSpace/components/ai/agentTypes';
import StepsCard from '@/components/ai/StepsCard.vue';
import { parseSteps } from '@/services/agent/steps';

const props = defineProps<{ tool: ToolStep }>();
defineEmits<{ (e: 'open-task', task: unknown): void }>();

const steps = computed(() => parseSteps(props.tool.args));
const pretty = computed(() => (typeof props.tool.result === 'string' ? props.tool.result : JSON.stringify(props.tool.result, null, 2)));

</script>
