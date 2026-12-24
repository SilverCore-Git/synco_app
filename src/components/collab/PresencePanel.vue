<template>
    <aside class="w-80 shrink-0 h-full overflow-hidden border-l border-(--text)/5 bg-(--bg) text-sm" :aria-label="`Présents sur ${subject}`" @keydown.esc.stop="emit('close')">
      <!-- Largeur fixe à l'intérieur (comme le panneau des documents) : le contenu glisse quand la largeur s'anime. -->
      <div class="w-80 h-full flex flex-col">
        <div class="flex items-center gap-0.5 px-2 py-2.5 shrink-0">
            <span class="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap bg-(--primary)/10 text-(--primary)">
                <i class="bi bi-people" aria-hidden="true" />Présents
                <span v-if="people.length > 1" class="min-w-4 px-1 rounded-full text-[0.625rem] leading-4 tabular-nums text-center bg-(--primary)/20">{{ people.length }}</span>
            </span>
            <button type="button" class="ml-auto shrink-0 p-1.5 rounded-lg text-(--text2) hover:bg-(--text)/5 hover:text-(--text)" title="Fermer" aria-label="Fermer le panneau" @click="emit('close')">
                <i class="bi bi-x-lg" aria-hidden="true" />
            </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-3 pb-6">
            <PresenceList
                :people="people"
                :collaborative="collaborative"
                :subject="subject"
                :locate-icon="locateIcon"
                @profile="(id, e) => emit('profile', id, e)"
                @locate="(id) => emit('locate', id)"
                @set-access="(id, level) => emit('set-access', id, level)"
            />
        </div>
      </div>
    </aside>
</template>

<script setup lang="ts">
/** Barre latérale « Présents » des fichiers en collaboration autres que les documents (tableau blanc, PDF). */
import PresenceList from './PresenceList.vue';
import type { AccessLevel } from '@/composables/useItemAccess';
import type { PresencePerson } from '@/composables/usePresencePeople';

defineProps<{
    people: PresencePerson[];
    collaborative: boolean;
    subject: string;
    locateIcon?: string;
}>();

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'profile', userId: string, event: MouseEvent): void;
    (e: 'locate', userId: string): void;
    (e: 'set-access', userId: string, level: AccessLevel): void;
}>();
</script>
