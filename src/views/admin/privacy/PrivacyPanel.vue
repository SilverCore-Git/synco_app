<template>
    <section :id="id" class="bg-(--bg) border border-(--text)/5 rounded-2xl shadow-lg overflow-hidden">
        <div v-if="title || $slots.action" class="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-3">
            <h3 v-if="title" class="font-black text-base flex items-center gap-2">
                <i v-if="icon" class="bi text-(--primary)" :class="icon" aria-hidden="true"></i>{{ title }}
            </h3>
            <span v-else></span>
            <slot name="action" />
        </div>
        <slot />
    </section>
</template>

<script setup lang="ts">
defineProps<{ title?: string; icon?: string; id?: string }>();
</script>
