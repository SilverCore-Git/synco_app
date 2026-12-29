<template>
    <SidePanel :tabs="tabs" :mode="mode" label="Informations du document" @update:mode="onMode" @close="emit('close')">
        <!-- Plan : titres cliquables, indentés par niveau. -->
        <template #outline>
            <nav v-if="outline.length" aria-label="Plan du document">
                <button
                    v-for="h in outline"
                    :key="h.index"
                    type="button"
                    class="w-full block text-left truncate rounded-md py-1.5 pr-2 transition-colors"
                    :class="h.index === activeHeading ? 'bg-(--primary)/10 text-(--primary) font-medium' : 'text-(--text) hover:bg-(--text)/5'"
                    :style="{ paddingLeft: `${0.5 + (h.level - minLevel) * 0.875}rem` }"
                    :title="h.text"
                    :aria-current="h.index === activeHeading ? 'location' : undefined"
                    @click="emit('go', h.index)"
                >
                    <span :class="h.level - minLevel === 0 ? 'font-semibold' : h.level - minLevel === 1 ? '' : 'text-(--text2)'">{{ h.text }}</span>
                </button>
            </nav>
            <p v-else class="px-2 py-6 text-(--text2) leading-relaxed">
                Aucun titre pour l'instant. Commencez une ligne par <code class="px-1 rounded bg-(--bg2)/50">#</code> ou tapez <code class="px-1 rounded bg-(--bg2)/50">/titre</code> pour en ajouter.
            </p>
        </template>

        <!-- Statistiques : calculées sur l'appareil, à jour pendant la frappe. -->
        <template #stats>
            <div class="px-2 pt-2 pb-4">
                <p class="text-2xl font-bold text-(--text) tabular-nums">{{ formatNumber(stats.words) }} <span class="text-base font-semibold">{{ stats.words > 1 ? 'mots' : 'mot' }}</span></p>
                <p class="text-(--text2) mt-0.5">
                    {{ stats.readingMinutes ? `Environ ${stats.readingMinutes} min de lecture` : 'Document vide' }}
                </p>
            </div>

            <div v-if="stats.tasksTotal" class="mx-2 mb-4 p-3 rounded-xl bg-(--bg2)/30">
                <div class="flex items-baseline justify-between">
                    <span class="font-semibold text-(--text)">Tâches</span>
                    <span class="tabular-nums text-(--text2)">{{ stats.tasksDone }} sur {{ stats.tasksTotal }}</span>
                </div>
                <div class="mt-2 h-1.5 rounded-full bg-(--text)/10 overflow-hidden" role="progressbar" :aria-valuenow="taskPercent" aria-valuemin="0" aria-valuemax="100" aria-label="Tâches terminées">
                    <div class="h-full rounded-full bg-(--primary) transition-[width] duration-300" :style="{ width: `${taskPercent}%` }" />
                </div>
            </div>

            <PanelGroups :groups="groups" footnote="Calculé sur cet appareil : le contenu chiffré ne quitte pas l'application." />
        </template>

        <!-- Présents : les personnes qui ont le document ouvert en ce moment (liste commune aux fichiers en collaboration). -->
        <template #people>
            <PresenceList
                :people="people"
                :collaborative="collaborative"
                @profile="(id, e) => emit('profile', id, e)"
                @locate="(id) => emit('locate', id)"
                @set-access="(id, level) => emit('set-access', id, level)"
            />
        </template>
    </SidePanel>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DocStats, OutlineItem } from '@/services/docEditor/docStats';
import PresenceList from '@/components/collab/PresenceList.vue';
import SidePanel, { type SidePanelTab } from '@/components/collab/SidePanel.vue';
import PanelGroups from '@/components/collab/PanelGroups.vue';
import { fileGroup, formatBytes, formatNumber, keepRows, type PanelFileInfo, type PanelGroup } from '@/components/collab/panelFormat';
import type { AccessLevel } from '@/composables/useItemAccess';
import type { PresencePerson } from '@/composables/usePresencePeople';

export type DocPanelMode = 'outline' | 'stats' | 'people';

/** Une personne qui a le document ouvert (plusieurs fenêtres d'un même membre : une seule ligne). */
export type DocPerson = PresencePerson;

/** Ce que le visionneur sait du fichier (le document lui-même n'en sait rien). */
export type DocFileInfo = PanelFileInfo;

const props = defineProps<{
    mode: DocPanelMode;
    stats: DocStats;
    outline: OutlineItem[];
    activeHeading: number;
    /** Taille du Markdown à l'écran, en octets. */
    markdownBytes: number;
    participants: number;
    live: boolean;
    /** Session en direct possible pour ce fichier. */
    collaborative: boolean;
    people: DocPerson[];
    canWrite: boolean;
    info?: DocFileInfo;
}>();

const emit = defineEmits<{
    (e: 'update:mode', mode: DocPanelMode): void;
    (e: 'close'): void;
    (e: 'go', index: number): void;
    (e: 'profile', userId: string, event: MouseEvent): void;
    (e: 'locate', userId: string): void;
    (e: 'set-access', userId: string, level: AccessLevel): void;
}>();

const tabs = computed<SidePanelTab<DocPanelMode>[]>(() => [
    { id: 'outline', label: 'Plan', icon: 'bi-list-nested' },
    { id: 'stats', label: 'Statistiques', icon: 'bi-bar-chart' },
    { id: 'people', label: 'Présents', icon: 'bi-people', badge: props.people.length > 1 ? props.people.length : 0 },
]);
const onMode = (mode: string) => emit('update:mode', mode as DocPanelMode);

const REF_LABELS: Record<string, string> = {
    user: 'Personnes', role: 'Rôles', task: 'Tâches liées', file: 'Fichiers liés', folder: 'Dossiers liés', thread: 'Salons', space: 'Espaces',
};

const minLevel = computed(() => Math.min(...props.outline.map((h) => h.level), 6));
const taskPercent = computed(() => (props.stats.tasksTotal ? Math.round((props.stats.tasksDone / props.stats.tasksTotal) * 100) : 0));

const groups = computed<PanelGroup[]>(() => {
    const s = props.stats;
    return [
        {
            title: 'Texte',
            rows: keepRows([
                ['Caractères', s.characters],
                ['Sans les espaces', s.charactersNoSpaces],
                ['Paragraphes', s.paragraphs],
                ['À voix haute', s.speakingMinutes ? `${s.speakingMinutes} min` : null],
            ]),
        },
        {
            title: 'Structure',
            rows: keepRows([['Titres', s.headings], ['Listes', s.lists], ['Tableaux', s.tables], ['Blocs de code', s.codeBlocks], ['Encadrés', s.callouts]]),
        },
        {
            title: 'Contenu lié',
            rows: keepRows([
                ['Liens', s.links], ['Images', s.images], ['Notes de bas de page', s.footnotes],
                ...Object.entries(s.references).map(([k, v]) => [REF_LABELS[k] ?? k, v] as [string, number]),
            ]),
        },
        fileGroup(props.info, {
            canWrite: props.canWrite,
            live: props.live ? props.participants : 0,
            extra: [['Taille du texte', formatBytes(props.markdownBytes)]],
        }),
    ];
});
</script>
