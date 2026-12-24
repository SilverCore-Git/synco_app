<template>
    <SidePanel :tabs="tabs" :mode="mode" label="Informations du tableau" @update:mode="onMode" @close="emit('close')">
        <!-- Cadres : la table des matières du tableau ; un clic cadre la vue dessus. -->
        <template #frames>
            <nav v-if="frames.length" aria-label="Cadres du tableau">
                <button
                    v-for="f in frames"
                    :key="f.id"
                    type="button"
                    class="w-full flex items-center gap-2 text-left rounded-md px-2 py-1.5 text-(--text) hover:bg-(--text)/5 transition-colors"
                    :title="`Aller au cadre « ${f.name} »`"
                    @click="emit('go', f.id)"
                >
                    <i class="bi bi-bounding-box text-(--text2)" aria-hidden="true" />
                    <span class="flex-1 min-w-0 truncate" :class="f.named ? 'font-medium' : 'text-(--text2)'">{{ f.name }}</span>
                    <span v-if="f.children" class="shrink-0 text-xs tabular-nums text-(--text2)">{{ plural(f.children, 'élément', 'éléments') }}</span>
                </button>
            </nav>
            <p v-else class="px-2 py-6 text-(--text2) leading-relaxed">
                Aucun cadre pour l'instant. Choisissez l'outil Cadre (touche <kbd class="px-1 rounded bg-(--bg2)/50">F</kbd>) pour regrouper
                une partie du tableau : chaque cadre apparaîtra ici et s'ouvrira d'un clic.
            </p>
        </template>

        <!-- Statistiques : calculées sur l'appareil, à jour pendant le dessin. -->
        <template #stats>
            <div class="px-2 pt-2 pb-4">
                <p class="text-2xl font-bold text-(--text) tabular-nums">{{ formatNumber(stats.elements) }} <span class="text-base font-semibold">{{ stats.elements > 1 ? 'éléments' : 'élément' }}</span></p>
                <p class="text-(--text2) mt-0.5">
                    {{ stats.elements || stats.frames ? (stats.frames ? plural(stats.frames, 'cadre', 'cadres') : 'Aucun cadre') : 'Tableau vide' }}
                </p>
            </div>
            <PanelGroups :groups="groups" footnote="Calculé sur cet appareil : le contenu chiffré ne quitte pas l'application." />
        </template>

        <template #people>
            <PresenceList
                :people="people"
                :collaborative="collaborative"
                subject="ce tableau"
                locate-icon="bi-cursor"
                @profile="(id, e) => emit('profile', id, e)"
                @locate="(id) => emit('locate', id)"
                @set-access="(id, level) => emit('set-access', id, level)"
            />
        </template>
    </SidePanel>
</template>

<script setup lang="ts">
/** Barre latérale du tableau blanc : cadres, statistiques, présents. */
import { computed } from 'vue';
import SidePanel, { type SidePanelTab } from '@/components/collab/SidePanel.vue';
import PanelGroups from '@/components/collab/PanelGroups.vue';
import PresenceList from '@/components/collab/PresenceList.vue';
import { fileGroup, formatBytes, formatNumber, keepRows, plural, type PanelFileInfo, type PanelGroup } from '@/components/collab/panelFormat';
import type { BoardFrame, BoardStats } from '@/services/whiteboard/boardStats';
import type { AccessLevel } from '@/composables/useItemAccess';
import type { PresencePerson } from '@/composables/usePresencePeople';

export type BoardPanelMode = 'frames' | 'stats' | 'people';

const props = defineProps<{
    mode: BoardPanelMode;
    frames: readonly BoardFrame[];
    stats: BoardStats;
    people: PresencePerson[];
    collaborative: boolean;
    canWrite: boolean;
    /** Personnes en direct, soi compris (0 : pas de session). */
    live: number;
    info?: PanelFileInfo;
}>();

const emit = defineEmits<{
    (e: 'update:mode', mode: BoardPanelMode): void;
    (e: 'close'): void;
    (e: 'go', frameId: string): void;
    (e: 'profile', userId: string, event: MouseEvent): void;
    (e: 'locate', userId: string): void;
    (e: 'set-access', userId: string, level: AccessLevel): void;
}>();

const tabs = computed<SidePanelTab<BoardPanelMode>[]>(() => [
    { id: 'frames', label: 'Cadres', icon: 'bi-bounding-box', badge: props.frames.length },
    { id: 'stats', label: 'Statistiques', icon: 'bi-bar-chart' },
    { id: 'people', label: 'Présents', icon: 'bi-people', badge: props.people.length > 1 ? props.people.length : 0 },
]);
const onMode = (mode: string) => emit('update:mode', mode as BoardPanelMode);

const groups = computed<PanelGroup[]>(() => {
    const s = props.stats;
    return [
        {
            title: 'Contenu',
            rows: keepRows([
                ['Formes', s.shapes], ['Flèches', s.arrows], ['Lignes', s.lines], ['Dessins à main levée', s.freedraw],
                ['Textes', s.texts], ['Images', s.images], ['Contenus intégrés', s.embeds],
            ]),
        },
        {
            title: 'Texte',
            rows: keepRows([['Mots', s.words], ['Caractères', s.characters]]),
        },
        {
            title: 'Tableau',
            rows: keepRows([
                ['Étendue', s.extent ? `${formatNumber(s.extent.width)} × ${formatNumber(s.extent.height)} px` : null],
                ['Poids des images', s.imageBytes ? formatBytes(s.imageBytes) : null],
            ]),
        },
        fileGroup(props.info, { canWrite: props.canWrite, live: props.live }),
    ];
});
</script>
