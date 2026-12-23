<template>
    <div v-if="editable && box" class="doc-table-ctl" @click.stop @mousedown.stop>
        <!-- Commandes du tableau survolé, façon Notion : barres « + » à droite et en bas (clic : une colonne ou une
             ligne ; glisser : plusieurs), coin pour étirer dans les deux sens, poignées de colonne et de ligne. -->
        <button
            type="button"
            class="doc-table-add doc-table-add--col"
            :style="{ left: `${box.right + 6}px`, top: `${box.top}px`, height: `${box.height}px` }"
            title="Cliquer pour ajouter une colonne, glisser pour en ajouter plusieurs"
            aria-label="Ajouter une colonne"
            @pointerdown.prevent="startDrag($event, 'x')"
        >
            <i class="bi bi-plus" aria-hidden="true" />
        </button>
        <button
            type="button"
            class="doc-table-add doc-table-add--row"
            :style="{ left: `${box.left}px`, top: `${box.bottom + 6}px`, width: `${box.right - box.left}px` }"
            title="Cliquer pour ajouter une ligne, glisser pour en ajouter plusieurs"
            aria-label="Ajouter une ligne"
            @pointerdown.prevent="startDrag($event, 'y')"
        >
            <i class="bi bi-plus" aria-hidden="true" />
        </button>
        <button
            type="button"
            class="doc-table-add doc-table-add--corner"
            :style="{ left: `${box.right + 6}px`, top: `${box.bottom + 6}px` }"
            title="Glisser pour ajouter des lignes et des colonnes"
            aria-label="Ajouter une ligne et une colonne"
            @pointerdown.prevent="startDrag($event, 'xy')"
        >
            <i class="bi bi-plus" aria-hidden="true" />
        </button>

        <!-- Poignées de colonne et de ligne : le menu déroulant de Synco (mêmes animations, même style). -->
        <div v-if="col" class="doc-table-grip-anchor" :style="{ left: `${col.center}px`, top: `${box.top}px` }">
            <DropDown align="left" :z-index="2550" @toggled="(open: boolean) => onMenu(open, 'col', col!.index)">
                <template #trigger>
                    <button
                        type="button"
                        class="doc-table-grip doc-table-grip--col"
                        :class="{ 'doc-table-grip--on': menu?.kind === 'col' }"
                        :aria-label="`Colonne ${col.index + 1} : options`"
                        aria-haspopup="menu"
                    >
                        <i class="bi bi-three-dots" aria-hidden="true" />
                    </button>
                </template>
                <template #content>
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="act('addColumnBefore')"><i class="bi bi-arrow-bar-left" />Insérer à gauche</button>
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="act('addColumnAfter')"><i class="bi bi-arrow-bar-right" />Insérer à droite</button>
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" :disabled="size.cols < 2" @click="act('deleteColumn')"><i class="bi bi-x-lg" />Supprimer la colonne</button>
                    <div class="h-px bg-(--border-color) my-1" />
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2 text-red-400!" @click="act('deleteTable')"><i class="bi bi-trash3" />Supprimer le tableau</button>
                </template>
            </DropDown>
        </div>
        <div v-if="row" class="doc-table-grip-anchor" :style="{ left: `${box.left}px`, top: `${row.center}px` }">
            <DropDown align="left" :z-index="2550" @toggled="(open: boolean) => onMenu(open, 'row', row!.index)">
                <template #trigger>
                    <button
                        type="button"
                        class="doc-table-grip doc-table-grip--row"
                        :class="{ 'doc-table-grip--on': menu?.kind === 'row' }"
                        :aria-label="`Ligne ${row.index + 1} : options`"
                        aria-haspopup="menu"
                    >
                        <i class="bi bi-three-dots-vertical" aria-hidden="true" />
                    </button>
                </template>
                <template #content>
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="act('addRowBefore')"><i class="bi bi-arrow-bar-up" />Insérer au-dessus</button>
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="act('addRowAfter')"><i class="bi bi-arrow-bar-down" />Insérer en dessous</button>
                    <button v-if="row.index === 0" type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="act('toggleHeaderRow')"><i class="bi bi-type-bold" />Ligne d'en-tête</button>
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" :disabled="size.rows < 2" @click="act('deleteRow')"><i class="bi bi-x-lg" />Supprimer la ligne</button>
                    <div class="h-px bg-(--border-color) my-1" />
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2 text-red-400!" @click="act('deleteTable')"><i class="bi bi-trash3" />Supprimer le tableau</button>
                </template>
            </DropDown>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * Commandes des tableaux du document (DocEditor.vue). Le redimensionnement des colonnes, lui, vient de
 * l'extension Table (poignée sur le bord droit de chaque colonne) ; les largeurs sont gardées dans le Markdown
 * (docTableWidths.ts).
 */
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import DropDown from '@/components/DropDown.vue';

