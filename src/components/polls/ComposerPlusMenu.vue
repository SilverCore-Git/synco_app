<template>

    <!-- « + » de la zone de saisie (salons, MP) : téléverser ou lier un fichier, lier une tâche, créer un sondage. Sans sondage ni
         référence possible (ticket de support…), le bouton ouvre directement le sélecteur de fichiers. -->
    <DropDown v-if="polls || links" align="top" class="mr-3" @toggled="(open: boolean) => (isOpen = open)">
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
                <!-- Tourne d'un huitième de tour tant que le menu est ouvert (sans transition si les animations sont coupées). -->
                <i
                    class="bi bi-plus-circle-fill text-xl"
                    :class="[animationsEnabled ? 'transition-transform duration-200 ease-out' : '', isOpen ? 'rotate-45' : '']"
                />
            </button>
        </template>
        <template #content>
            <div role="menu" aria-label="Ajouter">
                <button type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('upload')">
                    <i class="bi bi-paperclip mr-2" /> Téléverser un fichier
                </button>
                <template v-if="links">
                    <button type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('link', '&')">
                        <i class="bi bi-link-45deg mr-2" /> Lier un fichier
                    </button>
                    <button type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('link', '!')">
                        <i class="bi bi-check2-square mr-2" /> Lier une tâche
                    </button>
                </template>
                <button v-if="polls" type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="onPoll">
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
import useMotion from '@/composables/useMotion';

withDefaults(defineProps<{
    /** Propose « Créer un sondage ». */
    polls?: boolean;
    /** Propose « Lier un fichier » et « Lier une tâche » (références `&` et `!` possibles dans la conversation). */
    links?: boolean;
    disabled?: boolean;
}>(), { polls: false, links: false, disabled: false });

const emit = defineEmits<{
    (e: 'upload'): void;
    /** `origin` : centre du bouton, d'où la fenêtre semble s'ouvrir. */
    (e: 'poll', origin: { x: number; y: number } | null): void;
    /** Insérer un déclencheur de référence dans le message : `&` (fichier) ou `!` (tâche). */
    (e: 'link', trigger: '&' | '!'): void;
}>();

const { animationsEnabled } = useMotion();

const isOpen = ref(false);

const onPoll = (e: MouseEvent) => {
    const el = e.currentTarget as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    emit('poll', r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
};

</script>
