<template>
    <p v-if="message" role="alert" class="rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-2.5 text-sm text-red-500 font-semibold">{{ message }}</p>
</template>

<script setup lang="ts">
defineProps<{ message: string | null | undefined }>();
</script>