const props = defineProps<{ editor: Editor; scroller: HTMLElement | null; editable: boolean }>();

type TableCommand = 'addColumnBefore' | 'addColumnAfter' | 'deleteColumn' | 'addRowBefore' | 'addRowAfter' | 'deleteRow' | 'toggleHeaderRow' | 'deleteTable';

/** Tableau survolé (élément <table>) et sa géométrie, en coordonnées du contenu de la zone qui défile. */
const table = shallowRef<HTMLTableElement | null>(null);
const box = ref<{ top: number; bottom: number; left: number; right: number; height: number } | null>(null);
const col = ref<{ index: number; center: number } | null>(null);
const row = ref<{ index: number; center: number } | null>(null);
const size = reactive({ cols: 0, rows: 0 });
/** Menu d'une poignée ouvert : le survol est figé tant qu'il l'est (la souris passe sur le menu, hors du tableau). */
const menu = ref<{ kind: 'col' | 'row'; index: number } | null>(null);
let dragging = false;
let pointer: { x: number; y: number } | null = null;

// ── Géométrie ────────────────────────────────────────────────────────────────

function measure() {
    const t = table.value;
    const sc = props.scroller;
    if (!t || !sc || !t.isConnected) { box.value = null; col.value = null; row.value = null; return; }
    const s = sc.getBoundingClientRect();
    const r = t.getBoundingClientRect();
    // Un tableau plus large que la page défile dans son cadre : les commandes suivent la partie visible.
    const frame = (t.closest('.tableWrapper') as HTMLElement | null)?.getBoundingClientRect() ?? r;
    const x = (v: number) => v - s.left + sc.scrollLeft;
    const y = (v: number) => v - s.top + sc.scrollTop;
    const left = Math.max(r.left, frame.left);
    const right = Math.min(r.right, frame.right);
    box.value = { top: y(r.top), bottom: y(r.bottom), left: x(left), right: x(right), height: r.height };
    size.rows = t.rows.length;
    size.cols = t.rows[0]?.cells.length ?? 0;
    if (!pointer || menu.value) return;
    const cells = [...(t.rows[0]?.cells ?? [])];
    const ci = cells.findIndex((c) => { const b = c.getBoundingClientRect(); return pointer!.x >= b.left && pointer!.x < b.right; });
    const cb = cells[ci]?.getBoundingClientRect();
    col.value = cb && cb.left + cb.width / 2 >= frame.left && cb.left + cb.width / 2 <= frame.right ? { index: ci, center: x(cb.left + cb.width / 2) } : null;
    const rows = [...t.rows];
    const ri = rows.findIndex((tr) => { const b = tr.getBoundingClientRect(); return pointer!.y >= b.top && pointer!.y < b.bottom; });
    const rb = rows[ri]?.getBoundingClientRect();
    row.value = rb ? { index: ri, center: y(rb.top + rb.height / 2) } : null;
}

let frameId = 0;
const remeasure = () => { if (!frameId) frameId = requestAnimationFrame(() => { frameId = 0; measure(); }); };

