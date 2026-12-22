<template>

    <!-- « + » de la zone de saisie (salons, MP) : téléverser ou lier un fichier, créer un sondage. Sans sondage ni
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
                <!-- En mode sondage, pas de pièce jointe : seulement le retour au message. -->
                <button v-if="pollActive" type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('cancel-poll')">
                    <i class="bi bi-chat-left-text mr-2" /> Revenir au message
                </button>
                <template v-else>
                    <button type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('upload')">
                        <i class="bi bi-paperclip mr-2" /> Téléverser un fichier
                    </button>
                    <button v-if="links" type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('link-file')">
                        <i class="bi bi-link-45deg mr-2" /> Lier un fichier
                    </button>
                    <button v-if="polls" type="button" role="menuitem" class="dropdown-item-style dropdown-item-annimate" @click="emit('poll')">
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
import useMotion from '@/composables/useMotion';

withDefaults(defineProps<{
    /** Propose « Créer un sondage ». */
    polls?: boolean;
    /** Propose « Lier un fichier » (références `&` possibles dans la conversation). */
    links?: boolean;
    /** La zone de saisie est en mode sondage. */
    pollActive?: boolean;
    disabled?: boolean;
}>(), { polls: false, links: false, pollActive: false, disabled: false });

const emit = defineEmits<{
    (e: 'upload'): void;
    /** Passer la zone de saisie en mode sondage. */
    (e: 'poll'): void;
    (e: 'cancel-poll'): void;
    /** Insérer une référence de fichier (`&`) dans le message. */
    (e: 'link-file'): void;
}>();

const { animationsEnabled } = useMotion();

const isOpen = ref(false);


</script>
