<template>
    <p class="px-2 pt-1 pb-3 text-xs text-(--text2) leading-relaxed">
        {{ people.length > 1
            ? `${people.length} personnes ont ${subject} ouvert en ce moment.`
            : !collaborative
                ? `La modification à plusieurs n'est pas disponible pour ${subject}.`
                : `Personne d'autre n'a ${subject} ouvert pour l'instant.` }}
    </p>
    <ul :aria-label="`Personnes sur ${subject}`">
        <li v-for="p in people" :key="p.userId" class="group flex items-center gap-1 rounded-lg hover:bg-(--text)/3 transition-colors">
            <button
                type="button"
                class="flex-1 min-w-0 flex items-center gap-3 px-2 py-2 text-left"
                :title="`Voir le profil de ${p.name}`"
                @click="emit('profile', p.userId, $event)"
            >
                <span class="relative shrink-0">
                    <img
                        :src="p.avatarUrl || defaultAvatar(p.name)"
                        :alt="''"
                        class="w-8 h-8 rounded-full"
                        @error="(e: Event) => ((e.target as HTMLImageElement).src = defaultAvatar(p.name))"
                    />
                    <span
                        class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-(--bg)"
                        :style="{ backgroundColor: p.color }"
                        aria-hidden="true"
                    />
                </span>
                <span class="flex flex-col flex-1 min-w-0">
                    <span class="text-sm font-medium text-(--text) truncate">{{ $p(p.name) }}<span v-if="p.me" class="font-normal text-(--text2)"> (vous)</span></span>
                    <span v-if="!p.access" class="text-xs text-(--text2) truncate">
                        {{ p.canWrite ? 'Peut modifier' : 'Lecture seule' }}<template v-if="p.tabs > 1"> · {{ p.tabs }} fenêtres</template>
                    </span>
                    <span v-else-if="p.tabs > 1" class="text-xs text-(--text2) truncate">{{ p.tabs }} fenêtres</span>
                </span>
            </button>
            <!-- Propriétaire : droits de la personne sur ce fichier, appliqués tout de suite. -->
            <SelectMenu
                v-if="p.access"
                :model-value="p.access"
                :options="ACCESS_OPTIONS"
                :aria-label="`Droits de ${p.name}`"
                align="right"
                :z-index="2600"
                class="presence-access-select shrink-0"
                @update:model-value="(level) => emit('set-access', p.userId, level)"
            />
            <button
                v-if="!p.me && p.hasCursor"
                type="button"
                class="mr-1 p-1.5 rounded-lg text-(--text2) hover:bg-(--primary)/10 hover:text-(--primary) opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all"
                :title="`Aller au curseur de ${p.name}`"
                :aria-label="`Aller au curseur de ${p.name}`"
                @click="emit('locate', p.userId)"
            >
                <i class="bi" :class="locateIcon" aria-hidden="true" />
            </button>
        </li>
    </ul>
</template>

<script setup lang="ts">
/** Liste « Présents » commune aux fichiers en collaboration (document, tableau blanc, PDF). */
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import SelectMenu, { type SelectMenuOption } from '@/components/common/SelectMenu.vue';
import type { AccessLevel } from '@/composables/useItemAccess';
import type { PresencePerson } from '@/composables/usePresencePeople';

withDefaults(defineProps<{
    people: PresencePerson[];
    /** Session en direct possible pour ce fichier. */
    collaborative: boolean;
    /** « ce document », « ce tableau », « ce PDF ». */
    subject?: string;
    locateIcon?: string;
}>(), { subject: 'ce document', locateIcon: 'bi-cursor-text' });

const emit = defineEmits<{
    (e: 'profile', userId: string, event: MouseEvent): void;
    (e: 'locate', userId: string): void;
    (e: 'set-access', userId: string, level: AccessLevel): void;
}>();

const ACCESS_OPTIONS: SelectMenuOption<AccessLevel>[] = [
    { value: 'write', label: 'Peut modifier', icon: 'bi-pencil' },
    { value: 'read', label: 'Lecture seule', icon: 'bi-eye' },
    { value: 'none', label: 'Aucun accès', hint: 'Retiré du document', icon: 'bi-eye-slash' },
];
</script>

<style scoped>
/* Sélecteur de droits compact, à la hauteur d'une ligne de la liste. */
.presence-access-select :deep(.select-menu-trigger) { height: 1.75rem; padding: 0 0.5rem; gap: 0.375rem; font-size: 0.75rem; border-radius: 0.5rem; }
</style>
