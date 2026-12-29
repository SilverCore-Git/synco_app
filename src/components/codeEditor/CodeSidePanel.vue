<template>
    <SidePanel :tabs="tabs" :mode="shownMode" label="Informations du fichier" @update:mode="onMode" @close="emit('close')">
        <!-- Symboles : fonctions, classes, types… ; un clic place le curseur sur la déclaration. -->
        <template #symbols>
            <nav v-if="symbols.length" aria-label="Symboles du fichier">
                <button
                    v-for="s in symbols"
                    :key="s.from"
                    type="button"
                    class="w-full flex items-center gap-2 text-left rounded-md py-1 pr-2 text-(--text) hover:bg-(--text)/5 transition-colors"
                    :style="{ paddingLeft: `${0.5 + Math.min(s.depth, 6) * 0.875}rem` }"
                    :title="`${s.name} — ligne ${s.line}`"
                    @click="emit('go', s.from)"
                >
                    <i class="bi shrink-0" :class="KIND_ICONS[s.kind]" :style="{ color: KIND_COLORS[s.kind] }" aria-hidden="true" />
                    <span class="flex-1 min-w-0 truncate font-mono text-[0.8125rem]">{{ s.name }}</span>
                    <span class="shrink-0 text-xs tabular-nums text-(--text2)">{{ s.line }}</span>
                </button>
            </nav>
            <p v-else class="px-2 py-6 text-(--text2) leading-relaxed">
                Aucune fonction, classe ni type déclaré dans ce fichier pour l'instant.
            </p>
        </template>

        <template #info>
            <div class="px-2 pt-2 pb-4">
                <p class="text-2xl font-bold text-(--text) tabular-nums">{{ formatNumber(stats.lines) }} <span class="text-base font-semibold">{{ stats.lines > 1 ? 'lignes' : 'ligne' }}</span></p>
                <p class="text-(--text2) mt-0.5">{{ language }}</p>
            </div>
            <PanelGroups :groups="groups" footnote="Calculé sur cet appareil : le contenu chiffré ne quitte pas l'application." />
        </template>
    </SidePanel>
</template>

<script setup lang="ts">
/** Barre latérale des fichiers texte et code : symboles (si le langage en déclare), informations. */
import { computed } from 'vue';
import SidePanel, { type SidePanelTab } from '@/components/collab/SidePanel.vue';
import PanelGroups from '@/components/collab/PanelGroups.vue';
import { fileGroup, formatBytes, formatNumber, keepRows, type PanelFileInfo, type PanelGroup } from '@/components/collab/panelFormat';
import type { CodeSymbol, CodeSymbolKind, CodeTextStats } from './codeOutline';

export type CodePanelMode = 'symbols' | 'info';

const props = defineProps<{
    mode: CodePanelMode;
    /** Le langage déclare des symboles (grammaire Lezer) : l'onglet Symboles a un sens. */
    hasSymbols: boolean;
    symbols: readonly CodeSymbol[];
    stats: CodeTextStats;
    language: string;
    canWrite: boolean;
    info?: PanelFileInfo;
}>();

const emit = defineEmits<{
    (e: 'update:mode', mode: CodePanelMode): void;
    (e: 'close'): void;
    (e: 'go', position: number): void;
}>();

const tabs = computed<SidePanelTab<CodePanelMode>[]>(() => [
    ...(props.hasSymbols ? [{ id: 'symbols' as const, label: 'Symboles', icon: 'bi-braces', badge: props.symbols.length }] : []),
    { id: 'info', label: 'Infos', icon: 'bi-info-circle' },
]);
// Sans symboles dans ce langage, l'onglet Infos tient lieu de tout.
const shownMode = computed<CodePanelMode>(() => (props.hasSymbols ? props.mode : 'info'));
const onMode = (mode: string) => emit('update:mode', mode as CodePanelMode);

const KIND_ICONS: Record<CodeSymbolKind, string> = {
    function: 'bi-box', class: 'bi-diagram-3', type: 'bi-type', module: 'bi-collection',
};
const KIND_COLORS: Record<CodeSymbolKind, string> = {
    function: 'var(--primary)', class: '#d9a400', type: '#3fb27f', module: 'var(--text2)',
};

const LINE_ENDINGS: Record<string, string> = {
    LF: 'LF (Linux, macOS)', CRLF: 'CRLF (Windows)', CR: 'CR (ancien Mac)', mixte: 'Mixtes',
};

const groups = computed<PanelGroup[]>(() => {
    const s = props.stats;
    return [
        {
            title: 'Texte',
            rows: keepRows([
                ['Lignes non vides', s.codeLines],
                ['Mots', s.words],
                ['Caractères', s.characters],
                ['Ligne la plus longue', s.longestLine ? `${formatNumber(s.longestLine)} car.` : null],
            ]),
        },
        {
            title: 'Format',
            rows: keepRows([
                ['Encodage', 'UTF-8'],
                ['Fins de ligne', s.lineEnding ? LINE_ENDINGS[s.lineEnding] : null],
                ['Indentation', s.indentation],
                ['Saut de ligne final', s.lines ? (s.trailingNewline ? 'Oui' : 'Non') : null],
                ['Taille du texte', formatBytes(s.bytes)],
            ]),
        },
        fileGroup(props.info, { canWrite: props.canWrite }),
    ];
});
</script>
