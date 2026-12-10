<template>
    <!-- propose_memory : la carte « Retenir » (15 §4.4), rendue depuis l'appel enregistré ; rien n'est écrit sans le clic. -->
    <MemoryProposalCard v-if="tool.name === 'propose_memory'" :tool-call-id="tool.toolCallId" :args="tool.args" />
</template>

<script setup lang="ts">
import type { ToolStep } from '@/views/OrgSpace/components/ai/agentTypes';
import MemoryProposalCard from '@/components/ai/MemoryProposalCard.vue';

defineProps<{ tool: ToolStep }>();
defineEmits<{ (e: 'open-task', task: unknown): void }>();
</script>