/** Marge autour du tableau où les commandes restent affichées (elles sont posées juste à côté). */
const NEAR = 36;

function onMove(e: MouseEvent) {
    if (dragging || menu.value) return;
    pointer = { x: e.clientX, y: e.clientY };
    const target = e.target as Element | null;
    if (target?.closest('.doc-table-ctl')) return;
    const hit = target?.closest('.tableWrapper')?.querySelector('table') ?? null;
    if (hit && props.editor.view.dom.contains(hit)) {
        if (hit !== table.value) table.value = hit;
    } else if (table.value) {
        const r = table.value.getBoundingClientRect();
        const near = e.clientX >= r.left - NEAR && e.clientX <= r.right + NEAR && e.clientY >= r.top - NEAR && e.clientY <= r.bottom + NEAR;
        if (!near) table.value = null;
    }
    remeasure();
}

function onLeave(e: MouseEvent) {
    if (dragging || menu.value) return;
    if ((e.relatedTarget as Element | null)?.closest?.('.doc-table-ctl')) return;
    table.value = null;
    pointer = null;
    remeasure();
}

// ── Commandes ────────────────────────────────────────────────────────────────

/** Le tableau survolé dans le document : nœud et position. */
function tableNode(): { node: PMNode; pos: number } | null {
    const t = table.value;
    if (!t) return null;
    const { view, state } = props.editor;
    let found: { node: PMNode; pos: number } | null = null;
    state.doc.descendants((node, pos) => {
        if (found) return false;
        if (node.type.name !== 'table') return true;
        const dom = view.nodeDOM(pos);
        if (dom instanceof HTMLElement && (dom === t || dom.contains(t))) found = { node, pos };
        return false;
    });
    return found;
}

/** Curseur dans la cellule (ligne, colonne) du tableau survolé, puis la commande de tableau. */
function inCell(r: number, c: number, command: TableCommand): boolean {
    const info = tableNode();
    if (!info) return false;
    const map = TableMap.get(info.node);
    const rr = Math.min(Math.max(0, r), map.height - 1);
    const cc = Math.min(Math.max(0, c), map.width - 1);
    const cellPos = info.pos + 1 + map.map[rr * map.width + cc]!;
    return props.editor.chain()
        .command(({ tr }) => { tr.setSelection(TextSelection.near(tr.doc.resolve(cellPos + 1))); return true; })
        [command]()
        .run();
}

const dims = () => { const info = tableNode(); if (!info) return null; const m = TableMap.get(info.node); return { cols: m.width, rows: m.height }; };

function act(command: TableCommand) {
    const m = menu.value;
    menu.value = null;
    if (!m) return;
    if (m.kind === 'col') inCell(0, m.index, command);
    else inCell(m.index, 0, command);
    if (command === 'deleteTable') table.value = null;
    void nextTick(remeasure);
}

function onMenu(open: boolean, kind: 'col' | 'row', index: number) {
    if (open) menu.value = { kind, index };
    else if (menu.value?.kind === kind) { menu.value = null; remeasure(); }
}

// ── Ajout au clic ou en glissant ─────────────────────────────────────────────

/**
 * Glisser une barre « + » : une colonne (ou une ligne) de plus à chaque largeur de colonne parcourue ; revenir en
 * arrière retire celles ajoutées pendant ce geste (vides par construction). Un simple clic en ajoute une.
 */
