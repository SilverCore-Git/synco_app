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
                <!-- En mode sondage, pas de pièce jointe : seulement le retour au message. -->
                <button v-if="pollActive" type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('cancel-poll')">
                    <i class="bi bi-chat-left-text mr-2" /> Revenir au message
                </button>
                <template v-else>
                    <button type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('upload')">
                        <i class="bi bi-paperclip mr-2" /> Téléverser un fichier
                    </button>
                    <button type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('poll')">
                        <i class="bi bi-bar-chart mr-2" /> Créer un sondage
                    </button>
                </template>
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
    /** La zone de saisie est en mode sondage. */
    pollActive?: boolean;
    disabled?: boolean;
}>(), { polls: false, pollActive: false, disabled: false });

const emit = defineEmits<{
    (e: 'upload'): void;
    /** Passer la zone de saisie en mode sondage. */
    (e: 'poll'): void;
    (e: 'cancel-poll'): void;
}>();

const isOpen = ref(false);


</script>
