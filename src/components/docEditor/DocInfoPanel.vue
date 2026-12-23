<template>
    <aside class="doc-info-panel w-80 shrink-0 h-full overflow-hidden border-l border-(--text)/5 bg-(--bg) text-sm" aria-label="Informations du document" @keydown.esc.stop="emit('close')">
      <!-- Largeur fixe à l'intérieur (pas de commentaire à la racine : la Transition de DocEditor l'exige) : quand la
           largeur du panneau s'anime, son contenu glisse depuis la droite. -->
      <div class="w-80 h-full flex flex-col">
        <div class="flex items-center gap-0.5 px-2 py-2.5 shrink-0">
            <button
                v-for="t in TABS"
                :key="t.id"
                type="button"
                class="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors"
                :class="mode === t.id ? 'bg-(--primary)/10 text-(--primary)' : 'text-(--text2) hover:bg-(--text)/5 hover:text-(--text)'"
                :aria-pressed="mode === t.id"
                @click="emit('update:mode', t.id)"
            >
                <i class="bi" :class="t.icon" aria-hidden="true" />{{ t.label }}
                <span
                    v-if="t.id === 'people' && people.length > 1"
                    class="min-w-4 px-1 rounded-full text-[0.625rem] leading-4 tabular-nums text-center"
                    :class="mode === t.id ? 'bg-(--primary)/20' : 'bg-(--text)/10'"
                >{{ people.length }}</span>
            </button>
            <button type="button" class="ml-auto shrink-0 p-1.5 rounded-lg text-(--text2) hover:bg-(--text)/5 hover:text-(--text)" title="Fermer" aria-label="Fermer le panneau" @click="emit('close')">
                <i class="bi bi-x-lg" aria-hidden="true" />
            </button>
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto px-3 pb-6">
            <!-- Plan : titres cliquables, indentés par niveau. -->
            <template v-if="mode === 'outline'">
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

            <!-- Présents : les personnes qui ont le document ouvert en ce moment. -->
            <template v-else-if="mode === 'people'">
                <p class="px-2 pt-1 pb-3 text-xs text-(--text2) leading-relaxed">
                    {{ people.length > 1
                        ? `${people.length} personnes ont ce document ouvert en ce moment.`
                        : !collaborative
                            ? "La modification à plusieurs n'est pas disponible pour ce document."
                            : "Personne d'autre n'a ce document ouvert pour l'instant." }}
                </p>
                <ul aria-label="Personnes sur le document">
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
                            class="doc-access-select shrink-0"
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
                            <i class="bi bi-cursor-text" aria-hidden="true" />
                        </button>
                    </li>
                </ul>
            </template>

            <!-- Statistiques : calculées sur l'appareil, à jour pendant la frappe. -->
            <template v-else>
                <div class="px-2 pt-2 pb-4">
                    <p class="text-2xl font-bold text-(--text) tabular-nums">{{ n(stats.words) }} <span class="text-base font-semibold">{{ stats.words > 1 ? 'mots' : 'mot' }}</span></p>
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

                <section v-for="g in groups" :key="g.title" class="mb-4">
                    <h4 class="px-2 mb-1 text-xs font-semibold text-(--text2)">{{ g.title }}</h4>
                    <dl>
                        <div v-for="row in g.rows" :key="row[0]" class="flex items-baseline justify-between gap-3 px-2 py-1 rounded-md hover:bg-(--text)/5">
                            <dt class="text-(--text2) truncate">{{ row[0] }}</dt>
                            <dd class="text-(--text) tabular-nums text-right">{{ row[1] }}</dd>
                        </div>
                    </dl>
                </section>
                <p class="px-2 text-xs text-(--text2) leading-relaxed">Calculé sur cet appareil : le contenu chiffré ne quitte pas l'application.</p>
            </template>
        </div>
      </div>
    </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DocStats, OutlineItem } from '@/services/docEditor/docStats';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import SelectMenu, { type SelectMenuOption } from '@/components/common/SelectMenu.vue';
import type { AccessLevel } from '@/composables/useItemAccess';

export type DocPanelMode = 'outline' | 'stats' | 'people';