function startDrag(e: PointerEvent, axis: 'x' | 'y' | 'xy') {
    const t = table.value;
    const start = dims();
    if (!t || !start) return;
    menu.value = null;
    dragging = true;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const lastCell = t.rows[0]?.cells[t.rows[0].cells.length - 1]?.getBoundingClientRect();
    const lastRow = t.rows[t.rows.length - 1]?.getBoundingClientRect();
    const stepX = Math.max(60, lastCell?.width ?? 120);
    const stepY = Math.max(24, lastRow?.height ?? 36);
    const added = { x: 0, y: 0 };
    let moved = false;

    const resizeTo = (wantX: number, wantY: number) => {
        while (added.x < wantX && inCell(0, start.cols + added.x - 1, 'addColumnAfter')) added.x++;
        while (added.x > wantX && inCell(0, start.cols + added.x - 1, 'deleteColumn')) added.x--;
        while (added.y < wantY && inCell(start.rows + added.y - 1, 0, 'addRowAfter')) added.y++;
        while (added.y > wantY && inCell(start.rows + added.y - 1, 0, 'deleteRow')) added.y--;
    };
    const move = (ev: PointerEvent) => {
        const dx = ev.clientX - e.clientX;
        const dy = ev.clientY - e.clientY;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        resizeTo(axis !== 'y' ? Math.max(0, Math.round(dx / stepX)) : 0, axis !== 'x' ? Math.max(0, Math.round(dy / stepY)) : 0);
        remeasure();
    };
    const end = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', end);
        el.removeEventListener('pointercancel', end);
        if (!moved) resizeTo(axis !== 'y' ? 1 : 0, axis !== 'x' ? 1 : 0);
        dragging = false;
        remeasure();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
}

// ── Cycle de vie ─────────────────────────────────────────────────────────────

watch(() => props.scroller, (el, old) => {
    old?.removeEventListener('mousemove', onMove);
    old?.removeEventListener('mouseleave', onLeave);
    old?.removeEventListener('scroll', remeasure);
    el?.addEventListener('mousemove', onMove, { passive: true });
    el?.addEventListener('mouseleave', onLeave);
    el?.addEventListener('scroll', remeasure, { passive: true });
}, { immediate: true });
watch(() => props.editable, (v) => { if (!v) { menu.value = null; table.value = null; } });
watch(table, () => { menu.value = null; remeasure(); });

onMounted(() => {
    props.editor.on('update', remeasure);
    window.addEventListener('resize', remeasure);
});
onBeforeUnmount(() => {
    const el = props.scroller;
    el?.removeEventListener('mousemove', onMove);
    el?.removeEventListener('mouseleave', onLeave);
    el?.removeEventListener('scroll', remeasure);
    props.editor.off('update', remeasure);
    window.removeEventListener('resize', remeasure);
    if (frameId) cancelAnimationFrame(frameId);
});
</script>

<style scoped>
/* Point d'ancrage d'une poignée, centré sur le bord de la colonne ou de la ligne. */
.doc-table-grip-anchor { position: absolute; z-index: 11; transform: translate(-50%, -50%); line-height: 0; }
.doc-table-add {
    position: absolute;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--text2);
    background: color-mix(in srgb, var(--text) 5%, transparent);
    opacity: 0.55;
    touch-action: none;
    transition: opacity 0.15s, background-color 0.15s, color 0.15s;
}
.doc-table-add:hover,
.doc-table-add:focus-visible { opacity: 1; color: var(--text); background: color-mix(in srgb, var(--text) 10%, transparent); outline: none; }
.doc-table-add--col { width: 1.125rem; cursor: col-resize; }
.doc-table-add--row { height: 1.125rem; cursor: row-resize; }
.doc-table-add--corner { width: 1.125rem; height: 1.125rem; border-radius: 9999px; cursor: nwse-resize; }

.doc-table-grip {
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
    color: var(--text2);
    font-size: 0.75rem;
    line-height: 1;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.15);
    transition: color 0.15s, border-color 0.15s;
}
.doc-table-grip--col { width: 1.5rem; height: 0.875rem; }
.doc-table-grip--row { width: 0.875rem; height: 1.5rem; }
.doc-table-grip:hover,
.doc-table-grip--on,
.doc-table-grip:focus-visible { color: var(--primary); border-color: color-mix(in srgb, var(--primary) 50%, transparent); outline: none; }
</style>
