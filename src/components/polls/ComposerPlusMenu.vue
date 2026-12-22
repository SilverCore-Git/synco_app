<template>

    <!-- « + » de la zone de saisie (salons, MP) : téléverser un fichier ou créer un sondage.
         Sans sondage possible (ticket de support…), le bouton ouvre directement le sélecteur de fichiers. -->
    <DropDown v-if="polls" align="top" class="mr-3" @toggled="(open: boolean) => (isOpen = open)">
        <template #trigger>
            <button
                type="button"
                class="flex text-(--text2) hover:text-(--primary) transition-colors"
                :class="isOpen ? 'text-(--primary)' : ''"
                aria-label="Ajouter"
                aria-haspopup="menu"
                :aria-expanded="isOpen"
                :disabled="disabled"
            >
                <i class="bi bi-plus-circle-fill text-xl" />
            </button>
        </template>
        <template #content>
            <div role="menu" aria-label="Ajouter">
                <button type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('upload')">
                    <i class="bi bi-paperclip mr-2" /> Téléverser un fichier
                </button>
                <button type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="onPoll">
                    <i class="bi bi-bar-chart mr-2" /> Créer un sondage
                </button>
            </div>
        </template>
    </DropDown>

    <button
        v-else
        type="button"
        class="mr-3 text-(--text2) hover:text-(--primary) transition-colors"
        aria-label="Téléverser un fichier"
        :disabled="disabled"
        @click="emit('upload')"
    >
        <i class="bi bi-plus-circle-fill text-xl" />
    </button>

</template>

<script setup lang="ts">

import { ref } from 'vue';
import DropDown from '@/components/DropDown.vue';

withDefaults(defineProps<{
    /** Propose « Créer un sondage ». */
    polls?: boolean;
    disabled?: boolean;
}>(), { polls: false, disabled: false });

const emit = defineEmits<{
    (e: 'upload'): void;
    /** `origin` : centre du bouton, d'où la fenêtre semble s'ouvrir. */
    (e: 'poll', origin: { x: number; y: number } | null): void;
}>();

const isOpen = ref(false);

const onPoll = (e: MouseEvent) => {
    const el = e.currentTarget as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    emit('poll', r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
};

</script>