/** Une personne qui a le document ouvert (plusieurs fenêtres d'un même membre : une seule ligne). */
export interface DocPerson {
    userId: string;
    name: string;
    avatarUrl?: string;
    /** Couleur de son curseur dans le texte. */
    color: string;
    canWrite: boolean;
    me: boolean;
    tabs: number;
    /** Son curseur est posé dans le texte : on peut s'y rendre. */
    hasCursor: boolean;
    /** Ses droits sur le fichier, quand le lecteur peut les régler (propriétaire). */
    access?: AccessLevel;
}

/** Ce que le visionneur sait du fichier (le document lui-même n'en sait rien). */
export interface DocFileInfo {
    size?: number;
    createdAt?: string | Date;
    updatedAt?: string | Date;
}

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

const TABS: { id: DocPanelMode; label: string; icon: string }[] = [
    { id: 'outline', label: 'Plan', icon: 'bi-list-nested' },
    { id: 'stats', label: 'Statistiques', icon: 'bi-bar-chart' },
    { id: 'people', label: 'Présents', icon: 'bi-people' },
];

const ACCESS_OPTIONS: SelectMenuOption<AccessLevel>[] = [
    { value: 'write', label: 'Peut modifier', icon: 'bi-pencil' },
    { value: 'read', label: 'Lecture seule', icon: 'bi-eye' },
    { value: 'none', label: 'Aucun accès', hint: 'Retiré du document', icon: 'bi-eye-slash' },
];

const REF_LABELS: Record<string, string> = {
    user: 'Personnes', role: 'Rôles', task: 'Tâches liées', file: 'Fichiers liés', folder: 'Dossiers liés', thread: 'Salons', space: 'Espaces',
};

const nf = new Intl.NumberFormat('fr-FR');
const n = (v: number) => nf.format(v);
const df = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const date = (v?: string | Date) => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : df.format(d);
};
function bytes(v: number): string {
    if (v < 1024) return `${n(v)} o`;
    if (v < 1024 * 1024) return `${(v / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Ko`;
    return `${(v / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}

const minLevel = computed(() => Math.min(...props.outline.map((h) => h.level), 6));
const taskPercent = computed(() => (props.stats.tasksTotal ? Math.round((props.stats.tasksDone / props.stats.tasksTotal) * 100) : 0));

const groups = computed(() => {
    const s = props.stats;
    const keep = (rows: [string, string | number | null][]) => rows.filter((r): r is [string, string | number] => r[1] !== null && r[1] !== 0 && r[1] !== '0');
    const refs = Object.entries(s.references).map(([k, v]) => [REF_LABELS[k] ?? k, n(v)] as [string, string]);
    const out = [
        {
            title: 'Texte',
            rows: keep([
                ['Caractères', n(s.characters)],
                ['Sans les espaces', n(s.charactersNoSpaces)],
                ['Paragraphes', s.paragraphs ? n(s.paragraphs) : null],
                ['À voix haute', s.speakingMinutes ? `${s.speakingMinutes} min` : null],
            ]),
        },
        {
            title: 'Structure',
            rows: keep([
                ['Titres', s.headings], ['Listes', s.lists], ['Tableaux', s.tables], ['Blocs de code', s.codeBlocks], ['Encadrés', s.callouts],
            ]).map(([k, v]) => [k, typeof v === 'number' ? n(v) : v] as [string, string]),
        },
        {
            title: 'Contenu lié',
            rows: [
                ...keep([['Liens', s.links], ['Images', s.images], ['Notes de bas de page', s.footnotes]]).map(([k, v]) => [k, n(Number(v))] as [string, string]),
                ...refs,
            ],
        },
        {
            title: 'Fichier',
            rows: keep([
                ['Taille du texte', bytes(props.markdownBytes)],
                ['Taille enregistrée', props.info?.size ? bytes(props.info.size) : null],
                ['Créé le', date(props.info?.createdAt)],
                ['Modifié le', date(props.info?.updatedAt)],
                ['Accès', props.canWrite ? 'Modification' : 'Lecture seule'],
                ['En direct', props.live ? `${props.participants} ${props.participants > 1 ? 'personnes' : 'personne'}` : null],
            ]),
        },
    ];
    return out.filter((g) => g.rows.length);
});
</script>

<style scoped>
/* Sélecteur de droits compact, à la hauteur d'une ligne de la liste. */
.doc-access-select :deep(.select-menu-trigger) { height: 1.75rem; padding: 0 0.5rem; gap: 0.375rem; font-size: 0.75rem; border-radius: 0.5rem; }
</style>
